// Live Match 5v5 Scout tab:
// Supports BOTH:
//   1) Your own live/recent match via local LCU + Live Client Data + SGP Match History
//   2) ANY friend's (or any Riot ID's) live 5v5 match via Riot Spectator v5 + League v4 + Mastery v4

function esc(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function splitRiotId(id) {
  const str = String(id || "?");
  const hash = str.indexOf("#");
  if (hash < 0) return { name: str, tag: "" };
  return { name: str.slice(0, hash), tag: str.slice(hash) };
}

function wrClass(wr) {
  if (wr == null) return "text-base-content/50";
  if (wr >= 58) return "text-success";
  if (wr < 45) return "text-error";
  return "text-base-content";
}

function formatClock(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function renderPlayerRow(p) {
  const { name, tag } = splitRiotId(p.riotId);
  const f = p.form || {};
  const hasForm = f.games > 0;
  const wrText = f.winRate != null ? `${f.winRate}%` : "—";
  const wlSub = hasForm ? `${f.wins}W-${f.losses}L` : p.rankText ? "Mùa này" : "Chưa có data";
  const hasKda = f.avgK != null && f.avgD != null && f.avgA != null;
  const kdaText = hasKda ? `${f.avgK}/${f.avgD}/${f.avgA}` : "";
  const ratioText = hasForm && f.kdaRatio != null ? (f.kdaRatio >= 90 ? "∞" : f.kdaRatio.toFixed(2)) : "";

  const pipsHtml = (f.recentWL || [])
    .map((r) => `<span class="wl-pip ${r === "W" ? "win" : "loss"}">${r}</span>`)
    .join("");

  const premadeHtml = p.premade
    ? `<span class="scout-premade-chip grp-${p.premade.colorIdx % 3}" title="${p.premade.sharedGames ? `Đánh chung ${p.premade.sharedGames} trận gần đây` : "Cùng tổ đội"}">${esc(p.premade.sizeLabel)} ${esc(p.premade.group)}</span>`
    : "";

  const badgesHtml = (p.badges || [])
    .map((b) => `<span class="scout-badge kind-${esc(b.kind)}"${b.note ? ` title="${esc(b.note)}"` : ""}>${esc(b.label)}</span>`)
    .join("");

  const noteHtml = p.rival?.note
    ? `<div class="scout-rival-note">📝 ${esc(p.rival.note)}</div>`
    : "";

  const liveKdaHtml = p.liveStats
    ? `<span class="scout-live-kda font-mono">${p.liveStats.k}/${p.liveStats.d}/${p.liveStats.a}</span>`
    : "";

  const spellsHtml =
    p.spell1Icon || p.spell2Icon
      ? `<div class="flex flex-col gap-0.5 flex-none">
          ${p.spell1Icon ? `<img src="${esc(p.spell1Icon)}" alt="" class="w-4 h-4 rounded-[2px] border border-base-content/20" loading="lazy">` : `<span class="w-4 h-4"></span>`}
          ${p.spell2Icon ? `<img src="${esc(p.spell2Icon)}" alt="" class="w-4 h-4 rounded-[2px] border border-base-content/20" loading="lazy">` : `<span class="w-4 h-4"></span>`}
        </div>`
      : "";

  const masteryHtml = p.masteryText
    ? `<span class="font-mono text-[10px] text-warning/85">${esc(p.masteryText)}</span>`
    : "";

  const rightSubLine = p.rankText
    ? `<div class="font-semibold text-[11px] text-base-content/85 truncate">${esc(p.rankText)}</div>`
    : kdaText
      ? `<div class="font-mono text-[10.5px] text-base-content/60 tabular-nums">${kdaText}${ratioText ? ` <span class="text-primary/80">(${ratioText})</span>` : ""}</div>`
      : "";

  return `
    <div class="scout-player-row ${p.isMe ? "is-me" : ""} ${p.rival ? "is-rival" : ""}">
      <div class="scout-champ-wrap">
        ${
          p.championIcon
            ? `<img src="${esc(p.championIcon)}" alt="${esc(p.championName)}" class="scout-champ-img" loading="lazy">`
            : `<div class="scout-champ-img scout-champ-fallback">${esc((p.championName || "?").slice(0, 2))}</div>`
        }
        ${premadeHtml}
      </div>
      ${spellsHtml}

      <div class="min-w-0 flex-1 space-y-1">
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="font-semibold text-[12.5px] text-base-content truncate">${esc(name)}</span>
          ${tag ? `<span class="font-mono text-[10.5px] text-base-content/45 flex-none">${esc(tag)}</span>` : ""}
          ${liveKdaHtml}
        </div>
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="text-[11px] font-medium text-base-content/65">${esc(p.championName)}</span>
          ${masteryHtml}
          ${badgesHtml}
        </div>
        ${noteHtml}
      </div>

      <div class="scout-stats-col flex-none text-right">
        ${p.rankText ? rightSubLine : ""}
        <div class="flex items-baseline justify-end gap-1.5">
          <span class="font-display font-bold text-[14px] tabular-nums ${wrClass(f.winRate)}">${wrText}</span>
          <span class="font-mono text-[10px] text-base-content/45 tabular-nums">${wlSub}</span>
        </div>
        ${!p.rankText ? rightSubLine : ""}
        ${pipsHtml ? `<div class="flex items-center justify-end gap-0.5 mt-1">${pipsHtml}</div>` : ""}
      </div>
    </div>
  `;
}

function renderTeamColumn(side, players, summary, isMyTeam, bans = []) {
  const isBlue = side === "blue";
  const wrStr = summary?.avgWinRate != null ? `${summary.avgWinRate}%` : "—";
  const premadeText =
    summary?.premades?.length > 0
      ? summary.premades.map((g) => `${g.sizeLabel} ${g.group}`).join(" · ")
      : "";

  const bansHtml =
    Array.isArray(bans) && bans.length > 0
      ? `<div class="flex items-center gap-1 ml-auto">
          <span class="text-[9.5px] font-mono uppercase text-base-content/45 mr-0.5">Cấm</span>
          ${bans
            .map((b) =>
              b.icon
                ? `<img src="${esc(b.icon)}" alt="${esc(b.name)}" title="Cấm: ${esc(b.name)}" class="w-4 h-4 rounded-[2px] opacity-75 border border-error/40" loading="lazy">`
                : "",
            )
            .join("")}
        </div>`
      : "";

  return `
    <div class="bento-card scout-team-card ${isBlue ? "team-blue" : "team-red"} overflow-hidden">
      <div class="scout-team-header">
        <div class="flex items-center gap-2 min-w-0">
          <span class="scout-team-dot"></span>
          <span class="font-display font-bold text-[13px] uppercase tracking-wider">
            ${isBlue ? "Phe Xanh · Blue" : "Phe Đỏ · Red"}
          </span>
          ${isMyTeam ? `<span class="badge badge-primary badge-xs font-display uppercase">Đội mục tiêu</span>` : ""}
        </div>
        <div class="flex items-center gap-2.5 text-[11px] font-mono flex-none">
          <span class="text-base-content/60">WR TB: <b class="${wrClass(summary?.avgWinRate)}">${wrStr}</b></span>
          ${premadeText ? `<span class="text-base-content/50 hidden sm:inline">· ${esc(premadeText)}</span>` : ""}
          ${bansHtml}
        </div>
      </div>

      <div class="scout-team-meta">
        <span>🔥 Cháy/Carry: <b>${summary?.hotCount || 0}</b></span>
        <span>🧊 Đang Tilt: <b>${summary?.tiltCount || 0}</b></span>
        <span>🔄 Người cũ: <b>${summary?.rivalCount || 0}</b></span>
        <span>🤝 Bạn bè: <b>${summary?.friendCount || 0}</b></span>
      </div>

      <div class="divide-y divide-base-content/6">
        ${players.length > 0 ? players.map(renderPlayerRow).join("") : `<div class="p-6 text-center text-xs text-base-content/45">Chưa có dữ liệu đội hình</div>`}
      </div>
    </div>
  `;
}

let liveClockInterval = null;

export function initScout(state, api) {
  const scanLiveBtn = document.getElementById("scout-scan-live-btn");
  const scanRecentBtn = document.getElementById("scout-scan-recent-btn");
  const friendInput = document.getElementById("scout-friend-input");
  const friendBtn = document.getElementById("scout-friend-btn");
  const platformSelect = document.getElementById("scout-platform-select");
  const apiKeyInput = document.getElementById("scout-api-key-input");
  const saveKeyBtn = document.getElementById("scout-save-key-btn");
  const feedbackEl = document.getElementById("scout-feedback");

  const setFeedback = (msg, tone = "") => {
    if (!feedbackEl) return;
    if (!msg) {
      feedbackEl.hidden = true;
      feedbackEl.innerHTML = "";
      return;
    }
    feedbackEl.hidden = false;
    feedbackEl.className = `hud-banner ${tone ? `tone-${tone}` : ""}`.trim();
    feedbackEl.innerHTML = `<div class="hud-banner-main"><span class="hud-banner-dot"></span><span class="hud-banner-text"></span></div>`;
    feedbackEl.querySelector(".hud-banner-text").textContent = msg;
  };

  const setBusy = (busy) => {
    if (scanLiveBtn) scanLiveBtn.disabled = busy;
    if (scanRecentBtn) scanRecentBtn.disabled = busy;
    if (friendBtn) friendBtn.disabled = busy;
  };

  const run = async (preferRecent) => {
    setBusy(true);
    setFeedback(
      preferRecent
        ? "Đang phân tích 10 người chơi từ trận gần nhất của bạn…"
        : "Đang quét 10 người chơi trong trận hiện tại (LCU + Live Client + Match History)…",
      "",
    );
    try {
      const report = await api.runLiveScout({ preferRecent });
      state.scout = report;
      if (report?.active) {
        setFeedback("", "");
      } else {
        setFeedback(
          report?.message || "Hiện chưa vào trận. Bấm 'Soi trận vừa đánh' để xem thử phân tích 5v5.",
          "warn",
        );
      }
      renderScout(state);
      if (window.appUpdateScoutChrome) window.appUpdateScoutChrome();
    } catch (err) {
      setFeedback(err.message || "Lỗi khi quét trận đấu", "err");
    } finally {
      setBusy(false);
    }
  };

  const runFriendLive = async (riotIdOverride = null) => {
    const targetId = String(riotIdOverride ?? friendInput?.value ?? "").trim();
    if (friendInput && riotIdOverride) friendInput.value = targetId;
    if (!targetId) {
      setFeedback("Nhập Riot ID (vd: Canon in D#pcb) hoặc bấm vào bạn bè đang trong trận bên dưới.", "warn");
      return;
    }

    const typedKey = String(apiKeyInput?.value || "").trim();
    const effectiveKey = typedKey || state.config?.riotApiKey || "";
    const effectivePlatform = platformSelect?.value || state.config?.riotPlatform || "vn2";

    // Auto-persist if user pasted a new key directly before clicking Soi Live
    if (typedKey && typedKey !== state.config?.riotApiKey) {
      await api.updateConfig({ riotApiKey: typedKey, riotPlatform: effectivePlatform }).catch(() => {});
      state.config = { ...(state.config || {}), riotApiKey: typedKey, riotPlatform: effectivePlatform };
    }

    setBusy(true);
    setFeedback(`Đang soi trận Live 5v5 của ${targetId} (${effectivePlatform.toUpperCase()})…`, "");
    try {
      const report = await api.scoutFriendLive({
        riotId: targetId,
        apiKey: effectiveKey,
        platform: effectivePlatform,
      });
      state.scout = report;
      if (report?.active) {
        setFeedback("", "");
      } else {
        setFeedback(report?.message || `${targetId} hiện chưa trong trận.`, "warn");
      }
      renderScout(state);
      if (window.appUpdateScoutChrome) window.appUpdateScoutChrome();
    } catch (err) {
      setFeedback(err.message || "Lỗi khi soi trận Live bạn bè", "err");
    } finally {
      setBusy(false);
    }
  };

  if (scanLiveBtn) scanLiveBtn.addEventListener("click", () => run(false));
  if (scanRecentBtn) scanRecentBtn.addEventListener("click", () => run(true));
  if (friendBtn) friendBtn.addEventListener("click", () => runFriendLive());
  if (friendInput) {
    friendInput.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") runFriendLive();
    });
  }
  if (saveKeyBtn) {
    saveKeyBtn.addEventListener("click", async () => {
      const riotApiKey = String(apiKeyInput?.value || "").trim();
      const riotPlatform = platformSelect?.value || "vn2";
      await api.updateConfig({ riotApiKey, riotPlatform });
      state.config = { ...(state.config || {}), riotApiKey, riotPlatform };
      setFeedback(
        riotApiKey
          ? `✅ Đã lưu Riot API Key (${riotPlatform.toUpperCase()}) cục bộ vào app-config.json.`
          : "Đã xóa Riot API Key.",
        "ok",
      );
    });
  }
  if (platformSelect) {
    platformSelect.addEventListener("change", async () => {
      const riotPlatform = platformSelect.value || "vn2";
      await api.updateConfig({ riotPlatform });
      state.config = { ...(state.config || {}), riotPlatform };
    });
  }

  // 1-second live match clock updater for active Live Game badge
  if (!liveClockInterval) {
    liveClockInterval = setInterval(() => {
      const el = document.getElementById("scout-live-clock");
      const startedAt = Number(el?.dataset?.startedAt || 0);
      if (el && startedAt > 0) {
        el.textContent = formatClock(Date.now() - startedAt);
      }
    }, 1000);
  }

  window.appRunScout = run;
  window.appScoutFriendLive = runFriendLive;
}

export function renderScout(state) {
  const s = state.scout;
  const badgeEl = document.getElementById("scout-source-badge");
  const titleEl = document.getElementById("scout-headline");
  const subEl = document.getElementById("scout-subline");
  const calloutsEl = document.getElementById("scout-callouts");
  const boardEl = document.getElementById("scout-board");
  const emptyEl = document.getElementById("scout-empty");
  const ingameBar = document.getElementById("scout-ingame-friends");
  const apiKeyInput = document.getElementById("scout-api-key-input");
  const platformSelect = document.getElementById("scout-platform-select");

  // Sync API Key & Platform inputs from saved config (without overwriting while typing)
  if (apiKeyInput && document.activeElement !== apiKeyInput && state.config?.riotApiKey != null) {
    apiKeyInput.value = state.config.riotApiKey;
  }
  if (platformSelect && state.config?.riotPlatform) {
    platformSelect.value = state.config.riotPlatform;
  }

  // Populate 1-click In-Game Friends chips right inside Scout tab!
  if (ingameBar) {
    const ingameFriends = (state.onlineFriends || []).filter((f) => f.state === "dnd");
    if (ingameFriends.length > 0) {
      ingameBar.hidden = false;
      ingameBar.innerHTML = `<span class="text-[10.5px] font-display uppercase tracking-wider text-base-content/50 mr-1">Bạn bè đang đánh:</span>`;
      for (const f of ingameFriends) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "btn btn-xs btn-error btn-soft gap-1 font-medium";
        const champ = f.summary?.champion ? ` · ${f.summary.champion}` : "";
        chip.textContent = `${f.label.split("#")[0]}${champ}`;
        chip.title = `Bấm để soi trận 5v5 Live của ${f.label}`;
        chip.addEventListener("click", () => {
          if (window.appScoutFriendLive) window.appScoutFriendLive(f.label);
        });
        ingameBar.appendChild(chip);
      }
    } else {
      ingameBar.hidden = true;
      ingameBar.innerHTML = "";
    }
  }

  if (!boardEl || !emptyEl) return;

  if (s?.scanning) {
    if (badgeEl) {
      badgeEl.textContent = "ĐANG QUÉT…";
      badgeEl.className = "badge badge-warning badge-sm font-display uppercase tracking-wider";
    }
  } else if (s?.active) {
    if (badgeEl) {
      const isLive = s.source === "live" || s.source === "friend-live";
      if (isLive && s.startedAt) {
        badgeEl.innerHTML = `LIVE · ${esc(s.modeLabel)} · <span id="scout-live-clock" data-started-at="${s.startedAt}">${formatClock(Date.now() - s.startedAt)}</span>`;
      } else {
        badgeEl.textContent = isLive ? `LIVE · ${s.modeLabel}` : `TRẬN GẦN NHẤT · ${s.modeLabel}`;
      }
      badgeEl.className = isLive
        ? "badge badge-error badge-sm font-display uppercase tracking-wider"
        : "badge badge-info badge-sm font-display uppercase tracking-wider";
    }
  } else {
    if (badgeEl) {
      badgeEl.textContent = "CHỜ VÀO TRẬN";
      badgeEl.className = "badge badge-ghost badge-sm font-display uppercase tracking-wider";
    }
  }

  if (!s || !s.active) {
    if (titleEl) titleEl.textContent = "Soi Trận 5v5 (Bản thân & Bạn bè Live)";
    if (subEl) {
      subEl.textContent =
        'Tự động quét trận của bạn khi vào Loading, hoặc bấm vào tên bạn bè đang đánh / nhập Riot ID bên dưới để soi 5v5 đối thủ, Rank & Thông Thạo.';
    }
    if (calloutsEl) {
      calloutsEl.hidden = true;
      calloutsEl.innerHTML = "";
    }
    boardEl.hidden = true;
    boardEl.innerHTML = "";
    emptyEl.hidden = false;
    return;
  }

  if (titleEl) {
    if (s.source === "friend-live" && s.targetRiotId) {
      const sideText = s.mySide === "blue" ? "Phe Xanh" : "Phe Đỏ";
      titleEl.textContent = `Live Game: ${s.targetRiotId} (${sideText})`;
    } else {
      const sideLabel =
        s.mySide === "blue" ? "Bạn ở Phe Xanh (Dưới-Trái)" : s.mySide === "red" ? "Bạn ở Phe Đỏ (Trên-Phải)" : "Phân tích đội hình 5v5";
      titleEl.textContent = sideLabel;
    }
  }
  if (subEl) {
    const timeStr = s.scannedAt
      ? new Date(s.scannedAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
      : "";
    subEl.textContent =
      s.source === "friend-live"
        ? `Riot Spectator v5 + Rank/LP (League v4) + Thông Thạo (Mastery v4) · Cập nhật lúc ${timeStr}`
        : `Quét 10 trận gần nhất của từng người chơi · Cập nhật lúc ${timeStr}`;
  }

  // Callouts strip
  if (calloutsEl) {
    if (s.callouts && s.callouts.length > 0) {
      calloutsEl.hidden = false;
      calloutsEl.innerHTML = s.callouts
        .map(
          (c) => `
          <div class="hud-banner ${c.tone === "ok" ? "tone-ok" : c.tone === "warn" ? "tone-warn" : c.tone === "err" ? "tone-err" : ""}">
            <div class="hud-banner-main">
              <span class="hud-banner-dot"></span>
              <span>${esc(c.text)}</span>
            </div>
          </div>
        `,
        )
        .join("");
    } else {
      calloutsEl.hidden = true;
      calloutsEl.innerHTML = "";
    }
  }

  emptyEl.hidden = true;
  boardEl.hidden = false;
  boardEl.innerHTML =
    renderTeamColumn("blue", s.blue || [], s.blueSummary, s.mySide === "blue", s.bans?.blue) +
    renderTeamColumn("red", s.red || [], s.redSummary, s.mySide === "red", s.bans?.red);
}
