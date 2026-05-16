// Helpers to rank a friend within their team across multiple metrics
// and to render a compact team table for Telegram.

function kdaRatio(p) {
  const d = p.deaths || 0;
  return d === 0 ? p.kills + p.assists + 999 : (p.kills + p.assists) / d;
}

const METRICS = [
  { key: "dmg", label: "Sát thương", value: (p) => p.totalDamageDealtToChampions || 0 },
  { key: "kda", label: "KDA",        value: (p) => kdaRatio(p) },
  { key: "gold", label: "Vàng",      value: (p) => p.goldEarned || 0 },
  { key: "taken", label: "Trâu",     value: (p) => p.totalDamageTaken || 0 },
];

// Returns { dmg: {rank, total}, kda: {...}, gold: {...}, taken: {...} } for
// the friend's position within their own team.
export function rankInTeam(participants, friendPuuid) {
  const friend = participants.find((p) => p.puuid === friendPuuid);
  if (!friend) return null;
  const team = participants.filter((p) => p.teamId === friend.teamId);
  const out = {};
  for (const m of METRICS) {
    const scored = team
      .map((p) => ({ puuid: p.puuid, score: m.value(p) }))
      .sort((a, b) => b.score - a.score);
    const idx = scored.findIndex((x) => x.puuid === friendPuuid);
    out[m.key] = { rank: idx + 1, total: scored.length, label: m.label };
  }
  return out;
}

// Renders the friend's team (5 players) as compact HTML lines for Telegram.
// `friendPuuid` is highlighted with a marker.
export function renderTeamTable(participants, friendPuuid) {
  const friend = participants.find((p) => p.puuid === friendPuuid);
  if (!friend) return null;
  const team = participants
    .filter((p) => p.teamId === friend.teamId)
    .sort((a, b) => (b.totalDamageDealtToChampions || 0) - (a.totalDamageDealtToChampions || 0));
  const fmt = (n) => new Intl.NumberFormat("en-US").format(n || 0);

  const lines = team.map((p) => {
    const mark = p.puuid === friendPuuid ? "👉" : "  ";
    const champ = p.championName.padEnd(13).slice(0, 13);
    const kda = `${p.kills}/${p.deaths}/${p.assists}`;
    return `${mark} <code>${champ}</code> ${kda}  ${fmt(p.totalDamageDealtToChampions)}`;
  });
  return lines.join("\n");
}
