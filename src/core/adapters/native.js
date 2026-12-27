'use strict';
const fs = require('fs');
const path = require('path');
const { run, cleanEnv } = require('../exec');
const { walk } = require('../detect');
const { zipDirectory } = require('../zip');

const HOST_OS = { win32: 'windows', linux: 'linux', darwin: 'macos' };
const EXE = { id: 'exe', label: 'Windows EXE' };
const BIN = { id: 'bin', label: 'Linux executable' };

/** `cross` = can build Windows EXE from Linux/macOS with the listed extra tools. */
function binaryFormats({ cross = null } = {}) {
  return (os, host) => {
    if (os === 'windows') {
      if (host === 'win32') return [{ ...EXE, tools: [] }];
      return [cross ? { ...EXE, tools: cross } : { ...EXE, tools: [], hostOnly: 'win32' }];
    }
    if (os === 'linux') return [{ ...BIN, tools: [], hostOnly: host === 'linux' ? undefined : 'linux' }];
    return [];
  };
}

const step = (ctx, tool, args, extra = {}) => {
  const cmd = path.isAbsolute(tool) ? tool : ctx.toolchain.find(tool);
  if (!cmd) throw new Error(`Required tool not found: ${tool}`);
  return run(cmd, args, { cwd: ctx.workDir, onLog: ctx.onLog, signal: ctx.signal, timeoutMs: ctx.timeoutMs, ...extra });
};

function outFile(ctx) { return path.join(ctx.outDir, ctx.project.name + (ctx.os === 'windows' ? '.exe' : '')); }

function pick(ctx, dir, filter, what) {
  const hits = fs.existsSync(dir) ? walk(dir).filter(filter).map((f) => path.join(dir, f)) : [];
  if (!hits.length) throw new Error(`Build finished but no ${what} was found`);
  return hits.sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0];
}

function copyOut(ctx, from, name) {
  const to = name ? path.join(ctx.outDir, name) : outFile(ctx);
  fs.copyFileSync(from, to);
  if (ctx.os !== 'windows') fs.chmodSync(to, 0o755);
  return to;
}

function isExecutable(ctx, rel) {
  if (ctx.os === 'windows') return rel.endsWith('.exe');
  const file = path.join(ctx.workDir, '_cmake', rel);
  if (/CMakeFiles|\.so(\.|$)|\.a$/.test(rel)) return false;
  try { fs.accessSync(file, fs.constants.X_OK); } catch { return false; }
  const b = Buffer.alloc(4); const fd = fs.openSync(file, 'r'); fs.readSync(fd, b, 0, 4, 0); fs.closeSync(fd);
  return b.toString('latin1') === '\x7fELF';
}

const isCross = (ctx) => ctx.os === 'windows' && ctx.host !== 'win32';

const go = {
  id: 'go', name: 'Go build', runsProjectCode: true, approach: 'go build with GOOS set to the target.',
  formats: binaryFormats({ cross: [] }), tools: () => ['go'],
  check(project, os, host) {
    const cgo = ['Fyne', 'WebView', 'Gio'].filter((t) => project.technologies.includes(t));
    return cgo.length && HOST_OS[host] !== os ? [`${cgo[0]} uses cgo and must be built on ${os} with a C compiler.`] : [];
  },
  async build(ctx) {
    const main = path.posix.dirname(ctx.project.entryPoints[0]);
    const env = cleanEnv({ GOOS: ctx.os === 'windows' ? 'windows' : 'linux', GOARCH: 'amd64', ...(isCross(ctx) ? { CGO_ENABLED: '0' } : {}) });
    const gui = ctx.os === 'windows' && ['Fyne', 'Gio', 'Walk', 'WebView'].some((t) => ctx.project.technologies.includes(t));
    if (!fs.existsSync(path.join(ctx.workDir, 'go.mod'))) await step(ctx, 'go', ['mod', 'init', ctx.project.name], { env });
    await step(ctx, 'go', ['build', '-trimpath', ...(gui ? ['-ldflags', '-H=windowsgui'] : []), '-o', outFile(ctx), main === '.' ? '.' : `./${main}`], { env });
    return outFile(ctx);
  },
};

const rust = {
  id: 'rust-cargo', name: 'Rust Cargo build', runsProjectCode: true, approach: 'cargo build --release.',
  formats: binaryFormats(), tools: () => ['cargo'],
  async build(ctx) {
    await step(ctx, 'cargo', ['build', '--release']);
    const dir = path.join(ctx.workDir, 'target', 'release');
    const names = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && (ctx.os === 'windows' ? e.name.endsWith('.exe') : !e.name.includes('.')));
    if (!names.length) throw new Error('cargo produced no executable');
    return copyOut(ctx, path.join(dir, names[0].name));
  },
};

const cmake = {
  id: 'cmake', name: 'CMake (C/C++)', runsProjectCode: true, approach: 'Configure and build Release with CMake; MinGW-w64 for cross builds.',
  formats: binaryFormats({ cross: ['mingw'] }), tools: () => ['cmake', 'c-compiler'],
  async build(ctx) {
    const args = ['-S', '.', '-B', '_cmake', '-DCMAKE_BUILD_TYPE=Release'];
    if (isCross(ctx)) args.push('-DCMAKE_SYSTEM_NAME=Windows', '-DCMAKE_C_COMPILER=x86_64-w64-mingw32-gcc', '-DCMAKE_CXX_COMPILER=x86_64-w64-mingw32-g++', '-DCMAKE_EXE_LINKER_FLAGS=-static');
    await step(ctx, 'cmake', args);
    await step(ctx, 'cmake', ['--build', '_cmake', '--config', 'Release']);
    const dir = path.join(ctx.workDir, '_cmake');
    const bin = pick(ctx, dir, (f) => isExecutable(ctx, f) && !/CMakeFiles|CompilerId/.test(f), 'executable');
    const dlls = walk(dir).filter((f) => f.endsWith('.dll'));
    if (dlls.length) ctx.onLog(`Warning: ship these DLLs next to the EXE: ${dlls.join(', ')}\n`);
    return copyOut(ctx, bin);
  },
};

const cSources = {
  id: 'c-sources', name: 'C/C++ sources (GCC)', runsProjectCode: true, approach: 'Compile all sources with GCC / MinGW-w64, statically linked.',
  formats: binaryFormats({ cross: ['mingw'] }), tools: () => ['c-compiler'],
  async build(ctx) {
    const sources = ctx.project.files.filter((f) => /\.(c|cc|cpp|cxx)$/.test(f));
    const cpp = sources.some((f) => !f.endsWith('.c'));
    const prefix = isCross(ctx) ? 'x86_64-w64-mingw32-' : '';
    const compiler = prefix + (cpp ? 'g++' : 'gcc');
    await step(ctx, compiler, [...sources.map((s) => `./${s}`), '-O2', ...(ctx.os === 'windows' ? ['-static'] : []), '-o', outFile(ctx)]);
    return outFile(ctx);
  },
};

const python = {
  id: 'python', name: 'Python (PyInstaller)', runsProjectCode: true, approach: 'PyInstaller one-file build in an isolated virtual environment on the target OS.',
  formats: binaryFormats(), tools: () => ['python'],
  async build(ctx) {
    const venv = path.join(ctx.workDir, '_venv');
    await step(ctx, 'python', ['-m', 'venv', venv]);
    const py = path.join(venv, ctx.host === 'win32' ? 'Scripts/python.exe' : 'bin/python');
    await step(ctx, py, ['-m', 'pip', 'install', '--disable-pip-version-check', 'pyinstaller']);
    if (ctx.project.files.includes('requirements.txt')) await step(ctx, py, ['-m', 'pip', 'install', '--disable-pip-version-check', '-r', 'requirements.txt']);
    else if (ctx.project.files.includes('pyproject.toml')) await step(ctx, py, ['-m', 'pip', 'install', '--disable-pip-version-check', '.']);
    const args = ['-m', 'PyInstaller', '--onefile', '--clean', '--noconfirm', '--name', ctx.project.name, '--distpath', '_dist', '--workpath', '_work', '--specpath', '_work'];
    const gui = ['Tkinter', 'CustomTkinter', 'PySide6', 'PyQt6', 'PyQt5', 'Kivy', 'wxPython', 'PySimpleGUI', 'Dear PyGui', 'PyWebView', 'Pygame', 'Arcade', 'Pyglet'].some((t) => ctx.project.technologies.includes(t));
    if (gui && ctx.os === 'windows') args.push('--windowed');
    for (const d of ['templates', 'static', 'assets', 'data', 'resources']) {
      if (fs.existsSync(path.join(ctx.workDir, d))) args.push('--add-data', `${path.join(ctx.workDir, d)}${path.delimiter}${d}`);
    }
    args.push(ctx.project.entryPoints[0]);
    await step(ctx, py, args);
    return copyOut(ctx, path.join(ctx.workDir, '_dist', ctx.project.name + (ctx.os === 'windows' ? '.exe' : '')));
  },
};

const dotnet = {
  id: 'dotnet', name: '.NET publish', runsProjectCode: true, approach: 'dotnet publish as a self-contained single file.',
  formats: (os, host) => {
    if (os === 'windows') return [{ ...EXE, tools: [] }];
    return os === 'linux' ? [{ ...BIN, tools: [], hostOnly: host === 'linux' ? undefined : 'linux' }] : [];
  },
  tools: () => ['dotnet'],
  check(project, os, host) {
    const winOnly = ['WinForms', 'WPF', 'WinUI 3'].find((t) => project.technologies.includes(t));
    if (winOnly && os !== 'windows') return [`${winOnly} only runs on Windows.`];
    if (winOnly && host !== 'win32') return [`${winOnly} must be built on Windows.`];
    return [];
  },
  async build(ctx) {
    const proj = ctx.project.files.filter((f) => f.endsWith('.csproj')).find((f) => /<OutputType>\s*(WinExe|Exe)|Sdk\.Web/i.test(fs.readFileSync(path.join(ctx.workDir, f), 'utf8')));
    if (!proj) throw new Error('No executable .csproj (OutputType Exe/WinExe) found');
    await step(ctx, 'dotnet', ['publish', proj, '-c', 'Release', '-r', ctx.os === 'windows' ? 'win-x64' : 'linux-x64', '--self-contained', 'true', '-p:PublishSingleFile=true', '-p:IncludeNativeLibrariesForSelfExtract=true', '-o', '_publish']);
    const base = path.basename(proj, '.csproj') + (ctx.os === 'windows' ? '.exe' : '');
    const dir = path.join(ctx.workDir, '_publish');
    return copyOut(ctx, fs.existsSync(path.join(dir, base)) ? path.join(dir, base) : pick(ctx, dir, (f) => f.endsWith('.exe'), 'executable'));
  },
};

/* JVM: jpackage always builds for the OS it runs on. */
function jvmFormats(os, host) {
  if (os === 'windows') return [{ id: 'exe-setup', label: 'EXE installer (jpackage)', tools: [], hostOnly: host === 'win32' ? undefined : 'win32' }, { id: 'msi', label: 'MSI (jpackage + WiX)', tools: [], hostOnly: host === 'win32' ? undefined : 'win32' }];
  if (os === 'linux') return [{ id: 'deb', label: 'DEB package', tools: ['fakeroot'], hostOnly: host === 'linux' ? undefined : 'linux' }, { id: 'rpm', label: 'RPM package', tools: ['rpmbuild'], hostOnly: host === 'linux' ? undefined : 'linux' }];
  return [];
}

async function jpackage(ctx, inputDir, mainJar) {
  const type = { 'exe-setup': 'exe', msi: 'msi', deb: 'deb', rpm: 'rpm' }[ctx.format];
  const dest = path.join(ctx.outDir, '.jp');
  await step(ctx, 'jpackage', ['--type', type, '--input', inputDir, '--main-jar', mainJar, '--name', ctx.project.name, '--app-version', '1.0.0', '--dest', dest,
    ...(ctx.os === 'windows' ? ['--win-menu', '--win-shortcut', '--win-dir-chooser'] : [])]);
  const file = fs.readdirSync(dest).find((f) => f.endsWith(`.${type}`));
  if (!file) throw new Error('jpackage produced no installer');
  const out = path.join(ctx.outDir, file);
  fs.renameSync(path.join(dest, file), out);
  return out;
}

const javaPlain = {
  id: 'java-plain', name: 'Java sources (jpackage)', runsProjectCode: true, approach: 'javac, jar, then jpackage with a bundled runtime.',
  formats: jvmFormats, tools: () => ['jdk'],
  async build(ctx) {
    const sources = ctx.project.files.filter((f) => f.endsWith('.java'));
    const entry = ctx.project.entryPoints[0];
    const src = fs.readFileSync(path.join(ctx.workDir, entry), 'utf8');
    const pkg = /^\s*package\s+([\w.]+)\s*;/m.exec(src)?.[1];
    const main = (pkg ? `${pkg}.` : '') + path.basename(entry, '.java');
    await step(ctx, 'javac', ['-d', '_classes', ...sources.map((s) => `./${s}`)]);
    fs.mkdirSync(path.join(ctx.workDir, '_jar'), { recursive: true });
    await step(ctx, 'jar', ['--create', '--file', '_jar/app.jar', '--main-class', main, '-C', '_classes', '.']);
    return jpackage(ctx, path.join(ctx.workDir, '_jar'), 'app.jar');
  },
};

function jarAdapter(id, name, tool, args, outDir) {
  return {
    id, name, runsProjectCode: true, approach: `${tool} build, then jpackage. Needs a runnable (fat) JAR with Main-Class.`,
    formats: jvmFormats, tools: () => ['jdk', tool],
    async build(ctx) {
      await step(ctx, tool, args);
      const jar = pick(ctx, path.join(ctx.workDir, outDir), (f) => f.endsWith('.jar') && !/(sources|javadoc|plain)\.jar$/.test(f), 'JAR file');
      const input = path.join(ctx.workDir, '_jar');
      fs.mkdirSync(input, { recursive: true });
      fs.copyFileSync(jar, path.join(input, 'app.jar'));
      const lib = path.join(path.dirname(jar), 'lib');
      if (fs.existsSync(lib)) fs.cpSync(lib, path.join(input, 'lib'), { recursive: true });
      return jpackage(ctx, input, 'app.jar');
    },
  };
}

const simple = (spec) => ({ runsProjectCode: true, ...spec });

const bun = simple({
  id: 'bun', name: 'Bun compile', approach: 'bun build --compile into one executable.',
  formats: binaryFormats({ cross: [] }), tools: () => ['bun'],
  async build(ctx) {
    await step(ctx, 'bun', ['install', ...(ctx.options.allowInstallScripts ? [] : ['--ignore-scripts'])]);
    await step(ctx, 'bun', ['build', '--compile', `--target=bun-${ctx.os === 'windows' ? 'windows' : 'linux'}-x64`, ctx.project.entryPoints[0], '--outfile', outFile(ctx)]);
    return outFile(ctx);
  },
});

const deno = simple({
  id: 'deno', name: 'Deno compile', approach: 'deno compile into one executable.',
  formats: binaryFormats({ cross: [] }), tools: () => ['deno'],
  async build(ctx) {
    await step(ctx, 'deno', ['compile', '--allow-net', '--allow-read', '--allow-env', '--target', ctx.os === 'windows' ? 'x86_64-pc-windows-msvc' : 'x86_64-unknown-linux-gnu', '--output', outFile(ctx), ctx.project.entryPoints[0]]);
    return outFile(ctx);
  },
});

const flutter = simple({
  id: 'flutter', name: 'Flutter desktop', approach: 'flutter build for the host desktop; the release folder is wrapped by NSIS.',
  formats: (os, host) => (os === 'windows' ? [{ id: 'exe-setup', label: 'EXE installer', tools: ['makensis'], hostOnly: host === 'win32' ? undefined : 'win32' }] : []),
  tools: () => ['flutter'],
  async build(ctx) {
    await step(ctx, 'flutter', ['build', 'windows', '--release']);
    return nsis(ctx, path.join(ctx.workDir, 'build', 'windows', 'x64', 'runner', 'Release'));
  },
});

/** Wraps a portable folder in a per-user NSIS installer. */
async function nsis(ctx, folder) {
  const exe = fs.readdirSync(folder).find((f) => f.endsWith('.exe'));
  if (!exe) throw new Error('No executable found to install');
  const out = path.join(ctx.outDir, `${ctx.project.name}-setup.exe`);
  const q = (s) => s.replace(/\$/g, '$$$$').replace(/"/g, '$\\"');
  const script = path.join(ctx.workDir, '_setup.nsi');
  fs.writeFileSync(script, `Unicode true
Name "${q(ctx.project.name)}"
OutFile "${q(out)}"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\\Programs\\${q(ctx.project.name)}"
Page directory
Page instfiles
Section
  SetOutPath "$INSTDIR"
  File /r "${q(folder)}${path.sep}*.*"
  CreateShortcut "$SMPROGRAMS\\${q(ctx.project.name)}.lnk" "$INSTDIR\\${q(exe)}"
  WriteUninstaller "$INSTDIR\\Uninstall.exe"
SectionEnd
Section "Uninstall"
  Delete "$SMPROGRAMS\\${q(ctx.project.name)}.lnk"
  RMDir /r "$INSTDIR"
SectionEnd
`);
  await step(ctx, 'makensis', ['-V2', script]);
  return out;
}

const tauri = simple({
  id: 'tauri', name: 'Tauri build', approach: "Tauri's own bundler (cargo tauri build).",
  formats: (os, host) => (os === 'windows' ? [{ id: 'exe-setup', label: 'EXE installer (NSIS)', tools: [], hostOnly: host === 'win32' ? undefined : 'win32' }, { id: 'msi', label: 'MSI', tools: [], hostOnly: host === 'win32' ? undefined : 'win32' }] : os === 'linux' ? [{ id: 'deb', label: 'DEB package', tools: [], hostOnly: host === 'linux' ? undefined : 'linux' }, { id: 'appimage', label: 'AppImage', tools: [], hostOnly: host === 'linux' ? undefined : 'linux' }] : []),
  tools: () => ['cargo', 'cargo-tauri'],
  async build(ctx) {
    if (ctx.project.package) await step(ctx, 'npm', ['install', '--no-audit', '--no-fund']);
    const bundle = { 'exe-setup': 'nsis', msi: 'msi', deb: 'deb', appimage: 'appimage' }[ctx.format];
    await step(ctx, 'cargo', ['tauri', 'build', '--bundles', bundle]);
    const ext = { 'exe-setup': '.exe', msi: '.msi', deb: '.deb', appimage: '.AppImage' }[ctx.format];
    const root = fs.existsSync(path.join(ctx.workDir, 'src-tauri')) ? 'src-tauri' : '.';
    const file = pick(ctx, path.join(ctx.workDir, root, 'target', 'release', 'bundle', bundle), (f) => f.endsWith(ext), 'bundle');
    return copyOut(ctx, file, path.basename(file));
  },
});

const godot = simple({
  id: 'godot', name: 'Godot export', approach: 'Headless export using the project\'s "Windows Desktop" preset.',
  formats: (os) => (os === 'windows' ? [{ ...EXE, tools: [] }] : []), tools: () => ['godot'],
  check(project) { return project.files.includes('export_presets.cfg') ? [] : ['export_presets.cfg is missing: add a "Windows Desktop" export preset in the Godot editor.']; },
  async build(ctx) {
    const cfg = path.join(ctx.workDir, 'export_presets.cfg');
    fs.writeFileSync(cfg, fs.readFileSync(cfg, 'utf8').replace(/binary_format\/embed_pck=false/g, 'binary_format/embed_pck=true'));
    await step(ctx, 'godot', ['--headless', '--path', '.', '--export-release', 'Windows Desktop', outFile(ctx)]);
    return outFile(ctx);
  },
});

const winOnlyExe = (os, host) => (os === 'windows' ? [{ ...EXE, tools: [], hostOnly: host === 'win32' ? undefined : 'win32' }] : []);

const neutralino = simple({
  id: 'neutralino', name: 'Neutralinojs', approach: 'neu update && neu build --embed-resources.',
  formats: (os) => (os === 'windows' ? [{ ...EXE, tools: [] }] : []), tools: () => ['neu'],
  async build(ctx) {
    await step(ctx, 'neu', ['update']);
    await step(ctx, 'neu', ['build', '--release', '--embed-resources']);
    return copyOut(ctx, pick(ctx, path.join(ctx.workDir, 'dist'), (f) => f.endsWith('win_x64.exe'), 'Windows binary'));
  },
});

const wails = simple({
  id: 'wails', name: 'Wails', approach: 'wails build.', formats: winOnlyExe, tools: () => ['go', 'wails'],
  async build(ctx) {
    await step(ctx, 'wails', ['build', '-platform', 'windows/amd64']);
    return copyOut(ctx, pick(ctx, path.join(ctx.workDir, 'build', 'bin'), (f) => f.endsWith('.exe'), 'executable'));
  },
});

/** NW.js and LÖVE both run a ZIP appended to their runtime executable. */
function appendRuntime(id, name, tool, exeName) {
  return simple({
    id, name, approach: `Append the project ZIP to the official ${name} runtime and wrap the folder with NSIS.`,
    runsProjectCode: false,
    formats: (os) => (os === 'windows' ? [{ id: 'exe-setup', label: 'EXE installer', tools: ['makensis'] }] : []),
    tools: () => [tool],
    async build(ctx) {
      const runtime = ctx.toolchain.find(tool);
      const folder = path.join(ctx.workDir, '_runtime');
      const zipFile = await zipDirectory(ctx.workDir, path.join(ctx.outDir, '.app.zip'), { filter: (f) => !/^(_runtime|\.git|\.env)/.test(f) });
      fs.cpSync(runtime, folder, { recursive: true });
      const exe = path.join(folder, `${ctx.project.name}.exe`);
      fs.writeFileSync(exe, Buffer.concat([fs.readFileSync(path.join(folder, exeName)), fs.readFileSync(zipFile)]));
      fs.rmSync(path.join(folder, exeName));
      fs.rmSync(zipFile);
      return nsis(ctx, folder);
    },
  });
}

const lazarus = simple({
  id: 'lazarus', name: 'Lazarus (lazbuild)', approach: 'lazbuild release build.', formats: winOnlyExe, tools: () => ['lazbuild'],
  async build(ctx) {
    await step(ctx, 'lazbuild', ['-B', ctx.project.files.find((f) => f.endsWith('.lpi'))]);
    return copyOut(ctx, pick(ctx, ctx.workDir, (f) => f.endsWith('.exe'), 'executable'));
  },
});

const haxe = simple({
  id: 'haxe-lime', name: 'Haxe (Lime/OpenFL)', approach: 'haxelib run lime build windows, wrapped with NSIS.',
  formats: (os, host) => (os === 'windows' ? [{ id: 'exe-setup', label: 'EXE installer', tools: ['makensis'], hostOnly: host === 'win32' ? undefined : 'win32' }] : []),
  tools: () => ['haxelib'],
  async build(ctx) {
    await step(ctx, 'haxelib', ['run', 'lime', 'build', 'windows', '-release']);
    return nsis(ctx, path.dirname(pick(ctx, ctx.workDir, (f) => f.endsWith('.exe') && f.includes('bin/'), 'executable')));
  },
});

const autohotkey = simple({
  id: 'autohotkey', name: 'Ahk2Exe', approach: 'Compile the script with Ahk2Exe.', formats: winOnlyExe, tools: () => ['ahk2exe'],
  async build(ctx) { await step(ctx, 'ahk2exe', ['/in', path.join(ctx.workDir, ctx.project.entryPoints[0]), '/out', outFile(ctx)]); return outFile(ctx); },
});

const powershell = simple({
  id: 'powershell', name: 'PS2EXE', approach: 'Compile the script with the ps2exe module.', formats: winOnlyExe, tools: () => ['ps2exe'],
  async build(ctx) {
    const lit = (s) => `'${s.replace(/'/g, "''")}'`;
    await step(ctx, 'ps2exe', ['-NoProfile', '-NonInteractive', '-Command', `Invoke-PS2EXE -inputFile ${lit(path.join(ctx.workDir, ctx.project.entryPoints[0]))} -outputFile ${lit(outFile(ctx))}`]);
    return outFile(ctx);
  },
});

module.exports = {
  adapters: [go, rust, cmake, cSources, python, dotnet, javaPlain,
    jarAdapter('java-maven', 'Maven + jpackage', 'mvn', ['-B', '-DskipTests', 'package'], 'target'),
    jarAdapter('java-gradle', 'Gradle + jpackage', 'gradle', ['--no-daemon', 'build', '-x', 'test'], 'build/libs'),
    bun, deno, flutter, tauri, godot, neutralino, wails,
    appendRuntime('nwjs', 'NW.js', 'nwjs', 'nw.exe'), appendRuntime('love', 'LÖVE', 'love', 'love.exe'),
    lazarus, haxe, autohotkey, powershell],
  nsis,
};
