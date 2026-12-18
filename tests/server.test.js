const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const WebSocket = require('ws');

const { BeamDropServer } = require('../src/server');
const { sanitizeFilename, resolveSafePath, isSafeHttpUrl, PinRateLimiter } = require('../src/security');
const { SettingsStore, sanitizeSettings } = require('../src/settings');
const { DiagnosticsLogger } = require('../src/logger');
const { probeLanReachability, getOrCreateLocalCert } = require('../src/network');

test('Security: isSafeHttpUrl allows http/https and blocks javascript/data/file URLs', () => {
  assert.equal(isSafeHttpUrl('https://github.com/p4inz-code/beamdrop'), true);
  assert.equal(isSafeHttpUrl('http://192.168.1.10:5050'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeHttpUrl('file:///C:/Windows/System32'), false);
});

test('Security: sanitizeFilename blocks traversal, null bytes, BiDi overrides, and Windows reserved names', () => {
  assert.equal(sanitizeFilename('../../etc/passwd'), 'passwd');
  assert.equal(sanitizeFilename('..\\..\\Windows\\System32\\cmd.exe'), 'cmd.exe');
  assert.equal(sanitizeFilename('bad\x00name.mp4'), 'bad_name.mp4');
  assert.equal(sanitizeFilename('video\u202egpj.exe'), 'video_gpj.exe');
  assert.equal(sanitizeFilename('CON.txt'), '_CON.txt');
  assert.equal(sanitizeFilename('...'), 'unnamed_file');
});

test('Security: resolveSafePath blocks directory escape', () => {
  const base = path.join(os.tmpdir(), 'beamdrop_safe_base');
  const ok = resolveSafePath(base, 'video.mp4');
  assert.ok(ok.startsWith(path.resolve(base)));
  assert.throws(() => resolveSafePath(base, '../escape.txt'), /Path traversal/);
});

test('Security: PinRateLimiter locks out after maxAttempts', () => {
  const limiter = new PinRateLimiter({ maxAttempts: 3, windowMs: 10_000, lockoutMs: 10_000 });
  assert.equal(limiter.isLocked('1.2.3.4').locked, false);
  limiter.recordFailure('1.2.3.4');
  limiter.recordFailure('1.2.3.4');
  const third = limiter.recordFailure('1.2.3.4');
  assert.equal(third.locked, true);
  assert.equal(limiter.isLocked('1.2.3.4').locked, true);
  limiter.recordSuccess('1.2.3.4');
  assert.equal(limiter.isLocked('1.2.3.4').locked, false);
});

test('Integration: Auth, PIN rate limit, Approval, Chunked Upload SHA-256, 206 Range, ZIP, and WS', async (t) => {
  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'beamdrop-test-'));
  const saveDir = path.join(tmpRoot, 'save');
  const shareDir = path.join(tmpRoot, 'share');
  await fsp.mkdir(shareDir, { recursive: true });

  const server = new BeamDropServer({
    port: 0,
    host: '127.0.0.1',
    saveDir,
    pin: '4829',
    requireApproval: true,
    maxPinAttempts: 3
  });

  const port = await server.start();
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(async () => {
    await server.stop();
    await fsp.rm(tmpRoot, { recursive: true, force: true });
  });

  // 1. Unauthenticated access rejected
  const unauthFiles = await fetch(`${baseUrl}/api/files`);
  assert.equal(unauthFiles.status, 401);

  // 2. Unauthenticated WebSocket rejected
  await assert.rejects(
    () =>
      new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=badtoken`);
        ws.on('open', () => resolve());
        ws.on('error', (err) => reject(err));
      })
  );

  // 3. Brute-force PIN rate limiting
  for (let i = 0; i < 3; i++) {
    const r = await fetch(`${baseUrl}/api/auth/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '0000', deviceName: 'Attacker' })
    });
    assert.equal(r.status, 401);
  }
  const lockedRes = await fetch(`${baseUrl}/api/auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: '4829', deviceName: 'Attacker' })
  });
  assert.equal(lockedRes.status, 429);

  // Reset rate limiter for valid pairing test
  server.rateLimiter.records.clear();

  // 4. Valid PIN + PC Approval flow
  const pairRes = await fetch(`${baseUrl}/api/auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: '4829', deviceName: 'TestPhone' })
  });
  assert.equal(pairRes.status, 202);
  const pairData = await pairRes.json();
  assert.equal(pairData.status, 'pending');

  const pendingStatus = await (await fetch(`${baseUrl}/api/auth/status?challengeId=${pairData.challengeId}`)).json();
  assert.equal(pendingStatus.status, 'pending');

  assert.equal(server.approveChallenge(pairData.challengeId, true), true);
  const approvedStatus = await (await fetch(`${baseUrl}/api/auth/status?challengeId=${pairData.challengeId}`)).json();
  assert.equal(approvedStatus.status, 'approved');
  const token = approvedStatus.token;
  assert.ok(token && token.length === 64);

  const authHeaders = { Authorization: `Bearer ${token}` };

  // 5. WebSocket connection + live clipboard broadcast
  const wsEvents = [];
  const ws = await new Promise((resolve, reject) => {
    const client = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}`);
    client.on('open', () => resolve(client));
    client.on('error', reject);
  });
  ws.on('message', (raw) => wsEvents.push(JSON.parse(raw.toString())));

  const clipRes = await fetch(`${baseUrl}/api/clipboard`, {
    method: 'POST',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'https://example.com/video' })
  });
  assert.equal(clipRes.status, 200);
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(wsEvents.some((e) => e.type === 'clipboard:updated'));
  ws.close();

  // 6. Chunked upload with traversal filename + SHA-256 verification
  const payload = crypto.randomBytes(250 * 1024); // 250 KB across 4 x 64KB chunks
  const expectedHash = crypto.createHash('sha256').update(payload).digest('hex');

  const initRes = await fetch(`${baseUrl}/api/upload/init`, {
    method: 'POST',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename: '../../evil_video.mp4',
      totalSize: payload.length,
      chunkSize: 64 * 1024
    })
  });
  assert.equal(initRes.status, 200);
  const initData = await initRes.json();
  assert.equal(initData.filename, 'evil_video.mp4');
  assert.equal(initData.totalChunks, 4);

  // Reject out-of-bounds chunk index
  const badChunk = await fetch(`${baseUrl}/api/upload/chunk/${initData.uploadId}/99`, {
    method: 'PUT',
    headers: authHeaders,
    body: Buffer.from('abc')
  });
  assert.equal(badChunk.status, 400);

  // Upload all 4 chunks
  for (let i = 0; i < initData.totalChunks; i++) {
    const start = i * initData.chunkSize;
    const end = Math.min(start + initData.chunkSize, payload.length);
    const slice = payload.subarray(start, end);
    const cRes = await fetch(`${baseUrl}/api/upload/chunk/${initData.uploadId}/${i}`, {
      method: 'PUT',
      headers: authHeaders,
      body: slice
    });
    assert.equal(cRes.status, 200);
  }

  const compRes = await fetch(`${baseUrl}/api/upload/complete/${initData.uploadId}`, {
    method: 'POST',
    headers: authHeaders
  });
  assert.equal(compRes.status, 200);
  const compData = await compRes.json();
  assert.equal(compData.completed, true);

  const savedPath = path.join(saveDir, 'evil_video.mp4');
  const savedBytes = await fsp.readFile(savedPath);
  const actualHash = crypto.createHash('sha256').update(savedBytes).digest('hex');
  assert.equal(actualHash, expectedHash);

  // 7. HTTP 206 Partial Content Range streaming
  const fileId = compData.file.id;
  const rangeRes = await fetch(`${baseUrl}/api/files/${fileId}/stream`, {
    headers: { ...authHeaders, Range: 'bytes=100-199' }
  });
  assert.equal(rangeRes.status, 206);
  assert.equal(rangeRes.headers.get('content-range'), `bytes 100-199/${payload.length}`);
  const rangeBuf = Buffer.from(await rangeRes.arrayBuffer());
  assert.deepEqual(rangeBuf, payload.subarray(100, 200));

  // Invalid Range -> 416
  const badRangeRes = await fetch(`${baseUrl}/api/files/${fileId}/stream`, {
    headers: { ...authHeaders, Range: `bytes=${payload.length + 10}-` }
  });
  assert.equal(badRangeRes.status, 416);

  // 8. Batch ZIP streaming via ?token= query + verify ZIP end-of-central-directory & filename entry
  const zipRes = await fetch(`${baseUrl}/api/zip?ids=${fileId}&token=${encodeURIComponent(token)}`);
  assert.equal(zipRes.status, 200);
  assert.equal(zipRes.headers.get('content-type'), 'application/zip');
  const zipBuf = Buffer.from(await zipRes.arrayBuffer());
  assert.equal(zipBuf.subarray(0, 4).toString('binary'), 'PK\x03\x04');
  // Verify End of Central Directory signature (PK\x05\x06) and embedded filename
  assert.ok(zipBuf.includes(Buffer.from('PK\x05\x06', 'binary')));
  assert.ok(zipBuf.includes(Buffer.from('evil_video.mp4', 'utf8')));
  // Verify STORE mode (uncompressed payload bytes exist intact inside ZIP)
  assert.ok(zipBuf.includes(payload.subarray(0, 1024)));

  // 9. Cross-origin CSRF protection
  const csrfRes = await fetch(`${baseUrl}/api/clipboard`, {
    method: 'POST',
    headers: { ...authHeaders, Origin: 'http://evil.attacker.com', 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'csrf' })
  });
  assert.equal(csrfRes.status, 403);

  // 10. Upload status & fingerprint resume + 16MB multi-chunk stress test
  const stressBuf = crypto.randomBytes(16 * 1024 * 1024); // 16 MB across 4 x 4MB chunks
  const stressHash = crypto.createHash('sha256').update(stressBuf).digest('hex');
  const fingerprint = 'large_video.mp4:16777216:12345';
  const sInit = await (await fetch(`${baseUrl}/api/upload/init`, {
    method: 'POST',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename: 'large_video.mp4', totalSize: stressBuf.length, chunkSize: 4 * 1024 * 1024, fingerprint })
  })).json();

  // Upload chunk 0, verify fingerprint resume returns resumed: true + receivedChunks: [0]
  await fetch(`${baseUrl}/api/upload/chunk/${sInit.uploadId}/0`, {
    method: 'PUT',
    headers: authHeaders,
    body: stressBuf.subarray(0, 4 * 1024 * 1024)
  });
  const resumedInit = await (await fetch(`${baseUrl}/api/upload/init`, {
    method: 'POST',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename: 'large_video.mp4', totalSize: stressBuf.length, chunkSize: 4 * 1024 * 1024, fingerprint })
  })).json();
  assert.equal(resumedInit.resumed, true);
  assert.equal(resumedInit.uploadId, sInit.uploadId);
  assert.deepEqual(resumedInit.receivedChunks, [0]);

  for (let i = 1; i < 4; i++) {
    const start = i * 4 * 1024 * 1024;
    await fetch(`${baseUrl}/api/upload/chunk/${sInit.uploadId}/${i}`, {
      method: 'PUT',
      headers: authHeaders,
      body: stressBuf.subarray(start, start + 4 * 1024 * 1024)
    });
  }
  const sComp = await (await fetch(`${baseUrl}/api/upload/complete/${sInit.uploadId}`, {
    method: 'POST',
    headers: authHeaders
  })).json();
  assert.equal(sComp.completed, true);
  const stressSavedHash = crypto.createHash('sha256').update(await fsp.readFile(path.join(saveDir, 'large_video.mp4'))).digest('hex');
  assert.equal(stressSavedHash, stressHash);

  // 11. Outgoing PC -> Phone download tracking event
  const dlEvents = [];
  server.on('transfer:update', (ev) => {
    if (ev.direction === 'download') dlEvents.push(ev);
  });
  const dlRes = await fetch(`${baseUrl}/api/files/${sComp.file.id}/download`, { headers: authHeaders });
  assert.equal(dlRes.status, 200);
  await dlRes.arrayBuffer();
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(dlEvents.some((e) => e.status === 'completed' && e.receivedBytes === stressBuf.length));

  // 12. QR Secret pairing + per-session kick + orphan .part cleanup
  const badQrRes = await fetch(`${baseUrl}/api/auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ qrSecret: 'wrong-qr-secret', deviceName: 'BadQR' })
  });
  assert.equal(badQrRes.status, 401);
  server.rateLimiter.records.clear();

  const qrPairRes = await fetch(`${baseUrl}/api/auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ qrSecret: server.qrSecret, deviceName: 'QRPhone' })
  });
  assert.equal(qrPairRes.status, 202);
  const qrPairData = await qrPairRes.json();
  assert.equal(server.approveChallenge(qrPairData.challengeId, true), true);
  const qrStatus = await (await fetch(`${baseUrl}/api/auth/status?challengeId=${qrPairData.challengeId}`)).json();
  assert.equal(qrStatus.status, 'approved');

  const sessionsBeforeKick = server.getActiveSessions();
  const qrSess = sessionsBeforeKick.find((s) => s.deviceName === 'QRPhone');
  assert.ok(qrSess);
  assert.equal(server.revokeSessionById(qrSess.id), true);
  const kickedCheck = await fetch(`${baseUrl}/api/files`, {
    headers: { Authorization: `Bearer ${qrStatus.token}` }
  });
  assert.equal(kickedCheck.status, 401);

  // 13. Parallel out-of-order chunk upload (simulating 3-worker mobile upload)
  const parBuf = crypto.randomBytes(12 * 1024 * 1024); // 12 MB = 3 x 4MB
  const parHash = crypto.createHash('sha256').update(parBuf).digest('hex');
  const pInit = await (await fetch(`${baseUrl}/api/upload/init`, {
    method: 'POST',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename: 'parallel.mp4', totalSize: parBuf.length, chunkSize: 4 * 1024 * 1024 })
  })).json();
  await Promise.all([2, 0, 1].map((idx) =>
    fetch(`${baseUrl}/api/upload/chunk/${pInit.uploadId}/${idx}`, {
      method: 'PUT',
      headers: authHeaders,
      body: parBuf.subarray(idx * 4 * 1024 * 1024, (idx + 1) * 4 * 1024 * 1024)
    }).then((r) => assert.equal(r.status, 200))
  ));
  const pComp = await (await fetch(`${baseUrl}/api/upload/complete/${pInit.uploadId}`, {
    method: 'POST',
    headers: authHeaders
  })).json();
  assert.equal(pComp.completed, true);
  const parSavedHash = crypto.createHash('sha256').update(await fsp.readFile(path.join(saveDir, 'parallel.mp4'))).digest('hex');
  assert.equal(parSavedHash, parHash);

  // 14. 0-byte empty file upload support
  const zeroInit = await (await fetch(`${baseUrl}/api/upload/init`, {
    method: 'POST',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename: 'empty.txt', totalSize: 0 })
  })).json();
  assert.equal(zeroInit.totalChunks, 0);
  const zeroComp = await (await fetch(`${baseUrl}/api/upload/complete/${zeroInit.uploadId}`, {
    method: 'POST',
    headers: authHeaders
  })).json();
  assert.equal(zeroComp.completed, true);
  assert.equal((await fsp.stat(path.join(saveDir, 'empty.txt'))).size, 0);

  // 15. Trusted Device flow + stale challenge rejection on PIN regen + clearSharedItems
  const staleRes = await (await fetch(`${baseUrl}/api/auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: server.pin, deviceName: 'StalePhone' })
  })).json();
  server.regeneratePin();
  const staleStatus = await (await fetch(`${baseUrl}/api/auth/status?challengeId=${staleRes.challengeId}`)).json();
  assert.equal(staleStatus.status, 'rejected');

  const trustPair = await (await fetch(`${baseUrl}/api/auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: server.pin, deviceName: 'TrustedPixel' })
  })).json();
  assert.equal(server.approveChallenge(trustPair.challengeId, true, true), true);
  const trustStatus = await (await fetch(`${baseUrl}/api/auth/status?challengeId=${trustPair.challengeId}`)).json();
  assert.ok(trustStatus.trustKey);

  // Reconnect using trustKey (no PIN, no approval prompt)
  const autoTrust = await fetch(`${baseUrl}/api/auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trustKey: trustStatus.trustKey, deviceName: 'TrustedPixel' })
  });
  assert.equal(autoTrust.status, 200);
  const autoTrustData = await autoTrust.json();
  assert.equal(autoTrustData.trusted, true);

  const trustedList = server.getTrustedDevices();
  assert.equal(trustedList.length, 1);
  assert.equal(await server.revokeTrustedDevice(trustedList[0].id), true);
  assert.equal(server.getTrustedDevices().length, 0);

  server.clearSharedItems();
  assert.equal(server.getPublicFileList().length, 0);

  // 16. Session revocation
  server.revokeAllSessions();
  const afterRevoke = await fetch(`${baseUrl}/api/files`, { headers: authHeaders });
  assert.equal(afterRevoke.status, 401);
});

test('Resilience: Server falls back cleanly on EADDRINUSE port conflict', async (t) => {
  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'beamdrop-port-'));
  const s1 = new BeamDropServer({ port: 0, host: '127.0.0.1', saveDir: tmpRoot });
  const occupiedPort = await s1.start();

  const s2 = new BeamDropServer({ port: occupiedPort, host: '127.0.0.1', saveDir: tmpRoot });
  const fallbackPort = await s2.start();
  assert.notEqual(fallbackPort, occupiedPort);
  assert.ok(fallbackPort > 0);

  await s2.stop();
  await s1.stop();
  await fsp.rm(tmpRoot, { recursive: true, force: true });
});

test('v1.3.0: SettingsStore, DiagnosticsLogger, HTTPS TLS, and Upload SHA-256 verification', async (t) => {
  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'beamdrop-v13-'));
  t.after(async () => {
    await fsp.rm(tmpRoot, { recursive: true, force: true });
  });

  // 1. SettingsStore sanitization & persistence
  const store = new SettingsStore(path.join(tmpRoot, 'settings.json'));
  await store.load();
  const updated = await store.update({ port: 99999, maxConcurrentTransfers: 3, useHttps: true });
  assert.equal(updated.port, 5050); // clamped invalid port
  assert.equal(updated.maxConcurrentTransfers, 3);
  assert.equal(updated.useHttps, true);

  // 2. DiagnosticsLogger
  const logger = new DiagnosticsLogger(path.join(tmpRoot, 'logs'));
  await logger.init();
  await logger.info('Test', 'Diagnostics check');
  const report = await logger.getDiagnosticsReport({ version: '1.3.0', port: 5050, useHttps: true });
  assert.ok(report.includes('BeamDrop Diagnostics (v1.3.0)'));
  assert.ok(report.includes('Diagnostics check'));

  // 3. Local HTTPS cert + BeamDropServer TLS + probeLanReachability
  const tlsOptions = await getOrCreateLocalCert(path.join(tmpRoot, 'certs'), ['127.0.0.1']);
  assert.ok(tlsOptions.key && tlsOptions.cert);

  const tlsServer = new BeamDropServer({
    port: 0,
    host: '127.0.0.1',
    saveDir: path.join(tmpRoot, 'save'),
    tlsOptions,
    pin: '1234',
    requireApproval: false
  });
  const tlsPort = await tlsServer.start();
  t.after(() => tlsServer.stop());

  const reachable = await probeLanReachability('127.0.0.1', tlsPort, true);
  assert.equal(reachable, true);

  // 4. End-to-end SHA-256 verification (valid + mismatch 422)
  const httpServer = new BeamDropServer({
    port: 0,
    host: '127.0.0.1',
    saveDir: path.join(tmpRoot, 'save2'),
    pin: '4321',
    requireApproval: false
  });
  const httpPort = await httpServer.start();
  t.after(() => httpServer.stop());
  const base = `http://127.0.0.1:${httpPort}`;

  const pair = await (await fetch(`${base}/api/auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: '4321' })
  })).json();
  const headers = { Authorization: `Bearer ${pair.token}` };

  const buf = crypto.randomBytes(128 * 1024);
  const sha = crypto.createHash('sha256').update(buf).digest('hex');

  // Mismatch -> 422
  const badInit = await (await fetch(`${base}/api/upload/init`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename: 'bad_sha.bin', totalSize: buf.length })
  })).json();
  await fetch(`${base}/api/upload/chunk/${badInit.uploadId}/0`, { method: 'PUT', headers, body: buf });
  const badComp = await fetch(`${base}/api/upload/complete/${badInit.uploadId}`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sha256: '0'.repeat(64) })
  });
  assert.equal(badComp.status, 422);

  // Valid -> 200 sha256Verified: true
  const okInit = await (await fetch(`${base}/api/upload/init`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename: 'ok_sha.bin', totalSize: buf.length })
  })).json();
  await fetch(`${base}/api/upload/chunk/${okInit.uploadId}/0`, { method: 'PUT', headers, body: buf });
  const okComp = await (await fetch(`${base}/api/upload/complete/${okInit.uploadId}`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sha256: sha })
  })).json();
  assert.equal(okComp.completed, true);
  assert.equal(okComp.sha256Verified, true);

  // 5. 0-byte file stream & Range 416 + concurrent upload cap (429)
  const zInit = await (await fetch(`${base}/api/upload/init`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename: 'zero.txt', totalSize: 0 })
  })).json();
  const zComp = await (await fetch(`${base}/api/upload/complete/${zInit.uploadId}`, {
    method: 'POST',
    headers
  })).json();
  const zStream = await fetch(`${base}/api/files/${zComp.file.id}/stream`, { headers });
  assert.equal(zStream.status, 200);
  assert.equal(zStream.headers.get('content-length'), '0');
  const zRange = await fetch(`${base}/api/files/${zComp.file.id}/stream`, {
    headers: { ...headers, Range: 'bytes=0-1' }
  });
  assert.equal(zRange.status, 416);

  // Concurrent upload cap (32) -> 33rd returns 429
  const createdIds = [];
  for (let i = 0; i < 32; i++) {
    const r = await fetch(`${base}/api/upload/init`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: `cap_${i}.bin`, totalSize: 1024 })
    });
    assert.equal(r.status, 200);
    createdIds.push((await r.json()).uploadId);
  }
  const overCap = await fetch(`${base}/api/upload/init`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename: 'cap_overflow.bin', totalSize: 1024 })
  });
  assert.equal(overCap.status, 429);
  for (const id of createdIds) {
    await fetch(`${base}/api/upload/${id}`, { method: 'DELETE', headers });
  }

  // 6. Security Audit: one-time challenge pickup, concurrent filename reservation, malformed Host
  const rawSocketRes = await new Promise((resolve) => {
    const net = require('node:net');
    const sock = net.createConnection({ host: '127.0.0.1', port: httpPort }, () => {
      sock.write('GET /api/health HTTP/1.1\r\nHost: bad host:99999\r\nConnection: close\r\n\r\n');
    });
    let data = '';
    sock.on('data', (d) => { data += d.toString(); });
    sock.on('end', () => resolve(data));
  });
  assert.ok(rawSocketRes.startsWith('HTTP/1.1 200 OK'));

  // Concurrent upload init with identical filename must reserve distinct finalPaths
  const [c1, c2] = await Promise.all([
    fetch(`${base}/api/upload/init`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: 'dup_test.mp4', totalSize: 100 })
    }).then((r) => r.json()),
    fetch(`${base}/api/upload/init`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: 'dup_test.mp4', totalSize: 100 })
    }).then((r) => r.json())
  ]);
  assert.notEqual(c1.filename, c2.filename);
  await fetch(`${base}/api/upload/${c1.uploadId}`, { method: 'DELETE', headers });
  await fetch(`${base}/api/upload/${c2.uploadId}`, { method: 'DELETE', headers });

  // 7. Red-Team JSON null/array payload rejection (400, not 500) + Logger sanitization + SettingsStore null safety
  const nullPair = await fetch(`${base}/api/auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: 'null'
  });
  assert.equal(nullPair.status, 400);

  const arrUpload = await fetch(`${base}/api/upload/init`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '[]'
  });
  assert.equal(arrUpload.status, 400);

  const nullSettings = sanitizeSettings(null, 'C:\\Fallback');
  assert.equal(nullSettings.port, 5050);
  assert.equal(nullSettings.saveDir, 'C:\\Fallback');

  const dirtySettings = sanitizeSettings({ saveDir: 'bad\x00dir', port: 'abc' }, 'C:\\Fallback');
  assert.equal(dirtySettings.port, 5050);
  assert.ok(!dirtySettings.saveDir.includes('\x00'));

  // Logger newline injection & length cap check
  await logger.info('Audit', 'line1\r\nline2\n' + 'x'.repeat(500));
  const diag = await logger.getDiagnosticsReport({ version: '1.3.0', port: 5050 });
  assert.ok(!diag.includes('line1\r\nline2'));

  // Reject totalSize: null / "" (must not coerce to 0-byte upload)
  const badSizeRes = await fetch(`${base}/api/upload/init`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename: 'sneaky.bin', totalSize: null })
  });
  assert.equal(badSizeRes.status, 400);

  // Batch ZIP deduplication for same-named files in different directories
  const dirA = path.join(tmpRoot, 'dirA');
  const dirB = path.join(tmpRoot, 'dirB');
  await fsp.mkdir(dirA, { recursive: true });
  await fsp.mkdir(dirB, { recursive: true });
  await fsp.writeFile(path.join(dirA, 'clip.mp4'), 'AAA');
  await fsp.writeFile(path.join(dirB, 'clip.mp4'), 'BBB');
  const [itemA, itemB] = await httpServer.addSharedPaths([
    path.join(dirA, 'clip.mp4'),
    path.join(dirB, 'clip.mp4')
  ], 'pc');
  const dupZipRes = await fetch(`${base}/api/zip?ids=${itemA.id},${itemB.id}`, { headers });
  assert.equal(dupZipRes.status, 200);
  const dupZipBuf = Buffer.from(await dupZipRes.arrayBuffer());
  assert.ok(dupZipBuf.includes(Buffer.from('clip.mp4', 'utf8')));
  assert.ok(dupZipBuf.includes(Buffer.from('clip (1).mp4', 'utf8')));

  // 8. UA-bound session token rejection + 1 TB limit + pruneMissingSharedItems
  assert.equal(httpServer.maxFileSize, 1024 * 1024 * 1024 * 1024);

  const stolenUaRes = await fetch(`${base}/api/files`, {
    headers: { Authorization: `Bearer ${pair.token}`, 'User-Agent': 'EvilAttackerCurl/1.0' }
  });
  assert.equal(stolenUaRes.status, 401);

  await fsp.rm(path.join(dirA, 'clip.mp4'));
  const pruned = await httpServer.pruneMissingSharedItems();
  assert.equal(pruned, true);

  // 9. CSWSH WebSocket Origin block + sandboxed CSP on streamed SVG/HTML
  await assert.rejects(
    () =>
      new Promise((resolve, reject) => {
        const evilWs = new WebSocket(`ws://127.0.0.1:${httpPort}/ws?token=${pair.token}`, {
          headers: { Origin: 'http://evil.attacker.com' }
        });
        evilWs.on('open', () => resolve());
        evilWs.on('error', reject);
      })
  );

  const svgPath = path.join(dirB, 'payload.svg');
  await fsp.writeFile(svgPath, '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  const [svgItem] = await httpServer.addSharedPaths([svgPath], 'pc');
  const svgStream = await fetch(`${base}/api/files/${svgItem.id}/stream`, { headers });
  assert.equal(svgStream.status, 200);
  assert.equal(svgStream.headers.get('content-security-policy'), "sandbox; default-src 'none';");
});

test('AppUpdater semver comparison, asset selection, SHA-256 parsing, and SettingsStore windowBounds', async () => {
  const { isNewerVersion, selectAssetForPlatform, parseSha256Sums } = require('../src/updater');
  const { sanitizeSettings } = require('../src/settings');

  // Semver checks (latest, current)
  assert.equal(isNewerVersion('1.4.1', '1.4.0'), true);
  assert.equal(isNewerVersion('v2.0.0', '1.4.0'), true);
  assert.equal(isNewerVersion('1.4.0', '1.4.0'), false);
  assert.equal(isNewerVersion('1.3.9', '1.4.0'), false);

  // Asset selection
  const assets = [
    { name: 'BeamDrop-Setup-1.5.0.exe', browser_download_url: 'https://example.com/setup.exe', size: 100 },
    { name: 'BeamDrop-Portable-1.5.0.exe', browser_download_url: 'https://example.com/port.exe', size: 90 },
    { name: 'BeamDrop-1.5.0.dmg', browser_download_url: 'https://example.com/app.dmg', size: 110 },
    { name: 'BeamDrop-1.5.0.AppImage', browser_download_url: 'https://example.com/app.AppImage', size: 95 }
  ];
  assert.equal(selectAssetForPlatform(assets, 'win32').installer?.name, 'BeamDrop-Setup-1.5.0.exe');
  assert.equal(selectAssetForPlatform(assets, 'darwin').installer?.name, 'BeamDrop-1.5.0.dmg');
  assert.equal(selectAssetForPlatform(assets, 'linux').installer?.name, 'BeamDrop-1.5.0.AppImage');

  // SHA256SUMS parsing (including GitHub dot-vs-space normalization)
  const shaTxt = [
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  BeamDrop Setup 2.0.2.exe',
    'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa *BeamDrop-1.5.0.dmg'
  ].join('\n');
  assert.equal(
    parseSha256Sums(shaTxt, 'BeamDrop.Setup.2.0.2.exe'),
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
  );
  assert.equal(
    parseSha256Sums(shaTxt, 'BeamDrop-1.5.0.dmg'),
    'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
  );

  const { buildFallbackAssets } = require('../src/updater');
  const winFallbacks = buildFallbackAssets('p4inz-code/beamdrop', 'v2.0.2', 'win32');
  assert.equal(winFallbacks[0].name, 'BeamDrop.Setup.2.0.2.exe');
  assert.ok(winFallbacks.some((a) => a.name === 'BeamDrop-2.0.2-win.zip'));

  // windowBounds & checkUpdatesOnStartup sanitization
  const s1 = sanitizeSettings({ checkUpdatesOnStartup: false, windowBounds: { width: 1400, height: 900, x: 50, y: 80 } }, 'C:\\Save');
  assert.equal(s1.checkUpdatesOnStartup, false);
  assert.deepEqual(s1.windowBounds, { width: 1400, height: 900, x: 50, y: 80 });

  const s2 = sanitizeSettings({ windowBounds: { width: 100, height: 100 } }, 'C:\\Save');
  assert.equal(s2.windowBounds.width, 1240);
  assert.equal(s2.windowBounds.height, 820);

  const s3 = sanitizeSettings({
    roomMode: true,
    oneTimeShare: true,
    clearOnQuit: true,
    contextMenu: true,
    hideIp: true,
    minimizeToTray: false,
    notifyOnComplete: false,
    defaultShareLayout: 'list',
    deviceName: '  StudioPC  ',
    watchDir: 'C:\\Watch'
  }, 'C:\\Save');
  assert.equal(s3.roomMode, true);
  assert.equal(s3.oneTimeShare, true);
  assert.equal(s3.clearOnQuit, true);
  assert.equal(s3.contextMenu, true);
  assert.equal(s3.hideIp, true);
  assert.equal(s3.minimizeToTray, false);
  assert.equal(s3.notifyOnComplete, false);
  assert.equal(s3.defaultShareLayout, 'list');
  assert.equal(s3.deviceName, 'StudioPC');
  assert.equal(s3.watchDir, path.resolve('C:\\Watch'));
});

test('v1.5.0: Room Mode auto-approve, SRT-to-VTT subtitle endpoint, and USB tethering priority', async (t) => {
  const { BeamDropServer } = require('../src/server');
  const { scoreInterface } = require('../src/network');

  // 1. USB tethering priority over Wi-Fi & VPNs
  const usbScore = scoreInterface('Remote NDIS based Internet Sharing Device', '192.168.42.129');
  const wifiScore = scoreInterface('Wi-Fi', '192.168.1.25');
  const vpnScore = scoreInterface('Tailscale', '100.64.0.1');
  assert.ok(usbScore > wifiScore);
  assert.ok(wifiScore > vpnScore);

  // 2. Room Mode + SRT-to-WebVTT subtitle pairing
  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'beamdrop-v150-'));
  const saveDir = path.join(tmpRoot, 'save');
  await fsp.mkdir(saveDir, { recursive: true });
  const mp4Path = path.join(tmpRoot, 'lecture.mp4');
  const srtPath = path.join(tmpRoot, 'lecture.srt');
  await fsp.writeFile(mp4Path, Buffer.from('00000018667479706d703432', 'hex'));
  await fsp.writeFile(srtPath, '1\r\n00:00:01,200 --> 00:00:03,500\r\nHello BeamDrop\r\n');

  const srv = new BeamDropServer({ port: 0, host: '127.0.0.1', saveDir, requireApproval: true, roomMode: true });
  t.after(async () => {
    await srv.stop();
    await fsp.rm(tmpRoot, { recursive: true, force: true });
  });

  const port = await srv.start();
  const [videoItem] = await srv.addSharedPaths([mp4Path], 'pc');

  // Room Mode approves valid PIN immediately (200) without waiting for PC modal
  const pairRes = await fetch(`http://127.0.0.1:${port}/api/auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: srv.pin, deviceName: 'GuestPhone' })
  });
  assert.equal(pairRes.status, 200);
  const pairData = await pairRes.json();
  assert.equal(pairData.status, 'approved');
  assert.ok(pairData.token);

  // Subtitle endpoint converts .srt to WEBVTT
  const subRes = await fetch(`http://127.0.0.1:${port}/api/files/${videoItem.id}/subtitles`, {
    headers: { Authorization: `Bearer ${pairData.token}` }
  });
  assert.equal(subRes.status, 200);
  assert.ok(subRes.headers.get('content-type').includes('text/vtt'));
  const vttText = await subRes.text();
  assert.ok(vttText.startsWith('WEBVTT'));
  assert.ok(vttText.includes('00:00:01.200 --> 00:00:03.500'));
  assert.ok(vttText.includes('Hello BeamDrop'));

  // 3. Real-time Backend Wellbeing report (/api/wellbeing)
  const wbRes = await fetch(`http://127.0.0.1:${port}/api/wellbeing`, {
    headers: { Authorization: `Bearer ${pairData.token}` }
  });
  assert.equal(wbRes.status, 200);
  const wb = await wbRes.json();
  assert.equal(wb.server.ok, true);
  assert.equal(wb.server.port, port);
  assert.equal(wb.server.maxSessions, 128);
  assert.equal(wb.storage.writable, true);
  assert.equal(wb.uploads.max, 32);
  assert.ok(wb.memory.rssMb > 0);

  // 4. One-Time Share auto-removal after download
  srv.setOneTimeShare(true);
  const oneTimePath = path.join(tmpRoot, 'secret.txt');
  await fsp.writeFile(oneTimePath, 'one-time-payload');
  const [otItem] = await srv.addSharedPaths([oneTimePath], 'pc');
  const otDl = await fetch(`http://127.0.0.1:${port}/api/files/${otItem.id}/download`, {
    headers: { Authorization: `Bearer ${pairData.token}` }
  });
  assert.equal(otDl.status, 200);
  assert.equal(await otDl.text(), 'one-time-payload');
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(srv.sharedItems.has(otItem.id), false);

  // 5. v2.0.0: /api/zip?all=1 & 200-entry clipboard cap
  srv.setOneTimeShare(false);
  const fA = path.join(tmpRoot, 'alpha.txt');
  const fB = path.join(tmpRoot, 'beta.txt');
  await fsp.writeFile(fA, 'AAA');
  await fsp.writeFile(fB, 'BBB');
  await srv.addSharedPaths([fA, fB], 'pc');
  const zipAllRes = await fetch(`http://127.0.0.1:${port}/api/zip?all=1`, {
    headers: { Authorization: `Bearer ${pairData.token}` }
  });
  assert.equal(zipAllRes.status, 200);
  const zipAllBuf = Buffer.from(await zipAllRes.arrayBuffer());
  assert.ok(zipAllBuf.includes(Buffer.from('alpha.txt', 'utf8')));
  assert.ok(zipAllBuf.includes(Buffer.from('beta.txt', 'utf8')));

  for (let i = 0; i < 205; i++) {
    srv.addClipboardEntry(`clip-${i}`, 'TestPC');
  }
  assert.equal(srv.clipboard.length, 200);
});

test('v3.0.0: Read-Only Room, Disable PIN, HttpOnly cookie media auth, Two-Way Watch Sync, & Expiry', async (t) => {
  const { BeamDropServer } = require('../src/server');
  const { sanitizeSettings } = require('../src/settings');
  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'beamdrop-v3-'));
  const saveDir = path.join(tmpRoot, 'save');
  const watchDir = path.join(tmpRoot, 'watch');
  await fsp.mkdir(saveDir, { recursive: true });
  await fsp.mkdir(watchDir, { recursive: true });

  t.after(async () => {
    await fsp.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
  });

  const srv = new BeamDropServer({
    port: 0,
    saveDir,
    watchDir,
    watchSyncMode: true,
    requireApproval: false,
    roomMode: true,
    readOnlyRoom: true,
    disablePin: true
  });
  const port = await srv.start();
  t.after(async () => srv.stop());
  const base = `http://127.0.0.1:${port}`;

  // 1. Disable PIN rejects PIN pairing, allows QR secret + sets HttpOnly cookie
  const pinRes = await fetch(`${base}/api/auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'V3Mobile/1.0' },
    body: JSON.stringify({ pin: srv.pin, deviceName: 'Phone' })
  });
  assert.equal(pinRes.status, 401);

  const qrRes = await fetch(`${base}/api/auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'V3Mobile/1.0' },
    body: JSON.stringify({ qrSecret: srv.qrSecret, deviceName: 'Phone' })
  });
  assert.equal(qrRes.status, 200);
  const setCookie = qrRes.headers.get('set-cookie') || '';
  assert.ok(setCookie.includes('bd_token='));
  assert.ok(setCookie.includes('HttpOnly'));
  const cookiePair = setCookie.split(';')[0];

  // 2. Cookie-authenticated file access without ?token= or Authorization header
  const testFile = path.join(tmpRoot, 'cookie-test.txt');
  await fsp.writeFile(testFile, 'COOKIE_AUTH_OK');
  const [item] = await srv.addSharedPaths([testFile], 'pc');
  const dlRes = await fetch(`${base}/api/files/${item.id}/download`, {
    headers: { Cookie: cookiePair, 'User-Agent': 'V3Mobile/1.0' }
  });
  assert.equal(dlRes.status, 200);
  assert.equal(await dlRes.text(), 'COOKIE_AUTH_OK');

  // 3. Read-Only Room blocks upload/init and POST /api/clipboard with 403
  const roUpload = await fetch(`${base}/api/upload/init`, {
    method: 'POST',
    headers: { Cookie: cookiePair, 'User-Agent': 'V3Mobile/1.0', 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename: 'spam.txt', totalSize: 4, chunkSize: 1024, sha256: '0'.repeat(64) })
  });
  assert.equal(roUpload.status, 403);

  const roClip = await fetch(`${base}/api/clipboard`, {
    method: 'POST',
    headers: { Cookie: cookiePair, 'User-Agent': 'V3Mobile/1.0', 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'spam' })
  });
  assert.equal(roClip.status, 403);

  // 4. Two-Way Watch Sync routes destination into watchDir with (1) safe collision rename
  await fsp.writeFile(path.join(watchDir, 'photo.png'), 'existing');
  const destInfo = await srv.resolveUniqueDestination('photo.png');
  assert.equal(destInfo.filename, 'photo (1).png');
  assert.equal(path.dirname(destInfo.fullPath), path.resolve(watchDir));

  // 5. Expiry pruning
  srv.setShareExpiryMinutes(15);
  const expFile = path.join(tmpRoot, 'exp.txt');
  await fsp.writeFile(expFile, 'temp');
  const [expItem] = await srv.addSharedPaths([expFile], 'pc');
  assert.ok(expItem.expiresAt > Date.now());
  expItem.expiresAt = Date.now() - 1000;
  const pruned = await srv.pruneMissingSharedItems();
  assert.equal(pruned, true);
  assert.equal(srv.sharedItems.has(expItem.id), false);

  // 6. Settings v3.0.0 sanitization
  const vs = sanitizeSettings({
    readOnlyRoom: true,
    disablePin: true,
    shareExpiryMinutes: 60,
    airgapMode: true,
    streamerMode: true,
    watchSyncMode: true,
    lowMemoryMode: true,
    locale: 'ar'
  }, saveDir);
  assert.equal(vs.readOnlyRoom, true);
  assert.equal(vs.disablePin, true);
  assert.equal(vs.shareExpiryMinutes, 60);
  assert.equal(vs.airgapMode, true);
  assert.equal(vs.streamerMode, true);
  assert.equal(vs.watchSyncMode, true);
  assert.equal(vs.lowMemoryMode, true);
  assert.equal(vs.locale, 'ar');
});

test('Red/Blue Team Security Suite: CSRF, WS origin, UA-omission bypass, preview-token scope, & XFF spoofing', async (t) => {
  const { BeamDropServer } = require('../src/server');
  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'beamdrop-redteam-'));
  t.after(async () => fsp.rm(tmpRoot, { recursive: true, force: true }).catch(() => {}));

  const srv = new BeamDropServer({
    port: 0,
    saveDir: tmpRoot,
    requireApproval: false,
    roomMode: true
  });
  const port = await srv.start();
  t.after(async () => srv.stop());
  const base = `http://127.0.0.1:${port}`;

  // Pair legitimate client
  const pairRes = await fetch(`${base}/api/auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'LegitSafari/1.0' },
    body: JSON.stringify({ pin: srv.pin, deviceName: 'iPhone' })
  });
  assert.equal(pairRes.status, 200);
  const { token } = await pairRes.json();

  // 1. Red Team CSRF: Cross-origin POST & WS upgrade blocked (403)
  const csrfPair = await fetch(`${base}/api/auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example', 'User-Agent': 'Evil/1.0' },
    body: JSON.stringify({ pin: srv.pin })
  });
  assert.equal(csrfPair.status, 403);

  const csrfClip = await fetch(`${base}/api/clipboard`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'User-Agent': 'LegitSafari/1.0', Origin: 'https://evil.example', 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'pwned' })
  });
  assert.equal(csrfClip.status, 403);

  // 2. Red Team Session Hijack: Empty/omitted User-Agent must NOT bypass uaHash check
  const net = require('node:net');
  const omittedUaStatus = await new Promise((resolve, reject) => {
    const s = net.connect(port, '127.0.0.1', () => {
      s.write(`GET /api/files HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nAuthorization: Bearer ${token}\r\nConnection: close\r\n\r\n`);
    });
    let data = '';
    s.on('data', (c) => { data += c.toString('utf8'); });
    s.on('end', () => resolve(Number((/^HTTP\/\S+\s+(\d+)/.exec(data) || [])[1] || 0)));
    s.on('error', reject);
  });
  assert.equal(omittedUaStatus, 401);

  // 3. Red Team Privilege Escalation: localPreviewToken cannot access /api/files or /api/clipboard
  const privFiles = await fetch(`${base}/api/files`, {
    headers: { Authorization: `Bearer ${srv.localPreviewToken}` }
  });
  assert.equal(privFiles.status, 401);

  // 4. Red Team Brute-Force + X-Forwarded-For IP Spoofing
  for (let i = 0; i < 6; i++) {
    const bf = await fetch(`${base}/api/auth/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.0.0.${i + 1}`, 'User-Agent': 'Attacker/1.0' },
      body: JSON.stringify({ pin: '0000' })
    });
    assert.ok(bf.status === 401 || bf.status === 429);
    if (i === 5) {
      assert.equal(bf.status, 429);
      const msg = await bf.json();
      assert.ok(msg.error.includes('Too many failed attempts'), `Expected IP lockout despite XFF rotation, got: ${msg.error}`);
    }
  }

  // 5. Red Team Oversized JSON (>64KB) -> rejected or dropped cleanly
  let hugeRejected = false;
  try {
    const hugeRes = await fetch(`${base}/api/clipboard`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'User-Agent': 'LegitSafari/1.0', 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'A'.repeat(70000) })
    });
    hugeRejected = !hugeRes.ok;
  } catch {
    hugeRejected = true;
  }
  assert.equal(hugeRejected, true);
});

test('v3.1.0: Sequential port fallback, /api/thumb, /api/upload/single DoS & duplicate skip, PWA sw.js', async (t) => {
  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'beamdrop-v31-'));
  t.after(() => fsp.rm(tmpRoot, { recursive: true, force: true }).catch(() => {}));

  // 1. Sequential port fallback (port N occupied -> binds N+1)
  const blocker = new BeamDropServer({
    port: 0,
    host: '127.0.0.1',
    saveDir: path.join(tmpRoot, 'save0'),
    pin: '1111',
    requireApproval: false
  });
  const occupiedPort = await blocker.start();
  t.after(() => blocker.stop());

  const srv = new BeamDropServer({
    port: occupiedPort,
    host: '127.0.0.1',
    saveDir: path.join(tmpRoot, 'save1'),
    pin: '2222',
    requireApproval: false,
    duplicatePolicy: 'skip'
  });
  await srv.init();
  const actualPort = await srv.start();
  t.after(() => srv.stop());
  assert.equal(actualPort, occupiedPort + 1, 'Expected sequential port fallback to occupiedPort + 1');

  const base = `http://127.0.0.1:${actualPort}`;

  // 2. PWA /manifest.json (share_target) + /sw.js served cleanly
  const manifestRes = await fetch(`${base}/manifest.json`);
  assert.equal(manifestRes.status, 200);
  const manifestJson = await manifestRes.json();
  assert.equal(manifestJson.share_target?.action, '/share-target');

  const swRes = await fetch(`${base}/sw.js`);
  assert.equal(swRes.status, 200);
  const swText = await swRes.text();
  assert.ok(swText.includes('/share-target'));

  // 3. Unauthenticated /api/thumb & /api/upload/single blocked (401)
  const unauthThumb = await fetch(`${base}/api/thumb/nonexistent`);
  assert.equal(unauthThumb.status, 401);
  const unauthSingle = await fetch(`${base}/api/upload/single`, { method: 'POST', body: 'hi' });
  assert.equal(unauthSingle.status, 401);

  // Pair to get Bearer token
  const pair = await (await fetch(`${base}/api/auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: '2222' })
  })).json();
  const headers = { Authorization: `Bearer ${pair.token}` };

  // 4. Single-POST upload + SHA-256 duplicate skip + Read-Only Room block + >10MB DoS rejection
  const payload = Buffer.from('hello-beamdrop-v31-single-post');
  const up1 = await fetch(`${base}/api/upload/single`, {
    method: 'POST',
    headers: { ...headers, 'x-filename': '../../evil/single.txt', 'x-file-size': String(payload.length) },
    body: payload
  });
  assert.equal(up1.status, 200);
  const up1Json = await up1.json();
  assert.equal(up1Json.completed, true);
  assert.ok(fs.existsSync(path.join(tmpRoot, 'save1', 'single.txt')));

  // Same file again with duplicatePolicy: 'skip' -> skipped: true
  const up2 = await fetch(`${base}/api/upload/single`, {
    method: 'POST',
    headers: { ...headers, 'x-filename': 'single.txt', 'x-file-size': String(payload.length) },
    body: payload
  });
  const up2Json = await up2.json();
  assert.equal(up2Json.skipped, true);
  assert.equal(up2Json.reason, 'identical_sha256');

  // >10MB single-POST rejected with 413
  const bigRes = await fetch(`${base}/api/upload/single`, {
    method: 'POST',
    headers: { ...headers, 'x-filename': 'huge.bin', 'x-file-size': String(11 * 1024 * 1024) },
    body: 'tiny'
  });
  assert.equal(bigRes.status, 413);

  // Read-Only Room blocks single-POST
  srv.setReadOnlyRoom(true);
  const roRes = await fetch(`${base}/api/upload/single`, {
    method: 'POST',
    headers: { ...headers, 'x-filename': 'blocked.txt' },
    body: 'blocked'
  });
  assert.equal(roRes.status, 403);
  srv.setReadOnlyRoom(false);

  // 5. /api/thumb/:id serves small PNG with nosniff header
  const pngPath = path.join(tmpRoot, 'tiny.png');
  const miniPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  await fsp.writeFile(pngPath, miniPng);
  const [sharedImg] = await srv.addSharedPaths([pngPath], 'pc');
  const thumbRes = await fetch(`${base}/api/thumb/${sharedImg.id}`, { headers });
  assert.equal(thumbRes.status, 200);
  assert.equal(thumbRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(thumbRes.headers.get('content-type'), 'image/png');
});

test('P4INZ_RULES & Bug Bounty Gate: Zero native <select> elements and custom CSS checkboxes across UI', async () => {
  const desktopHtml = await fsp.readFile(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
  const mobileHtml = await fsp.readFile(path.join(__dirname, '..', 'src', 'mobile', 'index.html'), 'utf8');
  const desktopCss = await fsp.readFile(path.join(__dirname, '..', 'src', 'renderer', 'style.css'), 'utf8');
  const mobileCss = await fsp.readFile(path.join(__dirname, '..', 'src', 'mobile', 'mobile.css'), 'utf8');
  const installerHtml = await fsp.readFile(path.join(__dirname, '..', 'src', 'installer', 'index.html'), 'utf8');

  assert.equal(/<select\b/i.test(desktopHtml), false, 'Desktop UI must not use native OS <select>');
  assert.equal(/<select\b/i.test(mobileHtml), false, 'Mobile UI must not use native OS <select>');
  assert.ok(desktopCss.includes('appearance: none'), 'Desktop checkboxes must use custom appearance');
  assert.ok(mobileCss.includes('appearance: none'), 'Mobile checkboxes must use custom appearance');
  assert.ok(installerHtml.includes('appearance: none'), 'Installer checkboxes must use custom appearance');
});

test('Installer Auto-Repair & Updater Fallback Asset Promotion', async (t) => {
  const { detectExistingInstall, installBeamDrop } = require('../src/installer/engine');
  const { buildFallbackAssets, selectAssetForPlatform } = require('../src/updater');

  // 1. Empty GitHub release assets -> buildFallbackAssets provides valid Windows/macOS/Linux installers
  const emptyPick = selectAssetForPlatform([], 'win32', 'x64');
  assert.equal(emptyPick.installer, null);
  const fallbacks = buildFallbackAssets('p4inz-code/beamdrop', '3.1.2', 'win32', 'x64');
  assert.ok(fallbacks.length >= 2 && /Setup\.3\.1\.2\.exe$/.test(fallbacks[0].name));

  // 2. Existing install detection + Auto-Repair & Update
  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'beamdrop-repair-'));
  t.after(() => fsp.rm(tmpRoot, { recursive: true, force: true }).catch(() => {}));

  const srcDir = path.join(tmpRoot, 'src');
  const destDir = path.join(tmpRoot, 'installed');
  await fsp.mkdir(path.join(srcDir, 'resources', 'app'), { recursive: true });
  await fsp.mkdir(path.join(destDir, 'resources', 'app'), { recursive: true });
  await fsp.writeFile(path.join(srcDir, 'BeamDrop.exe'), 'NEW-312-BIN');
  await fsp.writeFile(path.join(srcDir, 'resources', 'app', 'package.json'), JSON.stringify({ version: '3.1.2' }));
  await fsp.writeFile(path.join(destDir, 'BeamDrop.exe'), 'OLD-300-BIN');
  await fsp.writeFile(path.join(destDir, 'resources', 'app', 'package.json'), JSON.stringify({ version: '3.0.0' }));

  const detected = await detectExistingInstall(destDir);
  assert.equal(detected.found, true);
  assert.equal(detected.version, '3.0.0');

  const res = await installBeamDrop({ sourceDir: srcDir, installDir: destDir, skipRegistry: true });
  assert.equal(res.ok, true);
  assert.equal(res.repaired, true);
  assert.equal(await fsp.readFile(path.join(destDir, 'BeamDrop.exe'), 'utf8'), 'NEW-312-BIN');
});

test('v3.1.6 Gate: Updater multi-release picker sorting & offline Visual Guide', async () => {
  const { AppUpdater } = require('../src/updater');
  const up = new AppUpdater({ repo: 'p4inz-code/beamdrop', currentVersion: '3.0.0', downloadDir: os.tmpdir() });
  const r1 = up._normalizeRelease({ tag_name: 'v3.1.0', name: 'v3.1.0', assets: [] });
  const r2 = up._normalizeRelease({ tag_name: 'v3.1.5', name: 'v3.1.5', assets: [] });
  const rOld = up._normalizeRelease({ tag_name: 'v2.0.0', name: 'v2.0.0', assets: [] });
  assert.equal(r1.available, true);
  assert.equal(r2.available, true);
  assert.equal(rOld.available, false);
  assert.ok(r1.installer && /3\.1\.0/.test(r1.installer.name));

  const guideHtml = await fsp.readFile(path.join(__dirname, '..', 'docs', 'index.html'), 'utf8');
  const dlHtml = await fsp.readFile(path.join(__dirname, '..', 'docs', 'downloads.html'), 'utf8');
  assert.ok(guideHtml.includes('Your files,') && dlHtml.includes('Direct Installers'));
});

test('v4.0.0 1 TB Limit Gate: 512 GB upload init auto-chunks at 16 MB and rejects > 1 TB', async (t) => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'bd-1tb-'));
  t.after(async () => fsp.rm(tmp, { recursive: true, force: true }).catch(() => {}));

  const srv = new BeamDropServer({ port: 0, host: '127.0.0.1', saveDir: tmp, requireApproval: false });
  srv.checkDiskSpace = async () => true; // simulate > 1 TB free disk for metadata init test
  await srv.start();
  t.after(async () => srv.stop());

  const base = `http://127.0.0.1:${srv.port}`;
  const pairRes = await fetch(`${base}/api/auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'UnitTest/1.0' },
    body: JSON.stringify({ pin: srv.pin, deviceName: 'StudioPC' })
  });
  const { token } = await pairRes.json();

  const init512 = await fetch(`${base}/api/upload/init`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'User-Agent': 'UnitTest/1.0' },
    body: JSON.stringify({ fileName: 'raw_dailies.mov', totalSize: 512 * 1024 * 1024 * 1024, chunkSize: 8 * 1024 * 1024 })
  });
  assert.equal(init512.status, 200);
  const data512 = await init512.json();
  assert.equal(data512.chunkSize, 16 * 1024 * 1024);

  const over1tb = await fetch(`${base}/api/upload/init`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'User-Agent': 'UnitTest/1.0' },
    body: JSON.stringify({ fileName: 'too_big.bin', totalSize: 1024 * 1024 * 1024 * 1024 + 1 })
  });
  assert.equal(over1tb.status, 400);
  const errData = await over1tb.json();
  assert.match(errData.error, /max 1 TB/);
});

test('v4.2.1 Auto-Updater & Relaunch Gate: validateDownloadedInstaller confinement and installer CLI flags', async () => {
  const { validateDownloadedInstaller } = require('../src/updater');
  const { parseInstallerFlags, waitForPidExit } = require('../src/installer/engine');

  const dlDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'beamdrop-upd-'));
  const outsideDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'beamdrop-out-'));
  try {
    const validExe = path.join(dlDir, 'BeamDrop.Setup.4.1.0.exe');
    const badExt = path.join(dlDir, 'payload.bat');
    const escapedExe = path.join(outsideDir, 'evil.exe');
    await fsp.writeFile(validExe, 'MZ');
    await fsp.writeFile(badExt, 'echo hi');
    await fsp.writeFile(escapedExe, 'MZ');

    assert.equal(validateDownloadedInstaller(validExe, dlDir).ok, true);
    assert.equal(validateDownloadedInstaller(badExt, dlDir).ok, false);
    assert.equal(validateDownloadedInstaller(escapedExe, dlDir).ok, false);
    assert.equal(validateDownloadedInstaller(path.join(dlDir, 'missing.exe'), dlDir).ok, false);

    const f1 = parseInstallerFlags(['--installer-mode', '--auto-update', '--relaunch', '--wait-pid=4242']);
    assert.deepEqual(f1, { autoUpdate: true, relaunch: true, waitPid: 4242 });

    const f2 = parseInstallerFlags(['--installer-mode', '--wait-pid', '9001']);
    assert.deepEqual(f2, { autoUpdate: false, relaunch: false, waitPid: 9001 });

    // Non-existent PID returns true immediately
    assert.equal(await waitForPidExit(99999999, 500), true);
  } finally {
    await fsp.rm(dlDir, { recursive: true, force: true });
    await fsp.rm(outsideDir, { recursive: true, force: true });
  }
});
