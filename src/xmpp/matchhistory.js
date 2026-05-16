// Cloud match-history-query endpoint used by the LoL client.
// Discovered by inspecting LeagueClient logs:
//   https://apse1-red.pp.sgp.pvp.net/match-history-query/v1/products/lol/...
//
// Region -> edge hostname mapping (partial, only SEA verified so far).
const REGION_EDGE = {
  // Asia/SEA
  vn2: "apse1-red.pp.sgp.pvp.net",
  sg2: "apse1-red.pp.sgp.pvp.net",
  th2: "apse1-red.pp.sgp.pvp.net",
  ph2: "apse1-red.pp.sgp.pvp.net",
  tw2: "apse1-red.pp.sgp.pvp.net",
  // Japan/Korea may use the same SEA edge or a JP-specific one — fallback to apse1.
  jp1: "apse1-red.pp.sgp.pvp.net",
  kr: "apse1-red.pp.sgp.pvp.net",
  // Europe/Americas not yet verified.
};

function edgeFor(platformId) {
  const k = String(platformId || "").toLowerCase();
  return REGION_EDGE[k] || REGION_EDGE.vn2;
}

export class MatchHistoryClient {
  constructor({ accessToken, entitlementsToken, platformId = "vn2", logger = console }) {
    this.accessToken = accessToken;
    this.entitlementsToken = entitlementsToken;
    this.host = edgeFor(platformId);
    this.logger = logger;
  }

  #headers() {
    return {
      Authorization: `Bearer ${this.accessToken}`,
      "X-Riot-Entitlements-JWT": this.entitlementsToken,
      Accept: "application/json",
      "User-Agent": "LeagueOfLegendsClient/15.10",
    };
  }

  // Returns array of summary entries: [{ metadata, json }]. Most recent first.
  async getSummaryByPuuid(puuid, count = 5) {
    const url = `https://${this.host}/match-history-query/v1/products/lol/player/${puuid}/SUMMARY?count=${count}`;
    const res = await fetch(url, { headers: this.#headers() });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`Summary fetch failed: ${res.status} — ${body.slice(0, 200)}`);
    }
    const j = await res.json();
    return j.games || [];
  }

  // Returns full match details. matchId format: "VN2_1391927015"
  async getDetailsByMatchId(matchId) {
    const url = `https://${this.host}/match-history-query/v1/products/lol/${matchId}/DETAILS`;
    const res = await fetch(url, { headers: this.#headers() });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`Details fetch failed: ${res.status} — ${body.slice(0, 200)}`);
    }
    return res.json();
  }
}

// Extract participant by puuid from a SUMMARY entry. Note: SUMMARY already
// contains per-participant stats in game.json.participants — no extra DETAILS
// call needed for KDA/damage.
export function extractParticipant(summaryEntry, puuid) {
  const participants = summaryEntry?.json?.participants;
  if (!Array.isArray(participants)) return null;
  return participants.find((p) => p.puuid === puuid) || null;
}

// Did this match end within the last N seconds?
export function isRecentlyFinished(summaryEntry, maxAgeSeconds = 300) {
  const ts = Number(summaryEntry?.metadata?.timestamp);
  if (!ts) return false;
  const ageSec = (Date.now() - ts) / 1000;
  return ageSec >= 0 && ageSec <= maxAgeSeconds;
}
