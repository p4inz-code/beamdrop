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

// 1. Static Security & P4INZ_RULES Audit across src/ and apps/beamstream/
for (const base of ['src', 'apps/beamstream']) {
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
      if (/\btitle="/.test(txt) && !rel.startsWith('src/renderer/')) {
        failures.push(`Native title= hover hint in ${rel}`);
      }
    }
  }
}

// 2. Docs version sync
try {
  execFileSync(process.execPath, [path.join(root, 'scripts/sync-docs-version.js')], { stdio: 'inherit' });
} catch {
  failures.push('sync-docs-version.js failed');
}

if (failures.length) {
  console.error('STATIC AUDIT FAILURES:\n - ' + failures.join('\n - '));
  process.exit(1);
}
console.log('Static Security & Rule Audit PASSED.');

// 3. Repeated 3x Soak across core + security + BeamStream + 1x E2E
const soakSuites = [
  'tests/security_hardgate.test.js',
  'tests/beamstream.test.js',
  'tests/mesh.test.js',
  'tests/server.test.js',
  'tests/stress_redteam.test.js',
  'tests/v320_security_perf.test.js',
  'tests/v330_creator.test.js'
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
