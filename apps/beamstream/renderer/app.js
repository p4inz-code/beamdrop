// BeamStream Renderer — Copyright (C) 2026 Atharva Patil (p4inz-code)

const $ = (id) => document.getElementById(id);

let appState = null;
let selectedSourceId = '';
let selectedQuality = 'native';
let isStreaming = false;
let localStream = null;
let hostWs = null;
let hideIpMode = false;
let fallbackFrameTimer = null;
let cachedSources = [];
let targetBitrateMbps = 0;

function getQualityProfile(quality) {
  switch (quality) {
    case '480p30': return { maxW: 854, maxH: 480, maxFps: 30 };
    case '720p60': return { maxW: 1280, maxH: 720, maxFps: 60 };
    case '1080p60': return { maxW: 1920, maxH: 1080, maxFps: 60 };
    case '1440p120': return { maxW: 2560, maxH: 1440, maxFps: 120 };
    case '4k60': return { maxW: 3840, maxH: 2160, maxFps: 60 };
    case '4k120': return { maxW: 3840, maxH: 2160, maxFps: 120 };
    case 'native':
    case 'auto':
    default: return { maxW: 7680, maxH: 4320, maxFps: 240 };
  }
}
let lowLatencyMode = true;
let streamStartMs = 0;
let replayBuf = null;
let replayRecorder = null;
let outputCanvas = null;
let outputCtx = null;
let mixerRef = null;
let compositorRef = null;
const peerConnections = new Map();

let cropMode = false;
let watermarkSelected = false;
let activeSnapX = null;
let activeSnapY = null;

function syncOutputCanvasSize() {
  const prof = getQualityProfile(selectedQuality);
  const w = prof.maxW >= 3840 ? 1920 : Math.min(1920, Math.max(1280, prof.maxW));
  const h = Math.round((w * 9) / 16);
  const c = ensureOutputCanvas();
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  return { w, h };
}

// Global smart dropdown positioning so menus never overlap .nav-bar or #qr-chip
document.addEventListener('click', (e) => {
  const trig = e.target?.closest?.('.custom-select-trigger');
  if (!trig) return;
  const wrap = trig.closest('.custom-select');
  if (!wrap) return;
  const r = trig.getBoundingClientRect();
  wrap.classList.toggle('drop-down', r.top < 260);
  wrap.classList.toggle('drop-right', r.right > window.innerWidth - 190);
}, true);

function ensureOutputCanvas() {
  if (!outputCanvas) {
    outputCanvas = document.createElement('canvas');
    outputCanvas.width = 1280;
    outputCanvas.height = 720;
    outputCtx = outputCanvas.getContext('2d', { alpha: false, desynchronized: true });
  }
  return outputCanvas;
}

function canUseZeroCopyDirect() {
  if (!localStream || !localStream.getVideoTracks().length) return false;
  if (!compositorRef) return true;
  if (compositorRef.watermark?.enabled) return false;
  const sc = compositorRef.getActiveScene?.();
  if (!sc || !Array.isArray(sc.sources)) return true;
  const visible = sc.sources.filter((s) => s.visible);
  if (visible.length !== 1) return false;
  const s = visible[0];
  if (s.type !== 'capture') return false;
  const f = s.filters || {};
  const hasFilters = f.hdrToneMap || (f.lut && f.lut !== 'none') || (f.mask && f.mask !== 'none') ||
    f.chromaKey?.enabled || f.cropTop > 0 || f.cropRight > 0 || f.cropBottom > 0 || f.cropLeft > 0 ||
    Math.abs((f.opacity ?? 1) - 1) > 0.01 || Math.abs((f.exposure ?? 1) - 1) > 0.01;
  return !hasFilters && s.x === 0 && s.y === 0 && s.w === compositorRef.width && s.h === compositorRef.height;
}

function getBroadcastStream(maxFps = 60) {
  const out = new MediaStream();
  if (canUseZeroCopyDirect()) {
    const rawV = localStream?.getVideoTracks?.()[0];
    if (rawV) out.addTrack(rawV);
  } else {
    const c = ensureOutputCanvas();
    const cStream = typeof c.captureStream === 'function' ? c.captureStream(Math.min(120, Math.max(30, Number(maxFps) || 60))) : null;
    const vTrack = cStream?.getVideoTracks?.()[0] || localStream?.getVideoTracks?.()[0];
    if (vTrack) out.addTrack(vTrack);
  }
  const aTrack = mixerRef?.getMixedAudioTrack?.() || localStream?.getAudioTracks?.()[0];
  if (aTrack) out.addTrack(aTrack);
  return out;
}

function startBackgroundReplayBuffer() {
  const canvas = $('program-canvas');
  if (!canvas || !replayBuf || typeof MediaRecorder === 'undefined') return;
  if (replayRecorder && replayRecorder.state === 'recording') return;
  try {
    const stream = canvas.captureStream(30);
    replayRecorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
    replayRecorder.ondataavailable = async (ev) => {
      if (ev.data && ev.data.size > 0) {
        replayBuf.push(await ev.data.arrayBuffer());
      }
    };
    replayRecorder.start(1000);
  } catch {
    replayRecorder = null;
  }
}

function appendHostChat(entry) {
  const box = $('host-chat-log');
  if (!box || !entry) return;
  if (box.querySelector('.view-sub')) box.innerHTML = '';
  const row = document.createElement('div');
  row.style.marginBottom = '4px';
  const who = document.createElement('strong');
  who.textContent = `[${entry.sender}] `;
  const msg = document.createElement('span');
  msg.textContent = entry.text;
  row.append(who, msg);
  box.appendChild(row);
  box.scrollTop = box.scrollHeight;
}

function showToast(msg) {
  const host = $('toast-host');
  if (!host) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  host.appendChild(el);
  setTimeout(() => el.remove(), 2200);
}

window.addEventListener('error', (e) => {
  window.beamstream?.logError?.(e.message || 'Renderer error');
});
window.addEventListener('unhandledrejection', (e) => {
  window.beamstream?.logError?.(String(e.reason?.message || e.reason || 'Unhandled rejection'));
});

function connectHostWs() {
  if (!appState) return;
  const wsUrl = `ws://127.0.0.1:${appState.port}/ws/stream?role=host&token=${encodeURIComponent(appState.hostSecret)}`;
  hostWs = new WebSocket(wsUrl);
  hostWs.onmessage = async (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'viewer_join' || msg.type === 'request_offer') {
      await handleViewerJoin(msg.viewerId);
      if (msg.type === 'viewer_join') refreshViewers();
    } else if (msg.type === 'viewer_leave') {
      const pc = peerConnections.get(msg.viewerId);
      if (pc) { pc.close(); peerConnections.delete(msg.viewerId); }
      refreshViewers();
    } else if (msg.type === 'answer') {
      const pc = peerConnections.get(msg.viewerId);
      if (pc) await pc.setRemoteDescription(msg.sdp);
    } else if (msg.type === 'ice') {
      const pc = peerConnections.get(msg.viewerId);
      if (pc && msg.candidate) await pc.addIceCandidate(msg.candidate);
    } else if (msg.type === 'chat') {
      appendHostChat(msg.entry);
    }
  };
}

async function handleViewerJoin(viewerId) {
  if (!isStreaming || !localStream || !viewerId) return;
  const oldPc = peerConnections.get(viewerId);
  if (oldPc) { try { oldPc.close(); } catch (_) {} peerConnections.delete(viewerId); }
  const pc = new RTCPeerConnection({ iceServers: [] });
  peerConnections.set(viewerId, pc);
  const prof = getQualityProfile(selectedQuality);
  const sendStream = getBroadcastStream(prof.maxFps);
  const activeMode = document.querySelector('#stream-mode-bar .seg-btn.active')?.dataset.smode || 'game';
  const detailPriority = activeMode === 'cast' || activeMode === 'movie';
  sendStream.getTracks().forEach((track) => {
    if (track.kind === 'video') track.contentHint = detailPriority ? 'detail' : (lowLatencyMode ? 'motion' : 'detail');
    const sender = pc.addTrack(track, sendStream);
    if (track.kind === 'video') {
      const p = sender.getParameters();
      p.degradationPreference = detailPriority ? 'maintain-resolution' : 'maintain-framerate';
      const enc = {
        maxFramerate: prof.maxFps,
        maxBitrate: (targetBitrateMbps > 0 ? targetBitrateMbps : 60) * 1000000,
        networkPriority: 'high',
        priority: 'high'
      };
      p.encodings = [enc];
      sender.setParameters(p).catch(() => {});
    }
  });
  try {
    const vCaps = RTCRtpSender.getCapabilities?.('video');
    const vTrans = pc.getTransceivers?.().find((t) => t.sender?.track?.kind === 'video');
    if (vCaps?.codecs && vTrans?.setCodecPreferences) {
      const h264 = vCaps.codecs.filter((c) => /H264/i.test(c.mimeType));
      const vp8 = vCaps.codecs.filter((c) => /VP8/i.test(c.mimeType));
      const rest = vCaps.codecs.filter((c) => !/H264|VP8/i.test(c.mimeType));
      if (h264.length || vp8.length) vTrans.setCodecPreferences([...h264, ...vp8, ...rest]);
    }
  } catch (_) {}
  pc.onicecandidate = (e) => {
    if (e.candidate && hostWs && hostWs.readyState === 1) {
      hostWs.send(JSON.stringify({ type: 'ice', viewerId, candidate: e.candidate }));
    }
  };
  const offer = await pc.createOffer();
  const maxKbps = (targetBitrateMbps > 0 ? targetBitrateMbps : 60) * 1000;
  const boostedSdp = String(offer.sdp || '').replace(
    /(m=video[^\r\n]*\r\nc=IN[^\r\n]*\r\n)/,
    `$1b=AS:${maxKbps}\r\n`
  );
  const finalOffer = { type: offer.type, sdp: boostedSdp };
  await pc.setLocalDescription(finalOffer);
  if (hostWs && hostWs.readyState === 1) {
    hostWs.send(JSON.stringify({ type: 'offer', viewerId, sdp: finalOffer }));
  }
}

let prevPacketsLost = 0;
setInterval(async () => {
  if (!isStreaming || peerConnections.size === 0) return;
  for (const pc of peerConnections.values()) {
    try {
      const stats = await pc.getStats();
      let rtt = 0;
      let lost = 0;
      stats.forEach((rep) => {
        if (rep.type === 'remote-inbound-rtp') {
          if (rep.roundTripTime) rtt = rep.roundTripTime;
          if (rep.packetsLost) lost += rep.packetsLost;
        }
      });
      const lostDelta = Math.max(0, lost - prevPacketsLost);
      prevPacketsLost = lost;
      const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
      if (sender) {
        const params = sender.getParameters();
        if (params.encodings && params.encodings[0]) {
          const baseBps = (targetBitrateMbps > 0 ? targetBitrateMbps : 60) * 1000000;
          let targetBitrate = baseBps;
          if (lostDelta > 8 || rtt > 0.10) targetBitrate = Math.min(baseBps, 20000000);
          else if (lostDelta > 2 || rtt > 0.05) targetBitrate = Math.min(baseBps, 35000000);
          if (params.encodings[0].maxBitrate !== targetBitrate) {
            params.encodings[0].maxBitrate = targetBitrate;
            await sender.setParameters(params).catch(() => {});
          }
        }
      }
      if ($('stream-telemetry')) {
        const rateLabel = targetBitrateMbps === 0 ? 'Uncapped LAN' : `${targetBitrateMbps} Mbps`;
        $('stream-telemetry').textContent = `Live · ${Math.round(rtt * 1000)}ms RTT · ${rateLabel}`;
      }
    } catch (_) {}
  }
}, 500);

async function refreshSources() {
  const sources = await window.beamstream.getSources();
  cachedSources = sources;
  const grid = $('sources-grid');
  grid.innerHTML = '';
  const activeFilter = document.querySelector('#source-filter .seg-btn.active')?.dataset.kind || 'all';
  sources
    .filter((s) => {
      if (activeFilter === 'all') return true;
      if (activeFilter === 'emulator') return Boolean(s.isEmulator);
      return s.kind === activeFilter;
    })
    .forEach((s) => {
      const el = document.createElement('div');
      el.className = `source-item${s.id === selectedSourceId ? ' selected' : ''}`;
      el.innerHTML = `<img src="${s.thumbnail}" alt="" /><div class="source-name"></div>`;
      el.querySelector('.source-name').textContent = s.isEmulator ? `[Emulator] ${s.name}` : s.name;
      el.onclick = () => {
        selectedSourceId = s.id;
        document.querySelectorAll('.source-item').forEach((n) => n.classList.remove('selected'));
        el.classList.add('selected');
        if (!isStreaming) {
          previewCaptureSource(s.id);
        } else {
          switchLiveCaptureSource(s.id);
        }
        const activeMode = document.querySelector('#stream-mode-bar .seg-btn.active')?.dataset.smode || 'game';
        if (activeMode === 'game' && s.isEmulator) {
          const suggested = /\b(mame|flycast|arcade)\b/i.test(s.name || '') ? 'arcade' : 'gamepad';
          postHost('/api/host/state', { controllerLayout: suggested }).catch(() => {});
        }
        $('bs-capture-modal')?.classList.add('hidden');
        showToast(`Selected: ${s.name}`);
      };
      grid.appendChild(el);
    });
  if (!selectedSourceId && sources[0]) {
    selectedSourceId = sources[0].id;
    grid.firstElementChild?.classList.add('selected');
    if (!isStreaming) previewCaptureSource(selectedSourceId);
  }
}

async function switchLiveCaptureSource(sourceId) {
  if (!sourceId || !isStreaming) return;
  try {
    const { maxW, maxH, maxFps } = getQualityProfile(selectedQuality);
    const nextStream = await captureStreamWithFallback(sourceId, maxW, maxH, $('chk-audio')?.checked, maxFps);
    const oldStream = localStream;
    localStream = nextStream;
    const newVideoTrack = nextStream.getVideoTracks()[0];
    if (newVideoTrack) {
      newVideoTrack.onended = () => {
        if (isStreaming) {
          showToast('Captured window closed');
          toggleStream();
        }
      };
      if (canUseZeroCopyDirect()) {
        for (const pc of peerConnections.values()) {
          const sender = pc.getSenders().find((sd) => sd.track && sd.track.kind === 'video');
          if (sender) sender.replaceTrack(newVideoTrack).catch(() => {});
        }
      }
    }
    if (oldStream) oldStream.getTracks().forEach((t) => t.stop());
  } catch (err) {
    window.beamstream?.logError?.(`switchLiveCaptureSource: ${err?.message || err}`);
    showToast('Could not switch capture source');
  }
}

async function previewCaptureSource(sourceId) {
  if (!sourceId || isStreaming) return;
  try {
    const { maxW, maxH, maxFps } = getQualityProfile(selectedQuality);
    if (localStream) localStream.getTracks().forEach((t) => t.stop());
    localStream = await captureStreamWithFallback(sourceId, maxW, maxH, false, maxFps);
  } catch {
    // Non-fatal if source preview permission isn't granted yet
  }
}

async function postHost(path, body) {
  return fetch(`http://127.0.0.1:${appState.port}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-beamstream-host': appState.hostSecret
    },
    body: JSON.stringify(body || {})
  }).then((r) => r.json());
}

async function refreshViewers() {
  if (!appState) return;
  const res = await fetch(`http://127.0.0.1:${appState.port}/api/viewers`, {
    headers: { 'x-beamstream-host': appState.hostSecret }
  }).then((r) => r.json());
  const list = res.viewers || [];
  $('viewer-count-badge').textContent = `${list.length}/${appState.maxSpectators}`;
  const container = $('viewers-list');
  if (!list.length) {
    container.innerHTML = '';
    const card = document.createElement('div');
    card.className = 'viewers-empty-card';
    const img = document.createElement('img');
    img.src = appState?.qrDataUrl || '';
    img.alt = 'Stream QR';
    const meta = document.createElement('div');
    meta.style.display = 'flex';
    meta.style.flexDirection = 'column';
    meta.style.gap = '6px';
    const h = document.createElement('strong');
    h.textContent = 'Waiting for phones or browsers to scan';
    const url = document.createElement('code');
    url.className = 'mono';
    url.textContent = appState?.url || '';
    const pin = document.createElement('span');
    pin.className = 'mono';
    pin.textContent = `PIN: ${hideIpMode ? '••••' : (appState?.pin || '----')}`;
    meta.append(h, url, pin);
    card.append(img, meta);
    container.appendChild(card);
    return;
  }
  container.innerHTML = '';
  list.forEach((v) => {
    const row = document.createElement('div');
    row.className = 'viewer-row';
    row.innerHTML = `
      <div><strong></strong> <span class="mono"></span></div>
      <div class="btn-row">
        <button type="button" class="btn btn-sm" data-slot="spectator">Spec</button>
        <button type="button" class="btn btn-sm" data-slot="P1">P1</button>
        <button type="button" class="btn btn-sm" data-slot="P2">P2</button>
        <button type="button" class="btn btn-sm btn-danger" data-kick="1">Kick</button>
      </div>`;
    row.querySelector('strong').textContent = v.label;
    row.querySelector('.mono').textContent = `${v.slot} · ${v.ip}`;
    row.querySelectorAll('[data-slot]').forEach((btn) => {
      if (btn.dataset.slot === v.slot) btn.classList.add('btn-primary');
      btn.onclick = () => postHost(`/api/viewers/${v.id}/role`, {
        slot: btn.dataset.slot,
        canControl: btn.dataset.slot !== 'spectator'
      }).then(refreshViewers);
    });
    row.querySelector('[data-kick]').onclick = () => postHost(`/api/viewers/${v.id}/kick`).then(refreshViewers);
    container.appendChild(row);
  });
}

async function captureStreamWithFallback(sourceId, maxW, maxH, wantAudio, maxFps = 240) {
  const tryGrab = async (id, audioOn) => navigator.mediaDevices.getUserMedia({
    audio: audioOn ? { mandatory: { chromeMediaSource: 'desktop' } } : false,
    video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: id, maxWidth: maxW, maxHeight: maxH, maxFrameRate: maxFps } }
  });
  let stream;
  try {
    stream = await tryGrab(sourceId, wantAudio);
  } catch (err) {
    if (wantAudio) {
      showToast('System audio unavailable: streaming video only');
      stream = await tryGrab(sourceId, false);
    } else {
      throw err;
    }
  }
  const vTrack = stream.getVideoTracks()[0];
  if (sourceId.startsWith('window:') && (!vTrack || vTrack.readyState === 'ended')) {
    const fallbackScreen = cachedSources.find((s) => s.kind === 'screen');
    if (fallbackScreen) {
      stream.getTracks().forEach((t) => t.stop());
      showToast('Window capture unavailable: switched to Display fallback');
      stream = await tryGrab(fallbackScreen.id, false);
    }
  }
  return stream;
}

function startFallbackFramePump(stream) {
  if (fallbackFrameTimer) clearInterval(fallbackFrameTimer);
  const vid = document.createElement('video');
  vid.muted = true;
  vid.playsInline = true;
  vid.srcObject = stream;
  vid.play().catch(() => {});
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
  let inFlight = false;
  fallbackFrameTimer = setInterval(() => {
    if (!isStreaming || !ctx || inFlight) return;
    // Only encode fallback JPEGs when at least one connected viewer does NOT have active WebRTC
    let needsFallback = false;
    for (const pc of peerConnections.values()) {
      if (pc.connectionState !== 'connected') { needsFallback = true; break; }
    }
    if (!needsFallback) return;
    if (outputCanvas && outputCanvas.width > 0 && !canUseZeroCopyDirect()) {
      ctx.drawImage(outputCanvas, 0, 0, canvas.width, canvas.height);
    } else if (vid.readyState >= 2) {
      ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
    } else {
      return;
    }
    inFlight = true;
    canvas.toBlob((blob) => {
      if (!blob || !appState) { inFlight = false; return; }
      fetch(`http://127.0.0.1:${appState.port}/api/host/frame`, {
        method: 'POST',
        headers: { 'x-beamstream-host': appState.hostSecret },
        body: blob
      }).catch(() => {}).finally(() => { inFlight = false; });
    }, 'image/jpeg', 0.80);
  }, 33);
}

async function toggleStream() {
  if (isStreaming) {
    isStreaming = false;
    if (fallbackFrameTimer) { clearInterval(fallbackFrameTimer); fallbackFrameTimer = null; }
    if (localStream) {
      localStream.getTracks().forEach((t) => t.stop());
      localStream = null;
    }
    for (const pc of peerConnections.values()) pc.close();
    peerConnections.clear();
    const durationSec = streamStartMs ? Math.round((Date.now() - streamStartMs) / 1000) : 0;
    streamStartMs = 0;
    await postHost('/api/host/state', { active: false });
    if (hostWs && hostWs.readyState === 1) {
      hostWs.send(JSON.stringify({
        type: 'host_lobby_update',
        active: false,
        durationSec,
        lobbyMessage: $('input-lobby-msg')?.value || '',
        postMessage: $('input-post-msg')?.value || '',
        lowLatency: lowLatencyMode
      }));
    }
    if ($('stream-telemetry')) $('stream-telemetry').textContent = 'Standby · 0ms RTT';
    $('btn-toggle-stream').textContent = 'Start Stream';
    $('btn-toggle-stream').className = 'btn btn-primary';
    if ($('btn-ctl-stream-lbl')) $('btn-ctl-stream-lbl').textContent = 'Start Stream';
    else if ($('btn-ctl-stream')) $('btn-ctl-stream').textContent = 'Start Stream';
    if (replayRecorder && replayRecorder.state !== 'inactive') {
      try { replayRecorder.stop(); } catch {}
    }
    return;
  }
  if (!selectedSourceId) {
    showToast('Select a screen or window first');
    return;
  }
  try {
    const { maxW, maxH, maxFps } = getQualityProfile(selectedQuality);
    localStream = await captureStreamWithFallback(selectedSourceId, maxW, maxH, $('chk-audio').checked, maxFps);
    isStreaming = true;
    streamStartMs = Date.now();
    startFallbackFramePump(localStream);
    const vTrack = localStream.getVideoTracks()[0];
    if (vTrack) {
      vTrack.onended = () => {
        if (isStreaming) {
          showToast('Captured window closed');
          toggleStream();
        }
      };
    }
    await postHost('/api/host/state', {
      active: true,
      quality: selectedQuality,
      audioEnabled: $('chk-audio').checked,
      allowRemoteInput: $('chk-remote-input').checked,
      airgapMode: $('chk-airgap').checked
    });
    if (hostWs && hostWs.readyState === 1) {
      hostWs.send(JSON.stringify({
        type: 'host_lobby_update',
        active: true,
        lobbyMessage: $('input-lobby-msg')?.value || '',
        postMessage: $('input-post-msg')?.value || '',
        lowLatency: lowLatencyMode
      }));
    }
    // Start WebRTC offers for all viewers already waiting in the lobby
    try {
      const vData = await fetchHost('/api/viewers');
      for (const v of (vData?.viewers || [])) {
        handleViewerJoin(v.id);
      }
    } catch (_) {}
    $('btn-toggle-stream').textContent = 'Stop Stream';
    $('btn-toggle-stream').className = 'btn btn-danger';
    if ($('btn-ctl-stream-lbl')) $('btn-ctl-stream-lbl').textContent = 'Stop Stream';
    else if ($('btn-ctl-stream')) $('btn-ctl-stream').textContent = 'Stop Stream';
    showToast('Stream is live');
  } catch (err) {
    isStreaming = false;
    window.beamstream?.logError?.(`toggleStream: ${err?.message || err}`);
    showToast('Could not start capture: check screen permissions');
  }
}

window.addEventListener('DOMContentLoaded', async () => {
  appState = await window.beamstream.getState();
  const usbIface = (appState.interfaces || []).find((i) => i.kind === 'usb');
  $('net-label').textContent = usbIface
    ? `USB Fast Sync · ${appState.recommendedAddress}:${appState.port}`
    : `${appState.recommendedAddress}:${appState.port}`;
  $('qr-img').src = appState.qrDataUrl;
  if ($('qr-modal-img')) $('qr-modal-img').src = appState.qrDataUrl;
  if ($('qr-modal-url')) $('qr-modal-url').textContent = appState.url;
  if ($('qr-modal-pin')) $('qr-modal-pin').textContent = `PIN: ${appState.pin}`;
  $('pin-label').textContent = `PIN: ${appState.pin}`;
  $('sdk-ws-url').textContent = `ws://127.0.0.1:${appState.port}/ws/game-sdk`;
  if ($('vigembus-status')) {
    $('vigembus-status').textContent = appState.vigembusAvailable
      ? 'ViGEmBus Xbox 360 + Mouse/KB Ready'
      : 'Mouse/KB + Game SDK Ready (ViGEmBus optional)';
  }

  const adapterMenu = $('adapter-menu');
  if (adapterMenu && Array.isArray(appState.interfaces)) {
    adapterMenu.innerHTML = '';
    appState.interfaces.forEach((iface) => {
      const opt = document.createElement('button');
      opt.type = 'button';
      opt.className = `custom-select-opt${iface.address === appState.recommendedAddress ? ' active' : ''}`;
      opt.textContent = `${iface.name} (${iface.kind || 'lan'})`;
      opt.onclick = () => {
        const nextUrl = `http://${iface.address}:${appState.port}/stream`;
        appState.url = nextUrl;
        $('adapter-label').textContent = iface.name;
        $('net-label').textContent = `${iface.address}:${appState.port}`;
        adapterMenu.querySelectorAll('.custom-select-opt').forEach((o) => o.classList.remove('active'));
        opt.classList.add('active');
        $('cs-adapter').classList.remove('open');
      };
      adapterMenu.appendChild(opt);
    });
    if (appState.interfaces[0]) $('adapter-label').textContent = appState.interfaces[0].name;
  }
  $('cs-adapter').querySelector('.custom-select-trigger').onclick = () => $('cs-adapter').classList.toggle('open');

  connectHostWs();
  await refreshSources();

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll('.nav-item').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-view').forEach((v) => v.classList.remove('active'));
      btn.classList.add('active');
      $(`tab-${btn.dataset.tab}`).classList.add('active');
    };
  });

  if ($('btn-theme')) {
    $('btn-theme').onclick = () => {
      const root = document.documentElement;
      root.setAttribute('data-theme', root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
    };
  }

  document.querySelectorAll('#stream-mode-bar .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#stream-mode-bar .seg-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const mode = btn.dataset.smode || 'game';
      postHost('/api/host/state', { streamMode: mode }).catch(() => {});
    });
  });

  const testHapticBtn = document.getElementById('btn-test-haptic');
  if (testHapticBtn) {
    testHapticBtn.addEventListener('click', () => {
      postHost('/api/host/haptic', { slot: 'all', ms: 120 }).catch(() => {});
    });
  }

  document.querySelectorAll('#source-filter .seg-btn').forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll('#source-filter .seg-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      refreshSources();
    };
  });

  $('cs-quality').querySelector('.custom-select-trigger').onclick = () => $('cs-quality').classList.toggle('open');
  $('cs-quality').querySelectorAll('.custom-select-opt').forEach((opt) => {
    opt.onclick = () => {
      selectedQuality = opt.dataset.val;
      $('quality-label').textContent = opt.textContent;
      $('cs-quality').querySelectorAll('.custom-select-opt').forEach((o) => o.classList.remove('active'));
      opt.classList.add('active');
      $('cs-quality').classList.remove('open');
    };
  });

  if ($('chk-reduce-motion')) {
    $('chk-reduce-motion').onchange = () => {
      document.documentElement.setAttribute('data-reduce-motion', $('chk-reduce-motion').checked ? 'true' : 'false');
    };
  }
  if ($('cs-layout')) {
    $('cs-layout').querySelector('.custom-select-trigger').onclick = () => $('cs-layout').classList.toggle('open');
    $('cs-layout').querySelectorAll('.custom-select-opt').forEach((opt) => {
      opt.onclick = () => {
        $('layout-label').textContent = opt.textContent;
        $('cs-layout').querySelectorAll('.custom-select-opt').forEach((o) => o.classList.remove('active'));
        opt.classList.add('active');
        $('cs-layout').classList.remove('open');
        postHost('/api/host/state', { controllerLayout: opt.dataset.val });
      };
    });
  }

  $('btn-refresh-sources').onclick = () => refreshSources().then(() => showToast('Sources refreshed'));
  const refreshMeshPeers = async (probe = false) => {
    const res = await fetch(`http://127.0.0.1:${appState.port}/api/mesh/peers?probe=${probe ? '1' : '0'}`, {
      headers: { 'x-beamstream-host': appState.hostSecret }
    }).then((r) => r.json()).catch(() => ({ peers: [] }));
    const list = res.peers || [];
    const box = $('mesh-peers-list');
    if (!box) return;
    if (!list.length) {
      box.innerHTML = '<p class="view-sub">No peers saved or discovered yet.</p>';
      return;
    }
    box.innerHTML = '';
    list.forEach((p) => {
      const row = document.createElement('div');
      row.className = 'viewer-row';
      const left = document.createElement('div');
      const strong = document.createElement('strong');
      strong.textContent = p.label || p.host;
      const meta = document.createElement('span');
      meta.className = 'mono';
      const caps = [p.dropPort ? `Drop:${p.dropPort}` : '', p.streamPort ? `Stream:${p.streamPort}` : ''].filter(Boolean).join(' · ') || (p.online ? 'Online' : 'Saved');
      meta.textContent = ` ${p.host} · ${caps}`;
      left.appendChild(strong);
      left.appendChild(meta);
      row.appendChild(left);
      box.appendChild(row);
    });
  };
  if ($('btn-add-peer')) {
    $('btn-add-peer').onclick = async () => {
      const host = ($('mesh-peer-host')?.value || '').trim();
      if (!host) return;
      await postHost('/api/mesh/peers', { host });
      if ($('mesh-peer-host')) $('mesh-peer-host').value = '';
      refreshMeshPeers(true);
    };
  }
  if ($('btn-probe-peers')) {
    $('btn-probe-peers').onclick = () => refreshMeshPeers(true);
  }
  refreshMeshPeers(false);
  $('btn-toggle-stream').onclick = toggleStream;
  $('btn-copy-url').onclick = () => {
    navigator.clipboard?.writeText(appState.url);
    showToast('Viewer URL copied');
  };
  $('btn-panic').onclick = () => postHost('/api/panic-lock').then(() => {
    if (isStreaming) toggleStream();
    refreshViewers();
    showToast('Panic Lock active: all viewers disconnected');
  });
  if ($('btn-hide-ip')) {
    $('btn-hide-ip').onclick = () => {
      hideIpMode = !hideIpMode;
      $('btn-hide-ip').classList.toggle('active-privacy', hideIpMode);
      $('btn-hide-ip').setAttribute('aria-pressed', hideIpMode ? 'true' : 'false');
      $('qr-img').classList.toggle('qr-blurred', hideIpMode);
      $('net-label').textContent = hideIpMode ? 'IP Hidden' : `${appState.recommendedAddress}:${appState.port}`;
      $('pin-label').textContent = hideIpMode ? 'PIN: ••••' : `PIN: ${appState.pin}`;
      window.beamstream.setCaptureShield?.(hideIpMode);
      showToast(hideIpMode ? 'Hide IP & Capture Shield ON' : 'Hide IP OFF');
    };
  }
  if ($('btn-open-coop')) {
    $('btn-open-coop').onclick = () => window.beamstream.openCoopArena?.();
  }
  if ($('btn-copy-diag')) {
    $('btn-copy-diag').onclick = async () => {
      try {
        const diag = await fetch(`http://127.0.0.1:${appState.port}/api/diagnostics`, {
          headers: { 'x-beamstream-host': appState.hostSecret }
        }).then((r) => r.json());
        await navigator.clipboard?.writeText(JSON.stringify(diag, null, 2));
        showToast('Support diagnostics copied');
      } catch {
        showToast('Could not read diagnostics');
      }
    };
  }
  window.addEventListener('focus', () => {
    if (!isStreaming) refreshSources().catch(() => {});
  });
  document.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.key === 'r' || e.key === 'R') {
      refreshSources().then(() => showToast('Sources refreshed'));
    } else if (e.key === 'p' || e.key === 'P') {
      $('btn-panic').click();
    } else if (e.code === 'Space') {
      e.preventDefault();
      toggleStream();
    }
  });
  $('btn-launch-game').onclick = () => window.beamstream.openLocalGame($('local-game-url').value);
  // OBS Studio Mode: SceneCompositor, AudioMixer, ReplayBuffer & Recorder
  const compositor = window.BeamSceneCompositor ? new window.BeamSceneCompositor({ width: 1280, height: 720 }) : null;
  compositorRef = compositor;
  let showSafeZone916 = false;
const sourceMediaMap = {};
const webcamVideoEl = document.createElement('video');
webcamVideoEl.muted = true;
webcamVideoEl.playsInline = true;
const audioMixer = window.BeamAudioMixer ? new window.BeamAudioMixer() : null;
  mixerRef = audioMixer;
  replayBuf = window.BeamReplayBuffer ? new window.BeamReplayBuffer({ maxChunks: 60 }) : null;
  let studioVisible = true;
  let dualMode = false;
  let stagedSceneId = compositor?.scenes?.[1]?.id || compositor?.activeSceneId || '';
  let selectedSourceIdObs = '';
  let transType = 'fade';
  let transMs = 250;
  let recStartedAt = 0;
  let mediaRecorder = null;
  let isRecording = false;
  let lastReplayPath = '';
  const captureVideoEl = document.createElement('video');
  captureVideoEl.muted = true;
  captureVideoEl.playsInline = true;

  function fmtTimer(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const hh = String(Math.floor(s / 3600)).padStart(2, '0');
    const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }

  function toggleDualMode() {
    dualMode = !dualMode;
    $('obs-preview-wrap')?.classList.toggle('hidden', !dualMode);
    $('obs-tbar-col')?.classList.toggle('hidden', !dualMode);
    $('obs-top-row')?.classList.toggle('dual', dualMode);
    if ($('btn-ctl-dual')) $('btn-ctl-dual').classList.toggle('pri', dualMode);
  }

  function renderObsLists() {
    if (!compositor) return;
    const scList = $('obs-scenes-list');
    const srcList = $('obs-sources-list');
    if (scList) {
      scList.innerHTML = '';
      compositor.scenes.forEach((sc) => {
        const row = document.createElement('div');
        const isCurrent = dualMode ? sc.id === stagedSceneId : sc.id === compositor.activeSceneId;
        row.className = `obs-item${isCurrent ? ' active' : ''}`;
        const name = document.createElement('span');
        name.textContent = sc.name;
        row.appendChild(name);
        row.onclick = () => {
          if (dualMode) {
            stagedSceneId = sc.id;
          } else {
            compositor.switchScene(sc.id, { transition: transType, durationMs: transMs });
          }
          renderObsLists();
        };
        scList.appendChild(row);
      });
    }
    if (srcList) {
      srcList.innerHTML = '';
      const active = dualMode
        ? (compositor.scenes.find((s) => s.id === stagedSceneId) || compositor.getActiveScene())
        : compositor.getActiveScene();
      (active?.sources || []).forEach((src) => {
        if (!selectedSourceIdObs && active.sources.length) selectedSourceIdObs = active.sources[0].id;
        const row = document.createElement('div');
        row.className = `obs-item${src.id === selectedSourceIdObs ? ' active' : ''}`;
        row.onclick = () => { selectedSourceIdObs = src.id; renderObsLists(); };
        const name = document.createElement('span');
        name.textContent = src.label || src.name;
        name.style.overflow = 'hidden';
        name.style.textOverflow = 'ellipsis';
        name.style.whiteSpace = 'nowrap';
        const acts = document.createElement('div');
        acts.className = 'obs-src-acts';

        const lockBtn = document.createElement('button');
        lockBtn.type = 'button';
        lockBtn.className = `obs-tool-btn${src.locked ? ' pri' : ''}`;
        lockBtn.setAttribute('aria-label', src.locked ? 'Unlock Source' : 'Lock Source');
        lockBtn.setAttribute('data-tip', src.locked ? 'Unlock Layer' : 'Lock Layer');
        lockBtn.innerHTML = src.locked
          ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>'
          : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>';
        lockBtn.onclick = (e) => {
          e.stopPropagation();
          compositor.toggleSourceLock(active.id, src.id);
          renderObsLists();
        };

        const vis = document.createElement('button');
        vis.type = 'button';
        vis.className = `obs-tool-btn${src.visible ? ' pri' : ''}`;
        vis.setAttribute('aria-label', src.visible ? 'Hide Source' : 'Show Source');
        vis.setAttribute('data-tip', src.visible ? 'Hide Layer' : 'Show Layer');
        vis.innerHTML = src.visible
          ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>'
          : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/></svg>';
        vis.onclick = (e) => {
          e.stopPropagation();
          compositor.toggleSourceVisible(active.id, src.id);
          renderObsLists();
        };
        const editBtn = (src.type === 'text' || src.type === 'overlay') ? document.createElement('button') : null;
        if (editBtn) {
          editBtn.type = 'button';
          editBtn.className = 'obs-tool-btn';
          editBtn.setAttribute('aria-label', 'Edit Source');
          editBtn.setAttribute('data-tip', 'Edit Text / Widget');
          editBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
          editBtn.onclick = (e) => {
            e.stopPropagation();
            selectedSourceIdObs = src.id;
            renderObsLists();
            if (src.type === 'text') {
              $('insp-text-input')?.focus();
              $('insp-text-input')?.select();
            }
          };
          acts.append(editBtn);
        }
        acts.append(lockBtn, vis);
        row.append(name, acts);
        srcList.appendChild(row);
      });
    }
    window.__syncBeamInspector?.();
  }

  if (compositor && $('program-canvas')) {
    renderObsLists();
    const ctx = $('program-canvas').getContext('2d', { alpha: false, desynchronized: true });
    const prevCtx = $('preview-canvas')?.getContext('2d', { alpha: false, desynchronized: true });
    let frameCount = 0;
    let lastFpsAt = performance.now();
    let lastMeterAt = 0;
    let cachedFpsStr = '60.0';
    let cachedRttNum = 0;
    const tickCanvas = () => {
      const t0 = performance.now();
      if (localStream && captureVideoEl.srcObject !== localStream) {
        captureVideoEl.srcObject = localStream;
        captureVideoEl.play().catch(() => {});
        audioMixer?.attachStream('desktop', localStream);
      }
      sourceMediaMap.capture = captureVideoEl;
      sourceMediaMap.webcam = webcamVideoEl;
      sourceMediaMap.overlayMeta = {
        viewers: peerConnections.size,
        fps: cachedFpsStr,
        rtt: cachedRttNum,
        bitrate: targetBitrateMbps === 0 ? 'Uncapped LAN' : `${targetBitrateMbps} Mbps`
      };
      const isHidden = document.hidden;
      const directMode = canUseZeroCopyDirect();
      const cleanCanvas = ensureOutputCanvas();
      if (cleanCanvas && outputCtx && (!isHidden || !directMode)) {
        compositor.renderFrame(outputCtx, sourceMediaMap, Date.now());
        if (!isHidden) {
          ctx.drawImage(cleanCanvas, 0, 0, ctx.canvas.width, ctx.canvas.height);
        }
      } else if (!isHidden) {
        compositor.renderFrame(ctx, sourceMediaMap, Date.now());
      }
      if (!isHidden && compositor.renderEditorGuides && (showSafeZone916 || watermarkSelected || activeSnapX !== null || activeSnapY !== null || (selectedSourceIdObs && selectedSourceIdObs !== 'src-cap-1') || cropMode)) {
        compositor.renderEditorGuides(ctx, selectedSourceIdObs, { showSafeZone916, cropMode, watermarkSelected, snapX: activeSnapX, snapY: activeSnapY });
      }
      if (!isHidden && dualMode && prevCtx) {
        const staged = compositor.scenes.find((s) => s.id === stagedSceneId) || compositor.getActiveScene();
        compositor.renderFrame(prevCtx, sourceMediaMap, Date.now(), staged);
      }
      const encMs = performance.now() - t0;
      frameCount++;
      const now = performance.now();
      if (now - lastFpsAt >= 1000) {
        const fpsStr = (frameCount * 1000 / (now - lastFpsAt)).toFixed(1);
        cachedFpsStr = fpsStr;
        cachedRttNum = Number(String($('stat-rtt')?.textContent || '0').replace(/\D/g, '')) || 0;
        if ($('stat-fps')) $('stat-fps').textContent = fpsStr;
        if ($('stat-enc')) $('stat-enc').textContent = `${encMs.toFixed(1)} ms`;
        if ($('stat-bps')) $('stat-bps').textContent = targetBitrateMbps === 0 ? 'Uncapped LAN' : `${targetBitrateMbps} Mbps`;
        if ($('stat-rep') && replayBuf) $('stat-rep').textContent = `${replayBuf.getStats().seconds}s`;
        if ($('sb-fps')) $('sb-fps').textContent = `${fpsStr} fps · 0% dropped`;
        if ($('sb-kb')) $('sb-kb').textContent = isStreaming ? (targetBitrateMbps === 0 ? 'Uncapped LAN' : `${targetBitrateMbps * 1000} kb/s`) : '0 kb/s';
        if ($('sb-live')) $('sb-live').textContent = `LIVE: ${isStreaming && streamStartMs ? fmtTimer(Date.now() - streamStartMs) : '00:00:00'}`;
        if ($('sb-rec')) $('sb-rec').textContent = `REC: ${isRecording && recStartedAt ? fmtTimer(Date.now() - recStartedAt) : '00:00:00'}`;
        frameCount = 0;
        lastFpsAt = now;
      }
      if (audioMixer && !isHidden && now - lastMeterAt >= 66) {
        lastMeterAt = now;
        const lv = audioMixer.sampleLevels();
        if ($('meter-desktop')) $('meter-desktop').style.width = `${lv.desktop}%`;
        if ($('meter-mic')) $('meter-mic').style.width = `${lv.mic}%`;
        audioMixer.applyDucking?.(lv.mic > 12);
      }
      if (!document.hidden) requestAnimationFrame(tickCanvas);
    };
    requestAnimationFrame(tickCanvas);
    setInterval(() => {
      if (document.hidden && isStreaming) tickCanvas();
    }, 16);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) requestAnimationFrame(tickCanvas);
    });
  }

  if (window.P4UiKit) {
    window.P4UiKit.initFader($('fader-desktop'), { value: 100, onChange: (v) => audioMixer?.setGain('desktop', v) });
    window.P4UiKit.initFader($('fader-mic'), { value: 85, onChange: (v) => audioMixer?.setGain('mic', v) });
    window.P4UiKit.initFader($('fader-trans-ms'), {
      min: 50,
      max: 1500,
      value: 250,
      suffix: 'ms',
      onChange: (v) => {
        transMs = v;
        if ($('trans-ms-lbl')) $('trans-ms-lbl').textContent = `${v} ms`;
      }
    });
  }
  const csTrans = $('cs-transition');
  if (csTrans) {
    csTrans.querySelector('.custom-select-trigger')?.addEventListener('click', (e) => {
      e.stopPropagation();
      csTrans.classList.toggle('open');
    });
    csTrans.querySelectorAll('.custom-select-opt').forEach((opt) => {
      opt.addEventListener('click', () => {
        csTrans.querySelectorAll('.custom-select-opt').forEach((o) => o.classList.remove('active'));
        opt.classList.add('active');
        transType = opt.dataset.val || 'fade';
        if ($('trans-label')) $('trans-label').textContent = opt.textContent;
        csTrans.classList.remove('open');
      });
    });
  }
  $('btn-obs-transition')?.addEventListener('click', () => {
    if (compositor && stagedSceneId) {
      compositor.switchScene(stagedSceneId, { transition: transType, durationMs: transMs });
      renderObsLists();
    }
  });
  $('btn-obs-cut')?.addEventListener('click', () => {
    if (compositor && stagedSceneId) {
      compositor.switchScene(stagedSceneId, { transition: 'cut', durationMs: 0 });
      renderObsLists();
    }
  });
  $('btn-obs-fade')?.addEventListener('click', () => {
    if (compositor && stagedSceneId) {
      compositor.switchScene(stagedSceneId, { transition: 'fade', durationMs: transMs });
      renderObsLists();
    }
  });
  $('btn-ctl-dual')?.addEventListener('click', toggleDualMode);
  $('btn-ctl-stream')?.addEventListener('click', () => $('btn-toggle-stream')?.click());
  $('btn-ctl-record')?.addEventListener('click', () => $('btn-record')?.click());
  $('btn-ctl-settings')?.addEventListener('click', () => document.querySelector('.nav-item[data-tab="settings"]')?.click());
  function getEditableScene() {
    if (!compositor) return null;
    if (dualMode) {
      return compositor.scenes.find((s) => s.id === stagedSceneId) || compositor.getActiveScene();
    }
    return compositor.getActiveScene();
  }

  $('btn-del-scene')?.addEventListener('click', () => {
    if (compositor && compositor.removeScene(compositor.activeSceneId)) renderObsLists();
  });
  $('btn-src-up')?.addEventListener('click', () => {
    const active = getEditableScene();
    if (active && selectedSourceIdObs) { compositor.moveSource(active.id, selectedSourceIdObs, -1); renderObsLists(); }
  });
  $('btn-src-dn')?.addEventListener('click', () => {
    const active = getEditableScene();
    if (active && selectedSourceIdObs) { compositor.moveSource(active.id, selectedSourceIdObs, 1); renderObsLists(); }
  });
  $('btn-del-src')?.addEventListener('click', () => {
    const active = getEditableScene();
    if (active && selectedSourceIdObs && compositor.removeSource(active.id, selectedSourceIdObs)) {
      selectedSourceIdObs = '';
      renderObsLists();
    }
  });

  // OBS Menu Bar dropdowns
  document.querySelectorAll('.obs-menu-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const targetId = `menu-${btn.dataset.menu}`;
      document.querySelectorAll('.obs-menu-drop').forEach((d) => d.classList.toggle('hidden', d.id !== targetId ? true : !d.classList.contains('hidden')));
    });
  });
  document.addEventListener('click', () => document.querySelectorAll('.obs-menu-drop').forEach((d) => d.classList.add('hidden')));
  document.querySelectorAll('.obs-drop-act').forEach((act) => {
    act.addEventListener('click', () => {
      const a = act.dataset.act;
      if (a === 'open-rec-dir' && lastReplayPath) window.beamstream.revealFile?.(lastReplayPath);
      else if (a === 'open-settings') document.querySelector('.nav-item[data-tab="settings"]')?.click();
      else if (a === 'quit') window.beamstream.close();
      else if (a === 'toggle-dual') toggleDualMode();
      else if (a === 'toggle-theme') $('btn-theme')?.click();
      else if (a === 'toggle-stats') {
        const stats = $('obs-stats-card');
        if (stats) {
          const isHidden = stats.classList.toggle('hidden');
          $('obs-top-row')?.classList.toggle('no-stats', isHidden);
        }
      }
      else if (a === 'toggle-dock') $('btn-studio-toggle')?.click();
      else if (a === 'popout-stats') window.beamstream.popoutDock?.('stats');
      else if (a === 'popout-preview') window.beamstream.popoutDock?.('preview');
      else if (a === 'ws-game') applyWorkspacePreset('game');
      else if (a === 'ws-dual') applyWorkspacePreset('dual');
      else if (a === 'ws-movie') applyWorkspacePreset('movie');
      else if (a === 'ws-coop') applyWorkspacePreset('coop');
      else if (a === 'ws-minimal') applyWorkspacePreset('minimal');
      else if (a === 'ws-save') saveCurrentWorkspace();
      else if (a === 'ws-reset') resetWorkspaceDefault();
      else if (a === 'toggle-safe916') $('btn-insp-safe916')?.click();
      else if (a === 'open-multiview') $('btn-open-multiview')?.click();
      else if (a === 'coop-arena') window.beamstream.openCoopArena?.();
      else if (a === 'beam-replay') $('btn-beam-replay')?.click();
    });
  });

  let selectedContainer = 'mkv';
  const csCont = $('cs-container');
  if (csCont) {
    csCont.querySelector('.custom-select-trigger')?.addEventListener('click', (e) => {
      e.stopPropagation();
      csCont.classList.toggle('open');
    });
    csCont.querySelectorAll('.custom-select-opt').forEach((opt) => {
      opt.addEventListener('click', () => {
        csCont.querySelectorAll('.custom-select-opt').forEach((o) => o.classList.remove('active'));
        opt.classList.add('active');
        selectedContainer = opt.dataset.val === 'webm' ? 'webm' : 'mkv';
        if ($('container-label')) $('container-label').textContent = opt.textContent;
        csCont.classList.remove('open');
      });
    });
  }

  function saveCurrentWorkspace() {
    try {
      const dock = $('obs-studio-dock');
      const state = {
        dockH: dock?.style.getPropertyValue('--obs-dock-h') || '196px',
        dualMode: Boolean(dualMode),
        statsHidden: Boolean($('obs-stats-card')?.classList.contains('hidden')),
        simpleMode: Boolean(dock?.classList.contains('simple-mode')),
        safe916: Boolean(showSafeZone916),
        theme: document.documentElement.getAttribute('data-theme') || 'dark'
      };
      localStorage.setItem('beamstream-workspace-v1', JSON.stringify(state));
      showToast('Workspace saved');
    } catch {}
  }

  function resetWorkspaceDefault() {
    try { localStorage.removeItem('beamstream-workspace-v1'); } catch {}
    const dock = $('obs-studio-dock');
    dock?.style.setProperty('--obs-dock-h', '196px');
    dock?.classList.remove('simple-mode');
    $('obs-inspector-bar')?.classList.remove('hidden');
    studioVisible = true;
    $('btn-toggle-stream')?.classList.add('hidden');
    if ($('btn-studio-toggle')) $('btn-studio-toggle').textContent = 'Simple Mode';
    $('obs-stats-card')?.classList.remove('hidden');
    $('obs-top-row')?.classList.remove('no-stats');
    if (dualMode) toggleDualMode();
    showSafeZone916 = false;
    $('btn-insp-safe916')?.classList.remove('active');
    showToast('Workspace reset to default');
  }

  function applyWorkspacePreset(preset) {
    if (preset === 'minimal') {
      $('obs-stats-card')?.classList.add('hidden');
      $('obs-top-row')?.classList.add('no-stats');
      if (studioVisible) $('btn-studio-toggle')?.click();
    } else if (preset === 'dual') {
      if (!studioVisible) $('btn-studio-toggle')?.click();
      if (!dualMode) toggleDualMode();
    } else if (preset === 'movie') {
      $('obs-stats-card')?.classList.remove('hidden');
      $('obs-top-row')?.classList.remove('no-stats');
      document.querySelector('#stream-mode-bar .seg-btn[data-smode="movie"]')?.click();
    } else if (preset === 'coop') {
      $('obs-stats-card')?.classList.remove('hidden');
      $('obs-top-row')?.classList.remove('no-stats');
      document.querySelector('#stream-mode-bar .seg-btn[data-smode="game"]')?.click();
    } else {
      $('obs-stats-card')?.classList.remove('hidden');
      $('obs-top-row')?.classList.remove('no-stats');
    }
    showToast(`Workspace: ${preset}`);
  }

  // OBS-style Settings category sidebar & live search filter
  let activeSettingsCat = 'all';
  function filterSettingsView() {
    const q = String($('settings-search')?.value || '').trim().toLowerCase();
    document.querySelectorAll('.settings-section').forEach((sec) => {
      const catMatch = activeSettingsCat === 'all' || sec.dataset.cat === activeSettingsCat;
      let anyRowMatch = false;
      sec.querySelectorAll('.sdk-row').forEach((row) => {
        const hit = !q || row.textContent.toLowerCase().includes(q);
        row.classList.toggle('hidden', !hit);
        if (hit) anyRowMatch = true;
      });
      sec.classList.toggle('hidden', !catMatch || !anyRowMatch);
    });
  }
  document.querySelectorAll('#obs-settings-nav .obs-settings-cat').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeSettingsCat = btn.dataset.cat || 'all';
      document.querySelectorAll('#obs-settings-nav .obs-settings-cat').forEach((b) => b.classList.toggle('active', b === btn));
      filterSettingsView();
    });
  });
  $('settings-search')?.addEventListener('input', filterSettingsView);

  // Interactive Canvas Drag-to-Move for unlocked overlay/non-fullscreen sources
  function getCanvasCoords(e, canvas, comp) {
    const rect = canvas.getBoundingClientRect();
    const scale = Math.min(rect.width / Math.max(1, comp.width), rect.height / Math.max(1, comp.height));
    const drawW = comp.width * scale;
    const drawH = comp.height * scale;
    const offX = (rect.width - drawW) / 2;
    const offY = (rect.height - drawH) / 2;
    return {
      cx: (e.clientX - rect.left - offX) / Math.max(0.01, scale),
      cy: (e.clientY - rect.top - offY) / Math.max(0.01, scale)
    };
  }

  function hitResizeHandle(cx, cy, src) {
    const tol = 22;
    const pts = [
      ['nw', src.x, src.y],
      ['n', src.x + src.w / 2, src.y],
      ['ne', src.x + src.w, src.y],
      ['w', src.x, src.y + src.h / 2],
      ['e', src.x + src.w, src.y + src.h / 2],
      ['sw', src.x, src.y + src.h],
      ['s', src.x + src.w / 2, src.y + src.h],
      ['se', src.x + src.w, src.y + src.h]
    ];
    for (const [dir, hx, hy] of pts) {
      if (Math.abs(cx - hx) <= tol && Math.abs(cy - hy) <= tol) return dir;
    }
    return null;
  }

  const progCanvas = $('program-canvas');
  if (progCanvas && compositor) {
    let dragSrc = null;
    let dragWatermark = null;
    let dragMode = 'move';
    let dragStartX = 0;
    let dragStartY = 0;
    let origX = 0;
    let origY = 0;
    let origW = 0;
    let origH = 0;
    let origCrop = null;
    progCanvas.addEventListener('pointerdown', (e) => {
      const sc = getEditableScene();
      if (!sc) return;
      const { cx, cy } = getCanvasCoords(e, progCanvas, compositor);
      const wmRect = compositor.getWatermarkRect?.(progCanvas.getContext('2d'));
      if (wmRect && cx >= wmRect.bx - 8 && cx <= wmRect.bx + wmRect.boxW + 8 && cy >= wmRect.by - 8 && cy <= wmRect.by + wmRect.boxH + 8) {
        watermarkSelected = true;
        selectedSourceIdObs = '';
        compositor.pushHistory?.();
        dragWatermark = { startX: cx, startY: cy, origBx: wmRect.bx, origBy: wmRect.by };
        try { progCanvas.setPointerCapture?.(e.pointerId); } catch (_) {}
        return;
      }
      watermarkSelected = false;
      const selSrc = sc.sources.find((s) => s.id === selectedSourceIdObs && s.visible && !s.locked);
      const selHandle = selSrc ? hitResizeHandle(cx, cy, selSrc) : null;
      const hit = selHandle
        ? selSrc
        : [...sc.sources].reverse().find((s) => s.visible && !s.locked && cx >= s.x - 16 && cx <= s.x + s.w + 16 && cy >= s.y - 16 && cy <= s.y + s.h + 16);
      if (!hit) return;
      selectedSourceIdObs = hit.id;
      renderObsLists();
      compositor.pushHistory?.();
      const handle = selHandle || hitResizeHandle(cx, cy, hit);
      if ((e.altKey || cropMode) && handle) {
        dragMode = `crop:${handle}`;
        origCrop = { ...(hit.filters || {}) };
      } else {
        dragMode = handle || 'move';
      }
      dragSrc = { sceneId: sc.id, srcId: hit.id };
      dragStartX = cx;
      dragStartY = cy;
      origX = hit.x;
      origY = hit.y;
      origW = hit.w;
      origH = hit.h;
      try { progCanvas.setPointerCapture?.(e.pointerId); } catch (_) {}
    });
    progCanvas.addEventListener('pointermove', (e) => {
      const { cx, cy } = getCanvasCoords(e, progCanvas, compositor);
      if (dragWatermark) {
        const nx = Math.max(0, Math.min(compositor.width - 80, dragWatermark.origBx + (cx - dragWatermark.startX)));
        const ny = Math.max(0, Math.min(compositor.height - 28, dragWatermark.origBy + (cy - dragWatermark.startY)));
        compositor.setWatermark?.({ customX: nx, customY: ny });
        return;
      }
      if (!dragSrc) {
        const sc = getEditableScene();
        const selSrc = sc?.sources.find((s) => s.id === selectedSourceIdObs && s.visible && !s.locked);
        const h = selSrc ? hitResizeHandle(cx, cy, selSrc) : null;
        if (h === 'nw' || h === 'se') progCanvas.style.cursor = 'nwse-resize';
        else if (h === 'ne' || h === 'sw') progCanvas.style.cursor = 'nesw-resize';
        else if (h === 'n' || h === 's') progCanvas.style.cursor = 'ns-resize';
        else if (h === 'e' || h === 'w') progCanvas.style.cursor = 'ew-resize';
        else if (selSrc && cx >= selSrc.x && cx <= selSrc.x + selSrc.w && cy >= selSrc.y && cy <= selSrc.y + selSrc.h) progCanvas.style.cursor = 'move';
        else progCanvas.style.cursor = 'default';
        return;
      }
      const dx = cx - dragStartX;
      const dy = cy - dragStartY;
      activeSnapX = null;
      activeSnapY = null;
      if (dragMode.startsWith('crop:')) {
        const dir = dragMode.slice(5);
        const patch = {};
        if (dir.includes('w')) patch.cropLeft = (origCrop?.cropLeft || 0) + (dx / Math.max(100, origW));
        if (dir.includes('e')) patch.cropRight = (origCrop?.cropRight || 0) - (dx / Math.max(100, origW));
        if (dir.includes('n')) patch.cropTop = (origCrop?.cropTop || 0) + (dy / Math.max(100, origH));
        if (dir.includes('s')) patch.cropBottom = (origCrop?.cropBottom || 0) - (dy / Math.max(100, origH));
        compositor.setSourceFilters?.(dragSrc.sceneId, dragSrc.srcId, patch);
      } else if (dragMode === 'move') {
        let tx = origX + dx;
        let ty = origY + dy;
        const midX = compositor.width / 2;
        const midY = compositor.height / 2;
        if (Math.abs((tx + origW / 2) - midX) < 12) { tx = midX - origW / 2; activeSnapX = midX; }
        if (Math.abs((ty + origH / 2) - midY) < 12) { ty = midY - origH / 2; activeSnapY = midY; }
        compositor.setSourceTransform?.(dragSrc.sceneId, dragSrc.srcId, { x: tx, y: ty });
      } else {
        let nx = origX;
        let ny = origY;
        let nw = origW;
        let nh = origH;
        if (dragMode.includes('e')) nw = Math.max(48, origW + dx);
        if (dragMode.includes('s')) nh = Math.max(32, origH + dy);
        if (dragMode.includes('w')) { nw = Math.max(48, origW - dx); nx = origX + (origW - nw); }
        if (dragMode.includes('n')) { nh = Math.max(32, origH - dy); ny = origY + (origH - nh); }
        compositor.setSourceTransform?.(dragSrc.sceneId, dragSrc.srcId, { x: nx, y: ny, w: nw, h: nh });
      }
      window.__syncBeamInspector?.();
    });
    progCanvas.addEventListener('dblclick', (e) => {
      const sc = getEditableScene();
      if (!sc) return;
      const { cx, cy } = getCanvasCoords(e, progCanvas, compositor);
      const hit = [...sc.sources].reverse().find((s) => s.visible && !s.locked && cx >= s.x && cx <= s.x + s.w && cy >= s.y && cy <= s.y + s.h);
      if (hit && hit.type === 'text') {
        selectedSourceIdObs = hit.id;
        renderObsLists();
        $('insp-text-input')?.focus();
        $('insp-text-input')?.select();
      }
    });
    const endDrag = () => { dragSrc = null; dragWatermark = null; activeSnapX = null; activeSnapY = null; };
    progCanvas.addEventListener('pointerup', endDrag);
    progCanvas.addEventListener('pointercancel', endDrag);
    progCanvas.addEventListener('lostpointercapture', endDrag);
  }

  // OBS Scene Collection .json importer
  $('btn-import-obs')?.addEventListener('click', () => $('obs-json-input')?.click());
  $('obs-json-input')?.addEventListener('change', async (e) => {
    const file = e.target?.files?.[0];
    if (!file || !compositor?.importObsCollection) return;
    try {
      const txt = await file.text();
      const res = compositor.importObsCollection(txt);
      renderObsLists();
      showToast(`Imported ${res.sceneCount} OBS scene(s)`);
    } catch (err) {
      showToast(err?.message || 'Invalid OBS .json collection');
    } finally {
      e.target.value = '';
    }
  });

  // In-App Recordings & Remux Browser
  async function refreshRecordingsList() {
    const box = $('recordings-list');
    if (!box || !window.beamstream.listRecordings) return;
    const res = await window.beamstream.listRecordings();
    const files = res?.files || [];
    if (!files.length) {
      box.innerHTML = '<span class="settings-row-sub">No recordings saved yet.</span>';
      return;
    }
    box.innerHTML = '';
    files.slice(0, 12).forEach((f) => {
      const row = document.createElement('div');
      row.className = 'obs-item';
      const name = document.createElement('span');
      name.className = 'mono';
      name.textContent = `${f.name} (${(f.size / (1024 * 1024)).toFixed(1)} MB)`;
      const btns = document.createElement('div');
      btns.className = 'btn-row';
      if (!f.name.toLowerCase().endsWith('.mp4')) {
        const remuxBtn = document.createElement('button');
        remuxBtn.type = 'button';
        remuxBtn.className = 'p4-btn sm pri';
        remuxBtn.textContent = 'Remux .mp4';
        remuxBtn.onclick = async () => {
          const out = await window.beamstream.remuxMp4(f.filePath);
          showToast(out?.ok ? 'Remuxed to MP4' : (out?.error || 'Remux failed'));
          refreshRecordingsList();
        };
        btns.appendChild(remuxBtn);
      }
      const beamBtn = document.createElement('button');
      beamBtn.type = 'button';
      beamBtn.className = 'p4-btn sm';
      beamBtn.textContent = 'Beam';
      beamBtn.onclick = async () => {
        const out = await window.beamstream.beamFile(f.filePath);
        showToast(out?.ok ? 'Sent to BeamDrop' : (out?.error || 'Beam failed'));
      };
      const dirBtn = document.createElement('button');
      dirBtn.type = 'button';
      dirBtn.className = 'p4-btn sm';
      dirBtn.textContent = 'Folder';
      dirBtn.onclick = () => window.beamstream.revealFile?.(f.filePath);
      btns.append(beamBtn, dirBtn);
      row.append(name, btns);
      box.appendChild(row);
    });
  }
  $('btn-refresh-recs')?.addEventListener('click', refreshRecordingsList);
  document.querySelector('.nav-item[data-tab="settings"]')?.addEventListener('click', refreshRecordingsList);

  window.beamstream.getPreflight?.().then((pf) => {
    if ($('preflight-summary') && pf?.ok) {
      $('preflight-summary').textContent = `${pf.recommended} (${pf.encoders.join(', ')}) · ViGEm: ${pf.vigemDetected ? 'Ready' : 'Optional'}`;
    }
  }).catch(() => {});

  $('btn-copy-support')?.addEventListener('click', async () => {
    const bundle = await window.beamstream.getSupportBundle?.();
    if (bundle) {
      await navigator.clipboard?.writeText(JSON.stringify(bundle, null, 2));
      showToast('Redacted Support Bundle copied');
    }
  });

  window.beamstream.onHotkey?.((action) => {
    if (action === 'toggle_stream') $('btn-toggle-stream')?.click();
    else if (action === 'toggle_record') $('btn-record')?.click();
    else if (action === 'save_replay') $('btn-save-replay')?.click();
    else if (action === 'mute_desktop') $('btn-mute-desktop')?.click();
    else if (action === 'mute_mic') $('btn-mute-mic')?.click();
    else if (action === 'dual_mode') toggleDualMode();
  });
  $('btn-mute-desktop')?.addEventListener('click', () => {
    const m = audioMixer?.setMuted('desktop', !audioMixer.tracks.desktop.muted);
    if ($('btn-mute-desktop')) $('btn-mute-desktop').textContent = m ? 'Muted' : 'Mute';
  });
  $('btn-mute-mic')?.addEventListener('click', () => {
    const m = audioMixer?.setMuted('mic', !audioMixer.tracks.mic.muted);
    if ($('btn-mute-mic')) $('btn-mute-mic').textContent = m ? 'Muted' : 'Mute';
  });
  $('btn-studio-toggle')?.addEventListener('click', () => {
    studioVisible = !studioVisible;
    $('obs-studio-dock')?.classList.toggle('simple-mode', !studioVisible);
    $('obs-inspector-bar')?.classList.toggle('hidden', !studioVisible);
    $('btn-toggle-stream')?.classList.toggle('hidden', studioVisible);
    if ($('btn-studio-toggle')) $('btn-studio-toggle').textContent = studioVisible ? 'Simple Mode' : 'Studio Mode';
  });
  $('btn-open-qr-modal')?.addEventListener('click', () => {
    if ($('qr-modal-img') && appState?.qrDataUrl) $('qr-modal-img').src = appState.qrDataUrl;
    if ($('qr-modal-url') && appState?.url) $('qr-modal-url').textContent = appState.url;
    if ($('qr-modal-pin') && appState?.pin) $('qr-modal-pin').textContent = `PIN: ${hideIpMode ? '••••' : appState.pin}`;
    $('bs-qr-modal')?.classList.remove('hidden');
  });
  $('btn-close-qr-modal')?.addEventListener('click', () => $('bs-qr-modal')?.classList.add('hidden'));
  $('bs-qr-modal')?.addEventListener('click', (e) => {
    if (e.target === $('bs-qr-modal')) $('bs-qr-modal')?.classList.add('hidden');
  });
  $('btn-pick-capture')?.addEventListener('click', () => {
    refreshSources().catch(() => {});
    $('bs-capture-modal')?.classList.remove('hidden');
  });
  $('btn-top-pick-capture')?.addEventListener('click', () => {
    refreshSources().catch(() => {});
    $('bs-capture-modal')?.classList.remove('hidden');
  });
  $('btn-close-capture-modal')?.addEventListener('click', () => {
    $('bs-capture-modal')?.classList.add('hidden');
  });
  $('bs-capture-modal')?.addEventListener('click', (e) => {
    if (e.target === $('bs-capture-modal')) $('bs-capture-modal').classList.add('hidden');
  });

  // Draggable horizontal dock splitter
  const dockSplitter = $('obs-dock-splitter');
  const studioDock = $('obs-studio-dock');
  if (dockSplitter && studioDock) {
    let resizingDock = false;
    dockSplitter.addEventListener('pointerdown', (e) => {
      resizingDock = true;
      dockSplitter.classList.add('dragging');
      dockSplitter.setPointerCapture?.(e.pointerId);
    });
    window.addEventListener('pointermove', (e) => {
      if (!resizingDock) return;
      const rect = studioDock.getBoundingClientRect();
      const newH = Math.max(150, Math.min(380, Math.round(rect.bottom - e.clientY)));
      studioDock.style.setProperty('--obs-dock-h', `${newH}px`);
    });
    window.addEventListener('pointerup', () => {
      if (!resizingDock) return;
      resizingDock = false;
      dockSplitter.classList.remove('dragging');
    });
  }

  // Contextual Inspector Ribbon + Widget / Nested Scene + Multiview + Speedtest
  const refreshInspector = () => {
    const active = getEditableScene();
    const src = active?.sources.find((s) => s.id === selectedSourceIdObs) || active?.sources[0];
    if (!src) return;
    if ($('insp-src-name')) $('insp-src-name').textContent = src.label || src.name || src.type;
    if ($('insp-src-geom')) $('insp-src-geom').textContent = `${src.x},${src.y} · ${src.w}×${src.h}`;
    if ($('insp-text-group')) $('insp-text-group').classList.toggle('hidden', src.type !== 'text');
    if ($('insp-widget-group')) $('insp-widget-group').classList.toggle('hidden', src.type !== 'overlay');
    if (src.type === 'text') {
      if ($('insp-text-input') && document.activeElement !== $('insp-text-input')) {
        $('insp-text-input').value = src.text || '';
      }
      if ($('insp-font-size')) $('insp-font-size').value = String(src.fontSize || 32);
      const tc = src.textColor || '#f4f4f5';
      $('insp-text-swatches')?.querySelectorAll('.obs-swatch').forEach((sw) => {
        sw.classList.toggle('active', sw.dataset.color === tc);
      });
    }
    if (src.type === 'overlay' && $('insp-widget-label')) {
      $('insp-widget-label').textContent = `Widget: ${src.widget || 'telemetry'}`;
    }
  };
  window.__syncBeamInspector = refreshInspector;

  const updateSelectedTextProps = () => {
    const active = getEditableScene();
    if (!active || !selectedSourceIdObs || !compositor) return;
    const activeSwatch = $('insp-text-swatches')?.querySelector('.obs-swatch.active')?.dataset?.color || '#f4f4f5';
    compositor.updateSource(active.id, selectedSourceIdObs, {
      text: $('insp-text-input')?.value ?? '',
      fontSize: Number($('insp-font-size')?.value) || 32,
      textColor: activeSwatch
    });
  };
  $('insp-text-input')?.addEventListener('input', updateSelectedTextProps);
  $('insp-font-size')?.addEventListener('input', updateSelectedTextProps);
  $('insp-text-swatches')?.querySelectorAll('.obs-swatch').forEach((sw) => {
    sw.addEventListener('click', () => {
      $('insp-text-swatches').querySelectorAll('.obs-swatch').forEach((s) => s.classList.remove('active'));
      sw.classList.add('active');
      updateSelectedTextProps();
    });
  });
  $('btn-font-dec')?.addEventListener('click', () => {
    if (!$('insp-font-size')) return;
    $('insp-font-size').value = String(Math.max(12, (Number($('insp-font-size').value) || 32) - 4));
    updateSelectedTextProps();
  });
  $('btn-font-inc')?.addEventListener('click', () => {
    if (!$('insp-font-size')) return;
    $('insp-font-size').value = String(Math.min(144, (Number($('insp-font-size').value) || 32) + 4));
    updateSelectedTextProps();
  });
  const csInspBg = $('cs-insp-bg');
  if (csInspBg) {
    csInspBg.querySelector('.custom-select-trigger')?.addEventListener('click', (e) => {
      e.stopPropagation();
      document.querySelectorAll('.custom-select.open').forEach((o) => { if (o !== csInspBg) o.classList.remove('open'); });
      csInspBg.classList.toggle('open');
    });
    csInspBg.querySelectorAll('.custom-select-opt').forEach((opt) => {
      opt.addEventListener('click', () => {
        csInspBg.querySelectorAll('.custom-select-opt').forEach((o) => o.classList.remove('active'));
        opt.classList.add('active');
        if ($('insp-bg-label')) $('insp-bg-label').textContent = opt.textContent;
        csInspBg.classList.remove('open');
        const active = getEditableScene();
        if (active && selectedSourceIdObs) {
          compositor?.updateSource(active.id, selectedSourceIdObs, { bgColor: opt.dataset.val });
        }
      });
    });
  }

  const csInspWidget = $('cs-insp-widget');
  if (csInspWidget) {
    csInspWidget.querySelector('.custom-select-trigger')?.addEventListener('click', (e) => {
      e.stopPropagation();
      csInspWidget.classList.toggle('open');
    });
    csInspWidget.querySelectorAll('.custom-select-opt').forEach((opt) => {
      opt.addEventListener('click', () => {
        csInspWidget.querySelectorAll('.custom-select-opt').forEach((o) => o.classList.remove('active'));
        opt.classList.add('active');
        if ($('insp-widget-label')) $('insp-widget-label').textContent = `Widget: ${opt.textContent}`;
        csInspWidget.classList.remove('open');
        const active = getEditableScene();
        const src = active?.sources.find((s) => s.id === selectedSourceIdObs);
        if (src && src.type === 'overlay') src.widget = opt.dataset.val;
      });
    });
  }
  $('btn-insp-safe916')?.addEventListener('click', () => {
    showSafeZone916 = !showSafeZone916;
    $('btn-insp-safe916')?.classList.toggle('active', showSafeZone916);
  });
  $('btn-insp-fit')?.addEventListener('click', () => {
    const active = getEditableScene();
    if (!active || !selectedSourceIdObs) return;
    compositor?.pushHistory?.();
    compositor?.setSourceTransform(active.id, selectedSourceIdObs, { x: 0, y: 0, w: compositor.width, h: compositor.height });
    refreshInspector();
  });
  $('btn-insp-reset')?.addEventListener('click', () => {
    const active = getEditableScene();
    if (!active || !selectedSourceIdObs) return;
    compositor?.resetSourceTransform?.(active.id, selectedSourceIdObs);
    refreshInspector();
    showToast('Source transform reset');
  });
  $('btn-insp-crop')?.addEventListener('click', () => {
    cropMode = !cropMode;
    $('btn-insp-crop')?.classList.toggle('active', cropMode);
    showToast(cropMode ? 'Crop Mode ON: drag handles to crop' : 'Crop Mode OFF');
  });
  $('btn-insp-reset-crop')?.addEventListener('click', () => {
    const active = getEditableScene();
    if (!active || !selectedSourceIdObs) return;
    compositor?.pushHistory?.();
    compositor?.setSourceFilters(active.id, selectedSourceIdObs, { cropTop: 0, cropRight: 0, cropBottom: 0, cropLeft: 0 });
    showToast('Crop reset');
  });
  $('btn-insp-hdr')?.addEventListener('click', () => {
    const active = getEditableScene();
    const src = active?.sources.find((s) => s.id === selectedSourceIdObs);
    if (!active || !src) return;
    const nextOn = !src.filters?.hdrToneMap;
    compositor?.setSourceFilters(active.id, src.id, { hdrToneMap: nextOn });
    $('btn-insp-hdr')?.classList.toggle('active', nextOn);
    showToast(nextOn ? 'HDR Tone-Map ON (fixes bright games)' : 'HDR Tone-Map OFF');
  });
  const csTemplates = $('cs-templates');
  if (csTemplates) {
    csTemplates.querySelector('.custom-select-trigger')?.addEventListener('click', (e) => {
      e.stopPropagation();
      document.querySelectorAll('.custom-select.open').forEach((o) => { if (o !== csTemplates) o.classList.remove('open'); });
      csTemplates.classList.toggle('open');
    });
    csTemplates.querySelectorAll('.custom-select-opt').forEach((opt) => {
      opt.addEventListener('click', () => {
        const tpl = opt.dataset.tpl || 'clean';
        csTemplates.classList.remove('open');
        const active = getEditableScene();
        if (!active || !compositor) return;
        compositor.pushHistory?.();
        const cap = active.sources.find((s) => s.type === 'capture');
        const W = compositor.width;
        const H = compositor.height;
        if (tpl === 'clean' && cap) compositor.setSourceTransform(active.id, cap.id, { x: 0, y: 0, w: W, h: H });
        else if (tpl === 'facecam') compositor.addSource(active.id, { type: 'webcam', label: 'Facecam PiP', x: W - 360, y: H - 220, w: 336, h: 189 });
        else if (tpl === 'dual-split' && cap) {
          compositor.setSourceTransform(active.id, cap.id, { x: 0, y: 0, w: Math.round(W / 2), h: H });
          compositor.addSource(active.id, { type: 'webcam', label: 'Cam Right', x: Math.round(W / 2), y: 0, w: Math.round(W / 2), h: H });
        } else if (tpl === 'retro-43' && cap) {
          const rw = Math.round((H * 4) / 3);
          compositor.setSourceTransform(active.id, cap.id, { x: Math.round((W - rw) / 2), y: 0, w: rw, h: H });
        } else if (tpl === 'vertical-916' && cap) {
          const vw = Math.round((H * 9) / 16);
          compositor.setSourceTransform(active.id, cap.id, { x: Math.round((W - vw) / 2), y: 0, w: vw, h: H });
        } else if (tpl === 'minimap-zoom' && cap) {
          compositor.addSource(active.id, { type: 'capture', label: 'Minimap Zoom', x: W - 290, y: 24, w: 266, h: 266 });
        } else if (tpl === 'esports-hud' || tpl === 'tech-telemetry') {
          compositor.addSource(active.id, { type: 'overlay', widget: 'telemetry', label: opt.textContent, x: 24, y: 24, w: 460, h: 48 });
        } else if (tpl === 'speedrun') {
          compositor.addSource(active.id, { type: 'overlay', widget: 'clock', label: 'Speedrun Clock', x: W - 240, y: 24, w: 210, h: 52 });
        } else if (tpl === 'lofi-banner' || tpl === 'minimal-lower' || tpl === 'retro-frame') {
          compositor.addSource(active.id, { type: 'text', label: opt.textContent, x: 48, y: H - 96, w: 560, h: 54, text: opt.textContent.replace('HUD: ', '') });
        } else if (tpl.startsWith('lobby-')) {
          const msgMap = {
            'lobby-cinema': 'Cinema Stream starting soon. Grab headphones.',
            'lobby-light': 'Clean Studio Standby. Host is preparing the feed.',
            'lobby-arcade': 'Player 1–4 slots open. Tap Request Turn!',
            'lobby-esports': 'Match Queue Open. Waiting for Host Ready.',
            'lobby-crt': 'Retro Broadcast Standby. Check Audio & Pad.',
            'lobby-countdown': 'Starting in a moment. Stay tuned!'
          };
          if ($('input-lobby-msg')) $('input-lobby-msg').value = msgMap[tpl] || 'Waiting for Host';
          if (hostWs && hostWs.readyState === 1) {
            hostWs.send(JSON.stringify({ type: 'host_lobby_update', lobbyMessage: $('input-lobby-msg')?.value || '', lobbyTheme: tpl }));
          }
        }
        renderObsLists();
        showToast(`Applied ${opt.textContent}`);
      });
    });
  }
  $('btn-insp-chroma')?.addEventListener('click', () => {
    const active = getEditableScene();
    const src = active?.sources.find((s) => s.id === selectedSourceIdObs);
    if (!active || !src) return;
    const nextOn = !src.filters?.chromaKey?.enabled;
    compositor?.setSourceFilters(active.id, src.id, { chromaKey: { enabled: nextOn } });
    $('btn-insp-chroma')?.classList.toggle('active', nextOn);
    showToast(nextOn ? 'Chroma Key enabled' : 'Chroma Key disabled');
  });
  const wireInspectorSelect = (id, labelId, prefix, key) => {
    const el = $(id);
    if (!el) return;
    el.querySelector('.custom-select-trigger')?.addEventListener('click', (e) => {
      e.stopPropagation();
      el.classList.toggle('open');
    });
    el.querySelectorAll('.custom-select-opt').forEach((opt) => {
      opt.addEventListener('click', () => {
        el.querySelectorAll('.custom-select-opt').forEach((o) => o.classList.remove('active'));
        opt.classList.add('active');
        if ($(labelId)) $(labelId).textContent = `${prefix}: ${opt.textContent.replace(`${prefix}: `, '')}`;
        el.classList.remove('open');
        const active = getEditableScene();
        if (active && selectedSourceIdObs) {
          compositor?.setSourceFilters(active.id, selectedSourceIdObs, { [key]: opt.dataset.val });
        }
      });
    });
  };
  wireInspectorSelect('cs-insp-mask', 'insp-mask-label', 'Mask', 'mask');
  wireInspectorSelect('cs-insp-lut', 'insp-lut-label', 'LUT', 'lut');

  $('btn-add-widget-src')?.addEventListener('click', () => {
    const active = getEditableScene();
    if (!active || !compositor) return;
    const src = compositor.addSource(active.id, { type: 'overlay', widget: 'telemetry', label: 'Live Telemetry HUD', x: 32, y: 32, w: 460, h: 48 });
    selectedSourceIdObs = src.id;
    renderObsLists();
    refreshInspector();
  });
  $('btn-add-nested-src')?.addEventListener('click', () => {
    const active = getEditableScene();
    if (!active || !compositor || compositor.scenes.length < 2) return;
    const target = compositor.scenes.find((s) => s.id !== active.id);
    if (!target) return;
    const src = compositor.addSource(active.id, { type: 'scene', targetSceneId: target.id, label: `Scene: ${target.name}`, x: 40, y: 40, w: 420, h: 236 });
    selectedSourceIdObs = src.id;
    renderObsLists();
    refreshInspector();
  });

  const renderMultiview = () => {
    const grid = $('multiview-grid');
    if (!grid || !compositor) return;
    grid.innerHTML = '';
    compositor.scenes.forEach((sc) => {
      const tile = document.createElement('div');
      tile.className = `multiview-tile${sc.id === compositor.activeSceneId ? ' active' : ''}`;
      const title = document.createElement('strong');
      title.textContent = sc.name;
      const meta = document.createElement('span');
      meta.className = 'mono muted';
      meta.textContent = `${sc.sources.length} layer(s)${sc.id === compositor.activeSceneId ? ' · PROGRAM' : ''}`;
      tile.append(title, meta);
      tile.onclick = () => {
        compositor.switchScene(sc.id, { transition: transType, durationMs: transMs });
        renderObsLists();
        renderMultiview();
      };
      grid.appendChild(tile);
    });
  };
  $('btn-open-multiview')?.addEventListener('click', () => {
    renderMultiview();
    $('bs-multiview-modal')?.classList.remove('hidden');
  });
  $('btn-close-multiview')?.addEventListener('click', () => $('bs-multiview-modal')?.classList.add('hidden'));

  $('btn-audio-duck')?.addEventListener('click', () => {
    const cur = Boolean(audioMixer?.tracks?.desktop?.autoDuck);
    audioMixer?.setTrackDsp?.('desktop', { autoDuck: !cur });
    $('btn-audio-duck')?.classList.toggle('active', !cur);
    showToast(!cur ? 'Auto-Ducking enabled (Mic lowers Desktop)' : 'Auto-Ducking disabled');
  });
  $('btn-audio-ns')?.addEventListener('click', () => {
    const cur = Boolean(audioMixer?.tracks?.mic?.noiseSuppression);
    audioMixer?.setTrackDsp?.('mic', { noiseSuppression: !cur });
    $('btn-audio-ns')?.classList.toggle('active', !cur);
    showToast(!cur ? 'Noise Suppression enabled' : 'Noise Suppression disabled');
  });

  $('btn-run-speedtest')?.addEventListener('click', async () => {
    if ($('speedtest-result')) $('speedtest-result').textContent = 'Testing...';
    const t0 = performance.now();
    try {
      const r = await fetch(`http://127.0.0.1:${appState.port}/api/stream/speedtest`, {
        headers: { 'x-beamstream-host': appState.hostSecret }
      });
      const buf = await r.arrayBuffer();
      const secs = Math.max(0.001, (performance.now() - t0) / 1000);
      const mbps = Math.round(((buf.byteLength * 8) / 1e6) / secs);
      if ($('speedtest-result')) $('speedtest-result').textContent = `${mbps} Mbps (${buf.byteLength} B)`;
    } catch {
      if ($('speedtest-result')) $('speedtest-result').textContent = 'Failed';
    }
  });
  $('btn-add-scene')?.addEventListener('click', () => {
    const sc = compositor?.addScene(`Scene ${compositor.scenes.length + 1}`);
    if (sc) {
      if (dualMode) stagedSceneId = sc.id;
      else compositor.switchScene(sc.id);
    }
    renderObsLists();
  });
  $('btn-add-text-src')?.addEventListener('click', () => {
    const active = getEditableScene();
    if (active) {
      const src = compositor.addSource(active.id, { type: 'text', label: 'Overlay Banner', x: 60, y: 600, w: 680, h: 56, text: 'BeamStream Live · LAN 60fps' });
      selectedSourceIdObs = src.id;
      renderObsLists();
      $('insp-text-input')?.focus();
      $('insp-text-input')?.select();
    }
  });
  $('btn-add-webcam-src')?.addEventListener('click', async () => {
    const active = getEditableScene();
    if (!active || !compositor) return;
    try {
      const camStream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 }, audio: false });
      webcamVideoEl.srcObject = camStream;
      await webcamVideoEl.play().catch(() => {});
      const src = compositor.addSource(active.id, { type: 'webcam', label: 'Facecam PiP', x: 860, y: 460, w: 384, h: 216 });
      selectedSourceIdObs = src.id;
      renderObsLists();
      showToast('Live Webcam PiP added');
    } catch {
      showToast('No webcam permission or camera device found');
    }
  });
  $('btn-add-media-src')?.addEventListener('click', () => $('media-file-input')?.click());
  $('media-file-input')?.addEventListener('change', (e) => {
    const file = e.target?.files?.[0];
    const active = getEditableScene();
    if (!file || !active || !compositor) return;
    const url = URL.createObjectURL(file);
    const isVid = file.type.startsWith('video/');
    const el = document.createElement(isVid ? 'video' : 'img');
    if (isVid) { el.loop = true; el.muted = true; el.playsInline = true; el.src = url; el.play().catch(() => {}); }
    else { el.src = url; }
    const src = compositor.addSource(active.id, { type: isVid ? 'media' : 'image', label: file.name.slice(0, 32), x: 64, y: 64, w: 420, h: 236 });
    sourceMediaMap[src.id] = el;
    selectedSourceIdObs = src.id;
    renderObsLists();
    e.target.value = '';
    showToast(`${isVid ? 'Video' : 'Image'} layer added`);
  });
  $('btn-mark-highlight')?.addEventListener('click', async () => {
    try {
      const res = await postHost('/api/stream/markers', { label: 'Highlight Clip', category: 'highlight' });
      if (res?.ok) showToast(`Highlight #${res.marker.id} marked`);
    } catch {
      showToast('Could not mark highlight');
    }
  });

  // Right-click Source Context Menu
  const ctxMenu = $('obs-context-menu');
  const hideCtxMenu = () => ctxMenu?.classList.add('hidden');
  document.addEventListener('click', hideCtxMenu);
  const openCtxMenu = (x, y) => {
    if (!ctxMenu) return;
    const safeX = Number.isFinite(x) ? x : 200;
    const safeY = Number.isFinite(y) ? y : 200;
    ctxMenu.style.left = `${Math.min(window.innerWidth - 190, Math.max(8, safeX))}px`;
    ctxMenu.style.top = `${Math.min(window.innerHeight - 240, Math.max(8, safeY))}px`;
    ctxMenu.classList.remove('hidden');
  };
  $('program-canvas')?.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    openCtxMenu(e.clientX, e.clientY);
  });
  $('obs-sources-list')?.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    openCtxMenu(e.clientX, e.clientY);
  });
  ctxMenu?.querySelectorAll('[data-ctx]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const act = btn.dataset.ctx;
      const active = getEditableScene();
      if (!active || !compositor) return;
      const src = active.sources.find((s) => s.id === selectedSourceIdObs) || active.sources[0];
      const targetId = src?.id;
      if (!targetId) return;
      if (act === 'fit') compositor.setSourceTransform(active.id, targetId, { x: 0, y: 0, w: compositor.width, h: compositor.height });
      else if (act === 'center' && src) compositor.setSourceTransform(active.id, targetId, { x: Math.round((compositor.width - src.w) / 2), y: Math.round((compositor.height - src.h) / 2) });
      else if (act === 'dup') { const c = compositor.duplicateSource?.(active.id, targetId); if (c) selectedSourceIdObs = c.id; }
      else if (act === 'up') compositor.moveSource(active.id, targetId, -1);
      else if (act === 'dn') compositor.moveSource(active.id, targetId, 1);
      else if (act === 'lock') compositor.toggleSourceLock(active.id, targetId);
      else if (act === 'snap' && $('program-canvas')) {
        const a = document.createElement('a');
        a.href = $('program-canvas').toDataURL('image/png');
        a.download = `beamstream-${Date.now()}.png`;
        a.click();
      }
      renderObsLists();
      hideCtxMenu();
    });
  });

  // Live Hotkeys (HotkeyRegistry + Undo/Redo)
  window.addEventListener('keydown', (e) => {
    const key = String(e.key || '').toUpperCase();
    if (e.ctrlKey && !e.shiftKey && key === 'Z') {
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag !== 'input' && tag !== 'textarea' && !e.target?.isContentEditable) {
        e.preventDefault();
        if (compositor?.undo?.()) { renderObsLists(); showToast('Undo'); }
        return;
      }
    }
    if (e.ctrlKey && (key === 'Y' || (e.shiftKey && key === 'Z'))) {
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag !== 'input' && tag !== 'textarea' && !e.target?.isContentEditable) {
        e.preventDefault();
        if (compositor?.redo?.()) { renderObsLists(); showToast('Redo'); }
        return;
      }
    }
    const tag = (e.target?.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || e.target?.isContentEditable) return;
    if (!e.ctrlKey) return;
    if (e.shiftKey && key === 'S') { e.preventDefault(); $('btn-ctl-stream')?.click(); }
    else if (e.shiftKey && key === 'R') { e.preventDefault(); $('btn-record')?.click(); }
    else if (e.shiftKey && key === 'B') { e.preventDefault(); $('btn-save-replay')?.click(); }
    else if (e.shiftKey && key === 'M') { e.preventDefault(); $('btn-mute-desktop')?.click(); }
    else if (e.shiftKey && key === 'K') { e.preventDefault(); $('btn-mute-mic')?.click(); }
    else if (e.shiftKey && key === 'D') { e.preventDefault(); $('btn-ctl-dual')?.click(); }
    else if (key === '1' || key === '2' || key === '3') {
      const idx = Number(key) - 1;
      const sc = compositor?.scenes?.[idx];
      if (sc) {
        if (dualMode) stagedSceneId = sc.id;
        else compositor.switchScene(sc.id, { transition: transType, durationMs: transMs });
        renderObsLists();
      }
    }
  });
  $('btn-record')?.addEventListener('click', async () => {
    if (!isRecording) {
      const canvas = $('program-canvas');
      if (!canvas) return;
      const recStream = canvas.captureStream(60);
      const startRes = await window.beamstream.recStart({ container: selectedContainer });
      if (!startRes?.ok) return;
      mediaRecorder = new MediaRecorder(recStream, { mimeType: 'video/webm' });
      mediaRecorder.ondataavailable = async (ev) => {
        if (ev.data && ev.data.size > 0) {
          const ab = await ev.data.arrayBuffer();
          replayBuf?.push(ab);
          if (isRecording) await window.beamstream.recChunk(ab);
        }
      };
      mediaRecorder.start(1000);
      isRecording = true;
      if ($('btn-record')) $('btn-record').textContent = 'Stop Rec';
      showToast('Recording started (crash-safe stream)');
    } else {
      isRecording = false;
      mediaRecorder?.stop();
      const stopRes = await window.beamstream.recStop();
      if ($('btn-record')) $('btn-record').textContent = 'Record';
      if (stopRes?.ok) {
        lastReplayPath = stopRes.filePath;
        showToast('Recording saved to Videos/BeamStream');
      }
    }
  });
  $('btn-save-replay')?.addEventListener('click', async () => {
    const segs = replayBuf?.getSegments() || [];
    if (!segs.length) { showToast('Start Recording or Replay Buffer first'); return; }
    const res = await window.beamstream.saveReplay(segs);
    if (res?.ok) {
      lastReplayPath = res.filePath;
      showToast('Instant Replay saved to Videos/BeamStream');
    }
  });
  $('btn-beam-replay')?.addEventListener('click', async () => {
    if (!lastReplayPath) { showToast('Save a Replay or Recording first'); return; }
    const res = await window.beamstream.beamFile(lastReplayPath);
    if (res?.ok) showToast('Opened replay in BeamDrop');
  });
  if ($('btn-host-chat-send')) {
    const sendChat = () => {
      const inp = $('host-chat-input');
      const txt = inp?.value.trim();
      if (!txt || !hostWs || hostWs.readyState !== 1) return;
      hostWs.send(JSON.stringify({ type: 'chat', text: txt }));
      inp.value = '';
    };
    $('btn-host-chat-send').onclick = sendChat;
    $('host-chat-input')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendChat(); });
  }
  const csBitrate = $('cs-bitrate');
  if (csBitrate) {
    csBitrate.querySelector('.custom-select-trigger')?.addEventListener('click', (e) => {
      e.stopPropagation();
      csBitrate.classList.toggle('open');
    });
    csBitrate.querySelectorAll('.custom-select-opt').forEach((opt) => {
      opt.addEventListener('click', () => {
        csBitrate.querySelectorAll('.custom-select-opt').forEach((o) => o.classList.remove('active'));
        opt.classList.add('active');
        const parsedVal = Number(opt.dataset.val);
        targetBitrateMbps = Number.isFinite(parsedVal) ? parsedVal : 0;
        if ($('bitrate-label')) $('bitrate-label').textContent = targetBitrateMbps === 0 ? 'Uncapped (Raw LAN)' : `${targetBitrateMbps} Mbps`;
        csBitrate.classList.remove('open');
      });
    });
  }
  const applyWatermark = () => {
    if (!compositor?.setWatermark) return;
    const activePos = $('cs-watermark-pos')?.querySelector('.custom-select-opt.active')?.dataset?.val || 'bottom-right';
    compositor.setWatermark({
      enabled: Boolean($('chk-watermark')?.checked ?? true),
      position: activePos,
      text: $('input-watermark-text')?.value || 'Powered by BeamStream'
    });
  };
  $('chk-watermark')?.addEventListener('change', applyWatermark);
  $('input-watermark-text')?.addEventListener('input', applyWatermark);
  const csWmPos = $('cs-watermark-pos');
  if (csWmPos) {
    csWmPos.querySelector('.custom-select-trigger')?.addEventListener('click', (e) => {
      e.stopPropagation();
      csWmPos.classList.toggle('open');
    });
    csWmPos.querySelectorAll('.custom-select-opt').forEach((opt) => {
      opt.addEventListener('click', () => {
        csWmPos.querySelectorAll('.custom-select-opt').forEach((o) => o.classList.remove('active'));
        opt.classList.add('active');
        if ($('watermark-pos-label')) $('watermark-pos-label').textContent = opt.textContent;
        csWmPos.classList.remove('open');
        applyWatermark();
      });
    });
  }
  if ($('btn-save-stream-settings')) {
    $('btn-save-stream-settings').onclick = async () => {
      lowLatencyMode = Boolean($('chk-low-latency')?.checked);
      await postHost('/api/host/state', { bitrateMbps: targetBitrateMbps });
      if (hostWs && hostWs.readyState === 1) {
        hostWs.send(JSON.stringify({
          type: 'host_lobby_update',
          lobbyMessage: $('input-lobby-msg')?.value || '',
          postMessage: $('input-post-msg')?.value || '',
          lowLatency: lowLatencyMode
        }));
      }
      showToast('Stream settings applied');
    };
  }
  $('btn-upload-lobby-media')?.addEventListener('click', () => $('input-lobby-media')?.click());
  $('input-lobby-media')?.addEventListener('change', async (e) => {
    const file = e.target?.files?.[0];
    if (!file || !appState) return;
    try {
      const buf = await file.arrayBuffer();
      const res = await fetch(`http://127.0.0.1:${appState.port}/api/host/lobby-media`, {
        method: 'POST',
        headers: { 'x-beamstream-host': appState.hostSecret },
        body: buf
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) showToast(data.error || 'Unsupported lobby media');
      else showToast(`Lobby media set (${data.mime})`);
    } catch {
      showToast('Could not upload lobby media');
    }
    e.target.value = '';
  });
  $('btn-clear-lobby-media')?.addEventListener('click', async () => {
    if (!appState) return;
    await fetch(`http://127.0.0.1:${appState.port}/api/host/lobby-media`, {
      method: 'POST',
      headers: { 'x-beamstream-host': appState.hostSecret },
      body: new ArrayBuffer(0)
    }).catch(() => {});
    showToast('Lobby media cleared');
  });
  $('win-min').onclick = () => window.beamstream.minimize();
  $('win-max').onclick = () => window.beamstream.maximize();
  $('win-close').onclick = () => window.beamstream.close();
});
