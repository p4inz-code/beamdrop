// BeamStream Source Classifier — Copyright (C) 2026 Atharva Patil (p4inz-code)

const EMULATOR_RE = /\b(retroarch|dolphin|pcsx2|rpcs3|ppsspp|bluestacks|mumu|nemudisplay|msi\s*app\s*player|hd-player|memu|gameloop|txgameassistant|waydroid|genymotion|ldplayer|nox|ryujinx|cemu|mame|citra|yuzu|xemu|duckstation|mgba|vita3k|flycast|mesen|snes9x|melonds|desmume|project64|xenia)\b/i;

function classifySource(s) {
  const id = String(s?.id || '');
  const name = String(s?.name || '');
  const isScreen = id.startsWith('screen:');
  const isEmulator = !isScreen && EMULATOR_RE.test(name);
  return {
    id,
    name,
    kind: isScreen ? 'screen' : 'window',
    isEmulator,
    thumbnail: s?.thumbnail && typeof s.thumbnail.toDataURL === 'function' ? s.thumbnail.toDataURL() : ''
  };
}

function suggestLayoutForSource(name) {
  const s = String(name || '');
  if (/\b(mame|flycast|street\s*fighter|tekken|king\s*of\s*fighters|arcade)\b/i.test(s)) return 'arcade';
  if (/\b(mario\s*kart|forza|gran\s*turismo|need\s*for\s*speed|f1|dirt|racing)\b/i.test(s)) return 'racing';
  return 'gamepad';
}

module.exports = { EMULATOR_RE, classifySource, suggestLayoutForSource };
