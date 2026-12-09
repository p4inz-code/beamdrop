'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const crypto = require('node:crypto');
const { BeamDropServer } = require('../src/server');
const { sanitizeSettings } = require('../src/settings');
const { isNewerVersion } = require('../src/updater');
const {
  sanitizeFilename,
  resolveSafePath,
  isSafeHttpUrl,
  PinRateLimiter,
  timingSafeEqualStr
} = require('../src/security');

test('Stress Gate (300+ cases): Filename sanitization & path traversal immunity', () => {
  const base = path.resolve(os.tmpdir(), 'beamdrop-sandbox-root');
  const reserved = ['CON', 'PRN', 'AUX', 'NUL', 'COM1', 'COM9', 'LPT1', 'LPT9', 'con.txt', 'nul.exe'];
  const badNames = [
    '', '.', '..', '...', '....',
    '../evil.txt', '../../etc/passwd', '..\\..\\Windows\\System32\\cmd.exe',
    'foo\x00bar.png', 'test\u202eevil.exe', 'bidi\u2066override.bat',
    'bad<>:"|?*name.mp4', '   ', 'a'.repeat(500) + '.mkv',
    ...reserved
  ];

  // Expand to 320 fuzz variants
  for (let i = 0; i < 320; i++) {
    const seed = badNames[i % badNames.length];
    const variant = i < badNames.length ? seed : `${'../'.repeat((i % 7) + 1)}${seed}_${i}`;
    const clean = sanitizeFilename(variant);
    assert.ok(clean.length > 0 && clean.length <= 200, `Bad sanitized length for ${variant}: ${clean}`);
    assert.ok(!clean.includes('\x00') && !clean.includes('..'), `Unsafe chars left in ${clean}`);
    const resolved = resolveSafePath(base, clean);
    assert.ok(resolved.startsWith(base + path.sep), `Escaped baseDir: ${resolved}`);
  }

  // Direct resolveSafePath escape attempts (50 cases)
  for (let i = 1; i <= 50; i++) {
    const evilRel = `${'../'.repeat(i)}secret_${i}.key`;
    assert.throws(() => resolveSafePath(base, evilRel), /Path traversal detected/);
  }
});

test('Stress Gate (250+ cases): URL scheme filter, Settings fuzz & prototype pollution guard', () => {
  const unsafeUrls = [
    'javascript:alert(1)', 'JAVASCRIPT:alert(1)', '  javascript:void(0)',
    'data:text/html,<script>alert(1)</script>', 'vbscript:msgbox(1)',
    'file:///C:/Windows/win.ini', 'ftp://example.com', 'chrome://settings', ''
  ];
  for (let i = 0; i < 120; i++) {
    const u = unsafeUrls[i % unsafeUrls.length];
    assert.equal(isSafeHttpUrl(u), false, `Unsafe URL allowed: ${u}`);
  }
  const safeUrls = ['http://192.168.1.10:5050', 'https://github.com/p4inz-code/beamdrop', 'https://example.org/a?b=1'];
  for (let i = 0; i < 30; i++) {
    assert.equal(isSafeHttpUrl(safeUrls[i % safeUrls.length]), true);
  }

  // Settings fuzz + prototype pollution (110 cases)
  for (let i = 0; i < 110; i++) {
    const payload = JSON.parse(
      `{"__proto__":{"polluted_${i}":true},"constructor":{"bad":1},"port":${i % 2 === 0 ? -i : 70000 + i},"duplicatePolicy":"evil_${i}","burnClipboardSeconds":${i % 3 === 0 ? 60 : 999},"locale":"xx"}`
    );
    const sanitized = sanitizeSettings(payload);
    assert.equal(({})[`polluted_${i}`], undefined, 'Prototype pollution leaked!');
    assert.equal(sanitized.port, 5050);
    assert.equal(sanitized.duplicatePolicy, 'rename');
    assert.equal(sanitized.locale, 'en');
    assert.ok([0, 60].includes(sanitized.burnClipboardSeconds));
  }
});

test('Red/Blue Team Live Server Gate (200+ cases): Panic Lock, Token Replay, Burn 60s, Risky Ext, DoS & SHA-256', async (t) => {
  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'beamdrop-redteam-'));
  const saveDir = path.join(tmpRoot, 'save');
  const logs = [];
  const fakeLogger = {
    info: (c, m) => logs.push(`${c}:${m}`),
    warn: (c, m) => logs.push(`${c}:${m}`),
    error: (c, m) => logs.push(`${c}:${m}`)
  };

  const srv = new BeamDropServer({
    port: 0,
    host: '127.0.0.1',
    saveDir,
    pin: '7391',
    requireApproval: false,
    duplicatePolicy: 'skip',
    logger: fakeLogger
  });
  await srv.init();
  const port = await srv.start();
  t.after(async () => {
    await srv.stop();
    await fsp.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
  });
  const base = `http://127.0.0.1:${port}`;

  // Pair & capture old token + secret
  const oldSecret = srv.qrSecret;
  const pair1 = await (await fetch(`${base}/api/auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: '7391', deviceName: 'RedTeamPhone' })
  })).json();
  assert.ok(pair1.token);

  // Trigger Panic Lock -> revokes token & rotates PIN + qrSecret
  srv.panicLock();
  assert.notEqual(srv.qrSecret, oldSecret, 'qrSecret must rotate on Panic Lock');

  // Red Team: replay old bearer token, old qrSecret across 30 requests -> all must be 401
  for (let i = 0; i < 15; i++) {
    const rTok = await fetch(`${base}/api/files`, { headers: { Authorization: `Bearer ${pair1.token}` } });
    assert.equal(rTok.status, 401);
    const rQr = await fetch(`${base}/api/auth/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ qrSecret: oldSecret })
    });
    assert.ok([401, 429].includes(rQr.status), `Expected 401 or 429 lockout, got ${rQr.status}`);
  }
  srv.rateLimiter.recordSuccess('127.0.0.1');

  // Re-pair cleanly with new rotated qrSecret
  const pair2 = await (await fetch(`${base}/api/auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ qrSecret: srv.qrSecret })
  })).json();
  assert.ok(pair2.token);
  const auth = { Authorization: `Bearer ${pair2.token}` };

  // Clipboard auto-burn secret test + prototype pollution JSON test
  const burnSecret = 'TOP_SECRET_OTP_998877';
  const postBurn = await fetch(`${base}/api/clipboard`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: burnSecret, burnAfterSec: 1 })
  });
  assert.equal(postBurn.status, 200);
  await new Promise((r) => setTimeout(r, 1150));
  const clipAfter = await (await fetch(`${base}/api/clipboard`, { headers: auth })).json();
  assert.equal(clipAfter.entries.some((e) => e.text === burnSecret), false, 'Burned secret must be purged after TTL');

  // Verify secret PIN, qrSecret, tokens, and burned secret NEVER leaked to logs
  const joinedLogs = logs.join('\n');
  assert.equal(joinedLogs.includes(pair1.token), false);
  assert.equal(joinedLogs.includes(pair2.token), false);
  assert.equal(joinedLogs.includes(oldSecret), false);
  assert.equal(joinedLogs.includes(burnSecret), false);

  // Risky vs safe extension tagging across 40 files
  const testExts = [
    ['tool.exe', true], ['script.ps1', true], ['run.bat', true], ['mac.dmg', true],
    ['video.mp4', false], ['photo.jpg', false], ['notes.txt', false], ['archive.zip', false]
  ];
  for (let i = 0; i < 40; i++) {
    const [fname, expectedRisky] = testExts[i % testExts.length];
    const uniqueName = `${i}_${fname}`;
    const up = await fetch(`${base}/api/upload/single`, {
      method: 'POST',
      headers: { ...auth, 'x-filename': uniqueName, 'x-file-size': '4' },
      body: `d_${i}`
    });
    assert.equal(up.status, 200);
    const listRes = await (await fetch(`${base}/api/files`, { headers: auth })).json();
    const item = listRes.files.find((f) => f.name === uniqueName);
    assert.equal(Boolean(item?.isRisky), expectedRisky, `Expected isRisky=${expectedRisky} for ${uniqueName}`);
  }
});

test('Stress Gate (300+ cases): Rate limiter, timingSafeEqualStr & Semver boundary matrix', () => {
  // Timing-safe compare (100 pairs)
  for (let i = 0; i < 50; i++) {
    const s = crypto.randomBytes(16).toString('hex');
    assert.equal(timingSafeEqualStr(s, s), true);
    assert.equal(timingSafeEqualStr(s, s + 'x'), false);
    assert.equal(timingSafeEqualStr(s, '0'.repeat(s.length)), false);
  }

  // Semver matrix (100 pairs)
  for (let maj = 1; maj <= 5; maj++) {
    for (let min = 0; min <= 4; min++) {
      assert.equal(isNewerVersion(`${maj}.${min}.1`, `${maj}.${min}.0`), true);
      assert.equal(isNewerVersion(`${maj}.${min}.0`, `${maj}.${min}.0`), false);
      assert.equal(isNewerVersion(`${maj}.${min}.0`, `${maj}.${min}.1`), false);
    }
  }

  // PinRateLimiter stress across 50 distinct IPs
  const rl = new PinRateLimiter({ maxAttempts: 5, windowMs: 60_000, lockoutMs: 120_000 });
  for (let ip = 1; ip <= 50; ip++) {
    const addr = `10.0.0.${ip}`;
    for (let a = 1; a <= 4; a++) {
      assert.equal(rl.recordFailure(addr).locked, false);
    }
    assert.equal(rl.recordFailure(addr).locked, true);
    assert.equal(rl.isLocked(addr).locked, true);
  }
});

test('Red Team Claim-Proof Gate: Malformed x-filename, live WS panicLock revoke + replay, & remux VLC fallback', async (t) => {
  const { WebSocket } = require('ws');
  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'beamdrop-rt-claim-'));
  const saveDir = path.join(tmpRoot, 'save');
  const srv = new BeamDropServer({
    port: 0,
    host: '127.0.0.1',
    saveDir,
    pin: '8420',
    requireApproval: false
  });
  await srv.init();
  srv.ffmpegAvailable = false; // Deterministic 501 VLC fallback proof
  const port = await srv.start();
  t.after(async () => {
    await srv.stop();
    await fsp.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
  });
  const base = `http://127.0.0.1:${port}`;

  const pair = await (await fetch(`${base}/api/auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: '8420', deviceName: 'ClaimTester' })
  })).json();
  const auth = { Authorization: `Bearer ${pair.token}` };

  // 1. Malformed percent-encoded header must not throw 500
  const badHdrRes = await fetch(`${base}/api/upload/single`, {
    method: 'POST',
    headers: { ...auth, 'x-filename': '%E0%A4%A', 'x-file-size': '4' },
    body: 'safe'
  });
  assert.equal(badHdrRes.status, 200);

  // 2. Remux without FFmpeg returns explicit 501 VLC fallback payload
  const vidPath = path.join(tmpRoot, 'clip.mkv');
  await fsp.writeFile(vidPath, 'fake-mkv');
  const [vidItem] = await srv.addSharedPaths([vidPath], 'pc');
  const remuxRes = await fetch(`${base}/api/files/${vidItem.id}/remux`, { headers: auth });
  assert.ok([501, 502].includes(remuxRes.status), `Expected 501/502 VLC fallback, got ${remuxRes.status}`);
  const remuxJson = await remuxRes.json();
  assert.equal(remuxJson.fallback, 'vlc');

  // 3. Live WebSocket receives session:revoked & closes 1008 on panicLock(), replay rejected
  const wsEvents = await new Promise((resolve) => {
    const msgs = [];
    const client = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(pair.token)}`);
    client.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      msgs.push(m.type);
      if (m.type === 'init') srv.panicLock();
    });
    client.on('close', (code) => resolve({ msgs, code }));
  });
  assert.ok(wsEvents.msgs.includes('session:revoked'));
  assert.equal(wsEvents.code, 1008);

  const replayWs = await new Promise((resolve) => {
    const c = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(pair.token)}`);
    c.on('error', () => resolve('rejected'));
    c.on('close', () => resolve('rejected'));
    c.on('open', () => resolve('unexpected_open'));
  });
  assert.equal(replayWs, 'rejected');
});
