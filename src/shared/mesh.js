// BeamSuite Shared Network Mesh — Copyright (C) 2026 Atharva Patil (p4inz-code)
// Licensed under GNU GPL-3.0-or-later. See LICENSE and NOTICE for details.

const dgram = require('dgram');
const http = require('http');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');

const MESH_BEACON_PORT = 5059;
const PEER_TTL_MS = 20_000;

function isValidPeerHost(raw) {
  const s = String(raw || '').trim();
  if (!s || s.length > 120) return false;
  return /^[a-zA-Z0-9.-]+$/.test(s);
}

function probeHealth(host, port, timeoutMs = 1200) {
  return new Promise((resolve) => {
    if (!isValidPeerHost(host)) return resolve(null);
    const req = http.get({
      hostname: host,
      port,
      path: '/api/health',
      headers: { Connection: 'close' },
      timeout: timeoutMs
    }, (res) => {
      let raw = '';
      res.on('data', (c) => {
        if (raw.length < 4096) raw += c;
      });
      res.on('end', () => {
        try {
          const data = JSON.parse(raw);
          if (data && data.ok) return resolve({ port, app: data.app || 'beamdrop', version: data.version || '' });
        } catch (_) {}
        resolve(null);
      });
    });
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.on('error', () => resolve(null));
  });
}

class MeshDiscovery {
  constructor(options = {}) {
    this.app = options.app === 'beamstream' ? 'beamstream' : 'beamdrop';
    this.port = Number(options.port) || (this.app === 'beamstream' ? 5070 : 5050);
    this.label = String(options.label || 'Beam PC').slice(0, 40);
    this.airgapMode = !!options.airgapMode;
    this.peersFile = options.peersFile || '';
    this.beaconPort = Number(options.beaconPort) || MESH_BEACON_PORT;

    this.discovered = new Map();
    this.manualPeers = new Map();
    this.socket = null;
    this.timer = null;
  }

  async loadManualPeers() {
    if (!this.peersFile || !fs.existsSync(this.peersFile)) return;
    try {
      const data = JSON.parse(await fsp.readFile(this.peersFile, 'utf8'));
      if (Array.isArray(data)) {
        for (const p of data.slice(0, 64)) {
          if (p && isValidPeerHost(p.host)) {
            this.manualPeers.set(p.host, {
              host: p.host,
              label: String(p.label || p.host).slice(0, 40),
              manual: true
            });
          }
        }
      }
    } catch (_) {}
  }

  async saveManualPeers() {
    if (!this.peersFile) return;
    try {
      await fsp.mkdir(path.dirname(this.peersFile), { recursive: true });
      await fsp.writeFile(this.peersFile, JSON.stringify([...this.manualPeers.values()], null, 2), 'utf8');
    } catch (_) {}
  }

  async addManualPeer(host, label = '') {
    const clean = String(host || '').trim();
    if (!isValidPeerHost(clean)) return { ok: false, error: 'Invalid host or IP' };
    const entry = {
      host: clean,
      label: String(label || clean).replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 40) || clean,
      manual: true
    };
    this.manualPeers.set(clean, entry);
    await this.saveManualPeers();
    return { ok: true, peer: entry };
  }

  async removeManualPeer(host) {
    const existed = this.manualPeers.delete(String(host || '').trim());
    if (existed) await this.saveManualPeers();
    return { ok: existed };
  }

  startBeacon() {
    if (this.airgapMode || this.socket) return;
    try {
      const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      sock.on('error', () => {});
      sock.on('message', (msg, rinfo) => {
        try {
          const data = JSON.parse(String(msg));
          if (!data || !isValidPeerHost(rinfo.address)) return;
          if (data.app !== 'beamdrop' && data.app !== 'beamstream') return;
          const key = `${rinfo.address}:${Number(data.port) || 0}`;
          this.discovered.set(key, {
            host: rinfo.address,
            port: Number(data.port) || 5050,
            app: data.app,
            label: String(data.label || rinfo.address).slice(0, 40),
            lastSeen: Date.now(),
            manual: false
          });
        } catch (_) {}
      });
      sock.bind(this.beaconPort, () => {
        try { sock.setBroadcast(true); } catch (_) {}
      });
      this.socket = sock;
      this.timer = setInterval(() => this._sendBeacon(), 5000);
      this.timer.unref?.();
    } catch (_) {}
  }

  _sendBeacon() {
    if (!this.socket || this.airgapMode) return;
    const payload = Buffer.from(JSON.stringify({
      app: this.app,
      port: this.port,
      label: this.label
    }));
    try {
      this.socket.send(payload, 0, payload.length, this.beaconPort, '255.255.255.255');
    } catch (_) {}
  }

  async getPeers({ probe = false } = {}) {
    const now = Date.now();
    for (const [k, v] of this.discovered) {
      if (now - v.lastSeen > PEER_TTL_MS) this.discovered.delete(k);
    }

    const byHost = new Map();
    for (const d of this.discovered.values()) {
      const cur = byHost.get(d.host) || { host: d.host, label: d.label, dropPort: null, streamPort: null, manual: false, online: true };
      if (d.app === 'beamdrop') cur.dropPort = d.port;
      if (d.app === 'beamstream') cur.streamPort = d.port;
      byHost.set(d.host, cur);
    }

    const manualList = [...this.manualPeers.values()];
    if (probe && manualList.length > 0) {
      await Promise.all(manualList.map(async (m) => {
        const cur = byHost.get(m.host) || { host: m.host, label: m.label, dropPort: null, streamPort: null, manual: true, online: false };
        cur.manual = true;
        const [dRes, sRes] = await Promise.all([probeHealth(m.host, 5050), probeHealth(m.host, 5070)]);
        if (dRes) { cur.dropPort = dRes.port; cur.online = true; }
        if (sRes) { cur.streamPort = sRes.port; cur.online = true; }
        byHost.set(m.host, cur);
      }));
    } else {
      for (const m of manualList) {
        const cur = byHost.get(m.host) || { host: m.host, label: m.label, dropPort: null, streamPort: null, manual: true, online: false };
        cur.manual = true;
        byHost.set(m.host, cur);
      }
    }

    return [...byHost.values()];
  }

  stop() {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    if (this.socket) { try { this.socket.close(); } catch (_) {} this.socket = null; }
  }
}

module.exports = {
  MeshDiscovery,
  MESH_BEACON_PORT,
  isValidPeerHost,
  probeHealth
};
