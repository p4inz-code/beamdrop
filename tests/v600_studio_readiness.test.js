const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const { StudioStore, sanitizePlainObject } = require('../src/shared/studio-store');
const { StudioAuditLog, createStudioIdentity, assertRolePermission } = require('../src/shared/audit-log');
const { BeamGateEngine } = require('../apps/beamgate/engine');
const { BeamKvmEngine } = require('../apps/beamkvm/engine');
const { BeamDailiesEngine } = require('../apps/beamdailies/engine');
const { computeChunkManifest, toExtendedPath } = require('../src/shared/native-core');

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('StudioStore persists JSON, recovers from .bak, and strips prototype keys', () => {
  const dir = makeTmpDir('beam-store-');
  try {
    const store = new StudioStore({ appId: 'testapp', baseDir: dir, mode: 'json' });
    const poisoned = JSON.parse('{"ok":true,"__proto__":{"polluted":true},"nested":{"constructor":{"bad":1}}}');
    store.saveSync(poisoned);
    const loaded = store.load({});
    assert.equal(loaded.ok, true);
    assert.equal(({}).polluted, undefined);
    assert.equal(Object.prototype.hasOwnProperty.call(loaded, '__proto__'), false);

    // Save second valid version, then corrupt primary JSON -> must recover from .bak
    store.saveSync({ step: 2 });
    fs.writeFileSync(store.jsonPath, '{corrupt json', 'utf8');
    const recovered = store.load({});
    assert.equal(recovered.ok, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('StudioStore supports sqlite/auto mode without throwing', () => {
  const dir = makeTmpDir('beam-sqlite-');
  try {
    const store = new StudioStore({ appId: 'sqlapp', baseDir: dir, mode: 'auto' });
    store.saveSync({ count: 42 });
    const loaded = store.load({});
    assert.equal(loaded.count, 42);
    store.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('StudioAuditLog enforces RBAC, Ed25519 signatures, and detects 1-byte tampering', () => {
  const dir = makeTmpDir('beam-audit-');
  try {
    const logPath = path.join(dir, 'audit.jsonl');
    const audit = new StudioAuditLog({ logPath });
    const admin = createStudioIdentity({ name: 'atharva', role: 'Admin' });
    const artist = createStudioIdentity({ name: 'maya', role: 'Artist' });

    assert.throws(() => assertRolePermission('Guest', 'policy:update'), /Permission denied/);
    assert.throws(() => assertRolePermission('Artist', 'airgap:disable'), /Permission denied/);
    assert.throws(() => assertRolePermission('Artist', 'lock:force-unlock'), /Permission denied/);

    audit.append({
      actor: admin.name,
      role: 'Admin',
      action: 'policy:update',
      target: 'airgap',
      privateKeyPem: admin.privateKeyPem,
      fingerprint: admin.fingerprint
    });
    audit.append({
      actor: artist.name,
      role: 'Artist',
      action: 'lock:acquire',
      target: 'Content/Map.umap',
      privateKeyPem: artist.privateKeyPem,
      fingerprint: artist.fingerprint
    });

    const okRes = audit.verifyChain({
      publicKeysByFingerprint: {
        [admin.fingerprint]: admin.publicKeyPem,
        [artist.fingerprint]: artist.publicKeyPem
      }
    });
    assert.equal(okRes.valid, true);
    assert.equal(okRes.count, 2);

    // Tamper 1 character in audit.jsonl
    const raw = fs.readFileSync(logPath, 'utf8');
    fs.writeFileSync(logPath, raw.replace('Content/Map.umap', 'Content/Map.umas'), 'utf8');
    const badRes = audit.verifyChain();
    assert.equal(badRes.valid, false);
    assert.equal(badRes.brokenAt, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('BeamGateEngine persists NAS targets/policies and exports signed NDA Airgap report', async () => {
  const dir = makeTmpDir('beam-gate-');
  try {
    const audit = new StudioAuditLog({ logPath: path.join(dir, 'audit.jsonl') });
    const admin = createStudioIdentity({ name: 'lead', role: 'Admin' });
    const gate1 = new BeamGateEngine({ stateDir: dir, auditLog: audit });
    gate1.updatePolicy({ airgapMode: true, readOnlyRoom: true }, { actor: 'lead', role: 'Admin', identity: admin });

    assert.throws(
      () => gate1.updatePolicy({ airgapMode: false }, { actor: 'guest', role: 'Guest' }),
      /Permission denied/
    );

    const gate2 = new BeamGateEngine({ stateDir: dir });
    assert.equal(gate2.policy.airgapMode, true);
    assert.equal(gate2.policy.readOnlyRoom, true);

    const cleanReport = gate2.exportComplianceReport({
      outboundAttempts: ['127.0.0.1', '192.168.1.50', '100.64.0.9'],
      identity: admin
    });
    assert.equal(cleanReport.compliant, true);
    assert.ok(cleanReport.signature);

    const leakyReport = gate2.exportComplianceReport({
      outboundAttempts: ['192.168.1.50', '8.8.8.8']
    });
    assert.equal(leakyReport.compliant, false);
    assert.deepEqual(leakyReport.nonLanViolations, ['8.8.8.8']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('BeamKvmEngine persists peers, pairs Ed25519 keys, and enforces edge-crossing + dead-man', () => {
  const dir = makeTmpDir('beam-kvm-');
  try {
    const kvm1 = new BeamKvmEngine({ stateDir: dir });
    const peer = kvm1.addPeer({ name: 'mac-studio', host: '192.168.1.44', edge: 'right' });
    const id = createStudioIdentity({ name: 'mac-studio', role: 'Artist' });
    kvm1.pairPeer(peer.id, id.publicKeyPem);
    kvm1.setHidPolicy({ allowRemoteHid: true, edgeDwellPx: 10, deadManMs: 100 });

    const kvm2 = new BeamKvmEngine({ stateDir: dir });
    assert.equal(kvm2.peers.length, 1);
    assert.equal(kvm2.peers[0].fingerprint, id.fingerprint);
    assert.equal(kvm2.hidPolicy.allowRemoteHid, true);

    const cross = kvm2.evaluateEdgeCrossing({ x: 1918, y: 500, screenW: 1920, screenH: 1080 });
    assert.equal(cross.crossed, true);
    assert.equal(cross.edge, 'right');

    const blocked = kvm2.processHidPacket({ combo: 'Ctrl+Alt+Del' });
    assert.equal(blocked.accepted, false);

    const down = kvm2.processHidPacket({ type: 'key', code: 'ShiftLeft', down: true });
    assert.equal(down.accepted, true);
    const released = kvm2.enforceDeadMan(Date.now() + 500);
    assert.deepEqual(released, ['ShiftLeft']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('BeamDailiesEngine persists jobs and review clips across restarts', () => {
  const dir = makeTmpDir('beam-dailies-');
  try {
    const sampleFile = path.join(dir, 'shot01.mp4');
    fs.writeFileSync(sampleFile, Buffer.alloc(1024, 7));

    const d1 = new BeamDailiesEngine({ outputDir: path.join(dir, 'out'), stateDir: dir });
    d1.addJob({ sourcePath: sampleFile, preset: '1080p' });
    d1.addReviewClip({ filePath: sampleFile, title: 'Shot 01' });

    const d2 = new BeamDailiesEngine({ outputDir: path.join(dir, 'out'), stateDir: dir });
    assert.equal(d2.jobs.length, 1);
    assert.equal(d2.clips.length, 1);
    assert.equal(d2.clips[0].title, 'Shot 01');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('computeChunkManifest produces deterministic chunk hashes and respects extended paths', async () => {
  const dir = makeTmpDir('beam-chunk-');
  try {
    const fp = path.join(dir, 'payload.bin');
    fs.writeFileSync(fp, Buffer.alloc(150 * 1024, 0xab));
    const manifest = await computeChunkManifest(fp, 64 * 1024);
    assert.equal(manifest.size, 150 * 1024);
    assert.equal(manifest.chunks.length, 3);
    assert.equal(manifest.chunks[0].size, 64 * 1024);
    assert.equal(manifest.chunks[2].size, 22 * 1024);
    assert.equal(typeof toExtendedPath(fp), 'string');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('beam CLI supports audit verify and headless dry-run without Electron', () => {
  const dir = makeTmpDir('beam-cli-');
  try {
    const logPath = path.join(dir, 'audit.jsonl');
    const audit = new StudioAuditLog({ logPath });
    audit.append({ actor: 'ci', role: 'Admin', action: 'policy:update', target: 'test' });

    const binPath = path.join(__dirname, '..', 'bin', 'beam.js');
    const auditOut = execFileSync(process.execPath, [binPath, 'audit', 'verify', '--log', logPath, '--json'], { encoding: 'utf8' });
    const parsedAudit = JSON.parse(auditOut);
    assert.equal(parsedAudit.valid, true);
    assert.equal(parsedAudit.count, 1);

    const serveOut = execFileSync(process.execPath, [binPath, 'serve', '--headless', '--modules=lock,dailies', '--dry-run'], { encoding: 'utf8' });
    const parsedServe = JSON.parse(serveOut);
    assert.equal(parsedServe.ok, true);
    assert.equal(parsedServe.headless, true);
    assert.equal(parsedServe.started.length, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('BeamGateEngine.verifyComplianceReport detects tampering and validates Ed25519 signatures', () => {
  const gate = new BeamGateEngine({});
  const admin = createStudioIdentity({ name: 'secops', role: 'Admin' });
  gate.updatePolicy({ airgapMode: true }, { actor: 'secops', role: 'Admin', identity: admin });
  const report = gate.exportComplianceReport({ outboundAttempts: ['192.168.1.10'], identity: admin });

  const ok = gate.verifyComplianceReport(report, admin.publicKeyPem);
  assert.equal(ok.valid, true);
  assert.equal(ok.compliant, true);

  const tampered = { ...report, compliant: false };
  const badDigest = gate.verifyComplianceReport(tampered, admin.publicKeyPem);
  assert.equal(badDigest.valid, false);

  const other = createStudioIdentity({ name: 'rogue', role: 'Admin' });
  const badSig = gate.verifyComplianceReport(report, other.publicKeyPem);
  assert.equal(badSig.valid, false);
});

test('BeamKvmEngine.verifySignedHidPacket blocks unsigned, tampered, and replayed HID frames', () => {
  const crypto = require('crypto');
  const kvm = new BeamKvmEngine({});
  const peer = kvm.addPeer({ name: 'render-01', host: '192.168.1.90', edge: 'left' });
  const peerIdKey = createStudioIdentity({ name: 'render-01', role: 'Artist' });
  kvm.pairPeer(peer.id, peerIdKey.publicKeyPem);
  kvm.setHidPolicy({ allowRemoteHid: true });

  const pkt1 = { seq: 1, type: 'key', code: 'KeyA', down: true };
  const sig1 = crypto.sign(null, Buffer.from(JSON.stringify(pkt1), 'utf8'), peerIdKey.privateKeyPem).toString('base64');

  assert.equal(kvm.verifySignedHidPacket({ peerId: peer.id, packet: pkt1, signature: sig1 }).accepted, true);
  assert.equal(kvm.verifySignedHidPacket({ peerId: peer.id, packet: pkt1, signature: sig1 }).accepted, false);

  const pkt2 = { seq: 2, type: 'key', code: 'KeyB', down: true };
  assert.equal(kvm.verifySignedHidPacket({ peerId: peer.id, packet: pkt2, signature: sig1 }).accepted, false);

  const released = kvm.disconnectPeer(peer.id);
  assert.deepEqual(released, ['KeyA']);
});

test('StudioAuditLog.exportSignedCheckpoint produces verifiable head hash', () => {
  const dir = makeTmpDir('beam-chk-');
  try {
    const audit = new StudioAuditLog({ logPath: path.join(dir, 'audit.jsonl') });
    const admin = createStudioIdentity({ name: 'lead', role: 'Admin' });
    audit.append({ actor: 'lead', role: 'Admin', action: 'policy:update', target: 'init' });
    const cp = audit.exportSignedCheckpoint(admin);
    assert.equal(cp.valid, true);
    assert.equal(cp.count, 1);
    assert.ok(cp.signature);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Mobile UI includes Select All and dual download options (All in 1 .ZIP and One by One)', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'mobile', 'index.html'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '..', 'src', 'mobile', 'mobile.js'), 'utf8');
  assert.ok(html.includes('id="btn-top-select-all"'));
  assert.ok(html.includes('id="btn-download-each"'));
  assert.ok(html.includes('id="btn-download-zip"'));
  assert.ok(js.includes('function selectAllFiltered'));
  assert.ok(js.includes('async function downloadSelectedOneByOne'));
});

test('PC media preview allows localPreviewToken /remux on loopback, sets CORS headers, and includes transcode fallback', async () => {
  const { BeamDropServer } = require('../src/server');
  const dir = makeTmpDir('beam-preview-');
  const mp4 = path.join(dir, 'clip.mp4');
  fs.writeFileSync(mp4, Buffer.from('00000018667479706d703432', 'hex'));
  const srv = new BeamDropServer({ port: 0, saveDir: dir });
  try {
    const startInfo = await srv.start();
    const [item] = await srv.addSharedPaths([mp4]);
    const port = startInfo?.port || srv.port;

    const streamRes = await fetch(`http://127.0.0.1:${port}/api/files/${item.id}/stream?token=${encodeURIComponent(srv.localPreviewToken)}`);
    assert.equal(streamRes.status, 200);
    assert.equal(streamRes.headers.get('access-control-allow-origin'), '*');
    assert.equal(streamRes.headers.get('cross-origin-resource-policy'), 'cross-origin');

    const fakeRemuxReq = {
      method: 'GET',
      url: `/api/files/${item.id}/remux?transcode=1&token=${encodeURIComponent(srv.localPreviewToken)}`,
      headers: { host: `127.0.0.1:${port}` },
      socket: { remoteAddress: '127.0.0.1' }
    };
    assert.ok(srv.authenticateRequest(fakeRemuxReq));

    const remoteAttempt = { ...fakeRemuxReq, socket: { remoteAddress: '192.168.1.99' } };
    assert.equal(srv.authenticateRequest(remoteAttempt), null);

    const mainJs = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
    const appJs = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');
    assert.ok(mainJs.includes("app.on('certificate-error'"));
    assert.ok(mainJs.includes("ipcMain.handle('app:open-file'"));
    assert.ok(appJs.includes('remux?transcode=1'));
    assert.ok(appJs.includes('videoEl.load()'));
  } finally {
    await srv.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Native HID bridge validates keycodes, blocks privilege combos, and supports dryRun', async () => {
  const { buildOsHidCommand, injectHidEvent } = require('../native/beam-hid/hid-bridge');
  assert.throws(() => buildOsHidCommand({ combo: 'Ctrl+Alt+Del' }, 'win32'), /Blocked OS privilege/);
  assert.throws(() => buildOsHidCommand({ type: 'key', code: 'a; rm -rf /' }, 'linux'), /Invalid HID key code/);

  const winMove = buildOsHidCommand({ type: 'move', x: 99999, y: -5 }, 'win32');
  assert.equal(winMove.bin, 'powershell.exe');
  assert.ok(winMove.args.join(' ').includes('65535,0'));

  const res = await injectHidEvent({ type: 'key', code: 'KeyA', down: true }, { dryRun: true, platform: 'linux' });
  assert.equal(res.ok, true);
  assert.equal(res.dryRun, true);
});

test('Shared P4inz Suite Picker modal is wired in BeamLock, BeamDailies, and BeamKVM renderers', () => {
  const uiKitJs = fs.readFileSync(path.join(__dirname, '..', 'src', 'shared', 'ui-kit', 'ui-kit.js'), 'utf8');
  assert.ok(uiKitJs.includes('function openSuitePicker'));
  for (const appName of ['beamlock', 'beamdailies', 'beamkvm']) {
    const appJs = fs.readFileSync(path.join(__dirname, '..', 'apps', appName, 'renderer', 'app.js'), 'utf8');
    assert.ok(appJs.includes('openSuitePicker('), `${appName} should use P4UiKit.openSuitePicker`);
  }
});

test('BeamDailies Director Deck, BeamStream Tally Deck, and deploy/pkg real SHA256 hashes are valid', () => {
  const dailiesSrv = fs.readFileSync(path.join(__dirname, '..', 'apps', 'beamdailies', 'server.js'), 'utf8');
  assert.ok(dailiesSrv.includes('BeamDailies Director Deck'));
  assert.ok(dailiesSrv.includes('/api/annotations'));

  const streamViewerHtml = fs.readFileSync(path.join(__dirname, '..', 'apps', 'beamstream', 'viewer', 'index.html'), 'utf8');
  assert.ok(streamViewerHtml.includes('tally-program'));
  assert.ok(streamViewerHtml.includes('tally-standby'));

  for (const rel of [
    'deploy/pkg/winget/p4inz-code.BeamDrop.yaml',
    'deploy/pkg/scoop/beamdrop.json',
    'deploy/pkg/homebrew/beamdrop.rb'
  ]) {
    const content = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
    assert.equal(content.includes('REPLACE_POST_FINAL_RELEASE_SHA256'), false, `${rel} still has placeholder hash`);
    assert.match(content, /[a-f0-9]{64}/, `${rel} must contain 64-char SHA-256`);
  }
});

test('All 4 extra suite apps use BeamDrop-grade suite-shell rail, Dark/Light themes, and SVG titlebar controls', () => {
  for (const appName of ['beamlock', 'beamdailies', 'beamkvm', 'beamgate']) {
    const html = fs.readFileSync(path.join(__dirname, '..', 'apps', appName, 'renderer', 'index.html'), 'utf8');
    assert.ok(html.includes('suite-shell.css'), `${appName} missing suite-shell.css`);
    assert.ok(html.includes('suite-shell.js'), `${appName} missing suite-shell.js`);
    assert.ok(html.includes('class="nav-rail"'), `${appName} missing 220px left nav-rail`);
    assert.ok(html.includes('id="btn-shell-theme"'), `${appName} missing Dark/Light theme toggle`);
    assert.equal(html.includes('>x</button>'), false, `${appName} must use SVG close icon instead of text x`);
  }
});
