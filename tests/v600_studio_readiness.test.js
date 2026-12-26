const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const { StudioStore } = require('../src/shared/studio-store');
const { StudioAuditLog, createStudioIdentity, assertRolePermission } = require('../src/shared/audit-log');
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

test('StudioAuditLog enforces RBAC, Ed25519 signatures, detects 1-byte tampering, and exports signed checkpoint', () => {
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
      action: 'transfer:write',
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

    const cp = audit.exportSignedCheckpoint(admin);
    assert.equal(cp.valid, true);
    assert.equal(cp.count, 2);
    assert.ok(cp.signature);

    const raw = fs.readFileSync(logPath, 'utf8');
    fs.writeFileSync(logPath, raw.replace('Content/Map.umap', 'Content/Map.umas'), 'utf8');
    const badRes = audit.verifyChain();
    assert.equal(badRes.valid, false);
    assert.equal(badRes.brokenAt, 2);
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

test('beam CLI supports audit verify and headless BeamDrop dry-run without Electron', () => {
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

    const serveOut = execFileSync(process.execPath, [binPath, 'serve', '--headless', '--dry-run'], { encoding: 'utf8' });
    const parsedServe = JSON.parse(serveOut);
    assert.equal(parsedServe.ok, true);
    assert.equal(parsedServe.headless, true);
    assert.equal(parsedServe.started[0].module, 'beamdrop');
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

    const streamRes = await fetch(`http://127.0.0.1:${port}/api/files/${item.id}/stream?token=${encodeURIComponent(srv.localPreviewToken)}`, {
      headers: { Connection: 'close' }
    });
    assert.equal(streamRes.status, 200);
    await streamRes.arrayBuffer();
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

test('BeamStream uses clean 3-dock OBS layout, live source preview, background replay buffer, and zero removed-app leftovers', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'apps', 'beamstream', 'renderer', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'apps', 'beamstream', 'renderer', 'style.css'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '..', 'apps', 'beamstream', 'renderer', 'app.js'), 'utf8');
  assert.ok(html.includes('obs-three-docks'));
  assert.equal(html.includes('obs-five-docks'), false);
  assert.ok(css.includes('.obs-three-docks'));
  assert.ok(js.includes('function previewCaptureSource'));
  assert.ok(js.includes('function startBackgroundReplayBuffer'));

  for (const removed of ['apps/beamlock', 'apps/beamdailies', 'apps/beamkvm', 'apps/beamgate']) {
    assert.equal(fs.existsSync(path.join(__dirname, '..', removed)), false, `${removed} should be removed`);
  }
  for (const rel of [
    'deploy/pkg/winget/p4inz-code.BeamDrop.yaml',
    'deploy/pkg/scoop/beamdrop.json',
    'deploy/pkg/homebrew/beamdrop.rb'
  ]) {
    const content = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
    assert.match(content, /[a-f0-9]{64}/, `${rel} must contain 64-char SHA-256`);
  }
});
