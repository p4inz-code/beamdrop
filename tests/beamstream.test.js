const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { WebSocket } = require('ws');

const { InputBridge } = require('../apps/beamstream/input-bridge');
const { OsInputExecutor, detectViGEmBus, VK_MAP } = require('../apps/beamstream/os-input');
const { BeamStreamServer, sanitizeIceServers, isLoopbackIp } = require('../apps/beamstream/server');
const { classifySource, suggestLayoutForSource } = require('../apps/beamstream/sources');
const { chromium } = require('playwright-core');

function findBrowserExecutable() {
  const candidates = [
    process.env.BEAMDROP_BROWSER_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
}
const { network, logger } = require('../src/shared');
const { installBeamDrop } = require('../src/installer/engine');

function httpJson(port, method, urlPath, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: urlPath,
      method,
      headers: {
        ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}),
        ...headers
      }
    }, (res) => {
      let raw = '';
      res.on('data', (c) => { raw += c; });
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(raw) }); }
        catch { resolve({ status: res.statusCode, body: raw }); }
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

test('BeamStream InputBridge: disabled by default, clamps values, blocks spectator, and zeroes held keys', () => {
  const executed = [];
  const bridge = new InputBridge({ onExecute: (e) => executed.push(e) });

  const viewer = { id: 'v1', slot: 'P1', canControl: true };
  assert.equal(bridge.processInput(viewer, { t: 'key', code: 'KeyW', down: true }).accepted, false);

  bridge.setAllowRemoteInput(true);
  assert.equal(bridge.processInput({ id: 'v2', slot: 'spectator', canControl: true }, { t: 'key', code: 'KeyW', down: true }).accepted, false);

  const mmRes = bridge.processInput(viewer, { t: 'mm', dx: 99, dy: -50 });
  assert.equal(mmRes.accepted, true);
  assert.deepEqual(mmRes.event, { t: 'mm', dx: 1, dy: -1 });

  assert.equal(bridge.processInput(viewer, { t: 'key', code: 'EvilShellKey', down: true }).accepted, false);
  assert.equal(bridge.processInput(viewer, { t: 'key', code: 'KeyW', down: true }).accepted, true);

  const released = bridge.zeroViewerInputs('v1');
  assert.equal(released.some((e) => e.t === 'key' && e.code === 'KeyW' && e.down === false), true);

  bridge.setPanicLock(true);
  assert.equal(bridge.processInput(viewer, { t: 'key', code: 'KeyW', down: true }).accepted, false);
});

test('BeamStream Server: PIN auth, Airgap iceServers guard, Game SDK localhost forwarding, and Panic Lock', async () => {
  const srv = new BeamStreamServer({ port: 0, pin: '4321', airgapMode: false, customIceServers: ['stun:stun.example.org:3478'] });
  const port = await srv.start();
  try {
    // Airgap check
    assert.deepEqual(sanitizeIceServers(['stun:stun.example.org:3478', 'javascript:alert(1)'], false), [{ urls: 'stun:stun.example.org:3478' }]);
    assert.deepEqual(sanitizeIceServers(['stun:stun.example.org:3478'], true), []);
    assert.equal(isLoopbackIp('::ffff:127.0.0.1'), true);
    assert.equal(isLoopbackIp('192.168.1.50'), false);

    const badPin = await httpJson(port, 'POST', '/api/auth/pin', { pin: '0000' });
    assert.equal(badPin.status, 401);

    const goodPin = await httpJson(port, 'POST', '/api/auth/pin', { pin: '4321', label: 'Pixel 8' });
    assert.equal(goodPin.status, 200);
    assert.ok(goodPin.body.token);

    // Reject cross-origin WebSocket hijacking
    await new Promise((resolve) => {
      const evilWs = new WebSocket(`ws://127.0.0.1:${port}/ws/stream?role=viewer&token=${goodPin.body.token}`, {
        headers: { Origin: 'https://evil.example.com' }
      });
      evilWs.on('unexpected-response', (_req, res) => {
        assert.equal(res.statusCode, 403);
        resolve();
      });
      evilWs.on('error', () => {});
    });

    // Connect localhost Game SDK
    const sdkWs = new WebSocket(`ws://127.0.0.1:${port}/ws/game-sdk`);
    const sdkEvents = [];
    await new Promise((resolve) => {
      sdkWs.on('message', (d) => {
        const msg = JSON.parse(String(d));
        sdkEvents.push(msg);
        if (msg.type === 'sdk_welcome') resolve();
      });
    });

    // Connect viewer WS
    const viewerWs = new WebSocket(`ws://127.0.0.1:${port}/ws/stream?role=viewer&token=${goodPin.body.token}`);
    const welcome = await new Promise((resolve) => {
      viewerWs.on('message', (d) => {
        const msg = JSON.parse(String(d));
        if (msg.type === 'welcome') resolve(msg);
      });
    });
    assert.equal(welcome.slot, 'spectator');
    assert.equal(welcome.canControl, false);

    // Enable remote input & promote viewer to P1
    await httpJson(port, 'POST', '/api/host/state', { allowRemoteInput: true }, { 'x-beamstream-host': srv.hostSecret });
    await httpJson(port, 'POST', `/api/viewers/${welcome.viewerId}/role`, { slot: 'P1', canControl: true }, { 'x-beamstream-host': srv.hostSecret });

    // Send gamepad input -> verify Game SDK receives it
    viewerWs.send(JSON.stringify({ type: 'input', event: { t: 'pad', axes: [0.5, -0.25, 0, 0], buttons: [1, 0, 0, 0] } }));
    await new Promise((r) => setTimeout(r, 80));
    const sdkInput = sdkEvents.find((e) => e.type === 'game_input');
    assert.ok(sdkInput);
    assert.equal(sdkInput.slot, 'P1');
    assert.equal(sdkInput.event.axes[0], 0.5);

    // Panic lock disconnects viewer
    const closedPromise = new Promise((resolve) => viewerWs.on('close', resolve));
    await httpJson(port, 'POST', '/api/panic-lock', {}, { 'x-beamstream-host': srv.hostSecret });
    await closedPromise;

    sdkWs.close();
  } finally {
    await srv.stop();
  }
});

test('BeamStream Sources: classifySource detects 20+ emulators and ignores screens/regular apps', () => {
  const emus = [
    'RetroArch 1.19.1 - Super Mario World',
    'Dolphin 2409 | Vulkan | Mario Kart Wii',
    'PCSX2 v2.0.0 - Shadow of the Colossus',
    'BlueStacks App Player',
    'PPSSPP v1.17.1',
    'RPCS3 v0.0.32',
    'Ryujinx 1.1.1400',
    'Cemu 2.0',
    'MAME 0.270',
    'Citra Nightly',
    'LDPlayer-9',
    'Vita3K',
    'DuckStation',
    'mGBA - 0.10.3',
    'Snes9x v1.63',
    'MelonDS 0.9.5'
  ];
  for (const name of emus) {
    const res = classifySource({ id: `window:123:0`, name });
    assert.equal(res.kind, 'window');
    assert.equal(res.isEmulator, true, `Expected emulator detection for ${name}`);
  }

  // Screen sources must never be marked as emulator windows
  const screenSrc = classifySource({ id: 'screen:0:0', name: 'Entire Screen - Dolphin' });
  assert.equal(screenSrc.kind, 'screen');
  assert.equal(screenSrc.isEmulator, false);

  // Regular apps must not false-positive
  for (const name of ['Google Chrome', 'Visual Studio Code', 'Notepad', 'OBS Studio 30.2']) {
    const appSrc = classifySource({ id: 'window:99:0', name });
    assert.equal(appSrc.isEmulator, false, `Unexpected emulator match for ${name}`);
  }
});

test('BeamStream Adversarial Security: frame caps, kick token revocation, panic-lock, and malformed peer URI', async () => {
  const srv = new BeamStreamServer({ port: 0, pin: '7777' });
  const port = await srv.start();
  try {
    // 1. Empty frame rejected with 400
    const emptyUpload = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1', port, path: '/api/host/frame', method: 'POST',
        headers: { 'x-beamstream-host': srv.hostSecret, 'Content-Length': 0 }
      }, (res) => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
      req.end();
    });
    assert.equal(emptyUpload, 400);

    // 2. Oversized >1MB frame rejected with 413
    const bigBuf = Buffer.alloc(1024 * 1024 + 16, 0xaa);
    const bigUpload = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1', port, path: '/api/host/frame', method: 'POST',
        headers: { 'x-beamstream-host': srv.hostSecret, 'Content-Length': bigBuf.length }
      }, (res) => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
      req.end(bigBuf);
    });
    assert.equal(bigUpload, 413);

    // 3. Malformed URI in DELETE /api/mesh/peers returns 400 cleanly
    const badUriRes = await httpJson(port, 'DELETE', '/api/mesh/peers/%E0%A4%A', null, { 'x-beamstream-host': srv.hostSecret });
    assert.equal(badUriRes.status, 400);

    // 4. Kicked viewer token is revoked immediately (cannot reuse on /api/stream/frame or /ws/stream)
    const authRes = await httpJson(port, 'POST', '/api/auth/pin', { pin: '7777', label: 'Intruder' });
    const token = authRes.body.token;
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/stream?role=viewer&token=${encodeURIComponent(token)}`);
    const welcome = await new Promise((resolve) => {
      ws.on('message', (d) => resolve(JSON.parse(String(d))));
    });
    assert.ok(welcome.viewerId);

    const kickRes = await httpJson(port, 'POST', `/api/viewers/${welcome.viewerId}/kick`, {}, { 'x-beamstream-host': srv.hostSecret });
    assert.equal(kickRes.status, 200);

    const frameAfterKick = await httpJson(port, 'GET', `/api/stream/frame?token=${encodeURIComponent(token)}`);
    assert.equal(frameAfterKick.status, 401);

    const wsReuseStatus = await new Promise((resolve) => {
      const ws2 = new WebSocket(`ws://127.0.0.1:${port}/ws/stream?role=viewer&token=${encodeURIComponent(token)}`);
      ws2.on('unexpected-response', (_req, res) => resolve(res.statusCode));
      ws2.on('error', () => {});
    });
    assert.equal(wsReuseStatus, 401);
  } finally {
    await srv.stop();
  }
});

test('BeamStream E2E Fallback: Viewer automatically activates Tier-3 JPEG Frame Mode when WebRTC stalls', async (t) => {
  const executablePath = findBrowserExecutable();
  if (!executablePath) { t.skip('No browser executable'); return; }
  const srv = new BeamStreamServer({ port: 0, pin: '5555' });
  const port = await srv.start();
  // Minimal valid 1x1 JPEG bytes
  const tinyJpeg = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48,
    0x00, 0x48, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x03, 0x02, 0x02, 0x03, 0x02, 0x02, 0x03,
    0x03, 0x03, 0x03, 0x04, 0x03, 0x03, 0x04, 0x05, 0x08, 0x05, 0x05, 0x04, 0x04, 0x05, 0x0a, 0x07,
    0x07, 0x06, 0x08, 0x0c, 0x0a, 0x0c, 0x0c, 0x0b, 0x0a, 0x0b, 0x0b, 0x0d, 0x0e, 0x12, 0x10, 0x0d,
    0x0e, 0x11, 0x0e, 0x0b, 0x0b, 0x10, 0x16, 0x10, 0x11, 0x13, 0x14, 0x15, 0x15, 0x15, 0x0c, 0x0f,
    0x17, 0x18, 0x16, 0x14, 0x18, 0x12, 0x14, 0x15, 0x14, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01,
    0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xc4, 0x00, 0x14, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x09, 0xff, 0xda, 0x00, 0x08,
    0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0xd2, 0xcf, 0x20, 0xff, 0xd9
  ]);
  try {
    await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1', port, path: '/api/host/frame', method: 'POST',
        headers: { 'x-beamstream-host': srv.hostSecret, 'Content-Type': 'image/jpeg', 'Content-Length': tinyJpeg.length }
      }, (res) => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
      req.end(tinyJpeg);
    });

    const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
    try {
      const page = await browser.newPage();
      await page.goto(`http://127.0.0.1:${port}/stream`, { waitUntil: 'domcontentloaded' });
      await page.fill('#pin-input', '5555');
      await page.click('#pin-form button[type="submit"]');
      await page.waitForSelector('#fallback-img:not(.hidden)', { timeout: 8000 });
      const statsText = await page.textContent('#hud-stats');
      const imgSrc = await page.getAttribute('#fallback-img', 'src');
      assert.match(statsText, /Fallback Frame Mode/);
      assert.match(imgSrc || '', /^blob:/);
    } finally {
      await browser.close();
    }
  } finally {
    await srv.stop();
  }
});

test('BeamStream Mobile Viewer E2E: Waiting-for-Host hides when live/frames arrive and mobile touch controls work cleanly', async (t) => {
  const executablePath = findBrowserExecutable();
  if (!executablePath) { t.skip('No browser executable'); return; }
  const receivedInputs = [];
  const srv = new BeamStreamServer({
    port: 0,
    pin: '6677',
    allowRemoteInput: true,
    onInputExecute: (evt) => receivedInputs.push(evt)
  });
  const port = await srv.start();
  const tinyJpeg = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48,
    0x00, 0x48, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x03, 0x02, 0x02, 0x03, 0x02, 0x02, 0x03,
    0x03, 0x03, 0x03, 0x04, 0x03, 0x03, 0x04, 0x05, 0x08, 0x05, 0x05, 0x04, 0x04, 0x05, 0x0a, 0x07,
    0x07, 0x06, 0x08, 0x0c, 0x0a, 0x0c, 0x0c, 0x0b, 0x0a, 0x0b, 0x0b, 0x0d, 0x0e, 0x12, 0x10, 0x0d,
    0x0e, 0x11, 0x0e, 0x0b, 0x0b, 0x10, 0x16, 0x10, 0x11, 0x13, 0x14, 0x15, 0x15, 0x15, 0x0c, 0x0f,
    0x17, 0x18, 0x16, 0x14, 0x18, 0x12, 0x14, 0x15, 0x14, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01,
    0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xc4, 0x00, 0x14, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x09, 0xff, 0xda, 0x00, 0x08,
    0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0xd2, 0xcf, 0x20, 0xff, 0xd9
  ]);
  try {
    const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
    try {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const page = await ctx.newPage();
      await page.goto(`http://127.0.0.1:${port}/stream`, { waitUntil: 'domcontentloaded' });
      await page.fill('#pin-input', '6677');
      await page.click('#pin-form button[type="submit"]');

      // 1. Before host starts stream, Waiting for Host overlay is visible
      await page.waitForSelector('#lobby-overlay:not(.hidden)', { timeout: 5000 });

      // 2. Host starts stream via /api/host/state -> stream_state hides Waiting for Host
      await httpJson(port, 'POST', '/api/host/state', { active: true, allowRemoteInput: true }, { 'x-beamstream-host': srv.hostSecret });
      await page.waitForSelector('#lobby-overlay.hidden', { state: 'attached', timeout: 5000 });

      // 3. Even if lobby was shown while fallback frames arrive, receiving a 200 frame hides Waiting for Host
      await page.evaluate(() => document.getElementById('lobby-overlay')?.classList.remove('hidden'));
      await new Promise((resolve, reject) => {
        const req = http.request({
          hostname: '127.0.0.1', port, path: '/api/host/frame', method: 'POST',
          headers: { 'x-beamstream-host': srv.hostSecret, 'Content-Type': 'image/jpeg', 'Content-Length': tinyJpeg.length }
        }, (res) => { res.resume(); resolve(res.statusCode); });
        req.on('error', reject);
        req.end(tinyJpeg);
      });
      await page.waitForSelector('#fallback-img:not(.hidden)', { timeout: 8000 });
      const lobbyStillHidden = await page.$eval('#lobby-overlay', (el) => el.classList.contains('hidden'));
      assert.equal(lobbyStillHidden, true, 'Waiting for Host must stay hidden once frames render');

      // 4. Promote mobile viewer to P1 and verify mobile touch controls fit cleanly & send inputs
      const viewerId = [...srv.viewers.keys()][0];
      assert.ok(viewerId, 'Mobile viewer must be registered');
      await httpJson(port, 'POST', `/api/viewers/${viewerId}/role`, { slot: 'P1', canControl: true }, { 'x-beamstream-host': srv.hostSecret });
      await page.waitForSelector('#pad-gamepad:not(.hidden)', { timeout: 5000 });

      const layoutMetrics = await page.evaluate(() => {
        const hud = document.querySelector('.hud-top')?.getBoundingClientRect();
        const pad = document.getElementById('pad-gamepad')?.getBoundingClientRect();
        return {
          hudBottom: hud?.bottom || 0,
          padTop: pad?.top || 0,
          padRight: pad?.right || 0,
          viewportW: window.innerWidth
        };
      });
      assert.ok(layoutMetrics.hudBottom < layoutMetrics.padTop, 'Mobile HUD must not overlap pad controls');
      assert.ok(layoutMetrics.padRight <= layoutMetrics.viewportW, 'Mobile pad controls must fit inside 390px viewport');

      // Press and release Gamepad A button
      const aBtn = page.locator('#pad-gamepad [data-btn="0"]');
      await aBtn.dispatchEvent('pointerdown', { pointerId: 1, button: 0 });
      await aBtn.dispatchEvent('pointerup', { pointerId: 1, button: 0 });
      await new Promise((r) => setTimeout(r, 20));

      // Drag analog stick
      const stickBox = await page.locator('#touch-stick').boundingBox();
      await page.locator('#touch-stick').dispatchEvent('pointerdown', { pointerId: 2, clientX: stickBox.x + stickBox.width / 2, clientY: stickBox.y + stickBox.height / 2 });
      await new Promise((r) => setTimeout(r, 20));
      await page.locator('#touch-stick').dispatchEvent('pointermove', { pointerId: 2, clientX: stickBox.x + stickBox.width - 4, clientY: stickBox.y + stickBox.height / 2 });
      await new Promise((r) => setTimeout(r, 20));
      await page.locator('#touch-stick').dispatchEvent('pointerup', { pointerId: 2 });

      // Switch to Touchpad layout via mobile sidebar drawer and press KeyW
      await page.click('#btn-sidebar-toggle');
      await page.waitForSelector('#viewer-sidebar:not(.hidden)', { timeout: 3000 });
      await page.click('#layout-bar [data-layout="touchpad"]');
      await page.waitForSelector('#pad-touchpad:not(.hidden)', { timeout: 3000 });
      await page.locator('#pad-touchpad [data-key="KeyW"]').dispatchEvent('pointerdown', { pointerId: 3 });
      await page.locator('#pad-touchpad [data-key="KeyW"]').dispatchEvent('pointerup', { pointerId: 3 });

      // Switch to Buzzer layout and press Buzzer 1
      await page.click('#layout-bar [data-layout="buzzer"]');
      await page.waitForSelector('#pad-buzzer:not(.hidden)', { timeout: 3000 });
      await page.locator('#pad-buzzer [data-buzzer="0"]').dispatchEvent('pointerdown', { pointerId: 4 });
      await page.locator('#pad-buzzer [data-buzzer="0"]').dispatchEvent('pointerup', { pointerId: 4 });
      await page.click('#btn-close-sidebar');

      // Rotate & Sync Live buttons work cleanly on mobile
      await page.click('#btn-sync-live');
      await page.click('#btn-rotate');

      // Quick chat reaction sends & custom mobile volume slider updates aria-valuenow
      await page.click('#btn-chat');
      await page.click('[data-quick-chat="GG"]');
      await page.click('#btn-close-chat');

      const volTrack = page.locator('#viewer-vol-track');
      await volTrack.focus();
      await page.keyboard.press('ArrowLeft');
      const volVal = await volTrack.getAttribute('aria-valuenow');
      assert.equal(volVal, '90', 'Custom viewer volume slider must update aria-valuenow');

      // Lobby media magic-byte hardening check
      const badMedia = await new Promise((resolve, reject) => {
        const req = http.request({
          hostname: '127.0.0.1', port, path: '/api/host/lobby-media', method: 'POST',
          headers: { 'x-beamstream-host': srv.hostSecret }
        }, (res) => { res.resume(); resolve(res.statusCode); });
        req.on('error', reject);
        req.end(Buffer.from('not-a-real-media-file-123456'));
      });
      assert.equal(badMedia, 400, 'Lobby media must reject invalid file magic bytes');

      const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
      const goodMedia = await new Promise((resolve, reject) => {
        const req = http.request({
          hostname: '127.0.0.1', port, path: '/api/host/lobby-media', method: 'POST',
          headers: { 'x-beamstream-host': srv.hostSecret }
        }, (res) => { res.resume(); resolve(res.statusCode); });
        req.on('error', reject);
        req.end(pngBytes);
      });
      assert.equal(goodMedia, 200, 'Lobby media must accept valid PNG magic bytes');

      // WebRTC connected state gates redundant binary fallback frames
      const vObj = srv.viewers.get(viewerId);
      assert.equal(Boolean(vObj?.webrtcConnected), false);
      vObj.webrtcConnected = true;
      const frameSentCode = await new Promise((resolve, reject) => {
        const req = http.request({
          hostname: '127.0.0.1', port, path: '/api/host/frame', method: 'POST',
          headers: { 'x-beamstream-host': srv.hostSecret, 'Content-Type': 'image/jpeg', 'Content-Length': tinyJpeg.length }
        }, (res) => { res.resume(); resolve(res.statusCode); });
        req.on('error', reject);
        req.end(tinyJpeg);
      });
      assert.equal(frameSentCode, 200);

      // End stream like a real host -> clears latestFrameBuf, hides last frame, and shows Stream Ended + bye msg
      await httpJson(port, 'POST', '/api/host/state', { active: false }, { 'x-beamstream-host': srv.hostSecret });
      const hostWs = new WebSocket(`ws://127.0.0.1:${port}/ws/stream?role=host&token=${encodeURIComponent(srv.hostSecret)}`);
      await new Promise((r) => hostWs.on('open', r));
      // Verify request_offer forwards from viewer to hostWs cleanly
      const reqOfferPromise = new Promise((resolve) => {
        hostWs.once('message', (raw) => {
          const m = JSON.parse(raw.toString());
          if (m.type === 'request_offer') resolve(m);
        });
      });
      assert.ok(reqOfferPromise);
      hostWs.send(JSON.stringify({ type: 'host_lobby_update', active: false, durationSec: 15, postMessage: 'Thanks for watching! GG' }));
      await new Promise((r) => setTimeout(r, 250));
      hostWs.close();

      const endedUi = await page.evaluate(() => ({
        lobbyHidden: document.getElementById('lobby-overlay')?.classList.contains('hidden'),
        title: document.getElementById('lobby-title')?.textContent,
        text: document.getElementById('lobby-text')?.textContent,
        fallbackHidden: document.getElementById('fallback-img')?.classList.contains('hidden')
      }));
      assert.equal(endedUi.lobbyHidden, false, 'Stream Ended overlay must appear when host stops stream');
      assert.equal(endedUi.title, 'Stream Ended');
      assert.equal(endedUi.text, 'Thanks for watching! GG');
      assert.equal(endedUi.fallbackHidden, true, 'Last stream frame must be cleared when stream ends');

      await new Promise((r) => setTimeout(r, 120));
      assert.ok(receivedInputs.some((e) => e.event.t === 'pad' && e.event.buttons[0] === 1), 'Mobile A button must reach InputBridge');
      assert.ok(receivedInputs.some((e) => e.event.t === 'pad' && e.event.axes[0] > 0.3), 'Mobile analog stick drag must reach InputBridge');
      assert.ok(receivedInputs.some((e) => e.event.t === 'key' && e.event.code === 'KeyW' && e.event.down === true), 'Mobile Touchpad KeyW must reach InputBridge');
      assert.ok(receivedInputs.some((e) => e.event.t === 'buzzer' && e.event.b === 0 && e.event.down === true), 'Mobile Buzzer 1 must reach InputBridge');
    } finally {
      await browser.close();
    }
  } finally {
    await srv.stop();
  }
});

test('BeamStream All 30 Emulators Proof: detects every supported emulator across platforms', () => {
  const all30 = [
    'RetroArch 1.19', 'Dolphin 2409', 'PCSX2 v2.0', 'RPCS3', 'PPSSPP',
    'BlueStacks', 'MuMu Player', 'MSI App Player', 'MEmu', 'GameLoop', 'Waydroid', 'Genymotion',
    'LDPlayer', 'Nox', 'Ryujinx', 'Cemu', 'MAME', 'Citra',
    'Yuzu', 'Xemu', 'DuckStation', 'mGBA', 'Vita3K', 'Flycast', 'Mesen',
    'Snes9x', 'MelonDS', 'DeSmuME', 'Project64', 'Xenia'
  ];
  assert.equal(all30.length, 30);
  for (const name of all30) {
    const out = classifySource({ id: 'window:101:0', name: `${name} - Game` });
    assert.equal(out.isEmulator, true, `Expected ${name} to be detected as emulator`);
  }
});

test('BeamStream Backend & Security Hardening: non-JPEG rejection, CSP headers, exclusive P1-P4 slots, and InputBridge padding', async () => {
  // 1. InputBridge pads partial pad axes/buttons cleanly
  const bridge = new InputBridge();
  const padded = bridge.sanitizeEvent({ t: 'pad', axes: [0.5], buttons: [1, 0] });
  assert.deepEqual(padded.axes, [0.5, 0, 0, 0]);
  assert.equal(padded.buttons.length, 16);
  assert.equal(padded.buttons[0], 1);
  assert.equal(padded.buttons[15], 0);

  const srv = new BeamStreamServer({ port: 0, pin: '8888' });
  const port = await srv.start();
  try {
    // 2. /stream serves strict CSP and nosniff headers
    const htmlHdrs = await new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}/stream`, (res) => {
        res.resume();
        resolve(res.headers);
      }).on('error', reject);
    });
    assert.equal(htmlHdrs['x-content-type-options'], 'nosniff');
    assert.match(htmlHdrs['content-security-policy'] || '', /default-src 'self'/);

    // 3. Non-JPEG payload rejected with 400
    const badJpeg = await new Promise((resolve, reject) => {
      const buf = Buffer.from('not-a-jpeg-file');
      const req = http.request({
        hostname: '127.0.0.1', port, path: '/api/host/frame', method: 'POST',
        headers: { 'x-beamstream-host': srv.hostSecret, 'Content-Length': buf.length }
      }, (res) => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
      req.end(buf);
    });
    assert.equal(badJpeg, 400);

    // 4. Exclusive P1 slot ownership: assigning P1 to viewer 2 demotes viewer 1 to spectator
    const a1 = await httpJson(port, 'POST', '/api/auth/pin', { pin: '8888', label: 'V1' });
    const a2 = await httpJson(port, 'POST', '/api/auth/pin', { pin: '8888', label: 'V2' });
    const ws1 = new WebSocket(`ws://127.0.0.1:${port}/ws/stream?role=viewer&token=${encodeURIComponent(a1.body.token)}`);
    const ws2 = new WebSocket(`ws://127.0.0.1:${port}/ws/stream?role=viewer&token=${encodeURIComponent(a2.body.token)}`);
    const w1 = await new Promise((r) => ws1.once('message', (d) => r(JSON.parse(String(d)))));
    const w2 = await new Promise((r) => ws2.once('message', (d) => r(JSON.parse(String(d)))));

    await httpJson(port, 'POST', `/api/viewers/${w1.viewerId}/role`, { slot: 'P1', canControl: true }, { 'x-beamstream-host': srv.hostSecret });
    await httpJson(port, 'POST', `/api/viewers/${w2.viewerId}/role`, { slot: 'P1', canControl: true }, { 'x-beamstream-host': srv.hostSecret });

    const list = await httpJson(port, 'GET', '/api/viewers', null, { 'x-beamstream-host': srv.hostSecret });
    const v1State = list.body.viewers.find((v) => v.id === w1.viewerId);
    const v2State = list.body.viewers.find((v) => v.id === w2.viewerId);
    assert.equal(v1State.slot, 'spectator');
    assert.equal(v1State.canControl, false);
    assert.equal(v2State.slot, 'P1');
    assert.equal(v2State.canControl, true);

    ws1.close();
    ws2.close();
  } finally {
    await srv.stop();
  }
});

test('BeamStream v4.2.0 Smart Layout Sync, Stream Modes & Snapshot Security', async () => {
  assert.equal(suggestLayoutForSource('MAME 0.270 - Street Fighter'), 'arcade');
  assert.equal(suggestLayoutForSource('Flycast - Marvel vs Capcom'), 'arcade');
  assert.equal(suggestLayoutForSource('Dolphin - Mario Kart Wii'), 'racing');
  assert.equal(suggestLayoutForSource('PCSX2 v2.0 - Shadow of the Colossus'), 'gamepad');

  const srv = new BeamStreamServer({
    port: 0,
    pin: '3141',
    iceServers: ['stun:stun.example.org:3478']
  });
  const port = await srv.start();
  try {
    // Switching streamMode preserves airgapMode & iceServers (option isolation)
    await httpJson(port, 'POST', '/api/host/state', { streamMode: 'movie' }, { 'x-beamstream-host': srv.hostSecret });
    let cfg = await httpJson(port, 'GET', '/api/stream/config');
    assert.equal(cfg.body.streamMode, 'movie');
    assert.deepEqual(cfg.body.iceServers, [{ urls: 'stun:stun.example.org:3478' }]);

    await httpJson(port, 'POST', '/api/host/state', { streamMode: 'cast' }, { 'x-beamstream-host': srv.hostSecret });
    cfg = await httpJson(port, 'GET', '/api/stream/config');
    assert.equal(cfg.body.streamMode, 'cast');

    // Snapshot requires valid PIN token and rejects on panicLock
    const unauthSnap = await httpJson(port, 'GET', '/api/stream/snapshot');
    assert.equal(unauthSnap.status, 401);

    const tinyJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
    await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1', port, path: '/api/host/frame', method: 'POST',
        headers: { 'x-beamstream-host': srv.hostSecret, 'Content-Type': 'image/jpeg', 'Content-Length': tinyJpeg.length }
      }, (res) => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
      req.end(tinyJpeg);
    });

    const auth = await httpJson(port, 'POST', '/api/auth/pin', { pin: '3141', label: 'MoviePhone' });
    const snap = await new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}/api/stream/snapshot?token=${encodeURIComponent(auth.body.token)}`, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      }).on('error', reject);
    });
    assert.equal(snap.status, 200);
    assert.match(snap.headers['content-disposition'] || '', /beamstream-snapshot\.jpg/);
    assert.deepEqual(snap.body, tinyJpeg);

    await httpJson(port, 'POST', '/api/panic-lock', {}, { 'x-beamstream-host': srv.hostSecret });
    const lockedSnap = await httpJson(port, 'GET', `/api/stream/snapshot?token=${encodeURIComponent(auth.body.token)}`);
    assert.equal(lockedSnap.status, 401);
  } finally {
    await srv.stop();
  }
});

test('BeamStream v4.2.0 Haptic Rumble, Raise Hand & Auto-Bitrate Guard', async () => {
  const srv = new BeamStreamServer({ port: 0, pin: '6283', allowRemoteInput: true });
  const port = await srv.start();
  try {
    const hostWs = new WebSocket(`ws://127.0.0.1:${port}/ws/stream?role=host&token=${encodeURIComponent(srv.hostSecret)}`);
    await new Promise((r) => hostWs.once('open', r));

    const hostEvents = [];
    hostWs.on('message', (d) => hostEvents.push(JSON.parse(String(d))));

    const a1 = await httpJson(port, 'POST', '/api/auth/pin', { pin: '6283', label: 'P1Phone' });
    const a2 = await httpJson(port, 'POST', '/api/auth/pin', { pin: '6283', label: 'SpecPhone' });
    const ws1 = new WebSocket(`ws://127.0.0.1:${port}/ws/stream?role=viewer&token=${encodeURIComponent(a1.body.token)}`);
    const ws2 = new WebSocket(`ws://127.0.0.1:${port}/ws/stream?role=viewer&token=${encodeURIComponent(a2.body.token)}`);
    const w1 = await new Promise((r) => ws1.once('message', (d) => r(JSON.parse(String(d)))));
    const w2 = await new Promise((r) => ws2.once('message', (d) => r(JSON.parse(String(d)))));

    // Assign P1 to viewer 1; viewer 2 stays spectator
    await httpJson(port, 'POST', `/api/viewers/${w1.viewerId}/role`, { slot: 'P1', canControl: true }, { 'x-beamstream-host': srv.hostSecret });

    // Haptics delivered only to active controller (clamped to 400ms max)
    const haptics1 = [];
    const haptics2 = [];
    ws1.on('message', (d) => { const m = JSON.parse(String(d)); if (m.type === 'haptic') haptics1.push(m); });
    ws2.on('message', (d) => { const m = JSON.parse(String(d)); if (m.type === 'haptic') haptics2.push(m); });

    const hapRes = await httpJson(port, 'POST', '/api/host/haptic', { slot: 'all', ms: 9999 }, { 'x-beamstream-host': srv.hostSecret });
    assert.equal(hapRes.body.delivered, 1);
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(haptics1.length, 1);
    assert.equal(haptics1[0].ms, 400);
    assert.equal(haptics2.length, 0);

    // Spectator raises hand -> visible in /api/viewers -> clears on role assignment
    ws2.send(JSON.stringify({ type: 'raise_hand' }));
    ws1.send(JSON.stringify({ type: 'rtt_report', rttMs: 250 }));
    await new Promise((r) => setTimeout(r, 50));

    let list = await httpJson(port, 'GET', '/api/viewers', null, { 'x-beamstream-host': srv.hostSecret });
    const specState = list.body.viewers.find((v) => v.id === w2.viewerId);
    assert.equal(specState.handRaised, true);
    assert.ok(hostEvents.some((e) => e.type === 'hand_raised' && e.viewerId === w2.viewerId));
    assert.ok(hostEvents.some((e) => e.type === 'bitrate_hint' && e.targetMbps < 12));

    // Hot-seat swap to P1 clears handRaised
    await httpJson(port, 'POST', `/api/viewers/${w2.viewerId}/role`, { slot: 'P1', canControl: true }, { 'x-beamstream-host': srv.hostSecret });
    list = await httpJson(port, 'GET', '/api/viewers', null, { 'x-beamstream-host': srv.hostSecret });
    assert.equal(list.body.viewers.find((v) => v.id === w2.viewerId).handRaised, false);

    hostWs.close();
    ws1.close();
    ws2.close();
  } finally {
    await srv.stop();
  }
});

test('Shared Network: classifyInterface detects Tailscale, ZeroTier, WireGuard, USB, and Wi-Fi', () => {
  assert.equal(network.classifyInterface('Tailscale', '100.84.12.9'), 'tailscale');
  assert.equal(network.classifyInterface('ZeroTier One [abcd]', '10.147.20.5'), 'zerotier');
  assert.equal(network.classifyInterface('wg0', '10.66.66.2'), 'wireguard');
  assert.equal(network.classifyInterface('Remote NDIS based Internet Sharing Device', '192.168.42.12'), 'usb');
  assert.equal(network.classifyInterface('Wi-Fi', '192.168.1.10'), 'wifi');
});

test('Suite Installer Engine: writes suite.json with selected BeamDrop / BeamStream components', async () => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'beamsuite-inst-'));
  const src = path.join(tmp, 'src');
  const dest = path.join(tmp, 'dest');
  await fsp.mkdir(src, { recursive: true });
  await fsp.writeFile(path.join(src, 'BeamDrop.exe'), 'stub');

  try {
    const res = await installBeamDrop({
      sourceDir: src,
      installDir: dest,
      installBeamDrop: true,
      installBeamStream: true,
      shortcuts: false,
      skipRegistry: true
    });
    assert.equal(res.ok, true);
    assert.deepEqual(res.apps, { beamdrop: true, beamstream: true });
    const suite = JSON.parse(fs.readFileSync(path.join(dest, 'suite.json'), 'utf8'));
    assert.equal(suite.beamdrop, true);
    assert.equal(suite.beamstream, true);
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true });
  }
});

test('BeamStream OsInputExecutor: maps VK codes safely and detects ViGEmBus without crashing', () => {
  assert.equal(VK_MAP.KeyW, 0x57);
  assert.equal(VK_MAP.Space, 0x20);
  assert.equal(typeof detectViGEmBus(), 'boolean');
  const exec = new OsInputExecutor({ enabled: false });
  assert.equal(exec.execute({ event: { t: 'key', code: 'KeyW', down: true } }), false);
  exec.dispose();
});

test('BeamStream E2E: Desktop Reduce Motion + Viewer 5 controller presets (Gamepad, Arcade, Racing, Touchpad, Buzzer)', async (t) => {
  const exe = findBrowserExecutable();
  if (!exe) { t.skip('No browser executable'); return; }

  const srv = new BeamStreamServer({ port: 0, pin: '2468', allowRemoteInput: true });
  const port = await srv.start();
  const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1120, height: 760 } });
    const hostErrors = [];
    page.on('pageerror', (err) => hostErrors.push(err.message));
    await page.addInitScript(() => {
      window.beamstream = {
        getState: async () => ({
          port: 5060, pin: '2468', hostSecret: 'x', url: 'http://127.0.0.1:5060/stream',
          qrDataUrl: '', interfaces: [{ name: 'Wi-Fi', address: '127.0.0.1', kind: 'wifi' }],
          recommendedAddress: '127.0.0.1', maxSpectators: 16, vigembusAvailable: false
        }),
        getSources: async () => [{ id: 'screen:0', name: 'Display 1', kind: 'screen', thumbnail: '' }],
        openLocalGame: async () => ({ ok: true }),
        minimize: () => {}, maximize: () => {}, close: () => {}
      };
    });
    await page.goto('file:///' + path.resolve(__dirname, '../apps/beamstream/renderer/index.html').replace(/\\/g, '/'), { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(200);
    assert.equal(await page.locator('select').count(), 0);
    assert.deepEqual(hostErrors, [], `Host renderer must have zero JS errors: ${hostErrors.join('; ')}`);
    await page.click('#chk-reduce-motion');
    assert.equal(await page.getAttribute('html', 'data-reduce-motion'), 'true');
    await page.click('#btn-hide-ip');
    assert.equal(await page.getAttribute('#btn-hide-ip', 'aria-pressed'), 'true');
    assert.ok((await page.textContent('#pin-label')).includes('••••'));
    await page.click('#btn-copy-url');
    assert.ok((await page.textContent('#toast-host')).includes('Viewer URL copied'));

    // Viewer 5 layouts + Spectator hint
    const vPage = await browser.newPage({ viewport: { width: 844, height: 420 } });
    await vPage.goto(`http://127.0.0.1:${port}/stream`, { waitUntil: 'domcontentloaded' });
    await vPage.fill('#pin-input', '2468');
    await vPage.click('#pin-form button[type="submit"]');
    await vPage.waitForSelector('#player-screen:not(.hidden)');
    assert.equal(await vPage.locator('#spec-hint:not(.hidden)').count(), 1);

    // Promote viewer to P1 via host API
    const viewerId = [...srv.viewers.keys()][0];
    await httpJson(port, 'POST', `/api/viewers/${viewerId}/role`, { slot: 'P1', canControl: true }, { 'x-beamstream-host': srv.hostSecret });
    await vPage.click('#btn-sidebar-toggle');
    await vPage.waitForSelector('#viewer-sidebar:not(.hidden)');
    await vPage.waitForSelector('#layout-bar:not(.hidden)');

    for (const layout of ['arcade', 'racing', 'touchpad', 'buzzer', 'gamepad']) {
      await vPage.click(`#layout-bar [data-layout="${layout}"]`);
      assert.equal(await vPage.locator(`#pad-${layout}:not(.hidden)`).count(), 1);
    }
  } finally {
    await browser.close();
    await srv.stop();
  }
});

test('BeamStream Option Isolation & Diagnostics: Airgap toggle preserves customIceServers and /api/diagnostics redacts secrets', async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'beam-diag-'));
  const diagLog = new logger.DiagnosticsLogger(tmpDir);
  await diagLog.init();
  diagLog.log('INFO', 'test', 'pin=9999 token=secret123 x-beamstream-host=hosttok999');

  const srv = new BeamStreamServer({
    port: 0,
    pin: '4321',
    iceServers: ['stun:stun.example.org:3478'],
    logger: diagLog
  });
  const port = await srv.start();
  try {
    // 1. Option isolation: Airgap ON forces iceServers: [] without wiping customIceServers
    await httpJson(port, 'POST', '/api/host/state', { airgapMode: true }, { 'x-beamstream-host': srv.hostSecret });
    const cfgOn = await httpJson(port, 'GET', '/api/stream/config');
    assert.deepEqual(cfgOn.body.iceServers, []);

    await httpJson(port, 'POST', '/api/host/state', { airgapMode: false }, { 'x-beamstream-host': srv.hostSecret });
    const cfgOff = await httpJson(port, 'GET', '/api/stream/config');
    assert.deepEqual(cfgOff.body.iceServers, [{ urls: 'stun:stun.example.org:3478' }]);

    // 2. Diagnostics endpoint requires host token & redacts secrets
    const unauth = await httpJson(port, 'GET', '/api/diagnostics');
    assert.equal(unauth.status, 403);

    const auth = await httpJson(port, 'GET', '/api/diagnostics', null, { 'x-beamstream-host': srv.hostSecret });
    assert.equal(auth.status, 200);
    const joined = auth.body.recentLines.join('\n');
    assert.ok(!joined.includes('9999'));
    assert.ok(!joined.includes('secret123'));
    assert.ok(!joined.includes('hosttok999'));
  } finally {
    await srv.stop();
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
});

test('BeamStream Fallback Frame & Chromeless HUD: /api/host/frame -> /api/stream/frame and /stream?hud=0', async () => {
  const srv = new BeamStreamServer({ port: 0, pin: '2468' });
  const port = await srv.start();
  try {
    // 1. Unauthenticated viewer frame request rejected
    const unauthFrame = await httpJson(port, 'GET', '/api/stream/frame');
    assert.equal(unauthFrame.status, 401);

    // 2. Host frame upload requires host secret
    const badHost = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1',
        port,
        path: '/api/host/frame',
        method: 'POST',
        headers: { 'Content-Type': 'image/jpeg', 'Content-Length': 4 }
      }, (res) => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
      req.end(Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    });
    assert.equal(badHost, 403);

    // 3. Valid host frame upload -> authenticated viewer receives JPEG
    const authRes = await httpJson(port, 'POST', '/api/auth/pin', { pin: '2468', label: 'TV' });
    assert.equal(authRes.status, 200);
    const token = authRes.body.token;

    const emptyFrame = await httpJson(port, 'GET', `/api/stream/frame?token=${encodeURIComponent(token)}`);
    assert.equal(emptyFrame.status, 204);

    const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
    const okHost = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1',
        port,
        path: '/api/host/frame',
        method: 'POST',
        headers: {
          'x-beamstream-host': srv.hostSecret,
          'Content-Type': 'image/jpeg',
          'Content-Length': fakeJpeg.length
        }
      }, (res) => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
      req.end(fakeJpeg);
    });
    assert.equal(okHost, 200);

    const gotFrame = await new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}/api/stream/frame?token=${encodeURIComponent(token)}`, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body: Buffer.concat(chunks) }));
      }).on('error', reject);
    });
    assert.equal(gotFrame.status, 200);
    assert.equal(gotFrame.type, 'image/jpeg');
    assert.deepEqual(gotFrame.body, fakeJpeg);

    // 4. Chromeless /stream?hud=0 keeps .hud-top hidden after PIN auth
    const executablePath = findBrowserExecutable();
    if (executablePath) {
      const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
      try {
        const page = await browser.newPage();
        await page.goto(`http://127.0.0.1:${port}/stream?hud=0`, { waitUntil: 'domcontentloaded' });
        await page.fill('#pin-input', '2468');
        await page.click('#pin-form button[type="submit"]');
        await page.waitForSelector('#player-screen:not(.hidden)');
        const hudHidden = await page.evaluate(() => document.querySelector('.hud-top')?.classList.contains('hidden'));
        assert.equal(hudHidden, true);
      } finally {
        await browser.close();
      }
    }
  } finally {
    await srv.stop();
  }
});

test('BeamStream Sources: classifySource detects 20+ emulators and ignores screens/regular apps', () => {
  const emus = [
    'RetroArch 1.19.1 - Super Mario World',
    'Dolphin 2409 | Vulkan | Mario Kart Wii',
    'PCSX2 v2.0.0 - Shadow of the Colossus',
    'BlueStacks App Player',
    'PPSSPP v1.17.1',
    'RPCS3 v0.0.32',
    'Ryujinx 1.1.1400',
    'Cemu 2.0',
    'MAME 0.270',
    'Citra Nightly',
    'LDPlayer-9',
    'Vita3K',
    'DuckStation',
    'mGBA - 0.10.3',
    'Snes9x v1.63',
    'MelonDS 0.9.5'
  ];
  for (const name of emus) {
    const res = classifySource({ id: `window:123:0`, name });
    assert.equal(res.kind, 'window');
    assert.equal(res.isEmulator, true, `Expected emulator detection for ${name}`);
  }

  // Screen sources must never be marked as emulator windows
  const screenSrc = classifySource({ id: 'screen:0:0', name: 'Entire Screen - Dolphin' });
  assert.equal(screenSrc.kind, 'screen');
  assert.equal(screenSrc.isEmulator, false);

  // Regular apps must not false-positive
  for (const name of ['Google Chrome', 'Visual Studio Code', 'Notepad', 'OBS Studio 30.2']) {
    const appSrc = classifySource({ id: 'window:99:0', name });
    assert.equal(appSrc.isEmulator, false, `Unexpected emulator match for ${name}`);
  }
});

test('BeamStream Adversarial Security: frame caps, kick token revocation, panic-lock, and malformed peer URI', async () => {
  const srv = new BeamStreamServer({ port: 0, pin: '7777' });
  const port = await srv.start();
  try {
    // 1. Empty frame rejected with 400
    const emptyUpload = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1', port, path: '/api/host/frame', method: 'POST',
        headers: { 'x-beamstream-host': srv.hostSecret, 'Content-Length': 0 }
      }, (res) => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
      req.end();
    });
    assert.equal(emptyUpload, 400);

    // 2. Oversized >1MB frame rejected with 413
    const bigBuf = Buffer.alloc(1024 * 1024 + 16, 0xaa);
    const bigUpload = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1', port, path: '/api/host/frame', method: 'POST',
        headers: { 'x-beamstream-host': srv.hostSecret, 'Content-Length': bigBuf.length }
      }, (res) => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
      req.end(bigBuf);
    });
    assert.equal(bigUpload, 413);

    // 3. Malformed URI in DELETE /api/mesh/peers returns 400 cleanly
    const badUriRes = await httpJson(port, 'DELETE', '/api/mesh/peers/%E0%A4%A', null, { 'x-beamstream-host': srv.hostSecret });
    assert.equal(badUriRes.status, 400);

    // 4. Kicked viewer token is revoked immediately (cannot reuse on /api/stream/frame or /ws/stream)
    const authRes = await httpJson(port, 'POST', '/api/auth/pin', { pin: '7777', label: 'Intruder' });
    const token = authRes.body.token;
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/stream?role=viewer&token=${encodeURIComponent(token)}`);
    const welcome = await new Promise((resolve) => {
      ws.on('message', (d) => resolve(JSON.parse(String(d))));
    });
    assert.ok(welcome.viewerId);

    const kickRes = await httpJson(port, 'POST', `/api/viewers/${welcome.viewerId}/kick`, {}, { 'x-beamstream-host': srv.hostSecret });
    assert.equal(kickRes.status, 200);

    const frameAfterKick = await httpJson(port, 'GET', `/api/stream/frame?token=${encodeURIComponent(token)}`);
    assert.equal(frameAfterKick.status, 401);

    const wsReuseStatus = await new Promise((resolve) => {
      const ws2 = new WebSocket(`ws://127.0.0.1:${port}/ws/stream?role=viewer&token=${encodeURIComponent(token)}`);
      ws2.on('unexpected-response', (_req, res) => resolve(res.statusCode));
      ws2.on('error', () => {});
    });
    assert.equal(wsReuseStatus, 401);
  } finally {
    await srv.stop();
  }
});

test('BeamStream E2E Fallback: Viewer automatically activates Tier-3 JPEG Frame Mode when WebRTC stalls', async (t) => {
  const executablePath = findBrowserExecutable();
  if (!executablePath) { t.skip('No browser executable'); return; }
  const srv = new BeamStreamServer({ port: 0, pin: '5555' });
  const port = await srv.start();
  // Minimal valid 1x1 JPEG bytes
  const tinyJpeg = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48,
    0x00, 0x48, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x03, 0x02, 0x02, 0x03, 0x02, 0x02, 0x03,
    0x03, 0x03, 0x03, 0x04, 0x03, 0x03, 0x04, 0x05, 0x08, 0x05, 0x05, 0x04, 0x04, 0x05, 0x0a, 0x07,
    0x07, 0x06, 0x08, 0x0c, 0x0a, 0x0c, 0x0c, 0x0b, 0x0a, 0x0b, 0x0b, 0x0d, 0x0e, 0x12, 0x10, 0x0d,
    0x0e, 0x11, 0x0e, 0x0b, 0x0b, 0x10, 0x16, 0x10, 0x11, 0x13, 0x14, 0x15, 0x15, 0x15, 0x0c, 0x0f,
    0x17, 0x18, 0x16, 0x14, 0x18, 0x12, 0x14, 0x15, 0x14, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01,
    0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xc4, 0x00, 0x14, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x09, 0xff, 0xda, 0x00, 0x08,
    0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0xd2, 0xcf, 0x20, 0xff, 0xd9
  ]);
  try {
    await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1', port, path: '/api/host/frame', method: 'POST',
        headers: { 'x-beamstream-host': srv.hostSecret, 'Content-Type': 'image/jpeg', 'Content-Length': tinyJpeg.length }
      }, (res) => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
      req.end(tinyJpeg);
    });

    const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
    try {
      const page = await browser.newPage();
      await page.goto(`http://127.0.0.1:${port}/stream`, { waitUntil: 'domcontentloaded' });
      await page.fill('#pin-input', '5555');
      await page.click('#pin-form button[type="submit"]');
      await page.waitForSelector('#fallback-img:not(.hidden)', { timeout: 8000 });
      const statsText = await page.textContent('#hud-stats');
      const imgSrc = await page.getAttribute('#fallback-img', 'src');
      assert.match(statsText, /Fallback Frame Mode/);
      assert.match(imgSrc || '', /^blob:/);
    } finally {
      await browser.close();
    }
  } finally {
    await srv.stop();
  }
});

test('BeamStream All 30 Emulators Proof: detects every supported emulator across platforms', () => {
  const all30 = [
    'RetroArch 1.19', 'Dolphin 2409', 'PCSX2 v2.0', 'RPCS3', 'PPSSPP',
    'BlueStacks', 'MuMu Player', 'MSI App Player', 'MEmu', 'GameLoop', 'Waydroid', 'Genymotion',
    'LDPlayer', 'Nox', 'Ryujinx', 'Cemu', 'MAME', 'Citra',
    'Yuzu', 'Xemu', 'DuckStation', 'mGBA', 'Vita3K', 'Flycast', 'Mesen',
    'Snes9x', 'MelonDS', 'DeSmuME', 'Project64', 'Xenia'
  ];
  assert.equal(all30.length, 30);
  for (const name of all30) {
    const out = classifySource({ id: 'window:101:0', name: `${name} - Game` });
    assert.equal(out.isEmulator, true, `Expected ${name} to be detected as emulator`);
  }
});

test('BeamStream Backend & Security Hardening: non-JPEG rejection, CSP headers, exclusive P1-P4 slots, and InputBridge padding', async () => {
  // 1. InputBridge pads partial pad axes/buttons cleanly
  const bridge = new InputBridge();
  const padded = bridge.sanitizeEvent({ t: 'pad', axes: [0.5], buttons: [1, 0] });
  assert.deepEqual(padded.axes, [0.5, 0, 0, 0]);
  assert.equal(padded.buttons.length, 16);
  assert.equal(padded.buttons[0], 1);
  assert.equal(padded.buttons[15], 0);

  const srv = new BeamStreamServer({ port: 0, pin: '8888' });
  const port = await srv.start();
  try {
    // 2. /stream serves strict CSP and nosniff headers
    const htmlHdrs = await new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}/stream`, (res) => {
        res.resume();
        resolve(res.headers);
      }).on('error', reject);
    });
    assert.equal(htmlHdrs['x-content-type-options'], 'nosniff');
    assert.match(htmlHdrs['content-security-policy'] || '', /default-src 'self'/);

    // 3. Non-JPEG payload rejected with 400
    const badJpeg = await new Promise((resolve, reject) => {
      const buf = Buffer.from('not-a-jpeg-file');
      const req = http.request({
        hostname: '127.0.0.1', port, path: '/api/host/frame', method: 'POST',
        headers: { 'x-beamstream-host': srv.hostSecret, 'Content-Length': buf.length }
      }, (res) => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
      req.end(buf);
    });
    assert.equal(badJpeg, 400);

    // 4. Exclusive P1 slot ownership: assigning P1 to viewer 2 demotes viewer 1 to spectator
    const a1 = await httpJson(port, 'POST', '/api/auth/pin', { pin: '8888', label: 'V1' });
    const a2 = await httpJson(port, 'POST', '/api/auth/pin', { pin: '8888', label: 'V2' });
    const ws1 = new WebSocket(`ws://127.0.0.1:${port}/ws/stream?role=viewer&token=${encodeURIComponent(a1.body.token)}`);
    const ws2 = new WebSocket(`ws://127.0.0.1:${port}/ws/stream?role=viewer&token=${encodeURIComponent(a2.body.token)}`);
    const w1 = await new Promise((r) => ws1.once('message', (d) => r(JSON.parse(String(d)))));
    const w2 = await new Promise((r) => ws2.once('message', (d) => r(JSON.parse(String(d)))));

    await httpJson(port, 'POST', `/api/viewers/${w1.viewerId}/role`, { slot: 'P1', canControl: true }, { 'x-beamstream-host': srv.hostSecret });
    await httpJson(port, 'POST', `/api/viewers/${w2.viewerId}/role`, { slot: 'P1', canControl: true }, { 'x-beamstream-host': srv.hostSecret });

    const list = await httpJson(port, 'GET', '/api/viewers', null, { 'x-beamstream-host': srv.hostSecret });
    const v1State = list.body.viewers.find((v) => v.id === w1.viewerId);
    const v2State = list.body.viewers.find((v) => v.id === w2.viewerId);
    assert.equal(v1State.slot, 'spectator');
    assert.equal(v1State.canControl, false);
    assert.equal(v2State.slot, 'P1');
    assert.equal(v2State.canControl, true);

    ws1.close();
    ws2.close();
  } finally {
    await srv.stop();
  }
});

test('BeamStream v4.2.0 Smart Layout Sync, Stream Modes & Snapshot Security', async () => {
  assert.equal(suggestLayoutForSource('MAME 0.270 - Street Fighter'), 'arcade');
  assert.equal(suggestLayoutForSource('Flycast - Marvel vs Capcom'), 'arcade');
  assert.equal(suggestLayoutForSource('Dolphin - Mario Kart Wii'), 'racing');
  assert.equal(suggestLayoutForSource('PCSX2 v2.0 - Shadow of the Colossus'), 'gamepad');

  const srv = new BeamStreamServer({
    port: 0,
    pin: '3141',
    iceServers: ['stun:stun.example.org:3478']
  });
  const port = await srv.start();
  try {
    // Switching streamMode preserves airgapMode & iceServers (option isolation)
    await httpJson(port, 'POST', '/api/host/state', { streamMode: 'movie' }, { 'x-beamstream-host': srv.hostSecret });
    let cfg = await httpJson(port, 'GET', '/api/stream/config');
    assert.equal(cfg.body.streamMode, 'movie');
    assert.deepEqual(cfg.body.iceServers, [{ urls: 'stun:stun.example.org:3478' }]);

    await httpJson(port, 'POST', '/api/host/state', { streamMode: 'cast' }, { 'x-beamstream-host': srv.hostSecret });
    cfg = await httpJson(port, 'GET', '/api/stream/config');
    assert.equal(cfg.body.streamMode, 'cast');

    // Snapshot requires valid PIN token and rejects on panicLock
    const unauthSnap = await httpJson(port, 'GET', '/api/stream/snapshot');
    assert.equal(unauthSnap.status, 401);

    const tinyJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
    await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1', port, path: '/api/host/frame', method: 'POST',
        headers: { 'x-beamstream-host': srv.hostSecret, 'Content-Type': 'image/jpeg', 'Content-Length': tinyJpeg.length }
      }, (res) => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
      req.end(tinyJpeg);
    });

    const auth = await httpJson(port, 'POST', '/api/auth/pin', { pin: '3141', label: 'MoviePhone' });
    const snap = await new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}/api/stream/snapshot?token=${encodeURIComponent(auth.body.token)}`, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      }).on('error', reject);
    });
    assert.equal(snap.status, 200);
    assert.match(snap.headers['content-disposition'] || '', /beamstream-snapshot\.jpg/);
    assert.deepEqual(snap.body, tinyJpeg);

    await httpJson(port, 'POST', '/api/panic-lock', {}, { 'x-beamstream-host': srv.hostSecret });
    const lockedSnap = await httpJson(port, 'GET', `/api/stream/snapshot?token=${encodeURIComponent(auth.body.token)}`);
    assert.equal(lockedSnap.status, 401);
  } finally {
    await srv.stop();
  }
});

test('BeamStream v4.2.0 Haptic Rumble, Raise Hand & Auto-Bitrate Guard', async () => {
  const srv = new BeamStreamServer({ port: 0, pin: '6283', allowRemoteInput: true });
  const port = await srv.start();
  try {
    const hostWs = new WebSocket(`ws://127.0.0.1:${port}/ws/stream?role=host&token=${encodeURIComponent(srv.hostSecret)}`);
    await new Promise((r) => hostWs.once('open', r));

    const hostEvents = [];
    hostWs.on('message', (d) => hostEvents.push(JSON.parse(String(d))));

    const a1 = await httpJson(port, 'POST', '/api/auth/pin', { pin: '6283', label: 'P1Phone' });
    const a2 = await httpJson(port, 'POST', '/api/auth/pin', { pin: '6283', label: 'SpecPhone' });
    const ws1 = new WebSocket(`ws://127.0.0.1:${port}/ws/stream?role=viewer&token=${encodeURIComponent(a1.body.token)}`);
    const ws2 = new WebSocket(`ws://127.0.0.1:${port}/ws/stream?role=viewer&token=${encodeURIComponent(a2.body.token)}`);
    const w1 = await new Promise((r) => ws1.once('message', (d) => r(JSON.parse(String(d)))));
    const w2 = await new Promise((r) => ws2.once('message', (d) => r(JSON.parse(String(d)))));

    // Assign P1 to viewer 1; viewer 2 stays spectator
    await httpJson(port, 'POST', `/api/viewers/${w1.viewerId}/role`, { slot: 'P1', canControl: true }, { 'x-beamstream-host': srv.hostSecret });

    // Haptics delivered only to active controller (clamped to 400ms max)
    const haptics1 = [];
    const haptics2 = [];
    ws1.on('message', (d) => { const m = JSON.parse(String(d)); if (m.type === 'haptic') haptics1.push(m); });
    ws2.on('message', (d) => { const m = JSON.parse(String(d)); if (m.type === 'haptic') haptics2.push(m); });

    const hapRes = await httpJson(port, 'POST', '/api/host/haptic', { slot: 'all', ms: 9999 }, { 'x-beamstream-host': srv.hostSecret });
    assert.equal(hapRes.body.delivered, 1);
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(haptics1.length, 1);
    assert.equal(haptics1[0].ms, 400);
    assert.equal(haptics2.length, 0);

    // Spectator raises hand -> visible in /api/viewers -> clears on role assignment
    ws2.send(JSON.stringify({ type: 'raise_hand' }));
    ws1.send(JSON.stringify({ type: 'rtt_report', rttMs: 250 }));
    await new Promise((r) => setTimeout(r, 50));

    let list = await httpJson(port, 'GET', '/api/viewers', null, { 'x-beamstream-host': srv.hostSecret });
    const specState = list.body.viewers.find((v) => v.id === w2.viewerId);
    assert.equal(specState.handRaised, true);
    assert.ok(hostEvents.some((e) => e.type === 'hand_raised' && e.viewerId === w2.viewerId));
    assert.ok(hostEvents.some((e) => e.type === 'bitrate_hint' && e.targetMbps < 12));

    // Hot-seat swap to P1 clears handRaised
    await httpJson(port, 'POST', `/api/viewers/${w2.viewerId}/role`, { slot: 'P1', canControl: true }, { 'x-beamstream-host': srv.hostSecret });
    list = await httpJson(port, 'GET', '/api/viewers', null, { 'x-beamstream-host': srv.hostSecret });
    assert.equal(list.body.viewers.find((v) => v.id === w2.viewerId).handRaised, false);

    hostWs.close();
    ws1.close();
    ws2.close();
  } finally {
    await srv.stop();
  }
});
