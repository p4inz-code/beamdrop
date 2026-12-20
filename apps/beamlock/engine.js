// BeamLock Engine — Offline Binary Asset Lock, Shot-Safe Check-In & MHL/CSV Vault
const fs = require('fs');
const path = require('path');
const os = require('os');
const { resolveSafePath, sanitizeFilename } = require('../../src/security');
const { hashFileFast, generateMhlXml, generateProofCsv } = require('../../src/shared/native-core');

const MANIFEST_NAME = '.beamlock.json';
const MAX_SCAN_FILES = 2000;
const AUTO_LOCK_EXTS = new Set(['.uasset', '.umap', '.blend', '.psd', '.aep', '.prproj', '.drp']);

class BeamLockEngine {
  constructor({ workspaceDir = null, logger = null } = {}) {
    this.workspaceDir = workspaceDir ? path.resolve(workspaceDir) : null;
    this.logger = logger;
    this.locks = {};
    this.changelists = {};
    this.shelves = [];
    this.history = [];
    this.files = [];
    this._watcher = null;
    if (this.workspaceDir && fs.existsSync(this.workspaceDir)) {
      this.loadManifest();
    }
  }

  getManifestPath() {
    if (!this.workspaceDir) return null;
    return path.join(this.workspaceDir, MANIFEST_NAME);
  }

  setWorkspace(dir) {
    if (!dir || typeof dir !== 'string') throw new Error('Invalid workspace directory');
    const resolved = path.resolve(dir);
    const st = fs.lstatSync(resolved);
    if (!st.isDirectory() || st.isSymbolicLink()) {
      throw new Error('Workspace must be a real directory (not a symlink)');
    }
    this.workspaceDir = resolved;
    this.loadManifest();
    return this.scanWorkspace();
  }

  loadManifest() {
    const mp = this.getManifestPath();
    this.locks = {};
    this.history = [];
    if (!mp || !fs.existsSync(mp)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(mp, 'utf8'));
      if (raw && typeof raw === 'object') {
        if (raw.locks && typeof raw.locks === 'object' && !Array.isArray(raw.locks)) {
          for (const [k, v] of Object.entries(raw.locks)) {
            if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
            if (v && typeof v === 'object') this.locks[k] = v;
          }
        }
        if (Array.isArray(raw.history)) {
          this.history = raw.history.slice(0, 200);
        }
      }
    } catch (e) {
      this.logger?.logError?.('BeamLock manifest load failed', e);
    }
  }

  saveManifest() {
    const mp = this.getManifestPath();
    if (!mp) return;
    const payload = JSON.stringify({
      schema: 'beamlock.v1',
      updatedAt: new Date().toISOString(),
      locks: this.locks,
      changelists: this.changelists,
      shelves: this.shelves.slice(0, 50),
      history: this.history.slice(0, 200)
    }, null, 2);
    const tmp = `${mp}.tmp.${process.pid}`;
    fs.writeFileSync(tmp, payload, 'utf8');
    fs.renameSync(tmp, mp);
  }

  pruneExpiredLocks() {
    const now = Date.now();
    let changed = false;
    for (const [rel, lock] of Object.entries(this.locks)) {
      if (lock.expiresAt && Number(lock.expiresAt) > 0 && now > Number(lock.expiresAt)) {
        delete this.locks[rel];
        this.history.unshift({
          action: 'expire',
          relPath: rel,
          owner: lock.owner,
          at: new Date(now).toISOString()
        });
        changed = true;
      }
    }
    if (changed) this.saveManifest();
  }

  scanWorkspace() {
    if (!this.workspaceDir) return [];
    this.pruneExpiredLocks();
    const results = [];
    const walk = (dir, prefix = '') => {
      if (results.length >= MAX_SCAN_FILES) return;
      let entries = [];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        if (results.length >= MAX_SCAN_FILES) break;
        if (ent.name === MANIFEST_NAME || ent.name.startsWith('.beamlock.json.tmp') || ent.name === '.git' || ent.name === 'node_modules') continue;
        if (ent.isSymbolicLink()) continue;
        const full = path.join(dir, ent.name);
        const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
        if (ent.isDirectory()) {
          walk(full, rel);
        } else if (ent.isFile()) {
          try {
            const st = fs.lstatSync(full);
            if (st.isSymbolicLink()) continue;
            results.push({
              relPath: rel,
              name: ent.name,
              ext: path.extname(ent.name).toLowerCase(),
              size: st.size,
              mtimeMs: st.mtimeMs,
              lock: this.locks[rel] || null
            });
          } catch {}
        }
      }
    };
    walk(this.workspaceDir);
    this.files = results;
    return results;
  }

  _assertSafeRelFile(relPath) {
    if (!this.workspaceDir) throw new Error('No workspace selected');
    if (typeof relPath !== 'string' || !relPath.trim() || relPath.includes('\0')) {
      throw new Error('Invalid file path');
    }
    const cleanRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const full = resolveSafePath(this.workspaceDir, cleanRel);
    const st = fs.lstatSync(full);
    if (st.isSymbolicLink() || !st.isFile()) {
      throw new Error('Target must be a regular non-symlink file');
    }
    return { cleanRel, full, stat: st };
  }

  async acquireLock({ relPath, owner = os.userInfo().username, machine = os.hostname(), note = '', ttlMinutes = 0 } = {}) {
    this.pruneExpiredLocks();
    const { cleanRel, full, stat } = this._assertSafeRelFile(relPath);
    const cleanOwner = sanitizeFilename(String(owner || 'artist')).slice(0, 64) || 'artist';
    const existing = this.locks[cleanRel];
    if (existing && existing.owner !== cleanOwner) {
      throw new Error(`Locked by ${existing.owner} (${existing.machine})`);
    }
    const hashRes = await hashFileFast(full);
    const now = Date.now();
    const lockRecord = {
      relPath: cleanRel,
      owner: cleanOwner,
      machine: String(machine || os.hostname()).slice(0, 64),
      note: String(note || '').slice(0, 200),
      sha256: hashRes.sha256,
      size: stat.size,
      lockedAt: new Date(now).toISOString(),
      expiresAt: ttlMinutes > 0 ? now + Number(ttlMinutes) * 60000 : 0
    };
    this.locks[cleanRel] = lockRecord;
    this.history.unshift({ action: 'lock', relPath: cleanRel, owner: cleanOwner, sha256: hashRes.sha256, at: lockRecord.lockedAt });
    this.saveManifest();
    return lockRecord;
  }

  async releaseLock({ relPath, owner = os.userInfo().username, force = false } = {}) {
    const { cleanRel, full } = this._assertSafeRelFile(relPath);
    const existing = this.locks[cleanRel];
    if (!existing) return { ok: true, alreadyUnlocked: true };
    const cleanOwner = sanitizeFilename(String(owner || 'artist')).slice(0, 64) || 'artist';
    if (!force && existing.owner !== cleanOwner) {
      throw new Error(`Cannot unlock: owned by ${existing.owner}`);
    }
    const hashRes = await hashFileFast(full);
    delete this.locks[cleanRel];
    this.history.unshift({
      action: force ? 'force-unlock' : 'unlock',
      relPath: cleanRel,
      owner: cleanOwner,
      previousOwner: existing.owner,
      sha256: hashRes.sha256,
      at: new Date().toISOString()
    });
    this.saveManifest();
    return { ok: true, sha256: hashRes.sha256 };
  }

  async checkInFile({ relPath, owner = os.userInfo().username, note = '' } = {}) {
    const { cleanRel, full, stat } = this._assertSafeRelFile(relPath);
    const cleanOwner = sanitizeFilename(String(owner || 'artist')).slice(0, 64) || 'artist';
    const hashRes = await hashFileFast(full);
    const entry = {
      action: 'checkin',
      relPath: cleanRel,
      owner: cleanOwner,
      note: String(note || '').slice(0, 200),
      size: stat.size,
      sha256: hashRes.sha256,
      engine: hashRes.engine,
      at: new Date().toISOString()
    };
    this.history.unshift(entry);
    if (this.locks[cleanRel] && this.locks[cleanRel].owner === cleanOwner) {
      this.locks[cleanRel].sha256 = hashRes.sha256;
      this.locks[cleanRel].size = stat.size;
    }
    this.saveManifest();
    return entry;
  }

  async exportManifest(format = 'mhl') {
    const items = this.scanWorkspace();
    const hashed = [];
    for (const item of items.slice(0, 200)) {
      try {
        const full = resolveSafePath(this.workspaceDir, item.relPath);
        const h = await hashFileFast(full);
        hashed.push({ file: item.relPath, size: item.size, sha256: h.sha256, hashdate: new Date(item.mtimeMs).toISOString() });
      } catch {}
    }
    if (format === 'csv') return generateProofCsv(hashed);
    return generateMhlXml(hashed);
  }

  getState() {
    this.pruneExpiredLocks();
    return {
      workspaceDir: this.workspaceDir,
      files: this.files,
      locks: this.locks,
      changelists: this.changelists,
      shelves: this.shelves,
      history: this.history.slice(0, 50)
    };
  }

  createChangelist(name) {
    const clean = sanitizeFilename(String(name || '')).slice(0, 48) || 'Default Changelist';
    const id = `cl_${Date.now().toString(36)}`;
    this.changelists[id] = { id, name: clean, files: [], createdAt: new Date().toISOString() };
    this.saveManifest();
    return this.changelists[id];
  }

  assignToChangelist(relPath, changelistId) {
    const { cleanRel } = this._assertSafeRelFile(relPath);
    const cl = this.changelists[changelistId];
    if (!cl) throw new Error('Unknown changelist');
    if (!cl.files.includes(cleanRel)) cl.files.push(cleanRel);
    this.saveManifest();
    return cl;
  }

  async shelveChangelist(changelistId, owner = os.userInfo().username) {
    const cl = this.changelists[changelistId];
    if (!cl) throw new Error('Unknown changelist');
    const items = [];
    for (const rel of cl.files) {
      try {
        const { cleanRel, full, stat } = this._assertSafeRelFile(rel);
        const h = await hashFileFast(full);
        items.push({ relPath: cleanRel, size: stat.size, sha256: h.sha256 });
      } catch {}
    }
    const shelf = { id: `sh_${Date.now().toString(36)}`, changelistId, name: cl.name, owner, items, shelvedAt: new Date().toISOString() };
    this.shelves.unshift(shelf);
    this.saveManifest();
    return shelf;
  }

  startAutoLockWatcher({ owner = os.userInfo().username } = {}) {
    if (!this.workspaceDir) throw new Error('No workspace selected');
    this.stopAutoLockWatcher();
    this._watcher = fs.watch(this.workspaceDir, { recursive: false }, (_ev, filename) => {
      if (!filename) return;
      const ext = path.extname(filename).toLowerCase();
      if (!AUTO_LOCK_EXTS.has(ext)) return;
      this.acquireLock({ relPath: filename, owner, note: 'Auto-locked on modify' }).catch(() => {});
    });
    return { watching: true };
  }

  stopAutoLockWatcher() {
    if (this._watcher) {
      this._watcher.close();
      this._watcher = null;
    }
  }
}

module.exports = { BeamLockEngine, AUTO_LOCK_EXTS };
