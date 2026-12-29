# iot-media-hub

[English README](README.md)

100% 纯 Lin 实现的直播推拉流服务器、低延迟 15% 丢包 FEC 连麦引擎、三端桌面/Web 播放器桥接与南向 IoT 网关——**零 `unsafe`**、**零 FFI/CGO**、**零外部原生依赖**。

## 架构总览（v0.2.0）

`iot-media-hub` 串联 12 个纯 Lin 社区包，构成端到端音视频与物联网融合中枢：

| 分层 | 模块 | 依赖包 | 核心能力 |
|---|---|---|---|
| **推流与分发引擎** | `src/stream_hub.lin`, `src/mpegts.lin` | `rtsp` | RTMP 1.0 推流接入、H.264 SPS/PPS/IDR GOP 首帧秒开缓存（`rtsp.GopCache`）、单调 PTS 钳制、有界慢消费者丢帧队列（`64` 帧）、HTTP-FLV 零分配批量分发（`6.76 GB/s`）、**ISO/IEC 13818-1 可播放 HLS MPEG-TS（`.ts`）188B 封装器**（PAT/PMT + CRC-32/MPEG-2 + 90 kHz PTS/DTS PES + `/live/<id>/index.m3u8` 与 `seg_<seq>.ts` 防穿越托管）、O(1) 环形滑窗 LL-HLS（`#EXT-X-PART`）、MJPEG 多段推送、HMAC-SHA256 限时防重放推流令牌。 |
| **UDP RTP/RTCP 媒体面** | `src/rtp_udp.lin` | `rtsp`, `std.net` | 真实 UDP RTP/RTCP 套接字接收器（`UdpRtpMediaReceiver`）：SSRC 锁定、16-bit 序列号回绕、64 包乱序/去重位图、RFC 3550 抖动与丢包统计、RFC 6184 H.264 Single-NALU 与 FU-A 重组（单帧 `<= 2 MiB` 上限）及 UDP RTCP SR -> RR 实测回传。 |
| **GB/T 28181 PS 与 SIP** | `src/gb28181.lin` | `rtsp` | 防溢出 MPEG-PS 解封装器（`0x000001BA` Pack / `0xBB` System / `0xBC` PSM / `0xE0` 视频 / `0xC0` 音频 PES -> Annex-B NALU）直通 `StreamRegistry`，配合有状态 GB/T 28181 SIP 会话机（`REGISTER` SHA-256 Digest `nc` 防重放、`MESSAGE` 心跳防 XXE、`INVITE`/`ACK`/`BYE`）。 |
| **内置 MQTT Broker** | `src/mqtt_bridge.lin` | `smart-mqtt`, `mqtt` | 内嵌真实 `smart-mqtt` TCP Broker（`IotMqttHub`），将 Modbus/TSDB 遥测与 GOP 告警分别发布至 `iot/<dev>/telemetry` 与 `iot/<dev>/alarm`，并订阅捕获 `iot/+/cmd` 控制指令。 |
| **TLS 1.3 HTTPS & RTMPS** | `src/tls_listeners.lin` | `tls`, `tlcp` | 原生 TLS 1.3（支持可选 mTLS）`HubHttpsServer`（FLV/HLS `.ts`/LL-HLS/MJPEG/WebStudio/API）与 `HubRtmpsServer`（加密 RTMP 1.0 推流），具备 fail-closed PEM/mTLS CA 校验与零停机证书热切（`SwapCert`）。 |
| **抗丢包连麦与弹幕** | `src/cohost_danmaku.lin` | `lin-link` | 基于 `lin_link.MuxSession` 的 X25519 + AES-256-GCM 双向加密多路复用通道，叠加 Reed-Solomon `RS(10, 4)` 前向纠错，可完整恢复 15%+ 丢包与乱序；按用户令牌桶限流弹幕（`429`）与严格 HTML/JSON 转义。 |
| **播放器与桌面控制台** | `src/player_bridge.lin` | `video`, `media-player`, `gui-kit` | 跨层依赖倒置（`Vp8VideoCodec` 通过纯 Lin `video.DecodeVp8Keyframe` 实现 `media_player.VideoCodec`）、`AudioMaster` `<= 40ms` 音画同步 + 3 段均衡器 + VU 电平 + LRC 歌词同步，以及 `gui-kit` `SoftwareSurface` 停靠布局、RGBA 视口渲染、时间轴与状态栏。 |
| **南向 IoT 网关** | `src/iot_gateway.lin` | `modbus`, `tsdb-ring`, `rtsp` | Modbus RTU CRC-16 寄存器解析、MQTT-lite 遥测报文解析（`<= 4 KiB`）、Gorilla XOR 时序压缩与区间聚合（`tsdb-ring`）、防 XXE 的 ONVIF WS-Discovery 设备发现、防 CRLF 的 GB28181 SIP 注册，以及阈值告警自动抓拍绑定摄像头的最新 GOP 关键帧快照。 |
| **Web 导播台** | `src/web_studio.lin` | `loom-ui` | `loom-ui` Lin Cyan 双主题 SSR 导播台界面、严格转义的 `/api/iot/telemetry` 与 `/api/danmaku` JSON 接口，以及强制安全响应头（`CSP`、`X-Frame-Options: DENY`、`X-Content-Type-Options: nosniff`、`Referrer-Policy`）。 |
| **多协议并发服务与 CLI** | `src/server.lin`, `cmd/iot-media-hub/main.lin` | `std.net`, `std.sync` | 多协议并发服务端（HTTP + RTMP 1.0 + RTSP 1.0 + 可选 `--mqtt-listen`、`--rtp-udp-listen`/`--rtcp-udp-listen`、`--https-listen`、`--rtmps-listen` 及 `--tls-cert`/`--tls-key`/`--tls-ca`/`--tls-require-client-cert`）。网络层经 `@file:When(BuildTarget.HAS_NET && BuildTarget.HAS_THREADS)` 隔离。 |

## 快速开始

### 启动独立二进制服务端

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

可选开启 TLS 1.3（含 mTLS）：

```bash
./iot-media-hub \
  --https-listen 127.0.0.1:8443 \
  --rtmps-listen 127.0.0.1:1936 \
  --tls-cert server.crt --tls-key server.key \
  --tls-ca client-ca.crt --tls-require-client-cert
```

### HTTP / HTTPS 接口

- `GET /` — `loom-ui` Lin Cyan 双主题 SSR 导播台（附带 `CSP`、`X-Frame-Options: DENY`、`X-Content-Type-Options: nosniff`）
- `GET /live/<stream>/index.m3u8` — 标准可播放 HLS MPEG-TS 播放列表（`#EXT-X-VERSION:3`）
- `GET /live/<stream>/seg_<seq>.ts` — ISO/IEC 13818-1 188 字节 MPEG-TS 切片（`Content-Type: video/mp2t`，含严格路径穿越校验）
- `GET /live/<stream>.flv` — HTTP-FLV 首帧秒开拉流（直接回放 GOP 缓存）
- `GET /live/<stream>.m3u8` — 低延迟 LL-HLS（`#EXT-X-PART`）播放列表
- `GET /live/<stream>.mjpg` — `multipart/x-mixed-replace` MJPEG 推送流
- `GET /api/iot/telemetry` — Gorilla 时序统计、已注册摄像头列表与告警 GOP 快照信息
- `POST /api/danmaku` — 带令牌桶限流的弹幕上报接口（突发超限返回 `429 Too Many Requests`）
- `GET /api/danmaku` — 已转义的弹幕历史列表

### 媒体与物联网协议

- **RTMP 1.0 & RTMPS（`--rtmp-listen` / `--rtmps-listen`）**：完整 C0/C1/C2/S0/S1/S2 1536 字节握手、AMF0 `connect` / `publish` 与 FLV AVC 视频解包入 GOP 缓存（支持明文与原生 TLS 1.3）。
- **RTSP 1.0（`--rtsp-listen`）**：支持 `OPTIONS`、`DESCRIBE`、`SETUP`、`PLAY`、`TEARDOWN`，内置 SHA-256 Digest 鉴权与严格递增 `nc` 防重放校验。
- **UDP RTP/RTCP（`--rtp-udp-listen` / `--rtcp-udp-listen`）**：真实 H.264 RTP 分片重组与 RTCP SR/RR 实时丢包/抖动回传。
- **GB/T 28181 SIP + MPEG-PS**：完整 `REGISTER`/`MESSAGE`/`INVITE`/`ACK`/`BYE` 会话状态机与 PS 流解封装入 `StreamRegistry`。
- **内嵌 `smart-mqtt` Broker（`--mqtt-listen`）**：真实 MQTT 3.1.1 / 5.0 遥测/告警发布与 `iot/+/cmd` 控制指令订阅。

## 安全保障

- **零 `unsafe` / 零 FFI**：`src/` 与 `cmd/` 中完全不包含 `std.ffi`、`@Extern`、`@Link` 或 `unsafe`。
- **防溢出边界检查**：所有协议解析统一采用减法边界校验（`totalLen - off >= need`）。
- **鉴权与防重放**：恒定时间 HMAC-SHA256 推流令牌（无长度侧信道）、有界 nonce 重放记录表（`2,048` 条）与显式密钥清零（`Close()`），以及 RTSP SHA-256 Digest `nc` 防重放。
- **注入与 DoS 防护**：严格流 ID 白名单（`^[A-Za-z0-9_-]{1,64}$`）、ONVIF XML 防 XXE（拦截 `<!DOCTYPE`/`<!ENTITY`）、SIP/MQTT 防 CRLF 头注入、慢订阅者有界丢帧队列（`64` 帧）、弹幕历史上限（`500` 条）与按用户令牌桶 `429` 限流。

## 基准测试（`lin bench --samples 5 --compare p3_base .`）

测试环境：`aarch64-macos`，`lin 0.22.0-dev`（`--opt speed`），对比基线 `p3_base`：

| 基准项 | 优化前（`p3_base`） | 优化后 | 耗时变化 | 吞吐量 | 内存 / 分配次数 |
|---|---|---|---|---|---|
| `BenchGopInstantStartFanout` | `4.1 us`（`951.6 MB/s`） | **`564.5 ns`** | **`-86.2%`** | **`6.76 GB/s`** | **`0 B / 0 allocs`** |
| `BenchFlvHlsSegmentMux` | `3.1 us`（`4.6 KB / 8 allocs`） | **`2.1 us`** | **`-33.1%`** | **`466.4 MB/s`** | `3.1 KB / 3 allocs` |
| `BenchCoHostFec15PctLink` | `156.4 us`（`37.5 KB / 204 allocs`） | **`154.0 us`** | **`-1.5%`** | **`15.9 MB/s`** | `33.7 KB / 180 allocs` |
| `BenchPlayerSyncAndRender` | `98.6 us`（`5.1 KB / 20 allocs`） | **`98.5 us`** | **`-0.2%`** | **`39.7 MB/s`** | `4.8 KB / 16 allocs` |
| `BenchIotModbusTsdbIngest` | `369.6 ns`（`32 B / 1 alloc`） | **`220.5 ns`** | **`-40.3%`** | **`30.3 MB/s`** | **`0 B / 0 allocs`** |

## 产物体积与跨平台验证

- **v0.2.0 原生 `aarch64-macos --opt speed --strip` 二进制**（含 HTTP/HLS-TS + RTMP + RTSP + 内嵌 `smart-mqtt` + UDP RTP/RTCP + TLS 1.3 HTTPS/RTMPS 全量协议）：**`4.0 MiB`**（`4,234,900 bytes`），6 监听器并发空闲 RSS **`3.47 MiB`**（`3,552 KiB`），实时拉流与遥测请求后 RSS **`4.17 MiB`**（`4,272 KiB`）
- **v0.1.0 静态 `x86_64-linux --no-libc --strip` 二进制**：`1.3 MiB`
- **三端位级一致性**：在 `native`、`wasm32-wasi`（`363 KiB`）与 `js-none`（`1.1 MiB`）上验证 FLV 哈希、告警 GOP 快照哈希、`gui-kit` 帧缓冲哈希与 `0 us` 音画漂移完全一致。
- **移动端纯核心构建**：`aarch64-android --shared`（`353 KiB` `.so`）、`aarch64-ios --static`（`857 KiB` `.a`）、`aarch64-ohos --shared`（`337 KiB` `.so`）。

## 许可证

Apache-2.0，详见 [LICENSE](LICENSE)。
