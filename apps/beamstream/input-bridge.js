// BeamStream — Copyright (C) 2026 Atharva Patil (p4inz-code) | https://github.com/p4inz-code/beamdrop
// Licensed under GNU GPL-3.0-or-later. See LICENSE and NOTICE for details.

const ALLOWED_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'KeyQ', 'KeyR', 'KeyF', 'KeyC', 'KeyZ', 'KeyX',
  'Space', 'ShiftLeft', 'ControlLeft', 'Tab', 'Escape', 'Enter', 'Backspace',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Digit1', 'Digit2', 'Digit3', 'Digit4'
]);

const ALLOWED_LAYOUTS = new Set(['gamepad', 'arcade', 'racing', 'touchpad', 'buzzer']);
const PLAYER_SLOTS = new Set(['P1', 'P2', 'P3', 'P4']);

function clamp(num, min, max) {
  const n = Number(num);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

class InputBridge {
  constructor(options = {}) {
    this.onExecute = typeof options.onExecute === 'function' ? options.onExecute : null;
    this.heldKeysByViewer = new Map();
    this.lastPadByViewer = new Map();
    this.lastEventAt = new Map();
    this.panicLocked = false;
    this.allowRemoteInput = false;
  }

  setPanicLock(locked) {
    this.panicLocked = !!locked;
    if (this.panicLocked) {
      this.zeroAllInputs();
    }
  }

  setAllowRemoteInput(allowed) {
    this.allowRemoteInput = !!allowed;
    if (!this.allowRemoteInput) {
      this.zeroAllInputs();
    }
  }

  sanitizeEvent(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const type = String(raw.t || '');

    if (type === 'mm') {
      return {
        t: 'mm',
        dx: clamp(raw.dx, -1, 1),
        dy: clamp(raw.dy, -1, 1)
      };
    }

    if (type === 'mc') {
      const btn = Number(raw.b);
      if (btn !== 0 && btn !== 1 && btn !== 2) return null;
      return { t: 'mc', b: btn, down: !!raw.down };
    }

    if (type === 'wheel') {
      return {
        t: 'wheel',
        dx: clamp(raw.dx, -500, 500),
        dy: clamp(raw.dy, -500, 500)
      };
    }

    if (type === 'key') {
      const code = String(raw.code || '');
      if (!ALLOWED_KEYS.has(code)) return null;
      return { t: 'key', code, down: !!raw.down };
    }

    if (type === 'pad') {
      const axes = [0, 0, 0, 0];
      if (Array.isArray(raw.axes)) {
        for (let i = 0; i < 4 && i < raw.axes.length; i++) axes[i] = clamp(raw.axes[i], -1, 1);
      }
      const buttons = new Array(16).fill(0);
      if (Array.isArray(raw.buttons)) {
        for (let i = 0; i < 16 && i < raw.buttons.length; i++) buttons[i] = raw.buttons[i] ? 1 : 0;
      }
      return { t: 'pad', axes, buttons };
    }

    if (type === 'buzzer') {
      const btn = Math.trunc(clamp(raw.b, 0, 3));
      return { t: 'buzzer', b: btn, down: !!raw.down };
    }

    return null;
  }

  processInput(viewer, rawEvent) {
    if (this.panicLocked || !this.allowRemoteInput) {
      return { accepted: false, reason: 'input_disabled' };
    }
    if (!viewer || !viewer.canControl || !PLAYER_SLOTS.has(viewer.slot)) {
      return { accepted: false, reason: 'viewer_not_authorized' };
    }

    const evt = this.sanitizeEvent(rawEvent);
    if (!evt) {
      return { accepted: false, reason: 'invalid_event' };
    }

    const now = Date.now();
    if (evt.t === 'mm' || evt.t === 'pad') {
      const prev = this.lastEventAt.get(`${viewer.id}:${evt.t}`) || 0;
      if (now - prev < 8) {
        return { accepted: false, reason: 'rate_limited' };
      }
      this.lastEventAt.set(`${viewer.id}:${evt.t}`, now);
    }

    if (evt.t === 'key') {
      if (!this.heldKeysByViewer.has(viewer.id)) {
        this.heldKeysByViewer.set(viewer.id, new Set());
      }
      const held = this.heldKeysByViewer.get(viewer.id);
      if (evt.down) held.add(evt.code);
      else held.delete(evt.code);
    } else if (evt.t === 'pad') {
      this.lastPadByViewer.set(viewer.id, now);
    }

    if (this.onExecute) {
      this.onExecute({ viewerId: viewer.id, slot: viewer.slot, event: evt, ts: now });
    }
    return { accepted: true, event: evt };
  }

  zeroViewerInputs(viewerId) {
    const held = this.heldKeysByViewer.get(viewerId);
    const released = [];
    if (held) {
      for (const code of held) {
        const evt = { t: 'key', code, down: false };
        released.push(evt);
        if (this.onExecute) {
          this.onExecute({ viewerId, slot: 'P1', event: evt, ts: Date.now(), zeroed: true });
        }
      }
      held.clear();
    }
    if (this.lastPadByViewer.has(viewerId)) {
      const zeroPad = { t: 'pad', axes: [0, 0, 0, 0], buttons: new Array(16).fill(0) };
      released.push(zeroPad);
      if (this.onExecute) {
        this.onExecute({ viewerId, slot: 'P1', event: zeroPad, ts: Date.now(), zeroed: true });
      }
      this.lastPadByViewer.delete(viewerId);
    }
    return released;
  }

  zeroAllInputs() {
    const allIds = new Set([
      ...this.heldKeysByViewer.keys(),
      ...this.lastPadByViewer.keys()
    ]);
    for (const id of allIds) {
      this.zeroViewerInputs(id);
    }
  }
}

module.exports = {
  InputBridge,
  ALLOWED_KEYS,
  ALLOWED_LAYOUTS,
  PLAYER_SLOTS,
  clamp
};
