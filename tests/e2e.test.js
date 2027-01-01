'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { chromium, _electron: electron } = require('playwright-core');
const { BeamDropServer } = require('../src/server');
const { SettingsStore } = require('../src/settings');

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

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

test('Mobile Web UI E2E: PIN pairing, 16:9 media cards, search/filter, modal preview, and Enter-to-send clipboard', async (t) => {
  const executablePath = findBrowserExecutable();
  if (!executablePath) {
    t.skip('No Chromium/Edge/Chrome executable found for E2E test');
    return;
  }

  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'beamdrop-e2e-'));
  const saveDir = path.join(tmpRoot, 'saves');
  const cfgDir = path.join(tmpRoot, 'cfg');
  await fsp.mkdir(saveDir, { recursive: true });
  await fsp.mkdir(cfgDir, { recursive: true });

  // Create a 1x1 valid PNG, dummy MP4, dummy MP3, and a text file to share from PC
  const pngPath = path.join(tmpRoot, 'photo.png');
  const mp4Path = path.join(tmpRoot, 'clip.mp4');
  const mp3Path = path.join(tmpRoot, 'track.mp3');
  const txtPath = path.join(tmpRoot, 'notes.txt');
  const tinyPng = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64'
  );
  await fsp.writeFile(pngPath, tinyPng);
  await fsp.writeFile(mp4Path, Buffer.from('00000018667479706d703432', 'hex'));
  await fsp.writeFile(mp3Path, Buffer.from('49443303000000000000', 'hex'));
  await fsp.writeFile(txtPath, 'BeamDrop universal viewer check');

  const settings = new SettingsStore(cfgDir, saveDir);
  await settings.load();
  const server = new BeamDropServer({
    port: 0,
    saveDir,
    settings,
    appVersion: '1.4.0'
  });

  // Auto-approve pairing challenges like the PC host approval prompt
  server.on('auth:challenge', (req) => {
    setTimeout(() => {
      server.approveChallenge(req.id, true);
    }, 50);
  });

  let browser;
  try {
    const port = await server.start();
    await server.addSharedPaths([pngPath, mp4Path, mp3Path, txtPath], 'pc');

    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: ['--no-sandbox', '--disable-gpu']
    });

    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();

    await page.goto(`http://127.0.0.1:${port}`, { waitUntil: 'domcontentloaded' });

    // 1. Enter 4-digit PIN in .pin-digit inputs (4th digit auto-submits pairing)
    const pinDigits = server.pin.split('');
    const pinInputs = page.locator('.pin-digit');
    assert.equal(await pinInputs.count(), 4);
    for (let i = 0; i < 4; i++) {
      await pinInputs.nth(i).fill(pinDigits[i]);
    }

    // Wait for main view to unlock after challenge approval
    await page.waitForSelector('#app-screen:not(.hidden)', { timeout: 10000 });
    await page.waitForSelector('.media-card', { timeout: 10000 });

    // 2. Verify 16:9 media-first cards render all 4 shared files
    const cardCount = await page.locator('.media-card').count();
    assert.equal(cardCount, 4);
    const bannerCount = await page.locator('.media-banner').count();
    assert.equal(bannerCount, 4);

    // 2b. Verify Audio & Text in-app viewers
    await page.click('.media-card button:has-text("Listen")');
    await page.waitForSelector('#audio-modal:not(.hidden)', { timeout: 5000 });
    await page.click('#btn-close-audio');
    await page.waitForSelector('#audio-modal', { state: 'hidden', timeout: 5000 });

    await page.click('.media-card button:has-text("Read")');
    await page.waitForSelector('#text-modal:not(.hidden)', { timeout: 5000 });
    await page.waitForFunction(
      () => document.querySelector('#text-preview')?.textContent?.includes('BeamDrop universal viewer check'),
      { timeout: 5000 }
    );
    await page.click('#btn-close-text');
    await page.waitForSelector('#text-modal', { state: 'hidden', timeout: 5000 });

    // 3. Filter by Image and Search
    await page.click('.pill[data-filter="image"]');
    assert.equal(await page.locator('.media-card').count(), 1);
    assert.ok((await page.locator('.media-card .row-title').first().textContent()).includes('photo.png'));

    // 4. Open Image Preview Modal
    await page.click('.media-card button:has-text("View Image")');
    await page.waitForSelector('#image-modal:not(.hidden)', { timeout: 5000 });
    await page.click('#btn-close-image');
    await page.waitForSelector('#image-modal', { state: 'hidden', timeout: 5000 });

    // Reset filter and test search box
    await page.click('.pill[data-filter="all"]');
    await page.fill('#file-search', 'clip');
    assert.equal(await page.locator('.media-card').count(), 1);
    assert.ok((await page.locator('.media-card .row-title').first().textContent()).includes('clip.mp4'));
    await page.fill('#file-search', '');

    // 5. Switch to Text & Links tab and test Enter-to-send clipboard
    await page.click('.nav-btn[data-tab="clipboard"]');
    await page.waitForSelector('#tab-clipboard.active', { timeout: 5000 });
    await page.fill('#clip-input', 'Hello from Playwright E2E');
    await page.press('#clip-input', 'Enter');

    await page.waitForFunction(
      () => document.querySelector('#clip-list')?.textContent?.includes('Hello from Playwright E2E'),
      { timeout: 5000 }
    );
  } finally {
    if (browser) await browser.close();
    await server.stop();
    await fsp.rm(tmpRoot, { recursive: true, force: true });
  }
});

test('UI Icon & Alignment Audit: Lucide round caps, centered buttons, zero overflow (Desktop & Mobile)', async (t) => {
  const executablePath = findBrowserExecutable();
  if (!executablePath) {
    t.skip('No Chromium/Edge/Chrome executable found for alignment audit');
    return;
  }

  let browser;
  try {
    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: ['--no-sandbox', '--disable-gpu']
    });

    // Audit 1: Desktop Renderer (1240x820)
    const deskCtx = await browser.newContext({ viewport: { width: 1240, height: 820 } });
    const deskPage = await deskCtx.newPage();
    await deskPage.addInitScript(() => {
      window.beamdrop = {
        getState: async () => ({
          url: 'http://192.168.1.10:5050',
          mdnsUrl: 'http://beamdrop.local:5050',
          qrUrl: 'http://192.168.1.10:5050/?q=demo',
          qrDataUrl: 'data:image/png;base64,BEAMQR',
          pin: '1234',
          port: 5050,
          localBaseUrl: 'http://127.0.0.1:5050',
          localPreviewToken: '',
          useHttps: false,
          lanReachable: true,
          vpnDetected: false,
          ffmpegAvailable: false,
          settings: { port: 5050, enableMdns: true, useHttps: false, launchAtLogin: false, ffmpegRemux: false, checkUpdatesOnStartup: true },
          requireApproval: true,
          saveDir: 'C:\\Users\\Demo\\Downloads\\BeamDrop',
          interfaces: [],
          selectedAddress: '192.168.1.10',
          files: [],
          sessions: [],
          trustedDevices: [],
          clipboard: []
        }),
        onStateChanged: (cb) => { window.__triggerState = cb; },
        updateSettings: async (p) => p,
        getWifiQr: async (ssid) => ({ ok: true, dataUrl: `data:image/png;base64,WIFI_${ssid}` }),
        onTransferUpdate: () => {},
        onApprovalRequest: () => {},
        onUpdaterStatus: () => {},
        onUpdaterProgress: () => {}
      };
    });

    const deskPath = 'file:///' + path.resolve(__dirname, '../src/renderer/index.html').replace(/\\/g, '/');
    await deskPage.goto(deskPath, { waitUntil: 'domcontentloaded' });
    await deskPage.waitForTimeout(250);

    const deskAudit = await deskPage.evaluate(() => {
      const issues = [];
      if (document.documentElement.scrollWidth > document.documentElement.clientWidth) {
        issues.push(`Horizontal overflow: ${document.documentElement.scrollWidth} > ${document.documentElement.clientWidth}`);
      }
      for (const svg of document.querySelectorAll('svg')) {
        const rect = svg.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue; // hidden
        if (svg.getAttribute('stroke-linecap') !== 'round' || svg.getAttribute('stroke-linejoin') !== 'round') {
          issues.push(`SVG missing round linecap/linejoin: ${svg.parentElement?.id || svg.parentElement?.className}`);
        }
        const btn = svg.closest('button');
        if (btn) {
          const bRect = btn.getBoundingClientRect();
          const iconCy = rect.top + rect.height / 2;
          const btnCy = bRect.top + bRect.height / 2;
          if (Math.abs(iconCy - btnCy) > 2.5) {
            issues.push(`Vertical misalignment in ${btn.id || btn.className}: diff=${(iconCy - btnCy).toFixed(2)}px`);
          }
          if (btn.classList.contains('win-btn') || btn.classList.contains('btn-icon') || btn.classList.contains('btn-icon-xs')) {
            const iconCx = rect.left + rect.width / 2;
            const btnCx = bRect.left + bRect.width / 2;
            if (Math.abs(iconCx - btnCx) > 2.5) {
              issues.push(`Horizontal misalignment in ${btn.id || btn.className}: diff=${(iconCx - btnCx).toFixed(2)}px`);
            }
          }
        }
      }
      return issues;
    });
    assert.deepEqual(deskAudit, [], `Desktop alignment/icon issues: ${deskAudit.join('; ')}`);

    // v2.0.0 Desktop checks: 256 GB summary, 128 devices Room Mode, Wi-Fi QR mode survives state update
    await deskPage.click('.nav-item[data-view="connect"]');
    await deskPage.waitForTimeout(100);
    const roomLabel = await deskPage.textContent('label[for="chk-room-mode"]');
    assert.ok(roomLabel.includes('128 devices'), `Expected 128 devices in Room Mode label, got: ${roomLabel}`);
    await deskPage.click('#qr-mode-seg .seg-btn[data-qr-mode="wifi"]');
    await deskPage.fill('#wifi-ssid', 'StudioNet');
    await deskPage.click('#btn-gen-wifi-qr');
    await deskPage.waitForTimeout(80);
    const wifiSrcBefore = await deskPage.getAttribute('#qr-img', 'src');
    assert.ok(wifiSrcBefore.includes('WIFI_StudioNet'), `Expected Wi-Fi QR src, got: ${wifiSrcBefore}`);
    await deskPage.evaluate(() => {
      window.__triggerState?.({
        url: 'http://192.168.1.10:5050',
        qrDataUrl: 'data:image/png;base64,BEAMQR_REFRESHED',
        pin: '1234',
        saveDir: 'C:\\Users\\Demo\\Downloads\\BeamDrop',
        interfaces: [],
        files: [],
        sessions: [],
        trustedDevices: [],
        clipboard: []
      });
    });
    const wifiSrcAfter = await deskPage.getAttribute('#qr-img', 'src');
    assert.equal(wifiSrcAfter, wifiSrcBefore, 'Wi-Fi QR should not be overwritten by event:state while in wifi mode');

    // v2.0.2 Desktop checks: Hide IP privacy masking + grouped Settings controls
    await deskPage.evaluate(() => {
      window.__triggerState?.({
        url: 'http://192.168.1.10:5050',
        qrDataUrl: 'data:image/png;base64,BEAMQR_REFRESHED',
        pin: '1234',
        saveDir: 'C:\\Users\\Demo\\Downloads\\BeamDrop',
        settings: { port: 5050, hideIp: true, minimizeToTray: false, notifyOnComplete: false, defaultShareLayout: 'list', deviceName: 'StudioPC' },
        interfaces: [{ name: 'Wi-Fi', address: '192.168.1.10' }],
        selectedAddress: '192.168.1.10',
        files: [],
        sessions: [{ id: 's1', deviceName: 'Pixel 9', ip: '192.168.1.44' }],
        trustedDevices: [],
        clipboard: []
      });
    });
    assert.equal(await deskPage.textContent('#server-url'), 'http://•••.•••.•••.•••:5050');
    assert.equal(await deskPage.getAttribute('#btn-hide-ip', 'aria-pressed'), 'true');
    await deskPage.click('#btn-open-settings');
    await deskPage.waitForSelector('#settings-modal:not(.hidden)');
    assert.equal(await deskPage.inputValue('#set-device-name'), 'StudioPC');
    assert.equal(await deskPage.isChecked('#set-hide-ip'), true);
    assert.equal(await deskPage.isChecked('#set-minimize-tray'), false);
    assert.equal(await deskPage.isChecked('#set-notify-complete'), false);
    await deskPage.click('#dd-locale .custom-select-trigger');
    await deskPage.click('#dd-locale .custom-select-opt[data-val="ar"]');
    await deskPage.check('#set-streamer-mode');
    await deskPage.click('#btn-save-settings');
    await deskPage.waitForSelector('#settings-modal', { state: 'hidden' });

    // Trigger RTL + Streamer Safe Mode state
    await deskPage.evaluate(() => {
      window.__triggerState?.({
        url: 'http://192.168.1.10:5050',
        qrDataUrl: 'data:image/png;base64,BEAMQR_REFRESHED',
        pin: '1234',
        disablePin: true,
        saveDir: 'C:\\Users\\Demo\\Downloads\\BeamDrop',
        settings: { port: 5050, locale: 'ar', streamerMode: true },
        interfaces: [],
        selectedAddress: '192.168.1.10',
        files: [],
        sessions: [],
        trustedDevices: [],
        clipboard: []
      });
    });
    assert.equal(await deskPage.getAttribute('html', 'dir'), 'rtl');
    assert.equal(await deskPage.textContent('#pin-code'), 'QR Only');
    assert.ok((await deskPage.getAttribute('body', 'class')).includes('streamer-mode'));
    // Reset back to LTR for clean subsequent audits
    await deskPage.evaluate(() => {
      window.__triggerState?.({
        url: 'http://192.168.1.10:5050',
        qrDataUrl: 'data:image/png;base64,BEAMQR_REFRESHED',
        pin: '1234',
        saveDir: 'C:\\Users\\Demo\\Downloads\\BeamDrop',
        settings: { port: 5050, locale: 'en', streamerMode: false },
        interfaces: [],
        selectedAddress: '192.168.1.10',
        files: [],
        sessions: [],
        trustedDevices: [],
        clipboard: []
      });
    });

    // Audit 2: Mobile Web UI (390x844)
    const mobCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobPage = await mobCtx.newPage();
    const mobPath = 'file:///' + path.resolve(__dirname, '../src/mobile/index.html').replace(/\\/g, '/');
    await mobPage.goto(mobPath, { waitUntil: 'domcontentloaded' });
    await mobPage.waitForTimeout(200);

    const mobAudit = await mobPage.evaluate(() => {
      const issues = [];
      if (document.documentElement.scrollWidth > document.documentElement.clientWidth) {
        issues.push(`Mobile horizontal overflow: ${document.documentElement.scrollWidth} > ${document.documentElement.clientWidth}`);
      }
      for (const svg of document.querySelectorAll('svg')) {
        const rect = svg.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        if (svg.getAttribute('stroke-linecap') !== 'round' || svg.getAttribute('stroke-linejoin') !== 'round') {
          issues.push(`Mobile SVG missing round linecap/linejoin: ${svg.parentElement?.id || svg.parentElement?.className}`);
        }
      }
      return issues;
    });
    assert.deepEqual(mobAudit, [], `Mobile alignment/icon issues: ${mobAudit.join('; ')}`);

    // Audit 3: Desktop Interactive Controls E2E (4 nav views, Clear History, Wellbeing, Updater, Settings, About)
    let transferCb = null;
    await deskCtx.addInitScript(() => {});
    const e2ePage = await deskCtx.newPage();
    await e2ePage.addInitScript(() => {
      let onTr = null;
      window.__emitTransfer = (t) => onTr && onTr(t);
      window.beamdrop = {
        getState: async () => ({
          url: 'http://192.168.1.10:5050',
          mdnsUrl: 'http://beamdrop.local:5050',
          qrUrl: 'http://192.168.1.10:5050/?q=demo',
          qrDataUrl: 'data:image/png;base64,BEAMQR',
          pin: '1234',
          port: 5050,
          localBaseUrl: 'http://127.0.0.1:5050',
          localPreviewToken: '',
          useHttps: false,
          lanReachable: true,
          wellbeing: {
            ok: true,
            timestamp: Date.now(),
            lanReachable: true,
            mdnsEnabled: true,
            server: { ok: true, port: 5050, https: false, activeSessions: 0, maxSessions: 64 },
            storage: { ok: true, writable: true, lowDisk: false, freeBytes: 100 * 1024 ** 3 },
            uploads: { ok: true, active: 0, max: 16 },
            ffmpeg: { available: false },
            memory: { rssMb: 42 }
          },
          vpnDetected: false,
          ffmpegAvailable: false,
          settings: { port: 5050, enableMdns: true, useHttps: false, launchAtLogin: false, ffmpegRemux: false, checkUpdatesOnStartup: true, clearOnQuit: false },
          requireApproval: true,
          roomMode: false,
          platform: 'win32',
          saveDir: 'C:\\Users\\Demo\\Downloads\\BeamDrop',
          interfaces: [{ name: 'Wi-Fi', address: '192.168.1.10', isUsbTether: false }],
          selectedAddress: '192.168.1.10',
          files: [],
          sessions: [],
          trustedDevices: [],
          clipboard: []
        }),
        getWellbeing: async () => ({
          ok: true,
          timestamp: Date.now(),
          lanReachable: true,
          mdnsEnabled: true,
          server: { ok: true, port: 5050, https: false, activeSessions: 0, maxSessions: 64 },
          storage: { ok: true, writable: true, lowDisk: false, freeBytes: 100 * 1024 ** 3 },
          uploads: { ok: true, active: 0, max: 16 },
          ffmpeg: { available: false },
          memory: { rssMb: 42 }
        }),
        checkUpdates: async () => ({ state: 'up-to-date' }),
        updateSettings: async (p) => p,
        onStateChanged: () => {},
        onFilesChanged: () => {},
        onSessionsChanged: () => {},
        onClipboardChanged: () => {},
        onTransferUpdate: (cb) => { onTr = cb; },
        onAuthChallenge: () => {},
        onUpdaterStatus: () => {},
        onUpdaterProgress: () => {}
      };
    });
    await e2ePage.goto(deskPath, { waitUntil: 'domcontentloaded' });
    await e2ePage.waitForTimeout(200);

    // Emit completed + cancelled transfers, switch to Transfers, and click Clear History
    await e2ePage.evaluate(() => {
      window.__emitTransfer({ id: 't1', direction: 'download', filename: 'clip.mp4', status: 'completed', percent: 100, totalSize: 1048576 });
      window.__emitTransfer({ id: 't2', direction: 'upload', filename: 'aborted.mov', status: 'cancelled', percent: 40, receivedBytes: 400, totalSize: 1000 });
    });
    await e2ePage.click('.nav-item[data-view="transfers"]');
    await e2ePage.waitForSelector('#view-transfers.active');
    assert.equal(await e2ePage.locator('#transfers-list .item-row').count(), 2);

    await e2ePage.click('#btn-clear-transfers');
    assert.equal(await e2ePage.locator('#transfers-list .item-row').count(), 0);
    assert.equal(await e2ePage.locator('#nav-transfers-count').textContent(), '0');

    // Open & close System Wellbeing via titlebar badge + backdrop click
    await e2ePage.click('#lan-status-badge');
    await e2ePage.waitForSelector('#wellbeing-modal:not(.hidden)');
    assert.equal(await e2ePage.locator('#wellbeing-grid .wellbeing-row').count(), 6);
    await e2ePage.click('#wellbeing-modal', { position: { x: 10, y: 10 } });
    await e2ePage.waitForSelector('#wellbeing-modal', { state: 'hidden' });

    // Open & close About, Settings, and Software Update modals
    await e2ePage.click('#btn-open-help');
    await e2ePage.waitForSelector('#help-modal:not(.hidden)');
    await e2ePage.click('#btn-close-help');
    await e2ePage.waitForSelector('#help-modal', { state: 'hidden' });

    await e2ePage.click('#btn-open-settings');
    await e2ePage.waitForSelector('#settings-modal:not(.hidden)');
    await e2ePage.click('#btn-close-settings');
    await e2ePage.waitForSelector('#settings-modal', { state: 'hidden' });

    await e2ePage.click('#btn-open-updater');
    await e2ePage.waitForSelector('#updater-modal:not(.hidden)');
    await e2ePage.click('#btn-close-updater');
    await e2ePage.waitForSelector('#updater-modal', { state: 'hidden' });
  } finally {
    if (browser) await browser.close();
  }
});

test('Custom Option B Installer E2E: full user setup flow in isolated sandbox', { timeout: 60000 }, async (t) => {
  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'beamdrop-installer-sandbox-'));
  t.after(async () => {
    await fsp.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
  });

  const srcDir = path.join(tmpRoot, 'payload');
  const destDir = path.join(tmpRoot, 'Installed', 'BeamDrop Sandbox App');
  await fsp.mkdir(path.join(srcDir, 'resources'), { recursive: true });
  await fsp.writeFile(path.join(srcDir, 'BeamDrop.exe'), 'MZ-SANDBOX-BINARY');
  await fsp.writeFile(path.join(srcDir, 'resources', 'app.asar'), 'ASAR-SANDBOX-PAYLOAD');

  const electronBin = require('electron');
  const appInstance = await electron.launch({
    executablePath: electronBin,
    args: ['.', '--installer-mode'],
    cwd: path.resolve(__dirname, '..'),
    timeout: 25000,
    env: {
      ...process.env,
      BEAMDROP_INSTALL_SANDBOX: '1',
      BEAMDROP_INSTALL_SOURCE: srcDir,
      BEAMDROP_INSTALL_DIR: destDir
    }
  });

  try {
    const win = await appInstance.firstWindow();
    await win.waitForSelector('#step-1.active');
    assert.ok((await win.textContent('#h-step-1')).includes('Install Beam Suite '));
    await win.click('.suite-card[data-suite="stream"]');
    assert.ok((await win.textContent('#h-step-1')).includes('Install BeamStream '));
    await win.click('.suite-card[data-suite="both"]');
    assert.ok((await win.textContent('#h-step-1')).includes('Install Beam Suite '));

    await win.click('#btn-secondary'); // Customize
    await win.waitForSelector('#step-2.active');
    assert.equal(await win.inputValue('#install-dir'), destDir);

    // Negative path: invalid characters -> error banner -> Back recovers to Step 2
    await win.fill('#install-dir', 'C:\\Invalid|Path*Test');
    await win.click('#btn-primary'); // Install
    await win.waitForSelector('#install-error.show', { timeout: 5000 });
    assert.ok((await win.textContent('#install-error')).includes('invalid path characters'));
    await win.click('#btn-back');
    await win.waitForSelector('#step-2.active');

    // Valid spaced path -> succeeds
    await win.fill('#install-dir', destDir);
    await win.click('#btn-primary'); // Install
    await win.waitForSelector('#step-4.active', { timeout: 15000 });
    const summaryText = await win.textContent('#ready-summary');
    assert.ok(summaryText.includes(destDir));
    assert.ok(summaryText.includes('Settings & trusted devices preserved'));

    assert.equal(await fsp.readFile(path.join(destDir, 'BeamDrop.exe'), 'utf8'), 'MZ-SANDBOX-BINARY');
    assert.equal(await fsp.readFile(path.join(destDir, 'resources', 'app.asar'), 'utf8'), 'ASAR-SANDBOX-PAYLOAD');
    const uninst = await fsp.readFile(path.join(destDir, 'Uninstall.cmd'), 'utf8');
    assert.ok(uninst.includes('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\BeamDrop'));
    assert.ok(uninst.includes(`rmdir /s /q "${destDir}"`));

    await win.click('#btn-primary').catch((e) => {
      if (!/closed/i.test(String(e))) throw e;
    }); // Finish (app.quit closes window)
  } finally {
    await appInstance.close().catch(() => {});
  }
});

test('E2E v3.1.0: Mobile Live/Polling sync pill, accessible viewport, guest attribution, & zero overflow', async (t) => {
  const exe = findBrowserExecutable();
  if (!exe) {
    t.skip('No Chromium/Edge binary available for E2E mobile check');
    return;
  }

  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'beamdrop-e2e-v31-'));
  const server = new BeamDropServer({
    port: 0,
    host: '127.0.0.1',
    saveDir: path.join(tmpRoot, 'save'),
    pin: '3100',
    requireApproval: false
  });
  await server.init();
  const port = await server.start();
  t.after(async () => {
    await server.stop();
    await fsp.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
  });

  const browser = await chromium.launch({ executablePath: exe });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto(`http://127.0.0.1:${port}/`);
  const viewportMeta = await page.getAttribute('meta[name="viewport"]', 'content');
  assert.ok(!viewportMeta.includes('user-scalable=no'), 'Mobile viewport must allow pinch zoom');

  // Pair via 4-digit PIN
  const digits = page.locator('.pin-digit');
  await digits.nth(0).fill('3');
  await digits.nth(1).fill('1');
  await digits.nth(2).fill('0');
  await digits.nth(3).fill('0');

  await page.waitForSelector('#app-screen:not(.hidden)');
  assert.equal(await page.textContent('#sync-pill'), 'Live');
  assert.ok((await page.textContent('.guest-attr')).includes('BeamDrop'));

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert.equal(overflow, false, 'Mobile 390px view must have zero horizontal overflow');
  assert.deepEqual(errors, []);
});

test('E2E Claim Proof: Live .risky-badge, Burn 60s default mask + Reveal, & WS->Polling (3s) fallback', async (t) => {
  const exe = findBrowserExecutable();
  if (!exe) {
    t.skip('No Chromium/Edge binary available');
    return;
  }

  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'beamdrop-e2e-claims-'));
  const saveDir = path.join(tmpRoot, 'save');
  const server = new BeamDropServer({
    port: 0,
    host: '127.0.0.1',
    saveDir,
    pin: '6161',
    requireApproval: false
  });
  await server.init();
  const port = await server.start();
  t.after(async () => {
    await server.stop();
    await fsp.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
  });

  // Pair normally first, then simulate real /ws outage on server to prove HTTP Polling (3s) fallback
  const browser = await chromium.launch({ executablePath: exe });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });

  await page.goto(`http://127.0.0.1:${port}/`);
  const digits = page.locator('.pin-digit');
  await digits.nth(0).fill('6');
  await digits.nth(1).fill('1');
  await digits.nth(2).fill('6');
  await digits.nth(3).fill('1');
  await page.waitForSelector('#app-screen:not(.hidden)');

  // Kill active WS & block future WS upgrades on server -> triggers 4s watchdog -> Polling (3s)
  server.httpServer.removeAllListeners('upgrade');
  server.httpServer.on('upgrade', (_req, sock) => sock.destroy());
  for (const c of server.wsClients) c.terminate();

  await page.waitForFunction(() => document.getElementById('sync-pill')?.textContent === 'Polling (3s)', null, { timeout: 9000 });

  // Stage a risky .ps1 file on PC while WS is down -> prove Polling picks it up & renders Executable badge
  const riskyPath = path.join(saveDir, 'install_tool.ps1');
  await fsp.writeFile(riskyPath, 'Write-Host "test"');
  await server.addSharedPaths([riskyPath], 'pc');

  await page.waitForSelector('.risky-badge', { timeout: 6000 });
  assert.equal(await page.textContent('.risky-badge'), 'Executable');

  // Prove Burn 60s secret stays masked until clicked Reveal
  await page.click('.nav-btn[data-tab="clipboard"]');
  await page.check('#chk-mob-burn');
  await page.fill('#clip-input', 'SECRET_KEY_9911');
  await page.click('#btn-send-clip');
  await page.waitForSelector('#clip-list .card-row');
  const maskedText = await page.textContent('#clip-list .card-row .row-title');
  assert.ok(maskedText.includes('Protected'), `Expected masked secret, got: ${maskedText}`);
  await page.click('#clip-list .card-row button:has-text("Reveal")');
  const revealedText = await page.textContent('#clip-list .card-row .row-title');
  assert.equal(revealedText, 'SECRET_KEY_9911');
});

test('E2E v3.2.0: 12-language live switcher, Arabic RTL, Settings stay English, and Capture Shield', async () => {
  const electronBin = require('electron');
  const tmpPortable = await fsp.mkdtemp(path.join(os.tmpdir(), 'bd-e2e-v320-'));
  const appDataDir = path.join(tmpPortable, 'appdata');
  await fsp.mkdir(appDataDir, { recursive: true });
  const appInst = await electron.launch({
    executablePath: electronBin,
    args: ['.'],
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, APPDATA: appDataDir, BEAMDROP_USER_DATA: appDataDir, BEAMDROP_PORT: '0' }
  });

  try {
    const win = await appInst.firstWindow();
    await win.waitForSelector('#dd-header-locale .custom-select-trigger');

    // Switch through key locales via prominent custom header dropdown
    for (const [loc, expectedDir, expectedShare] of [
      ['es', 'ltr', 'Compartir'],
      ['hi', 'ltr', 'शेयर'],
      ['ar', 'rtl', 'مشاركة'],
      ['ja', 'ltr', '共有'],
      ['zh', 'ltr', '分享'],
      ['en', 'ltr', 'Share']
    ]) {
      await win.click('#dd-header-locale .custom-select-trigger');
      await win.click(`#dd-header-locale .custom-select-opt[data-val="${loc}"]`);
      await win.waitForFunction((l) => document.documentElement.lang === l, loc, { timeout: 4000 });
      assert.equal(await win.evaluate(() => document.documentElement.dir), expectedDir);
      const shareLbl = await win.textContent('.nav-item[data-view="share"] .nav-label');
      assert.equal(shareLbl, expectedShare);
    }

    // Verify Settings modal stays in English
    await win.click('#btn-open-settings');
    await win.waitForSelector('#settings-modal:not(.hidden)');
    assert.ok((await win.textContent('#settings-modal')).includes('Hide IP Address'));
    await win.click('#btn-close-settings');
    await win.waitForSelector('#settings-modal.hidden', { state: 'attached', timeout: 4000 });

    // Toggle Hide IP -> Capture Shield: ON badge appears
    await win.click('#btn-hide-ip');
    await win.waitForSelector('#capture-shield-badge:not(.hidden)', { timeout: 8000 });
    assert.equal(await win.textContent('#capture-shield-badge'), 'Capture Shield: ON');

    // v3.3.0 Creator Preset + Settings UX + QR/PIN Eye + Allow Screen Capture check
    await win.click('.nav-item[data-view="connect"]');
    await win.waitForSelector('button[data-preset="streamer"]');
    await win.click('#btn-qr-eye');
    assert.equal(await win.getAttribute('#btn-qr-eye', 'aria-pressed'), 'true');
    assert.ok(await win.evaluate(() => document.getElementById('qr-img').classList.contains('qr-blurred')));
    await win.click('#btn-qr-eye');
    assert.equal(await win.getAttribute('#btn-qr-eye', 'aria-pressed'), 'false');

    await win.click('#btn-pin-eye');
    assert.equal(await win.textContent('#pin-code'), '••••');
    await win.click('#btn-pin-eye');

    await win.click('button[data-preset="streamer"]');
    await win.click('#btn-open-settings');
    await win.waitForSelector('#settings-modal:not(.hidden)');
    assert.equal(await win.inputValue('#set-custom-slug'), 'live');
    assert.equal(await win.inputValue('#set-room-title'), 'Stream Drops');
    assert.ok((await win.textContent('#settings-modal')).includes('Masks LAN IPs in UI and turns Capture Shield ON'));
    await win.click('#set-allow-capture');
    await win.click('#btn-save-settings');
    await win.waitForSelector('#capture-shield-badge.hidden', { state: 'attached', timeout: 4000 });
  } finally {
    await appInst.close().catch(() => {});
    await fsp.rm(tmpPortable, { recursive: true, force: true }).catch(() => {});
  }
});

test('v4.0.2 Gate: Accent swatches render under CSP and active transfer ETA/bytes never show undefined', async (t) => {
  const executablePath = findBrowserExecutable();
  if (!executablePath) {
    t.skip('No Chromium/Edge/Chrome executable found');
    return;
  }
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1240, height: 820 } });
    await page.addInitScript(() => {
      let onTr = null;
      window.__emitTransfer = (tr) => onTr && onTr(tr);
      window.beamdrop = {
        getState: async () => ({
          url: 'http://192.168.1.10:5050',
          mdnsUrl: 'http://beamdrop.local:5050',
          qrUrl: 'http://192.168.1.10:5050',
          qrDataUrl: '',
          pin: '1234',
          port: 5050,
          localBaseUrl: 'http://127.0.0.1:5050',
          localPreviewToken: '',
          useHttps: false,
          lanReachable: true,
          settings: { port: 5050, theme: 'dark', accentColor: 'blue', uiDensity: 'comfortable' },
          interfaces: [{ name: 'Wi-Fi', address: '192.168.1.10', isUsbTether: false }],
          selectedAddress: '192.168.1.10',
          files: [],
          sessions: [],
          trustedDevices: [],
          clipboard: []
        }),
        getWellbeing: async () => ({ ok: true }),
        checkUpdates: async () => ({ state: 'up-to-date' }),
        updateSettings: async (x) => x,
        onStateChanged: () => {},
        onFilesChanged: () => {},
        onSessionsChanged: () => {},
        onClipboardChanged: () => {},
        onTransferUpdate: (cb) => { onTr = cb; },
        onAuthChallenge: () => {},
        onUpdaterStatus: () => {},
        onUpdaterProgress: () => {}
      };
    });
    const deskPath = 'file:///' + path.resolve(__dirname, '../src/renderer/index.html').replace(/\\/g, '/');
    await page.goto(deskPath, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(250);

    // 1. Verify accent swatches have non-transparent backgrounds under strict CSP
    await page.click('#btn-open-settings');
    await page.waitForSelector('#settings-modal:not(.hidden)');
    const swatchBgs = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('#accent-swatches .accent-swatch')).map((el) => {
        return getComputedStyle(el).backgroundColor;
      });
    });
    assert.equal(swatchBgs.length, 5);
    for (const bg of swatchBgs) {
      assert.notEqual(bg, 'rgba(0, 0, 0, 0)', `Accent swatch has transparent background under CSP: ${bg}`);
    }
    await page.click('#btn-close-settings');

    // 2. Verify active transfer with missing etaSec / receivedBytes never renders "undefined" or "0 B" when percent > 0
    await page.evaluate(() => {
      window.__emitTransfer({ id: 'tr-eta', direction: 'download', filename: 'clip.mp4', status: 'active', percent: 68, speedBps: 52428800, totalSize: 4284000000 });
    });
    await page.click('.nav-item[data-view="transfers"]');
    await page.waitForSelector('#transfers-list .item-sub');
    const subTxt = await page.textContent('#transfers-list .item-sub');
    assert.ok(!subTxt.includes('undefined'), `Transfer text must not contain undefined: ${subTxt}`);
    assert.ok(!subTxt.startsWith('68% · 0 B /'), `Transfer bytes should not show 0 B at 68%: ${subTxt}`);
  } finally {
    await browser.close();
  }
});

test('BeamStream Strict UI, Layout & OBS Controls E2E in isolated Electron sandbox', async () => {
  const electronPath = require('electron');
  const sandboxHome = await fsp.mkdtemp(path.join(os.tmpdir(), 'beamstream-e2e-'));
  const appInstance = await electron.launch({
    executablePath: electronPath,
    args: ['.', '--beamstream', `--user-data-dir=${sandboxHome}`],
    cwd: path.resolve(__dirname, '..')
  });
  const errors = [];
  try {
    const win = await appInstance.firstWindow();
    win.on('pageerror', (err) => errors.push(err.message));
    await win.waitForSelector('#obs-studio-dock');
    await win.waitForSelector('#program-canvas');
    await win.waitForSelector('#obs-scenes-list .obs-item');

    const layoutAudit = await win.evaluate(() => {
      const overflowX = document.documentElement.scrollWidth > window.innerWidth;
      const canvasRect = document.getElementById('program-canvas').getBoundingClientRect();
      const dockCols = Array.from(document.querySelectorAll('.obs-three-docks .obs-col')).map((el) => {
        const r = el.getBoundingClientRect();
        return { width: r.width, height: r.height, left: r.left, right: r.right };
      });
      const overlaps = [];
      for (let i = 0; i < dockCols.length - 1; i++) {
        if (dockCols[i].right > dockCols[i + 1].left + 1) {
          overlaps.push([i, i + 1]);
        }
      }
      return { overflowX, canvasW: canvasRect.width, canvasH: canvasRect.height, dockCount: dockCols.length, dockCols, overlaps };
    });

    assert.equal(layoutAudit.overflowX, false, 'BeamStream has horizontal overflow');
    assert.ok(layoutAudit.canvasW >= 300 && layoutAudit.canvasH >= 180, `Program canvas too small: ${layoutAudit.canvasW}x${layoutAudit.canvasH}`);
    assert.equal(layoutAudit.dockCount, 3, 'Expected 3 roomy bottom OBS docks');
    assert.equal(layoutAudit.overlaps.length, 0, `Dock columns overlap: ${JSON.stringify(layoutAudit.overlaps)}`);

    // Interactive controls: Dual Preview toggle, Add Scene, Add Text Overlay, Mute Desktop, and Tab Switching
    await win.click('#btn-ctl-dual');
    assert.equal(await win.evaluate(() => !document.getElementById('obs-preview-wrap').classList.contains('hidden')), true);

    const beforeScenes = await win.locator('#obs-scenes-list .obs-item').count();
    await win.click('#btn-add-scene');
    assert.equal(await win.locator('#obs-scenes-list .obs-item').count(), beforeScenes + 1);

    const beforeSources = await win.locator('#obs-sources-list .obs-item').count();
    await win.click('#btn-add-text-src');
    assert.equal(await win.locator('#obs-sources-list .obs-item').count(), beforeSources + 1);
    assert.equal(await win.evaluate(() => !document.getElementById('insp-text-group').classList.contains('hidden')), true);
    await win.fill('#insp-text-input', 'ROAD TO RADIANT');
    await win.fill('#insp-font-size', '44');
    await win.click('#btn-font-inc');
    assert.equal(await win.inputValue('#insp-font-size'), '48');
    await win.click('#cs-insp-bg .custom-select-trigger');
    await win.click('#cs-insp-bg [data-val="transparent"]');

    // Top-bar Mask dropdown must open downward (not clipped above)
    await win.click('#cs-insp-mask .custom-select-trigger');
    const maskDrop = await win.evaluate(() => {
      const trig = document.querySelector('#cs-insp-mask .custom-select-trigger').getBoundingClientRect();
      const menu = document.querySelector('#cs-insp-mask .custom-select-menu').getBoundingClientRect();
      return { trigBottom: trig.bottom, menuTop: menu.top, menuH: menu.height };
    });
    assert.ok(maskDrop.menuTop >= maskDrop.trigBottom - 2 && maskDrop.menuH > 40, `Mask dropdown opened upward/clipped: ${JSON.stringify(maskDrop)}`);
    await win.click('#cs-insp-mask [data-val="none"]');

    // Simple Mode keeps Program Canvas visible while hiding bottom 3-dock rack; Window -> Reset Workspace restores it
    await win.click('#btn-studio-toggle');
    const simpleCheck = await win.evaluate(() => ({
      progH: document.getElementById('program-canvas').getBoundingClientRect().height,
      isSimple: document.getElementById('obs-studio-dock').classList.contains('simple-mode')
    }));
    assert.ok(simpleCheck.isSimple && simpleCheck.progH > 150, `Simple mode hid preview: ${JSON.stringify(simpleCheck)}`);
    await win.click('[data-menu="window"]');
    const zCheck = await win.evaluate(() => ({
      menubarZ: Number(getComputedStyle(document.getElementById('obs-menubar')).zIndex || 0),
      menuDropZ: Number(getComputedStyle(document.getElementById('menu-window')).zIndex || 0),
      inspZ: Number(getComputedStyle(document.getElementById('obs-inspector-bar')).zIndex || 0)
    }));
    assert.ok(zCheck.menubarZ > zCheck.inspZ && zCheck.menuDropZ > zCheck.inspZ, `Menubar z-index below inspector: ${JSON.stringify(zCheck)}`);
    await win.click('[data-act="ws-save"]');
    await win.click('[data-menu="window"]');
    await win.click('[data-act="ws-reset"]');
    assert.equal(await win.evaluate(() => document.getElementById('obs-studio-dock').classList.contains('simple-mode')), false);
    await win.click('#btn-top-pick-capture');
    assert.equal(await win.evaluate(() => !document.getElementById('bs-capture-modal').classList.contains('hidden')), true);
    await win.click('#btn-close-capture-modal');
    const inspClip = await win.evaluate(() => {
      const r = document.getElementById('obs-inspector-bar').getBoundingClientRect();
      return { top: r.top, height: r.height, scrollTop: document.querySelector('.main-canvas').scrollTop };
    });
    assert.ok(inspClip.top >= 0 && inspClip.height >= 24 && inspClip.scrollTop === 0, `Inspector clipped/scrolled: ${JSON.stringify(inspClip)}`);

    await win.click('#btn-add-widget-src');
    assert.equal(await win.locator('#obs-sources-list .obs-item').count(), beforeSources + 2);

    // Verify Crop + HDR Tone-Map inspector controls exist and toggle cleanly
    await win.click('#btn-insp-crop');
    assert.equal(await win.evaluate(() => document.getElementById('btn-insp-crop').classList.contains('active')), true);
    await win.click('#btn-insp-crop');
    await win.click('#btn-insp-hdr');
    assert.equal(await win.evaluate(() => document.getElementById('btn-insp-hdr').classList.contains('active')), true);

    // Viewers tab #cs-layout dropdown must open downward and NEVER overlap #qr-chip
    await win.click('.nav-item[data-tab="viewers"]');
    await win.click('#cs-layout .custom-select-trigger');
    const viewersDrop = await win.evaluate(() => {
      const qr = document.querySelector('.qr-caption')?.parentElement?.getBoundingClientRect();
      const menu = document.querySelector('#cs-layout .custom-select-menu').getBoundingClientRect();
      return { qrBottom: qr?.bottom || 0, menuTop: menu.top, menuH: menu.height };
    });
    assert.ok(viewersDrop.qrBottom > 0 && viewersDrop.menuTop >= viewersDrop.qrBottom - 1 && viewersDrop.menuH > 40, `Viewers dropdown overlapped Scan to Watch: ${JSON.stringify(viewersDrop)}`);
    await win.click('#cs-layout .custom-select-trigger');
    await win.click('.nav-item[data-tab="stream"]');

    // Real-user modal capture picker, 9:16 safe-zone, multiview, and audio auto-ducking
    await win.click('#btn-pick-capture');
    assert.equal(await win.evaluate(() => !document.getElementById('bs-capture-modal').classList.contains('hidden')), true);
    await win.click('#btn-close-capture-modal');
    assert.equal(await win.evaluate(() => document.getElementById('bs-capture-modal').classList.contains('hidden')), true);

    await win.click('#btn-insp-safe916');
    assert.equal(await win.evaluate(() => document.getElementById('btn-insp-safe916').classList.contains('active')), true);

    await win.click('#btn-open-multiview');
    assert.ok(await win.locator('#multiview-grid .multiview-tile').count() >= 3);
    await win.click('#btn-close-multiview');

    await win.click('#btn-audio-duck');
    assert.equal(await win.evaluate(() => document.getElementById('btn-audio-duck').classList.contains('active')), true);

    // Pro-streamer context menu duplicate + Mark Highlight + Ctrl+2 hotkey scene switch
    await win.click('#program-canvas', { button: 'right' });
    assert.equal(await win.evaluate(() => !document.getElementById('obs-context-menu').classList.contains('hidden')), true);
    const beforeDup = await win.locator('#obs-sources-list .obs-item').count();
    await win.click('[data-ctx="dup"]');
    assert.equal(await win.locator('#obs-sources-list .obs-item').count(), beforeDup + 1);
    await win.click('#btn-mark-highlight');
    await win.keyboard.press('Control+2');
    assert.equal(await win.evaluate(() => document.querySelectorAll('#obs-scenes-list .obs-item')[1]?.classList.contains('active')), true);

    await win.click('#btn-mute-desktop');
    assert.equal(await win.textContent('#btn-mute-desktop'), 'Muted');

    for (const tab of ['viewers', 'sdk', 'settings', 'stream']) {
      await win.click(`.nav-item[data-tab="${tab}"]`);
      assert.equal(await win.evaluate((t) => document.getElementById(`tab-${t}`).classList.contains('active'), tab), true);
    }

    assert.equal(errors.length, 0, `Unexpected page errors: ${errors.join('; ')}`);
  } finally {
    await appInstance.close().catch(() => {});
    await fsp.rm(sandboxHome, { recursive: true, force: true }).catch(() => {});
  }
});

test('Multi-Audience E2E: Phone (390x844), Tablet (768x1024), and Other PC (1280x800) watch live, P1 controller, chat & Theater Mode', { timeout: 60000 }, async (t) => {
  const executablePath = findBrowserExecutable();
  if (!executablePath) {
    t.skip('No Chromium/Edge/Chrome executable found for E2E test');
    return;
  }
  const { BeamStreamServer } = require('../apps/beamstream/server');
  const srv = new BeamStreamServer({ port: 0, pin: '4242', airgapMode: true });
  let browser = null;
  try {
    await srv.start();
    const baseUrl = `http://127.0.0.1:${srv.port}`;
    const headers = { 'x-beamstream-host': srv.hostSecret, 'content-type': 'application/json' };
    await fetch(`${baseUrl}/api/host/state`, { method: 'POST', headers, body: JSON.stringify({ active: true, bitrateMbps: 0, quality: 'native' }) });
    browser = await chromium.launch({ executablePath, headless: true });
    const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const tabletCtx = await browser.newContext({ viewport: { width: 768, height: 1024 }, hasTouch: true });
    const pcCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });

    const phone = await phoneCtx.newPage();
    const tablet = await tabletCtx.newPage();
    const otherPc = await pcCtx.newPage();

    for (const [page, name] of [[phone, 'Phone P1'], [tablet, 'iPad SecondScreen'], [otherPc, 'Studio PC 2']]) {
      await page.goto(`${baseUrl}/stream`, { waitUntil: 'domcontentloaded' });
      await page.fill('#label-input', name);
      await page.fill('#pin-input', '4242');
      await page.click('#pin-form button[type="submit"]');
      await page.waitForSelector('#player-screen:not(.hidden)', { timeout: 10000 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      assert.equal(overflow, false, `${name} had horizontal overflow`);
    }

    // Assign Phone to P1 controller & test all 5 controller layouts on 390x844
    const viewersRes = await fetch(`${baseUrl}/api/viewers`, { headers }).then((r) => r.json());
    assert.equal(viewersRes.viewers.length, 3, 'All 3 audience devices should be connected');
    const phoneViewer = viewersRes.viewers.find((v) => v.label === 'Phone P1');
    await fetch(`${baseUrl}/api/viewers/${phoneViewer.id}/role`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ slot: 'P1', canControl: true })
    });
    await phone.click('#btn-sidebar-toggle');
    await phone.waitForSelector('#viewer-sidebar:not(.hidden)', { timeout: 5000 });
    await phone.waitForSelector('#layout-bar:not(.hidden)', { timeout: 5000 });
    for (const layout of ['gamepad', 'arcade', 'racing', 'touchpad', 'buzzer']) {
      await phone.click(`#layout-bar [data-layout="${layout}"]`);
      const padOk = await phone.evaluate((l) => {
        const el = document.getElementById(`pad-${l}`);
        return el && !el.classList.contains('hidden') && document.documentElement.scrollWidth <= window.innerWidth;
      }, layout);
      assert.equal(padOk, true, `Phone 390px layout ${layout} failed or overflowed`);
    }
    await phone.click('#btn-close-sidebar');

    // Live chat from Phone -> received on Tablet + Theater keyboard shortcut on Other PC
    await phone.click('#btn-chat');
    await phone.fill('#viewer-chat-input', 'Hype from phone!');
    await phone.click('#btn-viewer-chat-send');
    await tablet.click('#btn-chat');
    await tablet.waitForFunction(() => document.getElementById('viewer-chat-log')?.textContent?.includes('Hype from phone!'), null, { timeout: 5000 });

    await otherPc.keyboard.press('t');
    assert.equal(await otherPc.evaluate(() => document.body.classList.contains('theater')), true);

    const health = await fetch(`${baseUrl}/api/stream/health`, { headers }).then((r) => r.json());
    assert.equal(health.activeViewers, 3);
    assert.ok(health.slotsUsed.includes('P1'));
  } finally {
    await browser?.close().catch(() => {});
    await srv.stop().catch(() => {});
  }
});
