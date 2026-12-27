'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { extractZip } = require('./zip');
const { detectProject } = require('./detect');
const { checkCompatibility } = require('./feasibility');
const { getAdapter } = require('./adapters');
const { validateArtifact } = require('./validate');
const { architecture } = require('./architecture');
const { Toolchain } = require('./toolchain');
const { History } = require('./history');
const { redact } = require('./util');

const newId = () => `${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}-${crypto.randomBytes(3).toString('hex')}`;

class AppMorph {
  constructor({ dataDir = path.join(os.homedir(), '.appmorph'), toolchain } = {}) {
    this.dataDir = dataDir;
    this.toolchain = toolchain || new Toolchain({ dataDir });
    this.history = new History(dataDir);
    this.projects = new Map();
    this.active = null;
  }

  async analyze(zipPath, onProgress = () => {}) {
    const id = newId();
    const dir = path.join(this.dataDir, 'projects', id);
    onProgress({ step: 'Validating and extracting archive', percent: 15 });
    const stats = await extractZip(zipPath, path.join(dir, 'source'));
    onProgress({ step: 'Detecting technologies', percent: 60 });
    const detected = detectProject(path.join(dir, 'source'), path.basename(zipPath, path.extname(zipPath)));
    onProgress({ step: 'Mapping architecture', percent: 85 });
    const adapter = detected.adapterId ? getAdapter(detected.adapterId) : null;
    const project = {
      ...detected, id, zipPath, totalBytes: stats.totalBytes,
      adapter: adapter && { id: adapter.id, name: adapter.name, approach: adapter.approach, runsProjectCode: adapter.runsProjectCode },
    };
    project.architecture = architecture(project);
    this.projects.set(id, project);
    this.history.addProject({ id, name: project.name, zip: path.basename(zipPath), technologies: project.technologies, adapterId: project.adapterId, date: new Date().toISOString() });
    onProgress({ step: 'Analysis complete', percent: 100 });
    return project;
  }

  project(id) {
    const p = this.projects.get(id);
    if (!p) throw new Error('Project is no longer loaded. Upload the ZIP again.');
    return p;
  }

  check(id, targetOs) { return checkCompatibility(this.project(id), targetOs, this.toolchain); }

  /** Builds exactly one format. Project code only runs when `consent` is true. */
  async build({ projectId, os: targetOs, format, consent = false, allowInstallScripts = false, timeoutMinutes = 30, outputRoot, onLog = () => {}, onProgress = () => {} }) {
    if (this.active) throw new Error('Another build is already running');
    const project = this.project(projectId);
    const compat = this.check(projectId, targetOs);
    const chosen = compat.formats.find((f) => f.id === format);
    if (!chosen) throw new Error(`"${format}" is not a valid output for this project on ${targetOs}`);
    if (!chosen.ready) throw new Error(`Prerequisites are missing: ${chosen.blockedBy || chosen.requirements.filter((r) => !r.found).map((r) => r.tool).join(', ')}`);
    const adapter = getAdapter(project.adapterId);
    if (adapter.runsProjectCode && !consent) throw new Error('This build runs code from the uploaded project. Explicit confirmation is required.');

    const id = newId();
    const jobDir = path.join(this.dataDir, 'builds', id);
    const outDir = path.join(outputRoot || path.join(this.dataDir, 'outputs'), `${project.name}-${id}`);
    const workDir = path.join(jobDir, 'work');
    fs.mkdirSync(outDir, { recursive: true });
    fs.mkdirSync(jobDir, { recursive: true });
    const logFile = path.join(jobDir, 'build.log');
    const log = (text) => { const safe = redact(text); fs.appendFileSync(logFile, safe); onLog(safe); };
    const record = {
      id, projectId, project: project.name, technologies: project.technologies, os: targetOs, format,
      adapter: adapter.id, prerequisites: chosen.requirements.map((r) => r.tool), startedAt: new Date().toISOString(),
      finishedAt: null, status: 'running', error: null, output: null, validation: null, logFile,
    };
    this.history.saveBuild(record);
    this.active = new AbortController();
    try {
      onProgress({ step: 'Preparing a private copy of the project', percent: 10 });
      // The extracted original stays untouched; builds work on a copy.
      fs.cpSync(project.root, workDir, { recursive: true });
      onProgress({ step: `Building with ${adapter.name}`, percent: 30 });
      const output = await adapter.build({
        project, os: targetOs, format, workDir, outDir, host: this.toolchain.platform, toolchain: this.toolchain,
        options: { allowInstallScripts }, onLog: log, signal: this.active.signal, timeoutMs: timeoutMinutes * 60 * 1000,
      });
      onProgress({ step: 'Validating output', percent: 90 });
      record.validation = validateArtifact(output, format);
      if (!record.validation.ok) throw new Error(`Output validation failed: ${record.validation.message}`);
      record.output = output;
      record.status = 'success';
      log(`\n✔ ${record.validation.message}: ${output}\n`);
    } catch (e) {
      record.status = 'failed';
      record.error = redact(e.message);
      log(`\n✖ ${record.error}\n`);
      fs.rmSync(outDir, { recursive: true, force: true });
    } finally {
      this.active = null;
      record.finishedAt = new Date().toISOString();
      this.history.saveBuild(record);
      for (const d of [workDir, `${workDir}-shell`, `${workDir}-pwa`]) fs.rmSync(d, { recursive: true, force: true });
    }
    onProgress({ step: record.status === 'success' ? 'Done' : 'Failed', percent: 100 });
    return record;
  }

  cancel() { this.active?.abort(); }
}

module.exports = { AppMorph };
