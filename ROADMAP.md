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

## v4.0.0 (Mega Master Plan: Truth Audit, Hard-Gate Security, Smooth UI & Ecosystem)

### Truth-Only Integrity, Error Logging & Debugging
- [ ] **Truth-Only Audit (Zero Fakes / Decoys / Placeholders)**: Sync `README.md` (`BeamDrop.Setup.<ver>.exe`, exact 17.5s video runtime, comparison table), verify `/api/thumb/:id` and docs media have zero fake previews, and add automated version-sync checks across docs
- [ ] **Error Logging & Secret Redaction (`src/logger.js`)**: Expand ring buffer to 250 lines, capture full stack traces (`logError`), redact PINs, `bd_token`, `qrSecret`, and Wi-Fi passwords, forward renderer `window.onerror` / `unhandledrejection` to main, and surface actionable error banners instead of silent catches
- [ ] **In-App Debug Log Viewer & Export**: Live `All` / `Errors` log drawer in System Wellbeing / Settings with 1-click **Copy Report** and **Save Debug Log (.txt)**

### Smooth, Non-"Vibe-Coded" UI & In-App Services
- [ ] **Anti-Vibe-Coded Craft & 60fps Composite Motion**: Strip leftover `01/02/03` decorative eyebrow clutter, enforce `transform`/`opacity` composite-only animations (`180ms cubic-bezier(0.22, 1, 0.36, 1)`), `scale(0.97)` press feedback, `tabular-nums` for zero layout jitter on speeds/PINs/counts, and consistent `28px` topbar control baseline
- [ ] **Tabbed Settings & Actionable Empty State**: Split Settings into 4 clean tabs (`General`, `Creator & Room`, `Network & Security`, `Transfers & Debug`), highlight active Creator Presets, add `+ Add Files` & `Show QR` actions in empty Share view, and add a dedicated Panic Lock card in Connect
- [ ] **Custom Installer & In-App Service Polish**: Step 1 mode/safety banner + Uninstall action, Step 2 free-space & write-permission pre-check, Step 4 `Open Install Folder` button, Software Update release highlights + `SHA-256 Verified` badge, System Wellbeing loopback self-check, live Tray status/actions, 3-button Host Approval (`Allow Once`, `Allow & Trust`, `Block`), and compact 360px mobile footer

### Mega Product & Multi-Category Power Features
- [ ] **Collect Mode (Guest Submissions Inbox)**: Receive-only room saving guest uploads into `Submissions/<DeviceName>/` without exposing host files
- [ ] **Projector / Poster QR Card Export**: 1-click PNG poster export (`Scan to join <Room Title> · Powered by BeamDrop by p4inz-code`)
- [ ] **Smart Folder Delta Sync & Download Counter**: Skip unchanged files on repeated folder drops, track `Downloaded Nx` per item, and support `1x` / `5x` / `Unlimited` auto-expire
- [ ] **Multi-Category Presets & Guest Room Theme**: Add **Gamers & Handhelds**, **Students & Classrooms**, and **Developers & Homelabbers** presets plus Light/Dark/Accent customization for guest rooms
- [ ] **Headless Docker / NAS Image (`ghcr.io/p4inz-code/beamdrop`)**: `Dockerfile` + `docker-compose.yml` for Unraid, Synology, TrueNAS & Raspberry Pi

### Insane Security Hard-Gate & 3x Red/Purple/Blue Team Verification
- [ ] **7 Hard-Gate Attack Suites (`tests/security_hardgate.test.js`)**: Symlink & Windows junction escape, command-injection/flag-smuggling fuzzing (`ffmpeg`, `adb`, `netsh`, Explorer), Electron Sandbox & CSP runtime audit, Slowloris/header-flood/memory-DoS, Airgap zero-egress proof, updater HTTPS-downgrade & 1-byte tamper rejection, and CRLF header-injection / Zip-Slip tests
- [ ] **3x End-to-End UI, Button & Backend Audit**: Click and verify every Desktop, Mobile, and Installer button, every IPC handler, and every backend route 3 times across Red Team (exploit), Blue Team (defense/logging), and Purple Team (detection + recovery), generating `SECURITY_REPORT.md` strictly from live test runs

### Ecosystem, Package Managers & GitHub Growth
- [ ] **Winget / Scoop / Homebrew Automation & Directory Launch**: Auto-update `packaging/` manifests on release tags, submit to `microsoft/winget-pkgs` and Homebrew, publish factual comparison matrix on `docs/index.html`, and launch category clips under `Powered by BeamDrop by p4inz-code`
- [ ] **Optional Lite Mobile Receiver & Opt-In P2P Tunnel**: Pure offline phone-to-phone companion and opt-in WebRTC/TURN tunnel (disabled in `Airgap Mode`)
- [ ] **Verified macOS & Linux Parity**: Real-hardware macOS Finder Quick Action & Linux `.desktop`/Wayland/firewall parity

### Website Milestone (`docs/` 100% SaaS 3D Experience)
- [x] **Interactive Live Hero Controls**: Live `Toggle Capture Shield` (flips the 3D Desktop bezel into a black-screen shield preview) and `Switch Language` (`EN / ES / HI / AR RTL / JA`) directly on the hero mockup
- [x] **Animated 3D Data Beam & Packet Flow**: Glowing transfer arc and moving packet dots connecting the 3D Desktop and Phone frames with a live throughput pill
- [x] **Lightweight 3D Canvas Depth Field**: 60fps `<canvas>` perspective dot-grid and wave behind `.hero-ambient` responding to mouse parallax and scroll depth in both Dark and Light themes
- [x] **Exploded 3D Architecture Stack**: Interactive 3-layer isometric stack (`1. Direct Disk Stream` -> `2. Local PIN + TLS` -> `3. HTTP 206 / STORE ZIP`) fanning out in Z-space on scroll and hover
- [x] **Staggered Bento Motion & Cross-Page View Transitions**: `80ms` staggered child reveals in `.matrix-2` and `.matrix-3`, magnetic hover on primary pill CTAs, and `@view-transition` crossfades across all 5 pages
- [x] **Interactive Transfer Time-Saved Calculator & Live Room/QR Simulator**: Let visitors pick file size (`1 GB` to `256 GB`) and compare local Wi-Fi/USB time against cloud upload, plus preview Room Mode (`64 phones`) and Collect Mode directly on the site
- [x] **Scroll-Scrubbed 3D Product Storytelling Band**: Sticky Apple-style viewport stage where scrolling rotates and transitions the 3D Desktop and Phone hardware through 4 real states (Drop, QR/PIN Handshake, Room Broadcast, Direct Disk Stream) with synced callouts
- [x] **Global `Ctrl+K` / `Cmd+K` SaaS Command Palette**: Fast keyboard-first search and jump menu across all 5 pages for settings, shortcuts, security guards, OS downloads, and troubleshooting steps
- [x] **Interactive Threat-Model & Security Guard Inspector (`security.html`)**: Toggle `Airgap Mode`, `PIN Lock`, `Capture Shield`, and `Read-Only Share` on an interactive architecture map to inspect what locks down and which automated tests verify each rule
- [x] **Interactive Creator & Studio Workflow Switcher (`creators.html`)**: Switchable 3D scenario cards for Streamers, Video/Photo Studios, Classrooms, and Airgapped Labs with `Powered by BeamDrop by p4inz-code` overlay previews and copyable OBS/setup snippets
- [x] **OS Auto-Detect & Interactive SHA-256 Verifier (`downloads.html`)**: Auto-highlight the visitor's OS build, generate copy-pasteable `Get-FileHash` / `shasum` / `sha256sum` commands, and browse the `v2.x` to `v4.0.0` changelog cleanly
- [x] **Direct Releases Section with Setup vs Portable Selector (Python.org-Style Distro UX)**: Hero and `downloads.html` direct-install buttons with OS/arch auto-detection, instant **Setup Installer** (`.exe` / `.dmg` / `.deb`) vs **Portable** (`.zip` / `.AppImage`) toggle, one-click package manager tabs (`winget`, `scoop`, `brew`), and a full expandable `v4.0.0` to `v2.0.0` Releases table with direct asset URLs and sizes
- [ ] **Highest-Quality Retina Assets & Video Pipeline**: Re-capture crisp `2x` WebP/PNG screenshots of `v4.0.0` Dark/Light desktop and mobile UI, upgrade `beamdrop-promo.mp4` + high-res poster frame, crisp SVG device bezels, and a custom `1200x630` OpenGraph/X social launch card (`og-card.png`)
- [x] **Interactive "Try the Phone Receiver" Mini-Sandbox**: Let visitors click or scan a live interactive mobile receiver preview right on the landing page to test `Files`, `Collect Upload`, `Room Mode`, and `Text & Links` before installing
- [x] **Interactive Troubleshooting & Firewall Quick-Fix Wizard (`guide.html`)**: Symptom picker (`Phone cannot connect`, `Hotel/Campus Wi-Fi`, `USB Tethering`, `Slow speed`) returning the exact 3-step fix and copyable firewall/port command
- [x] **Open-Source Trust & Transparency Bar**: Direct verifiable links to the `40/40` test summary, `SHA256SUMS`, `SECURITY.md`, `KNOWN_ISSUES.md`, and shareable deep-links (`#creators`, `#studios`, `#airgap`, `#classrooms`)
- [x] **Custom Kinetic Promo Video Showcase**: Replace raw video controls on `beamdrop-promo.mp4` with custom SaaS player chrome, clickable chapter pills (`Drop`, `QR Scan`, `Stream`, `Shield`), and ambient rim glow
- [x] **Zero-CLS 60fps & `prefers-reduced-motion` Guarantee**: GPU-composited `transform`/`opacity` animations only, full `prefers-reduced-motion` static fallback, and automated Playwright multi-viewport (`1440x900`, `1280x800`, `375x812`) Dark/Light verification across all 5 pages

### v4.0.1 Release, Self-Contained Website & Browser Lite Plan
- [ ] **Ship `v4.0.1` Multi-Platform Release (`1 TB` + `ZIP64` + Installer Fix)**: Bump `package.json` to `4.0.1`, update all direct release links across `docs/` and `README.md`, and trigger CI release builds for Windows, macOS, and Linux so shipped binaries match the `1 TB` website spec
- [ ] **Zero-GitHub-Bounce Download & Docs Experience**: Keep visitors inside `docs/` for everything except `GitHub Issues` (support/requests) and `GitHub Repo` (for developers):
  - Embed `SHA256SUMS` hashes and full `v4.0.1` / `v4.0.0` / `v3.3.0` / `v3.2.0` release notes inline in `downloads.html` instead of bouncing to GitHub release HTML pages
  - Direct `.exe` / `.dmg` / `.deb` / `.AppImage` asset download links (`releases/download/...`) so browsers start saving the installer immediately
  - Inline Known Issues and Security Policy summaries inside `guide.html` and `security.html`
- [ ] **Role-by-Role Interactive Playbook & First-Launch Onboarding (`index.html` & `guide.html`)**: Clear role switcher (`PC-to-PC`, `PC-to-Phone`, `Streamers & YouTubers`, `Photo & Video Studios`, `Classrooms`, `Airgapped Labs`) + `Free Forever vs Paid Custom Builds` comparison + 1-line SmartScreen / Gatekeeper first-launch tip right under download buttons
- [ ] **BeamDrop Web Lite (`docs/web.html`, Browser / WASM Companion)**: Zero-install browser-to-browser P2P mode using WebRTC DataChannels, 100% offline QR/copy-paste signaling, WebCrypto SHA-256 verification, and File System Access / OPFS streaming with a clear upgrade path to Desktop BeamDrop (`1 TB`, `ZIP64`, `Capture Shield`)
- [ ] **BeamCast (`v5.0` Future Milestone): LAN Game & Screen Streaming**: Low-latency `desktopCapturer` WebRTC streaming straight to any phone, Steam Deck, or second PC browser with optional controller input and 64-device spectate Room Mode
