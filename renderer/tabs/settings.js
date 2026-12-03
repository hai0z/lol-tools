// Settings tab: config toggles persisted via IPC.

const BINDINGS = [
  ["cfg-native", "nativeNotificationsEnabled"],
  ["cfg-telegram", "telegramEnabled"],
  ["cfg-auto-accept", "autoAccept"],
  ["cfg-show-self", "showSelfStats"],
];

const SOURCE_LABELS = {
  "lcu-safe": "LoL Client nội bộ (An toàn Vanguard · 0 socket tồn đọng · Không mở XMPP phụ)",
  "vanguard-standby": "Chế độ bảo vệ Vanguard (Đang vào/chơi game · Đã ngắt Cloud XMPP)",
  "electron-login": "Phiên đăng nhập app (Cloud XMPP khi tắt game)",
  "electron-session": "Phiên đăng nhập app (Cloud XMPP khi tắt game)",
  lcu: "LoL Client (local)",
  "riot-client": "Riot Client (local)",
  yaml: "RiotGamesPrivateSettings.yaml",
};

export function initSettings(state, api) {
  // Settings 3-category sub-navigation tabs
  const subnav = document.getElementById("settings-subnav");
  if (subnav) {
    subnav.querySelectorAll(".settings-subtab").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.settingsPane;
        subnav.querySelectorAll(".settings-subtab").forEach((b) =>
          b.classList.toggle("active", b === btn),
        );
        document.querySelectorAll(".settings-pane").forEach((pane) =>
          pane.classList.toggle("active", pane.dataset.settingsPane === target),
        );
      });
    });
  }

  for (const [elId, configKey] of BINDINGS) {
    const el = document.getElementById(elId);
    el.addEventListener("change", async () => {
      const patch = { [configKey]: el.checked };
      await api.updateConfig(patch);
      Object.assign(state.config, patch);
    });
  }

  // Riot account login / logout buttons
  const riotLoginBtn = document.getElementById("btn-riot-login");
  const riotLogoutBtn = document.getElementById("btn-riot-logout");
  const riotFeedback = document.getElementById("riot-auth-feedback");

  if (riotLoginBtn) {
    riotLoginBtn.addEventListener("click", async () => {
      riotLoginBtn.disabled = true;
      if (riotFeedback) {
        riotFeedback.textContent = "Đang mở cửa sổ đăng nhập Riot…";
        riotFeedback.className = "text-[11px] text-base-content/60";
      }
      try {
        const res = await api.loginRiot();
        if (res?.ok) {
          if (riotFeedback) {
            riotFeedback.textContent = "✅ Đăng nhập thành công! Đang kết nối XMPP…";
            riotFeedback.className = "text-[11px] text-success";
          }
          if (window.appRefresh) await window.appRefresh();
        } else if (res?.cancelled) {
          if (riotFeedback) {
            riotFeedback.textContent = "Đã hủy đăng nhập.";
            riotFeedback.className = "text-[11px] text-base-content/50";
          }
        } else {
          if (riotFeedback) {
            riotFeedback.textContent = `❌ Đăng nhập thất bại: ${res?.error || "không rõ nguyên nhân"}`;
            riotFeedback.className = "text-[11px] text-error";
          }
        }
      } catch (err) {
        if (riotFeedback) {
          riotFeedback.textContent = `❌ Lỗi: ${err.message}`;
          riotFeedback.className = "text-[11px] text-error";
        }
      } finally {
        riotLoginBtn.disabled = false;
      }
    });
  }

  if (riotLogoutBtn) {
    riotLogoutBtn.addEventListener("click", async () => {
      riotLogoutBtn.disabled = true;
      try {
        await api.logoutRiot();
        if (riotFeedback) {
          riotFeedback.textContent = "Đã đăng xuất phiên Riot của app.";
          riotFeedback.className = "text-[11px] text-warning";
        }
        if (window.appRefresh) await window.appRefresh();
      } catch (err) {
        if (riotFeedback) {
          riotFeedback.textContent = `❌ Lỗi đăng xuất: ${err.message}`;
          riotFeedback.className = "text-[11px] text-error";
        }
      } finally {
        riotLogoutBtn.disabled = false;
      }
    });
  }

  // Telegram token input & visibility toggles
  const tokenInput = document.getElementById("telegram-token");
  const chatIdInput = document.getElementById("telegram-chat-id");
  const saveTelegramBtn = document.getElementById("save-telegram-btn");
  const telegramStatus = document.getElementById("telegram-status");

  const bindSecretToggle = (btnId, inputEl) => {
    const btn = document.getElementById(btnId);
    if (!btn || !inputEl) return;
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      const hidden = inputEl.type === "password";
      inputEl.type = hidden ? "text" : "password";
      btn.innerHTML = `<i data-lucide="${hidden ? "eye-off" : "eye"}" class="w-3.5 h-3.5"></i>`;
      if (window.lucide) window.lucide.createIcons({ nodes: [btn] });
    });
  };
  bindSecretToggle("toggle-telegram-token", tokenInput);
  bindSecretToggle("toggle-telegram-chat-id", chatIdInput);

  // Save Telegram config button
  saveTelegramBtn.addEventListener("click", async () => {
    const token = tokenInput.value.trim();
    const chatId = chatIdInput.value.trim();

    const setTgStatus = (msg, tone) => {
      telegramStatus.className = `hud-banner ${tone === "ok" ? "tone-ok" : "tone-err"}`;
      telegramStatus.innerHTML = `<div class="hud-banner-main"><span class="hud-banner-dot"></span><span class="hud-banner-text"></span></div>`;
      telegramStatus.querySelector(".hud-banner-text").textContent = msg;
    };

    if (!token || !chatId) {
      setTgStatus("Vui lòng nhập đầy đủ Bot Token và Chat ID", "err");
      return;
    }

    try {
      const patch = {
        telegramBotToken: token,
        telegramChatId: chatId,
      };
      await api.updateConfig(patch);
      Object.assign(state.config, patch);
      // Auto re-mask secrets after saving
      if (tokenInput) tokenInput.type = "password";
      if (chatIdInput) chatIdInput.type = "password";
      for (const id of ["toggle-telegram-token", "toggle-telegram-chat-id"]) {
        const b = document.getElementById(id);
        if (b) {
          b.innerHTML = `<i data-lucide="eye" class="w-3.5 h-3.5"></i>`;
          if (window.lucide) window.lucide.createIcons({ nodes: [b] });
        }
      }
      setTgStatus("Đã lưu cấu hình Telegram", "ok");
    } catch (err) {
      setTgStatus(`Lỗi khi lưu: ${err.message}`, "err");
    }
  });

  // Randomize champion splash for the currently selected Runeterra region
  const randChampBtn = document.getElementById("btn-random-region-champ");
  if (randChampBtn) {
    randChampBtn.addEventListener("click", () => {
      if (!Array.isArray(window.appThemes) || !window.appSetRegionChamp || !window.appGetRegionChamp) return;
      const activeId =
        state.config.theme ||
        document.documentElement.getAttribute("data-theme") ||
        window.appThemes[0].id;
      const themeObj = window.appThemes.find((t) => t.id === activeId) || window.appThemes[0];
      const roster = themeObj?.champions || [];
      if (roster.length <= 1) return;
      const cur = window.appGetRegionChamp(themeObj);
      const others = roster.filter((c) => c.key !== cur.key);
      const pick = others[Math.floor(Math.random() * others.length)] || roster[0];
      window.appSetRegionChamp(themeObj.id, pick.key, true);
    });
  }
}

export function renderSettings(state) {
  for (const [elId, configKey] of BINDINGS) {
    const el = document.getElementById(elId);
    el.checked = !!state.config[configKey];
  }

  // Render Theme Gallery
  const gallery = document.getElementById("theme-gallery");
  if (gallery && Array.isArray(window.appThemes)) {
    const activeTheme =
      state.config.theme ||
      document.documentElement.getAttribute("data-theme") ||
      window.appThemes[0].id;
    gallery.innerHTML = "";
    for (const t of window.appThemes) {
      const isActive = t.id === activeTheme;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `theme-card theme-card-compact ${isActive ? "active" : ""}`;
      btn.title = `${t.name} — ${t.subtitle}`;
      btn.innerHTML = `
        <div class="flex items-center justify-between gap-2 w-full">
          <span class="font-display font-bold text-[11.5px] uppercase tracking-wider truncate">${t.name}</span>
          <div class="theme-swatches flex-none">
            ${t.swatches.slice(1).map((hex) => `<span class="theme-swatch theme-swatch-sm" style="background:${hex}"></span>`).join("")}
          </div>
        </div>
      `;
      btn.addEventListener("click", () => {
        if (window.appApplyTheme) window.appApplyTheme(t.id, true);
      });
      gallery.appendChild(btn);
    }

    // Render Per-Region Champion Splash Picker for the currently active region
    const champGallery = document.getElementById("region-champ-gallery");
    const regionNameEl = document.getElementById("region-champ-region-name");
    const activeChampEl = document.getElementById("region-champ-active-name");
    const currentThemeObj = window.appThemes.find((t) => t.id === activeTheme) || window.appThemes[0];
    const selectedChamp = window.appGetRegionChamp ? window.appGetRegionChamp(currentThemeObj) : null;

    if (regionNameEl && currentThemeObj) regionNameEl.textContent = currentThemeObj.name;
    if (activeChampEl && selectedChamp) activeChampEl.textContent = selectedChamp.name;

    if (champGallery && currentThemeObj && Array.isArray(currentThemeObj.champions)) {
      champGallery.innerHTML = "";
      for (const ch of currentThemeObj.champions) {
        const isChosen = selectedChamp && ch.key === selectedChamp.key;
        const splash = window.appChampSplashUrl
          ? window.appChampSplashUrl(ch.key)
          : `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${ch.key}_0.jpg`;
        const card = document.createElement("button");
        card.type = "button";
        card.className = `region-champ-card ${isChosen ? "active" : ""}`;
        card.title = `Chọn ${ch.name} làm ảnh nền cho vùng ${currentThemeObj.name}`;
        card.innerHTML = `
          <img src="${splash}" alt="${ch.name}" class="region-champ-img">
          <div class="region-champ-overlay">
            <span class="region-champ-name">${ch.name}</span>
            ${isChosen ? `<span class="region-champ-badge">Đang dùng</span>` : ""}
          </div>
        `;
        card.addEventListener("click", () => {
          if (window.appSetRegionChamp) window.appSetRegionChamp(currentThemeObj.id, ch.key, true);
        });
        champGallery.appendChild(card);
      }
    }
  }

  // Render Riot auth status
  const badge = document.getElementById("riot-auth-badge");
  const acctEl = document.getElementById("riot-auth-account");
  const metaEl = document.getElementById("riot-auth-meta");
  const logoutBtn = document.getElementById("btn-riot-logout");

  if (badge) {
    if (state.authState === "connected" || state.ready) {
      badge.textContent = "Đã kết nối";
      badge.className = "badge badge-success badge-sm";
    } else if (state.authState === "needs_login") {
      badge.textContent = "Chưa đăng nhập";
      badge.className = "badge badge-error badge-sm";
    } else if (state.authState === "error") {
      badge.textContent = "Lỗi kết nối";
      badge.className = "badge badge-error badge-sm";
    } else {
      badge.textContent = "Đang kết nối…";
      badge.className = "badge badge-warning badge-sm";
    }
  }

  if (acctEl) {
    acctEl.textContent = state.selfAccount || "";
  }

  if (metaEl) {
    const bits = [];
    if (state.authSource) {
      bits.push(SOURCE_LABELS[state.authSource] || state.authSource);
    }
    if (state.tokenExpiresAt && state.authState === "connected") {
      const mins = Math.max(0, Math.round((state.tokenExpiresAt - Date.now()) / 60_000));
      bits.push(`token còn ~${mins}p`);
    } else if (state.authError && state.authState !== "connected") {
      bits.push(state.authError);
    }
    metaEl.textContent = bits.join(" · ");
  }

  if (logoutBtn) {
    logoutBtn.disabled = state.authState === "needs_login";
  }

  // Render Telegram config (don't overwrite while typing)
  const tokenInput = document.getElementById("telegram-token");
  const chatIdInput = document.getElementById("telegram-chat-id");
  if (tokenInput && document.activeElement !== tokenInput) {
    tokenInput.value = state.config.telegramBotToken || "";
  }
  if (chatIdInput && document.activeElement !== chatIdInput) {
    chatIdInput.value = state.config.telegramChatId || "";
  }
}
