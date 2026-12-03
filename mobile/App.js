import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  FlatList,
  ImageBackground,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { BlurView } from "expo-blur";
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
import { getRegionChampion, getRegionTheme } from "./src/theme/regions";
import {
  LogoutCookieCleaner,
  RiotLoginModal,
  SilentReauthBridge,
} from "./src/components/RiotAuthWebView";
import { RadarPanel } from "./src/components/RadarPanel";
import { FriendRow } from "./src/components/FriendRow";
import { SettingsModal } from "./src/components/SettingsModal";

const STATE_PRIORITY = { dnd: 3, chat: 2, away: 1 };

function fmtClock(ts) {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function MainScreen() {
  const insets = useSafeAreaInsets();
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [watchlist, setWatchlist] = useState(() => new Set());
  const [nameMap, setNameMap] = useState(() => new Map());
  const [onlineMap, setOnlineMap] = useState(() => new Map());
  const [events, setEvents] = useState([]);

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

  const [activeTab, setActiveTab] = useState("radar"); // "radar" | "friends" | "feed"
  const [radarFilter, setRadarFilter] = useState("online"); // "online" | "ingame" | "watched"
  const [query, setQuery] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [toast, setToast] = useState(null);

  const champMapRef = useRef(new ChampionMap());
  const xmppRef = useRef(null);
  const tokensRef = useRef(null);
  const selfPuuidRef = useRef(null);
  const manualPauseRef = useRef(false);
  const settingsRef = useRef(settings);
  const watchlistRef = useRef(watchlist);
  const nameMapRef = useRef(nameMap);
  const onlineRef = useRef(onlineMap);
  const toastTimerRef = useRef(null);
  const saveNameTimerRef = useRef(null);
  const initialBurstDoneRef = useRef(false);
  const eventIdRef = useRef(1);

  settingsRef.current = settings;
  watchlistRef.current = watchlist;
  nameMapRef.current = nameMap;
  onlineRef.current = onlineMap;

  const theme = useMemo(() => getRegionTheme(settings.themeId), [settings.themeId]);
  const activeChamp = useMemo(
    () => getRegionChampion(theme, settings.regionChamps),
    [theme, settings.regionChamps],
  );

  const showToast = useCallback((text, tone = "info") => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ text, tone });
    toastTimerRef.current = setTimeout(() => setToast(null), 4200);
  }, []);

  const pushEvent = useCallback((ev) => {
    const entry = { id: String(eventIdRef.current++), ts: Date.now(), ...ev };
    setEvents((prev) => [entry, ...prev].slice(0, 60));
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
          "Expo Go không hỗ trợ TLS socket cổng 5223. Dùng file .ipa build từ GitHub Actions để kết nối trực tiếp Riot XMPP.",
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
                "Phát hiện nick đang mở LoL trên PC — đã tự ngắt XMPP di động để chống VAN 185.",
              );
              showToast("Đã tự ngắt XMPP (An toàn Vanguard 185)", "warn");
              pushEvent({
                kind: "system",
                title: "Tự ngắt XMPP chống VAN 185",
                detail: "Phát hiện tài khoản đang chạy LoL trên PC",
                watched: false,
              });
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

            const cached = nameMapRef.current.get(p.puuid);
            const label = cached?.gameName
              ? cached.tagLine
                ? `${cached.gameName}#${cached.tagLine}`
                : cached.gameName
              : p.puuid.slice(0, 8);
            const isWatched = watchlistRef.current.has(label.toLowerCase());

            if (!isOnline) {
              if (onlineRef.current.has(p.puuid)) {
                const next = new Map(onlineRef.current);
                next.delete(p.puuid);
                onlineRef.current = next;
                setOnlineMap(next);
                if (initialBurstDoneRef.current) {
                  pushEvent({
                    kind: "offline",
                    title: label,
                    detail: "Đã ngoại tuyến",
                    watched: isWatched,
                  });
                }
              }
              return;
            }

            seenInSession.add(p.puuid);
            const prevEntry = onlineRef.current.get(p.puuid);
            const summary = summarizePresence(p.lol.detail, champMapRef.current);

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

            if (initialBurstDoneRef.current) {
              const justCameOnline = !prevEntry;
              const justEnteredGame =
                prevEntry && !isInGame(prevEntry.detail) && isInGame(p.lol.detail);

              if (justEnteredGame) {
                const detailStr = [summary?.queue, summary?.champion].filter(Boolean).join(" · ") || "Vào trận";
                pushEvent({ kind: "game", title: label, detail: detailStr, watched: isWatched });
                if (isWatched) {
                  if (settingsRef.current.hapticsEnabled) {
                    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
                  }
                  showToast(`${label} vào trận (${detailStr})`, "game");
                }
              } else if (justCameOnline) {
                const detailStr = state === "dnd" ? "Đang trong trận" : state === "away" ? "Đang AFK" : "Vừa online";
                pushEvent({ kind: "online", title: label, detail: detailStr, watched: isWatched });
                if (isWatched) {
                  if (settingsRef.current.hapticsEnabled) {
                    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
                  }
                  showToast(`${label} vừa online!`, "online");
                }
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
              setStatusNote((cur) => cur || "Kết nối XMPP đã đóng. Kéo xuống để nối lại.");
            }
          },
        });

        xmppRef.current = client;
        await client.connect();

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
        setStatusNote("Ẩn danh · Real-time");
      } catch (err) {
        if (manualPauseRef.current) return;
        setStatus("error");
        setStatusNote(err?.message || "Không thể kết nối Riot XMPP");
      } finally {
        setRefreshing(false);
      }
    },
    [disconnectXmpp, pushEvent, scheduleSaveNameCache, showToast],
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
    setStatusNote("Đăng nhập Riot trực tiếp trên iPhone (không server).");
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
    if (settingsRef.current.hapticsEnabled) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
    if (status === "paused") {
      manualPauseRef.current = false;
      startSessionFlow();
    } else {
      manualPauseRef.current = true;
      disconnectXmpp();
      setStatus("paused");
      setStatusNote("Đã tạm ngắt kết nối XMPP (An toàn Vanguard khi chơi trên PC).");
    }
  }, [disconnectXmpp, startSessionFlow, status]);

  const handleCycleChampion = useCallback(() => {
    const list = theme.champions || [];
    if (list.length < 2) return;
    if (settingsRef.current.hapticsEnabled) {
      Haptics.selectionAsync().catch(() => {});
    }
    const idx = list.findIndex((c) => c.key === activeChamp.key);
    const nextChamp = list[(idx + 1) % list.length];
    const nextRegionChamps = { ...(settings.regionChamps || {}), [theme.id]: nextChamp.key };
    const nextSettings = { ...settings, regionChamps: nextRegionChamps };
    setSettings(nextSettings);
    saveSettings(nextSettings);
    showToast(`Ảnh nền ${theme.name}: ${nextChamp.name}`, "info");
  }, [activeChamp.key, settings, showToast, theme]);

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
    const watchedSummary =
      watchedTotal.length === 0
        ? "Bấm ★ để ghim"
        : watchedOnline.length === 0
          ? "Chưa online"
          : watchedOnline.length === 1
            ? `${watchedOnline[0].gameName} onl`
            : `${watchedOnline[0].gameName} +${watchedOnline.length - 1}`;
    return {
      total: allFriends.length,
      online: online.length,
      ingame: ingame.length,
      ingameQueueText: summarizeIngameQueues(ingame),
      watchedOnline: watchedOnline.length,
      watchedTotal: watchedTotal.length,
      watchedSummary,
    };
  }, [allFriends]);

  const displayedFriends = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allFriends.filter((f) => {
      if (activeTab === "radar") {
        if (radarFilter === "online" && !f.online) return false;
        if (radarFilter === "ingame" && !(f.online && f.state === "dnd")) return false;
        if (radarFilter === "watched" && !(f.watched && f.online)) return false;
      }
      if (q) {
        const hay = `${f.label} ${f.summary?.champion || ""} ${f.summary?.queue || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activeTab, allFriends, query, radarFilter]);

  const statusPill = useMemo(() => {
    if (status === "connected") return { text: "LIVE", color: "#10B981", bg: "rgba(16,185,129,0.18)" };
    if (status === "paused") return { text: "VAN GUARD", color: "#F59E0B", bg: "rgba(245,158,11,0.18)" };
    if (status === "needs_login") return { text: "SIGN IN", color: "#FB7185", bg: "rgba(244,63,94,0.18)" };
    if (status === "error" || status === "expo_go") return { text: "OFFLINE", color: "#FB7185", bg: "rgba(244,63,94,0.18)" };
    return { text: "SYNC…", color: theme.primary, bg: theme.primarySoft };
  }, [status, theme]);

  const dockBottomOffset = Math.max(insets.bottom, 10);
  const listBottomPadding = dockBottomOffset + 86;

  return (
    <View style={[styles.root, { backgroundColor: theme.bgDeep }]}>
      <StatusBar style="light" />

      {/* Full-bleed Runeterra Champion Splash Art Backdrop (Desktop V2 Signature!) */}
      <ImageBackground
        source={{ uri: activeChamp.splash }}
        resizeMode="cover"
        style={styles.backdropImg}
        imageStyle={{ opacity: 0.42 }}
      >
        <LinearGradient
          colors={[
            `${theme.bgDeep}88`,
            `${theme.bg}B8`,
            `${theme.bgDeep}F4`,
            theme.bgDeep,
          ]}
          locations={[0, 0.35, 0.72, 1]}
          style={StyleSheet.absoluteFillObject}
        />
      </ImageBackground>

      {/* Subtle ambient region top aura */}
      <LinearGradient
        colors={[theme.primarySoft, "transparent"]}
        style={styles.topAura}
        pointerEvents="none"
      />

      <SafeAreaView style={styles.safe} edges={["top", "left", "right"]}>
        {/* Floating Angular V2 Top Command Bar */}
        <View style={[styles.topBarOuter, { borderColor: theme.border }]}>
          <BlurView intensity={38} tint="dark" style={[styles.topBarBlur, { backgroundColor: theme.surface }]}>
            <LinearGradient
              colors={[theme.primary, "transparent"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.topBarGlow}
            />
            <View style={styles.topBarRow}>
              <View style={styles.brandBlock}>
                <View style={[styles.hexBadge, { borderColor: theme.primary, backgroundColor: theme.primarySoft }]}>
                  <Ionicons name="radio" size={14} color={theme.primary} />
                </View>
                <View style={styles.brandTextCol}>
                  <View style={styles.brandTitleRow}>
                    <Text style={styles.brandTitle}>LOL TRACKER</Text>
                    <View style={[styles.livePill, { backgroundColor: statusPill.bg, borderColor: statusPill.color }]}>
                      <View style={[styles.livePillDot, { backgroundColor: statusPill.color }]} />
                      <Text style={[styles.livePillText, { color: statusPill.color }]}>{statusPill.text}</Text>
                    </View>
                  </View>
                  <Text style={styles.accountSub} numberOfLines={1}>
                    {selfAccount ? `${selfAccount} · Ẩn danh` : statusNote || `${theme.name} · ${activeChamp.name}`}
                  </Text>
                </View>
              </View>

              <View style={styles.topActions}>
                <TouchableOpacity
                  onPress={handleCycleChampion}
                  style={[styles.cmdBtn, { borderColor: theme.borderSubtle }]}
                  activeOpacity={0.7}
                  hitSlop={4}
                >
                  <Ionicons name="image-outline" size={16} color={theme.accent} />
                </TouchableOpacity>
                {status === "connected" || status === "paused" ? (
                  <TouchableOpacity
                    onPress={handleTogglePause}
                    style={[
                      styles.cmdBtn,
                      {
                        borderColor: status === "paused" ? "#10B981" : "rgba(245,158,11,0.45)",
                        backgroundColor: status === "paused" ? "rgba(16,185,129,0.12)" : "rgba(245,158,11,0.10)",
                      },
                    ]}
                    activeOpacity={0.7}
                    hitSlop={4}
                  >
                    <Ionicons
                      name={status === "paused" ? "play" : "shield-checkmark-outline"}
                      size={16}
                      color={status === "paused" ? "#10B981" : "#FBBF24"}
                    />
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  onPress={() => setSettingsVisible(true)}
                  style={[styles.cmdBtn, { borderColor: theme.border, backgroundColor: theme.primarySoft }]}
                  activeOpacity={0.7}
                  hitSlop={4}
                >
                  <Ionicons name="color-palette-outline" size={16} color={theme.primary} />
                </TouchableOpacity>
              </View>
            </View>
          </BlurView>
        </View>

        {/* Live Toast Alert */}
        {toast ? (
          <View
            style={[
              styles.toast,
              {
                backgroundColor:
                  toast.tone === "warn"
                    ? "rgba(245, 158, 11, 0.24)"
                    : toast.tone === "game"
                      ? "rgba(244, 63, 94, 0.24)"
                      : toast.tone === "online"
                        ? "rgba(16, 185, 129, 0.24)"
                        : theme.surface2,
                borderColor:
                  toast.tone === "warn"
                    ? "#F59E0B"
                    : toast.tone === "game"
                      ? "#FB7185"
                      : toast.tone === "online"
                        ? "#10B981"
                        : theme.primary,
              },
            ]}
          >
            <Ionicons
              name={toast.tone === "warn" ? "shield-checkmark" : toast.tone === "info" ? "sparkles" : "notifications"}
              size={14}
              color="#FFFFFF"
            />
            <Text style={styles.toastText} numberOfLines={2}>
              {toast.text}
            </Text>
          </View>
        ) : null}

        {/* Auth / Pause / Error Banners */}
        {status === "needs_login" ? (
          <View style={[styles.actionBanner, { backgroundColor: theme.surface, borderColor: theme.primary }]}>
            <View style={styles.bannerHeadRow}>
              <Ionicons name="shield-checkmark" size={16} color={theme.primary} />
              <Text style={styles.bannerTitle}>KẾT NỐI TÀI KHOẢN RIOT GAMES</Text>
            </View>
            <Text style={styles.bannerDesc}>
              Đăng nhập trực tiếp trên iPhone (0 server). App luôn giữ trạng thái ẩn danh và tự đóng socket ngay khi ẩn app.
            </Text>
            <TouchableOpacity
              onPress={() => setLoginVisible(true)}
              style={[styles.bannerPrimaryBtn, { backgroundColor: theme.primary }]}
              activeOpacity={0.85}
            >
              <Ionicons name="log-in-outline" size={16} color="#05080F" />
              <Text style={styles.bannerPrimaryBtnText}>ĐĂNG NHẬP RIOT NGAY</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {status === "paused" || status === "error" || status === "expo_go" ? (
          <View
            style={[
              styles.actionBanner,
              {
                backgroundColor: theme.surface,
                borderColor: status === "paused" || status === "expo_go" ? "#F59E0B" : "#FB7185",
              },
            ]}
          >
            <Text style={styles.bannerDesc}>{statusNote}</Text>
            {status !== "expo_go" ? (
              <View style={styles.bannerBtnRow}>
                <TouchableOpacity
                  onPress={handlePullRefresh}
                  style={[styles.bannerMiniBtn, { backgroundColor: theme.primary }]}
                >
                  <Text style={styles.bannerPrimaryBtnText}>KẾT NỐI LẠI</Text>
                </TouchableOpacity>
                {status === "error" ? (
                  <TouchableOpacity
                    onPress={() => setLoginVisible(true)}
                    style={[styles.bannerMiniOutline, { borderColor: theme.border }]}
                  >
                    <Text style={styles.bannerOutlineText}>ĐĂNG NHẬP LẠI</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}
          </View>
        ) : null}

        {/* TAB 1 & TAB 2: RADAR / FULL FRIENDS */}
        {activeTab !== "feed" ? (
          <FlatList
            data={displayedFriends}
            keyExtractor={(item) => item.puuid}
            contentContainerStyle={[styles.listContent, { paddingBottom: listBottomPadding }]}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={handlePullRefresh}
                tintColor={theme.primary}
              />
            }
            ListHeaderComponent={
              <View style={styles.listHeader}>
                {activeTab === "radar" ? (
                  <>
                    <RadarPanel
                      theme={theme}
                      counts={counts}
                      activeFilter={radarFilter}
                      onSelectFilter={(f) => {
                        setRadarFilter(f);
                        if (settingsRef.current.hapticsEnabled) {
                          Haptics.selectionAsync().catch(() => {});
                        }
                      }}
                      regionName={theme.name}
                      champName={activeChamp.name}
                    />

                    {/* Razor-sharp V2 Segmented Filter Strip */}
                    <View style={[styles.segRow, { borderBottomColor: theme.borderSubtle }]}>
                      {[
                        { id: "online", label: `ONLINE (${counts.online})` },
                        { id: "ingame", label: `TRONG TRẬN (${counts.ingame})` },
                        { id: "watched", label: `WATCHLIST ★ (${counts.watchedOnline})` },
                      ].map((seg) => {
                        const active = radarFilter === seg.id;
                        return (
                          <TouchableOpacity
                            key={seg.id}
                            onPress={() => setRadarFilter(seg.id)}
                            style={[
                              styles.segBtn,
                              active && { borderBottomColor: theme.primary, borderBottomWidth: 2 },
                            ]}
                          >
                            <Text style={[styles.segText, active && { color: "#FFFFFF" }]}>
                              {seg.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </>
                ) : (
                  <View style={styles.friendsTabHead}>
                    <View style={[styles.searchBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                      <Ionicons name="search" size={15} color={theme.primary} />
                      <TextInput
                        value={query}
                        onChangeText={setQuery}
                        placeholder="Tìm Riot ID, tướng hoặc chế độ…"
                        placeholderTextColor="#64748B"
                        style={styles.searchInput}
                        autoCapitalize="none"
                        autoCorrect={false}
                        clearButtonMode="while-editing"
                      />
                    </View>
                    <View style={styles.friendsMetaRow}>
                      <Text style={styles.friendsMetaLabel}>
                        TỔNG {counts.total} BẠN BÈ · {counts.online} ONLINE · {counts.watchedTotal} ★
                      </Text>
                    </View>
                  </View>
                )}
              </View>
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
              <View style={[styles.emptyBox, { borderColor: theme.borderSubtle, backgroundColor: theme.surface }]}>
                {status === "booting" || status === "reauth" || status === "connecting" ? (
                  <>
                    <ActivityIndicator size="large" color={theme.primary} />
                    <Text style={styles.emptyTitle}>{statusNote || "Đang đồng bộ Riot XMPP…"}</Text>
                  </>
                ) : (
                  <>
                    <Ionicons name="radio-outline" size={30} color={theme.primary} />
                    <Text style={styles.emptyTitle}>
                      {query
                        ? "Không tìm thấy bạn bè phù hợp"
                        : activeTab === "radar" && radarFilter === "ingame"
                          ? "Chưa có bạn bè nào đang trong trận"
                          : activeTab === "radar" && radarFilter === "watched"
                            ? "Chưa có bạn Watchlist ★ nào online"
                            : "Hiện chưa có bạn bè nào online"}
                    </Text>
                    <Text style={styles.emptySub}>
                      Kéo xuống để làm mới · Danh sách tự cập nhật tức thì qua XMPP.
                    </Text>
                  </>
                )}
              </View>
            }
          />
        ) : (
          /* TAB 3: LIVE EVENT TIMELINE (Desktop V2 Notification Timeline style!) */
          <FlatList
            data={events}
            keyExtractor={(item) => item.id}
            contentContainerStyle={[styles.listContent, { paddingBottom: listBottomPadding }]}
            showsVerticalScrollIndicator={false}
            ListHeaderComponent={
              <View style={styles.feedHeadRow}>
                <View style={styles.feedHeadLeft}>
                  <View style={[styles.livePillDot, { backgroundColor: theme.primary }]} />
                  <Text style={styles.feedHeadTitle}>DÒNG SỰ KIỆN TRỰC TIẾP</Text>
                </View>
                {events.length > 0 ? (
                  <TouchableOpacity onPress={() => setEvents([])}>
                    <Text style={[styles.feedClearText, { color: theme.primary }]}>XÓA</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            }
            renderItem={({ item }) => {
              const dotColor =
                item.kind === "game"
                  ? "#F43F5E"
                  : item.kind === "online"
                    ? "#10B981"
                    : item.kind === "system"
                      ? "#F59E0B"
                      : "#64748B";
              return (
                <View style={[styles.eventRow, { backgroundColor: theme.surface, borderColor: theme.borderSubtle }]}>
                  <View style={[styles.eventNode, { backgroundColor: dotColor }]} />
                  <View style={styles.eventBody}>
                    <View style={styles.eventTop}>
                      <Text style={styles.eventTitle} numberOfLines={1}>
                        {item.watched ? "★ " : ""}
                        {item.title}
                      </Text>
                      <Text style={styles.eventTime}>{fmtClock(item.ts)}</Text>
                    </View>
                    <Text style={styles.eventDetail} numberOfLines={2}>
                      {item.detail}
                    </Text>
                  </View>
                </View>
              );
            }}
            ListEmptyComponent={
              <View style={[styles.emptyBox, { borderColor: theme.borderSubtle, backgroundColor: theme.surface }]}>
                <Ionicons name="pulse-outline" size={30} color={theme.primary} />
                <Text style={styles.emptyTitle}>Chưa có biến động mới</Text>
                <Text style={styles.emptySub}>
                  Mọi lần bạn bè vừa online, vào trận hoặc thoát game trong phiên mở app sẽ hiện trực tiếp tại đây.
                </Text>
              </View>
            }
          />
        )}
      </SafeAreaView>

      {/* Floating Angular V2 Bottom Dock (Frosted Obsidian Glass) */}
      <View
        style={[
          styles.dockOuter,
          { bottom: dockBottomOffset, borderColor: theme.border },
        ]}
      >
        <BlurView intensity={48} tint="dark" style={[styles.dockBlur, { backgroundColor: theme.surface2 }]}>
          <LinearGradient
            colors={["transparent", theme.primary, "transparent"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.dockTopLine}
          />
          <View style={styles.dockRow}>
            {[
              { id: "radar", label: "RADAR", icon: "radio", badge: counts.online },
              { id: "friends", label: "BẠN BÈ", icon: "people", badge: 0 },
              { id: "feed", label: "HOẠT ĐỘNG", icon: "pulse", badge: events.length },
            ].map((item) => {
              const active = activeTab === item.id;
              return (
                <TouchableOpacity
                  key={item.id}
                  onPress={() => {
                    setActiveTab(item.id);
                    if (settingsRef.current.hapticsEnabled) {
                      Haptics.selectionAsync().catch(() => {});
                    }
                  }}
                  style={[styles.dockItem, active && { backgroundColor: theme.primarySoft }]}
                  activeOpacity={0.75}
                >
                  {active ? (
                    <View style={[styles.dockActiveBar, { backgroundColor: theme.primary }]} />
                  ) : null}
                  <View style={styles.dockIconWrap}>
                    <Ionicons
                      name={active ? item.icon : `${item.icon}-outline`}
                      size={19}
                      color={active ? theme.primary : "#94A3B8"}
                    />
                    {item.badge > 0 ? (
                      <View style={[styles.dockBadge, { backgroundColor: item.id === "radar" ? "#10B981" : theme.primary }]}>
                        <Text style={styles.dockBadgeText}>
                          {item.badge > 99 ? "99+" : item.badge}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={[styles.dockLabel, active && { color: "#FFFFFF" }]}>
                    {item.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </BlurView>
      </View>

      {/* Modals & Invisible Auth Bridges */}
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
    </View>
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
  root: { flex: 1 },
  backdropImg: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: "56%",
  },
  topAura: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 150,
  },
  safe: { flex: 1 },
  topBarOuter: {
    marginHorizontal: 12,
    marginTop: 6,
    borderWidth: 1,
    borderRadius: 2,
    overflow: "hidden",
  },
  topBarBlur: {
    position: "relative",
  },
  topBarGlow: {
    height: 1.5,
    width: "100%",
  },
  topBarRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  brandBlock: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
    minWidth: 0,
    paddingRight: 8,
  },
  hexBadge: {
    width: 32,
    height: 32,
    borderRadius: 2,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  brandTextCol: {
    flex: 1,
    minWidth: 0,
  },
  brandTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  brandTitle: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontWeight: "900",
    letterSpacing: 1.6,
  },
  livePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 2,
    borderWidth: StyleSheet.hairlineWidth,
  },
  livePillDot: { width: 5, height: 5, borderRadius: 3 },
  livePillText: { fontSize: 8.5, fontWeight: "900", letterSpacing: 0.8 },
  accountSub: {
    color: "#94A3B8",
    fontSize: 11,
    marginTop: 2,
  },
  topActions: {
    flexDirection: "row",
    gap: 6,
  },
  cmdBtn: {
    width: 32,
    height: 32,
    borderRadius: 2,
    borderWidth: 1,
    backgroundColor: "rgba(0, 0, 0, 0.30)",
    alignItems: "center",
    justifyContent: "center",
  },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 12,
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 2,
    borderWidth: 1,
  },
  toastText: { color: "#FFFFFF", fontSize: 12, fontWeight: "700", flex: 1 },
  actionBanner: {
    marginHorizontal: 12,
    marginTop: 10,
    padding: 13,
    borderRadius: 2,
    borderWidth: 1,
    gap: 8,
  },
  bannerHeadRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  bannerTitle: { color: "#FFFFFF", fontSize: 12, fontWeight: "900", letterSpacing: 1.1 },
  bannerDesc: { color: "#CBD5E1", fontSize: 12, lineHeight: 17 },
  bannerPrimaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: 2,
    marginTop: 2,
  },
  bannerPrimaryBtnText: { color: "#05080F", fontSize: 11.5, fontWeight: "900", letterSpacing: 0.9 },
  bannerBtnRow: { flexDirection: "row", gap: 8 },
  bannerMiniBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 2 },
  bannerMiniOutline: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 2, borderWidth: 1 },
  bannerOutlineText: { color: "#E2E8F0", fontSize: 11.5, fontWeight: "800", letterSpacing: 0.6 },
  listContent: {
    paddingHorizontal: 12,
    paddingTop: 10,
    flexGrow: 1,
  },
  listHeader: {
    marginBottom: 10,
    gap: 10,
  },
  segRow: {
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  segBtn: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 9,
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  segText: {
    color: "#94A3B8",
    fontSize: 10.5,
    fontWeight: "800",
    letterSpacing: 0.9,
    fontVariant: ["tabular-nums"],
  },
  friendsTabHead: {
    gap: 8,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    borderWidth: 1,
    borderRadius: 2,
    paddingHorizontal: 12,
    height: 40,
  },
  searchInput: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 13,
    paddingVertical: 0,
  },
  friendsMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  friendsMetaLabel: {
    color: "#94A3B8",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.1,
    fontVariant: ["tabular-nums"],
  },
  feedHeadRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  feedHeadLeft: { flexDirection: "row", alignItems: "center", gap: 7 },
  feedHeadTitle: { color: "#F8FAFC", fontSize: 11, fontWeight: "900", letterSpacing: 1.4 },
  feedClearText: { fontSize: 10.5, fontWeight: "900", letterSpacing: 0.9 },
  eventRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 2,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginBottom: 7,
    gap: 11,
  },
  eventNode: {
    width: 8,
    height: 8,
    transform: [{ rotate: "45deg" }],
  },
  eventBody: { flex: 1, minWidth: 0 },
  eventTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  eventTitle: { color: "#F8FAFC", fontSize: 13.5, fontWeight: "800", flex: 1 },
  eventTime: { color: "#64748B", fontSize: 11, fontWeight: "700", fontVariant: ["tabular-nums"] },
  eventDetail: { color: "#94A3B8", fontSize: 12, marginTop: 2 },
  emptyBox: {
    borderWidth: 1,
    borderRadius: 2,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 44,
    paddingHorizontal: 22,
    gap: 8,
    marginTop: 8,
  },
  emptyTitle: {
    color: "#E2E8F0",
    fontSize: 13.5,
    fontWeight: "800",
    textAlign: "center",
  },
  emptySub: {
    color: "#94A3B8",
    fontSize: 12,
    textAlign: "center",
    lineHeight: 17,
  },
  dockOuter: {
    position: "absolute",
    left: 14,
    right: 14,
    borderWidth: 1,
    borderRadius: 2,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.55,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 12,
  },
  dockBlur: {
    position: "relative",
  },
  dockTopLine: {
    height: 1.5,
    width: "100%",
  },
  dockRow: {
    flexDirection: "row",
    height: 58,
  },
  dockItem: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    position: "relative",
  },
  dockActiveBar: {
    position: "absolute",
    top: 0,
    left: "24%",
    right: "24%",
    height: 2,
  },
  dockIconWrap: {
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
  },
  dockBadge: {
    position: "absolute",
    top: -4,
    right: -13,
    minWidth: 16,
    height: 14,
    borderRadius: 2,
    paddingHorizontal: 3,
    alignItems: "center",
    justifyContent: "center",
  },
  dockBadgeText: {
    color: "#05080F",
    fontSize: 8.5,
    fontWeight: "900",
    fontVariant: ["tabular-nums"],
  },
  dockLabel: {
    color: "#94A3B8",
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1.0,
  },
});
