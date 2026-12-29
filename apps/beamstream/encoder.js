// BeamStream v7.0 Hardware Encoder, Container (MKV/WebM/MP4 Remux), & Redacted Support Bundle
const fs = require('fs');
const path = require('path');
const { execFileSync, execFile } = require('child_process');
const { resolveSafePath, sanitizeFilename } = require('../../src/security');

const ALLOWED_ENCODERS = new Set([
  'h264_nvenc',
  'h264_qsv',
  'h264_amf',
  'h264_videotoolbox',
  'libx264'
]);
const ALLOWED_RATE_CONTROLS = new Set(['CQP', 'CBR', 'VBR']);
const ALLOWED_CONTAINERS = new Set(['mkv', 'webm', 'mp4']);
const ALLOWED_PRESETS = new Set(['zerolatency', 'llhp', 'veryfast', 'fast', 'medium']);
const ENCODER_FALLBACK_ORDER = ['h264_nvenc', 'h264_qsv', 'h264_amf', 'h264_videotoolbox', 'libx264'];

/**
 * Selects the requested hardware encoder if available, otherwise falls back
 * along the hardware-to-software preference chain.
 */
function selectFallbackEncoder(requested = 'libx264', availableList = ['libx264']) {
  const avail = new Set(Array.isArray(availableList) ? availableList : []);
  if (ALLOWED_ENCODERS.has(requested) && avail.has(requested)) return requested;
  for (const candidate of ENCODER_FALLBACK_ORDER) {
    if (avail.has(candidate)) return candidate;
  }
  return 'libx264';
}

function clampInt(val, min, max, fallback) {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function detectHardwareEncoders() {
  const detected = {
    ffmpegAvailable: false,
    encoders: ['libx264'],
    recommended: 'libx264'
  };
  try {
    const out = execFileSync('ffmpeg', ['-hide_banner', '-encoders'], {
      encoding: 'utf8',
      timeout: 2500,
      stdio: ['ignore', 'pipe', 'ignore']
    });
    detected.ffmpegAvailable = true;
    const found = [];
    for (const enc of ['h264_nvenc', 'h264_qsv', 'h264_amf', 'h264_videotoolbox', 'libx264']) {
      if (out.includes(enc)) found.push(enc);
    }
    if (found.length) {
      detected.encoders = found;
      detected.recommended = found[0];
    }
  } catch {
    // FFmpeg not in PATH; WebM MediaRecorder fallback stays active
  }
  return detected;
}

function buildFfmpegArgs({
  inputPath,
  outputPath,
  encoder = 'libx264',
  rateControl = 'VBR',
  bitrateKbps = 12000,
  audioBitrateKbps = 192,
  preset = 'veryfast',
  cqp = 20,
  container = 'mkv',
  multiTrackAudio = true
} = {}) {
  if (!inputPath || !outputPath) throw new Error('inputPath and outputPath are required');
  const cleanIn = String(inputPath).trim();
  const cleanOut = String(outputPath).trim();
  if (!cleanIn || !cleanOut || cleanIn.startsWith('-') || cleanOut.startsWith('-') || cleanIn.includes('\0') || cleanOut.includes('\0')) {
    throw new Error('Unsafe FFmpeg file path');
  }
  const safeEnc = ALLOWED_ENCODERS.has(encoder) ? encoder : 'libx264';
  const safeRc = ALLOWED_RATE_CONTROLS.has(rateControl) ? rateControl : 'VBR';
  const safeContainer = ALLOWED_CONTAINERS.has(container) ? container : 'mkv';
  const safeBitrate = clampInt(bitrateKbps, 500, 1000000, 12000);
  const safeAudioBitrate = clampInt(audioBitrateKbps, 64, 512, 192);
  const safePreset = ALLOWED_PRESETS.has(preset) ? preset : 'veryfast';
  const safeCqp = clampInt(cqp, 0, 51, 20);

  const args = ['-y', '-i', cleanIn];
  if (safeContainer === 'webm') {
    args.push('-c:v', 'libvpx-vp9', '-b:v', `${safeBitrate}k`, '-c:a', 'libopus', '-b:a', `${Math.min(safeAudioBitrate, 256)}k`, '-f', 'webm');
  } else {
    args.push('-c:v', safeEnc);
    if (safeEnc === 'libx264') {
      if (safePreset === 'zerolatency') args.push('-preset', 'veryfast', '-tune', 'zerolatency');
      else if (safePreset !== 'llhp') args.push('-preset', safePreset);
    } else if (safeEnc === 'h264_nvenc' && safePreset === 'llhp') {
      args.push('-preset', 'llhp');
    }
    if (safeRc === 'CQP') {
      args.push(safeEnc === 'libx264' ? '-crf' : '-qp', String(safeCqp));
    } else if (safeRc === 'CBR') {
      args.push('-b:v', `${safeBitrate}k`, '-minrate', `${safeBitrate}k`, '-maxrate', `${safeBitrate}k`);
    } else {
      args.push('-b:v', `${safeBitrate}k`, '-maxrate', `${Math.round(safeBitrate * 1.35)}k`);
    }
    if (multiTrackAudio) {
      args.push('-map', '0:v:0', '-map', '0:a?', '-c:a', 'aac', '-b:a', `${safeAudioBitrate}k`);
    } else {
      args.push('-c:a', 'aac', '-b:a', `${safeAudioBitrate}k`);
    }
    if (safeContainer === 'mkv') {
      args.push('-f', 'matroska', '-cluster_size_limit', '2M', '-cluster_time_limit', '2000');
    } else {
      args.push('-movflags', '+faststart', '-f', 'mp4');
    }
  }
  args.push(cleanOut);
  return args;
}

function remuxToMp4(inputPath, outDir) {
  return new Promise((resolve) => {
    try {
      const resolvedDir = path.resolve(outDir);
      const resolvedIn = resolveSafePath(resolvedDir, path.basename(String(inputPath || '')));
      const lst = fs.lstatSync(resolvedIn);
      if (lst.isSymbolicLink() || !lst.isFile()) {
        return resolve({ ok: false, error: 'Refusing symlink or non-file source' });
      }
      const base = sanitizeFilename(path.parse(resolvedIn).name);
      const outPath = resolveSafePath(resolvedDir, `${base}.mp4`);
      execFile(
        'ffmpeg',
        ['-y', '-i', resolvedIn, '-c', 'copy', '-movflags', '+faststart', outPath],
        { windowsHide: true, timeout: 120000 },
        (err) => {
          if (err) resolve({ ok: false, error: err.message });
          else resolve({ ok: true, filePath: outPath });
        }
      );
    } catch (err) {
      resolve({ ok: false, error: err?.message || 'Remux validation failed' });
    }
  });
}

function redactSupportText(raw) {
  return String(raw || '')
    .replace(/([A-Za-z]:\\Users\\)[^\\\r\n]+/gi, '$1<USER>')
    .replace(/(\/home\/)[^/\r\n]+/gi, '$1<USER>')
    .replace(/(\/Users\/)[^/\r\n]+/gi, '$1<USER>')
    .replace(/(pin|token|bd_token|qrSecret|password|authorization)\s*[:=]\s*["']?[^\s"',}]+/gi, '$1=<REDACTED>');
}

function buildSupportBundle({
  version = '7.0.0',
  platform = process.platform,
  arch = process.arch,
  encoderInfo = { ffmpegAvailable: false, encoders: ['libx264'], recommended: 'libx264' },
  vigemDetected = false,
  interfaces = [],
  recentLogs = []
} = {}) {
  const safeIfaces = (Array.isArray(interfaces) ? interfaces : []).map((i) => ({
    name: String(i.name || 'iface').slice(0, 48),
    kind: String(i.kind || 'lan'),
    family: String(i.family || 'IPv4')
  }));
  const safeLogs = (Array.isArray(recentLogs) ? recentLogs : []).slice(-100).map(redactSupportText);
  return {
    schema: 'beamstream-support-v1',
    generatedAt: new Date().toISOString(),
    version,
    platform,
    arch,
    ffmpegAvailable: Boolean(encoderInfo.ffmpegAvailable),
    encoders: encoderInfo.encoders || ['libx264'],
    recommendedEncoder: encoderInfo.recommended || 'libx264',
    vigemDetected: Boolean(vigemDetected),
    interfaces: safeIfaces,
    recentLogs: safeLogs
  };
}

module.exports = {
  ALLOWED_ENCODERS,
  ALLOWED_RATE_CONTROLS,
  ALLOWED_CONTAINERS,
  ALLOWED_PRESETS,
  clampInt,
  selectFallbackEncoder,
  detectHardwareEncoders,
  buildFfmpegArgs,
  remuxToMp4,
  redactSupportText,
  buildSupportBundle
};
