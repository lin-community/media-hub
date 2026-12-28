# iot-media-hub

[English README](README.md)

100% 纯 Lin 实现的直播推拉流服务器、低延迟 15% 丢包 FEC 连麦引擎、三端桌面/Web 播放器桥接与南向 IoT 网关——**零 `unsafe`**、**零 FFI/CGO**、**零外部原生依赖**。

## 架构总览

`iot-media-hub` 串联 8 个纯 Lin 社区包，构成端到端音视频与物联网融合中枢：

| 分层 | 模块 | 依赖包 | 核心能力 |
|---|---|---|---|
| **推流与分发引擎** | `src/stream_hub.lin` | `rtsp` | RTMP 1.0 推流接入、H.264 SPS/PPS/IDR GOP 首帧秒开缓存（`rtsp.GopCache`）、单调 PTS 钳制、有界慢消费者丢帧队列（`64` 帧）、HTTP-FLV 零分配批量分发（`6.76 GB/s`）、O(1) 环形滑窗 LL-HLS（`#EXT-X-PART`）、MJPEG 多段推送、HMAC-SHA256 限时防重放推流令牌。 |
| **抗丢包连麦与弹幕** | `src/cohost_danmaku.lin` | `lin-link` | 基于 `lin_link.MuxSession` 的 X25519 + AES-256-GCM 双向加密多路复用通道，叠加 Reed-Solomon `RS(10, 4)` 前向纠错，可完整恢复 15%+ 丢包与乱序；按用户令牌桶限流弹幕（`429`）与严格 HTML/JSON 转义。 |
| **播放器与桌面控制台** | `src/player_bridge.lin` | `video`, `media-player`, `gui-kit` | 跨层依赖倒置（`Vp8VideoCodec` 通过纯 Lin `video.DecodeVp8Keyframe` 实现 `media_player.VideoCodec`）、`AudioMaster` `<= 40ms` 音画同步 + 3 段均衡器 + VU 电平 + LRC 歌词同步，以及 `gui-kit` `SoftwareSurface` 停靠布局、RGBA 视口渲染、时间轴与状态栏。 |
| **南向 IoT 网关** | `src/iot_gateway.lin` | `modbus`, `tsdb-ring`, `rtsp` | Modbus RTU CRC-16 寄存器解析、MQTT-lite 遥测报文解析（`<= 4 KiB`）、Gorilla XOR 时序压缩与区间聚合（`tsdb-ring`）、防 XXE 的 ONVIF WS-Discovery 设备发现、防 CRLF 的 GB28181 SIP 注册，以及阈值告警自动抓拍绑定摄像头的最新 GOP 关键帧快照。 |
| **Web 导播台** | `src/web_studio.lin` | `loom-ui` | `loom-ui` Lin Cyan 双主题 SSR 导播台界面、严格转义的 `/api/iot/telemetry` 与 `/api/danmaku` JSON 接口，以及强制安全响应头（`CSP`、`X-Frame-Options: DENY`、`X-Content-Type-Options: nosniff`、`Referrer-Policy`）。 |
| **多协议并发服务与 CLI** | `src/server.lin`, `cmd/iot-media-hub/main.lin` | `std.net`, `std.sync` | 三监听端口并发服务端（HTTP + 真实 TCP RTMP 1.0 握手/AMF0/FLV-AVC 推流 + 真实 TCP RTSP 1.0 SHA-256 Digest `nc` 防重放）。网络层使用 `@file:When(BuildTarget.HAS_NET && BuildTarget.HAS_THREADS)` 隔离，核心库可零警告编译到 `wasm32-wasi`、`js-none` 及移动端目标。 |

## 快速开始

### 启动独立二进制服务端

```bash
lin build --opt speed --bin iot-media-hub
./.lin/bin/iot-media-hub \
  --http-listen 127.0.0.1:8080 \
  --rtmp-listen 127.0.0.1:1935 \
  --rtsp-listen 127.0.0.1:8554
```

### HTTP 接口

- `GET /` — `loom-ui` Lin Cyan 双主题 SSR 导播台（附带 `CSP`、`X-Frame-Options: DENY`、`X-Content-Type-Options: nosniff`）
- `GET /live/<stream>.flv` — HTTP-FLV 首帧秒开拉流（直接回放 GOP 缓存）
- `GET /live/<stream>.m3u8` — 低延迟 LL-HLS（`#EXT-X-PART`）播放列表
- `GET /live/<stream>.mjpg` — `multipart/x-mixed-replace` MJPEG 推送流
- `GET /api/iot/telemetry` — Gorilla 时序统计、已注册摄像头列表与告警 GOP 快照信息
- `POST /api/danmaku` — 带令牌桶限流的弹幕上报接口（突发超限返回 `429 Too Many Requests`）
- `GET /api/danmaku` — 已转义的弹幕历史列表

### 媒体协议

- **RTMP 1.0（`--rtmp-listen`）**：完整 C0/C1/C2/S0/S1/S2 1536 字节握手、AMF0 `connect` / `publish` 命令与 FLV AVC 视频标签解包入 GOP 缓存。
- **RTSP 1.0（`--rtsp-listen`）**：支持 `OPTIONS`、`DESCRIBE`、`SETUP`、`PLAY`、`TEARDOWN`，内置 SHA-256 Digest 鉴权与严格递增 `nc` 防重放校验。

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

- **静态 `x86_64-linux --no-libc --strip` 二进制**：`1.3 MiB`
- **原生 `aarch64-macos --strip` 二进制**：`1.7 MiB`（空闲 RSS `2.77 MiB`，并发 RTMP/RTSP/HTTP 压测峰值 RSS `4.08 MiB`）
- **三端位级一致性**：在 `native`、`wasm32-wasi`（`363 KiB`）与 `js-none`（`1.1 MiB`）上验证 FLV 哈希、告警 GOP 快照哈希、`gui-kit` 帧缓冲哈希与 `0 us` 音画漂移完全一致。
- **移动端纯核心构建**：`aarch64-android --shared`（`353 KiB` `.so`）、`aarch64-ios --static`（`857 KiB` `.a`）、`aarch64-ohos --shared`（`337 KiB` `.so`）。

## 许可证

Apache-2.0，详见 [LICENSE](LICENSE)。
