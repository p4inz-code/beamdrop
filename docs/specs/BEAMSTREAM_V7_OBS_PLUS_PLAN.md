# BeamStream v7.0 ("OBS++ by P4inz"): Freedom, Quality & Peak Customization Plan

**Date**: 2026-12-26  
**Author**: Atharva Patil (`p4inz-code`) · P4inz Interactive Labs  
**Base Version**: `v6.0.0` -> **Target**: `v7.0.0`  
**Status**: **LOCKED PLAN (Ready for `go`)**  
**Rule Check**: Follows `P4INZ_RULES.md` (Ask, Design, Plan, Build, Ship).

---

## Locked Q&A Decisions (2026-12-26)

1. **Scope (`1: All A + B + C`)**: Build all three tracks in clean milestones:
   - Hardware Encode (`NVENC` / `QuickSync` / `AMF` / `VideoToolbox`) + Multi-Track Audio + Global Hotkey Engine
   - Per-Source Filters (Crop, Transform, Opacity, Chroma Key, `.cube` 3D LUT, Webcam PIP) + Workspace Layout Presets + `.beamprofile.json`
   - Dedicated `BeamStream.Setup.<ver>.exe` Custom Installer + ViGEmBus/FFmpeg Pre-Flight + 1-Click Redacted Support Bundle
2. **Recording Container (`2: A + B`)**: Support both **Fragmented MKV** (crash-safe with 1-click auto-remux to MP4) and **WebM** (zero-remux browser native), selectable in Settings.
3. **Dock Customization (`3: A + B`)**: Support both **Preset Layouts** (`Game Caster`, `Movie Night`, `Co-Op Arena`, `Minimal Cast`) with collapsible/reorderable docks AND **Pop-Out Dock Windows** (`Preview`, `Stats`, `Audio Mixer`).

---

## Phased Build Blueprint

### Milestone B1: Hardware Encode, Multi-Track Audio & Container Engine
- **Files**: `apps/beamstream/encoder.js`, `apps/beamstream/audio-mixer.js`, `apps/beamstream/main.js`, `apps/beamstream/renderer/app.js`.
- **Deliverables**:
  - Auto-detect GPU hardware encoders (`h264_nvenc`, `h264_qsv`, `h264_amf`, `h264_videotoolbox`, fallback `libx264`) with `CQP` / `CBR` / `VBR` rate control.
  - Recording container selector: **MKV (Crash-Safe + Auto-Remux to MP4)** or **WebM (Zero-Remux)**.
  - Multi-track audio routing (`Track 1: Program Mix`, `Track 2: Desktop/Game`, `Track 3: Mic`) saved independently in MKV/FFmpeg muxing.
- **Tests**: Encoder command builder unit + injection-guard tests (`execFile` only, allowlisted flags), MKV->MP4 remux path validation, multi-track mute isolation.

### Milestone B2: Per-Source Filters, Webcam PIP & Hotkey Engine
- **Files**: `apps/beamstream/compositor.js`, `apps/beamstream/hotkeys.js`, `apps/beamstream/renderer/index.html`, `apps/beamstream/renderer/app.js`.
- **Deliverables**:
  - Per-source **Crop** (`top/right/bottom/left`), **Opacity**, **Chroma Key** (color + tolerance), **`.cube` 3D LUT** color grading, and **Webcam PIP** masks (circle or Kanvaz `2px 10px 10px 10px` registration corners).
  - Global & local **Hotkey Engine** (`globalShortcut` + in-app bindings) for Switch Scene, Mute Desktop/Mic, Start/Stop Stream, Start/Stop Record, Save Replay.
  - **`.beamprofile.json` Import/Export** (zero-secret scenes, sources, filters, hotkeys, and layout).
- **Tests**: Filter bounds clamping, `.cube` LUT validation reuse, hotkey conflict detection, and prototype-pollution-safe profile import.

### Milestone B3: Workspace Layout Presets & Pop-Out Docks
- **Files**: `apps/beamstream/renderer/index.html`, `apps/beamstream/renderer/style.css`, `apps/beamstream/renderer/app.js`, `apps/beamstream/main.js`.
- **Deliverables**:
  - 1-click **Workspace Presets** (`Game Caster`, `Movie Night`, `Co-Op Arena`, `Minimal Cast`), dock collapse/reorder persistence (`localStorage` + profile), and **Pop-Out Window** support (`BrowserWindow` with strict `sandbox: true`, `contextIsolation: true`) for Preview/Stats/Audio Mixer.
- **Tests**: Strict Playwright E2E layout checks across all 4 presets (`0` horizontal overflow, `0` overlapping docks, pop-out IPC contract check).

### Milestone B4: Dedicated `BeamStream.Setup.exe`, Pre-Flight Helper & Support Bundle
- **Files**: `src/installer/`, `scripts/build-custom-installer.js`, `apps/beamstream/main.js`, `apps/beamstream/renderer/app.js`.
- **Deliverables**:
  - Dedicated `BeamStream.Setup.<ver>.exe` custom 4-step wizard (`BeamStream Only` vs `BeamDrop + BeamStream`, auto-repair, `--portable`, SHA-256 auto-updater).
  - Built-in **Pre-Flight Check** for `ViGEmBus`, `FFmpeg` hardware encoders, and Windows Firewall.
  - 1-click **Copy Redacted Support Bundle** (hardware/GPU/FFmpeg/ViGEm/network report + last 100 redacted log lines, zero PINs/tokens/personal paths).
- **Tests**: Support bundle secret-redaction hard-gate test + installer E2E test for `BeamStream Only` mode + full `npm run audit:deep` + local install update before `ship it`.
