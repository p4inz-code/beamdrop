// Zero-Secret Studio Fleet Profile Import / Export (v4.3.0+)
const { isSafeHttpUrl } = require('../security');

const BANNED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function stripPrototypeKeys(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(stripPrototypeKeys);
  const out = Object.create(null);
  for (const [k, v] of Object.entries(obj)) {
    if (BANNED_KEYS.has(k)) continue;
    out[k] = stripPrototypeKeys(v);
  }
  return out;
}

const ALLOWED_BOOLEAN_KEYS = [
  'airgapMode',
  'readOnlyRoom',
  'roomMode',
  'disablePin',
  'hideIp',
  'streamerMode',
  'allowObsCapture',
  'autoApproveTrusted',
  'oneTimeShare',
  'useHttps',
  'usbPriority',
  'enableMdns',
  'transcodeMkv',
  'lowMemoryMode'
];

function exportFleetProfile(settings = {}, { version = '4.3.0', peers = [] } = {}) {
  const safe = stripPrototypeKeys(settings);
  const profile = {
    schema: 'beam-studio-profile/v1',
    suiteVersion: String(version || '4.3.0'),
    exportedAt: new Date().toISOString(),
    policy: {},
    network: {
      port: Number.isInteger(safe.port) && safe.port >= 1024 && safe.port <= 65535 ? safe.port : 5050,
      roomTitle: typeof safe.roomTitle === 'string' ? safe.roomTitle.slice(0, 64) : 'Studio Room',
      customSlug: typeof safe.customSlug === 'string' ? safe.customSlug.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) : '',
      theme: safe.theme === 'light' ? 'light' : 'dark',
      density: safe.density === 'compact' ? 'compact' : 'comfortable',
      peers: Array.isArray(peers)
        ? peers.filter((p) => typeof p === 'string' && /^[a-zA-Z0-9.:_-]{1,128}$/.test(p)).slice(0, 32)
        : []
    },
    creatorLinks: {}
  };

  for (const key of ALLOWED_BOOLEAN_KEYS) {
    if (typeof safe[key] === 'boolean') profile.policy[key] = safe[key];
  }

  if (safe.creatorLinks && typeof safe.creatorLinks === 'object') {
    for (const [k, url] of Object.entries(safe.creatorLinks)) {
      if (['youtube', 'twitch', 'github', 'website'].includes(k) && typeof url === 'string' && isSafeHttpUrl(url)) {
        profile.creatorLinks[k] = url;
      }
    }
  }
  return profile;
}

function validateFleetProfileImport(rawInput) {
  const parsed = typeof rawInput === 'string' ? JSON.parse(rawInput) : rawInput;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid studio profile: expected JSON object');
  }
  const clean = stripPrototypeKeys(parsed);
  if (clean.schema !== 'beam-studio-profile/v1') {
    throw new Error('Unsupported studio profile schema');
  }
  const patch = {};
  if (clean.policy && typeof clean.policy === 'object') {
    for (const key of ALLOWED_BOOLEAN_KEYS) {
      if (typeof clean.policy[key] === 'boolean') patch[key] = clean.policy[key];
    }
  }
  if (clean.network && typeof clean.network === 'object') {
    if (Number.isInteger(clean.network.port) && clean.network.port >= 1024 && clean.network.port <= 65535) {
      patch.port = clean.network.port;
    }
    if (typeof clean.network.roomTitle === 'string') patch.roomTitle = clean.network.roomTitle.slice(0, 64);
    if (typeof clean.network.customSlug === 'string') {
      patch.customSlug = clean.network.customSlug.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
    }
    if (clean.network.theme === 'light' || clean.network.theme === 'dark') patch.theme = clean.network.theme;
    if (clean.network.density === 'compact' || clean.network.density === 'comfortable') patch.density = clean.network.density;
  }
  if (clean.creatorLinks && typeof clean.creatorLinks === 'object') {
    const links = {};
    for (const [k, url] of Object.entries(clean.creatorLinks)) {
      if (['youtube', 'twitch', 'github', 'website'].includes(k) && typeof url === 'string' && isSafeHttpUrl(url)) {
        links[k] = url;
      }
    }
    patch.creatorLinks = links;
  }
  const peers = Array.isArray(clean.network?.peers)
    ? clean.network.peers.filter((p) => typeof p === 'string' && /^[a-zA-Z0-9.:_-]{1,128}$/.test(p)).slice(0, 32)
    : [];
  return { ok: true, settingsPatch: patch, peers };
}

module.exports = { exportFleetProfile, validateFleetProfileImport, stripPrototypeKeys };
