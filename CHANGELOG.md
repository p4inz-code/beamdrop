# Changelog

All notable changes to **Beam Suite** (`BeamDrop`, `BeamStream`, `Beam Launcher`) are documented in this file.

## [Unreleased] - BeamStream OBS++ & Hardening Refinement

### Added & Improved
- **BeamStream Interactive Canvas, OBS `.json` Importer & Remux Browser (`apps/beamstream/`)**: Added pointer drag-to-move `setSourceTransform` on the Program canvas, `importObsCollection` for OBS Scene Collection `.json` files, in-app `Videos\BeamStream` recordings browser (`Remux .mp4`, `Beam`, `Folder`), click-to-enlarge QR modal, single `Start Stream` CTA, `+ Cap` quick capture jump, and 1-line `Copy Link`/`New PIN` + wrapped mobile filter pills in `BeamDrop`.
- **BeamStream OBS++ Categorized Settings & Responsive UI (`apps/beamstream/renderer/`)**: Added an OBS-style left category sidebar (`All Categories`, `General & Lobby`, `Output & Recording`, `Preflight & Support`), live search filter, `.hidden` grid fix so all 3 bottom docks (`Scenes & Sources`, `Audio Mixer`, `Transitions & Controls`) + Status Bar fit above the fold on launch, and responsive breakpoints (`<= 1020px` width / `<= 680px` height).
- **BeamStream & BeamDrop Security + Error Hardening (`apps/beamstream/`, `src/`)**: Added per-viewer WebSocket message (`240/s`) and chat (`5/4s`) rate limiting, `__proto__` sanitization on JSON & WebRTC signaling, 25s WS heartbeat to reclaim dropped viewer slots, FFmpeg `-` argument-smuggling guards, Electron `will-navigate`/`window-open` locking, `5070..5079` sequential port fallback, and parallel Mesh peer health probing.
- **5-Persona E2E & Adversarial Proof Suites (`tests/v700_personas_e2e.test.js`, `tests/v710_hardening_stream_drop.test.js`)**: Verified Live Streamer, Teacher, Co-Op Gamer, Video Editor, and Airgap Privacy workflows plus WS flood, prototype pollution, PIN lockout, and upload fuzzing tests.

## [6.0.0] - 2026-12-25

### Added & Improved
- **Crash-Safe Studio Persistence (`src/shared/studio-store.js`)**: Added dual-engine storage with `fsync`-backed atomic JSON writes, `.bak` corruption recovery, symlink guards, schema migration, and optional `node:sqlite` WAL mode across `BeamGate`, `BeamKVM`, and `BeamDailies`.
- **Tamper-Evident Audit Log & Studio Roles (`src/shared/audit-log.js`)**: Added Ed25519 studio identity keys, 4 role tiers (`Admin`, `Lead`, `Artist`, `Guest`), and an append-only SHA-256 hash-chained `.jsonl` log with signed checkpoints.
- **NDA Airgap Compliance Proof (`apps/beamgate/engine.js`)**: Added `exportComplianceReport` and `verifyComplianceReport` to prove zero non-LAN egress with SHA-256 and Ed25519 verification.
- **Signed BeamKVM HID & 10GbE Chunk Manifests (`apps/beamkvm/engine.js`, `native/beam-core/src/main.rs`)**: Added Ed25519 packet verification, sequence replay protection, cursor edge-crossing, and Windows `\\?\` long-path + `xxHash64` chunk manifests.
- **Headless NAS Daemon, DCC Hooks & Kanvaz Parity (`bin/beam.js`, `deploy/`, `src/shared/ipc-helpers.js`)**: Added `beam serve --headless`, `beam audit verify`, Docker/systemd recipes, Winget/Scoop/Homebrew manifest templates, unified Kanvaz CSS tokens, and shared IPC helpers.

## [5.4.0] - 2026-12-21

### Added & Improved
- **Desktop UI Controls for All Pro Features**: Wired Auto-Lock Watch & Changelist creation into **BeamLock**, Remote HID & LAN PCM Audio toggles into **BeamKVM**, and 1-click `x25519` WireGuard Mesh Config generation into **BeamGate**.
- **Suite Flywheel (`BeamStream -> BeamDrop`)**: Added 1-click **Beam Replay** in BeamStream Studio Mode to hand off saved Instant Replays/Recordings straight into BeamDrop.

## [5.3.0] - 2026-12-21

### Added & Improved
- **OBS-Level BeamStream Studio Mode (`apps/beamstream/`)**: Added `SceneCompositor` (`60fps` canvas mixer, `Cut`/`Fade` transitions, source visibility/lock/Z-order), `AudioMixer` (Desktop + Mic WebAudio DSP with `-1 dBFS` limiter & VU meters), crash-safe incremental recording, bounded-RAM 60s `ReplayBuffer`, and live Stats Dock.
- **BeamDailies Pro (`apps/beamdailies/`)**: Added `.cube` 3D LUT validation (`LUT_3D_SIZE 2..65`), frame-accurate pen/arrow/rect annotations (`/api/annotations`), and LAN multi-node GPU worker registration.
- **BeamLock Pro (`apps/beamlock/`)**: Added named Changelists & Shelve snapshots, `fs.watch` Auto-Lock watcher for binary studio assets, and `/api/dcc/status` bridge for Unreal/Blender/Resolve.
- **BeamDrop 4 MB Delta Sync (`src/shared/delta-sync.js`)**: Block-level SHA-256 hashing and changed-block diffing with symlink rejection.
- **BeamKVM Pro & BeamGate Pro (`apps/beamkvm/`, `apps/beamgate/`)**: Added HID edge hysteresis + `250ms` dead-man key release + OS privilege combo blocking, VBAN-class PCM audio jitter clamp (`4..40ms`), `x25519` WireGuard mesh config generator, and fleet policy broadcast.
- **Shared P4inz UI Kit & RCA Static Audits (`src/shared/ui-kit/`, `scripts/deep-audit.js`)**: Unified custom faders, custom scrollbars across all 6 apps (Rules 14–20), and Red/Blue/Purple sandbox security suites.

## [5.0.0] - 2026-12-19

### Added & Improved
- **Unified Beam Launcher, Beam Doctor, `beam` CLI & Localhost MCP (`apps/launcher/`, `src/shared/doctor.js`, `bin/beam.js`, `src/mcp/server.js`)**: ArtCraft-style Studio Hub launching **BeamDrop** (`--beamdrop`), **BeamStream** (`--beamstream`), and **Beam Launcher** (`--launcher`), running 5-point **Beam Doctor** pre-flight checks, exporting zero-secret `beam-studio-profile.json`, and running a Bearer-protected, DNS-rebinding/CSRF-hardened dual-mode MCP server (`stdio` + `127.0.0.1:5080..5089`).
- **Hybrid Rust Sidecar Core, `.mhl` & `.csv` Manifests (`native/beam-core/`, `src/shared/native-core.js`)**: Streaming `xxHash64` + `SHA-256` verification with app-owned sidecar SHA-256 integrity checks, seamless Node fallback, XML-escaped `.mhl` Media Hash Lists, and formula-neutralized `.csv` proof-of-delivery exports.
- **Custom P4inz File & Folder Picker (`src/shared/file-picker/`)**: Embedded Kanvaz modal replacing native OS open dialogs with `Ctrl+L` path bar (`Z:\` / `\\NAS\Share`), Quick Places, async paginated `readdir` (`2,000`/page), symlink/junction skipping, and `+ Folder`.
- **TrueNAS SCALE, Unraid & Scoop Templates (`packaging/`)**: Added CGNAT-safe Tailscale/host-network NAS templates and updated `docs/guide.html` + `docs/llms-full.txt`.

## [4.2.0] - 2026-12-18

### Added & Improved
- **Kanvaz Precision Studio Redesign (`src/renderer/style.css`, `apps/beamstream/renderer/style.css`, `src/mobile/mobile.css`)**: Applied asymmetrical `2px 10px 10px 10px` registration corners, deep Obsidian surfaces (`#07080c`), Cobalt Blue (`#3b82f6`) for **BeamDrop**, Emerald Mint (`#10b981`) for **BeamStream**, tick-scale progress tracks, and Kinoz dark matte mobile cards.
- **30 Auto-Detected Emulators (`apps/beamstream/sources.js`)**: Added **MuMu Player**, **MSI App Player**, **MEmu**, **GameLoop**, **Waydroid**, and **Genymotion** alongside BlueStacks, LDPlayer, Nox, PCSX2, Dolphin, RPCS3, Ryujinx, and RetroArch.
- **Non-Vibe-Coded Website Cards (`docs/assets/css/site.css`, `docs/index.html`, `docs/beamstream.html`)**: Upgraded Bento grids to detached Kanvaz architectural index cards with registration corner accents and non-pill sharp-corner buttons.
- **Unique Audit Gates (`scripts/deep-audit.js`, `docs/specs/PROJECT_AUDIT_RULES.md`)**: Added **Rule 14 (CSS Anti-Vibe-Code & Registration-Corner Audit)** and **Rule 15 (DOM-to-Preload IPC Contract Audit)**.

## [4.1.3] - 2026-12-18

### Added & Improved
- **True Beam Suite Setup Wizard & Distinct Icons (`src/installer/index.html`, `src/main.js`, `build/`)**: Added a 3-way app selector right on Step 1 (**Both Apps (Suite)**, **BeamDrop**, **BeamStream**), created distinct icons for **BeamDrop**, **BeamStream** (`beamstream-icon.ico`), **Suite Installer** (`installer-suite-icon.ico`), and **Portable** (`portable-icon.ico`), wired `BeamDrop.exe --beamstream` runtime launch + `BeamStream.lnk` shortcuts, and removed leftover `3.0.0`/`3.2.0` strings.
- **Unified Beam Ecosystem Website (`docs/`)**: Added structured **Apps** and **Guides** dropdowns with cursor hover-bridge, mobile navigation drawer, **Download Center** with Phone/Tablet detection + simplified **Which Build Should I Pick?** table + in-place upgrade note, and revamped **Donate** & **Free Forever** studio pages.

## [4.1.2] - 2026-12-18

### Fixed & Improved
- **Dropdown Layering & Tooltip Overlap (`src/renderer/style.css`, `apps/beamstream/renderer/style.css`)**: Fixed `.titlebar`, `.custom-select.open`, `.custom-select-menu`, and `.modal` `z-index` hierarchy so topbar dropdowns render cleanly above main-canvas selectors while full-screen modals stay on top, and suppressed hover tooltips while a dropdown is open.
- **Installer Repair & Relaunch Flow (`src/main.js`)**: In-app **Install Now** / **Install on Quit** now pass `--relaunch --wait-pid=<pid>` so the Setup installer waits for the old process to exit, lets you press **Repair & Update** cleanly without skipping, and relaunches `BeamDrop.exe` afterward.
- **Mink-Style Downloads Page & More by P4inz (`docs/downloads.html`, `src/renderer/index.html`, `apps/beamstream/renderer/index.html`)**: Added a 3-card download grid (`Setup file`, `Portable`, `Docker / Checksums`), unsigned binary notice, verification guide, and curated links to **BeamStream**, **Kanvaz**, **OutlineDesk**, and **Kinoz**.

## [4.1.1] - 2026-12-18

### Added & Improved
- **BeamStream 3 Modes, Smart Layout & Phone Controllers (`apps/beamstream/`)**: Added **Game & Emulators**, **Movies / Watch**, and **Screen Cast** modes, Smart Layout Sync (`MAME`/`Flycast` -> `arcade`, racing -> `racing`), **Phone Haptic Rumble** (`navigator.vibrate`, clamped `10..400 ms`), **Pass-the-Controller (`Request Turn`)** with input zeroing on handoff, **Instant Snapshots** (`/api/stream/snapshot`), and **Auto-Bitrate Guard** on RTT spikes.
- **Kanvaz-Grade Borders, Drop Shadows & Contrast (`src/renderer/style.css`, `apps/beamstream/renderer/style.css`, `src/mobile/mobile.css`)**: Strengthened light and dark theme border contrast, added layered `--shadow-sm`/`--shadow-md` button and card elevation, and polished the two-column Settings workspace.
- **More from P4inz Interactive Labs (`docs/downloads.html`, `src/renderer/index.html`)**: Added a curated directory featuring **BeamStream**, **Kanvaz**, **Kinoz**, and **atharvapatil.tech**.

### Fixed
- **Auto-Updater & Relaunch (`src/main.js`, `src/updater.js`, `src/installer/engine.js`, `scripts/build-custom-installer.js`)**: Validated downloaded installer paths, launched installers detached with `--auto-update --relaunch --wait-pid=<pid>` before quitting so `resources\app.asar` is unlocked, and relaunched `BeamDrop.exe` automatically after upgrading.
- **Fast-Close Download Auto-Expire (`src/server.js`)**: Ensured `maxDownloads` / `oneTimeShare` cleanup triggers when all `totalSize` bytes are sent even if `Connection: close` closes the socket before `stream.on('end')`.

## [4.1.0] - 2026-12-18

### Added & Hardened
- **BeamStream Emulator Auto-Detection (`apps/beamstream/sources.js`, `apps/beamstream/renderer/`)**: Added automatic window detection and an **Emulators** filter across 24 emulators (`RetroArch`, `Dolphin`, `PCSX2`, `RPCS3`, `PPSSPP`, `BlueStacks`, `LDPlayer`, `Nox`, `Ryujinx`, `Cemu`, `MAME`, `Citra`, `Yuzu`, `Xemu`, `DuckStation`, `mGBA`, `Vita3K`, `Flycast`, `Mesen`, `Snes9x`, `MelonDS`, `DeSmuME`, `Project64`, `Xenia`).
- **3-Tier Automatic Streaming Fallbacks (`apps/beamstream/renderer/app.js`, `apps/beamstream/server.js`, `apps/beamstream/viewer/`)**: Automatic System Audio -> Video-Only fallback, blank/`0x0` Window -> Primary Display fallback, and 4.5s WebRTC -> JPEG frame fallback (`/api/host/frame` -> `/api/stream/frame`).
- **Chromeless TV & OBS Mode (`apps/beamstream/viewer/`)**: Added `/stream?hud=0` to hide HUD badges and controls for smart-TV playback and OBS Browser Source overlays.
- **Zero-Trust Security Hardening (`apps/beamstream/server.js`, `apps/beamstream/input-bridge.js`)**: Enforced token-IP binding, instant token revocation on viewer kick, JPEG SOI magic-byte validation (`400`/`413` caps), exclusive `P1`-`P4` slot ownership, strict CSP + `nosniff` headers on `/stream`, and fixed-length `InputBridge` tuple padding.
- **Website Architecture & UI/UX Polish (`docs/`)**: Organized `docs/` into `assets/` (`css/`, `js/`, `media/`), `screenshots/`, and `specs/`, fixed layout/CSS framing, and docked the shortcut island cleanly below `1560px`.

## [4.0.2] - 2026-12-17

### Fixed
- **Accent Color Swatches under Strict CSP (`src/renderer/index.html`, `src/renderer/style.css`, `src/renderer/app.js`)**: Moved swatch colors and accent theme variables from inline `style` attributes to CSS `[data-accent]` rules so all five color swatches render in both dark and light themes.
- **Transfer ETA and Byte Progress Guard (`src/renderer/app.js`)**: Added safe fallback math for `receivedBytes` and `etaSec` so active transfers never display `ETA undefineds` or `0 B` when partial updates arrive.
- **Categorized & Searchable Settings (`src/renderer/`)**: Added live search and six category tabs (`All`, `Appearance`, `Privacy & OBS`, `Creators`, `Transfers`, `System`), plus Accent Color and Interface Density settings.
- **BeamStream Security & Companion Updates (`apps/beamstream/`)**: Added WebSocket origin checks, 10-minute pairing token expiry, and strict HTTP headers.

## [4.0.1] - 2026-12-13

### Fixed
- Updated Settings modal layout, OBS/screenshot capture controls, QR/PIN eye toggle, and website UI consistency.

## [4.0.0] - 2026-12-10 - Security Hard-Gate, Collect Mode, Logging Overhaul & Docker NAS

### Security & Diagnostics
- **7-Suite Security Hard-Gate (`tests/security_hardgate.test.js`)**: Verified Windows directory junction / symlink escape immunity in `/api/zip`, zero shell `exec()` / `shell: true` command-injection audit, strict Electron Sandbox & CSP audit, Slowloris header timeout & DoS caps, `AppUpdater` Airgap zero-egress enforcement, `SHA256SUMS` tamper rejection, and CRLF header sanitization.
- **Error Logging & Secret Redaction (`src/logger.js`, `src/main.js`, `src/renderer/app.js`)**: Expanded `DiagnosticsLogger` to 250 lines + stack-trace `logError`, added `redactSecrets()` for PINs/tokens/Wi-Fi passwords, and added renderer error/rejection forwarding.
- **XSS Hardening (`src/renderer/app.js`)**: Replaced dynamic banner `innerHTML` with `createElement` + `textContent`.

### New Features & Ecosystem
- **Collect Mode & N-Time Auto-Expire (`src/server.js`, `src/settings.js`)**: Receive-only submissions inbox (`Submissions/<DeviceName>/`) that hides host files from guests, plus per-item `downloadCount` and `1x` / `5x` / `Unlimited` auto-removal.
- **Multi-Category Presets (`src/main.js`, `src/renderer/`)**: Added **Gamers & Mods**, **Students & Class**, and **Developers & APK** presets alongside Streamer, Photographer, and Speaker.
- **Mobile Web UI Polish (`src/mobile/mobile.css`)**: Unified accent tokens, `100dvh` viewport sizing, `16px` coarse-pointer inputs, hidden filter scrollbars, and `<= 420px` topbar fit.
- **Headless Docker / NAS (`Dockerfile`, `docker-compose.yml`)**: Ready-to-run Alpine container for Unraid, Synology, TrueNAS, and Raspberry Pi.

## [3.4.0] - 2026-12-10 - In-App Creator Guide, Case Studies, Fresh Promo Video & UX Polish

### Added & Fixed
- **Upgraded In-App Guide (`src/renderer/index.html`, `src/renderer/app.js`)**: Added a dedicated **Creator & Pro** tab explaining Capture Shield, OBS Browser Dock, Replay Auto-Beam, Custom Slugs, Creator Links, ADB USB Turbo, QoS Limiter, and Portable Mode; added `Ctrl+Shift+B` to the Shortcuts grid; synced About version dynamically; and fixed the drag-overlay file cap label to `256 GB`.
- **Expanded Visual Guide & Case Studies (`docs/index.html`, `docs/llms.txt`)**: Added 4 real-world playbooks (Streamers & Video Editors, Photographers & Filmmakers, Speakers & Musicians, Airgap & Portable Labs) plus step-by-step OBS Dock, ADB USB Turbo, and WebCrypto SHA-256 setup tables.
- **Re-Recorded App Media (`docs/beamdrop-promo.mp4`, `docs/screenshots/`)**: Recorded fresh Desktop, Mobile, and 1280x720 H.264 walkthrough video directly from the live app.

## [3.3.0] - 2026-12-10 - Creator Presets, Custom Slugs, Profile Links & OBS Browser Dock

### Added
- **Custom Local URL Slugs (`src/server.js`, `src/settings.js`, `src/main.js`)**: Host a clean room slug such as `/live`, `/dailies`, or `/stage` with automatic reservation protection against `/api`, `/ws`, and `/dock`.
- **Creator Profile Links (`src/settings.js`, `src/mobile/`, `src/renderer/`)**: Pin up to 4 verified `https://` profile/social links on the guest mobile page alongside your custom Room Title and `Powered by BeamDrop by p4inz-code`.
- **Safe OBS Browser Dock (`GET /dock`, `GET /api/dock`)**: Localhost-only status widget for OBS Studio showing active guests, shared items, transfers, and Capture Shield state with zero LAN IP, PIN, or file names exposed.
- **1-Click Creator Presets & OBS Replay Linker (`src/main.js`, `src/renderer/`)**: Apply **Streamer & Editor**, **Photographer & Film**, or **Speaker & Musician** setups in one click.
- **Plain-English Settings Explanations (`src/renderer/index.html`, `docs/index.html`)**: Added concise inline setting descriptions in the Settings modal and a full Settings Reference table in the Visual Guide.

## [3.2.0] - 2026-12-10 - Capture Shield, Auto-Repair, 12-Language i18n & Power Features

### Security & Auto-Repair
- **Capture Shield (`setContentProtection`)**: Engaging **Panic Lock**, **Hide IP**, or **Streamer Mode** turns screen captures, OBS/Discord streams, and screenshots of BeamDrop pure black while your local monitor stays readable, paired with a `Capture Shield: ON` header indicator.
- **Auto-Repair & Update Reliability**: Added Registry `InstallLocation` + `DisplayVersion` and PE `ProductVersion` detection, PID-scoped process shutdown (`Id -ne process.pid`), 5-step `EBUSY`/`EPERM`/`EACCES` copy retries with `.bak` fallback, stale file cleanup preserving `%APPDATA%\beamdrop`, a detailed Installer Step 4 post-repair receipt, and a one-time post-update launch banner.

### Global i18n, Speed & Creator Features
- **12-Language Global i18n (Settings Excluded)**: Full Desktop & Mobile translations for `en`, `es`, `hi`, `ar` (RTL), `fr`, `de`, `pt`, `ja`, `ko`, `zh`, `ru`, and `id` with a prominent custom header switcher synced to mobile, keeping Settings and core technical terms in English.
- **Reboot-Proof Persistent Upload Resume**: Sidecar `.meta.json` checkpoints preserve interrupted chunked uploads across restarts and clean up only expired or invalid temp files.
- **Wi-Fi QoS Speed Limiter, ADB USB Turbo & Portable Mode**: Added `Unlimited` / `25 MB/s` / `10 MB/s` stream throttling, 1-click `adb reverse` wired Android mode, and `--portable` / `portable.flag` `./data` storage.
- **Host "Push Now" Broadcast, WebCrypto SHA-256 & Creator Footer**: Push files directly to connected Room Mode phones, verify downloads in-browser with WebCrypto SHA-256 on secure contexts, and set a custom Room/Event title above the `Powered by BeamDrop by p4inz-code` mobile footer.

## [3.1.6] - 2026-12-10

### Added & Fixed
- **Added: Target Version Picker in Software Update (`src/updater.js`, `src/renderer/`).** Choose **Next Step** or any newer release version directly inside the update dialog instead of jumping only to latest.
- **Fixed: Visual Guide opens reliably offline and online (`docs/index.html`, `src/main.js`).** Enabled GitHub Pages on `/docs`, bundled `docs/index.html` into the app so **Visual Guide** works offline via `app:open-guide`, and redesigned the guide in a clean editorial layout with system download instructions.

## [3.1.5] - 2026-12-10

### Fixed
- **Fixed: Release workflow changelog parsing and Windows Setup `.exe` black screen.** Passed `VER` cleanly into the Node release-notes extractor in `.github/workflows/release.yml` alongside the software-GPU compositing fix for Windows `--installer-mode`.

## [3.1.4] - 2026-12-10

### Fixed
- **Fixed: Windows Setup `.exe` could open to a solid black screen (`src/main.js`).** When launching the custom setup wizard from a temporary NSIS extraction directory, Chromium's hardware GPU surface could stall before the first paint. Installer mode now disables hardware GPU acceleration before `app.whenReady()`, keeps the window hidden until `ready-to-show` (with a 1.2s fallback reveal), and retries `loadFile` if initial load fails.

## [3.1.3] - 2026-12-10

### Auto-Updater Button & Installer Auto-Repair Fixes
- **Updater Fallback Asset Promotion (`src/updater.js`, `src/renderer/app.js`)**: Promoted `buildFallbackAssets()` into `release.installer` when a GitHub Release exists before CI attaches binary assets, ensuring **Download Update** stays visible and functional.
- **Custom Installer Auto-Repair & Update (`src/installer/engine.js`, `src/installer/index.html`, `src/main.js`)**: Added `detectExistingInstall()` to automatically detect older versions (`v3.0.0`, etc.), close running `BeamDrop.exe` instances cleanly, preserve user settings, and switch the setup wizard to **Repair & Update** mode.

## [3.1.2] - 2026-12-10

### Red Team Security & Live Claim-Proof Hardening
- **Upload Header & Symlink Safety (`src/server.js`)**: Guarded `decodeURIComponent` on `x-filename` against malformed `URIError` payloads and added `lstat` symbolic-link refusal before `/api/upload/single` disk writes.
- **Executable Caution Badge (`src/renderer/app.js`, `src/mobile/mobile.js`)**: Rendered `.risky-badge` (`Executable`) directly on Desktop gallery cards and Mobile file cards for `.ps1`/`.exe`/`.bat`/`.sh`/`.dmg` items.
- **Live E2E & Red Team Proofs**: Verified real WebSocket disconnect -> `Polling (3s)` HTTP fallback picking up new files, `Burn 60s` secret masking + `Reveal`, `panicLock()` live socket termination (`1008`) + replay rejection, and `501` VLC fallback without FFmpeg.

## [3.1.1] - 2026-12-10

### Custom Non-OS Controls & Bug Bounty Fixes
- **Zero OS-Native Form Controls (`P4INZ_RULES.md`)**: Replaced all native `<select>` menus on Desktop (`#dd-locale`, `#dd-share-expiry`, `#dd-duplicate-policy`) and Mobile (`#video-quality-seg`) with custom BeamDrop controls.
- **Custom Checkboxes & Hover Tooltips**: Styled every checkbox (`appearance: none`) across Desktop, Mobile, and the Windows installer, and added a custom `.bd-tooltip` layer that replaces native browser `title` hover hints.
- **CSP & Menu Overlap Fixes**: Moved remaining inline mobile banner styles into `src/mobile/mobile.css` and ensured opening one custom dropdown closes any other open menu.

## [3.1.0] - 2026-12-10

### Resilience, Fallbacks, Safety & SaaS Polish
- **Security & Privacy Controls**: **Privacy Eye (`Eye`/`EyeOff`)** reveal toggles for PIN, QR code veil, Server URL, and clipboard secrets; **Auto-Mask on Window Blur**; **1-Click Panic Lock** (revokes all sessions + rotates `pin` & `qrSecret`); **Clipboard Auto-Burn (60s)**; prototype-pollution sanitization on JSON/settings; and executable/script risk tagging (`isRisky`).
- **Zero-Dead-End Fallbacks**: WebSocket -> `3s` visibility-aware **HTTP Polling Fallback** (`Live` / `Polling (3s)` pill); **3-Tier FFmpeg Video Cascade** (`NVENC`/`QSV`/`AMF` -> `libx264` -> `copy` -> `502` VLC fallback); **Adaptive Chunk Upload** (`4x 8MB` -> `1x 2MB` step-down + `POST /api/upload/single` fallback + **1-Tap Retry Failed**); and **Sequential Port Fallback** (`port + 1 .. port + 9`).
- **Convenience & Custom SaaS UI**: Cached `320px` thumbnails (`/api/thumb/:id`), **Android PWA Share Target (`manifest.json` + auth-safe `sw.js`)**, **Global Hotkey (`Ctrl+Shift+B`)**, path-validated Electron **`startDrag` Outbound Drag**, **`?instant=1`** single-file auto-open, **SHA-256 Duplicate Guard** (`rename`/`skip`/`overwrite`), **Pre-Flight Network Doctor** + **Multi-IP Switcher**, `tabular-nums` typography, animated progress sheen, **Quiet In-Rail Auto-Updater**, **Speed Receipt**, and **"Powered by BeamDrop"** guest footer.
- **Verification**: `12/12` unit/security tests, `4/4` Playwright E2E suites, and `4/4` Red/Blue Team & ~1,000-case stress/fuzz suites passing.

## [3.0.0] - 2026-12-09

### Full 21-Persona Upgrade
- **Security & Room Controls**: `HttpOnly; SameSite=Strict` cookie-backed media/download URLs (keeping `?token=` fallback for `Open in VLC`), **Read-Only Room Mode** (blocks phone uploads & clipboard writes), **QR-Only Mode** (`disablePin`), **Share Expiry** (`15m` / `60m` / `Never`), **1-Click Ephemeral Session**, **Offline Airgap Mode**, and **Streamer Safe Mode**.
- **Hardware Transcoding, Clipboard & CLI**: FFmpeg encoder probe (`h264_nvenc` -> `h264_qsv` -> `h264_amf` -> `libx264`) with `Original` | `1080p` | `720p` stream quality selector, global `Ctrl+V` screenshot/image paste beam, and terminal ASCII QR (`beamdrop send <path>`).
- **Mobile Player & Folder Upgrades**: Audio **Playlist (`Prev`/`Next` + auto-advance)**, **Tap-to-Zoom Photo Lightbox**, and **Upload Folder (`webkitdirectory`)**.
- **PC-to-PC Radar & Two-Way Watch Sync**: `_beamdrop._tcp` mDNS LAN peer discovery (`Nearby PCs`) + **Two-Way Watch Folder Sync** with `(1)` safe collision renaming.
- **Accessibility, Performance, i18n & Ecosystem**: Roving arrow-key card navigation, screen-reader live region, **Low-Memory Mode**, Linux `ufw`/`firewalld` hint, `en`/`es`/`hi`/`ar` (`RTL`) i18n, `winget` & `brew` manifests, and headless E2E in CI.

## [2.1.0] - 2026-12-07

### Minimal SaaS Desktop Redesign
- **Minimal SaaS UI & Tokens (`src/renderer/style.css`, `index.html`)**: Ported the clean Operate-mode SaaS color palette (`#09090b` / `#0e0e11` / `#0b0b0d`), borderless `Shared Files` view header, soft translucent filter pills, `8px` card surfaces, and subtle hover elevation in both Dark and Light themes.
- **Sliding Sidebar Indicator & Motion (`src/renderer/app.js`)**: Added `#nav-indicator` tracking the active rail item (`220ms cubic-bezier(0.2, 0, 0, 1)`), `0.97` tactile button press scale, and full `@media (prefers-reduced-motion: reduce)` support.

## [2.0.2] - 2026-12-06

### Auto-Updater Fallback, Privacy Mode & Expanded Settings
- **Multi-Tier Auto-Updater Fallback (`src/updater.js`)**: Falls back to `github.com/.../releases/latest` redirect tag resolution when `api.github.com` is rate-limited (`403`/`429`), normalizes dot/space asset names in `SHA256SUMS` verification, tries secondary mirrors (`portable` `.exe` / `.zip`) on download failure, and surfaces an **Open Release Page** button in the updater modal.
- **Hide IP (Privacy Mode)**: Added `#btn-hide-ip` in the titlebar and Settings (`hideIp`) to mask local IP addresses in the URL bar, QR modal, interface selector, and connected devices list during screen sharing or screenshots.
- **Expanded & Grouped Settings (`src/settings.js`)**: Organized Settings into 4 sections (`Interface & Privacy`, `Network & Security`, `Transfers & Watch Folder`, `System & Updates`) and added persisted `defaultShareLayout` (`Grid` | `List`), `deviceName`, `minimizeToTray`, `notifyOnComplete`, and **Reset Defaults**.

## [2.0.1] - 2026-12-06

### Custom Installer, Audit Fixes & CI Packaging
- **Custom 4-Step Windows Setup Wizard (`BeamDrop Setup 2.0.1.exe`)**: Added Option B dark architectural installer UI (`src/installer/`) with folder picker, Explorer `"Send with BeamDrop"` toggle, Desktop/Start Menu shortcuts, sign-in auto-start, firewall option, progress log, `EBUSY` safe retry, and `Uninstall.cmd`.
- **Audit & Reliability Fixes**: Fixed Wi-Fi QR persistence across background `event:state` ticks, added `/api/zip?all=1` for mobile `Download All (.ZIP)`, hardened Watch Folder against partial-copy races, updated `docs/beamdrop-promo.mp4` Scene 2 to `v2.0.0` screenshots, and wired CI (`release.yml`) to build the Option B installer on `windows-latest`.
- **Documentation**: Added custom architectural divider SVG (`docs/divider.svg`) and plain-writing pass in `README.md`.

## [2.0.0] - 2026-12-05

### Major Limits & Versatility
- **256 GB Per-File Limit & 128-Device Room Mode**: Raised maximum file transfer size to **256 GB**, concurrent device sessions to **128**, concurrent uploads to **32**, clipboard history to **200**, and text/code preview cap to **2 MB**.
- **Auto-Beam Watch Folder (`watchDir`)**: Choose any local folder in Settings; new files saved into it are automatically staged and pushed live to connected phones.
- **Wi-Fi Join QR Code**: Toggle between **BeamDrop QR** and **Wi-Fi Join QR** in **Connect** so guests can join your PC's Hotspot Wi-Fi in one scan.
- **Windows Explorer "Send with BeamDrop" Context Menu**: Per-user (`HKCU`) right-click menu toggle in Settings (no admin rights required).
- **Mobile 1-Tap "Download All (.ZIP)" & Apple/Notion/Kanvaz UI Polish**: Added translucent glass titlebar, floating modal depth, and 1-tap full-batch `.zip` download on Mobile.

## [1.6.0] - 2026-12-05

### Versatility, Clarity & Guide
- **One-Time Share (`oneTimeShare`)**: Optional toggle under **Connect** that automatically removes a shared file from the list once a connected phone finishes downloading it.
- **Full-Window Drag Overlay & Tabbed Guide**: Added a clear full-window drop overlay across all views, contextual micro-copy on `Connect` and `Text & Links`, and a 3-tab **BeamDrop Guide & About** modal (**How It Works** | **Troubleshooting** | **Shortcuts & About**).
- **Audio & Text Filter Pills (PC & Mobile) + Mobile Camera Upload**: Added `Audio` and `Text` category pills on both PC and Mobile, plus a 1-tap **Camera** quick-capture upload button on the Mobile **Send** tab.
- **Interactive Visual Guide (`docs/index.html`) & FAQ**: Added a zero-dependency dark-mode guide explaining BeamDrop's architecture, 64 GB chunk engine, Room Mode, USB tethering, and security model.

## [1.5.3] - 2026-11-27

### Fixes & Smoothness
- **Fixed Clear History in Transfers (`btn-clear-transfers` & `pipeWithTracking`)**: Aborted or closed phone downloads now emit `cancelled` instead of staying stuck as `active`, and **Clear History** clears all completed, cancelled, error, and stale transfers immediately.
- **SaaS-Smooth View & Modal Transitions**: Fixed `.view.active` animation selector in `style.css` and upgraded view/modal entrance easing (`cubic-bezier(0.16, 1, 0.3, 1)`).
- **Desktop Interactive E2E Suite**: Added end-to-end Playwright coverage for Transfers **Clear History**, System Wellbeing modal & backdrop close, Settings, About, and Software Update modals.

## [1.5.2] - 2026-11-27

### Performance, Contrast & Legal Polish
- **Backend Performance & Long Paths**: Parallelized `pruneMissingSharedItems()` with `Promise.all()`, standardized `toLongPath()` and `1 MB` `highWaterMark` streams across full & `206 Range` downloads, and throttled transfer list DOM updates (`120ms`).
- **Smooth Controls & High-Contrast Readability**: Added click-outside-to-close on all PC & Mobile modals, disabled browser link/image drag-ghosting (`-webkit-user-drag: none`), and darkened Light/Dark muted text and borders for crisp legibility.
- **Legal, Developer Info & Privacy Alignment**: Expanded the **About** modal with full copyright, developer links (`atharvapatil.tech`), Security, Privacy, License, and Third-Party Notices links, and updated `PRIVACY.md` to accurately disclose the optional GitHub Releases update check.

## [1.5.1] - 2026-11-27

### Wellbeing, Updater & Architectural UI
- **Real-Time Backend Wellbeing (`getWellbeingReport()` / `/api/wellbeing`)**: Clickable titlebar status (**Active**, **Secured**, **Connected · N**, **Check Firewall**, **Low Disk**) opens the live **System Wellbeing** modal inspecting Server, LAN/Firewall, Save Folder free space & writability (`statfs`), Upload pipeline, mDNS/FFmpeg, and RSS memory.
- **Polished Software Update UI**: Fixed a null-element reference in `runUpdateCheck()`, added version transition & size pills, `SHA-256 Verified` badge, live ETA (`s left`), `Cancel` recovery, and `Releases` fallback link.
- **Sharp Architectural UI**: Replaced rounded/beveled cards and `999px` pills with crisp `2px–4px` geometry, deeper monochrome surfaces (`#080809` / `#101012` / `#232327`), and plain `Active` / `Secured` / `Connected` status labels.

## [1.5.0] - 2026-11-27

### Setup, Bridge & Media
- **Inline Firewall & Network Health Banner**: Automatically surfaces a 1-click **Fix Firewall** / **Hotspot** prompt when the local LAN probe detects blocked ports.
- **Room / Event Mode (`64` Devices)**: Increased concurrent session limit from 32 to **64**, with an optional **Room Mode (PIN auto-accept)** toggle under **Connect**.
- **USB Tethering Priority (`src/network.js`)**: Automatically ranks Android/iPhone USB-tethered adapters (`192.168.42.x`, `172.20.10.x`, RNDIS) above Wi-Fi for Gigabit wired browser transfers.
- **Subtitle Auto-Attach (`.srt` / `.vtt`)**: Automatically pairs matching `.vtt` or `.srt` files next to shared videos, converts `.srt` to WebVTT on the fly, and attaches them in both PC and Mobile players.
- **Clear Shared List on Quit & Single-Instance Open-With**: Added `clearOnQuit` in Settings and `second-instance` CLI/file argument handling so launching with file paths adds them directly to the running window.
- **Official Lucide Icons & Linear Motion**: Replaced all inline UI icons with official ISC/MIT Lucide SVGs (`stroke-linecap="round"`), fixed the Help/About `?` dot, added subtle linear UI animations, and tracked `build/icon.png` + `build/icon.svg`.

## [1.4.2] - 2026-11-27

### Interface & In-App Viewers
- **4-View Desktop Navigation Rail**: Rebuilt the PC app around a `210px` left rail (`Share`, `Connect`, `Transfers`, `Text & Links`), `1240×820` default window with remembered bounds, Gallery Grid & Compact List toggle, batch remove, and a 3-step onboarding empty state.
- **Mobile 16:9 Media-First Cards**: Redesigned phone file cards with 16:9 image/video preview banners, format pills, multi-select checkboxes, and a helpful empty state with a 1-tap `Send Files to PC` button.
- **Universal In-App Media Viewer (PC & Mobile)**: Added in-app playback and reading for **Video** (MP4/MOV/WebM + optional FFmpeg remux), **Images**, **Audio** (MP3/WAV/FLAC/M4A/OGG), and **Text & Code** (`.txt`, `.md`, `.json`, `.log`, `.csv`, etc., range-capped at 512 KB).
- **64 GB Per-File Limit**: Increased maximum file transfer size from 30 GB to **64 GB**.

### Auto-Updater & Verification
- **Built-In GitHub Releases Auto-Updater (`src/updater.js`)**: Checks `p4inz-code/beamdrop` releases on startup (toggleable in Settings) or manually, verifies downloads against `SHA256SUMS-*.txt`, shows live `%` and `MB/s` progress, and lets you **Install Now** or **Install When I Quit**.
- **Playwright E2E UI Suite (`tests/e2e.test.js`)**: Automated end-to-end browser test covering PIN pairing, 16:9 media cards, audio/text/image modals, search/filter, and `Enter`-to-send clipboard.
- **Loopback Guard on Preview Token**: Restricted `localPreviewToken` strictly to `127.0.0.1` `GET /api/files/:id/stream` requests.

## [1.4.0] - 2026-11-27

### Performance & Engineering
- **Zero-Copy Chunk Buffers**: `PUT /api/upload/chunk` writes directly into pre-allocated chunk buffers when `Content-Length` matches, eliminating intermediate `Buffer.concat()` copies across 30 GB uploads.
- **`O(1)` Shared Path Indexing**: Added `sharedByPath` map for instant duplicate checks when sharing large folders.
- **1 MB Stream Buffers & 4x Parallel Chunks**: Increased disk `highWaterMark` to `1 MB`, set `maxRequestsPerSocket = 0`, and bumped mobile upload concurrency to 4 workers.
- **Smart 5s Sync**: Background 5-second health/adapter sync now pushes Electron IPC updates only when adapters, reachability, or file existence actually change.

### UI, Security & Branding
- **Clean Monochrome Desktop & Mobile UI**: Removed SaaS/indigo styling tropes for a fast, neutral `#0c0c0e` utility design with Dark & Light themes, 100% custom form controls (zero native OS spin arrows/selects), bigger `184×184` QR, and zero-jitter mobile refresh.
- **New App Icon (`build/icon.png`)**: Updated 512×512 geometric transfer-beam mark.
- **Hardening & Red-Team Fixes**: 30 GB file size cap, `User-Agent`-bound session tokens, `TLSv1.2+`, one-time challenge token pickup, TOCTOU filename reservation (`reservedPaths`), malformed `Host` guard, and `ff.stderr` deadlock fix.

## [1.3.0] - 2026-11-27

### Added
- **Branded App Icon (`build/icon.png`)**: Custom 512×512 lightning icon bundled across Windows, macOS, Linux, and System Tray.
- **Persistent Settings Store (`src/settings.js`)**: Saves custom port, Save Folder, mDNS, local HTTPS, Launch at Login, and FFmpeg remux preferences in `userData/settings.json`.
- **Rotating Diagnostics Logger (`src/logger.js`)**: 5 MB rotating log (`userData/logs/beamdrop.log`) with 1-click **Copy Diagnostics** in Settings (zero PII/filenames).
- **Zero-Friction Discovery & Network Tools**:
  - **mDNS (`beamdrop.local`)** via `bonjour-service`
  - **Optional Dual HTTP + Local HTTPS** (`selfsigned` SAN cert)
  - **Auto-Adapter Watcher** (5s diff check), **LAN Reachability Self-Probe**, & **VPN Detector**
  - **1-Click Windows Firewall Helper** (`Allow Firewall`) & **Mobile Hotspot Shortcut** (`Hotspot`)
- **Pro Media & Integrity**:
  - **`Open in VLC`** deep link for `.mkv`/`.avi`/`.flv` files on mobile
  - **Optional Zero-Reencode FFmpeg Remux (`/api/files/:id/remux`)**: Streams MKV/AVI as fragmented MP4 (`-c:v copy -c:a aac`)
  - **End-to-End SHA-256 Upload Verification**: Optional `sha256` check on `/api/upload/complete/:id` (`422` on mismatch)
  - **Windows Long Path (`\\?\`)** support in directory `.zip` streaming
- **Power-User UX**: PC **Settings Modal**, **Fullscreen QR Modal**, keyboard shortcuts (`Ctrl+O`, `Ctrl+Shift+O`, `Ctrl+F`, `Esc`), Mobile **Select All** & queue summary.
- **Plain `.zip` Windows Release & Multi-OS CI**: Added `zip` target (`BeamDrop-1.3.0-win.zip`), `SHA256SUMS` generation, and multi-OS CI matrix (`ubuntu-latest`, `windows-latest`, `macos-latest`).

## [1.2.0] - 2026-11-26

### Added
- **Trusted Device Memory**: Approve a phone with **Allow & Trust** to save a cryptographic `trustKey` (`trusted_devices.json`) for 1-tap reconnect on future sessions, with a **Forget** button in the PC sidebar.
- **Prevent PC Sleep (`powerSaveBlocker`)**: Automatically keeps the PC awake while any 1GB–2GB+ upload or download is active.
- **Full-Window Drag & Drop**: Drop files or folders anywhere on the BeamDrop PC window.
- **Clipboard & Productivity**: Added **Paste & Send** (1-click OS clipboard push), `Enter`-to-send on PC & Mobile, `Enter` to submit PIN, and safe `https?://` clickable **Open / Open Link** buttons.
- **Shared Queue & Upload Controls**: Added **Clear All** on Shared Files, **Show in Folder** on completed uploads, and native desktop notifications when large uploads finish while minimized to Tray.
- **Mobile Resilience**: Added **In-App WebView Detector** (prompts to open in Safari/Chrome for full-speed 2GB downloads) and 50-item pagination (`Show More`).
- **Cross-Platform Packaging & CI**: Added `electron-builder` targets (Windows `.exe` NSIS/Portable, macOS `.dmg`, Linux `.AppImage`/`.deb`) and `.github/workflows/release.yml`.
- **Quality & Audit Docs**: Added `AUDIT_REPORT.md` (30/30 on `vibe-coding-checklist`), `CONTRIBUTING.md`, `SECURITY.md`, `ROADMAP.md`, and `docs/KNOWN_ISSUES.md`.

### Security & Fixes
- **Monotonic Rate Limiter**: `PinRateLimiter` now uses `process.hrtime.bigint()` so system clock changes cannot bypass lockouts.
- **Symlink & Junction Guard**: `appendDirectorySafe()` checks `fsp.lstat()` and skips symlinks during `.zip` streaming.
- **0-Byte Files & `EBUSY` Rename Retry**: Added 0-byte empty file upload support and 3x backoff retry on `.part` atomic rename if antivirus is scanning.
- **Stale Challenge Cleanup**: Regenerating the PIN immediately rejects any pending approval requests.
- **Safe URL Validation**: `isSafeHttpUrl()` blocks `javascript:`, `data:`, and `file:` URLs in clipboard cards.

---

## [1.0.0] - 2026-11-26

### Added
- Custom frameless Electron desktop app with System Tray, monochrome SVG UI, and strict sandboxing (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`).
- 3x parallel 8 MB chunked uploads (`Phone -> PC`) with fingerprint resume, Pause/Resume/Cancel, Wake Lock, and `statfs` disk-space pre-checks.
- `HTTP 206 Partial Content` byte-range video streaming & scrubbing (`PC -> Phone`) + Zero-CPU `STORE` streaming `.zip`.
- `Level Q` QR Code with 128-bit `qrSecret`, Instant Connect Link, rate-limited 4-digit PIN, and PC `[Allow / Block]` prompt.
- Two-way live Clipboard sync with legacy HTTP copy fallback.
