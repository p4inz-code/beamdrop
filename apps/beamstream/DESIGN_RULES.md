# BeamStream Design Rules

1. **Zero OS Controls**: Every dropdown, switch, slider, dialog, and hover hint is custom-built. No native `<select>`, range `<input>`, OS alert, or `title` attribute tooltips.
2. **Broadcast Frame Geometry**: Sharp `6px` outer corners with `1px` hairlines (`rgba(255,255,255,0.08)` dark, `rgba(15,23,42,0.09)` light). No pill-shaped buttons, no frosted-glass blur cards, no glow shadows, and no gradient fills.
3. **Telemetry & Signal Language**: Latency (`ms`), bitrate (`Mbps`), FPS, and player slot tags (`P1`-`P4`, `SPEC`) use `Geist Mono` / `IBM Plex Mono` tabular numerals. Live state is always paired with a word (`LIVE`, `READY`, `LOCKED`), never color alone.
4. **Settle Motion Only**: Fast `120ms` `cubic-bezier(0.2, 0, 0, 1)` transitions with zero bounce or hover lift. A single "Reduce Motion" switch disables all transitions.
5. **Dual-Tone Brand Mark**: Crisp monitor frame in `currentColor` paired with a `#3b82f6` play-beam triangle.
