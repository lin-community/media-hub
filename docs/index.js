(() => {
  "use strict";
  const root = document.documentElement;
  const isZh = root.dataset.defaultLang === "zh" || (root.lang || "").toLowerCase().startsWith("zh");
  const $ = (id) => document.getElementById(id);

  // Theme toggle persisted to localStorage['lin-doc-theme']
  const themeBtn = $("themeBtn");
  if (themeBtn) {
    themeBtn.addEventListener("click", () => {
      const next = root.dataset.theme === "dark" ? "light" : "dark";
      root.dataset.theme = next;
      try { localStorage.setItem("lin-doc-theme", next); } catch {}
    });
  }

  // Mobile nav menu toggle
  const menuBtn = $("menuBtn");
  const mainNav = $("mainNav");
  if (menuBtn && mainNav) {
    menuBtn.addEventListener("click", () => {
      const open = mainNav.classList.toggle("open");
      menuBtn.setAttribute("aria-expanded", String(open));
    });
    mainNav.querySelectorAll("a").forEach((a) => a.addEventListener("click", () => {
      mainNav.classList.remove("open");
      menuBtn.setAttribute("aria-expanded", "false");
    }));
  }

  // Toast & clipboard copy
  const toastEl = $("toast");
  let toastTimer = null;
  const showToast = (msg) => {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 1800);
  };

  async function copyText(text, btn) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.cssText = "position:fixed;opacity:0";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); } catch {}
      ta.remove();
    }
    if (btn) {
      btn.classList.add("copied");
      setTimeout(() => btn.classList.remove("copied"), 1500);
    }
    showToast(isZh ? "已复制到剪贴板" : "Copied to clipboard");
  }

  document.querySelectorAll("[data-copy]").forEach((b) =>
    b.addEventListener("click", () => copyText(b.getAttribute("data-copy") || "", b))
  );
  document.querySelectorAll("[data-copy-target]").forEach((b) =>
    b.addEventListener("click", () => {
      const t = $(b.getAttribute("data-copy-target") || "");
      if (t) copyText(t.textContent || "", b);
    })
  );

  // Hero code tabs
  const HERO = {
    cli: {
      tag: isZh ? "单二进制多协议启动 · cmd/media-hub/main.lin" : "Single-binary multi-protocol CLI · cmd/media-hub/main.lin",
      code: [
        "lin build --opt speed --strip cmd/media-hub",
        "./media-hub \\",
        "  --http-listen 127.0.0.1:8080 \\",
        "  --rtmp-listen 127.0.0.1:1935 \\",
        "  --rtsp-listen 127.0.0.1:8554 \\",
        "  --webrtc-udp-listen 127.0.0.1:34780 \\",
        "  --whip-token my-secret-token \\",
        "  --gb28181-host 127.0.0.1 \\",
        "  --mqtt-listen 127.0.0.1:1883 \\",
        "  --rtp-udp-listen 127.0.0.1:30000 \\",
        "  --rtcp-udp-listen 127.0.0.1:30001"
      ].join("\n")
    },
    tls: {
      tag: isZh ? "原生 TLS 1.3 (+mTLS) HTTPS & RTMPS" : "Native TLS 1.3 (+mTLS) HTTPS & RTMPS listeners",
      code: [
        "./media-hub \\",
        "  --https-listen 127.0.0.1:8443 \\",
        "  --rtmps-listen 127.0.0.1:1936 \\",
        "  --tls-cert server.crt --tls-key server.key \\",
        "  --tls-ca client-ca.crt --tls-require-client-cert \\",
        "  --mem-limit 512MiB"
      ].join("\n")
    },
    endpoints: {
      tag: isZh ? "统一 HTTP/HTTPS 流媒体、信令与 IoT 接口" : "Unified HTTP/HTTPS streaming, signaling & IoT APIs",
      code: [
        "GET  /                        # Zero-CDN loom-ui + svg/icons/chart Console",
        "POST /whip/<stream>           # RFC 9725 WHIP WebRTC ingest (Bearer + ICE)",
        "POST /whep/<stream>           # WHEP WebRTC low-latency SRTP playback",
        "GET  /live/<stream>/index.m3u8 # Playable HLS MPEG-TS (#EXT-X-VERSION:3)",
        "GET  /live/<stream>/seg_<n>.ts # ISO/IEC 13818-1 188B TS (video/mp2t)",
        "GET  /live/<stream>.flv       # HTTP-FLV GOP instant-start fanout",
        "GET  /live/<stream>.m3u8      # Low-Latency HLS (#EXT-X-PART)",
        "GET  /api/iot/telemetry       # Gorilla TSDB, cameras & alarm GOP snapshots"
      ].join("\n")
    },
    toml: {
      tag: isZh ? "纯 Lin 依赖声明 · Lin >= 0.22.0 · Apache-2.0" : "Pure-Lin dependency · Lin >= 0.22.0 · Apache-2.0",
      code: [
        "[dependencies]",
        'media_hub = { pkg = "lin-community/media-hub", version = "^0.3.7" }',
        "",
        "# Verified on official Lin 0.22.0:",
        "# lin test --no-cache                  -> 22/22 pass (default/speed/race)",
        "# lin check --deny-warnings            -> 0 warnings across 6 targets",
        "# lin bench --opt speed --time 100ms . -> 11.50 GB/s GOP fanout (0 alloc)"
      ].join("\n")
    }
  };

  const heroTabs = $("heroTabs");
  const heroCode = $("heroCode");
  const heroFootTag = $("heroFootTag");
  const heroCopyBtn = $("heroCopyBtn");
  let activeHero = "cli";

  function renderHero(k) {
    const it = HERO[k] || HERO.cli;
    activeHero = k;
    if (heroCode) heroCode.textContent = it.code;
    if (heroFootTag) heroFootTag.textContent = it.tag;
    if (heroTabs) {
      heroTabs.querySelectorAll("[data-hero-tab]").forEach((b) => {
        const on = b.getAttribute("data-hero-tab") === k;
        b.classList.toggle("active", on);
        b.setAttribute("aria-selected", String(on));
      });
    }
  }
  if (heroTabs) {
    heroTabs.querySelectorAll("[data-hero-tab]").forEach((b) =>
      b.addEventListener("click", () => renderHero(b.getAttribute("data-hero-tab") || "cli"))
    );
    renderHero("cli");
  }
  if (heroCopyBtn) {
    heroCopyBtn.addEventListener("click", () => copyText((HERO[activeHero] || HERO.cli).code, heroCopyBtn));
  }

  // Interactive Multi-Protocol Topology & CLI Builder
  const MODS = [
    { id: "rtmp", label: "RTMP / RTMPS", port: "1935/tcp",
      in: isZh ? "RTMP 1.0 推流 (HMAC-SHA256)" : "RTMP 1.0 Ingest (HMAC-SHA256)", out: null,
      flags: ["--rtmp-listen 127.0.0.1:1935"], eps: ["rtmp://127.0.0.1:1935/live/<stream>"] },
    { id: "rtsp", label: "RTSP 1.0", port: "8554/tcp",
      in: isZh ? "RTSP 1.0 (SHA-256 Digest)" : "RTSP 1.0 (SHA-256 Digest)",
      out: isZh ? "RTSP 拉流回放" : "RTSP Playback",
      flags: ["--rtsp-listen 127.0.0.1:8554"], eps: ["rtsp://127.0.0.1:8554/live/<stream>"] },
    { id: "webrtc", label: "WebRTC WHIP/WHEP", port: "34780/udp",
      in: isZh ? "WHIP 推流 (Bearer + ICE-Lite)" : "WHIP Ingest (Bearer + ICE-Lite)",
      out: isZh ? "WHEP SRTP 低延迟拉流" : "WHEP SRTP Playback",
      flags: ["--webrtc-udp-listen 127.0.0.1:34780", "--whip-token my-secret-token"],
      eps: ["POST /whip/<stream>", "POST /whep/<stream>"] },
    { id: "hls", label: "LL-HLS & HLS MPEG-TS", port: "8080/http", in: null,
      out: isZh ? "HLS 188B .ts + LL-HLS + HTTP-FLV" : "HLS 188B .ts + LL-HLS + HTTP-FLV",
      flags: [], eps: ["/live/<stream>/index.m3u8", "/live/<stream>/seg_<seq>.ts", "/live/<stream>.flv", "/live/<stream>.m3u8"] },
    { id: "gb28181", label: "GB/T 28181 SM3", port: "SIP/RTP + 30002",
      in: isZh ? "GB/T 28181-2022 SM3 + MPEG-PS" : "GB/T 28181-2022 SM3 + MPEG-PS", out: null,
      flags: ["--gb28181-host 127.0.0.1", "--gb28181-udp-rtp-listen 127.0.0.1:30002"],
      eps: ["SIP REGISTER (SM3/SHA-256)", "/live/gb_live.flv", "/live/gb_udp_live.flv"] },
    { id: "rtp", label: "UDP RTP/RTCP", port: "30000-30001",
      in: isZh ? "UDP RTP/RTCP (FU-A 重组 + RR)" : "UDP RTP/RTCP (FU-A + SR->RR)", out: null,
      flags: ["--rtp-udp-listen 127.0.0.1:30000", "--rtcp-udp-listen 127.0.0.1:30001"],
      eps: ["udp://127.0.0.1:30000 (RTP)", "udp://127.0.0.1:30001 (RTCP)"] },
    { id: "iot", label: "MQTT + Modbus/TSDB", port: "1883/tcp",
      in: isZh ? "smart-mqtt + Modbus RTU + TSDB" : "smart-mqtt + Modbus RTU + TSDB",
      out: isZh ? "遥测 API + GOP 告警抓拍" : "Telemetry API + Alarm GOP Snapshot",
      flags: ["--mqtt-listen 127.0.0.1:1883"],
      eps: ["mqtt://127.0.0.1:1883 (iot/+/telemetry)", "GET /api/iot/telemetry"] },
    { id: "tls", label: "TLS 1.3 + mTLS", port: "8443 / 1936",
      in: isZh ? "RTMPS TLS 1.3 (严格密钥校验)" : "RTMPS TLS 1.3 (Strict Publish Key)",
      out: isZh ? "HTTPS TLS 1.3 + mTLS (SwapCert)" : "HTTPS TLS 1.3 + mTLS (SwapCert)",
      flags: ["--https-listen 127.0.0.1:8443", "--rtmps-listen 127.0.0.1:1936",
              "--tls-cert server.crt --tls-key server.key", "--tls-ca client-ca.crt --tls-require-client-cert"],
      eps: ["https://127.0.0.1:8443/", "rtmps://127.0.0.1:1936/live/<stream>"], tls: true },
    { id: "studio", label: "Studio Console", port: "GET /", in: null,
      out: isZh ? "零 CDN loom-ui + CSP Nonce 导播台" : "Zero-CDN loom-ui + CSP Nonce Console",
      flags: [], eps: ["GET / (CSP nonce + svg/icons/chart)", "POST /api/danmaku"] }
  ];

  const PRESETS = {
    broadcast: ["rtmp", "rtsp", "hls", "studio"],
    webrtc: ["webrtc", "hls", "studio"],
    gb28181: ["gb28181", "rtp", "rtsp", "hls", "studio"],
    converged: MODS.map((m) => m.id)
  };

  const chipWrap = $("protoChips");
  const presetWrap = $("presetButtons");
  const cliOut = $("cliOutput");
  const curlOut = $("curlOutput");
  let sel = new Set(PRESETS.converged);

  const addNode = (p, title, sub) => {
    const d = document.createElement("div");
    d.className = "topo-node";
    d.textContent = title;
    if (sub) {
      const s = document.createElement("small");
      s.textContent = sub;
      d.appendChild(s);
    }
    p.appendChild(d);
  };

  function renderBuilder() {
    if (!chipWrap || !cliOut) return;
    chipWrap.querySelectorAll("[data-mod]").forEach((b) => {
      const on = sel.has(b.getAttribute("data-mod"));
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", String(on));
    });
    if (presetWrap) {
      presetWrap.querySelectorAll("[data-preset]").forEach((b) => {
        const list = PRESETS[b.getAttribute("data-preset")];
        const ok = Boolean(list && list.length === sel.size && list.every((x) => sel.has(x)));
        b.classList.toggle("active", ok);
        b.setAttribute("aria-checked", String(ok));
      });
    }

    const active = MODS.filter((m) => sel.has(m.id));
    const tc = $("topoCount");
    if (tc) tc.textContent = isZh ? `${active.length} / ${MODS.length} 模块已启用` : `${active.length} / ${MODS.length} modules active`;

    const ti = $("topoIngest"), tcore = $("topoCore"), to = $("topoEgress"), te = $("topoEndpoints");
    if (ti && tcore && to && te) {
      ti.replaceChildren(); tcore.replaceChildren(); to.replaceChildren(); te.replaceChildren();
      const ins = active.filter((m) => m.in);
      if (!ins.length) addNode(ti, "HTTP Control Plane", "127.0.0.1:8080");
      else ins.forEach((m) => addNode(ti, m.label, m.in));

      addNode(tcore, "StreamRegistry + GopCache", isZh ? "11.50 GB/s 秒开 · 0 B/op" : "11.50 GB/s fanout · 0 B/op");
      if (sel.has("webrtc")) addNode(tcore, "SfuRouter (DTLS/SRTP)", "WHIP -> WHEP + FLV/HLS");
      if (sel.has("hls")) addNode(tcore, "188B MPEG-TS Muxer", isZh ? "237.7 MB/s · 12 切片环缓" : "237.7 MB/s · 12-seg ring");
      if (sel.has("iot")) addNode(tcore, "tsdb-ring + IotMqttHub", "174.5 ns · Gorilla XOR");

      const outs = active.filter((m) => m.out);
      if (!outs.length) addNode(to, "HTTP /live/<id>.flv", isZh ? "64 帧有界丢帧队列" : "64-frame bounded queue");
      else outs.forEach((m) => addNode(to, m.label, m.out));

      active.forEach((m) => m.eps.forEach((ep) => {
        const sp = document.createElement("span");
        sp.className = m.tls ? "ep-pill tls" : "ep-pill";
        sp.textContent = ep;
        te.appendChild(sp);
      }));
    }

    const lines = ["./media-hub \\", "  --http-listen 127.0.0.1:8080 \\"];
    active.forEach((m) => m.flags.forEach((f) => lines.push(`  ${f} \\`)));
    lines.push("  --mem-limit 512MiB");
    cliOut.textContent = lines.join("\n");

    if (curlOut) {
      const base = sel.has("tls") ? "https://127.0.0.1:8443" : "http://127.0.0.1:8080";
      const k = sel.has("tls") ? "-k " : "";
      const p = [];
      if (sel.has("studio")) p.push(`curl ${k}-sI ${base}/  # Zero-CDN CSP nonce Studio Console`);
      if (sel.has("hls")) p.push(`curl ${k}-s ${base}/live/demo/index.m3u8  # Playable HLS MPEG-TS`);
      if (sel.has("webrtc")) p.push(`curl ${k}-X POST -H "Authorization: Bearer my-secret-token" -H "Content-Type: application/sdp" ${base}/whip/demo`);
      if (sel.has("iot")) p.push(`curl ${k}-s ${base}/api/iot/telemetry  # Gorilla TSDB + alarm GOP snapshots`);
      if (!p.length) p.push(`curl ${k}-sI ${base}/live/demo.flv  # HTTP-FLV GOP instant-start`);
      curlOut.textContent = p.join("\n");
    }
  }

  if (chipWrap) {
    MODS.forEach((m) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "mod-chip";
      b.setAttribute("data-mod", m.id);
      const s = document.createElement("span");
      s.textContent = m.label;
      const c = document.createElement("code");
      c.textContent = m.port;
      b.append(s, c);
      b.addEventListener("click", () => {
        if (sel.has(m.id)) { if (sel.size > 1) sel.delete(m.id); }
        else sel.add(m.id);
        renderBuilder();
      });
      chipWrap.appendChild(b);
    });
  }
  if (presetWrap) {
    presetWrap.querySelectorAll("[data-preset]").forEach((b) =>
      b.addEventListener("click", () => {
        const list = PRESETS[b.getAttribute("data-preset")];
        if (list) { sel = new Set(list); renderBuilder(); }
      })
    );
  }
  const allBtn = $("selectAllBtn");
  if (allBtn) allBtn.addEventListener("click", () => { sel = new Set(PRESETS.converged); renderBuilder(); });
  const resetBtn = $("resetBuilderBtn");
  if (resetBtn) resetBtn.addEventListener("click", () => { sel = new Set(PRESETS.broadcast); renderBuilder(); });

  renderBuilder();
})();
