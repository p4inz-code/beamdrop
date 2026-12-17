const test = require('node:test');
const assert = require('node:assert/strict');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { MeshDiscovery, isValidPeerHost, probeHealth } = require('../src/shared/mesh');
const { BeamStreamServer } = require('../apps/beamstream/server');
const { BeamDropServer } = require('../src/server');

test('MeshDiscovery: validates peer hosts, blocks injection, persists manual VPN peers, and probes live BeamStream', async () => {
  assert.equal(isValidPeerHost('100.84.12.9'), true);
  assert.equal(isValidPeerHost('studio-mac.local'), true);
  assert.equal(isValidPeerHost('127.0.0.1; rm -rf /'), false);
  assert.equal(isValidPeerHost('http://evil.com/x'), false);

  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'beam-mesh-'));
  const peersFile = path.join(tmpDir, 'peers.json');
  const srv = new BeamStreamServer({ port: 0, pin: '5555' });
  const port = await srv.start();
  try {
    const mesh = new MeshDiscovery({ app: 'beamdrop', port: 5050, peersFile });
    const bad = await mesh.addManualPeer('127.0.0.1 && calc.exe');
    assert.equal(bad.ok, false);

    const good = await mesh.addManualPeer('127.0.0.1', 'Local Stream Node');
    assert.equal(good.ok, true);

    const health = await probeHealth('127.0.0.1', port);
    assert.equal(health.app, 'beamstream');

    const peers = await mesh.getPeers({ probe: false });
    assert.equal(peers.length, 1);
    assert.equal(peers[0].host, '127.0.0.1');
    mesh.stop();
  } finally {
    await srv.stop();
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
});

test('MeshDiscovery: Airgap mode prevents starting UDP beacon', () => {
  const mesh = new MeshDiscovery({ app: 'beamstream', port: 5070, airgapMode: true });
  mesh.startBeacon();
  assert.equal(mesh.socket, null);
  mesh.stop();
});

test('BeamDropServer: Room Mode supports 128 simultaneous sessions', async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'beam-128-'));
  const srv = new BeamDropServer({ port: 0, saveDir: tmpDir, roomMode: true, requireApproval: false });
  await srv.start();
  try {
    const wb = await srv.getWellbeingReport();
    assert.equal(wb.server.maxSessions, 128);
  } finally {
    await srv.stop();
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
});
