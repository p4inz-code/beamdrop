# P4inz Private Network Ecosystem & Licensing Plan (BeamDrop + BeamStream + BeamGuard)

## 1. Ecosystem Architecture (Zero-Cloud Studio Suite)
Three focused apps sharing one verified `src/shared/` security, mesh discovery, and diagnostics core:
1. **BeamDrop (Private Storage & Transfer)**:
   - Up to 1 TB single-file chunked transfers, ZIP64 folder streaming, HTTP 206 playback, Collect Mode inbox, and always-on **Vault / NAS nodes** (`--vault` / Docker) with block-level SHA-256 deduplication and deterministic folder delta sync.
2. **BeamStream (Private Live Streaming & Controllers)**:
   - 1-to-16 WebRTC screen, game, 24-emulator, and movie streaming with 3-tier automatic fallbacks, P1-P4 phone controllers, haptic rumble, `/stream?hud=0` TV/OBS mode, and `/ws/game-sdk` bridge.
3. **BeamGuard (Private Network Control Plane)**:
   - Dedicated Zero-Trust mesh & security daemon/console: `Ed25519` TOFU trusted device identity, Tailscale/ZeroTier/WireGuard peer policy enforcement, Airgap 0-egress verification, centralized redaction-safe audit logs, and suite-wide **Panic Lock** kill-switch.

## 2. Licensing & Studio Monetization Strategy
1. **Free Open Source (GPL-3.0-or-later + Mandatory Attribution)**:
   - Anyone can use, inspect, and self-customize the source code for free under **GNU GPL-3.0-or-later**, which legally requires:
     - Preserving all copyright notices (`Atharva Patil / p4inz-code`) and the `NOTICE` file.
     - Disclosing source code under GPL-3.0 for any distributed modified builds ("Share-Alike").
   - **Important note on custom license wording**: To keep OSI-compliant open-source status while enforcing credit, keep GPL-3.0 + prominent `NOTICE` attribution (not a custom "pay-per-free-fork" clause inside GPL-3.0, which would make it non-GPL).
2. **Commercial Studio License & Paid Custom Builds**:
   - Studios, enterprises, or labs that want **closed-source / white-label distribution**, **higher default caps** (e.g., 500+ Room Mode guests, 64+ stream viewers), **custom branding/installers**, or **dedicated deployment support** purchase a separate **Commercial Studio License** from Atharva Patil (`atharvapatil.tech`).

## 3. Pre-Implementation Security & Verification Audit (Rule 11)
- **Zero-Trust Auth**: Every Vault/Mesh/Guard endpoint enforces PIN/Ed25519 token verification, IP binding, strict CSP, `nosniff`, and Panic Lock revocation.
- **`P4INZ_RULES` Compliance**: Zero native `<select>`, `<input type="range|color">`, `title=`, or em dashes across all apps and docs.
- **Verification**: Every new app or shared module requires isolated unit tests, adversarial Red/Blue security gates, `npm run audit:static`, `npm run audit:deep` (3-round soak), and post-push GitHub Actions CI verification (Rule 12).
