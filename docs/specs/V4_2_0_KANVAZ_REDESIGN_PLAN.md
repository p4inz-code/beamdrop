# BeamDrop & BeamStream v4.2.0 — Kanvaz Precision Studio Redesign Plan

**Date**: 2026-12-18  
**Author**: Atharva Patil (`p4inz-code`)  
**Rule Gate**: `P4INZ_RULES.md` (Rules 1–6) & `PROJECT_AUDIT_RULES.md` (Rules 1–13)

---

## 1. Scope & Architecture
Upgrade **BeamDrop Desktop**, **BeamStream Desktop**, **Mobile Receiver**, and **Website (`docs/`)** to the approved **Kanvaz Precision Studio** design system without breaking any existing IPC channel, HTTP/WS route, or security hard-gate.

### Included
1. **BeamDrop Desktop (`src/renderer/`)**: Cobalt Blue (`#3b82f6`) + Obsidian (`#07080c`), `2px 10px 10px 10px` registration corners on cards/drop-zone/modals, `1px` hairline borders, `tabular-nums`, and tick-marked live telemetry strip.
2. **BeamStream Desktop (`apps/beamstream/renderer/`) + Sources (`apps/beamstream/sources.js`)**: Emerald Mint (`#10b981`) + Obsidian, registration-corner source/gamepad cards, and expanded emulator detection (**30+ emulators** including **MuMu Player**, **MSI App Player**, **MEmu**, **GameLoop**, **Waydroid**, **Genymotion**, **BlueStacks**, **LDPlayer**, **Nox**).
3. **Mobile Receiver (`src/mobile/mobile.css`)**: Kinoz dark matte `16:9` cards with `2px 10px 10px 10px` registration corners and clean sticky bottom bar.
4. **Website (`docs/assets/css/site.css`, `docs/index.html`, `docs/beamstream.html`)**: Non-vibe-coded architectural cards (`2px 10px 10px 10px` registration corners, structural `1px` borders, index tags, non-pill sharp-corner buttons `2px 7px 7px 7px`, zero glow/bounce).
5. **Unique Automated Audit Techniques (`scripts/deep-audit.js`)**:
   - **Rule 14 — CSS Anti-Vibe-Code & Token Audit**: Fails if primary cards/buttons regress to `999px` pill bloat or lose registration-corner discipline, or if native OS controls appear.
   - **Rule 15 — DOM-to-Preload-to-IPC Contract Audit**: Statically cross-checks every `window.beamdrop.*` / `window.beamstream.*` call against `preload.js` and `ipcMain.handle/on` in `main.js` so zero dead buttons ship.

### Excluded
- No breaking changes to `src/server.js`, `apps/beamstream/server.js`, or `src/installer/engine.js` APIs.

---

## 2. Verification Plan
- `npm run audit:static` (Rule 9 Docs Sync + CSS Anti-Vibe-Code + IPC Contract Audit)
- `npm run audit:deep` (3-round soak + 7 Hard-Gate Suites + 7 Playwright E2E + Perf budgets)
- `npm run dist:win` + local `--auto-update` install check + CI & Release `v4.2.0` verification.
