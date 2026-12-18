# BeamDrop & BeamStream: Figma-Grade Suite UI/UX Redesign Plan

## 1. Design Philosophy (P4inz Signature System)
Build one cohesive, hardware-inspired workspace across **BeamDrop**, **BeamStream**, **Mobile Web UI**, and the **Custom Option B Installer** — zero generic AI gradients, zero flat single-color slabs, and zero native OS controls (`<select>`, `range`, `color`, `title=`).

## 2. Token Architecture (Strict Dark & Light Parity)
| Layer | Dark Token | Light Token | Purpose |
|---|---|---|---|
| Canvas Base | `#09090b` | `#eef0f4` | App backdrop & recessed inputs |
| Elevated Surface | `#111115` | `#ffffff` | Cards, modals, buttons, triggers |
| Navigation Rail | `#0c0c0f` | `#f6f7f9` | Left nav & settings sidebar |
| Hairline Border | `rgba(255,255,255,0.13)` | `rgba(15,23,42,0.16)` | Card & section framing |
| Interactive Border | `rgba(255,255,255,0.24)` | `rgba(15,23,42,0.28)` | Buttons, inputs, active tabs |
| Shadow Tokens | `--shadow-sm`, `--shadow-md` | `--shadow-sm`, `--shadow-md` | Clear visual separation |
| Motion Curve | `cubic-bezier(0.22,1,0.36,1)` | `cubic-bezier(0.22,1,0.36,1)` | Crisp transitions + `reduced-motion` |

## 3. Pixel-Level Spatial Layout
1. **Window Chrome & Z-Index Contract**:
   - `.main-canvas` (`z-index: 1`), `.titlebar` (`z-index: 40`), `.custom-select.open` (`z-index: 150`), `.custom-select-menu` (`z-index: 500`), `.modal` (`z-index: 600`).
   - Active `[data-tip]` tooltips automatically hide when a `.custom-select` is open.
2. **Unified Workspace Shell (BeamDrop + BeamStream)**:
   - **Left Rail (`216px`)**: Dual-tone signature mark, segmented navigation with `3px` accent indicator, and pinned bottom **Quick Pair Card** (QR + PIN + Copy Link).
   - **Main Canvas**: Clean header bar (Title, Subtitle, Primary elevated CTA + Secondary outlined actions), structured Bento/Split cards (`10px` radius, `1px` border, `--shadow-sm`), and `tabular-nums` telemetry.
3. **Two-Column Kanvaz Settings Modal (`860x620px`) & In-App "More from P4inz" Studio Hub**:
   - Shared across both **BeamDrop** and **BeamStream** (`beamstream-settings.json` persistence):
   - Left `224px` sidebar (`Search settings...` + vertical category tabs) + right scrollable cards (`Appearance & Accent`, `Stream & NDA Watermark`, `Privacy & Security`, `System & Support`, and **More from P4inz**).
   - Dedicated **More from P4inz Interactive Labs** view/cards directly inside **both** BeamDrop and BeamStream featuring **BeamDrop**, **BeamStream**, **Kanvaz**, **Kinoz**, **OutlineDesk**, and **atharvapatil.tech** (1-click launch/open over verified HTTPS).
4. **Mobile Web UI & Stream Viewer**:
   - Frosted `backdrop-filter: blur(16px)` top/bottom bars, `16:9` elevated media cards, custom sort pills, tactile `scale(0.97)` press physics, and optional non-dismissible **NDA Viewer Watermark**.
5. **Custom Option B Installer (`src/installer/`)**:
   - Two-pane installer card: Suite selector (`BeamDrop` + `BeamStream` + Shortcuts + Context Menu + Firewall) + animated step progress & post-repair receipt.

## 4. Security, Isolation & Verification Plan (Rule 11)
- **Security**: Strict CSP (`default-src 'self'`), XSS-safe `textContent` rendering for NDA watermarks and logs, prototype-pollution-safe settings sanitization, and `redactSecrets()` on all support exports.
- **Verification**: Unit tests for `BeamStream` settings store & NDA watermark, Playwright UI/z-index/overflow E2E checks, `npm run audit:static`, `npm run audit:deep` (3-round soak), and post-push GitHub Actions CI verification (Rule 12).
