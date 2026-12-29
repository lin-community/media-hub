English | [简体中文](README.zh-CN.md)

# iot-media-hub

A 100% pure-Lin live streaming server, WebRTC-Lite WHIP/WHEP SFU & GB/T 28181-2022 SM3 surveillance platform, low-latency FEC co-hosting engine, cross-platform desktop/web player bridge, and southbound IoT gateway (`v0.3.0`) — built with **zero `unsafe`**, **zero FFI/CGO**, and **zero external native dependencies**.

## Installation

Requires **Lin `>=0.22.0`**.

```toml
[dependencies]
iot_media_hub = { pkg = "lin-community/iot-media-hub", version = "0.3.0" }
```

## Directory Layout (`src/` Acyclic DAG)

```text
iot-media-hub/
├── cmd/iot-media-hub/main.lin   # Standalone CLI (HTTP/WHIP/WHEP, RTMP, RTSP, MQTT, RTP, GB28181, TLS)
└── src/
    ├── iot_media_hub.lin        # Root facade (wasm32-wasi / target-independent core)
    ├── iot_media_hub_net.lin    # Network facade (HAS_NET && HAS_THREADS)
    ├── core/error.lin           # Typed error hierarchy & overflow-safe helpers
    ├── media/                   # mpegts.lin, player_bridge.lin, stream_hub.lin
    ├── iot/                     # cohost_danmaku.lin, iot_gateway.lin, mqtt_bridge.lin
    ├── webrtc/whip_whep.lin     # webrtc-lite WHIP/WHEP + ICE/DTLS/SRTP/SFU stream hub adapter
    ├── web/web_studio.lin       # Zero-CDN loom-ui + svg/icons/chart CSP-nonce studio dashboard
    ├── server/                  # server.lin (HTTP/WHIP/WHEP/RTMP/RTSP), webrtc_gateway.lin (UDP)
    ├── ingest/                  # gb28181.lin, gb28181_net.lin (gb28181 SM3/Catalog/PS), rtp_udp.lin
    └── tls/tls_listeners.lin    # TLS 1.3 (+mTLS) HTTPS & RTMPS listeners
```

## Architecture (v0.3.0)

`iot-media-hub` composes 16 pure-Lin community packages into a unified media, WebRTC, surveillance, and IoT hub:

| Layer | Module | Dependencies | Capabilities |
|---|---|---|---|
| **GB/T 28181-2022 Platform & PS** | `src/ingest/gb28181.lin`, `src/ingest/gb28181_net.lin` | `gb28181` | Powered directly by `lin-community/gb28181`: Sans-IO `GbServer` (`REGISTER` with **SM3 / SHA-256 / MD5** Digest + monotonic `nc` anti-replay, MANSCDP `Keepalive` / multi-channel `Catalog` / `PTZ`, platform & device `INVITE`/`ACK`/`BYE` with session reclamation), `PsDemuxer` + `Rfc4571Framer` MPEG-PS/RTP demux feeding `StreamRegistry`, plus live `Gb28181TcpHubBridge` (`GbSipTcpServer` + `GbRtpTcpReceiver`, Plain / TLS 1.3 / TLCP 1.1). |
| **WebRTC-Lite WHIP / WHEP SFU** | `src/webrtc/whip_whep.lin`, `src/server/webrtc_gateway.lin` | `webrtc-lite`, `rtsp` | Powered by `lin-community/webrtc-lite`: constant-time Bearer-authenticated `POST/PATCH/DELETE /whip/<stream>` (ingest) & `/whep/<stream>` (playback) HTTP signaling with Trickle ICE `ETag`/`If-Match`, real UDP `HubWebRtcUdpGateway` (`STUN/ICE-Lite` + `DTLS` + `SRTP/SRTCP` + `SfuRouter`), fanning out live WHIP media simultaneously to **WHEP SRTP subscribers** and **`StreamRegistry`** (HTTP-FLV / LL-HLS / Playable HLS `.ts`). |
| **Zero-CDN Studio Console** | `src/web/web_studio.lin` | `loom-ui`, `svg`, `icons`, `chart` | Zero-CDN Lin Cyan dual-theme SSR studio console with per-request CSPRNG `Content-Security-Policy` nonces (`default-src 'none'; style-src 'nonce-...'`, zero `'unsafe-inline'`, zero external CDNs), `svg.SanitizeSvg` XSS/SSRF sanitization, `icons.DefaultIconSet` inline vector icons, `chart.RenderSvg` inline live stream & IoT telemetry SVG charts, and strictly escaped JSON APIs. |
| **Ingestion & Fanout** | `src/media/stream_hub.lin`, `src/media/mpegts.lin` | `rtsp` | RTMP 1.0 publish, H.264 SPS/PPS/IDR GOP instant-start cache (`rtsp.GopCache`), monotonic PTS clamping, bounded slow-subscriber drop queues (`64` frames), HTTP-FLV bulk fanout, **playable ISO/IEC 13818-1 HLS MPEG-TS (`.ts`) 188B muxer** (PAT/PMT + CRC-32/MPEG-2 + 90 kHz PTS/DTS PES + `/live/<id>/index.m3u8` & `seg_<seq>.ts` with traversal guards), O(1) sliding-window LL-HLS (`#EXT-X-PART`), MJPEG multipart push, HMAC-SHA256 expiring publish tokens with anti-replay. |
| **UDP RTP/RTCP Media Plane** | `src/ingest/rtp_udp.lin` | `rtsp`, `std.net` | Real UDP RTP/RTCP socket receiver (`UdpRtpMediaReceiver`) with SSRC pinning, 16-bit sequence wraparound, 64-packet duplicate/reorder bitmap, RFC 3550 jitter & loss tracking, RFC 6184 H.264 Single-NALU & FU-A reassembly (`<= 2 MiB` frame bound), and live RTCP SR -> RR response over UDP. |
| **Embedded MQTT Broker** | `src/iot/mqtt_bridge.lin` | `smart-mqtt`, `mqtt` | Real embedded `smart-mqtt` TCP Broker (`IotMqttHub`) with configurable `allowAnonymous` / `StaticUsersAuth`, publishing Modbus/TSDB readings to `iot/<dev>/telemetry` and GOP-linked alerts to `iot/<dev>/alarm`, while capturing client control commands on `iot/+/cmd`. |
| **TLS 1.3 HTTPS & RTMPS** | `src/tls/tls_listeners.lin` | `tls` | Native TLS 1.3 (+ optional mTLS) `HubHttpsServer` (FLV, HLS `.ts`, LL-HLS, MJPEG, WebStudio, APIs) and `HubRtmpsServer` (RTMP 1.0 over TLS 1.3, rejecting invalid publish keys with no demo fallback) with fail-closed PEM/mTLS CA validation and zero-downtime certificate hot-swap (`SwapCert`). |
| **Co-Hosting & Danmaku** | `src/iot/cohost_danmaku.lin` | `lin-link` | Paired X25519 + AES-256-GCM multiplexed channel (`lin_link.MuxSession`) with Reed-Solomon `RS(10, 4)` FEC recovering >15% packet loss + reordering; per-user token-bucket rate-limited danmaku (`429`) with strict HTML & JSON escaping. |
| **Player & Studio GUI** | `src/media/player_bridge.lin` | `video`, `media-player`, `gui-kit` | Cross-layer Dependency Inversion (`Vp8VideoCodec` implements `media_player.VideoCodec` via pure-Lin `video.DecodeVp8Keyframe`), `AudioMaster` `<= 40ms` A/V sync + 3-band EQ + VU + LRC lyrics, and `gui-kit` `SoftwareSurface` dock layout + RGBA viewport blit + timeline scrubber + status bar. |
| **Southbound IoT Gateway** | `src/iot/iot_gateway.lin` | `modbus`, `tsdb-ring`, `rtsp` | Modbus RTU CRC-16 register decoding, MQTT-lite telemetry parsing (`<= 4 KiB`), Gorilla XOR time-series compression & range aggregation (`tsdb-ring`), XXE-protected ONVIF WS-Discovery, CRLF-protected GB28181 SIP registration, and threshold alarms that automatically capture the linked camera's latest GOP IDR snapshot. |
| **Concurrent Server & CLI** | `src/server/server.lin`, `cmd/iot-media-hub/main.lin` | `std.net`, `std.sync` | Concurrent multi-protocol server (HTTP/WHIP/WHEP + RTMP 1.0 + RTSP 1.0 + optional `--webrtc-udp-listen`, `--gb28181-host`, `--mqtt-listen`, `--rtp-udp-listen`/`--rtcp-udp-listen`, `--https-listen`, `--rtmps-listen`). Network modules are gated by `@file:When(BuildTarget.HAS_NET && BuildTarget.HAS_THREADS)`. |

## Quick Start

### Run the Standalone Server

```bash
lin build --opt speed --strip cmd/iot-media-hub
./iot-media-hub \
  --http-listen 127.0.0.1:8080 \
  --rtmp-listen 127.0.0.1:1935 \
  --rtsp-listen 127.0.0.1:8554 \
  --webrtc-udp-listen 127.0.0.1:34780 \
  --whip-token my-secret-token \
  --gb28181-host 127.0.0.1 \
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

- `GET /` — Zero-CDN `loom-ui` + `svg`/`icons`/`chart` Studio Console (per-request CSPRNG `CSP` nonce, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`)
- `POST /whip/<stream>`, `PATCH /whip/<session>`, `DELETE /whip/<session>` — RFC 9725 WHIP WebRTC ingest signaling (`Authorization: Bearer <token>`, `application/sdp`, Trickle ICE `application/trickle-ice-sdpfrag`)
- `POST /whep/<stream>`, `PATCH /whep/<session>`, `DELETE /whep/<session>` — WHEP WebRTC low-latency playback signaling
- `GET /live/<stream>/index.m3u8` — Standard playable HLS MPEG-TS media playlist (`#EXT-X-VERSION:3`)
- `GET /live/<stream>/seg_<seq>.ts` — ISO/IEC 13818-1 188-byte MPEG-TS segment (`Content-Type: video/mp2t`, strict filename traversal guard)
- `GET /live/<stream>.flv` — HTTP-FLV instant-start stream (seeded from GOP cache, fed by RTMP, GB/T 28181 MPEG-PS, UDP RTP, or WebRTC WHIP)
- `GET /live/<stream>.m3u8` — Low-Latency HLS (`#EXT-X-PART`) playlist
- `GET /live/<stream>.mjpg` — `multipart/x-mixed-replace` MJPEG frame push
- `GET /api/iot/telemetry` — Gorilla TSDB summary, registered cameras, and alarm GOP snapshots
- `POST /api/danmaku` — Rate-limited danmaku ingestion (`429 Too Many Requests` on burst overflow)
- `GET /api/danmaku` — Escaped danmaku history feed

## Security Guarantees

- **Zero `unsafe` / Zero FFI**: No `std.ffi`, `@Extern`, `@Link`, or `unsafe` blocks anywhere in `src/` or `cmd/`.
- **Overflow-Safe Bounds**: All wire parsers use subtraction checks (`totalLen - off >= need`).
- **Auth & Anti-Replay**: GB/T 28181-2022 SM3/SHA-256 Digest with monotonic `nc` anti-replay, constant-time WHIP/WHEP Bearer auth & ICE-Lite anti-amplification before DTLS, constant-time HMAC-SHA256 publish tokens (no length oracle) with bounded nonce replay table (`2,048` entries) and explicit secret zeroization (`Close()`), RTSP SHA-256 Digest `nc` anti-replay, strict RTMPS publish key rejection, and configurable MQTT authentication.
- **Zero-CDN XSS/SSRF/Injection Defense**: Per-request CSPRNG CSP nonces (`default-src 'none'; style-src 'nonce-...'`), `svg.SanitizeSvg` stripping `<script>`/`<foreignObject>`/`on*`/external `href`, strict stream ID allowlist (`^[A-Za-z0-9_-]{1,64}$`), XXE rejection (`<!DOCTYPE`/`<!ENTITY`) on ONVIF & GB/T 28181 XML, CRLF rejection on SIP/MQTT headers, bounded subscriber queues (`64` frames), bounded danmaku history (`500` items), and per-user token-bucket `429` throttling.

## Benchmarks (`lin bench --no-cache --samples 3 --time 150ms .`)

Measured on `aarch64-macos` with `lin 0.22.0-dev` (`--opt speed`):

| Benchmark | Median | Throughput | B/op | allocs/op |
|---|---|---|---|---|
| `BenchGopInstantStartFanout` | **`845.0 ns`** | **`4.51 GB/s`** | **`0 B`** | **`0`** |
| `BenchFlvHlsSegmentMux` | `14.6 us` | `67.0 MB/s` | `12.4 KB` | `11` |
| `BenchCoHostFec15PctLink` | `197.6 us` | `12.4 MB/s` | `33.5 KB` | `180` |
| `BenchPlayerSyncAndRender` | `105.6 us` | `37.0 MB/s` | `5.0 KB` | `17` |
| `BenchIotModbusTsdbIngest` | **`281.9 ns`** | **`23.7 MB/s`** | **`0 B`** | **`0`** |
| `BenchV03Gb28181MpegPsDemux` | **`7.6 us`** | **`137.7 MB/s`** | `11.0 KB` | `18` |
| `BenchV03ZeroCdnStudioConsoleRender` | `422.8 us` | — | `183.6 KB` | `1509` |

## Verification Matrix (v0.3.0)

- **Tests (`lin test --no-cache` ×4)**: `18/18` passing across `--opt none`, `--opt size`, `--opt speed`, and `--race` (including live TCP GB/T 28181 SM3 + RFC 4571 MPEG-PS E2E, live HTTP + UDP WebRTC-Lite WHIP->WHEP + FLV fanout E2E, and live zero-CDN CSP-nonce `svg`/`icons`/`chart` console E2E).
- **Multi-Target `lin check --deny-warnings`**: `0` warnings on `native --include-tests`, `cmd/iot-media-hub`, `x86_64-linux`, and `wasm32-wasi`.

## Honest Notes

- HTTPS/RTMPS listeners focus on TLS 1.3 (+mTLS), while GB/T 28181 TCP SIP/RTP transport (`Gb28181TcpHubBridge`) accepts `gb28181.ServerTransportSecurity` (Plain, TLS 1.3, and TLCP 1.1).
- The HLS TS ring buffer remains bounded in memory (`12` segments).

## License

Apache-2.0 — see [LICENSE](LICENSE).
