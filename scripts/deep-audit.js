// Project Deep Audit Runner — Copyright (C) 2026 Atharva Patil (p4inz-code)
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const failures = [];

function walk(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

// 1. Static Security & P4INZ_RULES Audit across src/ and apps/
for (const base of ['src', 'apps']) {
  for (const file of walk(path.join(root, base))) {
    const rel = path.relative(root, file).replace(/\\/g, '/');
    const txt = fs.readFileSync(file, 'utf8');
    if (file.endsWith('.js')) {
      if (/(?<!\.)\b(execSync|exec)\s*\(|shell\s*:\s*true/.test(txt)) {
        failures.push(`Command-injection primitive in ${rel}`);
      }
      if (/new\s+BrowserWindow\s*\(/.test(txt)) {
        if (!/contextIsolation\s*:\s*true/.test(txt) || !/nodeIntegration\s*:\s*false/.test(txt)) {
          failures.push(`Weak BrowserWindow webPreferences in ${rel}`);
        }
      }
    }
    if (file.endsWith('.html')) {
      if (/<select\b|type=["'](range|color)["']/i.test(txt)) {
        failures.push(`Native OS form control in ${rel}`);
      }
      if (/\btitle="/.test(txt)) {
        failures.push(`Native title= hover hint in ${rel}`);
      }
    }
  }
}

// 2. Docs version sync & Persona Web Architecture Gate
try {
  execFileSync(process.execPath, [path.join(root, 'scripts/sync-docs-version.js')], { stdio: 'inherit' });
} catch {
  failures.push('sync-docs-version.js failed');
}
const docsRootFiles = fs.readdirSync(path.join(root, 'docs'));
for (const f of docsRootFiles) {
  if (f.endsWith('.css') || f.endsWith('.js') || f.endsWith('.md')) {
    failures.push(`Unorganized loose file in docs/ root: ${f} (move to assets/ or specs/)`);
  }
}
const siteJsPath = path.join(root, 'docs/assets/js/site.js');
if (!fs.existsSync(siteJsPath) || !fs.readFileSync(siteJsPath, 'utf8').includes('skip-link')) {
  failures.push('docs/assets/js/site.js missing accessible .skip-link');
}
for (const base of ['docs', 'src', 'apps/beamstream']) {
  for (const file of walk(path.join(root, base))) {
    if (!file.endsWith('.html')) continue;
    const rel = path.relative(root, file).replace(/\\/g, '/');
    const txt = fs.readFileSync(file, 'utf8');
    if (/(<button\b[^>]*>[^<]+<\/button>)\s*\1/.test(txt)) {
      failures.push(`Duplicate adjacent button found in ${rel}`);
    }
    if (base === 'docs' && /(?:Room \(64\)|Up to 64 Guests|64 Guests|64 guests)/.test(txt)) {
      failures.push(`Stale 64 Room Mode claim in ${rel} (should be 128)`);
    }
  }
}

// 11. Pre-Implementation Plan & Workflow Audit Gate
const specFiles = walk(path.join(root, 'docs/specs')).filter((f) => /PLAN\.md$/i.test(f));
if (specFiles.length === 0) {
  failures.push('No plan specs found under docs/specs/');
}
for (const sf of specFiles) {
  const rel = path.relative(root, sf).replace(/\\/g, '/');
  const txt = fs.readFileSync(sf, 'utf8');
  if (!/(Security|Auth|PIN|Zero-Trust)/i.test(txt)) {
    failures.push(`Plan ${rel} missing Security/Auth section (audit before implementation)`);
  }
  if (/:5060\b/.test(txt)) {
    failures.push(`Plan ${rel} references unsafe Chromium port 5060 (use 5070)`);
  }
}

const ciYml = fs.readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8');
for (const reqCmd of ['audit:static', 'test:hardgate', 'test:beamstream', 'test:mesh']) {
  if (!ciYml.includes(reqCmd)) failures.push(`.github/workflows/ci.yml missing required check: ${reqCmd}`);
}
const relYml = fs.readFileSync(path.join(root, '.github/workflows/release.yml'), 'utf8');
for (const reqCmd of ['audit:static', 'test:hardgate', 'test:beamstream', 'package.json']) {
  if (!relYml.includes(reqCmd)) failures.push(`.github/workflows/release.yml missing required check: ${reqCmd}`);
}

// 14. CSS Anti-Vibe-Code, Registration-Corner & Custom Scrollbar Audit (Rule 1 + Rule 2)
const cssTargets = [
  'src/renderer/style.css',
  'apps/beamstream/renderer/style.css',
  'src/mobile/mobile.css',
  'apps/launcher/renderer/style.css',
  'apps/beamlock/renderer/style.css',
  'apps/beamdailies/renderer/style.css',
  'apps/beamkvm/renderer/style.css',
  'apps/beamgate/renderer/style.css',
  'docs/assets/css/site.css'
];
for (const relCss of cssTargets) {
  const css = fs.readFileSync(path.join(root, relCss), 'utf8');
  if (!/2px\s+(?:9|10|12)px/.test(css)) {
    failures.push(`Rule 14: ${relCss} missing Kanvaz registration-corner geometry (2px 10px/12px)`);
  }
  if (!relCss.startsWith('docs/') && !/::-webkit-scrollbar/.test(css)) {
    failures.push(`Rule 16: ${relCss} missing custom ::-webkit-scrollbar styling (P4INZ_RULES Rule 1)`);
  }
}

// 15. DOM-to-Preload IPC Contract Audit (prevents dead renderer buttons)
function verifyPreloadContracts(rendererPath, preloadPath, apiName) {
  const rendererJs = fs.readFileSync(path.join(root, rendererPath), 'utf8');
  const preloadJs = fs.readFileSync(path.join(root, preloadPath), 'utf8');
  const callRe = new RegExp(`window\\.${apiName}\\.([A-Za-z0-9_]+)\\s*\\(`, 'g');
  const seen = new Set();
  let m;
  while ((m = callRe.exec(rendererJs)) !== null) {
    const fn = m[1];
    if (seen.has(fn)) continue;
    seen.add(fn);
    const defRe = new RegExp(`\\b${fn}\\s*:`);
    if (!defRe.test(preloadJs)) {
      failures.push(`Rule 15: ${rendererPath} calls ${apiName}.${fn}() which is missing from ${preloadPath}`);
    }
  }
}
verifyPreloadContracts('src/renderer/app.js', 'src/preload.js', 'beamdrop');
verifyPreloadContracts('apps/beamstream/renderer/app.js', 'apps/beamstream/preload.js', 'beamstream');
verifyPreloadContracts('apps/launcher/renderer/app.js', 'apps/launcher/preload.js', 'beamlauncher');
verifyPreloadContracts('apps/beamlock/renderer/app.js', 'apps/beamlock/preload.js', 'beamlock');
verifyPreloadContracts('apps/beamdailies/renderer/app.js', 'apps/beamdailies/preload.js', 'beamdailies');
verifyPreloadContracts('apps/beamkvm/renderer/app.js', 'apps/beamkvm/preload.js', 'beamkvm');
verifyPreloadContracts('apps/beamgate/renderer/app.js', 'apps/beamgate/preload.js', 'beamgate');

// 17. Unique RCA Static Audits (CSP inline handlers, Resource/Timer Hygiene, Duplicate DOM IDs, eval/Function)
for (const base of ['src', 'apps']) {
  for (const file of walk(path.join(root, base))) {
    const rel = path.relative(root, file).replace(/\\/g, '/');
    const txt = fs.readFileSync(file, 'utf8');
    if (file.endsWith('.html')) {
      if (/\bon(?:click|change|input|load|submit)=/i.test(txt)) {
        failures.push(`Rule 17: Inline HTML event handler in ${rel}`);
      }
      if (base === 'apps' && !/<style\b|unsafe-inline/.test(txt) && /\sstyle=["']/.test(txt)) {
        failures.push(`Rule 17: Inline style= attribute under strict CSP in ${rel}`);
      }
      const idCounts = new Map();
      let idMatch;
      const idRe = /\bid=["']([A-Za-z0-9_-]+)["']/g;
      while ((idMatch = idRe.exec(txt)) !== null) {
        idCounts.set(idMatch[1], (idCounts.get(idMatch[1]) || 0) + 1);
      }
      for (const [id, count] of idCounts) {
        if (count > 1) failures.push(`Rule 19: Duplicate DOM id="${id}" (${count}x) in ${rel}`);
      }
    }
    if (file.endsWith('.js')) {
      if (/\bfs\.openSync\s*\(/.test(txt) && !/\bfs\.closeSync\s*\(/.test(txt)) {
        failures.push(`Rule 18: fs.openSync without fs.closeSync in ${rel}`);
      }
      if (rel.endsWith('/main.js') && /\bsetInterval\s*\(/.test(txt) && !/\bclearInterval\s*\(/.test(txt)) {
        failures.push(`Rule 18: setInterval without clearInterval in ${rel}`);
      }
      if (/(?<![.\w])eval\s*\(|new\s+Function\s*\(/.test(txt)) {
        failures.push(`Rule 20: Dynamic code execution (eval/Function) in ${rel}`);
      }
    }
  }
}

if (failures.length) {
  console.error('STATIC AUDIT FAILURES:\n - ' + failures.join('\n - '));
  process.exit(1);
}
console.log('Static Security, Plan & Workflow Audit PASSED.');
if (process.argv.includes('--static-only')) {
  process.exit(0);
}

// 2b. Performance Benchmark Audit (Startup, /api/health p99, InputBridge throughput)
async function runPerfAudit() {
  const http = require('http');
  const os = require('os');
  const { BeamDropServer } = require(path.join(root, 'src/server'));
  const { BeamStreamServer } = require(path.join(root, 'apps/beamstream/server'));
  const { InputBridge } = require(path.join(root, 'apps/beamstream/input-bridge'));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'beam-perf-'));
  const dropSrv = new BeamDropServer({ port: 0, saveDir: tmpDir });
  const streamSrv = new BeamStreamServer({ port: 0, pin: '1234' });
  try {
    const t0 = performance.now();
    await dropSrv.start();
    const dropStartMs = performance.now() - t0;

    const t1 = performance.now();
    await streamSrv.start();
    const streamStartMs = performance.now() - t1;

    const latencies = [];
    for (let i = 0; i < 50; i++) {
      const s = performance.now();
      await new Promise((resolve, reject) => {
        http.get(`http://127.0.0.1:${dropSrv.port}/api/health`, (r) => {
          r.resume();
          r.on('end', resolve);
        }).on('error', reject);
      });
      latencies.push(performance.now() - s);
    }
    latencies.sort((a, b) => a - b);
    const p99 = latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.99))];

    const bridge = new InputBridge();
    bridge.setAllowRemoteInput(true);
    const viewer = { id: 'p1', slot: 'P1', canControl: true };
    const t2 = performance.now();
    for (let i = 0; i < 1000; i++) {
      bridge.processInput(viewer, { t: 'key', code: i % 2 ? 'KeyW' : 'KeyD', down: i % 2 === 0 });
    }
    const inputMs = performance.now() - t2;

    console.log(`Perf Audit: DropStart=${dropStartMs.toFixed(1)}ms, StreamStart=${streamStartMs.toFixed(1)}ms, HealthP99=${p99.toFixed(2)}ms, 1000-Input=${inputMs.toFixed(2)}ms`);
    if (dropStartMs > 250 || streamStartMs > 250 || p99 > 20 || inputMs > 40) {
      throw new Error('Performance budget exceeded');
    }
  } finally {
    await dropSrv.stop().catch(() => {});
    await streamSrv.stop().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

(async () => {
  await runPerfAudit();

  // 3. Repeated 3x Soak across core + security + BeamStream + 1x E2E
  const soakSuites = [
    'tests/security_hardgate.test.js',
    'tests/beamstream.test.js',
    'tests/mesh.test.js',
    'tests/server.test.js',
    'tests/stress_redteam.test.js',
    'tests/v320_security_perf.test.js',
    'tests/v330_creator.test.js',
    'tests/v430_launcher_cli_mcp.test.js',
    'tests/v500_rust_and_picker.test.js',
    'tests/v500_suite_apps.test.js',
    'tests/v510_beamstream_obs.test.js',
    'tests/v520_v530_pro.test.js'
  ];

  for (let round = 1; round <= 3; round++) {
    console.log(`\n=== DEEP AUDIT SOAK ROUND ${round}/3 ===`);
    for (const suite of soakSuites) {
      execFileSync(process.execPath, ['--test', path.join(root, suite)], { stdio: 'inherit' });
    }
  }

  console.log('\n=== DEEP AUDIT E2E VERIFICATION ===');
  execFileSync(process.execPath, ['--test', path.join(root, 'tests/e2e.test.js')], { stdio: 'inherit' });
  console.log('\nDEEP AUDIT COMPLETE: ALL CHECKS PASSED.');
})().catch((err) => {
  console.error('DEEP AUDIT FAILED:', err);
  process.exit(1);
});
