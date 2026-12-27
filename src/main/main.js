'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, nativeTheme } = require('electron');
const fs = require('fs');
const path = require('path');
const { AppMorph } = require('../core/pipeline');
const { repairPrompt } = require('../core/repair');
const { readJson, writeJson } = require('../core/util');

if (process.env.APPMORPH_DATA) app.setPath('userData', process.env.APPMORPH_DATA);

let win;
let morph;
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const DEFAULTS = { theme: 'dark', outputDir: '', timeoutMinutes: 30 };
const settings = () => ({ ...DEFAULTS, ...readJson(settingsFile(), {}) });
const send = (channel, data) => { if (win && !win.isDestroyed()) win.webContents.send(channel, data); };

/** Every handler returns {ok, data|error} so the UI can show errors uniformly. */
function handle(name, fn) {
  ipcMain.handle(name, async (event, arg) => {
    if (event.senderFrame !== win.webContents.mainFrame) return { ok: false, error: 'Untrusted sender' };
    try { return { ok: true, data: await fn(arg || {}) }; } catch (e) { return { ok: false, error: e.message }; }
  });
}

/** Only artifacts recorded in build history may be revealed or copied. */
function outputOf(id) {
  const b = morph.history.all().builds.find((x) => x.id === id);
  if (!b?.output || !fs.existsSync(b.output)) throw new Error('The output file no longer exists');
  return b.output;
}

function register() {
  handle('pickZip', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'ZIP archives', extensions: ['zip'] }] });
    return r.canceled ? null : r.filePaths[0];
  });
  handle('analyze', ({ zipPath }) => {
    if (typeof zipPath !== 'string' || !/\.zip$/i.test(zipPath)) throw new Error('Choose a .zip file');
    return morph.analyze(zipPath, (p) => send('analyze-progress', p));
  });
  handle('check', ({ projectId, os }) => morph.check(projectId, os));
  handle('build', (a) => {
    const s = settings();
    return morph.build({
      projectId: a.projectId, os: a.os, format: a.format, consent: a.consent === true, allowInstallScripts: a.allowInstallScripts === true,
      timeoutMinutes: s.timeoutMinutes, outputRoot: s.outputDir || undefined,
      onLog: (t) => send('build-log', t), onProgress: (p) => send('build-progress', p),
    });
  });
  handle('cancel', () => morph.cancel());
  handle('stats', () => morph.history.stats());
  handle('history', () => morph.history.all());
  handle('readLog', ({ id }) => {
    const b = morph.history.all().builds.find((x) => x.id === id);
    return b && fs.existsSync(b.logFile) ? fs.readFileSync(b.logFile, 'utf8').slice(-200000) : '';
  });
  handle('removeBuild', ({ id, deleteOutput }) => morph.history.removeBuild(id, { deleteOutput }));
  handle('outputs', () => morph.history.all().builds.filter((b) => b.status === 'success').map((b) => ({ ...b, exists: fs.existsSync(b.output), size: fs.existsSync(b.output) ? fs.statSync(b.output).size : 0 })));
  handle('reveal', ({ id }) => shell.showItemInFolder(outputOf(id)));
  handle('saveCopy', async ({ id }) => {
    const source = outputOf(id);
    const r = await dialog.showSaveDialog(win, { defaultPath: path.basename(source) });
    if (r.canceled) return null;
    fs.copyFileSync(source, r.filePath);
    return r.filePath;
  });
  handle('repair', ({ projectId, buildId, assistant, notes }) => {
    const build = buildId ? morph.history.all().builds.find((b) => b.id === buildId) : null;
    return repairPrompt({ project: morph.project(projectId), build, assistant, notes });
  });
  handle('copy', ({ text }) => clipboard.writeText(String(text)));
  handle('catalog', () => readJson(path.join(__dirname, '..', '..', 'data', 'catalog.json'), null));
  handle('getSettings', () => ({ ...settings(), version: app.getVersion(), dataDir: app.getPath('userData'), platform: process.platform }));
  handle('setSettings', (patch) => {
    const next = settings();
    if (['dark', 'light'].includes(patch.theme)) next.theme = patch.theme;
    if (Number.isInteger(patch.timeoutMinutes) && patch.timeoutMinutes >= 1 && patch.timeoutMinutes <= 240) next.timeoutMinutes = patch.timeoutMinutes;
    if (patch.outputDir === '') next.outputDir = '';
    writeJson(settingsFile(), next);
    nativeTheme.themeSource = next.theme;
    return next;
  });
  handle('pickOutputDir', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled) return null;
    writeJson(settingsFile(), { ...settings(), outputDir: r.filePaths[0] });
    return r.filePaths[0];
  });
  handle('toolchain', () => morph.toolchain.check(['node', 'npm', 'web-toolchain', 'wine', 'tsc', 'python', 'go', 'cargo', 'cmake', 'c-compiler', 'mingw', 'dotnet', 'jdk', 'mvn', 'gradle', 'makensis', 'flutter', 'godot', 'bun', 'deno']));
  handle('installToolchain', () => morph.toolchain.installWebToolchain((t) => send('build-log', t)));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 900, minHeight: 600, show: false, title: 'AppMorph',
    backgroundColor: '#08090c', autoHideMenuBar: true, icon: path.join(__dirname, '..', '..', 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), spellcheck: false, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  morph = new AppMorph({ dataDir: app.getPath('userData') });
  nativeTheme.themeSource = settings().theme;
  register();
  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('window-all-closed', () => { morph?.cancel(); if (process.platform !== 'darwin') app.quit(); });
