// BeamDrop — Copyright (C) 2026 Atharva Patil (p4inz-code) | https://github.com/p4inz-code/beamdrop
// Licensed under GNU GPL-3.0-or-later. See LICENSE and NOTICE for details.

const os = require('os');
const http = require('http');
const https = require('https');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');

const VIRTUAL_KEYWORDS = [
  'vethernet',
  'wsl',
  'hyper-v',
  'vmware',
  'virtualbox',
  'vbox',
  'docker',
  'tailscale',
  'zerotier',
  'loopback',
  'hamachi',
  'wireguard',
  'nordlynx',
  'proton',
  'warp',
  'tun',
  'tap'
];

const VPN_KEYWORDS = ['tailscale', 'zerotier', 'wireguard', 'nordlynx', 'proton', 'warp', 'openvpn', 'tun', 'tap'];
const WIFI_KEYWORDS = ['wi-fi', 'wifi', 'wlan', 'wireless', 'hotspot', 'local area connection*'];
const USB_TETHER_KEYWORDS = ['rndis', 'usb', 'android', 'apple mobile device', 'remote ndis'];

function isUsbTetherInterface(name, address) {
  const lower = name.toLowerCase();
  if (USB_TETHER_KEYWORDS.some((kw) => lower.includes(kw))) return true;
  if (address.startsWith('192.168.42.') || address.startsWith('172.20.10.')) return true;
  return false;
}

function scoreInterface(name, address) {
  const lower = name.toLowerCase();
  if (VIRTUAL_KEYWORDS.some((kw) => lower.includes(kw))) return -100;

  let score = 0;
  if (isUsbTetherInterface(name, address)) score += 75;
  if (WIFI_KEYWORDS.some((kw) => lower.includes(kw))) score += 50;
  if (lower.includes('ethernet')) score += 30;

  if (address.startsWith('192.168.')) score += 20;
  else if (address.startsWith('10.')) score += 15;
  else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(address)) score += 10;

  if (address.startsWith('169.254.')) score -= 80;
  return score;
}

function classifyInterface(name, address) {
  const lower = String(name || '').toLowerCase();
  if (lower.includes('tailscale') || /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(address)) return 'tailscale';
  if (lower.includes('zerotier')) return 'zerotier';
  if (lower.includes('wireguard') || lower.includes('wg')) return 'wireguard';
  if (VPN_KEYWORDS.some((kw) => lower.includes(kw))) return 'vpn';
  if (lower.includes('bridge')) return 'bridge';
  if (isUsbTetherInterface(name, address)) return 'usb';
  if (WIFI_KEYWORDS.some((kw) => lower.includes(kw))) return 'wifi';
  if (lower.includes('ethernet')) return 'ethernet';
  return 'other';
}

function getNetworkInterfaces() {
  const raw = os.networkInterfaces();
  const list = [];
  const vpnNames = [];

  for (const [name, entries] of Object.entries(raw)) {
    if (!entries) continue;
    const lower = name.toLowerCase();
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal) {
        const kind = classifyInterface(name, info.address);
        const isMeshVpn = kind === 'tailscale' || kind === 'zerotier' || kind === 'wireguard' || kind === 'vpn';
        if (isMeshVpn || VPN_KEYWORDS.some((kw) => lower.includes(kw))) {
          vpnNames.push(name);
        }
        list.push({
          name,
          address: info.address,
          kind,
          isMeshVpn,
          isUsbTether: isUsbTetherInterface(name, info.address),
          score: scoreInterface(name, info.address)
        });
      }
    }
  }

  list.sort((a, b) => b.score - a.score);
  return {
    interfaces: list,
    recommended: list[0] || { name: 'localhost', address: '127.0.0.1', score: 0 },
    vpnDetected: vpnNames.length > 0,
    vpnNames
  };
}

function probeLanReachability(ip, port, useHttps = false) {
  return new Promise((resolve) => {
    const mod = useHttps ? https : http;
    const req = mod.get(
      {
        hostname: ip,
        port,
        path: '/api/health',
        timeout: 1500,
        rejectUnauthorized: false
      },
      (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      }
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

class MdnsAdvertiser {
  constructor() {
    this.bonjour = null;
    this.service = null;
    this.peerService = null;
    this.browser = null;
    this.peers = new Map();
    this.instanceId = Math.random().toString(36).slice(2, 10);
    this.onPeersChanged = null;
  }

  start({ port, useHttps = false, deviceName = 'BeamDrop PC', onPeersChanged = null }) {
    this.stop();
    this.onPeersChanged = onPeersChanged;
    try {
      const { Bonjour } = require('bonjour-service');
      this.bonjour = new Bonjour();
      this.service = this.bonjour.publish({
        name: 'BeamDrop',
        type: useHttps ? 'https' : 'http',
        port,
        host: 'beamdrop.local'
      });
      this.service.on('error', () => {});

      this.peerService = this.bonjour.publish({
        name: `${deviceName} (${this.instanceId})`,
        type: 'beamdrop',
        port,
        txt: {
          id: this.instanceId,
          device: deviceName,
          https: useHttps ? '1' : '0'
        }
      });
      this.peerService.on('error', () => {});

      this.browser = this.bonjour.find({ type: 'beamdrop' });
      this.browser.on('up', (svc) => {
        const pid = svc.txt?.id;
        if (!pid || pid === this.instanceId) return;
        const addr = (svc.addresses || []).find((a) => /^\d+\.\d+\.\d+\.\d+$/.test(a)) || svc.referer?.address;
        if (!addr) return;
        this.peers.set(pid, {
          id: pid,
          name: svc.txt?.device || svc.name || 'BeamDrop PC',
          address: addr,
          port: svc.port || 5050,
          https: svc.txt?.https === '1'
        });
        this.onPeersChanged?.(this.getPeers());
      });
      this.browser.on('down', (svc) => {
        const pid = svc.txt?.id;
        if (pid && this.peers.delete(pid)) {
          this.onPeersChanged?.(this.getPeers());
        }
      });
    } catch {
      // mDNS optional; ignore if UDP 5353 is unavailable
    }
  }

  getPeers() {
    return Array.from(this.peers.values());
  }

  stop() {
    try {
      if (this.browser && typeof this.browser.stop === 'function') {
        this.browser.stop();
      }
      if (this.peerService && typeof this.peerService.stop === 'function') {
        this.peerService.stop();
      }
      if (this.service && typeof this.service.stop === 'function') {
        this.service.stop();
      }
      if (this.bonjour && typeof this.bonjour.destroy === 'function') {
        this.bonjour.destroy();
      }
    } catch {
      // ignore
    }
    this.browser = null;
    this.peerService = null;
    this.service = null;
    this.bonjour = null;
    this.peers.clear();
  }
}

function getLinuxFirewallCommand(port = 5050) {
  if (process.platform !== 'linux') return '';
  if (fs.existsSync('/usr/sbin/ufw') || fs.existsSync('/sbin/ufw')) {
    return `sudo ufw allow ${port}/tcp`;
  }
  if (fs.existsSync('/usr/bin/firewall-cmd')) {
    return `sudo firewall-cmd --add-port=${port}/tcp --permanent && sudo firewall-cmd --reload`;
  }
  return `sudo ufw allow ${port}/tcp`;
}

async function getOrCreateLocalCert(certDir, ipAddresses = []) {
  await fsp.mkdir(certDir, { recursive: true });
  const keyPath = path.join(certDir, 'beamdrop-key.pem');
  const certPath = path.join(certDir, 'beamdrop-cert.pem');

  if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
    const [key, cert] = await Promise.all([
      fsp.readFile(keyPath, 'utf8'),
      fsp.readFile(certPath, 'utf8')
    ]);
    return { key, cert };
  }

  const selfsigned = require('selfsigned');
  const altNames = [
    { type: 2, value: 'beamdrop.local' },
    { type: 2, value: 'localhost' },
    { type: 7, ip: '127.0.0.1' }
  ];
  for (const ip of ipAddresses) {
    if (ip && ip !== '127.0.0.1') {
      altNames.push({ type: 7, ip });
    }
  }

  const pems = await selfsigned.generate(
    [{ name: 'commonName', value: 'BeamDrop Local' }],
    {
      days: 365,
      keySize: 2048,
      algorithm: 'sha256',
      extensions: [{ name: 'subjectAltName', altNames }]
    }
  );

  await fsp.writeFile(keyPath, pems.private, 'utf8');
  await fsp.writeFile(certPath, pems.cert, 'utf8');
  return { key: pems.private, cert: pems.cert };
}

module.exports = {
  getNetworkInterfaces,
  classifyInterface,
  scoreInterface,
  probeLanReachability,
  MdnsAdvertiser,
  getOrCreateLocalCert,
  getLinuxFirewallCommand
};
