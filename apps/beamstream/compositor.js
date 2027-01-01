// BeamStream OBS-Level Scene & Source Compositor (Node-testable + 60fps Canvas Renderer)
(function attachCompositor(global) {
  const ALLOWED_SOURCE_TYPES = new Set(['capture', 'webcam', 'text', 'color', 'image', 'media', 'browser', 'overlay', 'scene']);
  const ALLOWED_TRANSITIONS = new Set(['cut', 'fade', 'slide', 'wipe', 'zoom']);
  const ALLOWED_WATERMARK_POS = new Set(['bottom-right', 'bottom-left', 'top-right', 'top-left']);
  const ALLOWED_MASKS = new Set(['none', 'circle', 'kanvaz', 'rounded']);
  const ALLOWED_LUTS = new Set(['none', 'film', 'warm', 'noir']);
  const ALLOWED_WIDGETS = new Set(['clock', 'viewers', 'telemetry', 'countdown', 'nowplaying', 'controllers']);
  const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

  function stripDangerKeys(val) {
    if (!val || typeof val !== 'object') return val;
    if (Array.isArray(val)) return val.map(stripDangerKeys);
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (DANGEROUS_KEYS.has(k)) continue;
      out[k] = stripDangerKeys(v);
    }
    return out;
  }

  function defaultFilters() {
    return {
      cropTop: 0,
      cropRight: 0,
      cropBottom: 0,
      cropLeft: 0,
      opacity: 1,
      exposure: 1,
      contrast: 1,
      saturate: 1,
      hdrToneMap: false,
      mask: 'none',
      lut: 'none',
      chromaKey: { enabled: false, color: '#00ff00', tolerance: 35 }
    };
  }

  function clampNum(val, min, max, fallback) {
    const n = Number(val);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  }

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
      this.watermark = {
        enabled: true,
        position: 'bottom-right',
        text: 'Powered by BeamStream',
        opacity: 0.72,
        scale: 1,
        accent: '#3b82f6',
        bgColor: 'rgba(9, 9, 11, 0.72)',
        textColor: '#f4f4f5',
        borderRadius: 7,
        customX: null,
        customY: null
      };
      this.autoSwitchRules = [];
      this._undoStack = [];
      this._redoStack = [];
      this._seq = 10;
    }

    getActiveScene() {
      return this.scenes.find((s) => s.id === this.activeSceneId) || this.scenes[0];
    }

    pushHistory() {
      const snap = JSON.stringify({ scenes: this.scenes, activeSceneId: this.activeSceneId, watermark: this.watermark });
      if (this._undoStack[this._undoStack.length - 1] === snap) return;
      this._undoStack.push(snap);
      if (this._undoStack.length > 60) this._undoStack.shift();
      this._redoStack = [];
    }

    undo() {
      if (!this._undoStack.length) return false;
      const cur = JSON.stringify({ scenes: this.scenes, activeSceneId: this.activeSceneId, watermark: this.watermark });
      this._redoStack.push(cur);
      const prev = JSON.parse(this._undoStack.pop());
      this.scenes = prev.scenes;
      this.activeSceneId = prev.activeSceneId;
      if (prev.watermark) this.watermark = prev.watermark;
      return true;
    }

    redo() {
      if (!this._redoStack.length) return false;
      const cur = JSON.stringify({ scenes: this.scenes, activeSceneId: this.activeSceneId, watermark: this.watermark });
      this._undoStack.push(cur);
      const next = JSON.parse(this._redoStack.pop());
      this.scenes = next.scenes;
      this.activeSceneId = next.activeSceneId;
      if (next.watermark) this.watermark = next.watermark;
      return true;
    }

    resetSourceTransform(sceneId, sourceId) {
      const scene = this.scenes.find((s) => s.id === sceneId);
      const src = scene?.sources.find((x) => x.id === sourceId);
      if (!src || src.locked) return null;
      this.pushHistory();
      if (src.type === 'capture') Object.assign(src, { x: 0, y: 0, w: this.width, h: this.height });
      else if (src.type === 'text') Object.assign(src, { x: 60, y: Math.max(0, this.height - 120), w: Math.min(680, this.width - 120), h: 56 });
      else if (src.type === 'webcam') Object.assign(src, { x: Math.max(0, this.width - 420), y: Math.max(0, this.height - 260), w: 384, h: 216 });
      else if (src.type === 'overlay') Object.assign(src, { x: 32, y: 32, w: 460, h: 48 });
      else Object.assign(src, { x: 64, y: 64, w: 420, h: 236 });
      return { x: src.x, y: src.y, w: src.w, h: src.h };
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
      if (typeof patch.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(patch.color)) src.color = patch.color;
      if (typeof patch.textColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(patch.textColor)) src.textColor = patch.textColor;
      if (typeof patch.bgColor === 'string' && (patch.bgColor === 'transparent' || /^#[0-9a-fA-F]{6}$/.test(patch.bgColor) || /^rgba?\([0-9.,\s]+\)$/.test(patch.bgColor))) {
        src.bgColor = patch.bgColor;
      }
      if (patch.fontSize !== undefined) src.fontSize = Math.round(clampNum(patch.fontSize, 12, 144, 32));
      return src;
    }

    setWatermark(patch = {}) {
      if (!patch || typeof patch !== 'object') return this.watermark;
      if (patch.enabled !== undefined) this.watermark.enabled = Boolean(patch.enabled);
      if (typeof patch.position === 'string' && ALLOWED_WATERMARK_POS.has(patch.position)) {
        this.watermark.position = patch.position;
        if (patch.customX === undefined && patch.customY === undefined) {
          this.watermark.customX = null;
          this.watermark.customY = null;
        }
      }
      if (patch.customX === null || patch.customY === null) {
        this.watermark.customX = null;
        this.watermark.customY = null;
      } else {
        if (Number.isFinite(Number(patch.customX))) this.watermark.customX = Math.max(0, Math.min(this.width - 40, Math.round(Number(patch.customX))));
        if (Number.isFinite(Number(patch.customY))) this.watermark.customY = Math.max(0, Math.min(this.height - 20, Math.round(Number(patch.customY))));
      }
      if (typeof patch.text === 'string') {
        const clean = patch.text.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 48);
        this.watermark.text = clean || 'Powered by BeamStream';
      }
      if (patch.opacity !== undefined) this.watermark.opacity = clampNum(patch.opacity, 0.1, 1, this.watermark.opacity);
      if (patch.scale !== undefined) this.watermark.scale = clampNum(patch.scale, 0.6, 2, this.watermark.scale);
      if (patch.borderRadius !== undefined) this.watermark.borderRadius = clampNum(patch.borderRadius, 0, 24, this.watermark.borderRadius ?? 7);
      if (typeof patch.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(patch.accent)) {
        this.watermark.accent = patch.accent;
      }
      if (typeof patch.bgColor === 'string' && (/^#[0-9a-fA-F]{6}$/.test(patch.bgColor) || /^rgba?\(/.test(patch.bgColor) || patch.bgColor === 'transparent')) {
        this.watermark.bgColor = patch.bgColor;
      }
      if (typeof patch.textColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(patch.textColor)) {
        this.watermark.textColor = patch.textColor;
      }
      return { ...this.watermark };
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
      this.pushHistory();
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
        filters: defaultFilters(),
        text: type === 'text' ? String(spec.text || 'BeamStream Overlay').slice(0, 160) : '',
        color: typeof spec.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(spec.color) ? spec.color : '#111114',
        widget: type === 'overlay' && ALLOWED_WIDGETS.has(spec.widget) ? spec.widget : 'telemetry',
        targetSceneId: type === 'scene' ? String(spec.targetSceneId || '').slice(0, 32) : '',
        mediaSrc: (type === 'image' || type === 'media' || type === 'browser') ? String(spec.mediaSrc || '').slice(0, 512) : ''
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
      this.pushHistory();
      scene.sources.splice(idx, 1);
      return true;
    }

    duplicateSource(sceneId, sourceId) {
      const scene = this.scenes.find((s) => s.id === sceneId);
      const src = scene?.sources.find((x) => x.id === sourceId);
      if (!scene || !src) return null;
      this.pushHistory();
      const clone = JSON.parse(JSON.stringify(src));
      clone.id = `src-${++this._seq}`;
      clone.label = `${src.label || src.name || src.type} (Copy)`.slice(0, 48);
      clone.locked = false;
      clone.x = Math.min(Math.max(0, this.width - clone.w), (clone.x || 0) + 24);
      clone.y = Math.min(Math.max(0, this.height - clone.h), (clone.y || 0) + 24);
      scene.sources.push(clone);
      return clone;
    }

    getTransitionAlpha(nowMs = Date.now()) {
      if (!this.transition || this.transition.type === 'cut' || !this.transition.durationMs) return 1;
      const elapsed = Math.max(0, nowMs - this.transition.startedAt);
      if (elapsed >= this.transition.durationMs) return 1;
      return elapsed / this.transition.durationMs;
    }

    renderSceneToContext(ctx, scene, mediaMap = {}, alpha = 1, depth = 0) {
      if (!ctx || !scene || depth > 3) return;
      ctx.save();
      for (const src of scene.sources) {
        if (!src.visible) continue;
        const f = src.filters || defaultFilters();
        const effAlpha = Math.max(0, Math.min(1, (f.opacity ?? src.opacity ?? 1) * alpha));
        ctx.save();
        ctx.globalAlpha = effAlpha;

        // Apply vector mask clipping (circle / kanvaz / rounded)
        if (f.mask === 'circle') {
          ctx.beginPath();
          ctx.ellipse(src.x + src.w / 2, src.y + src.h / 2, src.w / 2, src.h / 2, 0, 0, Math.PI * 2);
          ctx.clip();
        } else if ((f.mask === 'kanvaz' || f.mask === 'rounded') && ctx.roundRect) {
          ctx.beginPath();
          ctx.roundRect(src.x, src.y, src.w, src.h, f.mask === 'kanvaz' ? [6, 18, 18, 18] : 16);
          ctx.clip();
        }

        // Apply HDR-to-SDR tone-mapping, exposure/contrast/saturate & LUT color grading
        if ('filter' in ctx) {
          const parts = [];
          const exp = f.hdrToneMap ? (f.exposure ?? 1) * 0.84 : (f.exposure ?? 1);
          const con = f.hdrToneMap ? (f.contrast ?? 1) * 1.08 : (f.contrast ?? 1);
          const sat = f.hdrToneMap ? (f.saturate ?? 1) * 0.96 : (f.saturate ?? 1);
          if (Math.abs(exp - 1) > 0.01) parts.push(`brightness(${exp.toFixed(2)})`);
          if (Math.abs(con - 1) > 0.01) parts.push(`contrast(${con.toFixed(2)})`);
          if (Math.abs(sat - 1) > 0.01) parts.push(`saturate(${sat.toFixed(2)})`);
          if (f.lut === 'film') parts.push('contrast(1.12) saturate(1.15)');
          else if (f.lut === 'warm') parts.push('sepia(0.25) saturate(1.2)');
          else if (f.lut === 'noir') parts.push('grayscale(1) contrast(1.25)');
          if (parts.length) ctx.filter = parts.join(' ');
        }

        if (src.type === 'color') {
          ctx.fillStyle = src.color || '#09090b';
          ctx.fillRect(src.x, src.y, src.w, src.h);
        } else if (src.type === 'text') {
          if (src.bgColor !== 'transparent') {
            ctx.fillStyle = src.bgColor || 'rgba(9, 9, 11, 0.78)';
            ctx.fillRect(src.x, src.y, src.w, src.h);
          }
          ctx.fillStyle = src.textColor || '#f4f4f5';
          const fSize = Number.isFinite(src.fontSize) ? src.fontSize : 32;
          ctx.font = `600 ${fSize}px Inter, system-ui, sans-serif`;
          ctx.textBaseline = 'middle';
          ctx.fillText(src.text || '', src.x + 24, src.y + src.h / 2, Math.max(40, src.w - 48));
        } else if (src.type === 'overlay') {
          this._renderOverlayWidget(ctx, src, mediaMap);
        } else if (src.type === 'scene' && src.targetSceneId && src.targetSceneId !== scene.id) {
          const nested = this.scenes.find((s) => s.id === src.targetSceneId);
          if (nested) {
            ctx.save();
            ctx.translate(src.x, src.y);
            ctx.scale(src.w / Math.max(1, this.width), src.h / Math.max(1, this.height));
            this.renderSceneToContext(ctx, nested, mediaMap, effAlpha, depth + 1);
            ctx.restore();
          }
        } else {
          const el = mediaMap[src.id] || mediaMap[src.type];
          if (el && (el.readyState === undefined || el.readyState >= 2 || el.complete)) {
            const natW = el.videoWidth || el.naturalWidth || el.width || 0;
            const natH = el.videoHeight || el.naturalHeight || el.height || 0;
            if (natW > 0 && natH > 0) {
              const sx = Math.round(natW * (f.cropLeft || 0));
              const sy = Math.round(natH * (f.cropTop || 0));
              const sw = Math.max(1, Math.round(natW * (1 - (f.cropLeft || 0) - (f.cropRight || 0))));
              const sh = Math.max(1, Math.round(natH * (1 - (f.cropTop || 0) - (f.cropBottom || 0))));
      if (f.chromaKey?.enabled || f.hdrToneMap || (f.lut && f.lut !== 'none')) {
        if (this._drawWithWebGL2(ctx, el, sx, sy, sw, sh, src, f)) return;
      }
      if (f.chromaKey?.enabled && typeof document !== 'undefined') {
        this._drawWithChromaKey(ctx, el, sx, sy, sw, sh, src, f.chromaKey);
      } else {
        ctx.drawImage(el, sx, sy, sw, sh, src.x, src.y, src.w, src.h);
      }
            } else {
              ctx.drawImage(el, src.x, src.y, src.w, src.h);
            }
          }
        }
        ctx.restore();
      }
      ctx.restore();
    }

    _ensureWebGL2() {
      if (this._glReady === false) return null;
      if (this._gl) return this._gl;
      if (typeof document === 'undefined') { this._glReady = false; return null; }
      try {
        const c = document.createElement('canvas');
        const gl = c.getContext('webgl2', { alpha: true, premultipliedAlpha: false, antialias: false, preserveDrawingBuffer: true });
        if (!gl) { this._glReady = false; return null; }
        const vsSrc = `#version 300 es
          in vec2 a_pos; in vec2 a_uv; out vec2 v_uv;
          void main() { gl_Position = vec4(a_pos, 0.0, 1.0); v_uv = a_uv; }`;
        const fsSrc = `#version 300 es
          precision mediump float;
          uniform sampler2D u_tex;
          uniform vec4 u_crop;
          uniform float u_hdr;
          uniform float u_lut;
          uniform vec4 u_chroma;
          in vec2 v_uv; out vec4 outColor;
          void main() {
            vec2 uv = vec2(u_crop.x + v_uv.x * u_crop.z, u_crop.y + v_uv.y * u_crop.w);
            vec4 col = texture(u_tex, uv);
            if (u_hdr > 0.5) {
              col.rgb = (col.rgb * 0.92) / (vec3(1.0) + col.rgb * 0.28);
              col.rgb = pow(max(col.rgb, vec3(0.0)), vec3(1.08));
            }
            if (u_lut > 0.5 && u_lut < 1.5) {
              col.rgb = clamp((col.rgb - 0.5) * 1.12 + 0.5, 0.0, 1.0);
            } else if (u_lut >= 1.5 && u_lut < 2.5) {
              col.r = min(1.0, col.r * 1.10); col.b = col.b * 0.88;
            } else if (u_lut >= 2.5) {
              float g = dot(col.rgb, vec3(0.299, 0.587, 0.114));
              col.rgb = vec3(clamp((g - 0.5) * 1.25 + 0.5, 0.0, 1.0));
            }
            if (u_chroma.a > 0.0) {
              float d = distance(col.rgb, u_chroma.rgb);
              if (d < u_chroma.a) col.a = 0.0;
            }
            outColor = col;
          }`;
        const compile = (type, src) => {
          const s = gl.createShader(type);
          gl.shaderSource(s, src);
          gl.compileShader(s);
          return s;
        };
        const prog = gl.createProgram();
        gl.attachShader(prog, compile(gl.VERTEX_SHADER, vsSrc));
        gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fsSrc));
        gl.linkProgram(prog);
        gl.useProgram(prog);
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,0,1, 1,-1,1,1, -1,1,0,0, 1,1,1,0]), gl.STATIC_DRAW);
        const pLoc = gl.getAttribLocation(prog, 'a_pos');
        const uLoc = gl.getAttribLocation(prog, 'a_uv');
        gl.enableVertexAttribArray(pLoc); gl.vertexAttribPointer(pLoc, 2, gl.FLOAT, false, 16, 0);
        gl.enableVertexAttribArray(uLoc); gl.vertexAttribPointer(uLoc, 2, gl.FLOAT, false, 16, 8);
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        this._gl = { canvas: c, gl, prog, tex };
        this._glReady = true;
        return this._gl;
      } catch {
        this._glReady = false;
        return null;
      }
    }

    _drawWithWebGL2(ctx, el, sx, sy, sw, sh, src, f) {
      const state = this._ensureWebGL2();
      if (!state) return false;
      try {
        const { canvas: glCanvas, gl, prog, tex } = state;
        const w = Math.max(64, Math.min(1920, Math.round(src.w)));
        const h = Math.max(48, Math.min(1080, Math.round(src.h)));
        if (glCanvas.width !== w) glCanvas.width = w;
        if (glCanvas.height !== h) glCanvas.height = h;
        gl.viewport(0, 0, w, h);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el);
        const natW = el.videoWidth || el.naturalWidth || el.width || 1;
        const natH = el.videoHeight || el.naturalHeight || el.height || 1;
        gl.uniform4f(gl.getUniformLocation(prog, 'u_crop'), sx / natW, sy / natH, sw / natW, sh / natH);
        gl.uniform1f(gl.getUniformLocation(prog, 'u_hdr'), f.hdrToneMap ? 1.0 : 0.0);
        const lutVal = f.lut === 'film' ? 1.0 : f.lut === 'warm' ? 2.0 : f.lut === 'noir' ? 3.0 : 0.0;
        gl.uniform1f(gl.getUniformLocation(prog, 'u_lut'), lutVal);
        if (f.chromaKey?.enabled) {
          const hex = (f.chromaKey.color || '#00ff00').replace('#', '');
          const r = (parseInt(hex.slice(0, 2), 16) || 0) / 255;
          const g = (parseInt(hex.slice(2, 4), 16) || 255) / 255;
          const b = (parseInt(hex.slice(4, 6), 16) || 0) / 255;
          gl.uniform4f(gl.getUniformLocation(prog, 'u_chroma'), r, g, b, Math.max(0.06, (f.chromaKey.tolerance || 35) / 100));
        } else {
          gl.uniform4f(gl.getUniformLocation(prog, 'u_chroma'), 0, 0, 0, 0);
        }
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        const prevFilter = ctx.filter;
        ctx.filter = 'none';
        ctx.drawImage(glCanvas, 0, 0, w, h, src.x, src.y, src.w, src.h);
        ctx.filter = prevFilter;
        return true;
      } catch {
        return false;
      }
    }

    _drawWithChromaKey(ctx, el, sx, sy, sw, sh, src, chromaKey) {
      try {
        if (!this._chromaCanvas) this._chromaCanvas = document.createElement('canvas');
        const cW = Math.min(640, Math.max(64, Math.round(src.w)));
        const cH = Math.min(360, Math.max(48, Math.round(src.h)));
        if (this._chromaCanvas.width !== cW) this._chromaCanvas.width = cW;
        if (this._chromaCanvas.height !== cH) this._chromaCanvas.height = cH;
        const cctx = this._chromaCanvas.getContext('2d', { willReadFrequently: true });
        cctx.clearRect(0, 0, cW, cH);
        cctx.drawImage(el, sx, sy, sw, sh, 0, 0, cW, cH);
        const img = cctx.getImageData(0, 0, cW, cH);
        const d = img.data;
        const hex = (chromaKey.color || '#00ff00').replace('#', '');
        const tr = parseInt(hex.slice(0, 2), 16) || 0;
        const tg = parseInt(hex.slice(2, 4), 16) || 255;
        const tb = parseInt(hex.slice(4, 6), 16) || 0;
        const threshSq = Math.pow(Math.max(15, (chromaKey.tolerance || 35) * 2.8), 2);
        for (let i = 0; i < d.length; i += 4) {
          const dr = d[i] - tr;
          const dg = d[i + 1] - tg;
          const db = d[i + 2] - tb;
          if (dr * dr + dg * dg + db * db <= threshSq) d[i + 3] = 0;
        }
        cctx.putImageData(img, 0, 0);
        ctx.drawImage(this._chromaCanvas, 0, 0, cW, cH, src.x, src.y, src.w, src.h);
      } catch {
        ctx.drawImage(el, sx, sy, sw, sh, src.x, src.y, src.w, src.h);
      }
    }

    _renderOverlayWidget(ctx, src, mediaMap = {}) {
      const meta = mediaMap.overlayMeta || {};
      ctx.fillStyle = src.bgColor || 'rgba(15, 23, 42, 0.84)';
      if (ctx.roundRect) {
        ctx.beginPath();
        ctx.roundRect(src.x, src.y, src.w, src.h, 10);
        ctx.fill();
      } else {
        ctx.fillRect(src.x, src.y, src.w, src.h);
      }
      ctx.fillStyle = src.textColor || '#f4f4f5';
      ctx.font = '600 18px Inter, system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      let line = 'BeamStream Live';
      if (src.widget === 'clock') line = new Date().toLocaleTimeString();
      else if (src.widget === 'viewers') line = `Viewers: ${meta.viewers ?? 0} / 128`;
      else if (src.widget === 'telemetry') line = `${meta.fps ?? '60'} fps · ${meta.rtt ?? 0}ms RTT · ${meta.bitrate ?? 'Uncapped LAN'}`;
      else if (src.widget === 'nowplaying') line = `Now Playing: ${meta.nowPlaying || 'Local Studio Audio'}`;
      else if (src.widget === 'controllers') line = `Controllers: ${meta.slots || 'P1-P4 Ready'}`;
      else if (src.widget === 'countdown') line = `Starting Soon · ${meta.countdown || '05:00'}`;
      ctx.fillText(line, src.x + 16, src.y + src.h / 2, Math.max(40, src.w - 32));
    }

    renderEditorGuides(ctx, selectedSourceId, { showSafeZone916 = false, cropMode = false, watermarkSelected = false, snapX = null, snapY = null } = {}) {
      if (!ctx) return;
      ctx.save();
      if (showSafeZone916) {
        const vw = Math.round((this.height * 9) / 16);
        const vx = Math.round((this.width - vw) / 2);
        ctx.strokeStyle = 'rgba(59, 130, 246, 0.65)';
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 6]);
        ctx.strokeRect(vx, 0, vw, this.height);
        ctx.setLineDash([]);
      }
      if (Number.isFinite(snapX)) {
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(snapX, 0); ctx.lineTo(snapX, this.height); ctx.stroke();
      }
      if (Number.isFinite(snapY)) {
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(0, snapY); ctx.lineTo(this.width, snapY); ctx.stroke();
      }
      if (watermarkSelected && this.watermark?.enabled) {
        const r = this.getWatermarkRect(ctx);
        if (r) {
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 2;
          ctx.setLineDash([4, 3]);
          ctx.strokeRect(r.bx - 2, r.by - 2, r.boxW + 4, r.boxH + 4);
          ctx.setLineDash([]);
        }
      }
      const sc = this.getActiveScene();
      const src = sc?.sources.find((s) => s.id === selectedSourceId);
      if (src) {
        ctx.strokeStyle = cropMode ? '#22c55e' : '#3b82f6';
        ctx.lineWidth = 2;
        if (cropMode) ctx.setLineDash([6, 4]);
        ctx.strokeRect(src.x, src.y, src.w, src.h);
        ctx.setLineDash([]);
        const hs = 8;
        ctx.fillStyle = cropMode ? '#22c55e' : '#ffffff';
        const pts = [
          [src.x, src.y], [src.x + src.w / 2, src.y], [src.x + src.w, src.y],
          [src.x, src.y + src.h / 2], [src.x + src.w, src.y + src.h / 2],
          [src.x, src.y + src.h], [src.x + src.w / 2, src.y + src.h], [src.x + src.w, src.y + src.h]
        ];
        for (const [hx, hy] of pts) {
          ctx.fillRect(hx - hs / 2, hy - hs / 2, hs, hs);
        }
      }
      ctx.restore();
    }

    setAutoSwitchRules(rules = []) {
      this.autoSwitchRules = (Array.isArray(rules) ? rules : [])
        .filter((r) => r && typeof r.pattern === 'string' && r.pattern.trim() && typeof r.sceneId === 'string')
        .slice(0, 24)
        .map((r) => ({ pattern: r.pattern.trim().slice(0, 64).toLowerCase(), sceneId: r.sceneId.slice(0, 32) }));
      return this.autoSwitchRules.length;
    }

    matchAutoSwitchScene(windowTitle = '') {
      const lower = String(windowTitle || '').toLowerCase();
      if (!lower) return null;
      const hit = this.autoSwitchRules.find((r) => lower.includes(r.pattern));
      return hit ? hit.sceneId : null;
    }

    getVerticalCropRect() {
      const vw = Math.round((this.height * 9) / 16);
      return { x: Math.round((this.width - vw) / 2), y: 0, w: vw, h: this.height };
    }

    setCanvasSize(w, h) {
      const nw = Math.max(640, Math.min(3840, Math.round(Number(w) || 1280)));
      const nh = Math.max(360, Math.min(2160, Math.round(Number(h) || 720)));
      if (nw === this.width && nh === this.height) return;
      const sx = nw / Math.max(1, this.width);
      const sy = nh / Math.max(1, this.height);
      this.width = nw;
      this.height = nh;
      for (const sc of this.scenes) {
        for (const src of sc.sources) {
          src.x = Math.round(src.x * sx);
          src.y = Math.round(src.y * sy);
          src.w = Math.round(src.w * sx);
          src.h = Math.round(src.h * sy);
        }
      }
      if (this.watermark && Number.isFinite(this.watermark.customX)) {
        this.watermark.customX = Math.round(this.watermark.customX * sx);
        this.watermark.customY = Math.round(this.watermark.customY * sy);
      }
    }

    getWatermarkRect(ctx) {
      const wm = this.watermark;
      if (!wm || !wm.enabled) return null;
      const sc = wm.scale || 1;
      const fontSize = Math.round(13 * sc);
      const padX = Math.round(10 * sc);
      const padY = Math.round(6 * sc);
      const iconSize = Math.round(14 * sc);
      const gap = Math.round(7 * sc);
      const margin = Math.round(18 * sc);
      if (ctx) ctx.font = `600 ${fontSize}px Inter, system-ui, sans-serif`;
      const textWidth = ctx?.measureText ? Math.ceil(ctx.measureText(wm.text).width) : wm.text.length * fontSize * 0.55;
      const boxW = padX * 2 + iconSize + gap + textWidth;
      const boxH = padY * 2 + iconSize;
      let bx = this.width - boxW - margin;
      let by = this.height - boxH - margin;
      if (wm.position === 'bottom-left') { bx = margin; by = this.height - boxH - margin; }
      else if (wm.position === 'top-right') { bx = this.width - boxW - margin; by = margin; }
      else if (wm.position === 'top-left') { bx = margin; by = margin; }
      if (Number.isFinite(wm.customX) && Number.isFinite(wm.customY)) {
        bx = Math.max(0, Math.min(this.width - boxW, wm.customX));
        by = Math.max(0, Math.min(this.height - boxH, wm.customY));
      }
      return { bx, by, boxW, boxH, padX, padY, iconSize, gap, fontSize, sc };
    }

    renderWatermark(ctx) {
      if (!ctx || !this.watermark || !this.watermark.enabled) return;
      const wm = this.watermark;
      ctx.save();
      ctx.globalAlpha = wm.opacity;
      const r = this.getWatermarkRect(ctx);
      if (!r) { ctx.restore(); return; }
      const { bx, by, boxW, boxH, padX, padY, iconSize, gap, sc } = r;

      ctx.fillStyle = wm.bgColor || 'rgba(9, 9, 11, 0.72)';
      const rad = Number.isFinite(wm.borderRadius) ? wm.borderRadius : Math.round(7 * sc);
      if (ctx.roundRect) {
        ctx.beginPath();
        ctx.roundRect(bx, by, boxW, boxH, rad);
        ctx.fill();
      } else {
        ctx.fillRect(bx, by, boxW, boxH);
      }

      // BeamStream vector logo mark (bolt / beam prism)
      const ix = bx + padX;
      const iy = by + padY;
      ctx.fillStyle = wm.accent || '#3b82f6';
      ctx.beginPath();
      ctx.moveTo(ix + iconSize * 0.58, iy);
      ctx.lineTo(ix + iconSize * 0.12, iy + iconSize * 0.58);
      ctx.lineTo(ix + iconSize * 0.48, iy + iconSize * 0.58);
      ctx.lineTo(ix + iconSize * 0.36, iy + iconSize);
      ctx.lineTo(ix + iconSize * 0.88, iy + iconSize * 0.4);
      ctx.lineTo(ix + iconSize * 0.52, iy + iconSize * 0.4);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = wm.textColor || '#f4f4f5';
      ctx.textBaseline = 'middle';
      ctx.fillText(wm.text, ix + iconSize + gap, by + boxH / 2 + 0.5);
      ctx.restore();
    }

    renderFrame(ctx, mediaMap = {}, nowMs = Date.now(), overrideScene = null) {
      if (!ctx) return;
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, this.width, this.height);
      if (overrideScene) {
        this.renderSceneToContext(ctx, overrideScene, mediaMap, 1);
        this.renderWatermark(ctx);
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
            this.renderWatermark(ctx);
            return;
          }
          if (this.transition.type === 'wipe') {
            this.renderSceneToContext(ctx, prev, mediaMap, 1);
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, 0, Math.round(this.width * alpha), this.height);
            ctx.clip();
            this.renderSceneToContext(ctx, this.getActiveScene(), mediaMap, 1);
            ctx.restore();
            this.renderWatermark(ctx);
            return;
          }
          if (this.transition.type === 'zoom') {
            this.renderSceneToContext(ctx, prev, mediaMap, 1 - alpha);
            ctx.save();
            const scale = 0.92 + 0.08 * alpha;
            ctx.translate((this.width * (1 - scale)) / 2, (this.height * (1 - scale)) / 2);
            ctx.scale(scale, scale);
            this.renderSceneToContext(ctx, this.getActiveScene(), mediaMap, alpha);
            ctx.restore();
            this.renderWatermark(ctx);
            return;
          }
          this.renderSceneToContext(ctx, prev, mediaMap, 1 - alpha);
        }
      }
      this.renderSceneToContext(ctx, this.getActiveScene(), mediaMap, alpha);
      this.renderWatermark(ctx);
    }

    setSourceFilters(sceneId, sourceId, patch = {}) {
      const scene = this.scenes.find((s) => s.id === sceneId);
      const src = scene?.sources.find((x) => x.id === sourceId);
      if (!src || src.locked) return null;
      const cur = src.filters || defaultFilters();
      const next = {
        cropTop: clampNum(patch.cropTop, 0, 0.9, cur.cropTop),
        cropRight: clampNum(patch.cropRight, 0, 0.9, cur.cropRight),
        cropBottom: clampNum(patch.cropBottom, 0, 0.9, cur.cropBottom),
        cropLeft: clampNum(patch.cropLeft, 0, 0.9, cur.cropLeft),
        opacity: clampNum(patch.opacity, 0.05, 1, cur.opacity),
        exposure: clampNum(patch.exposure, 0.4, 1.6, cur.exposure ?? 1),
        contrast: clampNum(patch.contrast, 0.5, 1.6, cur.contrast ?? 1),
        saturate: clampNum(patch.saturate, 0, 1.8, cur.saturate ?? 1),
        hdrToneMap: patch.hdrToneMap !== undefined ? Boolean(patch.hdrToneMap) : Boolean(cur.hdrToneMap),
        mask: ALLOWED_MASKS.has(patch.mask) ? patch.mask : cur.mask,
        lut: ALLOWED_LUTS.has(patch.lut) ? patch.lut : cur.lut,
        chromaKey: {
          enabled: patch.chromaKey?.enabled !== undefined ? Boolean(patch.chromaKey.enabled) : cur.chromaKey.enabled,
          color: typeof patch.chromaKey?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(patch.chromaKey.color)
            ? patch.chromaKey.color
            : cur.chromaKey.color,
          tolerance: clampNum(patch.chromaKey?.tolerance, 0, 100, cur.chromaKey.tolerance)
        }
      };
      src.filters = next;
      src.opacity = next.opacity;
      return next;
    }

    setSourceTransform(sceneId, sourceId, patch = {}) {
      const scene = this.scenes.find((s) => s.id === sceneId);
      const src = scene?.sources.find((x) => x.id === sourceId);
      if (!src || src.locked) return null;
      const w = clampNum(patch.w, 32, this.width, src.w);
      const h = clampNum(patch.h, 32, this.height, src.h);
      const x = clampNum(patch.x, 0, Math.max(0, this.width - w), src.x);
      const y = clampNum(patch.y, 0, Math.max(0, this.height - h), src.y);
      src.w = Math.round(w);
      src.h = Math.round(h);
      src.x = Math.round(x);
      src.y = Math.round(y);
      return { x: src.x, y: src.y, w: src.w, h: src.h };
    }

    importObsCollection(raw) {
      const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const clean = stripDangerKeys(data);
      if (!clean || typeof clean !== 'object') throw new Error('Invalid OBS collection JSON');
      const allSources = Array.isArray(clean.sources) ? clean.sources : [];
      const order = Array.isArray(clean.scene_order) && clean.scene_order.length
        ? clean.scene_order.map((o) => String(o?.name || '')).filter(Boolean)
        : allSources.filter((s) => s && s.id === 'scene').map((s) => String(s.name || ''));
      if (!order.length) throw new Error('No scenes found in OBS collection');

      const obsSrcMap = new Map();
      for (const s of allSources) {
        if (s && typeof s.name === 'string') obsSrcMap.set(s.name, s);
      }

      const imported = [];
      for (const sceneName of order.slice(0, 16)) {
        const obsScene = obsSrcMap.get(sceneName);
        const items = Array.isArray(obsScene?.settings?.items) ? obsScene.settings.items : [];
        const sources = [];
        for (const it of items.slice(0, 16)) {
          const ref = obsSrcMap.get(it?.name);
          const obsId = String(ref?.id || '').toLowerCase();
          const type = obsId.includes('text') ? 'text' : obsId.includes('color') ? 'color' : 'capture';
          const bounds = it?.bounds || {};
          const pos = it?.pos || {};
          sources.push({
            id: `src_${Math.random().toString(36).slice(2, 8)}`,
            name: String(it?.name || ref?.name || 'Source').slice(0, 48),
            type,
            x: clampNum(pos.x, 0, this.width, 0),
            y: clampNum(pos.y, 0, this.height, 0),
            w: clampNum(bounds.x || this.width, 32, this.width, this.width),
            h: clampNum(bounds.y || this.height, 32, this.height, this.height),
            visible: it?.visible !== false,
            locked: Boolean(it?.locked),
            opacity: 1,
            filters: defaultFilters(),
            text: type === 'text' ? String(ref?.settings?.text || it?.name || 'Overlay').slice(0, 160) : '',
            color: '#111114'
          });
        }
        if (!sources.length) {
          sources.push({
            id: `src_${Math.random().toString(36).slice(2, 8)}`,
            name: 'Primary Capture',
            type: 'capture',
            x: 0, y: 0, w: this.width, h: this.height,
            visible: true, locked: false, opacity: 1, filters: defaultFilters(), text: '', color: '#111114'
          });
        }
        imported.push({ id: `sc_${Math.random().toString(36).slice(2, 8)}`, name: sceneName.slice(0, 40), sources });
      }
      this.scenes = imported;
      this.activeSceneId = imported[0].id;
      return { ok: true, sceneCount: imported.length };
    }

    exportProfile({ hotkeys = {}, layout = 'Game Caster' } = {}) {
      return {
        schema: 'beamstream-profile-v1',
        exportedAt: new Date().toISOString(),
        layout: String(layout || 'Game Caster').slice(0, 32),
        activeSceneId: this.activeSceneId,
        watermark: { ...this.watermark },
        scenes: JSON.parse(JSON.stringify(this.scenes)),
        hotkeys: hotkeys && typeof hotkeys === 'object' ? { ...hotkeys } : {}
      };
    }

    importProfile(raw) {
      if (!raw || typeof raw !== 'object' || raw.schema !== 'beamstream-profile-v1') {
        throw new Error('Invalid .beamprofile.json schema');
      }
      if (!Array.isArray(raw.scenes) || raw.scenes.length === 0) {
        throw new Error('Profile has no scenes');
      }
      const cleanScenes = [];
      for (const sc of raw.scenes.slice(0, 20)) {
        if (!sc || typeof sc !== 'object') continue;
        const cleanSources = [];
        for (const s of (Array.isArray(sc.sources) ? sc.sources : []).slice(0, 40)) {
          if (!s || typeof s !== 'object') continue;
          const sanitized = {};
          for (const [k, v] of Object.entries(s)) {
            if (!DANGEROUS_KEYS.has(k)) sanitized[k] = v;
          }
          cleanSources.push({
            id: String(sanitized.id || `src-${++this._seq}`).slice(0, 32),
            type: ALLOWED_SOURCE_TYPES.has(sanitized.type) ? sanitized.type : 'text',
            label: String(sanitized.label || 'Source').slice(0, 48),
            x: clampNum(sanitized.x, 0, this.width, 0),
            y: clampNum(sanitized.y, 0, this.height, 0),
            w: clampNum(sanitized.w, 32, this.width, 480),
            h: clampNum(sanitized.h, 32, this.height, 270),
            visible: sanitized.visible !== false,
            locked: Boolean(sanitized.locked),
            opacity: clampNum(sanitized.opacity, 0.05, 1, 1),
            filters: { ...defaultFilters(), ...(sanitized.filters && typeof sanitized.filters === 'object' ? sanitized.filters : {}) },
            color: typeof sanitized.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(sanitized.color) ? sanitized.color : '#111114',
            text: typeof sanitized.text === 'string' ? sanitized.text.slice(0, 160) : ''
          });
        }
        cleanScenes.push({
          id: String(sc.id || `scene-${++this._seq}`).slice(0, 32),
          name: String(sc.name || 'Scene').slice(0, 48),
          sources: cleanSources
        });
      }
      if (!cleanScenes.length) throw new Error('No valid scenes in profile');
      this.scenes = cleanScenes;
      this.activeSceneId = cleanScenes.some((s) => s.id === raw.activeSceneId) ? raw.activeSceneId : cleanScenes[0].id;
      if (raw.watermark && typeof raw.watermark === 'object') {
        this.setWatermark(raw.watermark);
      }
      return { scenes: this.scenes.length, layout: String(raw.layout || 'Game Caster') };
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SceneCompositor, ALLOWED_SOURCE_TYPES, ALLOWED_TRANSITIONS };
  }
  global.BeamSceneCompositor = SceneCompositor;
})(typeof window !== 'undefined' ? window : globalThis);
