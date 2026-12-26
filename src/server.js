// BeamDrop — Copyright (C) 2026 Atharva Patil (p4inz-code) | https://github.com/p4inz-code/beamdrop
// Licensed under GNU GPL-3.0-or-later. See LICENSE and NOTICE for details.

const http = require('http');
const https = require('https');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { EventEmitter } = require('events');
const { Transform } = require('stream');
const { WebSocketServer } = require('ws');
const archiver = require('archiver');
const QRCode = require('qrcode');
const {
  sanitizeFilename,
  resolveSafePath,
  generatePin,
  generateToken,
  timingSafeEqualStr,
  PinRateLimiter
} = require('./security');
const { sanitizeSlug, sanitizeCreatorLinks } = require('./settings');
const { MeshDiscovery } = require('./shared/mesh');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.pdf': 'application/pdf',
  '.zip': 'application/zip',
  '.txt': 'text/plain; charset=utf-8'
};

function getMimeType(filename) {
  const ext = path.extname(filename).toLowerCase();
  return MIME_TYPES[ext] || 'application/octet-stream';
}

function parseCookies(cookieHeader = '') {
  const cookies = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const key = part.slice(0, idx).trim();
      const val = part.slice(idx + 1).trim();
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        req.destroy();
        reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        if (!raw.trim()) return resolve({});
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return reject(Object.assign(new Error('Expected JSON object'), { statusCode: 400 }));
        }
        const safeObj = {};
        for (const [k, v] of Object.entries(parsed)) {
          if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
          safeObj[k] = v;
        }
        resolve(safeObj);
      } catch {
        reject(Object.assign(new Error('Invalid JSON'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, data, extraHeaders = {}) {
  if (res.headersSent || res.writableEnded) return;
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function toLongPath(p) {
  if (process.platform === 'win32' && p.length >= 240 && !p.startsWith('\\\\?\\')) {
    return `\\\\?\\${path.resolve(p)}`;
  }
  return p;
}

function detectFfmpegInfo() {
  return new Promise((resolve) => {
    execFile('ffmpeg', ['-hide_banner', '-encoders'], { timeout: 2500 }, (err, stdout = '') => {
      if (err) {
        return execFile('ffmpeg', ['-version'], { timeout: 2000 }, (vErr) => {
          resolve({ available: !vErr, hwEncoder: vErr ? null : 'libx264' });
        });
      }
      const out = String(stdout);
      let hwEncoder = 'libx264';
      if (/\bh264_nvenc\b/.test(out)) hwEncoder = 'h264_nvenc';
      else if (/\bh264_qsv\b/.test(out)) hwEncoder = 'h264_qsv';
      else if (/\bh264_amf\b/.test(out)) hwEncoder = 'h264_amf';
      resolve({ available: true, hwEncoder });
    });
  });
}

function computeFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const s = fs.createReadStream(toLongPath(filePath), { highWaterMark: 1024 * 1024 });
    s.on('data', (d) => hash.update(d));
    s.on('end', () => resolve(hash.digest('hex')));
    s.on('error', reject);
  });
}

const MAX_CONCURRENT_UPLOADS = 32;
const MAX_PENDING_CHALLENGES = 50;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MAX_ACTIVE_SESSIONS = 128;

class BeamDropServer extends EventEmitter {
  constructor(options = {}) {
    super();
    this.port = options.port ?? 5050;
    this.host = options.host ?? '0.0.0.0';
    this.saveDir = options.saveDir;
    this.mobileDir = options.mobileDir || path.join(__dirname, 'mobile');
    this.trustedStorePath = options.trustedStorePath || null;
    this.tlsOptions = options.tlsOptions ? { minVersion: 'TLSv1.2', ...options.tlsOptions } : null;
    this.logger = options.logger || null;
    this.ffmpegRemux = Boolean(options.ffmpegRemux);
    this.ffmpegAvailable = false;
    this.ffmpegHwEncoder = null;
    this.maxFileSize = options.maxFileSize ?? 1024 * 1024 * 1024 * 1024; // 1 TB
    this.requireApproval = options.requireApproval ?? true;
    this.roomMode = Boolean(options.roomMode);
    this.collectMode = Boolean(options.collectMode);
    this.readOnlyRoom = Boolean(options.readOnlyRoom);
    this.disablePin = Boolean(options.disablePin);
    this.shareExpiryMinutes = Number(options.shareExpiryMinutes) || 0;
    this.watchDir = options.watchDir || '';
    this.watchSyncMode = Boolean(options.watchSyncMode);
    this.oneTimeShare = Boolean(options.oneTimeShare);
    this.maxDownloads = [0, 1, 5].includes(Number(options.maxDownloads)) ? Number(options.maxDownloads) : 0;
    this.duplicatePolicy = ['rename', 'overwrite', 'skip'].includes(options.duplicatePolicy) ? options.duplicatePolicy : 'rename';
    this.instantOpen = Boolean(options.instantOpen);
    this.lowMemoryMode = Boolean(options.lowMemoryMode);
    this.locale = ['en', 'es', 'hi', 'ar', 'fr', 'de', 'pt', 'ja', 'ko', 'zh', 'ru', 'id'].includes(options.locale) ? options.locale : 'en';
    this.transferSpeedLimit = [0, 10, 25].includes(Number(options.transferSpeedLimit)) ? Number(options.transferSpeedLimit) : 0;
    this.roomTitle = typeof options.roomTitle === 'string' ? options.roomTitle.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 48) : '';
    this.studioBrandName = typeof options.studioBrandName === 'string' ? options.studioBrandName.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 48) : '';
    this.studioWatermark = typeof options.studioWatermark === 'string' ? options.studioWatermark.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 48) : '';
    this.studioBadgePoweredBy = options.studioBadgePoweredBy !== false;
    this.customSlug = sanitizeSlug(options.customSlug || '');
    this.creatorLinks = sanitizeCreatorLinks(options.creatorLinks || []);
    this.captureProtected = Boolean(options.captureProtected);
    this.roomBroadcast = null;

    this.pin = options.pin || generatePin();
    this.qrSecret = crypto.randomBytes(16).toString('hex');
    this.rateLimiter = new PinRateLimiter({
      maxAttempts: options.maxPinAttempts ?? 5,
      windowMs: 60_000,
      lockoutMs: 120_000
    });

    this.sessions = new Map();
    this.localPreviewToken = generateToken();
    this.challenges = new Map();
    this.trustedDevices = new Map(); // id -> { id, deviceName, trustKey, createdAt }
    this.sharedItems = new Map();
    this.sharedByPath = new Map(); // filePath -> id (O(1) dedup)
    this.uploads = new Map();
    this.reservedPaths = new Set();
    this.clipboard = [];
    this.wsClients = new Set();
    this.thumbCache = new Map(); // id -> { buf, contentType } (bounded LRU)

    this.httpServer = null;
    this.wss = null;
    this.cleanupTimer = null;
    this.mesh = new MeshDiscovery({ app: 'beamdrop', port: this.port, airgapMode: Boolean(options.airgapMode) });
  }

  async init() {
    await fsp.mkdir(this.saveDir, { recursive: true });
    await fsp.mkdir(this.getTempDir(), { recursive: true });
    await this.loadTrustedDevices();
    const ffInfo = await detectFfmpegInfo();
    this.ffmpegAvailable = ffInfo.available;
    this.ffmpegHwEncoder = ffInfo.hwEncoder;
    this.logger?.info('Server', `Initialized (ffmpeg=${this.ffmpegAvailable}, encoder=${this.ffmpegHwEncoder || 'none'})`);
    // Restore valid resumable .part + .meta.json pairs; clean orphaned or expired temp files
    try {
      const tmpDir = this.getTempDir();
      const entries = await fsp.readdir(tmpDir);
      const validIds = new Set();
      const now = Date.now();
      for (const name of entries) {
        if (!name.endsWith('.meta.json')) continue;
        const metaPath = path.join(tmpDir, name);
        try {
          const meta = JSON.parse(await fsp.readFile(metaPath, 'utf8'));
          const ageMs = now - Number(meta.lastActivityAt || meta.startedAt || 0);
          const partName = `${meta.id}.part`;
          const partPath = resolveSafePath(tmpDir, partName);
          if (
            meta.id &&
            meta.fingerprint &&
            Number.isInteger(meta.totalSize) &&
            meta.totalSize > 0 &&
            ageMs >= 0 &&
            ageMs < 24 * 60 * 60 * 1000 &&
            fs.existsSync(partPath)
          ) {
            const dest = await this.resolveUniqueDestination(meta.filename || 'upload.bin');
            this.uploads.set(meta.id, {
              id: meta.id,
              fingerprint: String(meta.fingerprint).slice(0, 128),
              filename: dest.filename,
              finalPath: dest.fullPath,
              tempPath: partPath,
              metaPath,
              fh: null,
              totalSize: meta.totalSize,
              chunkSize: Number(meta.chunkSize) || 8 * 1024 * 1024,
              totalChunks: Number(meta.totalChunks) || 1,
              receivedChunks: new Set(Array.isArray(meta.receivedChunks) ? meta.receivedChunks : []),
              receivedBytes: Number(meta.receivedBytes) || 0,
              startedAt: Number(meta.startedAt) || now,
              lastActivityAt: Number(meta.lastActivityAt) || now,
              lastEmitAt: 0,
              deviceName: String(meta.deviceName || 'Phone'),
              writing: Promise.resolve()
            });
            validIds.add(partName);
            validIds.add(name);
          }
        } catch {
          // corrupt meta; will be cleaned below
        }
      }
      for (const name of entries) {
        if ((name.endsWith('.part') || name.endsWith('.meta.json')) && !validIds.has(name)) {
          await fsp.rm(path.join(tmpDir, name), { force: true }).catch(() => {});
        }
      }
    } catch {
      // ignore
    }
  }

  getTempDir() {
    return path.join(this.saveDir, '.beamdrop_tmp');
  }

  async setSaveDir(newDir) {
    this.saveDir = newDir;
    await this.init();
    this.emit('state:changed');
  }

  async loadTrustedDevices() {
    if (!this.trustedStorePath) return;
    try {
      const raw = await fsp.readFile(this.trustedStorePath, 'utf8');
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        for (const d of list) {
          if (d && d.id && d.trustKey) this.trustedDevices.set(d.id, d);
        }
      }
    } catch {
      // ignore if file does not exist yet
    }
  }

  async saveTrustedDevices() {
    if (!this.trustedStorePath) return;
    try {
      await fsp.mkdir(path.dirname(this.trustedStorePath), { recursive: true });
      const data = JSON.stringify(Array.from(this.trustedDevices.values()), null, 2);
      await fsp.writeFile(this.trustedStorePath, data, 'utf8');
    } catch {
      // ignore
    }
  }

  getTrustedDevices() {
    return Array.from(this.trustedDevices.values()).map((d) => ({
      id: d.id,
      deviceName: d.deviceName,
      createdAt: d.createdAt
    }));
  }

  async revokeTrustedDevice(id) {
    if (this.trustedDevices.delete(id)) {
      await this.saveTrustedDevices();
      this.emit('state:changed');
      return true;
    }
    return false;
  }

  regeneratePin() {
    this.pin = generatePin();
    this.qrSecret = crypto.randomBytes(16).toString('hex');
    for (const ch of this.challenges.values()) {
      if (ch.status === 'pending') ch.status = 'rejected';
    }
    this.emit('state:changed');
    return this.pin;
  }

  setRequireApproval(enabled) {
    this.requireApproval = Boolean(enabled);
    this.emit('state:changed');
  }

  setRoomMode(enabled) {
    this.roomMode = Boolean(enabled);
    this.emit('state:changed');
  }

  setOneTimeShare(enabled) {
    this.oneTimeShare = Boolean(enabled);
    this.emit('state:changed');
  }

  async getWellbeingReport() {
    let storageWritable = false;
    let freeBytes = null;
    try {
      await fsp.mkdir(this.saveDir, { recursive: true });
      await fsp.access(this.saveDir, fs.constants.W_OK);
      storageWritable = true;
      if (typeof fsp.statfs === 'function') {
        const st = await fsp.statfs(this.saveDir);
        freeBytes = Number(st.bavail) * Number(st.bsize);
      }
    } catch {
      storageWritable = false;
    }

    const lowDisk = freeBytes !== null && freeBytes < 2 * 1024 * 1024 * 1024;
    const listening = Boolean(this.httpServer && this.httpServer.listening);
    const rssMb = Math.round(process.memoryUsage().rss / (1024 * 1024));

    return {
      ok: listening && storageWritable && !lowDisk,
      timestamp: Date.now(),
      server: {
        ok: listening,
        port: this.port,
        https: Boolean(this.tlsOptions),
        activeSessions: this.sessions.size,
        maxSessions: MAX_ACTIVE_SESSIONS,
        roomMode: this.roomMode
      },
      storage: {
        ok: storageWritable && !lowDisk,
        writable: storageWritable,
        lowDisk,
        freeBytes
      },
      uploads: {
        ok: this.uploads.size < MAX_CONCURRENT_UPLOADS,
        active: this.uploads.size,
        max: MAX_CONCURRENT_UPLOADS
      },
      ffmpeg: {
        available: this.ffmpegAvailable
      },
      memory: {
        rssMb
      }
    };
  }

  revokeSessionById(sessionId) {
    for (const [token, s] of this.sessions.entries()) {
      if (s.id === sessionId) {
        this.sessions.delete(token);
        for (const ws of this.wsClients) {
          if (ws._bdSessionId === sessionId) {
            try {
              ws.send(JSON.stringify({ type: 'session:revoked' }));
              ws.close(4001, 'Session revoked');
            } catch {
              // ignore
            }
          }
        }
        this.emit('sessions:changed', this.getActiveSessions());
        return true;
      }
    }
    return false;
  }

  revokeAllSessions() {
    this.sessions.clear();
    this.challenges.clear();
    for (const ws of this.wsClients) {
      try {
        ws.send(JSON.stringify({ type: 'session:revoked' }));
        ws.close(4001, 'Session revoked');
      } catch {
        // ignore
      }
    }
    this.emit('sessions:changed', []);
  }

  approveChallenge(challengeId, allow, trust = false) {
    const ch = this.challenges.get(challengeId);
    if (!ch || ch.status !== 'pending') return false;

    if (allow) {
      if (this.sessions.size >= MAX_ACTIVE_SESSIONS) {
        const oldestKey = this.sessions.keys().next().value;
        if (oldestKey) this.sessions.delete(oldestKey);
      }
      const token = generateToken();
      const sessionId = crypto.randomUUID();
      ch.status = 'approved';
      ch.token = token;
      if (trust) {
        const trustKey = generateToken();
        const trustedId = crypto.randomUUID();
        this.trustedDevices.set(trustedId, {
          id: trustedId,
          deviceName: ch.deviceName,
          trustKey,
          createdAt: Date.now()
        });
        ch.trustKey = trustKey;
        this.saveTrustedDevices();
        this.emit('state:changed');
      }
      this.sessions.set(token, {
        id: sessionId,
        token,
        uaHash: ch.uaHash || '',
        deviceName: ch.deviceName,
        ip: ch.ip,
        createdAt: Date.now()
      });
      this.emit('sessions:changed', this.getActiveSessions());
    } else {
      ch.status = 'rejected';
    }
    return true;
  }

  getActiveSessions() {
    return Array.from(this.sessions.values()).map((s) => ({
      id: s.id,
      deviceName: s.deviceName,
      ip: s.ip,
      createdAt: s.createdAt
    }));
  }

  async addSharedPaths(filePaths, source = 'pc') {
    const added = [];
    for (const rawPath of filePaths) {
      try {
        const resolved = path.resolve(rawPath);
        const stat = await fsp.stat(resolved);
        const name = path.basename(resolved);

        const existingId = this.sharedByPath.get(resolved);
        if (existingId && this.sharedItems.has(existingId)) {
          added.push(this.sharedItems.get(existingId));
          continue;
        }

        const id = crypto.randomUUID();
        const item = {
          id,
          name,
          filePath: resolved,
          size: stat.isDirectory() ? 0 : stat.size,
          mimeType: stat.isDirectory() ? 'inode/directory' : getMimeType(name),
          isDirectory: stat.isDirectory(),
          source,
          addedAt: Date.now(),
          expiresAt: this.shareExpiryMinutes > 0 ? Date.now() + this.shareExpiryMinutes * 60_000 : null
        };
        this.sharedItems.set(id, item);
        this.sharedByPath.set(resolved, id);
        added.push(item);
      } catch {
        // skip inaccessible paths
      }
    }
    if (added.length > 0) {
      this.broadcast('files:updated', this.getPublicFileList());
      this.emit('files:changed', this.getPublicFileList());
    }
    return added;
  }

  removeSharedItem(id) {
    const item = this.sharedItems.get(id);
    if (item) {
      this.sharedItems.delete(id);
      this.sharedByPath.delete(item.filePath);
      this.broadcast('files:updated', this.getPublicFileList());
      this.emit('files:changed', this.getPublicFileList());
      return true;
    }
    return false;
  }

  clearSharedItems() {
    this.sharedItems.clear();
    this.sharedByPath.clear();
    this.broadcast('files:updated', []);
    this.emit('files:changed', []);
  }

  async pruneMissingSharedItems() {
    let changed = false;
    const now = Date.now();
    const entries = Array.from(this.sharedItems.entries());
    await Promise.all(
      entries.map(async ([id, item]) => {
        if (item.expiresAt && now >= item.expiresAt) {
          this.sharedItems.delete(id);
          this.sharedByPath.delete(item.filePath);
          changed = true;
          return;
        }
        try {
          await fsp.access(toLongPath(item.filePath));
        } catch {
          this.sharedItems.delete(id);
          this.sharedByPath.delete(item.filePath);
          changed = true;
        }
      })
    );
    if (changed) {
      this.broadcast('files:updated', this.getPublicFileList());
      this.emit('files:changed', this.getPublicFileList());
    }
    return changed;
  }

  setReadOnlyRoom(enabled) {
    this.readOnlyRoom = Boolean(enabled);
    this.emit('state:changed');
  }

  setDisablePin(enabled) {
    this.disablePin = Boolean(enabled);
    this.emit('state:changed');
  }

  setShareExpiryMinutes(mins) {
    const n = Number(mins);
    this.shareExpiryMinutes = [0, 15, 60].includes(n) ? n : 0;
    this.emit('state:changed');
  }

  setWatchSync(watchDir, enabled) {
    this.watchDir = watchDir || '';
    this.watchSyncMode = Boolean(enabled);
    this.emit('state:changed');
  }

  getPublicFileList() {
    if (this.collectMode) return [];
    const now = Date.now();
    const RISKY_EXTS = new Set(['.exe', '.msi', '.bat', '.cmd', '.ps1', '.vbs', '.sh', '.dmg', '.appimage', '.scr', '.pif', '.com']);
    return Array.from(this.sharedItems.values())
      .filter((item) => !item.expiresAt || item.expiresAt > now)
      .map((item) => ({
        id: item.id,
        name: item.name,
        size: item.size,
        mimeType: item.mimeType,
        isDirectory: item.isDirectory,
        isRisky: !item.isDirectory && RISKY_EXTS.has(path.extname(item.name || '').toLowerCase()),
        source: item.source,
        addedAt: item.addedAt,
        downloadCount: item.downloadCount || 0,
        expiresAt: item.expiresAt || null
      }));
  }

  pruneExpiredClipboard() {
    const now = Date.now();
    const before = this.clipboard.length;
    this.clipboard = this.clipboard.filter((e) => !e.expiresAt || e.expiresAt > now);
    if (this.clipboard.length !== before) {
      this.broadcast('clipboard:updated', this.clipboard);
      this.emit('clipboard:changed', this.clipboard);
    }
    return this.clipboard;
  }

  addClipboardEntry(text, from = 'PC', burnAfterSec = 0) {
    if (typeof text !== 'string' || !text.trim()) return null;
    const burn = Number(burnAfterSec) > 0 ? Math.min(Math.max(Number(burnAfterSec), 1), 3600) : 0;
    const entry = {
      id: crypto.randomUUID(),
      text: text.slice(0, 65536),
      from: sanitizeFilename(String(from)).slice(0, 40),
      timestamp: Date.now(),
      expiresAt: burn > 0 ? Date.now() + burn * 1000 : null
    };
    this.clipboard.unshift(entry);
    if (this.clipboard.length > 200) this.clipboard.length = 200;
    if (burn > 0) {
      const t = setTimeout(() => this.pruneExpiredClipboard(), burn * 1000 + 25);
      t.unref?.();
    }
    this.broadcast('clipboard:updated', this.clipboard);
    this.emit('clipboard:changed', this.clipboard);
    return entry;
  }

  panicLock() {
    this.sessions.clear();
    this.challenges.clear();
    this.pin = generatePin();
    this.qrSecret = crypto.randomBytes(16).toString('hex');
    for (const ws of this.wsClients) {
      try {
        ws.send(JSON.stringify({ type: 'session:revoked', reason: 'panic_lock' }));
        ws.close(1008, 'Panic lock activated');
      } catch {
        // ignore
      }
    }
    this.wsClients.clear();
    this.logger?.warn('Security', 'Panic lock triggered: all sessions revoked, PIN & QR secret rotated');
    this.emit('sessions:changed', []);
    this.emit('state:changed');
    return true;
  }

  broadcastState() {
    this.broadcast('state:updated', {
      locale: this.locale,
      roomTitle: this.roomTitle,
      studioBrandName: this.studioBrandName,
      studioWatermark: this.studioWatermark,
      studioBadgePoweredBy: this.studioBadgePoweredBy,
      customSlug: this.customSlug,
      creatorLinks: this.creatorLinks,
      readOnlyRoom: this.readOnlyRoom,
      collectMode: this.collectMode,
      roomPush: this.roomBroadcast
    });
  }

  isLoopbackIp(ip) {
    const clean = String(ip || '').trim();
    return clean === '127.0.0.1' || clean === '::1' || clean === '::ffff:127.0.0.1';
  }

  serveObsDock(res) {
    const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>BeamDrop OBS Dock</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:Inter,system-ui,sans-serif;background:#0b0b0e;color:#f3f3f1;padding:12px;font-size:13px}
  .card{background:#121217;border:1px solid #232329;border-radius:8px;padding:12px}
  .top{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px}
  .brand{font-weight:600;font-size:13px;display:flex;align-items:center;gap:7px}
  .dot{width:8px;height:8px;border-radius:50%;background:#22c55e}
  .shield{font-family:monospace;font-size:11px;padding:2px 7px;border-radius:999px;background:rgba(59,130,246,.16);color:#60a5fa}
  .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;text-align:center}
  .stat{background:#18181d;border:1px solid #232329;border-radius:6px;padding:8px 4px}
  .val{font-family:monospace;font-size:16px;font-weight:700}
  .lbl{font-size:11px;color:#9b9ba4;margin-top:2px}
</style></head><body>
<div class="card">
  <div class="top">
    <div class="brand"><span class="dot"></span><span>BeamDrop</span></div>
    <span class="shield" id="shield">Shield: OFF</span>
  </div>
  <div class="grid">
    <div class="stat"><div class="val" id="guests">0</div><div class="lbl">Guests</div></div>
    <div class="stat"><div class="val" id="files">0</div><div class="lbl">Shared</div></div>
    <div class="stat"><div class="val" id="active">0</div><div class="lbl">Active</div></div>
  </div>
</div>
<script>
  async function poll(){
    try{
      const r=await fetch('/api/dock');
      if(!r.ok)return;
      const d=await r.json();
      document.getElementById('guests').textContent=String(d.guests||0);
      document.getElementById('files').textContent=String(d.sharedCount||0);
      document.getElementById('active').textContent=String(d.activeTransfers||0);
      document.getElementById('shield').textContent=d.captureProtected?'Shield: ON':'Shield: OFF';
    }catch{}
  }
  poll();
  setInterval(poll,2000);
</script></body></html>`;
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'self' 'unsafe-inline'; connect-src 'self';"
    });
    res.end(html);
  }

  pushRoomBroadcast({ title = '', url = '', fileId = '' } = {}) {
    let cleanTitle = typeof title === 'string' ? title.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 100) : '';
    let cleanUrl = '';
    if (fileId && this.sharedItems.has(fileId)) {
      const item = this.sharedItems.get(fileId);
      cleanTitle = cleanTitle || item.name;
      cleanUrl = `/api/files/${encodeURIComponent(fileId)}/download`;
    } else if (typeof url === 'string' && /^(https?:\/\/|\/api\/)/i.test(url.trim())) {
      cleanUrl = url.trim().slice(0, 512);
    }
    if (!cleanTitle && !cleanUrl) return { ok: false, error: 'Nothing to broadcast' };
    this.roomBroadcast = {
      id: crypto.randomUUID(),
      title: cleanTitle || cleanUrl,
      url: cleanUrl,
      fileId: fileId && this.sharedItems.has(fileId) ? fileId : '',
      createdAt: Date.now()
    };
    this.broadcast('room:push', this.roomBroadcast);
    return { ok: true, push: this.roomBroadcast };
  }

  async getQrDataUrl(url) {
    return QRCode.toDataURL(url, {
      errorCorrectionLevel: 'Q',
      width: 280,
      margin: 2,
      color: { dark: '#090d14', light: '#ffffff' }
    });
  }

  getTokenFromRequest(req) {
    const auth = req.headers.authorization;
    if (auth && auth.startsWith('Bearer ')) {
      return auth.slice(7).trim();
    }
    const cookie = parseCookies(req.headers.cookie).bd_token;
    if (cookie) return cookie;
    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const qToken = url.searchParams.get('token');
      if (qToken) return qToken;
    } catch {
      // ignore
    }
    return null;
  }

  getUaHash(req) {
    const ua = req.headers['user-agent'] || '';
    return crypto.createHash('sha256').update(ua).digest('hex').slice(0, 16);
  }

  authenticateRequest(req) {
    const token = this.getTokenFromRequest(req);
    if (!token) return null;
    if (timingSafeEqualStr(token, this.localPreviewToken)) {
      const ip = req.socket?.remoteAddress || '';
      const isLoopback = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
      const reqUrl = (req.url || '').split('?')[0];
      if (!isLoopback || req.method !== 'GET' || !/^\/api\/files\/[^/]+\/(stream|subtitles|remux)$/.test(reqUrl)) {
        return null;
      }
      return { id: 'local-pc', token, deviceName: 'PC Preview', ip: '127.0.0.1' };
    }
    const session = this.sessions.get(token);
    if (!session) return null;
    if (session.uaHash && session.uaHash !== this.getUaHash(req)) {
      return null;
    }
    return session;
  }

  validateSameOrigin(req) {
    const origin = req.headers.origin;
    if (!origin) return true;
    try {
      const originHost = new URL(origin).host;
      return originHost === req.headers.host;
    } catch {
      return false;
    }
  }

  broadcast(type, payload) {
    const msg = JSON.stringify({ type, payload });
    for (const ws of this.wsClients) {
      if (ws.readyState === 1) {
        ws.send(msg);
      }
    }
  }

  async resolveUniqueDestination(filename, deviceName = '') {
    const clean = sanitizeFilename(filename);
    const ext = path.extname(clean);
    const stem = path.basename(clean, ext);
    let destRoot = this.watchSyncMode && this.watchDir ? this.watchDir : this.saveDir;
    if (this.collectMode) {
      const folder = sanitizeFilename(deviceName || 'Guest');
      destRoot = resolveSafePath(path.join(this.saveDir, 'Submissions'), folder);
    }
    await fsp.mkdir(destRoot, { recursive: true });
    let candidate = clean;
    let counter = 1;

    while (true) {
      const target = resolveSafePath(destRoot, candidate);
      if (!this.reservedPaths.has(target)) {
        try {
          await fsp.access(target);
        } catch {
          // Re-check after await in case another concurrent request reserved it
          if (!this.reservedPaths.has(target)) {
            this.reservedPaths.add(target);
            return { filename: candidate, fullPath: target };
          }
        }
      }
      candidate = `${stem} (${counter})${ext}`;
      counter += 1;
    }
  }

  async handleRequest(req, res) {
    req.socket?.setNoDelay?.(true);
    let parsedUrl;
    try {
      parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    } catch {
      return sendJson(res, 400, { error: 'Malformed request URL' });
    }
    const pathname = parsedUrl.pathname;
    const remoteIp = req.socket.remoteAddress || 'unknown';

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');

    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, {
        ok: true,
        app: 'beamdrop',
        ffmpegAvailable: this.ffmpegAvailable,
        hwEncoder: this.ffmpegHwEncoder,
        instantOpen: this.instantOpen,
        lowMemoryMode: this.lowMemoryMode,
        duplicatePolicy: this.duplicatePolicy
      });
    }

    if (pathname === '/api/mesh/peers') {
      const ip = String(req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
      if (ip !== '127.0.0.1' && ip !== '::1') {
        return sendJson(res, 403, { error: 'Host-only endpoint' });
      }
      if (req.method === 'GET') {
        const probe = reqUrl.searchParams.get('probe') === '1';
        const peers = await this.mesh.getPeers({ probe });
        return sendJson(res, 200, { peers });
      }
      if (req.method === 'POST') {
        const b = await readJsonBody(req).catch(() => ({}));
        const out = await this.mesh.addManualPeer(b.host, b.label);
        return sendJson(res, out.ok ? 200 : 400, out);
      }
    }

    if (req.method !== 'GET' && req.method !== 'HEAD' && !this.validateSameOrigin(req)) {
      return sendJson(res, 403, { error: 'Cross-origin request blocked' });
    }

    try {
      // Localhost-only Safe OBS Browser Dock (zero IP/PIN/file names)
      if (req.method === 'GET' && pathname === '/dock') {
        if (!this.isLoopbackIp(remoteIp)) {
          return sendJson(res, 403, { error: 'OBS Dock is restricted to localhost' });
        }
        return this.serveObsDock(res);
      }
      if (req.method === 'GET' && pathname === '/api/dock') {
        if (!this.isLoopbackIp(remoteIp)) {
          return sendJson(res, 403, { error: 'OBS Dock API is restricted to localhost' });
        }
        return sendJson(res, 200, {
          ok: true,
          guests: this.sessions.size,
          sharedCount: this.sharedItems.size,
          activeTransfers: this.uploads.size,
          captureProtected: Boolean(this.captureProtected),
          roomMode: this.roomMode,
          readOnlyRoom: this.readOnlyRoom
        });
      }

      // Static mobile PWA routes + optional custom URL slug
      const matchesCustomSlug = this.customSlug && (pathname === `/${this.customSlug}` || pathname === `/${this.customSlug}/`);
      if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html' || matchesCustomSlug)) {
        return this.serveStatic(res, path.join(this.mobileDir, 'index.html'), 'text/html; charset=utf-8');
      }
      if (req.method === 'GET' && pathname === '/mobile.css') {
        return this.serveStatic(res, path.join(this.mobileDir, 'mobile.css'), 'text/css; charset=utf-8');
      }
      if (req.method === 'GET' && pathname === '/mobile.js') {
        return this.serveStatic(res, path.join(this.mobileDir, 'mobile.js'), 'application/javascript; charset=utf-8');
      }
      if (req.method === 'GET' && pathname === '/manifest.json') {
        return this.serveStatic(res, path.join(this.mobileDir, 'manifest.json'), 'application/json; charset=utf-8');
      }
      if (req.method === 'GET' && pathname === '/sw.js') {
        res.setHeader('Service-Worker-Allowed', '/');
        return this.serveStatic(res, path.join(this.mobileDir, 'sw.js'), 'application/javascript; charset=utf-8');
      }
      if (req.method === 'GET' && pathname === '/icon.png') {
        return this.serveStatic(res, path.join(__dirname, '..', 'build', 'icon.png'), 'image/png');
      }

      // Public Auth endpoints
      if (req.method === 'POST' && pathname === '/api/auth/pair') {
        return await this.handlePair(req, res, remoteIp);
      }
      if (req.method === 'GET' && pathname === '/api/auth/status') {
        const challengeId = parsedUrl.searchParams.get('challengeId') || '';
        const ch = this.challenges.get(challengeId);
        if (!ch) return sendJson(res, 404, { error: 'Challenge not found' });
        if (ch.status === 'approved') {
          const payload = { status: 'approved', token: ch.token, trustKey: ch.trustKey || null };
          const cookie = `bd_token=${encodeURIComponent(ch.token)}; HttpOnly; SameSite=Strict; Path=/${this.tlsOptions ? '; Secure' : ''}`;
          this.challenges.delete(challengeId); // one-time pickup
          return sendJson(res, 200, payload, { 'Set-Cookie': cookie });
        }
        return sendJson(res, 200, { status: ch.status });
      }

      // Authenticated endpoints
      const session = this.authenticateRequest(req);
      if (!session) {
        return sendJson(res, 401, { error: 'Unauthorized' });
      }

      if (req.method === 'GET' && pathname === '/api/auth/me') {
        return sendJson(res, 200, { authenticated: true, deviceName: session.deviceName });
      }

      if (req.method === 'GET' && pathname === '/api/files') {
        return sendJson(res, 200, {
          files: this.getPublicFileList(),
          readOnlyRoom: this.readOnlyRoom,
          collectMode: this.collectMode,
          hwEncoder: this.ffmpegHwEncoder,
          locale: this.locale,
          roomTitle: this.roomTitle,
          studioBrandName: this.studioBrandName,
          studioWatermark: this.studioWatermark,
          studioBadgePoweredBy: this.studioBadgePoweredBy,
          customSlug: this.customSlug,
          creatorLinks: this.creatorLinks,
          roomPush: this.roomBroadcast
        });
      }

      if (req.method === 'GET' && pathname === '/api/wellbeing') {
        return sendJson(res, 200, await this.getWellbeingReport());
      }

      const thumbMatch = pathname.match(/^\/api\/thumb\/([a-zA-Z0-9-]+)$/);
      if (req.method === 'GET' && thumbMatch) {
        return await this.handleFileThumbnail(req, res, thumbMatch[1]);
      }

      const manifestMatch = pathname.match(/^\/api\/files\/([a-zA-Z0-9-]+)\/manifest$/);
      if (req.method === 'GET' && manifestMatch) {
        const item = this.sharedItems.get(manifestMatch[1]);
        if (!item || item.isDirectory) return sendJson(res, 404, { error: 'File not found' });
        const { computeChunkManifest } = require('./shared/native-core');
        const chunkSize = Number(parsedUrl.searchParams.get('chunkSize')) || 4 * 1024 * 1024;
        const manifest = await computeChunkManifest(item.filePath, chunkSize);
        return sendJson(res, 200, { ok: true, id: item.id, name: item.name, ...manifest });
      }

      const fileMatch = pathname.match(/^\/api\/files\/([a-zA-Z0-9-]+)\/(stream|download|remux|subtitles)$/);
      if (req.method === 'GET' && fileMatch) {
        const [, id, mode] = fileMatch;
        if (mode === 'remux') {
          const quality = parsedUrl.searchParams.get('quality') || 'orig';
          const transcode = parsedUrl.searchParams.get('transcode') === '1';
          return await this.handleFileRemux(req, res, id, quality, transcode);
        }
        if (mode === 'subtitles') {
          return await this.handleFileSubtitles(req, res, id);
        }
        return await this.handleFileTransfer(req, res, id, mode, session);
      }

      if (req.method === 'GET' && pathname === '/api/zip') {
        const useAll = parsedUrl.searchParams.get('all') === '1';
        const idsParam = parsedUrl.searchParams.get('ids') || '';
        const ids = useAll
          ? Array.from(this.sharedItems.keys())
          : idsParam.split(',').map((s) => s.trim()).filter(Boolean);
        return await this.handleBatchZip(req, res, ids);
      }

      if (req.method === 'POST' && pathname === '/api/upload/init') {
        if (this.readOnlyRoom) return sendJson(res, 403, { error: 'Read-only Room Mode is active' });
        return await this.handleUploadInit(req, res, session);
      }

      if (req.method === 'POST' && pathname === '/api/upload/single') {
        if (this.readOnlyRoom) return sendJson(res, 403, { error: 'Read-only Room Mode is active' });
        return await this.handleUploadSingle(req, res, session);
      }

      const statusMatch = pathname.match(/^\/api\/upload\/status\/([a-zA-Z0-9-]+)$/);
      if (req.method === 'GET' && statusMatch) {
        const up = this.uploads.get(statusMatch[1]);
        if (!up) return sendJson(res, 404, { error: 'Upload session not found' });
        return sendJson(res, 200, {
          uploadId: up.id,
          receivedChunks: Array.from(up.receivedChunks),
          totalChunks: up.totalChunks,
          receivedBytes: up.receivedBytes
        });
      }

      const chunkMatch = pathname.match(/^\/api\/upload\/chunk\/([a-zA-Z0-9-]+)\/(\d+)$/);
      if (req.method === 'PUT' && chunkMatch) {
        if (this.readOnlyRoom) return sendJson(res, 403, { error: 'Read-only Room Mode is active' });
        const [, uploadId, chunkIdxStr] = chunkMatch;
        return await this.handleUploadChunk(req, res, uploadId, Number(chunkIdxStr));
      }

      const completeMatch = pathname.match(/^\/api\/upload\/complete\/([a-zA-Z0-9-]+)$/);
      if (req.method === 'POST' && completeMatch) {
        if (this.readOnlyRoom) return sendJson(res, 403, { error: 'Read-only Room Mode is active' });
        return await this.handleUploadComplete(req, res, completeMatch[1]);
      }

      const cancelMatch = pathname.match(/^\/api\/upload\/([a-zA-Z0-9-]+)$/);
      if (req.method === 'DELETE' && cancelMatch) {
        return await this.handleUploadCancel(res, cancelMatch[1]);
      }

      if (req.method === 'GET' && pathname === '/api/clipboard') {
        return sendJson(res, 200, { entries: this.pruneExpiredClipboard() });
      }
      if (req.method === 'POST' && pathname === '/api/clipboard') {
        if (this.readOnlyRoom) return sendJson(res, 403, { error: 'Read-only Room Mode is active' });
        const body = await readJsonBody(req, 65536);
        const burn = Number(body.burnAfterSec) || 0;
        const entry = this.addClipboardEntry(body.text, session.deviceName || 'Phone', burn);
        if (!entry) return sendJson(res, 400, { error: 'Empty text' });
        return sendJson(res, 200, { entry });
      }

      return sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      const code = err.statusCode || 500;
      return sendJson(res, code, { error: err.message || 'Internal Server Error' });
    }
  }

  async serveStatic(res, filePath, contentType) {
    try {
      const content = await fsp.readFile(filePath);
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': content.length,
        'Cache-Control': 'no-cache',
        'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self'; script-src 'self'; connect-src 'self' ws: wss:;"
      });
      res.end(content);
    } catch {
      sendJson(res, 404, { error: 'Asset not found' });
    }
  }

  async handlePair(req, res, remoteIp) {
    const lock = this.rateLimiter.isLocked(remoteIp);
    if (lock.locked) {
      return sendJson(
        res,
        429,
        { error: `Too many failed attempts. Retry in ${lock.retryAfterSec}s.` },
        { 'Retry-After': String(lock.retryAfterSec) }
      );
    }

    const body = await readJsonBody(req, 4096);
    const submittedPin = String(body.pin || '').trim();
    const submittedQr = String(body.qrSecret || '').trim();
    const submittedTrust = String(body.trustKey || '').trim();
    const deviceName = String(body.deviceName || 'Mobile Device').replace(/[\x00-\x1f\x7f]/g, '').slice(0, 48) || 'Mobile Device';

    // Check Trusted Device Key first (1-tap reconnect)
    if (submittedTrust) {
      for (const td of this.trustedDevices.values()) {
        if (timingSafeEqualStr(submittedTrust, td.trustKey)) {
          this.rateLimiter.recordSuccess(remoteIp);
          const token = generateToken();
          const sessionId = crypto.randomUUID();
          this.sessions.set(token, { id: sessionId, token, uaHash: this.getUaHash(req), deviceName: td.deviceName || deviceName, ip: remoteIp, createdAt: Date.now() });
          this.emit('sessions:changed', this.getActiveSessions());
          return sendJson(
            res,
            200,
            { status: 'approved', token, trusted: true },
            { 'Set-Cookie': `bd_token=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/${this.tlsOptions ? '; Secure' : ''}` }
          );
        }
      }
    }

    if (this.disablePin && !submittedQr && submittedPin) {
      return sendJson(res, 401, { error: 'PIN pairing is disabled (QR-only mode)' });
    }
    const qrValid = Boolean(submittedQr) && timingSafeEqualStr(submittedQr, this.qrSecret);
    const pinValid = !this.disablePin && Boolean(submittedPin) && timingSafeEqualStr(submittedPin, this.pin);

    if (!qrValid && !pinValid) {
      const fail = this.rateLimiter.recordFailure(remoteIp);
      return sendJson(res, 401, {
        error: fail.locked
          ? `Too many failed attempts. Locked for ${fail.retryAfterSec}s.`
          : `Invalid PIN. ${fail.attemptsLeft} attempts remaining.`
      });
    }

    this.rateLimiter.recordSuccess(remoteIp);

    if (!this.requireApproval || this.roomMode) {
      if (this.sessions.size >= MAX_ACTIVE_SESSIONS) {
        const oldestKey = this.sessions.keys().next().value;
        if (oldestKey) this.sessions.delete(oldestKey);
      }
      const token = generateToken();
      const sessionId = crypto.randomUUID();
      this.sessions.set(token, { id: sessionId, token, uaHash: this.getUaHash(req), deviceName, ip: remoteIp, createdAt: Date.now() });
      this.emit('sessions:changed', this.getActiveSessions());
      return sendJson(
        res,
        200,
        { status: 'approved', token },
        { 'Set-Cookie': `bd_token=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/${this.tlsOptions ? '; Secure' : ''}` }
      );
    }

    // Prune expired challenges & cap pending challenges
    const now = Date.now();
    for (const [cid, c] of this.challenges.entries()) {
      if (now - c.createdAt > CHALLENGE_TTL_MS) this.challenges.delete(cid);
    }
    if (this.challenges.size >= MAX_PENDING_CHALLENGES) {
      return sendJson(res, 429, { error: 'Too many pending pairing requests' });
    }

    const challengeId = crypto.randomUUID();
    const challenge = {
      id: challengeId,
      deviceName,
      ip: remoteIp,
      uaHash: this.getUaHash(req),
      status: 'pending',
      token: null,
      createdAt: Date.now()
    };
    this.challenges.set(challengeId, challenge);
    this.emit('auth:challenge', { id: challengeId, deviceName, ip: remoteIp });

    return sendJson(res, 202, { status: 'pending', challengeId });
  }

  pipeWithTracking(stream, res, req, meta) {
    const transferId = crypto.randomUUID();
    const startedAt = Date.now();
    let sentBytes = 0;
    let lastEmitAt = 0;

    const emitProgress = (status) => {
      const elapsedSec = Math.max(0.1, (Date.now() - startedAt) / 1000);
      const speedBps = sentBytes / elapsedSec;
      const total = meta.totalSize || sentBytes;
      const remaining = Math.max(0, total - sentBytes);
      const etaSec = speedBps > 0 ? Math.round(remaining / speedBps) : 0;
      const percent = total > 0 ? Math.min(100, Math.round((sentBytes / total) * 100)) : 100;

      this.emit('transfer:update', {
        id: transferId,
        direction: 'download',
        filename: meta.filename,
        deviceName: meta.deviceName,
        totalSize: total,
        receivedBytes: sentBytes,
        percent,
        speedBps,
        etaSec,
        status
      });
    };

    stream.on('data', (chunk) => {
      sentBytes += chunk.length;
      const now = Date.now();
      if (now - lastEmitAt >= 250) {
        lastEmitAt = now;
        emitProgress('active');
      }
    });

    let downloadCounted = false;
    const recordDownloadEnd = () => {
      if (downloadCounted) return;
      downloadCounted = true;
      if (meta.fileId && meta.mode === 'download' && this.sharedItems.has(meta.fileId)) {
        const item = this.sharedItems.get(meta.fileId);
        item.downloadCount = (item.downloadCount || 0) + 1;
        if (this.oneTimeShare || (this.maxDownloads > 0 && item.downloadCount >= this.maxDownloads)) {
          this.removeSharedItem(meta.fileId);
        } else {
          this.broadcast('files:updated', this.getPublicFileList());
          this.emit('files:changed', this.getPublicFileList());
        }
      }
    };

    stream.on('end', () => {
      if (meta.trackDownload) emitProgress('completed');
      recordDownloadEnd();
    });

    res.once('finish', recordDownloadEnd);

    stream.on('error', () => {
      if (meta.trackDownload) emitProgress('error');
      if (!res.headersSent) {
        sendJson(res, 500, { error: 'File read error' });
      } else {
        res.destroy();
      }
    });

    const limitMbps = Number(this.transferSpeedLimit) || 0;
    let outputStream = stream;
    if (limitMbps > 0) {
      const limitBps = limitMbps * 1024 * 1024;
      const throttleStart = Date.now();
      let throttleBytes = 0;
      const throttle = new Transform({
        transform(chunk, _enc, cb) {
          throttleBytes += chunk.length;
          const expectedMs = (throttleBytes / limitBps) * 1000;
          const elapsedMs = Date.now() - throttleStart;
          const delayMs = Math.max(0, Math.round(expectedMs - elapsedMs));
          if (delayMs > 4) {
            setTimeout(() => cb(null, chunk), delayMs);
          } else {
            cb(null, chunk);
          }
        }
      });
      throttle.on('error', () => {});
      outputStream = stream.pipe(throttle);
    }

    res.on('close', () => {
      if (sentBytes >= (meta.totalSize || 0) && (meta.totalSize || 0) > 0) {
        recordDownloadEnd();
      }
      if (!res.writableFinished && !stream.destroyed) {
        stream.destroy();
        if (outputStream !== stream && !outputStream.destroyed) outputStream.destroy();
        if (meta.trackDownload) emitProgress('cancelled');
      }
    });

    outputStream.pipe(res);
  }

  async handleFileTransfer(req, res, id, mode, session) {
    const item = this.sharedItems.get(id);
    if (!item) return sendJson(res, 404, { error: 'File not found' });
    if (item.expiresAt && Date.now() >= item.expiresAt) return sendJson(res, 410, { error: 'Shared item expired' });

    let stat;
    const diskPath = toLongPath(item.filePath);
    try {
      stat = await fsp.stat(diskPath);
    } catch {
      return sendJson(res, 404, { error: 'File no longer exists on disk' });
    }

    if (stat.isDirectory()) {
      return this.streamArchive(req, res, [item], `${sanitizeFilename(item.name)}.zip`);
    }

    const totalSize = stat.size;
    const rangeHeader = req.headers.range;
    const trackDownload = mode === 'download' && totalSize >= 1024 * 1024; // track >=1MB downloads cleanly

    if (totalSize === 0) {
      if (rangeHeader) {
        res.writeHead(416, { 'Content-Range': 'bytes */0' });
        return res.end();
      }
      const headers = { 'Content-Type': item.mimeType, 'Content-Length': 0, 'Accept-Ranges': 'bytes' };
      if (mode === 'download') {
        headers['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(item.name)}`;
      }
      res.writeHead(200, headers);
      return res.end();
    }

    if (mode === 'download' && !rangeHeader) {
      res.writeHead(200, {
        'Content-Type': item.mimeType,
        'Content-Length': totalSize,
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(item.name)}`,
        'Content-Security-Policy': "sandbox; default-src 'none';",
        'Accept-Ranges': 'bytes'
      });
      const stream = fs.createReadStream(diskPath, { highWaterMark: 1024 * 1024 });
      return this.pipeWithTracking(stream, res, req, {
        fileId: id,
        mode,
        filename: item.name,
        deviceName: session.deviceName,
        totalSize,
        trackDownload
      });
    }

    if (rangeHeader) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
      if (!match) {
        res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
        return res.end();
      }
      let start = match[1] ? parseInt(match[1], 10) : 0;
      let end = match[2] ? parseInt(match[2], 10) : totalSize - 1;

      if (!match[1] && match[2]) {
        start = Math.max(0, totalSize - parseInt(match[2], 10));
        end = totalSize - 1;
      }

      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= totalSize) {
        res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
        return res.end();
      }

      end = Math.min(end, totalSize - 1);
      const chunkLen = end - start + 1;

      const headers = {
        'Content-Range': `bytes ${start}-${end}/${totalSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkLen,
        'Content-Type': item.mimeType,
        'Access-Control-Allow-Origin': '*',
        'Cross-Origin-Resource-Policy': 'cross-origin',
        'Content-Security-Policy': "sandbox; default-src 'none';"
      };
      if (mode === 'download') {
        headers['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(item.name)}`;
      }

      res.writeHead(206, headers);
      const stream = fs.createReadStream(diskPath, { start, end, highWaterMark: 1024 * 1024 });
      return this.pipeWithTracking(stream, res, req, {
        filename: item.name,
        deviceName: session.deviceName,
        totalSize: chunkLen,
        trackDownload: false
      });
    }

    res.writeHead(200, {
      'Content-Type': item.mimeType,
      'Content-Length': totalSize,
      'Access-Control-Allow-Origin': '*',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Content-Security-Policy': "sandbox; default-src 'none';",
      'Accept-Ranges': 'bytes'
    });
    const stream = fs.createReadStream(diskPath, { highWaterMark: 1024 * 1024 });
    return this.pipeWithTracking(stream, res, req, {
      filename: item.name,
      deviceName: session.deviceName,
      totalSize,
      trackDownload: false
    });
  }

  srtToVtt(srt) {
    const clean = String(srt || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
    const converted = clean.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
    return `WEBVTT\n\n${converted}\n`;
  }

  async handleFileSubtitles(req, res, id) {
    const item = this.sharedItems.get(id);
    if (!item || item.isDirectory) return sendJson(res, 404, { error: 'File not found' });

    const dir = path.dirname(item.filePath);
    const stem = path.basename(item.filePath, path.extname(item.filePath));
    const vttPath = path.join(dir, `${stem}.vtt`);
    const srtPath = path.join(dir, `${stem}.srt`);

    let targetPath = null;
    let isSrt = false;
    try {
      const stVtt = await fsp.lstat(vttPath);
      if (!stVtt.isSymbolicLink() && stVtt.isFile() && stVtt.size <= 2 * 1024 * 1024) targetPath = vttPath;
    } catch {}
    if (!targetPath) {
      try {
        const stSrt = await fsp.lstat(srtPath);
        if (!stSrt.isSymbolicLink() && stSrt.isFile() && stSrt.size <= 2 * 1024 * 1024) {
          targetPath = srtPath;
          isSrt = true;
        }
      } catch {}
    }

    if (!targetPath) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('No subtitles found');
    }

    const raw = await fsp.readFile(targetPath, 'utf8');
    const body = isSrt ? this.srtToVtt(raw) : raw;
    res.writeHead(200, {
      'Content-Type': 'text/vtt; charset=utf-8',
      'Cache-Control': 'no-store'
    });
    return res.end(body);
  }

  async handleFileThumbnail(req, res, id) {
    if (this.lowMemoryMode) return sendJson(res, 204, { skipped: true });
    const item = this.sharedItems.get(id);
    if (!item || item.isDirectory) return sendJson(res, 404, { error: 'File not found' });
    if (item.expiresAt && Date.now() >= item.expiresAt) return sendJson(res, 410, { error: 'Shared item expired' });

    const cached = this.thumbCache.get(id);
    if (cached) {
      res.writeHead(200, {
        'Content-Type': cached.contentType,
        'Content-Length': cached.buf.length,
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff'
      });
      return res.end(cached.buf);
    }

    const safePath = toLongPath(item.filePath);
    let st;
    try {
      st = await fsp.lstat(safePath);
      if (st.isSymbolicLink() || !st.isFile()) return sendJson(res, 403, { error: 'Invalid file type' });
    } catch {
      return sendJson(res, 404, { error: 'File no longer exists on disk' });
    }

    const ext = path.extname(item.name).toLowerCase();
    const isImage = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp'].includes(ext);
    const isVideo = ['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi', '.flv', '.wmv', '.ts', '.3gp'].includes(ext);

    const cacheThumb = (buf, contentType) => {
      if (buf.length > 512 * 1024) return;
      if (this.thumbCache.size >= 40) {
        const oldestKey = this.thumbCache.keys().next().value;
        this.thumbCache.delete(oldestKey);
      }
      this.thumbCache.set(id, { buf, contentType });
    };

    if (isImage && st.size <= 512 * 1024) {
      const buf = await fsp.readFile(safePath);
      const mime = getMimeType(item.name);
      cacheThumb(buf, mime);
      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': buf.length,
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff'
      });
      return res.end(buf);
    }

    if ((isImage || isVideo) && this.ffmpegAvailable) {
      const args = isVideo
        ? ['-v', 'error', '-ss', '00:00:01', '-i', safePath, '-vf', 'scale=320:-2', '-vframes', '1', '-q:v', '5', '-f', 'image2pipe', '-vcodec', 'mjpeg', 'pipe:1']
        : ['-v', 'error', '-i', safePath, '-vf', 'scale=320:-2', '-vframes', '1', '-q:v', '5', '-f', 'image2pipe', '-vcodec', 'mjpeg', 'pipe:1'];
      const buf = await new Promise((resolve) => {
        const ff = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'ignore'] });
        const chunks = [];
        let total = 0;
        let done = false;
        const finish = (out) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(out);
        };
        const timer = setTimeout(() => {
          if (!ff.killed) ff.kill('SIGKILL');
          finish(null);
        }, 3000);
        ff.stdout.on('data', (d) => {
          total += d.length;
          if (total > 1024 * 1024) {
            if (!ff.killed) ff.kill('SIGKILL');
            return finish(null);
          }
          chunks.push(d);
        });
        ff.on('error', () => finish(null));
        ff.on('close', (code) => {
          if (code === 0 && chunks.length > 0) finish(Buffer.concat(chunks));
          else finish(null);
        });
      });
      if (buf && buf.length > 0) {
        cacheThumb(buf, 'image/jpeg');
        res.writeHead(200, {
          'Content-Type': 'image/jpeg',
          'Content-Length': buf.length,
          'Cache-Control': 'private, max-age=300',
          'X-Content-Type-Options': 'nosniff'
        });
        return res.end(buf);
      }
    }

    return sendJson(res, 204, { unavailable: true });
  }

  async handleFileRemux(req, res, id, quality = 'orig', forceTranscode = false) {
    const item = this.sharedItems.get(id);
    if (!item || item.isDirectory) return sendJson(res, 404, { error: 'File not found' });
    if (item.expiresAt && Date.now() >= item.expiresAt) return sendJson(res, 410, { error: 'Shared item expired' });
    if (!this.ffmpegAvailable) {
      return sendJson(res, 501, { error: 'FFmpeg not available on PC PATH', fallback: 'vlc' });
    }
    const safePath = toLongPath(item.filePath);
    try {
      const st = await fsp.stat(safePath);
      if (!st.isFile()) return sendJson(res, 404, { error: 'File not found' });
    } catch {
      return sendJson(res, 404, { error: 'File no longer exists on disk' });
    }

    const targetHeight = quality === '1080' ? 1080 : quality === '720' ? 720 : 0;
    const tiers = [];
    if (targetHeight > 0 || forceTranscode) {
      if (this.ffmpegHwEncoder) tiers.push({ mode: 'transcode', enc: this.ffmpegHwEncoder });
      tiers.push({ mode: 'transcode', enc: 'libx264' });
      tiers.push({ mode: 'copy' });
    } else {
      tiers.push({ mode: 'copy' });
      if (this.ffmpegHwEncoder) tiers.push({ mode: 'transcode', enc: this.ffmpegHwEncoder });
      tiers.push({ mode: 'transcode', enc: 'libx264' });
    }

    const trySpawnTier = (tier) =>
      new Promise((resolve) => {
        const args = ['-v', 'error', '-i', safePath];
        if (tier.mode === 'transcode') {
          if (targetHeight > 0) args.push('-vf', `scale=-2:${targetHeight}`);
          args.push('-c:v', tier.enc);
          if (tier.enc === 'libx264') args.push('-preset', 'veryfast', '-crf', '23');
          else if (tier.enc === 'h264_nvenc') args.push('-preset', 'p4', '-cq', '24');
          args.push('-pix_fmt', 'yuv420p');
        } else {
          args.push('-c:v', 'copy');
        }
        args.push('-c:a', 'aac', '-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4', 'pipe:1');

        const ff = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'ignore'] });
        let started = false;
        let resolved = false;
        const done = (ok) => {
          if (resolved) return;
          resolved = true;
          clearTimeout(watchdog);
          resolve(ok);
        };

        const watchdog = setTimeout(() => {
          if (!started) {
            if (!ff.killed) ff.kill('SIGKILL');
            done(false);
          }
        }, 1800);

        ff.stdout.once('data', (firstChunk) => {
          if (res.destroyed || res.writableEnded) {
            if (!ff.killed) ff.kill('SIGKILL');
            return done(false);
          }
          started = true;
          clearTimeout(watchdog);
          res.writeHead(200, {
            'Content-Type': 'video/mp4',
            'Cache-Control': 'no-store'
          });
          res.write(firstChunk);
          ff.stdout.pipe(res);
          res.on('close', () => {
            if (!ff.killed) ff.kill('SIGKILL');
          });
          done(true);
        });

        ff.on('error', () => done(false));
        ff.on('close', (code) => {
          if (!started) done(false);
          else if (!res.writableEnded) res.end();
        });
      });

    for (const tier of tiers) {
      if (res.destroyed || res.writableEnded) return;
      const streamed = await trySpawnTier(tier);
      if (streamed) return;
      this.logger?.warn('Remux', `FFmpeg tier ${tier.mode}:${tier.enc || 'copy'} failed before first byte; trying fallback`);
    }

    if (!res.headersSent && !res.writableEnded) {
      return sendJson(res, 502, { error: 'Video stream fallback exhausted', fallback: 'vlc' });
    }
  }

  async handleBatchZip(req, res, ids) {
    const uniqueIds = Array.from(new Set(ids)).slice(0, 500);
    const items = uniqueIds.map((id) => this.sharedItems.get(id)).filter(Boolean);
    if (items.length === 0) {
      return sendJson(res, 404, { error: 'No valid files selected' });
    }
    return this.streamArchive(req, res, items, `BeamDrop-Batch-${Date.now()}.zip`);
  }

  async appendDirectorySafe(archive, dirPath, zipPrefix, depth = 0) {
    if (depth > 32) return; // guard against deep/cyclic directory structures
    let entries;
    try {
      entries = await fsp.readdir(toLongPath(dirPath), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dirPath, entry.name);
      try {
        const lst = await fsp.lstat(toLongPath(full));
        if (lst.isSymbolicLink()) continue; // skip symlinks/junctions
        const entryZipPath = path.posix.join(zipPrefix, sanitizeFilename(entry.name));
        if (lst.isDirectory()) {
          await this.appendDirectorySafe(archive, full, entryZipPath, depth + 1);
        } else if (lst.isFile()) {
          archive.file(toLongPath(full), { name: entryZipPath });
        }
      } catch {
        // skip unreadable entries
      }
    }
  }

  uniqueZipEntryName(rawName, usedNames) {
    const clean = sanitizeFilename(rawName);
    if (!usedNames.has(clean)) {
      usedNames.add(clean);
      return clean;
    }
    const ext = path.extname(clean);
    const stem = path.basename(clean, ext);
    let idx = 1;
    while (usedNames.has(`${stem} (${idx})${ext}`)) idx += 1;
    const unique = `${stem} (${idx})${ext}`;
    usedNames.add(unique);
    return unique;
  }

  async streamArchive(req, res, items, zipName) {
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(zipName)}`
    });

    // Level 0 (STORE) + ZIP64: near-zero CPU usage and supports 4 GB+ to 1 TB archives
    const archive = archiver('zip', { store: true, forceZip64: true });
    archive.on('error', () => {
      if (!res.writableEnded) {
        try {
          res.end();
        } catch {
          // ignore
        }
      }
    });
    res.on('close', () => {
      if (!res.writableFinished) {
        archive.abort();
      }
    });

    archive.pipe(res);
    const usedZipNames = new Set();
    for (const item of items) {
      try {
        const lst = await fsp.lstat(toLongPath(item.filePath));
        if (lst.isSymbolicLink()) continue;
        const entryName = this.uniqueZipEntryName(item.name, usedZipNames);
        if (lst.isDirectory()) {
          await this.appendDirectorySafe(archive, item.filePath, entryName, 0);
        } else if (lst.isFile()) {
          archive.file(toLongPath(item.filePath), { name: entryName });
        }
      } catch {
        // skip missing items
      }
    }
    archive.finalize();
  }

  async checkDiskSpace(requiredBytes) {
    try {
      const stats = await fsp.statfs(this.saveDir);
      const freeBytes = Number(stats.bavail) * Number(stats.bsize);
      return freeBytes >= requiredBytes + 50 * 1024 * 1024; // keep 50MB safety margin
    } catch {
      return true;
    }
  }

  async handleUploadInit(req, res, session) {
    if (this.uploads.size >= MAX_CONCURRENT_UPLOADS) {
      return sendJson(res, 429, { error: 'Too many concurrent uploads' });
    }
    const body = await readJsonBody(req, 16 * 1024);
    if (typeof body.totalSize !== 'number' || !Number.isFinite(body.totalSize) || body.totalSize < 0 || body.totalSize > this.maxFileSize) {
      const gb = Math.round(this.maxFileSize / (1024 ** 3));
      const limitLabel = gb >= 1024 && gb % 1024 === 0 ? `${gb / 1024} TB` : `${gb} GB`;
      return sendJson(res, 400, { error: `Invalid file size (max ${limitLabel})` });
    }
    const totalSize = body.totalSize;
    const requestedChunk = totalSize > 128 * 1024 ** 3 ? 16 * 1024 * 1024 : (Number(body.chunkSize) || 8 * 1024 * 1024);
    const chunkSize = Math.min(Math.max(requestedChunk, 64 * 1024), 16 * 1024 * 1024);
    const fingerprint = typeof body.fingerprint === 'string' ? body.fingerprint.slice(0, 128) : '';

    // Resume existing upload if fingerprint matches an active or persisted partial upload
    if (fingerprint) {
      for (const existing of this.uploads.values()) {
        if (existing.fingerprint === fingerprint && existing.totalSize === totalSize) {
          if (!existing.fh) {
            existing.fh = await fsp.open(existing.tempPath, 'r+');
          }
          existing.lastActivityAt = Date.now();
          return sendJson(res, 200, {
            uploadId: existing.id,
            filename: existing.filename,
            chunkSize: existing.chunkSize,
            totalChunks: existing.totalChunks,
            receivedChunks: Array.from(existing.receivedChunks),
            resumed: true
          });
        }
      }
    }

    const hasSpace = await this.checkDiskSpace(totalSize);
    if (!hasSpace) {
      return sendJson(res, 507, { error: 'Insufficient disk space in PC save folder' });
    }

    const dest = await this.resolveUniqueDestination(body.filename || 'upload.bin', session.deviceName);
    const uploadId = crypto.randomUUID();
    const tempPath = resolveSafePath(this.getTempDir(), `${uploadId}.part`);
    const metaPath = resolveSafePath(this.getTempDir(), `${uploadId}.meta.json`);
    const fh = await fsp.open(tempPath, 'w+');
    const totalChunks = Math.ceil(totalSize / chunkSize);

    const upload = {
      id: uploadId,
      fingerprint,
      filename: dest.filename,
      finalPath: dest.fullPath,
      tempPath,
      metaPath,
      fh,
      totalSize,
      chunkSize,
      totalChunks,
      receivedChunks: new Set(),
      receivedBytes: 0,
      startedAt: Date.now(),
      lastActivityAt: Date.now(),
      lastEmitAt: 0,
      deviceName: session.deviceName,
      writing: Promise.resolve()
    };

    try {
      this.uploads.set(uploadId, upload);
      await this.saveUploadMeta(upload);
      this.emit('transfer:update', this.serializeUpload(upload));
    } catch (err) {
      this.reservedPaths.delete(dest.fullPath);
      throw err;
    }

    return sendJson(res, 200, {
      uploadId,
      filename: dest.filename,
      chunkSize,
      totalChunks
    });
  }

  async handleUploadChunk(req, res, uploadId, chunkIndex) {
    const upload = this.uploads.get(uploadId);
    if (!upload) return sendJson(res, 404, { error: 'Upload session not found' });

    if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= upload.totalChunks) {
      return sendJson(res, 400, { error: 'Invalid chunk index' });
    }

    const offset = chunkIndex * upload.chunkSize;
    const expectedLen = Math.min(upload.chunkSize, upload.totalSize - offset);
    const contentLength = Number(req.headers['content-length']);

    if (Number.isFinite(contentLength) && contentLength > expectedLen) {
      return sendJson(res, 413, { error: 'Chunk exceeds expected size' });
    }

    const buf = await new Promise((resolve, reject) => {
      const exactAlloc = Number.isFinite(contentLength) && contentLength === expectedLen;
      const directBuf = exactAlloc ? Buffer.allocUnsafe(expectedLen) : null;
      const parts = exactAlloc ? null : [];
      let len = 0;

      req.on('data', (d) => {
        if (len + d.length > expectedLen) {
          req.destroy();
          reject(Object.assign(new Error('Chunk overflow'), { statusCode: 413 }));
          return;
        }
        if (directBuf) {
          d.copy(directBuf, len);
        } else {
          parts.push(d);
        }
        len += d.length;
      });
      req.on('end', () => resolve(directBuf ? directBuf.subarray(0, len) : Buffer.concat(parts)));
      req.on('error', reject);
    });

    if (buf.length !== expectedLen) {
      return sendJson(res, 400, { error: `Expected ${expectedLen} bytes, got ${buf.length}` });
    }

    upload.writing = upload.writing.then(async () => {
      if (!upload.fh) upload.fh = await fsp.open(upload.tempPath, 'r+');
      await upload.fh.write(buf, 0, buf.length, offset);
      if (!upload.receivedChunks.has(chunkIndex)) {
        upload.receivedChunks.add(chunkIndex);
        upload.receivedBytes += buf.length;
      }
      upload.lastActivityAt = Date.now();
      if (upload.receivedChunks.size % 4 === 0 || upload.receivedChunks.size === upload.totalChunks) {
        await this.saveUploadMeta(upload);
      }
    });
    await upload.writing;

    const now = Date.now();
    if (now - upload.lastEmitAt >= 250 || upload.receivedChunks.size === upload.totalChunks) {
      upload.lastEmitAt = now;
      const progress = this.serializeUpload(upload);
      this.broadcast('transfer:progress', progress);
      this.emit('transfer:update', progress);
    }

    return sendJson(res, 200, {
      receivedBytes: upload.receivedBytes,
      receivedChunks: upload.receivedChunks.size,
      totalChunks: upload.totalChunks
    });
  }

  async handleUploadSingle(req, res, session) {
    const MAX_SINGLE_BYTES = 10 * 1024 * 1024;
    if (this.uploads.size >= MAX_CONCURRENT_UPLOADS) {
      return sendJson(res, 429, { error: 'Too many concurrent uploads' });
    }
    const rawHeader = String(req.headers['x-filename'] || 'upload.bin');
    let rawName = rawHeader;
    try {
      rawName = decodeURIComponent(rawHeader);
    } catch {
      rawName = rawHeader;
    }
    const declaredSize = Number(req.headers['x-file-size']);
    if (Number.isFinite(declaredSize) && declaredSize > MAX_SINGLE_BYTES) {
      return sendJson(res, 413, { error: 'Single-POST fallback max size is 10 MB' });
    }

    const chunks = [];
    let total = 0;
    let aborted = false;
    try {
      await new Promise((resolve, reject) => {
        req.on('data', (chunk) => {
          total += chunk.length;
          if (total > MAX_SINGLE_BYTES) {
            aborted = true;
            req.destroy();
            return reject(new Error('Payload exceeds 10 MB single upload limit'));
          }
          chunks.push(chunk);
        });
        req.on('end', resolve);
        req.on('error', reject);
      });
    } catch (err) {
      if (!res.writableEnded) {
        return sendJson(res, aborted ? 413 : 400, { error: err.message });
      }
      return;
    }

    const buf = Buffer.concat(chunks);
    const cleanName = sanitizeFilename(rawName);
    const exactCandidate = resolveSafePath(this.saveDir, cleanName);

    if (this.duplicatePolicy === 'skip') {
      try {
        const st = await fsp.lstat(exactCandidate);
        if (st.isFile() && st.size === buf.length) {
          const existingHash = await computeFileSha256(exactCandidate);
          const incomingHash = crypto.createHash('sha256').update(buf).digest('hex');
          if (timingSafeEqualStr(existingHash, incomingHash)) {
            return sendJson(res, 200, { completed: true, skipped: true, reason: 'identical_sha256' });
          }
        }
      } catch {
        // does not exist
      }
    }

    let finalPath = exactCandidate;
    if (this.duplicatePolicy !== 'overwrite') {
      const dest = await this.resolveUniqueDestination(cleanName, session.deviceName);
      finalPath = dest.fullPath;
      this.reservedPaths.delete(finalPath);
    }
    try {
      const targetStat = await fsp.lstat(finalPath);
      if (targetStat.isSymbolicLink()) {
        return sendJson(res, 403, { error: 'Symbolic link target refused' });
      }
    } catch {
      // does not exist yet
    }
    await fsp.writeFile(finalPath, buf);
    const added = await this.addSharedPaths([finalPath], 'phone');
    const summary = {
      id: crypto.randomUUID(),
      direction: 'upload',
      filename: path.basename(finalPath),
      filePath: finalPath,
      deviceName: session.deviceName,
      totalSize: buf.length,
      receivedBytes: buf.length,
      status: 'completed',
      percent: 100
    };
    this.broadcast('transfer:progress', summary);
    this.emit('transfer:update', summary);
    return sendJson(res, 200, { completed: true, file: added[0] || null });
  }

  async handleUploadComplete(req, res, uploadId) {
    const upload = this.uploads.get(uploadId);
    if (!upload) return sendJson(res, 404, { error: 'Upload session not found' });

    let expectedSha256 = '';
    try {
      const body = await readJsonBody(req, 4096);
      if (typeof body.sha256 === 'string') {
        expectedSha256 = body.sha256.trim().toLowerCase();
      }
    } catch {
      // empty body allowed
    }

    await upload.writing;

    if (upload.receivedChunks.size !== upload.totalChunks || upload.receivedBytes !== upload.totalSize) {
      return sendJson(res, 400, {
        error: `Incomplete upload (${upload.receivedChunks.size}/${upload.totalChunks} chunks)`
      });
    }

    await upload.fh.close();

    let sha256Verified = false;
    if (expectedSha256) {
      const actualSha256 = await computeFileSha256(upload.tempPath);
      if (!timingSafeEqualStr(actualSha256, expectedSha256)) {
        this.uploads.delete(uploadId);
        this.reservedPaths.delete(upload.finalPath);
        await fsp.rm(upload.tempPath, { force: true }).catch(() => {});
        if (upload.metaPath) await fsp.rm(upload.metaPath, { force: true }).catch(() => {});
        this.logger?.warn('Upload', `SHA-256 mismatch for ${uploadId}`);
        return sendJson(res, 422, { error: 'SHA-256 checksum mismatch; file discarded' });
      }
      sha256Verified = true;
    }

    if (this.duplicatePolicy === 'skip') {
      try {
        const exactCandidate = resolveSafePath(this.saveDir, sanitizeFilename(upload.filename));
        if (exactCandidate !== upload.finalPath) {
          const st = await fsp.lstat(exactCandidate);
          if (st.isFile() && st.size === upload.totalSize) {
            const existingHash = await computeFileSha256(exactCandidate);
            const incomingHash = expectedSha256 || await computeFileSha256(upload.tempPath);
            if (timingSafeEqualStr(existingHash, incomingHash)) {
              this.uploads.delete(uploadId);
              this.reservedPaths.delete(upload.finalPath);
              await fsp.rm(upload.tempPath, { force: true }).catch(() => {});
              if (upload.metaPath) await fsp.rm(upload.metaPath, { force: true }).catch(() => {});
              return sendJson(res, 200, { completed: true, skipped: true, reason: 'identical_sha256' });
            }
          }
        }
      } catch {
        // ignore missing candidate
      }
    }

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await fsp.rename(upload.tempPath, upload.finalPath);
        break;
      } catch (err) {
        if ((err.code === 'EBUSY' || err.code === 'EPERM') && attempt < 2) {
          this.logger?.warn('Upload', `Rename retry (${attempt + 1}) due to ${err.code}`);
          await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
        } else {
          throw err;
        }
      }
    }
    this.uploads.delete(uploadId);
    this.reservedPaths.delete(upload.finalPath);
    if (upload.metaPath) await fsp.rm(upload.metaPath, { force: true }).catch(() => {});

    const added = await this.addSharedPaths([upload.finalPath], 'phone');
    const summary = {
      id: upload.id,
      direction: 'upload',
      filename: upload.filename,
      filePath: upload.finalPath,
      deviceName: upload.deviceName,
      totalSize: upload.totalSize,
      receivedBytes: upload.totalSize,
      status: 'completed',
      percent: 100
    };
    this.broadcast('transfer:progress', summary);
    this.emit('transfer:update', summary);

    return sendJson(res, 200, { completed: true, sha256Verified, file: added[0] || null });
  }

  async saveUploadMeta(upload) {
    if (!upload?.metaPath || !upload.fingerprint) return;
    const payload = {
      id: upload.id,
      fingerprint: upload.fingerprint,
      filename: upload.filename,
      totalSize: upload.totalSize,
      chunkSize: upload.chunkSize,
      totalChunks: upload.totalChunks,
      receivedChunks: Array.from(upload.receivedChunks),
      receivedBytes: upload.receivedBytes,
      startedAt: upload.startedAt,
      lastActivityAt: upload.lastActivityAt,
      deviceName: upload.deviceName
    };
    try {
      await fsp.writeFile(upload.metaPath, JSON.stringify(payload), 'utf8');
    } catch {
      // ignore non-fatal meta write failure
    }
  }

  async handleUploadCancel(res, uploadId) {
    const upload = this.uploads.get(uploadId);
    if (!upload) return sendJson(res, 404, { error: 'Upload session not found' });

    this.uploads.delete(uploadId);
    this.reservedPaths.delete(upload.finalPath);
    try {
      await upload.writing;
      await upload.fh.close();
    } catch {
      // ignore
    }
    await fsp.rm(upload.tempPath, { force: true }).catch(() => {});

    const summary = {
      id: uploadId,
      direction: 'upload',
      filename: upload.filename,
      status: 'cancelled'
    };
    this.emit('transfer:update', summary);
    return sendJson(res, 200, { cancelled: true });
  }

  serializeUpload(upload) {
    const elapsedSec = Math.max(0.1, (Date.now() - upload.startedAt) / 1000);
    const speedBps = upload.receivedBytes / elapsedSec;
    const remainingBytes = Math.max(0, upload.totalSize - upload.receivedBytes);
    const etaSec = speedBps > 0 ? Math.round(remainingBytes / speedBps) : 0;

    return {
      id: upload.id,
      direction: 'upload',
      filename: upload.filename,
      deviceName: upload.deviceName,
      totalSize: upload.totalSize,
      receivedBytes: upload.receivedBytes,
      percent: Math.min(100, Math.round((upload.receivedBytes / upload.totalSize) * 100)),
      speedBps,
      etaSec,
      status: 'active'
    };
  }

  async start() {
    await this.init();

    this.httpServer = this.tlsOptions
      ? https.createServer(this.tlsOptions, (req, res) => this.handleRequest(req, res))
      : http.createServer((req, res) => this.handleRequest(req, res));
    this.httpServer.requestTimeout = 0;
    this.httpServer.keepAliveTimeout = 65_000;
    this.httpServer.headersTimeout = 66_000;
    this.httpServer.maxRequestsPerSocket = 0;

    this.httpServer.on('clientError', (_err, socket) => {
      if (socket.writable) {
        socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
      }
    });

    this.wss = new WebSocketServer({ noServer: true });
    this.httpServer.on('upgrade', (req, socket, head) => {
      let url;
      try {
        url = new URL(req.url || '/', 'http://127.0.0.1');
      } catch {
        socket.destroy();
        return;
      }
      if (url.pathname !== '/ws') {
        socket.destroy();
        return;
      }
      if (!this.validateSameOrigin(req)) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
      const token = url.searchParams.get('token') || this.getTokenFromRequest(req);
      const session = token ? this.sessions.get(token) : null;
      if (!session) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      this.wss.handleUpgrade(req, socket, head, (ws) => {
        ws._bdSessionId = session.id;
        ws._isAlive = true;
        ws.on('pong', () => { ws._isAlive = true; });
        this.wsClients.add(ws);
        ws.on('close', () => this.wsClients.delete(ws));
        ws.on('error', () => this.wsClients.delete(ws));
        ws.send(JSON.stringify({
          type: 'init',
          payload: {
            files: this.getPublicFileList(),
            clipboard: this.clipboard
          }
        }));
      });
    });

    this.wsHeartbeatTimer = setInterval(() => {
      for (const ws of this.wsClients) {
        if (!ws._isAlive) {
          this.wsClients.delete(ws);
          ws.terminate();
          continue;
        }
        ws._isAlive = false;
        try {
          ws.ping();
        } catch {
          // ignore
        }
      }
    }, 25_000);
    this.wsHeartbeatTimer.unref();

    this.cleanupTimer = setInterval(() => {
      const cutoff = Date.now() - 2 * 60 * 60 * 1000;
      for (const [id, up] of this.uploads.entries()) {
        if (up.lastActivityAt < cutoff) {
          this.uploads.delete(id);
          up.fh.close().catch(() => {});
          fsp.rm(up.tempPath, { force: true }).catch(() => {});
        }
      }
    }, 10 * 60 * 1000);
    this.cleanupTimer.unref();

    const listenOn = (port) =>
      new Promise((resolve, reject) => {
        const onError = (err) => {
          this.httpServer.removeListener('listening', onListening);
          reject(err);
        };
        const onListening = () => {
          this.httpServer.removeListener('error', onError);
          this.port = this.httpServer.address().port;
          resolve(this.port);
        };
        this.httpServer.once('error', onError);
        this.httpServer.once('listening', onListening);
        this.httpServer.listen(port, this.host);
      });

    try {
      return await listenOn(this.port);
    } catch (err) {
      if (err.code === 'EADDRINUSE' && this.port !== 0) {
        for (let offset = 1; offset <= 9; offset++) {
          const candidate = this.port + offset;
          if (candidate > 65535) break;
          try {
            return await listenOn(candidate);
          } catch (nextErr) {
            if (nextErr.code !== 'EADDRINUSE') throw nextErr;
          }
        }
        return await listenOn(0);
      }
      throw err;
    }
  }

  async stop() {
    this.mesh?.stop();
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
    if (this.wsHeartbeatTimer) clearInterval(this.wsHeartbeatTimer);

    for (const up of this.uploads.values()) {
      if (up.fingerprint) {
        await this.saveUploadMeta(up);
        await up.fh?.close().catch(() => {});
      } else {
        await up.fh?.close().catch(() => {});
        await fsp.rm(up.tempPath, { force: true }).catch(() => {});
      }
    }
    this.uploads.clear();
    this.thumbCache.clear();

    for (const ws of this.wsClients) {
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
    this.wsClients.clear();

    if (this.wss) {
      await new Promise((r) => this.wss.close(r));
    }
    if (this.httpServer) {
      this.httpServer.closeAllConnections?.();
      await new Promise((r) => this.httpServer.close(r));
    }
  }
}

module.exports = { BeamDropServer, getMimeType };
