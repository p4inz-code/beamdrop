# BeamDrop & BeamStream — Unattended Milestone Execution Master Plan (`v4.3.0` -> `v5.0.0`)

**Date**: 2026-12-19  
**Author**: Atharva Patil (`p4inz-code`) · P4inz Interactive Labs  
**Purpose**: Complete, zero-ambiguity, phase-by-phase build, audit, release, and verification blueprint for unattended execution (`v4.3.0` -> `v4.4.0` -> `v5.0.0`).  
**True North**: **100% Free Forever (`$0`, GPL-3.0) — Proof-of-Skill Portfolio & Credit-Only Covenant** (`atharvapatil.tech`).

---

## Global Rules & Unattended Guardrails
1. **Strict No-Push-Until-"Ship It" Gate (`P4INZ_RULES` Rule 3.5)**:
   - **NEVER run `git push`, push tags, or publish a GitHub Release automatically.**
   - Unattended runs stop cleanly right after local `dist:win` + `--auto-update` + local smoke verification, and present the local build for **your manual testing**.
   - Only push (`main` + tags), verify CI/Pages/Release, and sync `p4inz-code/p4inz-code` **after you test and say "ship it"**.
2. **Per-Milestone Local Loop (Unattended)**:
   `Implement Phase -> Write/Update Tests -> Run audit:static + audit:deep (3-round soak + Rule 14/15 + 7 Hard-Gates + E2E) -> Build dist:win -> Update Local Install (--auto-update) & Smoke Test -> Bump Version & Sync Local Docs (Rule 9) -> STOP FOR USER TEST & "SHIP IT"`.
2. **Failure Recovery**: If any local test or GitHub Actions job fails, read `gh run view <id> --log-failed`, trace Root Cause (`Rule 6`), fix, re-run `audit:deep`, and re-verify before advancing to the next milestone.
3. **Security / Zero-Trust**:
   - All new IPC channels follow `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and `Rule 15` contract verification.
   - Localhost MCP & CLI endpoints bind strictly to `127.0.0.1`, validate `Origin`/`Host`, use `resolveSafePath`, and redact PINs, `bd_token`, `qrSecret`, and Wi-Fi passwords.
4. **Option Isolation & Multi-Tier Fallbacks**:
   - Every toggle (`MCP`, `Airgap`, `Rust Sidecar`, `Custom Picker`) is isolated. Missing Rust binaries seamlessly fall back to Node `libuv` / `crypto` / `archiver`.

---

## Locked Q&A Decisions (2026-12-19)
- **Primary Launch**: `Beam Launcher` is the unified Suite Hub managed by the **Suite Installer** (`BeamDrop`, `BeamStream`, `Beam Launcher`, and future Beam apps).
- **MCP Server**: Dual-mode (`beam mcp` stdio + optional loopback HTTP `127.0.0.1:5080` toggleable in `Beam Launcher`).
- **Custom P4inz File Picker (`v5.0.0`)**: Embedded Kanvaz modal inside any Beam window (Drives, Quick Places, Search, Sort, Grid/List, Multi-Select, New Folder).
- **Rust `beam-core` (`v5.0.0`)**: Compiled in GitHub Actions Release for Windows/macOS/Linux with automatic Node fallback.

## Decision Audit & "Enterprise-Worth for $0" Upgrades
1. **Direct Context-Menu & Shortcut Bypass**: Opening `BeamLauncher` opens the Hub; right-clicking **Send with BeamDrop** or clicking `BeamDrop.lnk` / `BeamStream.lnk` launches that app directly in 1 click (never force extra clicks).
2. **Fleet Profile Export (`beam-studio-profile.json`)**: `Beam Launcher` exports a zero-secret studio config bundle (ports, Airgap, Read-Only, Tailscale peers) so a 20-PC studio replicates exact settings in seconds (enterprise MDM-style convenience for `$0`).
3. **Loopback MCP Token Guard**: `127.0.0.1:5080` requires a local `userData` Bearer secret + strict `Origin`/`Host` loopback check so browser tabs cannot trigger local MCP tools via CSRF/DNS-rebinding.
4. **Custom File Picker Studio Power**: Supports `Ctrl+L` path bar (including `Z:\` mapped drives & `\\NAS\Share` UNC paths), pinned studio folders, keyboard navigation, and instant size/file-count preview.
5. **Industry-Standard `.mhl` (Media Hash List) + Proof-of-Delivery Manifests**: `beam-core` / `BeamDoctor` / `BeamDrop` checksum verification outputs standard `.mhl` + verifiable JSON/TXT manifests—the exact `$169–$500/yr` feature productions demand from ShotPut Pro/Silverstack, shipped at `$0`.

## Red-Team Gap Fixes & Mandatory Security Checklist (Must Pass Before Every Tag)
1. **MCP & CLI Least-Privilege Guard**:
   - `MCP` (`stdio` & `127.0.0.1:5080`) **cannot** disable `airgapMode`, disable `PIN`, enable `BeamStream` remote OS input, or read `trusted_devices.json` / tokens.
   - Loopback HTTP (`127.0.0.1:5080`) enforces `Bearer <userData-secret>` + strict `Host`/`Origin` loopback check + sequential port fallback (`5080..5089`).
   - All paths passed to `beam` CLI or MCP are canonicalized via `fs.realpathSync` and checked against symlink/Windows-junction escapes.
2. **Rust `beam-core` Binary Integrity Check**:
   - Resolved **only** from app-owned `process.resourcesPath` / `native/bin/` (never `PATH` or `%TEMP%`).
   - SHA-256 verified against build-time manifest before `spawn(..., { shell: false })`; any mismatch logs an error and falls back cleanly to Node.
3. **Custom File Picker Anti-Freeze & Path Guard**:
   - Uses async paginated `readdir` (max `2,000` entries/page + `200ms` abortable search) so `50,000`-frame EXR folders or slow `\\NAS\Share` mounts never freeze the UI.
   - Zero native `dialog.showOpenDialog`, zero `shell: true`, strict `path.resolve` normalization.
4. **Fleet Profile (`beam-studio-profile.json`) Zero-Secret Import/Export**:
   - Allowlist-only export (strips PINs, `bd_token`, `qrSecret`, Wi-Fi passwords, local user paths); import validates every field with `isSafeHttpUrl` and type bounds.
5. **Process Isolation**:
   - `--launcher`, `--beamdrop`, and `--beamstream` run with independent single-instance scopes so all three can coexist cleanly.
6. **Pre-Tag Gate**:
   - `audit:static` (Rule 9, 14, 15) + `audit:deep` (3-round soak + Hard-Gates + E2E) + `git ls-files` asset check must all pass **before** `git tag`.

## Adversarial Red / Blue / Purple Team Playbook (Before Every Push)

| # | Red Team ("If I Were the Hacker") | Blue Team (Hardened Defense) | Purple Team (Automated Pre-Push Test) |
|---|---|---|---|
| **1** | **DNS Rebinding & Browser Tab CSRF** (`evil.com` -> `fetch('http://127.0.0.1:5080/mcp')` or `ws://127.0.0.1:5070/ws/game-sdk`) | Reject any `Host` != `127.0.0.1:<p>` / `localhost:<p>`, reject non-loopback `Origin`, require `Authorization: Bearer <userData-secret>` on HTTP MCP | Fire `Host: evil.com`, `Origin: https://evil.com`, & missing/wrong Bearer token -> assert `401`/`403` + logged alert |
| **2** | **Prototype Pollution & XSS via Filenames / Profiles / JSON-RPC** (`__proto__`, `<img onerror=...>`) | Recursive strip of `__proto__`/`constructor`/`prototype` in JSON parsers, `Object.create(null)` maps, `textContent`-only DOM, strict CSP + `sandbox: true` | 300+ fuzz payloads in `stress_redteam.test.js` + `v430`/`v500` tests asserting `({}).polluted === undefined` |
| **3** | **`.mhl` XML Injection & `.csv` Formula Injection** (`=cmd|' /C calc'!A0.mp4`, `]]><evil/>`) | Strict XML entity escaping in `.mhl`; neutralize leading `=`, `+`, `-`, `@`, `\t`, `\r` with `'` in `.csv` manifests | Generate `.mhl` + `.csv` from malicious filenames -> assert zero raw formula prefixes or unescaped XML tags |
| **4** | **Symlink / NTFS Junction TOCTOU Race** (swap folder for junction to `C:\Windows\System32` mid-scan) | `lstatSync` + skip `isSymbolicLink()` at read time (`O_NOFOLLOW` / never traverse symlinks in ZIP64, MHL, Rust `beam-core`, or Custom Picker) | Live Windows junction/symlink escape test proving external system files are never read or hashed |
| **5** | **DoS / OOM via Oversized JSON-RPC or Slowloris** (500 MB MCP POST or 10k half-open sockets) | `1 MB` max body on MCP HTTP, `headersTimeout = 5s`, `requestTimeout = 15s`, `maxConnections = 32` | Send `> 1 MB` JSON-RPC body + slow headers -> assert `413` / clean drop with zero crash |
| **6** | **Updater Downgrade & Command-Injection via `installDir`** (`C:\App & calc.exe`, spoofed `1.0.0` installer) | `validateDownloadedInstaller`, strict `semverGt` anti-downgrade, strict `installDir` char allowlist, `shell: false` everywhere | Adversarial `installDir` injection + downgrade test in `server.test.js` & `e2e.test.js` |

---

## Phase 0: Design Preview (`demo/beam-launcher-preview.html`)
- **Deliverable**: Interactive HTML/CSS/JS preview (`P4INZ_RULES` Rule 1 & 2 compliant: `2px 10px` registration corners, zero OS controls) showing:
  1. **Beam Launcher** (Unified Hub: BeamDrop, BeamStream, Upcoming Apps, CLI/MCP Status)
  2. **Beam Doctor** (8-point live pre-flight diagnostic cards)
  3. **Custom P4inz File & Folder Picker** (Drives, Places, Search, Sort, Grid/List, Multi-select)
- **Audit**: Verify in headless browser at `1440x900` + zero console errors before Milestone 1.

---

## Milestone 1 (`v4.3.0`): Beam Launcher, Beam Doctor, `beam` CLI & Localhost MCP Server

### Step 1.1 — Beam Doctor (`src/shared/doctor.js`)
- Cross-platform diagnostic runner returning structured JSON + human-readable fixes:
  - Loopback `127.0.0.1` reachability & port availability (`5050`, `5070`)
  - FFmpeg & hardware encoder probe (`NVENC`, `QuickSync`, `AMF`, `VideoToolbox`, `VAAPI`)
  - Network adapters (`Wi-Fi`, `USB ADB`, `Tailscale`, `ZeroTier`, `WireGuard`)
  - Windows `LongPathsEnabled` (`MAX_PATH` check) & Firewall rule hint (`netsh` / `ufw` / `pfctl`)
  - Free disk space on Save Folder

### Step 1.2 — Beam Launcher (`apps/launcher/`)
- Files: `apps/launcher/main.js`, `apps/launcher/preload.js`, `apps/launcher/renderer/index.html`, `apps/launcher/renderer/style.css`, `apps/launcher/renderer/app.js`.
- Features: Kanvaz Precision Studio shell launching **BeamDrop**, **BeamStream** (`--beamstream`), running **Beam Doctor**, toggling **Localhost MCP Server**, and viewing `beam` CLI quick-commands + SHA-256 update status.
- Wire `--launcher` flag in `src/main.js` + `npm run launcher` in `package.json`.

### Step 1.3 — Unified `beam` CLI (`bin/beam.js`)
- Add `"bin": { "beam": "./bin/beam.js" }` in `package.json`.
- Subcommands: `beam drop <path>`, `beam stream`, `beam doctor [--json]`, `beam mesh`, `beam mcp`.

### Step 1.4 — Localhost-Only MCP Server (`src/mcp/server.js`)
- JSON-RPC 2.0 over stdio and/or `127.0.0.1` loopback HTTP.
- Exposed read/action tools: `beam_doctor`, `beam_status`, `beam_mesh_peers`, `beam_share_paths` (validated via `resolveSafePath`), `beam_stream_sources`.
- Hard-gated: rejects non-loopback `Host`/`Origin`, blocks secret fields, respects `airgapMode`.

### Step 1.5 — Milestone 1 Audit & Ship (`v4.3.0`)
- Add `tests/v430_launcher_cli_mcp.test.js` (Doctor checks, CLI parsing, MCP loopback-only & traversal/secret-redaction hard-gates).
- Bump to `4.3.0`, update `CHANGELOG.md`, `README.md`, `docs/*.html`, `packaging/`.
- Run `npm run audit:static` + `npm run audit:deep` + `npm run dist:win` + local `--auto-update`.
- Tag `v4.3.0`, push `main` + `v4.3.0`, verify `CI`, `pages`, `Release v4.3.0` (14 assets), sync `p4inz-code/p4inz-code`.

---

## Milestone 2 (`v4.4.0`): Distribution Flywheel, Package Templates & Website Sync

### Step 2.1 — Studio & NAS Deployment Templates (`packaging/`)
- Add `packaging/truenas/` (`docker-compose` + README), `packaging/unraid/beamdrop.xml`, `packaging/scoop/beamdrop.json`, and update `packaging/winget/` + `packaging/homebrew/` to `4.4.0`.
- Add SignPath.io OSS signing workflow hook (`.github/workflows/release.yml` optional secret-gated step so CI never fails when signing key is unset).

### Step 2.2 — Website Ecosystem Upgrade (`docs/`)
- Document **Beam Launcher**, **Beam Doctor**, `beam` CLI, **Localhost MCP Server**, and **TrueNAS / Unraid / Tailscale CGNAT** 1-click setup guides on `docs/guide.html`, `docs/downloads.html`, and `docs/llms-full.txt`.

### Step 2.3 — Milestone 2 Audit & Ship (`v4.4.0`)
- Bump to `4.4.0`, run `npm run audit:static` + `npm run audit:deep` + `npm run dist:win` + local `--auto-update`, push `v4.4.0`, verify CI/Pages/Release, sync `p4inz-code/p4inz-code`.

---

## Milestone 3 (`v5.0.0`): Hybrid Rust Hot-Path Core & Custom P4inz File Picker

### Step 3.1 — Hybrid Rust Hot-Path Sidecar (`native/beam-core/`)
- Cargo project producing `beam-core` (`xxHash64` + `SHA-256` parallel file hashing, `ZIP64` STORE stream helper) with stdio JSON/stream protocol.
- Integrated via `src/shared/native-core.js` with **100% automatic Node fallback** if binary is absent or fails—ensuring zero regressions on any OS/CI runner.

### Step 3.2 — Custom P4inz File & Folder Picker (`src/shared/file-picker/`)
- Replaces `dialog.showOpenDialog` across `src/main.js`, `apps/beamstream/main.js`, and `src/installer/`:
  - Drives, Quick Places (`Desktop`, `Downloads`, `Documents`, `Videos`), Back/Forward/Up, Search, Sort, Grid/List, New Folder, Multi-Select, File Type Filter, `2px 10px` Kanvaz registration corners.
  - Strictly enforces `path.resolve` + symlink safety and zero OS native dialog calls.

### Step 3.3 — Milestone 3 Audit & Ship (`v5.0.0`)
- Add `tests/v500_rust_and_picker.test.js` (Rust-vs-Node hash parity, fallback resilience, Custom File Picker IPC + traversal hard-gate + Playwright E2E).
- Remove the final Exception from `P4INZ_RULES` compliance tracking in `AUDIT_REPORT.md` / `ROADMAP.md`.
- Bump to `5.0.0`, run `npm run audit:static` + `npm run audit:deep` + `npm run dist:win` + local `--auto-update`, push `v5.0.0`, verify CI/Pages/Release, sync `p4inz-code/p4inz-code`.

---

## Zero-Repeat-Mistakes & `P4INZ_RULES` Pre-Flight Gate (Every Milestone)
1. **Asset Tracking Check**: Verify `git ls-files build/` and `native/` (no `.gitignore` exclusions hiding new icons or binaries before tagging).
2. **All-Surface Version & Word Sync (`Rule 9` + `Rule 13`)**: Sync `package.json`, `CHANGELOG.md`, `README.md`, `AUDIT_REPORT.md`, `ROADMAP.md`, `docs/*.html`, `docs/llms*.txt`, `packaging/*`, `src/installer/index.html`, and live `p4inz-code/p4inz-code` profile `README.md`.
3. **UI Craft (`P4INZ_RULES` Rules 1 & 2 + `Rule 14`)**: Zero OS controls (`<select>`, `<input type="range">`, `<input type="color">`, `alert`, `confirm`, `title=""`), zero generic pill bloat, `2px 10px` registration corners, and Phase 0 preview verified in browser first.
4. **Full Local Binary Smoke Test**: After `npm run dist:win`, run `--auto-update` locally and verify `--launcher`, default `BeamDrop`, and `--beamstream` all launch cleanly (`ExitCode=0`).
5. **Post-Push Verification (`Rule 12`)**: Never finish until `CI`, `pages build and deployment`, and `Release vX.Y.Z` (`Draft=False`, all OS assets uploaded) all report `conclusion = success`.
