import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";

import { extractSelfAccountFromTokens, fetchPasToken } from "./src/riot/rso";
import { ChampionMap } from "./src/riot/champions";
import { isInGame, summarizeIngameQueues, summarizePresence } from "./src/riot/presence";
import { MobileRiotXmppClient, isNativeTlsAvailable } from "./src/riot/xmpp-client";
import {
  DEFAULT_SETTINGS,
  loadNameCache,
  loadSettings,
  loadWatchlist,
  saveNameCache,
  saveSettings,
  saveWatchlist,
} from "./src/store/storage";
import { getRegionTheme } from "./src/theme/regions";
import {
  LogoutCookieCleaner,
  RiotLoginModal,
  SilentReauthBridge,
} from "./src/components/RiotAuthWebView";
import { FriendRow } from "./src/components/FriendRow";
import { SettingsModal } from "./src/components/SettingsModal";

const STATE_PRIORITY = { dnd: 3, chat: 2, away: 1 };

function MainScreen() {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [watchlist, setWatchlist] = useState(() => new Set());
  const [nameMap, setNameMap] = useState(() => new Map());
  const [onlineMap, setOnlineMap] = useState(() => new Map());

  // "booting" | "reauth" | "connecting" | "connected" | "paused" | "needs_login" | "error" | "expo_go"
  const [status, setStatus] = useState(() => (isNativeTlsAvailable() ? "booting" : "expo_go"));
  const [statusNote, setStatusNote] = useState("");
  const [selfAccount, setSelfAccount] = useState(null);
  const [loginVisible, setLoginVisible] = useState(false);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [reauthAttempt, setReauthAttempt] = useState(0);
  const [silentReauthActive, setSilentReauthActive] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [filter, setFilter] = useState("online"); // "online" | "ingame" | "watched" | "all"
  const [query, setQuery] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [toast, setToast] = useState(null);

  const champMapRef = useRef(new ChampionMap());
  const xmppRef = useRef(null);
  const tokensRef = useRef(null); // { access_token, id_token, expiresAt }
  const selfPuuidRef = useRef(null);
  const manualPauseRef = useRef(false);
  const settingsRef = useRef(settings);
  const watchlistRef = useRef(watchlist);
  const nameMapRef = useRef(nameMap);
  const onlineRef = useRef(onlineMap);
  const toastTimerRef = useRef(null);
  const saveNameTimerRef = useRef(null);
  const initialBurstDoneRef = useRef(false);

  settingsRef.current = settings;
  watchlistRef.current = watchlist;
  nameMapRef.current = nameMap;
  onlineRef.current = onlineMap;

  const theme = useMemo(() => getRegionTheme(settings.themeId), [settings.themeId]);

  const showToast = useCallback((text, tone = "info") => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ text, tone });
    toastTimerRef.current = setTimeout(() => setToast(null), 4200);
  }, []);

  const scheduleSaveNameCache = useCallback(() => {
    if (saveNameTimerRef.current) return;
    saveNameTimerRef.current = setTimeout(() => {
      saveNameTimerRef.current = null;
      saveNameCache(nameMapRef.current);
    }, 2500);
  }, []);

  const disconnectXmpp = useCallback(() => {
    if (xmppRef.current) {
      try {
        xmppRef.current.close();
      } catch {}
      xmppRef.current = null;
    }
  }, []);

  const connectWithTokens = useCallback(
    async (tokens) => {
      if (!isNativeTlsAvailable()) {
        setStatus("expo_go");
        setStatusNote(
          "Expo Go không hỗ trợ TLS socket cổng 5223 của Riot. Hãy build bản iOS Preview/Dev qua EAS Build.",
        );
        return;
      }

      disconnectXmpp();
      manualPauseRef.current = false;
      initialBurstDoneRef.current = false;
      setStatus("connecting");
      setStatusNote("Đang lấy PAS token & mở Riot XMPP ẩn danh…");

      const { puuid, riotId } = extractSelfAccountFromTokens(tokens);
      if (puuid) selfPuuidRef.current = puuid;
      if (riotId) setSelfAccount(riotId);
      tokensRef.current = {
        ...tokens,
        expiresAt: Date.now() + (tokens.expires_in || 3600) * 1000,
      };

      try {
        const pasToken = await fetchPasToken(tokens.access_token);
        const seenInSession = new Set();

        const client = new MobileRiotXmppClient({
          accessToken: tokens.access_token,
          pasToken,
          onSelfPlayingElsewhere: () => {
            if (settingsRef.current.autoGuardOnPcPlay) {
              manualPauseRef.current = true;
              client.close();
              if (xmppRef.current === client) xmppRef.current = null;
              setStatus("paused");
              setStatusNote(
                "Phát hiện tài khoản đang mở LoL trên PC — đã tự ngắt XMPP di động để tránh VAN 185.",
              );
              showToast("Đã tự ngắt kết nối (An toàn Vanguard 185)", "warn");
            }
          },
          onPresence: (p) => {
            if (!p?.puuid) return;
            if (selfPuuidRef.current && p.puuid === selfPuuidRef.current) return;

            const iconId = Number(p.lol?.detail?.profileIcon || p.lol?.detail?.icon || 0) || null;
            if (iconId) {
              const cur = nameMapRef.current.get(p.puuid);
              if (cur && cur.iconId !== iconId) {
                const nextNames = new Map(nameMapRef.current);
                nextNames.set(p.puuid, { ...cur, iconId });
                nameMapRef.current = nextNames;
                setNameMap(nextNames);
                scheduleSaveNameCache();
              }
            }

            const state = p.lol?.state || null;
            const isOnline =
              p.type !== "unavailable" &&
              (state === "chat" || state === "away" || state === "dnd");

            if (!isOnline) {
              if (onlineRef.current.has(p.puuid)) {
                const next = new Map(onlineRef.current);
                next.delete(p.puuid);
                onlineRef.current = next;
                setOnlineMap(next);
              }
              return;
            }

            seenInSession.add(p.puuid);
            const prevEntry = onlineRef.current.get(p.puuid);
            const summary = summarizePresence(p.lol.detail, champMapRef.current);
            const cached = nameMapRef.current.get(p.puuid);
            const label = cached?.gameName
              ? cached.tagLine
                ? `${cached.gameName}#${cached.tagLine}`
                : cached.gameName
              : p.puuid.slice(0, 8);
            const isWatched = watchlistRef.current.has(label.toLowerCase());

            const next = new Map(onlineRef.current);
            next.set(p.puuid, {
              puuid: p.puuid,
              state,
              iconId: iconId || cached?.iconId || null,
              detail: p.lol.detail,
              summary,
            });
            onlineRef.current = next;
            setOnlineMap(next);

            // Live foreground alert when a Watchlist friend comes online or enters a match
            if (initialBurstDoneRef.current && isWatched) {
              const justCameOnline = !prevEntry;
              const justEnteredGame =
                prevEntry && !isInGame(prevEntry.detail) && isInGame(p.lol.detail);
              if (justCameOnline || justEnteredGame) {
                if (settingsRef.current.hapticsEnabled) {
                  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
                }
                const msg = justEnteredGame
                  ? `${label} vừa vào trận${summary?.queue ? ` (${summary.queue})` : ""}`
                  : `${label} vừa online!`;
                showToast(msg, justEnteredGame ? "game" : "online");
              }
            }
          },
          onError: (err) => {
            if (xmppRef.current !== client || manualPauseRef.current) return;
            setStatus("error");
            setStatusNote(err?.message || "Mất kết nối Riot XMPP");
          },
          onClose: () => {
            if (xmppRef.current !== client) return;
            xmppRef.current = null;
            if (!manualPauseRef.current && AppState.currentState === "active") {
              setStatus((cur) => (cur === "connected" ? "error" : cur));
              setStatusNote((cur) => cur || "Kết nối XMPP đã đóng. Kéo xuống để kết nối lại.");
            }
          },
        });

        xmppRef.current = client;
        await client.connect();

        // Fetch friend roster (also sends stealth <presence><show>offline</show></presence>)
        try {
          const roster = await client.fetchRoster();
          if (Array.isArray(roster) && roster.length > 0) {
            const nextNames = new Map(nameMapRef.current);
            for (const item of roster) {
              if (!item.puuid || !item.gameName) continue;
              const prev = nextNames.get(item.puuid);
              nextNames.set(item.puuid, {
                gameName: item.gameName,
                tagLine: item.tagLine || prev?.tagLine || "",
                iconId: prev?.iconId || null,
              });
            }
            nameMapRef.current = nextNames;
            setNameMap(nextNames);
            saveNameCache(nextNames);
          }
        } catch {}

        // Prune any friends not seen in the initial presence burst after 4s
        setTimeout(() => {
          if (xmppRef.current !== client) return;
          initialBurstDoneRef.current = true;
          const pruned = new Map();
          for (const [k, v] of onlineRef.current.entries()) {
            if (seenInSession.has(k)) pruned.set(k, v);
          }
          if (pruned.size !== onlineRef.current.size) {
            onlineRef.current = pruned;
            setOnlineMap(pruned);
          }
        }, 4000);

        setStatus("connected");
        setStatusNote("Chế độ ẩn danh · Real-time");
      } catch (err) {
        if (manualPauseRef.current) return;
        setStatus("error");
        setStatusNote(err?.message || "Không thể kết nối Riot XMPP");
      } finally {
        setRefreshing(false);
      }
    },
    [disconnectXmpp, scheduleSaveNameCache, showToast],
  );

  const startSessionFlow = useCallback(() => {
    if (!isNativeTlsAvailable()) {
      setStatus("expo_go");
      setRefreshing(false);
      return;
    }
    const cachedTok = tokensRef.current;
    if (cachedTok?.access_token && cachedTok.expiresAt > Date.now() + 90_000) {
      connectWithTokens(cachedTok);
      return;
    }
    setStatus("reauth");
    setStatusNote("Đang tự khôi phục phiên Riot…");
    setReauthAttempt((n) => n + 1);
    setSilentReauthActive(true);
  }, [connectWithTokens]);

  // Initial boot: hydrate caches & Data Dragon, then attempt silent WebView reauth
  useEffect(() => {
    let mounted = true;
    (async () => {
      const [wl, nm, cfg] = await Promise.all([
        loadWatchlist(),
        loadNameCache(),
        loadSettings(),
        champMapRef.current.load(),
      ]);
      if (!mounted) return;
      setWatchlist(wl);
      setNameMap(nm);
      setSettings(cfg);
      startSessionFlow();
    })();

    const tick = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => {
      mounted = false;
      clearInterval(tick);
      disconnectXmpp();
    };
  }, [disconnectXmpp, startSessionFlow]);

  // Foreground-only lifecycle:
  //   - Leaving app -> immediately close TLS XMPP socket (0 battery drain & safe for PC Vanguard!)
  //   - Returning to app -> automatically reconnect unless user manually paused!
  useEffect(() => {
    const sub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") {
        setNowMs(Date.now());
        if (!manualPauseRef.current && !xmppRef.current && isNativeTlsAvailable()) {
          startSessionFlow();
        }
      } else if (nextState === "background" || nextState === "inactive") {
        disconnectXmpp();
      }
    });
    return () => sub.remove();
  }, [disconnectXmpp, startSessionFlow]);

  const handleSilentTokens = useCallback(
    (tokens) => {
      setSilentReauthActive(false);
      connectWithTokens(tokens);
    },
    [connectWithTokens],
  );

  const handleSilentNeedsLogin = useCallback(() => {
    setSilentReauthActive(false);
    setRefreshing(false);
    setStatus("needs_login");
    setStatusNote("Đăng nhập tài khoản Riot để xem danh sách bạn bè đang online.");
  }, []);

  const handleLoginSuccess = useCallback(
    (tokens) => {
      setLoginVisible(false);
      connectWithTokens(tokens);
    },
    [connectWithTokens],
  );

  const handleLogout = useCallback(() => {
    manualPauseRef.current = false;
    disconnectXmpp();
    tokensRef.current = null;
    selfPuuidRef.current = null;
    setSelfAccount(null);
    setOnlineMap(new Map());
    onlineRef.current = new Map();
    setStatus("needs_login");
    setStatusNote("Đã đăng xuất phiên Riot.");
    setLoggingOut(true);
  }, [disconnectXmpp]);

  const handleTogglePause = useCallback(() => {
    if (status === "paused") {
      manualPauseRef.current = false;
      startSessionFlow();
    } else {
      manualPauseRef.current = true;
      disconnectXmpp();
      setStatus("paused");
      setStatusNote("Đã tạm ngắt kết nối XMPP (An toàn tuyệt đối khi đang chơi trên PC).");
    }
  }, [disconnectXmpp, startSessionFlow, status]);

  const handleToggleWatch = useCallback((friend) => {
    const key = (friend.label || "").trim().toLowerCase();
    if (!key) return;
    if (settingsRef.current.hapticsEnabled) {
      Haptics.selectionAsync().catch(() => {});
    }
    setWatchlist((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      saveWatchlist(next);
      return next;
    });
  }, []);

  const handleUpdateSettings = useCallback((patch) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  const handlePullRefresh = useCallback(() => {
    setRefreshing(true);
    manualPauseRef.current = false;
    startSessionFlow();
  }, [startSessionFlow]);

  // Build unified, sorted friends list
  const allFriends = useMemo(() => {
    const seen = new Set();
    const list = [];

    const pushItem = (puuid, onlineEntry, cached) => {
      const gameName = cached?.gameName || puuid.slice(0, 8);
      const tagLine = cached?.tagLine || "";
      const label = tagLine ? `${gameName}#${tagLine}` : gameName;
      const iconId = onlineEntry?.iconId || cached?.iconId || null;
      const avatarUrl = iconId ? champMapRef.current.profileIconUrl(iconId) : null;
      const watched = watchlist.has(label.toLowerCase());
      list.push({
        puuid,
        gameName,
        tagLine,
        label,
        avatarUrl,
        watched,
        online: !!onlineEntry,
        state: onlineEntry?.state || null,
        summary: onlineEntry?.summary || null,
      });
    };

    for (const [puuid, onlineEntry] of onlineMap.entries()) {
      seen.add(puuid);
      pushItem(puuid, onlineEntry, nameMap.get(puuid));
    }
    for (const [puuid, cached] of nameMap.entries()) {
      if (seen.has(puuid)) continue;
      if (selfPuuidRef.current && puuid === selfPuuidRef.current) continue;
      pushItem(puuid, null, cached);
    }

    list.sort((a, b) => {
      if (a.online !== b.online) return b.online ? 1 : -1;
      if (a.watched !== b.watched) return b.watched ? 1 : -1;
      const pa = STATE_PRIORITY[a.state] || 0;
      const pb = STATE_PRIORITY[b.state] || 0;
      if (pa !== pb) return pb - pa;
      return a.gameName.localeCompare(b.gameName);
    });
    return list;
  }, [nameMap, onlineMap, watchlist]);

  const counts = useMemo(() => {
    const online = allFriends.filter((f) => f.online);
    const ingame = online.filter((f) => f.state === "dnd");
    const watchedOnline = online.filter((f) => f.watched);
    const watchedTotal = allFriends.filter((f) => f.watched);
    return {
      total: allFriends.length,
      online: online.length,
      ingame: ingame.length,
      ingameQueueText: summarizeIngameQueues(ingame),
      watchedOnline: watchedOnline.length,
      watchedTotal: watchedTotal.length,
    };
  }, [allFriends]);

  const visibleFriends = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allFriends.filter((f) => {
      if (filter === "online" && !f.online) return false;
      if (filter === "ingame" && !(f.online && f.state === "dnd")) return false;
      if (filter === "watched" && !f.watched) return false;
      if (q) {
        const hay = `${f.label} ${f.summary?.champion || ""} ${f.summary?.queue || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allFriends, filter, query]);

  const statusPill = useMemo(() => {
    if (status === "connected") return { text: "LIVE · XMPP", color: "#10B981", bg: "rgba(16,185,129,0.16)" };
    if (status === "paused") return { text: "TẠM NGẮT · AN TOÀN", color: "#F59E0B", bg: "rgba(245,158,11,0.16)" };
    if (status === "needs_login") return { text: "CHƯA ĐĂNG NHẬP", color: "#FB7185", bg: "rgba(244,63,94,0.16)" };
    if (status === "error" || status === "expo_go") return { text: "CẦN KIỂM TRA", color: "#FB7185", bg: "rgba(244,63,94,0.16)" };
    return { text: "ĐANG KẾT NỐI…", color: theme.primary, bg: theme.primarySoft };
  }, [status, theme]);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.bg }]} edges={["top", "left", "right"]}>
      <StatusBar style="light" />

      {/* Top Hextech Header */}
      <LinearGradient
        colors={[theme.surface2, theme.bg]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={[styles.header, { borderBottomColor: theme.border }]}
      >
        <View style={styles.headerTop}>
          <View style={styles.brandCol}>
            <View style={styles.brandRow}>
              <View style={[styles.hexEmblem, { borderColor: theme.primary, backgroundColor: theme.primarySoft }]}>
                <Ionicons name="radio" size={14} color={theme.primary} />
              </View>
              <Text style={styles.brandTitle}>LOL TRACKER</Text>
              <View style={[styles.statusBadge, { backgroundColor: statusPill.bg }]}>
                <View style={[styles.statusDotSm, { backgroundColor: statusPill.color }]} />
                <Text style={[styles.statusText, { color: statusPill.color }]}>{statusPill.text}</Text>
              </View>
            </View>
            <Text style={styles.accountSub} numberOfLines={1}>
              {selfAccount ? `${selfAccount} · Ẩn danh` : statusNote || "Radar bạn bè LMHT trực tiếp"}
            </Text>
          </View>

          <View style={styles.headerActions}>
            {status === "connected" || status === "paused" ? (
              <TouchableOpacity
                onPress={handleTogglePause}
                style={[styles.iconBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
                hitSlop={6}
              >
                <Ionicons
                  name={status === "paused" ? "play" : "pause"}
                  size={16}
                  color={status === "paused" ? "#10B981" : "#F59E0B"}
                />
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              onPress={() => setSettingsVisible(true)}
              style={[styles.iconBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
              hitSlop={6}
            >
              <Ionicons name="settings-outline" size={17} color="#CBD5E1" />
            </TouchableOpacity>
          </View>
        </View>

        {/* 3 Compact KPI Radar Cells */}
        <View style={styles.kpiRow}>
          <TouchableOpacity
            onPress={() => setFilter("online")}
            style={[
              styles.kpiCell,
              {
                backgroundColor: theme.surface,
                borderColor: filter === "online" ? theme.primary : theme.border,
              },
            ]}
            activeOpacity={0.8}
          >
            <Text style={styles.kpiLabel}>ONLINE</Text>
            <View style={styles.kpiValRow}>
              <Text style={styles.kpiNum}>{counts.online}</Text>
              <Text style={styles.kpiDenom}>/ {counts.total}</Text>
            </View>
            <Text style={styles.kpiSub} numberOfLines={1}>
              {counts.online > 0 ? "Đang hoạt động" : "Chưa ai online"}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setFilter("ingame")}
            style={[
              styles.kpiCell,
              {
                backgroundColor: theme.surface,
                borderColor: filter === "ingame" ? "#F43F5E" : theme.border,
              },
            ]}
            activeOpacity={0.8}
          >
            <Text style={styles.kpiLabel}>TRONG TRẬN</Text>
            <View style={styles.kpiValRow}>
              <Text style={[styles.kpiNum, counts.ingame > 0 && { color: "#FB7185" }]}>
                {counts.ingame}
              </Text>
            </View>
            <Text style={styles.kpiSub} numberOfLines={1}>
              {counts.ingameQueueText}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setFilter("watched")}
            style={[
              styles.kpiCell,
              {
                backgroundColor: theme.surface,
                borderColor: filter === "watched" ? "#FACC15" : theme.border,
              },
            ]}
            activeOpacity={0.8}
          >
            <Text style={styles.kpiLabel}>WATCHLIST ★</Text>
            <View style={styles.kpiValRow}>
              <Text style={[styles.kpiNum, counts.watchedOnline > 0 && { color: "#FACC15" }]}>
                {counts.watchedOnline}
              </Text>
              <Text style={styles.kpiDenom}>/ {counts.watchedTotal}</Text>
            </View>
            <Text style={styles.kpiSub} numberOfLines={1}>
              {counts.watchedTotal === 0 ? "Bấm ★ để ghim" : "Đang online"}
            </Text>
          </TouchableOpacity>
        </View>
      </LinearGradient>

      {/* Live Toast */}
      {toast ? (
        <View
          style={[
            styles.toast,
            {
              backgroundColor:
                toast.tone === "warn"
                  ? "rgba(245, 158, 11, 0.2)"
                  : toast.tone === "game"
                    ? "rgba(244, 63, 94, 0.2)"
                    : "rgba(16, 185, 129, 0.2)",
              borderColor:
                toast.tone === "warn"
                  ? "#F59E0B"
                  : toast.tone === "game"
                    ? "#FB7185"
                    : "#10B981",
            },
          ]}
        >
          <Ionicons
            name={toast.tone === "warn" ? "shield-checkmark" : "notifications"}
            size={15}
            color="#F8FAFC"
          />
          <Text style={styles.toastText}>{toast.text}</Text>
        </View>
      ) : null}

      {/* Status / Login / Expo Go / Pause Action Banners */}
      {status === "needs_login" ? (
        <View style={[styles.banner, { backgroundColor: theme.surface, borderColor: theme.primary }]}>
          <Text style={styles.bannerTitle}>Kết nối tài khoản Riot Games</Text>
          <Text style={styles.bannerDesc}>
            Đăng nhập trực tiếp trên iPhone (không qua server trung gian). App luôn giữ trạng thái ẩn danh để không làm phiền bạn bè.
          </Text>
          <TouchableOpacity
            onPress={() => setLoginVisible(true)}
            style={[styles.bannerBtn, { backgroundColor: theme.primary }]}
          >
            <Ionicons name="log-in-outline" size={17} color="#060910" />
            <Text style={styles.bannerBtnText}>Đăng nhập Riot ngay</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {status === "expo_go" ? (
        <View style={[styles.banner, { backgroundColor: theme.surface, borderColor: "#F59E0B" }]}>
          <Text style={[styles.bannerTitle, { color: "#FBBF24" }]}>
            Cần bản Build iOS Native (EAS Build)
          </Text>
          <Text style={styles.bannerDesc}>
            Bạn đang mở bằng Expo Go — ứng dụng này không hỗ trợ raw TLS socket cổng 5223 để nối thẳng Riot XMPP. Chạy{" "}
            <Text style={{ fontWeight: "700", color: "#F8FAFC" }}>npx eas build -p ios --profile preview</Text>{" "}
            (hướng dẫn chi tiết trong file mobile/README.md) để cài trực tiếp lên iPhone.
          </Text>
        </View>
      ) : null}

      {status === "paused" || status === "error" ? (
        <View
          style={[
            styles.banner,
            {
              backgroundColor: theme.surface,
              borderColor: status === "paused" ? "#F59E0B" : "#FB7185",
            },
          ]}
        >
          <Text style={styles.bannerDesc}>{statusNote}</Text>
          <View style={styles.bannerActions}>
            <TouchableOpacity
              onPress={handlePullRefresh}
              style={[styles.bannerBtnSm, { backgroundColor: theme.primary }]}
            >
              <Text style={styles.bannerBtnText}>Kết nối lại</Text>
            </TouchableOpacity>
            {status === "error" ? (
              <TouchableOpacity
                onPress={() => setLoginVisible(true)}
                style={[styles.bannerBtnSmOutline, { borderColor: theme.border }]}
              >
                <Text style={{ color: "#E2E8F0", fontSize: 12.5, fontWeight: "700" }}>
                  Đăng nhập lại
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      ) : null}

      {/* Filter Pills + Search */}
      <View style={styles.controlsWrap}>
        <View style={styles.filterRow}>
          {[
            { id: "online", label: `Online (${counts.online})` },
            { id: "ingame", label: `Đang đánh (${counts.ingame})` },
            { id: "watched", label: `★ (${counts.watchedTotal})` },
            { id: "all", label: `Tất cả (${counts.total})` },
          ].map((tab) => {
            const active = filter === tab.id;
            return (
              <TouchableOpacity
                key={tab.id}
                onPress={() => setFilter(tab.id)}
                style={[
                  styles.filterPill,
                  {
                    backgroundColor: active ? theme.primarySoft : theme.surface,
                    borderColor: active ? theme.primary : theme.border,
                  },
                ]}
              >
                <Text style={[styles.filterText, active && { color: theme.primary }]}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={[styles.searchBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Ionicons name="search" size={15} color="#64748B" />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Tìm tên Riot ID, tướng hoặc chế độ…"
            placeholderTextColor="#64748B"
            style={styles.searchInput}
            autoCapitalize="none"
            autoCorrect={false}
            clearButtonMode="while-editing"
          />
        </View>
      </View>

      {/* Online Friends List */}
      <FlatList
        data={visibleFriends}
        keyExtractor={(item) => item.puuid}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handlePullRefresh}
            tintColor={theme.primary}
          />
        }
        renderItem={({ item }) => (
          <FriendRow
            friend={item}
            theme={theme}
            nowMs={nowMs}
            onToggleWatch={handleToggleWatch}
          />
        )}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            {status === "booting" || status === "reauth" || status === "connecting" ? (
              <>
                <ActivityIndicator size="large" color={theme.primary} />
                <Text style={styles.emptyTitle}>{statusNote || "Đang kết nối Riot XMPP…"}</Text>
              </>
            ) : (
              <>
                <Ionicons name="people-outline" size={34} color="#475569" />
                <Text style={styles.emptyTitle}>
                  {query
                    ? "Không tìm thấy bạn bè phù hợp"
                    : filter === "ingame"
                      ? "Chưa có bạn bè nào đang trong trận"
                      : filter === "watched"
                        ? "Chưa có ai trong Watchlist"
                        : "Hiện chưa có bạn bè nào online"}
                </Text>
                <Text style={styles.emptySub}>
                  Kéo xuống để làm mới · Danh sách tự cập nhật tức thì khi có người online.
                </Text>
              </>
            )}
          </View>
        }
      />

      {/* Auth & Settings Modals */}
      <RiotLoginModal
        visible={loginVisible}
        theme={theme}
        onSuccess={handleLoginSuccess}
        onCancel={() => setLoginVisible(false)}
      />

      <SilentReauthBridge
        active={silentReauthActive}
        attemptId={reauthAttempt}
        onTokens={handleSilentTokens}
        onNeedsLogin={handleSilentNeedsLogin}
      />

      <LogoutCookieCleaner active={loggingOut} onDone={() => setLoggingOut(false)} />

      <SettingsModal
        visible={settingsVisible}
        theme={theme}
        settings={settings}
        selfAccount={selfAccount}
        isSignedIn={Boolean(tokensRef.current || selfAccount)}
        onUpdateSettings={handleUpdateSettings}
        onLogin={() => setLoginVisible(true)}
        onLogout={handleLogout}
        onClose={() => setSettingsVisible(false)}
      />
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <MainScreen />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  headerTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  brandCol: { flex: 1, minWidth: 0, paddingRight: 8 },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  hexEmblem: {
    width: 26,
    height: 26,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  brandTitle: {
    color: "#F8FAFC",
    fontSize: 15,
    fontWeight: "900",
    letterSpacing: 1.2,
  },
  statusBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 5,
  },
  statusDotSm: { width: 6, height: 6, borderRadius: 3 },
  statusText: { fontSize: 9.5, fontWeight: "800", letterSpacing: 0.7 },
  accountSub: {
    color: "#94A3B8",
    fontSize: 11.5,
    marginTop: 4,
  },
  headerActions: { flexDirection: "row", gap: 8 },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  kpiRow: { flexDirection: "row", gap: 8 },
  kpiCell: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 9,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  kpiLabel: {
    color: "#64748B",
    fontSize: 9.5,
    fontWeight: "800",
    letterSpacing: 0.8,
  },
  kpiValRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 4,
    marginTop: 2,
  },
  kpiNum: { color: "#F8FAFC", fontSize: 20, fontWeight: "900" },
  kpiDenom: { color: "#64748B", fontSize: 11.5, fontWeight: "600" },
  kpiSub: { color: "#94A3B8", fontSize: 10.5, marginTop: 2 },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 14,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 9,
    borderWidth: 1,
  },
  toastText: { color: "#F8FAFC", fontSize: 12.5, fontWeight: "700", flex: 1 },
  banner: {
    marginHorizontal: 14,
    marginTop: 10,
    padding: 13,
    borderRadius: 10,
    borderWidth: 1,
    gap: 8,
  },
  bannerTitle: { color: "#F8FAFC", fontSize: 14, fontWeight: "800" },
  bannerDesc: { color: "#CBD5E1", fontSize: 12.5, lineHeight: 18 },
  bannerBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: 8,
    marginTop: 2,
  },
  bannerBtnText: { color: "#060910", fontSize: 13, fontWeight: "800" },
  bannerActions: { flexDirection: "row", gap: 8 },
  bannerBtnSm: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 7,
  },
  bannerBtnSmOutline: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 7,
    borderWidth: 1,
  },
  controlsWrap: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 6,
    gap: 8,
  },
  filterRow: { flexDirection: "row", gap: 6 },
  filterPill: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 7,
    paddingVertical: 6.5,
    alignItems: "center",
  },
  filterText: { color: "#94A3B8", fontSize: 11, fontWeight: "700" },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 9,
    paddingHorizontal: 11,
    height: 38,
  },
  searchInput: {
    flex: 1,
    color: "#F8FAFC",
    fontSize: 13,
    paddingVertical: 0,
  },
  listContent: {
    paddingHorizontal: 14,
    paddingTop: 4,
    paddingBottom: 32,
    flexGrow: 1,
  },
  emptyBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 56,
    paddingHorizontal: 24,
    gap: 8,
  },
  emptyTitle: {
    color: "#CBD5E1",
    fontSize: 14,
    fontWeight: "700",
    textAlign: "center",
  },
  emptySub: {
    color: "#64748B",
    fontSize: 12,
    textAlign: "center",
    lineHeight: 17,
  },
});
