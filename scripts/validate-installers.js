'use strict';
/** Validates every installer in a folder; optionally copies the valid ones elsewhere. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { validateArtifact } = require('../src/core/validate');

const [dir = 'dist', copyTo] = process.argv.slice(2);
const format = (f) => (f.endsWith('.exe') ? 'exe' : f.endsWith('.pkg') ? null : f.split('.').pop().toLowerCase());
const files = fs.readdirSync(dir).filter((f) => /\.(exe|msi|AppImage|deb|rpm|dmg)$/.test(f));
const lines = [];
let bad = 0;
for (const f of files) {
  const file = path.join(dir, f);
  const result = validateArtifact(file, format(f));
  console.log(`${result.ok ? 'OK  ' : 'FAIL'} ${f}: ${result.message}`);
  if (!result.ok) { bad++; continue; }
  if (copyTo) {
    fs.mkdirSync(copyTo, { recursive: true });
    fs.copyFileSync(file, path.join(copyTo, f));
    lines.push(`${crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')}  ${f}`);
  }
}
if (copyTo && lines.length) fs.writeFileSync(path.join(copyTo, 'SHA256SUMS.txt'), `${lines.join('\n')}\n`);
if (!files.length || bad) process.exit(1);
