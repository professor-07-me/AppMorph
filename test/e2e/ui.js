'use strict';
/** Drives the real Electron UI. Run: npm run test:ui (use xvfb-run on headless Linux). */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { _electron } = require('playwright-core');
const { zipDirectory } = require('../../src/core/zip');
const { write } = require('../../scripts/fixtures');

const root = path.resolve(__dirname, '../..');
const shots = process.env.SHOTS;

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'am-ui-'));
  const zip = await zipDirectory(write(4, fs.mkdtempSync(path.join(tmp, 's-'))), path.join(tmp, 'demo-site.zip'));
  const app = await _electron.launch({
    executablePath: process.env.APPMORPH_BIN || require('electron'),
    args: [...(process.env.APPMORPH_BIN ? [] : [root]), '--no-sandbox'],
    env: { ...process.env, APPMORPH_DATA: path.join(tmp, 'data') },
  });
  try {
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    const nav = (id) => page.click(`#nav button[data-page="${id}"]`);
    const shot = async (name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`) });
    await page.waitForSelector('.stat');
    assert.strictEqual(await page.locator('#nav button').count(), 11);
    await shot('dashboard');

    // Native file dialogs cannot be driven, so the dialog is stubbed in the main process.
    await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); }, zip);
    await nav('convert');
    await page.click('#choose-zip');
    await page.waitForSelector('[data-os="chromeos"]');
    await page.click('[data-os="android"]');
    await page.waitForSelector('text=Requires manual adaptation');
    assert.strictEqual(await page.locator('[data-format]').count(), 0);
    await page.click('[data-os="chromeos"]');
    await page.click('[data-format="pwa"]');
    await shot('convert');
    await page.click('#build');
    await page.click('#confirm button[value="yes"]');
    await page.waitForSelector('text=Download copy', { timeout: 60000 });
    await shot('build');

    for (const [id, text] of [['analyzer', 'Detection evidence'], ['architecture', 'Build & package'], ['compat', 'against a target'], ['repair', 'Generate prompt'], ['catalog', 'matching'], ['history', 'Builds'], ['outputs', 'Artifacts'], ['settings', 'Toolchains on this computer'], ['about', 'AppMorph']]) {
      await nav(id);
      await page.waitForSelector(`#view >> text=${text}`);
      await shot(id);
    }
    await nav('repair');
    await page.click('#make-prompt');
    assert.match(await page.textContent('#prompt'), /minimal, safe, targeted fix/);
    await nav('catalog');
    await page.fill('#filter-q', 'React + Vite');
    await page.waitForSelector('#catalog-results >> text=React + Vite');
    await page.selectOption('#filter-status', 'incompatible');
    await page.waitForSelector('text=Nothing matches');
    await nav('settings');
    await page.click('[data-theme-btn="light"]');
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    await nav('dashboard');
    await page.waitForSelector('text=demo-site');
    await shot('dashboard-light');
    await page.keyboard.press('Control+k');
    await page.fill('#palette-input', 'history');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('#title').textContent === 'Build History');
    assert.deepStrictEqual(errors, []);
    console.log('UI end-to-end: passed (11 pages, upload → PWA build → repair prompt → filters → theme → command palette)');
  } finally {
    await app.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exit(1); });
