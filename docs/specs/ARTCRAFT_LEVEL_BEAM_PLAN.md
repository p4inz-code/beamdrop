# BeamDrop & BeamStream — ArtCraft-Level Upgrade Master Plan (v4.3.0 -> v5.0.0)

**Date**: 2026-12-19  
**Author**: Atharva Patil (`p4inz-code`) · P4inz Interactive Labs  
**Status**: Audited Master Plan (Plan Only — Ready for Design Preview on User "GO")  
**Rule Gate**: `P4INZ_RULES.md` (Rules 1–6) & `PROJECT_AUDIT_RULES.md` (Rules 1–15)

---

## 1. Goal: Matching ArtCraft (`storytold`) Quality for Studio Infrastructure
Elevate **BeamDrop** and **BeamStream** from strong standalone apps into an **ArtCraft-grade, agent-native, Rust-accelerated studio suite** (`$0` Free Forever, Credit-Only Covenant) across two clean milestones:

- **Milestone A — `v4.3.0` ("The Studio Hub & Agent-Native Layer")**:
  1. **Beam Launcher (`apps/launcher/`)**: Unified Kanvaz-styled hub managing installs, SHA-256 updates, auto-repair, **Beam Doctor**, CLI/MCP toggles, and launching **BeamDrop**, **BeamStream**, and upcoming apps.
  2. **Unified `beam` CLI (`bin/beam.js`)**: `beam drop <path>`, `beam stream`, `beam doctor`, `beam mesh`, `beam mcp` for Blender/Unreal/Maya/ShotGrid/Kitsu scripts.
  3. **Localhost-Only MCP Server (`src/mcp/server.js`)**: Exposes safe, structured tools (`beam_share_paths`, `beam_status`, `beam_mesh_peers`, `beam_doctor`, `beam_stream_start`) strictly on `127.0.0.1` (zero external network, Airgap-compatible).
  4. **Beam Doctor**: Automated pre-flight self-check (loopback health, firewall rules, FFmpeg/NVENC detection, `MAX_PATH` / long-path registry status, Tailscale/USB adapter status, disk space, and port availability).
  5. **SignPath.io OSS Code-Signing Prep**: CI workflow hooks for free open-source `GPL-3.0` Windows signing.

- **Milestone B — `v5.0.0` ("Rust Hot-Path Core & 100% Zero-OS-UI")**:
  1. **Hybrid Rust Sidecars (`native/beam-core/`)**: Compiled static Rust binaries for `xxHash64` + `SHA-256` multi-threaded hashing, `ZIP64` STORE streaming, and low-CPU capture/audio helpers—invoked via `spawn` / stdio NDJSON (keeping all existing JS tests & fallbacks intact!).
  2. **Custom P4inz File & Folder Picker (`src/shared/file-picker/`)**: Replaces Windows/macOS/Linux native `dialog.showOpenDialog` with a fast, keyboard-first Kanvaz workspace browser (drives, places, search, sort, list/grid, multi-select, `2px 10px` registration corners)—eliminating the **last** Rule 1 exception in `P4INZ_RULES.md`.

---

## 2. Security, Zero-Trust & Rule 11 Audit Check

| Audit Area | Requirement & Guard |
|---|---|
| **Security / Auth / Zero-Trust** | MCP server binds strictly to `127.0.0.1` (never `0.0.0.0`), rejects non-loopback `Host` / `Origin`, uses `path.resolve` + `resolveSafePath` for any file arguments, and **never** exposes PINs, `bd_token`, `qrSecret`, or Wi-Fi passwords. |
| **P4INZ_RULES Compliance** | Zero native `<select>`, `<input type="range">`, `<input type="color">`, `alert()`, `confirm()`, `title="..."`; `v5.0.0` Custom File Picker removes the final native Open/Save dialog exception. |
| **Option Isolation** | Disabling `MCP` or `Airgap Mode` cleanly shuts down/blocks MCP & outbound checks without altering `Room Mode`, `customIceServers`, or saved presets. |
| **Error & Secret Redaction** | Launcher, Doctor, CLI, and MCP route all errors through `DiagnosticsLogger` with full secret redaction. |
| **Multi-Tier Fallbacks** | If Rust `beam-core` sidecar is missing or fails on any arch, BeamDrop/BeamStream seamlessly fall back to the existing Node `libuv` + `crypto` + `archiver` paths with zero downtime. |
| **Test & Docs Sync** | New tests for `Beam Launcher`, `Beam Doctor`, `beam` CLI, `MCP` loopback/traversal rejection, and `Rust sidecar` parity + fallback; Rule 9/14/15 static + deep soak gates updated. |

---

## 3. Build Order & Verification
1. **Design Preview First (Rule 3)**: Build `demo/beam-launcher-preview.html` showing **Beam Launcher**, **Beam Doctor**, and the **Custom File Picker** -> get owner `"go"`.
2. **Milestone A (`v4.3.0`)**: Build `Beam Launcher` -> `Beam Doctor` -> `beam` CLI -> Localhost `MCP Server` -> Tests + `audit:deep` -> Build & Ship.
3. **Milestone B (`v5.0.0`)**: Build `native/beam-core` Rust sidecar (with Node fallback) -> Custom P4inz File & Folder Picker -> Full 3-OS CI verification -> Ship.

### Not Included
- No cloud relay, no user accounts, no telemetry, and no paid/gated features (`$0` Free Forever, Credit-Only Covenant).
