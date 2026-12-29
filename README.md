# iot-media-hub

[中文文档](README.zh-CN.md)

A 100% pure-Lin live streaming server, low-latency FEC co-hosting engine, cross-platform desktop/web player bridge, and southbound IoT gateway — built with **zero `unsafe`**, **zero FFI/CGO**, and **zero external native dependencies**.

## Architecture (v0.2.0)

`iot-media-hub` composes 12 pure-Lin community packages into a unified media & IoT hub:

| Layer | Module | Dependencies | Capabilities |
|---|---|---|---|
| **Ingestion & Fanout** | `src/stream_hub.lin`, `src/mpegts.lin` | `rtsp` | RTMP 1.0 publish, H.264 SPS/PPS/IDR GOP instant-start cache (`rtsp.GopCache`), monotonic PTS clamping, bounded slow-subscriber drop queues (`64` frames), HTTP-FLV bulk fanout (`6.76 GB/s`), **playable ISO/IEC 13818-1 HLS MPEG-TS (`.ts`) 188B muxer** (PAT/PMT + CRC-32/MPEG-2 + 90 kHz PTS/DTS PES + `/live/<id>/index.m3u8` & `seg_<seq>.ts` with traversal guards), O(1) sliding-window LL-HLS (`#EXT-X-PART`), MJPEG multipart push, HMAC-SHA256 expiring publish tokens with anti-replay. |
| **UDP RTP/RTCP Media Plane** | `src/rtp_udp.lin` | `rtsp`, `std.net` | Real UDP RTP/RTCP socket receiver (`UdpRtpMediaReceiver`) with SSRC pinning, 16-bit sequence wraparound, 64-packet duplicate/reorder bitmap, RFC 3550 jitter & loss tracking, RFC 6184 H.264 Single-NALU & FU-A reassembly (`<= 2 MiB` frame bound), and live RTCP SR -> RR response over UDP. |
| **GB/T 28181 PS & SIP** | `src/gb28181.lin` | `rtsp` | Overflow-safe MPEG-PS demuxer (`0x000001BA` Pack / `0xBB` System / `0xBC` PSM / `0xE0` Video / `0xC0` Audio PES -> Annex-B NALU) wired into `StreamRegistry`, plus stateful GB/T 28181 SIP session machine (`REGISTER` SHA-256 Digest `nc` anti-replay, `MESSAGE` Keepalive with XXE block, `INVITE`/`ACK`/`BYE`). |
| **Embedded MQTT Broker** | `src/mqtt_bridge.lin` | `smart-mqtt`, `mqtt` | Real embedded `smart-mqtt` TCP Broker (`IotMqttHub`) publishing Modbus/TSDB readings to `iot/<dev>/telemetry` and GOP-linked alerts to `iot/<dev>/alarm`, while capturing client control commands on `iot/+/cmd`. |
| **TLS 1.3 HTTPS & RTMPS** | `src/tls_listeners.lin` | `tls`, `tlcp` | Native TLS 1.3 (+ optional mTLS) `HubHttpsServer` (FLV, HLS `.ts`, LL-HLS, MJPEG, WebStudio, APIs) and `HubRtmpsServer` (RTMP 1.0 over TLS 1.3) with fail-closed PEM/mTLS CA validation and zero-downtime certificate hot-swap (`SwapCert`). |
| **Co-Hosting & Danmaku** | `src/cohost_danmaku.lin` | `lin-link` | Paired X25519 + AES-256-GCM multiplexed channel (`lin_link.MuxSession`) with Reed-Solomon `RS(10, 4)` FEC recovering >15% packet loss + reordering; per-user token-bucket rate-limited danmaku (`429`) with strict HTML & JSON escaping. |
| **Player & Studio GUI** | `src/player_bridge.lin` | `video`, `media-player`, `gui-kit` | Cross-layer Dependency Inversion (`Vp8VideoCodec` implements `media_player.VideoCodec` via pure-Lin `video.DecodeVp8Keyframe`), `AudioMaster` `<= 40ms` A/V sync + 3-band EQ + VU + LRC lyrics, and `gui-kit` `SoftwareSurface` dock layout + RGBA viewport blit + timeline scrubber + status bar. |
| **Southbound IoT Gateway** | `src/iot_gateway.lin` | `modbus`, `tsdb-ring`, `rtsp` | Modbus RTU CRC-16 register decoding, MQTT-lite telemetry parsing (`<= 4 KiB`), Gorilla XOR time-series compression & range aggregation (`tsdb-ring`), XXE-protected ONVIF WS-Discovery, CRLF-protected GB28181 SIP registration, and threshold alarms that automatically capture the linked camera's latest GOP IDR snapshot. |
| **Studio Web Console** | `src/web_studio.lin` | `loom-ui` | `loom-ui` Lin Cyan dual-theme SSR studio dashboard + strictly escaped `/api/iot/telemetry` and `/api/danmaku` JSON endpoints + mandatory `CSP`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy` headers. |
| **Concurrent Server & CLI** | `src/server.lin`, `cmd/iot-media-hub/main.lin` | `std.net`, `std.sync` | Concurrent multi-protocol server (HTTP + RTMP 1.0 + RTSP 1.0 + optional `--mqtt-listen`, `--rtp-udp-listen`/`--rtcp-udp-listen`, `--https-listen`, `--rtmps-listen` with `--tls-cert`/`--tls-key`/`--tls-ca`/`--tls-require-client-cert`). Network modules are gated by `@file:When(BuildTarget.HAS_NET && BuildTarget.HAS_THREADS)`. |

## Quick Start

### Run the Standalone Server

```bash
lin build --opt speed --strip cmd/iot-media-hub
./iot-media-hub \
  --http-listen 127.0.0.1:8080 \
  --rtmp-listen 127.0.0.1:1935 \
  --rtsp-listen 127.0.0.1:8554 \
  --mqtt-listen 127.0.0.1:1883 \
  --rtp-udp-listen 127.0.0.1:30000 \
  --rtcp-udp-listen 127.0.0.1:30001
```

Optional TLS 1.3 (+ mTLS):

```bash
./iot-media-hub \
  --https-listen 127.0.0.1:8443 \
  --rtmps-listen 127.0.0.1:1936 \
  --tls-cert server.crt --tls-key server.key \
  --tls-ca client-ca.crt --tls-require-client-cert
```

### HTTP / HTTPS Endpoints

- `GET /` — `loom-ui` Lin Cyan dual-theme studio dashboard (`CSP`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`)
- `GET /live/<stream>/index.m3u8` — Standard playable HLS MPEG-TS media playlist (`#EXT-X-VERSION:3`)
- `GET /live/<stream>/seg_<seq>.ts` — ISO/IEC 13818-1 188-byte MPEG-TS segment (`Content-Type: video/mp2t`, strict filename traversal guard)
- `GET /live/<stream>.flv` — HTTP-FLV instant-start stream (seeded from GOP cache)
- `GET /live/<stream>.m3u8` — Low-Latency HLS (`#EXT-X-PART`) playlist
- `GET /live/<stream>.mjpg` — `multipart/x-mixed-replace` MJPEG frame push
- `GET /api/iot/telemetry` — Gorilla TSDB summary, registered cameras, and alarm GOP snapshots
- `POST /api/danmaku` — Rate-limited danmaku ingestion (`429 Too Many Requests` on burst overflow)
- `GET /api/danmaku` — Escaped danmaku history feed

### Protocols

- **RTMP 1.0 & RTMPS (`--rtmp-listen` / `--rtmps-listen`)**: Full C0/C1/C2/S0/S1/S2 1536-byte handshake, AMF0 `connect` / `publish`, and FLV AVC video tag unwrapping into the shared GOP cache (plaintext or native TLS 1.3).
- **RTSP 1.0 (`--rtsp-listen`)**: `OPTIONS`, `DESCRIBE`, `SETUP`, `PLAY`, `TEARDOWN` with SHA-256 Digest authentication and strictly monotonic `nc` anti-replay enforcement.
- **UDP RTP/RTCP (`--rtp-udp-listen` / `--rtcp-udp-listen`)**: Live H.264 RTP datagram reassembly + RTCP SR/RR statistics & feedback.
- **GB/T 28181 SIP + MPEG-PS**: Stateful `REGISTER`/`MESSAGE`/`INVITE`/`ACK`/`BYE` + PS demuxing into `StreamRegistry`.
- **Embedded `smart-mqtt` Broker (`--mqtt-listen`)**: Real MQTT 3.1.1 / 5.0 pub/sub for `iot/<dev>/telemetry`, `iot/<dev>/alarm`, and `iot/+/cmd`.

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

- **v0.2.0 Native `aarch64-macos --opt speed --strip` Binary** (all 6 listeners: HTTP/HLS-TS + RTMP + RTSP + embedded `smart-mqtt` + UDP RTP/RTCP + TLS 1.3 HTTPS/RTMPS): **`4.0 MiB`** (`4,234,900 bytes`), Idle RSS **`3.47 MiB`** (`3,552 KiB`), Live RSS **`4.17 MiB`** (`4,272 KiB`)
- **v0.1.0 Static `x86_64-linux --no-libc --strip` Binary**: `1.3 MiB`
- **3-Way Bit-Identical Parity**: Verified identical FLV, alarm GOP snapshot, `gui-kit` RGBA framebuffer hashes, and `0 us` A/V drift across `native`, `wasm32-wasi` (`363 KiB`), and `js-none` (`1.1 MiB`).
- **Mobile Pure-Core Builds**: `aarch64-android --shared` (`353 KiB` `.so`), `aarch64-ios --static` (`857 KiB` `.a`), `aarch64-ohos --shared` (`337 KiB` `.so`).

## License

Apache-2.0 — see [LICENSE](LICENSE).
