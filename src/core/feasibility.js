'use strict';
const { getAdapter } = require('./adapters');

const TARGETS = ['windows', 'linux', 'macos', 'android', 'ios', 'chromeos'];
const HOST_NAME = { win32: 'Windows', linux: 'Linux', darwin: 'macOS' };
const VERDICT = { ok: 'Compatible', prereq: 'Compatible with prerequisites', manual: 'Requires manual adaptation', no: 'Not compatible' };

/** Decides what can be built for this project, target OS and host. */
function checkCompatibility(project, os, toolchain) {
  if (!TARGETS.includes(os)) throw new Error(`Unknown target OS: ${os}`);
  const host = toolchain.platform;
  const reasons = [];
  const result = (verdict, formats = []) => ({ os, verdict, status: VERDICT[verdict], reasons, formats });
  const manual = project.issues.filter((i) => i.level === 'manual');
  const blockers = project.issues.filter((i) => i.level === 'blocker');
  const adapter = project.adapterId ? getAdapter(project.adapterId) : null;
  if (!adapter || blockers.length) {
    reasons.push(...[...manual, ...blockers].map((i) => i.message));
    return result(manual.length ? 'manual' : 'no');
  }
  if (os === 'android' || os === 'ios') {
    reasons.push(`AppMorph has no ${os === 'ios' ? 'IPA' : 'APK/AAB'} adapter. A mobile build needs a mobile project, the platform SDK and signing.`);
    return result('manual');
  }
  const hard = adapter.check?.(project, os, host) || [];
  if (hard.length) { reasons.push(...hard); return result('no'); }
  const offered = adapter.formats(os, host);
  if (!offered.length) {
    reasons.push(`The ${adapter.name} adapter does not produce ${os} packages.`);
    return result('no');
  }
  const formats = offered.map((f) => {
    const needs = [...new Set([...adapter.tools(os), ...f.tools])];
    const requirements = toolchain.check(needs);
    const blockedBy = f.hostOnly && f.hostOnly !== host ? `Run AppMorph on ${HOST_NAME[f.hostOnly]} to build this format.` : null;
    return { id: f.id, label: f.label, requirements, blockedBy, ready: !blockedBy && requirements.every((r) => r.found) };
  });
  if (formats.some((f) => f.ready)) return result('ok', formats);
  for (const f of formats) {
    if (f.blockedBy) reasons.push(`${f.label}: ${f.blockedBy}`);
    for (const r of f.requirements.filter((x) => !x.found)) reasons.push(`${f.label}: missing ${r.tool}. ${r.hint}`);
  }
  return result('prereq', formats);
}

module.exports = { checkCompatibility, TARGETS, VERDICT };
