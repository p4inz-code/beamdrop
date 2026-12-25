<p align="center">
  <img src="build/icon.png" alt="BeamDrop icon" width="84">
</p>

<h1 align="center">BeamDrop</h1>
<p align="center"><b>Send 1 TB videos, RAW photos, folders, audio, and links computer-to-computer or PC-to-phone over local Wi-Fi.</b><br>Free, open source, offline first. No cloud, no cables, and nothing to install on the receiving Windows, Mac, Linux, or phone browser.</p>

<p align="center">
  <a href="https://github.com/p4inz-code/beamdrop/releases/latest"><img src="docs/assets/media/btn-download.svg?v=600" alt="Download v6.0.0"></a>
  <a href="https://p4inz-code.github.io/beamdrop/"><img src="docs/assets/media/btn-website.svg?v=600" alt="Visual Guide and Web Lite"></a>
</p>

<p align="center">
  <a href="https://p4inz-code.github.io/beamdrop/"><img src="docs/assets/media/badge-beamdrop.svg?v=600" alt="BeamDrop 1 TB Offline Transfer"></a>
  <a href="https://p4inz-code.github.io/beamdrop/beamstream.html"><img src="docs/assets/media/badge-beamstream.svg?v=600" alt="BeamStream 24 Emulators P1-P4"></a>
  <a href="LICENSE"><img src="docs/assets/media/badge-license.svg?v=600" alt="GPL-3.0 Zero Cloud"></a>
  <a href="https://p4inz-code.github.io/beamdrop/creators.html#badges"><img src="docs/assets/media/badge-powered.svg?v=600" alt="Powered by BeamDrop by p4inz-code"></a>
</p>

<p align="center">
  <a href="https://p4inz-code.github.io/beamdrop/"><img src="docs/screenshots/website-banner.png" alt="BeamDrop Official Website Banner" width="920"></a>
</p>

<p align="center"><img src="docs/assets/media/divider.svg" alt="" width="100%"></p>

Sending a 10 GB video to your phone shouldn't require uploading it to a cloud drive, hunting for a USB cable, or installing an ad-filled app.

BeamDrop runs a small transfer server right on your computer. Drop files or folders into the window (or drop them into your **Auto-Beam Watch Folder**, or right-click **Send with BeamDrop** in Windows Explorer), point your phone camera at the QR code, click **Allow** on your PC, and everything moves at full local Wi-Fi or USB tethering speed, up to **1 TB per file**. Nothing leaves your own network.

### Beam Studio Suite Ecosystem
| App | Role | Status |
| :--- | :--- | :--- |
| **BeamDrop** | 1 TB local Wi-Fi & USB file/media transfer, ZIP64, Select-All (`All in 1 .ZIP` or `One by One`), PC media player + transcode fallback, Capture Shield | Shipped (`v6.0.0`) |
| **BeamStream** | OBS-level Scenes & Sources, Multi-Track Audio Mixer, 60s Instant Replay, 30+ emulators, P1–P4 gamepads, live `PROGRAM`/`STANDBY` Tally Deck & lobby chat | Shipped (`v6.0.0`) |
| **BeamLock** | Offline binary asset locking (`.uasset`, `.blend`, `.psd`), Changelists/Shelve, Auto-Lock watch, `.mhl`/`.csv` SHA-256 vault & custom P4inz picker | Shipped (`v6.0.0`) |
| **BeamDailies** | Idle-aware FFmpeg proxy queue, persistent jobs/notes, and mobile Director Deck (`.cube` LUT toggle, timecode jump, touch frame annotations) | Shipped (`v6.0.0`) |
| **BeamKVM** | Multi-PC LAN clipboard ring, edge-crossing, Drag-to-Beam, Ed25519 signed HID frames + replay guard, 250ms dead-man failsafe & cross-OS native HID bridge | Shipped (`v6.0.0`) |
| **BeamGate** | Private network, CGNAT diagnostics, `x25519` WireGuard config generator, NAS SMB `:445` probe, studio RBAC + hash-chained `audit.jsonl` & NDA Airgap compliance proof | Shipped (`v6.0.0`) |
| **BeamComms** | Private-network Discord-style voice, video & text channels | Planned Idea (Not Built) |

> **Watch the 17-second walkthrough video:** [docs/assets/media/beamdrop-promo.mp4](docs/assets/media/beamdrop-promo.mp4) or view it live on the [BeamDrop Visual Guide](https://p4inz-code.github.io/beamdrop/).

<table>
<tr>
<td width="68%" align="center" valign="top">
<img src="docs/screenshots/desktop.png" alt="BeamDrop Desktop App showing the left navigation rail, gallery grid, format badges, and theme toggle" width="100%">
<sub>PC Desktop App · 4-view navigation rail, gallery grid &amp; list, dark &amp; light mode</sub>
</td>
<td width="32%" align="center" valign="top">
<img src="docs/screenshots/mobile.png" alt="BeamDrop Mobile Web App showing 16:9 media cards, play buttons, and bottom navigation" width="100%">
<sub>Phone Browser · 16:9 media cards, in-app player, no install needed</sub>
</td>
</tr>
</table>

<p align="center"><img src="docs/assets/media/divider.svg" alt="" width="100%"></p>

## Which file should I download?

Pick your system from the [latest release](https://github.com/p4inz-code/beamdrop/releases/latest).

| Your system | Download | Notes |
|---|---|---|
| **Windows 10 / 11 (Recommended)** | `BeamDrop.Setup.6.0.0.exe` | Custom dark 4-step setup wizard with install folder picker, auto-repair & update receipt, Explorer context menu, shortcuts, and built-in SHA-256 auto-updater. |
| **Windows (Unpacked Zip)** | `BeamDrop-<version>-win.zip` | Unzip anywhere and run `BeamDrop.exe`. Never unpacks itself into `%TEMP%`, so strict antivirus tools and locked-down PCs leave it alone. |
| **Windows (Portable)** | `BeamDrop.<version>.exe` | Single executable, no install needed. |
| **macOS** | `BeamDrop-<version>.dmg` | Open and drag to Applications (unsigned CI build; right-click → Open the first time). |
| **Linux** | `BeamDrop-<version>.AppImage` or `.deb` | `chmod +x` the AppImage and run it, or install the `.deb` package. |

Every release includes `SHA256SUMS-*.txt` so you (and the built-in updater) can verify that your download matches what was built.

> **Need custom limits, tailored features, or a branded studio build?** Paid custom builds (pre-configured defaults, higher limits, custom branding, or specific OS/arch targets) are available on request via [GitHub Issues](https://github.com/p4inz-code/beamdrop/issues) or [atharvapatil.tech](https://atharvapatil.tech).

<p align="center"><img src="docs/assets/media/divider.svg" alt="" width="100%"></p>

## How it works

1. **Drop files or folders** anywhere on the BeamDrop window (even before any phone is connected).
2. **Scan the QR code** in the **Connect** tab with your phone camera, or type the 4-digit PIN.
3. **Click Allow** on your PC, then play, read, or download right in your phone's browser.

<p align="center"><img src="docs/assets/media/divider.svg" alt="" width="100%"></p>

## Built for real-world files

- **Large files without choking RAM**: Zero-copy 8 MB / 16 MB chunks, `1 MB` disk streams, ZIP64 folder streaming, and up to **32** concurrent upload streams handle files up to **1 TB** while keeping memory around 40 to 60 MB.
- **Play, transcode, and read inside the app**: Stream videos on phone or PC (MP4, MOV, WebM with automatic `.srt`/`.vtt` subtitles, loopback HTTPS cert trust, automatic FFmpeg `/remux` transcode fallback for HEVC/MKV, `Open in Player` / `Open in VLC`), pinch/tap-zoom photos, play continuous audio playlists (`Prev`/`Next`), and read text/code/logs (up to **2 MB** preview cap).
- **One-to-many, Read-Only Room, QR-Only & Dual Batch Download**: Flip on **Room Mode** under **Connect** for up to **128** devices, lock rooms with **Read-Only Room**, switch to **QR-Only Mode**, share a **Wi-Fi Join QR**, enable **One-Time Share** or **Share Expiry** (`15m`/`60m`), or tap **Select All** on mobile for any media type and choose **All in 1 .ZIP** or **One by One** sequential downloads.
- **Studio Persistence, Roles, Audit Log & Headless NAS**: Crash-safe `StudioStore` (atomic `fsync` JSON + optional `node:sqlite` WAL), Ed25519 studio roles (`Admin`, `Lead`, `Artist`, `Guest`), SHA-256 hash-chained `audit.jsonl`, `BeamGate` verifiable NDA Airgap reports, headless NAS mode (`beam serve --headless --modules=lock,dailies`), Docker/systemd recipes, and Winget/Scoop/Homebrew manifests in `deploy/pkg/`.
- **Shared Network Mesh & PC-to-PC Radar**: Automatically discover nearby BeamDrop and BeamStream PCs over mDNS + UDP LAN beacons, or add `Tailscale`, `ZeroTier`, and `WireGuard` peers to probe live online status.
- **Watch Sync, `Ctrl+V` & CLI QR**: Sync uploads into your **Two-Way Watch Folder**, press `Ctrl+V` to beam clipboard screenshots as PNG, or run `node src/cli.js send <path>` for a terminal ASCII QR code.
- **Mobile quick camera & folder upload**: Snap a photo or video, upload an entire folder (`webkitdirectory`), and filter shared items by **Videos**, **Images**, **Audio**, **Text**, or **Folders** on both PC and phone.
- **Privacy, Personalization & 12 Languages**: Toggle **Hide IP**, **Capture Shield** (with **Allow OBS / Screenshots** option), **Offline Airgap Mode**, **Low-Memory Mode**, **5 Accent Colors**, **Comfortable / Compact Density**, searchable **Settings Categories**, and **12 UI languages** (`EN`, `ES`, `HI`, `AR` RTL, `FR`, `DE`, `PT`, `JA`, `KO`, `ZH`, `RU`, `ID`).
- **Companion App (BeamStream)**: Included in the same repository (`apps/beamstream/`) for self-hosted local game and screen streaming (1-to-16 WebRTC + P1-P4 phone controllers + `/ws/game-sdk`). See [docs/beamstream.html](docs/beamstream.html).
- **Strict Wi-Fi, USB tethering & Linux firewall hints**: Automatically prioritizes Android/iPhone USB tethering adapters for wired Gigabit speeds, advertises `beamdrop.local` via mDNS, and surfaces Windows **Fix Firewall** / **Hotspot** or Linux `ufw`/`firewalld` commands.
- **Two-way text & links**: Press `Enter` on your PC or phone to send links, snippets, or notes back and forth immediately.

<p align="center"><img src="docs/assets/media/divider.svg" alt="" width="100%"></p>

## Visual Guide & FAQ

Read the full interactive guide at [docs/index.html](docs/index.html) (or `https://p4inz-code.github.io/beamdrop/`).

- **Do I need to install an app on my phone?** No. Scan the QR code with your phone camera and it opens straight in Safari or Chrome.
- **What if I drop files before my phone connects?** They stay staged on your PC and appear on your phone the moment it pairs.
- **Does it work without internet?** Yes. Everything runs over your local Wi-Fi, Windows Mobile Hotspot, or USB tethering.
- **What happens if Wi-Fi drops mid-transfer?** Large uploads resume from the last completed 8 MB chunk using file fingerprinting.

<p align="center"><img src="docs/assets/media/divider.svg" alt="" width="100%"></p>

## Private by design

BeamDrop makes no internet requests except the optional GitHub Releases update check (which you can turn off in Settings or block completely with **Offline Airgap Mode**). Every session uses a rotating 128-bit QR secret or rate-limited 4-digit PIN, `User-Agent`-bound `HttpOnly; SameSite=Strict` cookies/tokens, optional local HTTPS (`TLSv1.2+`), **Hide IP** / **Streamer Safe Mode**, and **Ephemeral Session** auto-cleanup.

Read [PRIVACY.md](PRIVACY.md) and [AUDIT_REPORT.md](AUDIT_REPORT.md) for the full details.

---

## Run from source (`Node.js 20+`)

```bash
git clone https://github.com/p4inz-code/beamdrop.git
cd beamdrop
npm install
npm start
```

Run the backend/security suite and the Playwright browser UI + alignment suite:

```bash
npm test
npm run test:e2e
```

---

## Documentation

- [Changelog](CHANGELOG.md) · [Roadmap](ROADMAP.md) · [Known Issues](docs/specs/KNOWN_ISSUES.md) · [Competitor Comparison](docs/specs/COMPARISON.md)
- [Audit Report](AUDIT_REPORT.md) · [Privacy Policy](PRIVACY.md) · [Security Policy](SECURITY.md)
- [Contributing](CONTRIBUTING.md) · [Third-Party Notices](THIRD_PARTY_NOTICES.md)

---

## License

Copyright (C) 2026 Atharva Patil (`p4inz-code`).  
BeamDrop is free software licensed under the [GNU General Public License v3.0 or later](LICENSE).

## More from P4INZ

- [Kanvaz](https://atharvapatil.tech/kanvaz/): Your references, connected.
- [MINK](https://atharvapatil.tech/projects/mink/): A programming language that compiles to one native Windows .exe.
- [Project Ascent](https://atharvapatil.tech/ascent/): A climber, a rotten tower, and levels that re-roll every time you die.
- [Painz Browser](https://atharvapatil.tech/painz-browser/): A browser that keeps quiet.

All projects are on [atharvapatil.tech/work](https://atharvapatil.tech/work/), the portfolio is [atharvapatil.tech](https://atharvapatil.tech/), the code is at [github.com/p4inz-code](https://github.com/p4inz-code) and email is [atharva.patil.cg@gmail.com](mailto:atharva.patil.cg@gmail.com).
