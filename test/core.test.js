'use strict';
const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const yazl = require('yazl');
const { extractZip, safeEntryPath, zipDirectory } = require('../src/core/zip');
const { detectProject } = require('../src/core/detect');
const { checkCompatibility } = require('../src/core/feasibility');
const { Toolchain } = require('../src/core/toolchain');
const { validateArtifact } = require('../src/core/validate');
const { AppMorph } = require('../src/core/pipeline');
const { redact } = require('../src/core/util');
const { repairPrompt } = require('../src/core/repair');
const { registry } = require('../src/core/adapters');
const { findSiteOutput, shellMain } = require('../src/core/adapters/web');
const { run } = require('../src/core/exec');
const { fixtures, write } = require('../scripts/fixtures');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'am-test-'));
function project(files) {
  const dir = tmp();
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  return detectProject(dir, 'demo');
}
const chain = (platform, available = []) => new Toolchain({ dataDir: tmp(), platform, lookup: (n) => (available.includes(n) ? `/usr/bin/${n}` : null) });

/* yazl refuses unsafe names, so write a safe placeholder and patch the raw bytes. */
async function craftedZip(badName, options = {}) {
  const placeholder = 'x'.repeat(badName.length);
  const zip = new yazl.ZipFile();
  zip.addBuffer(Buffer.from('data'), placeholder, options);
  zip.end();
  const chunks = [];
  for await (const c of zip.outputStream) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('latin1').split(placeholder).join(badName);
  const file = path.join(tmp(), 'crafted.zip');
  fs.writeFileSync(file, Buffer.from(raw, 'latin1'));
  return file;
}
async function makeZip(entries) {
  const zip = new yazl.ZipFile();
  for (const [n, c] of Object.entries(entries)) zip.addBuffer(Buffer.from(c), n);
  zip.end();
  const chunks = [];
  for await (const c of zip.outputStream) chunks.push(c);
  const file = path.join(tmp(), 'in.zip');
  fs.writeFileSync(file, Buffer.concat(chunks));
  return file;
}

test('ZIP: rejects traversal, absolute, drive and device paths', async () => {
  for (const bad of ['../evil.txt', 'a/../../evil', '/etc/passwd', 'C:\\evil.exe', '..\\evil', 'dir/CON', 'a:stream']) {
    assert.throws(() => safeEntryPath(bad), undefined, bad);
  }
  for (const bad of ['../evil.txt', '/abs/file.txt', 'a/..\\..\\b']) {
    const dest = path.join(tmp(), 'out');
    await assert.rejects(extractZip(await craftedZip(bad), dest), /traversal|Absolute|invalid/i, bad);
    assert.ok(!fs.existsSync(dest), 'partial extraction is removed');
  }
});

test('ZIP: rejects symlinks, bombs, size and entry limits, junk input', async () => {
  await assert.rejects(extractZip(await craftedZip('link', { mode: 0o120777 }), path.join(tmp(), 'o')), /Symbolic/);
  await assert.rejects(extractZip(await makeZip({ big: '0'.repeat(1 << 20) }), path.join(tmp(), 'o'), { ratioFloor: 1000 }), /compression ratio/);
  await assert.rejects(extractZip(await makeZip({ a: '1', b: '2', c: '3' }), path.join(tmp(), 'o'), { entries: 2 }), /too many/);
  await assert.rejects(extractZip(await makeZip({ a: '12345' }), path.join(tmp(), 'o'), { totalBytes: 3 }), /expands/);
  const junk = path.join(tmp(), 'junk.zip');
  fs.writeFileSync(junk, 'not a zip');
  await assert.rejects(extractZip(junk, path.join(tmp(), 'o')), /Not a valid ZIP/);
});

test('ZIP: extracts a normal archive and leaves the original unchanged', async () => {
  const file = await makeZip({ 'proj/index.html': '<h1>x</h1>' });
  const before = fs.readFileSync(file);
  const dest = path.join(tmp(), 'out');
  const r = await extractZip(file, dest);
  assert.deepStrictEqual(r.files, ['proj/index.html']);
  assert.ok(before.equals(fs.readFileSync(file)));
  assert.strictEqual(detectProject(dest).adapterId, 'web-static');
});

const CASES = [
  ['React + Vite', { 'package.json': '{"scripts":{"build":"vite build"},"dependencies":{"react":"1","vite":"1"}}', 'index.html': '<div></div>' }, 'web-build', ['React', 'Vite']],
  ['Vue + TS + Vite', { 'package.json': '{"scripts":{"build":"vite build"},"dependencies":{"vue":"3","vite":"1"}}', 'src/a.ts': '' }, 'web-build', ['Vue', 'TypeScript', 'Vite']],
  ['Express', { 'package.json': '{"main":"server.js","dependencies":{"express":"4"}}', 'server.js': '' }, 'node-server', ['Express']],
  ['Electron', { 'package.json': '{"main":"main.js","devDependencies":{"electron":"38"}}', 'main.js': '' }, 'electron', ['Electron']],
  ['Python + Flask', { 'app.py': 'from flask import Flask\n', 'requirements.txt': 'flask' }, 'python', ['Flask']],
  ['Python + PySide6', { 'main.py': 'from PySide6 import QtWidgets\n' }, 'python', ['PySide6']],
  ['JavaFX + Maven', { 'pom.xml': '<artifactId>javafx-controls</artifactId>', 'src/A.java': '' }, 'java-maven', ['JavaFX', 'Maven']],
  ['C++ + Qt + CMake', { 'CMakeLists.txt': 'find_package(Qt6 COMPONENTS Widgets)', 'main.cpp': 'int main(){}' }, 'cmake', ['Qt', 'CMake']],
  ['C# WPF', { 'A.csproj': '<OutputType>WinExe</OutputType><UseWPF>true</UseWPF>' }, 'dotnet', ['WPF', '.NET']],
  ['Rust + Tauri', { 'src-tauri/tauri.conf.json': '{}', 'src-tauri/Cargo.toml': '', 'package.json': '{"devDependencies":{"@tauri-apps/cli":"2"}}' }, 'tauri', ['Tauri']],
  ['Go', { 'go.mod': 'module x', 'main.go': 'package main\nfunc main(){}' }, 'go', ['Go']],
  ['Flutter Windows', { 'pubspec.yaml': 'dependencies:\n  flutter:\n    sdk: flutter\n', 'lib/main.dart': '', 'windows/CMakeLists.txt': '' }, 'flutter', ['Flutter']],
  ['Flutter mobile-only', { 'pubspec.yaml': 'dependencies:\n  flutter:\n    sdk: flutter\n', 'lib/main.dart': '' }, null, []],
  ['React Native', { 'package.json': '{"dependencies":{"react-native":"1","react":"1"}}' }, null, []],
  ['Django', { 'manage.py': 'import django\n' }, null, ['Django']],
  ['Docker only', { Dockerfile: 'FROM x' }, null, []],
];
for (const [label, files, adapter, tech] of CASES) {
  test(`Detection: ${label}`, () => {
    const p = project(files);
    assert.strictEqual(p.adapterId, adapter);
    for (const t of tech) assert.ok(p.technologies.includes(t), `${t} not in ${p.technologies}`);
  });
}

test('Detection: excludes secret files and reports missing assets', () => {
  const p = project({ 'index.html': '<script src="missing.js"></script>', '.env': 'API_KEY=abc' });
  assert.deepStrictEqual(p.secretFiles, ['.env']);
  assert.ok(p.issues.some((i) => /Missing file/.test(i.message)));
});

test('Feasibility: only valid formats per OS and host', () => {
  const web = project(fixtures[4]);
  const ids = (os, host) => checkCompatibility(web, os, chain(host)).formats.map((f) => f.id);
  assert.deepStrictEqual(ids('windows', 'linux'), ['exe-setup', 'exe-portable', 'msi']);
  assert.deepStrictEqual(ids('linux', 'linux'), ['appimage', 'deb', 'rpm']);
  assert.deepStrictEqual(ids('chromeos', 'linux'), ['pwa']);
  assert.deepStrictEqual(ids('android', 'linux'), []);
  assert.strictEqual(checkCompatibility(web, 'ios', chain('darwin')).verdict, 'manual');
  assert.strictEqual(checkCompatibility(web, 'windows', chain('linux')).verdict, 'prereq');
});

test('Feasibility: Windows-only UI stays Windows-only; unsupported projects are refused', () => {
  const wpf = project({ 'A.csproj': '<OutputType>WinExe</OutputType><UseWPF>true</UseWPF>' });
  assert.strictEqual(checkCompatibility(wpf, 'linux', chain('linux', ['dotnet'])).verdict, 'no');
  assert.strictEqual(checkCompatibility(wpf, 'windows', chain('linux', ['dotnet'])).verdict, 'no');
  assert.strictEqual(checkCompatibility(wpf, 'windows', chain('win32', ['dotnet'])).verdict, 'ok');
  assert.strictEqual(checkCompatibility(project({ 'x.apk': 'PK' }), 'windows', chain('win32')).verdict, 'no');
});

test('Catalog: all 437 entries kept, classified and mapped', () => {
  const { entries, summary } = require('../data/catalog.json');
  const source = require('../data/catalog.source.json');
  assert.strictEqual(entries.length, 437);
  assert.strictEqual(new Set(entries.map((e) => e.id)).size, 437);
  assert.strictEqual(summary.supported + summary.conditional + summary.manual + summary.incompatible, 437);
  entries.forEach((e, i) => {
    for (const k of ['id', 'category', 'combination', 'projectType', 'approach', 'notes']) assert.strictEqual(e[k], source[i][k]);
    if (e.adapter) for (const a of e.adapter.split(' or ')) assert.ok(registry.has(a), `#${e.id}: unknown adapter ${a}`);
    else assert.ok(e.skipReason && e.requiredChange, `#${e.id} skipped without reason`);
    if (e.buildTest === 'passed') assert.ok(e.adapter && e.buildEvidence, `#${e.id} passed without evidence`);
  });
});

test('Validation: a renamed file is not an EXE', () => {
  const dir = tmp();
  const fake = path.join(dir, 'fake.exe');
  fs.writeFileSync(fake, 'x'.repeat(4096));
  assert.strictEqual(validateArtifact(fake, 'exe').ok, false);
  const mz = Buffer.alloc(4096);
  mz.write('MZ');
  mz.writeUInt32LE(128, 60);
  mz.write('PE\0\0', 128);
  mz.writeUInt16LE(0x8664, 132);
  fs.writeFileSync(fake, mz);
  assert.strictEqual(validateArtifact(fake, 'exe').ok, true);
  assert.strictEqual(validateArtifact(fake, 'deb').ok, false);
  assert.strictEqual(validateArtifact(path.join(dir, 'none'), 'exe').ok, false);
});

test('Secrets are redacted from logs and repair prompts', () => {
  const secrets = ['sk-abcdefghijklmnopqrstuvwx', 'ghp_abcdefghijklmnopqrstuvwxyz012345', 'hunter2hunter2', 's3cretpass'];
  const text = `key ${secrets[0]}\n${secrets[1]}\nDB_PASSWORD=${secrets[2]}\npostgres://u:${secrets[3]}@host/db`;
  for (const s of secrets) assert.ok(!redact(text).includes(s), s);
  const p = project({ 'index.html': 'x', '.env': `API_KEY=${secrets[0]}` });
  const { prompt } = repairPrompt({ project: p, build: { os: 'windows', format: 'exe', error: text }, assistant: 'claude' });
  for (const s of secrets) assert.ok(!prompt.includes(s), s);
  assert.ok(!prompt.includes('\n.env\n'));
});

test('Adapters: every adapter defines the build contract', () => {
  for (const a of registry.values()) {
    for (const k of ['id', 'name', 'approach']) assert.ok(a[k], `${a.id}.${k}`);
    for (const k of ['formats', 'tools', 'build']) assert.strictEqual(typeof a[k], 'function', `${a.id}.${k}`);
    for (const os of ['windows', 'linux', 'macos']) for (const host of ['win32', 'linux', 'darwin']) assert.ok(Array.isArray(a.formats(os, host)));
  }
});

test('Adapters: build output discovery and generated shell', () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'dist/app/browser'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'dist/app/browser/index.html'), 'x');
  assert.strictEqual(findSiteOutput(dir), path.join(dir, 'dist/app/browser'));
  new Function('require', '__dirname', shellMain('index.html'));
});

test('Exec: arguments are not interpreted by a shell; timeouts kill the step', async () => {
  const marker = path.join(tmp(), 'owned');
  await run(process.execPath, ['-e', '0', `; touch ${marker}`], {});
  assert.ok(!fs.existsSync(marker));
  await assert.rejects(run(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { timeoutMs: 300 }), /timed out/);
});

test('Pipeline: analyze, build exactly one PWA, record history', async () => {
  const src = write(4, tmp());
  const zip = await zipDirectory(src, path.join(tmp(), 'site.zip'));
  const app = new AppMorph({ dataDir: tmp() });
  const p = await app.analyze(zip);
  await assert.rejects(app.build({ projectId: p.id, os: 'chromeos', format: 'apk' }), /not a valid output/);
  const r = await app.build({ projectId: p.id, os: 'chromeos', format: 'pwa' });
  assert.strictEqual(r.status, 'success', r.error);
  assert.deepStrictEqual(fs.readdirSync(path.dirname(r.output)), [path.basename(r.output)]);
  assert.strictEqual(app.history.stats().succeeded, 1);
  assert.strictEqual(app.history.stats().analyzed, 1);
});

test('Pipeline: project code never runs without consent', async (t) => {
  const zip = await zipDirectory(write(312, tmp()), path.join(tmp(), 'c.zip'));
  const app = new AppMorph({ dataDir: tmp(), toolchain: chain(process.platform, ['cmake', 'gcc', 'x86_64-w64-mingw32-gcc']) });
  const p = await app.analyze(zip);
  const target = process.platform === 'win32' ? 'windows' : process.platform === 'linux' ? 'linux' : null;
  if (!target) return t.skip('no native target on this host');
  await assert.rejects(app.build({ projectId: p.id, os: target, format: target === 'windows' ? 'exe' : 'bin' }), /confirmation/);
});
