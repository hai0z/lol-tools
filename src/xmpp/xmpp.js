import tls from "node:tls";
import { EventEmitter } from "node:events";
import { decodeJwtPayload } from "./rso.js";

// Affinity (from PAS) -> XMPP server hostname. Riot's official mapping
// (extracted from community reverse-engineering of Deceive/CrossPlatformPlaying):
// Riot has consolidated SEA/JP/KR/TW into a single 'asia' cluster fronted by jp1.
// As of 2026 the only verified-resolving hosts are jp1/euw1/na1.
const AFFINITY_TO_HOST = {
  asia: "jp1.chat.si.riotgames.com",
  sea1: "jp1.chat.si.riotgames.com",
  sea2: "jp1.chat.si.riotgames.com",
  sea3: "jp1.chat.si.riotgames.com",
  sea4: "jp1.chat.si.riotgames.com",
  jp1: "jp1.chat.si.riotgames.com",
  kr: "jp1.chat.si.riotgames.com",
  tw2: "jp1.chat.si.riotgames.com",
  europe: "euw1.chat.si.riotgames.com",
  eu: "euw1.chat.si.riotgames.com",
  na: "na1.chat.si.riotgames.com",
  americas: "na1.chat.si.riotgames.com",
};

const AFFINITY_TO_DOMAIN = {
  asia: "jp1.pvp.net",
  sea1: "jp1.pvp.net",
  sea2: "jp1.pvp.net",
  sea3: "jp1.pvp.net",
  sea4: "jp1.pvp.net",
  jp1: "jp1.pvp.net",
  kr: "jp1.pvp.net",
  tw2: "jp1.pvp.net",
  europe: "euw1.pvp.net",
  eu: "euw1.pvp.net",
  na: "na1.pvp.net",
  americas: "na1.pvp.net",
};

const XMPP_PORT = 5223;

function xmlEscape(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

// Lightweight stanza extractor: pulls complete top-level stanzas out of a
// buffered string. Returns { stanzas: string[], remainder: string }.
// Handles self-closing tags (<foo/>) and balanced open/close.
function extractStanzas(buf) {
  const stanzas = [];
  let i = 0;

  while (i < buf.length) {
    // Skip XML declaration & whitespace.
    while (i < buf.length && /\s/.test(buf[i])) i++;
    if (i >= buf.length) break;
    if (buf.startsWith("<?xml", i)) {
      const end = buf.indexOf("?>", i);
      if (end < 0) break;
      i = end + 2;
      continue;
    }
    if (buf[i] !== "<") break;

    // Look at the opening tag name.
    const tagStart = i;
    let j = i + 1;
    if (buf[j] === "/") {
      // standalone closing tag — treat as its own "stanza" (e.g. </stream:stream>)
      const end = buf.indexOf(">", j);
      if (end < 0) break;
      stanzas.push(buf.slice(tagStart, end + 1));
      i = end + 1;
      continue;
    }
    // read tag name
    let tagEnd = j;
    while (tagEnd < buf.length && !/[\s/>]/.test(buf[tagEnd])) tagEnd++;
    const tagName = buf.slice(j, tagEnd);

    // <stream:stream ... > opener has no closer in this stream, treat as one-shot.
    if (tagName === "stream:stream") {
      const end = buf.indexOf(">", tagEnd);
      if (end < 0) break;
      stanzas.push(buf.slice(tagStart, end + 1));
      i = end + 1;
      continue;
    }

    // Find end of opening tag.
    const openEnd = buf.indexOf(">", tagEnd);
    if (openEnd < 0) break;

    if (buf[openEnd - 1] === "/") {
      // self-closing
      stanzas.push(buf.slice(tagStart, openEnd + 1));
      i = openEnd + 1;
      continue;
    }

    // Need to find matching closing tag. Track nesting of same tagName.
    const closeTag = `</${tagName}>`;
    let depth = 1;
    let scan = openEnd + 1;
    let found = -1;
    while (scan < buf.length) {
      const nextOpen = buf.indexOf(`<${tagName}`, scan);
      const nextClose = buf.indexOf(closeTag, scan);
      if (nextClose < 0) break;
      if (nextOpen >= 0 && nextOpen < nextClose) {
        // could be self-closing nested — check
        const nextOpenEnd = buf.indexOf(">", nextOpen);
        if (nextOpenEnd < 0) break;
        if (buf[nextOpenEnd - 1] !== "/") depth++;
        scan = nextOpenEnd + 1;
      } else {
        depth--;
        if (depth === 0) {
          found = nextClose + closeTag.length;
          break;
        }
        scan = nextClose + closeTag.length;
      }
    }
    if (found < 0) break; // incomplete

    stanzas.push(buf.slice(tagStart, found));
    i = found;
  }

  return { stanzas, remainder: buf.slice(i) };
}

// Decode Riot XMPP <p> payload. Supports:
//   - plain JSON
//   - XML-entity-encoded JSON (&quot;, &#34;, &amp;, etc.)
//   - Base64 / Base64URL-encoded JSON (used by newer Riot XMPP presences)
export function decodePresencePayload(rawP) {
  if (!rawP || typeof rawP !== "string") return null;
  const trimmed = rawP.trim();
  if (!trimmed) return null;

  const tryJson = (str) => {
    try {
      let parsed = JSON.parse(str);
      // Riot sometimes double-encodes JSON as a JSON string: "\"{\\\"championId\\\":...}\""
      if (typeof parsed === "string") {
        parsed = JSON.parse(parsed);
      }
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch {
      return null;
    }
  };

  // 1. Direct JSON (object or JSON-encoded string)
  if (trimmed.startsWith("{") || trimmed.startsWith('"')) {
    const direct = tryJson(trimmed);
    if (direct) return direct;
  }

  // 2. XML-entity-decoded JSON (handle numeric entities + named entities)
  const unescapeXml = (s) =>
    s
      .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(parseInt(d, 10)))
      .replaceAll("&quot;", '"')
      .replaceAll("&apos;", "'")
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .replaceAll("&amp;", "&");

  const once = unescapeXml(trimmed);
  if (once.startsWith("{") || once.startsWith('"')) {
    const parsed = tryJson(once);
    if (parsed) return parsed;
    const twice = unescapeXml(once);
    const parsed2 = tryJson(twice);
    if (parsed2) return parsed2;
  }

  // 3. Base64 / Base64URL encoded JSON (either "{...}" or double-stringified "\"{...}\"")
  const compact = once.replace(/\s+/g, "");
  if (/^[A-Za-z0-9+/_=-]{8,}$/.test(compact)) {
    let b64 = compact.replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    try {
      const decodedStr = Buffer.from(b64, "base64").toString("utf8").trim();
      if (decodedStr.startsWith("{") || decodedStr.startsWith('"')) {
        const parsed = tryJson(decodedStr);
        if (parsed) return parsed;
      }
    } catch {}
  }

  return null;
}

// Crude attribute extractor: returns attr value or undefined.
function attr(xml, name) {
  const re = new RegExp(`\\b${name}=(?:"([^"]*)"|'([^']*)')`);
  const m = xml.match(re);
  return m ? (m[1] ?? m[2]) : undefined;
}

// Strip outer tag, returning inner XML/text.
function inner(xml) {
  const open = xml.indexOf(">") + 1;
  const close = xml.lastIndexOf("<");
  if (open <= 0 || close <= open) return "";
  return xml.slice(open, close);
}

export class RiotXmppClient extends EventEmitter {
  constructor({ accessToken, pasToken, logger = console }) {
    super();
    this.accessToken = accessToken;
    this.pasToken = pasToken;
    this.logger = logger;

    const pasPayload = decodeJwtPayload(pasToken);
    const desired = pasPayload["desired.affinity"];
    const affinity = pasPayload.affinity;
    const sub = pasPayload.sub;

    const host = AFFINITY_TO_HOST[desired] || AFFINITY_TO_HOST[affinity];
    const domain = AFFINITY_TO_DOMAIN[desired] || AFFINITY_TO_DOMAIN[affinity];
    if (!host) throw new Error(`Unknown XMPP host for affinity '${affinity}'/'${desired}'`);

    this.host = host;
    this.serverDomain = domain;
    this.affinity = affinity;
    this.desiredAffinity = desired || affinity;
    this.puuid = sub;
    this.jid = null;
    this.fullJid = null;
    this.socket = null;
    this.buffer = "";
    this.iqCounter = 1;
    this.iqHandlers = new Map();
    this.lastDataAt = 0;
    this._keepaliveTimer = null;
    this._pongTimer = null;
  }

  #writeRaw(xml) {
    if (!this.socket || this.socket.destroyed) {
      throw new Error("XMPP socket is closed");
    }
    this.logger.log(`[xmpp >>] ${xml.slice(0, 200)}`);
    this.socket.write(xml);
  }

  #startKeepalive() {
    this.#stopKeepalive();
    // Active XMPP ping every 45s: detects silent NAT / Wi-Fi / Windows sleep zombie sockets
    // within 20s and destroys them so Controller auto-reconnects cleanly.
    this._keepaliveTimer = setInterval(() => {
      if (!this.socket || this.socket.destroyed) {
        this.#stopKeepalive();
        return;
      }
      const pingSentAt = Date.now();
      const id = `ka_${this.iqCounter++}`;
      try {
        this.#writeRaw(`<iq type="get" id="${id}"><ping xmlns="urn:xmpp:ping"/></iq>`);
      } catch {
        this.close();
        return;
      }
      if (this._pongTimer) clearTimeout(this._pongTimer);
      this._pongTimer = setTimeout(() => {
        if (this.lastDataAt < pingSentAt) {
          this.logger.warn("[xmpp] keepalive ping timeout — destroying zombie socket");
          try { this.socket?.destroy(new Error("XMPP keepalive timeout")); } catch {}
        }
      }, 20_000);
    }, 45_000);
  }

  #stopKeepalive() {
    if (this._keepaliveTimer) {
      clearInterval(this._keepaliveTimer);
      this._keepaliveTimer = null;
    }
    if (this._pongTimer) {
      clearTimeout(this._pongTimer);
      this._pongTimer = null;
    }
  }

  connect() {
    return new Promise((resolve, reject) => {
      let settled = false;
      const doneOk = (v) => {
        if (settled) return;
        settled = true;
        clearTimeout(connectTimer);
        this.#startKeepalive();
        resolve(v);
      };
      const doneErr = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(connectTimer);
        this.#stopKeepalive();
        try { socket.destroy(); } catch {}
        reject(err);
      };

      const connectTimer = setTimeout(() => {
        doneErr(new Error("XMPP connect/handshake timeout (25s)"));
      }, 25_000);

      this.logger.log(`[xmpp] connecting to ${this.host}:${XMPP_PORT}`);
      const socket = tls.connect(
        {
          host: this.host,
          port: XMPP_PORT,
          servername: this.host,
        },
        () => {
          this.logger.log(`[xmpp] TLS connected`);
          try { socket.setKeepAlive(true, 30_000); } catch {}
          this.lastDataAt = Date.now();
          this.#startHandshake().then(doneOk, doneErr);
        },
      );

      socket.setEncoding("utf8");
      socket.on("data", (chunk) => {
        this.lastDataAt = Date.now();
        this.#onData(chunk);
      });
      socket.on("error", (err) => {
        this.logger.error(`[xmpp] socket error: ${err.message}`);
        this.#stopKeepalive();
        doneErr(err);
        this.emit("error", err);
      });
      socket.on("close", () => {
        this.logger.log(`[xmpp] socket closed`);
        this.#stopKeepalive();
        doneErr(new Error("XMPP socket closed before handshake finished"));
        this.emit("close");
      });

      this.socket = socket;
    });
  }

  #onData(chunk) {
    this.buffer += chunk;
    const { stanzas, remainder } = extractStanzas(this.buffer);
    this.buffer = remainder;
    for (const s of stanzas) {
      this.logger.log(`[xmpp <<] ${s.slice(0, 200)}`);
      this.#handleStanza(s);
    }
  }

  #pendingStreamHandler = null;
  #waitForOpenStream() {
    return new Promise((resolve, reject) => {
      this.#pendingStreamHandler = { resolve, reject };
      setTimeout(() => {
        if (this.#pendingStreamHandler) {
          this.#pendingStreamHandler.reject(new Error("stream:stream timeout"));
          this.#pendingStreamHandler = null;
        }
      }, 10000);
    });
  }

  #pendingFeaturesHandler = null;
  #waitForFeatures() {
    return new Promise((resolve, reject) => {
      this.#pendingFeaturesHandler = { resolve, reject };
      setTimeout(() => {
        if (this.#pendingFeaturesHandler) {
          this.#pendingFeaturesHandler.reject(new Error("stream:features timeout"));
          this.#pendingFeaturesHandler = null;
        }
      }, 10000);
    });
  }

  #pendingAuthHandler = null;
  #waitForAuthResult() {
    return new Promise((resolve, reject) => {
      this.#pendingAuthHandler = { resolve, reject };
      setTimeout(() => {
        if (this.#pendingAuthHandler) {
          this.#pendingAuthHandler.reject(new Error("auth result timeout"));
          this.#pendingAuthHandler = null;
        }
      }, 15000);
    });
  }

  async #startHandshake() {
    // Step 1: open stream
    this.#writeRaw(
      `<?xml version="1.0"?><stream:stream to="${this.serverDomain}" version="1.0" xmlns="jabber:client" xmlns:stream="http://etherx.jabber.org/streams">`,
    );
    await this.#waitForOpenStream();
    this.logger.log(`[xmpp] stream opened, serverDomain=${this.serverDomain}`);

    // Step 2: wait for stream:features (MUST contain SASL X-Riot-RSO-PAS)
    const features = await this.#waitForFeatures();
    if (!features.includes("X-Riot-RSO-PAS")) {
      throw new Error(`Server does not advertise X-Riot-RSO-PAS SASL: ${features.slice(0, 300)}`);
    }

    // Step 3: SASL auth
    const authPayload = `<rso_token>${xmlEscape(this.accessToken)}</rso_token><pas_token>${xmlEscape(this.pasToken)}</pas_token>`;
    this.#writeRaw(
      `<auth xmlns="urn:ietf:params:xml:ns:xmpp-sasl" mechanism="X-Riot-RSO-PAS">${authPayload}</auth>`,
    );
    const authResult = await this.#waitForAuthResult();
    if (!authResult.startsWith("<success")) {
      throw new Error(`SASL auth failed: ${authResult.slice(0, 200)}`);
    }
    this.logger.log(`[xmpp] SASL auth success`);

    // Step 4: re-open stream after auth (XMPP requires stream restart)
    this.#writeRaw(
      `<?xml version="1.0"?><stream:stream to="${this.serverDomain}" version="1.0" xmlns="jabber:client" xmlns:stream="http://etherx.jabber.org/streams">`,
    );
    await this.#waitForOpenStream();
    await this.#waitForFeatures();

    // Step 5: bind
    const bindId = `bind_${this.iqCounter++}`;
    const bindPromise = this.#expectIqResult(bindId);
    this.#writeRaw(
      `<iq id="${bindId}" type="set"><bind xmlns="urn:ietf:params:xml:ns:xmpp-bind"/></iq>`,
    );
    const bindResult = await bindPromise;
    const jidMatch = bindResult.match(/<jid>([^<]+)<\/jid>/);
    if (!jidMatch) throw new Error(`No JID in bind result: ${bindResult}`);
    this.fullJid = jidMatch[1];
    this.jid = this.fullJid.split("/")[0];
    this.logger.log(`[xmpp] bound as ${this.fullJid}`);

    // Step 6: session
    const sessId = `sess_${this.iqCounter++}`;
    const sessPromise = this.#expectIqResult(sessId);
    this.#writeRaw(
      `<iq id="${sessId}" type="set"><session xmlns="urn:ietf:params:xml:ns:xmpp-session"/></iq>`,
    );
    await sessPromise;
    this.logger.log(`[xmpp] session established`);

    this.emit("ready");
  }

  #handleStanza(s) {
    if (s.startsWith("<stream:stream")) {
      if (this.#pendingStreamHandler) {
        this.#pendingStreamHandler.resolve(s);
        this.#pendingStreamHandler = null;
      }
      return;
    }
    if (s.startsWith("<stream:features")) {
      if (this.#pendingFeaturesHandler) {
        this.#pendingFeaturesHandler.resolve(s);
        this.#pendingFeaturesHandler = null;
      }
      return;
    }
    if (s.startsWith("<success") || s.startsWith("<failure")) {
      if (this.#pendingAuthHandler) {
        this.#pendingAuthHandler.resolve(s);
        this.#pendingAuthHandler = null;
      }
      return;
    }
    if (s.startsWith("<iq")) {
      const id = attr(s, "id");
      if (id && this.iqHandlers.has(id)) {
        const handler = this.iqHandlers.get(id);
        this.iqHandlers.delete(id);
        handler(s);
      }
      return;
    }
    if (s.startsWith("<presence")) {
      this.emit("presence", this.#parsePresence(s));
      return;
    }
    if (s.startsWith("<message")) {
      this.emit("message", s);
      return;
    }
  }

  #expectIqResult(id) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.iqHandlers.delete(id);
        reject(new Error(`IQ ${id} timeout`));
      }, 15000);
      this.iqHandlers.set(id, (xml) => {
        clearTimeout(timer);
        const type = attr(xml, "type");
        if (type === "error") reject(new Error(`IQ ${id} error: ${xml.slice(0, 300)}`));
        else resolve(xml);
      });
    });
  }

  #parsePresence(s) {
    const from = attr(s, "from") || "";
    const type = attr(s, "type") || "available";
    const showMatch = s.match(/<show>([^<]+)<\/show>/);
    const statusMatch = s.match(/<status>([^<]*)<\/status>/);
    const gameMatch = s.match(/<games>([\s\S]*?)<\/games>/);

    // Parse <games><league_of_legends>...</league_of_legends></games>.
    // The <p>...</p> inside contains a JSON blob with rich detail (champion,
    // queue, rank, party info). It is HTML-entity-encoded inside the XML.
    let lol = null;
    if (gameMatch) {
      const games = gameMatch[1];
      const lolMatch = games.match(/<league_of_legends\b[^>]*>([\s\S]*?)<\/league_of_legends>/);
      if (lolMatch) {
        const lolXml = lolMatch[1];
        const stMatch = lolXml.match(/<st\b[^>]*>([^<]*)<\/st>/);
        const pMatch = lolXml.match(/<p\b[^>]*>([\s\S]*?)<\/p>/);
        const rawP = pMatch && pMatch[1] ? pMatch[1] : null;
        const detail = decodePresencePayload(rawP);
        lol = {
          present: true,
          state: stMatch ? stMatch[1] : null,
          detail,
          rawP,
          raw: lolXml,
        };
      }
    }

    return {
      from,
      jid: from.split("/")[0],
      puuid: from.split("@")[0],
      type,
      show: showMatch ? showMatch[1] : null,
      status: statusMatch ? statusMatch[1] : null,
      lol,
      raw: s,
    };
  }

  async fetchRoster() {
    // Riot server returns 503 if we query roster before sending initial presence.
    // Send an OFFLINE/stealth presence so the server activates our session and
    // streams friend presences WITHOUT ever broadcasting us as Online (preserves Deceive!).
    this.#writeRaw(`<presence><show>offline</show></presence>`);
    await new Promise((r) => setTimeout(r, 200));

    const queryRoster = async (xmlns) => {
      const id = `roster_${this.iqCounter++}`;
      const promise = this.#expectIqResult(id);
      this.#writeRaw(`<iq id="${id}" type="get"><query xmlns="${xmlns}"/></iq>`);
      return promise;
    };

    let result = "";
    try {
      result = await queryRoster("jabber:iq:riotgames:roster");
    } catch {
      result = await queryRoster("jabber:iq:roster");
    }

    const unescapeXml = (s) =>
      String(s || "")
        .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
        .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(parseInt(d, 10)))
        .replaceAll("&quot;", '"')
        .replaceAll("&apos;", "'")
        .replaceAll("&lt;", "<")
        .replaceAll("&gt;", ">")
        .replaceAll("&amp;", "&");

    const items = [];
    const itemRe = /<item\b([^>]*?)(?:\/>|>([\s\S]*?)<\/item>)/g;
    let m;
    while ((m = itemRe.exec(result)) !== null) {
      const itemAttrs = m[1] || "";
      const itemBody = m[2] || "";
      const itemOpen = `<item ${itemAttrs}>`;
      const jid = attr(itemOpen, "jid");
      const puuid = attr(itemOpen, "puuid") || (jid ? jid.split("@")[0] : "");
      if (!puuid) continue;

      let gameName = "";
      let tagLine = "";
      const idTagMatch = itemBody.match(/<id\b[^>]*>/);
      if (idTagMatch) {
        gameName = unescapeXml(attr(idTagMatch[0], "name") || "");
        tagLine = unescapeXml(attr(idTagMatch[0], "tagline") || "");
      }
      if (!gameName) {
        const rawName = unescapeXml(attr(itemOpen, "name") || "");
        if (rawName.includes("#")) {
          const idx = rawName.indexOf("#");
          gameName = rawName.slice(0, idx);
          tagLine = rawName.slice(idx + 1);
        } else {
          gameName = rawName;
        }
      }

      items.push({
        jid: jid || `${puuid}@${this.serverDomain}`,
        puuid,
        gameName,
        tagLine,
        name: tagLine ? `${gameName}#${tagLine}` : gameName,
      });
    }
    return items;
  }

  // Tell server we're listening (stealth offline presence so we never appear online to friends).
  sendInitialPresence() {
    this.#writeRaw(`<presence><show>offline</show></presence>`);
  }

  close() {
    this.#stopKeepalive();
    try {
      if (this.socket && !this.socket.destroyed) {
        this.#writeRaw(`</stream:stream>`);
      }
    } catch {}
    try {
      this.socket?.end();
    } catch {}
    try {
      this.socket?.destroy();
    } catch {}
  }
}
