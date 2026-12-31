# BeamDrop & BeamStream: Pending Roadmap & Deep Persona Analysis

> Focused product backlog and deep user-persona breakdown for **BeamDrop**, **BeamStream (OBS++)**, and **Beam Launcher**.

---

## 1. Pending Feature Backlog

### Must-Have (Core Parity vs OBS & Commercial Tools)
- [ ] **Native ViGEmBus / XInput Controller Driver Bridge (`apps/beamstream/`)**: Replace keyboard-only fallback with native Xbox 360 / DualShock virtual pad injection so any PC game or emulator reads full analog sticks, triggers, and D-pad from `P1` to `P4` phone controllers without requiring `/ws/game-sdk`.
- [ ] **Hardware-Accelerated Live Encode Pipeline (NVENC / QSV / AMF / WebCodecs)**: Pipe composited `SceneCompositor` frames into hardware-accelerated H.264/HEVC encoding for smooth 1080p60 / 4K60 streaming with low CPU overhead.
- [ ] **Code Signing & Notarization (`build/`)**: Sign Windows `.exe` installers (Authenticode / EV or Trusted Signing) and notarize macOS `.dmg` builds so first-time users never hit SmartScreen or Gatekeeper blocks.
- [x] **Interactive Canvas Transform (`apps/beamstream/`)**: Click and drag sources directly on the Program/Preview canvas (`setSourceTransform` with bounds clamping).
- [x] **Uncapped Raw LAN & Hardware Encoder Fallback (`apps/beamstream/`)**: `Native / Raw (7680x4320 @ 240fps)`, `4K120`, `Uncapped (Raw LAN)` / `1000 Mbps` LAN bitrate, `1 Gbps` (`CQP-0` lossless) FFmpeg pipeline, and `selectFallbackEncoder` (`nvenc` -> `qsv` -> `amf` -> `videotoolbox` -> `libx264`).
- [x] **Customizable Corner Watermark & Wipe/Zoom Transitions (`apps/beamstream/`)**: Toggleable corner logo badge (`Powered by BeamStream`), 4 corner positions, custom text/opacity/scale, plus `Cut`, `Fade`, `Slide`, `Wipe`, and `Zoom` transitions.
- [ ] **Dual Output (Local WebRTC + Optional RTMP/SRT Push)**: Keep local zero-latency WebRTC as default while allowing simultaneous RTMP/SRT output to Twitch, YouTube, or a studio ingest server.

### Good-to-Have (Creator & Studio Workflow Upgrades)
- [ ] **Virtual Camera Output**: Expose BeamStream's composited Program feed as a system webcam for Zoom, Google Meet, Discord, and Teams.
- [ ] **Per-Source Audio DSP & Ducking**: Add noise suppression, compressor, high-pass filter, and automatic Desktop-audio ducking under Microphone input, plus multi-track MKV audio routing.
- [x] **OBS Scene Collection Importer**: Parse standard OBS `.json` scene collections into `SceneCompositor` (`importObsCollection`) so existing OBS users can migrate in one click.
- [x] **In-App Remux & Recording Browser**: Browse `Videos\BeamStream`, 1-click remux `.mkv`/`.webm` to `.mp4`, or send straight to `BeamDrop`.
- [ ] **Media & Localhost Browser Source Layers**: Add local `.mp4` stingers, `.png` watermarks/frames, and localhost HTML overlays inside `SceneCompositor`.

### Best-to-Have (Standout Moat Features)
- [ ] **Instant Highlight Clip + Auto-Beam to Phone**: One hotkey saves the 60s Replay Buffer, trims/crops to `9:16` vertical or `16:9` MP4, and pushes it straight to connected phones via `BeamDrop`.
- [ ] **LAN NDI-Style Multi-PC Receiver**: Pull another PC's `BeamStream` feed over local gigabit LAN as a source inside your compositor for 2-PC streaming without a capture card.
- [x] **Portable Studio Profiles (`.beamprofile.json`)**: Export/import scenes, sources, watermark settings, hotkeys, and layout presets across PCs (`exportProfile` / `importProfile`).

### Security & Auth Checklist (Applies to All Pending Items)
- Keep all host control, MCP (`:5080`), and Game SDK (`/ws/game-sdk`) endpoints bound to `127.0.0.1` with Bearer/secret header auth.
- Enforce `resolveSafePath`, symlink/junction rejection, and `-` option-smuggling checks on every file/FFmpeg/remux path.
- Keep Airgap Mode at `0 B` outbound traffic (no external STUN/TURN, telemetry, or update checks).

---

## 2. Deep Persona Thinking (8 Real-World User Profiles)

### Persona A: Solo Creator & Clip-First Streamer (India / Global Budget Rig)
- **Trigger Moment**: Just hit a clutch play or finished recording a tutorial and wants the clip on their phone immediately to post on Reels/Shorts without uploading 2 GB to Google Drive.
- **Pain Today**: OBS records great MKVs, then they hunt for a USB cable, use Telegram Saved Messages (compressed/slow), or wait on cloud drive uploads. Dual-PC OBS + NDI requires complex plugins.
- **How They Use Beam**:
  1. Streams/records in **BeamStream** (MKV crash-safe, `60s` Replay Buffer active).
  2. Hits **Save Replay** -> clicks **Beam Last Replay** -> opens **BeamDrop** -> scans QR on phone -> downloads original quality MP4 at full Wi-Fi/USB speed.
- **Where We Win**: Zero cloud compression, one-click Replay-to-Phone flywheel, OBS-familiar 3-dock layout + categorized Settings.
- **Where We Still Lose**: No interactive canvas drag/crop yet, no optional RTMP simultaneous push to YouTube/Twitch, and no 9:16 vertical auto-crop on replay export.
- **Lock-In Feature**: Interactive canvas transform + 1-click vertical `9:16` Replay Export to BeamDrop.

### Persona B: Couch Co-Op Gamers & Emulator Host (Hostel / Living Room / Friends)
- **Trigger Moment**: 3 or 4 friends want to play FIFA, Tekken, Mario Kart (Dolphin/PCSX2/Ryujinx), or a party game on one laptop, but only 1 controller is in the room.
- **Pain Today**: Parsec/Steam Remote Play need accounts, good internet, and often lag on shared hostel Wi-Fi.
- **How They Use Beam**:
  1. Host launches **BeamStream**, selects the auto-detected emulator (`30` emulators supported), turns on `Allow Remote Input`.
  2. Friends scan the QR in Safari/Chrome; host assigns `P1` to `P4` slots and picks `Gamepad`, `Arcade`, `Racing`, or `Buzzer` layout.
- **Where We Win**: Zero phone app install, exclusive `P1`-`P4` slot locking, 250ms dead-man key release, Panic Lock, and haptic feedback.
- **Where We Still Lose**: Without native **ViGEmBus XInput injection**, games that ignore keyboard events and require true Xbox analog sticks won't respond unless built against `/ws/game-sdk`.
- **Lock-In Feature**: Native ViGEmBus virtual Xbox 360 controller feeder (`P1`-`P4`).

### Persona C: Wedding / Event Photographer & Film DIT (On-Location / Zero Internet)
- **Trigger Moment**: On a wedding venue or film set with zero cellular signal; the editor or client wants 40 GB of raw clips and preview cuts on an iPad or second laptop right now.
- **Pain Today**: AirDrop fails across Android/Windows and drops mid-transfer on huge folders; SD card readers get passed around and misplaced.
- **How They Use Beam**:
  1. Opens **BeamDrop** over laptop hotspot or USB tethering (`1 TB` limit, `447 MB/s` loopback / full hardware Wi-Fi speed).
  2. Enables **Room Mode** (`128` devices) or **Read-Only Room**, drops folder, or uses **Two-Way Watch Sync**.
  3. Client taps **Videos** filter -> **Select All** -> chooses **All in 1 .ZIP** or **One by One**.
- **Where We Win**: Uncompressed `ZIP64 STORE` streaming (zero RAM bloat), HTTP 206 4K scrubbing in phone Safari/Chrome with `.srt`/`.vtt` subtitles, and FFmpeg `/remux` fallback for HEVC/MKV.
- **Where We Still Lose**: Unsigned installer prompts SmartScreen on client Windows laptops; long folder trees need clear per-file progress on mobile when downloading `One by One`.
- **Lock-In Feature**: Code-signed Windows/macOS builds + resumable mobile batch queue status.

### Persona D: Teacher / Workshop Trainer (Classroom / Lab / Coding Bootcamp)
- **Trigger Moment**: Running a coding or design workshop for 30 students and needs to distribute 5 GB of assets/recordings while blocking students from spamming the shared room.
- **Pain Today**: Classroom Wi-Fi chokes when 30 students download from Google Drive at once; Slack/WhatsApp caps file sizes and strips filenames.
- **How They Use Beam**:
  1. Turns on **BeamDrop** **Room Mode** + **Read-Only Room** + custom slug (`/class`).
  2. Students scan QR, filter by category, and pull slides/videos over local LAN; or host enables **Collect Mode** so student submissions land isolated in `Submissions/<DeviceName>/`.
- **Where We Win**: Read-Only lock, Collect Mode isolation, QR-Only mode, `128`-guest ceiling, and zero student login/accounts.
- **Where We Still Lose**: Teachers also want to broadcast their live screen to students' browsers simultaneously on `/class` without switching apps or giving a second PIN.
- **Lock-In Feature**: Unified room token or 1-click "Share Live Screen" link between BeamDrop and BeamStream.

### Persona E: Game Dev / QA Playtester (Private Unreleased Builds)
- **Trigger Moment**: Wants local testers or designers to playtest an unreleased PC build on phones/tablets without copying `.exe` or `.apk` files onto anyone's device.
- **Pain Today**: Shipping test APKs takes build time and risks leaks; Zoom/Discord screen share has 1s+ lag and zero controller input.
- **How They Use Beam**:
  1. Runs game locally, opens **BeamStream**, sets **Capture Shield** on sensitive windows, and opens `/ws/game-sdk` or `Allow Remote Input`.
  2. Uses **Tally Deck** (`PROGRAM` / `STANDBY`), **Request Turn** (Pass-the-Controller), and **Panic Lock** to cut access instantly.
- **Where We Win**: Build never leaves host SSD, `ws://127.0.0.1:5070/ws/game-sdk` gives raw JSON controller state, and `Panic Lock` kills all sockets + rotates PIN immediately.
- **Where We Still Lose**: Needs multi-viewer split-screen/picture-in-picture or spectator watermark (`Viewer IP / ID` overlay) to deter phone-camera leaks.
- **Lock-In Feature**: Optional per-viewer subtle watermark overlay + ViGEmBus XInput support.

### Persona F: Airgapped Studio / NDA Enterprise Engineer
- **Trigger Moment**: Works in a VFX/defense/enterprise facility where internet access is blocked and cloud tools (Google Drive, Slack, Discord, Twitch) are strictly forbidden.
- **Pain Today**: Even "local" tools phone home for telemetry, STUN servers, or auto-update checks, failing security audits.
- **How They Use Beam**:
  1. Flips **Airgap Mode** ON in **BeamDrop** and **BeamStream**.
  2. Uses **Burn 60s** self-destructing clipboard secrets, **Capture Shield**, **Hide IP**, and **Beam Launcher**'s offline **Beam Doctor** + signed `StudioAuditLog` (`audit.jsonl`).
- **Where We Win**: `0` outbound network requests verified by automated tests (`getIceServers()` returns `[]`, `AppUpdater` blocks all checks), redacted diagnostics/Support Bundle, and Ed25519 + SHA-256 hash-chained audit logs.
- **Where We Still Lose**: Unsigned binaries trigger IT endpoint EDR warnings until Authenticode/EV signing is added.
- **Lock-In Feature**: Signed enterprise MSI/NSIS builds + exportable Airgap session verification sheet.

### Persona G: Dual-PC Streamer / Small Studio Producer
- **Trigger Moment**: Plays heavy games on PC-1 and wants PC-2 (or a mini-PC) to handle encoding/recording without buying a PCIe capture card.
- **Pain Today**: NDI Tools can be flaky across Windows updates and firewall profiles; OBS Teleport has minimal UI feedback.
- **How They Use Beam**:
  1. Adds PC-2 via **Shared Network Mesh** (LAN or Tailscale/ZeroTier/WireGuard peer probe).
  2. Captures PC-1 in **BeamStream** and uses **Pop-Out Docks** (`Preview` / `Stats`) + **Dual Preview/Program** Studio Mode.
- **Where We Win**: Built-in Tailscale/ZeroTier/WireGuard interface detection, parallel peer health probing, and 1-click Pop-Out Docks.
- **Where We Still Lose**: BeamStream cannot yet ingest another BeamStream node's WebRTC/SRT stream as a `SceneCompositor` source directly on PC-2.
- **Lock-In Feature**: LAN `BeamStream` Receiver source inside `SceneCompositor`.

### Persona H: Mobile-First Podcaster / Video Editor
- **Trigger Moment**: Records B-roll or voiceovers on a phone and edits on a desktop PC, needing quick round-trips with frame-accurate review.
- **Pain Today**: iCloud/Google Photos re-encodes or stalls; USB MTP on Windows freezes on folders with 500+ clips.
- **How They Use Beam**:
  1. Uses **BeamDrop** mobile **Camera** / **Folder** upload (`306+ MB/s` chunked upload with SHA-256 verify) directly into PC Watch Folder.
  2. Scrubs 4K cuts back on phone via HTTP `206` Range requests with auto-converted `.srt` -> `WEBVTT` captions.
- **Where We Win**: Chunked adaptive uploads (never stalls on large files), exact SHA-256 verification, subtitle preview, and `One by One` vs `.ZIP` mobile batch download.
- **Where We Still Lose**: Audio-only podcasters also want multi-track Mic + Guest recording and noise gate/ducking inside BeamStream.
- **Lock-In Feature**: Multi-track MKV audio routing + Virtual Camera + Audio DSP filters.

---

## 3. UI/UX Design, Layout & Implementation Spec (Static Audit Findings)

### A. BeamDrop Desktop & Mobile Fixes
1. **Fix `Copy Link` and `New PIN` 2-Line Button Wrap (`src/renderer/index.html`, `src/renderer/style.css`)**:
   - **Implementation**: Replace `class="btn-icon"` on `#btn-copy-url` and `#btn-regen-pin` with `class="btn btn-sm"` + `white-space: nowrap; flex-shrink: 0;` (keeping `.btn-icon` 28x28 strictly for icon-only buttons like `#btn-pin-eye`).
   - **Design & Layout**: Keeps the URL pill and `2078` PIN row cleanly aligned on a single horizontal line.
2. **Fix Mobile Filter Pills Clipping on `390px` Phones (`src/mobile/mobile.css`)**:
   - **Implementation**: Switch `.filter-pills` to `flex-wrap: wrap; gap: 6px;` with compact pill padding (`5px 10px`).
   - **Design & Layout**: All 6 filter pills (`All`, `Videos`, `Images`, `Audio`, `Text`, `Folders`) stay visible on 390px screens with zero right-edge clipping.
3. **Calm First-Launch VPN Banner (`src/renderer/app.js`)**:
   - **Implementation**: Keep Tailscale/ZeroTier adapter status as a subtle compact status chip in Connect/Network instead of a full-width top warning banner unless a connection attempt fails or times out.

### B. BeamStream OBS++ Layout & Design Fixes
1. **Single Primary `Start Stream` Trigger (`apps/beamstream/renderer/index.html`, `style.css`)**:
   - **Implementation**: Remove the duplicate `Start Stream` button from `.view-header` (`Live Stream` top bar), keeping one authoritative `Start Stream` primary button inside the `Transitions & Controls` dock (alongside `Record`, `Save Replay`, `Beam Replay`, `Dual Preview`, `Settings`).
   - **Design & Layout**: Top `.view-header` stays clean with `Live Stream` title, `Standby · 0ms RTT` status badge, `Simple Mode`, and `Copy Viewer URL`.
2. **In-Dock `Pick Capture` Discovery (`apps/beamstream/renderer/index.html`, `app.js`)**:
   - **Implementation**: Add a `+ Capture` / `Sources` quick button inside the `SCENES & SOURCES` dock header that smoothly scrolls `.main-canvas` down to `#sources-grid` (or highlights the Capture Picker card).
   - **Design & Layout**: Preserves the full above-the-fold OBS 3-dock layout (`calc(100vh - 190px)`) while making display/window/emulator selection 1-click obvious.
3. **Scannable Enlarged QR Modal & Viewers Empty State (`apps/beamstream/renderer/index.html`, `app.js`)**:
   - **Implementation**: Make the top-right `qr-mini-card` clickable to open a clean Kanvaz QR + PIN modal (`220x220px` QR), and render the same scannable QR + Copy URL + PIN card inside `#viewers-list` when `0` viewers are connected.
4. **Settings Input Width & Viewer ARIA Accessibility (`apps/beamstream/renderer/index.html`, `apps/beamstream/viewer/index.html`)**:
   - **Implementation**: Widen `#input-lobby-msg` and `#input-post-msg` to `width: min(440px, 100%)` so default text never truncates mid-word. Add `role="group"`, `aria-label`, `aria-pressed`, and `type="button"` across `BeamStream` viewer controls and `BeamDrop` icon buttons.

### C. GOP (Growth, Operations, Product) Priorities
- **Zero-Friction Guest Loop**: Keep guest browser footer + post-stream summary fast and clean with a subtle "Get Desktop App" link.
- **Switching & Distribution**: Add 1-click OBS Scene Collection JSON import, code-sign Windows/macOS installers, and ship `winget`/`scoop`/`brew` packages from `deploy/pkg/`.

---

## 4. BeamStream OBS Studio Parity & #2 Free Competitor Master Plan (Pending)

> Goal: Match or exceed OBS Studio across compositing, overlays, audio DSP, plugins, UI ergonomics, and outputs while keeping BeamStream's zero-cloud LAN/P1-P4/128-viewer moat.

### A. Compositor, Filters & Live Source Parity
- [ ] **Live Webcam, Image, Media Loop & Browser Source Layers**: Capture live `webcam` (`getUserMedia`), `image` (`.png`/`.jpg`/`.webp`/`.gif`), `media` (`.mp4`/`.webm` stingers/loops), and sandboxed **Localhost/CEF Browser Sources** directly inside `SceneCompositor.renderSceneToContext()`.
- [ ] **Real-Time Canvas Filter Execution**: Wire `setSourceFilters()` into live canvas rendering — pixel **Chroma Key** (green/blue screen + spill suppression), **Color LUTs** (`film`, `warm`, `noir`, custom `.cube`), **Crop Rectangles**, and **Vector Masks** (`circle`, `kanvaz`, `rounded`).
- [ ] **Canvas Resize Handles, Rotation & Snap Guides**: Add 8-point resize/rotate handles, `Shift` aspect-ratio lock, smart snap-to-grid/center/edge guides, and a live **Source Inspector Drawer** (edit text, font, colors, opacity, shadow, border radius directly on select).
- [ ] **Nested Scenes & Source Groups**: Embed any Scene inside another Scene as a reusable source, plus collapsible Layer Groups with shared visibility, lock, and transform.
- [ ] **Custom Video Stinger Transitions**: Alpha-channel `.webm`/`.mov` stinger transition files with configurable matte/transition-point timing.

### B. Overlays, Alerts & Creator Widgets (Built-In)
- [ ] **Native Overlay Pack (Zero External Websites Required)**: Built-in draggable widgets for **Now Playing** (Windows SMTC / MPRIS), **Live Viewer Counter**, **LAN RTT / FPS Ticker**, **P1–P4 Controller HUD**, **Live Chat Ticker**, **BRB / Stream Countdown Timer**, and custom `.png`/`.svg` corner watermark/frame uploads.
- [ ] **Local Alert Box & Hotkey Soundboard**: Animated on-screen alert overlays + instant SFX soundboard triggered by hotkeys, viewer events, or `ws://127.0.0.1:5070/ws/game-sdk`.
- [ ] **Dual `16:9` + `9:16` Vertical Canvas**: Simultaneous landscape broadcast + vertical portrait output for instant Reels/Shorts/TikTok clips without re-editing.

### C. UI/UX Design & Studio Ergonomics
- [ ] **Zero-Scroll Locked Studio Viewport + Modal Source Picker**: Move `#sources-grid` into a 1-click `+ Capture` modal/drawer (or empty-canvas prompt) so the main Studio screen stays 100% locked above the fold with zero outer vertical scroll.
- [ ] **Draggable Dock Splitters & Flexible Heights**: Replace fixed `.obs-col { height: 206px }` and static grid columns with draggable horizontal/vertical splitters so creators can resize Program/Preview vs Scenes/Audio/Controls freely on any monitor.
- [ ] **40px Contextual Source Toolbar + Canvas Selection Guides**: Show a slim ribbon above `#program-canvas` when a source is selected (`X/Y/W/H`, `Opacity`, `Font`, `Color`, `Mask`, `Chroma`, `Reset`), plus blue bounding boxes, 8 resize handles, center snap guides, and a `9:16` Safe-Zone overlay.
- [ ] **OBS-Style Segmented dBFS Peak Meters & Track DSP Icon**: Upgrade Audio Mixer sliders with green/yellow/red peak-hold meters, stereo L/R bars, and a per-track `DSP` popover (Noise Suppression, Auto-Ducking, Compressor).
- [ ] **Multiview Grid (2×2 / 3×3 / 4×4)**: Dedicated full-window live scene preview wall for instant 1-click switching during broadcasts.
- [ ] **Right-Click Canvas & Layer Context Menu**: `Transform -> Fit to Screen / Center / Flip`, `Filters`, `Copy/Paste Filters`, `Duplicate`, `Order`, and `Save Source Screenshot`.
- [ ] **Modular Dock Grid, Custom Scrollbars & Theme Engine**: Collapsible/reorderable docks, strictly themed thin `4px–6px` scrollbars everywhere (zero OS native scrollbars), and customizable accent tokens matching BeamDrop's Kanvaz palette.
- [ ] **Viewer Ergonomics (Theater / PiP / Landscape Touchpad)**: Add 1-tap Theater Mode, Picture-in-Picture, translucent landscape phone controller overlay with opacity slider, and live Quality/Latency switcher on `/stream`.

### G. Switch-Over-OBS Differentiators & Resilience
- [ ] **1-Click Full OBS Migration Wizard**: Extend `importObsCollection()` to also import OBS audio levels, hotkeys, transitions, and stingers automatically.
- [ ] **Auto-Scene Switcher & Crash-Safe Session Recovery**: Switch scenes automatically based on active focused game/window title, and auto-restore unsaved scene/recording state after unexpected power loss.
- [ ] **Built-In LAN Speedtest & Preflight Benchmark**: Measure real LAN/Wi-Fi throughput (`Mbps` & jitter) before going live to auto-recommend optimal bitrate/FPS.
- [ ] **Co-Host Split-Screen / Picture-in-Picture**: Allow an approved guest browser or second local PC camera to appear directly inside a Scene layer for remote interviews/co-streams.

### D. Audio DSP & Multi-Track Engine
- [ ] **Per-Source DSP Filter Chain**: RNNoise AI Noise Suppression, Compressor, Limiter, Noise Gate, 3-Band EQ, `+20 dB` Gain Boost, and **Auto-Ducking** (lower Desktop/Game audio automatically when Mic is active).
- [ ] **Audio Monitoring & 6-Track MKV Isolation**: Per-source `Monitor Off / Monitor Only / Monitor & Output` plus separate isolated audio tracks (`Mic`, `Game`, `Music`, `Voice`, `SFX`, `Master`).

### E. Outputs, Virtual Camera & Multi-PC LAN
- [ ] **Virtual Camera Driver**: Expose BeamStream's Program canvas as a system webcam (`BeamStream Virtual Camera`) for Zoom, Discord, Meet, and Teams.
- [ ] **LAN NDI-Style Receiver (`BeamLink`)**: Pull another PC's BeamStream feed over Gigabit/2.5GbE/Tailscale as a native `SceneCompositor` source for capture-card-free 2-PC streaming.
- [ ] **Instant Highlight Auto-Clip (`9:16`) + Auto-Beam**: One hotkey trims `ReplayBuffer` around `/api/stream/markers`, exports vertical/horizontal MP4, and pushes straight to connected phones via BeamDrop.

### F. Plugins, Scripting & Stream Deck Ecosystem
- [ ] **Sandboxed JS Plugin & Overlay SDK (`apps/beamstream/plugins/`)**: Manifest-based local plugins (`plugin.json` with strict CSP + capability permissions) for custom sources, filters, transitions, and docks.
- [ ] **OBS WebSocket v5 Compatibility Bridge**: Expose standard OBS-WS v5 endpoints (`GetSceneList`, `SetCurrentProgramScene`, `ToggleRecord`, `SaveReplayBuffer`) alongside `Beam MCP (:5080)` so Elgato Stream Deck, Touch Portal, and Streamer.bot work out of the box.
