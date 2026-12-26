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
  document.getElementById('srv-meta').textContent = `Sync :${state.port} · PIN ${state.pin}`;
  if (document.getElementById('btn-hid')) {
    document.getElementById('btn-hid').textContent = `Remote HID: ${state.hidPolicy?.allowRemoteHid ? 'ON' : 'OFF'}`;
  }
  if (document.getElementById('btn-vban')) {
    document.getElementById('btn-vban').textContent = `LAN PCM Audio: ${state.audioMonitorEnabled ? 'ON' : 'OFF'}`;
  }
  const navPeers = document.getElementById('nav-peers-count');
  if (navPeers) navPeers.textContent = String((state.peers || []).length);
  const navClip = document.getElementById('nav-clip-count');
  if (navClip) navClip.textContent = String((state.clipboard || []).length + (state.dragQueue || []).length);

  const peersEl = document.getElementById('peers-list');
  peersEl.innerHTML = '';
  if (!state.peers?.length) {
    peersEl.appendChild(el('div', 'muted small', 'No peer PCs paired yet. Add a workstation LAN or Tailscale IP above.'));
  } else {
    for (const p of state.peers) {
      const c = el('div', 'card');
      const r = el('div', 'row');
      r.append(el('span', '', p.name), el('span', 'mono muted', `${p.host}:${p.port}`));
      c.appendChild(r);
      const edges = el('div', 'edge-btns');
      for (const edge of ['left', 'right', 'top', 'bottom']) {
        const b = el('button', `btn sm${p.edge === edge ? ' active' : ''}`, edge.toUpperCase());
        b.addEventListener('click', async () => {
          const res = await window.beamkvm.setEdge(p.id, edge);
          if (res.ok) { state = { ...state, ...res }; render(); }
        });
        edges.appendChild(b);
      }
      c.appendChild(edges);
      peersEl.appendChild(c);
    }
  }

  const clipEl = document.getElementById('clip-list');
  clipEl.innerHTML = '';
  for (const q of state.dragQueue || []) {
    const c = el('div', 'card');
    c.appendChild(el('div', 'mono', `FILE: ${q.name} (${q.size} B)`));
    clipEl.appendChild(c);
  }
  for (const item of state.clipboard || []) {
    const c = el('div', 'card');
    c.appendChild(el('div', 'muted small', `${item.source} · ${new Date(item.at).toLocaleTimeString()}`));
    c.appendChild(el('div', 'mono small', item.text.slice(0, 180)));
    clipEl.appendChild(c);
  }
  if (!state.dragQueue?.length && !state.clipboard?.length) {
    clipEl.appendChild(el('div', 'muted small', 'Clipboard ring and Drag-to-Beam queue are empty.'));
  }
}

document.getElementById('btn-min').addEventListener('click', () => window.beamkvm.minimize());
document.getElementById('btn-max').addEventListener('click', () => window.beamkvm.maximize());
document.getElementById('btn-close').addEventListener('click', () => window.beamkvm.close());
document.getElementById('btn-add-peer').addEventListener('click', async () => {
  const name = document.getElementById('peer-name').value.trim();
  const host = document.getElementById('peer-host').value.trim();
  if (!host) return;
  const res = await window.beamkvm.addPeer({ name, host });
  if (res.ok) {
    document.getElementById('peer-name').value = '';
    document.getElementById('peer-host').value = '';
    state = { ...state, ...res };
    render();
  }
});
document.getElementById('btn-sync-clip').addEventListener('click', async () => {
  const res = await window.beamkvm.pushClipboard();
  if (res.ok) { state = { ...state, ...res }; render(); }
});
document.getElementById('btn-hid').addEventListener('click', async () => {
  const res = await window.beamkvm.setHid(!state?.hidPolicy?.allowRemoteHid);
  if (res.ok) { state = { ...state, ...res }; render(); }
});
document.getElementById('btn-vban').addEventListener('click', async () => {
  const res = await window.beamkvm.setAudio(!state?.audioMonitorEnabled);
  if (res.ok) { state = { ...state, ...res }; render(); }
});
document.getElementById('btn-queue-file').addEventListener('click', () => {
  window.P4UiKit.openSuitePicker({
    pickerPlaces: window.beamkvm.pickerPlaces,
    pickerList: window.beamkvm.pickerList,
    title: 'Select Files to Drag-to-Beam',
    multiple: true,
    onSelect: async (paths) => {
      const res = await window.beamkvm.queuePaths(paths);
      if (res.ok) { state = { ...state, ...res }; render(); }
    }
  });
});

window.BeamSuiteShell?.initShell({ defaultView: 'peers', storageKey: 'beamkvm-theme' });
window.beamkvm.getState().then((s) => { state = s; render(); });
