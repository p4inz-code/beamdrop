# Beam Suite v6.0.0: Unified Studio Readiness, UI/UX & Performance Master Plan

**Date**: 2026-12-24  
**Author**: Atharva Patil (`p4inz-code`) · P4inz Interactive Labs  
**Base Version**: `v5.4.0` -> **Target**: `v6.0.0` (Single Unified Execution Plan)  
**Status**: **LOCKED UNIFIED PLAN (Plan Only — Ready for `go`)**  
**Reference**: [STUDIO_DOMAIN_DEEP_RESEARCH.md](./STUDIO_DOMAIN_DEEP_RESEARCH.md) (Sections 5 & 6)  
**Rule Check**: Follows `P4INZ_RULES.md` (Ask, Design, Plan, Build, Ship).

---

## Locked Q&A Decisions (2026-12-22)

1. **Storage Engine (`1: A + B`)**: Dual-engine `studio-store.js`. Default zero-dependency **atomic versioned JSON + `.jsonl` hash-chained audit log** (Win/Mac/Linux/Docker portable), with an opt-in **SQLite** adapter (`node:sqlite` / optional `better-sqlite3` WAL mode with automatic JSON fallback) for 100k+ studio records.
2. **BeamKVM Native HID (`2: B + Strong`)**: Built as a full cross-OS HID engine (`SendInput` on Windows, `CGEvent` on macOS, `uinput`/`ydotool` on Linux) with sub-5ms LAN framing, smooth edge-crossing, clipboard + Drag-to-Beam + low-latency phone IEM, Ed25519 peer pairing, `Ctrl+Alt+Del` / `Win+L` blocklist, and a 250ms dead-man key-release watchdog.
3. **Package Managers (`3: B, Post Final Release`)**: Stage Winget, Scoop, and Homebrew manifests alongside the headless CLI, and publish/submit them **post final release** once the signed release tag and `SHA256SUMS-*.txt` are live.
4. **White-Label Attribution (`4: A`)**: Free custom studio branding (logo, room slug, watermark, theme) includes a subtle "Powered by BeamDrop" badge on guest mobile pages, removable via a custom studio license.

---

## 1. Non-Negotiable Quality, UI/UX & Performance Standards

### A. UI/UX Craft (`P4INZ_RULES` Rules 1, 2, 11)
- **Kanvaz Broadcast Design System Across All 6 Apps + Launcher**:
  - Surfaces: `#09090b` (stage), `#111114` (dock/panel), `#18181c` (elevated surface), `#27272a` (1px hairline border), `#3b82f6` (primary action), `#ef4444` (program/live tally), `#22c55e` (verified/healthy).
  - Signature geometry: `2px 10px 10px 10px` registration corners on cards/docks, `2px 6px 6px 6px` on badges/list items, `20px 20px` dot-grid stage backdrop, tick scales on every meter and progress bar, settle motion (`120ms-180ms cubic-bezier(0.2, 0.9, 0.3, 1)`, zero bounce).
  - **Zero AI/Template Slop**: No pill-everything layouts, frosted glass, neon glow, gradients, shimmer, or stock unedited icon packs.
- **Zero OS Controls**:
  - Replace all remaining `dialog.showOpenDialog` calls (`beamlock`, `beamdailies`, `beamkvm`) with one shared **P4inz Studio File Browser** (mapped drives, UNC `\\NAS\Share`, bookmarks, `Ctrl+L` path bar, search, sort, grid/list, multi-select, live hash preview).
  - Custom scrollbars, dropdowns, sliders, checkboxes, tooltips, and frameless window chrome everywhere.
- **Accessibility & Ergonomics**:
  - WCAG AA contrast in Dark and Light themes, state always paired with text + badge (never color alone), full keyboard navigation (`Tab`, arrow keys, `Esc`, `Ctrl+K`), and `reduce-motion` support.

### B. Hard Performance Budgets
- **Cold Window Paint**: `< 450ms` for Launcher and every suite app; zero synchronous file I/O on the Electron main/renderer UI thread.
- **UI Frame Rate**: Sustained `60 fps` (`< 8ms` frame budget) during 10GbE transfers, audio meters, and Drag-to-Beam by coalescing IPC telemetry to `<= 15 Hz` and keeping heavy work in Rust/worker threads.
- **Transfer & Hashing (`beam-core`)**: Parallel chunked reads + `xxHash64` block verification + `\\?\` Windows extended paths to saturate 10GbE/NVMe links without Node.js GC stalls (with automatic pure-Node fallback).
- **KVM HID Latency**: `< 5ms` LAN input frame round-trip over binary WebSocket/UDP framing with a 250ms dead-man key-release watchdog.
- **Disk Persistence**: `< 2ms` non-blocking queued atomic writes (`write-temp + rename` or SQLite WAL) so auto-saving never hitches the UI.

### C. Security & Engineering Quality Gates
- **Strict Electron Sandbox**: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` on every window; strict `Origin`/`Host` + `Bearer` token validation on loopback HTTP/MCP (`127.0.0.1:5080`).
- **Path & Binary Safety**: `fs.realpathSync` symlink/junction escape rejection on all CLI, MCP, and HTTP paths; native `beam-core` and HID binaries resolved strictly from app-owned `resourcesPath` or `native/bin/` (never `PATH` or `%TEMP%`).
- **Zero Mock / Zero Skip Gate**: No placeholder data in shipped UI (`Rule 5`); every feature ships with unit, red-team security, and real-app Playwright verification with zero skipped assertions.

---

## 2. Unified 5-Layer Build Blueprint (`v5.4.0` -> `v6.0.0`)

### Layer 1: Studio Foundation (Persistence, Roles, Audit Log & NDA Proof)
- **Files**: `src/shared/studio-store.js`, `src/shared/audit-log.js`, `apps/beamgate/engine.js`, `apps/beamlock/engine.js`, `apps/beamdailies/engine.js`, `apps/beamkvm/engine.js`.
- **Deliverables**:
  - Dual-engine `studio-store.js` (atomic versioned JSON default + opt-in SQLite WAL mode) with `.bak` corruption recovery.
  - Ed25519 studio identity keys + 4 role tiers (`Admin`, `Lead`, `Artist`, `Guest`) + append-only hash-chained `~/.beam-studio/audit.jsonl`.
  - `BeamGate` Airgap Compliance Report exporter (verifies zero non-LAN egress during session and outputs signed JSON/HTML proof).
- **Verification**: Restart persistence tests in both JSON and SQLite modes; 1-byte tamper detection test on `audit.jsonl`; red-team RBAC test (`Guest`/`Artist` blocked from wiping logs, disabling Airgap, or force-unlocking another user's lock).

### Layer 2: High-Speed Core & Strong Cross-OS BeamKVM HID
- **Files**: `native/beam-core/src/main.rs`, `native/beam-hid/` (or OS native bridge), `apps/beamkvm/engine.js`, `apps/beamkvm/server.js`, `src/server.js`.
- **Deliverables**:
  - `beam-core` subcommands: `hash`, `chunk-read`, `chunk-write`, `verify-manifest` with parallel `xxHash64` block resume and `\\?\` long-path handling + pure Node fallback.
  - `BeamKVM` real OS cursor/keyboard injection (`SendInput` / `CGEvent` / `uinput`), Ed25519 peer pairing, `edgeDwellPx` edge-crossing, 250ms dead-man key-release watchdog, blocked OS combos (`Ctrl+Alt+Del`, `Win+L`), Drag-to-Beam folder handoff, and low-latency phone IEM audio monitor.
- **Verification**: Interrupted 60% transfer resume test; >260-char Windows path + read-locked file retry tests; HID dead-man watchdog, combo blocklist, and unauthenticated peer rejection tests.

### Layer 3: Headless NAS Daemon, DCC Pipeline Hooks & Package Manifests
- **Files**: `bin/beam.js`, `deploy/systemd/beam-studio.service`, `deploy/docker/Dockerfile`, `deploy/pkg/{winget,scoop,homebrew}/`, `docs/guides/DCC_INTEGRATION.md`.
- **Deliverables**:
  - Headless `beam serve --headless --modules=drop,lock,dailies`, `beam lock`, `beam unlock`, `beam dailies queue`, `beam drop send`, and `beam audit verify` commands.
  - Multi-stage Docker image + `systemd` service for TrueNAS, Unraid, and Ubuntu render/NAS nodes without Electron.
  - Copy-paste pipeline hooks for Blender, Unreal Engine, DaVinci Resolve, and CI.
  - Staged Winget, Scoop, and Homebrew manifests (held for post-final-release submission).
- **Verification**: Headless boot test (`DISPLAY` unset); symlink/junction traversal rejection on all CLI and MCP file inputs.

### Layer 4: Unified Kanvaz UI/UX, Custom File Browser, Mobile Decks & White-Label
- **Files**: `src/renderer/`, `apps/launcher/`, `apps/beamlock/renderer/`, `apps/beamdailies/renderer/`, `apps/beamkvm/renderer/`, `apps/beamgate/renderer/`, `src/mobile/`, `apps/beamstream/renderer/`, `src/settings.js`.
- **Deliverables**:
  - **Shared P4inz Studio File Browser** replacing `dialog.showOpenDialog` in `beamlock`, `beamdailies`, and `beamkvm`.
  - Full Kanvaz broadcast UI/UX parity across `Beam Launcher`, `BeamGate`, `BeamLock`, `BeamDailies`, and `BeamKVM` (registration corners, dot-grid stages, tick scales, 60fps virtualized/coalesced lists, custom controls, Dark/Light AA contrast).
  - **Phone Director Deck (`BeamDailies`)**: `.cube` LUT toggle, frame-accurate timecode scrub, touch frame annotations saved to `studio-store`.
  - **Phone Stream Tally Deck (`BeamStream`)**: Live `PROGRAM` / `PREVIEW` tally border, scene switching, mic mute.
  - **Studio White-Labeling**: Custom studio logo, room slug, watermark, and accent token with subtle "Powered by BeamDrop" guest badge (removable via custom studio license).
- **Verification**: Playwright desktop + mobile layout checks (`0` horizontal overflow, `0` native OS controls, `0` console errors); XSS sanitization on mobile review notes; Read-Only Room enforcement.

### Layer 5: Security Hardening, Code Signing, Soak & Release
- **Files**: `.github/workflows/release.yml`, `CHANGELOG.md`, `README.md`, `docs/*.html`, `tests/`.
- **Deliverables**:
  - SignPath.io OSS code signing integration + `SHA256SUMS-*.txt` verification.
  - Full `npm run audit:static`, `npm run audit:deep` (3-round soak + Rule 14/15 + 7 Hard-Gates + E2E), local `dist:win` + `--auto-update` real-app verification.
  - **Stop for owner test & "ship it"**, then tag `v6.0.0`, verify GitHub Actions CI/Release, and submit Winget, Scoop, and Homebrew manifests post final release.
