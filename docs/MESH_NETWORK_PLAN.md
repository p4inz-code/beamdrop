# BeamDrop + BeamStream Shared Network Mesh Plan (v4.1.0)

## Goal
Connect every PC and mobile device on one network (home Wi-Fi, Ethernet, USB tethering, Tailscale, ZeroTier, or WireGuard) into a single trusted peer list while keeping **BeamDrop** and **BeamStream** as two separate, focused apps.

## Capacity & Custom Builds Policy
- **BeamDrop Room Mode**: Raised from **64** to **128** simultaneous connected devices, using coalesced WebSocket updates so large rooms stay smooth.
- **BeamStream**: Up to **16** concurrent WebRTC viewers per host with `getStats()` per-viewer bitrate scaling, plus **P1-P4** controller slots.
- **Custom Enterprise / Event Builds**: Capacities above 128/16, custom defaults, or branded installers are offered as paid custom builds on request via `atharvapatil.tech` or GitHub Issues.

## 1. Shared Discovery Core (`src/shared/mesh.js`)
1. **mDNS Discovery**: Finds nearby BeamDrop (`5050`) and BeamStream (`5070`) hosts on local Wi-Fi and Ethernet.
2. **UDP LAN Beacon**: Lightweight local broadcast packet so PCs on Windows/macOS/Linux see each other even when mDNS is blocked.
3. **VPN & Manual Peer List**: Save `Tailscale`, `ZeroTier`, or `WireGuard` peer IPs in user data (`peers.json`). Each peer is probed over `/api/health` to show live online status and capabilities (`Drop`, `Stream`, or `Both`).

## 2. High-End Security Across the Mesh
1. **Discovery Never Grants Access**: Seeing a PC on the Network Peers list only displays its device label, IP, and available apps. No files, clipboard entries, or video streams are exposed without pairing.
2. **Mutual PIN / Approval Pairing**: Connecting to another PC requires its 4-digit PIN (or Trusted Device approval), `timingSafeEqualStr` verification, and rate limiting.
3. **Strict Origin, Token TTL, and Airgap Mode**: Cross-origin WebSocket upgrades are rejected (`403`), Stream pairing tokens expire after 10 minutes, and Airgap Mode enforces zero external STUN/TURN or update traffic.
4. **Mesh Panic Lock**: Clicking **Panic Lock** immediately revokes all active file tokens, WebRTC peer connections, and remote controller inputs across the host.

## 3. UI Integration (Both Apps)
- **BeamDrop (`Connect` / `Share`)**: Shows **Network Peers** (nearby PCs running BeamDrop or BeamStream) with 1-click **Push File to PC** and **Open Stream** actions, plus **Add VPN Peer**.
- **BeamStream (`Stream Host` / `Viewers`)**: Shows the same **Network Peers** list so any PC on the network can start watching another PC's stream or join as a controller in one click.

## 4. Build & Test Order
1. Build `src/shared/mesh.js` (UDP beacon + manual VPN peer probing + capability detection) and raise BeamDrop Room Mode cap from `64` to `128`.
2. Wire **Network Peers** into `BeamDrop` (`src/server.js`, `src/renderer/`) and `BeamStream` (`apps/beamstream/server.js`, `apps/beamstream/renderer/`).
3. Add Red-Team & stress tests (`tests/mesh.test.js`) proving 128-session Room Mode stability, unauthorized peer rejection, VPN peer probing, and Panic Lock revocation.
4. Update `docs/` (`index.html`, `beamstream.html`, `guide.html`, `security.html`, `README.md`) to reflect the `128`-device mesh capacity.
