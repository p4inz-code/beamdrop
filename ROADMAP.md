# BeamDrop Roadmap

## v1.0.0 (Shipped)
- [x] Custom frameless Electron desktop app with System Tray & drag-and-drop
- [x] 3x parallel 8 MB chunked uploads (Phone $\rightarrow$ PC) with fingerprint resume & Wake Lock
- [x] `HTTP 206 Partial Content` byte-range video streaming & scrubbing (PC $\rightarrow$ Phone)
- [x] Zero-CPU `STORE` streaming `.zip` for folders & multi-file batches
- [x] QR Code (`Level Q` + 128-bit `qrSecret`), 4-digit PIN with rate limiting, and PC `[Allow / Block]` prompt
- [x] Two-way live Clipboard sync with HTTP fallback

---

## v1.3.0 (Shipped)
- [x] **mDNS (`beamdrop.local`) & Optional Local HTTPS** (`bonjour-service` + `selfsigned`)
- [x] **Branded App Icon (`build/icon.png`)** + **Plain Unpacked `.zip` Windows Build** + `SHA256SUMS`
- [x] **1-Click Firewall Helper**, **Hotspot Shortcut**, **Auto-Adapter Watcher**, & **LAN Reachability Probe**
- [x] **`Open in VLC`** deep link & **Optional Zero-Reencode FFmpeg Remux (`/remux`)**
- [x] **Persistent Settings**, **Rotating Diagnostics Logger**, **Fullscreen QR**, & **Keyboard Shortcuts**
- [x] **End-to-End SHA-256 Upload Verification** & **Windows `\\?\` Long-Path Support**

## v1.2.0 (Shipped)
- [x] **Trusted Device Memory**: 1-tap reconnect via cryptographic `trustKey` + `Forget` management
- [x] **`powerSaveBlocker`**: Prevent PC sleep during active 2GB+ transfers
- [x] **Symlink & `EBUSY` Guards**: Skip symlinks (`lstat`) in `.zip` streams + 3x rename retry + 0-byte upload support
- [x] **Monotonic Rate Limiter**: `process.hrtime.bigint()` clock immunity
- [x] **UX Polish**: `tabular-nums`, full-window drag & drop, `Clear All`, `Show in Folder`, `Paste & Send`, clickable safe `https?://` clipboard links, In-App WebView detector, and 50-item pagination
- [x] **Cross-Platform Packaging**: `electron-builder` (Windows `.exe`, macOS `.dmg`, Linux `.AppImage`/`.deb`) + GitHub Actions release workflow
- [ ] **mDNS (`beamdrop.local`) & Optional Local HTTPS** (moved to `v1.3.0`)

---

## v1.5.0 – v1.6.0 (Shipped)
- [x] **4-View Navigation Rail & Sharp Architectural UI**: `210px` rail (`Share`, `Connect`, `Transfers`, `Text & Links`), `1240×820` remembered bounds, Gallery Grid/List, `2px–4px` edges, full-window drag overlay, and 3-tab Guide & Shortcuts modal
- [x] **Universal In-App Viewer & Full Filters (PC & Mobile)**: Video (+ `.srt`/`.vtt` subtitles), Images, Audio, and Text/Code (512 KB range cap) with **64 GB** limit + `Audio` & `Text` filter pills + Mobile **Camera** quick upload
- [x] **Room Mode (`64` Devices), One-Time Share & USB Tethering Priority**: Optional PIN auto-accept for rooms, auto-remove after download, and Gigabit USB adapter ranking
- [x] **Real-Time Backend Wellbeing & Inline Firewall Prompt**: Live disk/LAN/server/memory health modal + 1-click firewall banner
- [x] **SHA-256 Auto-Updater, Visual Guide (`docs/index.html`), & Playwright E2E + Lucide Audit**: In-app GitHub Releases updater + automated alignment/icon tests

## v2.0.0 (Shipped)
- [x] **256 GB File Cap, 128-Device Room Mode, 32 Concurrent Uploads, 200 Clipboard Entries & 2 MB Text Preview**
- [x] **Auto-Beam Watch Folder**: Automatic file ingestion from a selected local directory
- [x] **Wi-Fi Join QR & Windows Explorer Context Menu (`Send with BeamDrop`)**
- [x] **Mobile 1-Tap `Download All (.ZIP)` & Glass/Floating UI Polish + 30s Promo Video**

## v2.1.0 – v3.0.0 (Shipped)
- [x] **Minimal SaaS Desktop Redesign & Custom Option B 4-Step Windows Installer**
- [x] **Hardware-Accelerated Video Transcoding (`NVENC`/`QuickSync`/`AMF`) + Quality Selector (`Original`/`1080p`/`720p`)**
- [x] **Two-Way Watch Folder Sync & PC-to-PC LAN Radar (`_beamdrop._tcp` mDNS)**
- [x] **Read-Only Room Mode, QR-Only Mode, `HttpOnly` Cookie Auth, Share Expiry, Ephemeral Session, Airgap & Streamer Modes**
- [x] **`Ctrl+V` Screenshot Paste, Terminal CLI ASCII QR (`src/cli.js send`), Audio Playlist, Tap-to-Zoom & Folder Upload**
- [x] **Accessibility (Roving Arrows + Screen-Reader Live Region), Low-Memory Mode, Linux Firewall Hints, `en/es/hi/ar` (`RTL`) i18n, & `winget`/`brew` Manifests**

---

## v3.1.0 (Shipped — Resilience, Fallbacks, Security & UI Polish)

### Security Hardening (Priority Gate)
- [x] **Thumbnail Endpoint Security (`/api/thumb/:id`)**: Enforce `requireAuth`, expiry/one-time checks, `lstat` symlink rejection + path confinement, `X-Content-Type-Options: nosniff`, bounded FFmpeg frame-extract timeout (`3s`) + stderr kill guard, and `~8 MB` LRU RAM cap
- [x] **Single-POST Upload Hardening (`/api/upload/single`)**: Enforce `requireAuth`, `readOnlyRoom` block, byte-level `10 MB` stream abort cap, `sanitizeFilename()` + `resolveSafePath()`, and active-upload rate limiting
- [x] **Defense-in-Depth Headers & CSRF/Origin Lock**: Strict `Content-Security-Policy`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `SameSite=Strict` + `HttpOnly` auth cookie, and `Origin`/`Host` validation
- [x] **Subprocess & Protocol Injection Hardening**: `spawn`/`execFile` argument arrays only, safe HTTP URL checks (`isSafeHttpUrl`), and prototype-pollution guards in JSON/settings
- [x] **PWA Service Worker (`sw.js`) Auth Boundary**: Strictly `network-only` for `/api/*` and `/ws`; `share_target` queues files in origin IndexedDB until PIN/QR auth completes
- [x] **`startDrag` IPC & `?instant=1` Guards**: Validate dragged paths against active `saveDir`/transfer records (`lstat` non-symlink check); `?instant=1` executes strictly post-auth

### Safety, Privacy & Shoulder-Surf Protection
- [x] **Master Privacy Eye + Per-Field Reveal (`PIN`, `IP/URL`, `QR`, `Clipboard`)**: Toggle mask/unmask on sensitive info when screensharing or in public
- [x] **Auto-Mask on Window Blur**: Optional automatic mask of PIN & QR when switching away from BeamDrop
- [x] **Panic Session Lock (`Revoke & Rotate`)**: 1-click emergency disconnect + cryptographic PIN/QR secret rotation
- [x] **Executable Upload Caution Metadata (`isRisky`)**: Non-blocking risk tagging on executable/script uploads
- [x] **Sensitive Clipboard Auto-Burn (`Burn 60s`)**: Timed secret expiration synced across PC and phone

### UI / UX Proper Attention (Desktop & Mobile)
- [x] **Desktop SaaS Polish & Quiet Updater (`src/renderer/`)**: Network Doctor + Multi-IP Switcher pills, outbound `startDrag`, Speed Receipt cards, animated progress sheen, and quiet in-rail updater state
- [x] **Mobile Gallery & Adaptive Upload UI (`src/mobile/`)**: `Live` / `Polling (3s)` status pill, lazy `/api/thumb/:id` previews, `Retry` upload recovery, accessible zoom viewport, and guest footer

### Fallbacks & Resilience
- [x] **WebSocket -> HTTP Polling Auto-Fallback**
- [x] **FFmpeg 3-Tier Video Playback Engine** (`HW` -> `libx264` -> `copy` -> `502` VLC)
- [x] **Adaptive Chunk Upload (`4x 8MB` -> `1x 2MB`) + `POST /api/upload/single` + 1-Tap Retry**
- [x] **Sequential Port Fallback** (`port + 1 .. port + 9`)

### Everyday Convenience & Hype
- [x] **Global System Hotkey (`Ctrl+Shift+B`)**, **`?instant=1` QR Auto-Open**, **SHA-256 Duplicate Guard**, **Speed Receipt**, & **Guest Attribution Footer**

---

## v3.2.0 (Shipped: Security Shield, Auto-Repair, 12-Language i18n & Power Features)

### Pure Security & Black-Screen Capture Protection
- [x] **OS-Level Capture Shield (`setContentProtection`)**: Automatically engage `mainWindow.setContentProtection(true)` whenever **Panic Mode**, **Hide IP (`hideIp`)**, or **Streamer Mode (`streamerMode`)** is active so screen sharing (OBS, Discord, Zoom, Teams), screenshots (`Win+Shift+S`), and clipping tools capture a pure black rectangle while the local monitor stays readable
- [x] **Capture Shield Indicator & Hardened Panic Lock**: Show a clear `Capture Shield: ON` indicator when black-screen protection is active; Panic Lock disconnects all guests, rotates PIN and session secrets, clears shared items and clipboard secrets, engages capture protection, and blocks new sessions until unlocked

### Auto-Repair, Auto-Update & Clean Post-Repair Workflow
- [x] **Accurate Install & Version Detection**: Query Registry `InstallLocation` + `DisplayVersion` (`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\BeamDrop`) and fall back to PE `ProductVersion` on `BeamDrop.exe` so packaged ASAR builds and custom install folders are always detected
- [x] **Safe Shutdown, Retries & Stale Cleanup**: Scope process termination with `Id -ne process.pid` so Setup never kills itself, upgrade `copyFileWithRetry` to 5 progressive retries (`250ms` to `1500ms`) with `.bak` rename-aside fallback, and prune stale files while preserving `%APPDATA%\beamdrop`
- [x] **Clean Post-Repair / Post-Update Receipt**: Show version transition (`Updated vX -> v3.2.0` or `Repaired v3.2.0`), updated/cleaned file counts, and `Settings & trusted devices preserved` on Installer Step 4 (`Ready`), plus a one-time dismissible confirmation banner (`lastSeenVersion`) on first launch

### Live Settings Sync & 12-Language Global i18n
- [x] **Settings Live-Sync Fix**: Emit `event:state` from `app:update-settings` and refresh mDNS when `deviceName` changes so `port`, `useHttps`, `deviceName`, `locale`, and `hideIp` apply immediately in QR, UI, and mDNS
- [x] **Prominent 12-Language Overhaul (Settings Excluded)**: Expand `sanitizeSettings` and `I18N` across Desktop & Mobile (`en`, `es`, `hi`, `ar` RTL, `fr`, `de`, `pt`, `ja`, `ko`, `zh`, `ru`, `id`) for all main navigation, buttons, filters, placeholders, empty states, toasts, and mobile screens, keeping Settings and core terms (`PIN`, `QR`, `HTTPS`, `SHA-256`, `Airgap`) in clear English, with a prominent custom header language selector synced to Mobile

### Fast Transfers & Connection Power Features
- [x] **Reboot-Proof Persistent Upload Resume**: Sidecar `.meta.json` checkpoints next to `.part` files so multi-GB uploads resume after PC or app restart (preserving resumable pairs instead of wiping `.part` files on startup)
- [x] **ADB USB Wired Turbo Mode**: 1-click `adb reverse tcp:5050 tcp:5050` for Airplane-Mode Gigabit wired Android transfers
- [x] **Wi-Fi QoS Speed Limiter**: `Unlimited` / `25 MB/s` / `10 MB/s` stream throttle to keep shared routers responsive
- [x] **Host "Push Now" Room Broadcast**: Push any shared file or link as a live banner to all connected Room Mode phones
- [x] **Client-Side WebCrypto SHA-256 Verification**: In-browser integrity verification with clear plain-HTTP fallback notice
- [x] **True Portable Mode (`--portable`)**: Self-contained `./data` settings, trusted devices, and logs next to the executable

### Creator Brand & "Powered by BeamDrop by p4inz-code" Growth
- [x] **Custom Room Label & Branded Guest Footer**: Optional host-defined Room/Event title on the mobile page paired with a clean `Powered by BeamDrop by p4inz-code` attribution footer linking to `p4inz-code` projects and releases

### v3.2.0 Verification Gate
- [x] **Full Audit & E2E**: Sandbox installer upgrade/repair/`EBUSY`/self-kill tests, capture-protection & Panic Lock security tests, QoS & `.meta.json` resume tests, Playwright 12-language + `ar` RTL E2E, and `dist:dir` smoke launch

## v3.3.0 & v3.4.0 (Shipped: Creator Edition, Case Studies & In-App Guide)
- [x] **Custom Local URL Slugs & Creator Profile Links**: `/live`, `/dailies`, `/stage` slugs plus up to 4 verified `https://` creator links on the guest page
- [x] **Safe OBS Browser Dock & Replay Auto-Beam**: Localhost-only `/dock` status widget (zero IP/PIN leak) and 1-click OBS Replay Buffer Watch Folder
- [x] **1-Click Creator Presets**: Streamer & Editor, Photographer & Film, Speaker & Musician profiles
- [x] **In-App Creator Guide, Settings Explanations & Fresh Promo Media**: Dedicated **Creator & Pro** guide tab, inline Settings descriptions, Visual Guide case studies, and re-recorded `beamdrop-promo.mp4`

## v3.5.0 (Planned: Insane Security Hard-Gate & Multi-Category Power)
- [ ] **Symlink & Windows Junction Escape Tests (`tests/security_hardgate.test.js`)**: Prove junctions/symlinks inside shared folders or `saveDir` cannot read or zip external host files
- [ ] **Command-Injection & Argument-Smuggling Fuzzing**: Fuzz `$(...)`, `&`, and `--vf=...` payloads across FFmpeg, `adb`, `netsh`, and Explorer launch paths
- [ ] **Electron Sandbox & CSP Runtime Audit**: Automated test asserting `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, and strict CSP on every window
- [ ] **Slowloris, Header-Flood & Memory-DoS Suite**: Half-open connection timeouts, oversized header/JSON limits, and concurrent upload exhaustion guards
- [ ] **Airgap Zero-Egress Proof**: Runtime hook proving zero outbound internet requests when `airgapMode: true`
- [ ] **Updater HTTPS-Downgrade & Tamper-Binary Rejection**: Block `http://` redirects and reject 1-byte tampered update payloads via `SHA256SUMS`
- [ ] **CRLF Header-Injection & Zip-Slip Tests**: Block `\r\n` `Content-Disposition` smuggling and `../` entries in `/api/zip`
- [ ] **Multi-Category Presets & Power Tools**: Add **Gamers & Handhelds** (Steam Deck / mod-pack / save-file sync), **Students & Classrooms** (campus-firewall QR room drop), and **Developers & Homelabbers** (`curl`/token CLI upload & ADB APK sideloading)

## v4.0.0 (Horizon: Ecosystem, Mass Adoption & GitHub Growth)
- [ ] **Headless Docker / NAS Image (`ghcr.io/p4inz-code/beamdrop`)**: Lightweight container for Unraid, Synology, TrueNAS & Raspberry Pi
- [ ] **Optional Lite Mobile Receiver Companion**: Native iOS/Android receiver for pure offline phone-to-phone transfers with no PC
- [ ] **Opt-In P2P Internet Tunnel (`WebRTC` / `TURN`)**: Cross-network transfers when off-LAN (disabled in `Airgap Mode`)
- [ ] **Verified macOS & Linux Parity**: Real-hardware macOS Finder Quick Action & Linux `.desktop`/Wayland/firewall parity
- [ ] **GitHub Community & Visibility Engine**: `CONTRIBUTING.md`, `.github/ISSUE_TEMPLATE/` (Bug, Feature, Security), Good First Issues, GitHub Discussions, repository topics, and regular creator/category showcase releases under `Powered by BeamDrop by p4inz-code`
