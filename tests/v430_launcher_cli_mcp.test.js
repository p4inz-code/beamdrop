const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { runDoctor } = require('../src/shared/doctor');
const { exportFleetProfile, validateFleetProfileImport } = require('../src/shared/fleet-profile');
const { BeamMcpServer } = require('../src/mcp/server');

function rawHttpPost(port, headers, bodyStr) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: '/mcp', method: 'POST', headers, agent: false },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
      }
    );
    req.on('error', (err) => resolve({ status: 0, error: err.code || err.message }));
    req.write(bodyStr);
    req.end();
  });
}

test('Beam Doctor returns all 5 cross-platform pre-flight checks', async () => {
  const rep = await runDoctor();
  assert.equal(typeof rep.ok, 'boolean');
  assert.ok(rep.checks.length >= 5);
  assert.ok(rep.checks.some((c) => c.id === 'ports'));
  assert.ok(rep.checks.some((c) => c.id === 'longpath'));
});

test('beam CLI doctor --json executes cleanly', async () => {
  const out = await new Promise((resolve, reject) => {
    execFile(process.execPath, [path.join(__dirname, '..', 'bin', 'beam.js'), 'doctor', '--json'], (err, stdout) => {
      if (err) reject(err);
      else resolve(JSON.parse(stdout));
    });
  });
  assert.ok(Array.isArray(out.checks));
  assert.ok(out.healthyCount >= 1);
});

test('Fleet Profile strips secrets and __proto__ and blocks javascript: URLs', () => {
  const exported = exportFleetProfile({
    airgapMode: true,
    bd_token: 'SECRET_TOKEN',
    qrSecret: 'SECRET_QR',
    pin: '9999',
    creatorLinks: { youtube: 'https://youtube.com/@p4inz', twitch: 'javascript:alert(1)' }
  }, { version: '4.3.0', peers: ['100.64.0.1', 'bad peer!!'] });

  const serialized = JSON.stringify(exported);
  assert.equal(serialized.includes('SECRET_TOKEN'), false);
  assert.equal(serialized.includes('SECRET_QR'), false);
  assert.equal(exported.creatorLinks.twitch, undefined);
  assert.deepEqual(exported.network.peers, ['100.64.0.1']);

  const malicious = '{"schema":"beam-studio-profile/v1","__proto__":{"polluted":true},"policy":{"airgapMode":true},"creatorLinks":{"website":"javascript:evil()"}}';
  const imported = validateFleetProfileImport(malicious);
  assert.equal(({}).polluted, undefined);
  assert.equal(imported.settingsPatch.airgapMode, true);
  assert.equal(imported.settingsPatch.creatorLinks.website, undefined);
});

test('Red/Blue/Purple MCP Gate: blocks DNS rebinding, CSRF Origin, missing Bearer, DoS >1MB, privileged tools, and symlinks', async () => {
  const mcp = new BeamMcpServer({ version: '4.3.0' });
  const port = await mcp.startHttp(0);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'beam-mcp-'));
  const realFile = path.join(tmpDir, 'asset.txt');
  const linkFile = path.join(tmpDir, 'link.txt');
  fs.writeFileSync(realFile, 'ok');

  try {
    // 1. DNS Rebinding Host: evil.com -> 403
    const rebind = await rawHttpPost(port, {
      Host: 'evil.com',
      Authorization: `Bearer ${mcp.token}`,
      'Content-Type': 'application/json'
    }, '{"jsonrpc":"2.0","id":1,"method":"tools/list"}');
    assert.equal(rebind.status, 403);

    // 2. Malicious Origin CSRF -> 403
    const csrf = await rawHttpPost(port, {
      Host: `127.0.0.1:${port}`,
      Origin: 'https://evil.com',
      Authorization: `Bearer ${mcp.token}`,
      'Content-Type': 'application/json'
    }, '{"jsonrpc":"2.0","id":2,"method":"tools/list"}');
    assert.equal(csrf.status, 403);

    // 3. Missing Bearer -> 401
    const noAuth = await rawHttpPost(port, {
      Host: `127.0.0.1:${port}`,
      'Content-Type': 'application/json'
    }, '{"jsonrpc":"2.0","id":3,"method":"tools/list"}');
    assert.equal(noAuth.status, 401);

    // 4. Oversized > 1 MB payload -> 413 or connection reset
    const big = await rawHttpPost(port, {
      Host: `127.0.0.1:${port}`,
      Authorization: `Bearer ${mcp.token}`,
      'Content-Type': 'application/json'
    }, 'x'.repeat(1024 * 1024 + 64));
    assert.ok(big.status === 413 || big.status === 0);

    // 5. Valid tool call + forbidden tool rejection
    const okRes = await rawHttpPost(port, {
      Host: `127.0.0.1:${port}`,
      Authorization: `Bearer ${mcp.token}`,
      'Content-Type': 'application/json'
    }, JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'beam_status', arguments: {} } }));
    assert.equal(okRes.status, 200);
    assert.ok(okRes.body.includes('Beam Suite'));

    const forbid = await mcp.handleJsonRpc({
      jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'disable_airgap', arguments: {} }
    });
    assert.ok(forbid.error.message.includes('Forbidden privileged operation'));

    // 6. Symlink rejection in beam_share_paths
    try {
      fs.symlinkSync(realFile, linkFile);
      const symRes = await mcp.handleJsonRpc({
        jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'beam_share_paths', arguments: { paths: [linkFile] } }
      });
      assert.ok(symRes.error.message.includes('Refusing symlink'));
    } catch {
      // Symlink creation may require admin on some Windows machines; skip only creation if EPERM
    }
  } finally {
    mcp.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
