// BeamStream OS Input Helper — Copyright (C) 2026 Atharva Patil (p4inz-code)
// Safe numeric-only Windows SendInput bridge + optional ViGEmBus detection.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const VK_MAP = {
  KeyW: 0x57, KeyA: 0x41, KeyS: 0x53, KeyD: 0x44,
  KeyE: 0x45, KeyQ: 0x51, KeyR: 0x52, KeyF: 0x46,
  KeyC: 0x43, KeyZ: 0x5A, KeyX: 0x58,
  Space: 0x20, ShiftLeft: 0xA0, ControlLeft: 0xA2,
  Tab: 0x09, Escape: 0x1B, Enter: 0x0D, Backspace: 0x08,
  ArrowUp: 0x26, ArrowDown: 0x28, ArrowLeft: 0x25, ArrowRight: 0x27,
  Digit1: 0x31, Digit2: 0x32, Digit3: 0x33, Digit4: 0x34
};

function detectViGEmBus() {
  if (process.platform !== 'win32') return false;
  const sysRoot = process.env.SystemRoot || 'C:\\Windows';
  return fs.existsSync(path.join(sysRoot, 'System32', 'drivers', 'ViGEmBus.sys'));
}

const PS_SCRIPT = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class BeamInput {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT lpPoint);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, uint dwData, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  public static void MoveRel(int dx, int dy) {
    POINT p; if (GetCursorPos(out p)) SetCursorPos(p.X + dx, p.Y + dy);
  }
}
"@
while (($line = [Console]::In.ReadLine()) -ne $null) {
  $parts = $line.Split(' ')
  if ($parts[0] -eq 'M' -and $parts.Length -eq 3) {
    [BeamInput]::MoveRel([int]$parts[1], [int]$parts[2])
  } elseif ($parts[0] -eq 'C' -and $parts.Length -eq 3) {
    $b = [int]$parts[1]; $down = ([int]$parts[2] -eq 1)
    $f = if ($b -eq 2) { if ($down) { 0x08 } else { 0x10 } } else { if ($down) { 0x02 } else { 0x04 } }
    [BeamInput]::mouse_event([uint32]$f, 0, 0, 0, [UIntPtr]::Zero)
  } elseif ($parts[0] -eq 'K' -and $parts.Length -eq 3) {
    $vk = [byte][int]$parts[1]; $f = if ([int]$parts[2] -eq 1) { 0 } else { 2 }
    [BeamInput]::keybd_event($vk, 0, [uint32]$f, [UIntPtr]::Zero)
  }
}
`;

class OsInputExecutor {
  constructor(options = {}) {
    this.enabled = options.enabled !== false && process.platform === 'win32';
    this.gamepadFallback = options.gamepadFallback !== false;
    this.proc = null;
    this.lastPadKeyState = new Map();
  }

  getCapabilities() {
    return {
      vigembusAvailable: detectViGEmBus(),
      keyboardMouseReady: this.enabled,
      gamepadFallbackReady: this.enabled && this.gamepadFallback
    };
  }

  _ensureWorker() {
    if (!this.enabled || this.proc) return;
    try {
      this.proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '-'], {
        stdio: ['pipe', 'ignore', 'ignore'],
        windowsHide: true
      });
      this.proc.on('error', () => { this.proc = null; });
      this.proc.stdin?.on('error', () => { this.proc = null; });
      this.proc.on('exit', () => { this.proc = null; });
      this.proc.stdin?.write(PS_SCRIPT + '\n');
    } catch (_) {
      this.proc = null;
    }
  }

  _emitKey(code, down) {
    const vk = VK_MAP[code];
    if (!vk) return false;
    this._ensureWorker();
    if (this.proc && this.proc.stdin.writable) {
      this.proc.stdin.write(`K ${vk} ${down ? 1 : 0}\n`);
      return true;
    }
    return false;
  }

  _syncPadFallback(viewerId, ev) {
    if (!this.gamepadFallback) return false;
    const prev = this.lastPadKeyState.get(viewerId) || {};
    const ax = Array.isArray(ev.axes) ? ev.axes : [0, 0];
    const btns = Array.isArray(ev.buttons) ? ev.buttons : [];
    const next = {
      ArrowLeft: (Number(ax[0]) < -0.45) || Boolean(btns[14]),
      ArrowRight: (Number(ax[0]) > 0.45) || Boolean(btns[15]),
      ArrowUp: (Number(ax[1]) < -0.45) || Boolean(btns[12]),
      ArrowDown: (Number(ax[1]) > 0.45) || Boolean(btns[13]),
      Space: Boolean(btns[0]),
      KeyE: Boolean(btns[1]),
      KeyQ: Boolean(btns[2]),
      KeyR: Boolean(btns[3])
    };
    let sent = false;
    for (const [code, isDown] of Object.entries(next)) {
      if (Boolean(prev[code]) !== isDown) {
        if (this._emitKey(code, isDown)) sent = true;
      }
    }
    this.lastPadKeyState.set(viewerId, next);
    return sent;
  }

  execute(payload) {
    if (!this.enabled || !payload || !payload.event) return false;
    const ev = payload.event;
    if (ev.t === 'pad') {
      return this._syncPadFallback(payload.viewerId || 'default', ev);
    }
    if (ev.t === 'buzzer') {
      const codes = ['Digit1', 'Digit2', 'Digit3', 'Digit4'];
      const code = codes[Number(ev.b)];
      return code ? this._emitKey(code, !!ev.down) : false;
    }
    let cmd = null;
    if (ev.t === 'mm') {
      const dx = Math.trunc(Math.max(-120, Math.min(120, Number(ev.dx) * 40)));
      const dy = Math.trunc(Math.max(-120, Math.min(120, Number(ev.dy) * 40)));
      if (dx !== 0 || dy !== 0) cmd = `M ${dx} ${dy}`;
    } else if (ev.t === 'mc') {
      const btn = ev.b === 2 ? 2 : 0;
      cmd = `C ${btn} ${ev.down ? 1 : 0}`;
    } else if (ev.t === 'key' && VK_MAP[ev.code]) {
      cmd = `K ${VK_MAP[ev.code]} ${ev.down ? 1 : 0}`;
    }
    if (!cmd) return false;
    this._ensureWorker();
    if (this.proc && this.proc.stdin.writable) {
      this.proc.stdin.write(cmd + '\n');
      return true;
    }
    return false;
  }

  dispose() {
    if (this.proc) {
      try { this.proc.stdin.end(); this.proc.kill(); } catch (_) {}
      this.proc = null;
    }
  }
}

module.exports = {
  OsInputExecutor,
  detectViGEmBus,
  VK_MAP
};
