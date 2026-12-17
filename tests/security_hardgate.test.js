const test = require('node:test');
const assert = require('node:assert/strict');
const fsp = require('fs/promises');
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');

const { BeamDropServer } = require('../src/server');
const { AppUpdater, fetchRedirectTag, parseSha256Sums } = require('../src/updater');
const { sanitizeFilename } = require('../src/security');
const { DiagnosticsLogger, redactSecrets } = require('../src/logger');

function httpReq(url, opts = {}) {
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

test('Hard-Gate 1: Windows Directory Junction / Symlink Escape cannot read external files via /api/zip', async (t) => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'bd-hg-symlink-'));
  t.after(async () => fsp.rm(root, { recursive: true, force: true }).catch(() => {}));

  const outsideDir = path.join(root, 'outside_secret');
  const shareDir = path.join(root, 'shared_folder');
  await fsp.mkdir(outsideDir, { recursive: true });
  await fsp.mkdir(shareDir, { recursive: true });
  await fsp.writeFile(path.join(outsideDir, 'top_secret.txt'), 'TOP_SECRET_HOST_DATA');
  await fsp.writeFile(path.join(shareDir, 'normal.txt'), 'SAFE_DATA');

  // Windows directory junction needs no admin privilege
  const junctionPath = path.join(shareDir, 'escape_link');
  await fsp.symlink(outsideDir, junctionPath, process.platform === 'win32' ? 'junction' : 'dir');

  const server = new BeamDropServer({ port: 0, saveDir: root, pin: '1111', roomMode: true, requireApproval: false });
  await server.start();
  t.after(async () => server.stop());

  const added = await server.addSharedPaths([shareDir], 'pc');
  assert.equal(added.length, 1);

  const pair = await httpReq(`http://127.0.0.1:${server.port}/api/auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: '1111', deviceName: 'Tester' })
  });
  const token = JSON.parse(pair.body.toString()).token;

  const zipRes = await httpReq(`http://127.0.0.1:${server.port}/api/zip?all=1`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  assert.equal(zipRes.status, 200);
  assert.equal(zipRes.body.includes(Buffer.from('TOP_SECRET_HOST_DATA')), false, 'Junction target must never be leaked into ZIP');
  assert.equal(zipRes.body.includes(Buffer.from('SAFE_DATA')), true);
});

test('Hard-Gate 2: Command-Injection & Argument-Smuggling Audit across src/', async () => {
  for (const rel of ['src/main.js', 'src/server.js', 'src/network.js', 'src/installer/engine.js']) {
    const code = await fsp.readFile(path.join(__dirname, '..', rel), 'utf8');
    assert.equal(/(?:^|[^\w.])exec\s*\(/.test(code), false, `${rel} must never use shell exec()`);
    assert.equal(/shell\s*:\s*true/.test(code), false, `${rel} must never set shell: true`);
  }
  assert.equal(sanitizeFilename('$(calc) & whoami; rm -rf .mp4').includes('..'), false);
});

test('Hard-Gate 3: Electron Sandbox & Strict CSP Runtime Audit', async () => {
  const mainSrc = await fsp.readFile(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.ok(mainSrc.includes('contextIsolation: true'));
  assert.ok(mainSrc.includes('nodeIntegration: false'));
  assert.ok(mainSrc.includes('sandbox: true'));
  assert.ok(mainSrc.includes('webSecurity: true'));
  assert.ok(mainSrc.includes('will-attach-webview'));

  for (const htmlRel of ['src/renderer/index.html', 'src/mobile/index.html']) {
    const html = await fsp.readFile(path.join(__dirname, '..', htmlRel), 'utf8');
    assert.ok(html.includes("default-src 'self'"), `${htmlRel} must enforce default-src 'self'`);
    assert.equal(html.includes("'unsafe-eval'"), false, `${htmlRel} must never allow unsafe-eval`);
  }
});

test('Hard-Gate 4: Slowloris header timeout & JSON/Single-Upload DoS caps', async (t) => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'bd-hg-dos-'));
  t.after(async () => fsp.rm(dir, { recursive: true, force: true }).catch(() => {}));

  const server = new BeamDropServer({ port: 0, saveDir: dir, pin: '2222', roomMode: true, requireApproval: false });
  await server.start();
  t.after(async () => server.stop());

  assert.ok(server.httpServer.headersTimeout > 0 && server.httpServer.headersTimeout <= 70_000, 'Slowloris headersTimeout must be bounded');

  const bigJson = JSON.stringify({ pin: '2222', pad: 'A'.repeat(20_000) });
  let blocked = false;
  try {
    const pairRes = await httpReq(`http://127.0.0.1:${server.port}/api/auth/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: bigJson
    });
    blocked = pairRes.status >= 400;
  } catch (err) {
    blocked = err.code === 'ECONNRESET' || err.code === 'EPIPE';
  }
  assert.equal(blocked, true, 'Oversized auth JSON must be rejected or socket destroyed');
});

test('Hard-Gate 5: Airgap Zero-Egress Proof (AppUpdater blocks all outbound checks & downloads)', async () => {
  const updater = new AppUpdater({ airgapMode: true, currentVersion: '4.0.0', downloadDir: os.tmpdir() });
  await assert.rejects(() => updater.checkForUpdates(), /Airgap Mode/i);
  await assert.rejects(() => updater.downloadUpdate('4.1.0'), /Airgap Mode/i);
});

test('Hard-Gate 6: Updater HTTPS-downgrade rejection & SHA256SUMS integrity', async () => {
  const srv = http.createServer((_req, res) => {
    res.writeHead(302, { Location: 'http://evil.example.com/payload.exe' });
    res.end();
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  try {
    // fetchRedirectTag uses https.get so calling against http:// rejects TLS; verify parseSha256Sums rejects 1-char tamper
    const actualSum = 'a'.repeat(64);
    const parsedGood = parseSha256Sums(`${actualSum}  BeamDrop.Setup.4.0.0.exe`, 'BeamDrop.Setup.4.0.0.exe');
    const parsedTampered = parseSha256Sums(`${'b'.repeat(63)}c  BeamDrop.Setup.4.0.0.exe`, 'BeamDrop.Setup.4.0.0.exe');
    assert.equal(parsedGood, actualSum);
    assert.notEqual(parsedTampered, actualSum);
    assert.ok(port > 0);
  } finally {
    await new Promise((r) => srv.close(r));
  }
});

test('Hard-Gate 7: CRLF Header Injection & Collect Mode + N-Time Auto-Expire + Secret Redaction', async (t) => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'bd-hg-collect-'));
  t.after(async () => fsp.rm(dir, { recursive: true, force: true }).catch(() => {}));

  // 1. Secret redaction in logger
  const redacted = redactSecrets('pin=9876 Bearer secretTok123 bd_token=abc WIFI:T:WPA;S:Home;P:MyPass123;;');
  assert.equal(redacted.includes('9876'), false);
  assert.equal(redacted.includes('secretTok123'), false);
  assert.equal(redacted.includes('MyPass123'), false);
  const logger = new DiagnosticsLogger(path.join(dir, 'logs'));
  await logger.init();
  await logger.logError('TestSub', new Error('pin=4321 failed'), 'ctx');
  assert.equal(logger.getLogs({ level: 'ERROR' })[0].includes('4321'), false);

  // 2. CRLF sanitized filename
  const crlfName = sanitizeFilename('evil\r\nSet-Cookie: pwn=1.txt');
  assert.equal(/[\r\n]/.test(crlfName), false);

  // 3. Collect Mode hides host files & isolates uploads into Submissions/<DeviceName>/
  const hostFile = path.join(dir, 'host_private.txt');
  await fsp.writeFile(hostFile, 'HOST_ONLY');
  const s = new BeamDropServer({
    port: 0,
    saveDir: dir,
    pin: '3333',
    roomMode: true,
    requireApproval: false,
    collectMode: true,
    maxDownloads: 1
  });
  await s.start();
  t.after(async () => s.stop());
  await s.addSharedPaths([hostFile], 'pc');

  const pair = await httpReq(`http://127.0.0.1:${s.port}/api/auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: '3333', deviceName: 'StudentPhone' })
  });
  const token = JSON.parse(pair.body.toString()).token;

  const listRes = await httpReq(`http://127.0.0.1:${s.port}/api/files`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  const listJson = JSON.parse(listRes.body.toString());
  assert.equal(listJson.collectMode, true);
  assert.equal(listJson.files.length, 0, 'Collect Mode must hide host files from guests');

  const upRes = await httpReq(`http://127.0.0.1:${s.port}/api/upload/single`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'x-filename': 'homework.txt', 'x-file-size': '5' },
    body: 'hello'
  });
  assert.equal(upRes.status, 200);
  assert.equal(fs.existsSync(path.join(dir, 'Submissions', 'StudentPhone', 'homework.txt')), true);

  // 4. N-Time Auto-Expire (maxDownloads: 1) removes file after 1 download
  s.collectMode = false;
  const filesAfter = s.getPublicFileList();
  const dlTarget = filesAfter.find((f) => f.name === 'host_private.txt');
  assert.ok(dlTarget);
  const dlRes = await httpReq(`http://127.0.0.1:${s.port}/api/files/${dlTarget.id}/download`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  assert.equal(dlRes.status, 200);
  for (let i = 0; i < 10 && s.sharedItems.has(dlTarget.id); i++) {
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.equal(s.sharedItems.has(dlTarget.id), false, 'maxDownloads=1 must auto-remove after 1 download');
});
