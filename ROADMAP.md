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
