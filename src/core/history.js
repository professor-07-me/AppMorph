'use strict';
const fs = require('fs');
const path = require('path');
const { readJson, writeJson } = require('./util');

class History {
  constructor(dataDir) { this.file = path.join(dataDir, 'history.json'); }
  all() {
    const d = readJson(this.file, null);
    return { projects: d?.projects || [], builds: d?.builds || [] };
  }
  addProject(p) { const d = this.all(); d.projects = [p, ...d.projects].slice(0, 200); writeJson(this.file, d); }
  saveBuild(b) { const d = this.all(); d.builds = [b, ...d.builds.filter((x) => x.id !== b.id)].slice(0, 500); writeJson(this.file, d); }
  removeBuild(id, { deleteOutput = false } = {}) {
    const d = this.all();
    const b = d.builds.find((x) => x.id === id);
    if (deleteOutput && b?.output) fs.rmSync(path.dirname(b.output), { recursive: true, force: true });
    d.builds = d.builds.filter((x) => x.id !== id);
    writeJson(this.file, d);
  }
  stats() {
    const d = this.all();
    return { analyzed: d.projects.length, succeeded: d.builds.filter((b) => b.status === 'success').length, failed: d.builds.filter((b) => b.status === 'failed').length, projects: d.projects.slice(0, 6), builds: d.builds.slice(0, 8) };
  }
}

module.exports = { History };
