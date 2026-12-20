// BeamStream OBS-Level Scene & Source Compositor (Node-testable + 60fps Canvas Renderer)
(function attachCompositor(global) {
  const ALLOWED_SOURCE_TYPES = new Set(['capture', 'webcam', 'text', 'color', 'image']);
  const ALLOWED_TRANSITIONS = new Set(['cut', 'fade', 'slide']);

  class SceneCompositor {
    constructor({ width = 1920, height = 1080 } = {}) {
      this.width = Number(width) || 1920;
      this.height = Number(height) || 1080;
      this.scenes = [
        {
          id: 'scene-main',
          name: '1. Main Feed',
          sources: [
            { id: 'src-cap-1', type: 'capture', label: 'Primary Capture', x: 0, y: 0, w: this.width, h: this.height, visible: true, locked: false, opacity: 1 }
          ]
        },
        {
          id: 'scene-pip',
          name: '2. Cam + Screen',
          sources: [
            { id: 'src-cap-2', type: 'capture', label: 'Primary Capture', x: 0, y: 0, w: this.width, h: this.height, visible: true, locked: false, opacity: 1 },
            { id: 'src-cam-1', type: 'webcam', label: 'Webcam PiP', x: this.width - 420, y: this.height - 260, w: 384, h: 216, visible: true, locked: false, opacity: 1 }
          ]
        },
        {
          id: 'scene-lobby',
          name: '3. BRB / Lobby',
          sources: [
            { id: 'src-bg-1', type: 'color', label: 'Dark Backdrop', x: 0, y: 0, w: this.width, h: this.height, visible: true, locked: true, opacity: 1, color: '#09090b' },
            { id: 'src-txt-1', type: 'text', label: 'Lobby Banner', x: 120, y: Math.round(this.height / 2) - 24, w: this.width - 240, h: 64, visible: true, locked: false, opacity: 1, text: 'Stream starting soon — check your controller slot' }
          ]
        }
      ];
      this.activeSceneId = 'scene-main';
      this.transition = { type: 'fade', durationMs: 250, startedAt: 0, fromSceneId: null };
      this._seq = 10;
    }

    getActiveScene() {
      return this.scenes.find((s) => s.id === this.activeSceneId) || this.scenes[0];
    }

    addScene(name) {
      const clean = String(name || '').trim().slice(0, 48) || `Scene ${this.scenes.length + 1}`;
      const scene = { id: `scene-${++this._seq}`, name: clean, sources: [] };
      this.scenes.push(scene);
      return scene;
    }

    removeScene(sceneId) {
      if (this.scenes.length <= 1) return false;
      const idx = this.scenes.findIndex((s) => s.id === sceneId);
      if (idx < 0) return false;
      this.scenes.splice(idx, 1);
      if (this.activeSceneId === sceneId) this.activeSceneId = this.scenes[0].id;
      return true;
    }

    renameScene(sceneId, newName) {
      const sc = this.scenes.find((s) => s.id === sceneId);
      if (!sc) return false;
      sc.name = String(newName || '').trim().slice(0, 48) || sc.name;
      return true;
    }

    updateSource(sceneId, sourceId, patch = {}) {
      const scene = this.scenes.find((s) => s.id === sceneId);
      const src = scene?.sources.find((x) => x.id === sourceId);
      if (!src || src.locked) return null;
      if (patch.x !== undefined) src.x = Math.max(0, Math.min(this.width, Number(patch.x) || 0));
      if (patch.y !== undefined) src.y = Math.max(0, Math.min(this.height, Number(patch.y) || 0));
      if (patch.w !== undefined) src.w = Math.max(32, Math.min(this.width, Number(patch.w) || src.w));
      if (patch.h !== undefined) src.h = Math.max(32, Math.min(this.height, Number(patch.h) || src.h));
      if (patch.opacity !== undefined) src.opacity = Math.max(0, Math.min(1, Number(patch.opacity)));
      if (typeof patch.text === 'string') src.text = patch.text.slice(0, 160);
      if (typeof patch.label === 'string' && patch.label.trim()) src.label = patch.label.trim().slice(0, 48);
      return src;
    }

    switchScene(sceneId, { transition = 'fade', durationMs = 250, nowMs = Date.now() } = {}) {
      const target = this.scenes.find((s) => s.id === sceneId);
      if (!target) throw new Error('Unknown scene');
      if (target.id === this.activeSceneId) return target;
      const tType = ALLOWED_TRANSITIONS.has(transition) ? transition : 'cut';
      this.transition = {
        type: tType,
        durationMs: tType === 'cut' ? 0 : Math.min(1500, Math.max(50, Number(durationMs) || 250)),
        startedAt: nowMs,
        fromSceneId: this.activeSceneId
      };
      this.activeSceneId = target.id;
      return target;
    }

    addSource(sceneId, spec = {}) {
      const scene = this.scenes.find((s) => s.id === sceneId);
      if (!scene) throw new Error('Unknown scene');
      const type = ALLOWED_SOURCE_TYPES.has(spec.type) ? spec.type : 'text';
      const src = {
        id: `src-${++this._seq}`,
        type,
        label: String(spec.label || type).slice(0, 48),
        x: Math.max(0, Math.min(this.width, Number(spec.x) || 0)),
        y: Math.max(0, Math.min(this.height, Number(spec.y) || 0)),
        w: Math.max(32, Math.min(this.width, Number(spec.w) || 480)),
        h: Math.max(32, Math.min(this.height, Number(spec.h) || 270)),
        visible: spec.visible !== false,
        locked: Boolean(spec.locked),
        opacity: Math.max(0, Math.min(1, spec.opacity === undefined ? 1 : Number(spec.opacity))),
        text: type === 'text' ? String(spec.text || 'BeamStream Overlay').slice(0, 160) : '',
        color: typeof spec.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(spec.color) ? spec.color : '#111114'
      };
      scene.sources.push(src);
      return src;
    }

    toggleSourceVisible(sceneId, sourceId) {
      const scene = this.scenes.find((s) => s.id === sceneId);
      const src = scene?.sources.find((x) => x.id === sourceId);
      if (!src) return null;
      src.visible = !src.visible;
      return src.visible;
    }

    toggleSourceLock(sceneId, sourceId) {
      const scene = this.scenes.find((s) => s.id === sceneId);
      const src = scene?.sources.find((x) => x.id === sourceId);
      if (!src) return null;
      src.locked = !src.locked;
      return src.locked;
    }

    moveSource(sceneId, sourceId, delta) {
      const scene = this.scenes.find((s) => s.id === sceneId);
      if (!scene) return false;
      const idx = scene.sources.findIndex((x) => x.id === sourceId);
      if (idx < 0) return false;
      const next = Math.max(0, Math.min(scene.sources.length - 1, idx + (delta >= 0 ? 1 : -1)));
      if (next === idx) return false;
      const [item] = scene.sources.splice(idx, 1);
      scene.sources.splice(next, 0, item);
      return true;
    }

    removeSource(sceneId, sourceId) {
      const scene = this.scenes.find((s) => s.id === sceneId);
      if (!scene) return false;
      const idx = scene.sources.findIndex((x) => x.id === sourceId);
      if (idx < 0 || scene.sources[idx].locked) return false;
      scene.sources.splice(idx, 1);
      return true;
    }

    getTransitionAlpha(nowMs = Date.now()) {
      if (!this.transition || this.transition.type === 'cut' || !this.transition.durationMs) return 1;
      const elapsed = Math.max(0, nowMs - this.transition.startedAt);
      if (elapsed >= this.transition.durationMs) return 1;
      return elapsed / this.transition.durationMs;
    }

    renderSceneToContext(ctx, scene, mediaMap = {}, alpha = 1) {
      if (!ctx || !scene) return;
      ctx.save();
      for (const src of scene.sources) {
        if (!src.visible) continue;
        ctx.globalAlpha = Math.max(0, Math.min(1, src.opacity * alpha));
        if (src.type === 'color') {
          ctx.fillStyle = src.color || '#09090b';
          ctx.fillRect(src.x, src.y, src.w, src.h);
        } else if (src.type === 'text') {
          ctx.fillStyle = 'rgba(9, 9, 11, 0.78)';
          ctx.fillRect(src.x, src.y, src.w, src.h);
          ctx.fillStyle = '#f4f4f5';
          ctx.font = '600 32px Inter, system-ui, sans-serif';
          ctx.textBaseline = 'middle';
          ctx.fillText(src.text || '', src.x + 24, src.y + src.h / 2, Math.max(40, src.w - 48));
        } else if ((src.type === 'capture' || src.type === 'webcam') && mediaMap[src.type]) {
          const el = mediaMap[src.type];
          if (el.readyState >= 2) {
            ctx.drawImage(el, src.x, src.y, src.w, src.h);
          }
        }
      }
      ctx.restore();
    }

    renderFrame(ctx, mediaMap = {}, nowMs = Date.now(), overrideScene = null) {
      if (!ctx) return;
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, this.width, this.height);
      if (overrideScene) {
        this.renderSceneToContext(ctx, overrideScene, mediaMap, 1);
        return;
      }
      const alpha = this.getTransitionAlpha(nowMs);
      if (alpha < 1 && this.transition.fromSceneId) {
        const prev = this.scenes.find((s) => s.id === this.transition.fromSceneId);
        if (prev) {
          if (this.transition.type === 'slide') {
            ctx.save();
            ctx.translate(-Math.round(this.width * alpha), 0);
            this.renderSceneToContext(ctx, prev, mediaMap, 1);
            ctx.restore();
            ctx.save();
            ctx.translate(Math.round(this.width * (1 - alpha)), 0);
            this.renderSceneToContext(ctx, this.getActiveScene(), mediaMap, 1);
            ctx.restore();
            return;
          }
          this.renderSceneToContext(ctx, prev, mediaMap, 1 - alpha);
        }
      }
      this.renderSceneToContext(ctx, this.getActiveScene(), mediaMap, alpha);
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SceneCompositor, ALLOWED_SOURCE_TYPES, ALLOWED_TRANSITIONS };
  }
  global.BeamSceneCompositor = SceneCompositor;
})(typeof window !== 'undefined' ? window : globalThis);
