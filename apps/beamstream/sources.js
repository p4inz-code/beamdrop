// BeamStream Source Classifier — Copyright (C) 2026 Atharva Patil (p4inz-code)

const EMULATOR_RE = /\b(retroarch|dolphin|pcsx2|rpcs3|ppsspp|bluestacks|ldplayer|nox|ryujinx|cemu|mame|citra|yuzu|xemu|duckstation|mgba|vita3k|flycast|mesen|snes9x|melonds|desmume|project64|xenia)\b/i;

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

module.exports = { EMULATOR_RE, classifySource };
