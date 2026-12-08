<p align="center">
  <img src="build/icon.png" alt="BeamDrop icon" width="84">
</p>

<h1 align="center">BeamDrop</h1>
<p align="center"><b>Send 256 GB videos, folders, audio, and links between your PC and phone over local Wi-Fi.</b><br>Free, open source, offline first. No cloud, no cables, and nothing to install on your phone.</p>

<p align="center">
  <a href="https://github.com/p4inz-code/beamdrop/releases/latest"><img src="https://img.shields.io/github/v/release/p4inz-code/beamdrop?style=flat-square&labelColor=24211f&color=be3a26&label=release" alt="Latest release"></a>
  <a href="https://github.com/p4inz-code/beamdrop/releases"><img src="https://img.shields.io/github/downloads/p4inz-code/beamdrop/total?style=flat-square&labelColor=24211f&color=be3a26&label=downloads" alt="Total downloads"></a>
  <a href="https://github.com/p4inz-code/beamdrop/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/p4inz-code/beamdrop/ci.yml?style=flat-square&labelColor=24211f&color=be3a26&label=ci" alt="CI status"></a>
  <a href="https://github.com/p4inz-code/beamdrop/stargazers"><img src="https://img.shields.io/github/stars/p4inz-code/beamdrop?style=flat-square&labelColor=24211f&color=be3a26&label=stars" alt="Stars"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/p4inz-code/beamdrop?style=flat-square&labelColor=24211f&color=be3a26&label=license" alt="GPLv3 license"></a>
</p>

<p align="center"><img src="docs/divider.svg" alt="" width="100%"></p>

Sending a 10 GB video to your phone shouldn't require uploading it to a cloud drive, hunting for a USB cable, or installing an ad-filled app.

BeamDrop runs a small transfer server right on your computer. Drop files or folders into the window (or drop them into your **Auto-Beam Watch Folder**, or right-click **Send with BeamDrop** in Windows Explorer), point your phone camera at the QR code, click **Allow** on your PC, and everything moves at full local Wi-Fi or USB tethering speed, up to **256 GB per file**. Nothing leaves your own network.

> **Watch the 30-second promo video:** [docs/beamdrop-promo.mp4](docs/beamdrop-promo.mp4) or view it live on the [BeamDrop Visual Guide](https://p4inz-code.github.io/beamdrop/).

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

<p align="center"><img src="docs/divider.svg" alt="" width="100%"></p>

## Which file should I download?

Pick your system from the [latest release](https://github.com/p4inz-code/beamdrop/releases/latest).

| Your system | Download | Notes |
|---|---|---|
| **Windows 10 / 11 (Recommended)** | `BeamDrop Setup 3.0.0.exe` | Custom dark 4-step setup wizard with install folder picker, Explorer context menu, shortcuts, and built-in SHA-256 auto-updater. |
| **Windows (Unpacked Zip)** | `BeamDrop-<version>-win.zip` | Unzip anywhere and run `BeamDrop.exe`. Never unpacks itself into `%TEMP%`, so strict antivirus tools and locked-down PCs leave it alone. |
| **Windows (Portable)** | `BeamDrop.<version>.exe` | Single executable, no install needed. |
| **macOS** | `BeamDrop-<version>.dmg` | Open and drag to Applications (unsigned CI build; right-click → Open the first time). |
| **Linux** | `BeamDrop-<version>.AppImage` or `.deb` | `chmod +x` the AppImage and run it, or install the `.deb` package. |

Every release includes `SHA256SUMS-*.txt` so you (and the built-in updater) can verify that your download matches what was built.

<p align="center"><img src="docs/divider.svg" alt="" width="100%"></p>

## How it works

1. **Drop files or folders** anywhere on the BeamDrop window (even before any phone is connected).
2. **Scan the QR code** in the **Connect** tab with your phone camera, or type the 4-digit PIN.
3. **Click Allow** on your PC, then play, read, or download right in your phone's browser.

<p align="center"><img src="docs/divider.svg" alt="" width="100%"></p>

## Built for real-world files

- **Large files without choking RAM**: Zero-copy 8 MB chunks, `1 MB` disk streams, and up to **32** concurrent upload streams handle files up to **256 GB** while keeping memory around 40 to 60 MB.
- **Play and read inside the app**: Stream videos (MP4, MOV, WebM with automatic `.srt`/`.vtt` subtitles, plus optional FFmpeg remux or `Open in VLC` for MKV/AVI), view photos, listen to audio (MP3, WAV, FLAC, M4A, OGG), and read text/code/logs (up to **2 MB** preview cap) on both PC and phone.
- **One-to-many, one-time, & 1-tap ZIP**: Flip on **Room Mode** under **Connect** to let up to **128** phones or laptops join with one 4-digit PIN, toggle **Wi-Fi Join QR** so guests join your hotspot fast, enable **One-Time Share** to auto-remove a file once downloaded, or tap **Download All (.ZIP)** on mobile.
- **Mobile quick camera upload & full filters**: Snap a photo or video straight to your PC from the phone browser, and filter shared items by **Videos**, **Images**, **Audio**, **Text**, or **Folders** on both PC and phone.
- **Strict Wi-Fi & USB tethering**: Automatically prioritizes Android/iPhone USB tethering adapters for wired Gigabit speeds, advertises `beamdrop.local` via mDNS, and surfaces a 1-click **Fix Firewall** / **Hotspot** banner if Windows blocks your LAN port.
- **Two-way text & links**: Press `Enter` on your PC or phone to send links, snippets, or notes back and forth immediately.

<p align="center"><img src="docs/divider.svg" alt="" width="100%"></p>

## Visual Guide & FAQ

Read the full interactive guide at [docs/index.html](docs/index.html) (or `https://p4inz-code.github.io/beamdrop/`).

- **Do I need to install an app on my phone?** No. Scan the QR code with your phone camera and it opens straight in Safari or Chrome.
- **What if I drop files before my phone connects?** They stay staged on your PC and appear on your phone the moment it pairs.
- **Does it work without internet?** Yes. Everything runs over your local Wi-Fi, Windows Mobile Hotspot, or USB tethering.
- **What happens if Wi-Fi drops mid-transfer?** Large uploads resume from the last completed 8 MB chunk using file fingerprinting.

<p align="center"><img src="docs/divider.svg" alt="" width="100%"></p>

## Private by design

BeamDrop makes no internet requests except the optional GitHub Releases update check (which you can turn off in Settings). Every session uses a rotating 128-bit QR secret or rate-limited 4-digit PIN, `User-Agent`-bound tokens, optional local HTTPS (`TLSv1.2+`), and an optional **Clear Shared List on Quit** setting.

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

- [Changelog](CHANGELOG.md) · [Roadmap](ROADMAP.md) · [Known Issues](docs/KNOWN_ISSUES.md)
- [Audit Report](AUDIT_REPORT.md) · [Privacy Policy](PRIVACY.md) · [Security Policy](SECURITY.md)
- [Contributing](CONTRIBUTING.md) · [Third-Party Notices](THIRD_PARTY_NOTICES.md)

---

## License

Copyright (C) 2026 Atharva Patil (`p4inz-code`).  
BeamDrop is free software licensed under the [GNU General Public License v3.0 or later](LICENSE).
