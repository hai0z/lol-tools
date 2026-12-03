// Friends tab: dense table with status + champion + queue + watchlist toggle.

const STATE_LABEL = { chat: "online", away: "away", dnd: "in-game" };
const STATE_CLASS = { chat: "online", away: "away", dnd: "ingame" };

let filterText = "";
let filterOnline = false;
let filterWatched = false;

export function initFriends(state) {
  document.getElementById("friend-search").addEventListener("input", (e) => {
    filterText = e.target.value.toLowerCase();
    renderFriends(state);
  });
  document.getElementById("filter-online").addEventListener("change", (e) => {
    filterOnline = e.target.checked;
    renderFriends(state);
  });
  document.getElementById("filter-watched").addEventListener("change", (e) => {
    filterWatched = e.target.checked;
    renderFriends(state);
  });
}

function ingameSince(friend) {
  const fromSummary = friend?.summary?.startedAt;
  if (Number.isFinite(fromSummary) && fromSummary > 0) return fromSummary;
  const d = friend?.detail;
  const ts = Number(d?.timeStamp ?? d?.timestamp ?? d?.gameStartTime ?? d?.startTime);
  if (!Number.isFinite(ts) || ts <= 0) return null;
  return ts < 1e12 ? ts * 1000 : ts;
}

function formatDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 60000));
  if (total < 60) return `${total}p`;
  const h = Math.floor(total / 60);
  return total % 60 ? `${h}h${total % 60}` : `${h}h`;
}

export function renderFriends(state) {
  const tbody = document.getElementById("friend-grid");
  const countEl = document.getElementById("friends-count");
  tbody.innerHTML = "";

  // Augment friends with their online entry for state/summary lookup
  const onlineMap = new Map(state.onlineFriends.map((f) => [f.puuid, f]));
  const enriched = state.friends.map((f) => {
    const o = onlineMap.get(f.puuid);
    return { ...f, online: !!o, state: o?.state, summary: o?.summary, detail: o?.detail };
  });

  const filtered = enriched.filter((f) => {
    if (filterOnline && !f.online) return false;
    if (filterWatched && !f.watched) return false;
    if (filterText && !f.label.toLowerCase().includes(filterText)) return false;
    return true;
  });

  countEl.textContent = `(${filtered.length}/${state.friends.length})`;

  // Sort: watched + online first, then online, then alpha
  filtered.sort((a, b) => {
    const aRank = (a.watched ? 2 : 0) + (a.online ? 1 : 0);
    const bRank = (b.watched ? 2 : 0) + (b.online ? 1 : 0);
    if (aRank !== bRank) return bRank - aRank;
    return a.label.localeCompare(b.label);
  });

  for (const f of filtered) {
    const tr = document.createElement("tr");
    tr.classList.add("friend-row");
    if (f.watched) tr.classList.add("watched");
    tr.title = f.watched ? "Click để bỏ khỏi watchlist" : "Click để thêm vào watchlist";

    const toggleWatch = async () => {
      const newWatched = !f.watched;
      const base = state.friends.find((x) => x.puuid === f.puuid);
      if (base) base.watched = newWatched;
      const entries = state.friends.filter((x) => x.watched).map((x) => x.label);
      await window.appApi.updateWatchlist(entries);
      window.appRefresh();
    };

    // Watch checkbox cell — visible + obvious
    const watchTd = document.createElement("td");
    watchTd.className = "text-center";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.className = "checkbox checkbox-xs checkbox-warning";
    cb.checked = f.watched;
    cb.addEventListener("click", (ev) => ev.stopPropagation());
    cb.addEventListener("change", toggleWatch);
    watchTd.appendChild(cb);
    tr.appendChild(watchTd);

    // Whole row clickable (except checkbox itself) to make discovery obvious
    tr.addEventListener("click", toggleWatch);

    // name with real summoner avatar (fallback to initials)
    const nameTd = document.createElement("td");
    const initials = (f.label || "?").slice(0, 2).toUpperCase();
    const [gName, gTag] = String(f.label || "").split("#");
    const avatarHtml = f.avatarUrl
      ? `<span class="avatar-chip ${f.watched ? "watched" : ""}"><img src="${escapeHtml(f.avatarUrl)}" alt="${escapeHtml(initials)}" class="avatar-chip-img" loading="lazy" onerror="this.parentElement.textContent='${escapeHtml(initials)}'"></span>`
      : `<span class="avatar-chip ${f.watched ? "watched" : ""}">${escapeHtml(initials)}</span>`;
    nameTd.innerHTML = `
      <div class="flex items-center gap-2.5">
        ${avatarHtml}
        <span class="font-medium">${escapeHtml(gName)}</span>${gTag ? `<span class="text-base-content/40 text-[11px]">#${escapeHtml(gTag)}</span>` : ""}
      </div>
    `;
    tr.appendChild(nameTd);

    // status pill
    const stateTd = document.createElement("td");
    if (f.online) {
      const stClass = STATE_CLASS[f.state] || "online";
      const stLabel = STATE_LABEL[f.state] || "online";
      stateTd.innerHTML = `<span class="state-pill ${stClass}"><span class="status-dot ${stClass}"></span>${escapeHtml(stLabel)}</span>`;
    } else {
      stateTd.innerHTML = `<span class="state-pill offline"><span class="status-dot offline"></span>offline</span>`;
    }
    tr.appendChild(stateTd);

    // champion with portrait
    const champTd = document.createElement("td");
    const champ = f.summary?.champion;
    const champIcon = f.summary?.championIcon;
    if (champ) {
      champTd.innerHTML = `
        <div class="flex items-center gap-2">
          ${champIcon ? `<img src="${escapeHtml(champIcon)}" alt="" class="champ-portrait sm" loading="lazy" onerror="this.remove()">` : ""}
          <span class="font-semibold">${escapeHtml(champ)}</span>
        </div>
      `;
    } else {
      champTd.className = "muted";
      champTd.textContent = "—";
    }
    tr.appendChild(champTd);

    // queue
    const queueTd = document.createElement("td");
    queueTd.className = "muted";
    queueTd.textContent = f.summary?.queue || "—";
    tr.appendChild(queueTd);

    // time in game
    const timeTd = document.createElement("td");
    timeTd.className = "text-right";
    const since = f.state === "dnd" ? ingameSince(f) : null;
    if (since) {
      timeTd.innerHTML = `<span class="badge badge-error badge-soft badge-xs font-semibold tabular-nums">${formatDuration(Date.now() - since)}</span>`;
    } else {
      timeTd.innerHTML = `<span class="muted">—</span>`;
    }
    tr.appendChild(timeTd);

    tbody.appendChild(tr);
  }

  if (filtered.length === 0) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td colspan="6" class="text-center py-10 muted">Không có friend phù hợp bộ lọc.</td>`;
    tbody.appendChild(tr);
  }
}

function escapeHtml(s) {
  return String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
