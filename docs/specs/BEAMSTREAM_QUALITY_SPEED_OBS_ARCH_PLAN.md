# BeamStream Next-Gen Architecture & Deep OBS Analysis

**Status:** Planned (Pending Owner Go)  
**Scope:** Achieving `Quality = Speed = Fast Sync` on LAN/USB by adopting `libobs`-style GPU/thread isolation in BeamStream, plus remaining studio features.

---

## 1. Deep Analysis: How OBS Studio (`libobs`) Works Internally

OBS Studio achieves near-zero CPU overhead and locked 60/120/240 fps because **video pixels stay on the GPU from capture to encode**, and **UI, Capture, Compositing, Audio, Encoding, and Output run on separate clock-locked threads**:

1. **Zero-Copy GPU Capture (`obs_source`)**
   - On Windows, OBS uses **DXGI Desktop Duplication**, **Windows Graphics Capture (WGC)**, or its injected DirectX/Vulkan hook (`graphics-hook64.dll`) to grab frames directly as a GPU texture (`ID3D11Texture2D` in VRAM).
   - Frames never touch system RAM on capture.
2. **GPU Compositor Thread (`obs_graphics_thread`)**
   - Runs on a dedicated high-precision timer (`os_sleepto_ns`) locked to the target frame rate (`60` / `120` fps).
   - Composites every visible scene source in a single **Direct3D11 / OpenGL** pass using HLSL/GLSL shaders: crop, bicubic/lanczos scaling, color-space conversion (`Rec.709`), **HDR-to-SDR tone-mapping** (Reinhard/Hable), 3D LUTs, chroma key, and masks.
   - Frame compositing typically takes **0.2 ms to 0.8 ms** on GPU.
3. **Sample-Accurate Audio Engine (`audio_thread`)**
   - Runs independently at `48 kHz` float32 using lock-free ring buffers.
   - Applies per-track DSP (Noise Suppression, Gate, Compressor, Limiter, Sidechain Ducking) and stamps every audio buffer against the same monotonic **QPC master clock** (`os_gettime_ns()`), keeping audio/video drift below ~5 ms.
4. **Direct Hardware Encode (`NVENC` / `QSV` / `AMF`)**
   - OBS converts the final composited VRAM texture to `NV12` on the GPU and passes the shared GPU handle straight into the hardware ASIC encoder (`NVENC`, QuickSync, AMF).
   - Because the frame never leaves VRAM, encoding `1080p60` or `4K60` uses almost zero CPU.
5. **Isolated Output & Muxer Threads (`obs_output`)**
   - Recording (crash-safe MKV / fragmented MP4) and Streaming (RTMP / SRT / WHIP WebRTC) pull encoded packets from a shared circular packet buffer.
   - If network Wi-Fi stalls, the output thread drops or paces packets **without stalling the capture, compositor, or local recording**.

---

## 2. BeamStream Today vs. OBS Architecture

| Layer | OBS Studio (`libobs`) | BeamStream Today | Gap to Close |
| :--- | :--- | :--- | :--- |
| **Capture** | WGC / DXGI / Game Hook on VRAM | Electron `desktopCapturer` -> `MediaStream` | Keep zero-copy direct track when unfiltered; avoid extra video elements |
| **Compositor** | D3D11/GLSL single-pass GPU shaders | 2D `<canvas>` + CPU `getImageData` Chroma Key | Move Crop, LUT, HDR Tone-Map, Chroma Key & Masks into a **WebGL2 fragment shader** |
| **Clock / Sync** | Monotonic QPC clock (`< 5ms` A/V drift) | Browser WebRTC playout + `playoutDelayHint = 0` | Add `jitterBufferTarget = 0` + **Live-Edge Drift Guard (`> 80ms` snap)** |
| **Rate Control** | Strict CBR/VBR + low-latency B-frames=0 | WebRTC GCC ramp-up + `b=AS:40000` | Add **`250ms` loss-aware bitrate ladder** (`40 -> 25 -> 15 Mbps`, `maintain-framerate`) + **WebCodecs `realtime` tier** |
| **Network** | Wired / RTMP / WHIP | LAN Wi-Fi / USB / Tailscale + binary WS fallback | Auto-prioritize **USB Tethering (`< 1ms` RTT)** in QR card + UI |
| **UI Isolation** | Qt UI never blocks encoder/compositor | Renderer shares main JS thread with UI & fallback `toBlob` | Move heavy encode/recording off main UI thread (`Worker` / FFmpeg child process) |

---

## 3. Master Todo & Implementation Plan (`Quality = Speed = Fast Sync`)

### Track A: Core Speed, Sync & GPU Pipeline (Priority 1)
1. **WebGL2 GPU Compositor Shader Pass (`< 0.3 ms/frame`)**
   - Implement a WebGL2 shader pipeline in `apps/beamstream/compositor.js` (with clean 2D Canvas fallback for headless/Node tests) handling **Crop, Exposure/Gamma, HDR-to-SDR Tone-Map (Reinhard), LUTs (`Film`/`Warm`/`Noir`), Chroma Key, and Masks** completely on GPU with zero `getImageData` CPU readback.
2. **Zero-Buffer Viewer Sync & Drift Lock**
   - In `apps/beamstream/viewer/viewer.js`, set `receiver.jitterBufferTarget = 0` on all incoming `RTCRtpReceiver` tracks.
   - Add **Live-Edge Drift Guard**: check `vid.buffered` every `500ms`; if playback falls `> 80ms` behind live edge, seek forward to live edge so audio & video never drift.
3. **Loss-Aware LAN Bitrate Ladder (`250ms` Telemetry Loop)**
   - In `apps/beamstream/renderer/app.js`, monitor `remote-inbound-rtp` packets lost & RTT every `250ms`.
   - Step bitrate cleanly (`40 -> 25 -> 15 -> 8 Mbps`) if packet loss `> 1%` while keeping `degradationPreference: 'maintain-framerate'`, then ramp back up when loss clears.
4. **USB Tethering Fast-Path Priority**
   - Detect USB RNDIS/tethering interface (`classifyInterface` -> `'usb'`) and auto-select/badge it in the QR card (`USB Fast Sync · <1ms RTT · 40 Mbps+`) so users get instant wired speed over a phone cable.
5. **WebCodecs `realtime` Pro Transport (Optional Tier)**
   - Use `VideoEncoder` (`hardwareAcceleration: 'prefer-hardware'`, `latencyMode: 'realtime'`, `bitrateMode: 'constant'`, keyframe every 1s) -> binary WebSocket -> `VideoDecoder` on supported browsers to eliminate WebRTC GCC warmup completely.

### Track B: Remaining Studio Features & Driver Parity (Priority 2)
6. **True Animated GIF Frame Loop on Canvas**: Decode `.gif` sources via `ImageDecoder` so canvas GIF overlays animate natively instead of freezing on frame 0.
7. **Custom Stinger Video Transitions**: Allow uploading a short `.webm` stinger with a configurable cut-point (`ms`) across scene transitions.
8. **On-Stream Room Chat Overlay & Animated Lower-Third Alerts**: Render live room chat and `P1 Joined` / `Now Playing` / `Highlight Saved` banners directly on canvas (respecting Rule 17 & Rule 25 Reduce Motion).
9. **Dedicated FFmpeg Hardware Encode / Crash-Safe Live MKV Pipe**: Stream encoded frames to `ffmpeg` (`h264_nvenc` / `h264_qsv` / `h264_amf`) in a separate process so 4K/60fps local MKV recording never impacts UI or WebRTC.
10. **Native `ViGEmBus` Xbox 360 Controller Bridge**: Upgrade `apps/beamstream/os-input.js` from keyboard fallback to native virtual XInput controller injection when `ViGEmBus.sys` is installed.
11. **Mobile Pinch-to-Zoom**: Support two-finger pinch-to-zoom and pan on the mobile player stage.

---

## 4. Verification Plan
- Unit tests for WebGL2/2D parity (`hdrToneMap`, `chromaKey`, `crop`), `jitterBufferTarget` wiring, USB interface priority, and `ImageDecoder` GIF fallback.
- Real-browser Playwright tests verifying live-edge drift catch-up, bitrate ladder adaptation, zero UI-thread stall, and multi-device sync.
