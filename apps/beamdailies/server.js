// BeamDailies LAN Review Server — Offline iPad/Phone Scrub & Timecoded Notes (Port 5065+)
const http = require('http');
const fs = require('fs');
const crypto = require('crypto');
const { timingSafeEqualStr } = require('../../src/security');

const MAX_BODY = 256 * 1024;

class BeamDailiesServer {
  constructor({ engine, port = 5065, pin = null, logger = null } = {}) {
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
    res.setHeader('Content-Security-Policy', "default-src 'self'; media-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline';");
  }

  _isAuthorized(req, url) {
    const qPin = url.searchParams.get('pin') || '';
    const hdr = String(req.headers['x-beamdailies-pin'] || '');
    return timingSafeEqualStr(qPin, this.pin) || timingSafeEqualStr(hdr, this.pin);
  }

  _readJson(req) {
    return new Promise((resolve, reject) => {
      let bytes = 0;
      const chunks = [];
      req.on('data', (c) => {
        bytes += c.length;
        if (bytes > MAX_BODY) { req.destroy(); return reject(new Error('Payload too large')); }
        chunks.push(c);
      });
      req.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
        catch { reject(new Error('Invalid JSON')); }
      });
      req.on('error', reject);
    });
  }

  _serveMedia(req, res, clip) {
    const st = fs.lstatSync(clip.filePath);
    if (st.isSymbolicLink() || !st.isFile()) {
      res.statusCode = 403;
      return res.end('Forbidden');
    }
    const range = req.headers.range;
    const total = st.size;
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', 'video/mp4');
    if (range) {
      const m = /^bytes=(\d+)-(\d*)$/.exec(range);
      if (!m) { res.statusCode = 416; return res.end(); }
      const start = Number(m[1]);
      const end = m[2] ? Math.min(total - 1, Number(m[2])) : total - 1;
      if (start > end || start >= total) { res.statusCode = 416; return res.end(); }
      res.statusCode = 206;
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', String(end - start + 1));
      fs.createReadStream(clip.filePath, { start, end }).pipe(res);
    } else {
      res.setHeader('Content-Length', String(total));
      fs.createReadStream(clip.filePath).pipe(res);
    }
  }

  async _handle(req, res) {
    const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    if (url.pathname === '/api/health' && req.method === 'GET') {
      this._setHeaders(res);
      return res.end(JSON.stringify({ ok: true, service: 'beamdailies', port: this.port }));
    }

    if (!this._isAuthorized(req, url)) {
      this._setHeaders(res, 'text/html; charset=utf-8');
      res.statusCode = 401;
      return res.end('<!doctype html><html><body style="font-family:sans-serif;background:#0b0d12;color:#e6e9ef;padding:32px"><h2>BeamDailies Review Room</h2><p>Append <code>?pin=XXXX</code> from the desktop host to join this offline review session.</p></body></html>');
    }

    if (url.pathname === '/' && req.method === 'GET') {
      this._setHeaders(res, 'text/html; charset=utf-8');
      const state = this.engine.getState();
      const first = state.clips[0];
      return res.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BeamDailies Director Deck</title>
<style>body{margin:0;font-family:system-ui,sans-serif;background:#09090b;color:#fafafa;padding:16px}.stage{position:relative;display:inline-block;width:100%}video{width:100%;max-height:58vh;background:#000;border:1px solid #27272a;border-radius:2px 10px 10px 10px;display:block}video.lut{filter:contrast(1.12) saturate(1.18) brightness(1.03)}canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}canvas.draw{pointer-events:auto;cursor:crosshair}.deck{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;align-items:center}button{padding:7px 11px;border-radius:2px 6px 6px 6px;border:1px solid #27272a;background:#18181c;color:#fafafa;cursor:pointer;font-size:12px}button.on{background:#3b82f6;border-color:#3b82f6}.tc{font-family:monospace;font-size:12px;color:#a1a1aa;margin-left:auto}</style></head>
<body><h3>BeamDailies Director Deck (${state.clips.length} clips)</h3>
${first ? `<div class="stage"><video id="v" controls src="/api/media/${first.id}?pin=${this.pin}"></video><canvas id="ann"></canvas></div>
<div class="deck">
  <button id="lut" type="button">LUT: Rec709</button>
  <button id="draw" type="button">Draw Note</button>
  <button type="button" onclick="v.currentTime=Math.max(0,v.currentTime-5)">-5s</button>
  <button type="button" onclick="v.currentTime=Math.max(0,v.currentTime-1)">-1s</button>
  <button type="button" onclick="v.currentTime+=1">+1s</button>
  <button type="button" onclick="v.currentTime+=5">+5s</button>
  <span class="tc" id="tc">00:00.00</span>
</div>
<script>
const v=document.getElementById('v'),c=document.getElementById('ann'),ctx=c.getContext('2d'),tc=document.getElementById('tc');
let drawing=false,pts=[];
document.getElementById('lut').onclick=(e)=>{const on=v.classList.toggle('lut');e.target.classList.toggle('on',on);e.target.textContent=on?'LUT: Studio Film':'LUT: Rec709';};
document.getElementById('draw').onclick=(e)=>{const on=c.classList.toggle('draw');e.target.classList.toggle('on',on);};
v.ontimeupdate=()=>{const s=v.currentTime||0;tc.textContent=String(Math.floor(s/60)).padStart(2,'0')+':'+String((s%60).toFixed(2)).padStart(5,'0');};
c.onpointerdown=(e)=>{c.width=c.clientWidth;c.height=c.clientHeight;drawing=true;pts=[[e.offsetX,e.offsetY]];};
c.onpointermove=(e)=>{if(!drawing)return;pts.push([e.offsetX,e.offsetY]);ctx.strokeStyle='#ef4444';ctx.lineWidth=2;ctx.beginPath();const p=pts[pts.length-2];ctx.moveTo(p[0],p[1]);ctx.lineTo(e.offsetX,e.offsetY);ctx.stroke();};
c.onpointerup=()=>{if(!drawing)return;drawing=false;fetch('/api/annotations?pin=${this.pin}',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({clipId:'${first.id}',frame:Math.round((v.currentTime||0)*24),points:pts})}).catch(()=>{});};
</script>` : '<p>No clips queued for review yet.</p>'}
</body></html>`);
    }

    if (url.pathname === '/api/state' && req.method === 'GET') {
      this._setHeaders(res);
      return res.end(JSON.stringify({ ok: true, ...this.engine.getState() }));
    }

    if (url.pathname.startsWith('/api/media/') && req.method === 'GET') {
      const id = url.pathname.slice('/api/media/'.length);
      const clip = this.engine.clips.find((c) => c.id === id);
      if (!clip) { res.statusCode = 404; return res.end('Not found'); }
      return this._serveMedia(req, res, clip);
    }

    if (url.pathname === '/api/notes' && req.method === 'POST') {
      try {
        const body = await this._readJson(req);
        const note = this.engine.addNote(body);
        this._setHeaders(res);
        return res.end(JSON.stringify({ ok: true, note }));
      } catch (e) {
        this._setHeaders(res);
        res.statusCode = 400;
        return res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    }

    if (url.pathname.startsWith('/api/notes/') && url.pathname.endsWith('/csv') && req.method === 'GET') {
      const id = url.pathname.slice('/api/notes/'.length, -4);
      this._setHeaders(res, 'text/csv; charset=utf-8');
      return res.end(this.engine.exportNotesCsv(id));
    }

    if (url.pathname === '/api/annotations' && req.method === 'POST') {
      try {
        const body = await this._readJson(req);
        const stroke = this.engine.addAnnotation(body);
        this._setHeaders(res);
        return res.end(JSON.stringify({ ok: true, stroke }));
      } catch (e) {
        this._setHeaders(res);
        res.statusCode = 400;
        return res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    }

    if (url.pathname.startsWith('/api/annotations/') && req.method === 'GET') {
      const id = url.pathname.slice('/api/annotations/'.length);
      const frameParam = url.searchParams.get('frame');
      const items = this.engine.getAnnotations(id, frameParam !== null ? Number(frameParam) : null);
      this._setHeaders(res);
      return res.end(JSON.stringify({ ok: true, annotations: items }));
    }

    if (url.pathname === '/api/workers' && req.method === 'POST') {
      try {
        const body = await this._readJson(req);
        const worker = this.engine.registerWorker(body);
        this._setHeaders(res);
        return res.end(JSON.stringify({ ok: true, worker }));
      } catch (e) {
        this._setHeaders(res);
        res.statusCode = 400;
        return res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    }

    this._setHeaders(res);
    res.statusCode = 404;
    res.end(JSON.stringify({ ok: false, error: 'Not found' }));
  }

  async start(host = '0.0.0.0') {
    for (let offset = 0; offset < 10; offset++) {
      const candidate = this.port + offset;
      try {
        await new Promise((resolve, reject) => {
          const srv = http.createServer((req, res) => this._handle(req, res));
          srv.headersTimeout = 10000;
          srv.requestTimeout = 30000;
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

module.exports = { BeamDailiesServer };
