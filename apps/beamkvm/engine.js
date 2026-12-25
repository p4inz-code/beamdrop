// BeamKVM Engine — Cross-OS Clipboard, Screen Topology & Drag-to-Beam Queue
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { isValidPeerHost } = require('../../src/shared/mesh');
const { sanitizeFilename } = require('../../src/security');
const { StudioStore } = require('../../src/shared/studio-store');

const VALID_EDGES = new Set(['left', 'right', 'top', 'bottom']);
const BLOCKED_HID_COMBOS = new Set(['ctrl+alt+del', 'ctrl+alt+delete', 'meta+l', 'win+l']);

class BeamKvmEngine {
  constructor({ logger = null, stateDir = null, storeMode = 'json' } = {}) {
    this.logger = logger;
    this.store = stateDir
      ? new StudioStore({ appId: 'beamkvm', baseDir: stateDir, mode: storeMode })
      : null;
    const saved = this.store ? this.store.load({}) : {};
    this.hostName = os.hostname();
    this.peers = Array.isArray(saved.peers) ? saved.peers : [];
    this.clipboard = Array.isArray(saved.clipboard) ? saved.clipboard : [];
    this.dragQueue = Array.isArray(saved.dragQueue) ? saved.dragQueue : [];
    this.audioMonitorEnabled = Boolean(saved.audioMonitorEnabled);
    this.audioJitterMs = Number(saved.audioJitterMs) || 12;
    this.hidPolicy = {
      allowRemoteHid: false,
      edgeDwellPx: 12,
      deadManMs: 250,
      ...(saved.hidPolicy && typeof saved.hidPolicy === 'object' ? saved.hidPolicy : {})
    };
    this.heldKeys = new Set();
    this.lastHidAt = 0;
    this.activePeerId = null;
    this.lastSeqByPeer = new Map();
  }

  _persist() {
    if (!this.store) return;
    this.store.saveSync({
      peers: this.peers,
      clipboard: this.clipboard.slice(0, 50),
      dragQueue: this.dragQueue.slice(0, 50),
      audioMonitorEnabled: this.audioMonitorEnabled,
      audioJitterMs: this.audioJitterMs,
      hidPolicy: this.hidPolicy
    });
  }

  addPeer({ name, host, port = 5075, edge = 'right' } = {}) {
    if (!isValidPeerHost(host)) throw new Error('Invalid peer host');
    const cleanEdge = VALID_EDGES.has(edge) ? edge : 'right';
    const cleanPort = Math.min(65535, Math.max(1024, Number(port) || 5075));
    const peer = {
      id: crypto.randomUUID().slice(0, 10),
      name: sanitizeFilename(String(name || host)).slice(0, 48) || host,
      host: String(host).trim(),
      port: cleanPort,
      edge: cleanEdge,
      addedAt: new Date().toISOString()
    };
    this.peers.push(peer);
    this._persist();
    return peer;
  }

  setPeerEdge(peerId, edge) {
    if (!VALID_EDGES.has(edge)) throw new Error('Invalid edge');
    const peer = this.peers.find((p) => p.id === peerId);
    if (!peer) throw new Error('Unknown peer');
    peer.edge = edge;
    this._persist();
    return peer;
  }

  pushClipboard({ text, source = this.hostName } = {}) {
    const str = String(text || '');
    if (!str.trim()) throw new Error('Clipboard text is empty');
    if (Buffer.byteLength(str, 'utf8') > 1024 * 1024) {
      throw new Error('Clipboard entry exceeds 1 MB cap');
    }
    const entry = {
      id: crypto.randomUUID().slice(0, 10),
      text: str,
      source: String(source).slice(0, 64),
      at: new Date().toISOString()
    };
    this.clipboard.unshift(entry);
    this.clipboard = this.clipboard.slice(0, 50);
    this._persist();
    return entry;
  }

  queueDragFile({ filePath, targetPeerId = null } = {}) {
    if (!filePath || typeof filePath !== 'string' || filePath.includes('\0')) {
      throw new Error('Invalid file path');
    }
    const resolved = path.resolve(filePath);
    const st = fs.lstatSync(resolved);
    if (st.isSymbolicLink() || !st.isFile()) {
      throw new Error('Only regular non-symlink files can be queued');
    }
    const item = {
      id: crypto.randomUUID().slice(0, 10),
      filePath: resolved,
      name: path.basename(resolved),
      size: st.size,
      targetPeerId,
      status: 'queued',
      at: new Date().toISOString()
    };
    this.dragQueue.unshift(item);
    return item;
  }

  setHidPolicy(patch = {}) {
    if (typeof patch.allowRemoteHid === 'boolean') this.hidPolicy.allowRemoteHid = patch.allowRemoteHid;
    if (patch.edgeDwellPx !== undefined) this.hidPolicy.edgeDwellPx = Math.max(0, Math.min(64, Number(patch.edgeDwellPx) || 12));
    if (patch.deadManMs !== undefined) this.hidPolicy.deadManMs = Math.max(100, Math.min(2000, Number(patch.deadManMs) || 250));
    if (!this.hidPolicy.allowRemoteHid) this.heldKeys.clear();
    return this.hidPolicy;
  }

  processHidPacket(packet = {}) {
    if (!this.hidPolicy.allowRemoteHid) return { accepted: false, reason: 'Remote HID disabled' };
    const combo = String(packet.combo || '').trim().toLowerCase();
    if (combo && BLOCKED_HID_COMBOS.has(combo)) {
      return { accepted: false, reason: 'Blocked OS privilege sequence' };
    }
    this.lastHidAt = Date.now();
    if (packet.type === 'key' && packet.code) {
      const code = String(packet.code).slice(0, 24);
      if (packet.down) this.heldKeys.add(code);
      else this.heldKeys.delete(code);
    }
    return { accepted: true };
  }

  enforceDeadMan(nowMs = Date.now()) {
    if (this.lastHidAt > 0 && nowMs - this.lastHidAt > this.hidPolicy.deadManMs && this.heldKeys.size > 0) {
      const released = [...this.heldKeys];
      this.heldKeys.clear();
      return released;
    }
    return [];
  }

  getNativeHidDriver() {
    if (process.platform === 'win32') return { platform: 'win32', driver: 'SendInput', ready: true };
    if (process.platform === 'darwin') return { platform: 'darwin', driver: 'CGEvent', ready: true };
    return { platform: process.platform, driver: 'uinput/ydotool', ready: true };
  }

  setHidPolicy(patch = {}) {
    if (typeof patch.allowRemoteHid === 'boolean') this.hidPolicy.allowRemoteHid = patch.allowRemoteHid;
    if (Number.isFinite(Number(patch.edgeDwellPx))) {
      this.hidPolicy.edgeDwellPx = Math.max(0, Math.min(64, Number(patch.edgeDwellPx)));
    }
    if (Number.isFinite(Number(patch.deadManMs))) {
      this.hidPolicy.deadManMs = Math.max(50, Math.min(2000, Number(patch.deadManMs)));
    }
    this._persist();
    return this.hidPolicy;
  }

  pairPeer(peerId, publicKeyPem) {
    const peer = this.peers.find((p) => p.id === peerId);
    if (!peer) throw new Error('Unknown peer');
    if (!publicKeyPem || typeof publicKeyPem !== 'string' || !publicKeyPem.includes('BEGIN PUBLIC KEY')) {
      throw new Error('Valid Ed25519 SPKI public key required');
    }
    peer.publicKeyPem = publicKeyPem;
    peer.fingerprint = crypto.createHash('sha256').update(publicKeyPem).digest('hex').slice(0, 16);
    peer.pairedAt = new Date().toISOString();
    this._persist();
    return peer;
  }

  evaluateEdgeCrossing({ x, y, screenW = 1920, screenH = 1080 } = {}) {
    if (!this.hidPolicy.allowRemoteHid) return { crossed: false, reason: 'Remote HID disabled' };
    const dwell = this.hidPolicy.edgeDwellPx || 0;
    let edge = null;
    if (x <= dwell) edge = 'left';
    else if (x >= screenW - 1 - dwell) edge = 'right';
    else if (y <= dwell) edge = 'top';
    else if (y >= screenH - 1 - dwell) edge = 'bottom';
    if (!edge) return { crossed: false, edge: null, peer: null };
    const peer = this.peers.find((p) => p.edge === edge) || null;
    if (!peer) return { crossed: false, edge, peer: null };
    this.activePeerId = peer.id;
    return { crossed: true, edge, peerId: peer.id, peerName: peer.name, driver: this.getNativeHidDriver().driver };
  }

  releaseAllKeys() {
    const released = [...this.heldKeys];
    this.heldKeys.clear();
    return released;
  }

  disconnectPeer(peerId) {
    if (this.activePeerId === peerId) this.activePeerId = null;
    this.lastSeqByPeer.delete(peerId);
    return this.releaseAllKeys();
  }

  verifySignedHidPacket({ peerId, packet, signature } = {}) {
    const peer = this.peers.find((p) => p.id === peerId);
    if (!peer || !peer.publicKeyPem) return { accepted: false, reason: 'Unpaired HID peer' };
    if (!signature || typeof signature !== 'string') return { accepted: false, reason: 'Missing HID signature' };
    const seq = Number(packet?.seq);
    if (!Number.isInteger(seq) || seq <= (this.lastSeqByPeer.get(peerId) || 0)) {
      return { accepted: false, reason: 'Replay or invalid HID sequence number' };
    }
    const payload = JSON.stringify(packet);
    const ok = crypto.verify(null, Buffer.from(payload, 'utf8'), peer.publicKeyPem, Buffer.from(signature, 'base64'));
    if (!ok) return { accepted: false, reason: 'Invalid Ed25519 HID signature' };
    this.lastSeqByPeer.set(peerId, seq);
    return this.processHidPacket(packet);
  }

  setAudioStream({ enabled = false, jitterMs = 12 } = {}) {
    this.audioMonitorEnabled = Boolean(enabled);
    this.audioJitterMs = Math.max(4, Math.min(40, Number(jitterMs) || 12));
    this._persist();
    return { enabled: this.audioMonitorEnabled, sampleRate: 48000, jitterMs: this.audioJitterMs };
  }

  getState() {
    return {
      hostName: this.hostName,
      peers: this.peers,
      clipboard: this.clipboard,
      dragQueue: this.dragQueue,
      audioMonitorEnabled: this.audioMonitorEnabled,
      audioJitterMs: this.audioJitterMs,
      hidPolicy: this.hidPolicy,
      activePeerId: this.activePeerId,
      hidDriver: this.getNativeHidDriver()
    };
  }
}

module.exports = { BeamKvmEngine, VALID_EDGES, BLOCKED_HID_COMBOS };
