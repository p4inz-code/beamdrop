const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');

const { BeamLockEngine } = require('../apps/beamlock/engine');
const { BeamLockServer } = require('../apps/beamlock/server');
const { BeamDailiesEngine } = require('../apps/beamdailies/engine');
const { BeamDailiesServer } = require('../apps/beamdailies/server');
const { BeamKvmEngine } = require('../apps/beamkvm/engine');
const { BeamKvmServer } = require('../apps/beamkvm/server');
const { BeamGateEngine, isCgnatIp } = require('../apps/beamgate/engine');

function httpRequest(url, { method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

test('BeamLock Engine + Server: locks, conflict guard, PIN auth, and MHL/CSV export', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'beamlock-test-'));
  const fileA = path.join(tmpDir, 'shot_010.blend');
  const riskyName = path.join(tmpDir, '=cmd_formula.psd');
  fs.writeFileSync(fileA, 'BLENDER-BINARY-DATA', 'utf8');
  fs.writeFileSync(riskyName, 'PSD-DATA', 'utf8');

  const engine = new BeamLockEngine({ workspaceDir: tmpDir });
  const scanned = engine.scanWorkspace();
  assert.equal(scanned.length, 2);

  const lock = await engine.acquireLock({ relPath: 'shot_010.blend', owner: 'artistA', note: 'rigging' });
  assert.equal(lock.owner, 'artistA');
  await assert.rejects(
    engine.acquireLock({ relPath: 'shot_010.blend', owner: 'artistB' }),
    /Locked by artistA/
  );
  await assert.rejects(
    engine.acquireLock({ relPath: '../escape.txt', owner: 'artistA' })
  );

  const csv = await engine.exportManifest('csv');
  assert.ok(csv.includes("'=cmd_formula.psd"), 'CSV formula injection must be neutralized');

  const srv = new BeamLockServer({ engine, port: 0, pin: '4321' });
  await srv.start('127.0.0.1');
  try {
    const unauth = await httpRequest(`http://127.0.0.1:${srv.port}/api/state`);
    assert.equal(unauth.status, 401);
    const authed = await httpRequest(`http://127.0.0.1:${srv.port}/api/state`, {
      headers: { 'x-beamlock-pin': '4321' }
    });
    assert.equal(authed.status, 200);
    const data = JSON.parse(authed.body);
    assert.equal(data.ok, true);
    assert.ok(data.locks['shot_010.blend']);
  } finally {
    srv.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('BeamDailies Engine + Server: idle-aware queue, timecoded notes CSV, and HTTP 206 scrub', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'beamdailies-test-'));
  const clipPath = path.join(tmpDir, 'cut_01.mp4');
  fs.writeFileSync(clipPath, '0123456789ABCDEF'.repeat(100), 'utf8');

  const engine = new BeamDailiesEngine({ outputDir: path.join(tmpDir, 'out') });
  const job = engine.addJob({ sourcePath: clipPath, preset: '720p' });
  engine.tickQueue(5); // System idle = 5s < 30s threshold -> pauses cleanly
  assert.equal(job.status, 'paused-idle');

  const clip = engine.addReviewClip({ filePath: clipPath, title: 'Cut 01' });
  engine.addNote({ clipId: clip.id, timecodeSec: 12.5, author: 'Director', text: '=HYPERLINK("bad")' });
  const csv = engine.exportNotesCsv(clip.id);
  assert.ok(csv.includes("'=HYPERLINK"), 'Note formula injection must be neutralized');

  const srv = new BeamDailiesServer({ engine, port: 0, pin: '7788' });
  await srv.start('127.0.0.1');
  try {
    const unauth = await httpRequest(`http://127.0.0.1:${srv.port}/api/state`);
    assert.equal(unauth.status, 401);
    const rangeRes = await httpRequest(`http://127.0.0.1:${srv.port}/api/media/${clip.id}?pin=7788`, {
      headers: { Range: 'bytes=0-15' }
    });
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.body, '0123456789ABCDEF');
  } finally {
    srv.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('BeamKVM Engine + Server: peer topology, clipboard cap, and PIN auth', async () => {
  const engine = new BeamKvmEngine();
  assert.throws(() => engine.addPeer({ host: 'bad host; rm -rf /' }), /Invalid peer host/);
  const peer = engine.addPeer({ name: 'RenderBox', host: '192.168.1.40', edge: 'left' });
  assert.equal(peer.edge, 'left');
  engine.setPeerEdge(peer.id, 'top');
  assert.equal(peer.edge, 'top');

  const entry = engine.pushClipboard({ text: 'https://localhost:5050' });
  assert.equal(entry.text, 'https://localhost:5050');
  assert.throws(() => engine.pushClipboard({ text: 'x'.repeat(1024 * 1024 + 5) }), /1 MB cap/);

  const srv = new BeamKvmServer({ engine, port: 0, pin: '9090' });
  await srv.start('127.0.0.1');
  try {
    const unauth = await httpRequest(`http://127.0.0.1:${srv.port}/api/state`);
    assert.equal(unauth.status, 401);
    const okRes = await httpRequest(`http://127.0.0.1:${srv.port}/api/state`, {
      headers: { 'x-beamkvm-pin': '9090' }
    });
    assert.equal(okRes.status, 200);
  } finally {
    srv.stop();
  }
});

test('BeamGate Engine: CGNAT detection, suite ports, NAS probe guard, and zero-secret policy', async () => {
  assert.equal(isCgnatIp('100.64.12.34'), true);
  assert.equal(isCgnatIp('100.127.255.254'), true);
  assert.equal(isCgnatIp('192.168.1.10'), false);

  const gate = new BeamGateEngine();
  const snap = await gate.getSnapshot();
  assert.equal(snap.ports.length, 7);
  await assert.rejects(gate.probeNas({ host: 'evil;whoami' }), /Invalid NAS host/);
  const profile = gate.updatePolicy({ airgapMode: true, readOnlyRoom: true });
  assert.equal(profile.policy.airgapMode, true);
  assert.equal(profile.policy.readOnlyRoom, true);
});

const { WebSocket } = require('ws');
const { BeamStreamServer } = require('../apps/beamstream/server');

test('Red/Blue/Purple Sandbox: BeamLock traversal, null-byte, hijack, prototype pollution & DoS caps', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'beamlock-red-'));
  const fileA = path.join(tmpDir, 'asset.uasset');
  fs.writeFileSync(fileA, 'ASSET-PAYLOAD', 'utf8');
  // Inject prototype pollution keys into manifest
  fs.writeFileSync(path.join(tmpDir, '.beamlock.json'), '{"locks":{"__proto__":{"polluted":true},"constructor":{"polluted":true}}}', 'utf8');

  const engine = new BeamLockEngine({ workspaceDir: tmpDir });
  assert.equal(({}).polluted, undefined);
  assert.equal(engine.locks.constructor, Object);

  await assert.rejects(engine.acquireLock({ relPath: 'asset.uasset\0.txt', owner: 'red' }));
  await assert.rejects(engine.acquireLock({ relPath: '..\\..\\win.ini', owner: 'red' }));
  await engine.acquireLock({ relPath: 'asset.uasset', owner: 'blue' });
  await assert.rejects(engine.releaseLock({ relPath: 'asset.uasset', owner: 'red', force: false }), /owned by blue/);

  const srv = new BeamLockServer({ engine, port: 0, pin: '5555' });
  await srv.start('127.0.0.1');
  try {
    const res = await httpRequest(`http://127.0.0.1:${srv.port}/api/state`, { headers: { 'x-beamlock-pin': '5555' } });
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['referrer-policy'], 'no-referrer');
  } finally {
    srv.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Red/Blue/Purple Sandbox: BeamDailies HTTP 206 bounds, auth, and BeamKVM injection guards', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'beamdailies-red-'));
  const clipPath = path.join(tmpDir, 'plate.mp4');
  fs.writeFileSync(clipPath, '1234567890', 'utf8');

  const engine = new BeamDailiesEngine({ outputDir: tmpDir });
  const clip = engine.addReviewClip({ filePath: clipPath });
  const srv = new BeamDailiesServer({ engine, port: 0, pin: '1122' });
  await srv.start('127.0.0.1');
  try {
    const badRange1 = await httpRequest(`http://127.0.0.1:${srv.port}/api/media/${clip.id}?pin=1122`, { headers: { Range: 'bytes=999999-' } });
    assert.equal(badRange1.status, 416);
    const badRange2 = await httpRequest(`http://127.0.0.1:${srv.port}/api/media/${clip.id}?pin=1122`, { headers: { Range: 'bytes=abc-def' } });
    assert.equal(badRange2.status, 416);
  } finally {
    srv.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const kvm = new BeamKvmEngine();
  assert.throws(() => kvm.addPeer({ host: '127.0.0.1|whoami' }), /Invalid peer host/);
  const p = kvm.addPeer({ host: '192.168.1.90', edge: 'left' });
  assert.throws(() => kvm.setPeerEdge(p.id, 'diagonal'), /Invalid edge/);
});

test('Red/Blue/Purple Sandbox: BeamStream WebSocket blocks evil Origin and allows loopback file:// host', async () => {
  const srv = new BeamStreamServer({ port: 0, pin: '2468' });
  const port = await srv.start();
  try {
    // 1. Evil origin must be rejected (403)
    await new Promise((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/stream?role=host&token=${srv.hostSecret}`, {
        headers: { Origin: 'https://evil.example' }
      });
      ws.once('unexpected-response', (_req, res) => {
        assert.equal(res.statusCode, 403);
        resolve();
      });
    });

    // 2. Electron file:// origin with valid hostSecret must connect cleanly
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/stream?role=host&token=${srv.hostSecret}`, {
        headers: { Origin: 'file://' }
      });
      ws.once('open', () => {
        ws.close();
        resolve();
      });
      ws.once('error', reject);
    });
  } finally {
    await srv.stop();
  }
});
