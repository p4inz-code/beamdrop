# Beam Studio Suite — OBS-Level BeamStream & Competitor Master Plan

**Goal**: Elevate **BeamStream** to **OBS Studio + Sunshine/Moonlight** capability and bring every app in the 6-app **Beam Studio Suite** up to (or beyond) its highest commercial and open-source competitors—while keeping everything `$0` free, zero-cloud, and compliant with `P4INZ_RULES.md`.

---

## 1. BeamStream vs. OBS Studio, Sunshine/Moonlight & Parsec

| Capability | OBS Studio | Sunshine + Moonlight | BeamStream (Current `v5.0.0`) | BeamStream Target (`v5.1`–`v6.0`) |
| :--- | :--- | :--- | :--- | :--- |
| **Scene & Source Compositor** | Multi-scene layers (Display, Game, Cam, Image, Text, Browser) + transitions | None (1:1 mirror) | Single source selector | **Full Scene/Source Canvas Compositor** (WebGL2/2D mixer + Cut/Fade transitions + Hotkeys) |
| **Audio Mixer & DSP** | Multi-track faders, monitor, VST/Noise Gate/Compressor | System audio mirror | Single System Audio toggle | **Multi-Track Audio Mixer** (System + Mic + App capture, gain faders, Noise Gate & Limiter) |
| **Local Recording & Replay** | `.mkv`/`.mp4` NVENC/AMF/QSV + Replay Buffer | None | None | **Local Recording + Rolling 30s–120s Replay Buffer** (auto-remux + 1-click BeamDrop send) |
| **Latency & Transport** | ~1–3s RTMP / sub-sec WHIP | ~5–15ms custom UDP | WebRTC (`0ms playoutDelayHint`) + 50ms JPEG fallback | **WebRTC Ultra-Low-Latency + Native `beam-core` UDP/H.264 NVENC/AMF/QSV path (`< 12ms` LAN)** |
| **Stats & Telemetry** | Live Stats Dock (FPS, dropped %, kbps) | Client overlay | Header `RTT` + `Mbps` | **OBS-Style Stats Dock** (FPS, dropped frames %, encode ms, RTT, bitrate graph) |
| **Co-Op / Viewer Lobby** | None | Multi-controller | P1–P4 gamepads + `/ws/game-sdk` + Lobby/Post-stream + Chat | Keep & expand with **Virtual Display Driver** helper + Picture-in-Picture host cam |

### Security & Auth Guardrails for OBS-Level BeamStream
- Browser/Overlay sources run sandboxed (`allow-scripts` only when explicitly trusted, never `nodeIntegration`), local recordings write only inside validated `saveDir` (`lstat` non-symlink check), and `/ws/stream` + `/ws/game-sdk` enforce PIN + loopback `Host`/`Origin` validation.

---

## 2. All 6 Apps vs. Top Competitors

### A. BeamDrop vs. LocalSend / PairDrop / KDE Connect / Warpinator
- **Where BeamDrop already leads**: `1 TB` HTTP 206 streaming, `ZIP64` zero-CPU folders, `128`-device Room Mode, Collect Inbox, ADB USB Turbo, and OS Capture Shield (`setContentProtection`).
- **Upgrades to dominate**:
  1. **Block-Level Delta Sync** (hash 4 MB blocks so re-dropping a slightly edited 50 GB render only sends changed blocks).
  2. **HTTP/3 (QUIC) LAN Option** for multi-stream Wi-Fi 6/7 saturation without TCP head-of-line blocking.
  3. **macOS Finder Quick Action & Linux Nautilus/Dolphin Parity** matching Windows Explorer `Send with BeamDrop`.

### B. BeamLock vs. Perforce (P4V) / Anchorpoint / ShotPut Pro
- **What top competitors have**: Exclusive `+l` checkout visibility inside Unreal/Unity/Blender, changelist grouping, shelve/unshelve, and ASC-MHL checksum sealing.
- **Upgrades to dominate**:
  1. **Changelists & Shelve Queue**: Group related `.uasset`/`.blend`/`.psd` edits into named changelists.
  2. **DCC Editor Bridges**: Lightweight local IPC plugins for **Unreal Engine**, **Blender**, and **DaVinci Resolve** showing lock badges (`Locked by You` / `Locked by Teammate`) right inside the editor.
  3. **Auto-Lock Watcher & ASC-MHL v2**: Automatically acquire an advisory lock when a tracked binary file is modified, and seal deliveries with ASC-MHL v2 manifests.

### C. BeamDailies vs. Frame.io / Kitsu / Autodesk Flow (ShotGrid + RV)
- **What top competitors have**: Frame-accurate canvas pen annotations, onion skinning, `.cube` 3D LUT viewing, A/B split compare, and distributed render queues.
- **Upgrades to dominate**:
  1. **LAN Multi-Node GPU Worker Pool**: Discover idle studio PCs via `MeshDiscovery` and dispatch Blender/FFmpeg/ComfyUI frames across them (still pausing when an artist touches mouse/keyboard).
  2. **Frame-Accurate Canvas Pen & Onion Skinning**: Draw arrows/circles directly over paused frames in the browser review room with frame-accurate persistence.
  3. **3D LUT (`.cube`) Preview & A/B Version Wipe**: Non-destructive LUT preview for Log/RAW dailies + split-screen `v1 vs v2` wipe slider + `.otio` / `.edl` marker export.

### D. BeamKVM vs. Deskflow / Synergy 3 / Input Leap / VoiceMeeter VBAN
- **What top competitors have**: Real OS cursor/keyboard traversal across monitor edges + uncompressed UDP LAN audio.
- **Upgrades to dominate**:
  1. **Native HID Edge-Warp Daemon (`beam-core` Rust)**: Real cursor/keyboard forwarding over TLS/DTLS (`SendInput` on Windows, `CGEventTap` on macOS, `libei`/`uinput` on Linux) so the cursor genuinely glides between PCs.
  2. **Border Drag-to-Beam**: Drag a file past a monitor edge to hand it off directly to BeamDrop into the target PC's drop folder.
  3. **VBAN-Class Lossless PCM LAN Audio**: Low-latency UDP Opus/PCM audio channels between PCs and phones.

### E. BeamGate vs. Tailscale / NetBird / TrueNAS / Unraid
- **What top competitors have**: Zero-config WireGuard mesh, ACL policy enforcement, NAT traversal diagnostics, and NAS share orchestration.
- **Upgrades to dominate**:
  1. **Automated WireGuard Mesh Profiles**: Generate & import encrypted peer configs for remote/CGNAT workstations alongside Tailscale/ZeroTier detection.
  2. **1-Click Encrypted SMB/NFS Mounts & Docker Stack**: Manage TrueNAS/Unraid/Synology mounts and deploy headless `beamdrop` / `beamlock` / `beamdailies` containers cleanly.
  3. **Fleet RBAC & Security Policy Push**: Enforce studio-wide `Airgap Lock`, `Read-Only Room`, and `Capture Shield` across all paired Beam nodes.

---

## 3. Recommended Execution Order (When You Say "Go")
1. **Milestone 1 (`v5.1.0` — OBS-Level BeamStream)**: Scene/Source Canvas Compositor, Multi-Track Audio Mixer, Local Recording + Instant Replay Buffer, and OBS-style Stats Dock.
2. **Milestone 2 (`v5.2.0` — BeamDailies & BeamLock Pro)**: Frame-accurate canvas annotations + `.cube` LUT + A/B compare in BeamDailies; Changelists + Auto-Lock watcher in BeamLock.
3. **Milestone 3 (`v5.3.0` — BeamKVM HID + BeamGate Mesh + BeamDrop Delta)**: Rust `beam-core` HID cursor warp + LAN PCM audio in BeamKVM; Block-level delta sync in BeamDrop; WireGuard profile generator in BeamGate.

---

## 4. Deep Architecture Blueprint — Milestone 1 (`v5.1.0` OBS-Level BeamStream)

### A. Scene & Source Canvas Compositor (`apps/beamstream/compositor.js`)
- **Canvas Pipeline**: `1920x1080` (or `1280x720`) internal `OffscreenCanvas` / `<canvas>` composited at `60 fps` and streamed via `canvas.captureStream(60)`.
- **Data Model (`scenes[]`)**:
  - Each Scene holds ordered `sources[]`: `{ id, type: 'display'|'window'|'emulator'|'webcam'|'image'|'text', label, x, y, w, h, opacity, visible, locked, textContent, color }`.
  - Default Scenes created on boot: `Main Feed` (selected capture source), `Cam + Screen` (main capture + bottom-right webcam PiP), `BRB / Lobby` (custom lobby message card).
- **Transitions**: `Cut` (`0ms`) and `Fade` (`250ms` cubic-out alpha crossfade between previous scene snapshot and target scene).
- **Hotkeys**: `F1`–`F4` switch scenes, `Ctrl+Shift+S` Start/Stop Stream, `Ctrl+Shift+R` Save Instant Replay, `Ctrl+Shift+M` Mute Mic.

### B. Multi-Track Audio Mixer (`apps/beamstream/audio-mixer.js`)
- **WebAudio Graph** (`new AudioContext({ latencyHint: 'interactive' })`):
  - **Track 1 (Desktop / Game)** -> Gain (`0.0–2.0`) -> Mute -> Master Bus
  - **Track 2 (Microphone)** -> High-pass (`80 Hz`) -> Noise Gate -> DynamicsCompressor -> Gain (`0.0–2.0`) -> Mute -> Master Bus
  - **Master Bus** -> `DynamicsCompressorNode` (ceiling limiter `-1 dBFS`) -> `MediaStreamAudioDestinationNode` (fed to WebRTC & Recorder).
- **UI**: Custom vertical faders (no native `<input type="range">`), Kanvaz tick-scale dBFS peak meter (`AnalyserNode`), and per-track **Monitor** / **Mute** buttons.

### C. Local Recording & Instant Replay Buffer (`apps/beamstream/recorder.js`)
- **Recording**: `MediaRecorder(compositeStream, { mimeType: 'video/webm;codecs=vp9,opus', videoBitsPerSecond: targetMbps * 1e6 })` streaming chunks over IPC to main process (`fs.createWriteStream` inside validated `saveDir`, `lstat` non-symlink check). Optional FFmpeg `-c copy` / `NVENC` remux to `.mp4` / `.mkv`.
- **Instant Replay Buffer**: Ring buffer keeping the last `30s` / `60s` / `120s` of `MediaRecorder` chunks + initialization header segment; **Save Replay** flushes to `Replay_<timestamp>.webm` and offers **1-Click BeamDrop Share**.

### D. OBS-Style Studio UI Layout (`apps/beamstream/renderer/`)
- **Top Half**: Live **Program Canvas Preview** + live **Stats Dock** (`FPS`, `Dropped %`, `Encode ms`, `RTT ms`, `Bitrate Mbps`).
- **Bottom Half (3-Column Dock)**:
  1. **Scenes** (`+ Add`, `Cut / Fade`, reorder)
  2. **Sources** (`+ Display/Game`, `+ Webcam`, `+ Image`, `+ Text`, eye/lock toggles, Z-order)
  3. **Audio Mixer** (Desktop fader + Mic fader + VU meters + Recording / Replay controls)

---

## 5. Deep Architecture Blueprint — Milestones 2 & 3 (`v5.2.0` & `v5.3.0`)

### A. BeamDailies Pro (`v5.2.0`)
- **Frame-Accurate Pen Annotations**: `<canvas>` overlay in `apps/beamdailies` review room keyed by `frameIndex = Math.round(video.currentTime * fps)`. Supports `Pen`, `Arrow`, `Rect`, `Clear Frame`, and **Onion Skinning** (`prevFrame` at `25%` opacity).
- **3D LUT (`.cube`) WebGL Shader**: Parses `LUT_3D_SIZE` tables from `.cube` files and renders real-time `sampler3D` / 2D-unwrapped LUT color grading on the `<video>` texture.
- **A/B Split-Screen Compare**: Two synced `<video>` elements (`v1` vs `v2`) clipped by a custom draggable vertical wipe bar.
- **LAN Multi-Node GPU Pool**: `BeamDailiesEngine` queries `MeshDiscovery` peers for idle workers and dispatches FFmpeg/Blender proxy jobs over PIN-authenticated HTTP.

### B. BeamLock Pro (`v5.2.0`)
- **Changelists & Shelve**: Group locked assets into named changelists; **Shelve** packages modified files into an atomic `.zip` snapshot without releasing locks.
- **Auto-Lock Watcher**: `fs.watch` detects edits to `.uasset`, `.umap`, `.blend`, `.psd`, `.aep`, `.prproj` and auto-acquires advisory lock (or alerts if locked by another artist).
- **DCC IPC Endpoint**: `GET/POST /api/dcc/status` for Unreal Engine / Blender / DaVinci Resolve plugins to read/toggle lock badges in-editor.

### C. BeamKVM & BeamGate Pro (`v5.3.0`)
- **Rust `beam-core` HID Edge-Warp (`BeamKVM`)**: Native Rust subcommand (`beam-core kvm-agent`) capturing screen edge hits and injecting mouse/keyboard events via Win32 `SendInput` / macOS `CGEventTap` / Linux `libei`/`uinput` over authenticated loopback/LAN WebSocket.
- **VBAN-Class LAN PCM Audio (`BeamKVM`)**: `48kHz` stereo PCM over UDP with configurable `4ms–40ms` jitter buffer.
- **WireGuard Mesh Generator (`BeamGate`)**: Uses Node's built-in `crypto.generateKeyPairSync('x25519')` to generate zero-cloud WireGuard `.conf` peer profiles for CGNAT bypass + fleet-wide `Airgap` / `Read-Only` policy broadcast.

---

## 6. Red / Blue / Purple Security Verification Matrix (Required Before Shipping)
- **BeamStream Compositor/Recorder**: Verify `image` source rejects symlinks & `javascript:`/`data:` SVG scripts; verify `text` source uses `fillText` (never HTML injection); verify recording path cannot escape `saveDir`.
- **BeamDailies `.cube` LUT & Annotations**: Fuzz malformed `.cube` headers (reject `> 65` LUT size / DoS); sanitize annotation stroke coordinates & caps (`max 500` strokes/frame).
- **BeamKVM HID Daemon**: Disabled by default (`allowRemoteHid: false`), requires explicit per-peer pairing token, dead-man switch releases all held keys after `500ms` disconnect, and blocks `Ctrl+Alt+Del` / privilege-escalation sequences.
- **BeamGate WireGuard**: Never logs private keys (`src/logger.js` redaction pattern), writes `.conf` with `0600` permissions.

---

## 7. High-Quality Engineering Standards, Suite Synergy & Release Gates

### A. Shared P4inz UI Component Kit (`src/shared/ui-kit/`)
To guarantee identical Kanvaz/BeamDrop polish across **all 6 apps** (and `demo/` previews) with zero duplicated CSS/JS:
- Single shared primitives module (`ui-kit.css` + `ui-kit.js`):
  - Custom **Select**, **Fader/Slider** (with draggable numeric label + `tabular-nums`), **Switch**, **Checkbox**, **Modal**, **Context Menu**, **Toast**, **Hover Hint** (replaces all `title=`), and **Custom Scrollbar** (`6px`, `var(--border)`).
  - Shared Dark (`#09090b` / `#111114`) & Light (`#f7f8fa` / `#ffffff`) semantic tokens + Kanvaz `2px 10px 10px 10px` registration-corner cards.
  - Zero OS-native controls enforced by `scripts/deep-audit.js` across every app and preview.

### B. Hard Performance, Reliability & Crash-Safety SLAs
| App | Hard Quality SLA |
| :--- | :--- |
| **BeamStream** | `< 12ms` LAN glass-to-glass target, `< 2%` frame drop at `1080p60`, crash-safe incremental recording flush (`.mkv`/`.webm` remains playable if killed mid-write), bounded RAM on 2-hour Replay Buffer. |
| **BeamDrop** | Constant `<= 60 MB` RAM during `1 TB` transfers, automatic chunk backpressure, `4 MB` block-level delta sync. |
| **BeamLock** | Atomic `.tmp` + `renameSync` lock manifest, zero-race multi-client lock arbitration, `< 50ms` DCC editor status response. |
| **BeamDailies** | Frame-accurate scrub (`24/25/30/60 fps`), GPU/VRAM-aware idle pause, zero-drop annotation persistence. |
| **BeamKVM** | `< 4ms` LAN HID event roundtrip, configurable edge-warp hysteresis (`12px` dwell) to prevent accidental flips, `250ms` dead-man key release. |
| **BeamGate** | `< 400ms` parallel NIC/port scan, atomic `0600` WireGuard `.conf` generation, fleet-wide Airgap enforcement. |

### C. Cross-App "Suite Flywheel" Integrations
1. **BeamStream -> BeamDrop**: Clicking **Beam Last Replay** sends the saved Replay Buffer clip straight to connected phones/PCs via BeamDrop.
2. **BeamDailies -> BeamLock**: Starting a render/proxy job optionally acquires an advisory lock on the source project file and records the output `.mhl` hash on completion.
3. **BeamKVM -> BeamDrop**: Dragging a file across a configured monitor border hands off the transfer to BeamDrop (`HTTP 206` / `ZIP64`) into the peer PC's drop folder.
4. **BeamGate -> All 5 Apps**: Toggling **Studio Airgap** or **Read-Only Policy** broadcasts the policy to all local Beam apps via `BeamGate` + `Beam Launcher`.

### D. Automated Chaos, Soak & Visual Verification Gates
- **Chaos Tests**: Mid-upload disconnect + resume, mid-recording process kill (verifying playable header/clusters), 100-request simultaneous lock contention in `BeamLock`, and malformed `.cube`/annotation fuzzing in `BeamDailies`.
- **Visual & Accessibility Gate**: Playwright checks every app (`--launcher`, `--beamdrop`, `--beamstream`, `--beamlock`, `--beamdailies`, `--beamkvm`, `--beamgate`) in Dark & Light modes at `1440x900` and `2560x1440` for `0` console/CSP errors, `0` horizontal overflow, custom scrollbars, and `0` OS native controls.
