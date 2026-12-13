#!/usr/bin/env node
// BeamDrop Rule 9 Check: verifies docs/ version strings and relative links stay in sync with package.json

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const ver = pkg.version;
const docsDir = path.join(root, 'docs');
const htmlFiles = fs.readdirSync(docsDir).filter((f) => f.endsWith('.html'));

const errors = [];
for (const file of htmlFiles) {
  const html = fs.readFileSync(path.join(docsDir, file), 'utf8');
  if (!html.includes(`v${ver}`)) {
    errors.push(`${file}: missing version badge v${ver}`);
  }
  const hrefMatches = [...html.matchAll(/href="([^"#?]+)"/g)].map((m) => m[1]);
  for (const href of hrefMatches) {
    if (href.startsWith('http') || href.startsWith('mailto:') || href.includes('${')) continue;
    if (!fs.existsSync(path.join(docsDir, href))) {
      errors.push(`${file}: broken local href "${href}"`);
    }
  }
}

if (errors.length > 0) {
  console.error('Rule 9 Docs Sync Check FAILED:\n' + errors.join('\n'));
  process.exit(1);
}
console.log(`Rule 9 Docs Sync Check PASSED (${htmlFiles.length} HTML pages verified for v${ver}).`);
