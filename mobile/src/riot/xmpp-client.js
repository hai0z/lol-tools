import { Buffer } from "buffer";
import { decodeJwtPayload } from "./rso.js";

// Lazy-load react-native-tcp-socket so the app still renders a helpful Vietnamese
// notice if someone opens it inside Expo Go instead of an iOS native build.
let TcpSocket = null;
try {
  // eslint-disable-next-line global-require
  const mod = require("react-native-tcp-socket");
  TcpSocket = mod?.default || mod;
} catch {
  TcpSocket = null;
}

export function isNativeTlsAvailable() {
  return Boolean(TcpSocket && typeof TcpSocket.connectTLS === "function");
}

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
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function unescapeXml(s) {
  return String(s || "")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(parseInt(d, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function attr(xml, name) {
  const re = new RegExp(`\\b${name}=(?:"([^"]*)"|'([^']*)')`);
  const m = xml.match(re);
  return m ? (m[1] ?? m[2]) : undefined;
}

export function extractStanzas(buf) {
  const stanzas = [];
  let i = 0;

  while (i < buf.length) {
    while (i < buf.length && /\s/.test(buf[i])) i++;
    if (i >= buf.length) break;
    if (buf.startsWith("<?xml", i)) {
      const end = buf.indexOf("?>", i);
      if (end < 0) break;
      i = end + 2;
      continue;
    }
    if (buf[i] !== "<") break;

    const tagStart = i;
    const j = i + 1;
    if (buf[j] === "/") {
      const end = buf.indexOf(">", j);
      if (end < 0) break;
      stanzas.push(buf.slice(tagStart, end + 1));
      i = end + 1;
      continue;
    }

    let tagEnd = j;
    while (tagEnd < buf.length && !/[\s/>]/.test(buf[tagEnd])) tagEnd++;
    const tagName = buf.slice(j, tagEnd);

    if (tagName === "stream:stream") {
      const end = buf.indexOf(">", tagEnd);
      if (end < 0) break;
      stanzas.push(buf.slice(tagStart, end + 1));
      i = end + 1;
      continue;
    }

    const openEnd = buf.indexOf(">", tagEnd);
    if (openEnd < 0) break;

    if (buf[openEnd - 1] === "/") {
      stanzas.push(buf.slice(tagStart, openEnd + 1));
      i = openEnd + 1;
      continue;
    }

    const closeTag = `</${tagName}>`;
    let depth = 1;
    let scan = openEnd + 1;
    let found = -1;
    while (scan < buf.length) {
      const nextOpen = buf.indexOf(`<${tagName}`, scan);
      const nextClose = buf.indexOf(closeTag, scan);
      if (nextClose < 0) break;
      if (nextOpen >= 0 && nextOpen < nextClose) {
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
    if (found < 0) break;

    stanzas.push(buf.slice(tagStart, found));
    i = found;
  }

  return { stanzas, remainder: buf.slice(i) };
}

export function decodePresencePayload(rawP) {
  if (!rawP || typeof rawP !== "string") return null;
  const trimmed = rawP.trim();
  if (!trimmed) return null;

  const tryJson = (str) => {
    try {
      let parsed = JSON.parse(str);
      if (typeof parsed === "string") parsed = JSON.parse(parsed);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch {
      return null;
    }
  };

  if (trimmed.startsWith("{") || trimmed.startsWith('"')) {
    const direct = tryJson(trimmed);
    if (direct) return direct;
  }

  const once = unescapeXml(trimmed);
  if (once.startsWith("{") || once.startsWith('"')) {
    const parsed = tryJson(once);
    if (parsed) return parsed;
    const parsed2 = tryJson(unescapeXml(once));
    if (parsed2) return parsed2;
  }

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

function parseRiotTimestamp(raw) {
  if (!raw || typeof raw !== "string") return Date.now();
  const s = raw.trim();
  if (!s) return Date.now();
  // Riot often sends "2026-12-04 03:50:00.123" (UTC without T/Z) or ISO-8601
  let iso = s;
  if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}/.test(s)) {
    iso = s.replace(/\s+/, "T");
    if (!/[zZ]|[+-]\d{2}:?\d{2}$/.test(iso)) iso += "Z";
  }
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : Date.now();
}

export function parseMessageStanza(s, selfPuuid = null) {
  if (!s || typeof s !== "string" || !s.startsWith("<message")) return null;
  const openEnd = s.indexOf(">");
  if (openEnd < 0) return null;
  const openTag = s.slice(0, openEnd + 1);

  const type = (attr(openTag, "type") || "chat").toLowerCase();
  if (type === "error" || type === "groupchat") return null;

  const bodyMatch = s.match(/<body\b[^>]*>([\s\S]*?)<\/body>/);
  if (!bodyMatch) return null;
  const body = unescapeXml(bodyMatch[1]);
  if (!body || !body.trim()) return null;

  const from = attr(openTag, "from") || "";
  const to = attr(openTag, "to") || "";
  const fromBare = from.split("/")[0];
  const toBare = to.split("/")[0];
  const fromPuuid = fromBare.split("@")[0];
  const toPuuid = toBare.split("@")[0];
  if (!fromPuuid && !toPuuid) return null;

  const isOut = Boolean(selfPuuid && fromPuuid === selfPuuid && toPuuid && toPuuid !== selfPuuid);
  const peerPuuid = isOut ? toPuuid : fromPuuid;
  const peerJid = isOut ? toBare : fromBare;
  if (!peerPuuid) return null;

  const delayMatch = s.match(/<delay\b[^>]*>/);
  const rawStamp =
    attr(openTag, "stamp") ||
    (delayMatch ? attr(delayMatch[0], "stamp") : null) ||
    null;

  const id =
    attr(openTag, "id") ||
    `${peerPuuid}_${isOut ? "out" : "in"}_${parseRiotTimestamp(rawStamp)}_${body.length}`;

  return {
    id,
    peerPuuid,
    peerJid,
    from: fromBare,
    to: toBare,
    direction: isOut ? "out" : "in",
    body,
    ts: parseRiotTimestamp(rawStamp),
  };
}

// Standalone React Native Riot XMPP Client over native iOS TLS (react-native-tcp-socket).
// - Uses FIFO handshake queues so iOS GCDAsyncSocket coalescing <stream:stream> and
//   <stream:features> into a single TCP chunk NEVER drops <stream:features>!
// - Always advertises <presence><show>offline</show></presence> (100% stealth).
export class MobileRiotXmppClient {
  constructor({
    accessToken,
    pasToken,
    onPresence,
    onMessage,
    onReady,
    onClose,
    onError,
    onSelfPlayingElsewhere,
  }) {
    this.accessToken = accessToken;
    this.pasToken = pasToken;
    this.onPresence = onPresence || (() => {});
    this.onMessage = onMessage || (() => {});
    this.onReady = onReady || (() => {});
    this.onClose = onClose || (() => {});
    this.onError = onError || (() => {});
    this.onSelfPlayingElsewhere = onSelfPlayingElsewhere || (() => {});

    const pasPayload = decodeJwtPayload(pasToken);
    const desired = pasPayload["desired.affinity"];
    const affinity = pasPayload.affinity;
    this.puuid = pasPayload.sub || null;

    const host = AFFINITY_TO_HOST[desired] || AFFINITY_TO_HOST[affinity] || "jp1.chat.si.riotgames.com";
    const domain = AFFINITY_TO_DOMAIN[desired] || AFFINITY_TO_DOMAIN[affinity] || "jp1.pvp.net";

    this.host = host;
    this.serverDomain = domain;
    this.affinity = affinity;
    this.socket = null;
    this.buffer = "";
    this.iqCounter = 1;
    this.iqHandlers = new Map();
    this.jid = null;
    this.fullJid = null;
    this.closed = false;
    this.lastDataAt = 0;
    this._keepaliveTimer = null;
    this._pongTimer = null;

    // Buffered FIFO queues + waiters prevent ANY async microtask race when
    // iOS GCDAsyncSocket delivers multiple XML stanzas in one TCP read event!
    this._queuedStreams = [];
    this._queuedFeatures = [];
    this._queuedAuths = [];
    this._pendingStreamHandler = null;
    this._pendingFeaturesHandler = null;
    this._pendingAuthHandler = null;
  }

  _writeRaw(xml) {
    if (!this.socket || this.closed) {
      throw new Error("XMPP socket is closed");
    }
    this.socket.write(xml, "utf8");
  }

  _startKeepalive() {
    this._stopKeepalive();
    this._keepaliveTimer = setInterval(() => {
      if (!this.socket || this.closed) {
        this._stopKeepalive();
        return;
      }
      const sentAt = Date.now();
      const id = `ka_${this.iqCounter++}`;
      try {
        this._writeRaw(`<iq type="get" id="${id}"><ping xmlns="urn:xmpp:ping"/></iq>`);
      } catch {
        this.close();
        return;
      }
      if (this._pongTimer) clearTimeout(this._pongTimer);
      this._pongTimer = setTimeout(() => {
        if (this.lastDataAt < sentAt) {
          this.close();
        }
      }, 18_000);
    }, 45_000);
  }

  _stopKeepalive() {
    if (this._keepaliveTimer) {
      clearInterval(this._keepaliveTimer);
      this._keepaliveTimer = null;
    }
    if (this._pongTimer) {
      clearTimeout(this._pongTimer);
      this._pongTimer = null;
    }
  }

  _rejectAllWaiters(err) {
    for (const key of ["_pendingStreamHandler", "_pendingFeaturesHandler", "_pendingAuthHandler"]) {
      const h = this[key];
      if (h) {
        clearTimeout(h.timer);
        this[key] = null;
        try {
          h.reject(err);
        } catch {}
      }
    }
    for (const [id, entry] of this.iqHandlers.entries()) {
      clearTimeout(entry.timer);
      this.iqHandlers.delete(id);
      try {
        entry.reject(err);
      } catch {}
    }
  }

  connect() {
    if (!isNativeTlsAvailable()) {
      return Promise.reject(
        new Error(
          "Expo Go không hỗ trợ raw TLS socket (cổng 5223). Cần cài file LoLTracker-unsigned.ipa.",
        ),
      );
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      const doneOk = (v) => {
        if (settled) return;
        settled = true;
        clearTimeout(connectTimer);
        this._startKeepalive();
        resolve(v);
      };
      const doneErr = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(connectTimer);
        this._stopKeepalive();
        this.close();
        reject(err);
      };

      const connectTimer = setTimeout(() => {
        doneErr(new Error("Quá thời gian kết nối Riot XMPP (20s)"));
      }, 20_000);

      const socket = TcpSocket.connectTLS(
        {
          host: this.host,
          port: XMPP_PORT,
          servername: this.host,
          rejectUnauthorized: true,
          connectTimeout: 10_000,
        },
        () => {
          this.lastDataAt = Date.now();
          try {
            socket.setNoDelay(true);
          } catch {}
          try {
            socket.setKeepAlive(true, 30_000);
          } catch {}
          this._startHandshake().then(doneOk, doneErr);
        },
      );

      socket.on("data", (chunk) => {
        this.lastDataAt = Date.now();
        const text = typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
        this._onData(text);
      });

      socket.on("error", (err) => {
        const errorObj = err instanceof Error ? err : new Error(String(err || "Socket error"));
        this._stopKeepalive();
        this._rejectAllWaiters(errorObj);
        doneErr(errorObj);
        if (!this.closed) this.onError(errorObj);
      });

      socket.on("close", () => {
        const closeErr = new Error("Kết nối Riot XMPP đã đóng");
        this._stopKeepalive();
        this._rejectAllWaiters(closeErr);
        doneErr(closeErr);
        if (!this.closed) {
          this.closed = true;
          this.onClose();
        }
      });

      this.socket = socket;
    });
  }

  _onData(chunk) {
    this.buffer += chunk;
    const { stanzas, remainder } = extractStanzas(this.buffer);
    this.buffer = remainder;
    for (const s of stanzas) {
      this._handleStanza(s);
    }
  }

  _waitFromQueue(queueName, handlerKey, label, timeoutMs) {
    const queue = this[queueName];
    if (queue.length > 0) {
      return Promise.resolve(queue.shift());
    }
    if (this.closed) {
      return Promise.reject(new Error(`${label}: socket closed`));
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this[handlerKey] && this[handlerKey].timer === timer) {
          this[handlerKey] = null;
          reject(new Error(`${label} timeout`));
        }
      }, timeoutMs);
      this[handlerKey] = {
        timer,
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      };
    });
  }

  _pushToQueueOrResolve(queueName, handlerKey, stanza) {
    const h = this[handlerKey];
    if (h) {
      this[handlerKey] = null;
      h.resolve(stanza);
    } else {
      this[queueName].push(stanza);
    }
  }

  _waitForOpenStream() {
    return this._waitFromQueue("_queuedStreams", "_pendingStreamHandler", "stream:stream", 10_000);
  }

  _waitForFeatures() {
    return this._waitFromQueue("_queuedFeatures", "_pendingFeaturesHandler", "stream:features", 10_000);
  }

  _waitForAuthResult() {
    return this._waitFromQueue("_queuedAuths", "_pendingAuthHandler", "XMPP auth", 12_000);
  }

  async _startHandshake() {
    // Round 1: open stream + receive <stream:stream> and <stream:features>
    this._writeRaw(
      `<?xml version="1.0"?><stream:stream to="${this.serverDomain}" version="1.0" xmlns="jabber:client" xmlns:stream="http://etherx.jabber.org/streams">`,
    );
    await this._waitForOpenStream();

    const features = await this._waitForFeatures();
    if (!features.includes("X-Riot-RSO-PAS")) {
      throw new Error("Server Riot không hỗ trợ SASL X-Riot-RSO-PAS");
    }

    // Round 2: SASL X-Riot-RSO-PAS authentication
    const authPayload = `<rso_token>${xmlEscape(this.accessToken)}</rso_token><pas_token>${xmlEscape(this.pasToken)}</pas_token>`;
    this._writeRaw(
      `<auth xmlns="urn:ietf:params:xml:ns:xmpp-sasl" mechanism="X-Riot-RSO-PAS">${authPayload}</auth>`,
    );
    const authResult = await this._waitForAuthResult();
    if (!authResult.startsWith("<success")) {
      const err = new Error("Xác thực Riot XMPP thất bại (token đã hết hạn)");
      err.isAuthError = true;
      throw err;
    }

    // Round 3: re-open post-SASL stream + features
    this._writeRaw(
      `<?xml version="1.0"?><stream:stream to="${this.serverDomain}" version="1.0" xmlns="jabber:client" xmlns:stream="http://etherx.jabber.org/streams">`,
    );
    await this._waitForOpenStream();
    await this._waitForFeatures();

    // Round 4: bind resource + establish session
    const bindId = `bind_${this.iqCounter++}`;
    const bindPromise = this._expectIqResult(bindId);
    this._writeRaw(`<iq id="${bindId}" type="set"><bind xmlns="urn:ietf:params:xml:ns:xmpp-bind"/></iq>`);
    const bindResult = await bindPromise;
    const jidMatch = bindResult.match(/<jid>([^<]+)<\/jid>/);
    if (!jidMatch) throw new Error("Không nhận được JID từ Riot");
    this.fullJid = jidMatch[1];
    this.jid = this.fullJid.split("/")[0];

    const sessId = `sess_${this.iqCounter++}`;
    const sessPromise = this._expectIqResult(sessId);
    this._writeRaw(`<iq id="${sessId}" type="set"><session xmlns="urn:ietf:params:xml:ns:xmpp-session"/></iq>`);
    await sessPromise;

    this.onReady();
  }

  _handleStanza(s) {
    if (s.startsWith("<stream:error")) {
      const err = new Error(`Riot stream error: ${s.slice(0, 140)}`);
      this._rejectAllWaiters(err);
      return;
    }
    if (s.startsWith("<stream:stream")) {
      this._pushToQueueOrResolve("_queuedStreams", "_pendingStreamHandler", s);
      return;
    }
    if (s.startsWith("<stream:features")) {
      this._pushToQueueOrResolve("_queuedFeatures", "_pendingFeaturesHandler", s);
      return;
    }
    if (s.startsWith("<success") || s.startsWith("<failure")) {
      this._pushToQueueOrResolve("_queuedAuths", "_pendingAuthHandler", s);
      return;
    }
    if (s.startsWith("<iq")) {
      const id = attr(s, "id");
      if (id && this.iqHandlers.has(id)) {
        const entry = this.iqHandlers.get(id);
        clearTimeout(entry.timer);
        this.iqHandlers.delete(id);
        entry.handle(s);
      }
      return;
    }
    if (s.startsWith("<message")) {
      const parsed = parseMessageStanza(s, this.puuid);
      if (parsed) {
        this.onMessage(parsed);
      }
      return;
    }
    if (s.startsWith("<presence")) {
      const parsed = this._parsePresence(s);
      // VAN 185 safety check: detect if YOUR OWN account is running LoL on PC!
      if (
        this.puuid &&
        parsed.puuid === this.puuid &&
        parsed.from &&
        parsed.from !== this.fullJid &&
        parsed.lol &&
        (parsed.lol.state === "chat" || parsed.lol.state === "away" || parsed.lol.state === "dnd")
      ) {
        this.onSelfPlayingElsewhere(parsed);
      }
      this.onPresence(parsed);
    }
  }

  _expectIqResult(id) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.iqHandlers.delete(id);
        reject(new Error(`IQ ${id} timeout`));
      }, 12_000);
      this.iqHandlers.set(id, {
        timer,
        reject,
        handle: (xml) => {
          const type = attr(xml, "type");
          if (type === "error") reject(new Error(`IQ ${id} error`));
          else resolve(xml);
        },
      });
    });
  }

  _parsePresence(s) {
    const from = attr(s, "from") || "";
    const type = attr(s, "type") || "available";
    const showMatch = s.match(/<show>([^<]+)<\/show>/);
    const statusMatch = s.match(/<status>([^<]*)<\/status>/);
    const gameMatch = s.match(/<games>([\s\S]*?)<\/games>/);

    const gamesMap = {};
    if (gameMatch) {
      const gamesXml = gameMatch[1];
      const knownTags = [
        "league_of_legends",
        "tft",
        "valorant",
        "wild_rift",
        "bacon",
        "keystone",
        "riot_mobile",
      ];
      for (const tag of knownTags) {
        const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`);
        const m = gamesXml.match(re);
        if (!m) continue;
        const inner = m[1];
        const stMatch = inner.match(/<st\b[^>]*>([^<]*)<\/st>/);
        const pMatch = inner.match(/<p\b[^>]*>([\s\S]*?)<\/p>/);
        const rawP = pMatch && pMatch[1] ? pMatch[1] : null;
        const detail = decodePresencePayload(rawP);
        gamesMap[tag] = {
          present: true,
          state: stMatch ? stMatch[1] : null,
          detail,
          rawP,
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
      lol: gamesMap.league_of_legends || null,
      games: gamesMap,
    };
  }

  async fetchRoster() {
    // Send stealth offline presence first so Riot activates presence streaming
    // WITHOUT ever making you appear Online to friends.
    this._writeRaw(`<presence><show>offline</show></presence>`);

    const queryRoster = async (xmlns) => {
      const id = `roster_${this.iqCounter++}`;
      const promise = this._expectIqResult(id);
      this._writeRaw(`<iq id="${id}" type="get"><query xmlns="${xmlns}"/></iq>`);
      return promise;
    };

    let result = "";
    try {
      result = await queryRoster("jabber:iq:riotgames:roster");
    } catch {
      result = await queryRoster("jabber:iq:roster");
    }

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
        puuid,
        jid: jid ? jid.split("/")[0] : `${puuid}@${this.serverDomain}`,
        gameName,
        tagLine,
        label: tagLine ? `${gameName}#${tagLine}` : gameName,
      });
    }
    return items;
  }

  sendMessage(toJidOrPuuid, rawText) {
    const body = String(rawText || "").trim();
    if (!body) throw new Error("Nội dung tin nhắn trống");
    if (!this.socket || this.closed) {
      throw new Error("Chưa kết nối Riot XMPP để gửi tin nhắn");
    }
    const rawTarget = String(toJidOrPuuid || "").trim();
    if (!rawTarget) throw new Error("Thiếu địa chỉ người nhận");
    const bareJid = rawTarget.includes("@")
      ? rawTarget.split("/")[0]
      : `${rawTarget}@${this.serverDomain}`;
    const peerPuuid = bareJid.split("@")[0];
    const id = `msg_${Date.now()}_${this.iqCounter++}`;

    this._writeRaw(
      `<message id="${id}" to="${xmlEscape(bareJid)}" type="chat"><body>${xmlEscape(body)}</body></message>`,
    );

    return {
      id,
      peerPuuid,
      peerJid: bareJid,
      from: this.jid || (this.puuid ? `${this.puuid}@${this.serverDomain}` : ""),
      to: bareJid,
      direction: "out",
      body,
      ts: Date.now(),
    };
  }

  async fetchArchive(peerJidOrPuuid) {
    if (!this.socket || this.closed || !peerJidOrPuuid) return [];
    const rawTarget = String(peerJidOrPuuid).trim();
    const bareJid = rawTarget.includes("@")
      ? rawTarget.split("/")[0]
      : `${rawTarget}@${this.serverDomain}`;
    const id = `arch_${this.iqCounter++}`;
    try {
      const promise = this._expectIqResult(id);
      this._writeRaw(
        `<iq id="${id}" type="get"><query xmlns="jabber:iq:riotgames:archive" with="${xmlEscape(bareJid)}"/></iq>`,
      );
      const res = await promise;
      const messages = [];
      const msgRe = /<message\b[\s\S]*?<\/message>/g;
      let m;
      while ((m = msgRe.exec(res)) !== null) {
        const parsed = parseMessageStanza(m[0], this.puuid);
        if (parsed) messages.push(parsed);
      }
      return messages;
    } catch {
      return [];
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this._stopKeepalive();
    this._rejectAllWaiters(new Error("XMPP closed"));
    try {
      if (this.socket) {
        this.socket.write("</stream:stream>", "utf8");
      }
    } catch {}
    try {
      this.socket?.destroy();
    } catch {}
    this.socket = null;
  }
}
