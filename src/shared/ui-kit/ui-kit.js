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

  function openSuitePicker({
    pickerPlaces,
    pickerList,
    title = 'Select Studio Path',
    foldersOnly = false,
    multiple = false,
    onSelect
  } = {}) {
    if (!pickerPlaces || !pickerList) return;
    const backdrop = document.createElement('div');
    backdrop.className = 'p4-picker-backdrop';
    const modal = document.createElement('div');
    modal.className = 'p4-picker-modal';

    const head = document.createElement('div');
    head.className = 'p4-picker-head';
    const titleEl = document.createElement('span');
    titleEl.textContent = title;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'p4-btn';
    closeBtn.textContent = 'Close';
    head.append(titleEl, closeBtn);

    const bar = document.createElement('div');
    bar.className = 'p4-picker-bar';
    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.className = 'p4-btn';
    upBtn.textContent = 'Up';
    const pathInput = document.createElement('input');
    pathInput.type = 'text';
    pathInput.className = 'p4-picker-input';
    pathInput.placeholder = 'Path or \\\\NAS\\Share (Ctrl+L)';
    const goBtn = document.createElement('button');
    goBtn.type = 'button';
    goBtn.className = 'p4-btn';
    goBtn.textContent = 'Go';
    bar.append(upBtn, pathInput, goBtn);

    const body = document.createElement('div');
    body.className = 'p4-picker-body';
    const placesEl = document.createElement('div');
    placesEl.className = 'p4-picker-places';
    const listEl = document.createElement('div');
    listEl.className = 'p4-picker-list';
    body.append(placesEl, listEl);

    const foot = document.createElement('div');
    foot.className = 'p4-picker-foot';
    const statusEl = document.createElement('span');
    statusEl.style.fontSize = '12px';
    statusEl.style.color = 'var(--muted)';
    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'p4-btn';
    confirmBtn.style.background = 'var(--accent)';
    confirmBtn.style.borderColor = 'var(--accent)';
    confirmBtn.style.color = '#fff';
    confirmBtn.textContent = foldersOnly ? 'Select This Folder' : 'Select';
    foot.append(statusEl, confirmBtn);

    modal.append(head, bar, body, foot);
    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);

    let cwd = '';
    let parentDir = null;
    const selected = new Set();

    const close = () => backdrop.remove();
    closeBtn.addEventListener('click', close);
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });

    const updateStatus = () => {
      statusEl.textContent = selected.size
        ? `${selected.size} selected`
        : (foldersOnly ? cwd : 'Click to select, double-click folder to open');
    };

    async function loadDir(targetDir) {
      const res = await pickerList({ dir: targetDir, foldersOnly });
      if (!res?.ok) {
        statusEl.textContent = res?.error || 'Could not open folder';
        return;
      }
      cwd = res.dir;
      parentDir = res.parent || null;
      pathInput.value = cwd;
      selected.clear();
      listEl.textContent = '';
      for (const entry of (res.entries || [])) {
        const row = document.createElement('div');
        row.className = 'p4-picker-row';
        const left = document.createElement('span');
        left.textContent = `${entry.isDirectory ? '[DIR] ' : ''}${entry.name}`;
        const right = document.createElement('span');
        right.style.color = 'var(--muted)';
        right.style.fontSize = '11px';
        right.textContent = entry.isDirectory ? 'Folder' : `${Math.round((entry.size || 0) / 1024)} KB`;
        row.append(left, right);
        row.addEventListener('click', () => {
          if (!multiple) {
            selected.clear();
            listEl.querySelectorAll('.p4-picker-row').forEach((r) => r.classList.remove('selected'));
          }
          if (selected.has(entry.path)) {
            selected.delete(entry.path);
            row.classList.remove('selected');
          } else {
            selected.add(entry.path);
            row.classList.add('selected');
          }
          updateStatus();
        });
        row.addEventListener('dblclick', () => {
          if (entry.isDirectory) loadDir(entry.path);
        });
        listEl.appendChild(row);
      }
      updateStatus();
    }

    upBtn.addEventListener('click', () => { if (parentDir) loadDir(parentDir); });
    goBtn.addEventListener('click', () => loadDir(pathInput.value));
    pathInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') loadDir(pathInput.value); });

    confirmBtn.addEventListener('click', () => {
      const chosen = selected.size ? Array.from(selected) : (foldersOnly && cwd ? [cwd] : []);
      if (chosen.length && onSelect) onSelect(chosen);
      close();
    });

    pickerPlaces().then((places) => {
      placesEl.textContent = '';
      for (const p of (places || [])) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'p4-picker-place';
        btn.textContent = p.label;
        btn.addEventListener('click', () => loadDir(p.path));
        placesEl.appendChild(btn);
      }
      if (places?.[0]?.path) loadDir(places[0].path);
    });
  }

  global.P4UiKit = { initFader, openSuitePicker };
})(typeof window !== 'undefined' ? window : globalThis);
