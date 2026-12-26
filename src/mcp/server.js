// Beam Suite Localhost-Only MCP Server (stdio + optional 127.0.0.1:5080..5089 HTTP)
// Hard-gated: strict loopback Host/Origin, Bearer token, 1 MB cap, least-privilege tools.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { runDoctor } = require('../shared/doctor');
const { getNetworkInterfaces } = require('../network');
const { stripPrototypeKeys } = require('../shared/fleet-profile');

const MAX_BODY_BYTES = 1024 * 1024; // 1 MB DoS cap
const FORBIDDEN_TOOLS = new Set([
  'disable_airgap',
  'disable_pin',
  'enable_remote_input',
  'read_trusted_devices',
  'read_secrets'
]);

const TOOLS = [
  {
    name: 'beam_doctor',
    description: 'Run Beam Doctor pre-flight diagnostics (ports, FFmpeg, network, LongPaths, disk headroom).',
    inputSchema: { type: 'object', properties: { saveDir: { type: 'string' } }, additionalProperties: false }
  },
  {
    name: 'beam_status',
    description: 'Return non-sensitive Beam Suite runtime status (version, platform, active interfaces).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'beam_mesh_peers',
    description: 'List detected LAN, USB tethering, and VPN/Tailscale interfaces (never exposes secrets).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'beam_share_paths',
    description: 'Validate and stage existing local file/folder paths (symlink-safe canonicalization).',
    inputSchema: {
      type: 'object',
      properties: { paths: { type: 'array', items: { type: 'string' } } },
      required: ['paths'],
      additionalProperties: false
    }
  }
];

function canonicalizeSafePaths(rawPaths) {
  if (!Array.isArray(rawPaths) || rawPaths.length === 0 || rawPaths.length > 100) {
    throw new Error('paths must be an array of 1..100 strings');
  }
  const staged = [];
  for (const p of rawPaths) {
    if (typeof p !== 'string' || !p.trim() || p.includes('\0')) {
      throw new Error('Invalid path argument');
    }
    const resolved = path.resolve(p);
    const lst = fs.lstatSync(resolved);
    if (lst.isSymbolicLink()) {
      throw new Error(`Refusing symlink path: ${resolved}`);
    }
    const real = fs.realpathSync(resolved);
    if (real.toLowerCase() !== resolved.toLowerCase() && process.platform === 'win32') {
      throw new Error(`Refusing junction/reparse path: ${resolved}`);
    }
    staged.push({ path: real, isDirectory: lst.isDirectory(), size: lst.size });
  }
  return staged;
}

class BeamMcpServer {
  constructor({ version = '6.0.0', token = null, onStagePaths = null, logger = null } = {}) {
    this.version = version;
    this.token = token || crypto.randomBytes(32).toString('hex');
    this.onStagePaths = onStagePaths;
    this.logger = logger;
    this.httpServer = null;
    this.port = null;
  }

  async callTool(name, args = {}) {
    if (FORBIDDEN_TOOLS.has(name)) {
      throw new Error(`Forbidden privileged operation: ${name}`);
    }
    const cleanArgs = stripPrototypeKeys(args || {});
    if (name === 'beam_doctor') {
      return await runDoctor({ saveDir: typeof cleanArgs.saveDir === 'string' ? cleanArgs.saveDir : undefined });
    }
    if (name === 'beam_status') {
      return {
        suite: 'Beam Suite',
        version: this.version,
        platform: process.platform,
        arch: process.arch,
        airgapSafe: true,
        ports: { drop: 5050, stream: 5070, mcp: this.port || 5080 }
      };
    }
    if (name === 'beam_mesh_peers') {
      const netInfo = getNetworkInterfaces();
      const ifaces = Array.isArray(netInfo) ? netInfo : (netInfo?.interfaces || []);
      return { interfaces: ifaces };
    }
    if (name === 'beam_share_paths') {
      const staged = canonicalizeSafePaths(cleanArgs.paths);
      if (typeof this.onStagePaths === 'function') {
        await this.onStagePaths(staged.map((s) => s.path));
      }
      return { stagedCount: staged.length, staged };
    }
    throw new Error(`Unknown tool: ${name}`);
  }

  async handleJsonRpc(rawReq) {
    const req = stripPrototypeKeys(rawReq);
    if (!req || typeof req !== 'object' || req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
      return { jsonrpc: '2.0', id: req?.id ?? null, error: { code: -32600, message: 'Invalid Request' } };
    }
    const id = req.id ?? null;
    try {
      if (req.method === 'initialize') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: '2024-11-05',
            serverInfo: { name: 'beam-suite-mcp', version: this.version },
            capabilities: { tools: {} }
          }
        };
      }
      if (req.method === 'tools/list') {
        return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
      }
      if (req.method === 'tools/call') {
        const toolName = req.params?.name;
        const toolArgs = req.params?.arguments || {};
        const out = await this.callTool(toolName, toolArgs);
        return {
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out }
        };
      }
      return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${req.method}` } };
    } catch (err) {
      return { jsonrpc: '2.0', id, error: { code: -32000, message: err?.message || 'Tool execution error' } };
    }
  }

  isAllowedLoopbackRequest(req) {
    const host = String(req.headers.host || '').toLowerCase();
    const expected1 = `127.0.0.1:${this.port}`;
    const expected2 = `localhost:${this.port}`;
    if (host !== expected1 && host !== expected2) return false;
    const origin = req.headers.origin;
    if (origin) {
      const o = String(origin).toLowerCase();
      if (!o.startsWith('http://127.0.0.1:') && !o.startsWith('http://localhost:')) return false;
    }
    return true;
  }

  hasValidBearer(req) {
    const auth = String(req.headers.authorization || '');
    if (!auth.startsWith('Bearer ')) return false;
    const supplied = Buffer.from(auth.slice(7));
    const expected = Buffer.from(this.token);
    if (supplied.length !== expected.length) return false;
    return crypto.timingSafeEqual(supplied, expected);
  }

  async startHttp(basePort = 5080) {
    for (let offset = 0; offset < 10; offset++) {
      const candidate = basePort === 0 ? 0 : basePort + offset;
      try {
        await this.#listenOnce(candidate);
        return this.port;
      } catch (err) {
        if (err.code !== 'EADDRINUSE' || basePort === 0) throw err;
      }
    }
    throw new Error('No free MCP loopback port in 5080..5089');
  }

  #listenOnce(port) {
    return new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => {
        if (!this.isAllowedLoopbackRequest(req)) {
          this.logger?.warn?.('MCP', `Blocked non-loopback Host/Origin: ${req.headers.host || ''}`);
          res.writeHead(403, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Forbidden host or origin' }));
        }
        if (!this.hasValidBearer(req)) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Unauthorized' }));
        }
        if (req.method !== 'POST' || req.url.split('?')[0] !== '/mcp') {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Not found' }));
        }
        let bytes = 0;
        const chunks = [];
        let aborted = false;
        req.on('data', (chunk) => {
          bytes += chunk.length;
          if (bytes > MAX_BODY_BYTES) {
            aborted = true;
            res.writeHead(413, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Payload too large' }));
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });
        req.on('end', async () => {
          if (aborted) return;
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            const reply = await this.handleJsonRpc(parsed);
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify(reply));
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Invalid JSON' }));
          }
        });
      });

      srv.headersTimeout = 5000;
      srv.requestTimeout = 15000;
      srv.maxConnections = 32;

      srv.once('error', reject);
      srv.listen(port, '127.0.0.1', () => {
        this.httpServer = srv;
        this.port = srv.address().port;
        resolve(this.port);
      });
    });
  }

  stop() {
    if (this.httpServer) {
      this.httpServer.closeAllConnections?.();
      this.httpServer.close();
      this.httpServer = null;
    }
  }

  startStdio() {
    let buf = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', async (chunk) => {
      buf += chunk;
      let idx;
      while ((idx = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        try {
          const req = JSON.parse(line);
          const reply = await this.handleJsonRpc(req);
          process.stdout.write(JSON.stringify(reply) + '\n');
        } catch {
          process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n');
        }
      }
    });
  }
}

module.exports = { BeamMcpServer, canonicalizeSafePaths, TOOLS, FORBIDDEN_TOOLS };
