let snap = null;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function render() {
  if (!snap) return;
  document.getElementById('ver-badge').textContent = `v${snap.version}`;
  document.getElementById('cgnat-badge').textContent = snap.cgnatDetected ? 'CGNAT / Mesh Active' : 'Direct LAN';
  document.getElementById('btn-pol-airgap').textContent = `Airgap Policy: ${snap.policy?.airgapMode ? 'ON' : 'OFF'}`;
  document.getElementById('btn-pol-ro').textContent = `Read-Only Room: ${snap.policy?.readOnlyRoom ? 'ON' : 'OFF'}`;
  const navNet = document.getElementById('nav-net-count');
  if (navNet) navNet.textContent = String((snap.ports || []).length + (snap.interfaces || []).length);
  const navNas = document.getElementById('nav-nas-count');
  if (navNas) navNas.textContent = String((snap.nasTargets || []).length);

  const netEl = document.getElementById('net-list');
  netEl.innerHTML = '';
  for (const svc of snap.ports || []) {
    const c = el('div', 'card');
    const r = el('div', 'row');
    r.append(el('span', '', `${svc.name} (:${svc.port})`), el('span', 'badge', svc.active ? 'ONLINE' : 'STANDBY'));
    c.appendChild(r);
    netEl.appendChild(c);
  }
  for (const nic of snap.interfaces || []) {
    const c = el('div', 'card');
    const r = el('div', 'row');
    r.append(el('span', 'mono', nic.address), el('span', 'badge', `${nic.kind || 'lan'}${nic.isCgnat ? ' · CGNAT' : ''}`));
    c.appendChild(r);
    c.appendChild(el('div', 'muted small', nic.name));
    netEl.appendChild(c);
  }

  const nasEl = document.getElementById('nas-list');
  nasEl.innerHTML = '';
  if (!snap.nasTargets?.length) {
    nasEl.appendChild(el('div', 'muted small', 'Enter a TrueNAS, Unraid, or Synology LAN/Tailscale IP above to test SMB :445 reachability.'));
  } else {
    for (const t of snap.nasTargets) {
      const c = el('div', 'card');
      const r = el('div', 'row');
      r.append(el('span', 'mono', `${t.host}:${t.port}`), el('span', 'badge', t.reachable ? `OPEN (${t.latencyMs}ms)` : 'UNREACHABLE'));
      c.appendChild(r);
      c.appendChild(el('div', 'mono small muted', t.winMountCmd));
      nasEl.appendChild(c);
    }
  }
}

document.getElementById('btn-min').addEventListener('click', () => window.beamgate.minimize());
document.getElementById('btn-max').addEventListener('click', () => window.beamgate.maximize());
document.getElementById('btn-close').addEventListener('click', () => window.beamgate.close());
document.getElementById('btn-refresh').addEventListener('click', async () => {
  snap = await window.beamgate.getSnapshot();
  render();
});
document.getElementById('btn-probe-nas').addEventListener('click', async () => {
  const host = document.getElementById('nas-host').value.trim();
  const share = document.getElementById('nas-share').value.trim() || 'dailies';
  if (!host) return;
  const res = await window.beamgate.probeNas({ host, share });
  if (res.ok) { snap = { ...snap, ...res }; render(); }
});
document.getElementById('btn-gen-wg').addEventListener('click', async () => {
  const res = await window.beamgate.genWireGuard({});
  if (res?.ok) {
    await navigator.clipboard?.writeText(res.config).catch(() => {});
    document.getElementById('cgnat-badge').textContent = `WireGuard Copied (${res.publicKey.slice(0, 12)}...)`;
  }
});
document.getElementById('btn-pol-airgap').addEventListener('click', async () => {
  const res = await window.beamgate.updatePolicy({ airgapMode: !snap.policy.airgapMode });
  if (res.ok) { snap = { ...snap, ...res }; render(); }
});
document.getElementById('btn-pol-ro').addEventListener('click', async () => {
  const res = await window.beamgate.updatePolicy({ readOnlyRoom: !snap.policy.readOnlyRoom });
  if (res.ok) { snap = { ...snap, ...res }; render(); }
});

window.BeamSuiteShell?.initShell({ defaultView: 'mesh', storageKey: 'beamgate-theme' });
window.beamgate.getSnapshot().then((s) => { snap = s; render(); });
