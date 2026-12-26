let state = null;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function render() {
  if (!state) return;
  document.getElementById('ver-badge').textContent = `v${state.version}`;
  document.getElementById('srv-meta').textContent = `Review Room :${state.port} · PIN ${state.pin}`;
  document.getElementById('ffmpeg-badge').textContent = state.ffmpegAvailable ? 'FFmpeg: Ready' : 'FFmpeg: Not in PATH';
  document.getElementById('btn-idle').textContent = `Idle-Aware GPU: ${state.idleAware ? 'ON' : 'OFF'}`;
  document.getElementById('btn-pause').textContent = state.pausedByUser ? 'Resume Queue' : 'Pause Queue';
  const navJobs = document.getElementById('nav-jobs-count');
  if (navJobs) navJobs.textContent = String((state.jobs || []).length);
  const navClips = document.getElementById('nav-clips-count');
  if (navClips) navClips.textContent = String((state.clips || []).length);

  const jobsEl = document.getElementById('jobs-list');
  jobsEl.innerHTML = '';
  if (!state.jobs?.length) {
    jobsEl.appendChild(el('div', 'muted small', 'No proxy render jobs queued yet.'));
  } else {
    for (const j of state.jobs) {
      const c = el('div', 'card');
      const r = el('div', 'row');
      r.append(el('span', 'mono', j.fileName), el('span', 'badge', j.status.toUpperCase()));
      c.appendChild(r);
      c.appendChild(el('div', 'muted small', `Preset: ${j.preset} -> ${j.outPath}`));
      if (j.error) c.appendChild(el('div', 'small', j.error));
      jobsEl.appendChild(c);
    }
  }

  const clipsEl = document.getElementById('clips-list');
  clipsEl.innerHTML = '';
  if (!state.clips?.length) {
    clipsEl.appendChild(el('div', 'muted small', 'Add a video clip or finish a proxy render to review on LAN/iPad.'));
  } else {
    for (const clip of state.clips) {
      const c = el('div', 'card');
      const r = el('div', 'row');
      r.append(el('span', '', clip.title), el('button', 'btn sm', 'Export Notes .CSV'));
      r.lastChild.addEventListener('click', () => window.beamdailies.exportNotes(clip.id));
      c.appendChild(r);

      const notes = state.notesByClip?.[clip.id] || [];
      const box = el('div', 'notes-box');
      for (const n of notes) {
        box.appendChild(el('div', 'note-item', `[${n.timecodeSec}s] ${n.author}: ${n.text}`));
      }
      c.appendChild(box);

      const form = el('div', 'note-row');
      const tcInput = el('input', 'input');
      tcInput.style.maxWidth = '74px';
      tcInput.placeholder = 'Sec (0)';
      const txtInput = el('input', 'input');
      txtInput.placeholder = 'Add timecoded review note...';
      const addBtn = el('button', 'btn sm primary', 'Add');
      addBtn.addEventListener('click', async () => {
        if (!txtInput.value.trim()) return;
        const res = await window.beamdailies.addNote({
          clipId: clip.id,
          timecodeSec: Number(tcInput.value) || 0,
          text: txtInput.value.trim()
        });
        if (res.ok) { state = { ...state, ...res }; render(); }
      });
      form.append(tcInput, txtInput, addBtn);
      c.appendChild(form);
      clipsEl.appendChild(c);
    }
  }
}

document.getElementById('btn-min').addEventListener('click', () => window.beamdailies.minimize());
document.getElementById('btn-max').addEventListener('click', () => window.beamdailies.maximize());
document.getElementById('btn-close').addEventListener('click', () => window.beamdailies.close());
function openDailiesPicker(mode) {
  window.P4UiKit.openSuitePicker({
    pickerPlaces: window.beamdailies.pickerPlaces,
    pickerList: window.beamdailies.pickerList,
    title: mode === 'review' ? 'Add Video to Review Room' : 'Queue Video for Proxy Render',
    multiple: true,
    onSelect: async (paths) => {
      const res = await window.beamdailies.addVideos({ paths, mode });
      if (res.ok) { state = { ...state, ...res }; render(); }
    }
  });
}
document.getElementById('btn-queue').addEventListener('click', () => openDailiesPicker('proxy'));
document.getElementById('btn-review').addEventListener('click', () => openDailiesPicker('review'));
document.getElementById('btn-idle').addEventListener('click', async () => {
  const res = await window.beamdailies.setIdleAware(!state.idleAware);
  if (res.ok) { state = { ...state, ...res }; render(); }
});
document.getElementById('btn-pause').addEventListener('click', async () => {
  const res = await window.beamdailies.togglePause();
  if (res.ok) { state = { ...state, ...res }; render(); }
});

window.BeamSuiteShell?.initShell({ defaultView: 'queue', storageKey: 'beamdailies-theme' });
window.beamdailies.getState().then((s) => { state = s; render(); });
setInterval(async () => {
  const s = await window.beamdailies.getState();
  state = s;
  render();
}, 2500);
