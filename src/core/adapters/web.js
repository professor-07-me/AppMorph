'use strict';
const fs = require('fs');
const path = require('path');
const { run } = require('../exec');
const { readJson, writeJson } = require('../util');
const { zipDirectory } = require('../zip');

const EXCLUDE = /(^|\/)(node_modules|\.git|\.env(\..*)?|[^/]+\.(pem|pfx|p12|keystore))$/;

function copyTree(from, to) {
  fs.cpSync(from, to, { recursive: true, filter: (src) => !EXCLUDE.test(path.relative(from, src).split(path.sep).join('/')) });
}

const OS_FLAG = { windows: '--win', linux: '--linux', macos: '--mac' };
const EB_TARGET = { 'exe-portable': 'portable', 'exe-setup': 'nsis', msi: 'msi', appimage: 'AppImage', deb: 'deb', rpm: 'rpm', dmg: 'dmg' };
const EXT = { 'exe-portable': '.exe', 'exe-setup': '.exe', msi: '.msi', appimage: '.AppImage', deb: '.deb', rpm: '.rpm', dmg: '.dmg' };

/** Formats electron-builder can produce for a target OS from this host. */
function electronFormats(os, host) {
  if (os === 'windows') return [
    { id: 'exe-setup', label: 'EXE installer (NSIS)', tools: host === 'win32' ? [] : ['wine'] },
    { id: 'exe-portable', label: 'Portable EXE', tools: host === 'win32' ? [] : ['wine'] },
    ...(host === 'win32' ? [{ id: 'msi', label: 'MSI package', tools: [] }] : [{ id: 'msi', label: 'MSI package', tools: [], hostOnly: 'win32' }]),
  ];
  const linuxOnly = host === 'linux' ? undefined : 'linux';
  if (os === 'linux') return [
    { id: 'appimage', label: 'AppImage', tools: [], hostOnly: linuxOnly },
    { id: 'deb', label: 'DEB package', tools: [], hostOnly: linuxOnly },
    { id: 'rpm', label: 'RPM package', tools: ['rpmbuild'], hostOnly: linuxOnly },
  ];
  if (os === 'macos') return [{ id: 'dmg', label: 'DMG disk image', tools: [], hostOnly: host === 'darwin' ? undefined : 'darwin' }];
  return [];
}

async function electronBuild(ctx, appDir, productName) {
  const { toolchain, format, os, outDir, onLog, signal, timeoutMs } = ctx;
  const home = toolchain.webToolchainDir();
  const node = toolchain.find('node');
  const electronVersion = readJson(path.join(home, 'node_modules', 'electron', 'package.json'), {}).version;
  const dist = path.join(outDir, '.eb');
  const pkg = readJson(path.join(appDir, 'package.json'), {});
  const config = {
    appId: `com.appmorph.generated.${productName.replace(/-/g, '')}`,
    productName, electronVersion, directories: { output: dist }, publish: null, npmRebuild: false,
    artifactName: `${productName}-\${version}-\${arch}.\${ext}`,
    compression: 'normal',
    win: { signAndEditExecutable: ctx.host === 'win32' },
    nsis: { oneClick: false, allowToChangeInstallationDirectory: true },
    linux: { category: 'Utility', maintainer: 'AppMorph User <user@example.invalid>', syncDesktopName: false },
    deb: { fpm: [] },
  };
  if (!pkg.author) pkg.author = 'AppMorph User <user@example.invalid>';
  if (!pkg.version || !/^\d+\.\d+\.\d+/.test(pkg.version)) pkg.version = '1.0.0';
  if (!pkg.description) pkg.description = productName;
  if (!pkg.homepage) pkg.homepage = 'https://example.invalid';
  // electron must not be a production dependency of the packaged app.
  if (pkg.dependencies?.electron) delete pkg.dependencies.electron;
  delete pkg.build;
  writeJson(path.join(appDir, 'package.json'), pkg);
  const configFile = path.join(outDir, 'electron-builder.json');
  writeJson(configFile, config);
  await run(node, [path.join(home, 'node_modules', 'electron-builder', 'cli.js'), OS_FLAG[os], EB_TARGET[format], '--x64',
    '--projectDir', appDir, '--config', configFile, '--publish', 'never'], { cwd: appDir, onLog, signal, timeoutMs });
  const found = fs.readdirSync(dist).filter((f) => f.endsWith(EXT[format]) && !f.includes('uninstaller'));
  if (!found.length) throw new Error(`Packaging finished but no ${EXT[format]} file was produced`);
  const out = path.join(outDir, found[0]);
  fs.renameSync(path.join(dist, found[0]), out);
  fs.rmSync(dist, { recursive: true, force: true });
  return out;
}

/** Electron shell that serves the site from app://local/ so modules, fetch and WASM work. */
function shellMain(entry) {
  return `'use strict';
const { app, BrowserWindow, protocol, net, shell } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const root = path.join(__dirname, 'site');
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    let rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\\/+/, '') || ${JSON.stringify(entry)};
    let file = path.join(root, rel);
    if (file !== root && !file.startsWith(root + path.sep)) return new Response('Forbidden', { status: 403 });
    if (!require('fs').existsSync(file)) file = path.join(root, ${JSON.stringify(entry)});
    return net.fetch(pathToFileURL(file).toString());
  });
  const win = new BrowserWindow({ width: 1200, height: 800, autoHideMenuBar: true, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.loadURL('app://local/' + ${JSON.stringify(entry.split('/').map(encodeURIComponent).join('/'))});
});
app.on('window-all-closed', () => app.quit());
`;
}

async function packageSite(ctx, siteDir, entry) {
  if (!fs.existsSync(path.join(siteDir, entry))) throw new Error(`Entry page ${entry} not found in build output`);
  if (ctx.os === 'chromeos') return makePwa(ctx, siteDir, entry);
  const appDir = `${ctx.workDir}-shell`;
  copyTree(siteDir, path.join(appDir, 'site'));
  fs.writeFileSync(path.join(appDir, 'main.js'), shellMain(entry));
  writeJson(path.join(appDir, 'package.json'), { name: ctx.project.name, version: ctx.project.package?.version || '1.0.0', main: 'main.js' });
  return electronBuild(ctx, appDir, ctx.project.name);
}

async function makePwa(ctx, siteDir, entry) {
  const dir = `${ctx.workDir}-pwa`;
  copyTree(siteDir, dir);
  const name = ctx.project.name;
  if (!fs.existsSync(path.join(dir, 'manifest.webmanifest'))) {
    fs.copyFileSync(path.join(__dirname, '..', '..', '..', 'assets', 'icon.png'), path.join(dir, 'appmorph-default-icon.png'));
    writeJson(path.join(dir, 'manifest.webmanifest'), { name, short_name: name, start_url: entry, display: 'standalone', icons: [{ src: 'appmorph-default-icon.png', sizes: '256x256', type: 'image/png' }] });
  }
  const page = path.join(dir, entry);
  let html = fs.readFileSync(page, 'utf8');
  const up = '../'.repeat(entry.split('/').length - 1);
  if (!/rel=["']manifest["']/.test(html)) html = html.replace(/<\/head>|$/i, `<link rel="manifest" href="${up}manifest.webmanifest">$&`);
  html = html.replace(/<\/body>|$/i, `<script>if('serviceWorker' in navigator)navigator.serviceWorker.register('${up}appmorph-sw.js')</script>$&`);
  fs.writeFileSync(page, html);
  fs.writeFileSync(path.join(dir, 'appmorph-sw.js'), "self.addEventListener('fetch',e=>{if(e.request.method!=='GET')return;e.respondWith(caches.open('v1').then(async c=>{try{const r=await fetch(e.request);if(r.ok)c.put(e.request,r.clone());return r}catch(err){const m=await c.match(e.request);if(m)return m;throw err}}))});\n");
  return zipDirectory(dir, path.join(ctx.outDir, `${name}-pwa.zip`));
}

async function npmInstall(ctx, dir) {
  const npm = ctx.toolchain.find('npm');
  const lock = fs.existsSync(path.join(dir, 'package-lock.json'));
  const args = [lock ? 'ci' : 'install', '--no-audit', '--no-fund'];
  if (!ctx.options.allowInstallScripts) args.push('--ignore-scripts');
  await run(npm, args, { cwd: dir, onLog: ctx.onLog, signal: ctx.signal, timeoutMs: ctx.timeoutMs });
}

const webFormats = (os, host) => (os === 'chromeos' ? [{ id: 'pwa', label: 'Installable web app (PWA ZIP)', tools: [] }] : electronFormats(os, host));
const webTools = (os) => (os === 'chromeos' ? [] : ['node', 'web-toolchain']);

const BUILD_DIRS = ['dist', 'build', 'out', '_site', '.output/public', 'public'];

function findSiteOutput(dir) {
  const candidates = [];
  for (const base of BUILD_DIRS) {
    const full = path.join(dir, base);
    if (!fs.existsSync(full)) continue;
    if (fs.existsSync(path.join(full, 'index.html'))) candidates.push(full);
    else {
      // Angular nests output as dist/<project>/browser.
      for (const sub of fs.readdirSync(full, { withFileTypes: true }).filter((d) => d.isDirectory())) {
        for (const p of [path.join(full, sub.name, 'browser'), path.join(full, sub.name)]) {
          if (fs.existsSync(path.join(p, 'index.html'))) { candidates.push(p); break; }
        }
      }
    }
    if (candidates.length) break;
  }
  return candidates[0] || null;
}

const webStatic = {
  id: 'web-static', name: 'Static web (Electron shell)', runsProjectCode: false,
  approach: 'Copy the site into a sandboxed Electron shell and package it with electron-builder.',
  formats: webFormats, tools: webTools,
  async build(ctx) {
    const entry = ctx.project.htmlEntry;
    const dir = path.posix.dirname(entry);
    const siteRoot = dir === 'public' || dir === 'www' || dir === 'dist' ? dir : '.';
    return packageSite(ctx, path.join(ctx.workDir, siteRoot), siteRoot === '.' ? entry : path.posix.basename(entry));
  },
};

const webBuild = {
  id: 'web-build', name: 'Web production build', runsProjectCode: true,
  approach: 'npm install, npm run build, then package the static output in an Electron shell.',
  formats: webFormats, tools: (os) => ['node', 'npm', ...(os === 'chromeos' ? [] : ['web-toolchain'])],
  async build(ctx) {
    await npmInstall(ctx, ctx.workDir);
    await run(ctx.toolchain.find('npm'), ['run', 'build'], { cwd: ctx.workDir, onLog: ctx.onLog, signal: ctx.signal, timeoutMs: ctx.timeoutMs });
    const site = findSiteOutput(ctx.workDir);
    if (!site) throw new Error('The build produced no static index.html. Server-side rendering needs a static export configuration.');
    return packageSite(ctx, site, 'index.html');
  },
};

const webTypescript = {
  id: 'web-typescript', name: 'TypeScript static web', runsProjectCode: false,
  approach: 'Compile TypeScript with tsc (AppMorph-managed), then package in an Electron shell.',
  formats: webFormats, tools: (os) => ['node', 'tsc', ...webTools(os).slice(1)],
  async build(ctx) {
    const args = fs.existsSync(path.join(ctx.workDir, 'tsconfig.json')) ? ['-p', '.']
      : [...ctx.project.files.filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.d.ts')), '--target', 'es2022', '--module', 'es2022'];
    await run(ctx.toolchain.find('tsc'), args, { cwd: ctx.workDir, onLog: ctx.onLog, signal: ctx.signal, timeoutMs: ctx.timeoutMs });
    return webStatic.build(ctx);
  },
};

const electronApp = {
  id: 'electron', name: 'Electron project', runsProjectCode: true,
  approach: 'Install the project dependencies and package it with electron-builder.',
  formats: electronFormats, tools: () => ['node', 'npm', 'web-toolchain'],
  async build(ctx) {
    const pkg = ctx.project.package;
    const prod = readJson(path.join(ctx.workDir, 'package.json'), {}).dependencies || {};
    const needsInstall = pkg.scripts.build || Object.keys(prod).some((d) => d !== 'electron');
    if (needsInstall) await npmInstall(ctx, ctx.workDir);
    if (pkg.scripts.build) await run(ctx.toolchain.find('npm'), ['run', 'build'], { cwd: ctx.workDir, onLog: ctx.onLog, signal: ctx.signal, timeoutMs: ctx.timeoutMs });
    if (!pkg.main || !fs.existsSync(path.join(ctx.workDir, pkg.main))) throw new Error(`Electron main file "${pkg.main}" does not exist`);
    for (const f of ctx.project.secretFiles) fs.rmSync(path.join(ctx.workDir, f), { force: true });
    return electronBuild(ctx, ctx.workDir, ctx.project.name);
  },
};

const nodeServer = {
  id: 'node-server', name: 'Node.js server in desktop shell', runsProjectCode: true,
  approach: 'Start the server inside Electron (PORT is provided) and open it in a window.',
  formats: electronFormats, tools: () => ['node', 'npm', 'web-toolchain'],
  check(project, os, host) {
    const hostOs = { win32: 'windows', linux: 'linux', darwin: 'macos' }[host];
    if (project.nativeModules.length && hostOs !== os) return [`Native modules (${project.nativeModules.join(', ')}) must be built on ${os}.`];
    return [];
  },
  async build(ctx) {
    const entry = ctx.project.entryPoints[0];
    await npmInstall(ctx, ctx.workDir);
    if (ctx.project.package.scripts.build) await run(ctx.toolchain.find('npm'), ['run', 'build'], { cwd: ctx.workDir, onLog: ctx.onLog, signal: ctx.signal, timeoutMs: ctx.timeoutMs });
    if (!fs.existsSync(path.join(ctx.workDir, entry)) || /\.tsx?$/.test(entry)) throw new Error(`Server entry "${entry}" is not runnable JavaScript. Set "main" to the compiled file.`);
    for (const f of ctx.project.secretFiles) fs.rmSync(path.join(ctx.workDir, f), { force: true });
    const pkgFile = path.join(ctx.workDir, 'package.json');
    const pkg = readJson(pkgFile, {});
    const boot = '__appmorph_main.cjs';
    fs.writeFileSync(path.join(ctx.workDir, boot), `'use strict';
const { app, BrowserWindow, utilityProcess, dialog } = require('electron');
const net = require('net');
const path = require('path');
let server;
const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const ready = (port, tries = 100) => new Promise((res, rej) => { const c = net.connect(port, '127.0.0.1', () => { c.end(); res(); }); c.on('error', () => tries ? setTimeout(() => ready(port, tries - 1).then(res, rej), 200) : rej(new Error('Server did not listen on the PORT provided'))); });
app.whenReady().then(async () => {
  const port = await freePort();
  server = utilityProcess.fork(path.join(__dirname, ${JSON.stringify(entry)}), [], { cwd: app.getPath('userData'), env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'production' } });
  try { await ready(port); } catch (e) { dialog.showErrorBox('Startup failed', e.message); return app.quit(); }
  const win = new BrowserWindow({ width: 1200, height: 800, autoHideMenuBar: true });
  win.loadURL('http://127.0.0.1:' + port + '/');
});
app.on('window-all-closed', () => app.quit());
app.on('quit', () => server && server.kill());
`);
    pkg.main = boot;
    delete pkg.type;
    writeJson(pkgFile, pkg);
    ctx.onLog('Note: the server must listen on process.env.PORT and resolve its files relative to its own folder.\n');
    return electronBuild(ctx, ctx.workDir, ctx.project.name);
  },
};

module.exports = { adapters: [webStatic, webBuild, webTypescript, electronApp, nodeServer], findSiteOutput, shellMain, electronFormats };
