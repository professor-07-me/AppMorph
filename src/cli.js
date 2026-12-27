#!/usr/bin/env node
'use strict';
const { AppMorph } = require('./core/pipeline');

const USAGE = 'Usage:\n  appmorph analyze <project.zip>\n  appmorph build <project.zip> --os windows --format exe-portable [--yes] [--allow-install-scripts]';

async function main() {
  const [command, zip, ...rest] = process.argv.slice(2);
  if (!['analyze', 'build'].includes(command) || !zip) { console.log(USAGE); process.exit(1); }
  const flag = (n) => { const i = rest.indexOf(n); return i >= 0 ? rest[i + 1] : undefined; };
  const app = new AppMorph({ dataDir: process.env.APPMORPH_DATA });
  const project = await app.analyze(zip);
  const os = flag('--os') || 'windows';
  if (command === 'analyze') {
    const { name, technologies, adapterId, issues } = project;
    console.log(JSON.stringify({ name, technologies, adapterId, issues, compatibility: app.check(project.id, os) }, null, 2));
    return;
  }
  const record = await app.build({ projectId: project.id, os, format: flag('--format'), consent: rest.includes('--yes'), allowInstallScripts: rest.includes('--allow-install-scripts'), onLog: (t) => process.stderr.write(t) });
  console.log(JSON.stringify({ status: record.status, output: record.output, validation: record.validation, error: record.error }, null, 2));
  process.exit(record.status === 'success' ? 0 : 2);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
