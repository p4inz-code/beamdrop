const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fsp = require('node:fs/promises');
const WebSocket = require('ws');
const { BeamStreamServer } = require('../apps/beamstream/server');
const { BeamDropServer } = require('../src/server');
const { buildFfmpegArgs, remuxToMp4 } = require('../apps/beamstream/encoder');
const { OsInputExecutor } = require('../apps/beamstream/os-input');

test('BeamStream WS: blocks chat flood, strips __proto__, sanitizes answer/ice, and survives malformed JSON', async () => {
  const srv = new BeamStreamServer({ port: 0, maxSpectators: 2 });
  const port = await srv.start();
  try {
    const hostWs = new WebSocket(`ws://127.0.0.1:${port}/ws/stream?role=host&token=${encodeURIComponent(srv.hostSecret)}`);
    await new Promise((r) => hostWs.once('open', r));
    const hostMsgs = [];
    hostWs.on('message', (d) => hostMsgs.push(JSON.parse(String(d))));

    const authRes = await fetch(`http://127.0.0.1:${port}/api/auth/pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Connection: 'close' },
      body: JSON.stringify({ pin: srv.pin, label: 'Attacker' })
    });
    const { token } = await authRes.json();

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/stream?role=viewer&token=${encodeURIComponent(token)}`);
    await new Promise((r) => ws.once('open', r));
    await new Promise((r) => setTimeout(r, 80));

    // 1. Malformed JSON should not crash server
    ws.send('{{{not-valid-json');

    // 2. Chat flood (15 messages -> max 5 accepted in 4s window)
    for (let i = 0; i < 15; i++) {
      ws.send(JSON.stringify({ type: 'chat', text: `spam-${i}` }));
    }

    // 3. Prototype pollution + arbitrary key injection in answer signal
    ws.send('{"__proto__":{"polluted":true},"type":"answer","sdp":"v=0","evilKey":"should_strip"}');
    await new Promise((r) => setTimeout(r, 150));

    assert.equal(({}).polluted, undefined, 'Object.prototype must never be polluted');
    assert.ok(srv.chatHistory.length <= 5, `Expected chatHistory <= 5, got ${srv.chatHistory.length}`);
    const ans = hostMsgs.find((m) => m.type === 'answer');
    assert.ok(ans, 'Host should receive answer signal');
    assert.equal(ans.sdp, 'v=0');
    assert.equal(ans.evilKey, undefined, 'Unexpected extra keys must be stripped from WebRTC signals');

    ws.close();
    hostWs.close();
  } finally {
    await srv.stop();
  }
});

test('BeamStream Auth & Capacity: PIN brute-force locks out (429) and maxSpectators rejects excess viewers (429)', async () => {
  const srv = new BeamStreamServer({ port: 0, maxSpectators: 1 });
  const port = await srv.start();
  try {
    // 5 wrong PIN attempts -> 6th returns 429
    for (let i = 0; i < 5; i++) {
      const r = await fetch(`http://127.0.0.1:${port}/api/auth/pin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Connection: 'close' },
        body: JSON.stringify({ pin: '0000', label: 'Brute' })
      });
      assert.equal(r.status, 401);
    }
    const locked = await fetch(`http://127.0.0.1:${port}/api/auth/pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Connection: 'close' },
      body: JSON.stringify({ pin: srv.pin, label: 'Brute' })
    });
    assert.equal(locked.status, 429);

    // Clear rate limiter to test maxSpectators cap
    srv.rateLimiter.recordSuccess('127.0.0.1');
    const authRes = await fetch(`http://127.0.0.1:${port}/api/auth/pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Connection: 'close' },
      body: JSON.stringify({ pin: srv.pin, label: 'V1' })
    });
    const { token } = await authRes.json();

    const ws1 = new WebSocket(`ws://127.0.0.1:${port}/ws/stream?role=viewer&token=${encodeURIComponent(token)}`);
    await new Promise((r) => ws1.once('open', r));
    await new Promise((r) => setTimeout(r, 60));

    const ws2 = new WebSocket(`ws://127.0.0.1:${port}/ws/stream?role=viewer&token=${encodeURIComponent(token)}`);
    const err2 = await new Promise((resolve) => {
      ws2.once('unexpected-response', (_req, res) => resolve(res.statusCode));
      ws2.once('error', () => resolve(429));
      ws2.once('open', () => resolve(200));
    });
    assert.equal(err2, 429, 'Second viewer must be rejected when maxSpectators=1');
    ws1.close();
  } finally {
    await srv.stop();
  }
});

test('BeamStream Encoder & OsInput: blocks FFmpeg dash option smuggling, missing-file throw, and unsafe keys', async () => {
  assert.throws(
    () => buildFfmpegArgs({ inputPath: '-filter_complex', outputPath: 'out.mp4' }),
    /Unsafe FFmpeg file path/
  );
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'bs-enc-'));
  try {
    const res = await remuxToMp4(path.join(tmpDir, 'does_not_exist.webm'), tmpDir);
    assert.equal(res.ok, false);
    assert.ok(res.error);
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }

  const exec = new OsInputExecutor({ enabled: true });
  assert.equal(exec.execute({ event: { t: 'key', code: 'Evil;calc.exe', down: true } }), false);
  exec.dispose();
});

test('BeamDrop Upload & API Fuzzing: rejects bad sizes, traversal names, and invalid chunk indices cleanly', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'bd-fuzz-'));
  const srv = new BeamDropServer({ port: 0, saveDir: dir, requireApproval: false });
  await srv.start();
  try {
    const pair = await fetch(`http://127.0.0.1:${srv.port}/api/auth/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Connection: 'close' },
      body: JSON.stringify({ pin: srv.pin, deviceName: 'Fuzzer' })
    });
    const { token } = await pair.json();

    const badInit = await fetch(`http://127.0.0.1:${srv.port}/api/upload/init`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, Connection: 'close' },
      body: JSON.stringify({ filename: '../../evil.exe', totalSize: -50 })
    });
    assert.equal(badInit.status, 400);

    const badChunk = await fetch(`http://127.0.0.1:${srv.port}/api/upload/chunk/nonexistent/0`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, Connection: 'close' },
      body: Buffer.from('abc')
    });
    assert.equal(badChunk.status, 404);
  } finally {
    await srv.stop();
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('SceneCompositor v7.1: clamped setSourceTransform and safe importObsCollection with proto strip', () => {
  const { SceneCompositor } = require('../apps/beamstream/compositor');
  const comp = new SceneCompositor({ width: 1280, height: 720 });
  const sc = comp.getActiveScene();
  const textSrc = comp.addSource(sc.id, { type: 'text', name: 'Label', x: 40, y: 40, w: 300, h: 80 });
  const moved = comp.setSourceTransform(sc.id, textSrc.id, { x: 9999, y: -50, w: 300, h: 80 });
  assert.equal(moved.x, 980);
  assert.equal(moved.y, 0);

  const res = comp.importObsCollection(JSON.stringify({
    __proto__: { polluted: true },
    scene_order: [{ name: 'Game' }, { name: 'BRB' }],
    sources: [
      { id: 'scene', name: 'Game', settings: { items: [{ name: 'OverlayTxt', bounds: { x: 400, y: 100 }, pos: { x: 20, y: 30 } }] } },
      { id: 'text_gdiplus', name: 'OverlayTxt', settings: { text: 'Live Now' } },
      { id: 'scene', name: 'BRB', settings: { items: [] } }
    ]
  }));
  assert.equal(res.ok, true);
  assert.equal(res.sceneCount, 2);
  assert.equal(({}).polluted, undefined);
  assert.equal(comp.scenes[0].sources[0].type, 'text');
  assert.equal(comp.scenes[0].sources[0].text, 'Live Now');
});
