// BeamStream OBS-Level Multi-Track Audio Mixer (WebAudio DSP + Meter Logic)
(function attachAudioMixer(global) {
  class AudioMixer {
    constructor() {
      this.ctx = null;
      this.dest = null;
      this.tracks = {
        desktop: { gain: 1.0, muted: false, noiseGate: false, monitor: false, source: null, gainNode: null, analyser: null, levelPct: 0 },
        mic: { gain: 0.85, muted: true, noiseGate: true, monitor: false, source: null, gainNode: null, analyser: null, levelPct: 0 }
      };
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
