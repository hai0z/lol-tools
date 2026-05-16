// Notifications: chronological list with kind filter + expand on click.

const filterKinds = new Set(["champ-select", "augment", "in-game", "post-game", "online", "system"]);

export function initNotifications(state, api) {
  document.querySelectorAll(".noti-kind").forEach((cb) => {
    cb.addEventListener("change", () => {
      if (cb.checked) filterKinds.add(cb.value);
      else filterKinds.delete(cb.value);
      renderNotifications(state);
    });
  });
  document.getElementById("noti-clear").addEventListener("click", async () => {
    if (!confirm("Xoá hết notifications?")) return;
    await api.clearNotifications();
    state.notifications = [];
    renderNotifications(state);
  });
}

export function renderNotifications(state) {
  const list = document.getElementById("noti-list");
  const countEl = document.getElementById("noti-count");
  list.innerHTML = "";

  const filtered = (state.notifications || []).filter((n) => filterKinds.has(n.kind));
  if (countEl) countEl.textContent = `(${filtered.length}/${state.notifications.length})`;

  if (filtered.length === 0) {
    const empty = document.createElement("li");
    empty.className = "text-center py-8 muted italic";
    empty.style.background = "transparent";
    empty.style.borderLeft = "none";
    empty.style.cursor = "default";
    empty.textContent = "Không có notification.";
    list.appendChild(empty);
    return;
  }

  for (const n of filtered) {
    const li = document.createElement("li");
    li.className = `noti-item kind-${n.kind}`;
    li.dataset.id = n.id;

    const row = document.createElement("div");
    row.className = "noti-row";
    row.innerHTML = `
      <span class="noti-title">${escapeHtml(n.title)}</span>
      <span class="noti-ts">${formatTs(n.ts)}</span>
    `;
    li.appendChild(row);

    if (n.summary) {
      const sum = document.createElement("div");
      sum.className = "noti-summary";
      sum.textContent = n.summary;
      li.appendChild(sum);
    }

    if (n.lines && n.lines.length > 0) {
      const lines = document.createElement("div");
      lines.className = "noti-lines";
      lines.textContent = n.lines.join("\n");
      li.appendChild(lines);
      li.addEventListener("click", () => li.classList.toggle("expanded"));
    }

    list.appendChild(li);
  }
}

function formatTs(ts) {
  const d = new Date(ts);
  const now = new Date();
  const same = d.toDateString() === now.toDateString();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  if (same) return `${hh}:${mm}`;
  return `${d.getDate()}/${d.getMonth() + 1} ${hh}:${mm}`;
}

function escapeHtml(s) {
  return String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
