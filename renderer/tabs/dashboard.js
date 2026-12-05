// Dashboard: scientific 4-KPI strip + smart 4-column online table + structured live feed.

const STATE_LABEL = { chat: "Online", away: "AFK", dnd: "In-game" };
const STATE_CLASS = { chat: "online", away: "away", dnd: "ingame" };
const STATE_PRIORITY = { dnd: 3, chat: 2, away: 1 };
const HERO_STYLE_IDS = new Set(["spotlight", "broadcast", "dossier", "minimal"]);

let durationTickerStarted = false;
let dashFilter = "all"; // "all" | "ingame" | "watched"
let selfRange = "today"; // "today" | "recent"
let heroStyle = (() => {
  try {
    const saved = localStorage.getItem("lol-tracker-hero-style");
    return HERO_STYLE_IDS.has(saved) ? saved : "spotlight";
  } catch {
    return "spotlight";
  }
})();

export function initDashboard(state, api) {
  if (durationTickerStarted) return;
  durationTickerStarted = true;
  const appApi = api || window.appApi;

  const applyHeroStyle = (nextStyle, persist = true) => {
    const valid = HERO_STYLE_IDS.has(nextStyle) ? nextStyle : "spotlight";
    heroStyle = valid;
    const card = document.getElementById("self-today-card");
    if (card) card.dataset.heroStyle = valid;
    document.querySelectorAll("[data-hero-style-pick]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.heroStylePick === valid);
    });
    try {
      localStorage.setItem("lol-tracker-hero-style", valid);
    } catch {}
    if (persist && state.config) {
      state.config.heroStyle = valid;
      appApi?.updateConfig?.({ heroStyle: valid }).catch(() => {});
    }
    renderSelfTodayStats(state);
  };
  window.appApplyHeroStyle = applyHeroStyle;
  applyHeroStyle(heroStyle, false);

  // Collapsible 1-click Hero style switcher bar
  const styleBtn = document.getElementById("btn-hero-style");
  const styleBar = document.getElementById("hero-style-bar");
  const styleClose = document.getElementById("btn-hero-style-close");
  if (styleBtn && styleBar) {
    styleBtn.addEventListener("click", () => {
      const opening = styleBar.hidden;
      styleBar.hidden = !opening;
      styleBtn.classList.toggle("is-open", opening);
    });
  }
  if (styleClose && styleBar) {
    styleClose.addEventListener("click", () => {
      styleBar.hidden = true;
      styleBtn?.classList.remove("is-open");
    });
  }
  document.querySelectorAll("[data-hero-style-pick]").forEach((btn) => {
    btn.addEventListener("click", () => {
      applyHeroStyle(btn.dataset.heroStylePick, true);
    });
  });

  // Tick in-game duration badges every 30s without full re-render.
  setInterval(() => {
    document.querySelectorAll("[data-ingame-since]").forEach((el) => {
      const since = Number(el.dataset.ingameSince);
      if (!since) return;
      el.textContent = formatDuration(Date.now() - since);
    });
    updateKPI(state);
  }, 30_000);

  const filterGroup = document.getElementById("dash-filter-group");
  if (filterGroup) {
    filterGroup.querySelectorAll("[data-dash-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        dashFilter = btn.dataset.dashFilter || "all";
        filterGroup.querySelectorAll("[data-dash-filter]").forEach((b) =>
          b.classList.toggle("active", b === btn),
        );
        renderDashboard(state);
      });
    });
  }

  const selfRangeGroup = document.getElementById("self-range-group");
  if (selfRangeGroup) {
    selfRangeGroup.querySelectorAll("[data-self-range]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selfRange = btn.dataset.selfRange || "today";
        selfRangeGroup.querySelectorAll("[data-self-range]").forEach((b) =>
          b.classList.toggle("active", b === btn),
        );
        renderSelfTodayStats(state);
      });
    });
  }

  const refreshSelfBtn = document.getElementById("btn-refresh-self-stats");
  if (refreshSelfBtn) {
    refreshSelfBtn.addEventListener("click", async () => {
      refreshSelfBtn.disabled = true;
      try {
        const fresh = await (api || window.appApi).getSelfTodayStats({ force: true });
        state.selfTodayStats = fresh;
        renderSelfTodayStats(state);
      } finally {
        refreshSelfBtn.disabled = false;
      }
    });
  }

  const cycleChampBtn = document.getElementById("btn-cycle-region-champ");
  if (cycleChampBtn) {
    cycleChampBtn.addEventListener("click", () => {
      if (window.appCycleRegionChamp) {
        const next = window.appCycleRegionChamp();
        if (next) {
          cycleChampBtn.title = `Ảnh vùng: ${next.name} (bấm để đổi tướng tiếp theo)`;
        }
      }
    });
  }

  // Interactive KPI card clicks -> filter friends or open Notifications tab
  document.querySelectorAll("[data-kpi-action]").forEach((card) => {
    card.addEventListener("click", () => {
      const act = card.dataset.kpiAction;
      if (act === "open-notifications") {
        const tab = document.querySelector('.nav-item[data-tab="notifications"]');
        if (tab) tab.click();
        return;
      }
      const filterMap = {
        "filter-all": "all",
        "filter-ingame": "ingame",
        "filter-watched": "watched",
      };
      const nextFilter = filterMap[act];
      if (!nextFilter) return;
      dashFilter = nextFilter;
      const fg = document.getElementById("dash-filter-group");
      if (fg) {
        fg.querySelectorAll("[data-dash-filter]").forEach((b) =>
          b.classList.toggle("active", b.dataset.dashFilter === nextFilter),
        );
      }
      renderDashboard(state);
    });
  });
}

function formatDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 60000));
  if (total < 60) return `${total}p`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? `${h}h${m}` : `${h}h`;
}

function ingameSince(friend) {
  const fromSummary = friend?.summary?.startedAt;
  if (Number.isFinite(fromSummary) && fromSummary > 0) return fromSummary;
  const d = friend?.detail;
  const ts = d?.timeStamp ?? d?.timestamp ?? d?.gameStartTime ?? d?.startTime;
  if (!ts) return null;
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n < 1e12 ? n * 1000 : n;
}

function summarizeIngameQueues(ingameFriends) {
  if (!ingameFriends.length) return "Chưa có ai trong trận";
  const counts = new Map();
  for (const f of ingameFriends) {
    let q = (f.summary?.queue || "").trim();
    if (!q) q = "Đang đánh";
    else if (/aram/i.test(q)) q = "ARAM";
    else if (/đơn|đôi|solo|duo/i.test(q)) q = "Ranked";
    else if (/linh hoạt|flex/i.test(q)) q = "Flex";
    else if (/đấu trường chân lý|tft/i.test(q)) q = "TFT";
    else if (/đấu trường|arena/i.test(q)) q = "Arena";
    else if (/thường|normal|swift/i.test(q)) q = "Thường";
    counts.set(q, (counts.get(q) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([name, n]) => `${n} ${name}`)
    .join(" · ");
}

function updateKPI(state) {
  const onlineEl = document.getElementById("kpi-online");
  const onlineDenom = document.getElementById("kpi-online-denom");
  const onlineSub = document.getElementById("kpi-online-sub");
  const watchEl = document.getElementById("kpi-watching");
  const watchDenom = document.getElementById("kpi-watching-denom");
  const watchSub = document.getElementById("kpi-watching-sub");
  const ingameEl = document.getElementById("kpi-ingame");
  const ingamePctEl = document.getElementById("kpi-ingame-pct");
  const ingameSub = document.getElementById("kpi-ingame-sub");
  const eventsEl = document.getElementById("kpi-events");
  const lastEl = document.getElementById("kpi-last");
  if (!onlineEl) return;

  const totalOnline = state.onlineFriends.length;
  const totalFriends = state.friends.length;
  const watchedList = state.onlineFriends.filter((f) => f.watched);
  const watchedOnline = watchedList.length;
  const watchedTotal = state.friends.filter((f) => f.watched).length;
  const ingameFriends = state.onlineFriends.filter((f) => f.state === "dnd");
  const ingame = ingameFriends.length;
  const idle = Math.max(0, totalOnline - ingame);

  // Header metadata
  const headerTotal = document.getElementById("radar-total-friends");
  const liveDot = document.getElementById("radar-live-dot");
  if (headerTotal) {
    headerTotal.textContent = totalFriends > 0 ? `${totalFriends} bạn bè` : "Đang đồng bộ";
  }
  if (liveDot) {
    liveDot.classList.toggle("is-live", totalOnline > 0);
  }

  // Sync subtle active highlight on interactive filter cells (only when actively filtered)
  document.querySelectorAll(".radar-cell[data-kpi-action]").forEach((cell) => {
    const act = cell.dataset.kpiAction;
    const active =
      (act === "filter-ingame" && dashFilter === "ingame") ||
      (act === "filter-watched" && dashFilter === "watched");
    cell.classList.toggle("is-active", active);
  });

  // 1. Online
  onlineEl.textContent = String(totalOnline);
  if (onlineDenom) {
    onlineDenom.textContent = totalFriends > 0 ? `/ ${totalFriends}` : "";
  }
  if (onlineSub) {
    if (totalFriends > 0 && totalOnline > 0) {
      const pct = (totalOnline / totalFriends) * 100;
      const pctStr = pct >= 10 ? Math.round(pct) : Math.max(0.1, Number(pct.toFixed(1)));
      onlineSub.textContent = `${pctStr}% danh sách bạn bè`;
    } else if (totalFriends > 0) {
      onlineSub.textContent = "Hiện chưa có ai online";
    } else {
      onlineSub.textContent = "Đang tải danh sách bạn bè";
    }
  }

  // 2. In-game
  const ingamePct = totalOnline > 0 ? Math.round((ingame / totalOnline) * 100) : 0;
  ingameEl.textContent = String(ingame);
  if (ingamePctEl) {
    ingamePctEl.textContent = totalOnline > 0 ? `${ingamePct}%` : "";
  }
  if (ingameSub) {
    ingameSub.textContent = summarizeIngameQueues(ingameFriends);
  }

  // Proportional activity bar (middle waist)
  const segIngame = document.getElementById("radar-seg-ingame");
  const segIdle = document.getElementById("radar-seg-idle");
  const legIngame = document.getElementById("radar-leg-ingame");
  const legIdle = document.getElementById("radar-leg-idle");
  const ratioPct = document.getElementById("radar-ratio-pct");
  if (segIngame && segIdle) {
    if (totalOnline > 0) {
      const inW = (ingame / totalOnline) * 100;
      const idleW = 100 - inW;
      segIngame.hidden = ingame === 0;
      segIdle.hidden = idle === 0;
      segIngame.style.width = `${inW.toFixed(1)}%`;
      segIdle.style.width = `${idleW.toFixed(1)}%`;
    } else {
      segIngame.hidden = true;
      segIdle.hidden = true;
      segIngame.style.width = "0%";
      segIdle.style.width = "0%";
    }
  }
  if (legIngame) legIngame.textContent = `${ingame} đang đánh`;
  if (legIdle) legIdle.textContent = `${idle} ngoài trận`;
  if (ratioPct) {
    ratioPct.textContent = totalOnline > 0 ? `${ingamePct}% in-game` : "Chờ hoạt động";
  }

  // 3. Watchlist
  watchEl.textContent = String(watchedOnline);
  watchEl.classList.toggle("is-highlighted-gold", watchedOnline > 0);
  if (watchDenom) {
    watchDenom.textContent = `/ ${watchedTotal}`;
  }
  if (watchSub) {
    if (watchedTotal === 0) {
      watchSub.textContent = "Bấm ★ để thêm Watchlist";
    } else if (watchedOnline === 0) {
      watchSub.textContent = "Watchlist chưa online";
    } else {
      const first = watchedList[0];
      const name = first.displayName || first.name || "Mục tiêu";
      watchSub.textContent = watchedOnline === 1
        ? `${name} đang online`
        : `${name} +${watchedOnline - 1} đang online`;
    }
  }

  // 4. Recent events
  const events24h = state.events.filter((e) => Date.now() - e.ts < 86_400_000).length;
  eventsEl.textContent = events24h;
  if (state.events.length > 0) {
    const ts = new Date(state.events[0].ts);
    lastEl.textContent = `${pad(ts.getHours())}:${pad(ts.getMinutes())}`;
  } else {
    lastEl.textContent = "—";
  }
}

const pad = (n) => String(n).padStart(2, "0");

function renderAramSideCard(state) {
  const card = document.getElementById("aram-side-card");
  if (!card) return;
  const ms = state.currentMatchSide;
  if (!ms || (ms.side !== "blue" && ms.side !== "red")) {
    card.hidden = true;
    card.innerHTML = "";
    return;
  }

  const isBlue = ms.side === "blue";
  const sideTitle = isBlue ? "PHE XANH" : "PHE ĐỎ";
  const cornerLabel = isBlue ? "Góc Dưới-Trái (Blue / Order)" : "Góc Trên-Phải (Red / Chaos)";
  const phaseLabel = ms.phase === "in-game" ? "Đang trong trận" : "Đang chọn tướng";
  const modeLabel = ms.modeLabel || "ARAM";

  const champHtml = ms.championName
    ? `<div class="flex items-center gap-2 text-xs mt-1">
        ${ms.championIcon ? `<img src="${escapeHtml(ms.championIcon)}" alt="" class="champ-portrait sm" onerror="this.remove()">` : ""}
        <span class="text-base-content/55">Tướng:</span>
        <span class="font-display font-bold text-base-content tracking-wide">${escapeHtml(ms.championName)}</span>
      </div>`
    : "";

  const benchHtml =
    Array.isArray(ms.benchTop) && ms.benchTop.length > 0
      ? `<div class="flex flex-wrap items-center gap-1.5">
          <span class="font-display text-[10.5px] uppercase tracking-wider text-base-content/55 mr-1">Bench:</span>
          ${ms.benchTop
            .map(
              (c) => `<span class="bench-chip">
                ${c.icon ? `<img src="${escapeHtml(c.icon)}" alt="" class="champ-portrait sm" style="width:18px;height:18px" onerror="this.remove()">` : ""}
                <span class="font-semibold">${escapeHtml(c.name)}</span>
              </span>`,
            )
            .join("")}
        </div>`
      : "";

  card.className = `team-side-banner ${ms.side}`;
  card.hidden = false;
  card.innerHTML = `
    <div class="flex items-center gap-3.5 min-w-0">
      <div class="team-side-emblem">${isBlue ? "BLU" : "RED"}</div>
      <div class="space-y-0.5 min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-display text-lg font-bold tracking-wider uppercase">${sideTitle}</span>
          <span class="badge badge-sm ${isBlue ? "badge-info" : "badge-error"} badge-soft font-display uppercase">${escapeHtml(modeLabel)}</span>
          <span class="badge badge-sm badge-ghost font-mono text-[10px] uppercase">${phaseLabel}</span>
        </div>
        <div class="text-xs text-base-content/65">${cornerLabel}</div>
        ${champHtml}
      </div>
    </div>
    ${benchHtml}
  `;
}

function fmtDmg(n) {
  if (!n) return "0";
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

function splashToLoadingUrl(splashUrl) {
  if (typeof splashUrl !== "string" || !splashUrl) return null;
  return splashUrl.includes("/champion/splash/")
    ? splashUrl.replace("/champion/splash/", "/champion/loading/")
    : splashUrl;
}

function syncSelfHeroLive(state) {
  const card = document.getElementById("self-today-card");
  const profileBar = document.getElementById("self-profile-bar");
  const ribbon = document.getElementById("self-live-ribbon");

  const live =
    state.selfLiveGame ||
    (state.currentMatchSide?.phase === "in-game" ? state.currentMatchSide : null);
  const champSelect =
    !live
      ? state.selfChampSelect ||
        (state.currentMatchSide?.phase === "champ-select" ? state.currentMatchSide : null)
      : null;

  const sp = state.selfProfile || {};
  const [fallbackName, fallbackTag] = String(state.selfAccount || "").split("#");
  const gameName = sp.gameName || fallbackName || "Chưa kết nối";
  const tagLine = sp.tagLine || fallbackTag || "";
  const avatarUrl = sp.avatarUrl || null;
  let statusText = sp.statusText || (state.ready ? "Đang Online" : "Chưa kết nối");
  let statusTone = sp.statusTone || (state.ready ? "online" : "offline");

  if (card) {
    card.dataset.heroStyle = heroStyle;
    if (live && (live.championSplash || live.championName)) {
      card.classList.add("is-in-game");
      card.classList.remove("is-champ-select");
      if (live.championSplash) {
        const loadingUrl = splashToLoadingUrl(live.championSplash);
        card.style.setProperty("--hero-splash", `url("${live.championSplash}")`);
        card.style.setProperty("--hero-loading", `url("${loadingUrl}")`);
      } else {
        card.style.removeProperty("--hero-splash");
        card.style.removeProperty("--hero-loading");
      }
      const bits = ["Đang trong trận"];
      if (live.championName) bits.push(live.championName);
      if (live.modeLabel) bits.push(live.modeLabel);
      statusText = bits.join(" · ");
      statusTone = "ingame";
    } else if (champSelect && (champSelect.championSplash || champSelect.championName)) {
      card.classList.remove("is-in-game");
      card.classList.add("is-champ-select");
      if (champSelect.championSplash) {
        const loadingUrl = splashToLoadingUrl(champSelect.championSplash);
        card.style.setProperty("--hero-splash", `url("${champSelect.championSplash}")`);
        card.style.setProperty("--hero-loading", `url("${loadingUrl}")`);
      } else {
        card.style.removeProperty("--hero-splash");
        card.style.removeProperty("--hero-loading");
      }
      const bits = [champSelect.locked === false ? "Đang chọn" : "Chọn tướng"];
      if (champSelect.championName) bits.push(champSelect.championName);
      if (champSelect.modeLabel && champSelect.modeLabel !== "Chọn tướng") bits.push(champSelect.modeLabel);
      statusText = bits.join(" · ");
      statusTone = "champselect";
    } else {
      card.classList.remove("is-in-game", "is-champ-select");
      card.style.removeProperty("--hero-splash");
      card.style.removeProperty("--hero-loading");
    }
  }

  // Hide region splash quick-cycle button while live match / champ-select artwork is active
  const cycleBtn = document.getElementById("btn-cycle-region-champ");
  if (cycleBtn) {
    cycleBtn.hidden = !!(live || champSelect);
    if (!cycleBtn.hidden && window.appGetRegionChamp) {
      const cur = window.appGetRegionChamp(state.config?.theme);
      cycleBtn.title = cur
        ? `Ảnh nền vùng: ${cur.name} · Bấm để đổi tướng khác trong vùng`
        : "Đổi nhanh ảnh tướng đại diện của vùng này";
    }
  }

  if (ribbon) {
    ribbon.hidden = true;
    ribbon.innerHTML = "";
  }

  const identity = {
    gameName,
    tagLine,
    avatarUrl,
    initials: (gameName || "?").slice(0, 2).toUpperCase(),
    statusText,
    statusTone,
    statusMessage: sp.statusMessage || "",
  };

  if (profileBar) {
    // Only Spotlight uses the standalone top profile bar; Broadcast/Dossier/Minimal integrate identity inside their own layout.
    profileBar.hidden = heroStyle !== "spotlight";
    if (!profileBar.hidden) {
      const avatarInner = identity.avatarUrl
        ? `<img src="${escapeHtml(identity.avatarUrl)}" alt="" class="self-profile-avatar-img" onerror="this.remove()">`
        : `<span>${escapeHtml(identity.initials)}</span>`;
      const customMsg = identity.statusMessage
        ? `<span class="self-profile-msg" title="${escapeHtml(identity.statusMessage)}">“${escapeHtml(identity.statusMessage)}”</span>`
        : "";
      profileBar.innerHTML = `
        <div class="self-profile-left">
          <div class="self-profile-avatar-wrap tone-${escapeHtml(identity.statusTone)}">
            <div class="self-profile-avatar">${avatarInner}</div>
            <span class="self-profile-status-dot tone-${escapeHtml(identity.statusTone)}"></span>
          </div>
          <div class="min-w-0">
            <div class="flex items-baseline gap-1.5 min-w-0">
              <span class="self-profile-name truncate">${escapeHtml(identity.gameName)}</span>
              ${identity.tagLine ? `<span class="self-profile-tag">#${escapeHtml(identity.tagLine)}</span>` : ""}
            </div>
            <div class="flex flex-wrap items-center gap-2 mt-1">
              <span class="self-status-pill tone-${escapeHtml(identity.statusTone)}">
                <span class="self-status-pill-dot"></span>
                <span>${escapeHtml(identity.statusText)}</span>
              </span>
              ${customMsg}
            </div>
          </div>
        </div>
      `;
    }
  }

  return identity;
}

function buildAvatarHtml(id, sizeCls = "") {
  const inner = id.avatarUrl
    ? `<img src="${escapeHtml(id.avatarUrl)}" alt="" class="self-profile-avatar-img" onerror="this.remove()">`
    : `<span>${escapeHtml(id.initials)}</span>`;
  return `
    <div class="self-profile-avatar-wrap ${sizeCls} tone-${escapeHtml(id.statusTone)}">
      <div class="self-profile-avatar">${inner}</div>
      <span class="self-profile-status-dot tone-${escapeHtml(id.statusTone)}"></span>
    </div>
  `;
}

function buildWrRingSvg(wrPct, ringStroke, wrColor, size = 80, r = 34, strokeW = 6) {
  const vb = size;
  const cx = vb / 2;
  const circ = 2 * Math.PI * r;
  const dashOff = circ * (1 - Math.max(0, Math.min(100, wrPct)) / 100);
  return `
    <div class="v2-wr-ring" style="width:${size}px;height:${size}px" title="Tỉ lệ thắng ${wrPct}%">
      <svg viewBox="0 0 ${vb} ${vb}" width="${size}" height="${size}" class="-rotate-90">
        <circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="color-mix(in oklch, var(--color-base-content) 12%, transparent)" stroke-width="${strokeW}" />
        <circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="${ringStroke}" stroke-width="${strokeW}" stroke-linecap="butt"
          stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${dashOff.toFixed(1)}" />
      </svg>
      <div class="v2-wr-ring-center">
        <div class="font-display font-bold leading-none ${wrColor}" style="font-size:${size <= 64 ? "15px" : "18px"}">${wrPct}%</div>
        <div class="text-[8.5px] uppercase tracking-widest text-base-content/50 mt-0.5">WINRATE</div>
      </div>
    </div>
  `;
}

function renderSelfTodayStats(state) {
  const id = syncSelfHeroLive(state);
  const body = document.getElementById("self-stats-body");
  const streakEl = document.getElementById("self-streak-badge");
  if (!body) return;

  const pack = state.selfTodayStats;
  const bucket = pack && pack.ready ? (selfRange === "recent" ? pack.recent : pack.today) : null;

  if (streakEl) {
    if (bucket?.streak) {
      const isWin = bucket.streak.type === "win";
      streakEl.hidden = false;
      streakEl.className = `badge badge-xs font-display uppercase ${isWin ? "badge-success badge-soft" : "badge-error badge-soft"}`;
      streakEl.textContent = isWin ? `🔥 ${bucket.streak.count}W` : `💀 ${bucket.streak.count}L`;
      streakEl.title = isWin ? `Chuỗi ${bucket.streak.count} trận thắng liên tiếp` : `Chuỗi ${bucket.streak.count} trận thua liên tiếp`;
    } else {
      streakEl.hidden = true;
      streakEl.title = "";
    }
  }

  const hasGames = !!(bucket && bucket.games > 0);
  const emptyHint = !pack || !pack.ready
    ? (state.ready ? "Đang tải thống kê cá nhân từ Riot…" : "Đăng nhập Riot để xem phong độ hôm nay của bạn.")
    : (selfRange === "today" && pack.recent?.games > 0
        ? `Hôm nay bạn chưa đánh trận nào. Chuyển sang <b>10 trận gần nhất</b> (${pack.recent.wins}W–${pack.recent.losses}L).`
        : "Chưa có dữ liệu trận đấu gần đây.");

  const stats = hasGames
    ? (() => {
        const wrPct = Math.round(bucket.winRate * 100);
        const wrColor = wrPct >= 55 ? "text-success" : wrPct >= 45 ? "text-primary" : "text-error";
        const ringStroke = wrPct >= 55 ? "var(--hex-emerald)" : wrPct >= 45 ? "var(--color-primary)" : "var(--hex-crimson)";
        const kdaText = `${bucket.avgKills.toFixed(1)} / ${bucket.avgDeaths.toFixed(1)} / ${bucket.avgAssists.toFixed(1)}`;
        const kdaRatio = bucket.kdaRatio.toFixed(2);
        const hist = (bucket.history || []).slice(0, 10);
        const pipsHtml = hist
          .map((m) => {
            const tip = `${m.champion} ${m.k}/${m.d}/${m.a}${m.queueLabel ? " · " + m.queueLabel : ""}`;
            return `<span class="wl-pip ${m.win ? "win" : "loss"}" title="${escapeHtml(tip)}">${m.win ? "W" : "L"}</span>`;
          })
          .join("");
        const segsHtml = hist
          .map((m) => {
            const tip = `${m.champion} ${m.k}/${m.d}/${m.a}${m.queueLabel ? " · " + m.queueLabel : ""}`;
            return `<span class="hero-wl-seg ${m.win ? "win" : "loss"}" title="${escapeHtml(tip)}">${m.win ? "W" : "L"}</span>`;
          })
          .join("");
        return {
          games: bucket.games,
          wins: bucket.wins,
          losses: bucket.losses,
          wrPct,
          wrColor,
          ringStroke,
          kdaText,
          kdaRatio,
          avgDmg: fmtDmg(bucket.avgDamage),
          top: bucket.topChamp || null,
          pipsHtml,
          segsHtml,
          rangeWord: selfRange === "today" ? "hôm nay" : "gần đây",
        };
      })()
    : null;

  // --- STYLE 2: ESPORTS BROADCAST HUD (True 1.7:1 Native Splash Stage + Frosted Bottom Telemetry Dock) ---
  if (heroStyle === "broadcast") {
    const winratePill = stats
      ? `
        <div class="hero-bc-wr">
          <span class="hero-bc-wr-num ${stats.wrColor}">${stats.wrPct}%</span>
          <div class="hero-bc-wr-meta">
            <div class="hero-bc-wr-sub">
              <span class="text-success">${stats.wins}W</span>
              <span class="opacity-35">–</span>
              <span class="text-error">${stats.losses}L</span>
            </div>
            <span class="hero-bc-wr-games">${stats.games} trận ${stats.rangeWord}</span>
          </div>
        </div>`
      : `<div class="hero-bc-wr"><span class="hero-bc-wr-num opacity-35">—</span><div class="hero-bc-wr-meta"><span class="hero-bc-wr-games">Chưa có trận</span></div></div>`;

    const dockHtml = stats
      ? `
        <div class="hero-bc-dock">
          <div class="hero-bc-metrics">
            <div class="hero-bc-cell">
              <span class="hero-lbl">KDA trung bình</span>
              <div class="flex items-baseline gap-2">
                <span class="hero-bc-val">${stats.kdaRatio}</span>
                <span class="hero-bc-sub font-mono">${stats.kdaText}</span>
              </div>
            </div>
            <div class="hero-bc-cell">
              <span class="hero-lbl">Sát thương TB</span>
              <div class="flex items-baseline gap-2">
                <span class="hero-bc-val text-warning">${stats.avgDmg}</span>
                <span class="hero-bc-sub">/ trận</span>
              </div>
            </div>
            <div class="hero-bc-cell hero-bc-champ-cell">
              <span class="hero-lbl">Tướng tủ</span>
              ${stats.top
                ? `<div class="hero-bc-champ">
                    ${stats.top.icon ? `<img src="${escapeHtml(stats.top.icon)}" alt="" class="champ-portrait sm" onerror="this.remove()">` : ""}
                    <div class="min-w-0">
                      <div class="hero-bc-champ-name">${escapeHtml(stats.top.name)}</div>
                      <div class="hero-bc-sub">${stats.top.games} trận · ${stats.top.wins}W</div>
                    </div>
                  </div>`
                : `<span class="hero-bc-sub">—</span>`}
            </div>
          </div>
          <div class="hero-bc-strip">
            <span class="hero-lbl flex-none">Chuỗi trận</span>
            <div class="hero-wl-track">${stats.segsHtml}</div>
          </div>
        </div>`
      : `<div class="hero-bc-dock"><div class="hero-empty-inline">${emptyHint}</div></div>`;

    body.innerHTML = `
      <div class="hero-bc-wrap">
        <div class="hero-bc-art" aria-hidden="true"></div>
        <div class="hero-bc-stage">
          <div class="hero-bc-left">
            <div class="hero-bc-id">
              ${buildAvatarHtml(id)}
              <div class="min-w-0">
                <div class="flex items-baseline gap-1.5 min-w-0">
                  <span class="self-profile-name truncate">${escapeHtml(id.gameName)}</span>
                  ${id.tagLine ? `<span class="self-profile-tag">#${escapeHtml(id.tagLine)}</span>` : ""}
                </div>
                <div class="flex flex-wrap items-center gap-2 mt-1">
                  <span class="self-status-pill tone-${escapeHtml(id.statusTone)}">
                    <span class="self-status-pill-dot"></span>
                    <span>${escapeHtml(id.statusText)}</span>
                  </span>
                </div>
              </div>
            </div>
            ${winratePill}
          </div>
        </div>
        ${dockHtml}
      </div>
    `;
    return;
  }

  // --- STYLE 3: TACTICAL DOSSIER (2-Column Split: Champion Poster + Clean Stat Matrix) ---
  if (heroStyle === "dossier") {
    const rightHtml = stats
      ? `
        <div class="hero-dos-top">
          <div class="flex items-center gap-3.5 min-w-0">
            ${buildWrRingSvg(stats.wrPct, stats.ringStroke, stats.wrColor, 62, 26, 5)}
            <div class="min-w-0">
              <span class="hero-lbl">Thành tích (${stats.games} trận)</span>
              <div class="hero-dos-record">
                <span class="text-success">${stats.wins}W</span>
                <span class="opacity-30">–</span>
                <span class="text-error">${stats.losses}L</span>
              </div>
            </div>
          </div>
          ${stats.top
            ? `<div class="hero-dos-champ">
                ${stats.top.icon ? `<img src="${escapeHtml(stats.top.icon)}" alt="" class="champ-portrait sm" onerror="this.remove()">` : ""}
                <div class="min-w-0 text-right">
                  <div class="hero-lbl">Tướng tủ</div>
                  <div class="hero-dos-champ-name">${escapeHtml(stats.top.name)}</div>
                  <div class="hero-bc-sub">${stats.top.games} trận · ${stats.top.wins}W</div>
                </div>
              </div>`
            : ""}
        </div>

        <div class="hero-dos-mid">
          <div class="hero-dos-cell">
            <span class="hero-lbl">KDA trung bình</span>
            <div class="hero-dos-val">${stats.kdaText}</div>
            <span class="hero-dos-ratio text-primary">${stats.kdaRatio} KDA</span>
          </div>
          <div class="hero-dos-cell">
            <span class="hero-lbl">Sát thương TB</span>
            <div class="hero-dos-val text-warning">${stats.avgDmg}</div>
            <span class="hero-bc-sub">Trung bình / trận</span>
          </div>
        </div>

        <div class="hero-dos-foot">
          <span class="hero-lbl">Chuỗi trận mới nhất</span>
          <div class="flex items-center gap-1 flex-wrap">${stats.pipsHtml}</div>
        </div>`
      : `<div class="hero-empty-inline flex-1">${emptyHint}</div>`;

    body.innerHTML = `
      <div class="hero-dos-wrap">
        <div class="hero-dos-poster">
          <div class="hero-dos-poster-id">
            <div class="flex items-center gap-2.5 min-w-0">
              ${buildAvatarHtml(id, "is-sm")}
              <div class="min-w-0">
                <div class="hero-dos-name truncate">${escapeHtml(id.gameName)}</div>
                ${id.tagLine ? `<div class="self-profile-tag">#${escapeHtml(id.tagLine)}</div>` : ""}
              </div>
            </div>
            <span class="self-status-pill is-compact tone-${escapeHtml(id.statusTone)}">
              <span class="self-status-pill-dot"></span>
              <span class="truncate">${escapeHtml(id.statusText)}</span>
            </span>
          </div>
        </div>
        <div class="hero-dos-matrix">${rightHtml}</div>
      </div>
    `;
    return;
  }

  // --- STYLE 4: PRO MINIMALIST (Linear / Swiss Analytics matching Radar Panel) ---
  if (heroStyle === "minimal") {
    const winW = stats ? stats.wrPct : 0;
    const lossW = stats ? 100 - winW : 0;

    const topRight = stats
      ? `
        <div class="hero-min-wr">
          <div class="hero-min-wr-row">
            <span class="hero-min-wr-pct ${stats.wrColor}">${stats.wrPct}%</span>
            <span class="hero-min-wr-rec"><span class="text-success">${stats.wins}W</span> – <span class="text-error">${stats.losses}L</span></span>
          </div>
          <div class="hero-min-wr-bar">
            <span class="seg-win" style="width:${winW}%"></span>
            <span class="seg-loss" style="width:${lossW}%"></span>
          </div>
        </div>`
      : `<span class="hero-bc-sub">Chưa có trận</span>`;

    const midHtml = stats
      ? `
        <div class="hero-min-grid">
          <div class="hero-min-cell">
            <div class="radar-cell-label"><span class="radar-dot dot-primary"></span><span>KDA trung bình</span></div>
            <div class="hero-min-big">${stats.kdaRatio}</div>
            <div class="hero-bc-sub font-mono">${stats.kdaText}</div>
          </div>
          <div class="hero-min-cell">
            <div class="radar-cell-label"><span class="radar-dot dot-gold"></span><span>Sát thương TB</span></div>
            <div class="hero-min-big">${stats.avgDmg}</div>
            <div class="hero-bc-sub">${stats.games} trận ${stats.rangeWord}</div>
          </div>
          <div class="hero-min-cell">
            <div class="radar-cell-label"><span class="radar-dot dot-emerald"></span><span>Tướng tủ</span></div>
            ${stats.top
              ? `<div class="hero-min-champ">
                  ${stats.top.icon ? `<img src="${escapeHtml(stats.top.icon)}" alt="" class="champ-portrait sm" onerror="this.remove()">` : ""}
                  <div class="min-w-0">
                    <div class="hero-min-champ-name">${escapeHtml(stats.top.name)}</div>
                    <div class="hero-bc-sub">${stats.top.games} trận · ${stats.top.wins}W</div>
                  </div>
                </div>`
              : `<div class="hero-min-big opacity-35">—</div>`}
          </div>
        </div>
        <div class="hero-min-foot">
          <span class="hero-lbl flex-none">Chuỗi trận</span>
          <div class="hero-wl-track">${stats.segsHtml}</div>
        </div>`
      : `<div class="hero-empty-inline flex-1">${emptyHint}</div>`;

    body.innerHTML = `
      <div class="hero-min-wrap">
        <div class="hero-min-top">
          <div class="flex items-center gap-3 min-w-0">
            ${buildAvatarHtml(id, "is-sm")}
            <div class="min-w-0">
              <div class="flex items-baseline gap-1.5 min-w-0">
                <span class="hero-dos-name truncate">${escapeHtml(id.gameName)}</span>
                ${id.tagLine ? `<span class="self-profile-tag">#${escapeHtml(id.tagLine)}</span>` : ""}
              </div>
              <div class="hero-min-status tone-${escapeHtml(id.statusTone)}">
                <span class="self-status-pill-dot"></span>
                <span>${escapeHtml(id.statusText)}</span>
              </div>
            </div>
          </div>
          ${topRight}
        </div>
        ${midHtml}
      </div>
    `;
    return;
  }

  // --- STYLE 1 (DEFAULT): SPOTLIGHT (Classic Cinematic Splash) ---
  if (!stats) {
    body.innerHTML = `<span class="text-xs muted">${emptyHint}</span>`;
    return;
  }

  const ringHtml = buildWrRingSvg(stats.wrPct, stats.ringStroke, stats.wrColor, 80, 34, 6);
  body.innerHTML = `
    <div class="flex flex-wrap items-center gap-6">
      ${ringHtml}
      <div class="self-metric">
        <span class="self-metric-label">Thành tích (${stats.games} trận)</span>
        <span class="self-metric-val">
          <span class="text-success">${stats.wins}W</span>
          <span class="text-base-content/40">–</span>
          <span class="text-error">${stats.losses}L</span>
          <span class="${stats.wrColor} text-sm ml-1.5 v1-only-inline">${stats.wrPct}%</span>
        </span>
      </div>

      <div class="self-metric">
        <span class="self-metric-label">KDA trung bình</span>
        <span class="self-metric-val text-sm font-mono">${stats.kdaText} <span class="text-primary text-xs">(${stats.kdaRatio})</span></span>
      </div>

      <div class="self-metric">
        <span class="self-metric-label">Sát thương TB</span>
        <span class="self-metric-val text-sm font-mono text-warning">${stats.avgDmg}</span>
      </div>

      ${stats.top ? `
      <div class="flex items-center gap-2.5">
        ${stats.top.icon ? `<img src="${escapeHtml(stats.top.icon)}" alt="" class="champ-portrait" onerror="this.remove()">` : ""}
        <div class="self-metric">
          <span class="self-metric-label">Tướng tủ ${stats.rangeWord}</span>
          <span class="text-xs font-semibold">${escapeHtml(stats.top.name)} <span class="muted font-normal">(${stats.top.games} trận · ${stats.top.wins}W)</span></span>
        </div>
      </div>` : ""}
    </div>

    <div class="flex flex-col items-end gap-1">
      <span class="self-metric-label">Chuỗi trận mới nhất</span>
      <div class="flex items-center gap-1">${stats.pipsHtml}</div>
    </div>
  `;
}

export function renderDashboard(state) {
  updateKPI(state);
  renderAramSideCard(state);
  renderSelfTodayStats(state);

  const summary = document.getElementById("online-summary");
  const tbody = document.getElementById("online-list");
  const log = document.getElementById("event-log");

  let friends = [...state.onlineFriends];
  if (dashFilter === "ingame") friends = friends.filter((f) => f.state === "dnd");
  else if (dashFilter === "watched") friends = friends.filter((f) => f.watched);

  // Scientific sort: Watched first → In-game → Online → AFK → longest game → alpha
  friends.sort((a, b) => {
    if (a.watched !== b.watched) return b.watched - a.watched;
    const pa = STATE_PRIORITY[a.state] || 0;
    const pb = STATE_PRIORITY[b.state] || 0;
    if (pa !== pb) return pb - pa;
    const ta = a.state === "dnd" ? (ingameSince(a) || Infinity) : Infinity;
    const tb = b.state === "dnd" ? (ingameSince(b) || Infinity) : Infinity;
    if (ta !== tb) return ta - tb;
    return (a.label || "").localeCompare(b.label || "");
  });

  summary.textContent = String(friends.length);

  tbody.innerHTML = "";
  for (const f of friends) {
    const tr = document.createElement("tr");
    if (f.watched) tr.classList.add("watched");

    // 1. Player cell: inline star toggle + avatar chip + 2-line Name / #Tag
    const nameTd = document.createElement("td");
    const initials = (f.label || "?").slice(0, 2).toUpperCase();
    const [gName, gTag] = String(f.label || "").split("#");

    const playerWrap = document.createElement("div");
    playerWrap.className = "flex items-center gap-2 min-w-0";

    const starBtn = document.createElement("button");
    starBtn.type = "button";
    starBtn.className = `watch-star-btn ${f.watched ? "active" : ""}`;
    starBtn.title = f.watched ? "Bỏ theo dõi khỏi watchlist" : "Thêm vào watchlist Telegram";
    starBtn.textContent = f.watched ? "★" : "☆";
    starBtn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const base = state.friends.find((x) => x.puuid === f.puuid);
      const nextWatched = !f.watched;
      if (base) base.watched = nextWatched;
      f.watched = nextWatched;
      renderDashboard(state); // optimistic instant UI update
      const entries = state.friends.filter((x) => x.watched).map((x) => x.label);
      if (nextWatched && !entries.includes(f.label)) entries.push(f.label);
      if (window.appApi?.updateWatchlist) {
        await window.appApi.updateWatchlist(entries);
        if (window.appRefresh) await window.appRefresh();
      }
    });

    const avatar = document.createElement("span");
    avatar.className = `avatar-chip ${f.watched ? "watched" : ""}`;
    if (f.avatarUrl) {
      const img = document.createElement("img");
      img.src = f.avatarUrl;
      img.alt = initials;
      img.className = "avatar-chip-img";
      img.loading = "lazy";
      img.onerror = () => {
        img.remove();
        avatar.textContent = initials;
      };
      avatar.appendChild(img);
    } else {
      avatar.textContent = initials;
    }

    const textCol = document.createElement("div");
    textCol.className = "min-w-0 leading-tight";
    textCol.innerHTML = `
      <div class="font-medium truncate">${escapeHtml(gName)}</div>
      ${gTag ? `<div class="text-[10.5px] text-base-content/45 truncate">#${escapeHtml(gTag)}</div>` : ""}
    `;

    playerWrap.appendChild(starBtn);
    playerWrap.appendChild(avatar);
    playerWrap.appendChild(textCol);
    nameTd.appendChild(playerWrap);
    tr.appendChild(nameTd);

    // 2. Activity cell: Champion Portrait + Champion Name + Queue stacked cleanly
    const actTd = document.createElement("td");
    const champ = f.summary?.champion;
    const champIcon = f.summary?.championIcon;
    const queue = f.summary?.queue;
    if (champ) {
      actTd.innerHTML = `
        <div class="flex items-center gap-2 min-w-0">
          ${champIcon ? `<img src="${escapeHtml(champIcon)}" alt="" class="champ-portrait" loading="lazy" onerror="this.remove()">` : ""}
          <div class="min-w-0 leading-tight">
            <div class="font-semibold text-base-content truncate">${escapeHtml(champ)}</div>
            <div class="text-[10.5px] text-base-content/55 truncate">${escapeHtml(queue || "Đang trong trận")}</div>
          </div>
        </div>
      `;
    } else if (queue) {
      actTd.innerHTML = `<div class="text-xs text-base-content/75 truncate">${escapeHtml(queue)}</div>`;
    } else {
      actTd.innerHTML = `<div class="text-xs text-base-content/40">${f.state === "away" ? "Treo máy" : "Trong sảnh"}</div>`;
    }
    tr.appendChild(actTd);

    // 3. Status pill
    const stateTd = document.createElement("td");
    const stClass = STATE_CLASS[f.state] || "offline";
    const stLabel = STATE_LABEL[f.state] || f.state;
    stateTd.innerHTML = `<span class="state-pill ${stClass}"><span class="status-dot ${stClass}"></span>${escapeHtml(stLabel)}</span>`;
    tr.appendChild(stateTd);

    // 4. Time in-game (clickable to open 5v5 Live Scout for this friend!)
    const timeTd = document.createElement("td");
    timeTd.className = "text-right tabular-nums";
    const since = f.state === "dnd" ? ingameSince(f) : null;
    if (f.state === "dnd") {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "badge badge-error badge-soft badge-xs font-semibold tabular-nums cursor-pointer hover:brightness-125 gap-1";
      btn.title = `Soi trận Live 5v5 của ${f.label}`;
      if (since) {
        btn.innerHTML = `<span>👁</span><span data-ingame-since="${since}">${formatDuration(Date.now() - since)}</span>`;
      } else {
        btn.textContent = "👁 Soi Live";
      }
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (window.appSwitchTab) window.appSwitchTab("scout");
        if (window.appScoutFriendLive) window.appScoutFriendLive(f.label);
      });
      timeTd.appendChild(btn);
    } else {
      timeTd.innerHTML = `<span class="muted">—</span>`;
    }
    tr.appendChild(timeTd);

    tbody.appendChild(tr);
  }

  if (friends.length === 0) {
    const emptyMsg =
      dashFilter === "watched"
        ? "Chưa có ai trong watchlist đang online."
        : dashFilter === "ingame"
          ? "Chưa có bạn bè nào đang trong trận."
          : "Không có bạn bè nào đang online.";
    const tr = document.createElement("tr");
    tr.innerHTML = `<td colspan="4" class="text-center py-12 muted">${emptyMsg}</td>`;
    tbody.appendChild(tr);
  }

  // Structured Combat-Ticker Activity Feed
  log.innerHTML = "";
  for (const e of state.events.slice(0, 40)) {
    const dotClass = e.dot || "online";
    const li = document.createElement("li");
    li.className = `ev-item tone-${dotClass}`;
    const time = new Date(e.ts);
    const ts = `${pad(time.getHours())}:${pad(time.getMinutes())}`;
    const titleName = e.name || e.text || "?";
    const subBits = [];
    if (e.action) subBits.push(`<span>${escapeHtml(e.action)}</span>`);
    if (e.detail) subBits.push(`<span class="text-base-content/75 font-medium">· ${escapeHtml(e.detail)}</span>`);
    if (e.watched) subBits.push(`<span class="text-warning">★</span>`);

    li.innerHTML = `
      <span class="ev-dot ${escapeHtml(dotClass)}"></span>
      <div class="ev-body">
        <div class="ev-top">
          <span class="ev-name">${escapeHtml(titleName)}${e.tag ? `<span class="text-base-content/40 font-normal text-[11px] ml-1">#${escapeHtml(e.tag)}</span>` : ""}</span>
          <span class="ts">${ts}</span>
        </div>
        ${subBits.length ? `<div class="ev-sub">${subBits.join(" ")}</div>` : ""}
      </div>
    `;
    log.appendChild(li);
  }
  if (state.events.length === 0) {
    const li = document.createElement("li");
    li.className = "text-center py-12 muted";
    li.textContent = "Chưa có hoạt động nào.";
    log.appendChild(li);
  }
}

function escapeHtml(s) {
  return String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
