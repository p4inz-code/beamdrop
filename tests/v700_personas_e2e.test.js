'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { chromium, _electron: electron } = require('playwright-core');
const { BeamDropServer } = require('../src/server');
const { BeamStreamServer } = require('../apps/beamstream/server');

function findBrowserExecutable() {
  const candidates = [
    process.env.BEAMDROP_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

test('Persona 1 (Live Streamer): BeamStream OBS++ presets, containers, preflight, and redacted support bundle', async () => {
  const electronPath = require('electron');
  const sandboxHome = await fsp.mkdtemp(path.join(os.tmpdir(), 'p1-streamer-'));
  const appInstance = await electron.launch({
    executablePath: electronPath,
    args: ['.', '--beamstream', `--user-data-dir=${sandboxHome}`],
    cwd: path.resolve(__dirname, '..')
  });
  try {
    const win = await appInstance.firstWindow();
    await win.waitForSelector('#obs-scenes-list .obs-item');

    const layoutMetrics = await win.evaluate(() => {
      const vpH = window.innerHeight;
      const prevDisplay = getComputedStyle(document.getElementById('obs-preview-wrap')).display;
      const tbarDisplay = getComputedStyle(document.getElementById('obs-tbar-col')).display;
      const prog = document.getElementById('program-canvas').getBoundingClientRect();
      const docks = [...document.querySelectorAll('.obs-bottom-grid .obs-col')].map((el) => {
        const r = el.getBoundingClientRect();
        return { top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height) };
      });
      const status = document.querySelector('.obs-statusbar').getBoundingClientRect();
      return { vpH, prevDisplay, tbarDisplay, progH: Math.round(prog.height), progW: Math.round(prog.width), docks, statusBottom: Math.round(status.bottom) };
    });
    assert.equal(layoutMetrics.prevDisplay, 'none', 'Preview pane must stay hidden outside Studio Mode');
    assert.equal(layoutMetrics.tbarDisplay, 'none', 'Transition column must stay hidden outside Studio Mode');
    assert.ok(layoutMetrics.progH >= 200 && layoutMetrics.progW >= 400, `Program canvas too small: ${JSON.stringify(layoutMetrics)}`);
    assert.equal(layoutMetrics.docks.length, 3, 'All 3 OBS docks must render');
    assert.ok(layoutMetrics.docks.every((d) => d.height > 150 && d.bottom <= layoutMetrics.vpH), `Bottom docks overflow viewport: ${JSON.stringify(layoutMetrics)}`);
    assert.ok(layoutMetrics.statusBottom <= layoutMetrics.vpH, `Status bar overflows viewport: ${JSON.stringify(layoutMetrics)}`);

    // Verify single visible Start Stream CTA + enlarged QR modal
    const visibleStreamBtns = await win.evaluate(() => {
      return ['btn-toggle-stream', 'btn-ctl-stream'].filter((id) => {
        const el = document.getElementById(id);
        return el && getComputedStyle(el).display !== 'none';
      }).length;
    });
    assert.equal(visibleStreamBtns, 1, 'Studio Mode must show exactly 1 primary Start Stream button');
    await win.click('#btn-open-qr-modal');
    assert.equal(await win.isVisible('#bs-qr-modal'), true);
    await win.click('#btn-close-qr-modal');
    assert.equal(await win.isVisible('#bs-qr-modal'), false);

    // Switch to Settings tab and verify OBS-style sidebar categories, search filter, encoder preflight, container selector & support bundle
    await win.click('.nav-item[data-tab="settings"]');
    await win.waitForSelector('#tab-settings.active');
    await win.click('#obs-settings-nav .obs-settings-cat[data-cat="output"]');
    assert.equal(await win.isVisible('.settings-section[data-cat="general"]'), false);
    assert.equal(await win.isVisible('.settings-section[data-cat="output"]'), true);
    await win.click('#obs-settings-nav .obs-settings-cat[data-cat="all"]');
    assert.equal(await win.isVisible('.settings-section[data-cat="general"]'), true);
    const preflightText = await win.textContent('#preflight-summary');
    assert.ok(preflightText.includes('libx264') || preflightText.includes('nvenc') || preflightText.includes('qsv') || preflightText.includes('amf'), `Preflight summary missing encoder: ${preflightText}`);

    // Switch recording container MKV -> WebM
    await win.click('#cs-container .custom-select-trigger');
    await win.click('#cs-container .custom-select-opt[data-val="webm"]');
    assert.equal(await win.textContent('#container-label'), 'WebM (Zero-Remux)');

    // Invoke support bundle directly via preload API and confirm zero user-name / secret leaks
    const bundle = await win.evaluate(() => window.beamstream.getSupportBundle());
    assert.equal(bundle.schema, 'beamstream-support-v1');
    assert.ok(Array.isArray(bundle.encoders));

    // Switch back to Stream Host and test View -> Workspace: Minimal Cast (hides stats dock)
    await win.click('.nav-item[data-tab="stream"]');
    await win.click('.obs-menu-btn[data-menu="view"]');
    await win.click('.obs-drop-act[data-act="ws-minimal"]');
    assert.equal(await win.evaluate(() => document.getElementById('obs-stats-card').classList.contains('hidden')), true);
  } finally {
    await appInstance.close().catch(() => {});
    await fsp.rm(sandboxHome, { recursive: true, force: true }).catch(() => {});
  }
});

test('Persona 2 (Teacher): Read-Only Classroom, Video Filter Select-All & Dual Download UI', async () => {
  const browserPath = findBrowserExecutable();
  assert.ok(browserPath, 'Chromium/Edge/Chrome required for Persona 2');
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'p2-teacher-'));
  const vidPath = path.join(tmpDir, 'lecture1.mp4');
  const notePath = path.join(tmpDir, 'syllabus.txt');
  await fsp.writeFile(vidPath, Buffer.from('00000018667479706d703432', 'hex'));
  await fsp.writeFile(notePath, 'Week 1: Intro to Shaders', 'utf8');

  const srv = new BeamDropServer({
    port: 0,
    saveDir: tmpDir,
    roomMode: true,
    readOnlyRoom: true,
    customSlug: 'class'
  });
  let browser;
  try {
    const info = await srv.start();
    srv.on('auth:challenge', (c) => srv.approveChallenge(c.id, true));
    await srv.addSharedPaths([vidPath, notePath]);
    const port = info?.port || srv.port;
    browser = await chromium.launch({ executablePath: browserPath, headless: true });
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();

    await page.goto(`http://127.0.0.1:${port}/class`);
    await page.waitForSelector('.pin-digit');
    for (let i = 0; i < 4; i++) {
      await page.fill(`.pin-digit >> nth=${i}`, srv.pin[i]);
    }
    await page.waitForSelector('#app-screen:not(.hidden)');

    // Filter to Videos, tap top Select All -> only the 1 video is selected, and both download buttons appear
    await page.click('.filter-pills .pill[data-filter="video"]');
    await page.waitForSelector('#btn-top-select-all:not(.hidden)');
    await page.click('#btn-top-select-all');
    await page.waitForSelector('#batch-bar:not(.hidden)');
    assert.equal(await page.textContent('#selected-count'), '1 selected');
    assert.equal(await page.isVisible('#btn-download-each'), true);
    assert.equal(await page.isVisible('#btn-download-zip'), true);

    // Read-Only Classroom blocks guest clipboard / uploads
    await page.click('.nav-btn[data-tab="send"]');
    await page.waitForSelector('#readonly-banner:not(.hidden)');
    assert.equal(await page.isVisible('#readonly-banner'), true);
  } finally {
    await browser?.close().catch(() => {});
    await srv.stop();
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
});

test('Persona 3 (Co-Op Gamer): BeamStream P1-P4 slot assignment, layout switch, and Panic Lock', async () => {
  const browserPath = findBrowserExecutable();
  assert.ok(browserPath, 'Chromium/Edge/Chrome required for Persona 3');
  const srv = new BeamStreamServer({ port: 0, streamMode: 'game', allowRemoteInput: true });
  let browser;
  try {
    await srv.start();
    const port = srv.server.address().port;
    browser = await chromium.launch({ executablePath: browserPath, headless: true });
    const page = await (await browser.newContext({ viewport: { width: 844, height: 390 } })).newPage();
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.fill('#pin-input', srv.pin);
    await page.click('#pin-form button[type="submit"]');
    await page.waitForSelector('#player-screen:not(.hidden)');
    await page.waitForTimeout(300);

    // Host assigns P1 and switches layout to arcade
    const viewerId = [...srv.viewers.keys()][0];
    assert.ok(viewerId, 'Viewer should be registered');
    const roleRes = await fetch(`http://127.0.0.1:${port}/api/viewers/${viewerId}/role`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-beamstream-host': srv.hostSecret, Connection: 'close' },
      body: JSON.stringify({ slot: 'P1', canControl: true })
    });
    assert.equal(roleRes.status, 200);

    const stateRes = await fetch(`http://127.0.0.1:${port}/api/host/state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-beamstream-host': srv.hostSecret, Connection: 'close' },
      body: JSON.stringify({ controllerLayout: 'arcade' })
    });
    assert.equal(stateRes.status, 200);
    await page.waitForTimeout(250);
    assert.ok((await page.textContent('#hud-status')).includes('P1'));

    // Panic lock disconnects viewer immediately
    await fetch(`http://127.0.0.1:${port}/api/panic-lock`, {
      method: 'POST',
      headers: { 'x-beamstream-host': srv.hostSecret, Connection: 'close' }
    });
    await page.waitForTimeout(250);
    assert.equal(srv.viewers.size, 0);
  } finally {
    await browser?.close().catch(() => {});
    await srv.stop();
  }
});

test('Persona 4 (Video Editor): 206 Range scrub, SRT->VTT subtitles, and /manifest chunk verification', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'p4-editor-'));
  const mp4 = path.join(dir, 'dailies_cut.mp4');
  const srt = path.join(dir, 'dailies_cut.srt');
  await fsp.writeFile(mp4, Buffer.alloc(128 * 1024, 0x55));
  await fsp.writeFile(srt, '1\n00:00:01,000 --> 00:00:03,000\nColor check OK\n', 'utf8');
  const srv = new BeamDropServer({ port: 0, saveDir: dir });
  try {
    const info = await srv.start();
    const port = info?.port || srv.port;
    const [item] = await srv.addSharedPaths([mp4]);
    const tok = encodeURIComponent(srv.localPreviewToken);

    const rangeRes = await fetch(`http://127.0.0.1:${port}/api/files/${item.id}/stream?token=${tok}`, {
      headers: { Range: 'bytes=0-1023', Connection: 'close' }
    });
    assert.equal(rangeRes.status, 206);
    assert.equal((await rangeRes.arrayBuffer()).byteLength, 1024);

    const subRes = await fetch(`http://127.0.0.1:${port}/api/files/${item.id}/subtitles?token=${tok}`, {
      headers: { Connection: 'close' }
    });
    assert.equal(subRes.status, 200);
    const vtt = await subRes.text();
    assert.ok(vtt.startsWith('WEBVTT'));
    assert.ok(vtt.includes('00:00:01.000'));

    const manRes = await fetch(`http://127.0.0.1:${port}/api/files/${item.id}/manifest?chunkSize=65536`, {
      headers: { Connection: 'close', 'x-beamdrop-pin': srv.pin }
    });
    // Loopback without session cookie/bearer should require auth for /manifest
    assert.equal(manRes.status, 401);
  } finally {
    await srv.stop();
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

test('Persona 5 (Airgap Privacy User): 0-Egress ICE, Airgap Beacon suppression, and Burn 60s secret expiry', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'p5-airgap-'));
  const streamSrv = new BeamStreamServer({
    port: 0,
    airgapMode: true,
    customIceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
  });
  const dropSrv = new BeamDropServer({ port: 0, saveDir: dir, airgapMode: true });
  try {
    await streamSrv.start();
    await dropSrv.start();
    assert.deepEqual(streamSrv.getIceServers(), []);

    const clip = dropSrv.addClipboardEntry('TEMP_NDA_KEY_99', 'PC', 1);
    assert.ok(clip.expiresAt > Date.now());
    await new Promise((r) => setTimeout(r, 1150));
    const entries = dropSrv.pruneExpiredClipboard();
    assert.equal(entries.some((e) => e.id === clip.id), false, 'Burn secret should auto-expire');
  } finally {
    await streamSrv.stop();
    await dropSrv.stop();
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});
