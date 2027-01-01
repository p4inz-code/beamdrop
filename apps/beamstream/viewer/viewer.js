// BeamStream Viewer — Copyright (C) 2026 Atharva Patil (p4inz-code)

const $ = (id) => document.getElementById(id);

let ws = null;
let pc = null;
let pendingIce = [];
let sessionToken = '';
let fallbackTimer = null;
let fallbackPollTimer = null;
let fallbackObjectUrl = null;
let fallbackInFlight = false;
let fallbackDecoding = false;
let canControl = false;
let remoteInputAllowed = true;
let hapticsEnabled = true;
let streamActive = false;
let wasStreamActive = false;
let streamEnded = false;
let unreadChatCount = 0;
let intentionallyClosed = false;
let currentSlot = 'spectator';
let currentLayout = 'gamepad';
const isHudHidden = new URLSearchParams(location.search).get('hud') === '0';
const padButtons = new Array(16).fill(0);
let padAxes = [0, 0, 0, 0];

const LAYOUT_IDS = ['gamepad', 'arcade', 'racing', 'touchpad', 'buzzer'];

function sendInput(event) {
  if (!canControl || !ws || ws.readyState !== 1) return;
  ws.send(JSON.stringify({ type: 'input', event }));
}

function setLayout(layout) {
  if (!LAYOUT_IDS.includes(layout)) return;
  currentLayout = layout;
  document.querySelectorAll('#layout-bar [data-layout]').forEach((b) => {
    b.classList.toggle('active', b.dataset.layout === layout);
  });
  updateHud();
}

function updateHud() {
  if (isHudHidden) {
    const hudTop = document.querySelector('.hud-top');
    if (hudTop) hudTop.classList.add('hidden');
  }
  const pausedNote = canControl && !remoteInputAllowed ? ' · INPUT PAUSED' : '';
  $('hud-status').textContent = `LIVE · ${currentSlot.toUpperCase()}${pausedNote}`;
  $('layout-bar').classList.toggle('hidden', !canControl);
  if ($('btn-raise-hand')) $('btn-raise-hand').classList.toggle('hidden', canControl);
  if ($('btn-haptics')) $('btn-haptics').classList.toggle('hidden', !canControl);
  if ($('spec-hint')) $('spec-hint').classList.toggle('hidden', canControl);
  for (const id of LAYOUT_IDS) {
    const el = $(`pad-${id}`);
    if (el) el.classList.toggle('hidden', !canControl || currentLayout !== id);
  }
}

setInterval(async () => {
  if (!pc || pc.connectionState !== 'connected') return;
  try {
    const stats = await pc.getStats();
    let fps = 0;
    let rttMs = 0;
    stats.forEach((rep) => {
      if (rep.type === 'inbound-rtp' && rep.kind === 'video' && rep.framesPerSecond) fps = Math.round(rep.framesPerSecond);
      if (rep.type === 'candidate-pair' && rep.state === 'succeeded' && rep.currentRoundTripTime) rttMs = Math.round(rep.currentRoundTripTime * 1000);
    });
    if ($('hud-stats') && (fps || rttMs)) {
      $('hud-stats').textContent = `· ${fps || '--'} fps · ${rttMs || '--'} ms`;
      if (rttMs > 0 && ws && ws.readyState === 1) {
        ws.send(JSON.stringify({ type: 'rtt_report', rttMs }));
      }
    }
  } catch (_) {}
}, 1500);

function stopFrameFallback() {
  if (fallbackTimer) {
    clearTimeout(fallbackTimer);
    fallbackTimer = null;
  }
  if (fallbackPollTimer) {
    clearInterval(fallbackPollTimer);
    fallbackPollTimer = null;
  }
  if (fallbackObjectUrl) {
    URL.revokeObjectURL(fallbackObjectUrl);
    fallbackObjectUrl = null;
  }
  if ($('fallback-img')) $('fallback-img').classList.add('hidden');
  if ($('stream-video')) $('stream-video').classList.remove('hidden');
}

function startFrameFallback() {
  if (streamEnded) return;
  if (pc && pc.connectionState === 'connected') return;
  if (!sessionToken || fallbackPollTimer) return;
  const img = $('fallback-img');
  const video = $('stream-video');
  if (!img || !video) return;
  video.classList.add('hidden');
  img.classList.remove('hidden');
  if ($('hud-stats')) $('hud-stats').textContent = '· Fallback Frame Mode';

  const pullFrame = async () => {
    if (fallbackInFlight || !sessionToken) return;
    if (pc && pc.connectionState === 'connected') {
      stopFrameFallback();
      return;
    }
    fallbackInFlight = true;
    try {
      const res = await fetch(`/api/stream/frame?token=${encodeURIComponent(sessionToken)}`, { cache: 'no-store' });
      if (res.status === 200 && !streamEnded) {
        const blob = await res.blob();
        const nextUrl = URL.createObjectURL(blob);
        img.src = nextUrl;
        if (fallbackObjectUrl) URL.revokeObjectURL(fallbackObjectUrl);
        fallbackObjectUrl = nextUrl;
        updateLobbyOverlay(true);
        const stage = document.querySelector('.player-stage');
        if (stage) {
          stage.classList.add('tally-program');
          stage.classList.remove('tally-standby');
        }
      }
    } catch (_) {
    } finally {
      fallbackInFlight = false;
    }
  };
  pullFrame();
  fallbackPollTimer = setInterval(pullFrame, 60);
}

function appendViewerChat(entry) {
  const box = $('viewer-chat-log');
  if (!box || !entry) return;
  const row = document.createElement('div');
  const who = document.createElement('strong');
  who.textContent = `${entry.sender}: `;
  const msg = document.createElement('span');
  msg.textContent = entry.text;
  row.append(who, msg);
  box.appendChild(row);
  box.scrollTop = box.scrollHeight;
  const drawer = $('chat-drawer');
  const badge = $('chat-badge');
  if (drawer && drawer.classList.contains('hidden') && badge) {
    unreadChatCount += 1;
    badge.textContent = String(unreadChatCount > 99 ? '99+' : unreadChatCount);
    badge.classList.remove('hidden');
  }
}

function updateLobbyBackdrop(theme, mediaMime, mediaVersion) {
  const ov = $('lobby-overlay');
  if (!ov) return;
  if (theme) ov.setAttribute('data-theme', theme);
  const img = $('lobby-bg-img');
  const vid = $('lobby-bg-video');
  if (!mediaMime || !sessionToken) {
    img?.classList.add('hidden');
    vid?.classList.add('hidden');
    return;
  }
  const url = `/api/lobby/media?token=${encodeURIComponent(sessionToken)}&v=${mediaVersion || 0}`;
  if (mediaMime.startsWith('video/')) {
    img?.classList.add('hidden');
    if (vid) {
      if (vid.dataset.src !== url) { vid.src = url; vid.dataset.src = url; }
      vid.classList.remove('hidden');
      vid.play?.().catch(() => {});
    }
  } else {
    vid?.classList.add('hidden');
    if (img) {
      if (img.dataset.src !== url) { img.src = url; img.dataset.src = url; }
      img.classList.remove('hidden');
    }
  }
}

function updateLobbyOverlay(active, message, statsText = '', ended = false) {
  const ov = $('lobby-overlay');
  if (!ov) return;
  if (active) {
    ov.classList.add('hidden');
    return;
  }
  const isEnded = Boolean(ended || statsText || wasStreamActive);
  if ($('lobby-title')) $('lobby-title').textContent = isEnded ? 'Stream Ended' : 'Waiting for Host';
  if ($('lobby-text') && message) $('lobby-text').textContent = message;
  const st = $('lobby-stats');
  if (st) {
    if (statsText) { st.textContent = statsText; st.classList.remove('hidden'); }
    else st.classList.add('hidden');
  }
  ov.classList.remove('hidden');
}

function clearStageMedia() {
  stopFrameFallback();
  const vid = $('stream-video');
  if (vid && vid.srcObject) vid.srcObject = null;
  const img = $('fallback-img');
  if (img) {
    img.removeAttribute('src');
    img.classList.add('hidden');
  }
}

async function startSession(token) {
  sessionToken = token;
  stopFrameFallback();
  $('auth-screen').classList.add('hidden');
  $('player-screen').classList.remove('hidden');
  updateHud();
  fallbackTimer = setTimeout(startFrameFallback, 4500);

  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  intentionallyClosed = false;
  ws = new WebSocket(`${proto}//${location.host}/ws/stream?role=viewer&token=${encodeURIComponent(token)}`);
  ws.binaryType = 'blob';

  ws.onclose = () => {
    if (intentionallyClosed) return;
    $('hud-status').textContent = 'RECONNECTING...';
    setTimeout(() => {
      if (!intentionallyClosed && sessionToken) startSession(sessionToken);
    }, 1500);
  };

  ws.onmessage = async (ev) => {
    if (ev.data instanceof Blob) {
      const img = $('fallback-img');
      const video = $('stream-video');
      if (!streamEnded && img && !fallbackDecoding && (!pc || pc.connectionState !== 'connected')) {
        fallbackDecoding = true;
        if (video) video.classList.add('hidden');
        img.classList.remove('hidden');
        const nextUrl = URL.createObjectURL(ev.data);
        const prevUrl = fallbackObjectUrl;
        fallbackObjectUrl = nextUrl;
        img.src = nextUrl;
        const done = () => {
          fallbackDecoding = false;
          if (prevUrl) URL.revokeObjectURL(prevUrl);
        };
        if (typeof img.decode === 'function') img.decode().then(done, done);
        else done();
        if ($('hud-stats')) $('hud-stats').textContent = '· 0-Latency WS';
        updateLobbyOverlay(true);
        const stage = document.querySelector('.player-stage');
        if (stage) { stage.classList.add('tally-program'); stage.classList.remove('tally-standby'); }
      }
      return;
    }
    const msg = JSON.parse(ev.data);
    if (msg.type === 'welcome') {
      currentSlot = msg.slot || 'spectator';
      canControl = !!msg.canControl;
      if (msg.layout) currentLayout = msg.layout;
      streamActive = Boolean(msg.active);
      if (streamActive) { wasStreamActive = true; streamEnded = false; }
      else if (msg.hasEnded) { streamEnded = true; }
      updateHud();
      updateLobbyBackdrop(msg.lobbyTheme, msg.lobbyMediaMime, msg.lobbyMediaVersion);
      updateLobbyOverlay(streamActive, streamActive ? msg.lobbyMessage : (msg.hasEnded ? msg.postMessage : msg.lobbyMessage), '', Boolean(msg.hasEnded));
      document.querySelector('.player-stage')?.classList.toggle('tally-program', Boolean(msg.active));
      document.querySelector('.player-stage')?.classList.toggle('tally-standby', !msg.active);
      if (Array.isArray(msg.chatHistory)) msg.chatHistory.forEach(appendViewerChat);
      pendingIce = [];
      pc = new RTCPeerConnection({ iceServers: msg.iceServers || [] });
      pc.ontrack = (e) => {
        if (e.streams && e.streams[0]) {
          const vid = $('stream-video');
          vid.srcObject = e.streams[0];
          try { if ('playoutDelayHint' in vid) vid.playoutDelayHint = 0; } catch (_) {}
          try {
            for (const r of (pc.getReceivers?.() || [])) {
              if ('jitterBufferTarget' in r) r.jitterBufferTarget = 0;
            }
          } catch (_) {}
          vid.play?.().catch(() => {});
          updateLobbyOverlay(true);
          document.querySelector('.player-stage')?.classList.add('tally-program');
          document.querySelector('.player-stage')?.classList.remove('tally-standby');
          stopFrameFallback();
        }
      };
      pc.onconnectionstatechange = () => {
        const connected = pc && pc.connectionState === 'connected';
        if (ws && ws.readyState === 1) {
          ws.send(JSON.stringify({ type: 'webrtc_state', connected: Boolean(connected) }));
        }
        if (connected) stopFrameFallback();
        else if (pc && pc.connectionState === 'failed') startFrameFallback();
      };
      pc.onicecandidate = (e) => {
        if (e.candidate && ws.readyState === 1) ws.send(JSON.stringify({ type: 'ice', candidate: e.candidate }));
      };
      if (streamActive && ws.readyState === 1) {
        ws.send(JSON.stringify({ type: 'request_offer' }));
      }
    } else if (msg.type === 'offer' && pc) {
      await pc.setRemoteDescription(msg.sdp);
      while (pendingIce.length) {
        try { await pc.addIceCandidate(pendingIce.shift()); } catch (_) {}
      }
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      ws.send(JSON.stringify({ type: 'answer', sdp: answer }));
    } else if (msg.type === 'ice' && pc && msg.candidate) {
      if (pc.remoteDescription) {
        try { await pc.addIceCandidate(msg.candidate); } catch (_) {}
      } else {
        pendingIce.push(msg.candidate);
      }
    } else if (msg.type === 'role_updated') {
      currentSlot = msg.slot || 'spectator';
      canControl = !!msg.canControl;
      if (msg.layout) currentLayout = msg.layout;
      updateHud();
    } else if (msg.type === 'layout_updated' && msg.layout) {
      setLayout(msg.layout);
    } else if (msg.type === 'haptic' && msg.ms) {
      if (hapticsEnabled && typeof navigator.vibrate === 'function') {
        try { navigator.vibrate(Number(msg.ms) || 80); } catch (_) {}
      }
    } else if (msg.type === 'chat') {
      appendViewerChat(msg.entry);
    } else if (msg.type === 'stream_state' && msg.state) {
      if (typeof msg.state.active === 'boolean') {
        streamActive = msg.state.active;
        if (streamActive) {
          wasStreamActive = true;
          streamEnded = false;
          if (pc && !pc.remoteDescription && ws && ws.readyState === 1) {
            ws.send(JSON.stringify({ type: 'request_offer' }));
          }
        } else { streamEnded = Boolean(msg.state.hasEnded || wasStreamActive); clearStageMedia(); }
        updateLobbyOverlay(streamActive, streamActive ? msg.state.lobbyMessage : msg.state.postMessage, '', streamEnded);
        document.querySelector('.player-stage')?.classList.toggle('tally-program', streamActive);
        document.querySelector('.player-stage')?.classList.toggle('tally-standby', !streamActive);
      }
      if (typeof msg.state.allowRemoteInput === 'boolean') {
        remoteInputAllowed = msg.state.allowRemoteInput;
        updateHud();
      }
      if (msg.state.controllerLayout) {
        setLayout(msg.state.controllerLayout);
      }
    } else if (msg.type === 'lobby_update') {
      streamActive = Boolean(msg.active);
      if (streamActive) { wasStreamActive = true; streamEnded = false; }
      else { streamEnded = Boolean(msg.hasEnded || wasStreamActive); clearStageMedia(); }
      const stats = msg.durationSec ? `Duration: ${msg.durationSec}s · Peak Viewers: ${msg.peakViewers || 0}` : '';
      updateLobbyBackdrop(msg.lobbyTheme, msg.lobbyMediaMime, msg.lobbyMediaVersion);
      updateLobbyOverlay(streamActive, streamActive ? msg.lobbyMessage : msg.postMessage, stats, streamEnded);
      document.querySelector('.player-stage')?.classList.toggle('tally-program', streamActive);
      document.querySelector('.player-stage')?.classList.toggle('tally-standby', !streamActive);
    } else if (msg.type === 'panic_lock' || msg.type === 'kicked') {
      intentionallyClosed = true;
      stopFrameFallback();
      if (pc) pc.close();
      $('hud-status').textContent = msg.type === 'panic_lock' ? 'LOCKED' : 'DISCONNECTED';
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

document.querySelectorAll('#layout-bar [data-layout]').forEach((btn) => {
  btn.addEventListener('click', () => setLayout(btn.dataset.layout));
});

$('btn-chat')?.addEventListener('click', () => {
  const drawer = $('chat-drawer');
  drawer?.classList.toggle('hidden');
  if (drawer && !drawer.classList.contains('hidden')) {
    unreadChatCount = 0;
    $('chat-badge')?.classList.add('hidden');
  }
});
$('btn-close-chat')?.addEventListener('click', () => $('chat-drawer')?.classList.add('hidden'));
$('btn-sidebar-toggle')?.addEventListener('click', () => $('viewer-sidebar')?.classList.toggle('hidden'));
$('btn-close-sidebar')?.addEventListener('click', () => $('viewer-sidebar')?.classList.add('hidden'));
$('btn-fit-contain')?.addEventListener('click', () => {
  if ($('stream-video')) $('stream-video').style.objectFit = 'contain';
  if ($('fallback-img')) $('fallback-img').style.objectFit = 'contain';
  $('btn-fit-contain')?.classList.add('active');
  $('btn-fit-cover')?.classList.remove('active');
});
$('btn-fit-cover')?.addEventListener('click', () => {
  if ($('stream-video')) $('stream-video').style.objectFit = 'cover';
  if ($('fallback-img')) $('fallback-img').style.objectFit = 'cover';
  $('btn-fit-cover')?.classList.add('active');
  $('btn-fit-contain')?.classList.remove('active');
});
$('btn-rotate')?.addEventListener('click', async () => {
  const stage = $('player-screen');
  if (!stage) return;
  try {
    if (!document.fullscreenElement && stage.requestFullscreen) await stage.requestFullscreen();
  } catch (_) {}
  try {
    if (screen.orientation?.lock) {
      const next = screen.orientation.type?.startsWith('landscape') ? 'portrait' : 'landscape';
      await screen.orientation.lock(next);
      return;
    }
  } catch (_) {}
  const rotated = stage.classList.toggle('landscape-rotated');
  $('btn-rotate')?.classList.toggle('active', rotated);
});
$('btn-lobby-request')?.addEventListener('click', () => $('btn-raise-hand')?.click());
document.querySelectorAll('[data-quick-chat]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const txt = btn.dataset.quickChat;
    if (txt && ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'chat', text: txt }));
  });
});
const sendViewerChat = () => {
  const inp = $('viewer-chat-input');
  const txt = inp?.value.trim();
  if (!txt || !ws || ws.readyState !== 1) return;
  ws.send(JSON.stringify({ type: 'chat', text: txt }));
  inp.value = '';
};
$('btn-viewer-chat-send')?.addEventListener('click', sendViewerChat);
$('viewer-chat-input')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendViewerChat(); });

$('btn-unmute').onclick = () => {
  const v = $('stream-video');
  v.muted = !v.muted;
  $('btn-unmute').textContent = v.muted ? 'Unmute' : 'Mute';
};

const volTrack = $('viewer-vol-track');
const volFill = $('viewer-vol-fill');
const volLabel = $('viewer-vol-label');
if (volTrack && volFill) {
  let volPtr = null;
  const setViewerVol = (pct) => {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    const v = $('stream-video');
    if (v) {
      v.volume = clamped / 100;
      if (clamped > 0 && v.muted) {
        v.muted = false;
        $('btn-unmute').textContent = 'Mute';
      } else if (clamped === 0 && !v.muted) {
        v.muted = true;
        $('btn-unmute').textContent = 'Unmute';
      }
    }
    volFill.style.width = `${clamped}%`;
    if (volLabel) volLabel.textContent = `${clamped}%`;
    volTrack.setAttribute('aria-valuenow', String(clamped));
  };
  const updateFromClientX = (clientX) => {
    const r = volTrack.getBoundingClientRect();
    if (r.width <= 0) return;
    setViewerVol(((clientX - r.left) / r.width) * 100);
  };
  volTrack.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    volPtr = e.pointerId;
    try { volTrack.setPointerCapture?.(e.pointerId); } catch (_) {}
    updateFromClientX(e.clientX);
  });
  volTrack.addEventListener('pointermove', (e) => {
    if (volPtr === e.pointerId) updateFromClientX(e.clientX);
  });
  const endVol = (e) => { if (volPtr === e.pointerId) volPtr = null; };
  volTrack.addEventListener('pointerup', endVol);
  volTrack.addEventListener('pointercancel', endVol);
  volTrack.addEventListener('lostpointercapture', endVol);
  volTrack.addEventListener('keydown', (e) => {
    const cur = Number(volTrack.getAttribute('aria-valuenow') || 100);
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); setViewerVol(cur + 10); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); setViewerVol(cur - 10); }
  });
}

$('btn-fullscreen').onclick = () => {
  if (!document.fullscreenElement) $('player-screen').requestFullscreen?.();
  else document.exitFullscreen?.();
};

if ($('btn-raise-hand')) {
  $('btn-raise-hand').onclick = () => {
    if (!ws || ws.readyState !== 1 || canControl) return;
    ws.send(JSON.stringify({ type: 'raise_hand' }));
    $('btn-raise-hand').textContent = 'Requested...';
    setTimeout(() => {
      if ($('btn-raise-hand')) $('btn-raise-hand').textContent = 'Request Turn';
    }, 3000);
  };
}

if ($('btn-haptics')) {
  $('btn-haptics').onclick = () => {
    hapticsEnabled = !hapticsEnabled;
    $('btn-haptics').classList.toggle('active', hapticsEnabled);
    $('btn-haptics').textContent = hapticsEnabled ? 'Haptics: On' : 'Haptics: Off';
  };
}

if ($('btn-snapshot')) {
  $('btn-snapshot').onclick = () => {
    const v = $('stream-video');
    if (v && v.videoWidth > 0 && !v.classList.contains('hidden')) {
      const c = document.createElement('canvas');
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
      const a = document.createElement('a');
      a.href = c.toDataURL('image/jpeg', 0.92);
      a.download = `beamstream-${Date.now()}.jpg`;
      a.click();
    } else if (sessionToken) {
      location.href = `/api/stream/snapshot?token=${encodeURIComponent(sessionToken)}`;
    }
  };
}

// Analog Thumbstick drag
const stick = $('touch-stick');
const knob = $('stick-knob');
if (stick && knob) {
  let activePtr = null;
  const updateStick = (clientX, clientY) => {
    const r = stick.getBoundingClientRect();
    const maxR = Math.max(1, r.width / 2 - 18);
    const dx = clientX - (r.left + r.width / 2);
    const dy = clientY - (r.top + r.height / 2);
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(maxR, dist);
    const ang = Math.atan2(dy, dx);
    const nx = dist > 0 ? Math.cos(ang) * (clamped / maxR) : 0;
    const ny = dist > 0 ? Math.sin(ang) * (clamped / maxR) : 0;
    knob.style.transform = `translate(${nx * maxR}px, ${ny * maxR}px)`;
    padAxes = [Number(nx.toFixed(3)), Number(ny.toFixed(3)), 0, 0];
    sendInput({ t: 'pad', axes: padAxes, buttons: padButtons });
  };
  stick.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    activePtr = e.pointerId;
    try { stick.setPointerCapture?.(e.pointerId); } catch (_) {}
    updateStick(e.clientX, e.clientY);
  });
  stick.addEventListener('pointermove', (e) => {
    if (activePtr === e.pointerId) updateStick(e.clientX, e.clientY);
  });
  const resetStick = (e) => {
    if (activePtr !== e.pointerId) return;
    activePtr = null;
    knob.style.transform = '';
    padAxes = [0, 0, 0, 0];
    sendInput({ t: 'pad', axes: padAxes, buttons: padButtons });
  };
  stick.addEventListener('pointerup', resetStick);
  stick.addEventListener('pointercancel', resetStick);
  stick.addEventListener('lostpointercapture', resetStick);
}

function bindHoldControl(el, onState) {
  let activePtr = null;
  const release = (e) => {
    if (activePtr === null || (e && e.pointerId !== undefined && activePtr !== e.pointerId)) return;
    activePtr = null;
    el.classList.remove('pressed');
    onState(false);
  };
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    activePtr = e.pointerId;
    try { el.setPointerCapture?.(e.pointerId); } catch (_) {}
    el.classList.add('pressed');
    onState(true);
  });
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('lostpointercapture', release);
}

// Gamepad, Arcade, and Racing pedal buttons
document.querySelectorAll('[data-btn]').forEach((btn) => {
  const idx = Number(btn.dataset.btn);
  bindHoldControl(btn, (down) => {
    padButtons[idx] = down ? 1 : 0;
    sendInput({ t: 'pad', axes: padAxes, buttons: padButtons });
  });
});

// Racing Steer buttons
document.querySelectorAll('[data-steer]').forEach((btn) => {
  const dir = Number(btn.dataset.steer);
  bindHoldControl(btn, (down) => {
    padAxes = [down ? dir : 0, 0, 0, 0];
    sendInput({ t: 'pad', axes: padAxes, buttons: padButtons });
  });
});

// Touchpad + WASD + Mouse buttons
const tp = $('touchpad-surface');
if (tp) {
  let activePtr = null;
  let prev = null;
  tp.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    activePtr = e.pointerId;
    prev = { x: e.clientX, y: e.clientY };
    try { tp.setPointerCapture?.(e.pointerId); } catch (_) {}
  });
  tp.addEventListener('pointermove', (e) => {
    if (activePtr !== e.pointerId || !prev) return;
    const dx = Math.max(-1, Math.min(1, (e.clientX - prev.x) / 160));
    const dy = Math.max(-1, Math.min(1, (e.clientY - prev.y) / 160));
    prev = { x: e.clientX, y: e.clientY };
    sendInput({ t: 'mm', dx: Number(dx.toFixed(3)), dy: Number(dy.toFixed(3)) });
  });
  const resetTp = (e) => {
    if (activePtr !== e.pointerId) return;
    activePtr = null;
    prev = null;
  };
  tp.addEventListener('pointerup', resetTp);
  tp.addEventListener('pointercancel', resetTp);
  tp.addEventListener('lostpointercapture', resetTp);
}

document.querySelectorAll('[data-key]').forEach((btn) => {
  const code = btn.dataset.key;
  bindHoldControl(btn, (down) => sendInput({ t: 'key', code, down }));
});

document.querySelectorAll('[data-mouse]').forEach((btn) => {
  const b = Number(btn.dataset.mouse);
  bindHoldControl(btn, (down) => sendInput({ t: 'mc', b, down }));
});

document.querySelectorAll('[data-buzzer]').forEach((btn) => {
  const b = Number(btn.dataset.buzzer);
  bindHoldControl(btn, (down) => sendInput({ t: 'buzzer', b, down }));
});

$('btn-theater')?.addEventListener('click', () => {
  const on = document.body.classList.toggle('theater');
  $('btn-theater').classList.toggle('active', on);
});

$('btn-pip')?.addEventListener('click', async () => {
  const vid = $('stream-video');
  if (!vid) return;
  try {
    if (document.pictureInPictureElement) await document.exitPictureInPicture();
    else if (vid.requestPictureInPicture) await vid.requestPictureInPicture();
  } catch (_) {}
});

// Auto-hide top HUD after 3.5s of inactivity while watching (tap stage to reveal)
let hudIdleTimer = null;
function bumpHudVisibility() {
  const hud = document.querySelector('.hud-top');
  if (!hud) return;
  hud.classList.remove('hud-autohide');
  if (hudIdleTimer) clearTimeout(hudIdleTimer);
  hudIdleTimer = setTimeout(() => {
    const sidebarOpen = !$('viewer-sidebar')?.classList.contains('hidden');
    const chatOpen = !$('chat-drawer')?.classList.contains('hidden');
    const lobbyOpen = !$('lobby-overlay')?.classList.contains('hidden');
    if (streamActive && !sidebarOpen && !chatOpen && !lobbyOpen) {
      hud.classList.add('hud-autohide');
    }
  }, 3500);
}
$('player-screen')?.addEventListener('pointerdown', bumpHudVisibility);
document.querySelector('.hud-top')?.addEventListener('pointerdown', bumpHudVisibility);

// Live-edge drift catch-up (> 80ms) + Sync Live button + 2-finger pinch zoom
function snapToLiveEdge() {
  const vid = $('stream-video');
  if (vid && vid.srcObject && vid.buffered && vid.buffered.length > 0) {
    const end = vid.buffered.end(vid.buffered.length - 1);
    if (end - vid.currentTime > 0.08) {
      try { vid.currentTime = Math.max(0, end - 0.015); } catch (_) {}
    }
  }
}
setInterval(() => {
  if (streamActive) snapToLiveEdge();
}, 500);
$('btn-sync-live')?.addEventListener('click', () => {
  snapToLiveEdge();
  if (streamActive && ws && ws.readyState === 1 && (!pc || pc.connectionState !== 'connected')) {
    ws.send(JSON.stringify({ type: 'request_offer' }));
  }
});

let pinchDist0 = 0;
let pinchScale = 1;
const stageEl = $('player-screen');
if (stageEl) {
  stageEl.addEventListener('touchstart', (e) => {
    if (e.touches && e.touches.length === 2) {
      pinchDist0 = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    }
  }, { passive: true });
  stageEl.addEventListener('touchmove', (e) => {
    if (e.touches && e.touches.length === 2 && pinchDist0 > 10) {
      const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      pinchScale = Math.max(1, Math.min(3, pinchScale * (d / pinchDist0)));
      pinchDist0 = d;
      const tStr = pinchScale > 1.02 ? `scale(${pinchScale.toFixed(2)})` : '';
      if ($('stream-video')) $('stream-video').style.transform = tStr;
      if ($('fallback-img')) $('fallback-img').style.transform = tStr;
    }
  }, { passive: true });
  stageEl.addEventListener('dblclick', () => {
    pinchScale = 1;
    if ($('stream-video')) $('stream-video').style.transform = '';
    if ($('fallback-img')) $('fallback-img').style.transform = '';
  });
}

// PC & Tablet keyboard shortcuts on /stream
window.addEventListener('keydown', (e) => {
  const tag = (e.target?.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea') return;
  const k = String(e.key || '').toLowerCase();
  if (k === 'f') $('btn-fullscreen')?.click();
  else if (k === 'm') $('btn-unmute')?.click();
  else if (k === 't') $('btn-theater')?.click();
});
