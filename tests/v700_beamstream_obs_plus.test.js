const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const {
  buildFfmpegArgs,
  selectFallbackEncoder,
  detectHardwareEncoders,
  redactSupportText,
  buildSupportBundle
} = require('../apps/beamstream/encoder');
const { ReplayBuffer } = require('../apps/beamstream/recorder');
const { BeamStreamServer } = require('../apps/beamstream/server');
const { SceneCompositor } = require('../apps/beamstream/compositor');
const { HotkeyRegistry } = require('../apps/beamstream/hotkeys');
const { AudioMixer } = require('../apps/beamstream/audio-mixer');
const { PluginRegistry } = require('../apps/beamstream/plugins');
const { handleObsWsMessage } = require('../apps/beamstream/obs-ws-bridge');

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
  assert.ok(evil.includes('1000000k'));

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
    cropTop: 0.95,
    opacity: 0.75,
    mask: 'kanvaz',
    lut: 'film',
    chromaKey: { enabled: true, color: '#00ff00', tolerance: 45 }
  });
  assert.equal(filters.cropTop, 0.9);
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

test('BeamStream encoder fallback chain, preset tuning, and audio bitrate clamping', () => {
  assert.equal(selectFallbackEncoder('h264_nvenc', ['h264_amf', 'libx264']), 'h264_amf');
  assert.equal(selectFallbackEncoder('h264_nvenc', ['libx264']), 'libx264');
  assert.equal(selectFallbackEncoder('h264_qsv', ['h264_qsv', 'libx264']), 'h264_qsv');

  const zl = buildFfmpegArgs({
    inputPath: 'in.mkv',
    outputPath: 'out.mp4',
    encoder: 'libx264',
    rateControl: 'CQP',
    cqp: 0,
    preset: 'zerolatency',
    audioBitrateKbps: 9999,
    container: 'mp4'
  });
  assert.ok(zl.includes('-tune') && zl.includes('zerolatency'));
  assert.ok(zl.includes('-crf') && zl.includes('0'));
  assert.ok(zl.includes('512k'));
});

test('BeamStream ReplayBuffer chapter/highlight markers sanitize, cap, and clear cleanly', () => {
  const rb = new ReplayBuffer({ maxMarkers: 10 });
  const m1 = rb.addMarker('Boss\nDefeated\t!', 'boss$kill');
  assert.equal(m1.label, 'Boss Defeated !');
  assert.equal(m1.category, 'bosskill');
  for (let i = 0; i < 15; i += 1) rb.addMarker(`Mark ${i}`, 'clip');
  assert.equal(rb.getMarkers().length, 10);
  const manifest = rb.exportMarkersManifest();
  assert.equal(manifest.schema, 'beamstream-markers-v1');
  assert.equal(manifest.markers.length, 10);
  rb.clear();
  assert.equal(rb.getMarkers().length, 0);
});

test('BeamStream /api/stream/health and /api/stream/markers enforce host auth and return telemetry', async () => {
  const srv = new BeamStreamServer({ port: 0, airgapMode: true });
  await srv.start();
  const port = srv.port;
  try {
    const unauth = await fetch(`http://127.0.0.1:${port}/api/stream/health`);
    assert.equal(unauth.status, 403);

    const headers = { 'x-beamstream-host': srv.hostSecret, 'content-type': 'application/json' };
    const postRes = await fetch(`http://127.0.0.1:${port}/api/stream/markers`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ label: 'Clutch Play\nRound 4', category: 'clutch!' })
    });
    assert.equal(postRes.status, 200);
    const postJson = await postRes.json();
    assert.equal(postJson.ok, true);
    assert.equal(postJson.marker.label, 'Clutch Play Round 4');
    assert.equal(postJson.marker.category, 'clutch');

    const stateRes = await fetch(`http://127.0.0.1:${port}/api/host/state`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ bitrateMbps: 0, quality: '4k120' })
    });
    assert.equal(stateRes.status, 200);

    const healthRes = await fetch(`http://127.0.0.1:${port}/api/stream/health`, { headers });
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.maxSpectators, 128);
    assert.equal(health.bitrateMbps, 0);
    assert.equal(health.quality, '4k120');
    assert.equal(health.markerCount, 1);
  } finally {
    await srv.stop();
  }
});

test('BeamStream SceneCompositor supports wipe/zoom transitions, custom source styling, and customizable corner watermark', () => {
  const comp = new SceneCompositor({ width: 1920, height: 1080 });
  assert.equal(comp.watermark.enabled, true);
  assert.equal(comp.watermark.text, 'Powered by BeamStream');

  const wm = comp.setWatermark({ position: 'top-left', text: 'Powered by Studio\n', opacity: 0.5, scale: 1.2 });
  assert.equal(wm.position, 'top-left');
  assert.equal(wm.text, 'Powered by Studio');
  assert.equal(wm.opacity, 0.5);

  const sc = comp.addScene('Custom Overlay');
  const txt = comp.addSource(sc.id, { type: 'text', label: 'Badge', text: 'Live', x: 40, y: 40, w: 300, h: 80 });
  const updated = comp.updateSource(sc.id, txt.id, { textColor: '#22c55e', bgColor: '#111114', fontSize: 48 });
  assert.equal(updated.textColor, '#22c55e');
  assert.equal(updated.fontSize, 48);

  comp.switchScene(sc.id, { transition: 'wipe', durationMs: 300 });
  assert.equal(comp.transition.type, 'wipe');
  comp.switchScene('scene-main', { transition: 'zoom', durationMs: 250 });
  assert.equal(comp.transition.type, 'zoom');

  const exported = comp.exportProfile();
  assert.equal(exported.watermark.position, 'top-left');
  const comp2 = new SceneCompositor();
  comp2.importProfile(exported);
  assert.equal(comp2.watermark.text, 'Powered by Studio');
});

test('BeamStream AudioMixer DSP, Auto-Ducking, PluginRegistry & OBS-WS v5 Bridge', async () => {
  const mixer = new AudioMixer();
  const dsp = mixer.setTrackDsp('desktop', { autoDuck: true, compressor: true, gainBoostDb: 6 });
  assert.equal(dsp.autoDuck, true);
  assert.equal(dsp.gainBoostDb, 6);
  mixer.setMuted('mic', false);
  assert.equal(mixer.applyDucking(true), 0.35);
  assert.equal(mixer.applyDucking(false), 1.0);

  const reg = new PluginRegistry();
  assert.ok(reg.listPlugins().length >= 3);
  const custom = reg.registerPlugin({ id: 'My-Widget', name: 'Chat Ticker', capabilities: ['widget'] });
  assert.equal(custom.id, 'my-widget');
  assert.equal(reg.setPluginEnabled('my-widget', false).enabled, false);

  const comp = new SceneCompositor({ width: 1920, height: 1080 });
  const crop916 = comp.getVerticalCropRect();
  assert.equal(crop916.w, 608);
  assert.equal(crop916.h, 1080);
  comp.setAutoSwitchRules([{ pattern: 'elden ring', sceneId: 'scene-main' }]);
  assert.equal(comp.matchAutoSwitchScene('ELDEN RING - Steam'), 'scene-main');

  const added = comp.addSource('scene-main', { type: 'text', label: 'Sub Goal', text: '45/50', x: 50, y: 50, w: 300, h: 60 });
  const cloned = comp.duplicateSource('scene-main', added.id);
  assert.ok(cloned && cloned.id !== added.id);
  assert.equal(cloned.x, 74);
  assert.equal(comp.undo(), true);
  assert.equal(comp.getActiveScene().sources.some((s) => s.id === cloned.id), false);
  assert.equal(comp.redo(), true);
  assert.equal(comp.getActiveScene().sources.some((s) => s.id === cloned.id), true);
  comp.setSourceTransform('scene-main', added.id, { x: 400, y: 300, w: 500, h: 100 });
  const resetRect = comp.resetSourceTransform('scene-main', added.id);
  assert.equal(resetRect.x, 60);
  assert.equal(resetRect.w, 680);

  const srv = new BeamStreamServer({ port: 0, airgapMode: true });
  await srv.start();
  const port = srv.port;
  try {
    const headers = { 'x-beamstream-host': srv.hostSecret, 'content-type': 'application/json' };
    const plugs = await fetch(`http://127.0.0.1:${port}/api/plugins`, { headers }).then((r) => r.json());
    assert.ok(Array.isArray(plugs.plugins) && plugs.plugins.length >= 3);

    const speedRes = await fetch(`http://127.0.0.1:${port}/api/stream/speedtest`, { headers });
    assert.equal(speedRes.status, 200);
    assert.equal((await speedRes.arrayBuffer()).byteLength, 512 * 1024);

    const obsVer = handleObsWsMessage(srv, { op: 6, d: { requestType: 'GetVersion', requestId: '1' } });
    assert.equal(obsVer.op, 7);
    assert.equal(obsVer.d.requestStatus.result, true);
    assert.equal(obsVer.d.responseData.obsWebSocketVersion, '5.5.0');
  } finally {
    await srv.stop();
  }
});
