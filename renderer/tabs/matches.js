// Matches tab: sleek Esports Match Cards with real LoL item icons, relative damage bar,
// inline Winrate Ring summary strip, queue filter, and structured expandable breakdown.

let selectedPuuid = null;
let matches = [];
let queueFilter = "all"; // "all" | "aram" | "ranked" | "other"
let loadingMatches = false;
let autoLoadedOnce = false;
let apiRef = null;

const FALLBACK_CDN_IMG = "https://ddragon.leagueoflegends.com/cdn/15.10.1/img";

export function initMatches(state, api) {
  apiRef = api;
  const select = document.getElementById("match-friend-pick");
  const refreshBtn = document.getElementById("match-refresh-btn");
  const queueGroup = document.getElementById("match-queue-filter");

  if (select) {
    select.addEventListener("change", async (e) => {
      selectedPuuid = e.target.value || null;
      await fetchMatches();
    });
  }

  if (refreshBtn) {
    refreshBtn.addEventListener("click", async () => {
      if (!selectedPuuid) return;
      refreshBtn.disabled = true;
      try {
        await fetchMatches();
      } finally {
        refreshBtn.disabled = false;
      }
    });
  }

  if (queueGroup) {
    queueGroup.querySelectorAll("[data-match-queue]").forEach((btn) => {
      btn.addEventListener("click", () => {
        queueFilter = btn.dataset.matchQueue || "all";
        queueGroup.querySelectorAll("[data-match-queue]").forEach((b) =>
          b.classList.toggle("active", b === btn),
        );
        renderMatchList();
      });
    });
  }
}

async function fetchMatches() {
  if (!selectedPuuid || !apiRef) {
    matches = [];
    renderMatchList();
    return;
  }
  loadingMatches = true;
  renderMatchList();
  try {
    matches = (await apiRef.getMatchHistory({ puuid: selectedPuuid, count: 10 })) || [];
  } catch {
    matches = [];
  } finally {
    loadingMatches = false;
    renderMatchList();
  }
}

export function renderMatches(state) {
  const select = document.getElementById("match-friend-pick");
  if (!select) return;

  const watched = (state.friends || []).filter((f) => f.watched);
  const watchedIds = new Set(watched.map((f) => f.puuid));
  const onlineOthers = (state.onlineFriends || []).filter(
    (f) => f.puuid && !watchedIds.has(f.puuid) && f.puuid !== state.selfPuuid,
  );

  const prev = selectedPuuid;
  select.innerHTML = "";

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "— Chọn người chơi để xem 10 trận —";
  select.appendChild(placeholder);

  if (state.selfPuuid) {
    const selfOpt = document.createElement("option");
    selfOpt.value = state.selfPuuid;
    selfOpt.textContent = `★ Bản thân · ${state.selfAccount || "Bạn"}`;
    if (state.selfPuuid === prev) selfOpt.selected = true;
    select.appendChild(selfOpt);
  }

  if (watched.length > 0) {
    const grp = document.createElement("optgroup");
    grp.label = "Watchlist";
    for (const f of watched) {
      const opt = document.createElement("option");
      opt.value = f.puuid;
      opt.textContent = f.label;
      if (f.puuid === prev) opt.selected = true;
      grp.appendChild(opt);
    }
    select.appendChild(grp);
  }

  if (onlineOthers.length > 0) {
    const grp = document.createElement("optgroup");
    grp.label = "Đang online";
    for (const f of onlineOthers) {
      const opt = document.createElement("option");
      opt.value = f.puuid;
      opt.textContent = f.label;
      if (f.puuid === prev) opt.selected = true;
      grp.appendChild(opt);
    }
    select.appendChild(grp);
  }

  // Auto-select self (or first watched friend) on first visit so the tab opens with live data immediately.
  if (!selectedPuuid && !autoLoadedOnce && apiRef) {
    const defaultPuuid = state.selfPuuid || watched[0]?.puuid || null;
    if (defaultPuuid) {
      autoLoadedOnce = true;
      selectedPuuid = defaultPuuid;
      select.value = defaultPuuid;
      fetchMatches();
      return;
    }
  }

  renderMatchList();
}

const pad = (n) => String(n).padStart(2, "0");

function absoluteDateTime(ts) {
  const tsNum = typeof ts === "string" ? parseInt(ts, 10) : ts;
  const d = new Date(tsNum);
  if (isNaN(d.getTime())) return { shortDate: "—", fullDate: "—", time: "—" };
  const shortDate = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  const fullDate = `${shortDate}/${d.getFullYear()}`;
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return { shortDate, fullDate, time };
}

function formatDuration(seconds) {
  if (!seconds) return "—";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}p${pad(s)}`;
}

function fmtNum(n) {
  if (!n && n !== 0) return "—";
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function cdnImgBase(championIcon) {
  if (typeof championIcon === "string") {
    const idx = championIcon.indexOf("/img/");
    if (idx > 0) return championIcon.slice(0, idx + 4);
  }
  return FALLBACK_CDN_IMG;
}

function classifyQueue(m) {
  const label = `${m.queueLabel || ""} ${m.gameMode || ""}`.toLowerCase();
  if (label.includes("aram")) return "aram";
  if (label.includes("xếp hạng") || label.includes("rank") || label.includes("solo") || label.includes("flex")) return "ranked";
  return "other";
}

function renderSummaryStrip(list) {
  const summaryBar = document.getElementById("match-summary-bar");
  if (!summaryBar) return;

  if (!list.length) {
    summaryBar.hidden = true;
    summaryBar.innerHTML = "";
    return;
  }

  const games = list.length;
  const wins = list.filter((m) => m.win).length;
  const losses = games - wins;
  const wr = Math.round((wins / games) * 100);
  const avgK = list.reduce((s, m) => s + (m.kills || 0), 0) / games;
  const avgD = list.reduce((s, m) => s + (m.deaths || 0), 0) / games;
  const avgA = list.reduce((s, m) => s + (m.assists || 0), 0) / games;
  const kdaRatio = avgD === 0 ? avgK + avgA : (avgK + avgA) / avgD;
  const avgDmg = Math.round(list.reduce((s, m) => s + (m.damage || 0), 0) / games);

  const r = 17;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - wr / 100);
  const ringStroke = wr >= 55 ? "var(--hex-emerald)" : wr <= 45 ? "var(--hex-crimson)" : "var(--color-primary)";
  const kdaColor = kdaRatio >= 4 ? "text-success" : kdaRatio >= 2.5 ? "text-primary" : "text-base-content/55";

  const pips = list
    .map((m) => `<span class="wl-pip ${m.win ? "win" : "loss"}" title="${escapeHtml(m.champion || "?")} · ${m.kills}/${m.deaths}/${m.assists}">${m.win ? "W" : "L"}</span>`)
    .join("");

  summaryBar.hidden = false;
  summaryBar.innerHTML = `
    <div class="match-sum-cell match-sum-wr">
      <div class="match-wr-ring" aria-label="Tỷ lệ thắng ${wr}%">
        <svg width="42" height="42" viewBox="0 0 42 42">
          <circle cx="21" cy="21" r="${r}" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="3.5" />
          <circle cx="21" cy="21" r="${r}" fill="none" stroke="${ringStroke}" stroke-width="3.5"
            stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${dashOffset.toFixed(1)}"
            transform="rotate(-90 21 21)" stroke-linecap="butt" />
        </svg>
        <span class="match-wr-ring-val">${wr}%</span>
      </div>
      <div class="match-sum-meta">
        <span class="match-sum-label">Thành tích (${games} trận)</span>
        <span class="match-sum-val"><span class="text-success">${wins}W</span> <span class="opacity-35">–</span> <span class="text-error">${losses}L</span></span>
      </div>
    </div>

    <div class="match-sum-cell">
      <span class="match-sum-label">KDA trung bình</span>
      <span class="match-sum-val">
        ${avgK.toFixed(1)} <span class="opacity-35">/</span> ${avgD.toFixed(1)} <span class="opacity-35">/</span> ${avgA.toFixed(1)}
        <span class="match-sum-kda-ratio ${kdaColor}">(${kdaRatio.toFixed(2)})</span>
      </span>
    </div>

    <div class="match-sum-cell">
      <span class="match-sum-label">Sát thương TB</span>
      <span class="match-sum-val">${fmtNum(avgDmg)}</span>
    </div>

    <div class="match-sum-cell match-sum-pips">
      <span class="match-sum-label">Chuỗi trận gần nhất</span>
      <div class="flex items-center gap-1">${pips}</div>
    </div>
  `;
}

function renderMatchList() {
  const container = document.getElementById("match-list");
  if (!container) return;
  container.innerHTML = "";

  const filtered = queueFilter === "all"
    ? matches
    : matches.filter((m) => classifyQueue(m) === queueFilter);

  renderSummaryStrip(filtered);

  if (loadingMatches) {
    container.innerHTML = `
      <div class="match-empty">
        <span class="loading loading-spinner loading-sm text-primary"></span>
        <div class="match-empty-title">Đang tải 10 trận gần nhất…</div>
      </div>
    `;
    return;
  }

  if (!selectedPuuid) {
    container.innerHTML = `
      <div class="match-empty">
        <div class="noti-empty-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" class="w-5 h-5">
            <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>
          </svg>
        </div>
        <div class="match-empty-title">Chọn một người chơi ở trên</div>
        <div class="match-empty-sub">Xem nhanh 10 trận gần nhất kèm tỷ lệ thắng, KDA, sát thương và bộ trang bị chi tiết.</div>
      </div>
    `;
    return;
  }

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="match-empty">
        <div class="match-empty-title">${matches.length > 0 ? "Không có trận nào thuộc chế độ này" : "Chưa có dữ liệu trận đấu"}</div>
        <div class="match-empty-sub">${matches.length > 0 ? "Chuyển bộ lọc về Tất cả để xem đủ 10 trận." : "Thử bấm làm mới hoặc chọn người chơi khác."}</div>
      </div>
    `;
    return;
  }

  const maxDamage = Math.max(1, ...filtered.map((m) => m.damage || 0));

  for (const m of filtered) {
    const isWin = !!m.win;
    const { shortDate, fullDate, time } = absoluteDateTime(m.timestamp);
    const ratio = m.deaths === 0 ? "Perfect" : Number(m.kdaRatio || 0).toFixed(2);
    const ratioCls = m.deaths === 0 || m.kdaRatio >= 4
      ? "text-success"
      : m.kdaRatio >= 2.5
        ? "text-primary"
        : "text-base-content/50";
    const dmgPct = Math.min(100, Math.max(6, Math.round(((m.damage || 0) / maxDamage) * 100)));
    const imgBase = cdnImgBase(m.championIcon);

    // 6-slot real LoL item icons + separate trinket
    const itemList = Array.isArray(m.items) ? m.items.slice(0, 6) : [];
    const slotsHtml = Array.from({ length: 6 }, (_, i) => {
      const it = itemList[i];
      if (!it) return `<span class="match-item-slot is-empty"></span>`;
      const name = escapeHtml(it.name || `Item ${it.id || ""}`);
      if (it.id) {
        return `<span class="match-item-slot" title="${name}"><img src="${escapeHtml(imgBase)}/item/${it.id}.png" alt="${name}" loading="lazy" onerror="this.remove()"></span>`;
      }
      const abbr = escapeHtml((it.name || "?").slice(0, 2).toUpperCase());
      return `<span class="match-item-slot is-fallback" title="${name}">${abbr}</span>`;
    }).join("");

    const trinketHtml = m.trinket?.id
      ? `<span class="match-item-slot is-trinket" title="Mắt / Phụ kiện: ${escapeHtml(m.trinket.name || "")}"><img src="${escapeHtml(imgBase)}/item/${m.trinket.id}.png" alt="" loading="lazy" onerror="this.remove()"></span>`
      : m.trinket?.name
        ? `<span class="match-item-slot is-trinket is-fallback" title="Mắt / Phụ kiện: ${escapeHtml(m.trinket.name)}">✦</span>`
        : `<span class="match-item-slot is-trinket is-empty"></span>`;

    const maxStat = Math.max(1, m.damage || 0, m.taken || 0, m.mitigated || 0);
    const itemTextChips = itemList
      .map((it) => it.name)
      .filter(Boolean)
      .map((n) => `<span class="match-detail-chip">${escapeHtml(n)}</span>`)
      .join("");

    const card = document.createElement("div");
    card.className = `match-card ${isWin ? "is-win" : "is-loss"}`;
    card.innerHTML = `
      <div class="match-card-main">
        <div class="match-col-result">
          <div class="match-result-head">
            <span class="match-outcome ${isWin ? "is-win" : "is-loss"}">${isWin ? "THẮNG" : "THUA"}</span>
            <span class="match-dur">${formatDuration(m.duration)}</span>
          </div>
          <div class="match-queue">${escapeHtml(m.queueLabel || (m.queueId ? `Queue ${m.queueId}` : "—"))}</div>
          <div class="match-when" title="${fullDate} ${time}">${time} · ${shortDate}</div>
        </div>

        <div class="match-col-champ">
          <div class="match-champ-avatar">
            ${m.championIcon ? `<img src="${escapeHtml(m.championIcon)}" alt="${escapeHtml(m.champion || "")}" loading="lazy" onerror="this.remove()">` : ""}
          </div>
          <div class="min-w-0">
            <div class="match-champ-name">${escapeHtml(m.champion || "?")}</div>
            <div class="match-champ-sub">${m.cs ? `${m.cs} CS` : "0 CS"} · ${fmtNum(m.goldEarned)} vàng</div>
          </div>
        </div>

        <div class="match-col-kda">
          <div class="match-kda-nums">${m.kills}<span class="sep">/</span><span class="deaths">${m.deaths}</span><span class="sep">/</span>${m.assists}</div>
          <div class="match-kda-ratio ${ratioCls}">${ratio} KDA</div>
        </div>

        <div class="match-col-dmg" title="Gây ${(m.damage || 0).toLocaleString()} · Nhận ${(m.taken || 0).toLocaleString()} · Chặn ${(m.mitigated || 0).toLocaleString()}">
          <div class="match-dmg-val">${fmtNum(m.damage)}</div>
          <div class="match-dmg-track"><div class="match-dmg-fill" style="width:${dmgPct}%"></div></div>
          <div class="match-dmg-sub">Sát thương</div>
        </div>

        <div class="match-col-items">
          <div class="match-items-row">${slotsHtml}</div>
          ${trinketHtml}
        </div>

        <div class="match-col-toggle">
          <svg class="match-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square">
            <path d="M4 6L8 10L12 6"/>
          </svg>
        </div>
      </div>

      <div class="match-card-drawer">
        <div class="match-drawer-inner">
          <div class="match-drawer-bars">
            <div class="match-stat-bar-row">
              <span class="match-stat-bar-lbl">Gây sát thương</span>
              <div class="match-stat-bar-track"><div class="match-stat-bar-fill tone-primary" style="width:${Math.round(((m.damage || 0) / maxStat) * 100)}%"></div></div>
              <span class="match-stat-bar-num">${(m.damage || 0).toLocaleString()}</span>
            </div>
            <div class="match-stat-bar-row">
              <span class="match-stat-bar-lbl">Sát thương nhận</span>
              <div class="match-stat-bar-track"><div class="match-stat-bar-fill tone-crimson" style="width:${Math.round(((m.taken || 0) / maxStat) * 100)}%"></div></div>
              <span class="match-stat-bar-num">${(m.taken || 0).toLocaleString()}</span>
            </div>
            <div class="match-stat-bar-row">
              <span class="match-stat-bar-lbl">Chặn / Khiên</span>
              <div class="match-stat-bar-track"><div class="match-stat-bar-fill tone-emerald" style="width:${Math.round(((m.mitigated || 0) / maxStat) * 100)}%"></div></div>
              <span class="match-stat-bar-num">${(m.mitigated || 0).toLocaleString()}</span>
            </div>
          </div>

          <div class="match-drawer-meta">
            <div class="match-drawer-items-list">
              <span class="match-drawer-k">Trang bị</span>
              <div class="flex flex-wrap gap-1">${itemTextChips || '<span class="muted">—</span>'}${m.trinket?.name ? `<span class="match-detail-chip is-trinket">${escapeHtml(m.trinket.name)}</span>` : ""}</div>
            </div>
            <div class="match-drawer-facts">
              <span><b>${(m.goldEarned || 0).toLocaleString()}</b> vàng</span>
              <span>·</span>
              <span>Tầm nhìn <b>${m.visionScore || 0}</b></span>
              <span>·</span>
              <span>${fullDate} ${time}</span>
              ${m.matchId ? `<span>·</span><code>${escapeHtml(m.matchId)}</code>` : ""}
            </div>
          </div>
        </div>
      </div>
    `;

    card.querySelector(".match-card-main").addEventListener("click", () => {
      card.classList.toggle("expanded");
    });

    container.appendChild(card);
  }
}

function escapeHtml(s) {
  return String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
