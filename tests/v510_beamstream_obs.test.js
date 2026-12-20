const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { SceneCompositor } = require('../apps/beamstream/compositor');
const { AudioMixer } = require('../apps/beamstream/audio-mixer');
const { ReplayBuffer } = require('../apps/beamstream/recorder');

test('SceneCompositor: scenes, Cut/Fade transitions, Z-order, and locked source guard', () => {
  const comp = new SceneCompositor({ width: 1280, height: 720 });
  assert.equal(comp.scenes.length, 3);
  assert.equal(comp.getActiveScene().id, 'scene-main');

  const custom = comp.addScene('Studio Talk');
  comp.switchScene(custom.id, { transition: 'fade', durationMs: 250, nowMs: 1000 });
  assert.equal(comp.getActiveScene().id, custom.id);
  assert.equal(comp.getTransitionAlpha(1125), 0.5);
  assert.equal(comp.getTransitionAlpha(1300), 1);

  const s1 = comp.addSource(custom.id, { type: 'text', label: 'Banner', text: 'Live', color: 'invalid-color' });
  const s2 = comp.addSource(custom.id, { type: 'color', label: 'BG', locked: true });
  assert.equal(s1.color, '#111114');
  assert.equal(comp.moveSource(custom.id, s2.id, -1), true);
  assert.equal(comp.getActiveScene().sources[0].id, s2.id);

  // Locked source cannot be deleted
  assert.equal(comp.removeSource(custom.id, s2.id), false);
  comp.toggleSourceLock(custom.id, s2.id);
  assert.equal(comp.removeSource(custom.id, s2.id), true);

  assert.equal(comp.renameScene(custom.id, 'Renamed Scene'), true);
  assert.equal(comp.getActiveScene().name, 'Renamed Scene');
  const updated = comp.updateSource(custom.id, s1.id, { x: 40, y: 80, text: 'Updated' });
  assert.equal(updated.x, 40);
  assert.equal(updated.text, 'Updated');
  comp.switchScene('scene-main', { transition: 'slide', durationMs: 300, nowMs: 2000 });
  assert.equal(comp.transition.type, 'slide');
  assert.equal(comp.getTransitionAlpha(2150), 0.5);
});

test('AudioMixer: gain clamping, mute toggles, and safe zero metering when muted', () => {
  const mixer = new AudioMixer();
  mixer.setGain('desktop', 500);
  assert.equal(mixer.tracks.desktop.gain, 2);
  mixer.setGain('mic', -20);
  assert.equal(mixer.tracks.mic.gain, 0);
  assert.equal(mixer.setMuted('desktop', true), true);
  const levels = mixer.sampleLevels();
  assert.equal(levels.desktop, 0);
  assert.equal(levels.mic, 0);
});

test('ReplayBuffer: preserves init segment and enforces strict RAM cap', () => {
  const buf = new ReplayBuffer({ maxChunks: 5, maxBytes: 1024 });
  const init = Buffer.alloc(64, 0x01);
  buf.push(init);
  for (let i = 0; i < 12; i++) {
    buf.push(Buffer.alloc(300, i));
  }
  const segs = buf.getSegments();
  assert.equal(segs[0], init, 'Init segment must always stay at index 0');
  assert.ok(buf.totalBytes <= 1024, 'Rolling chunks must respect maxBytes cap');
  assert.ok(segs.length <= 4, 'Eviction must drop oldest chunks under 1024B cap');
});

test('Shared P4inz UI Kit: enforces custom scrollbars, Kanvaz corners, and zero OS controls', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'shared', 'ui-kit', 'ui-kit.css'), 'utf8');
  assert.ok(css.includes('::-webkit-scrollbar'));
  assert.ok(/2px\s+10px/.test(css));
  assert.ok(!/<select|type=["'](range|color)["']/.test(css));
});
