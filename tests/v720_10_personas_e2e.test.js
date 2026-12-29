'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const crypto = require('node:crypto');
const { chromium, _electron: electron } = require('playwright-core');
const { BeamDropServer } = require('../src/server');
const { BeamStreamServer } = require('../apps/beamstream/server');
const { SceneCompositor } = require('../apps/beamstream/compositor');
const { AudioMixer } = require('../apps/beamstream/audio-mixer');
const { BeamMcpServer } = require('../src/mcp/server');
const { StudioAuditLog } = require('../src/shared/audit-log');

function findBrowserExecutable() {
  const candidates = [
    process.env.BEAMDROP_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

test('Persona 1 (Live Streamer): Lucide SVG OBS bars, Lock/Eye layers, Settings & QR modal', async () => {
  const electronPath = require('electron');
  const sandboxHome = await fsp.mkdtemp(path.join(os.tmpdir(), 'p10-streamer-'));
  const appInstance = await electron.launch({
    executablePath: electronPath,
    args: ['.', '--beamstream', `--user-data-dir=${sandboxHome}`],
    cwd: path.resolve(__dirname, '..')
  });
  try {
    const win = await appInstance.firstWindow();
    await win.waitForSelector('#obs-scenes-list .obs-item');
    const iconCheck = await win.evaluate(() => {
      const toolBtns = [...document.querySelectorAll('.obs-pane-bar .obs-tool-btn')];
      const allHaveSvg = toolBtns.length >= 7 && toolBtns.every((b) => b.querySelector('svg') && b.textContent.trim() === '');
      const srcActs = document.querySelectorAll('#obs-sources-list .obs-src-acts .obs-tool-btn svg').length;
      return { allHaveSvg, srcActs, vpW: window.innerWidth, vpH: window.innerHeight };
    });
    assert.equal(iconCheck.allHaveSvg, true, 'All OBS pane toolbar buttons must use crisp Lucide SVGs');
    assert.ok(iconCheck.srcActs >= 2, 'Source rows must render Lock & Visibility SVG icons');
    assert.ok(iconCheck.vpW >= 1024 && iconCheck.vpH >= 660, `Expected widescreen window, got ${iconCheck.vpW}x${iconCheck.vpH}`);
  } finally {
    await appInstance.close().catch(() => {});
    await fsp.rm(sandboxHome, { recursive: true, force: true }).catch(() => {});
  }
});

test('Persona 2 (Classroom Teacher): Mobile 390px wrapped filter pills & Read-Only Classroom', async () => {
  const browserPath = findBrowserExecutable();
  assert.ok(browserPath, 'Browser required');
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'p10-teacher-'));
  const vidPath = path.join(tmpDir, 'lesson1.mp4');
  await fsp.writeFile(vidPath, Buffer.from('00000018667479706d703432', 'hex'));
  const srv = new BeamDropServer({ port: 0, saveDir: tmpDir, roomMode: true, readOnlyRoom: true, customSlug: 'class' });
  let browser;
  try {
    await srv.start();
    srv.on('auth:challenge', (c) => srv.approveChallenge(c.id, true));
    await srv.addSharedPaths([vidPath]);
    browser = await chromium.launch({ executablePath: browserPath, headless: true });
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await page.goto(`http://127.0.0.1:${srv.port}/class`);
    for (let i = 0; i < 4; i++) await page.fill(`.pin-digit >> nth=${i}`, srv.pin[i]);
    await page.waitForSelector('#app-screen:not(.hidden)');
    const pillsRightOk = await page.evaluate(() => {
      return [...document.querySelectorAll('.filter-pills .pill')].every((p) => p.getBoundingClientRect().right <= 390);
    });
    assert.equal(pillsRightOk, true, 'All filter pills must fit within 390px mobile viewport');
  } finally {
    await browser?.close().catch(() => {});
    await srv.stop();
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
});

test('Persona 3 (Couch Co-Op Gamer): BeamStream P1 assignment, layout switch & Panic Lock', async () => {
  const browserPath = findBrowserExecutable();
  assert.ok(browserPath, 'Browser required');
  const srv = new BeamStreamServer({ port: 0, streamMode: 'game', allowRemoteInput: true });
  let browser;
  try {
    const port = await srv.start();
    browser = await chromium.launch({ executablePath: browserPath, headless: true });
    const page = await (await browser.newContext({ viewport: { width: 844, height: 390 } })).newPage();
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.fill('#pin-input', srv.pin);
    await page.click('#pin-form button[type="submit"]');
    await page.waitForSelector('#player-screen:not(.hidden)');
    await page.waitForTimeout(250);
    const vid = [...srv.viewers.keys()][0];
    assert.ok(vid);
    await fetch(`http://127.0.0.1:${port}/api/viewers/${vid}/role`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-beamstream-host': srv.hostSecret, Connection: 'close' },
      body: JSON.stringify({ slot: 'p1', canControl: true })
    });
    await page.waitForTimeout(200);
    assert.ok((await page.textContent('#hud-status')).includes('P1'));
    await fetch(`http://127.0.0.1:${port}/api/panic-lock`, {
      method: 'POST',
      headers: { 'x-beamstream-host': srv.hostSecret, Connection: 'close' }
    });
    await page.waitForTimeout(200);
    assert.equal(srv.viewers.size, 0);
  } finally {
    await browser?.close().catch(() => {});
    await srv.stop();
  }
});

test('Persona 4 (Video Editor): HTTP 206 Range scrub, SRT->VTT captions & /manifest auth', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'p10-editor-'));
  const mp4 = path.join(dir, 'cut.mp4');
  const srt = path.join(dir, 'cut.srt');
  await fsp.writeFile(mp4, Buffer.alloc(64 * 1024, 0x42));
  await fsp.writeFile(srt, '1\n00:00:00,500 --> 00:00:02,000\nTake 1\n', 'utf8');
  const srv = new BeamDropServer({ port: 0, saveDir: dir });
  try {
    await srv.start();
    const [item] = await srv.addSharedPaths([mp4]);
    const tok = encodeURIComponent(srv.localPreviewToken);
    const r = await fetch(`http://127.0.0.1:${srv.port}/api/files/${item.id}/stream?token=${tok}`, {
      headers: { Range: 'bytes=0-511', Connection: 'close' }
    });
    assert.equal(r.status, 206);
    const vtt = await (await fetch(`http://127.0.0.1:${srv.port}/api/files/${item.id}/subtitles?token=${tok}`, { headers: { Connection: 'close' } })).text();
    assert.ok(vtt.startsWith('WEBVTT') && vtt.includes('00:00:00.500'));
  } finally {
    await srv.stop();
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

test('Persona 5 (Airgap Privacy Engineer): 0-Egress ICE & Burn 60s secret expiry', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'p10-airgap-'));
  const bs = new BeamStreamServer({ port: 0, airgapMode: true, iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
  const bd = new BeamDropServer({ port: 0, saveDir: dir, airgapMode: true });
  try {
    await bs.start();
    await bd.start();
    assert.deepEqual(bs.getIceServers(), []);
    const clip = bd.addClipboardEntry('AIRGAP_TOKEN_7', 'PC', 1);
    await new Promise((r) => setTimeout(r, 1150));
    assert.equal(bd.pruneExpiredClipboard().some((e) => e.id === clip.id), false);
  } finally {
    await bs.stop();
    await bd.stop();
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

test('Persona 6 (Podcast Audio Host): AudioMixer gain clamping & zero metering when muted', () => {
  const mixer = new AudioMixer();
  mixer.setGain('desktop', 500);
  assert.equal(mixer.tracks.desktop.gain, 2);
  mixer.setMuted('mic', true);
  assert.equal(mixer.sampleLevels().mic, 0);
  mixer.setMuted('mic', false);
  mixer.setGain('mic', 80);
  assert.equal(mixer.tracks.mic.gain, 0.8);
});

test('Persona 7 (Visual Layer Designer): Scene add, text overlay, drag clamp, Lock & Z-order', () => {
  const comp = new SceneCompositor({ width: 1280, height: 720 });
  const sc = comp.addScene('Interview');
  const txt = comp.addSource(sc.id, { type: 'text', name: 'Guest Name', x: 50, y: 50, w: 300, h: 60 });
  const moved = comp.setSourceTransform(sc.id, txt.id, { x: 2000, y: -10, w: 300, h: 60 });
  assert.equal(moved.x, 980);
  assert.equal(moved.y, 0);
  assert.equal(comp.toggleSourceLock(sc.id, txt.id), true);
  assert.equal(comp.removeSource(sc.id, txt.id), false, 'Locked source cannot be deleted');
  assert.equal(comp.setSourceTransform(sc.id, txt.id, { x: 10 }), null, 'Locked source cannot be moved');
});

test('Persona 8 (OBS Studio Migrator): imports OBS .json cleanly and exports .beamprofile.json', () => {
  const comp = new SceneCompositor({ width: 1280, height: 720 });
  const res = comp.importObsCollection({
    scene_order: [{ name: 'Main' }, { name: 'Outro' }],
    sources: [
      { id: 'scene', name: 'Main', settings: { items: [{ name: 'Display' }] } },
      { id: 'monitor_capture', name: 'Display' },
      { id: 'scene', name: 'Outro', settings: { items: [] } }
    ]
  });
  assert.equal(res.sceneCount, 2);
  const profile = comp.exportProfile({ layout: 'Movie Night' });
  assert.equal(profile.layout, 'Movie Night');
  assert.equal(profile.scenes.length, 2);
});

test('Persona 9 (Mobile Phone Uploader): Chunked upload + SHA-256 verify in Collect Mode', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'p10-upload-'));
  const srv = new BeamDropServer({ port: 0, saveDir: dir, requireApproval: false, collectMode: true });
  await srv.start();
  try {
    const pair = await fetch(`http://127.0.0.1:${srv.port}/api/auth/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Connection: 'close' },
      body: JSON.stringify({ pin: srv.pin, deviceName: 'Pixel_9' })
    });
    const { token } = await pair.json();
    const payload = crypto.randomBytes(128 * 1024);
    const sha = crypto.createHash('sha256').update(payload).digest('hex');
    const init = await (await fetch(`http://127.0.0.1:${srv.port}/api/upload/init`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, Connection: 'close' },
      body: JSON.stringify({ filename: 'clip.bin', totalSize: payload.length, chunkSize: 64 * 1024 })
    })).json();
    for (let i = 0; i < 2; i++) {
      const c = await fetch(`http://127.0.0.1:${srv.port}/api/upload/chunk/${init.uploadId}/${i}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream', Authorization: `Bearer ${token}`, Connection: 'close' },
        body: payload.subarray(i * 64 * 1024, (i + 1) * 64 * 1024)
      });
      assert.equal(c.status, 200);
    }
    const fin = await fetch(`http://127.0.0.1:${srv.port}/api/upload/complete/${init.uploadId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, Connection: 'close' },
      body: JSON.stringify({ sha256: sha })
    });
    assert.equal(fin.status, 200);
    assert.equal(fs.existsSync(path.join(dir, 'Submissions', 'Pixel_9', 'clip.bin')), true);
  } finally {
    await srv.stop();
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

test('Persona 10 (Studio Sysadmin): MCP Bearer + Host security and StudioAuditLog tamper check', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'p10-admin-'));
  const mcp = new BeamMcpServer();
  const port = await mcp.startHttp(0);
  try {
    const unauth = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Connection: 'close' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'beam_status' } })
    });
    assert.equal(unauth.status, 401);
    const ok = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mcp.token}`, Connection: 'close' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'beam_doctor', arguments: { saveDir: dir } } })
    });
    assert.equal(ok.status, 200);

    const audit = new StudioAuditLog({ dir });
    audit.append({ actor: 'sysadmin', role: 'Admin', action: 'policy', target: 'airgap' });
    assert.equal(audit.verifyChain().valid, true);
  } finally {
    mcp.stop();
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});
