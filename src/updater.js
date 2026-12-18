// BeamDrop — Copyright (C) 2026 Atharva Patil (p4inz-code) | https://github.com/p4inz-code/beamdrop
// Licensed under GNU GPL-3.0-or-later. See LICENSE and NOTICE for details.

const https = require('https');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { resolveSafePath } = require('./security');

const ALLOWED_INSTALLER_EXTS = new Set(['.exe', '.dmg', '.appimage', '.deb']);

function validateDownloadedInstaller(filePath, downloadDir) {
  const raw = String(filePath || '').trim();
  if (!raw) return { ok: false, error: 'Missing installer path' };
  const resolved = path.resolve(raw);
  const ext = path.extname(resolved).toLowerCase();
  if (!ALLOWED_INSTALLER_EXTS.has(ext)) {
    return { ok: false, error: `Unsupported installer extension: ${ext || 'none'}` };
  }
  if (downloadDir) {
    const base = path.basename(resolved);
    const confined = resolveSafePath(path.resolve(downloadDir), base);
    if (!confined || path.resolve(confined) !== resolved) {
      return { ok: false, error: 'Installer path outside download directory' };
    }
  }
  if (!fs.existsSync(resolved)) {
    return { ok: false, error: 'Downloaded installer not found on disk' };
  }
  return { ok: true, filePath: resolved, ext };
}

function parseSemver(v) {
  const clean = String(v || '').replace(/^v/i, '').split('-')[0];
  const parts = clean.split('.').map((n) => parseInt(n, 10) || 0);
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

function isNewerVersion(latest, current) {
  const a = parseSemver(latest);
  const b = parseSemver(current);
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return false;
}

function selectAssetForPlatform(assets = [], platform = process.platform, arch = process.arch) {
  if (!Array.isArray(assets)) return { installer: null, checksums: null };

  let installer = null;
  let checksums = null;

  if (platform === 'win32') {
    installer =
      assets.find((a) => /Setup.*\.exe$/i.test(a.name)) ||
      assets.find((a) => /\.exe$/i.test(a.name));
    checksums = assets.find((a) => /SHA256SUMS-windows/i.test(a.name));
  } else if (platform === 'darwin') {
    installer =
      (arch === 'arm64' && assets.find((a) => /arm64.*\.dmg$/i.test(a.name))) ||
      assets.find((a) => /\.dmg$/i.test(a.name));
    checksums = assets.find((a) => /SHA256SUMS-macos/i.test(a.name));
  } else {
    installer =
      assets.find((a) => /\.AppImage$/i.test(a.name)) ||
      assets.find((a) => /\.deb$/i.test(a.name));
    checksums = assets.find((a) => /SHA256SUMS-ubuntu/i.test(a.name));
  }

  return { installer: installer || null, checksums: checksums || null };
}

function normalizeAssetName(name) {
  return path.basename(String(name || '').trim()).replace(/[\s.]+/g, '.').toLowerCase();
}

function parseSha256Sums(text, targetFilename) {
  if (typeof text !== 'string' || !targetFilename) return null;
  const targetNorm = normalizeAssetName(targetFilename);
  for (const line of text.split(/\r?\n/)) {
    const match = /^([a-f0-9]{64})\s+\*?(.+)$/i.exec(line.trim());
    if (match && normalizeAssetName(match[2]) === targetNorm) {
      return match[1].toLowerCase();
    }
  }
  return null;
}

function fetchRedirectTag(url, maxRedirects = 5) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      { headers: { 'User-Agent': 'BeamDrop-Updater/2.0' }, timeout: 12_000 },
      (res) => {
        res.resume();
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          const loc = res.headers.location;
          if (!/^https:\/\//i.test(loc)) return reject(new Error('Blocked non-HTTPS redirect'));
          const tagMatch = /\/releases\/tag\/(v?[\d.]+(?:-[\w.]+)?)/i.exec(loc);
          if (tagMatch) return resolve(tagMatch[1]);
          if (maxRedirects > 0) return resolve(fetchRedirectTag(loc, maxRedirects - 1));
        }
        reject(new Error(`Could not resolve latest tag (HTTP ${res.statusCode})`));
      }
    );
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Redirect check timed out')); });
  });
}

function buildFallbackAssets(repo, tag, platform = process.platform, arch = process.arch) {
  const ver = String(tag || '').replace(/^v/i, '');
  const base = `https://github.com/${repo}/releases/download/v${ver}`;
  if (platform === 'win32') {
    return [
      { name: `BeamDrop.Setup.${ver}.exe`, browser_download_url: `${base}/BeamDrop.Setup.${ver}.exe` },
      { name: `BeamDrop.${ver}.exe`, browser_download_url: `${base}/BeamDrop.${ver}.exe` },
      { name: `BeamDrop-${ver}-win.zip`, browser_download_url: `${base}/BeamDrop-${ver}-win.zip` }
    ].map((a) => ({ ...a, checksumUrl: `${base}/SHA256SUMS-windows-latest.txt` }));
  }
  if (platform === 'darwin') {
    const dmgName = arch === 'arm64' ? `BeamDrop-${ver}-arm64.dmg` : `BeamDrop-${ver}.dmg`;
    return [{ name: dmgName, browser_download_url: `${base}/${dmgName}`, checksumUrl: `${base}/SHA256SUMS-macos-latest.txt` }];
  }
  return [
    { name: `BeamDrop-${ver}.AppImage`, browser_download_url: `${base}/BeamDrop-${ver}.AppImage`, checksumUrl: `${base}/SHA256SUMS-ubuntu-latest.txt` },
    { name: `beamdrop_${ver}_amd64.deb`, browser_download_url: `${base}/beamdrop_${ver}_amd64.deb`, checksumUrl: `${base}/SHA256SUMS-ubuntu-latest.txt` }
  ];
}

function fetchText(url, maxRedirects = 5) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: { 'User-Agent': 'BeamDrop-Updater/1.4', Accept: 'application/vnd.github+json' },
        timeout: 12_000
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && maxRedirects > 0) {
          res.resume();
          if (!/^https:\/\//i.test(res.headers.location)) {
            return reject(new Error('Blocked non-HTTPS redirect'));
          }
          return resolve(fetchText(res.headers.location, maxRedirects - 1));
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`HTTP ${res.statusCode}`));
        }
        const chunks = [];
        let total = 0;
        res.on('data', (d) => {
          total += d.length;
          if (total > 2 * 1024 * 1024) {
            req.destroy();
            return reject(new Error('Response exceeds 2 MB limit'));
          }
          chunks.push(d);
        });
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Request timed out'));
    });
  });
}

class AppUpdater extends EventEmitter {
  constructor({ repo = 'p4inz-code/beamdrop', currentVersion = '1.4.0', downloadDir, airgapMode = false } = {}) {
    super();
    this.repo = repo;
    this.currentVersion = currentVersion;
    this.downloadDir = downloadDir;
    this.airgapMode = Boolean(airgapMode);
    this.latestRelease = null;
    this.availableReleases = [];
    this.downloadedPath = null;
    this.pendingInstallOnQuit = false;
    this.activeReq = null;
    this.cancelled = false;
  }

  _normalizeRelease(data, usedFallback = false) {
    const version = String(data.tag_name || '').replace(/^v/i, '');
    const name = data.name || `v${version}`;
    const notes = data.body || '';
    const htmlUrl = data.html_url || `https://github.com/${this.repo}/releases/tag/v${version}`;
    const selected = selectAssetForPlatform(data.assets || []);
    let installer = selected.installer;
    let checksums = selected.checksums;
    let fallbackInstallers = [];
    if (version) {
      fallbackInstallers = buildFallbackAssets(this.repo, version).filter(
        (a) => !installer || normalizeAssetName(a.name) !== normalizeAssetName(installer.name)
      );
      if (!installer && fallbackInstallers.length > 0) {
        installer = fallbackInstallers.shift();
        if (!checksums && installer?.checksumUrl) {
          checksums = { name: path.basename(installer.checksumUrl), browser_download_url: installer.checksumUrl };
        }
      }
    }
    return {
      version,
      latestVersion: version,
      name,
      notes,
      htmlUrl,
      installer,
      checksums,
      fallbackInstallers,
      usedFallback,
      available: Boolean(version) && isNewerVersion(version, this.currentVersion),
      currentVersion: this.currentVersion
    };
  }

  async checkForUpdates() {
    if (this.airgapMode) {
      throw new Error('Blocked: Offline Airgap Mode is enabled');
    }
    const listUrl = `https://api.github.com/repos/${this.repo}/releases?per_page=15`;
    let releases = [];

    try {
      const rawList = await fetchText(listUrl);
      const parsed = JSON.parse(rawList);
      if (Array.isArray(parsed)) {
        releases = parsed
          .filter((r) => r && !r.draft && !r.prerelease)
          .map((r) => this._normalizeRelease(r, false))
          .filter((r) => r.version && isNewerVersion(r.version, this.currentVersion));
        releases.sort((a, b) => (isNewerVersion(a.version, b.version) ? 1 : -1));
      }
    } catch {
      // fallback to latest
    }

    if (releases.length === 0) {
      try {
        const raw = await fetchText(`https://api.github.com/repos/${this.repo}/releases/latest`);
        const single = this._normalizeRelease(JSON.parse(raw), false);
        if (single.available) releases = [single];
        else this.latestRelease = { ...single, availableReleases: [] };
      } catch {
        const tag = await fetchRedirectTag(`https://github.com/${this.repo}/releases/latest`);
        const ver = String(tag || '').replace(/^v/i, '');
        const single = this._normalizeRelease({ tag_name: `v${ver}`, name: `v${ver}`, assets: [] }, true);
        if (single.available) releases = [single];
        else this.latestRelease = { ...single, availableReleases: [] };
      }
    }

    this.availableReleases = releases;
    if (releases.length > 0) {
      const newest = releases[releases.length - 1];
      this.latestRelease = {
        ...newest,
        nextVersion: releases[0].version,
        availableReleases: releases
      };
    }

    const available = Boolean(this.latestRelease?.available);
    this.emit('status', { state: available ? 'available' : 'up-to-date', release: this.latestRelease });
    return this.latestRelease;
  }

  cancelDownload() {
    this.cancelled = true;
    if (this.activeReq) {
      this.activeReq.destroy();
      this.activeReq = null;
    }
    this.emit('status', { state: 'cancelled' });
  }

  async downloadUpdate(targetVersion = '') {
    if (this.airgapMode) {
      throw new Error('Blocked: Offline Airgap Mode is enabled');
    }
    const cleanTarget = String(targetVersion || '').replace(/^v/i, '').trim();
    const chosen = (cleanTarget && this.availableReleases.find((r) => r.version === cleanTarget)) || this.latestRelease;
    const candidates = [
      chosen?.installer,
      ...(Array.isArray(chosen?.fallbackInstallers) ? chosen.fallbackInstallers : [])
    ].filter(Boolean);
    if (!chosen || candidates.length === 0) {
      throw new Error('No downloadable installer found for this OS');
    }

    this.cancelled = false;
    await fsp.mkdir(this.downloadDir, { recursive: true });
    const primaryAsset = candidates[0];
    const destPath = path.join(this.downloadDir, path.basename(primaryAsset.name));
    const partPath = `${destPath}.part`;

    let sumText = null;
    if (chosen.checksums) {
      try {
        sumText = await fetchText(chosen.checksums.browser_download_url);
      } catch {
        // checksum file optional if unavailable
      }
    }

    let lastErr = null;
    for (const candidate of candidates) {
      if (this.cancelled) throw new Error('Download cancelled');
      const candPath = path.join(this.downloadDir, path.basename(candidate.name));
      const candPart = `${candPath}.part`;
      let candSha = null;
      if (sumText) candSha = parseSha256Sums(sumText, candidate.name);
      for (let attempt = 1; attempt <= 2; attempt++) {
        if (this.cancelled) throw new Error('Download cancelled');
        try {
          return await this._streamToDisk(candidate, candPath, candPart, candSha);
        } catch (err) {
          lastErr = err;
          if (this.cancelled || /SHA-256 verification failed|HTTP 404/i.test(err.message)) {
            break;
          }
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 600));
          }
        }
      }
      if (this.cancelled || (lastErr && /SHA-256 verification failed/i.test(lastErr.message))) {
        throw lastErr;
      }
    }
    if (lastErr && /HTTP 404/i.test(lastErr.message)) {
      throw new Error('Installer asset is still building on GitHub Releases — retry shortly or open Releases.');
    }
    throw lastErr || new Error('All update download mirrors failed');
  }

  _streamToDisk(asset, destPath, partPath, expectedSha) {
    const downloadStream = (url, redirects = 5) =>
      new Promise((resolve, reject) => {
        const req = https.get(
          url,
          { headers: { 'User-Agent': 'BeamDrop-Updater/1.4' }, timeout: 30_000 },
          (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
              res.resume();
              if (!/^https:\/\//i.test(res.headers.location)) {
                return reject(new Error('Blocked non-HTTPS redirect'));
              }
              return resolve(downloadStream(res.headers.location, redirects - 1));
            }
            if (res.statusCode !== 200) {
              res.resume();
              return reject(new Error(`Download failed (HTTP ${res.statusCode})`));
            }

            const totalBytes = Number(res.headers['content-length']) || asset.size || 0;
            let downloadedBytes = 0;
            const startedAt = Date.now();
            let lastEmit = 0;
            const hash = crypto.createHash('sha256');
            const out = fs.createWriteStream(partPath);

            res.on('data', (chunk) => {
              if (this.cancelled) {
                req.destroy();
                return;
              }
              downloadedBytes += chunk.length;
              hash.update(chunk);
              const now = Date.now();
              if (now - lastEmit >= 150) {
                lastEmit = now;
                const elapsed = Math.max(0.1, (now - startedAt) / 1000);
                const speedBps = downloadedBytes / elapsed;
                const percent = totalBytes > 0 ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
                const etaSec = speedBps > 0 && totalBytes > downloadedBytes ? Math.ceil((totalBytes - downloadedBytes) / speedBps) : null;
                this.emit('progress', { percent, downloadedBytes, totalBytes, speedBps, etaSec });
              }
            });

            out.on('finish', async () => {
              if (this.cancelled) {
                await fsp.rm(partPath, { force: true }).catch(() => {});
                return reject(new Error('Download cancelled'));
              }
              const actualSha = hash.digest('hex').toLowerCase();
              if (expectedSha && actualSha !== expectedSha) {
                await fsp.rm(partPath, { force: true }).catch(() => {});
                return reject(new Error('SHA-256 verification failed; update discarded'));
              }
              await fsp.rm(destPath, { force: true }).catch(() => {});
              await fsp.rename(partPath, destPath);
              this.downloadedPath = destPath;
              this.emit('progress', {
                percent: 100,
                downloadedBytes,
                totalBytes: totalBytes || downloadedBytes,
                speedBps: 0
              });
              this.emit('status', {
                state: 'downloaded',
                filePath: destPath,
                sha256Verified: Boolean(expectedSha)
              });
              resolve({ filePath: destPath, sha256Verified: Boolean(expectedSha) });
            });

            out.on('error', reject);
            res.on('error', reject);
            res.pipe(out);
          }
        );
        this.activeReq = req;
        req.on('error', reject);
        req.on('timeout', () => {
          req.destroy();
          reject(new Error('Download timed out'));
        });
      });

    return downloadStream(asset.browser_download_url);
  }
}

module.exports = {
  AppUpdater,
  isNewerVersion,
  selectAssetForPlatform,
  parseSha256Sums,
  buildFallbackAssets,
  fetchText,
  fetchRedirectTag,
  validateDownloadedInstaller
};
