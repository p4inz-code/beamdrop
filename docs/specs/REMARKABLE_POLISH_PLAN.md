# BeamDrop & BeamStream Remarkable Quality Plan (Security, Customization & Support)

## 1. Goal
Elevate the current two apps (**BeamDrop** and **BeamStream**) to unified P4inz-signature quality before starting new suite apps:
1. **Peak Customization in BeamStream (Matching BeamDrop)**:
   - Persistent `beamstream-settings.json` store (`theme`, `accentColor`: `blue`/`emerald`/`violet`/`amber`/`rose`, `density`: `comfortable`/`compact`, `defaultStreamMode`, `ndaWatermark`).
   - Two-column Settings workspace modal in `BeamStream` (`Appearance`, `Stream & NDA`, `Network & Support`) with custom pill toggles, accent swatches, and **Copy Support Info** (redacted via `DiagnosticsLogger`).
2. **NDA Viewer Watermark Security (`BeamStream`)**:
   - Host toggle `ndaWatermark` in `/api/host/state` + `/api/stream/config`.
   - When enabled, `/stream` renders a non-interactive watermark (`<viewerLabel> · <slot>`) over `#player-screen` using `textContent` (XSS-safe) that updates on `role_updated` and cannot be toggled off by viewers.
3. **Suite Installer Peak Support (`src/installer/`)**:
   - Clear post-repair summary showing installed components (`BeamDrop` / `BeamStream`), preserved user settings path, and one-click verification/launch.

## 2. Pre-Implementation Security & Rule 11 Audit
- **Zero-Trust & Redaction**:
  - `beamstream-settings.json` sanitizes `accentColor`, `theme`, `density`, and `ndaWatermark` against strict allowlists (immune to prototype pollution).
  - Support info exports use `redactSecrets()` so PINs, host secrets, and tokens are never copied.
- **`P4INZ_RULES` Compliance**:
  - Zero native `<select>`, `<input type="range|color">`, `title=`, or em dashes.
  - Kanvaz-grade `--border-strong` + `--shadow-sm`/`--shadow-md` elevation across both dark and light themes.
- **Verification**:
  - Unit tests for `BeamStream` settings sanitization/prototype-pollution immunity + `ndaWatermark` host-state propagation & viewer rendering.
  - `npm run audit:static`, `npm run audit:deep` (3-round soak + E2E), and post-push GitHub Actions CI verification (Rule 12).
