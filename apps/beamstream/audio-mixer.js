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
      this._meterBuf = new Uint8Array(128);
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
      track.filterNode = ctx.createBiquadFilter();
      track.filterNode.type = 'highpass';
      track.filterNode.frequency.value = track.noiseSuppression ? 90 : 10;
      track.compNode = ctx.createDynamicsCompressor();
      track.compNode.threshold.value = track.compressor ? -18 : 0;
      track.compNode.ratio.value = track.compressor ? 4 : 1;
      track.gainNode = ctx.createGain();
      track.monitorGain = ctx.createGain();
      track.monitorGain.gain.value = track.monitor ? 1 : 0;
      track.analyser = ctx.createAnalyser();
      track.analyser.fftSize = 256;
      const boost = Math.pow(10, (track.gainBoostDb || 0) / 20);
      const outGain = track.monitorMode === 'monitor_only' ? 0 : (track.muted ? 0 : track.gain * boost);
      track.gainNode.gain.value = outGain;
      track.source.connect(track.filterNode);
      track.filterNode.connect(track.compNode);
      track.compNode.connect(track.analyser);
      track.analyser.connect(track.gainNode);
      track.gainNode.connect(this.masterBus);
      track.analyser.connect(track.monitorGain);
      track.monitorGain.connect(ctx.destination);
      return true;
    }

    _syncTrackGain(track) {
      if (!track || !this.ctx) return;
      const boost = Math.pow(10, (track.gainBoostDb || 0) / 20);
      const duck = track === this.tracks.desktop ? this._duckFactor : 1.0;
      const gate = track.noiseGate && track.levelPct < 4 ? 0.05 : 1.0;
      const outGain = track.monitorMode === 'monitor_only' ? 0 : (track.muted ? 0 : track.gain * boost * duck * gate);
      if (track.gainNode) {
        track.gainNode.gain.setTargetAtTime(outGain, this.ctx.currentTime, 0.02);
      }
      if (track.monitorGain) {
        track.monitorGain.gain.setTargetAtTime(track.monitor ? (track.muted ? 0 : track.gain) : 0, this.ctx.currentTime, 0.02);
      }
      if (track.filterNode) {
        track.filterNode.frequency.setTargetAtTime(track.noiseSuppression ? 90 : 10, this.ctx.currentTime, 0.02);
      }
      if (track.compNode) {
        track.compNode.threshold.setTargetAtTime(track.compressor ? -18 : 0, this.ctx.currentTime, 0.02);
        track.compNode.ratio.setTargetAtTime(track.compressor ? 4 : 1, this.ctx.currentTime, 0.02);
      }
    }

    setGain(trackName, pct) {
      const track = this.tracks[trackName];
      if (!track) return;
      track.gain = Math.max(0, Math.min(2, Number(pct) / 100));
      this._syncTrackGain(track);
    }

    setMuted(trackName, muted) {
      const track = this.tracks[trackName];
      if (!track) return false;
      track.muted = Boolean(muted);
      this._syncTrackGain(track);
      return track.muted;
    }

    setNoiseGate(trackName, enabled) {
      const track = this.tracks[trackName];
      if (!track) return false;
      track.noiseGate = Boolean(enabled);
      this._syncTrackGain(track);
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
      this._syncTrackGain(track);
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
      this._syncTrackGain(desk);
      return this._duckFactor;
    }

    sampleLevels() {
      const buf = this._meterBuf || (this._meterBuf = new Uint8Array(128));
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
