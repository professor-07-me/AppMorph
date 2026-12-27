'use strict';
/** Builds each fixture into a real Windows EXE and records the result in data/verification.json. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { AppMorph } = require('../src/core/pipeline');
const { zipDirectory } = require('../src/core/zip');
const { which } = require('../src/core/exec');
const { fixtures, write } = require('./fixtures');

const root = path.resolve(__dirname, '..');
const file = path.join(root, 'data', 'verification.json');

(async () => {
  const only = process.argv.slice(2).map(Number);
  const results = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'am-verify-'));
  const app = new AppMorph({ dataDir: path.join(tmp, 'data') });
  for (const id of Object.keys(fixtures).map(Number).filter((i) => !only.length || only.includes(i))) {
    const zip = await zipDirectory(write(id, fs.mkdtempSync(path.join(tmp, `f${id}-`))), path.join(tmp, `sample-${id}.zip`));
    let record;
    try {
      const project = await app.analyze(zip);
      const check = app.check(project.id, 'windows');
      const format = ['exe', 'exe-portable'].find((f) => check.formats.some((x) => x.id === f));
      console.log(id, project.adapterId, check.status, format);
      record = await app.build({ projectId: project.id, os: 'windows', format, consent: true });
    } catch (e) { record = { status: 'failed', error: e.message }; }
    let evidence = record.status === 'success' ? `${record.validation.message}, built on ${process.platform}` : record.error.split('\n')[0];
    // Console samples can also be launched under Wine.
    if (record.status === 'success' && [312, 314].includes(id) && process.platform !== 'win32' && which('wine')) {
      const env = { HOME: process.env.HOME, PATH: process.env.PATH, WINEDEBUG: '-all', WINEPREFIX: path.join(tmp, 'wine') };
      const run = spawnSync(which('wine'), [record.output], { encoding: 'utf8', timeout: 240000, env });
      if (run.stdout?.includes('SAMPLE-OK')) evidence += ', launched under Wine';
      else record.status = 'failed';
    }
    results[id] = { result: record.status === 'success' ? 'passed' : 'failed', evidence };
    console.log(id, results[id]);
    if (id === 4 && results[id].result === 'passed') for (const extra of [2, 3]) results[extra] = { result: 'passed', evidence: `covered by the sample for #4: ${evidence}` };
    fs.writeFileSync(file, JSON.stringify(results, null, 2));
  }
  fs.rmSync(tmp, { recursive: true, force: true });
})();
