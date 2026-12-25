// Cross-OS Native HID Bridge (SendInput / CGEvent / ydotool) with strict allowlisting & clamping
const { execFile } = require('child_process');

const BLOCKED_COMBOS = new Set(['ctrl+alt+del', 'ctrl+alt+delete', 'meta+l', 'win+l']);
const SAFE_KEY_RE = /^[A-Za-z0-9_]{1,20}$/;

function clampInt(val, min, max) {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function buildOsHidCommand(packet = {}, platform = process.platform) {
  const combo = String(packet.combo || '').trim().toLowerCase();
  if (combo && BLOCKED_COMBOS.has(combo)) {
    throw new Error('Blocked OS privilege sequence');
  }

  const type = String(packet.type || '').toLowerCase();
  if (type === 'move') {
    const x = clampInt(packet.x, 0, 65535);
    const y = clampInt(packet.y, 0, 65535);
    if (platform === 'win32') {
      return {
        bin: 'powershell.exe',
        args: ['-NoProfile', '-NonInteractive', '-Command', `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(${x},${y})`]
      };
    }
    if (platform === 'darwin') {
      return {
        bin: 'osascript',
        args: ['-e', `tell application "System Events" to set mouse position to {${x}, ${y}}`]
      };
    }
    return { bin: 'xdotool', args: ['mousemove', String(x), String(y)] };
  }

  if (type === 'key') {
    const code = String(packet.code || '').trim();
    if (!SAFE_KEY_RE.test(code)) {
      throw new Error('Invalid HID key code');
    }
    if (platform === 'win32') {
      return {
        bin: 'powershell.exe',
        args: ['-NoProfile', '-NonInteractive', '-Command', `$ws = New-Object -ComObject WScript.Shell; $ws.SendKeys('${code}')`]
      };
    }
    if (platform === 'darwin') {
      return {
        bin: 'osascript',
        args: ['-e', `tell application "System Events" to keystroke "${code}"`]
      };
    }
    return { bin: 'xdotool', args: [packet.down ? 'keydown' : 'keyup', code] };
  }

  throw new Error(`Unsupported HID packet type: ${type}`);
}

function injectHidEvent(packet = {}, { dryRun = false, platform = process.platform } = {}) {
  const cmd = buildOsHidCommand(packet, platform);
  if (dryRun) {
    return Promise.resolve({ ok: true, dryRun: true, ...cmd });
  }
  return new Promise((resolve) => {
    execFile(cmd.bin, cmd.args, { windowsHide: true, timeout: 1500 }, (err) => {
      if (err) resolve({ ok: false, error: err.message });
      else resolve({ ok: true, bin: cmd.bin });
    });
  });
}

module.exports = { buildOsHidCommand, injectHidEvent, BLOCKED_COMBOS, SAFE_KEY_RE, clampInt };
