// BeamStream Bounded-RAM Instant Replay Buffer & Crash-Safe Recording Helpers
(function attachRecorder(global) {
  class ReplayBuffer {
    constructor({ maxChunks = 300, maxBytes = 512 * 1024 * 1024 } = {}) {
      this.maxChunks = Math.max(5, Number(maxChunks) || 300);
      this.maxBytes = Math.max(512, Number(maxBytes) || 512 * 1024 * 1024);
      this.initChunk = null;
      this.chunks = [];
      this.totalBytes = 0;
    }

    push(chunk) {
      if (!chunk) return;
      const size = chunk.byteLength ?? chunk.size ?? chunk.length ?? 0;
      if (!this.initChunk) {
        this.initChunk = chunk;
        return;
      }
      this.chunks.push(chunk);
      this.totalBytes += size;
      while (this.chunks.length > this.maxChunks || this.totalBytes > this.maxBytes) {
        const dropped = this.chunks.shift();
        if (!dropped) break;
        this.totalBytes -= (dropped.byteLength ?? dropped.size ?? dropped.length ?? 0);
      }
    }

    clear() {
      this.initChunk = null;
      this.chunks = [];
      this.totalBytes = 0;
    }

    getSegments() {
      if (!this.initChunk) return [];
      return [this.initChunk, ...this.chunks];
    }

    getStats() {
      return {
        seconds: this.chunks.length,
        totalBytes: this.totalBytes + (this.initChunk ? (this.initChunk.byteLength ?? this.initChunk.size ?? this.initChunk.length ?? 0) : 0)
      };
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { ReplayBuffer };
  }
  global.BeamReplayBuffer = ReplayBuffer;
})(typeof window !== 'undefined' ? window : globalThis);
