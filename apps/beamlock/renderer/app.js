let state = null;
let filterText = '';

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function render() {
  if (!state) return;
  document.getElementById('ver-badge').textContent = `v${state.version}`;
  document.getElementById('srv-meta').textContent = `LAN Port ${state.port} · PIN ${state.pin}`;
  document.getElementById('ws-path').textContent = state.workspaceDir || 'No studio folder selected';

  const q = filterText.trim().toLowerCase();
  const files = (state.files || []).filter((f) => !q || f.relPath.toLowerCase().includes(q));
  const lockedCount = Object.keys(state.locks || {}).length;
  document.getElementById('counts-label').textContent = `${files.length} files · ${lockedCount} locked`;
  const navAssets = document.getElementById('nav-assets-count');
  if (navAssets) navAssets.textContent = String(files.length);
  const navHist = document.getElementById('nav-history-count');
  if (navHist) navHist.textContent = String((state.history || []).length);

  const tbody = document.getElementById('asset-tbody');
  tbody.innerHTML = '';
  if (!files.length) {
    const tr = document.createElement('tr');
    const td = el('td', 'empty-cell', state.workspaceDir ? 'No matching files in workspace.' : 'Select a studio asset folder to manage binary locks and SHA-256 check-ins.');
    td.colSpan = 4;
    tr.appendChild(td);
    tbody.appendChild(tr);
  } else {
    for (const f of files) {
      const tr = document.createElement('tr');
      const tdName = el('td', 'mono', f.relPath);
      const tdSize = el('td', 'mono muted', formatBytes(f.size));
      const tdStatus = document.createElement('td');
      if (f.lock) {
        tdStatus.appendChild(el('span', 'lock-tag locked', `Locked · ${f.lock.owner}`));
      } else {
        tdStatus.appendChild(el('span', 'lock-tag free', 'Available'));
      }
      const tdAct = el('td', 'actions-cell');
      if (!f.lock) {
        const bLock = el('button', 'btn sm primary', 'Lock');
        bLock.addEventListener('click', async () => {
          const res = await window.beamlock.lock({ relPath: f.relPath, owner: state.artist, machine: state.machine });
          if (res?.ok) { state = { ...state, ...res }; render(); }
          else if (res?.error) document.getElementById('counts-label').textContent = res.error;
        });
        tdAct.appendChild(bLock);
      } else if (f.lock.owner === state.artist) {
        const bUn = el('button', 'btn sm', 'Release');
        bUn.addEventListener('click', async () => {
          const res = await window.beamlock.unlock({ relPath: f.relPath, owner: state.artist });
          if (res?.ok) { state = { ...state, ...res }; render(); }
          else if (res?.error) document.getElementById('counts-label').textContent = res.error;
        });
        tdAct.appendChild(bUn);
      } else {
        const bForce = el('button', 'btn sm danger', 'Break');
        bForce.addEventListener('click', async () => {
          const res = await window.beamlock.unlock({ relPath: f.relPath, owner: state.artist, force: true });
          if (res?.ok) { state = { ...state, ...res }; render(); }
          else if (res?.error) document.getElementById('counts-label').textContent = res.error;
        });
        tdAct.appendChild(bForce);
      }
      const bCheck = el('button', 'btn sm', 'Check-In');
      bCheck.addEventListener('click', async () => {
        const res = await window.beamlock.checkin({ relPath: f.relPath, owner: state.artist });
        if (res?.ok) { state = { ...state, ...res }; render(); }
        else if (res?.error) document.getElementById('counts-label').textContent = res.error;
      });
      tdAct.appendChild(bCheck);

      tr.append(tdName, tdSize, tdStatus, tdAct);
      tbody.appendChild(tr);
    }
  }

  const hist = document.getElementById('history-list');
  hist.innerHTML = '';
  const items = state.history || [];
  if (!items.length) {
    hist.appendChild(el('div', 'muted small', 'No check-ins or lock events recorded yet.'));
  } else {
    for (const h of items.slice(0, 30)) {
      const card = el('div', 'hist-item');
      const top = el('div', 'hist-top');
      top.append(el('span', '', `${h.action.toUpperCase()} · ${h.owner}`), el('span', '', new Date(h.at).toLocaleTimeString()));
      const file = el('div', 'hist-file', h.relPath);
      card.append(top, file);
      if (h.sha256) card.appendChild(el('div', 'mono muted small', `${h.sha256.slice(0, 16)}...`));
      hist.appendChild(card);
    }
  }
}

document.getElementById('btn-min').addEventListener('click', () => window.beamlock.minimize());
document.getElementById('btn-max').addEventListener('click', () => window.beamlock.maximize());
document.getElementById('btn-close').addEventListener('click', () => window.beamlock.close());
document.getElementById('btn-pick').addEventListener('click', () => {
  window.P4UiKit.openSuitePicker({
    pickerPlaces: window.beamlock.pickerPlaces,
    pickerList: window.beamlock.pickerList,
    title: 'Select Studio Asset Folder',
    foldersOnly: true,
    onSelect: async ([dir]) => {
      const res = await window.beamlock.setWorkspace(dir);
      if (res.ok) { state = { ...state, ...res }; render(); }
    }
  });
});
document.getElementById('btn-scan').addEventListener('click', async () => {
  const res = await window.beamlock.scan();
  if (res.ok) { state = { ...state, ...res }; render(); }
});
let watching = false;
document.getElementById('btn-watch').addEventListener('click', async () => {
  const res = await window.beamlock.toggleWatch(!watching);
  if (res?.ok) {
    watching = res.watching;
    document.getElementById('btn-watch').textContent = `Auto-Lock: ${watching ? 'ON' : 'OFF'}`;
  } else if (res?.error) {
    document.getElementById('counts-label').textContent = res.error;
  }
});
document.getElementById('btn-changelist').addEventListener('click', async () => {
  const res = await window.beamlock.createChangelist(`CL ${new Date().toLocaleTimeString()}`);
  if (res?.ok) {
    state = { ...state, ...res };
    document.getElementById('counts-label').textContent = `Created ${res.changelist.name}`;
  }
});
document.getElementById('btn-mhl').addEventListener('click', () => window.beamlock.exportManifest('mhl'));
document.getElementById('btn-csv').addEventListener('click', () => window.beamlock.exportManifest('csv'));
document.getElementById('filter-input').addEventListener('input', (e) => {
  filterText = e.target.value;
  render();
});

window.BeamSuiteShell?.initShell({ defaultView: 'assets', storageKey: 'beamlock-theme' });
window.beamlock.getState().then((s) => { state = s; render(); });
