import { Buffer } from "buffer";
import { decodeJwtPayload } from "./rso.js";

// Lazy-load react-native-tcp-socket so the app still renders a helpful Vietnamese
// notice if someone opens it inside Expo Go instead of an iOS Dev / Preview Build.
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

// Standalone React Native Riot XMPP Client over native iOS TLS (react-native-tcp-socket).
// Always advertises <presence><show>offline</show></presence> so checking your phone
// NEVER makes you appear online to friends!
export class MobileRiotXmppClient {
  constructor({ accessToken, pasToken, onPresence, onReady, onClose, onError, onSelfPlayingElsewhere }) {
    this.accessToken = accessToken;
    this.pasToken = pasToken;
    this.onPresence = onPresence || (() => {});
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
      }, 20_000);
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

  connect() {
    if (!isNativeTlsAvailable()) {
      return Promise.reject(
        new Error(
          "Expo Go không hỗ trợ raw TLS socket (cổng 5223). Cần build bản iOS Dev/Preview qua EAS Build (xem mobile/README.md).",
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
        doneErr(new Error("Quá thời gian kết nối Riot XMPP (25s)"));
      }, 25_000);

      const socket = TcpSocket.connectTLS(
        {
          host: this.host,
          port: XMPP_PORT,
          servername: this.host,
          tlsCheckValidity: true,
        },
        () => {
          this.lastDataAt = Date.now();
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
        doneErr(errorObj);
        if (!this.closed) this.onError(errorObj);
      });

      socket.on("close", () => {
        this._stopKeepalive();
        doneErr(new Error("Kết nối Riot XMPP đã đóng"));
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

  _waitForOpenStream() {
    return new Promise((resolve, reject) => {
      this._pendingStreamHandler = { resolve, reject };
      setTimeout(() => {
        if (this._pendingStreamHandler) {
          this._pendingStreamHandler.reject(new Error("stream:stream timeout"));
          this._pendingStreamHandler = null;
        }
      }, 10_000);
    });
  }

  _waitForFeatures() {
    return new Promise((resolve, reject) => {
      this._pendingFeaturesHandler = { resolve, reject };
      setTimeout(() => {
        if (this._pendingFeaturesHandler) {
          this._pendingFeaturesHandler.reject(new Error("stream:features timeout"));
          this._pendingFeaturesHandler = null;
        }
      }, 10_000);
    });
  }

  _waitForAuthResult() {
    return new Promise((resolve, reject) => {
      this._pendingAuthHandler = { resolve, reject };
      setTimeout(() => {
        if (this._pendingAuthHandler) {
          this._pendingAuthHandler.reject(new Error("XMPP auth timeout"));
          this._pendingAuthHandler = null;
        }
      }, 15_000);
    });
  }

  async _startHandshake() {
    this._writeRaw(
      `<?xml version="1.0"?><stream:stream to="${this.serverDomain}" version="1.0" xmlns="jabber:client" xmlns:stream="http://etherx.jabber.org/streams">`,
    );
    await this._waitForOpenStream();

    const features = await this._waitForFeatures();
    if (!features.includes("X-Riot-RSO-PAS")) {
      throw new Error("Server Riot không hỗ trợ SASL X-Riot-RSO-PAS");
    }

    const authPayload = `<rso_token>${xmlEscape(this.accessToken)}</rso_token><pas_token>${xmlEscape(this.pasToken)}</pas_token>`;
    this._writeRaw(
      `<auth xmlns="urn:ietf:params:xml:ns:xmpp-sasl" mechanism="X-Riot-RSO-PAS">${authPayload}</auth>`,
    );
    const authResult = await this._waitForAuthResult();
    if (!authResult.startsWith("<success")) {
      throw new Error("Xác thực Riot XMPP thất bại (token có thể đã hết hạn)");
    }

    this._writeRaw(
      `<?xml version="1.0"?><stream:stream to="${this.serverDomain}" version="1.0" xmlns="jabber:client" xmlns:stream="http://etherx.jabber.org/streams">`,
    );
    await this._waitForOpenStream();
    await this._waitForFeatures();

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
    if (s.startsWith("<stream:stream")) {
      if (this._pendingStreamHandler) {
        this._pendingStreamHandler.resolve(s);
        this._pendingStreamHandler = null;
      }
      return;
    }
    if (s.startsWith("<stream:features")) {
      if (this._pendingFeaturesHandler) {
        this._pendingFeaturesHandler.resolve(s);
        this._pendingFeaturesHandler = null;
      }
      return;
    }
    if (s.startsWith("<success") || s.startsWith("<failure")) {
      if (this._pendingAuthHandler) {
        this._pendingAuthHandler.resolve(s);
        this._pendingAuthHandler = null;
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
      }, 15_000);
      this.iqHandlers.set(id, (xml) => {
        clearTimeout(timer);
        const type = attr(xml, "type");
        if (type === "error") reject(new Error(`IQ ${id} error`));
        else resolve(xml);
      });
    });
  }

  _parsePresence(s) {
    const from = attr(s, "from") || "";
    const type = attr(s, "type") || "available";
    const showMatch = s.match(/<show>([^<]+)<\/show>/);
    const statusMatch = s.match(/<status>([^<]*)<\/status>/);
    const gameMatch = s.match(/<games>([\s\S]*?)<\/games>/);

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
    };
  }

  async fetchRoster() {
    // Send stealth offline presence first so Riot activates presence streaming
    // WITHOUT ever making you appear Online to friends.
    this._writeRaw(`<presence><show>offline</show></presence>`);
    await new Promise((r) => setTimeout(r, 200));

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
        gameName,
        tagLine,
        label: tagLine ? `${gameName}#${tagLine}` : gameName,
      });
    }
    return items;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this._stopKeepalive();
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
