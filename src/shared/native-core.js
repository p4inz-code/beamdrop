// Beam Native Core Bridge + Industry-Standard .mhl & .csv Proof-of-Delivery Manifests (v5.0.0)
// Resolves Rust sidecar ONLY from app-owned directories (never PATH or %TEMP%) and falls back cleanly to Node.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

function resolveOwnedSidecar() {
  const exeName = process.platform === 'win32' ? 'beam-core.exe' : 'beam-core';
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'native', exeName) : '',
    path.join(__dirname, '..', '..', 'native', 'bin', exeName)
  ].filter(Boolean);

  for (const cand of candidates) {
    try {
      const lst = fs.lstatSync(cand);
      if (lst.isSymbolicLink() || !lst.isFile()) continue;
      const manifestPath = path.join(path.dirname(cand), 'beam-core.sha256');
      if (fs.existsSync(manifestPath)) {
        const expected = fs.readFileSync(manifestPath, 'utf8').trim().toLowerCase().split(/\s+/)[0];
        const actual = crypto.createHash('sha256').update(fs.readFileSync(cand)).digest('hex').toLowerCase();
        if (!expected || expected !== actual) continue; // Reject tampered sidecar
      }
      return cand;
    } catch {}
  }
  return null;
}

function hashFileNode(filePath) {
  return new Promise((resolve, reject) => {
    const lst = fs.lstatSync(filePath);
    if (lst.isSymbolicLink() || !lst.isFile()) {
      return reject(new Error('Refusing symlink or non-file target'));
    }
    const sha = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath, { highWaterMark: 1024 * 1024 });
    stream.on('data', (chunk) => sha.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => {
      resolve({
        engine: 'node-fallback',
        sha256: sha.digest('hex'),
        xxhash64: null,
        size: lst.size
      });
    });
  });
}

async function hashFileFast(filePath) {
  const resolved = path.resolve(filePath);
  const lst = fs.lstatSync(resolved);
  if (lst.isSymbolicLink() || !lst.isFile()) {
    throw new Error(`Refusing symlink or non-file target: ${resolved}`);
  }
  const sidecar = resolveOwnedSidecar();
  if (sidecar) {
    try {
      const out = await new Promise((resolve, reject) => {
        execFile(sidecar, ['hash', resolved], { windowsHide: true, timeout: 60000 }, (err, stdout) => {
          if (err) reject(err);
          else resolve(JSON.parse(stdout));
        });
      });
      return { engine: 'rust-beam-core', ...out };
    } catch {
      // Seamless fallback to Node
    }
  }
  return await hashFileNode(resolved);
}

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeCsvCell(val) {
  let s = String(val ?? '');
  // Neutralize Excel/Sheets formula injection (=, +, -, @, \t, \r)
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function generateMhlXml(entries = [], { creator = 'BeamDrop v5.0.0 (P4inz Interactive Labs)' } = {}) {
  const now = new Date().toISOString();
  const rows = entries.map((e) => [
    '  <hash>',
    `    <file>${escapeXml(e.file)}</file>`,
    `    <size>${Number(e.size) || 0}</size>`,
    `    <sha256>${escapeXml(e.sha256)}</sha256>`,
    e.xxhash64 ? `    <xxhash64>${escapeXml(e.xxhash64)}</xxhash64>` : '',
    `    <hashdate>${escapeXml(e.hashdate || now)}</hashdate>`,
    '  </hash>'
  ].filter(Boolean).join('\n')).join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<hashlist version="1.1">',
    '  <creatorinfo>',
    `    <name>${escapeXml(creator)}</name>`,
    `    <startdate>${escapeXml(now)}</startdate>`,
    '  </creatorinfo>',
    rows,
    '</hashlist>'
  ].join('\n');
}

function generateProofCsv(entries = []) {
  const header = ['File', 'SizeBytes', 'SHA256', 'XXHash64', 'VerifiedAt'].map(escapeCsvCell).join(',');
  const lines = entries.map((e) => [
    e.file,
    Number(e.size) || 0,
    e.sha256 || '',
    e.xxhash64 || '',
    e.hashdate || new Date().toISOString()
  ].map(escapeCsvCell).join(','));
  return [header, ...lines].join('\n');
}

function toExtendedPath(filePath) {
  const resolved = path.resolve(filePath);
  if (process.platform === 'win32' && resolved.length >= 240 && !resolved.startsWith('\\\\?\\')) {
    if (resolved.startsWith('\\\\')) return `\\\\?\\UNC\\${resolved.slice(2)}`;
    return `\\\\?\\${resolved}`;
  }
  return resolved;
}

async function computeChunkManifest(filePath, chunkSize = 4 * 1024 * 1024) {
  const resolved = path.resolve(filePath);
  const lst = fs.lstatSync(resolved);
  if (lst.isSymbolicLink() || !lst.isFile()) {
    throw new Error(`Refusing symlink or non-file target: ${resolved}`);
  }
  const safeChunkSize = Math.max(64 * 1024, Math.min(64 * 1024 * 1024, Number(chunkSize) || 4 * 1024 * 1024));
  const sidecar = resolveOwnedSidecar();
  if (sidecar) {
    try {
      const out = await new Promise((resolve, reject) => {
        execFile(sidecar, ['verify-manifest', resolved, String(safeChunkSize)], { windowsHide: true, timeout: 60000 }, (err, stdout) => {
          if (err) reject(err);
          else resolve(JSON.parse(stdout));
        });
      });
      return { engine: 'rust-beam-core', ...out };
    } catch {
      // Seamless fallback to Node
    }
  }
  const fd = fs.openSync(toExtendedPath(resolved), 'r');
  try {
    const chunks = [];
    const buf = Buffer.allocUnsafe(safeChunkSize);
    let offset = 0;
    let index = 0;
    while (true) {
      const bytesRead = fs.readSync(fd, buf, 0, safeChunkSize, offset);
      if (bytesRead <= 0) break;
      const digest = crypto.createHash('sha256').update(buf.subarray(0, bytesRead)).digest('hex').slice(0, 16);
      chunks.push({ index, offset, size: bytesRead, sha256Prefix: digest });
      offset += bytesRead;
      index += 1;
    }
    return { engine: 'node-fallback', size: lst.size, chunkSize: safeChunkSize, chunks };
  } finally {
    fs.closeSync(fd);
  }
}

module.exports = {
  resolveOwnedSidecar,
  toExtendedPath,
  hashFileNode,
  hashFileFast,
  computeChunkManifest,
  escapeXml,
  escapeCsvCell,
  generateMhlXml,
  generateProofCsv
};
