[English](README.md) | 简体中文

# iot-media-hub

100% 纯 Lin 实现的直播推拉流服务器、低延迟 15% 丢包 FEC 连麦引擎、三端桌面/Web 播放器桥接与南向 IoT 网关（`v0.2.0`）——**零 `unsafe`**、**零 FFI/CGO**、**零外部原生依赖**。

## 安装

要求 **Lin `>=0.22.0`**。

```toml
[dependencies]
iot_media_hub = { pkg = "lin-community/iot-media-hub", version = "0.2.0" }
```

## 分层目录结构（`src/` 无环 DAG）

```text
iot-media-hub/
├── cmd/iot-media-hub/main.lin   # 独立 CLI（6 协议并发监听）
└── src/
    ├── iot_media_hub.lin        # 根门面（wasm32-wasi / 目标无关核心）
    ├── iot_media_hub_net.lin    # 网络门面（HAS_NET && HAS_THREADS）
    ├── core/error.lin           # 强类型错误模型
    ├── ingest/                  # gb28181.lin, rtp_udp.lin
    ├── media/                   # mpegts.lin, player_bridge.lin, stream_hub.lin
    ├── iot/                     # cohost_danmaku.lin, iot_gateway.lin, mqtt_bridge.lin
    ├── tls/tls_listeners.lin    # TLS 1.3（+mTLS）HTTPS 与 RTMPS 监听
    ├── web/web_studio.lin       # loom-ui 导播台与 API
    └── server/server.lin        # 多协议并发服务端
```

## 架构总览（v0.2.0）

`iot-media-hub` 串联 12 个纯 Lin 社区包，构成端到端音视频与物联网融合中枢：

| 分层 | 模块 | 依赖包 | 核心能力 |
|---|---|---|---|
| **推流与分发引擎** | `src/media/stream_hub.lin`, `src/media/mpegts.lin` | `rtsp` | RTMP 1.0 推流接入、H.264 SPS/PPS/IDR GOP 首帧秒开缓存（`rtsp.GopCache`）、单调 PTS 钳制、有界慢消费者丢帧队列（`64` 帧）、HTTP-FLV 零分配批量分发（`6.76 GB/s`）、**ISO/IEC 13818-1 可播放 HLS MPEG-TS（`.ts`）188B 封装器**（PAT/PMT + CRC-32/MPEG-2 + 90 kHz PTS/DTS PES + `/live/<id>/index.m3u8` 与 `seg_<seq>.ts` 防穿越托管）、O(1) 环形滑窗 LL-HLS（`#EXT-X-PART`）、MJPEG 多段推送、HMAC-SHA256 限时防重放推流令牌。 |
| **UDP RTP/RTCP 媒体面** | `src/ingest/rtp_udp.lin` | `rtsp`, `std.net` | 真实 UDP RTP/RTCP 套接字接收器（`UdpRtpMediaReceiver`）：SSRC 锁定、16-bit 序列号回绕、64 包乱序/去重位图、RFC 3550 抖动与丢包统计、RFC 6184 H.264 Single-NALU 与 FU-A 重组（单帧 `<= 2 MiB` 上限）及 UDP RTCP SR -> RR 实测回传。 |
| **GB/T 28181 PS 与 SIP** | `src/ingest/gb28181.lin` | `rtsp` | 防溢出 MPEG-PS 解封装器（`0x000001BA` Pack / `0xBB` System / `0xBC` PSM / `0xE0` 视频 / `0xC0` 音频 PES -> Annex-B NALU）直通 `StreamRegistry`，配合有状态 GB/T 28181 SIP 会话机（`REGISTER` SHA-256 Digest `nc` 防重放、`MESSAGE` 心跳防 XXE、`INVITE`/`ACK`/`BYE` 并在 `BYE` 时自动回收会话）。 |
| **内置 MQTT Broker** | `src/iot/mqtt_bridge.lin` | `smart-mqtt`, `mqtt` | 内嵌真实 `smart-mqtt` TCP Broker（`IotMqttHub`），支持可配置 `allowAnonymous` / `StaticUsersAuth` 鉴权，将 Modbus/TSDB 遥测与 GOP 告警分别发布至 `iot/<dev>/telemetry` 与 `iot/<dev>/alarm`，并订阅捕获 `iot/+/cmd` 控制指令。 |
| **TLS 1.3 HTTPS & RTMPS** | `src/tls/tls_listeners.lin` | `tls`, `tlcp` | 原生 TLS 1.3（支持可选 mTLS）`HubHttpsServer` 与 `HubRtmpsServer`（拒收非法 RTMPS 推流密钥且无 demo 回退），具备 fail-closed PEM/mTLS CA 校验与零停机证书热切（`SwapCert`）。 |
| **抗丢包连麦与弹幕** | `src/iot/cohost_danmaku.lin` | `lin-link` | 基于 `lin_link.MuxSession` 的 X25519 + AES-256-GCM 双向加密多路复用通道，叠加 Reed-Solomon `RS(10, 4)` 前向纠错，可完整恢复 15%+ 丢包与乱序；按用户令牌桶限流弹幕（`429`）与严格 HTML/JSON 转义。 |
| **播放器与桌面控制台** | `src/media/player_bridge.lin` | `video`, `media-player`, `gui-kit` | 跨层依赖倒置（`Vp8VideoCodec` 通过纯 Lin `video.DecodeVp8Keyframe` 实现 `media_player.VideoCodec`）、`AudioMaster` `<= 40ms` 音画同步 + 3 段均衡器 + VU 电平 + LRC 歌词同步，以及 `gui-kit` `SoftwareSurface` 停靠布局、RGBA 视口渲染、时间轴与状态栏。 |
| **南向 IoT 网关** | `src/iot/iot_gateway.lin` | `modbus`, `tsdb-ring`, `rtsp` | Modbus RTU CRC-16 寄存器解析、MQTT-lite 遥测报文解析（`<= 4 KiB`）、Gorilla XOR 时序压缩与区间聚合（`tsdb-ring`）、防 XXE 的 ONVIF WS-Discovery 设备发现、防 CRLF 的 GB28181 SIP 注册，以及阈值告警自动抓拍绑定摄像头的最新 GOP 关键帧快照。 |
| **Web 导播台** | `src/web/web_studio.lin` | `loom-ui` | `loom-ui` Lin Cyan 双主题 SSR 导播台界面、严格转义的 `/api/iot/telemetry` 与 `/api/danmaku` JSON 接口，以及强制安全响应头（`CSP`、`X-Frame-Options: DENY`、`X-Content-Type-Options: nosniff`、`Referrer-Policy`）。 |
| **多协议并发服务与 CLI** | `src/server/server.lin`, `cmd/iot-media-hub/main.lin` | `std.net`, `std.sync` | 多协议并发服务端（HTTP + RTMP 1.0 + RTSP 1.0 + 可选 `--mqtt-listen`、`--rtp-udp-listen`/`--rtcp-udp-listen`、`--https-listen`、`--rtmps-listen` 及 `--tls-cert`/`--tls-key`/`--tls-ca`/`--tls-require-client-cert`）。网络层经 `@file:When(BuildTarget.HAS_NET && BuildTarget.HAS_THREADS)` 隔离。 |

## 快速开始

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

## 安全保障

- **零 `unsafe` / 零 FFI**：`src/` 与 `cmd/` 中完全不包含 `std.ffi`、`@Extern`、`@Link` 或 `unsafe`。
- **防溢出边界检查**：所有协议解析统一采用减法边界校验（`totalLen - off >= need`）。
- **鉴权与防重放**：恒定时间 HMAC-SHA256 推流令牌（无长度侧信道）、有界 nonce 重放记录表（`2,048` 条）与显式密钥清零（`Close()`）、RTSP SHA-256 Digest `nc` 防重放、非法 RTMPS 推流密钥直接拒收（无 demo 回退）以及可配置 MQTT 认证。
- **注入与 DoS 防护**：严格流 ID 白名单（`^[A-Za-z0-9_-]{1,64}$`）、ONVIF XML 防 XXE（拦截 `<!DOCTYPE`/`<!ENTITY`）、SIP/MQTT 防 CRLF 头注入、慢订阅者有界丢帧队列（`64` 帧）、弹幕历史上限（`500` 条）与按用户令牌桶 `429` 限流。

## 基准测试（`lin bench --samples 5 --compare p3_base .`）

测试环境：`aarch64-macos`，`lin 0.22.0-dev`（`--opt speed`）：

| 基准项 | 优化前（`p3_base`） | 优化后 | 耗时变化 | 吞吐量 | 内存 / 分配次数 |
|---|---|---|---|---|---|
| `BenchGopInstantStartFanout` | `4.1 us`（`951.6 MB/s`） | **`564.5 ns`** | **`-86.2%`** | **`6.76 GB/s`** | **`0 B / 0 allocs`** |
| `BenchFlvHlsSegmentMux` | `3.1 us`（`4.6 KB / 8 allocs`） | **`2.1 us`** | **`-33.1%`** | **`466.4 MB/s`** | `3.1 KB / 3 allocs` |
| `BenchCoHostFec15PctLink` | `156.4 us`（`37.5 KB / 204 allocs`） | **`154.0 us`** | **`-1.5%`** | **`15.9 MB/s`** | `33.7 KB / 180 allocs` |
| `BenchPlayerSyncAndRender` | `98.6 us`（`5.1 KB / 20 allocs`） | **`98.5 us`** | **`-0.2%`** | **`39.7 MB/s`** | `4.8 KB / 16 allocs` |
| `BenchIotModbusTsdbIngest` | `369.6 ns`（`32 B / 1 alloc`） | **`220.5 ns`** | **`-40.3%`** | **`30.3 MB/s`** | **`0 B / 0 allocs`** |

## 产物体积与跨平台验证

- **v0.2.0 验证矩阵**：`15/15` ×4（`none` `3.91s` / `size` `4.91s` / `speed` `5.70s` / `--race` `5.63s`）；本机、`cmd/iot-media-hub`、`x86_64-linux` 与 `wasm32-wasi` 均 `0w`。
- **v0.2.0 HTTP 压测（`ab -n 1000 -c 16 -k`）**：`/live/demo/index.m3u8` **`22,402.94 req/s`**（P99 `1 ms`），合法 4×188B MPEG-TS（`0x47`），路径穿越拦截 `400`。
- **v0.2.0 原生 `aarch64-macos --opt speed --strip` 二进制**（6 监听器并发）：**`4.0 MiB`**，空载 RSS **`3.73 MiB`**，压测后 RSS **`14.17 MiB`**。
- **v0.1.0 静态 `x86_64-linux --no-libc --strip` 二进制**：`1.3 MiB`。
- **三端位级一致性**：在 `native`、`wasm32-wasi`（`363 KiB`）与 `js-none`（`1.1 MiB`）上验证一致。
- **移动端纯核心构建**：`aarch64-android --shared`（`353 KiB`）、`aarch64-ios --static`（`857 KiB`）、`aarch64-ohos --shared`（`337 KiB`）。

## 诚实说明

- HTTPS/RTMPS 监听器聚焦 TLS 1.3（含 mTLS），未在仓内包含 SM2 双证书 TLCP 监听回环。
- HLS TS 切片环形缓冲区保留在有界内存中（`12` 个切片）。

## 许可证

Apache-2.0，详见 [LICENSE](LICENSE)。
