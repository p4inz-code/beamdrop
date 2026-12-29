// BeamStream Bounded-RAM Instant Replay Buffer & Crash-Safe Recording Helpers
(function attachRecorder(global) {
  class ReplayBuffer {
    constructor({ maxChunks = 300, maxBytes = 512 * 1024 * 1024, maxMarkers = 500 } = {}) {
      this.maxChunks = Math.max(5, Number(maxChunks) || 300);
      this.maxBytes = Math.max(512, Number(maxBytes) || 512 * 1024 * 1024);
      this.maxMarkers = Math.max(10, Math.min(2000, Number(maxMarkers) || 500));
      this.initChunk = null;
      this.chunks = [];
      this.totalBytes = 0;
      this.startedAt = Date.now();
      this.markers = [];
      this._markerSeq = 0;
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
      this.startedAt = Date.now();
      this.markers = [];
    }

    /**
     * Records a timestamped highlight or chapter marker relative to buffer start.
     */
    addMarker(label = 'Highlight', category = 'highlight') {
      const cleanLabel = String(label || 'Highlight').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 120) || 'Highlight';
      const cleanCat = String(category || 'highlight').replace(/[^a-z0-9_-]/gi, '').slice(0, 24) || 'highlight';
      const now = Date.now();
      const entry = {
        id: ++this._markerSeq,
        offsetMs: Math.max(0, now - this.startedAt),
        timestamp: new Date(now).toISOString(),
        label: cleanLabel,
        category: cleanCat
      };
      this.markers.push(entry);
      if (this.markers.length > this.maxMarkers) {
        this.markers.splice(0, this.markers.length - this.maxMarkers);
      }
      return entry;
    }

    getMarkers() {
      return this.markers.map((m) => ({ ...m }));
    }

    exportMarkersManifest() {
      return {
        schema: 'beamstream-markers-v1',
        startedAt: new Date(this.startedAt).toISOString(),
        stats: this.getStats(),
        markers: this.getMarkers()
      };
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
