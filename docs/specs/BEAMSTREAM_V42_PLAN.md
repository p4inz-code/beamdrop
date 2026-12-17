# BeamStream v4.2.0 Plan: Games, Emulators, Movies & Screen Cast

## 1. Goal & 3 Stream Modes
Make **BeamStream** a unified local streaming app for three everyday scenarios with zero cloud relays or phone app installs:
1. **Games & Emulators**: 24-emulator auto-detection, **Smart Layout Sync** (automatically picks `Arcade` for `MAME`/`Flycast` or `Gamepad` for console/PC games), **P1-P4** exclusive phone controllers, **Haptic Rumble** (`navigator.vibrate` via `/ws/game-sdk`), **Pass-the-Controller** (`Raise Hand` + `Swap to P1` with input zeroing), and **Auto-Bitrate Guard** on RTT spikes.
2. **Movies / Watch Party**: High-clarity audio + video preset, remote controller inputs kept disabled by default, up to 16 synced viewers, **Chromeless TV Mode** (`/stream?hud=0`), and **Instant Snapshot** capture.
3. **Screen Cast & Wireless Second Monitor**: Low-lag desktop/window casting to tablets, laptops, or TVs over Wi-Fi, USB, or Tailscale/ZeroTier/WireGuard with 3-tier automatic fallbacks (`System Audio -> Video-Only`, `Window -> Primary Display`, `WebRTC -> Browser JPEG Frame Stream`).

## 2. Pre-Implementation Security & Architecture Audit (Rule 11)
- **Zero-Trust Auth & Isolation**:
  - `GET /api/stream/snapshot` requires a valid IP-bound PIN token and rejects when `panicLocked` is active (`401`).
  - Viewer `raise_hand` WebSocket events are rate-limited (`1` request per `5` seconds per viewer) and sanitized (`label` truncated/escaped).
  - Switching Stream Mode (`game` | `movie` | `cast`) updates quality/layout defaults without mutating `airgapMode`, `customIceServers`, or `requirePin` (Option Isolation).
- **Haptic Rumble Safety**:
  - Server clamps `haptic` vibration durations (`10..400 ms`, cooldown `>= 150 ms`) and targets only active `P1-P4` controller slots (`canControl === true`).
  - Viewers have an explicit **Haptics On/Off** pill toggle.
- **Hot-Seat Swap Safety**:
  - Swapping `P1-P4` immediately calls `inputBridge.zeroViewerInputs(previousId)` so no movement key or analog axis stays stuck during handoff.
- **`P4INZ_RULES` Compliance**:
  - Zero native `<select>`, `<input type="range|color">`, `title=`, or em dashes. Custom segmented mode pills (`Game`, `Movie`, `Cast`) and custom toggle pills only.

## 3. Verification & Docs Plan
- **Automated Tests (`tests/beamstream.test.js`)**:
  - `suggestLayoutForSource()` unit tests (`MAME`/`Flycast` -> `arcade`, `Dolphin`/`PCSX2` -> `gamepad`).
  - Stream Mode (`game`/`movie`/`cast`) option isolation tests (`airgapMode` & `customIceServers` preserved).
  - Haptic Rumble clamping + spectator rejection tests.
  - `raise_hand` rate-limit + Hot-Seat Swap input-zeroing tests.
  - `GET /api/stream/snapshot` auth + `panicLocked` rejection tests.
- **Audits & CI**:
  - `npm run audit:static`, `npm run audit:deep` (3-round soak + E2E), `docs/beamstream.html` sync, and post-push GitHub Actions CI verification (Rule 12).
