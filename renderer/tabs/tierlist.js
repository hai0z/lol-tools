// Tier list tab: dense filterable champion table.

const TIER_LABEL = { 1: "S", 2: "A", 3: "B", 4: "C", 5: "D" };
let filterText = "";

export function initTierList(state) {
  const search = document.getElementById("tier-search");
  if (search) {
    search.addEventListener("input", (e) => {
      filterText = e.target.value.toLowerCase();
      renderTierList(state);
    });
  }
}

export function renderTierList(state) {
  const tbody = document.getElementById("tier-table-body");
  tbody.innerHTML = "";

  const filtered = filterText
    ? state.tierList.filter((c) => c.name.toLowerCase().includes(filterText))
    : state.tierList;

  for (const c of filtered) {
    const tierName = TIER_LABEL[c.tier] || "?";
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="tier-col-tier text-center"><span class="tier-cell tier-${tierName}">${tierName}</span></td>
      <td class="tier-col-name font-medium">${escapeHtml(c.name)}</td>
      <td class="tier-col-num text-right">${(c.winRate * 100).toFixed(1)}%</td>
      <td class="tier-col-num text-right muted">${(c.pickRate * 100).toFixed(2)}%</td>
      <td class="tier-col-num text-right muted">${c.games.toLocaleString()}</td>
    `;
    tbody.appendChild(tr);
  }

  if (filtered.length === 0) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td colspan="5" class="text-center py-8 muted italic">${
      state.tierList.length === 0 ? "Đang tải tier list…" : "Không có champion match filter."
    }</td>`;
    tbody.appendChild(tr);
  }
}

function escapeHtml(s) {
  return String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
