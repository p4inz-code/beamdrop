# BeamDrop v5.0.0 — Market & Competitor Analysis

This document benchmarks **BeamDrop v5.0.0** (and its companion **BeamStream**) against the major local and peer-to-peer file transfer tools, highlighting honest pros, cons, and where BeamDrop stands out.

---

## 1. Feature & Constraint Matrix

| Tool | Phone App Required? | Max File Size | In-Browser Video + Subtitles + Transcode | Offline / Airgap? | License / Pricing |
|---|---|---|---|---|---|
| **BeamDrop v5.0.0** | **No** (QR -> Safari/Chrome) | **1 TB** (`~50 MB` RAM streaming) | **Yes** (HTTP 206 + `.srt`/`.vtt` + `NVENC`/`QSV`/`AMF`) | **Yes** (`airgapMode`, 0 cloud) | Free, Open Source (`GPL-3.0`) |
| **LocalSend** | Yes (iOS/Android app, plus "Receive via Link") | No built-in cap | Download-first (no live FFmpeg transcode/`.srt`) | **Yes** (100% LAN) | Free, Open Source (`Apache-2.0`) |
| **PairDrop** | No (Web/PWA; optional Android app) | No hard cap, but WebRTC RAM/browser limits on large mobile files | Browser download (WebRTC buffer) | Signaling server needed unless self-hosted | Free, Open Source (`GPL-3.0`) |
| **KDE Connect** | Yes (iOS/Android app) | No built-in cap | No (PC remote + file push) | **Yes** (same LAN) | Free, Open Source (`GPL`) |
| **Google Quick Share / AirDrop** | OS-native (Windows <-> iPhone blocked) | Ecosystem-dependent | No | Yes (local) / Cloud QR fallback | Free, Proprietary |
| **Blip** | Yes (Mac, Win, iOS, Android) | Unlimited | No | LAN-optimized; uses cloud/P2P signaling | Free non-commercial; `$25/user/mo` Business |
| **Send Anywhere** | App or Web | 50 GB (6-digit key) / 10 GB (free link) | No | No (key/cloud relay; ads on free tier) | Freemium (ad-supported) |

---

## 2. Competitor Pros & Cons Breakdown

### LocalSend
- **Pros**: Native apps on Windows, macOS, Linux, Android, and iOS; strong iOS/Android OS share-sheet integration; HTTPS/TLS; Apache-2.0; zero ads.
- **Cons**: Requires installing the app on every phone for two-way workflows; no in-browser HTTP 206 video player with `.srt`/`.vtt` subtitles or live hardware transcoding; no 128-device Read-Only Room Mode or Watch Folder automation.

### PairDrop (and Snapdrop forks)
- **Pros**: Zero install in any browser; works across networks using public signaling rooms; lightweight UI.
- **Cons**: Relies on WebRTC in-browser memory/chunk buffering, which can crash or hit out-of-memory caps on multi-gigabyte mobile transfers; public instance requires internet signaling unless self-hosted via Docker; no native Watch Folder, Explorer menu, or FFmpeg streaming.

### KDE Connect
- **Pros**: Deep desktop-phone integration (touchpad, presentation remote, media keys, shared notifications, macro commands).
- **Cons**: Must install and pair native apps on every device; heavier setup; no instant guest QR browser flow, Read-Only Room Mode, or in-browser subtitled video player.

### Google Quick Share & Apple AirDrop
- **Pros**: Built directly into Android/Windows (Quick Share) and macOS/iOS (AirDrop); zero friction within the same ecosystem.
- **Cons**: **Windows PC <-> iPhone deadlock**—AirDrop does not exist on Windows and Quick Share has no iOS app (requiring temporary cloud QR workarounds or third-party tools); Quick Share on Windows depends on compatible Wi-Fi/Bluetooth drivers.

### Blip
- **Pros**: Fast P2P routing on LAN and works across the internet without cloud storage; clean native apps.
- **Cons**: Closed source; requires installing Blip on every device; commercial/work use requires `$25/user/month`; no browser-based guest QR mode or in-app video/subtitle streaming.

### Send Anywhere
- **Pros**: Works across networks with simple 6-digit keys; generous 50 GB P2P key limit.
- **Cons**: Free tier displays ads, enforces monthly download allowances on share links (10 GB cap, 48h expiry), and relies on cloud servers/keys rather than an offline airgapped LAN.

---

## 3. Where BeamDrop v5.0.0 Wins & Honest Gaps

### Key Differentiators
1. **Windows <-> iPhone Deadlock Breaker**: Zero phone app install—scan one QR code and stream or download immediately in Safari or Chrome.
2. **Creator Media Engine**: Constant `~50 MB` RAM streaming up to **1 TB** with `HTTP 206` byte-range seeking, `.srt`/`.vtt` subtitles, and hardware-accelerated **NVENC / QuickSync / AMF** live transcoding (`Original` | `1080p` | `720p`).
3. **Room & Workshop Host Controls**: Up to **128 devices**, **Read-Only Room Mode** (blocks guest uploads), **QR-Only Mode** (`disablePin`), **Wi-Fi Join QR**, **Share Expiry**, and **1-Click Ephemeral Session**.
4. **Desktop Power Workflows**: **Two-Way Watch Folder Sync**, **`Ctrl+V` Screenshot Paste**, **Terminal CLI ASCII QR**, **PC-to-PC LAN Radar**, and **Windows Explorer "Send with BeamDrop"**.

### Honest Gaps to Acknowledge
- **LAN / USB Tethering Only**: Unlike Blip or Send Anywhere, BeamDrop does not relay transfers over the internet across separate networks (by design for privacy and airgap safety).
- **Unsigned Binaries**: Windows `.exe` and macOS `.dmg` builds trigger first-run SmartScreen/Gatekeeper prompts until a code-signing certificate is added.
- **No Native iOS Share Sheet**: Sending from an iPhone requires opening Safari/Chrome (which pairs instantly via QR) rather than tapping "Share -> BeamDrop" inside iOS Photos.
