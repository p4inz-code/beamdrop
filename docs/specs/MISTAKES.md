# BeamStream & BeamDrop Mistakes Log

This file records real bugs found during use, why each happened, and the check that now stops it from coming back.

## 1. Dropdown overlapping `Scan to Watch PIN` in Viewers tab
- **What happened**: Opening the `Gamepad` layout dropdown (`#cs-layout`) in the Viewers header painted upward directly over `#qr-chip` (`Scan to Watch PIN`).
- **Why**: `.custom-select-menu` hardcoded `bottom: calc(100% + 4px)` so every dropdown opened upward, even when the trigger sat near the top of the page.
- **Guard**: Added global smart dropdown positioning in `apps/beamstream/renderer/app.js` (`.drop-down` when `rect.top < 260`) and an E2E bounding-box overlap check in `tests/e2e.test.js`.

## 2. Game stream freezing or lagging and LUT changes not updating on mobile
- **What happened**: When switching focus to a fullscreen game, the mobile viewer froze on an old frame and LUT edits did not appear.
- **Why**: `mainWindow` in `apps/beamstream/main.js` did not set `backgroundThrottling: false`, so Chromium throttled `requestAnimationFrame(tickCanvas)` when the host window was hidden.
- **Guard**: Set `backgroundThrottling: false` on `mainWindow`, added a background `setInterval` render fallback when `document.hidden` is true, and pushed JPEG frames as binary WebSocket messages with `512 KB` backpressure dropping.

## 3. HDR / bright games looking washed out on mobile
- **What happened**: Bright game frames captured via `desktopCapturer` clipped highlights when drawn onto an 8-bit SDR canvas.
- **Why**: `SceneCompositor` had no HDR-to-SDR tone-mapping or exposure/gamma controls.
- **Guard**: Added `hdrToneMap`, `exposure`, `contrast`, and `saturate` filters in `apps/beamstream/compositor.js` plus the `HDR Tone-Map` button (`#btn-insp-hdr`), covered in `tests/beamstream.test.js`.

## 4. "Waiting for Host" staying visible over a live fallback stream
- **What happened**: Mobile viewers saw the live video behind the semi-transparent `"Waiting for Host"` overlay.
- **Why**: `viewer.js` did not handle `stream_state`, `toggleStream()` did not send `host_lobby_update` on start, and `startFrameFallback()` did not hide `#lobby-overlay` when frames arrived.
- **Guard**: `viewer.js` handles `stream_state`, hides `#lobby-overlay` on any incoming WebSocket binary frame or HTTP 200 fallback frame, and is verified by the mobile E2E test in `tests/beamstream.test.js`.
