// Tamper-Evident Hash-Chained Audit Log & Ed25519 Studio Role Enforcement
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { sanitizePlainObject } = require('./studio-store');

const ROLE_RANK = {
  Guest: 0,
  Artist: 1,
  Lead: 2,
  Admin: 3
};

const ACTION_MIN_ROLE = {
  'room:join': 'Guest',
  'transfer:read': 'Guest',
  'transfer:write': 'Artist',
  'lock:acquire': 'Artist',
  'lock:release': 'Artist',
  'dailies:note': 'Artist',
  'lock:force-unlock': 'Lead',
  'dailies:approve': 'Lead',
  'policy:update': 'Admin',
  'airgap:disable': 'Admin',
  'audit:wipe': 'Admin'
};

const GENESIS_HASH = '0'.repeat(64);

function createStudioIdentity({ name = os.userInfo().username, role = 'Artist' } = {}) {
  const cleanRole = Object.prototype.hasOwnProperty.call(ROLE_RANK, role) ? role : 'Artist';
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pubPem = publicKey.export({ type: 'spki', format: 'pem' });
  const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const fingerprint = crypto.createHash('sha256').update(pubPem).digest('hex').slice(0, 16);
  return {
    name: String(name || 'artist').slice(0, 64),
    role: cleanRole,
    fingerprint,
    publicKeyPem: pubPem,
    privateKeyPem: privPem
  };
}

function assertRolePermission(role, action) {
  const userRank = ROLE_RANK[role];
  if (userRank === undefined) {
    throw new Error(`Unknown studio role: ${String(role)}`);
  }
  const requiredRole = ACTION_MIN_ROLE[action] || 'Artist';
  const requiredRank = ROLE_RANK[requiredRole];
  if (userRank < requiredRank) {
    throw new Error(`Permission denied: role "${role}" cannot perform "${action}" (requires "${requiredRole}")`);
  }
  return true;
}

function canonicalPayload(entry) {
  return JSON.stringify({
    seq: entry.seq,
    ts: entry.ts,
    actor: entry.actor,
    role: entry.role,
    fingerprint: entry.fingerprint || '',
    action: entry.action,
    target: entry.target || '',
    meta: entry.meta || {},
    prevHash: entry.prevHash
  });
}

function computeEntryHash(entry) {
  return crypto.createHash('sha256').update(canonicalPayload(entry)).digest('hex');
}

class StudioAuditLog {
  constructor({
    logPath = path.join(os.homedir(), '.beam-studio', 'audit.jsonl')
  } = {}) {
    this.logPath = path.resolve(logPath);
  }

  _ensureDir() {
    const dir = path.dirname(this.logPath);
    if (fs.existsSync(dir)) {
      const st = fs.lstatSync(dir);
      if (st.isSymbolicLink() || !st.isDirectory()) {
        throw new Error('Refusing symlinked audit log directory');
      }
    } else {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (fs.existsSync(this.logPath) && fs.lstatSync(this.logPath).isSymbolicLink()) {
      throw new Error('Refusing symlinked audit log file');
    }
  }

  readEntries() {
    if (!fs.existsSync(this.logPath)) return [];
    if (fs.lstatSync(this.logPath).isSymbolicLink()) {
      throw new Error('Refusing symlinked audit log file');
    }
    const lines = fs.readFileSync(this.logPath, 'utf8')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    return lines.map((line, idx) => {
      try {
        return sanitizePlainObject(JSON.parse(line));
      } catch (e) {
        throw new Error(`Corrupt audit entry at line ${idx + 1}: ${e.message}`);
      }
    });
  }

  append({
    actor = os.userInfo().username,
    role = 'Artist',
    action,
    target = '',
    meta = {},
    privateKeyPem = null,
    fingerprint = ''
  } = {}) {
    if (!action || typeof action !== 'string') throw new Error('Audit entry requires action');
    assertRolePermission(role, action);
    this._ensureDir();

    const existing = this.readEntries();
    const last = existing.length ? existing[existing.length - 1] : null;
    const seq = last ? last.seq + 1 : 1;
    const prevHash = last ? last.entryHash : GENESIS_HASH;

    const entry = {
      seq,
      ts: new Date().toISOString(),
      actor: String(actor).slice(0, 64),
      role,
      fingerprint: String(fingerprint || '').slice(0, 32),
      action,
      target: String(target || '').slice(0, 260),
      meta: meta && typeof meta === 'object' ? meta : {},
      prevHash
    };
    entry.entryHash = computeEntryHash(entry);

    if (privateKeyPem) {
      const sig = crypto.sign(null, Buffer.from(entry.entryHash, 'utf8'), privateKeyPem);
      entry.signature = sig.toString('base64');
    }

    fs.appendFileSync(this.logPath, `${JSON.stringify(entry)}\n`, 'utf8');
    return entry;
  }

  verifyChain({ publicKeysByFingerprint = null } = {}) {
    const entries = this.readEntries();
    let expectedPrev = GENESIS_HASH;
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (entry.seq !== i + 1) {
        return { valid: false, brokenAt: i + 1, reason: `Sequence mismatch at #${i + 1}` };
      }
      if (entry.prevHash !== expectedPrev) {
        return { valid: false, brokenAt: i + 1, reason: `prevHash mismatch at #${i + 1}` };
      }
      const recomputed = computeEntryHash(entry);
      if (entry.entryHash !== recomputed) {
        return { valid: false, brokenAt: i + 1, reason: `entryHash tamper detected at #${i + 1}` };
      }
      if (entry.signature && publicKeysByFingerprint && entry.fingerprint) {
        const pubPem = publicKeysByFingerprint[entry.fingerprint];
        if (pubPem) {
          const ok = crypto.verify(
            null,
            Buffer.from(entry.entryHash, 'utf8'),
            pubPem,
            Buffer.from(entry.signature, 'base64')
          );
          if (!ok) {
            return { valid: false, brokenAt: i + 1, reason: `Invalid Ed25519 signature at #${i + 1}` };
          }
        }
      }
      expectedPrev = entry.entryHash;
    }
    return { valid: true, count: entries.length, headHash: expectedPrev };
  }

  exportSignedCheckpoint(identity = null) {
    const verification = this.verifyChain();
    const checkpoint = {
      schema: 'beam-audit-checkpoint-v1',
      generatedAt: new Date().toISOString(),
      valid: verification.valid,
      count: verification.count || 0,
      headHash: verification.headHash || GENESIS_HASH
    };
    const digest = crypto.createHash('sha256').update(JSON.stringify(checkpoint)).digest('hex');
    checkpoint.sha256 = digest;
    if (identity?.privateKeyPem) {
      checkpoint.fingerprint = identity.fingerprint || '';
      checkpoint.signature = crypto.sign(null, Buffer.from(digest, 'utf8'), identity.privateKeyPem).toString('base64');
    }
    return checkpoint;
  }
}

module.exports = {
  StudioAuditLog,
  ROLE_RANK,
  ACTION_MIN_ROLE,
  GENESIS_HASH,
  createStudioIdentity,
  assertRolePermission,
  computeEntryHash
};
