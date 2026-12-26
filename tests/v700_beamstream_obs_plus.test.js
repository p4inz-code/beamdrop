const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const {
  buildFfmpegArgs,
  detectHardwareEncoders,
  redactSupportText,
  buildSupportBundle
} = require('../apps/beamstream/encoder');
const { SceneCompositor } = require('../apps/beamstream/compositor');
const { HotkeyRegistry } = require('../apps/beamstream/hotkeys');

test('BeamStream encoder builds safe MKV, WebM, and MP4 FFmpeg args with allowlisted encoders', () => {
  const mkv = buildFfmpegArgs({
    inputPath: 'in.webm',
    outputPath: 'out.mkv',
    encoder: 'h264_nvenc',
    rateControl: 'CQP',
    cqp: 19,
    container: 'mkv'
  });
  assert.ok(mkv.includes('h264_nvenc'));
  assert.ok(mkv.includes('matroska'));
  assert.ok(mkv.includes('-qp'));

  const evil = buildFfmpegArgs({
    inputPath: 'in.webm',
    outputPath: 'out.mkv',
    encoder: 'h264_nvenc; rm -rf /',
    rateControl: 'CBR',
    bitrateKbps: 9999999,
    container: 'webm'
  });
  assert.equal(evil.some((a) => a.includes('rm -rf')), false);
  assert.ok(evil.includes('libvpx-vp9'));
  assert.ok(evil.includes('100000k'));

  const info = detectHardwareEncoders();
  assert.ok(Array.isArray(info.encoders));
  assert.ok(info.encoders.includes('libx264'));
});

test('BeamStream Support Bundle redacts user paths, PINs, tokens, and passwords', () => {
  const raw = 'C:\\Users\\Alice\\Videos\\clip.mkv token=abc12345 pin=9988 bd_token=secret99';
  const redacted = redactSupportText(raw);
  assert.equal(redacted.includes('Alice'), false);
  assert.equal(redacted.includes('abc12345'), false);
  assert.equal(redacted.includes('9988'), false);
  assert.equal(redacted.includes('secret99'), false);

  const bundle = buildSupportBundle({
    version: '7.0.0',
    vigemDetected: true,
    recentLogs: [raw]
  });
  assert.equal(bundle.schema, 'beamstream-support-v1');
  assert.equal(bundle.vigemDetected, true);
  assert.equal(bundle.recentLogs[0].includes('Alice'), false);
});

test('SceneCompositor supports per-source filters, clamping, and safe .beamprofile.json import/export', () => {
  const comp = new SceneCompositor();
  const sc = comp.getActiveScene();
  const src = comp.addSource(sc.id, { type: 'webcam', label: 'Cam', x: 20, y: 20, w: 320, h: 180 });
  const filters = comp.setSourceFilters(sc.id, src.id, {
    cropTop: 0.9,
    opacity: 0.75,
    mask: 'kanvaz',
    lut: 'film',
    chromaKey: { enabled: true, color: '#00ff00', tolerance: 45 }
  });
  assert.equal(filters.cropTop, 0.45);
  assert.equal(filters.opacity, 0.75);
  assert.equal(filters.mask, 'kanvaz');
  assert.equal(filters.lut, 'film');
  assert.equal(filters.chromaKey.enabled, true);

  const profile = comp.exportProfile({ layout: 'Game Caster', hotkeys: { toggle_stream: 'Ctrl+Shift+S' } });
  const comp2 = new SceneCompositor();
  const imported = comp2.importProfile(profile);
  assert.equal(imported.layout, 'Game Caster');
  assert.equal(comp2.scenes[0].sources.length, sc.sources.length);

  assert.throws(() => comp2.importProfile({ schema: 'bad' }), /Invalid/);
});

test('HotkeyRegistry detects conflicts and sanitizes prototype keys on import', () => {
  const reg = new HotkeyRegistry();
  const conflict = reg.setBinding('toggle_record', 'Ctrl+Shift+S');
  assert.equal(conflict.ok, false);
  assert.equal(conflict.conflict, 'toggle_stream');

  const ok = reg.setBinding('toggle_record', 'ctrl+alt+r');
  assert.equal(ok.ok, true);
  assert.equal(ok.accelerator, 'Ctrl+Alt+R');

  const exported = reg.importBindings(JSON.parse('{"__proto__":{"polluted":true},"save_replay":"F9"}'));
  assert.equal(({}).polluted, undefined);
  assert.equal(exported.save_replay, 'F9');
});

test('BeamStream renderer includes v7.0 workspace presets, container selector, popout docks, and support bundle', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'apps', 'beamstream', 'renderer', 'index.html'), 'utf8');
  assert.ok(html.includes('data-act="ws-game"'));
  assert.ok(html.includes('data-act="popout-preview"'));
  assert.ok(html.includes('id="cs-container"'));
  assert.ok(html.includes('id="btn-copy-support"'));
  assert.ok(html.includes('../hotkeys.js'));
});
