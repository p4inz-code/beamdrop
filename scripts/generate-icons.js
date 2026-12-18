// Generates 512x512 PNG and multi-resolution Windows .ico files from build/*.svg
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

function findBrowser() {
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('No Chromium/Edge binary found to rasterize icons.');
}

function packIco(pngEntries) {
  // ICONDIR (6 bytes) + ICONDIRENTRY (16 bytes each) + PNG payloads
  const count = pngEntries.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = ICO
  header.writeUInt16LE(count, 4);

  const dirEntries = [];
  let offset = 6 + count * 16;
  for (const { size, buf } of pngEntries) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2); // color palette
    entry.writeUInt8(0, 3); // reserved
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bpp
    entry.writeUInt32LE(buf.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += buf.length;
  }
  return Buffer.concat([header, ...dirEntries, ...pngEntries.map((e) => e.buf)]);
}

async function main() {
  const buildDir = path.resolve(__dirname, '..', 'build');
  const targets = ['beamstream-icon', 'installer-suite-icon', 'portable-icon'];
  const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    for (const name of targets) {
      const svgPath = path.join(buildDir, `${name}.svg`);
      const svg = fs.readFileSync(svgPath, 'utf8');
      await page.setViewportSize({ width: 512, height: 512 });
      await page.setContent(`<!DOCTYPE html><html><body style="margin:0;background:transparent;overflow:hidden;">${svg}</body></html>`);
      const png512 = await page.screenshot({ omitBackground: true });
      fs.writeFileSync(path.join(buildDir, `${name}.png`), png512);

      const icoSizes = [256, 48, 32, 16];
      const pngEntries = [];
      for (const size of icoSizes) {
        await page.setViewportSize({ width: size, height: size });
        await page.setContent(`<!DOCTYPE html><html><body style="margin:0;background:transparent;overflow:hidden;"><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" width="${size}" height="${size}" style="display:block;" /></body></html>`);
        const buf = await page.screenshot({ omitBackground: true });
        pngEntries.push({ size, buf });
      }
      fs.writeFileSync(path.join(buildDir, `${name}.ico`), packIco(pngEntries));
      console.log(`Generated ${name}.png + ${name}.ico`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
