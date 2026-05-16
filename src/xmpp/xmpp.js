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
  }

  #writeRaw(xml) {
    this.logger.log(`[xmpp >>] ${xml.slice(0, 200)}`);
    this.socket.write(xml);
  }

  connect() {
    return new Promise((resolve, reject) => {
      this.logger.log(`[xmpp] connecting to ${this.host}:${XMPP_PORT}`);
      const socket = tls.connect(
        {
          host: this.host,
          port: XMPP_PORT,
          servername: this.host,
        },
        () => {
          this.logger.log(`[xmpp] TLS connected`);
          this.#startHandshake().then(resolve, reject);
        },
      );

      socket.setEncoding("utf8");
      socket.on("data", (chunk) => this.#onData(chunk));
      socket.on("error", (err) => {
        this.logger.error(`[xmpp] socket error: ${err.message}`);
        this.emit("error", err);
      });
      socket.on("close", () => {
        this.logger.log(`[xmpp] socket closed`);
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
      const lolMatch = games.match(/<league_of_legends>([\s\S]*?)<\/league_of_legends>/);
      if (lolMatch) {
        const lolXml = lolMatch[1];
        const stMatch = lolXml.match(/<st>([^<]*)<\/st>/);
        const pMatch = lolXml.match(/<p>([\s\S]*?)<\/p>/);
        let detail = null;
        if (pMatch && pMatch[1]) {
          const decoded = pMatch[1]
            .replaceAll("&quot;", '"')
            .replaceAll("&amp;", "&")
            .replaceAll("&lt;", "<")
            .replaceAll("&gt;", ">")
            .replaceAll("&apos;", "'");
          try {
            detail = JSON.parse(decoded);
          } catch {
            detail = null;
          }
        }
        lol = {
          present: true,
          state: stMatch ? stMatch[1] : null,
          detail,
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
    // Send presence first so the server marks us as "available", then query.
    this.#writeRaw(`<presence/>`);
    await new Promise((r) => setTimeout(r, 200));

    const id = `roster_${this.iqCounter++}`;
    const promise = this.#expectIqResult(id);
    this.#writeRaw(`<iq id="${id}" type="get"><query xmlns="jabber:iq:roster"/></iq>`);
    const result = await promise;

    const items = [];
    const itemRe = /<item\b([^>]*)\/?>(?:([\s\S]*?)<\/item>)?/g;
    let m;
    while ((m = itemRe.exec(result)) !== null) {
      const itemAttrs = m[1];
      const jid = attr(`<item ${itemAttrs}>`, "jid");
      const name = attr(`<item ${itemAttrs}>`, "name");
      if (!jid) continue;
      items.push({
        jid,
        puuid: jid.split("@")[0],
        name: name || "",
      });
    }
    return items;
  }

  // Tell server we're available so it sends us initial presences for the roster.
  sendInitialPresence() {
    this.#writeRaw(`<presence/>`);
  }

  close() {
    try {
      this.#writeRaw(`</stream:stream>`);
    } catch {}
    try {
      this.socket?.end();
    } catch {}
  }
}
