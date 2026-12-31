// BeamStream Sandboxed Plugin & Overlay Registry (Manifest-Only, Zero Eval / Zero Egress)
const ALLOWED_CAPABILITIES = new Set(['source', 'filter', 'transition', 'dock', 'widget']);
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeString(val, max = 64, fallback = '') {
  return String(val || fallback).replace(/[\r\n\t<>]+/g, ' ').trim().slice(0, max);
}

class PluginRegistry {
  constructor() {
    this.plugins = new Map();
    this._registerBuiltins();
  }

  _registerBuiltins() {
    this.registerPlugin({
      id: 'beamstream-overlays',
      name: 'Native Overlay Pack',
      version: '1.0.0',
      author: 'BeamStream Built-In',
      capabilities: ['widget', 'source'],
      description: 'Clock, Viewer Count, LAN Telemetry, Countdown & Controller HUD widgets',
      enabled: true,
      builtin: true
    });
    this.registerPlugin({
      id: 'beamstream-audio-dsp',
      name: 'Studio Audio DSP & Auto-Ducking',
      version: '1.0.0',
      author: 'BeamStream Built-In',
      capabilities: ['filter'],
      description: 'Noise suppression, compressor, limiter, and mic-over-game auto-ducking',
      enabled: true,
      builtin: true
    });
    this.registerPlugin({
      id: 'beamstream-obs-ws5',
      name: 'OBS WebSocket v5 Bridge',
      version: '1.0.0',
      author: 'BeamStream Built-In',
      capabilities: ['dock'],
      description: 'Stream Deck, Touch Portal & Streamer.bot compatibility on /ws/obs',
      enabled: true,
      builtin: true
    });
  }

  registerPlugin(manifest) {
    if (!manifest || typeof manifest !== 'object') throw new Error('Invalid plugin manifest');
    const clean = {};
    for (const [k, v] of Object.entries(manifest)) {
      if (!DANGEROUS_KEYS.has(k)) clean[k] = v;
    }
    const id = sanitizeString(clean.id, 48).toLowerCase().replace(/[^a-z0-9._-]/g, '');
    if (!id) throw new Error('Plugin id is required');
    const caps = Array.isArray(clean.capabilities)
      ? clean.capabilities.filter((c) => ALLOWED_CAPABILITIES.has(c))
      : [];
    if (!caps.length) throw new Error('Plugin must declare at least one valid capability');

    const entry = {
      id,
      name: sanitizeString(clean.name, 48, id) || id,
      version: sanitizeString(clean.version, 20, '1.0.0') || '1.0.0',
      author: sanitizeString(clean.author, 48, 'Community') || 'Community',
      capabilities: [...new Set(caps)],
      description: sanitizeString(clean.description, 160),
      enabled: clean.enabled !== false,
      builtin: Boolean(clean.builtin)
    };
    this.plugins.set(id, entry);
    return { ...entry };
  }

  setPluginEnabled(id, enabled) {
    const p = this.plugins.get(String(id || ''));
    if (!p) return null;
    p.enabled = Boolean(enabled);
    return { ...p };
  }

  listPlugins() {
    return [...this.plugins.values()].map((p) => ({ ...p }));
  }
}

module.exports = { PluginRegistry, ALLOWED_CAPABILITIES };
