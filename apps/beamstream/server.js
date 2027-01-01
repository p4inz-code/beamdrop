// BeamStream — Copyright (C) 2026 Atharva Patil (p4inz-code) | https://github.com/p4inz-code/beamdrop
// Licensed under GNU GPL-3.0-or-later. See LICENSE and NOTICE for details.

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const QRCode = require('qrcode');
const { security, mesh } = require('../../src/shared');
const { InputBridge, ALLOWED_LAYOUTS, PLAYER_SLOTS } = require('./input-bridge');
const { PluginRegistry } = require('./plugins');
const { handleObsWsMessage } = require('./obs-ws-bridge');

const MAX_SPECTATORS_HARD_CAP = 128;

function isValidIceUrl(urlStr) {
  const s = String(urlStr || '').trim();
  if (!s) return false;
  return /^(stun|stuns|turn|turns):[a-zA-Z0-9.-]+(:\d{1,5})?(\?.*)?$/i.test(s);
}

function normalizeIp(ip) {
  return String(ip || '').replace(/^::ffff:/, '');
}

function isLoopbackIp(ip) {
  const clean = normalizeIp(ip);
  return clean === '127.0.0.1' || clean === '::1' || clean === 'localhost';
}

function sanitizeIceServers(rawList, airgapMode) {
  if (airgapMode) return [];
  if (!Array.isArray(rawList)) return [];
  const out = [];
  for (const item of rawList.slice(0, 4)) {
    if (typeof item === 'string' && isValidIceUrl(item)) {
      out.push({ urls: item.trim() });
    } else if (item && typeof item === 'object' && isValidIceUrl(item.urls)) {
      const entry = { urls: String(item.urls).trim() };
      if (typeof item.username === 'string' && item.username.length <= 128) {
        entry.username = item.username;
      }
      if (typeof item.credential === 'string' && item.credential.length <= 256) {
        entry.credential = item.credential;
      }
      out.push(entry);
    }
  }
  return out;
}

const TOKEN_TTL_MS = 10 * 60 * 1000;
const MAX_ACTIVE_TOKENS = 2000;
const STREAM_MODES = new Set(['game', 'movie', 'cast']);

function isAllowedWsOrigin(req) {
  const origin = req.headers?.origin;
  if (!origin) return true;
  if (origin === 'file://' || origin === 'null') {
    return isLoopbackIp(req.socket?.remoteAddress);
  }
  try {
    const u = new URL(origin);
    const host = String(req.headers?.host || '').split(':')[0];
    if (host && u.hostname === host) return true;
    return isLoopbackIp(u.hostname) && isLoopbackIp(host || '127.0.0.1');
  } catch {
    return false;
  }
}

function sendJsonRes(res, status, obj) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(obj));
}

function stripProto(val) {
  if (!val || typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map(stripProto);
  const out = {};
  for (const [k, v] of Object.entries(val)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    out[k] = stripProto(v);
  }
  return out;
}

function safeJsonParse(raw) {
  try {
    return stripProto(JSON.parse(String(raw)));
  } catch {
    return null;
  }
}

function readJsonBody(req, limitBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (c) => {
      total += c.length;
      if (total > limitBytes) {
        req.destroy();
        return reject(new Error('Body too large'));
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(stripProto(JSON.parse(Buffer.concat(chunks).toString('utf8')))); }
      catch { resolve({}); }
    });
    req.on('error', reject);
  });
}

function detectMediaMime(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  const hdr6 = buf.subarray(0, 6).toString('ascii');
  if (hdr6 === 'GIF87a' || hdr6 === 'GIF89a') return 'image/gif';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'video/webm';
  if (buf.subarray(4, 8).toString('ascii') === 'ftyp') return 'video/mp4';
  return null;
}

class BeamStreamServer {
  constructor(options = {}) {
    this.port = options.port !== undefined ? Number(options.port) : 5070;
    this.pin = String(options.pin || String(crypto.randomInt(1000, 9999)));
    this.requirePin = options.requirePin !== false;
    this.airgapMode = !!options.airgapMode;
    this.maxSpectators = Math.min(MAX_SPECTATORS_HARD_CAP, Math.max(1, Number(options.maxSpectators) || 128));
    this.tls = options.tls && options.tls.key && options.tls.cert ? options.tls : null;
    this.customIceServers = options.iceServers || [];
    this.hostSecret = crypto.randomBytes(24).toString('hex');
    this.rateLimiter = new security.PinRateLimiter({ maxAttempts: 5, windowMs: 60000 });
    this.inputBridge = new InputBridge({ onExecute: options.onInputExecute });
    this.inputBridge.setAllowRemoteInput(!!options.allowRemoteInput);

    this.streamState = {
      active: false,
      streamMode: 'game',
      sourceName: '',
      quality: '1080p60',
      bitrateMbps: 12,
      audioEnabled: true,
      controllerLayout: 'gamepad',
      lowLatency: true,
      lobbyMessage: 'Waiting for host to start stream. Check your audio and controller slot.',
      postMessage: 'Stream ended. Thanks for joining.',
      lobbyTheme: 'lobby-cinema',
      lobbyMediaMime: '',
      startedAt: 0,
      peakViewers: 0
    };

    this.chatHistory = [];
    this.pinnedChat = null;
    this.streamMarkers = [];
    this.plugins = new PluginRegistry();
    this.obsBridgeState = { currentScene: '1. Main Feed', scenes: [], recording: false };
    this.tokens = new Map();
    this.viewers = new Map();
    this.hostSockets = new Set();
    this.gameSdkSockets = new Set();
    this.latestFrameBuf = null;
    this.latestLobbyMedia = null;

    this.server = null;
    this.wssStream = null;
    this.wssGameSdk = null;
    this.deadManTimer = null;
    this.logger = options.logger || null;
    this.mesh = new mesh.MeshDiscovery({
      app: 'beamstream',
      port: this.port,
      airgapMode: this.airgapMode,
      peersFile: options.peersFile || ''
    });
  }

  getIceServers() {
    return sanitizeIceServers(this.customIceServers, this.airgapMode);
  }

  _isAuthorizedHost(req) {
    const ip = req.socket?.remoteAddress || '';
    if (!isLoopbackIp(ip)) return false;
    const hdr = req.headers['x-beamstream-host'] || '';
    return security.timingSafeEqualStr(String(hdr), this.hostSecret);
  }

  async _handleRequest(req, res) {
    const parsed = new URL(req.url, 'http://127.0.0.1');
    const pathname = parsed.pathname;
    const method = (req.method || 'GET').toUpperCase();

    if (method === 'GET' && (pathname === '/' || pathname === '/stream')) {
      const htmlPath = path.join(__dirname, 'viewer', 'index.html');
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' ws: wss:; object-src 'none'; frame-ancestors 'self';"
      });
      const stream = fs.createReadStream(htmlPath);
      stream.on('error', () => {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
      return stream.pipe(res);
    }

    if (method === 'GET' && pathname === '/viewer/viewer.js') {
      const jsPath = path.join(__dirname, 'viewer', 'viewer.js');
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer'
      });
      const stream = fs.createReadStream(jsPath);
      stream.on('error', () => {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
      return stream.pipe(res);
    }

    if (method === 'GET' && pathname === '/api/health') {
      return sendJsonRes(res, 200, {
        ok: true,
        app: 'beamstream',
        version: '1.0.0',
        active: this.streamState.active,
        viewers: this.viewers.size,
        maxSpectators: this.maxSpectators
      });
    }

    if (method === 'POST' && pathname === '/api/auth/pin') {
      const body = await readJsonBody(req).catch(() => null);
      if (!body) return sendJsonRes(res, 413, { error: 'Payload too large' });
      const ip = normalizeIp(req.socket?.remoteAddress) || 'unknown';
      const check = this.rateLimiter.isLocked(ip);
      if (check.locked) {
        return sendJsonRes(res, 429, { error: 'Too many PIN attempts', retryAfterSec: check.retryAfterSec });
      }
      if (this.inputBridge.panicLocked) {
        return sendJsonRes(res, 403, { error: 'Stream locked by host' });
      }
      const submitted = String(body.pin || '');
      if (this.requirePin && !security.timingSafeEqualStr(submitted, this.pin)) {
        this.rateLimiter.recordFailure(ip);
        this.logger?.log('WARN', 'beamstream-auth', `Invalid PIN attempt from ${ip}`);
        return sendJsonRes(res, 401, { error: 'Invalid PIN' });
      }
      this.rateLimiter.recordSuccess(ip);
      const now = Date.now();
      for (const [k, v] of this.tokens) {
        if (now - v.createdAt > TOKEN_TTL_MS) this.tokens.delete(k);
      }
      if (this.tokens.size >= MAX_ACTIVE_TOKENS) {
        const oldest = this.tokens.keys().next().value;
        if (oldest) this.tokens.delete(oldest);
      }
      const token = crypto.randomBytes(24).toString('hex');
      const label = security.sanitizeFilename(String(body.label || 'Browser Viewer')).slice(0, 40) || 'Browser Viewer';
      this.tokens.set(token, { label, ip: normalizeIp(ip), createdAt: now });
      return sendJsonRes(res, 200, { ok: true, token, maxSpectators: this.maxSpectators });
    }

    if (method === 'GET' && pathname === '/api/stream/config') {
      return sendJsonRes(res, 200, {
        active: this.streamState.active,
        streamMode: this.streamState.streamMode,
        sourceName: this.streamState.sourceName,
        quality: this.streamState.quality,
        bitrateMbps: this.streamState.bitrateMbps,
        audioEnabled: this.streamState.audioEnabled,
        controllerLayout: this.streamState.controllerLayout,
        lowLatency: this.streamState.lowLatency,
        lobbyMessage: this.streamState.lobbyMessage,
        postMessage: this.streamState.postMessage,
        startedAt: this.streamState.startedAt,
        peakViewers: this.streamState.peakViewers,
        maxSpectators: this.maxSpectators,
        allowRemoteInput: this.inputBridge.allowRemoteInput && !this.inputBridge.panicLocked,
        airgapMode: this.airgapMode,
        iceServers: this.getIceServers()
      });
    }

    if (method === 'GET' && pathname === '/api/stream/snapshot') {
      const token = parsed.searchParams.get('token') || '';
      const session = this.tokens.get(token);
      const reqIp = normalizeIp(req.socket?.remoteAddress);
      if (!session || (Date.now() - session.createdAt > TOKEN_TTL_MS) || this.inputBridge.panicLocked || (session.ip && session.ip !== reqIp)) {
        if (session && (Date.now() - session.createdAt > TOKEN_TTL_MS)) this.tokens.delete(token);
        return sendJsonRes(res, 401, { error: 'Unauthorized' });
      }
      if (!this.latestFrameBuf) {
        res.writeHead(204);
        return res.end();
      }
      res.writeHead(200, {
        'Content-Type': 'image/jpeg',
        'Content-Disposition': 'attachment; filename="beamstream-snapshot.jpg"',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      });
      return res.end(this.latestFrameBuf);
    }

    if (method === 'GET' && pathname === '/api/stream/frame') {
      const token = parsed.searchParams.get('token') || '';
      const session = this.tokens.get(token);
      const reqIp = normalizeIp(req.socket?.remoteAddress);
      if (!session || (Date.now() - session.createdAt > TOKEN_TTL_MS) || this.inputBridge.panicLocked || (session.ip && session.ip !== reqIp)) {
        if (session && (Date.now() - session.createdAt > TOKEN_TTL_MS)) this.tokens.delete(token);
        return sendJsonRes(res, 401, { error: 'Unauthorized' });
      }
      if (!this.latestFrameBuf) {
        res.writeHead(204);
        return res.end();
      }
      res.writeHead(200, {
        'Content-Type': 'image/jpeg',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      });
      return res.end(this.latestFrameBuf);
    }

    if (method === 'POST' && pathname === '/api/host/frame') {
      if (!this._isAuthorizedHost(req)) return sendJsonRes(res, 403, { error: 'Host-only endpoint' });
      const chunks = [];
      let total = 0;
      await new Promise((resolve) => {
        req.on('data', (c) => {
          total += c.length;
          if (total <= 512 * 1024) chunks.push(c);
        });
        req.on('end', resolve);
        req.on('error', resolve);
      });
      if (total > 1024 * 1024) {
        return sendJsonRes(res, 413, { error: 'Frame too large' });
      }
      if (total === 0) {
        return sendJsonRes(res, 400, { error: 'Empty frame' });
      }
      const frameBuf = Buffer.concat(chunks);
      if (frameBuf.length < 2 || frameBuf[0] !== 0xff || frameBuf[1] !== 0xd8) {
        return sendJsonRes(res, 400, { error: 'Invalid JPEG frame' });
      }
      this.latestFrameBuf = frameBuf;
      for (const v of this.viewers.values()) {
        if (!v.webrtcConnected && v.ws && v.ws.readyState === 1 && v.ws.bufferedAmount < 1024 * 1024) {
          try { v.ws.send(frameBuf, { binary: true }); } catch (_) {}
        }
      }
      return sendJsonRes(res, 200, { ok: true });
    }

    if (method === 'POST' && pathname === '/api/host/lobby-media') {
      if (!this._isAuthorizedHost(req)) return sendJsonRes(res, 403, { error: 'Host-only endpoint' });
      const maxBytes = 50 * 1024 * 1024;
      const chunks = [];
      let total = 0;
      await new Promise((resolve) => {
        req.on('data', (c) => {
          total += c.length;
          if (total <= maxBytes) chunks.push(c);
        });
        req.on('end', resolve);
        req.on('error', resolve);
      });
      if (total > maxBytes) return sendJsonRes(res, 413, { error: 'Lobby media exceeds 50 MB limit' });
      if (total === 0) {
        this.latestLobbyMedia = null;
        this.streamState.lobbyMediaMime = '';
        return sendJsonRes(res, 200, { ok: true, cleared: true });
      }
      const buf = Buffer.concat(chunks);
      const mime = detectMediaMime(buf);
      if (!mime) return sendJsonRes(res, 400, { error: 'Unsupported or invalid media file signature' });
      if (mime.startsWith('image/') && total > 15 * 1024 * 1024) {
        return sendJsonRes(res, 413, { error: 'Image/GIF exceeds 15 MB limit' });
      }
      this.latestLobbyMedia = { buf, mime, updatedAt: Date.now() };
      this.streamState.lobbyMediaMime = mime;
      this._broadcastToViewers({
        type: 'lobby_update',
        active: this.streamState.active,
        lobbyMessage: this.streamState.lobbyMessage,
        postMessage: this.streamState.postMessage,
        lobbyTheme: this.streamState.lobbyTheme,
        lobbyMediaMime: mime,
        lobbyMediaVersion: this.latestLobbyMedia.updatedAt
      });
      return sendJsonRes(res, 200, { ok: true, mime, size: buf.length });
    }

    if (method === 'GET' && pathname === '/api/lobby/media') {
      const token = parsed.searchParams.get('token') || '';
      const session = this.tokens.get(token);
      const reqIp = normalizeIp(req.socket?.remoteAddress);
      if (!session || (Date.now() - session.createdAt > TOKEN_TTL_MS) || this.inputBridge.panicLocked || (session.ip && session.ip !== reqIp)) {
        return sendJsonRes(res, 401, { error: 'Unauthorized' });
      }
      if (!this.latestLobbyMedia) {
        res.writeHead(204);
        return res.end();
      }
      res.writeHead(200, {
        'Content-Type': this.latestLobbyMedia.mime,
        'Content-Length': this.latestLobbyMedia.buf.length,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      });
      return res.end(this.latestLobbyMedia.buf);
    }

    if (method === 'GET' && pathname === '/api/viewers') {
      if (!this._isAuthorizedHost(req)) return sendJsonRes(res, 403, { error: 'Host-only endpoint' });
      return sendJsonRes(res, 200, {
        viewers: [...this.viewers.values()].map((v) => ({
          id: v.id,
          label: v.label,
          ip: v.ip,
          slot: v.slot,
          canControl: v.canControl,
          handRaised: !!v.handRaised,
          rttMs: v.rttMs || 0
        }))
      });
    }

    if (method === 'POST' && pathname === '/api/host/state') {
      if (!this._isAuthorizedHost(req)) return sendJsonRes(res, 403, { error: 'Host-only endpoint' });
      const b = await readJsonBody(req).catch(() => ({}));
      if (typeof b.active === 'boolean') {
        const wasActive = this.streamState.active;
        this.streamState.active = b.active;
        if (b.active) {
          this.streamState.startedAt = this.streamState.startedAt || Date.now();
        } else {
          this.latestFrameBuf = null;
          this.streamState.hasEnded = wasActive || this.streamState.hasEnded;
          for (const v of this.viewers.values()) v.webrtcConnected = false;
        }
      }
      if (typeof b.streamMode === 'string' && STREAM_MODES.has(b.streamMode)) this.streamState.streamMode = b.streamMode;
      if (typeof b.sourceName === 'string') this.streamState.sourceName = b.sourceName.slice(0, 80);
      if (typeof b.quality === 'string') this.streamState.quality = b.quality.slice(0, 24);
      if (Number.isFinite(Number(b.bitrateMbps))) {
        const val = Number(b.bitrateMbps);
        this.streamState.bitrateMbps = val === 0 ? 0 : Math.min(1000, Math.max(2, val));
      }
      if (typeof b.audioEnabled === 'boolean') this.streamState.audioEnabled = b.audioEnabled;
      if (typeof b.allowRemoteInput === 'boolean') this.inputBridge.setAllowRemoteInput(b.allowRemoteInput);
      if (typeof b.airgapMode === 'boolean') {
        this.airgapMode = b.airgapMode;
        this.mesh.airgapMode = this.airgapMode;
        if (this.airgapMode) this.mesh.stop();
        else this.mesh.startBeacon();
      }
      if (typeof b.controllerLayout === 'string' && ALLOWED_LAYOUTS.has(b.controllerLayout)) {
        this.streamState.controllerLayout = b.controllerLayout;
      }
      this._broadcastToViewers({ type: 'stream_state', state: this.streamState });
      return sendJsonRes(res, 200, { ok: true, state: this.streamState });
    }

    const roleMatch = pathname.match(/^\/api\/viewers\/([^/]+)\/role$/);
    if (method === 'POST' && roleMatch) {
      if (!this._isAuthorizedHost(req)) return sendJsonRes(res, 403, { error: 'Host-only endpoint' });
      const v = this.viewers.get(roleMatch[1]);
      if (!v) return sendJsonRes(res, 404, { error: 'Viewer not found' });
      const b = await readJsonBody(req).catch(() => ({}));
      const rawSlot = String(b.slot || 'spectator').trim();
      const slot = /^p[1-4]$/i.test(rawSlot) ? rawSlot.toUpperCase() : rawSlot;
      const nextSlot = PLAYER_SLOTS.has(slot) ? slot : 'spectator';
      const canControl = !!b.canControl && PLAYER_SLOTS.has(nextSlot);
      if (PLAYER_SLOTS.has(nextSlot)) {
        for (const other of this.viewers.values()) {
          if (other.id !== v.id && other.slot === nextSlot) {
            other.slot = 'spectator';
            other.canControl = false;
            this.inputBridge.zeroViewerInputs(other.id);
            this._sendJson(other.ws, {
              type: 'role_updated',
              slot: 'spectator',
              canControl: false,
              layout: this.streamState.controllerLayout
            });
            this._broadcastGameSdk({ type: 'player_updated', viewerId: other.id, label: other.label, slot: 'spectator', canControl: false });
          }
        }
      }
      v.slot = nextSlot;
      v.canControl = canControl;
      v.handRaised = false;
      if (!canControl) this.inputBridge.zeroViewerInputs(v.id);
      this._sendJson(v.ws, {
        type: 'role_updated',
        slot: v.slot,
        canControl: v.canControl,
        layout: this.streamState.controllerLayout
      });
      this._broadcastGameSdk({ type: 'player_updated', viewerId: v.id, label: v.label, slot: v.slot, canControl: v.canControl });
      return sendJsonRes(res, 200, { ok: true, id: v.id, slot: v.slot, canControl: v.canControl });
    }

    const kickMatch = pathname.match(/^\/api\/viewers\/([^/]+)\/kick$/);
    if (method === 'POST' && kickMatch) {
      if (!this._isAuthorizedHost(req)) return sendJsonRes(res, 403, { error: 'Host-only endpoint' });
      const v = this.viewers.get(kickMatch[1]);
      if (!v) return sendJsonRes(res, 404, { error: 'Viewer not found' });
      this.inputBridge.zeroViewerInputs(v.id);
      if (v.token) this.tokens.delete(v.token);
      this._sendJson(v.ws, { type: 'kicked' });
      try { v.ws.close(4003, 'Kicked by host'); } catch (_) {}
      this.viewers.delete(v.id);
      return sendJsonRes(res, 200, { ok: true });
    }

    if (method === 'POST' && pathname === '/api/host/haptic') {
      if (!this._isAuthorizedHost(req)) return sendJsonRes(res, 403, { error: 'Host-only endpoint' });
      const b = await readJsonBody(req).catch(() => ({}));
      const count = this.sendHaptic(b.slot || 'all', b.ms);
      return sendJsonRes(res, 200, { ok: true, delivered: count });
    }

    if (method === 'POST' && pathname === '/api/panic-lock') {
      if (!this._isAuthorizedHost(req)) return sendJsonRes(res, 403, { error: 'Host-only endpoint' });
      this.logger?.log('WARN', 'beamstream-sec', 'Panic Lock triggered by host');
      this.triggerPanicLock();
      return sendJsonRes(res, 200, { ok: true, panicLocked: true });
    }

    if (method === 'GET' && pathname === '/api/diagnostics') {
      if (!this._isAuthorizedHost(req)) return sendJsonRes(res, 403, { error: 'Host-only endpoint' });
      return sendJsonRes(res, 200, {
        app: 'beamstream',
        port: this.port,
        airgapMode: this.airgapMode,
        allowRemoteInput: this.inputBridge.allowRemoteInput,
        panicLocked: this.inputBridge.panicLocked,
        viewers: this.viewers.size,
        recentLines: this.logger ? this.logger.recentLines.slice(-40) : [],
        recentErrors: this.logger ? this.logger.recentErrors.slice(-20) : []
      });
    }

    if (method === 'GET' && pathname === '/api/stream/health') {
      if (!this._isAuthorizedHost(req)) return sendJsonRes(res, 403, { error: 'Host-only endpoint' });
      const rtts = [];
      const slotsUsed = [];
      for (const v of this.viewers.values()) {
        if (typeof v.rttMs === 'number' && Number.isFinite(v.rttMs)) rtts.push(v.rttMs);
        if (v.slot) slotsUsed.push(v.slot);
      }
      const avgRttMs = rtts.length ? Math.round(rtts.reduce((a, b) => a + b, 0) / rtts.length) : 0;
      const maxRttMs = rtts.length ? Math.max(...rtts) : 0;
      return sendJsonRes(res, 200, {
        active: this.streamState.active,
        streamMode: this.streamState.streamMode,
        quality: this.streamState.quality,
        bitrateMbps: this.streamState.bitrateMbps,
        activeViewers: this.viewers.size,
        maxSpectators: this.maxSpectators,
        peakViewers: this.streamState.peakViewers,
        avgRttMs,
        maxRttMs,
        slotsUsed,
        panicLocked: this.inputBridge.panicLocked,
        markerCount: this.streamMarkers.length
      });
    }

    if (method === 'GET' && pathname === '/api/stream/markers') {
      if (!this._isAuthorizedHost(req)) return sendJsonRes(res, 403, { error: 'Host-only endpoint' });
      return sendJsonRes(res, 200, { markers: this.streamMarkers });
    }

    if (method === 'POST' && pathname === '/api/stream/markers') {
      if (!this._isAuthorizedHost(req)) return sendJsonRes(res, 403, { error: 'Host-only endpoint' });
      const b = await readJsonBody(req).catch(() => ({}));
      const label = String(b.label || 'Highlight').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 120) || 'Highlight';
      const category = String(b.category || 'highlight').replace(/[^a-z0-9_-]/gi, '').slice(0, 24) || 'highlight';
      const now = Date.now();
      const offsetMs = this.streamState.startedAt ? Math.max(0, now - this.streamState.startedAt) : 0;
      const marker = {
        id: this.streamMarkers.length ? this.streamMarkers[this.streamMarkers.length - 1].id + 1 : 1,
        offsetMs,
        timestamp: new Date(now).toISOString(),
        label,
        category
      };
      this.streamMarkers.push(marker);
      if (this.streamMarkers.length > 500) this.streamMarkers.splice(0, this.streamMarkers.length - 500);
      return sendJsonRes(res, 200, { ok: true, marker });
    }

    if (method === 'GET' && pathname === '/api/plugins') {
      if (!this._isAuthorizedHost(req)) return sendJsonRes(res, 403, { error: 'Host-only endpoint' });
      return sendJsonRes(res, 200, { plugins: this.plugins.listPlugins() });
    }

    if (method === 'POST' && pathname === '/api/plugins/toggle') {
      if (!this._isAuthorizedHost(req)) return sendJsonRes(res, 403, { error: 'Host-only endpoint' });
      const b = await readJsonBody(req).catch(() => ({}));
      const updated = this.plugins.setPluginEnabled(b.id, b.enabled);
      if (!updated) return sendJsonRes(res, 404, { error: 'Unknown plugin' });
      return sendJsonRes(res, 200, { ok: true, plugin: updated });
    }

    if (method === 'GET' && pathname === '/api/stream/speedtest') {
      if (!this._isAuthorizedHost(req)) return sendJsonRes(res, 403, { error: 'Host-only endpoint' });
      const payload = Buffer.alloc(512 * 1024, 0x42);
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(payload.length),
        'Cache-Control': 'no-store'
      });
      res.end(payload);
      return;
    }

    if (method === 'GET' && pathname === '/api/mesh/peers') {
      if (!this._isAuthorizedHost(req)) return sendJsonRes(res, 403, { error: 'Host-only endpoint' });
      const probe = parsed.searchParams.get('probe') === '1';
      const peers = await this.mesh.getPeers({ probe });
      return sendJsonRes(res, 200, { peers });
    }

    if (method === 'POST' && pathname === '/api/mesh/peers') {
      if (!this._isAuthorizedHost(req)) return sendJsonRes(res, 403, { error: 'Host-only endpoint' });
      const b = await readJsonBody(req).catch(() => ({}));
      const out = await this.mesh.addManualPeer(b.host, b.label);
      return sendJsonRes(res, out.ok ? 200 : 400, out);
    }

    const delPeerMatch = pathname.match(/^\/api\/mesh\/peers\/([^/]+)$/);
    if (method === 'DELETE' && delPeerMatch) {
      if (!this._isAuthorizedHost(req)) return sendJsonRes(res, 403, { error: 'Host-only endpoint' });
      let peerHost = '';
      try {
        peerHost = decodeURIComponent(delPeerMatch[1]);
      } catch (_) {
        return sendJsonRes(res, 400, { error: 'Malformed peer id' });
      }
      const out = await this.mesh.removeManualPeer(peerHost);
      return sendJsonRes(res, 200, out);
    }

    return sendJsonRes(res, 404, { error: 'Not found' });
  }

  sendHaptic(slot, rawMs) {
    if (this.inputBridge.panicLocked) return 0;
    const ms = Math.min(400, Math.max(10, Math.trunc(Number(rawMs) || 80)));
    const target = String(slot || 'all');
    const now = Date.now();
    let delivered = 0;
    for (const v of this.viewers.values()) {
      if (!v.canControl) continue;
      if (target !== 'all' && v.slot !== target) continue;
      if (now - (v.lastHapticAt || 0) < 150) continue;
      v.lastHapticAt = now;
      this._sendJson(v.ws, { type: 'haptic', ms });
      delivered++;
    }
    return delivered;
  }

  triggerPanicLock() {
    this.inputBridge.setPanicLock(true);
    this.tokens.clear();
    for (const v of this.viewers.values()) {
      this._sendJson(v.ws, { type: 'panic_lock' });
      try { v.ws.close(4008, 'Panic lock'); } catch (_) {}
    }
    this.viewers.clear();
    this._broadcastGameSdk({ type: 'panic_lock' });
  }

  _sendJson(ws, obj) {
    if (ws && ws.readyState === 1) {
      try { ws.send(JSON.stringify(obj)); } catch (_) {}
    }
  }

  _broadcastToViewers(obj) {
    for (const v of this.viewers.values()) {
      this._sendJson(v.ws, obj);
    }
  }

  _broadcastGameSdk(obj) {
    for (const ws of this.gameSdkSockets) {
      this._sendJson(ws, obj);
    }
  }

  broadcastHostEvent(obj) {
    for (const ws of this.hostSockets) {
      this._sendJson(ws, obj);
    }
  }

  async start() {
    const reqHandler = (req, res) => {
      req.socket?.setNoDelay?.(true);
      this._handleRequest(req, res).catch(() => {
        if (!res.headersSent) sendJsonRes(res, 500, { error: 'Internal error' });
      });
    };
    this.server = this.tls
      ? https.createServer({ key: this.tls.key, cert: this.tls.cert }, reqHandler)
      : http.createServer(reqHandler);
    this.server.headersTimeout = 10_000;
    this.server.requestTimeout = 30_000;
    this.server.keepAliveTimeout = 65_000;
    this.wssStream = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
    this.wssGameSdk = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
    this.wssObs = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

    this.wssObs.on('connection', (ws) => {
      this._sendJson(ws, { op: 0, d: { obsWebSocketVersion: '5.5.0', rpcVersion: 1 } });
      ws.on('message', (raw) => {
        const reply = handleObsWsMessage(this, String(raw));
        if (reply) this._sendJson(ws, reply);
      });
    });

    this.server.on('upgrade', (req, socket, head) => {
      socket.setNoDelay?.(true);
      if (!isAllowedWsOrigin(req)) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
      const parsed = new URL(req.url, 'http://127.0.0.1');
      if (parsed.pathname === '/ws/game-sdk') {
        const ip = req.socket?.remoteAddress || '';
        if (!isLoopbackIp(ip)) {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          socket.destroy();
          return;
        }
        this.wssGameSdk.handleUpgrade(req, socket, head, (ws) => {
          this.wssGameSdk.emit('connection', ws, req);
        });
        return;
      }

      if (parsed.pathname === '/ws/obs') {
        const ip = req.socket?.remoteAddress || '';
        const token = parsed.searchParams.get('token') || req.headers['x-beamstream-host'] || '';
        if (!isLoopbackIp(ip) || !security.timingSafeEqualStr(String(token), this.hostSecret)) {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          socket.destroy();
          return;
        }
        this.wssObs.handleUpgrade(req, socket, head, (ws) => {
          this.wssObs.emit('connection', ws, req);
        });
        return;
      }

      if (parsed.pathname === '/ws/stream') {
        const role = parsed.searchParams.get('role') || 'viewer';
        const token = parsed.searchParams.get('token') || '';
        if (role === 'host') {
          if (!isLoopbackIp(req.socket?.remoteAddress) || !security.timingSafeEqualStr(token, this.hostSecret)) {
            socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
            socket.destroy();
            return;
          }
          this.wssStream.handleUpgrade(req, socket, head, (ws) => {
            this.wssStream.emit('connection', ws, req, { role: 'host' });
          });
          return;
        }

        const session = this.tokens.get(token);
        const reqIp = normalizeIp(req.socket?.remoteAddress);
        if (!session || (Date.now() - session.createdAt > TOKEN_TTL_MS) || this.inputBridge.panicLocked || (session.ip && session.ip !== reqIp)) {
          if (session && (Date.now() - session.createdAt > TOKEN_TTL_MS)) this.tokens.delete(token);
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }
        if (this.viewers.size >= this.maxSpectators) {
          socket.write('HTTP/1.1 429 Too Many Viewers\r\n\r\n');
          socket.destroy();
          return;
        }
        this.wssStream.handleUpgrade(req, socket, head, (ws) => {
          this.wssStream.emit('connection', ws, req, { role: 'viewer', session, token });
        });
        return;
      }

      socket.destroy();
    });

    this.wssGameSdk.on('connection', (ws) => {
      ws.on('error', () => {});
      this.gameSdkSockets.add(ws);
      this._sendJson(ws, {
        type: 'sdk_welcome',
        layout: this.streamState.controllerLayout,
        players: [...this.viewers.values()].map((v) => ({ id: v.id, label: v.label, slot: v.slot, canControl: v.canControl }))
      });
      ws.on('message', (buf, isBinary) => {
        if (isBinary) return;
        const msg = safeJsonParse(buf);
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'set_layout' && ALLOWED_LAYOUTS.has(msg.layout)) {
          this.streamState.controllerLayout = msg.layout;
          this._broadcastToViewers({ type: 'layout_updated', layout: msg.layout });
        } else if (msg.type === 'haptic') {
          this.sendHaptic(msg.slot || 'all', msg.ms);
        }
      });
      ws.on('close', () => this.gameSdkSockets.delete(ws));
    });

    this.wssStream.on('connection', (ws, req, ctx) => {
      ws.on('error', () => {});
      ws._isAlive = true;
      ws.on('pong', () => { ws._isAlive = true; });
      if (ctx.role === 'host') {
        this.hostSockets.add(ws);
        ws.on('message', (buf, isBinary) => {
        if (isBinary) return;
          const msg = safeJsonParse(buf);
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'chat') {
            const text = String(msg.text || '').trim().slice(0, 400);
            if (!text) return;
            const entry = { id: crypto.randomBytes(4).toString('hex'), sender: 'Host', role: 'host', text, at: new Date().toISOString() };
            this.chatHistory.push(entry);
            if (this.chatHistory.length > 500) this.chatHistory.shift();
            this._broadcastToViewers({ type: 'chat', entry });
            for (const h of this.hostSockets) this._sendJson(h, { type: 'chat', entry });
            return;
          }
          if (msg.type === 'host_lobby_update') {
            if (typeof msg.active === 'boolean') {
              if (!msg.active) {
                this.latestFrameBuf = null;
                this.streamState.hasEnded = this.streamState.active || this.streamState.hasEnded;
                for (const v of this.viewers.values()) v.webrtcConnected = false;
              }
              this.streamState.active = msg.active;
            }
            if (typeof msg.lobbyMessage === 'string') this.streamState.lobbyMessage = msg.lobbyMessage.slice(0, 200);
            if (typeof msg.postMessage === 'string') this.streamState.postMessage = msg.postMessage.slice(0, 200);
            if (typeof msg.lobbyTheme === 'string') this.streamState.lobbyTheme = msg.lobbyTheme.slice(0, 32);
            if (typeof msg.lowLatency === 'boolean') this.streamState.lowLatency = msg.lowLatency;
            this._broadcastToViewers({
              type: 'lobby_update',
              active: this.streamState.active,
              hasEnded: Boolean(this.streamState.hasEnded),
              lobbyMessage: this.streamState.lobbyMessage,
              postMessage: this.streamState.postMessage,
              lobbyTheme: this.streamState.lobbyTheme,
              lobbyMediaMime: this.streamState.lobbyMediaMime,
              lobbyMediaVersion: this.latestLobbyMedia?.updatedAt || 0,
              lowLatency: this.streamState.lowLatency,
              durationSec: msg.durationSec || 0,
              peakViewers: this.streamState.peakViewers
            });
            return;
          }
          if (msg.viewerId && this.viewers.has(msg.viewerId)) {
            this._sendJson(this.viewers.get(msg.viewerId).ws, msg);
          }
        });
        ws.on('close', () => this.hostSockets.delete(ws));
        return;
      }

      const viewerId = crypto.randomBytes(8).toString('hex');
      const viewer = {
        id: viewerId,
        token: ctx.token || '',
        label: ctx.session.label,
        ip: ctx.session.ip,
        slot: 'spectator',
        canControl: false,
        handRaised: false,
        lastHandAt: 0,
        lastHapticAt: 0,
        rttMs: 0,
        lastInputAt: 0,
        chatTimestamps: [],
        wsMsgWindowAt: 0,
        wsMsgCount: 0,
        ws
      };
      this.viewers.set(viewerId, viewer);
      if (this.viewers.size > this.streamState.peakViewers) {
        this.streamState.peakViewers = this.viewers.size;
      }

      this._sendJson(ws, {
        type: 'welcome',
        viewerId,
        slot: viewer.slot,
        canControl: viewer.canControl,
        layout: this.streamState.controllerLayout,
        active: this.streamState.active,
        lowLatency: this.streamState.lowLatency,
        lobbyMessage: this.streamState.lobbyMessage,
        postMessage: this.streamState.postMessage,
        lobbyTheme: this.streamState.lobbyTheme,
        lobbyMediaMime: this.streamState.lobbyMediaMime,
        lobbyMediaVersion: this.latestLobbyMedia?.updatedAt || 0,
        chatHistory: this.chatHistory.slice(-30),
        iceServers: this.getIceServers()
      });

      for (const h of this.hostSockets) {
        this._sendJson(h, { type: 'viewer_join', viewerId, label: viewer.label, ip: viewer.ip });
      }
      this._broadcastGameSdk({ type: 'player_joined', viewerId, label: viewer.label, slot: viewer.slot });

      ws.on('message', (buf, isBinary) => {
        if (isBinary) return;
        const now = Date.now();
        if (now - viewer.wsMsgWindowAt > 1000) {
          viewer.wsMsgWindowAt = now;
          viewer.wsMsgCount = 0;
        }
        if (++viewer.wsMsgCount > 240) return;
        const msg = safeJsonParse(buf);
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'input') {
          viewer.lastInputAt = now;
          const res = this.inputBridge.processInput(viewer, msg.event);
          if (res.accepted) {
            this._broadcastGameSdk({
              type: 'game_input',
              viewerId,
              slot: viewer.slot,
              event: res.event
            });
          }
          return;
        }
        if (msg.type === 'raise_hand') {
          if (now - viewer.lastHandAt < 5000) return;
          viewer.lastHandAt = now;
          viewer.handRaised = true;
          for (const h of this.hostSockets) {
            this._sendJson(h, { type: 'hand_raised', viewerId, label: viewer.label });
          }
          return;
        }
        if (msg.type === 'webrtc_state') {
          viewer.webrtcConnected = Boolean(msg.connected);
          return;
        }
        if (msg.type === 'request_offer') {
          for (const h of this.hostSockets) {
            this._sendJson(h, { type: 'request_offer', viewerId });
          }
          return;
        }
        if (msg.type === 'rtt_report') {
          const rtt = Math.max(0, Math.min(9999, Number(msg.rttMs) || 0));
          viewer.rttMs = rtt;
          if (this.streamState.streamMode === 'game' && rtt > 180) {
            const targetMbps = Math.max(3, Math.round(this.streamState.bitrateMbps * 0.7));
            for (const h of this.hostSockets) {
              this._sendJson(h, { type: 'bitrate_hint', viewerId, rttMs: rtt, targetMbps });
            }
          }
          return;
        }
        if (msg.type === 'chat') {
          viewer.chatTimestamps = viewer.chatTimestamps.filter((t) => now - t < 4000);
          if (viewer.chatTimestamps.length >= 5) return;
          const text = String(msg.text || '').trim().slice(0, 400);
          if (!text) return;
          viewer.chatTimestamps.push(now);
          const entry = { id: crypto.randomBytes(4).toString('hex'), sender: viewer.label, role: viewer.slot, text, at: new Date().toISOString() };
          this.chatHistory.push(entry);
          if (this.chatHistory.length > 500) this.chatHistory.shift();
          this._broadcastToViewers({ type: 'chat', entry });
          for (const h of this.hostSockets) this._sendJson(h, { type: 'chat', entry });
          return;
        }
        if (msg.type === 'answer' || msg.type === 'ice') {
          const safeSignal = msg.type === 'answer'
            ? { type: 'answer', sdp: msg.sdp, viewerId }
            : { type: 'ice', candidate: msg.candidate, viewerId };
          for (const h of this.hostSockets) {
            this._sendJson(h, safeSignal);
          }
        }
      });

      ws.on('close', () => {
        this.inputBridge.zeroViewerInputs(viewerId);
        this.viewers.delete(viewerId);
        for (const h of this.hostSockets) {
          this._sendJson(h, { type: 'viewer_leave', viewerId });
        }
        this._broadcastGameSdk({ type: 'player_left', viewerId });
      });
    });

    this.deadManTimer = setInterval(() => {
      const now = Date.now();
      for (const v of this.viewers.values()) {
        if (v.canControl && v.lastInputAt > 0 && now - v.lastInputAt > 500) {
          this.inputBridge.zeroViewerInputs(v.id);
          v.lastInputAt = 0;
        }
      }
    }, 250);
    this.deadManTimer.unref?.();

    this.wsHeartbeatTimer = setInterval(() => {
      for (const v of this.viewers.values()) {
        if (v.ws._isAlive === false) {
          try { v.ws.terminate(); } catch (_) {}
          continue;
        }
        v.ws._isAlive = false;
        try { v.ws.ping(); } catch (_) {}
      }
    }, 25_000);
    this.wsHeartbeatTimer.unref?.();

    await new Promise((resolve, reject) => {
      const onErr = (err) => {
        this.server.removeListener('listening', onListen);
        reject(err);
      };
      const onListen = () => {
        this.server.removeListener('error', onErr);
        const addr = this.server.address();
        this.port = addr && typeof addr === 'object' ? addr.port : this.port;
        this.mesh.port = this.port;
        resolve();
      };
      this.server.once('error', onErr);
      this.server.once('listening', onListen);
      this.server.listen(this.port, '0.0.0.0');
    });
    await this.mesh.loadManualPeers();
    if (!this.airgapMode && this.port !== 0) {
      this.mesh.startBeacon();
    }
    return this.port;
  }

  async getQrDataUrl(baseUrl) {
    return QRCode.toDataURL(baseUrl, { margin: 1, width: 220 });
  }

  async stop() {
    this.mesh.stop();
    if (this.deadManTimer) clearInterval(this.deadManTimer);
    if (this.wsHeartbeatTimer) clearInterval(this.wsHeartbeatTimer);
    this.inputBridge.zeroAllInputs();
    for (const v of this.viewers.values()) {
      try { v.ws.terminate(); } catch (_) {}
    }
    this.viewers.clear();
    for (const h of this.hostSockets) {
      try { h.terminate(); } catch (_) {}
    }
    this.hostSockets.clear();
    if (this.wssStream) {
      for (const c of this.wssStream.clients) {
        try { c.terminate(); } catch (_) {}
      }
      this.wssStream.close();
    }
    if (this.wssGameSdk) {
      for (const c of this.wssGameSdk.clients) {
        try { c.terminate(); } catch (_) {}
      }
      this.wssGameSdk.close();
    }
    if (this.wssObs) {
      for (const c of this.wssObs.clients) {
        try { c.terminate(); } catch (_) {}
      }
      this.wssObs.close();
    }
    this.gameSdkSockets.clear();
    if (this.server) {
      this.server.closeAllConnections?.();
      await new Promise((resolve) => this.server.close(resolve));
    }
  }
}

module.exports = {
  BeamStreamServer,
  MAX_SPECTATORS_HARD_CAP,
  isValidIceUrl,
  sanitizeIceServers,
  isLoopbackIp
};
