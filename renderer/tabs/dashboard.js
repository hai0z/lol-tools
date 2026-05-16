// Dashboard: dense friend table + activity feed + header KPI tiles.

const STATE_LABEL = { chat: "online", away: "away", dnd: "in-game" };
const STATE_CLASS = { chat: "online", away: "away", dnd: "ingame" };

let durationTickerStarted = false;
let onlyWatchedFilter = false;

export function initDashboard(state) {
  if (durationTickerStarted) return;
  durationTickerStarted = true;
  // Tick in-game duration badges every 30s without re-rendering the table.
  setInterval(() => {
    document.querySelectorAll("[data-ingame-since]").forEach((el) => {
      const since = Number(el.dataset.ingameSince);
      if (!since) return;
      el.textContent = formatDuration(Date.now() - since);
    });
    updateKPI(state);
  }, 30_000);

  const onlyWatchedCb = document.getElementById("dash-only-watched");
  if (onlyWatchedCb) {
    onlyWatchedCb.addEventListener("change", (e) => {
      onlyWatchedFilter = e.target.checked;
      renderDashboard(state);
    });
  }
}

function formatDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 60000));
  if (total < 60) return `${total}p`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? `${h}h${m}` : `${h}h`;
}

function ingameSince(detail) {
  const ts = detail?.timeStamp;
  if (!ts) return null;
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

function updateKPI(state) {
  const onlineEl = document.getElementById("kpi-online");
  const watchEl = document.getElementById("kpi-watching");
  const ingameEl = document.getElementById("kpi-ingame");
  const eventsEl = document.getElementById("kpi-events");
  const lastEl = document.getElementById("kpi-last");
  if (!onlineEl) return;

  const total = state.onlineFriends.length;
  const watched = state.onlineFriends.filter((f) => f.watched).length;
  const ingame = state.onlineFriends.filter((f) => f.state === "dnd").length;
  onlineEl.innerHTML = `<span class="text-success">${total}</span>`;
  watchEl.innerHTML = `<span class="text-warning">${watched}</span>`;
  ingameEl.innerHTML = `<span class="text-error">${ingame}</span>`;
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

export function renderDashboard(state) {
  updateKPI(state);

  const summary = document.getElementById("online-summary");
  const tbody = document.getElementById("online-list");
  const log = document.getElementById("event-log");

  let friends = state.onlineFriends;
  if (onlyWatchedFilter) friends = friends.filter((f) => f.watched);

  summary.textContent = friends.length
    ? `(${friends.length}${onlyWatchedFilter ? " watched" : ""})`
    : "(none)";

  tbody.innerHTML = "";
  for (const f of friends) {
    const tr = document.createElement("tr");
    if (f.watched) tr.classList.add("watched");

    // star col
    const starTd = document.createElement("td");
    starTd.className = "text-center text-warning text-[11px]";
    starTd.textContent = f.watched ? "★" : "";
    tr.appendChild(starTd);

    // name
    const nameTd = document.createElement("td");
    nameTd.className = "font-medium";
    nameTd.textContent = f.label;
    tr.appendChild(nameTd);

    // status
    const stateTd = document.createElement("td");
    stateTd.innerHTML = `<span class="status-dot ${STATE_CLASS[f.state] || "offline"}"></span>${STATE_LABEL[f.state] || f.state}`;
    tr.appendChild(stateTd);

    // champion
    const champTd = document.createElement("td");
    champTd.className = "muted";
    const champ = f.summary?.champion;
    champTd.textContent = champ || "—";
    if (champ) champTd.classList.remove("muted");
    tr.appendChild(champTd);

    // queue
    const queueTd = document.createElement("td");
    queueTd.className = "muted";
    queueTd.textContent = f.summary?.queue || "—";
    tr.appendChild(queueTd);

    // time
    const timeTd = document.createElement("td");
    timeTd.className = "text-right tabular-nums";
    const since = f.state === "dnd" ? ingameSince(f.detail) : null;
    if (since) {
      timeTd.innerHTML = `<span class="text-error font-semibold" data-ingame-since="${since}">${formatDuration(Date.now() - since)}</span>`;
    } else {
      timeTd.innerHTML = `<span class="muted">—</span>`;
    }
    tr.appendChild(timeTd);

    tbody.appendChild(tr);
  }
  if (friends.length === 0) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td colspan="6" class="text-center py-6 muted italic">Không có ai online${onlyWatchedFilter ? " trong watchlist" : ""}.</td>`;
    tbody.appendChild(tr);
  }

  // Activity feed
  log.innerHTML = "";
  for (const e of state.events.slice(0, 40)) {
    const li = document.createElement("li");
    const time = new Date(e.ts);
    const ts = `${pad(time.getHours())}:${pad(time.getMinutes())}`;
    li.innerHTML = `
      <span class="ts">${ts}</span>
      <span class="text">${escapeHtml(e.text)}</span>
    `;
    log.appendChild(li);
  }
  if (state.events.length === 0) {
    const li = document.createElement("li");
    li.className = "text-center py-6 muted italic justify-center";
    li.textContent = "Chưa có hoạt động nào.";
    log.appendChild(li);
  }
}

function escapeHtml(s) {
  return String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
