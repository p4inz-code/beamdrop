// BeamGate Engine — Private Network, CGNAT Mesh, NAS Probe & Studio Policy Control Plane
const net = require('net');
const os = require('os');
const crypto = require('crypto');
const { getNetworkInterfaces } = require('../../src/network');
const { isValidPeerHost } = require('../../src/shared/mesh');
const { exportFleetProfile } = require('../../src/shared/fleet-profile');
const { sanitizeFilename } = require('../../src/security');

const SUITE_PORTS = [
  { id: 'beamdrop', name: 'BeamDrop', port: 5050 },
  { id: 'beamlock', name: 'BeamLock', port: 5090 },
  { id: 'beamdailies', name: 'BeamDailies', port: 5065 },
  { id: 'beamstream', name: 'BeamStream', port: 5070 },
  { id: 'beamkvm', name: 'BeamKVM', port: 5075 },
  { id: 'beammcp', name: 'Beam MCP', port: 5080 },
  { id: 'beamgate', name: 'BeamGate', port: 5085 }
];

function isCgnatIp(ip) {
  const parts = String(ip || '').split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  return parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
}

function tcpProbe(host, port, timeoutMs = 600) {
  return new Promise((resolve) => {
    const start = Date.now();
    const sock = new net.Socket();
    let done = false;
    const finish = (open) => {
      if (done) return;
      done = true;
      sock.destroy();
      resolve({ open, latencyMs: Date.now() - start });
    };
    sock.setTimeout(timeoutMs);
    sock.once('connect', () => finish(true));
    sock.once('timeout', () => finish(false));
    sock.once('error', () => finish(false));
    sock.connect(port, host);
  });
}

class BeamGateEngine {
  constructor({ logger = null } = {}) {
    this.logger = logger;
    this.nasTargets = [];
    this.policy = {
      airgapMode: false,
      readOnlyRoom: false,
      disablePin: false,
      roomMode: false
    };
  }

  async getSnapshot() {
    const netInfo = getNetworkInterfaces();
    const rawIfaces = Array.isArray(netInfo) ? netInfo : (netInfo?.interfaces || []);
    const ifaces = rawIfaces.map((iface) => ({
      ...iface,
      isCgnat: isCgnatIp(iface.address)
    }));
    const ports = await Promise.all(
      SUITE_PORTS.map(async (svc) => {
        const res = await tcpProbe('127.0.0.1', svc.port, 350);
        return { ...svc, active: res.open, latencyMs: res.latencyMs };
      })
    );
    return {
      hostName: os.hostname(),
      interfaces: ifaces,
      cgnatDetected: ifaces.some((i) => i.isCgnat),
      ports,
      nasTargets: this.nasTargets,
      policy: this.policy
    };
  }

  async probeNas({ name = 'Studio NAS', host, share = 'dailies', port = 445 } = {}) {
    if (!isValidPeerHost(host)) throw new Error('Invalid NAS host');
    const cleanHost = String(host).trim();
    const cleanPort = Math.min(65535, Math.max(1, Number(port) || 445));
    const cleanShare = sanitizeFilename(String(share || 'dailies')).slice(0, 64) || 'dailies';
    const probe = await tcpProbe(cleanHost, cleanPort, 1200);
    const entry = {
      name: String(name || cleanHost).slice(0, 64),
      host: cleanHost,
      port: cleanPort,
      share: cleanShare,
      reachable: probe.open,
      latencyMs: probe.latencyMs,
      winMountCmd: `net use Z: \\\\${cleanHost}\\${cleanShare}`,
      macMountCmd: `mount_smbfs //${cleanHost}/${cleanShare} ~/Volumes/${cleanShare}`,
      checkedAt: new Date().toISOString()
    };
    const idx = this.nasTargets.findIndex((t) => t.host === cleanHost && t.port === cleanPort);
    if (idx >= 0) this.nasTargets[idx] = entry;
    else this.nasTargets.unshift(entry);
    return entry;
  }

  updatePolicy(patch = {}) {
    if (typeof patch.airgapMode === 'boolean') this.policy.airgapMode = patch.airgapMode;
    if (typeof patch.readOnlyRoom === 'boolean') this.policy.readOnlyRoom = patch.readOnlyRoom;
    if (typeof patch.disablePin === 'boolean') this.policy.disablePin = patch.disablePin;
    if (typeof patch.roomMode === 'boolean') this.policy.roomMode = patch.roomMode;
    return exportFleetProfile(this.policy, { version: '5.3.0' });
  }

  generateWireGuardPair({ address = '10.66.0.2/24', endpoint = '', peerPublicKey = '<PEER_PUBLIC_KEY>' } = {}) {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('x25519', {
      publicKeyEncoding: { type: 'spki', format: 'der' },
      privateKeyEncoding: { type: 'pkcs8', format: 'der' }
    });
    // Raw 32-byte keys sit at the tail of SPKI/PKCS8 DER structures
    const pubB64 = publicKey.subarray(-32).toString('base64');
    const privB64 = privateKey.subarray(-32).toString('base64');
    const cleanAddr = String(address || '10.66.0.2/24').replace(/[^0-9./]/g, '').slice(0, 32) || '10.66.0.2/24';
    const cleanEp = endpoint && isValidPeerHost(endpoint.split(':')[0]) ? endpoint.trim() : '';
    const conf = [
      '[Interface]',
      `PrivateKey = ${privB64}`,
      `Address = ${cleanAddr}`,
      '',
      '[Peer]',
      `PublicKey = ${String(peerPublicKey).slice(0, 64)}`,
      'AllowedIPs = 10.66.0.0/24',
      cleanEp ? `Endpoint = ${cleanEp}` : '# Endpoint = <LAN-OR-DDNS:51820>',
      'PersistentKeepalive = 25'
    ].join('\n');
    return { publicKey: pubB64, config: conf };
  }

  broadcastPolicyPayload(peers = []) {
    const profile = this.updatePolicy({});
    const validPeers = (Array.isArray(peers) ? peers : []).filter((p) => isValidPeerHost(p?.host || p));
    return { profile, targetCount: validPeers.length, targets: validPeers };
  }
}

module.exports = { BeamGateEngine, SUITE_PORTS, isCgnatIp };
