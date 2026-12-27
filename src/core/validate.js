'use strict';
const fs = require('fs');

function head(file, length, position = 0) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(length);
    const n = fs.readSync(fd, buf, 0, length, position);
    return buf.subarray(0, n);
  } finally { fs.closeSync(fd); }
}

function inspectPE(file) {
  const mz = head(file, 64);
  if (mz.length < 64 || mz.toString('latin1', 0, 2) !== 'MZ') return null;
  const off = mz.readUInt32LE(60);
  const pe = head(file, 26, off);
  if (pe.length < 26 || pe.toString('latin1', 0, 4) !== 'PE\0\0') return null;
  const machine = pe.readUInt16LE(4);
  return { arch: { 0x8664: 'x64', 0x14c: 'x86', 0xaa64: 'arm64' }[machine] || `0x${machine.toString(16)}`, dll: Boolean(pe.readUInt16LE(22) & 0x2000) };
}

/** Structural check of an artifact. It proves the format, not that the program works. */
function validateArtifact(file, format) {
  const fail = (message) => ({ ok: false, message });
  if (!fs.existsSync(file)) return fail('Output file does not exist');
  const size = fs.statSync(file).size;
  if (size < 512) return fail(`Output is empty or truncated (${size} bytes)`);
  const magic = head(file, 16);
  const ok = (message) => ({ ok: true, message, size });
  const isElf = magic.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]));
  switch (format) {
    case 'exe': case 'exe-portable': case 'exe-setup': {
      const pe = inspectPE(file);
      if (!pe) return fail('Not a Windows PE executable');
      if (pe.dll) return fail('File is a DLL, not an executable');
      return ok(`Valid PE executable (${pe.arch})`);
    }
    case 'msi': return magic.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0])) ? ok('Valid MSI compound file') : fail('Not an MSI package');
    case 'appimage': return isElf && magic[8] === 0x41 && magic[9] === 0x49 ? ok('Valid AppImage') : fail('Not an AppImage');
    case 'bin': return isElf ? ok('Valid ELF executable') : fail('Not a Linux ELF executable');
    case 'deb': return magic.toString('latin1', 0, 8) === '!<arch>\n' && head(file, 80).includes('debian-binary') ? ok('Valid Debian package') : fail('Not a Debian package');
    case 'rpm': return magic.subarray(0, 4).equals(Buffer.from([0xed, 0xab, 0xee, 0xdb])) ? ok('Valid RPM package') : fail('Not an RPM package');
    case 'dmg': return head(file, 4, size - 512).toString('latin1') === 'koly' ? ok('Valid disk image') : fail('Not a DMG image');
    case 'pwa': return magic.toString('latin1', 0, 2) === 'PK' ? ok('Valid ZIP bundle') : fail('Not a ZIP bundle');
    default: return fail(`No validator for format "${format}"`);
  }
}

module.exports = { validateArtifact, inspectPE };
