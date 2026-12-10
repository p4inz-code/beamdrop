const test = require('node:test');
const assert = require('node:assert/strict');
const fsp = require('fs/promises');
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const crypto = require('crypto');

const { BeamDropServer } = require('../src/server');
const { sanitizeSettings } = require('../src/settings');
const { installBeamDrop, detectExistingInstall } = require('../src/installer/engine');

function httpRequest(url, opts = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { agent: false, ...opts }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

test('Red-Team v3.2.0: Malicious .meta.json traversal, negative size, expired & corrupt payloads cannot crash or escape saveDir', async (t) => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'bd-redteam-meta-'));
  t.after(async () => fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {}));

  const tmpSub = path.join(tmpDir, '.beamdrop_tmp');
  await fsp.mkdir(tmpSub, { recursive: true });

  // 1. Traversal ID + system path filename
  await fsp.writeFile(path.join(tmpSub, 'evil1.meta.json'), JSON.stringify({
    id: '../../evil',
    fingerprint: 'fp1',
    filename: '..\\..\\Windows\\System32\\cmd.exe',
    totalSize: 1024,
    lastActivityAt: Date.now()
  }));
  // 2. Negative size
  await fsp.writeFile(path.join(tmpSub, 'evil2.meta.json'), JSON.stringify({
    id: 'evil2',
    fingerprint: 'fp2',
    filename: 'neg.bin',
    totalSize: -500,
    lastActivityAt: Date.now()
  }));
  await fsp.writeFile(path.join(tmpSub, 'evil2.part'), 'junk');
  // 3. Expired (> 24h)
  await fsp.writeFile(path.join(tmpSub, 'expired.meta.json'), JSON.stringify({
    id: 'expired',
    fingerprint: 'fp3',
    filename: 'old.bin',
    totalSize: 100,
    lastActivityAt: Date.now() - (25 * 60 * 60 * 1000)
  }));
  await fsp.writeFile(path.join(tmpSub, 'expired.part'), 'old');
  // 4. Corrupt JSON
  await fsp.writeFile(path.join(tmpSub, 'corrupt.meta.json'), '{not-valid-json');

  const server = new BeamDropServer({ port: 0, saveDir: tmpDir, roomMode: true, requireApproval: false });
  await server.init();
  t.after(async () => server.stop());

  assert.equal(server.uploads.size, 0, 'All malicious/expired/corrupt .meta.json entries must be rejected');
  assert.equal(fs.existsSync(path.join(tmpSub, 'evil2.part')), false, 'Rejected .part must be cleaned');
  assert.equal(fs.existsSync(path.join(tmpSub, 'expired.part')), false, 'Expired .part must be cleaned');
});

test('Resilience v3.2.0: Reboot-proof persistent upload resume across server restart with SHA-256 verification', async (t) => {
  const saveDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'bd-resume-'));
  t.after(async () => fsp.rm(saveDir, { recursive: true, force: true }).catch(() => {}));

  const chunkSize = 64 * 1024;
  const totalBuf = crypto.randomBytes(chunkSize + 12345);
  const expectedSha = crypto.createHash('sha256').update(totalBuf).digest('hex');
  const fingerprint = 'fp-reboot-test-123';

  // Server 1: init and upload chunk 0 only
  const s1 = new BeamDropServer({ port: 0, saveDir, pin: '1234', roomMode: true, requireApproval: false });
  await s1.start();
  const base1 = `http://127.0.0.1:${s1.port}`;
  const pair1 = await httpRequest(`${base1}/api/auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: '1234', deviceName: 'Phone' })
  });
  const token1 = JSON.parse(pair1.body.toString()).token;

  const init1 = await httpRequest(`${base1}/api/upload/init`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` },
    body: JSON.stringify({ filename: 'reboot_video.mp4', totalSize: totalBuf.length, chunkSize, fingerprint })
  });
  const initData1 = JSON.parse(init1.body.toString());
  assert.equal(initData1.totalChunks, 2);

  const c0Res = await httpRequest(`${base1}/api/upload/chunk/${initData1.uploadId}/0`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token1}` },
    body: totalBuf.subarray(0, chunkSize)
  });
  assert.equal(c0Res.status, 200);
  // Force meta flush & simulate restart
  await s1.saveUploadMeta(s1.uploads.get(initData1.uploadId));
  await s1.stop();

  // Server 2: cold start on same saveDir, resume chunk 1, complete & verify SHA-256
  const s2 = new BeamDropServer({ port: 0, saveDir, pin: '5678', roomMode: true, requireApproval: false });
  await s2.start();
  t.after(async () => s2.stop());
  const base2 = `http://127.0.0.1:${s2.port}`;
  const pair2 = await httpRequest(`${base2}/api/auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: '5678', deviceName: 'Phone' })
  });
  const token2 = JSON.parse(pair2.body.toString()).token;

  const init2 = await httpRequest(`${base2}/api/upload/init`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token2}` },
    body: JSON.stringify({ filename: 'reboot_video.mp4', totalSize: totalBuf.length, chunkSize, fingerprint })
  });
  const initData2 = JSON.parse(init2.body.toString());
  assert.equal(initData2.resumed, true);
  assert.deepEqual(initData2.receivedChunks, [0]);

  const c1Res = await httpRequest(`${base2}/api/upload/chunk/${initData2.uploadId}/1`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token2}` },
    body: totalBuf.subarray(chunkSize)
  });
  assert.equal(c1Res.status, 200);

  const doneRes = await httpRequest(`${base2}/api/upload/complete/${initData2.uploadId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token2}` },
    body: JSON.stringify({ sha256: expectedSha })
  });
  assert.equal(doneRes.status, 200);
  const doneJson = JSON.parse(doneRes.body.toString());
  assert.equal(doneJson.completed, true);
  assert.equal(doneJson.sha256Verified, true);

  const finalDisk = await fsp.readFile(path.join(saveDir, initData2.filename));
  assert.equal(Buffer.compare(finalDisk, totalBuf), 0);
});

test('Red-Team v3.2.0: Room Push XSS/scheme blocking, 12-locale validation, and Settings fuzzing', () => {
  const s = new BeamDropServer({ port: 0, saveDir: os.tmpdir() });
  assert.equal(s.pushRoomBroadcast({ title: 'Bad', url: 'javascript:alert(1)' }).ok, true);
  assert.equal(s.roomBroadcast.url, '', 'javascript: URL must be stripped');

  const safePush = s.pushRoomBroadcast({ title: '  Slides\x00\x1f  ', url: 'https://example.com/slides' });
  assert.equal(safePush.ok, true);
  assert.equal(safePush.push.title, 'Slides');
  assert.equal(safePush.push.url, 'https://example.com/slides');

  const allLocales = ['en', 'es', 'hi', 'ar', 'fr', 'de', 'pt', 'ja', 'ko', 'zh', 'ru', 'id'];
  for (const loc of allLocales) {
    assert.equal(sanitizeSettings({ locale: loc }).locale, loc);
  }
  assert.equal(sanitizeSettings({ locale: 'xx' }).locale, 'en');
  assert.equal(sanitizeSettings({ transferSpeedLimit: 25 }).transferSpeedLimit, 25);
  assert.equal(sanitizeSettings({ transferSpeedLimit: 999 }).transferSpeedLimit, 0);
  assert.equal(sanitizeSettings(JSON.parse('{"__proto__":{"polluted":true}}')).polluted, undefined);
});

test('Performance v3.2.0: Wi-Fi QoS Speed Limiter throttles 10 MB/s vs Unlimited', async (t) => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'bd-qos-'));
  t.after(async () => fsp.rm(dir, { recursive: true, force: true }).catch(() => {}));

  const payload = crypto.randomBytes(12 * 1024 * 1024); // 12 MB
  const filePath = path.join(dir, 'qos_sample.bin');
  await fsp.writeFile(filePath, payload);

  const server = new BeamDropServer({
    port: 0,
    saveDir: dir,
    pin: '4321',
    roomMode: true,
    requireApproval: false,
    transferSpeedLimit: 10
  });
  await server.start();
  t.after(async () => server.stop());

  const added = await server.addSharedPaths([filePath], 'pc');
  const pairRes = await httpRequest(`http://127.0.0.1:${server.port}/api/auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: '4321', deviceName: 'PerfClient' })
  });
  const token = JSON.parse(pairRes.body.toString()).token;

  const t0 = Date.now();
  const dl1 = await httpRequest(`http://127.0.0.1:${server.port}/api/files/${added[0].id}/download`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  const throttledMs = Date.now() - t0;
  assert.equal(dl1.status, 200);
  assert.equal(dl1.body.length, payload.length);
  assert.ok(throttledMs >= 750, `Expected throttled 12 MB @ 10 MB/s to take >= 750ms, took ${throttledMs}ms`);
});

test('Installer Auto-Repair v3.2.0: PID self-kill guard, stale file pruning, and portable data preservation', async (t) => {
  const engineSrc = await fsp.readFile(path.join(__dirname, '..', 'src', 'installer', 'engine.js'), 'utf8');
  assert.ok(
    engineSrc.includes('ExecutablePath') && engineSrc.includes('${process.pid}'),
    'Installer process stop must scope to dest ExecutablePath and exclude process.pid'
  );

  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'bd-repair-v320-'));
  t.after(async () => fsp.rm(tmp, { recursive: true, force: true }).catch(() => {}));

  const srcDir = path.join(tmp, 'src');
  const destDir = path.join(tmp, 'dest');
  await fsp.mkdir(path.join(srcDir, 'resources'), { recursive: true });
  await fsp.writeFile(path.join(srcDir, 'BeamDrop.exe'), 'NEW-EXE');
  await fsp.writeFile(path.join(srcDir, 'resources', 'app.asar'), 'NEW-ASAR');

  // Seed older install with stale file + portable user data
  await fsp.mkdir(path.join(destDir, 'resources', 'app'), { recursive: true });
  await fsp.mkdir(path.join(destDir, 'data'), { recursive: true });
  await fsp.writeFile(path.join(destDir, 'BeamDrop.exe'), 'OLD-EXE');
  await fsp.writeFile(path.join(destDir, 'old-stale.dll'), 'STALE-DLL');
  await fsp.writeFile(path.join(destDir, 'resources', 'app', 'package.json'), JSON.stringify({ version: '3.1.2' }));
  await fsp.writeFile(path.join(destDir, 'data', 'settings.json'), JSON.stringify({ port: 5055 }));

  const detected = await detectExistingInstall(destDir, { skipRegistry: true, skipExeVersion: true });
  assert.equal(detected.found, true);
  assert.equal(detected.version, '3.1.2');

  const res = await installBeamDrop({ sourceDir: srcDir, installDir: destDir, skipRegistry: true });
  assert.equal(res.ok, true);
  assert.equal(res.repaired, true);
  assert.equal(res.previousVersion, '3.1.2');
  assert.ok(res.staleRemoved >= 2, 'Expected old-stale.dll and old package.json to be pruned');
  assert.equal(fs.existsSync(path.join(destDir, 'old-stale.dll')), false);
  assert.equal(fs.existsSync(path.join(destDir, 'data', 'settings.json')), true, 'Portable data/ must be preserved');
});
