# iot-media-hub

[中文文档](README.zh-CN.md)

A 100% pure-Lin live streaming server, low-latency FEC co-hosting engine, cross-platform desktop/web player bridge, and southbound IoT gateway — built with **zero `unsafe`**, **zero FFI/CGO**, and **zero external native dependencies**.

## Architecture

`iot-media-hub` composes 8 pure-Lin community packages into a unified media & IoT hub:

| Layer | Module | Dependencies | Capabilities |
|---|---|---|---|
| **Ingestion & Fanout** | `src/stream_hub.lin` | `rtsp` | RTMP 1.0 publish, H.264 SPS/PPS/IDR GOP instant-start cache (`rtsp.GopCache`), monotonic PTS clamping, bounded slow-subscriber drop queues (`64` frames), HTTP-FLV bulk fanout (`6.76 GB/s`), O(1) sliding-window LL-HLS (`#EXT-X-PART`), MJPEG multipart push, HMAC-SHA256 expiring publish tokens with anti-replay. |
| **Co-Hosting & Danmaku** | `src/cohost_danmaku.lin` | `lin-link` | Paired X25519 + AES-256-GCM multiplexed channel (`lin_link.MuxSession`) with Reed-Solomon `RS(10, 4)` FEC recovering >15% packet loss + reordering; per-user token-bucket rate-limited danmaku (`429`) with strict HTML & JSON escaping. |
| **Player & Studio GUI** | `src/player_bridge.lin` | `video`, `media-player`, `gui-kit` | Cross-layer Dependency Inversion (`Vp8VideoCodec` implements `media_player.VideoCodec` via pure-Lin `video.DecodeVp8Keyframe`), `AudioMaster` `<= 40ms` A/V sync + 3-band EQ + VU + LRC lyrics, and `gui-kit` `SoftwareSurface` dock layout + RGBA viewport blit + timeline scrubber + status bar. |
| **Southbound IoT Gateway** | `src/iot_gateway.lin` | `modbus`, `tsdb-ring`, `rtsp` | Modbus RTU CRC-16 register decoding, MQTT-lite telemetry parsing (`<= 4 KiB`), Gorilla XOR time-series compression & range aggregation (`tsdb-ring`), XXE-protected ONVIF WS-Discovery, CRLF-protected GB28181 SIP registration, and threshold alarms that automatically capture the linked camera's latest GOP IDR snapshot. |
| **Studio Web Console** | `src/web_studio.lin` | `loom-ui` | `loom-ui` Lin Cyan dual-theme SSR studio dashboard + strictly escaped `/api/iot/telemetry` and `/api/danmaku` JSON endpoints + mandatory `CSP`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy` headers. |
| **Concurrent Server & CLI** | `src/server.lin`, `cmd/iot-media-hub/main.lin` | `std.net`, `std.sync` | 3-listener concurrent server (HTTP + real TCP RTMP 1.0 handshake/AMF0/FLV-AVC publish + real TCP RTSP 1.0 with SHA-256 Digest `nc` anti-replay). Guarded by `@file:When(BuildTarget.HAS_NET && BuildTarget.HAS_THREADS)` so the core library compiles cleanly on `wasm32-wasi`, `js-none`, and mobile targets. |

## Quick Start

### Run the Standalone Server

```bash
lin build --opt speed --bin iot-media-hub
./.lin/bin/iot-media-hub \
  --http-listen 127.0.0.1:8080 \
  --rtmp-listen 127.0.0.1:1935 \
  --rtsp-listen 127.0.0.1:8554
```

### HTTP Endpoints

- `GET /` — `loom-ui` Lin Cyan dual-theme studio dashboard (`CSP`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`)
- `GET /live/<stream>.flv` — HTTP-FLV instant-start stream (seeded from GOP cache)
- `GET /live/<stream>.m3u8` — Low-Latency HLS (`#EXT-X-PART`) playlist
- `GET /live/<stream>.mjpg` — `multipart/x-mixed-replace` MJPEG frame push
- `GET /api/iot/telemetry` — Gorilla TSDB summary, registered cameras, and alarm GOP snapshots
- `POST /api/danmaku` — Rate-limited danmaku ingestion (`429 Too Many Requests` on burst overflow)
- `GET /api/danmaku` — Escaped danmaku history feed

### Protocols

- **RTMP 1.0 (`--rtmp-listen`)**: Full C0/C1/C2/S0/S1/S2 1536-byte handshake, AMF0 `connect` / `publish`, and FLV AVC video tag unwrapping into the shared GOP cache.
- **RTSP 1.0 (`--rtsp-listen`)**: `OPTIONS`, `DESCRIBE`, `SETUP`, `PLAY`, `TEARDOWN` with SHA-256 Digest authentication and strictly monotonic `nc` anti-replay enforcement.

## Security Guarantees

- **Zero `unsafe` / Zero FFI**: No `std.ffi`, `@Extern`, `@Link`, or `unsafe` blocks anywhere in `src/` or `cmd/`.
- **Overflow-Safe Bounds**: All wire parsers use subtraction checks (`totalLen - off >= need`).
- **Auth & Anti-Replay**: Constant-time HMAC-SHA256 publish tokens (no length oracle) with bounded nonce replay table (`2,048` entries) and explicit secret zeroization (`Close()`), plus RTSP SHA-256 Digest `nc` anti-replay.
- **Injection & DoS Defenses**: Strict stream ID allowlist (`^[A-Za-z0-9_-]{1,64}$`), XXE rejection (`<!DOCTYPE`/`<!ENTITY`) on ONVIF XML, CRLF rejection on SIP/MQTT headers, bounded subscriber queues (`64` frames), bounded danmaku history (`500` items), and per-user token-bucket `429` throttling.

## Benchmarks (`lin bench --samples 5 --compare p3_base .`)

Measured on `aarch64-macos` with `lin 0.22.0-dev` (`--opt speed`), comparing optimized hot loops against baseline `p3_base`:

| Benchmark | Baseline (`p3_base`) | Optimized | Delta | Throughput | Memory / Allocs |
|---|---|---|---|---|---|
| `BenchGopInstantStartFanout` | `4.1 us` (`951.6 MB/s`) | **`564.5 ns`** | **`-86.2%`** | **`6.76 GB/s`** | **`0 B / 0 allocs`** |
| `BenchFlvHlsSegmentMux` | `3.1 us` (`4.6 KB / 8 allocs`) | **`2.1 us`** | **`-33.1%`** | **`466.4 MB/s`** | `3.1 KB / 3 allocs` |
| `BenchCoHostFec15PctLink` | `156.4 us` (`37.5 KB / 204 allocs`) | **`154.0 us`** | **`-1.5%`** | **`15.9 MB/s`** | `33.7 KB / 180 allocs` |
| `BenchPlayerSyncAndRender` | `98.6 us` (`5.1 KB / 20 allocs`) | **`98.5 us`** | **`-0.2%`** | **`39.7 MB/s`** | `4.8 KB / 16 allocs` |
| `BenchIotModbusTsdbIngest` | `369.6 ns` (`32 B / 1 alloc`) | **`220.5 ns`** | **`-40.3%`** | **`30.3 MB/s`** | **`0 B / 0 allocs`** |

## Footprint & Cross-Platform Verification

- **Static `x86_64-linux --no-libc --strip` Binary**: `1.3 MiB`
- **Native `aarch64-macos --strip` Binary**: `1.7 MiB` (Idle RSS `2.77 MiB`, Peak RSS `4.08 MiB` under concurrent RTMP/RTSP/HTTP load)
- **3-Way Bit-Identical Parity**: Verified identical FLV, alarm GOP snapshot, `gui-kit` RGBA framebuffer hashes, and `0 us` A/V drift across `native`, `wasm32-wasi` (`363 KiB`), and `js-none` (`1.1 MiB`).
- **Mobile Pure-Core Builds**: `aarch64-android --shared` (`353 KiB` `.so`), `aarch64-ios --static` (`857 KiB` `.a`), `aarch64-ohos --shared` (`337 KiB` `.so`).

## License

Apache-2.0 — see [LICENSE](LICENSE).
