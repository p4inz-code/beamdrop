// BeamDailies Engine — Idle-Aware Proxy Queue & Offline Frame Review
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const { sanitizeFilename } = require('../../src/security');
const { isValidPeerHost } = require('../../src/shared/mesh');
const { StudioStore } = require('../../src/shared/studio-store');

function parseCubeLut(cubeText) {
  const lines = String(cubeText || '').split(/\r?\n/);
  let size = 0;
  let title = 'Untitled LUT';
  const table = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('TITLE')) {
      title = line.replace(/^TITLE\s+/, '').replace(/^"|"$/g, '').slice(0, 80);
      continue;
    }
    if (line.startsWith('LUT_3D_SIZE')) {
      size = Number(line.split(/\s+/)[1]);
      if (!Number.isInteger(size) || size < 2 || size > 65) {
        throw new Error('Invalid LUT_3D_SIZE (must be 2..65)');
      }
      continue;
    }
    if (/^[A-Z_]+/.test(line)) continue;
    const parts = line.split(/\s+/).map(Number);
    if (parts.length === 3 && parts.every(Number.isFinite)) {
      table.push(parts);
    }
  }
  if (!size || table.length < size * size * size) {
    throw new Error('Incomplete .cube LUT data');
  }
  return { title, size, entries: table.slice(0, size * size * size) };
}

function csvSafeCell(val) {
  const s = String(val ?? '');
  const trimmed = s.replace(/^[\t\r ]+/, '');
  const neutralized = /^[=+\-@\t\r]/.test(trimmed) ? `'${s}` : s;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

class BeamDailiesEngine {
  constructor({ outputDir, logger = null, stateDir = null, storeMode = 'json' } = {}) {
    this.outputDir = outputDir ? path.resolve(outputDir) : path.join(require('os').homedir(), 'Videos', 'BeamDailies');
    this.logger = logger;
    this.store = stateDir
      ? new StudioStore({ appId: 'beamdailies', baseDir: stateDir, mode: storeMode })
      : null;
    const saved = this.store ? this.store.load({}) : {};
    this.jobs = Array.isArray(saved.jobs) ? saved.jobs : [];
    this.clips = Array.isArray(saved.clips) ? saved.clips : [];
    this.notesByClip = new Map(Object.entries(saved.notesByClip || {}));
    this.annotationsByClip = new Map(Object.entries(saved.annotationsByClip || {}));
    this.workers = Array.isArray(saved.workers) ? saved.workers : [];
    this.idleAware = saved.idleAware !== undefined ? Boolean(saved.idleAware) : true;
    this.idleThresholdSec = Number(saved.idleThresholdSec) || 30;
    this.pausedByUser = Boolean(saved.pausedByUser);
    this.activeChild = null;
    this.ffmpegAvailable = this._detectFfmpeg();
  }

  _persist() {
    if (!this.store) return;
    const notesObj = {};
    for (const [k, v] of this.notesByClip.entries()) notesObj[k] = v;
    const annObj = {};
    for (const [k, v] of this.annotationsByClip.entries()) annObj[k] = v;
    this.store.saveSync({
      jobs: this.jobs.slice(0, 200),
      clips: this.clips.slice(0, 200),
      notesByClip: notesObj,
      annotationsByClip: annObj,
      workers: this.workers,
      idleAware: this.idleAware,
      idleThresholdSec: this.idleThresholdSec,
      pausedByUser: this.pausedByUser
    });
  }

  _detectFfmpeg() {
    try {
      execFileSync('ffmpeg', ['-version'], { stdio: 'ignore', timeout: 2000 });
      return true;
    } catch {
      return false;
    }
  }

  _assertRegularFile(filePath) {
    if (!filePath || typeof filePath !== 'string' || filePath.includes('\0')) {
      throw new Error('Invalid file path');
    }
    const resolved = path.resolve(filePath);
    const st = fs.lstatSync(resolved);
    if (st.isSymbolicLink() || !st.isFile()) {
      throw new Error('Source must be a regular non-symlink file');
    }
    return { resolved, stat: st };
  }

  addJob({ sourcePath, preset = '1080p' } = {}) {
    const { resolved, stat } = this._assertRegularFile(sourcePath);
    const safeBase = sanitizeFilename(path.parse(resolved).name);
    const scale = preset === '720p' ? '1280:-2' : '1920:-2';
    fs.mkdirSync(this.outputDir, { recursive: true });
    const outPath = path.join(this.outputDir, `${safeBase}_proxy_${preset}.mp4`);
    const job = {
      id: crypto.randomUUID(),
      sourcePath: resolved,
      fileName: path.basename(resolved),
      outPath,
      preset: preset === '720p' ? '720p' : '1080p',
      scale,
      size: stat.size,
      status: 'queued', // queued | running | paused-idle | done | error
      error: null,
      createdAt: new Date().toISOString(),
      finishedAt: null
    };
    this.jobs.push(job);
    this._persist();
    return job;
  }

  addReviewClip({ filePath, title } = {}) {
    const { resolved, stat } = this._assertRegularFile(filePath);
    const clip = {
      id: crypto.randomUUID().slice(0, 12),
      filePath: resolved,
      title: String(title || path.basename(resolved)).slice(0, 120),
      size: stat.size,
      addedAt: new Date().toISOString()
    };
    this.clips.push(clip);
    if (!this.notesByClip.has(clip.id)) this.notesByClip.set(clip.id, []);
    if (!this.annotationsByClip.has(clip.id)) this.annotationsByClip.set(clip.id, []);
    this._persist();
    return clip;
  }

  addAnnotation({ clipId, frame = 0, tool = 'pen', color = '#3b82f6', points = [] } = {}) {
    if (!this.annotationsByClip.has(clipId)) throw new Error('Unknown clip');
    const cleanFrame = Math.max(0, Math.round(Number(frame) || 0));
    const cleanTool = ['pen', 'arrow', 'rect'].includes(tool) ? tool : 'pen';
    const cleanColor = /^#[0-9a-fA-F]{6}$/.test(String(color || '')) ? color : '#3b82f6';
    if (!Array.isArray(points) || points.length === 0 || points.length > 500) {
      throw new Error('Annotation points must be 1..500 coordinates');
    }
    const cleanPoints = points.map((p) => ({
      x: Math.max(0, Math.min(1, Number(p?.x) || 0)),
      y: Math.max(0, Math.min(1, Number(p?.y) || 0))
    }));
    const list = this.annotationsByClip.get(clipId);
    const frameCount = list.filter((a) => a.frame === cleanFrame).length;
    if (frameCount >= 500) throw new Error('Frame annotation limit (500) reached');
    const stroke = { id: crypto.randomUUID().slice(0, 10), frame: cleanFrame, tool: cleanTool, color: cleanColor, points: cleanPoints };
    list.push(stroke);
    return stroke;
  }

  getAnnotations(clipId, frame = null) {
    const list = this.annotationsByClip.get(clipId) || [];
    if (frame === null || frame === undefined) return list;
    const f = Math.max(0, Math.round(Number(frame) || 0));
    return list.filter((a) => a.frame === f);
  }

  registerWorker({ host, port = 5065, gpuName = 'LAN GPU Worker' } = {}) {
    if (!isValidPeerHost(host)) throw new Error('Invalid worker host');
    const worker = {
      id: crypto.randomUUID().slice(0, 8),
      host: String(host).trim(),
      port: Math.min(65535, Math.max(1024, Number(port) || 5065)),
      gpuName: String(gpuName || 'LAN GPU Worker').slice(0, 64),
      registeredAt: new Date().toISOString()
    };
    this.workers.push(worker);
    return worker;
  }

  addNote({ clipId, timecodeSec = 0, author = 'Director', text = '' } = {}) {
    if (!this.notesByClip.has(clipId)) throw new Error('Unknown clip');
    const cleanText = String(text || '').trim().slice(0, 500);
    if (!cleanText) throw new Error('Note text is required');
    const tc = Math.max(0, Number(timecodeSec) || 0);
    const note = {
      id: crypto.randomUUID().slice(0, 10),
      clipId,
      timecodeSec: Number(tc.toFixed(2)),
      author: sanitizeFilename(String(author || 'Director')).slice(0, 48) || 'Director',
      text: cleanText,
      createdAt: new Date().toISOString()
    };
    this.notesByClip.get(clipId).push(note);
    return note;
  }

  exportNotesCsv(clipId) {
    const notes = this.notesByClip.get(clipId) || [];
    const lines = ['TimecodeSec,Author,Note,CreatedAt'];
    for (const n of notes) {
      lines.push([
        csvSafeCell(n.timecodeSec),
        csvSafeCell(n.author),
        csvSafeCell(n.text),
        csvSafeCell(n.createdAt)
      ].join(','));
    }
    return lines.join('\n') + '\n';
  }

  tickQueue(systemIdleSeconds = 999) {
    if (this.pausedByUser || this.activeChild) return;
    const next = this.jobs.find((j) => j.status === 'queued' || j.status === 'paused-idle');
    if (!next) return;

    if (this.idleAware && systemIdleSeconds < this.idleThresholdSec) {
      next.status = 'paused-idle';
      return;
    }

    if (!this.ffmpegAvailable) {
      next.status = 'error';
      next.error = 'ffmpeg not found in PATH';
      return;
    }

    next.status = 'running';
    const args = [
      '-y', '-i', next.sourcePath,
      '-vf', `scale=${next.scale}`,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22',
      '-c:a', 'aac', '-b:a', '128k',
      '-movflags', '+faststart',
      next.outPath
    ];
    const child = spawn('ffmpeg', args, { stdio: 'ignore' });
    this.activeChild = child;
    child.on('exit', (code) => {
      this.activeChild = null;
      if (code === 0) {
        next.status = 'done';
        next.finishedAt = new Date().toISOString();
        this.addReviewClip({ filePath: next.outPath, title: `${path.basename(next.sourcePath)} (${next.preset} Proxy)` });
      } else {
        next.status = 'error';
        next.error = `ffmpeg exited with code ${code}`;
      }
    });
    child.on('error', (err) => {
      this.activeChild = null;
      next.status = 'error';
      next.error = err.message;
    });
  }

  getState() {
    const notesObj = {};
    for (const [k, v] of this.notesByClip.entries()) notesObj[k] = v;
    return {
      outputDir: this.outputDir,
      ffmpegAvailable: this.ffmpegAvailable,
      idleAware: this.idleAware,
      idleThresholdSec: this.idleThresholdSec,
      pausedByUser: this.pausedByUser,
      jobs: this.jobs,
      clips: this.clips,
      workers: this.workers,
      notesByClip: notesObj
    };
  }
}

module.exports = { BeamDailiesEngine, parseCubeLut };
