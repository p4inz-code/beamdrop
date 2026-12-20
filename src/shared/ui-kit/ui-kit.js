// Shared P4inz UI Kit Primitives (Custom Fader, Custom Select, Zero OS Controls)
(function attachP4UiKit(global) {
  function initFader(el, { min = 0, max = 200, value = 100, suffix = '%', onChange = null } = {}) {
    if (!el) return null;
    const track = el.querySelector('.p4-fader-track');
    const fill = el.querySelector('.p4-fader-fill');
    const thumb = el.querySelector('.p4-fader-thumb');
    const valEl = el.querySelector('.p4-fader-val');
    let current = Math.max(min, Math.min(max, Number(value)));

    const render = () => {
      const pct = ((current - min) / (max - min)) * 100;
      if (fill) fill.style.width = `${pct}%`;
      if (thumb) thumb.style.left = `${pct}%`;
      if (valEl) valEl.textContent = `${Math.round(current)}${suffix}`;
      el.dataset.value = String(Math.round(current));
    };

    const setFromClientX = (clientX) => {
      const rect = track.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      current = min + ratio * (max - min);
      render();
      if (onChange) onChange(Math.round(current));
    };

    let dragging = false;
    track?.addEventListener('pointerdown', (e) => {
      dragging = true;
      track.setPointerCapture?.(e.pointerId);
      setFromClientX(e.clientX);
    });
    track?.addEventListener('pointermove', (e) => {
      if (dragging) setFromClientX(e.clientX);
    });
    track?.addEventListener('pointerup', () => { dragging = false; });
    track?.addEventListener('pointercancel', () => { dragging = false; });

    render();
    return {
      getValue: () => Math.round(current),
      setValue: (v) => { current = Math.max(min, Math.min(max, Number(v))); render(); }
    };
  }

  global.P4UiKit = { initFader };
})(typeof window !== 'undefined' ? window : globalThis);
