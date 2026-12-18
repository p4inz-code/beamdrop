# Project Deep Audit Rules (BeamDrop & BeamStream)

These rules apply specifically to `p4inz-code/beamdrop` on top of `P4INZ_RULES.md`. Run `npm run audit:deep` before any release or major merge.

1. **Zero OS Controls & Native Tooltips**: No `<select>`, `<input type="range">`, `<input type="color">`, `alert()`, `confirm()`, `prompt()`, or `title="..."` attributes in `src/renderer/`, `src/mobile/`, `src/installer/`, `apps/beamstream/`, or `docs/`.
2. **Strict Electron Sandbox & CSP**: Every `BrowserWindow` must set `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`. Every HTML page in `src/` and `apps/beamstream/` must avoid inline `style="..."` and inline `<script>`.
3. **No Command-Injection Primitives**: Zero `exec(`, `execSync(`, or `shell: true` anywhere in `src/` or `apps/beamstream/`.
4. **Docs & Version Parity**: Every HTML page in `docs/` must match `package.json` version (`node scripts/sync-docs-version.js`) and accurate automated test counts.
5. **Repeated Soak Gate**: Security, server, stress, and BeamStream suites must pass **3 consecutive rounds** with zero timing flakes, followed by the full Playwright E2E suite.
6. **Root Cause Analysis (RCA) Mandate**: Every bug, flake, or audit failure must be traced to its root cause before patching (`Symptom -> Root Cause -> Structural Fix -> Regression Test`). Guessing or adding blind retries is forbidden.
7. **Performance & Zero-Copy Budgets**: Server cold start `< 150 ms`, `/api/health` p99 `< 15 ms`, `TCP_NODELAY` (`setNoDelay(true)`) enabled on all HTTP and WebSocket sockets, and `1 MB` native `libuv` stream buffers (`highWaterMark: 1024 * 1024`) for file transfers.
8. **Best-in-Category Reliability Standard**: Every major workflow (file transfers, media playback, live streaming, emulator capture, and remote input) must ship with automatic multi-tier fallbacks and verified tests proving every claim.
9. **Persona UX, Accessibility & Clean Web Architecture**:
   - Every website page and app view must be audited across real user personas (first-time visitor, gamer/streamer, keyboard/screen-reader user, and mobile browser user).
   - Keep `docs/` structured with HTML + root metadata at `docs/`, CSS/JS/media under `docs/assets/`, screenshots under `docs/screenshots/`, and specs under `docs/specs/`.
   - Require accessible `.skip-link` navigation, keyboard-visible `Ctrl+K` scrolling, zero overlapping fixed docks, and `prefers-reduced-motion` parity on all animations.
10. **Zero Duplicate Controls & Accurate Capacity Claims**:
   - No button/preset group across `docs/`, `src/`, or `apps/` may contain adjacent duplicate `<button>` options.
   - All capacity numbers (`1 TB` max file, `128` Room Mode guests, `63` automated tests, `30` emulators) must stay synchronized with server limits.
11. **Pre-Implementation Plan & Workflow Audit Gate**:
   - Every plan or spec (`docs/specs/*PLAN*.md`) must be audited before implementation for Security/Zero-Trust, `P4INZ_RULES` compliance, Option Isolation, Error/Log Redaction, Multi-Tier Fallbacks, and Test/Docs Sync.
   - CI and Release workflows (`.github/workflows/ci.yml`, `.github/workflows/release.yml`) must run `audit:static`, `test:hardgate`, `test:beamstream`, `test:mesh`, and verify release tag parity with `package.json`.
12. **Post-Push CI Verification**:
   - After every `git push` to `main` or tag push, verify the resulting GitHub Actions CI / Release workflow run (`gh run list` or GitHub Actions API) completes with zero failures; if any job fails, diagnose and fix before moving on.
13. **Zero-Fake-Report / Every-Word Verification Rule**:
   - Never report any file, profile, doc, link, or release as updated or verified without directly reading/fetching and verifying every word of the live target (`p4inz-code/p4inz-code` profile README, GitHub repo description, `README.md`, `package.json`, `packaging/`, `docs/*.html`, `docs/llms.txt`, `AUDIT_REPORT.md`, `ROADMAP.md`). If something was not checked, state explicitly that it was not checked.
14. **CSS Anti-Vibe-Code & Registration-Corner Audit**:
   - Primary cards and shells in `src/renderer/style.css`, `apps/beamstream/renderer/style.css`, `src/mobile/mobile.css`, and `docs/assets/css/site.css` must preserve Kanvaz `2px 10px/12px` registration-corner geometry and avoid generic pill/glow bloat.
15. **DOM-to-Preload IPC Contract Audit**:
   - Every `window.beamdrop.*` and `window.beamstream.*` call in renderer code must match a defined method in `src/preload.js` / `apps/beamstream/preload.js` (verified automatically by `audit:static`).
