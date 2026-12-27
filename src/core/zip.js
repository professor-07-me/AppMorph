'use strict';
const fs = require('fs');
const path = require('path');
const { pipeline } = require('stream/promises');
const { Transform } = require('stream');
const yauzl = require('yauzl');

const DEFAULT_LIMITS = {
  archiveBytes: 1024 ** 3,
  entries: 30000,
  totalBytes: 2 * 1024 ** 3,
  fileBytes: 700 * 1024 ** 2,
  ratio: 200,
  ratioFloor: 20 * 1024 ** 2,
  depth: 40,
};

class ZipError extends Error {
  constructor(message) { super(message); this.name = 'ZipError'; }
}

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;

/** Returns a safe relative path, or throws. */
function safeEntryPath(name, limits = DEFAULT_LIMITS) {
  if (name.includes('\0')) throw new ZipError('Archive path contains a NUL byte');
  const normal = name.replace(/\\/g, '/');
  if (normal.startsWith('/') || /^[a-zA-Z]:/.test(normal)) throw new ZipError(`Absolute path in archive: ${name}`);
  const parts = normal.split('/').filter((p) => p !== '' && p !== '.');
  if (parts.length > limits.depth) throw new ZipError(`Path nested too deeply: ${name}`);
  for (const part of parts) {
    if (part === '..') throw new ZipError(`Path traversal in archive: ${name}`);
    if (part.includes(':')) throw new ZipError(`Illegal character in archive path: ${name}`);
    if (RESERVED.test(part)) throw new ZipError(`Reserved Windows device name in archive: ${name}`);
  }
  return parts.join('/');
}

function openZip(file) {
  return new Promise((resolve, reject) => {
    // decodeStrings:false so that we apply our own path validation to raw names.
    yauzl.open(file, { lazyEntries: true, autoClose: true, decodeStrings: false, validateEntrySizes: true },
      (err, zip) => (err ? reject(new ZipError(`Not a valid ZIP archive: ${err.message}`)) : resolve(zip)));
  });
}

/** Extracts into destDir (must be empty or absent). The source archive is only read. */
async function extractZip(file, destDir, options = {}) {
  const limits = { ...DEFAULT_LIMITS, ...options };
  const stat = fs.statSync(file);
  if (stat.size > limits.archiveBytes) throw new ZipError('Archive is larger than the allowed size');
  fs.mkdirSync(destDir, { recursive: true });
  if (fs.readdirSync(destDir).length) throw new ZipError('Extraction folder is not empty');
  const zip = await openZip(file);
  const root = path.resolve(destDir);
  const files = [];
  let count = 0;
  let total = 0;

  await new Promise((resolve, reject) => {
    const fail = (e) => { zip.close(); reject(e instanceof ZipError ? e : new ZipError(e.message)); };
    zip.on('error', fail);
    zip.on('end', resolve);
    zip.on('entry', async (entry) => {
      try {
        if (++count > limits.entries) throw new ZipError('Archive has too many entries');
        const raw = entry.fileName.toString('utf8');
        const rel = safeEntryPath(raw, limits);
        const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
        if (mode === 0o120000) throw new ZipError(`Symbolic links are not allowed: ${raw}`);
        if (entry.generalPurposeBitFlag & 1) throw new ZipError('Encrypted archives are not supported');
        if (!rel || rel.startsWith('__MACOSX')) return zip.readEntry();
        const target = path.join(root, rel);
        if (!target.startsWith(root + path.sep)) throw new ZipError(`Path escapes extraction folder: ${raw}`);
        if (/[\\/]$/.test(raw)) { fs.mkdirSync(target, { recursive: true }); return zip.readEntry(); }
        const size = entry.uncompressedSize;
        if (size > limits.fileBytes) throw new ZipError(`File too large: ${rel}`);
        if (size > limits.ratioFloor && size / Math.max(entry.compressedSize, 1) > limits.ratio) {
          throw new ZipError(`Suspicious compression ratio (possible zip bomb): ${rel}`);
        }
        total += size;
        if (total > limits.totalBytes) throw new ZipError('Archive expands beyond the allowed size');
        fs.mkdirSync(path.dirname(target), { recursive: true });
        zip.openReadStream(entry, async (err, stream) => {
          if (err) return fail(err);
          let written = 0;
          const guard = new Transform({
            transform(chunk, _e, cb) {
              written += chunk.length;
              cb(written > size ? new ZipError(`Entry larger than declared: ${rel}`) : null, chunk);
            },
          });
          try {
            await pipeline(stream, guard, fs.createWriteStream(target, { flags: 'wx' }));
            files.push(rel);
            zip.readEntry();
          } catch (e) { fail(e); }
        });
      } catch (e) { fail(e); }
    });
    zip.readEntry();
  }).catch((e) => { fs.rmSync(destDir, { recursive: true, force: true }); throw e; });

  if (!files.length) throw new ZipError('Archive contains no files');
  return { files, entries: count, totalBytes: total };
}

/** Writes the contents of a folder to a ZIP file. */
function zipDirectory(dir, outFile, { prefix = '', filter = () => true } = {}) {
  const yazl = require('yazl');
  const zip = new yazl.ZipFile();
  const walk = (rel) => {
    for (const item of fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const child = rel ? `${rel}/${item.name}` : item.name;
      if (!filter(child, item)) continue;
      if (item.isDirectory()) walk(child);
      else if (item.isFile()) zip.addFile(path.join(dir, child), prefix + child);
    }
  };
  walk('');
  zip.end();
  return pipeline(zip.outputStream, fs.createWriteStream(outFile)).then(() => outFile);
}

module.exports = { extractZip, safeEntryPath, zipDirectory, ZipError, DEFAULT_LIMITS };
