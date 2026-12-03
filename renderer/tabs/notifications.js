// Notifications: clean unified Hextech timeline with segmented category tabs,
// live search, date grouping, subtle icons, and structured expand drawers.

let activeKind = "all"; // "all" | "in-game" | "champ-select" | "post-game" | "online" | "system"
let searchQuery = "";

const KIND_META = {
  "in-game": {
    label: "Vào trận",
    tone: "primary",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="14.5 17.5 3 6 3 3 6 3 17.5 14.5"/><line x1="13" y1="19" x2="19" y2="13"/><line x1="16" y1="16" x2="20" y2="20"/><line x1="19" y1="21" x2="21" y2="19"/><polyline points="14.5 6.5 18 3 21 3 21 6 17.5 9.5"/><line x1="5" y1="14" x2="9" y2="18"/><line x1="7" y1="17" x2="4" y2="20"/><line x1="3" y1="19" x2="5" y2="21"/></svg>`,
  },
  "champ-select": {
    label: "Chọn tướng",
    tone: "gold",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`,
  },
  "post-game": {
    label: "Sau trận",
    tone: "info",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>`,
  },
  online: {
    label: "Online",
    tone: "emerald",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49m-8.48-.01a6 6 0 0 1 0-8.49m11.31-2.82a10 10 0 0 1 0 14.14m-14.14 0a10 10 0 0 1 0-14.14"/></svg>`,
  },
  offline: {
    label: "Offline",
    tone: "muted",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>`,
  },
  augment: {
    label: "Augment",
    tone: "gold",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
  },
  system: {
    label: "Hệ thống",
    tone: "muted",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><line x1="9" y1="1" x2="9" y2="4"/><line x1="15" y1="1" x2="15" y2="4"/><line x1="9" y1="20" x2="9" y2="23"/><line x1="15" y1="20" x2="15" y2="23"/><line x1="20" y1="9" x2="23" y2="9"/><line x1="20" y1="14" x2="23" y2="14"/><line x1="1" y1="9" x2="4" y2="9"/><line x1="1" y1="14" x2="4" y2="14"/></svg>`,
  },
};

export function initNotifications(state, api) {
  const filterGroup = document.getElementById("noti-filter-group");
  if (filterGroup) {
    filterGroup.querySelectorAll("[data-noti-kind]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeKind = btn.dataset.notiKind || "all";
        filterGroup.querySelectorAll("[data-noti-kind]").forEach((b) =>
          b.classList.toggle("active", b === btn),
        );
        renderNotifications(state);
      });
    });
  }

  const searchInput = document.getElementById("noti-search");
  if (searchInput) {
    searchInput.addEventListener("input", () => {
      searchQuery = searchInput.value.trim().toLowerCase();
      renderNotifications(state);
    });
  }

  const clearBtn = document.getElementById("noti-clear");
  if (clearBtn) {
    clearBtn.addEventListener("click", async () => {
      if (!state.notifications?.length) return;
      if (!confirm("Xóa toàn bộ lịch sử thông báo?")) return;
      await api.clearNotifications();
      state.notifications = [];
      renderNotifications(state);
    });
  }
}

export function renderNotifications(state) {
  const list = document.getElementById("noti-list");
  const countEl = document.getElementById("noti-count");
  if (!list) return;
  list.innerHTML = "";

  const all = state.notifications || [];

  // Update per-category counts on the segmented bar
  const counts = { all: all.length, "in-game": 0, "champ-select": 0, "post-game": 0, online: 0, system: 0 };
  for (const n of all) {
    if (n.kind in counts) counts[n.kind] += 1;
    else if (n.kind === "augment") counts["champ-select"] += 1;
    else if (n.kind === "offline") counts.online += 1;
    else counts.system += 1;
  }
  document.querySelectorAll("[data-kind-count]").forEach((el) => {
    const k = el.dataset.kindCount;
    const c = counts[k] ?? 0;
    el.textContent = String(c);
    el.classList.toggle("is-zero", c === 0);
  });

  const filtered = all.filter((n) => {
    if (activeKind !== "all") {
      if (activeKind === "champ-select" && n.kind !== "champ-select" && n.kind !== "augment") return false;
      else if (activeKind === "online" && n.kind !== "online" && n.kind !== "offline") return false;
      else if (activeKind !== "champ-select" && activeKind !== "online" && n.kind !== activeKind) return false;
    }
    if (searchQuery) {
      const hay = `${n.title || ""} ${n.summary || ""} ${(n.lines || []).join(" ")}`.toLowerCase();
      if (!hay.includes(searchQuery)) return false;
    }
    return true;
  });

  if (countEl) {
    countEl.textContent = filtered.length === all.length
      ? String(all.length)
      : `${filtered.length}/${all.length}`;
  }

  if (filtered.length === 0) {
    const empty = document.createElement("li");
    empty.className = "noti-empty";
    empty.innerHTML = `
      <div class="noti-empty-icon">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" class="w-5 h-5">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>
        </svg>
      </div>
      <div class="noti-empty-title">${searchQuery || activeKind !== "all" ? "Không tìm thấy thông báo phù hợp" : "Chưa có thông báo nào"}</div>
      <div class="noti-empty-sub">Các sự kiện chọn tướng, vào trận, sau trận và online sẽ tự động ghi lại tại đây.</div>
    `;
    list.appendChild(empty);
    return;
  }

  let currentDayKey = null;

  for (const n of filtered) {
    const dayKey = getDayKey(n.ts);
    if (dayKey !== currentDayKey) {
      currentDayKey = dayKey;
      const sep = document.createElement("li");
      sep.className = "noti-day-divider";
      sep.innerHTML = `<span>${escapeHtml(formatDayHeading(n.ts))}</span>`;
      list.appendChild(sep);
    }

    const meta = KIND_META[n.kind] || KIND_META.system;
    const hasDetails = Array.isArray(n.lines) && n.lines.length > 0;

    const li = document.createElement("li");
    li.className = `noti-item tone-${meta.tone}${hasDetails ? " is-expandable" : ""}`;
    li.dataset.id = n.id;

    li.innerHTML = `
      <div class="noti-item-main">
        <div class="noti-kind-icon tone-${meta.tone}">${meta.svg}</div>
        <div class="noti-content">
          <div class="noti-title-row">
            <span class="noti-title">${escapeHtml(n.title || "")}</span>
            <span class="noti-kind-tag tone-${meta.tone}">${meta.label}</span>
          </div>
          ${n.summary ? `<div class="noti-summary">${escapeHtml(n.summary)}</div>` : ""}
        </div>
        <div class="noti-right">
          <span class="noti-ts">${formatClock(n.ts)}</span>
          ${hasDetails ? `<svg class="noti-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square"><path d="M4 6L8 10L12 6"/></svg>` : ""}
        </div>
      </div>
    `;

    if (hasDetails) {
      const drawer = document.createElement("div");
      drawer.className = "noti-drawer";
      drawer.innerHTML = renderDetailLines(n.lines);
      li.appendChild(drawer);
      li.addEventListener("click", () => li.classList.toggle("expanded"));
    }

    list.appendChild(li);
  }
}

function renderDetailLines(lines) {
  const rows = [];
  for (const raw of lines) {
    const text = String(raw || "").trim();
    if (!text) continue;
    const colon = text.indexOf(":");
    if (colon > 0 && colon <= 26) {
      const key = text.slice(0, colon).trim();
      const val = text.slice(colon + 1).trim();
      rows.push(`
        <div class="noti-kv-row">
          <span class="noti-kv-key">${escapeHtml(key)}</span>
          <span class="noti-kv-val">${escapeHtml(val)}</span>
        </div>
      `);
    } else {
      rows.push(`<div class="noti-kv-plain">${escapeHtml(text)}</div>`);
    }
  }
  return `<div class="noti-drawer-inner">${rows.join("")}</div>`;
}

function getDayKey(ts) {
  const d = new Date(ts);
  if (isNaN(d.getTime())) return "unknown";
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function formatDayHeading(ts) {
  const d = new Date(ts);
  if (isNaN(d.getTime())) return "Gần đây";
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return "Hôm nay";
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (d.toDateString() === yest.toDateString()) return "Hôm qua";
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getFullYear()}`;
}

function formatClock(ts) {
  const d = new Date(ts);
  if (isNaN(d.getTime())) return "—";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function escapeHtml(s) {
  return String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
