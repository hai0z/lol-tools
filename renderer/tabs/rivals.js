// Rivals tab ("Người cũ / Sổ thù vặt"): inspect past allies & enemies, tag and annotate them.

const QUICK_TAGS = [
  { id: "Gánh", cls: "tag-carry" },
  { id: "Chill", cls: "tag-chill" },
  { id: "Feed", cls: "tag-feed" },
  { id: "Né", cls: "tag-dodge" },
  { id: "Toxic", cls: "tag-toxic" },
];

let searchText = "";
let filterMode = "all"; // "all" | "repeat" | "noted" | "ally" | "enemy"
let editingKey = null;

export function initRivals(state, api) {
  const searchEl = document.getElementById("rival-search");
  if (searchEl) {
    searchEl.addEventListener("input", (e) => {
      searchText = e.target.value.toLowerCase();
      renderRivals(state);
    });
  }
  const syncBtn = document.getElementById("rival-sync-btn");
  if (syncBtn && api?.syncRivals) {
    syncBtn.addEventListener("click", async () => {
      const origHtml = syncBtn.innerHTML;
      syncBtn.disabled = true;
      syncBtn.textContent = "Đang đồng bộ…";
      try {
        const res = await api.syncRivals(20);
        if (window.appRefresh) await window.appRefresh();
        syncBtn.textContent = res?.ok ? `Đã quét (${res.total})` : "Lỗi đồng bộ";
        setTimeout(() => {
          syncBtn.innerHTML = origHtml;
          if (window.lucide) window.lucide.createIcons({ nodes: [syncBtn] });
          syncBtn.disabled = false;
        }, 1600);
      } catch {
        syncBtn.innerHTML = origHtml;
        if (window.lucide) window.lucide.createIcons({ nodes: [syncBtn] });
        syncBtn.disabled = false;
      }
    });
  }
  const group = document.getElementById("rival-filter-group");
  if (group) {
    group.querySelectorAll("[data-rival-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        filterMode = btn.dataset.rivalFilter || "all";
        group.querySelectorAll("[data-rival-filter]").forEach((b) =>
          b.classList.toggle("active", b === btn),
        );
        renderRivals(state);
      });
    });
  }
}

function relativeTime(ts) {
  if (!ts) return "—";
  const mins = Math.max(0, Math.floor((Date.now() - ts) / 60_000));
  if (mins < 60) return `${mins}p trước`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h trước`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days} ngày`;
  return `${Math.floor(days / 30)} tháng`;
}

function tagClass(tag) {
  const found = QUICK_TAGS.find((t) => t.id.toLowerCase() === String(tag || "").toLowerCase());
  return found ? found.cls : "tag-default";
}

export function renderRivals(state) {
  const list = state.rivals || [];
  const tbody = document.getElementById("rival-grid");
  const countEl = document.getElementById("rivals-count");
  const kpiTotal = document.getElementById("rival-kpi-total");
  const kpiRepeat = document.getElementById("rival-kpi-repeat");
  const kpiNoted = document.getElementById("rival-kpi-noted");
  const kpiNemesis = document.getElementById("rival-kpi-nemesis");
  if (!tbody) return;

  // Update KPI summary
  const repeatCount = list.filter((r) => r.total >= 2).length;
  const notedCount = list.filter((r) => r.note || r.tag).length;
  const nemesis = [...list]
    .filter((r) => r.asEnemy.games > 0)
    .sort((a, b) => b.asEnemy.wins - a.asEnemy.wins || b.asEnemy.games - a.asEnemy.games)[0];

  if (kpiTotal) kpiTotal.textContent = String(list.length);
  if (kpiRepeat) kpiRepeat.textContent = String(repeatCount);
  if (kpiNoted) kpiNoted.textContent = String(notedCount);
  if (kpiNemesis) {
    kpiNemesis.textContent = nemesis
      ? `${nemesis.riotId.split("#")[0]} (${nemesis.asEnemy.wins}L)`
      : "—";
  }

  const filtered = list.filter((r) => {
    if (filterMode === "repeat" && r.total < 2) return false;
    if (filterMode === "noted" && !r.note && !r.tag) return false;
    if (filterMode === "ally" && r.asAlly.games === 0) return false;
    if (filterMode === "enemy" && r.asEnemy.games === 0) return false;
    if (searchText) {
      const hay = `${r.riotId} ${r.tag || ""} ${r.note || ""} ${(r.topChamps || []).map((c) => c.name).join(" ")}`.toLowerCase();
      if (!hay.includes(searchText)) return false;
    }
    return true;
  });

  if (countEl) countEl.textContent = `${filtered.length}/${list.length}`;

  tbody.innerHTML = "";
  if (filtered.length === 0) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td colspan="6" class="text-center py-10 muted">${
      list.length === 0
        ? "Chưa có dữ liệu người cũ. Đánh xong 1 trận sẽ tự động lưu tất cả đồng đội & đối thủ vào đây."
        : "Không có người chơi phù hợp bộ lọc."
    }</td>`;
    tbody.appendChild(tr);
    return;
  }

  for (const r of filtered) {
    const tr = document.createElement("tr");
    if (r.tag || r.note) tr.classList.add("watched");

    const [gName, gTag] = String(r.riotId || r.key).split("#");
    const initials = (gName || "?").slice(0, 2).toUpperCase();

    // 1. Player
    const nameTd = document.createElement("td");
    nameTd.innerHTML = `
      <div class="flex items-center gap-2.5 min-w-0">
        <span class="avatar-chip ${r.tag ? "watched" : ""}">${escapeHtml(initials)}</span>
        <div class="min-w-0 leading-tight">
          <div class="font-semibold truncate">${escapeHtml(gName)}</div>
          ${gTag ? `<div class="text-[10.5px] text-base-content/45 truncate">#${escapeHtml(gTag)}</div>` : ""}
        </div>
      </div>
    `;
    tr.appendChild(nameTd);

    // 2. Total encounters + last seen
    const totalTd = document.createElement("td");
    totalTd.innerHTML = `
      <div class="leading-tight">
        <span class="font-display font-bold text-sm">${r.total}</span> <span class="text-[11px] muted">trận</span>
        <div class="text-[10.5px] text-base-content/45">${relativeTime(r.lastSeen)}</div>
      </div>
    `;
    tr.appendChild(totalTd);

    // 3. Ally vs Enemy record
    const recTd = document.createElement("td");
    const bits = [];
    if (r.asAlly.games > 0) {
      bits.push(`<span class="text-success font-mono text-[11px]">🤝 ${r.asAlly.wins}W/${r.asAlly.losses}L</span>`);
    }
    if (r.asEnemy.games > 0) {
      // r.asEnemy.wins = times enemy beat YOU; r.asEnemy.losses = times YOU beat enemy
      bits.push(`<span class="text-error font-mono text-[11px]">⚔️ ${r.asEnemy.losses}W/${r.asEnemy.wins}L</span>`);
    }
    recTd.innerHTML = `<div class="flex flex-col gap-0.5">${bits.join("") || '<span class="muted">—</span>'}</div>`;
    tr.appendChild(recTd);

    // 4. Top champion with portrait
    const champTd = document.createElement("td");
    const top = r.topChamps?.[0];
    if (top) {
      champTd.innerHTML = `
        <div class="flex items-center gap-2">
          ${top.icon ? `<img src="${escapeHtml(top.icon)}" alt="" class="champ-portrait sm" loading="lazy" onerror="this.remove()">` : ""}
          <span class="font-medium">${escapeHtml(top.name)}</span>
          ${top.count > 1 ? `<span class="text-[10.5px] muted">×${top.count}</span>` : ""}
        </div>
      `;
    } else {
      champTd.innerHTML = `<span class="muted">—</span>`;
    }
    tr.appendChild(champTd);

    // 5. Tag + Note cell (click to edit inline)
    const noteTd = document.createElement("td");
    if (editingKey === r.key) {
      const editor = document.createElement("div");
      editor.className = "space-y-1.5 py-0.5";

      const tagRow = document.createElement("div");
      tagRow.className = "flex flex-wrap gap-1";
      let draftTag = r.tag || "";

      const renderTagBtns = () => {
        tagRow.innerHTML = "";
        for (const t of QUICK_TAGS) {
          const b = document.createElement("button");
          b.type = "button";
          b.className = `rival-tag-chip ${t.cls} ${draftTag === t.id ? "selected" : ""}`;
          b.textContent = t.id;
          b.addEventListener("click", () => {
            draftTag = draftTag === t.id ? "" : t.id;
            renderTagBtns();
          });
          tagRow.appendChild(b);
        }
      };
      renderTagBtns();

      const inputRow = document.createElement("div");
      inputRow.className = "flex items-center gap-1.5";
      const inp = document.createElement("input");
      inp.type = "text";
      inp.className = "input input-xs flex-1 text-xs";
      inp.placeholder = "Ghi chú (vd: đánh hay, hay AFK…)";
      inp.value = r.note || "";

      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "btn btn-primary btn-xs";
      saveBtn.textContent = "Lưu";

      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "btn btn-ghost btn-xs";
      cancelBtn.textContent = "Hủy";

      const commit = async () => {
        await window.appApi.updateRival({ key: r.key, tag: draftTag, note: inp.value });
        editingKey = null;
        if (window.appRefresh) await window.appRefresh();
      };
      saveBtn.addEventListener("click", commit);
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") { editingKey = null; renderRivals(state); }
      });
      cancelBtn.addEventListener("click", () => {
        editingKey = null;
        renderRivals(state);
      });

      inputRow.appendChild(inp);
      inputRow.appendChild(saveBtn);
      inputRow.appendChild(cancelBtn);
      editor.appendChild(tagRow);
      editor.appendChild(inputRow);
      noteTd.appendChild(editor);
      setTimeout(() => inp.focus(), 0);
    } else {
      const wrap = document.createElement("div");
      wrap.className = "flex flex-wrap items-center gap-1.5 cursor-pointer group";
      wrap.title = "Click để gắn tag hoặc ghi chú";
      if (r.tag) {
        wrap.innerHTML += `<span class="rival-tag-chip ${tagClass(r.tag)} selected">${escapeHtml(r.tag)}</span>`;
      }
      if (r.note) {
        wrap.innerHTML += `<span class="text-xs text-base-content/80">${escapeHtml(r.note)}</span>`;
      }
      if (!r.tag && !r.note) {
        wrap.innerHTML = `<span class="text-[11px] text-base-content/35 group-hover:text-primary transition-colors">+ Thêm ghi chú / tag</span>`;
      }
      wrap.addEventListener("click", () => {
        editingKey = r.key;
        renderRivals(state);
      });
      noteTd.appendChild(wrap);
    }
    tr.appendChild(noteTd);

    // 6. Actions
    const actTd = document.createElement("td");
    actTd.className = "text-right";
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn btn-ghost btn-xs text-base-content/40 hover:text-error";
    delBtn.title = "Xóa khỏi sổ người cũ";
    delBtn.textContent = "✕";
    delBtn.addEventListener("click", async () => {
      if (!confirm(`Xóa ${r.riotId} khỏi sổ người cũ?`)) return;
      await window.appApi.deleteRival(r.key);
      if (window.appRefresh) await window.appRefresh();
    });
    actTd.appendChild(delBtn);
    tr.appendChild(actTd);

    tbody.appendChild(tr);
  }
}

function escapeHtml(s) {
  return String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
