'use strict';
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { redact } = require('./util');

const SENSITIVE_ENV = /(key|token|secret|passw|credential|cookie|auth)/i;

/** Environment handed to build tools: host secrets are removed. */
function cleanEnv(extra = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!SENSITIVE_ENV.test(k)) env[k] = v;
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.NODE_OPTIONS;
  return { ...env, ...extra };
}

/** Finds an executable on PATH without going through a shell. */
function which(name, env = process.env) {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const dir of String(env.PATH || env.Path || '').split(path.delimiter)) {
    for (const ext of exts) {
      const file = path.join(dir, name + ext);
      try { if (dir && fs.statSync(file).isFile()) { fs.accessSync(file, fs.constants.X_OK); return file; } } catch { /* not here */ }
    }
  }
  return null;
}

function killTree(child) {
  if (child.exitCode !== null) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
  else try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
}

/** Runs a command with an argument array (never a shell string). */
function run(command, args, { cwd, env, timeoutMs = 20 * 60 * 1000, onLog = () => {}, signal } = {}) {
  return new Promise((resolve, reject) => {
    onLog(redact(`$ ${path.basename(command)} ${args.join(' ')}\n`));
    let cmd = command;
    let argv = args;
    let verbatim = false;
    if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(command)) {
      // Batch shims need cmd.exe; refuse arguments carrying shell metacharacters.
      if (args.some((a) => /[&|<>^%!"]/.test(a))) return reject(new Error('Unsafe characters in build argument'));
      cmd = process.env.ComSpec || 'cmd.exe';
      // /s strips the outer quotes, leaving every part individually quoted.
      argv = ['/d', '/s', '/c', `"${[command, ...args].map((a) => `"${a}"`).join(' ')}"`];
      verbatim = true;
    }
    const child = spawn(cmd, argv, { cwd, env: env || cleanEnv(), shell: false, detached: process.platform !== 'win32', windowsHide: true, windowsVerbatimArguments: verbatim });
    let tail = '';
    const take = (d) => { const s = redact(d.toString()); tail = (tail + s).slice(-6000); onLog(s); };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    let reason = null;
    const timer = setTimeout(() => { reason = `Build step timed out after ${Math.round(timeoutMs / 1000)}s`; killTree(child); }, timeoutMs);
    const abort = () => { reason = 'Build cancelled'; killTree(child); };
    signal?.addEventListener('abort', abort, { once: true });
    child.on('error', (e) => { clearTimeout(timer); reject(new Error(`Could not start ${path.basename(command)}: ${e.message}`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (reason) reject(new Error(reason));
      else if (code !== 0) reject(new Error(`${path.basename(command)} exited with code ${code}\n${tail.slice(-2000)}`));
      else resolve(tail);
    });
  });
}

module.exports = { run, which, cleanEnv };
