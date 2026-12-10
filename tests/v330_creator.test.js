const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const http = require('http');
const path = require('path');
const fsp = require('fs/promises');

const { BeamDropServer } = require('../src/server');
const { sanitizeSlug, sanitizeCreatorLinks } = require('../src/settings');

function httpGet(url) {
  return new Promise((resolve, reject) => {
    http.get(url, { agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    }).on('error', reject);
  });
}

test('Red-Team v3.3.0: Slug traversal/reserved blocking & HTTPS-only creator links', () => {
  assert.equal(sanitizeSlug('live-stream_1'), 'live-stream_1');
  assert.equal(sanitizeSlug('../etc/passwd'), 'etcpasswd');
  assert.equal(sanitizeSlug('api'), '');
  assert.equal(sanitizeSlug('dock'), '');
  assert.equal(sanitizeSlug('ws'), '');

  const links = sanitizeCreatorLinks([
    { label: 'YouTube', url: 'https://youtube.com/@p4inz' },
    { label: 'EvilXSS', url: 'javascript:alert(1)' },
    { label: 'Insecure', url: 'http://example.com' },
    { label: 'DataURI', url: 'data:text/html,<script>' },
    { label: 'GitHub', url: 'https://github.com/p4inz-code' },
    { label: 'Twitch', url: 'https://twitch.tv/test' },
    { label: 'Site', url: 'https://atharvapatil.tech' },
    { label: 'Extra5', url: 'https://example.org' }
  ]);
  assert.equal(links.length, 4, 'Must cap at 4 valid https:// links');
  assert.deepEqual(links.map((l) => l.label), ['YouTube', 'GitHub', 'Twitch', 'Site']);
});

test('Practical v3.3.0: Custom slug serves mobile UI & OBS Dock enforces localhost-only + zero IP/PIN leak', async (t) => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'bd-v330-'));
  t.after(async () => fsp.rm(dir, { recursive: true, force: true }).catch(() => {}));

  const server = new BeamDropServer({
    port: 0,
    saveDir: dir,
    pin: '8492',
    roomMode: true,
    requireApproval: false,
    customSlug: 'live',
    creatorLinks: [{ label: 'GitHub', url: 'https://github.com/p4inz-code' }],
    captureProtected: true
  });
  await server.start();
  t.after(async () => server.stop());

  // 1. Custom slug serves mobile HTML
  const slugRes = await httpGet(`http://127.0.0.1:${server.port}/live?instant=1`);
  assert.equal(slugRes.status, 200);
  assert.ok(slugRes.body.includes('BeamDrop'));

  // 2. OBS Dock on loopback returns clean HTML + JSON with ZERO PIN/IP leak
  const dockHtml = await httpGet(`http://127.0.0.1:${server.port}/dock`);
  assert.equal(dockHtml.status, 200);
  assert.ok(dockHtml.body.includes('BeamDrop OBS Dock'));
  assert.equal(dockHtml.body.includes('8492'), false, 'Dock HTML must never leak PIN');

  const dockApi = await httpGet(`http://127.0.0.1:${server.port}/api/dock`);
  assert.equal(dockApi.status, 200);
  const dockJson = JSON.parse(dockApi.body);
  assert.equal(dockJson.captureProtected, true);
  assert.equal(dockApi.body.includes('8492'), false, 'Dock API must never leak PIN');

  // 3. isLoopbackIp rejects LAN IPs
  assert.equal(server.isLoopbackIp('127.0.0.1'), true);
  assert.equal(server.isLoopbackIp('::1'), true);
  assert.equal(server.isLoopbackIp('::ffff:127.0.0.1'), true);
  assert.equal(server.isLoopbackIp('192.168.1.42'), false);
  assert.equal(server.isLoopbackIp('10.0.0.5'), false);
});
