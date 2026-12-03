// Full Deceive-style Appear Offline engine for Riot Client / League of Legends.
// Architecture (matching molenzwiebel/Deceive):
//   1. Local HTTP ConfigProxy intercepts Riot Client's --client-config-url requests
//      to https://clientconfig.rpg.riotgames.com, resolves the player's real XMPP
//      server host (via chat.affinities + PAS affinity or chat.host), and rewrites
//      chat.host / chat.affinities -> 127.0.0.1, chat.port -> local TLS port, and
//      chat.allow_bad_cert.enabled -> true.
//   2. Local TLS ChatProxy terminates the client's XMPP TLS connection with a
//      self-signed cert, opens a real TLS connection to Riot's upstream XMPP server,
//      and intercepts ONLY global <presence> stanzas (leaving MUC/lobby/champ-select
//      <presence to="..."> and all chat/party messages untouched).
//   3. Supports instant live mode switching (offline / mobile / chat) mid-game by
//      rewriting & resending the last intercepted global <presence> stanza.

import http from "node:http";
import tls from "node:tls";
import dns from "node:dns/promises";
import fs from "node:fs";
import path from "node:path";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { setTimeout as sleep } from "node:timers/promises";
import { StringDecoder } from "node:string_decoder";
import { EventEmitter } from "node:events";

import { fetchTrustedDeceiveCert, DECEIVE_LOCALHOST_DOMAIN } from "./deceive-cert.js";
import { loadOrCreateCert } from "./self-signed-cert.js";
import { fetchPasToken, decodeJwtPayload } from "../xmpp/rso.js";
import { findLoLClientLockfile, readLoLLockfile, LeagueClient } from "../xmpp/league-client.js";

const execFileAsync = promisify(execFile);

const CLIENT_CONFIG_ORIGIN = "https://clientconfig.rpg.riotgames.com";
const DEFAULT_UPSTREAM_HOST = "jp1.chat.si.riotgames.com";
const DEFAULT_UPSTREAM_PORT = 5223;
const VALID_MODES = new Set(["offline", "mobile", "chat"]);

// Rewrite a single complete <presence ...>...</presence> (or <presence .../>) stanza.
// Returns the original stanza untouched if it is a MUC/room/targeted presence (has `to=`),
// a subscription/unavailable stanza, or if mode === "chat".
export function rewritePresenceStanza(stanza, mode) {
  if (!stanza || mode === "chat") return stanza;

  const openEnd = stanza.indexOf(">");
  if (openEnd < 0) return stanza;
  const openTag = stanza.slice(0, openEnd + 1);

  // Never alter room/lobby/champ-select/party presences (they have a `to="..."` attribute).
  if (/\bto\s*=\s*["'][^"']+["']/i.test(openTag)) return stanza;

  // Never alter unavailable/subscription/error/probe presences.
  const typeMatch = openTag.match(/\btype\s*=\s*["']([^"']+)["']/i);
  if (typeMatch && typeMatch[1].toLowerCase() !== "available") return stanza;

  const isSelfClosing = openTag.endsWith("/>");
  const cleanOpen = isSelfClosing ? openTag.slice(0, -2) + ">" : openTag;
  let inner = isSelfClosing
    ? ""
    : stanza.slice(openEnd + 1, stanza.lastIndexOf("</presence>"));

  // Remove <status>...</status> or <status/> so custom status does not leak while hidden
  inner = inner.replace(/<status\b[^>]*>[\s\S]*?<\/status>/gi, "");
  inner = inner.replace(/<status\b[^>]*\/>/gi, "");

  // Remove <games>...</games> or <games/>
  inner = inner.replace(/<games\b[^>]*>[\s\S]*?<\/games>/gi, "");
  inner = inner.replace(/<games\b[^>]*\/>/gi, "");

  // Remove existing <show>...</show>
  inner = inner.replace(/<show\b[^>]*>[\s\S]*?<\/show>/gi, "");
  inner = inner.replace(/<show\b[^>]*\/>/gi, "");

  if (mode === "offline") {
    return `${cleanOpen}<show>offline</show><games/>${inner}</presence>`;
  }

  if (mode === "mobile") {
    const ts = Date.now();
    const keystone = `<games><keystone><st>offline</st><s.t>${ts}</s.t><s.p>keystone</s.p></keystone></games>`;
    return `${cleanOpen}<show>mobile</show>${keystone}${inner}</presence>`;
  }

  return stanza;
}

// Streaming byte/text filter that passes non-<presence> XML straight through
// while safely buffering split <presence>...</presence> stanzas across TCP chunks.
export function createPresenceFilter({ getMode, onGlobalPresence }) {
  let pending = "";

  return function push(chunkStr) {
    let data = pending + chunkStr;
    pending = "";
    let out = "";

    while (data.length > 0) {
      const idx = data.indexOf("<presence");
      if (idx === -1) {
        // Check if tail ends with a partial prefix of "<presence" (e.g. "<pre")
        let partialLen = 0;
        const maxCheck = Math.min(data.length, 8);
        for (let len = maxCheck; len >= 1; len--) {
          if ("<presence".startsWith(data.slice(data.length - len))) {
            partialLen = len;
            break;
          }
        }
        if (partialLen > 0) {
          out += data.slice(0, data.length - partialLen);
          pending = data.slice(data.length - partialLen);
        } else {
          out += data;
        }
        break;
      }

      // Emit everything before "<presence" untouched
      if (idx > 0) {
        out += data.slice(0, idx);
        data = data.slice(idx);
      }

      // Ensure "<presence" is followed by delimiter ('>', '/', or whitespace), not "<presenceFoo"
      if (data.length < 10) {
        pending = data;
        break;
      }
      const nextChar = data[9];
      if (nextChar !== ">" && nextChar !== "/" && !/\s/.test(nextChar)) {
        out += data.slice(0, 9);
        data = data.slice(9);
        continue;
      }

      // Find end of opening tag
      const openEnd = data.indexOf(">");
      if (openEnd === -1) {
        if (data.length > 256 * 1024) {
          out += data;
          break;
        }
        pending = data;
        break;
      }

      let stanzaEnd = -1;
      if (data[openEnd - 1] === "/") {
        // Self-closing <presence .../>
        stanzaEnd = openEnd + 1;
      } else {
        const closeIdx = data.indexOf("</presence>", openEnd + 1);
        if (closeIdx === -1) {
          if (data.length > 256 * 1024) {
            out += data;
            break;
          }
          pending = data;
          break;
        }
        stanzaEnd = closeIdx + "</presence>".length;
      }

      const stanza = data.slice(0, stanzaEnd);
      data = data.slice(stanzaEnd);

      // Track last global presence so live mode switches can resend immediately
      const openTag = stanza.slice(0, openEnd + 1);
      const isGlobal =
        !/\bto\s*=\s*["'][^"']+["']/i.test(openTag) &&
        (!/\btype\s*=\s*["']([^"']+)["']/i.test(openTag) ||
          /\btype\s*=\s*["']available["']/i.test(openTag));

      if (isGlobal && onGlobalPresence) {
        onGlobalPresence(stanza);
      }

      out += rewritePresenceStanza(stanza, getMode());
    }

    return out;
  };
}

// Rewrite Riot Client's JSON config payload to point XMPP chat through our local TLS proxy.
export function rewriteClientConfigJson(configObj, chatPort, targetHost = DECEIVE_LOCALHOST_DOMAIN) {
  if (!configObj || typeof configObj !== "object") {
    return { modified: false, upstreamHost: null, upstreamPort: null, affinities: null };
  }

  let modified = false;
  let upstreamHost = null;
  let upstreamPort = null;
  let affinities = null;

  if (typeof configObj["chat.port"] === "number" || typeof configObj["chat.port"] === "string") {
    const parsed = Number(configObj["chat.port"]);
    if (Number.isFinite(parsed) && parsed > 0) upstreamPort = parsed;
    configObj["chat.port"] = chatPort;
    modified = true;
  }

  if (typeof configObj["chat.host"] === "string" && configObj["chat.host"]) {
    upstreamHost = configObj["chat.host"];
    configObj["chat.host"] = targetHost;
    modified = true;
  }

  if (configObj["chat.affinities"] && typeof configObj["chat.affinities"] === "object") {
    affinities = { ...configObj["chat.affinities"] };
    for (const key of Object.keys(configObj["chat.affinities"])) {
      configObj["chat.affinities"][key] = targetHost;
    }
    modified = true;
  }

  if (modified || "chat.allow_bad_cert.enabled" in configObj) {
    configObj["chat.allow_bad_cert.enabled"] = true;
    modified = true;
  }

  return { modified, upstreamHost, upstreamPort, affinities };
}

export function findRiotClientPath() {
  const candidates = [];

  // 1. Official RiotClientInstalls.json on Windows
  const installsPath = path.join(
    process.env.PROGRAMDATA || "C:\\ProgramData",
    "Riot Games",
    "RiotClientInstalls.json",
  );
  try {
    if (fs.existsSync(installsPath)) {
      const data = JSON.parse(fs.readFileSync(installsPath, "utf8"));
      if (data?.rc_live) candidates.push(data.rc_live);
      if (data?.rc_default) candidates.push(data.rc_default);
      if (data?.rc_beta) candidates.push(data.rc_beta);
      if (data?.patchlines && typeof data.patchlines === "object") {
        candidates.push(...Object.values(data.patchlines));
      }
      if (data?.associated_client && typeof data.associated_client === "object") {
        candidates.push(...Object.values(data.associated_client));
      }
    }
  } catch {}

  // 2. Common fallback locations
  candidates.push(
    "C:\\Riot Games\\Riot Client\\RiotClientServices.exe",
    "D:\\Riot Games\\Riot Client\\RiotClientServices.exe",
    "E:\\Riot Games\\Riot Client\\RiotClientServices.exe",
  );

  for (const p of candidates) {
    if (typeof p === "string" && p.trim()) {
      const normalized = path.normalize(p);
      try {
        if (fs.existsSync(normalized)) return normalized;
      } catch {}
    }
  }
  return null;
}

export async function getRunningRiotProcesses() {
  if (process.platform !== "win32") {
    return { riotRunning: false, lolRunning: false };
  }
  try {
    const { stdout } = await execFileAsync("tasklist", ["/FO", "CSV", "/NH"], {
      windowsHide: true,
      timeout: 4000,
    });
    const lower = stdout.toLowerCase();
    const riotRunning =
      lower.includes('"riotclientservices.exe"') || lower.includes('"riotclientux.exe"');
    const lolRunning =
      lower.includes('"leagueclient.exe"') || lower.includes('"leagueclientux.exe"');
    return { riotRunning, lolRunning };
  } catch {
    return { riotRunning: false, lolRunning: false };
  }
}

export async function killRiotProcesses() {
  if (process.platform !== "win32") return;
  const targets = [
    "LeagueClientUx.exe",
    "LeagueClient.exe",
    "RiotClientUx.exe",
    "RiotClientCrashHandler.exe",
    "RiotClientServices.exe",
  ];
  for (const img of targets) {
    try {
      await execFileAsync("taskkill", ["/F", "/IM", img], {
        windowsHide: true,
        timeout: 4000,
      });
    } catch {
      // Process may not be running — ignore
    }
  }
  // Wait briefly for Riot processes to fully release locks
  for (let i = 0; i < 12; i++) {
    const { riotRunning, lolRunning } = await getRunningRiotProcesses();
    if (!riotRunning && !lolRunning) return;
    await sleep(350);
  }
}

export async function setLcuChatStatus({ availability, statusMessage }) {
  const lockPath = await findLoLClientLockfile();
  if (!lockPath) {
    throw new Error("Không tìm thấy LoL Client đang chạy (chưa mở game).");
  }
  const lock = await readLoLLockfile(lockPath);
  const lcu = new LeagueClient({ port: lock.port, password: lock.password });
  const body = {};
  if (typeof availability === "string" && availability) body.availability = availability;
  if (typeof statusMessage === "string") body.statusMessage = statusMessage;
  const res = await lcu.request("PUT", "/lol-chat/v1/me", body);
  return {
    ok: true,
    availability: res?.availability ?? availability ?? null,
    statusMessage: res?.statusMessage ?? statusMessage ?? "",
  };
}

export async function getLcuChatStatus() {
  try {
    const lockPath = await findLoLClientLockfile();
    if (!lockPath) return null;
    const lock = await readLoLLockfile(lockPath);
    const lcu = new LeagueClient({ port: lock.port, password: lock.password });
    const me = await lcu.get("/lol-chat/v1/me");
    return {
      availability: me?.availability || "chat",
      statusMessage: me?.statusMessage || "",
      name: me?.gameName ? `${me.gameName}#${me.gameTag}` : me?.name || "",
    };
  } catch {
    return null;
  }
}

export class DeceiveService extends EventEmitter {
  constructor({ certCachePath, getFallbackUpstreamHost = null, logger = console } = {}) {
    super();
    this.certCachePath = certCachePath;
    this.getFallbackUpstreamHost = getFallbackUpstreamHost;
    this.logger = logger;

    this.mode = "offline"; // "offline" | "mobile" | "chat"
    this.configServer = null;
    this.chatServer = null;
    this.configPort = null;
    this.chatPort = null;

    this.upstreamHost = null;
    this.upstreamPort = DEFAULT_UPSTREAM_PORT;
    this.affinitiesMap = null;
    this.detectedAffinity = null;

    this.connections = new Set();
    this.lastPresenceAt = null;
    this.launchedByUs = false;
    this.lastError = null;
  }

  get proxyRunning() {
    return !!(this.configServer && this.chatServer);
  }

  #resolveUpstream() {
    let host = null;
    if (this.detectedAffinity && this.affinitiesMap?.[this.detectedAffinity]) {
      host = this.affinitiesMap[this.detectedAffinity];
    }
    if (!host && this.upstreamHost && this.upstreamHost !== "127.0.0.1" && this.upstreamHost !== DECEIVE_LOCALHOST_DOMAIN) {
      host = this.upstreamHost;
    }
    if (!host && this.getFallbackUpstreamHost) {
      try {
        const fb = this.getFallbackUpstreamHost();
        if (fb && fb !== "127.0.0.1" && fb !== DECEIVE_LOCALHOST_DOMAIN) host = fb;
      } catch {}
    }
    if (!host) host = DEFAULT_UPSTREAM_HOST;
    return {
      host,
      port: this.upstreamPort || DEFAULT_UPSTREAM_PORT,
    };
  }

  #emitStatus() {
    this.emit("status-changed", this.getSnapshot());
  }

  getSnapshot() {
    return {
      proxyRunning: this.proxyRunning,
      configPort: this.configPort,
      chatPort: this.chatPort,
      mode: this.mode,
      activeConnections: this.connections.size,
      lastPresenceAt: this.lastPresenceAt,
      upstreamHost: this.#resolveUpstream().host,
      upstreamPort: this.#resolveUpstream().port,
      riotClientPath: findRiotClientPath(),
      launchedByUs: this.launchedByUs,
      lastError: this.lastError,
    };
  }

  async getFullStatus() {
    const [procs, lcuChat] = await Promise.all([
      getRunningRiotProcesses(),
      getLcuChatStatus(),
    ]);
    return {
      ...this.getSnapshot(),
      ...procs,
      lcuChat,
    };
  }

  async startProxy() {
    if (this.proxyRunning) return this.getSnapshot();
    this.lastError = null;

    // Obtain real Let's Encrypt TLS certificate for deceive-localhost.molenzwiebel.xyz
    // so Riot Client 2026's strict BoringSSL CA verification succeeds cleanly.
    let certData;
    this.proxyHost = DECEIVE_LOCALHOST_DOMAIN;
    try {
      // Verify DNS resolves deceive-localhost.molenzwiebel.xyz -> 127.0.0.1
      const resolved = await dns.lookup(DECEIVE_LOCALHOST_DOMAIN).catch(() => null);
      if (!resolved || resolved.address !== "127.0.0.1") {
        this.logger.warn(
          `[deceive] DNS for ${DECEIVE_LOCALHOST_DOMAIN} returned ${resolved?.address || "none"} (expected 127.0.0.1). Try Cloudflare 1.1.1.1 DNS if chat disconnects.`,
        );
      }
      certData = await fetchTrustedDeceiveCert(this.certCachePath);
      this.logger.log(`[deceive] loaded trusted Let's Encrypt cert for ${DECEIVE_LOCALHOST_DOMAIN}`);
    } catch (err) {
      this.logger.warn(`[deceive] trusted cert load failed (${err.message}); falling back to self-signed cert`);
      certData = loadOrCreateCert(this.certCachePath);
      this.proxyHost = "127.0.0.1";
    }

    // 1. Start local XMPP TLS proxy with trusted fullchain cert
    this.chatServer = tls.createServer(
      { cert: certData.cert, key: certData.key },
      (clientSocket) => {
        this.#handleChatConnection(clientSocket, "tls");
      },
    );
    this.chatServer.on("tlsClientError", (err) => {
      this.logger.error(`[deceive] tlsClientError: ${err.message}`);
    });
    this.chatServer.on("error", (err) => {
      this.logger.error(`[deceive] chatServer error: ${err.message}`);
      this.lastError = err.message;
      this.#emitStatus();
    });

    await new Promise((resolve, reject) => {
      this.chatServer.once("error", reject);
      this.chatServer.listen(0, "127.0.0.1", () => {
        this.chatServer.off("error", reject);
        resolve();
      });
    });
    this.chatPort = this.chatServer.address().port;

    // 2. Start local HTTP Client-Config proxy
    this.configServer = http.createServer((req, res) => {
      this.#handleConfigRequest(req, res).catch((err) => {
        this.logger.error(`[deceive] config proxy error: ${err.message}`);
        if (!res.headersSent) {
          res.writeHead(502, { "Content-Type": "text/plain" });
        }
        res.end("Deceive ConfigProxy error");
      });
    });
    this.configServer.on("error", (err) => {
      this.logger.error(`[deceive] configServer error: ${err.message}`);
      this.lastError = err.message;
      this.#emitStatus();
    });

    await new Promise((resolve, reject) => {
      this.configServer.once("error", reject);
      this.configServer.listen(0, "127.0.0.1", () => {
        this.configServer.off("error", reject);
        resolve();
      });
    });
    this.configPort = this.configServer.address().port;

    this.logger.log(
      `[deceive] proxy started (config=127.0.0.1:${this.configPort}, chat=127.0.0.1:${this.chatPort}, mode=${this.mode})`,
    );
    this.#emitStatus();
    return this.getSnapshot();
  }

  async stopProxy() {
    for (const conn of this.connections) {
      try { conn.close(); } catch {}
    }
    this.connections.clear();

    const closeServer = (srv) =>
      new Promise((resolve) => {
        if (!srv) return resolve();
        try {
          srv.close(() => resolve());
        } catch {
          resolve();
        }
      });

    await Promise.all([closeServer(this.configServer), closeServer(this.chatServer)]);
    this.configServer = null;
    this.chatServer = null;
    this.configPort = null;
    this.chatPort = null;
    this.launchedByUs = false;
    this.logger.log("[deceive] proxy stopped");
    this.#emitStatus();
  }

  setMode(newMode) {
    if (!VALID_MODES.has(newMode)) {
      throw new Error(`Invalid Deceive mode: ${newMode}`);
    }
    this.mode = newMode;
    let resent = 0;
    for (const conn of this.connections) {
      if (conn.resendLastPresence(newMode)) resent++;
    }
    this.logger.log(`[deceive] mode -> ${newMode} (live-updated ${resent}/${this.connections.size} connection(s))`);
    this.#emitStatus();
    return { mode: this.mode, resent, activeConnections: this.connections.size };
  }

  reapplyMode() {
    if (!this.proxyRunning || this.mode === "chat") return 0;
    let resent = 0;
    for (const conn of this.connections) {
      if (conn.resendLastPresence(this.mode)) resent++;
    }
    if (resent > 0) {
      this.logger.log(`[deceive] reapplied ${this.mode} presence on ${resent} connection(s)`);
    }
    return resent;
  }

  async launch({ product = "league_of_legends", killExisting = false, mode = null } = {}) {
    if (mode && VALID_MODES.has(mode)) {
      this.mode = mode;
    }

    const riotPath = findRiotClientPath();
    if (!riotPath) {
      throw new Error(
        "Không tìm thấy RiotClientServices.exe. Kiểm tra lại đường dẫn cài đặt Riot Client.",
      );
    }

    const procs = await getRunningRiotProcesses();
    if ((procs.riotRunning || procs.lolRunning) && !killExisting) {
      return {
        ok: false,
        needsRestart: true,
        riotRunning: procs.riotRunning,
        lolRunning: procs.lolRunning,
        message: "Riot Client / LoL đang mở sẵn. Cần đóng bản cũ trước khi khởi chạy ở chế độ Ẩn.",
      };
    }

    if (killExisting && (procs.riotRunning || procs.lolRunning)) {
      this.logger.log("[deceive] closing existing Riot/LoL client processes…");
      await killRiotProcesses();
    }

    if (!this.proxyRunning) {
      await this.startProxy();
    }

    const args = [`--client-config-url=http://127.0.0.1:${this.configPort}`];
    if (product === "league_of_legends") {
      args.push("--launch-product=league_of_legends", "--launch-patchline=live");
    }

    this.logger.log(`[deceive] launching Riot Client (${product}) via proxy :${this.configPort}`);
    const child = spawn(riotPath, args, {
      detached: true,
      stdio: "ignore",
      windowsHide: false,
    });
    child.unref();

    this.launchedByUs = true;
    this.lastError = null;
    this.#emitStatus();
    return {
      ok: true,
      configPort: this.configPort,
      chatPort: this.chatPort,
      mode: this.mode,
    };
  }

  async #handleConfigRequest(req, res) {
    const targetUrl = `${CLIENT_CONFIG_ORIGIN}${req.url || "/"}`;

    // Forward client headers, stripping hop-by-hop & accept-encoding so we can parse JSON cleanly
    const forwardHeaders = {};
    for (const [k, v] of Object.entries(req.headers)) {
      const lk = k.toLowerCase();
      if (
        lk === "host" ||
        lk === "connection" ||
        lk === "accept-encoding" ||
        lk === "content-length"
      ) {
        continue;
      }
      if (v !== undefined) forwardHeaders[k] = v;
    }

    // If Riot Client passed an RSO Authorization header, resolve exact chat affinity via PAS
    const authHeader = req.headers["authorization"];
    if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
      const accessToken = authHeader.slice(7).trim();
      if (accessToken && !this.detectedAffinity) {
        fetchPasToken(accessToken)
          .then((pas) => {
            const payload = decodeJwtPayload(pas);
            if (payload?.affinity) {
              this.detectedAffinity = payload.affinity;
              this.logger.log(`[deceive] detected PAS chat affinity: ${this.detectedAffinity}`);
              this.#emitStatus();
            }
          })
          .catch(() => {});
      }
    }

    // Read body if present (usually GET)
    let bodyBuf = null;
    if (req.method !== "GET" && req.method !== "HEAD") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      bodyBuf = Buffer.concat(chunks);
    }

    const upstream = await fetch(targetUrl, {
      method: req.method,
      headers: forwardHeaders,
      body: bodyBuf && bodyBuf.length > 0 ? bodyBuf : undefined,
      redirect: "manual",
    });

    const contentType = upstream.headers.get("content-type") || "";
    const outHeaders = {};
    upstream.headers.forEach((value, key) => {
      const lk = key.toLowerCase();
      if (
        lk === "content-encoding" ||
        lk === "transfer-encoding" ||
        lk === "content-length" ||
        lk === "connection"
      ) {
        return;
      }
      outHeaders[key] = value;
    });

    if (upstream.status === 200 && contentType.includes("application/json")) {
      const rawText = await upstream.text();
      let payloadText = rawText;
      try {
        const parsed = JSON.parse(rawText);
        const targetHost = this.proxyHost || DECEIVE_LOCALHOST_DOMAIN;
        const info = rewriteClientConfigJson(parsed, this.chatPort, targetHost);
        if (info.upstreamHost) this.upstreamHost = info.upstreamHost;
        if (info.upstreamPort) this.upstreamPort = info.upstreamPort;
        if (info.affinities) this.affinitiesMap = info.affinities;
        if (info.modified) {
          payloadText = JSON.stringify(parsed);
          this.logger.log(
            `[deceive] rewrote clientconfig (${req.url?.split("?")[0]}) -> ${targetHost}:${this.chatPort} (upstream=${this.#resolveUpstream().host}:${this.#resolveUpstream().port})`,
          );
          this.#emitStatus();
        }
      } catch {
        // Non-object JSON — return untouched
      }
      const buf = Buffer.from(payloadText, "utf8");
      outHeaders["content-length"] = String(buf.length);
      res.writeHead(upstream.status, outHeaders);
      res.end(buf);
      return;
    }

    const rawBuf = Buffer.from(await upstream.arrayBuffer());
    outHeaders["content-length"] = String(rawBuf.length);
    res.writeHead(upstream.status, outHeaders);
    res.end(rawBuf);
  }

  #handleChatConnection(clientSocket, localProto = "tls") {
    const { host, port } = this.#resolveUpstream();
    this.logger.log(
      `[deceive] incoming XMPP (${localProto}) -> upstream ${host}:${port} (mode=${this.mode})`,
    );

    let upstreamReady = false;
    const earlyQueue = [];
    let lastPresence = null;
    let closed = false;

    const serverSocket = tls.connect({
      host,
      port,
      servername: host,
      rejectUnauthorized: true,
    });

    const connHandle = {
      resendLastPresence: (mode) => {
        if (!lastPresence || !upstreamReady || closed || serverSocket.destroyed) return false;
        const rewritten = rewritePresenceStanza(lastPresence, mode);
        try {
          serverSocket.write(rewritten, "utf8");
          return true;
        } catch {
          return false;
        }
      },
      close: () => {
        closed = true;
        try { clientSocket.destroy(); } catch {}
        try { serverSocket.destroy(); } catch {}
      },
    };

    this.connections.add(connHandle);
    this.#emitStatus();

    const cleanup = () => {
      if (closed) return;
      closed = true;
      this.connections.delete(connHandle);
      try { clientSocket.destroy(); } catch {}
      try { serverSocket.destroy(); } catch {}
      this.logger.log(`[deceive] XMPP connection closed (active=${this.connections.size})`);
      this.#emitStatus();
    };

    const filter = createPresenceFilter({
      getMode: () => this.mode,
      onGlobalPresence: (originalStanza) => {
        lastPresence = originalStanza;
        this.lastPresenceAt = Date.now();
        this.#emitStatus();
      },
    });

    const writeUpstream = (str) => {
      if (!str || closed) return;
      if (upstreamReady && !serverSocket.destroyed) {
        serverSocket.write(str, "utf8");
      } else {
        earlyQueue.push(str);
      }
    };

    serverSocket.on("secureConnect", () => {
      upstreamReady = true;
      for (const chunk of earlyQueue.splice(0)) {
        if (!serverSocket.destroyed) serverSocket.write(chunk, "utf8");
      }
    });

    const utf8Decoder = new StringDecoder("utf8");
    clientSocket.on("data", (buf) => {
      const chunkStr = utf8Decoder.write(buf);
      if (!chunkStr) return;
      const out = filter(chunkStr);
      writeUpstream(out);
    });

    serverSocket.on("data", (buf) => {
      if (!closed && !clientSocket.destroyed) {
        clientSocket.write(buf);
      }
    });

    clientSocket.on("error", (err) => {
      this.logger.error(`[deceive] clientSocket err: ${err.message}`);
      cleanup();
    });
    serverSocket.on("error", (err) => {
      this.logger.error(`[deceive] upstreamSocket err (${host}:${port}): ${err.message}`);
      this.lastError = `Lỗi kết nối XMPP upstream (${host}): ${err.message}`;
      cleanup();
    });
    clientSocket.on("close", cleanup);
    serverSocket.on("close", cleanup);
  }
}

// Launch League of Legends directly via RiotClientServices.exe (skips Riot Client home screen),
// or bring the existing League Client window to the foreground if it is already running.
export async function launchLeagueDirect({ logger = console } = {}) {
  try {
    const lolLock = await findLoLClientLockfile();
    if (lolLock) {
      const lock = await readLoLLockfile(lolLock);
      const lcu = new LeagueClient({ port: lock.port, password: lock.password, logger });
      try {
        await lcu.post("/riotclient/ux-show", {});
        return {
          ok: true,
          focused: true,
          message: "LoL Client đang mở sẵn — đã đưa cửa sổ game lên trước!",
        };
      } catch {
        // Lockfile may be stale — fall through to launching RiotClientServices.exe
      }
    }
  } catch {}

  const riotPath = findRiotClientPath();
  if (!riotPath) {
    throw new Error(
      "Không tìm thấy RiotClientServices.exe. Hãy kiểm tra lại đường dẫn cài đặt Riot Client.",
    );
  }

  const args = ["--launch-product=league_of_legends", "--launch-patchline=live"];
  logger.log(`[launcher] starting League of Legends directly via ${riotPath}`);
  const child = spawn(riotPath, args, {
    detached: true,
    stdio: "ignore",
    windowsHide: false,
  });
  child.unref();

  return {
    ok: true,
    launched: true,
    riotPath,
    message: "Đang khởi chạy League of Legends trực tiếp…",
  };
}
