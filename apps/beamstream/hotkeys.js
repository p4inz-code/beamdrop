// BeamStream v7.0 Hotkey Registry (Conflict-Checked & Profile-Serializable)
(function attachHotkeys(global) {
  const DEFAULT_BINDINGS = {
    toggle_stream: 'Ctrl+Shift+S',
    toggle_record: 'Ctrl+Shift+R',
    save_replay: 'Ctrl+Shift+B',
    mute_desktop: 'Ctrl+Shift+M',
    mute_mic: 'Ctrl+Shift+K',
    dual_mode: 'Ctrl+Shift+D',
    switch_scene_1: 'Ctrl+1',
    switch_scene_2: 'Ctrl+2',
    switch_scene_3: 'Ctrl+3'
  };

  function normalizeAccelerator(raw) {
    if (typeof raw !== 'string') return '';
    return raw
      .split('+')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => (part.length === 1 ? part.toUpperCase() : part[0].toUpperCase() + part.slice(1).toLowerCase()))
      .join('+');
  }

  class HotkeyRegistry {
    constructor(initial = {}) {
      this.bindings = { ...DEFAULT_BINDINGS };
      if (initial && typeof initial === 'object') {
        for (const [action, acc] of Object.entries(initial)) {
          if (Object.prototype.hasOwnProperty.call(DEFAULT_BINDINGS, action)) {
            const norm = normalizeAccelerator(acc);
            if (norm) this.bindings[action] = norm;
          }
        }
      }
    }

    setBinding(action, accelerator) {
      if (!Object.prototype.hasOwnProperty.call(DEFAULT_BINDINGS, action)) {
        return { ok: false, error: `Unknown hotkey action: ${action}` };
      }
      const norm = normalizeAccelerator(accelerator);
      if (!norm) return { ok: false, error: 'Empty accelerator' };
      for (const [otherAction, otherAcc] of Object.entries(this.bindings)) {
        if (otherAction !== action && otherAcc.toLowerCase() === norm.toLowerCase()) {
          return { ok: false, conflict: otherAction, error: `${norm} is already bound to ${otherAction}` };
        }
      }
      this.bindings[action] = norm;
      return { ok: true, action, accelerator: norm };
    }

    exportBindings() {
      return { ...this.bindings };
    }

    importBindings(raw) {
      if (!raw || typeof raw !== 'object') return this.exportBindings();
      for (const [k, v] of Object.entries(raw)) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        this.setBinding(k, v);
      }
      return this.exportBindings();
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { HotkeyRegistry, DEFAULT_BINDINGS, normalizeAccelerator };
  }
  global.BeamHotkeyRegistry = HotkeyRegistry;
})(typeof window !== 'undefined' ? window : globalThis);
