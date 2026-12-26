const SUITE_APPS = [
  {
    id: 'beamdrop',
    name: 'BeamDrop',
    port: 5050,
    desc: '1 TB local Wi-Fi and USB file transfer, HTTP 206 4K media, ZIP64 folders, 128-device Room Mode, and Capture Shield.',
    svg: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>'
  },
  {
    id: 'beamstream',
    name: 'BeamStream',
    port: 5070,
    desc: 'Low-latency 1-to-16 WebRTC game, 30-emulator, and screen streaming with OBS Studio Mode, P1-P4 phone gamepads, and /ws/game-sdk.',
    svg: '<polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>'
  }
];

let infoState = null;
let netState = null;
let doctorState = null;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function makeIcon(svgInner) {
  const wrap = el('div', 'app-icon');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.innerHTML = svgInner;
  wrap.appendChild(svg);
  return wrap;
}

function renderApps() {
  const list = document.getElementById('app-list');
  list.innerHTML = '';
  const portMap = new Map((netState?.ports || []).map((p) => [p.id, p]));
  for (const app of SUITE_APPS) {
    const probe = portMap.get(app.id);
    const row = el('div', 'app-row');
    const main = el('div', 'app-main');
    main.appendChild(makeIcon(app.svg));
    const textWrap = el('div');
    const titleLine = el('div', 'app-title-line');
    titleLine.append(el('span', 'app-name', app.name), el('span', 'ver-tag', `:${app.port}`));
    textWrap.append(titleLine, el('p', 'app-desc', app.desc));
    main.appendChild(textWrap);

    const meta = el('div', 'app-meta');
    const status = el('span', `status-tag${probe?.active ? ' online' : ''}`, probe?.active ? 'RUNNING' : 'READY');
    const btn = el('button', 'btn primary', `Launch ${app.name}`);
    btn.addEventListener('click', () => window.beamlauncher.launchApp(app.id));
    meta.append(status, btn);
    row.append(main, meta);
    list.appendChild(row);
  }
}

function renderNetwork() {
  if (!netState) return;
  const ifacesEl = document.getElementById('net-ifaces');
  ifacesEl.innerHTML = '';
  for (const nic of netState.interfaces || []) {
    const row = el('div', 'kv-row');
    row.append(el('span', '', `${nic.name} (${nic.kind || 'lan'}${nic.isCgnat ? ' · CGNAT' : ''})`), el('span', 'mono', nic.address));
    ifacesEl.appendChild(row);
  }
  const portsEl = document.getElementById('net-ports');
  portsEl.innerHTML = '';
  for (const p of netState.ports || []) {
    const row = el('div', 'kv-row');
    row.append(el('span', '', `${p.name} (:${p.port})`), el('span', `status-tag${p.active ? ' online' : ''}`, p.active ? `ONLINE (${p.latencyMs}ms)` : 'STANDBY'));
    portsEl.appendChild(row);
  }
}

function renderDoctor() {
  if (!doctorState) return;
  document.getElementById('doc-summary').textContent = doctorState.ok
    ? `All ${doctorState.checks.length} pre-flight checks passed.`
    : `${doctorState.warnings} warning(s), ${doctorState.errors} error(s) detected.`;
  const list = document.getElementById('doc-list');
  list.innerHTML = '';
  for (const c of doctorState.checks || []) {
    const row = el('div', 'doc-row');
    const left = el('div');
    left.append(el('div', '', c.label), el('div', 'muted', c.detail));
    row.append(left, el('span', `status-tag${c.status === 'ok' ? ' online' : ''}`, c.status.toUpperCase()));
    list.appendChild(row);
  }
}

function renderMcp() {
  if (!infoState) return;
  const running = Boolean(infoState.mcpRunning);
  document.getElementById('mcp-status-text').textContent = running
    ? `MCP Server: Running on http://127.0.0.1:${infoState.mcpPort} (Bearer Protected)`
    : `MCP Server: Stopped (127.0.0.1:${infoState.mcpPort})`;
  document.getElementById('footer-mcp-port').textContent = running ? `MCP :${infoState.mcpPort} ON` : `MCP :${infoState.mcpPort}`;
  document.getElementById('btn-toggle-mcp').textContent = running ? 'Stop MCP Server' : 'Start MCP Server';
  document.getElementById('mcp-config-box').value = JSON.stringify({
    mcpServers: {
      beam: {
        url: `http://127.0.0.1:${infoState.mcpPort}/mcp`,
        headers: { Authorization: `Bearer ${infoState.mcpToken || '<start-server>'}` }
      }
    }
  }, null, 2);
}

for (const navBtn of document.querySelectorAll('.nav-item')) {
  navBtn.addEventListener('click', () => {
    const target = navBtn.dataset.page;
    document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b === navBtn));
    document.querySelectorAll('.page').forEach((p) => p.classList.toggle('active', p.id === `page-${target}`));
  });
}

document.getElementById('btn-min').addEventListener('click', () => window.beamlauncher.minimize());
document.getElementById('btn-max').addEventListener('click', () => window.beamlauncher.maximize());
document.getElementById('btn-close').addEventListener('click', () => window.beamlauncher.close());

async function refreshAll() {
  renderApps();
  try {
    infoState = await window.beamlauncher.getInfo();
    document.getElementById('ver-pill').textContent = `v${infoState.version}`;
    renderMcp();
  } catch (e) { console.error(e); }
  try {
    netState = await window.beamlauncher.getNetwork();
    renderApps();
    renderNetwork();
  } catch (e) { console.error(e); }
  try {
    doctorState = await window.beamlauncher.runDoctor();
    renderDoctor();
  } catch (e) { console.error(e); }
  try {
    const logs = await window.beamlauncher.getLogs();
    document.getElementById('logs-box').textContent = (logs || []).join('\n') || 'No log lines recorded yet.';
  } catch (e) {
    document.getElementById('logs-box').textContent = 'Logs unavailable.';
  }
}

document.getElementById('btn-refresh-apps').addEventListener('click', refreshAll);
document.getElementById('btn-refresh-net').addEventListener('click', refreshAll);
document.getElementById('btn-recheck').addEventListener('click', refreshAll);
document.getElementById('btn-refresh-logs').addEventListener('click', refreshAll);

document.getElementById('btn-copy-doc').addEventListener('click', async () => {
  if (doctorState) await navigator.clipboard.writeText(JSON.stringify(doctorState, null, 2));
});

document.getElementById('btn-toggle-mcp').addEventListener('click', async () => {
  const res = await window.beamlauncher.toggleMcp(!infoState?.mcpRunning);
  infoState = { ...infoState, mcpRunning: res.running, mcpPort: res.port, mcpToken: res.token || infoState.mcpToken };
  renderMcp();
});

document.getElementById('btn-copy-mcp').addEventListener('click', async () => {
  await navigator.clipboard.writeText(document.getElementById('mcp-config-box').value);
  document.getElementById('mcp-copy-status').textContent = 'Copied to clipboard.';
});

document.getElementById('btn-export-profile').addEventListener('click', async () => {
  const res = await window.beamlauncher.exportProfile();
  if (res?.ok) {
    document.getElementById('profile-json').value = JSON.stringify(res.profile, null, 2);
    document.getElementById('profile-status').textContent = `Exported to ${res.outPath}`;
  }
});

document.getElementById('btn-validate-profile').addEventListener('click', async () => {
  const res = await window.beamlauncher.importProfile(document.getElementById('profile-json').value);
  document.getElementById('profile-status').textContent = res.ok
    ? `Valid profile (${Object.keys(res.settings || {}).length} sanitized keys)`
    : `Invalid: ${res.error}`;
});

document.getElementById('btn-theme-toggle').addEventListener('click', () => {
  const html = document.documentElement;
  const next = html.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
  html.setAttribute('data-theme', next);
  document.getElementById('btn-theme-toggle').textContent = next === 'light' ? 'Switch to Dark Theme' : 'Switch to Light Theme';
});

refreshAll();
