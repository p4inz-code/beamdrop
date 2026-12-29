# One-Go Execution Plan: BeamDrop & BeamStream v7.1 Polish, Upgrades, Audits & Ship

> Self-contained, unattended execution blueprint covering UI/UX fixes, high-impact OBS++ upgrades, visual & security audits, docs/website sync, local ASAR upgrade, push, and CI verification.

---

## Phase 1: BeamDrop & BeamStream UI/UX & Accessibility Fixes
1. **BeamDrop Desktop (`src/renderer/index.html`, `src/renderer/style.css`, `src/renderer/app.js`)**:
   - Switch `#btn-copy-url` (`Copy Link`) and `#btn-regen-pin` (`New PIN`) from `28px` `.btn-icon` to `.btn .btn-sm` with `white-space: nowrap; flex-shrink: 0;` so buttons never wrap onto 2 lines.
   - Add `type="button"` on all non-submit buttons and `aria-label` on icon-only buttons (`#btn-pin-eye`, `#btn-refresh-net`, `#btn-rail-save`).
   - Collapse the first-launch Tailscale/ZeroTier VPN warning banner into a subtle adapter status chip on `Connect` unless a pairing timeout occurs.
2. **BeamDrop Mobile (`src/mobile/mobile.css`)**:
   - Update `.filter-pills` to `flex-wrap: wrap; gap: 6px;` with `padding: 5px 10px` on `.pill` so all 6 filters (`All`, `Videos`, `Images`, `Audio`, `Text`, `Folders`) fit cleanly on `390px` screens with zero right-edge clipping.
3. **BeamStream OBS++ Desktop & Viewer (`apps/beamstream/renderer/`, `apps/beamstream/viewer/index.html`)**:
   - Keep one authoritative `Start Stream` primary button (`#btn-toggle-stream`) inside `Transitions & Controls` dock; remove duplicate `Start Stream` from top `.view-header`.
   - Add a `+ Capture` quick button in `SCENES & SOURCES` header that scrolls smoothly to `#sources-grid` and highlights the Capture Source picker card.
   - Make top-right `qr-mini-card` clickable to open a centered `220x220px` Kanvaz QR + PIN modal (`#qr-modal`), and render a scannable QR + Copy URL + PIN card in `#viewers-list`'s empty state.
   - Widen `#input-lobby-msg` and `#input-post-msg` in Settings to `width: min(440px, 100%)` so default text never truncates mid-word.
   - Show host `sourceName` inside `#lobby-overlay` on phone viewers and add `role="group"`, `aria-label`, `aria-pressed`, and `type="button"` across `apps/beamstream/viewer/index.html`.

---

## Phase 2: High-Value OBS++ Feature Upgrades (`apps/beamstream/`)
1. **Interactive Canvas Transform (`compositor.js` + `renderer/app.js`)**:
   - Support per-source `{ x, y, w, h, cropTop, cropRight, cropBottom, cropLeft }` normalized coordinates in `SceneCompositor` with pointer drag-to-move and corner resize handles on `#program-canvas` / `#preview-canvas`.
2. **OBS Scene Collection JSON Importer (`compositor.js` + `renderer/app.js`)**:
   - Add `importObsCollection(rawJson)` (with prototype-key stripping and source cap `<= 32`) + `Import OBS .json` button in `File` menu / Settings.
3. **In-App Recordings & Remux Browser (`main.js` + `renderer/index.html` + `app.js`)**:
   - List `.mkv`/`.webm`/`.mp4` files in `Videos\BeamStream` with 1-click `Remux to .mp4` (`encoder.remuxToMp4`) and `Beam via BeamDrop`.

---

## Phase 3: Security, Visual & Automated Audit Gates
1. **Security & Auth Checklist**:
   - Prototype-key stripping (`__proto__`, `constructor`, `prototype`) on OBS Scene Collection JSON imports and canvas transform payloads.
   - Path validation (`resolveSafePath` + symlink/junction checks) on Recordings Browser listing, remux, and BeamDrop handoff.
   - Strict port `5070+` binding on `127.0.0.1` for host/SDK/MCP; Airgap Mode `0 B` outbound traffic.
2. **Automated Verification**:
   - Update `tests/v710_hardening_stream_drop.test.js` & `tests/v700_personas_e2e.test.js` for the new UI/UX contracts, OBS importer, and canvas transform bounds.
   - Run `npm run audit:static` and `npm run audit:deep` (Rule 9, Static Audit, Perf Audit, 3x soak rounds, 8/8 E2E checks).
   - Capture fresh Playwright screenshots of `BeamStream` + `BeamDrop` (Desktop & Mobile) and visually inspect them to confirm zero clipping, zero duplicate buttons, and 1-line button alignment.

---

## Phase 4: Docs Sync, Build, Local Upgrade, Push & CI
1. **Docs & Website Sync**:
   - Update `README.md`, `CHANGELOG.md`, `docs/beamstream.html`, `docs/guide.html`, `docs/index.html`, and `docs/specs/PENDING_ROADMAP.md` (marking completed items checked).
2. **Build & Local Upgrade**:
   - Run `npm run dist:win` (or `npx electron-builder --dir` + `build-custom-installer.js`) and copy `dist\win-unpacked\resources\app.asar` to `C:\Users\Admin\AppData\Local\Programs\BeamDrop\resources\app.asar` (verify matching SHA-256).
3. **Push & CI Gate**:
   - Commit clean changes, `git push origin main`, and run `gh run watch --exit-status` on both `CI` (`windows-latest` + `ubuntu-latest`) and `pages-build-deployment`.
