// BeamDrop — Copyright (C) 2026 Atharva Patil (p4inz-code) | https://github.com/p4inz-code/beamdrop
// Licensed under GNU GPL-3.0-or-later. See LICENSE and NOTICE for details.

const fsp = require('fs/promises');
const path = require('path');
const os = require('os');

const MAX_LOG_BYTES = 5 * 1024 * 1024; // 5 MB rotation
const MAX_RECENT_LINES = 250;
const MAX_RECENT_ERRORS = 50;

function redactSecrets(text) {
  return String(text || '')
    .replace(/\b(pin|qrsecret|trustkey|token|bd_token|hostsecret|password)=([^\s&;,]+)/gi, '$1=[REDACTED]')
    .replace(/(x-beamstream-host\s*[:=]\s*)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .replace(/(WIFI:T:[^;]*;S:[^;]*;P:)([^;]*)(;;)/gi, '$1[REDACTED]$3');
}

class DiagnosticsLogger {
  constructor(logDir) {
    this.logDir = logDir;
    this.logFile = path.join(logDir, 'beamdrop.log');
    this.backupFile = path.join(logDir, 'beamdrop.log.1');
    this.queue = Promise.resolve();
    this.recentLines = [];
    this.recentErrors = [];
  }

  async init() {
    await fsp.mkdir(this.logDir, { recursive: true });
  }

  log(level, component, message, maxLen = 1200) {
    const cleanMsg = redactSecrets(String(message || '').replace(/[\r\n]+/g, ' | ')).slice(0, maxLen);
    const lvl = String(level || 'INFO').toUpperCase();
    const line = `[${new Date().toISOString()}] [${lvl}] [${component}] ${cleanMsg}`;
    this.recentLines.push(line);
    if (this.recentLines.length > MAX_RECENT_LINES) this.recentLines.shift();
    if (lvl === 'ERROR') {
      this.recentErrors.push(line);
      if (this.recentErrors.length > MAX_RECENT_ERRORS) this.recentErrors.shift();
    }

    this.queue = this.queue.then(async () => {
      try {
        await fsp.mkdir(this.logDir, { recursive: true });
        try {
          const st = await fsp.stat(this.logFile);
          if (st.size >= MAX_LOG_BYTES) {
            await fsp.rm(this.backupFile, { force: true }).catch(() => {});
            await fsp.rename(this.logFile, this.backupFile).catch(() => {});
          }
        } catch {
          // file doesn't exist yet
        }
        await fsp.appendFile(this.logFile, line + '\n', 'utf8');
      } catch {
        // never throw from logger
      }
    });
    return this.queue;
  }

  info(component, message) {
    return this.log('INFO', component, message);
  }

  warn(component, message) {
    return this.log('WARN', component, message);
  }

  error(component, message) {
    return this.log('ERROR', component, message, 2000);
  }

  logError(component, err, context = '') {
    const stack = err && err.stack ? String(err.stack) : String(err?.message || err || 'Unknown error');
    const prefix = context ? `${context}: ` : '';
    return this.log('ERROR', component, `${prefix}${stack}`, 2000);
  }

  getLogs({ level = 'ALL' } = {}) {
    if (String(level).toUpperCase() === 'ERROR') return [...this.recentErrors];
    return [...this.recentLines];
  }

  async getDiagnosticsReport({ version = '4.0.0', port = 5050, useHttps = false, interfaces = [], airgapMode = false } = {}) {
    await this.queue;
    const adapterSummary = interfaces.map((i) => `${i.name} (score=${i.score})`).join(', ') || 'none';
    return [
      `BeamDrop Diagnostics (v${version})`,
      `OS: ${os.type()} ${os.release()} (${os.arch()})`,
      `Node: ${process.version} | Electron: ${process.versions.electron || 'N/A'}`,
      `Protocol: ${useHttps ? 'HTTPS' : 'HTTP'} | Port: ${port} | Airgap: ${airgapMode ? 'ON' : 'OFF'}`,
      `Adapters: ${adapterSummary}`,
      `--- Recent Errors (${this.recentErrors.length}) ---`,
      ...(this.recentErrors.length ? this.recentErrors : ['(none)']),
      `--- Recent Events (${this.recentLines.length}) ---`,
      ...this.recentLines
    ].join('\n');
  }
}

module.exports = { DiagnosticsLogger, MAX_LOG_BYTES, redactSecrets };
