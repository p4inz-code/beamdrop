// Dual-Engine Persistent Studio Store (Atomic JSON default + optional Node SQLite WAL)
const fs = require('fs');
const path = require('path');
const os = require('os');

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizePlainObject(value) {
  if (Array.isArray(value)) return value.map(sanitizePlainObject);
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (DANGEROUS_KEYS.has(k)) continue;
    out[k] = sanitizePlainObject(v);
  }
  return out;
}

function tryLoadNodeSqlite() {
  try {
    return require('node:sqlite');
  } catch {
    return null;
  }
}

class StudioStore {
  constructor({
    appId,
    baseDir = path.join(os.homedir(), '.beam-studio'),
    schemaVersion = 1,
    mode = 'json', // 'json' | 'sqlite' | 'auto'
    debounceMs = 80,
    migrate = null
  } = {}) {
    if (!appId || typeof appId !== 'string') throw new Error('StudioStore requires appId');
    this.appId = appId.replace(/[^a-zA-Z0-9_-]/g, '');
    this.baseDir = path.resolve(baseDir);
    this.schemaVersion = schemaVersion;
    this.migrate = typeof migrate === 'function' ? migrate : null;
    this.debounceMs = Math.max(10, Number(debounceMs) || 80);
    this.jsonPath = path.join(this.baseDir, `${this.appId}-state.json`);
    this.bakPath = path.join(this.baseDir, `${this.appId}-state.json.bak`);
    this.dbPath = path.join(this.baseDir, `${this.appId}-state.sqlite`);
    this._timer = null;
    this._pendingData = null;
    this._sqlite = null;
    this._db = null;

    if (mode === 'sqlite' || mode === 'auto') {
      const sqliteMod = tryLoadNodeSqlite();
      if (sqliteMod && sqliteMod.DatabaseSync) {
        this._sqlite = sqliteMod;
        this.activeMode = 'sqlite';
      } else {
        this.activeMode = 'json';
      }
    } else {
      this.activeMode = 'json';
    }
  }

  _ensureDir() {
    if (fs.existsSync(this.baseDir)) {
      const st = fs.lstatSync(this.baseDir);
      if (st.isSymbolicLink() || !st.isDirectory()) {
        throw new Error('Refusing symlinked or non-directory StudioStore baseDir');
      }
      return;
    }
    fs.mkdirSync(this.baseDir, { recursive: true });
  }

  _assertNotSymlink(filePath) {
    if (!fs.existsSync(filePath)) return;
    const st = fs.lstatSync(filePath);
    if (st.isSymbolicLink()) {
      throw new Error(`Refusing symlinked state file: ${filePath}`);
    }
  }

  _initDb() {
    if (!this._sqlite) return null;
    if (this._db) return this._db;
    this._ensureDir();
    const db = new this._sqlite.DatabaseSync(this.dbPath);
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
    db.exec(`
      CREATE TABLE IF NOT EXISTS studio_kv (
        app_id TEXT PRIMARY KEY,
        schema_version INTEGER NOT NULL,
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
    this._db = db;
    return db;
  }

  load(defaultValue = {}) {
    if (this.activeMode === 'sqlite') {
      try {
        const db = this._initDb();
        const row = db.prepare('SELECT schema_version, payload FROM studio_kv WHERE app_id = ?').get(this.appId);
        if (row && row.payload) {
          const parsed = JSON.parse(row.payload);
          return sanitizePlainObject(parsed);
        }
      } catch {
        // Fall through to JSON backup if SQLite read fails
      }
    }

    for (const candidate of [this.jsonPath, this.bakPath]) {
      if (!fs.existsSync(candidate)) continue;
      try {
        this._assertNotSymlink(candidate);
        const raw = JSON.parse(fs.readFileSync(candidate, 'utf8'));
        if (raw && typeof raw === 'object' && raw.data !== undefined) {
          let clean = sanitizePlainObject(raw.data);
          if (this.migrate && Number(raw.schemaVersion) < this.schemaVersion) {
            clean = sanitizePlainObject(this.migrate(clean, Number(raw.schemaVersion) || 0));
          }
          return clean;
        }
        return sanitizePlainObject(raw);
      } catch {
        // Try .bak on corruption
      }
    }
    return sanitizePlainObject(defaultValue);
  }

  saveSync(data) {
    const clean = sanitizePlainObject(data);
    const envelope = {
      appId: this.appId,
      schemaVersion: this.schemaVersion,
      updatedAt: new Date().toISOString(),
      data: clean
    };

    if (this.activeMode === 'sqlite') {
      const db = this._initDb();
      db.prepare(`
        INSERT INTO studio_kv (app_id, schema_version, payload, updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(app_id) DO UPDATE SET
          schema_version = excluded.schema_version,
          payload = excluded.payload,
          updated_at = excluded.updated_at
      `).run(this.appId, this.schemaVersion, JSON.stringify(clean), envelope.updatedAt);
    }

    // Always keep atomic fsynced JSON mirror so studio profiles remain human-inspectable & portable
    this._ensureDir();
    this._assertNotSymlink(this.jsonPath);
    const tmpPath = `${this.jsonPath}.${process.pid}.${Date.now()}.tmp`;
    const fd = fs.openSync(tmpPath, 'w', 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify(envelope, null, 2), 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (fs.existsSync(this.jsonPath)) {
      try {
        fs.copyFileSync(this.jsonPath, this.bakPath);
      } catch {
        // Non-fatal backup copy failure
      }
    }
    fs.renameSync(tmpPath, this.jsonPath);
    return envelope;
  }

  scheduleSave(data) {
    this._pendingData = data;
    if (this._timer) return;
    this._timer = setTimeout(() => {
      this._timer = null;
      const payload = this._pendingData;
      this._pendingData = null;
      if (payload !== null && payload !== undefined) {
        try {
          this.saveSync(payload);
        } catch {
          // Swallow background write errors to protect UI loop
        }
      }
    }, this.debounceMs);
    if (typeof this._timer.unref === 'function') this._timer.unref();
  }

  flush() {
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }
    if (this._pendingData !== null && this._pendingData !== undefined) {
      const payload = this._pendingData;
      this._pendingData = null;
      return this.saveSync(payload);
    }
    return null;
  }

  close() {
    this.flush();
    if (this._db) {
      try {
        this._db.close();
      } catch {
        // ignore
      }
      this._db = null;
    }
  }
}

module.exports = { StudioStore, sanitizePlainObject, tryLoadNodeSqlite };
