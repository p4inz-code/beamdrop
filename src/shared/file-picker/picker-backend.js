// Custom P4inz File & Folder Picker Backend (v5.0.0)
// Async paginated directory listing (max 2,000 entries/page), UNC/mapped drive support, symlink-safe.
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');

const MAX_PAGE_ENTRIES = 2000;

function getQuickPlaces() {
  const home = os.homedir();
  const places = [
    { label: 'Home', path: home },
    { label: 'Desktop', path: path.join(home, 'Desktop') },
    { label: 'Downloads', path: path.join(home, 'Downloads') },
    { label: 'Documents', path: path.join(home, 'Documents') },
    { label: 'Videos', path: path.join(home, 'Videos') }
  ].filter((p) => fs.existsSync(p.path));

  if (process.platform === 'win32') {
    for (const letter of ['C', 'D', 'E', 'F', 'G', 'Z']) {
      const drive = `${letter}:\\`;
      if (fs.existsSync(drive)) places.push({ label: `Drive ${letter}:`, path: drive });
    }
  } else {
    places.push({ label: 'Root /', path: '/' });
  }
  return places;
}

async function listDirectoryPaginated(targetDir, { page = 0, limit = MAX_PAGE_ENTRIES, query = '', foldersOnly = false } = {}) {
  const raw = String(targetDir || os.homedir()).trim();
  if (!raw || raw.includes('\0')) throw new Error('Invalid directory path');
  const resolved = path.resolve(raw);
  const lst = await fsp.lstat(resolved);
  if (lst.isSymbolicLink() || !lst.isDirectory()) {
    throw new Error('Target is not a readable non-symlink directory');
  }

  const safeLimit = Math.min(MAX_PAGE_ENTRIES, Math.max(1, Number(limit) || MAX_PAGE_ENTRIES));
  const safePage = Math.max(0, Number(page) || 0);
  const q = String(query || '').trim().toLowerCase();

  const dirents = await fsp.readdir(resolved, { withFileTypes: true });
  const filtered = [];

  for (const ent of dirents) {
    if (ent.isSymbolicLink()) continue; // Never follow symlinks / junctions
    const isDir = ent.isDirectory();
    if (foldersOnly && !isDir) continue;
    if (q && !ent.name.toLowerCase().includes(q)) continue;
    filtered.push({
      name: ent.name,
      path: path.join(resolved, ent.name),
      isDirectory: isDir
    });
  }

  filtered.sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  const start = safePage * safeLimit;
  const items = filtered.slice(start, start + safeLimit);
  const parentDir = path.dirname(resolved);

  return {
    cwd: resolved,
    parent: parentDir !== resolved ? parentDir : null,
    totalCount: filtered.length,
    page: safePage,
    hasMore: start + safeLimit < filtered.length,
    items
  };
}

async function createSubfolderSafe(parentDir, folderName) {
  const cleanName = String(folderName || '').trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '');
  if (!cleanName || cleanName === '.' || cleanName === '..') {
    throw new Error('Invalid folder name');
  }
  const resolvedParent = path.resolve(parentDir);
  const lst = await fsp.lstat(resolvedParent);
  if (lst.isSymbolicLink() || !lst.isDirectory()) {
    throw new Error('Parent is not a valid directory');
  }
  const dest = path.join(resolvedParent, cleanName);
  await fsp.mkdir(dest, { recursive: false });
  return { ok: true, path: dest };
}

module.exports = { getQuickPlaces, listDirectoryPaginated, createSubfolderSafe, MAX_PAGE_ENTRIES };
