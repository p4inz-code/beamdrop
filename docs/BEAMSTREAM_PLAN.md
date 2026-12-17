# BeamStream Implementation Plan (v1.0.0)

## What BeamStream Solves
BeamStream is a standalone companion app in the `p4inz-code/beamdrop` repository. It solves three problems without cloud relays, accounts, or client app installs:
1. **Browser Couch Co-Op & Playtesting**: One PC hosts a game or build; up to 4 phones scan a QR code to join as `P1`-`P4` wireless controllers, and up to 16 viewers can watch in Room Mode.
2. **Wireless Second Screen & Remote Desk**: Any tablet, phone, or second PC browser acts as a zero-cloud extra monitor or remote desktop over Wi-Fi, USB tethering, Tailscale, ZeroTier, or WireGuard.
3. **Self-Hosted Game Companion (`/ws/game-sdk`)**: Locally hosted games connect to `ws://127.0.0.1:5060/ws/game-sdk` to read `P1`-`P4` controller slots and inputs directly.

## Build Order

### Phase 1: Core Streaming & Wireless Second Screen
1. **Signaling & Auth (`apps/beamstream/server.js`)**:
   - Rate-limited 4-digit PIN auth, 10-minute pairing tokens, WebSocket origin checks, Airgap `iceServers: []` enforcement, and 16-viewer cap.
   - `Panic Lock` drops all viewers, revokes tokens, and zeroes held inputs.
2. **Desktop Host Capture (`apps/beamstream/main.js`, `apps/beamstream/renderer/`)**:
   - `desktopCapturer` source picker (Displays + Game/App Windows + System Audio).
   - Network adapter selector (`Wi-Fi`, `USB Tether`, `Tailscale`, `ZeroTier`, `WireGuard`, `Bridge`).
   - Quality presets (`Auto`, `1080p60`, `720p60`, `480p30`) and per-viewer `getStats()` bitrate scaling.
3. **Browser Player (`apps/beamstream/viewer/`)**:
   - Fullscreen `<video>` player with `LIVE`, `FPS`, and `RTT ms` HUD, audio unmute, and View-Only / Second-Screen mode.

### Phase 2: 5 Controller Presets & OS Input Execution
4. **5 Switchable Phone Controller Presets (`apps/beamstream/viewer/`)**:
   - **Full Gamepad** (dual sticks, D-pad, ABXY, L/R triggers, Start/Select)
   - **Arcade 6-Button** (D-pad + 6 action buttons)
   - **Racing** (steering pad/slider + Gas/Brake pedals)
   - **Touchpad + WASD** (relative mouse trackpad, left/right click, scroll, WASD keys)
   - **Party Buzzer** (large 1-4 color/label buzzer buttons for local trivia/party games)
5. **Safe Windows Input Execution (`apps/beamstream/input-bridge.js`, `apps/beamstream/os-input.js`)**:
   - Disabled by default; requires master toggle, per-viewer `P1`-`P4` slot, and `Panic Lock == false`.
   - Executes Mouse/Keyboard via a safe fixed-argument Windows helper (zero shell string interpolation) and supports optional **ViGEmBus** virtual Xbox 360 controller detection with clean fallback notice if the driver is not installed.
   - Dead-man auto-zeroing releases held keys and sticks after 500 ms of stall or disconnect.

### Phase 3: Sample Co-Op Game, Standalone Packaging & Docs
6. **Sample Self-Hosted Co-Op Game (`apps/beamstream/examples/coop-arena.html`)**:
   - Minimal 1-file HTML5 arena game wired to `ws://127.0.0.1:5060/ws/game-sdk` so users can test 2-4 phone controllers immediately.
7. **Standalone Build & Release (`package.json`, `.github/workflows/`)**:
   - Separate `BeamStream` build script (`npm run dist:beamstream`) producing standalone `BeamStream Setup` / `BeamStream Portable` assets alongside BeamDrop.
8. **Tests & Website Sync (`tests/beamstream.test.js`, `docs/beamstream.html`)**:
   - Unit, security, and Playwright UI tests (zero native controls, zero overflow, dark/light contrast, 5 controller presets, `/ws/game-sdk` forwarding, Panic Lock).

## What Is Not Included
- Cloud relay servers, user accounts, or telemetry.
- Automatic installation of kernel drivers (ViGEmBus is detected and optional; Mouse/Keyboard + `/ws/game-sdk` work out of the box).
- Unsolicited macOS/Linux virtual gamepad kernel drivers (Windows first, cross-platform `/ws/game-sdk` everywhere).
