// BeamKVM Engine — Cross-OS Clipboard, Screen Topology & Drag-to-Beam Queue
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { isValidPeerHost } = require('../../src/shared/mesh');
const { sanitizeFilename } = require('../../src/security');

const VALID_EDGES = new Set(['left', 'right', 'top', 'bottom']);

class BeamKvmEngine {
  constructor({ logger = null } = {}) {
    this.logger = logger;
    this.hostName = os.hostname();
    this.peers = [];
    this.clipboard = [];
    this.dragQueue = [];
    this.audioMonitorEnabled = false;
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
    return peer;
  }

  setPeerEdge(peerId, edge) {
    if (!VALID_EDGES.has(edge)) throw new Error('Invalid edge');
    const peer = this.peers.find((p) => p.id === peerId);
    if (!peer) throw new Error('Unknown peer');
    peer.edge = edge;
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

  getState() {
    return {
      hostName: this.hostName,
      peers: this.peers,
      clipboard: this.clipboard,
      dragQueue: this.dragQueue,
      audioMonitorEnabled: this.audioMonitorEnabled
    };
  }
}

module.exports = { BeamKvmEngine, VALID_EDGES };
