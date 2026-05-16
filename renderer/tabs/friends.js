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

function ingameSince(detail) {
  const ts = Number(detail?.timeStamp);
  return Number.isFinite(ts) && ts > 0 ? ts : null;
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

    // name
    const nameTd = document.createElement("td");
    nameTd.className = "font-medium";
    nameTd.textContent = f.label;
    tr.appendChild(nameTd);

    // status
    const stateTd = document.createElement("td");
    if (f.online) {
      stateTd.innerHTML = `<span class="status-dot ${STATE_CLASS[f.state] || "online"}"></span>${STATE_LABEL[f.state] || "online"}`;
    } else {
      stateTd.innerHTML = `<span class="status-dot offline"></span><span class="muted">offline</span>`;
    }
    tr.appendChild(stateTd);

    // champion
    const champTd = document.createElement("td");
    const champ = f.summary?.champion;
    if (champ) {
      champTd.textContent = champ;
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
    const since = f.state === "dnd" ? ingameSince(f.detail) : null;
    if (since) {
      timeTd.innerHTML = `<span class="text-error font-semibold">${formatDuration(Date.now() - since)}</span>`;
    } else {
      timeTd.innerHTML = `<span class="muted">—</span>`;
    }
    tr.appendChild(timeTd);

    tbody.appendChild(tr);
  }

  if (filtered.length === 0) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td colspan="6" class="text-center py-8 muted italic">Không có friend phù hợp filter.</td>`;
    tbody.appendChild(tr);
  }
}
