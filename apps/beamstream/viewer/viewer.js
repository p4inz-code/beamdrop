// BeamStream Viewer — Copyright (C) 2026 Atharva Patil (p4inz-code)

const $ = (id) => document.getElementById(id);

let ws = null;
let pc = null;
let canControl = false;
let currentSlot = 'spectator';
const padButtons = new Array(16).fill(0);
let padAxes = [0, 0, 0, 0];

function sendInput(event) {
  if (!canControl || !ws || ws.readyState !== 1) return;
  ws.send(JSON.stringify({ type: 'input', event }));
}

function updateHud() {
  $('hud-status').textContent = `LIVE · ${currentSlot}`;
  $('pad-overlay').classList.toggle('hidden', !canControl);
}

async function startSession(token) {
  $('auth-screen').classList.add('hidden');
  $('player-screen').classList.remove('hidden');

  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}/ws/stream?role=viewer&token=${encodeURIComponent(token)}`);

  ws.onmessage = async (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'welcome') {
      currentSlot = msg.slot || 'spectator';
      canControl = !!msg.canControl;
      updateHud();
      pc = new RTCPeerConnection({ iceServers: msg.iceServers || [] });
      pc.ontrack = (e) => {
        if (e.streams && e.streams[0]) {
          $('stream-video').srcObject = e.streams[0];
        }
      };
      pc.onicecandidate = (e) => {
        if (e.candidate && ws.readyState === 1) {
          ws.send(JSON.stringify({ type: 'ice', candidate: e.candidate }));
        }
      };
    } else if (msg.type === 'offer' && pc) {
      await pc.setRemoteDescription(msg.sdp);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      ws.send(JSON.stringify({ type: 'answer', sdp: answer }));
    } else if (msg.type === 'ice' && pc && msg.candidate) {
      await pc.addIceCandidate(msg.candidate);
    } else if (msg.type === 'role_updated') {
      currentSlot = msg.slot || 'spectator';
      canControl = !!msg.canControl;
      updateHud();
    } else if (msg.type === 'panic_lock' || msg.type === 'kicked') {
      if (pc) pc.close();
      $('hud-status').textContent = msg.type === 'panic_lock' ? 'Locked by host' : 'Disconnected';
      canControl = false;
      updateHud();
    }
  };
}

$('pin-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('auth-err').classList.add('hidden');
  const res = await fetch('/api/auth/pin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: $('pin-input').value.trim(), label: $('label-input').value.trim() })
  });
  const data = await res.json();
  if (!res.ok) {
    $('auth-err').textContent = data.error || 'Failed to connect';
    $('auth-err').classList.remove('hidden');
    return;
  }
  await startSession(data.token);
});

$('btn-unmute').onclick = () => {
  const v = $('stream-video');
  v.muted = !v.muted;
  $('btn-unmute').textContent = v.muted ? 'Unmute' : 'Mute';
};

$('btn-fullscreen').onclick = () => {
  if (!document.fullscreenElement) $('player-screen').requestFullscreen?.();
  else document.exitFullscreen?.();
};

document.querySelectorAll('[data-btn]').forEach((btn) => {
  const idx = Number(btn.dataset.btn);
  const press = (down) => {
    padButtons[idx] = down ? 1 : 0;
    sendInput({ t: 'pad', axes: padAxes, buttons: padButtons });
  };
  btn.addEventListener('pointerdown', () => press(true));
  btn.addEventListener('pointerup', () => press(false));
  btn.addEventListener('pointercancel', () => press(false));
});
