// Live Match 5v5 Scout tab:
// Renders Blue vs Red 5v5 breakdown with recent-10 WR, KDA, 5-game W/L pips,
// Hot/Tilt streaks, Premade/Duo grouping, Friends, and Rival DB tags & notes.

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

function renderPlayerRow(p) {
  const { name, tag } = splitRiotId(p.riotId);
  const f = p.form || {};
  const hasForm = f.games > 0;
  const wrText = f.winRate != null ? `${f.winRate}%` : "—";
  const wlSub = hasForm ? `${f.wins}W-${f.losses}L` : "Chưa có data";
  const kdaText = hasForm ? `${f.avgK}/${f.avgD}/${f.avgA}` : "—";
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

      <div class="min-w-0 flex-1 space-y-1">
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="font-semibold text-[12.5px] text-base-content truncate">${esc(name)}</span>
          ${tag ? `<span class="font-mono text-[10.5px] text-base-content/45 flex-none">${esc(tag)}</span>` : ""}
          ${liveKdaHtml}
        </div>
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="text-[11px] font-medium text-base-content/65">${esc(p.championName)}</span>
          ${badgesHtml}
        </div>
        ${noteHtml}
      </div>

      <div class="scout-stats-col flex-none text-right">
        <div class="flex items-baseline justify-end gap-1.5">
          <span class="font-display font-bold text-[14px] tabular-nums ${wrClass(f.winRate)}">${wrText}</span>
          <span class="font-mono text-[10px] text-base-content/45 tabular-nums">${wlSub}</span>
        </div>
        <div class="font-mono text-[10.5px] text-base-content/60 tabular-nums">
          ${kdaText}${ratioText ? ` <span class="text-primary/80">(${ratioText})</span>` : ""}
        </div>
        ${pipsHtml ? `<div class="flex items-center justify-end gap-0.5 mt-1">${pipsHtml}</div>` : ""}
      </div>
    </div>
  `;
}

function renderTeamColumn(side, players, summary, isMyTeam) {
  const isBlue = side === "blue";
  const wrStr = summary?.avgWinRate != null ? `${summary.avgWinRate}%` : "—";
  const premadeText =
    summary?.premades?.length > 0
      ? summary.premades.map((g) => `${g.sizeLabel} ${g.group}`).join(" · ")
      : "Toàn đánh lẻ";

  return `
    <div class="bento-card scout-team-card ${isBlue ? "team-blue" : "team-red"} overflow-hidden">
      <div class="scout-team-header">
        <div class="flex items-center gap-2 min-w-0">
          <span class="scout-team-dot"></span>
          <span class="font-display font-bold text-[13px] uppercase tracking-wider">
            ${isBlue ? "Phe Xanh · Blue" : "Phe Đỏ · Red"}
          </span>
          ${isMyTeam ? `<span class="badge badge-primary badge-xs font-display uppercase">Team bạn</span>` : ""}
        </div>
        <div class="flex items-center gap-2.5 text-[11px] font-mono flex-none">
          <span class="text-base-content/60">WR TB: <b class="${wrClass(summary?.avgWinRate)}">${wrStr}</b></span>
          <span class="text-base-content/50 hidden sm:inline">· ${esc(premadeText)}</span>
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

export function initScout(state, api) {
  const scanLiveBtn = document.getElementById("scout-scan-live-btn");
  const scanRecentBtn = document.getElementById("scout-scan-recent-btn");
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

  const run = async (preferRecent) => {
    if (scanLiveBtn) scanLiveBtn.disabled = true;
    if (scanRecentBtn) scanRecentBtn.disabled = true;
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
      if (scanLiveBtn) scanLiveBtn.disabled = false;
      if (scanRecentBtn) scanRecentBtn.disabled = false;
    }
  };

  if (scanLiveBtn) scanLiveBtn.addEventListener("click", () => run(false));
  if (scanRecentBtn) scanRecentBtn.addEventListener("click", () => run(true));

  window.appRunScout = run;
}

export function renderScout(state) {
  const s = state.scout;
  const badgeEl = document.getElementById("scout-source-badge");
  const titleEl = document.getElementById("scout-headline");
  const subEl = document.getElementById("scout-subline");
  const calloutsEl = document.getElementById("scout-callouts");
  const boardEl = document.getElementById("scout-board");
  const emptyEl = document.getElementById("scout-empty");

  if (!boardEl || !emptyEl) return;

  if (s?.scanning) {
    if (badgeEl) {
      badgeEl.textContent = "ĐANG QUÉT…";
      badgeEl.className = "badge badge-warning badge-sm font-display uppercase tracking-wider";
    }
  } else if (s?.active) {
    if (badgeEl) {
      const isLive = s.source === "live";
      badgeEl.textContent = isLive ? `LIVE · ${s.modeLabel}` : `TRẬN GẦN NHẤT · ${s.modeLabel}`;
      badgeEl.className = isLive
        ? "badge badge-success badge-sm font-display uppercase tracking-wider"
        : "badge badge-info badge-sm font-display uppercase tracking-wider";
    }
  } else {
    if (badgeEl) {
      badgeEl.textContent = "CHỜ VÀO TRẬN";
      badgeEl.className = "badge badge-ghost badge-sm font-display uppercase tracking-wider";
    }
  }

  if (!s || !s.active) {
    if (titleEl) titleEl.textContent = "Soi Trận 5v5 Tự Động (Loading & In-Game)";
    if (subEl) {
      subEl.textContent =
        'App sẽ tự động quét cả 10 người ngay khi bạn bước vào màn hình tải trận — phát hiện Người cũ, Chuỗi thắng/Tilt và Nhóm Premade/Duo. Hoặc bấm "Soi trận vừa đánh" để thử ngay!';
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
    const sideLabel =
      s.mySide === "blue" ? "Bạn ở Phe Xanh (Dưới-Trái)" : s.mySide === "red" ? "Bạn ở Phe Đỏ (Trên-Phải)" : "Phân tích đội hình 5v5";
    titleEl.textContent = sideLabel;
  }
  if (subEl) {
    const timeStr = s.scannedAt
      ? new Date(s.scannedAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
      : "";
    subEl.textContent = `Quét 10 trận gần nhất của từng người chơi · Cập nhật lúc ${timeStr}`;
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
    renderTeamColumn("blue", s.blue || [], s.blueSummary, s.mySide === "blue") +
    renderTeamColumn("red", s.red || [], s.redSummary, s.mySide === "red");
}
