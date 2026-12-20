// BeamLock LAN Server — Authenticated Binary Lock & Manifest API (Port 5060+)
const http = require('http');
const crypto = require('crypto');
const { timingSafeEqualStr } = require('../../src/security');

const MAX_BODY = 1024 * 1024; // 1 MB

class BeamLockServer {
  constructor({ engine, port = 5090, pin = null, logger = null } = {}) {
    this.engine = engine;
    this.port = port;
    this.pin = pin || String(crypto.randomInt(1000, 9999));
    this.logger = logger;
    this.httpServer = null;
  }

  _setHeaders(res, contentType = 'application/json; charset=utf-8') {
    res.setHeader('Content-Type', contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'");
  }

  _isAuthorized(req) {
    const hdr = String(req.headers['x-beamlock-pin'] || '');
    const auth = String(req.headers.authorization || '');
    const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    return timingSafeEqualStr(hdr, this.pin) || timingSafeEqualStr(bearer, this.pin);
  }

  _readJson(req) {
    return new Promise((resolve, reject) => {
      let bytes = 0;
      const chunks = [];
      req.on('data', (c) => {
        bytes += c.length;
        if (bytes > MAX_BODY) {
          req.destroy();
          return reject(new Error('Payload too large'));
        }
        chunks.push(c);
      });
      req.on('end', () => {
        try {
          const text = Buffer.concat(chunks).toString('utf8') || '{}';
          resolve(JSON.parse(text));
        } catch {
          reject(new Error('Invalid JSON'));
        }
      });
      req.on('error', reject);
    });
  }

  async _handle(req, res) {
    const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    if (url.pathname === '/api/health' && req.method === 'GET') {
      this._setHeaders(res);
      return res.end(JSON.stringify({ ok: true, service: 'beamlock', port: this.port }));
    }

    if (!this._isAuthorized(req)) {
      this._setHeaders(res);
      res.statusCode = 401;
      return res.end(JSON.stringify({ ok: false, error: 'Unauthorized: invalid PIN' }));
    }

    try {
      if (url.pathname === '/api/state' && req.method === 'GET') {
        this.engine.scanWorkspace();
        this._setHeaders(res);
        return res.end(JSON.stringify({ ok: true, ...this.engine.getState() }));
      }
      if (url.pathname === '/api/lock' && req.method === 'POST') {
        const body = await this._readJson(req);
        const lock = await this.engine.acquireLock(body);
        this._setHeaders(res);
        return res.end(JSON.stringify({ ok: true, lock }));
      }
      if (url.pathname === '/api/unlock' && req.method === 'POST') {
        const body = await this._readJson(req);
        const result = await this.engine.releaseLock(body);
        this._setHeaders(res);
        return res.end(JSON.stringify(result));
      }
      if (url.pathname === '/api/checkin' && req.method === 'POST') {
        const body = await this._readJson(req);
        const entry = await this.engine.checkInFile(body);
        this._setHeaders(res);
        return res.end(JSON.stringify({ ok: true, entry }));
      }
      if (url.pathname === '/api/export/mhl' && req.method === 'GET') {
        const xml = await this.engine.exportManifest('mhl');
        this._setHeaders(res, 'application/xml; charset=utf-8');
        return res.end(xml);
      }
      if (url.pathname === '/api/export/csv' && req.method === 'GET') {
        const csv = await this.engine.exportManifest('csv');
        this._setHeaders(res, 'text/csv; charset=utf-8');
        return res.end(csv);
      }
      if (url.pathname === '/api/dcc/status' && req.method === 'GET') {
        const rel = String(url.searchParams.get('file') || '').replace(/\\/g, '/').replace(/^\/+/, '');
        const lock = this.engine.locks[rel] || null;
        this._setHeaders(res);
        return res.end(JSON.stringify({ ok: true, file: rel, locked: Boolean(lock), lock }));
      }
      if (url.pathname === '/api/changelists' && req.method === 'POST') {
        const body = await this._readJson(req);
        const cl = this.engine.createChangelist(body.name);
        this._setHeaders(res);
        return res.end(JSON.stringify({ ok: true, changelist: cl }));
      }
      this._setHeaders(res);
      res.statusCode = 404;
      res.end(JSON.stringify({ ok: false, error: 'Not found' }));
    } catch (e) {
      this._setHeaders(res);
      res.statusCode = 400;
      res.end(JSON.stringify({ ok: false, error: e.message }));
    }
  }

  async start(host = '0.0.0.0') {
    for (let offset = 0; offset < 10; offset++) {
      const candidate = this.port + offset;
      try {
        await new Promise((resolve, reject) => {
          const srv = http.createServer((req, res) => this._handle(req, res));
          srv.headersTimeout = 10000;
          srv.requestTimeout = 15000;
          srv.once('error', reject);
          srv.listen(candidate, host, () => {
            this.port = srv.address()?.port || candidate;
            this.httpServer = srv;
            resolve();
          });
        });
        return { port: this.port, pin: this.pin };
      } catch (err) {
        if (err.code !== 'EADDRINUSE' || offset === 9) throw err;
      }
    }
  }

  stop() {
    if (this.httpServer) {
      this.httpServer.close();
      this.httpServer = null;
    }
  }
}

module.exports = { BeamLockServer };
