// Full Deceive tab: Appear Offline proxy launcher, live mode switching (Offline / Mobile / Online),
// and quick LCU Custom Status presets.

const MODE_LABELS = {
  offline: "Ẩn hoàn toàn (Offline)",
  mobile: "Hiện Điện thoại (Mobile)",
  chat: "Hiện Online (Tạm tắt ẩn)",
};

const STATUS_PRESETS = [
  { label: "Solo chill", text: "Solo chill, đừng rủ nhé" },
  { label: "1 trận rồi nghỉ", text: "Đánh nốt 1 trận ARAM rồi nghỉ" },
  { label: "Đang bận", text: "Đang làm việc / treo máy" },
  { label: "Xóa status", text: "" },
];

export function initDeceive(state, api) {
  const launchLolBtn = document.getElementById("deceive-launch-lol");
  const launchRiotBtn = document.getElementById("deceive-launch-riot");
  const restartLaunchBtn = document.getElementById("deceive-restart-launch");
  const stopBtn = document.getElementById("deceive-stop-btn");
  const refreshBtn = document.getElementById("deceive-refresh-btn");
  const feedbackEl = document.getElementById("deceive-feedback");

  const modeBtns = document.querySelectorAll("[data-deceive-mode]");

  const lcuStatusInput = document.getElementById("deceive-lcu-status");
  const lcuApplyBtn = document.getElementById("deceive-lcu-apply");
  const lcuFeedback = document.getElementById("deceive-lcu-feedback");
  const presetWrap = document.getElementById("deceive-status-presets");

  let feedbackTimer = null;
  const setFeedback = (msg, tone = "muted", autoHideMs = 0) => {
    if (!feedbackEl) return;
    if (feedbackTimer) {
      clearTimeout(feedbackTimer);
      feedbackTimer = null;
    }
    if (!msg) {
      feedbackEl.hidden = true;
      feedbackEl.innerHTML = "";
      return;
    }
    const toneClass =
      tone === "ok"
        ? "tone-ok"
        : tone === "warn"
          ? "tone-warn"
          : tone === "err"
            ? "tone-err"
            : "";
    feedbackEl.hidden = false;
    feedbackEl.className = `hud-banner ${toneClass}`.trim();
    feedbackEl.innerHTML = `<div class="hud-banner-main"><span class="hud-banner-dot"></span><span class="hud-banner-text"></span></div>`;
    feedbackEl.querySelector(".hud-banner-text").textContent = msg;
    if (autoHideMs > 0) {
      feedbackTimer = setTimeout(() => {
        feedbackEl.hidden = true;
      }, autoHideMs);
    }
  };

  const refreshDeceive = async () => {
    try {
      const full = await api.getDeceiveStatus();
      state.deceive = full;
      renderDeceive(state);
      if (window.appUpdateDeceiveChrome) window.appUpdateDeceiveChrome();
    } catch (err) {
      setFeedback(`Lỗi kiểm tra trạng thái: ${err.message}`, "err");
    }
  };

  const doLaunch = async ({ product, killExisting }) => {
    const btns = [launchLolBtn, launchRiotBtn, restartLaunchBtn].filter(Boolean);
    btns.forEach((b) => (b.disabled = true));
    setFeedback(
      killExisting
        ? "Đang đóng Riot Client / LoL cũ và khởi chạy lại ở chế độ Ẩn…"
        : "Đang bật proxy Deceive và khởi chạy Riot Client…",
      "muted",
    );
    try {
      const res = await api.launchDeceive({
        product,
        killExisting,
        mode: state.deceive?.mode || state.config?.deceiveMode || "offline",
      });
      if (res?.needsRestart) {
        setFeedback(
          'Riot Client hoặc LoL đang mở sẵn nên chưa đi qua proxy. Bấm "Đóng bản cũ & Mở lại ở chế độ Ẩn" bên dưới.',
          "warn",
        );
      } else if (res?.ok) {
        setFeedback(
          `Đã mở ${product === "league_of_legends" ? "LoL" : "Riot Client"} qua proxy Deceive (:config ${res.configPort} / :chat ${res.chatPort}). Chờ game đăng nhập để tự kích hoạt ẩn hoàn toàn.`,
          "ok",
          6000,
        );
      }
      await refreshDeceive();
    } catch (err) {
      setFeedback(err.message, "err");
    } finally {
      btns.forEach((b) => (b.disabled = false));
    }
  };

  if (launchLolBtn) {
    launchLolBtn.addEventListener("click", () =>
      doLaunch({ product: "league_of_legends", killExisting: false }),
    );
  }
  if (launchRiotBtn) {
    launchRiotBtn.addEventListener("click", () =>
      doLaunch({ product: "riot_client", killExisting: false }),
    );
  }
  if (restartLaunchBtn) {
    restartLaunchBtn.addEventListener("click", () =>
      doLaunch({ product: "league_of_legends", killExisting: true }),
    );
  }

  if (stopBtn) {
    stopBtn.addEventListener("click", async () => {
      stopBtn.disabled = true;
      try {
        const full = await api.stopDeceive();
        state.deceive = full;
        setFeedback("Đã tắt proxy Deceive.", "muted");
        renderDeceive(state);
        if (window.appUpdateDeceiveChrome) window.appUpdateDeceiveChrome();
      } catch (err) {
        setFeedback(`❌ Lỗi khi tắt proxy: ${err.message}`, "err");
      } finally {
        stopBtn.disabled = false;
      }
    });
  }

  if (refreshBtn) {
    refreshBtn.addEventListener("click", () => refreshDeceive());
  }

  modeBtns.forEach((btn) => {
    btn.addEventListener("click", async () => {
      const mode = btn.dataset.deceiveMode;
      try {
        const res = await api.setDeceiveMode(mode);
        state.deceive = { ...(state.deceive || {}), mode };
        state.config.deceiveMode = mode;
        renderDeceive(state);
        if (window.appUpdateDeceiveChrome) window.appUpdateDeceiveChrome();
        if (res?.resent > 0) {
          setFeedback(`Đã chuyển ngay lập tức sang: ${MODE_LABELS[mode]}`, "ok", 4500);
        } else {
          setFeedback(
            `Đã chọn sẵn chế độ: ${MODE_LABELS[mode]} (sẽ tự áp dụng ngay khi LoL kết nối qua proxy).`,
            "muted",
            4500,
          );
        }
      } catch (err) {
        setFeedback(err.message, "err");
      }
    });
  });

  // LCU Custom Status presets
  if (presetWrap) {
    presetWrap.innerHTML = "";
    for (const p of STATUS_PRESETS) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "deceive-preset-chip";
      chip.textContent = p.label;
      chip.addEventListener("click", async () => {
        if (lcuStatusInput) lcuStatusInput.value = p.text;
        await applyLcuStatus(p.text);
      });
      presetWrap.appendChild(chip);
    }
  }

  const applyLcuStatus = async (text) => {
    if (!lcuFeedback) return;
    lcuFeedback.textContent = "Đang gửi đến LoL Client…";
    lcuFeedback.className = "text-[11px] text-base-content/55";
    try {
      await api.setLcuChatStatus({ statusMessage: text });
      lcuFeedback.textContent = text
        ? `✅ Đã đổi dòng status LoL thành: "${text}"`
        : "✅ Đã xóa dòng status LoL.";
      lcuFeedback.className = "text-[11px] text-success";
    } catch (err) {
      lcuFeedback.textContent = `⚠️ ${err.message}`;
      lcuFeedback.className = "text-[11px] text-warning";
    }
  };

  if (lcuApplyBtn) {
    lcuApplyBtn.addEventListener("click", () => {
      applyLcuStatus((lcuStatusInput?.value || "").trim());
    });
  }
  if (lcuStatusInput) {
    lcuStatusInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        applyLcuStatus(lcuStatusInput.value.trim());
      }
    });
  }

  // Periodic light refresh when viewing Deceive tab
  window.appRefreshDeceive = refreshDeceive;
}

export function renderDeceive(state) {
  const d = state.deceive || {};
  const mode = d.mode || state.config?.deceiveMode || "offline";
  const running = !!d.proxyRunning;
  const activeConns = Number(d.activeConnections || 0);
  const riotRunning = !!d.riotRunning;
  const lolRunning = !!d.lolRunning;

  // Hero status badge & copy
  const badge = document.getElementById("deceive-state-badge");
  const headline = document.getElementById("deceive-state-headline");
  const sub = document.getElementById("deceive-state-sub");
  const restartBanner = document.getElementById("deceive-restart-banner");
  const stopBtn = document.getElementById("deceive-stop-btn");

  if (badge && headline && sub) {
    if (running && activeConns > 0) {
      const isHidden = mode !== "chat";
      badge.textContent = isHidden ? "ĐANG ẨN" : "PROXY BẬT · ONLINE";
      badge.className = isHidden
        ? "deceive-status-pill is-active"
        : "deceive-status-pill is-online";
      headline.textContent =
        mode === "offline"
          ? "Đang ẩn hoàn toàn trước danh sách bạn bè"
          : mode === "mobile"
            ? "Đang hiển thị biểu tượng Riot Mobile"
            : "Đang tạm hiện Online qua proxy";
      sub.textContent = `Đang lọc ${activeConns} kết nối XMPP · Đổi chế độ bên dưới có hiệu lực ngay trong trận.`;
    } else if (running) {
      badge.textContent = "CHỜ KẾT NỐI";
      badge.className = "deceive-status-pill is-waiting";
      headline.textContent = "Proxy đã sẵn sàng — chờ Riot Client đăng nhập";
      sub.textContent =
        "Chờ vài giây để LoL Client kết nối XMPP, trạng thái sẽ tự chuyển sang Đang ẩn.";
    } else {
      badge.textContent = "CHƯA BẬT";
      badge.className = "deceive-status-pill is-idle";
      headline.textContent = "Chưa kích hoạt chế độ Ẩn danh";
      sub.textContent =
        "Khởi chạy LoL qua proxy cục bộ để bạn bè luôn thấy bạn Offline, kể cả khi đang trong trận.";
    }
  }

  // Show warning banner when Riot/LoL is already open WITHOUT an active proxied connection
  if (restartBanner) {
    const needsRestart = (riotRunning || lolRunning) && activeConns === 0 && !d.launchedByUs;
    restartBanner.hidden = !needsRestart;
  }

  if (stopBtn) {
    stopBtn.hidden = !running;
  }

  // Mode cards active highlight
  document.querySelectorAll("[data-deceive-mode]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.deceiveMode === mode);
  });

  // Telemetry strip
  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };
  setText("deceive-tel-riot-path", d.riotClientPath || "Không tìm thấy RiotClientServices.exe");
  setText(
    "deceive-tel-ports",
    running ? `Config :${d.configPort} · XMPP :${d.chatPort}` : "Chưa mở cổng local",
  );
  setText(
    "deceive-tel-upstream",
    d.upstreamHost ? `${d.upstreamHost}:${d.upstreamPort || 5223}` : "Tự nhận theo vùng tài khoản",
  );
  const procLabel = lolRunning
    ? "LoL Client đang chạy"
    : riotRunning
      ? "Riot Client đang chạy"
      : "Chưa mở Riot / LoL";
  setText("deceive-tel-procs", procLabel);
  setText("deceive-tech-summary", running ? `Proxy :${d.chatPort} · ${procLabel}` : procLabel);

  // Sync LCU custom status if user isn't editing it
  const lcuStatusInput = document.getElementById("deceive-lcu-status");
  if (
    lcuStatusInput &&
    document.activeElement !== lcuStatusInput &&
    d.lcuChat &&
    typeof d.lcuChat.statusMessage === "string"
  ) {
    lcuStatusInput.value = d.lcuChat.statusMessage;
  }
}
