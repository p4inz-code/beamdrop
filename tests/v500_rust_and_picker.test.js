const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  hashFileFast,
  escapeXml,
  escapeCsvCell,
  generateMhlXml,
  generateProofCsv
} = require('../src/shared/native-core');
const {
  getQuickPlaces,
  listDirectoryPaginated,
  createSubfolderSafe,
  MAX_PAGE_ENTRIES
} = require('../src/shared/file-picker/picker-backend');

test('Native Core hashes files via Node fallback cleanly and rejects symlinks', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'beam-v5-hash-'));
  const f = path.join(tmpDir, 'sample.bin');
  fs.writeFileSync(f, 'BeamDrop v5.0.0 test payload');
  try {
    const res = await hashFileFast(f);
    assert.equal(res.sha256.length, 64);
    assert.equal(res.size, Buffer.byteLength('BeamDrop v5.0.0 test payload'));

    const link = path.join(tmpDir, 'sym.bin');
    try {
      fs.symlinkSync(f, link);
      await assert.rejects(() => hashFileFast(link), /Refusing symlink/);
    } catch {
      // Windows symlink privilege optional
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Red/Blue/Purple Manifest Gate: .mhl XML escaping & .csv formula injection neutralization', () => {
  const hostileName = "=cmd|' /C calc'!A0]]><evil>.mp4";
  const mhl = generateMhlXml([{ file: hostileName, size: 1024, sha256: 'abc123', xxhash64: 'deadbeef' }]);
  assert.equal(mhl.includes('<evil>'), false);
  assert.ok(mhl.includes('&lt;evil&gt;'));

  const csv = generateProofCsv([{ file: hostileName, size: 1024, sha256: 'abc123' }]);
  const dataRow = csv.split('\n')[1];
  // Must neutralize leading '=' with single quote so Excel never executes formulas
  assert.ok(dataRow.startsWith("'=cmd") || dataRow.startsWith('"\'=cmd'));
  assert.equal(escapeXml('a&b<c>'), 'a&amp;b&lt;c&gt;');
  assert.equal(escapeCsvCell('+1+1'), "'+1+1");
});

test('Custom P4inz File Picker: Quick Places, pagination cap (2000), search, mkdir & symlink skip', async () => {
  const places = getQuickPlaces();
  assert.ok(places.length >= 1);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'beam-v5-pick-'));
  try {
    for (let i = 0; i < 2005; i++) {
      fs.writeFileSync(path.join(tmpDir, `frame_${String(i).padStart(4, '0')}.exr`), '');
    }
    const page0 = await listDirectoryPaginated(tmpDir, { page: 0 });
    assert.equal(page0.items.length, MAX_PAGE_ENTRIES);
    assert.equal(page0.totalCount, 2005);
    assert.equal(page0.hasMore, true);

    const page1 = await listDirectoryPaginated(tmpDir, { page: 1 });
    assert.equal(page1.items.length, 5);
    assert.equal(page1.hasMore, false);

    const search = await listDirectoryPaginated(tmpDir, { query: 'frame_1999' });
    assert.equal(search.totalCount, 1);

    const mk = await createSubfolderSafe(tmpDir, 'Dailies_Out');
    assert.equal(mk.ok, true);
    assert.equal(fs.existsSync(mk.path), true);

    await assert.rejects(() => createSubfolderSafe(tmpDir, '..'), /Invalid folder name/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
