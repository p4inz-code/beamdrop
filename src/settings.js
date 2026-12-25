// BeamDrop — Copyright (C) 2026 Atharva Patil (p4inz-code) | https://github.com/p4inz-code/beamdrop
// Licensed under GNU GPL-3.0-or-later. See LICENSE and NOTICE for details.

const fsp = require('fs/promises');
const path = require('path');
const os = require('os');

const DEFAULT_SETTINGS = {
  port: 5050,
  saveDir: path.join(os.homedir(), 'Downloads', 'BeamDrop'),
  theme: 'dark',
  accentColor: 'blue',
  uiDensity: 'comfortable',
  requireApproval: true,
  useHttps: false,
  enableMdns: true,
  launchAtLogin: false,
  maxConcurrentTransfers: 2,
  ffmpegRemux: false,
  verifySha256: false,
  checkUpdatesOnStartup: true,
  roomMode: false,
  collectMode: false,
  oneTimeShare: false,
  maxDownloads: 0,
  clearOnQuit: false,
  watchDir: '',
  contextMenu: false,
  hideIp: false,
  captureShield: false,
  allowScreenCapture: false,
  minimizeToTray: true,
  notifyOnComplete: true,
  defaultShareLayout: 'grid',
  deviceName: '',
  readOnlyRoom: false,
  disablePin: false,
  shareExpiryMinutes: 0,
  airgapMode: false,
  streamerMode: false,
  watchSyncMode: false,
  lowMemoryMode: false,
  duplicatePolicy: 'rename',
  instantOpen: false,
  globalHotkey: true,
  autoMaskOnBlur: false,
  burnClipboardSeconds: 0,
  locale: 'en',
  transferSpeedLimit: 0,
  roomTitle: '',
  customSlug: '',
  creatorLinks: [],
  studioBrandName: '',
  studioWatermark: '',
  studioBadgePoweredBy: true,
  reduceMotion: false,
  lastSeenVersion: '',
  windowBounds: { width: 1240, height: 820 }
};

const RESERVED_SLUGS = new Set(['api', 'ws', 'dock', 'mobile', 'manifest.json', 'sw.js', 'icon.png', 'mobile.css', 'mobile.js', 'index.html']);

function sanitizeSlug(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24);
  if (!cleaned || RESERVED_SLUGS.has(cleaned)) return '';
  return cleaned;
}

function sanitizeCreatorLinks(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const label = typeof item.label === 'string' ? item.label.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 24) : '';
    const url = typeof item.url === 'string' ? item.url.trim().slice(0, 256) : '';
    if (!label || !/^https:\/\//i.test(url)) continue;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:') continue;
      out.push({ label, url: parsed.toString() });
    } catch {
      continue;
    }
    if (out.length >= 4) break;
  }
  return out;
}

function sanitizeSettings(raw = {}, fallbackSaveDir = DEFAULT_SETTINGS.saveDir) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const r = {};
  for (const [k, v] of Object.entries(src)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    r[k] = v;
  }
  const portNum = Number(r.port);
  const port = Number.isInteger(portNum) && portNum >= 1024 && portNum <= 65535 ? portNum : 5050;

  const concNum = Number(r.maxConcurrentTransfers);
  const maxConcurrentTransfers = Number.isInteger(concNum) && concNum >= 1 && concNum <= 3 ? concNum : 2;

  const rawDir = typeof r.saveDir === 'string' ? r.saveDir.replace(/[\x00-\x1f\x7f]/g, '').trim() : '';
  const saveDir = rawDir ? path.resolve(rawDir) : fallbackSaveDir;
  const rawWatch = typeof r.watchDir === 'string' ? r.watchDir.replace(/[\x00-\x1f\x7f]/g, '').trim() : '';
  const watchDir = rawWatch ? path.resolve(rawWatch) : '';
  const rawDevice = typeof r.deviceName === 'string' ? r.deviceName.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 32) : '';
  const defaultShareLayout = r.defaultShareLayout === 'list' ? 'list' : 'grid';
  const expiryNum = Number(r.shareExpiryMinutes);
  const shareExpiryMinutes = [0, 15, 60].includes(expiryNum) ? expiryNum : 0;
  const locale = ['en', 'es', 'hi', 'ar', 'fr', 'de', 'pt', 'ja', 'ko', 'zh', 'ru', 'id'].includes(r.locale) ? r.locale : 'en';
  const accentColor = ['blue', 'emerald', 'violet', 'amber', 'rose'].includes(r.accentColor) ? r.accentColor : 'blue';
  const uiDensity = r.uiDensity === 'compact' ? 'compact' : 'comfortable';
  const duplicatePolicy = ['rename', 'overwrite', 'skip'].includes(r.duplicatePolicy) ? r.duplicatePolicy : 'rename';
  const speedNum = Number(r.transferSpeedLimit);
  const transferSpeedLimit = [0, 10, 25].includes(speedNum) ? speedNum : 0;
  const maxDlNum = Number(r.maxDownloads);
  const maxDownloads = [0, 1, 5].includes(maxDlNum) ? maxDlNum : 0;
  const roomTitle = typeof r.roomTitle === 'string' ? r.roomTitle.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 48) : '';
  const customSlug = sanitizeSlug(r.customSlug);
  const creatorLinks = sanitizeCreatorLinks(r.creatorLinks);
  const lastSeenVersion = typeof r.lastSeenVersion === 'string' ? r.lastSeenVersion.replace(/[^\d.a-zA-Z-]/g, '').slice(0, 24) : '';

  const wb = r.windowBounds && typeof r.windowBounds === 'object' ? r.windowBounds : {};
  const w = Number.isInteger(Number(wb.width)) && Number(wb.width) >= 900 ? Number(wb.width) : 1240;
  const h = Number.isInteger(Number(wb.height)) && Number(wb.height) >= 640 ? Number(wb.height) : 820;
  const windowBounds = { width: w, height: h };
  if (Number.isInteger(Number(wb.x))) windowBounds.x = Number(wb.x);
  if (Number.isInteger(Number(wb.y))) windowBounds.y = Number(wb.y);

  return {
    port,
    saveDir,
    theme: r.theme === 'light' ? 'light' : 'dark',
    accentColor,
    uiDensity,
    requireApproval: typeof r.requireApproval === 'boolean' ? r.requireApproval : true,
    useHttps: Boolean(r.useHttps),
    enableMdns: typeof r.enableMdns === 'boolean' ? r.enableMdns : true,
    launchAtLogin: Boolean(r.launchAtLogin),
    maxConcurrentTransfers,
    ffmpegRemux: Boolean(r.ffmpegRemux),
    verifySha256: Boolean(r.verifySha256),
    checkUpdatesOnStartup: typeof r.checkUpdatesOnStartup === 'boolean' ? r.checkUpdatesOnStartup : true,
    roomMode: Boolean(r.roomMode),
    collectMode: Boolean(r.collectMode),
    oneTimeShare: Boolean(r.oneTimeShare),
    maxDownloads,
    clearOnQuit: Boolean(r.clearOnQuit),
    watchDir,
    contextMenu: Boolean(r.contextMenu),
    hideIp: Boolean(r.hideIp),
    captureShield: Boolean(r.captureShield),
    allowScreenCapture: Boolean(r.allowScreenCapture),
    minimizeToTray: typeof r.minimizeToTray === 'boolean' ? r.minimizeToTray : true,
    notifyOnComplete: typeof r.notifyOnComplete === 'boolean' ? r.notifyOnComplete : true,
    defaultShareLayout,
    deviceName: rawDevice,
    readOnlyRoom: Boolean(r.readOnlyRoom),
    disablePin: Boolean(r.disablePin),
    shareExpiryMinutes,
    airgapMode: Boolean(r.airgapMode),
    streamerMode: Boolean(r.streamerMode),
    watchSyncMode: Boolean(r.watchSyncMode),
    lowMemoryMode: Boolean(r.lowMemoryMode),
    duplicatePolicy,
    instantOpen: Boolean(r.instantOpen),
    globalHotkey: typeof r.globalHotkey === 'boolean' ? r.globalHotkey : true,
    autoMaskOnBlur: Boolean(r.autoMaskOnBlur),
    burnClipboardSeconds: Number(r.burnClipboardSeconds) === 60 ? 60 : 0,
    locale,
    transferSpeedLimit,
    roomTitle,
    customSlug,
    creatorLinks,
    lastSeenVersion,
    windowBounds
  };
}

class SettingsStore {
  constructor(filePath, defaults = {}) {
    this.filePath = filePath;
    this.defaults = sanitizeSettings(defaults);
    this.data = { ...this.defaults };
  }

  async load() {
    try {
      const raw = await fsp.readFile(this.filePath, 'utf8');
      this.data = sanitizeSettings(JSON.parse(raw), this.defaults.saveDir);
    } catch {
      this.data = { ...this.defaults };
    }
    return this.get();
  }

  get() {
    return { ...this.data };
  }

  async update(patch = {}) {
    this.data = sanitizeSettings({ ...this.data, ...patch }, this.defaults.saveDir);
    await fsp.mkdir(path.dirname(this.filePath), { recursive: true });
    await fsp.writeFile(this.filePath, JSON.stringify(this.data, null, 2), 'utf8');
    return this.get();
  }
}

module.exports = { SettingsStore, sanitizeSettings, sanitizeSlug, sanitizeCreatorLinks, DEFAULT_SETTINGS };
