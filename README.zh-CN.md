[English](README.md) | 简体中文

# media-hub

100% 纯 Lin 实现的直播推拉流服务器、WebRTC WHIP/WHEP SFU 与 GB/T 28181-2022 国密 SM3 视频监控平台、低延迟 15% 丢包 FEC 连麦引擎、跨端播放器桥接与南向 IoT 网关（`v0.3.4`）——**零 `unsafe`**、**零 FFI/CGO**、**零外部原生依赖**。

## 安装

要求 **Lin `>=0.22.0-rc.1`**。

```toml
[dependencies]
media_hub = { pkg = "lin-community/media-hub", version = "^0.3.4" }
```

## 分层目录结构（`src/` 无环 DAG）

```text
media-hub/
├── cmd/media-hub/main.lin   # 独立 CLI（HTTP/WHIP/WHEP、RTMP、RTSP、MQTT、RTP、GB28181、TLS）
└── src/
    ├── media_hub.lin        # 根门面（wasm32-wasi / 目标无关核心）
    ├── media_hub_net.lin    # 网络门面（HAS_NET && HAS_THREADS）
    ├── core/error.lin           # 强类型错误模型与防溢出边界辅助函数
    ├── media/                   # mpegts.lin, player_bridge.lin, stream_hub.lin
    ├── iot/                     # cohost_danmaku.lin, iot_gateway.lin, mqtt_bridge.lin
    ├── webrtc/whip_whep.lin     # webrtc WHIP/WHEP + ICE/DTLS/SRTP/SFU 媒体桥接
    ├── web/web_studio.lin       # 零 CDN loom-ui + svg/icons/chart CSP Nonce 导播台
    ├── server/                  # server.lin（HTTP/WHIP/WHEP/RTMP/RTSP）、webrtc_gateway.lin（UDP）
    ├── ingest/                  # gb28181.lin, gb28181_net.lin（gb28181 SM3/Catalog/PS）、rtp_udp.lin
    └── tls/tls_listeners.lin    # TLS 1.3（+mTLS）HTTPS 与 RTMPS 监听
```

## 架构总览（v0.3.0）

`media-hub` 串联 16 个纯 Lin 社区包，构成端到端音视频、WebRTC、安防监控与工业物联网融合中枢：

| 分层 | 模块 | 依赖包 | 核心能力 |
|---|---|---|---|
| **GB/T 28181-2022 平台与 PS** | `src/ingest/gb28181.lin`, `src/ingest/gb28181_net.lin` | `gb28181` | 直接集成 `lin-community/gb28181`：Sans-IO `GbServer`（支持 **国密 SM3 / SHA-256 / MD5** Digest 与单调 `nc` 防重放的 `REGISTER`、MANSCDP `Keepalive` / 多通道 `Catalog` / `PTZ`、平台与设备双向 `INVITE`/`ACK`/`BYE` 及会话回收）、`PsDemuxer` + `Rfc4571Framer` MPEG-PS/RTP 解复用直通 `StreamRegistry`，以及真实 TCP 并发桥接 `Gb28181TcpHubBridge`（`GbSipTcpServer` + `GbRtpTcpReceiver`，支持 Plain / TLS 1.3 / TLCP 1.1）。 |
| **WebRTC WHIP / WHEP SFU** | `src/webrtc/whip_whep.lin`, `src/server/webrtc_gateway.lin` | `webrtc`, `rtsp` | 集成 `lin-community/webrtc`：恒定时间 Bearer 鉴权的 `POST/PATCH/DELETE /whip/<stream>`（推流）与 `/whep/<stream>`（拉流）HTTP 信令及 Trickle ICE `ETag`/`If-Match`，真实 UDP 媒体网关 `HubWebRtcUdpGateway`（`STUN/ICE-Lite` + `DTLS` + `SRTP/SRTCP` + `SfuRouter`），将 WHIP 媒体流同时分发至 **WHEP SRTP 订阅端**与 **`StreamRegistry`**（HTTP-FLV / LL-HLS / 可播 HLS `.ts`）。 |
| **零 CDN 导播控制台** | `src/web/web_studio.lin` | `loom-ui`, `svg`, `icons`, `chart` | 零 CDN 的 `loom-ui` Lin Cyan 双主题 SSR 控制台：每次请求动态生成 CSPRNG `Content-Security-Policy` Nonce（`default-src 'none'; style-src 'nonce-...'`，零 `'unsafe-inline'`，零外链 CDN）、`svg.SanitizeSvg` 防 XSS/SSRF 净化、`icons.DefaultIconSet` 矢量图标、`chart.RenderSvg` 内联直播流与 IoT 遥测矢量图表，以及严格转义的 JSON API。 |
| **推流与分发引擎** | `src/media/stream_hub.lin`, `src/media/mpegts.lin` | `rtsp` | RTMP 1.0 推流接入、H.264 SPS/PPS/IDR GOP 首帧秒开缓存（`rtsp.GopCache`）、单调 PTS 钳制、有界慢消费者丢帧队列（`64` 帧）、HTTP-FLV 零分配批量分发、**ISO/IEC 13818-1 可播放 HLS MPEG-TS（`.ts`）188B 封装器**（PAT/PMT + CRC-32/MPEG-2 + 90 kHz PTS/DTS PES + `/live/<id>/index.m3u8` 与 `seg_<seq>.ts` 防穿越托管）、O(1) 环形滑窗 LL-HLS（`#EXT-X-PART`）、MJPEG 多段推送、HMAC-SHA256 限时防重放推流令牌。 |
| **UDP RTP/RTCP 媒体面** | `src/ingest/rtp_udp.lin` | `rtsp`, `std.net` | 真实 UDP RTP/RTCP 套接字接收器（`UdpRtpMediaReceiver`）：SSRC 锁定、16-bit 序列号回绕、64 包乱序/去重位图、RFC 3550 抖动与丢包统计、RFC 6184 H.264 Single-NALU 与 FU-A 重组（单帧 `<= 2 MiB` 上限）及 UDP RTCP SR -> RR 实测回传。 |
| **内置 MQTT Broker** | `src/iot/mqtt_bridge.lin` | `smart-mqtt`, `mqtt` | 内嵌真实 `smart-mqtt` TCP Broker（`IotMqttHub`），支持可配置 `allowAnonymous` / `StaticUsersAuth` 鉴权，将 Modbus/TSDB 遥测与 GOP 告警分别发布至 `iot/<dev>/telemetry` 与 `iot/<dev>/alarm`，并订阅捕获 `iot/+/cmd` 控制指令。 |
| **TLS 1.3 HTTPS & RTMPS** | `src/tls/tls_listeners.lin` | `tls` | 原生 TLS 1.3（支持可选 mTLS）`HubHttpsServer` 与 `HubRtmpsServer`（拒收非法 RTMPS 推流密钥且无 demo 回退），具备 fail-closed PEM/mTLS CA 校验与零停机证书热切（`SwapCert`）。 |
| **抗丢包连麦与弹幕** | `src/iot/cohost_danmaku.lin` | `lin-link` | 基于 `lin_link.MuxSession` 的 X25519 + AES-256-GCM 双向加密多路复用通道，叠加 Reed-Solomon `RS(10, 4)` 前向纠错，可完整恢复 15%+ 丢包与乱序；按用户令牌桶限流弹幕（`429`）与严格 HTML/JSON 转义。 |
| **播放器与桌面控制台** | `src/media/player_bridge.lin` | `video`, `player`, `gui-kit` | 跨层依赖倒置（`Vp8VideoCodec` 通过纯 Lin `video.DecodeVp8Keyframe` 实现 `player.VideoCodec`）、`AudioMaster` `<= 40ms` 音画同步 + 3 段均衡器 + VU 电平 + LRC 歌词同步，以及 `gui-kit` `SoftwareSurface` 停靠布局、RGBA 视口渲染、时间轴与状态栏。 |
| **南向 IoT 网关** | `src/iot/iot_gateway.lin` | `modbus`, `tsdb-ring`, `rtsp` | Modbus RTU CRC-16 寄存器解析、MQTT-lite 遥测报文解析（`<= 4 KiB`）、Gorilla XOR 时序压缩与区间聚合（`tsdb-ring`）、防 XXE 的 ONVIF WS-Discovery 设备发现、防 CRLF 的 GB28181 SIP 注册，以及阈值告警自动抓拍绑定摄像头的最新 GOP 关键帧快照。 |
| **多协议并发服务与 CLI** | `src/server/server.lin`, `cmd/media-hub/main.lin` | `std.net`, `std.sync` | 多协议并发服务端（HTTP/WHIP/WHEP + RTMP 1.0 + RTSP 1.0 + 可选 `--webrtc-udp-listen`、`--gb28181-host`、`--mqtt-listen`、`--rtp-udp-listen`/`--rtcp-udp-listen`、`--https-listen`、`--rtmps-listen`）。网络层经 `@file:When(BuildTarget.HAS_NET && BuildTarget.HAS_THREADS)` 隔离。 |

## 快速开始

```bash
lin build --opt speed --strip cmd/media-hub
./media-hub \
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

可选开启 TLS 1.3（含 mTLS）：

```bash
./media-hub \
  --https-listen 127.0.0.1:8443 \
  --rtmps-listen 127.0.0.1:1936 \
  --tls-cert server.crt --tls-key server.key \
  --tls-ca client-ca.crt --tls-require-client-cert
```

### HTTP / HTTPS 接口

- `GET /` — 零 CDN `loom-ui` + `svg`/`icons`/`chart` 导播台（每次请求独立 CSPRNG `CSP` Nonce、`X-Frame-Options: DENY`、`X-Content-Type-Options: nosniff`）
- `POST /whip/<stream>`、`PATCH /whip/<session>`、`DELETE /whip/<session>` — RFC 9725 WHIP WebRTC 推流信令（`Authorization: Bearer <token>`、`application/sdp`、Trickle ICE `application/trickle-ice-sdpfrag`）
- `POST /whep/<stream>`、`PATCH /whep/<session>`、`DELETE /whep/<session>` — WHEP WebRTC 低延迟拉流信令
- `GET /live/<stream>/index.m3u8` — 标准可播放 HLS MPEG-TS 播放列表（`#EXT-X-VERSION:3`）
- `GET /live/<stream>/seg_<seq>.ts` — ISO/IEC 13818-1 188 字节 MPEG-TS 切片（`Content-Type: video/mp2t`，含严格路径穿越校验）
- `GET /live/<stream>.flv` — HTTP-FLV 首帧秒开拉流（支持 RTMP、GB/T 28181 MPEG-PS、UDP RTP 与 WebRTC WHIP 源）
- `GET /live/<stream>.m3u8` — 低延迟 LL-HLS（`#EXT-X-PART`）播放列表
- `GET /live/<stream>.mjpg` — `multipart/x-mixed-replace` MJPEG 推送流
- `GET /api/iot/telemetry` — Gorilla 时序统计、已注册摄像头列表与告警 GOP 快照信息
- `POST /api/danmaku` — 带令牌桶限流的弹幕上报接口（突发超限返回 `429 Too Many Requests`）
- `GET /api/danmaku` — 已转义的弹幕历史列表

## 安全保障

- **零 `unsafe` / 零 FFI**：`src/` 与 `cmd/` 中完全不包含 `std.ffi`、`@Extern`、`@Link` 或 `unsafe`。
- **防溢出边界检查**：所有协议解析统一采用减法边界校验（`totalLen - off >= need`）。
- **鉴权与防重放**：GB/T 28181-2022 国密 SM3/SHA-256 Digest 单调 `nc` 防重放、恒定时间 WHIP/WHEP Bearer 鉴权与 DTLS 前 ICE-Lite 防放大验证、恒定时间 HMAC-SHA256 推流令牌（无长度侧信道）与有界 nonce 防重放表（`2,048` 条）及显式密钥清零（`Close()`）、RTSP SHA-256 Digest `nc` 防重放、非法 RTMPS 推流密钥直接拒收与可配置 MQTT 认证。
- **零 CDN XSS/SSRF/注入防护**：每次请求动态 CSPRNG CSP Nonce（`default-src 'none'; style-src 'nonce-...'`）、`svg.SanitizeSvg` 剥离 `<script>`/`<foreignObject>`/`on*`/外部 `href`、严格流 ID 白名单（`^[A-Za-z0-9_-]{1,64}$`）、ONVIF 与 GB/T 28181 XML 防 XXE（拦截 `<!DOCTYPE`/`<!ENTITY`）、SIP/MQTT 防 CRLF 头注入、慢订阅者有界丢帧队列（`64` 帧）、弹幕历史上限（`500` 条）与按用户令牌桶 `429` 限流。

## 基准测试（`lin bench --opt speed --samples 5 --time 200ms .`）

测试环境：Apple Silicon（`aarch64-macos`），官方 `Lin 0.22.0-rc.1`（`--opt speed`）：

| 基准项 | `0.3.3` 中位数 | `0.3.4` 中位数 | 吞吐量（`0.3.4`） | B/op（`0.3.3 -> 0.3.4`） | allocs/op（`0.3.3 -> 0.3.4`） |
|---|---|---|---|---|---|
| `BenchGopInstantStartFanout` | `549.4 ns` | **`424.9 ns`**（`1.29×`） | **`8.98 GB/s`** | **`0 B -> 0 B`** | **`0 -> 0`** |
| `BenchFlvHlsSegmentMux` | `8.6 us` | **`4.8 us`**（`1.79×`） | **`205.2 MB/s`** | **`12.4 KB -> 4.7 KB`** | **`11 -> 7`** |
| `BenchCoHostFec15PctLink` | `163.7 us` | `207.5 us` | `11.8 MB/s` | `33.9 KB -> 27.6 KB` | `182 -> 176` |
| `BenchPlayerSyncAndRender` | `98.9 us` | `138.4 us` | `28.2 MB/s` | `4.9 KB -> 3.4 KB` | `16 -> 11` |
| `BenchIotModbusTsdbIngest` | `226.6 ns` | `265.4 ns` | `25.2 MB/s` | **`0 B -> 0 B`** | **`0 -> 0`** |
| `BenchV03Gb28181MpegPsDemux` | `5.4 us` | `6.9 us` | `150.9 MB/s` | `11.0 KB -> 3.7 KB` | `18 -> 16` |
| `BenchV03ZeroCdnStudioConsoleRender` | `405.7 us` | **`177.4 us`**（`2.29×`） | — | **`183.6 KB -> 85.3 KB`** | **`1509 -> 437`** |

## 验证矩阵（v0.3.4）

- **测试矩阵（`lin test --no-cache`）**：官方 `Lin 0.22.0-rc.1` 下 `--opt none` 与 `--race` 全部 `22/22` 通过（覆盖真实 TCP GB/T 28181 国密 SM3 + RFC 4571 MPEG-PS 端到端回环、真实 HTTP + UDP WebRTC WHIP->WHEP + FLV 分发端到端回环、协议/DoS/并发压力测试套件，以及零 CDN CSP-Nonce `svg`/`icons`/`chart` 导播台端到端验证）。
- **多目标静态检查（`lin check --deny-warnings`）**：6 个目标全部 `0` 警告（`native --include-tests`、`cmd/media-hub`、`x86_64-linux --include-tests`、`x86_64-windows --include-tests`、`wasm32-wasi --include-tests`、`js-none --include-tests`）。

## 诚实说明

- HTTPS/RTMPS 监听器聚焦 TLS 1.3（含 mTLS），GB/T 28181 TCP SIP/RTP 桥接（`Gb28181TcpHubBridge`）通过 `gb28181.ServerTransportSecurity` 支持 Plain、TLS 1.3 与 TLCP 1.1。
- HLS TS 切片环形缓冲区保留在有界内存中（`12` 个切片）。

## 许可证

Apache-2.0，详见 [LICENSE](LICENSE)。
