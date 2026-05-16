// Matches tab: dense match history with absolute date/time + KDA ratio + queue + items.

let selectedPuuid = null;
let matches = [];

export function initMatches(state, api) {
  document.getElementById("match-friend-pick").addEventListener("change", async (e) => {
    selectedPuuid = e.target.value || null;
    matches = selectedPuuid ? await api.getMatchHistory({ puuid: selectedPuuid, count: 10 }) : [];
    renderMatchList();
  });
}

export function renderMatches(state) {
  const select = document.getElementById("match-friend-pick");
  const watched = state.friends.filter((f) => f.watched);
  const prev = selectedPuuid;
  select.innerHTML = "";
  const emptyOpt = document.createElement("option");
  emptyOpt.value = "";
  emptyOpt.textContent = watched.length === 0 ? "— Chưa có friend trong watchlist —" : "— Chọn friend —";
  select.appendChild(emptyOpt);
  for (const f of watched) {
    const opt = document.createElement("option");
    opt.value = f.puuid;
    opt.textContent = f.label;
    if (f.puuid === prev) opt.selected = true;
    select.appendChild(opt);
  }
  renderMatchList();
}

const pad = (n) => String(n).padStart(2, "0");

function absoluteDateTime(ts) {
  const tsNum = typeof ts === "string" ? parseInt(ts, 10) : ts;
  const d = new Date(tsNum);
  if (isNaN(d.getTime())) return { date: "—", time: "—" };
  const date = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return { date, time };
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

function renderMatchList() {
  const tbody = document.getElementById("match-list");
  const thead = tbody?.parentElement?.querySelector("thead tr");
  // Make sure the header matches the expanded column set
  if (thead && thead.dataset.cols !== "v2") {
    thead.dataset.cols = "v2";
    thead.innerHTML = `
      <th class="w-12">Kết quả</th>
      <th>Champion</th>
      <th>Queue</th>
      <th class="text-right">KDA</th>
      <th class="text-right">DMG</th>
      <th class="text-right">CS</th>
      <th class="text-right">Time</th>
      <th class="text-right">Ngày</th>
      <th class="text-right">Giờ</th>
    `;
  }
  tbody.innerHTML = "";

  if (matches.length === 0) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td colspan="9" class="text-center py-8 muted italic">${
      selectedPuuid ? "Đang fetch hoặc không có data…" : "Chọn 1 friend ở trên để xem 10 trận gần nhất."
    }</td>`;
    tbody.appendChild(tr);
    return;
  }

  for (const m of matches) {
    const tr = document.createElement("tr");
    tr.classList.add(m.win ? "win" : "loss");
    tr.classList.add("match-row");
    tr.title = "Click để xem chi tiết items";

    // Result
    const resTd = document.createElement("td");
    resTd.innerHTML = m.win
      ? `<span class="text-success font-semibold">THẮNG</span>`
      : `<span class="text-error font-semibold">THUA</span>`;
    tr.appendChild(resTd);

    // Champion
    const champTd = document.createElement("td");
    champTd.className = "font-medium";
    champTd.textContent = m.champion || "?";
    tr.appendChild(champTd);

    // Queue
    const queueTd = document.createElement("td");
    queueTd.className = "muted";
    queueTd.textContent = m.queueLabel || (m.queueId ? `Queue ${m.queueId}` : "—");
    tr.appendChild(queueTd);

    // KDA
    const kdaTd = document.createElement("td");
    kdaTd.className = "text-right";
    const ratio = m.deaths === 0 ? "Perfect" : m.kdaRatio.toFixed(2);
    kdaTd.innerHTML = `<span>${m.kills}/${m.deaths}/${m.assists}</span> <span class="text-base-content/40 text-[10px]">(${ratio})</span>`;
    tr.appendChild(kdaTd);

    // Damage
    const dmgTd = document.createElement("td");
    dmgTd.className = "text-right muted";
    dmgTd.textContent = fmtNum(m.damage);
    dmgTd.title = `Gây ${m.damage.toLocaleString()} · Nhận ${m.taken.toLocaleString()} · Chặn ${m.mitigated.toLocaleString()}`;
    tr.appendChild(dmgTd);

    // CS
    const csTd = document.createElement("td");
    csTd.className = "text-right muted";
    csTd.textContent = m.cs || "—";
    tr.appendChild(csTd);

    // Duration
    const durTd = document.createElement("td");
    durTd.className = "text-right muted";
    durTd.textContent = formatDuration(m.duration);
    tr.appendChild(durTd);

    // Absolute date
    const { date, time } = absoluteDateTime(m.timestamp);
    const dateTd = document.createElement("td");
    dateTd.className = "text-right muted tabular-nums";
    dateTd.textContent = date;
    tr.appendChild(dateTd);

    const timeTd = document.createElement("td");
    timeTd.className = "text-right tabular-nums";
    timeTd.textContent = time;
    tr.appendChild(timeTd);

    tbody.appendChild(tr);

    // Expandable detail row (items)
    const detailTr = document.createElement("tr");
    detailTr.className = "match-detail-row hidden";
    const detailTd = document.createElement("td");
    detailTd.colSpan = 9;
    detailTd.className = "match-detail-cell";
    const itemNames = (m.items || []).map((it) => it.name).filter(Boolean).join(" · ");
    const trinket = m.trinket?.name || "—";
    detailTd.innerHTML = `
      <div class="match-detail-grid">
        <div><span class="muted">Đồ:</span> ${escapeHtml(itemNames || "—")}</div>
        <div><span class="muted">Mắt:</span> ${escapeHtml(trinket)}</div>
        <div><span class="muted">Gold:</span> ${m.goldEarned.toLocaleString()}</div>
        <div><span class="muted">Vision:</span> ${m.visionScore}</div>
        <div><span class="muted">Match ID:</span> <code class="text-[10px]">${escapeHtml(m.matchId || "—")}</code></div>
      </div>
    `;
    detailTr.appendChild(detailTd);
    tbody.appendChild(detailTr);

    tr.addEventListener("click", () => {
      detailTr.classList.toggle("hidden");
    });
  }
}

function escapeHtml(s) {
  return String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
