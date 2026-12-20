const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');

const { BeamDailiesEngine, parseCubeLut } = require('../apps/beamdailies/engine');
const { BeamDailiesServer } = require('../apps/beamdailies/server');
const { BeamLockEngine } = require('../apps/beamlock/engine');
const { BeamLockServer } = require('../apps/beamlock/server');
const { BeamKvmEngine } = require('../apps/beamkvm/engine');
const { BeamGateEngine } = require('../apps/beamgate/engine');
const { computeBlockHashes, diffBlocks } = require('../src/shared/delta-sync');

function httpReq(url, { method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

test('BeamDailies Pro: .cube 3D LUT validation, frame annotations, and LAN GPU workers', async () => {
  const validCube = [
    'TITLE "Rec709 Test"',
    'LUT_3D_SIZE 2',
    ...Array.from({ length: 8 }, () => '0.1 0.2 0.3')
  ].join('\n');
  const lut = parseCubeLut(validCube);
  assert.equal(lut.size, 2);
  assert.equal(lut.entries.length, 8);
  assert.throws(() => parseCubeLut('LUT_3D_SIZE 99\n0 0 0'), /2\.\.65/);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bd-pro-'));
  const clipPath = path.join(tmpDir, 'shot.mp4');
  fs.writeFileSync(clipPath, 'MP4DATA', 'utf8');
  const engine = new BeamDailiesEngine({ outputDir: tmpDir });
  const clip = engine.addReviewClip({ filePath: clipPath });
  engine.addAnnotation({ clipId: clip.id, frame: 24, tool: 'arrow', color: '#22c55e', points: [{ x: 0.1, y: 0.2 }, { x: 0.8, y: 0.9 }] });
  assert.equal(engine.getAnnotations(clip.id, 24).length, 1);
  assert.throws(() => engine.addAnnotation({ clipId: clip.id, frame: 1, points: Array.from({ length: 501 }, () => ({ x: 0, y: 0 })) }), /1\.\.500/);
  assert.throws(() => engine.registerWorker({ host: 'evil;whoami' }), /Invalid worker host/);

  const srv = new BeamDailiesServer({ engine, port: 0, pin: '3141' });
  await srv.start('127.0.0.1');
  try {
    const res = await httpReq(`http://127.0.0.1:${srv.port}/api/annotations/${clip.id}?frame=24&pin=3141`);
    assert.equal(res.status, 200);
    assert.equal(JSON.parse(res.body).annotations.length, 1);
  } finally {
    srv.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('BeamLock Pro: changelists, shelve snapshots, and DCC IPC endpoint', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-pro-'));
  const asset = path.join(tmpDir, 'Hero.uasset');
  fs.writeFileSync(asset, 'UASSET-BIN', 'utf8');

  const engine = new BeamLockEngine({ workspaceDir: tmpDir });
  await engine.acquireLock({ relPath: 'Hero.uasset', owner: 'techArt' });
  const cl = engine.createChangelist('Hero Rig');
  engine.assignToChangelist('Hero.uasset', cl.id);
  const shelf = await engine.shelveChangelist(cl.id, 'techArt');
  assert.equal(shelf.items.length, 1);

  const srv = new BeamLockServer({ engine, port: 0, pin: '2718' });
  await srv.start('127.0.0.1');
  try {
    const dcc = await httpReq(`http://127.0.0.1:${srv.port}/api/dcc/status?file=Hero.uasset`, {
      headers: { 'x-beamlock-pin': '2718' }
    });
    assert.equal(dcc.status, 200);
    assert.equal(JSON.parse(dcc.body).locked, true);
  } finally {
    engine.stopAutoLockWatcher();
    srv.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('BeamDrop Delta Sync: 4KB/4MB block hashing and changed-block diff savings', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bd-delta-'));
  try {
    const f1 = path.join(tmpDir, 'v1.bin');
    const f2 = path.join(tmpDir, 'v2.bin');
    const b0 = Buffer.alloc(4096, 0x11);
    const b1 = Buffer.alloc(4096, 0x22);
    const b1Mod = Buffer.alloc(4096, 0x33);
    fs.writeFileSync(f1, Buffer.concat([b0, b1]));
    fs.writeFileSync(f2, Buffer.concat([b0, b1Mod]));

    const src = computeBlockHashes(f2, 4096);
    const dst = computeBlockHashes(f1, 4096);
    const diff = diffBlocks(src.blocks, dst.blocks);
    assert.equal(diff.totalBlocks, 2);
    assert.equal(diff.changedBlocks.length, 1);
    assert.equal(diff.changedBlocks[0].index, 1);
    assert.equal(diff.savedBytes, 4096);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('BeamKVM Pro & BeamGate Pro: HID privilege block, dead-man release, VBAN jitter, and x25519 WireGuard', () => {
  const kvm = new BeamKvmEngine();
  assert.equal(kvm.processHidPacket({ type: 'key', code: 'KeyW', down: true }).accepted, false);
  kvm.setHidPolicy({ allowRemoteHid: true, deadManMs: 100 });
  assert.equal(kvm.processHidPacket({ combo: 'Ctrl+Alt+Del' }).accepted, false);
  assert.equal(kvm.processHidPacket({ type: 'key', code: 'KeyW', down: true }).accepted, true);
  const released = kvm.enforceDeadMan(Date.now() + 500);
  assert.deepEqual(released, ['KeyW']);
  assert.equal(kvm.setAudioStream({ enabled: true, jitterMs: 99 }).jitterMs, 40);

  const gate = new BeamGateEngine();
  const wg = gate.generateWireGuardPair({ address: '10.66.0.5/24', endpoint: 'studio.local:51820' });
  assert.ok(wg.publicKey.length > 30);
  assert.ok(wg.config.includes('[Interface]'));
  assert.ok(wg.config.includes('Address = 10.66.0.5/24'));
  const bcast = gate.broadcastPolicyPayload(['192.168.1.20', 'bad host;id']);
  assert.equal(bcast.targetCount, 1);
});
