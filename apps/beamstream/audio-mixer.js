// BeamStream OBS-Level Multi-Track Audio Mixer (WebAudio DSP + Meter Logic)
(function attachAudioMixer(global) {
  class AudioMixer {
    constructor() {
      this.ctx = null;
      this.dest = null;
      this.tracks = {
        desktop: {
          gain: 1.0, muted: false, noiseGate: false, noiseSuppression: false,
          compressor: true, limiter: true, autoDuck: false, monitorMode: 'off',
          tracks: [1, 2], gainBoostDb: 0, monitor: false, source: null, gainNode: null, analyser: null, levelPct: 0
        },
        mic: {
          gain: 0.85, muted: true, noiseGate: true, noiseSuppression: true,
          compressor: true, limiter: true, autoDuck: false, monitorMode: 'off',
          tracks: [1, 3], gainBoostDb: 0, monitor: false, source: null, gainNode: null, analyser: null, levelPct: 0
        }
      };
      this._duckFactor = 1.0;
    }

    ensureContext() {
      if (this.ctx) return this.ctx;
      const AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC({ latencyHint: 'interactive' });
      this.dest = this.ctx.createMediaStreamDestination();
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -1;
      limiter.ratio.value = 12;
      limiter.connect(this.dest);
      this.masterBus = limiter;
      return this.ctx;
    }

    attachStream(trackName, mediaStream) {
      const track = this.tracks[trackName];
      if (!track || !mediaStream || !mediaStream.getAudioTracks().length) return false;
      const ctx = this.ensureContext();
      if (!ctx) return false;
      try { track.source?.disconnect(); } catch {}
      track.source = ctx.createMediaStreamSource(mediaStream);
      track.gainNode = ctx.createGain();
      track.analyser = ctx.createAnalyser();
      track.analyser.fftSize = 256;
      track.gainNode.gain.value = track.muted ? 0 : track.gain;
      track.source.connect(track.gainNode);
      track.gainNode.connect(track.analyser);
      track.analyser.connect(this.masterBus);
      return true;
    }

    setGain(trackName, pct) {
      const track = this.tracks[trackName];
      if (!track) return;
      track.gain = Math.max(0, Math.min(2, Number(pct) / 100));
      if (track.gainNode && this.ctx) {
        track.gainNode.gain.setTargetAtTime(track.muted ? 0 : track.gain, this.ctx.currentTime, 0.015);
      }
    }

    setMuted(trackName, muted) {
      const track = this.tracks[trackName];
      if (!track) return false;
      track.muted = Boolean(muted);
      if (track.gainNode && this.ctx) {
        track.gainNode.gain.setTargetAtTime(track.muted ? 0 : track.gain, this.ctx.currentTime, 0.015);
      }
      return track.muted;
    }

    setNoiseGate(trackName, enabled) {
      const track = this.tracks[trackName];
      if (!track) return false;
      track.noiseGate = Boolean(enabled);
      return track.noiseGate;
    }

    setTrackDsp(trackName, patch = {}) {
      const track = this.tracks[trackName];
      if (!track || !patch || typeof patch !== 'object') return null;
      if (patch.noiseGate !== undefined) track.noiseGate = Boolean(patch.noiseGate);
      if (patch.noiseSuppression !== undefined) track.noiseSuppression = Boolean(patch.noiseSuppression);
      if (patch.compressor !== undefined) track.compressor = Boolean(patch.compressor);
      if (patch.limiter !== undefined) track.limiter = Boolean(patch.limiter);
      if (patch.autoDuck !== undefined) track.autoDuck = Boolean(patch.autoDuck);
      if (['off', 'monitor_only', 'monitor_and_output'].includes(patch.monitorMode)) {
        track.monitorMode = patch.monitorMode;
        track.monitor = patch.monitorMode !== 'off';
      }
      if (patch.gainBoostDb !== undefined) {
        const db = Number(patch.gainBoostDb);
        track.gainBoostDb = Number.isFinite(db) ? Math.max(0, Math.min(20, db)) : track.gainBoostDb;
      }
      return {
        noiseGate: track.noiseGate,
        noiseSuppression: track.noiseSuppression,
        compressor: track.compressor,
        limiter: track.limiter,
        autoDuck: track.autoDuck,
        monitorMode: track.monitorMode,
        gainBoostDb: track.gainBoostDb
      };
    }

    applyDucking(micSpeaking = false) {
      const desk = this.tracks.desktop;
      if (!desk) return 1.0;
      const shouldDuck = Boolean(micSpeaking) && Boolean(desk.autoDuck) && !this.tracks.mic?.muted;
      this._duckFactor = shouldDuck ? 0.35 : 1.0;
      if (desk.gainNode && this.ctx) {
        desk.gainNode.gain.setTargetAtTime(desk.muted ? 0 : desk.gain * this._duckFactor, this.ctx.currentTime, 0.04);
      }
      return this._duckFactor;
    }

    sampleLevels() {
      const buf = new Uint8Array(128);
      for (const track of Object.values(this.tracks)) {
        if (!track.analyser || track.muted) {
          track.levelPct = 0;
          continue;
        }
        track.analyser.getByteTimeDomainData(buf);
        let peak = 0;
        for (let i = 0; i < buf.length; i++) {
          const v = Math.abs(buf[i] - 128) / 128;
          if (v > peak) peak = v;
        }
        track.levelPct = Math.min(100, Math.round(peak * 140));
      }
      return {
        desktop: this.tracks.desktop.levelPct,
        mic: this.tracks.mic.levelPct
      };
    }

    getMixedAudioTrack() {
      return this.dest?.stream?.getAudioTracks?.()[0] || null;
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { AudioMixer };
  }
  global.BeamAudioMixer = AudioMixer;
})(typeof window !== 'undefined' ? window : globalThis);
