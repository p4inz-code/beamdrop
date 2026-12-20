// BeamDailies Engine — Idle-Aware Proxy Queue & Offline Frame Review
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const { sanitizeFilename } = require('../../src/security');

function csvSafeCell(val) {
  const s = String(val ?? '');
  const trimmed = s.replace(/^[\t\r ]+/, '');
  const neutralized = /^[=+\-@\t\r]/.test(trimmed) ? `'${s}` : s;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

class BeamDailiesEngine {
  constructor({ outputDir, logger = null } = {}) {
    this.outputDir = outputDir ? path.resolve(outputDir) : path.join(require('os').homedir(), 'Videos', 'BeamDailies');
    this.logger = logger;
    this.jobs = [];
    this.clips = [];
    this.notesByClip = new Map();
    this.idleAware = true;
    this.idleThresholdSec = 30;
    this.pausedByUser = false;
    this.activeChild = null;
    this.ffmpegAvailable = this._detectFfmpeg();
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
    this.notesByClip.set(clip.id, []);
    return clip;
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
      notesByClip: notesObj
    };
  }
}

module.exports = { BeamDailiesEngine };
