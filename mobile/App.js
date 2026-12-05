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
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useFonts } from "expo-font";
import { ChakraPetch_600SemiBold } from "@expo-google-fonts/chakra-petch/600SemiBold";
import { ChakraPetch_700Bold } from "@expo-google-fonts/chakra-petch/700Bold";
import { BeVietnamPro_400Regular } from "@expo-google-fonts/be-vietnam-pro/400Regular";
import { BeVietnamPro_500Medium } from "@expo-google-fonts/be-vietnam-pro/500Medium";
import { BeVietnamPro_600SemiBold } from "@expo-google-fonts/be-vietnam-pro/600SemiBold";
import { BeVietnamPro_700Bold } from "@expo-google-fonts/be-vietnam-pro/700Bold";
import { JetBrainsMono_500Medium } from "@expo-google-fonts/jetbrains-mono/500Medium";
import { JetBrainsMono_600SemiBold } from "@expo-google-fonts/jetbrains-mono/600SemiBold";
import { JetBrainsMono_700Bold } from "@expo-google-fonts/jetbrains-mono/700Bold";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";

import {
  decodeJwtPayload,
  extractSelfAccountFromTokens,
  fetchEntitlementsToken,
  fetchPasToken,
} from "./src/riot/rso";
import { ChampionMap } from "./src/riot/champions";
import {
  isInGame,
  resolvePresenceActivity,
  summarizeIngameQueues,
} from "./src/riot/presence";
import { computeSelfSpotlightStats, fetchMatchHistoryByPuuid } from "./src/riot/matchhistory";
import {
  analyzeRecentForm,
  fetchSpectatorActiveGame,
  scoutLivePlayers,
} from "./src/riot/livegame";
import { MobileRiotXmppClient, isNativeTlsAvailable } from "./src/riot/xmpp-client";
import {
  DEFAULT_SETTINGS,
  clearSessionTokens,
  loadChatHistory,
  loadNameCache,
  loadSessionTokens,
  loadSettings,
  loadWatchlist,
  saveChatHistory,
  saveNameCache,
  saveSessionTokens,
  saveSettings,
  saveWatchlist,
} from "./src/store/storage";
import { getRegionChampion, getRegionTheme } from "./src/theme/regions";
import { FONTS } from "./src/theme/typography";
import {
  ChamferCard,
  DiamondDot,
  HextechBackdrop,
  HexAvatar,
  SlantedPill,
} from "./src/components/HextechPrimitives";
import {
  LogoutCookieCleaner,
  RiotLoginModal,
  SilentReauthBridge,
} from "./src/components/RiotAuthWebView";
import { SpotlightCard } from "./src/components/SpotlightCard";
import { RadarPanel } from "./src/components/RadarPanel";
import { FriendRow } from "./src/components/FriendRow";
import { SettingsTab } from "./src/components/SettingsModal";
import { MatchHistoryModal } from "./src/components/MatchHistoryModal";
import { ChatModal } from "./src/components/ChatModal";
import { ChatInboxTab } from "./src/components/ChatInboxTab";
import { LiveGameModal } from "./src/components/LiveGameModal";

const STATE_PRIORITY = { dnd: 4, chat: 3, away: 2, mobile: 1 };

function fmtClock(ts) {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

const keyExtractorFriend = (item) => item.puuid;
const keyExtractorEvent = (item) => item.id;

const EventRow = React.memo(function EventRow({ item, theme }) {
  const dotColor =
    item.kind === "game"
      ? "#F43F5E"
      : item.kind === "online"
        ? "#10B981"
        : item.kind === "system"
          ? "#F59E0B"
          : "#64748B";
  return (
    <View
      style={[
        styles.eventCard,
        { backgroundColor: theme.surface, borderColor: theme.borderSubtle },
      ]}
    >
      <View style={[styles.eventLeftBar, { backgroundColor: dotColor }]} />
      <View style={styles.eventRow}>
        <DiamondDot size={7} color={dotColor} />
        <View style={styles.eventBody}>
          <Text style={styles.eventTitle} numberOfLines={1}>
            {item.title}
            {item.watched ? " ★" : ""}
          </Text>
          <Text style={styles.eventDetail} numberOfLines={2}>
            {item.detail}
          </Text>
        </View>
        <Text style={[styles.eventTime, { color: theme.primary }]}>{fmtClock(item.ts)}</Text>
      </View>
    </View>
  );
});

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
  const [selfIconId, setSelfIconId] = useState(null);
  const [selfLevel, setSelfLevel] = useState(null);
  const [selfStats, setSelfStats] = useState(null);
  const [loginVisible, setLoginVisible] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [reauthAttempt, setReauthAttempt] = useState(0);
  const [silentReauthActive, setSilentReauthActive] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Match History modal state (tap any friend row or your own Spotlight card!)
  const [historyPlayer, setHistoryPlayer] = useState(null);
  const [historyMatches, setHistoryMatches] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState(null);
  const matchCacheRef = useRef(new Map()); // puuid -> { ts, matches, profileIcon, summonerLevel }
  const historyReqRef = useRef(0);

  // 1-on-1 Riot XMPP Friend Chat state
  const [chatThreads, setChatThreads] = useState({}); // puuid -> Message[]
  const [unreadByPuuid, setUnreadByPuuid] = useState({}); // puuid -> number
  const [activeChatPuuid, setActiveChatPuuid] = useState(null);
  const [loadingArchive, setLoadingArchive] = useState(false);
  const chatThreadsRef = useRef({});
  const activeChatPuuidRef = useRef(null);
  const saveChatsTimerRef = useRef(null);
  const archiveFetchedRef = useRef(new Set());

  // Live Game Scout modal state (tap any friend's red IN-GAME / timer pill!)
  const [liveGamePuuid, setLiveGamePuuid] = useState(null);
  const [liveFriendForm, setLiveFriendForm] = useState(null);
  const [liveSpectator, setLiveSpectator] = useState({
    loading: false,
    reason: null,
    message: null,
    game: null,
    scouting: false,
    formsMap: new Map(),
  });
  const liveReqRef = useRef(0);

  const [activeTab, setActiveTab] = useState("radar"); // "radar" | "friends" | "chat" | "feed" | "settings"
  const [radarFilter, setRadarFilter] = useState("online"); // "online" | "ingame" | "watched"
  const [rosterFilter, setRosterFilter] = useState("all"); // "all" | "online" | "watched" | "offline"
  const [query, setQuery] = useState("");
  const [nowMinute, setNowMinute] = useState(() => Math.floor(Date.now() / 60_000));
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
  const resourcesByPuuidRef = useRef(new Map()); // puuid -> Map<fullJid, activityEntry>
  const toastTimerRef = useRef(null);
  const saveNameTimerRef = useRef(null);
  const retryTimerRef = useRef(null);
  const retryCountRef = useRef(0);
  const connectSeqRef = useRef(0);
  const initialBurstDoneRef = useRef(false);
  const eventIdRef = useRef(1);

  // Coalesced 200ms UI batcher: collapses 200+ XMPP burst packets into 1 single React render!
  const dirtyOnlineRef = useRef(false);
  const dirtyNameRef = useRef(false);
  const pendingEventsRef = useRef([]);
  const flushTimerRef = useRef(null);

  settingsRef.current = settings;
  watchlistRef.current = watchlist;
  nameMapRef.current = nameMap;
  onlineRef.current = onlineMap;
  chatThreadsRef.current = chatThreads;
  activeChatPuuidRef.current = activeChatPuuid;

  const theme = useMemo(() => getRegionTheme(settings.themeId), [settings.themeId]);
  const activeChamp = useMemo(
    () => getRegionChampion(theme, settings.regionChamps),
    [theme, settings.regionChamps],
  );

  const flushPresenceBatch = useCallback(() => {
    flushTimerRef.current = null;
    if (dirtyOnlineRef.current) {
      dirtyOnlineRef.current = false;
      setOnlineMap(new Map(onlineRef.current));
    }
    if (dirtyNameRef.current) {
      dirtyNameRef.current = false;
      setNameMap(new Map(nameMapRef.current));
    }
    if (pendingEventsRef.current.length > 0) {
      const batch = pendingEventsRef.current;
      pendingEventsRef.current = [];
      setEvents((prev) => [...batch.reverse(), ...prev].slice(0, 60));
    }
  }, []);

  const schedulePresenceFlush = useCallback(() => {
    if (flushTimerRef.current) return;
    flushTimerRef.current = setTimeout(flushPresenceBatch, 200);
  }, [flushPresenceBatch]);

  const showToast = useCallback((text, tone = "info", onPress = null) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ text, tone, onPress });
    toastTimerRef.current = setTimeout(() => setToast(null), 4200);
  }, []);

  const scheduleSaveChats = useCallback(() => {
    if (saveChatsTimerRef.current) return;
    saveChatsTimerRef.current = setTimeout(() => {
      saveChatsTimerRef.current = null;
      saveChatHistory(chatThreadsRef.current);
    }, 800);
  }, []);

  const appendChatMessages = useCallback(
    (peerPuuid, incomingList, { markUnread = false } = {}) => {
      if (!peerPuuid || !Array.isArray(incomingList) || incomingList.length === 0) return 0;
      const existing = Array.isArray(chatThreadsRef.current[peerPuuid])
        ? chatThreadsRef.current[peerPuuid]
        : [];
      const nextList = [...existing];
      let addedCount = 0;
      let addedIncoming = 0;

      for (const msg of incomingList) {
        if (!msg?.body) continue;
        const dup = nextList.some(
          (x) =>
            (msg.id && x.id === msg.id) ||
            (x.direction === msg.direction &&
              x.body === msg.body &&
              Math.abs((x.ts || 0) - (msg.ts || 0)) < 4000),
        );
        if (dup) continue;
        nextList.push({
          id: msg.id || `${peerPuuid}_${msg.ts || Date.now()}_${nextList.length}`,
          peerPuuid,
          peerJid: msg.peerJid || "",
          direction: msg.direction === "out" ? "out" : "in",
          body: msg.body,
          ts: Number(msg.ts || Date.now()),
        });
        addedCount++;
        if (msg.direction !== "out") addedIncoming++;
      }

      if (addedCount === 0) return 0;
      nextList.sort((a, b) => (a.ts || 0) - (b.ts || 0));
      const trimmed = nextList.slice(-80);
      const nextThreads = { ...chatThreadsRef.current, [peerPuuid]: trimmed };
      chatThreadsRef.current = nextThreads;
      setChatThreads(nextThreads);
      scheduleSaveChats();

      if (markUnread && addedIncoming > 0 && activeChatPuuidRef.current !== peerPuuid) {
        setUnreadByPuuid((prev) => ({
          ...prev,
          [peerPuuid]: (prev[peerPuuid] || 0) + addedIncoming,
        }));
      }
      return addedCount;
    },
    [scheduleSaveChats],
  );

  const pushEvent = useCallback(
    (ev) => {
      pendingEventsRef.current.push({ id: String(eventIdRef.current++), ts: Date.now(), ...ev });
      schedulePresenceFlush();
    },
    [schedulePresenceFlush],
  );

  const scheduleSaveNameCache = useCallback(() => {
    if (saveNameTimerRef.current) return;
    saveNameTimerRef.current = setTimeout(() => {
      saveNameTimerRef.current = null;
      saveNameCache(nameMapRef.current);
    }, 3000);
  }, []);

  const disconnectXmpp = useCallback(() => {
    connectSeqRef.current += 1;
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    if (xmppRef.current) {
      try {
        xmppRef.current.close();
      } catch {}
      xmppRef.current = null;
    }
  }, []);

  const triggerSilentReauth = useCallback(() => {
    setStatus("reauth");
    setStatusNote("Đang tự làm mới phiên Riot…");
    setReauthAttempt((n) => n + 1);
    setSilentReauthActive(true);
  }, []);

  const ensureEntitlementsToken = useCallback(async () => {
    const sess = tokensRef.current;
    if (!sess?.access_token) throw new Error("Bạn chưa đăng nhập tài khoản Riot.");
    if (sess.entitlementsToken && sess.expiresAt > Date.now() + 60_000) {
      return sess.entitlementsToken;
    }
    const ent = await fetchEntitlementsToken(sess.access_token);
    const updated = { ...sess, entitlementsToken: ent };
    tokensRef.current = updated;
    saveSessionTokens(updated);
    return ent;
  }, []);

  const syncSelfProfileIcon = useCallback(async () => {
    const puuid = selfPuuidRef.current;
    const sess = tokensRef.current;
    if (!puuid || !sess?.access_token) return;
    try {
      await champMapRef.current.load();
      const entitlementsToken = await ensureEntitlementsToken();
      const res = await fetchMatchHistoryByPuuid({
        accessToken: sess.access_token,
        entitlementsToken,
        pasToken: sess.pasToken,
        puuid,
        count: 15,
        champMap: champMapRef.current,
      });
      if (Array.isArray(res.matches)) {
        setSelfStats(computeSelfSpotlightStats(res.matches));
        matchCacheRef.current.set(puuid, {
          ts: Date.now(),
          matches: res.matches,
          profileIcon: res.profileIcon,
          summonerLevel: res.summonerLevel,
        });
      }
      if (res.profileIcon) {
        setSelfIconId(res.profileIcon);
        if (tokensRef.current) {
          tokensRef.current = {
            ...tokensRef.current,
            selfIconId: res.profileIcon,
            selfLevel: res.summonerLevel || tokensRef.current.selfLevel || null,
          };
          saveSessionTokens(tokensRef.current);
        }
      }
      if (res.summonerLevel) {
        setSelfLevel(res.summonerLevel);
      }
    } catch {}
  }, [ensureEntitlementsToken]);

  const loadMatchHistoryFor = useCallback(
    async (player, { force = false } = {}) => {
      if (!player?.puuid) return;
      const reqId = ++historyReqRef.current;
      setHistoryPlayer(player);
      setHistoryError(null);

      const cached = matchCacheRef.current.get(player.puuid);
      if (!force && cached && Date.now() - cached.ts < 120_000) {
        setHistoryMatches(cached.matches);
        setHistoryLoading(false);
        return;
      }

      setHistoryMatches(cached?.matches || []);
      setHistoryLoading(true);

      try {
        await champMapRef.current.load();
        const sess = tokensRef.current;
        if (!sess?.access_token) {
          throw new Error("Bạn cần đăng nhập Riot trước để xem lịch sử đấu.");
        }
        const entitlementsToken = await ensureEntitlementsToken();
        const res = await fetchMatchHistoryByPuuid({
          accessToken: sess.access_token,
          entitlementsToken,
          pasToken: sess.pasToken,
          puuid: player.puuid,
          count: 15,
          champMap: champMapRef.current,
        });
        if (historyReqRef.current !== reqId) return;

        matchCacheRef.current.set(player.puuid, { ts: Date.now(), ...res });
        setHistoryMatches(res.matches);
        if (selfPuuidRef.current && player.puuid === selfPuuidRef.current) {
          setSelfStats(computeSelfSpotlightStats(res.matches));
        }

        // Enrich player header + backfill missing avatar into nameMap / selfIconId!
        const freshAvatarUrl = res.profileIcon
          ? champMapRef.current.profileIconUrl(res.profileIcon)
          : player.avatarUrl;
        if (freshAvatarUrl || res.summonerLevel) {
          setHistoryPlayer((cur) =>
            cur && cur.puuid === player.puuid
              ? {
                  ...cur,
                  avatarUrl: freshAvatarUrl || cur.avatarUrl,
                  level: res.summonerLevel || cur.level || null,
                }
              : cur,
          );
        }
        if (res.profileIcon) {
          if (selfPuuidRef.current && player.puuid === selfPuuidRef.current) {
            setSelfIconId(res.profileIcon);
            if (res.summonerLevel) setSelfLevel(res.summonerLevel);
            if (tokensRef.current) {
              tokensRef.current = {
                ...tokensRef.current,
                selfIconId: res.profileIcon,
                selfLevel: res.summonerLevel || tokensRef.current.selfLevel || null,
              };
              saveSessionTokens(tokensRef.current);
            }
          } else {
            const existing = nameMapRef.current.get(player.puuid);
            if (existing && existing.iconId !== res.profileIcon) {
              nameMapRef.current.set(player.puuid, { ...existing, iconId: res.profileIcon });
              dirtyNameRef.current = true;
              flushPresenceBatch();
              scheduleSaveNameCache();
            }
          }
        }
      } catch (err) {
        if (historyReqRef.current !== reqId) return;
        setHistoryError(err?.message || "Không tải được lịch sử đấu.");
      } finally {
        if (historyReqRef.current === reqId) {
          setHistoryLoading(false);
        }
      }
    },
    [ensureEntitlementsToken, flushPresenceBatch, scheduleSaveNameCache],
  );

  const handleOpenFriendHistory = useCallback(
    (friend) => {
      if (settingsRef.current.hapticsEnabled) {
        Haptics.selectionAsync().catch(() => {});
      }
      loadMatchHistoryFor({
        puuid: friend.puuid,
        gameName: friend.gameName,
        tagLine: friend.tagLine,
        avatarUrl: friend.avatarUrl,
        level: null,
      });
    },
    [loadMatchHistoryFor],
  );

  const handleOpenSelfHistory = useCallback(() => {
    const puuid = selfPuuidRef.current;
    if (!puuid) return;
    if (settingsRef.current.hapticsEnabled) {
      Haptics.selectionAsync().catch(() => {});
    }
    const [gName, tLine] = (selfAccount || "Bạn").split("#");
    const avatarUrl = selfIconId ? champMapRef.current.profileIconUrl(selfIconId) : null;
    loadMatchHistoryFor({
      puuid,
      gameName: gName,
      tagLine: tLine || "",
      avatarUrl,
      level: selfLevel,
      isSelf: true,
    });
  }, [loadMatchHistoryFor, selfAccount, selfIconId, selfLevel]);

  const handleCloseHistory = useCallback(() => {
    historyReqRef.current += 1;
    setHistoryPlayer(null);
  }, []);

  const handleRefreshHistory = useCallback(() => {
    if (historyPlayer) {
      loadMatchHistoryFor(historyPlayer, { force: true });
    }
  }, [historyPlayer, loadMatchHistoryFor]);

  const handleOpenChat = useCallback((peer) => {
    if (!peer?.puuid) return;
    if (settingsRef.current.hapticsEnabled) {
      Haptics.selectionAsync().catch(() => {});
    }
    // Close MatchHistoryModal first so iOS never stacks two full modals
    setHistoryPlayer(null);
    setActiveChatPuuid(peer.puuid);
    setUnreadByPuuid((prev) => {
      if (!prev[peer.puuid]) return prev;
      const next = { ...prev };
      delete next[peer.puuid];
      return next;
    });

    const client = xmppRef.current;
    if (client && !client.closed && !archiveFetchedRef.current.has(peer.puuid)) {
      archiveFetchedRef.current.add(peer.puuid);
      const targetJid =
        peer.jid ||
        onlineRef.current.get(peer.puuid)?.jid ||
        nameMapRef.current.get(peer.puuid)?.jid ||
        peer.puuid;
      setLoadingArchive(true);
      client
        .fetchArchive(targetJid)
        .then((archived) => {
          if (Array.isArray(archived) && archived.length > 0) {
            appendChatMessages(peer.puuid, archived, { markUnread: false });
          }
        })
        .catch(() => {})
        .finally(() => {
          setLoadingArchive(false);
        });
    }
  }, [appendChatMessages]);

  const handleCloseChat = useCallback(() => {
    setActiveChatPuuid(null);
    setLoadingArchive(false);
  }, []);

  const loadLiveGameFor = useCallback(
    async (friend, { apiKeyOverride = null } = {}) => {
      if (!friend?.puuid) return;
      const reqId = ++liveReqRef.current;
      setHistoryPlayer(null);
      setActiveChatPuuid(null);
      setLiveGamePuuid(friend.puuid);
      setLiveFriendForm(null);

      const apiKey = (apiKeyOverride ?? settingsRef.current.riotApiKey ?? "").trim();
      const platform = settingsRef.current.riotPlatform || "vn2";

      setLiveSpectator({
        loading: Boolean(apiKey),
        reason: apiKey ? null : "no_key",
        message: null,
        game: null,
        scouting: false,
        formsMap: new Map(),
      });

      await champMapRef.current.load().catch(() => {});
      if (liveReqRef.current !== reqId) return;

      // 1) Parallel: fetch friend's own 10-match form via zero-key Riot SGP
      const loadOwnForm = async () => {
        try {
          const cached = matchCacheRef.current.get(friend.puuid);
          let matches = cached && Date.now() - cached.ts < 120_000 ? cached.matches : null;
          if (!matches && tokensRef.current?.access_token) {
            const entitlementsToken = await ensureEntitlementsToken();
            const res = await fetchMatchHistoryByPuuid({
              accessToken: tokensRef.current.access_token,
              entitlementsToken,
              pasToken: tokensRef.current.pasToken,
              puuid: friend.puuid,
              count: 10,
              champMap: champMapRef.current,
            });
            matches = res.matches;
            matchCacheRef.current.set(friend.puuid, { ts: Date.now(), ...res });
          }
          if (liveReqRef.current !== reqId || !matches) return;
          setLiveFriendForm(
            analyzeRecentForm(matches, null, friend.summary?.champion || null),
          );
        } catch {}
      };
      loadOwnForm();

      // 2) If user provided an optional Riot API Key, fetch full 5v5 Spectator + scout all 10 players!
      if (!apiKey) return;
      try {
        const specRes = await fetchSpectatorActiveGame({
          gameName: friend.gameName,
          tagLine: friend.tagLine,
          puuid: friend.puuid,
          apiKey,
          platform,
          champMap: champMapRef.current,
        });
        if (liveReqRef.current !== reqId) return;

        if (!specRes.ok || !specRes.game) {
          setLiveSpectator({
            loading: false,
            reason: specRes.reason,
            message: specRes.message || null,
            game: null,
            scouting: false,
            formsMap: new Map(),
          });
          return;
        }

        setLiveSpectator({
          loading: false,
          reason: "ok",
          message: null,
          game: specRes.game,
          scouting: true,
          formsMap: new Map(),
        });

        // Scout all 10 live players' Rank/LP (LEAGUE-V4) + Live Champion Mastery (CHAMPION-MASTERY-V4)!
        const formsMap = await scoutLivePlayers({
          players: specRes.game.participants,
          apiKey,
          platform,
        });
        if (liveReqRef.current !== reqId) return;
        setLiveSpectator((cur) => ({
          ...cur,
          scouting: false,
          formsMap,
        }));
      } catch (err) {
        if (liveReqRef.current !== reqId) return;
        setLiveSpectator({
          loading: false,
          reason: "error",
          message: err?.message || "Không thể kết nối Riot Spectator",
          game: null,
          scouting: false,
          formsMap: new Map(),
        });
      }
    },
    [ensureEntitlementsToken],
  );

  const handleOpenLiveGame = useCallback(
    (friend) => {
      if (settingsRef.current.hapticsEnabled) {
        Haptics.selectionAsync().catch(() => {});
      }
      loadLiveGameFor(friend);
    },
    [loadLiveGameFor],
  );

  const handleCloseLiveGame = useCallback(() => {
    liveReqRef.current += 1;
    setLiveGamePuuid(null);
  }, []);

  const handleSendMessage = useCallback(
    async (peer, text) => {
      const client = xmppRef.current;
      if (!client || client.closed) {
        showToast("Chưa kết nối Riot XMPP — không gửi được tin nhắn", "warn");
        return false;
      }
      const targetJid =
        peer.jid ||
        onlineRef.current.get(peer.puuid)?.jid ||
        nameMapRef.current.get(peer.puuid)?.jid ||
        peer.puuid;
      try {
        const sent = client.sendMessage(targetJid, text);
        appendChatMessages(peer.puuid, [sent], { markUnread: false });
        if (settingsRef.current.hapticsEnabled) {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        }
        return true;
      } catch (err) {
        showToast(err?.message || "Gửi tin nhắn thất bại", "warn");
        return false;
      }
    },
    [appendChatMessages, showToast],
  );

  const connectWithTokens = useCallback(
    async (tokens, { fromCache = false } = {}) => {
      if (!isNativeTlsAvailable()) {
        setStatus("expo_go");
        setStatusNote(
          "Expo Go không hỗ trợ TLS socket cổng 5223. Cài file LoLTracker-unsigned.ipa để kết nối thẳng Riot XMPP.",
        );
        return;
      }

      disconnectXmpp();
      const mySeq = connectSeqRef.current;
      manualPauseRef.current = false;
      initialBurstDoneRef.current = false;
      setStatus("connecting");
      setStatusNote(
        retryCountRef.current > 0
          ? `Đang tự kết nối lại Riot XMPP (lần ${retryCountRef.current + 1})…`
          : "Đang kết nối Riot XMPP ẩn danh…",
      );

      const { puuid, riotId } = extractSelfAccountFromTokens(tokens);
      if (puuid) selfPuuidRef.current = puuid;
      if (riotId) setSelfAccount(riotId);

      // Compute exact JWT expiry if available (fallback to expires_in)
      let accessExpiresAt = tokens.expiresAt || Date.now() + (tokens.expires_in || 3600) * 1000;
      try {
        const pl = decodeJwtPayload(tokens.access_token);
        if (pl?.exp) accessExpiresAt = pl.exp * 1000;
      } catch {}

      let pasToken = tokens.pasToken || null;
      let pasExpiresAt = tokens.pasExpiresAt || 0;

      try {
        // Reuse cached PAS token if still valid (> 90s remaining) for instant <500ms connect!
        if (!pasToken || pasExpiresAt <= Date.now() + 90_000) {
          pasToken = await fetchPasToken(tokens.access_token);
          pasExpiresAt = Date.now() + 50 * 60_000;
          try {
            const pasPl = decodeJwtPayload(pasToken);
            if (pasPl?.exp) pasExpiresAt = pasPl.exp * 1000;
          } catch {}
        }

        if (connectSeqRef.current !== mySeq || manualPauseRef.current) return;

        const sessionObj = {
          access_token: tokens.access_token,
          id_token: tokens.id_token || null,
          expires_in: tokens.expires_in || 3600,
          expiresAt: accessExpiresAt,
          pasToken,
          pasExpiresAt,
          entitlementsToken: tokens.entitlementsToken || tokensRef.current?.entitlementsToken || null,
          selfIconId: tokens.selfIconId || tokensRef.current?.selfIconId || null,
          selfLevel: tokens.selfLevel || tokensRef.current?.selfLevel || null,
        };
        tokensRef.current = sessionObj;
        saveSessionTokens(sessionObj);

        const seenInSession = new Set();
        archiveFetchedRef.current.clear();
        resourcesByPuuidRef.current.clear();

        const client = new MobileRiotXmppClient({
          accessToken: tokens.access_token,
          pasToken,
          onMessage: (msg) => {
            if (!msg?.peerPuuid || !msg.body) return;
            const peerPuuid = msg.peerPuuid;
            if (msg.peerJid) {
              const cur = nameMapRef.current.get(peerPuuid);
              if (cur && cur.jid !== msg.peerJid) {
                nameMapRef.current.set(peerPuuid, { ...cur, jid: msg.peerJid });
                scheduleSaveNameCache();
              }
            }
            const isIncoming = msg.direction !== "out";
            const added = appendChatMessages(peerPuuid, [msg], { markUnread: isIncoming });
            if (added > 0 && isIncoming && activeChatPuuidRef.current !== peerPuuid) {
              const cached = nameMapRef.current.get(peerPuuid);
              const senderName = cached?.gameName || peerPuuid.slice(0, 8);
              if (settingsRef.current.hapticsEnabled) {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
              }
              const preview = msg.body.length > 60 ? `${msg.body.slice(0, 60)}…` : msg.body;
              showToast(`💬 ${senderName}: ${preview}`, "info", () => {
                handleOpenChat({
                  puuid: peerPuuid,
                  jid: msg.peerJid || cached?.jid || null,
                  gameName: senderName,
                  tagLine: cached?.tagLine || "",
                });
              });
            }
          },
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
            const iconId = Number(p.lol?.detail?.profileIcon || p.lol?.detail?.icon || 0) || null;
            if (selfPuuidRef.current && p.puuid === selfPuuidRef.current) {
              if (iconId) {
                setSelfIconId(iconId);
                if (tokensRef.current) {
                  tokensRef.current = { ...tokensRef.current, selfIconId: iconId };
                  saveSessionTokens(tokensRef.current);
                }
              }
              return;
            }

            if (iconId || p.jid) {
              const cur = nameMapRef.current.get(p.puuid);
              if (cur && ((iconId && cur.iconId !== iconId) || (p.jid && cur.jid !== p.jid))) {
                nameMapRef.current.set(p.puuid, {
                  ...cur,
                  iconId: iconId || cur.iconId || null,
                  jid: p.jid || cur.jid || null,
                });
                dirtyNameRef.current = true;
                schedulePresenceFlush();
                scheduleSaveNameCache();
              }
            }

            const activity = resolvePresenceActivity(p, champMapRef.current);
            const resKey = p.from || p.jid || p.puuid;
            let resMap = resourcesByPuuidRef.current.get(p.puuid);
            if (!activity.online) {
              if (resMap) {
                resMap.delete(resKey);
                if (resMap.size === 0) resourcesByPuuidRef.current.delete(p.puuid);
              }
            } else {
              if (!resMap) {
                resMap = new Map();
                resourcesByPuuidRef.current.set(p.puuid, resMap);
              }
              resMap.set(resKey, activity);
            }

            // Pick highest-priority active resource (LoL > TFT Mobile/Valorant/Wild Rift > Riot Client > Riot Mobile)
            let best = null;
            if (resMap && resMap.size > 0) {
              for (const act of resMap.values()) {
                if (!best || act.priority > best.priority) best = act;
              }
            }

            const cached = nameMapRef.current.get(p.puuid);
            const label = cached?.gameName
              ? cached.tagLine
                ? `${cached.gameName}#${cached.tagLine}`
                : cached.gameName
              : p.puuid.slice(0, 8);
            const isWatched = watchlistRef.current.has(label.toLowerCase());

            if (!best) {
              if (onlineRef.current.has(p.puuid)) {
                onlineRef.current.delete(p.puuid);
                dirtyOnlineRef.current = true;
                schedulePresenceFlush();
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
            const state = best.state;
            const summary = best.summary;

            onlineRef.current.set(p.puuid, {
              puuid: p.puuid,
              jid: p.jid || cached?.jid || null,
              product: best.product,
              productLabel: best.productLabel,
              state,
              iconId: iconId || prevEntry?.iconId || cached?.iconId || null,
              detail: best.detail,
              summary,
            });
            dirtyOnlineRef.current = true;
            schedulePresenceFlush();

            if (initialBurstDoneRef.current) {
              const justCameOnline = !prevEntry;
              const justEnteredGame =
                prevEntry && !isInGame(prevEntry.detail) && isInGame(best.detail);

              if (justEnteredGame) {
                const detailStr =
                  [summary?.queue, summary?.champion].filter(Boolean).join(" · ") || "Vào trận";
                pushEvent({ kind: "game", title: label, detail: detailStr, watched: isWatched });
                if (isWatched) {
                  if (settingsRef.current.hapticsEnabled) {
                    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
                      () => {},
                    );
                  }
                  showToast(`${label} vào trận (${detailStr})`, "game");
                }
              } else if (justCameOnline) {
                const detailStr =
                  state === "dnd"
                    ? summary?.queue || "Đang trong trận"
                    : state === "away"
                      ? "Đang treo máy (AFK)"
                      : summary?.queue || "Vừa online";
                pushEvent({ kind: "online", title: label, detail: detailStr, watched: isWatched });
                if (isWatched) {
                  if (settingsRef.current.hapticsEnabled) {
                    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
                      () => {},
                    );
                  }
                  showToast(`${label} vừa online (${detailStr})`, "online");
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
              // Seamless auto-reconnect on unexpected drop while in foreground!
              if (retryCountRef.current < 2 && tokensRef.current) {
                retryCountRef.current += 1;
                const delay = retryCountRef.current === 1 ? 1200 : 2500;
                setStatus("connecting");
                setStatusNote("Mạng vừa chập chờn — đang tự nối lại…");
                retryTimerRef.current = setTimeout(() => {
                  retryTimerRef.current = null;
                  if (!manualPauseRef.current && AppState.currentState === "active" && tokensRef.current) {
                    connectWithTokens(tokensRef.current, { fromCache: true });
                  }
                }, delay);
              } else {
                setStatus((cur) => (cur === "connected" ? "error" : cur));
                setStatusNote((cur) => cur || "Kết nối XMPP đã đóng. Kéo xuống để nối lại.");
              }
            }
          },
        });

        xmppRef.current = client;
        await client.connect();
        if (connectSeqRef.current !== mySeq || xmppRef.current !== client) {
          client.close();
          return;
        }

        retryCountRef.current = 0;

        try {
          const roster = await client.fetchRoster();
          if (connectSeqRef.current !== mySeq) return;
          if (Array.isArray(roster) && roster.length > 0) {
            for (const item of roster) {
              if (!item.puuid || !item.gameName) continue;
              const prev = nameMapRef.current.get(item.puuid);
              nameMapRef.current.set(item.puuid, {
                gameName: item.gameName,
                tagLine: item.tagLine || prev?.tagLine || "",
                iconId: prev?.iconId || null,
                jid: item.jid || prev?.jid || null,
              });
            }
            dirtyNameRef.current = true;
            flushPresenceBatch();
            saveNameCache(nameMapRef.current);
          }
        } catch {}

        setTimeout(() => {
          if (xmppRef.current !== client) return;
          initialBurstDoneRef.current = true;
          let changed = false;
          for (const k of Array.from(onlineRef.current.keys())) {
            if (!seenInSession.has(k)) {
              onlineRef.current.delete(k);
              changed = true;
            }
          }
          if (changed) {
            dirtyOnlineRef.current = true;
            flushPresenceBatch();
          }
        }, 4000);

        setStatus("connected");
        setStatusNote("Ẩn danh · Real-time");
        // Fetch real self Summoner Avatar & Level in background (non-blocking!)
        syncSelfProfileIcon();
      } catch (err) {
        if (connectSeqRef.current !== mySeq || manualPauseRef.current) return;
        const msg = String(err?.message || "");
        const isAuthFail =
          Boolean(err?.isAuthError) || msg.includes("(401)") || msg.includes("(403)");

        // If a cached token was rejected/expired, seamlessly refresh via SilentReauthBridge!
        if (isAuthFail && fromCache) {
          tokensRef.current = null;
          clearSessionTokens();
          triggerSilentReauth();
          return;
        }

        // Auto-retry transient socket/handshake errors up to 2 times before showing error
        if (!isAuthFail && retryCountRef.current < 2 && AppState.currentState === "active") {
          retryCountRef.current += 1;
          const delay = retryCountRef.current === 1 ? 1200 : 2500;
          setStatus("connecting");
          setStatusNote(`Đang tự thử kết nối lại Riot XMPP (lần ${retryCountRef.current + 1})…`);
          retryTimerRef.current = setTimeout(() => {
            retryTimerRef.current = null;
            if (!manualPauseRef.current && AppState.currentState === "active") {
              connectWithTokens(tokens, { fromCache });
            }
          }, delay);
          return;
        }

        setStatus("error");
        setStatusNote(msg || "Không thể kết nối Riot XMPP");
      } finally {
        if (connectSeqRef.current === mySeq) {
          setRefreshing(false);
        }
      }
    },
    [
      appendChatMessages,
      disconnectXmpp,
      flushPresenceBatch,
      handleOpenChat,
      pushEvent,
      schedulePresenceFlush,
      scheduleSaveNameCache,
      showToast,
      syncSelfProfileIcon,
      triggerSilentReauth,
    ],
  );

  const startSessionFlow = useCallback(() => {
    if (!isNativeTlsAvailable()) {
      setStatus("expo_go");
      setRefreshing(false);
      return;
    }
    retryCountRef.current = 0;
    const cachedTok = tokensRef.current;
    if (cachedTok?.access_token && cachedTok.expiresAt > Date.now() + 90_000) {
      connectWithTokens(cachedTok, { fromCache: true });
      return;
    }
    triggerSilentReauth();
  }, [connectWithTokens, triggerSilentReauth]);

  useEffect(() => {
    let mounted = true;
    // Load champion icons/names in background WITHOUT blocking XMPP connection!
    champMapRef.current.load().catch(() => {});

    (async () => {
      const [wl, nm, cfg, savedSession, savedChats] = await Promise.all([
        loadWatchlist(),
        loadNameCache(),
        loadSettings(),
        loadSessionTokens(),
        loadChatHistory(),
      ]);
      if (!mounted) return;
      nameMapRef.current = nm;
      chatThreadsRef.current = savedChats;
      setWatchlist(wl);
      setNameMap(nm);
      setSettings(cfg);
      setChatThreads(savedChats);
      if (savedSession?.access_token) {
        tokensRef.current = savedSession;
        const { puuid, riotId } = extractSelfAccountFromTokens(savedSession);
        if (puuid) selfPuuidRef.current = puuid;
        if (riotId) setSelfAccount(riotId);
        if (savedSession.selfIconId) setSelfIconId(savedSession.selfIconId);
        if (savedSession.selfLevel) setSelfLevel(savedSession.selfLevel);
      }
      startSessionFlow();
    })();

    const tick = setInterval(() => setNowMinute(Math.floor(Date.now() / 60_000)), 60_000);
    return () => {
      mounted = false;
      clearInterval(tick);
      if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
      if (saveNameTimerRef.current) clearTimeout(saveNameTimerRef.current);
      if (saveChatsTimerRef.current) clearTimeout(saveChatsTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      disconnectXmpp();
    };
  }, [disconnectXmpp, startSessionFlow]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") {
        setNowMinute(Math.floor(Date.now() / 60_000));
        if (!manualPauseRef.current && !xmppRef.current && isNativeTlsAvailable()) {
          startSessionFlow();
        }
      } else if (nextState === "background") {
        // Only close socket when truly backgrounded — NOT during Control Center / Notification / screenshot "inactive" overlays!
        disconnectXmpp();
      }
    });
    return () => sub.remove();
  }, [disconnectXmpp, startSessionFlow]);

  const handleSilentTokens = useCallback(
    (tokens) => {
      setSilentReauthActive(false);
      retryCountRef.current = 0;
      connectWithTokens(tokens, { fromCache: false });
    },
    [connectWithTokens],
  );

  const handleSilentNeedsLogin = useCallback(() => {
    setSilentReauthActive(false);
    setRefreshing(false);
    setStatus("needs_login");
    setStatusNote("Đăng nhập Riot trực tiếp trên iPhone (0 server).");
  }, []);

  const handleLoginSuccess = useCallback(
    (tokens) => {
      setLoginVisible(false);
      retryCountRef.current = 0;
      connectWithTokens(tokens, { fromCache: false });
    },
    [connectWithTokens],
  );

  const handleLogout = useCallback(() => {
    manualPauseRef.current = false;
    retryCountRef.current = 0;
    disconnectXmpp();
    tokensRef.current = null;
    clearSessionTokens();
    selfPuuidRef.current = null;
    setSelfAccount(null);
    setSelfIconId(null);
    setSelfLevel(null);
    setSelfStats(null);
    setActiveChatPuuid(null);
    setUnreadByPuuid({});
    archiveFetchedRef.current.clear();
    matchCacheRef.current.clear();
    onlineRef.current = new Map();
    resourcesByPuuidRef.current.clear();
    setOnlineMap(new Map());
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
    showToast(`${theme.name} · ${nextChamp.name}`, "info");
  }, [activeChamp.key, settings, showToast, theme]);

  const formatWatchlistForSync = useCallback((wlSet) => {
    const prettyByLower = new Map();
    for (const entry of nameMapRef.current.values()) {
      if (!entry?.gameName) continue;
      const lbl = entry.tagLine ? `${entry.gameName}#${entry.tagLine}` : entry.gameName;
      prettyByLower.set(lbl.toLowerCase(), lbl);
    }
    return [...wlSet]
      .map((k) => prettyByLower.get(String(k).toLowerCase()) || k)
      .filter((s) => s.includes("#"));
  }, []);

  const syncWatchlistToWorker = useCallback(
    async (wlSet, { url, secret, silent = true } = {}) => {
      const baseUrl = String(url ?? settingsRef.current.notifyWorkerUrl ?? "")
        .trim()
        .replace(/\/+$/, "");
      const sec = String(secret ?? settingsRef.current.notifyWorkerSecret ?? "").trim();
      if (!baseUrl) return { ok: false, error: "Chưa nhập Worker URL" };
      try {
        const list = formatWatchlistForSync(wlSet);
        const qs = sec ? `?secret=${encodeURIComponent(sec)}` : "";
        const res = await fetch(`${baseUrl}/watchlist${qs}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ watchlist: list }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          const msg = data?.error || `HTTP ${res.status}`;
          if (!silent) showToast(`Đồng bộ Cloudflare lỗi: ${msg}`, "warn");
          return { ok: false, error: msg };
        }
        if (!silent) showToast(`Đã đồng bộ ${data.count} bạn ★ lên Cloudflare!`, "online");
        return { ok: true, count: data.count ?? list.length };
      } catch (err) {
        if (!silent) showToast(err?.message || "Lỗi kết nối Cloudflare Worker", "warn");
        return { ok: false, error: err?.message || "Network error" };
      }
    },
    [formatWatchlistForSync, showToast],
  );

  const handleTestWorkerPush = useCallback(async ({ url, secret } = {}) => {
    const baseUrl = String(url ?? settingsRef.current.notifyWorkerUrl ?? "")
      .trim()
      .replace(/\/+$/, "");
    const sec = String(secret ?? settingsRef.current.notifyWorkerSecret ?? "").trim();
    if (!baseUrl) return { ok: false, error: "Chưa nhập Worker URL" };
    try {
      const qs = sec ? `?secret=${encodeURIComponent(sec)}&test=1` : "?test=1";
      const res = await fetch(`${baseUrl}/${qs}`);
      const data = await res.json().catch(() => ({}));
      return res.ok && data?.ok ? { ok: true } : { ok: false, error: data?.error || `HTTP ${res.status}` };
    } catch (err) {
      return { ok: false, error: err?.message || "Network error" };
    }
  }, []);

  const handleToggleWatch = useCallback(
    (friend) => {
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
        if (settingsRef.current.notifyWorkerUrl) {
          syncWatchlistToWorker(next, { silent: true });
        }
        return next;
      });
    },
    [syncWatchlistToWorker],
  );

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

  const handleOpenLogin = useCallback(() => setLoginVisible(true), []);
  const handleCloseLogin = useCallback(() => setLoginVisible(false), []);
  const handleDoneLogout = useCallback(() => setLoggingOut(false), []);

  const handleSelectRadarFilter = useCallback((f) => {
    setRadarFilter(f);
    if (settingsRef.current.hapticsEnabled) {
      Haptics.selectionAsync().catch(() => {});
    }
  }, []);

  const handleOpenFeedTab = useCallback(() => {
    setActiveTab("feed");
    if (settingsRef.current.hapticsEnabled) {
      Haptics.selectionAsync().catch(() => {});
    }
  }, []);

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
        jid: onlineEntry?.jid || cached?.jid || null,
        product: onlineEntry?.product || null,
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
          ? "Chưa ai online"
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
      } else if (activeTab === "friends") {
        if (rosterFilter === "online" && !f.online) return false;
        if (rosterFilter === "watched" && !f.watched) return false;
        if (rosterFilter === "offline" && f.online) return false;
      }
      if (q) {
        const hay = `${f.label} ${f.summary?.champion || ""} ${f.summary?.queue || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activeTab, allFriends, query, radarFilter, rosterFilter]);

  const statusMeta = useMemo(() => {
    if (status === "connected") return { text: "LIVE", color: "#10B981", bg: "rgba(16,185,129,0.16)" };
    if (status === "paused") return { text: "GUARD", color: "#F59E0B", bg: "rgba(245,158,11,0.16)" };
    if (status === "needs_login") return { text: "SIGN IN", color: "#FB7185", bg: "rgba(244,63,94,0.18)" };
    if (status === "error" || status === "expo_go") return { text: "OFFLINE", color: "#FB7185", bg: "rgba(244,63,94,0.18)" };
    return { text: "SYNC…", color: theme.primary, bg: theme.primarySoft };
  }, [status, theme]);

  const latestEventClock = events.length > 0 ? fmtClock(events[0].ts) : null;
  const dockBottomOffset = Math.max(insets.bottom, 10);
  const listBottomPadding = dockBottomOffset + 90;

  const selfAvatarUrl = useMemo(
    () => (selfIconId ? champMapRef.current.profileIconUrl(selfIconId) : null),
    [selfIconId],
  );

  const friendsByPuuid = useMemo(() => {
    const map = new Map();
    for (const f of allFriends) map.set(f.puuid, f);
    return map;
  }, [allFriends]);

  const rosterByRiotId = useMemo(() => {
    const map = new Map();
    for (const f of allFriends) {
      if (f.label) map.set(f.label.toLowerCase(), f);
    }
    return map;
  }, [allFriends]);

  // Automatically detect friends playing together in the same live game via XMPP gameId!
  const duoMapByPuuid = useMemo(() => {
    const byGame = new Map();
    for (const f of allFriends) {
      const gid = f.online && f.state === "dnd" ? f.summary?.gameId : null;
      if (!gid) continue;
      if (!byGame.has(gid)) byGame.set(gid, []);
      byGame.get(gid).push(f);
    }
    const result = new Map();
    for (const group of byGame.values()) {
      if (group.length < 2) continue;
      for (const f of group) {
        result.set(
          f.puuid,
          group.filter((o) => o.puuid !== f.puuid),
        );
      }
    }
    return result;
  }, [allFriends]);

  const liveGameFriend = useMemo(() => {
    if (!liveGamePuuid) return null;
    return friendsByPuuid.get(liveGamePuuid) || null;
  }, [friendsByPuuid, liveGamePuuid]);

  const onlineFriendsList = useMemo(
    () => allFriends.filter((f) => f.online),
    [allFriends],
  );

  const totalUnread = useMemo(
    () => Object.values(unreadByPuuid).reduce((acc, n) => acc + (Number(n) || 0), 0),
    [unreadByPuuid],
  );

  const chatInboxList = useMemo(() => {
    const rows = [];
    for (const [puuid, msgs] of Object.entries(chatThreads)) {
      if (!Array.isArray(msgs) || msgs.length === 0) continue;
      const lastMsg = msgs[msgs.length - 1];
      const friend = friendsByPuuid.get(puuid);
      const cached = nameMap.get(puuid);
      const peer = friend || {
        puuid,
        jid: lastMsg?.peerJid || cached?.jid || null,
        gameName: cached?.gameName || puuid.slice(0, 8),
        tagLine: cached?.tagLine || "",
        label: cached?.gameName
          ? cached.tagLine
            ? `${cached.gameName}#${cached.tagLine}`
            : cached.gameName
          : puuid.slice(0, 8),
        avatarUrl: cached?.iconId ? champMapRef.current.profileIconUrl(cached.iconId) : null,
        online: false,
        state: null,
        summary: null,
      };
      rows.push({
        puuid,
        peer,
        lastMsg,
        unread: unreadByPuuid[puuid] || 0,
      });
    }
    rows.sort((a, b) => (b.lastMsg?.ts || 0) - (a.lastMsg?.ts || 0));
    return rows;
  }, [chatThreads, friendsByPuuid, nameMap, unreadByPuuid]);

  const activeChatPeer = useMemo(() => {
    if (!activeChatPuuid) return null;
    const friend = friendsByPuuid.get(activeChatPuuid);
    if (friend) return friend;
    const cached = nameMap.get(activeChatPuuid);
    const msgs = chatThreads[activeChatPuuid];
    const lastJid = Array.isArray(msgs) && msgs.length > 0 ? msgs[msgs.length - 1]?.peerJid : null;
    return {
      puuid: activeChatPuuid,
      jid: cached?.jid || lastJid || null,
      gameName: cached?.gameName || activeChatPuuid.slice(0, 8),
      tagLine: cached?.tagLine || "",
      label: cached?.gameName || activeChatPuuid.slice(0, 8),
      avatarUrl: cached?.iconId ? champMapRef.current.profileIconUrl(cached.iconId) : null,
      online: false,
      state: null,
      summary: null,
    };
  }, [activeChatPuuid, chatThreads, friendsByPuuid, nameMap]);

  const renderFriendItem = useCallback(
    ({ item }) => (
      <FriendRow
        friend={item}
        theme={theme}
        nowMinute={nowMinute}
        unreadCount={unreadByPuuid[item.puuid] || 0}
        duoCount={(duoMapByPuuid.get(item.puuid) || []).length}
        onToggleWatch={handleToggleWatch}
        onOpenHistory={handleOpenFriendHistory}
        onOpenChat={handleOpenChat}
        onOpenLiveGame={handleOpenLiveGame}
      />
    ),
    [
      duoMapByPuuid,
      handleOpenChat,
      handleOpenFriendHistory,
      handleOpenLiveGame,
      handleToggleWatch,
      nowMinute,
      theme,
      unreadByPuuid,
    ],
  );

  const renderEventItem = useCallback(
    ({ item }) => <EventRow item={item} theme={theme} />,
    [theme],
  );

  // Memoized FlatList header prevents header unmount/remeasure flicker & search input focus loss!
  const radarHeader = useMemo(
    () => (
      <View style={styles.listHeader}>
        <SpotlightCard
          theme={theme}
          activeChamp={activeChamp}
          selfAccount={selfAccount}
          selfAvatarUrl={selfAvatarUrl}
          selfLevel={selfLevel}
          selfStats={selfStats}
          status={status}
          statusNote={statusNote}
          onCycleChampion={handleCycleChampion}
          onTogglePause={handleTogglePause}
          onRefresh={handlePullRefresh}
          onLogin={handleOpenLogin}
          onOpenSelfHistory={handleOpenSelfHistory}
        />

        <RadarPanel
          theme={theme}
          counts={counts}
          activeFilter={radarFilter}
          latestEventClock={latestEventClock}
          eventCount={events.length}
          onSelectFilter={handleSelectRadarFilter}
          onOpenFeed={handleOpenFeedTab}
        />

        <View style={styles.sectionBar}>
          <View style={styles.sectionTitleRow}>
            <DiamondDot size={6} color={theme.primary} />
            <Text style={styles.sectionTitle}>BẠN BÈ TRỰC TUYẾN</Text>
          </View>
          <Text style={styles.sectionCount}>{displayedFriends.length} HIỂN THỊ</Text>
        </View>

        <View style={styles.slantedFilterRow}>
          {[
            { id: "online", label: `ONLINE (${counts.online})` },
            { id: "ingame", label: `TRONG TRẬN (${counts.ingame})` },
            { id: "watched", label: `★ (${counts.watchedOnline})` },
          ].map((f) => {
            const active = radarFilter === f.id;
            return (
              <SlantedPill
                key={f.id}
                onPress={() => handleSelectRadarFilter(f.id)}
                fill={active ? theme.primarySoft : "rgba(0,0,0,0.38)"}
                borderColor={active ? theme.primary : "rgba(255,255,255,0.12)"}
                contentStyle={styles.filterPillInner}
              >
                <Text style={[styles.filterPillText, active && { color: theme.primary }]}>
                  {f.label}
                </Text>
              </SlantedPill>
            );
          })}
        </View>
      </View>
    ),
    [
      activeChamp,
      counts,
      displayedFriends.length,
      events.length,
      handleCycleChampion,
      handleOpenFeedTab,
      handleOpenLogin,
      handleOpenSelfHistory,
      handlePullRefresh,
      handleSelectRadarFilter,
      handleTogglePause,
      latestEventClock,
      radarFilter,
      selfAccount,
      selfAvatarUrl,
      selfLevel,
      selfStats,
      status,
      statusNote,
      theme,
    ],
  );

  return (
    <View style={[styles.root, { backgroundColor: theme.bgDeep }]}>
      <StatusBar style="light" />

      {/* Memoized Full-bleed Runeterra Splash Backdrop (0 re-renders on scroll/XMPP!) */}
      <HextechBackdrop theme={theme} />

      <SafeAreaView style={styles.safe} edges={["top", "left", "right"]}>
        {/* Floating 45° Chamfered Hextech Topbar */}
        <View style={styles.topBarWrap}>
          <ChamferCard
            chamfer={12}
            bevelBg={theme.bgDeep}
            fillTop={theme.surface2}
            fillBottom={theme.surface}
            borderColor={theme.border}
            topBeamColors={[theme.primary, theme.accent]}
            contentStyle={styles.topBarRow}
          >
            <View style={styles.brandLeft}>
              <HexAvatar
                size={34}
                uri={selfAvatarUrl}
                initials={(selfAccount || "LT").slice(0, 2).toUpperCase()}
                borderColor={theme.primary}
                bgColor={theme.bgDeep}
                textColor={theme.accent}
              />
              <View style={styles.brandText}>
                <Text style={styles.brandTitle}>LOL TRACKER</Text>
                <Text style={[styles.brandSub, { color: theme.primary }]} numberOfLines={1}>
                  {theme.name.toUpperCase()} // V2
                </Text>
              </View>
            </View>

            <View style={styles.topRight}>
              {!selfAccount && status !== "connected" ? (
                <SlantedPill
                  onPress={handleOpenLogin}
                  fill={theme.primary}
                  borderColor={theme.primary}
                  contentStyle={styles.topChipInner}
                >
                  <Ionicons name="log-in-outline" size={13} color="#05080F" />
                  <Text style={[styles.topChipText, { color: "#05080F" }]}>ĐĂNG NHẬP</Text>
                </SlantedPill>
              ) : (
                <SlantedPill
                  fill={statusMeta.bg}
                  borderColor={`${statusMeta.color}88`}
                  contentStyle={styles.topChipInner}
                >
                  <DiamondDot size={5} color={statusMeta.color} />
                  <Text style={[styles.topChipText, { color: statusMeta.color }]}>
                    {statusMeta.text}
                  </Text>
                </SlantedPill>
              )}

              <SlantedPill
                onPress={() => {
                  if (settingsRef.current.hapticsEnabled) {
                    Haptics.selectionAsync().catch(() => {});
                  }
                  setActiveTab((cur) => (cur === "settings" ? "radar" : "settings"));
                }}
                fill={activeTab === "settings" ? theme.primary : theme.primarySoft}
                borderColor={activeTab === "settings" ? theme.primary : theme.border}
                contentStyle={styles.topChipInner}
              >
                <Ionicons
                  name="color-palette-outline"
                  size={13}
                  color={activeTab === "settings" ? "#05080F" : theme.primary}
                />
                <Text
                  style={[
                    styles.topChipText,
                    { color: activeTab === "settings" ? "#05080F" : "#F8FAFC" },
                  ]}
                  numberOfLines={1}
                >
                  THEME
                </Text>
              </SlantedPill>
            </View>
          </ChamferCard>
        </View>

        {/* Live Floating Toast (tappable for incoming chat messages!) */}
        {toast ? (
          <TouchableOpacity
            activeOpacity={toast.onPress ? 0.8 : 1}
            disabled={!toast.onPress}
            onPress={() => {
              const fn = toast.onPress;
              setToast(null);
              if (fn) fn();
            }}
            style={styles.toastWrap}
          >
            <ChamferCard
              chamfer={9}
              fillTop={theme.surfaceSolid}
              fillBottom={theme.bgDeep}
              borderColor={
                toast.tone === "warn"
                  ? "#F59E0B"
                  : toast.tone === "game"
                    ? "#F43F5E"
                    : toast.tone === "online"
                      ? "#10B981"
                      : theme.primary
              }
              leftBarColor={
                toast.tone === "warn"
                  ? "#F59E0B"
                  : toast.tone === "game"
                    ? "#F43F5E"
                    : toast.tone === "online"
                      ? "#10B981"
                      : theme.primary
              }
              contentStyle={styles.toastInner}
            >
              <DiamondDot
                size={6}
                color={
                  toast.tone === "warn"
                    ? "#F59E0B"
                    : toast.tone === "game"
                      ? "#F43F5E"
                      : toast.tone === "online"
                        ? "#10B981"
                        : theme.primary
                }
              />
              <Text style={styles.toastText} numberOfLines={2}>
                {toast.text}
              </Text>
              {toast.onPress ? (
                <Ionicons name="chevron-forward" size={14} color={theme.primary} />
              ) : null}
            </ChamferCard>
          </TouchableOpacity>
        ) : null}

        {/* Friends Search Bar kept OUTSIDE FlatList so keyboard stays rock-solid while typing! */}
        {activeTab === "friends" ? (
          <View style={styles.rosterFixedHead}>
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

            <View style={styles.slantedFilterRow}>
              {[
                { id: "all", label: `TẤT CẢ (${counts.total})` },
                { id: "online", label: `ONLINE (${counts.online})` },
                { id: "watched", label: `★ (${counts.watchedTotal})` },
                { id: "offline", label: "OFF" },
              ].map((f) => {
                const active = rosterFilter === f.id;
                return (
                  <SlantedPill
                    key={f.id}
                    onPress={() => {
                      setRosterFilter(f.id);
                      if (settingsRef.current.hapticsEnabled) {
                        Haptics.selectionAsync().catch(() => {});
                      }
                    }}
                    fill={active ? theme.primarySoft : "rgba(0,0,0,0.38)"}
                    borderColor={active ? theme.primary : "rgba(255,255,255,0.12)"}
                    contentStyle={styles.filterPillInner}
                  >
                    <Text style={[styles.filterPillText, active && { color: theme.primary }]}>
                      {f.label}
                    </Text>
                  </SlantedPill>
                );
              })}
            </View>
          </View>
        ) : null}

        {/* TAB 1 (TỔNG QUAN) & TAB 2 (BẠN BÈ) */}
        {activeTab === "radar" || activeTab === "friends" ? (
          <FlatList
            data={displayedFriends}
            keyExtractor={keyExtractorFriend}
            renderItem={renderFriendItem}
            ListHeaderComponent={activeTab === "radar" ? radarHeader : null}
            contentContainerStyle={[styles.listContent, { paddingBottom: listBottomPadding }]}
            showsVerticalScrollIndicator={false}
            initialNumToRender={12}
            maxToRenderPerBatch={10}
            updateCellsBatchingPeriod={50}
            windowSize={7}
            removeClippedSubviews
            keyboardShouldPersistTaps="handled"
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={handlePullRefresh}
                tintColor={theme.primary}
              />
            }
            ListEmptyComponent={
              <ChamferCard
                chamfer={12}
                fillTop={theme.surface}
                fillBottom={theme.bgDeep}
                borderColor={theme.borderSubtle}
                contentStyle={styles.emptyBox}
              >
                {status === "booting" || status === "reauth" || status === "connecting" ? (
                  <>
                    <ActivityIndicator size="large" color={theme.primary} />
                    <Text style={styles.emptyTitle}>{statusNote || "Đang đồng bộ Riot XMPP…"}</Text>
                  </>
                ) : (
                  <>
                    <Ionicons name="radio-outline" size={28} color={theme.primary} />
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
                      Kéo xuống để làm mới · Danh sách tự cập nhật tức thì qua Riot XMPP.
                    </Text>
                  </>
                )}
              </ChamferCard>
            }
          />
        ) : activeTab === "chat" ? (
          /* TAB 3: DIRECT RIOT XMPP FRIEND CHAT INBOX */
          <ChatInboxTab
            threads={chatInboxList}
            onlineFriends={onlineFriendsList}
            totalUnread={totalUnread}
            theme={theme}
            bottomPadding={listBottomPadding}
            onOpenChat={handleOpenChat}
          />
        ) : activeTab === "feed" ? (
          /* TAB 3: LIVE REAL-TIME ACTIVITY TIMELINE */
          <FlatList
            data={events}
            keyExtractor={keyExtractorEvent}
            renderItem={renderEventItem}
            contentContainerStyle={[styles.listContent, { paddingBottom: listBottomPadding }]}
            showsVerticalScrollIndicator={false}
            initialNumToRender={14}
            maxToRenderPerBatch={12}
            windowSize={7}
            removeClippedSubviews
            ListHeaderComponent={
              <View style={styles.feedHeadRow}>
                <View style={styles.sectionTitleRow}>
                  <DiamondDot size={6} color={theme.primary} />
                  <Text style={styles.sectionTitle}>DÒNG SỰ KIỆN TRỰC TIẾP</Text>
                </View>
                <View style={styles.feedHeadRight}>
                  <SlantedPill
                    fill={theme.primarySoft}
                    borderColor={theme.border}
                    contentStyle={{ paddingVertical: 2.5, paddingHorizontal: 8 }}
                  >
                    <Text style={[styles.realtimeTag, { color: theme.primary }]}>REAL-TIME</Text>
                  </SlantedPill>
                  {events.length > 0 ? (
                    <TouchableOpacity onPress={() => setEvents([])} hitSlop={8}>
                      <Text style={styles.feedClearText}>XÓA</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>
            }
            ListEmptyComponent={
              <ChamferCard
                chamfer={12}
                fillTop={theme.surface}
                fillBottom={theme.bgDeep}
                borderColor={theme.borderSubtle}
                contentStyle={styles.emptyBox}
              >
                <Ionicons name="pulse-outline" size={28} color={theme.primary} />
                <Text style={styles.emptyTitle}>Chưa có biến động mới</Text>
                <Text style={styles.emptySub}>
                  Mọi lần bạn bè vừa online, vào trận hoặc thoát game sẽ xuất hiện real-time tại đây.
                </Text>
              </ChamferCard>
            }
          />
        ) : (
          /* TAB 4: SETTINGS, RIOT LOGIN & 12-REGION THEME GALLERY */
          <SettingsTab
            theme={theme}
            settings={settings}
            selfAccount={selfAccount}
            isSignedIn={Boolean(tokensRef.current || selfAccount)}
            watchlistCount={watchlist.size}
            bottomPadding={listBottomPadding}
            onUpdateSettings={handleUpdateSettings}
            onSyncWatchlist={(opts) => syncWatchlistToWorker(watchlistRef.current, { ...opts, silent: false })}
            onTestWorkerPush={handleTestWorkerPush}
            onLogin={handleOpenLogin}
            onLogout={handleLogout}
          />
        )}
      </SafeAreaView>

      {/* Floating 45° Chamfered Bottom Hextech Dock (5 Tabs including CHAT & CÀI ĐẶT!) */}
      <View style={[styles.dockWrap, { bottom: dockBottomOffset }]}>
        <ChamferCard
          chamfer={12}
          bevelBg={theme.bgDeep}
          fillTop={theme.surfaceSolid}
          fillBottom={theme.bgDeep}
          borderColor={theme.border}
          topBeamColors={[theme.primary, theme.accent]}
          cornerAccentColor={theme.primary}
          contentStyle={styles.dockRow}
        >
          {[
            { id: "radar", label: "RADAR", icon: "grid", badge: counts.online },
            { id: "friends", label: "BẠN BÈ", icon: "people", badge: 0 },
            { id: "chat", label: "CHAT", icon: "chatbubbles", badge: totalUnread },
            { id: "feed", label: "SỰ KIỆN", icon: "pulse", badge: events.length },
            { id: "settings", label: "CÀI ĐẶT", icon: "color-palette", badge: 0 },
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
                style={[
                  styles.dockItem,
                  active && { backgroundColor: theme.primarySoft, marginVertical: 4, marginHorizontal: 3 },
                ]}
                activeOpacity={0.75}
              >
                {active ? (
                  <View style={[styles.dockActiveBar, { backgroundColor: theme.primary }]} />
                ) : null}
                <View style={styles.dockIconWrap}>
                  <Ionicons
                    name={active ? item.icon : `${item.icon}-outline`}
                    size={18}
                    color={active ? theme.primary : "#94A3B8"}
                  />
                  {item.badge > 0 ? (
                    <View
                      style={[
                        styles.dockBadge,
                        {
                          backgroundColor:
                            item.id === "chat"
                              ? "#F43F5E"
                              : item.id === "radar"
                                ? "#10B981"
                                : theme.primary,
                        },
                      ]}
                    >
                      <Text style={styles.dockBadgeText}>
                        {item.badge > 99 ? "99+" : item.badge}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Text style={[styles.dockLabel, active && { color: "#FFFFFF" }]} numberOfLines={1}>
                  {item.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ChamferCard>
      </View>

      {/* Modals & Invisible Auth Bridges */}
      <RiotLoginModal
        visible={loginVisible}
        theme={theme}
        onSuccess={handleLoginSuccess}
        onCancel={handleCloseLogin}
      />

      <SilentReauthBridge
        active={silentReauthActive}
        attemptId={reauthAttempt}
        onTokens={handleSilentTokens}
        onNeedsLogin={handleSilentNeedsLogin}
      />

      <LogoutCookieCleaner active={loggingOut} onDone={handleDoneLogout} />

      <MatchHistoryModal
        visible={Boolean(historyPlayer)}
        player={historyPlayer}
        matches={historyMatches}
        loading={historyLoading}
        error={historyError}
        theme={theme}
        onRefresh={handleRefreshHistory}
        onOpenChat={handleOpenChat}
        onClose={handleCloseHistory}
      />

      <ChatModal
        visible={Boolean(activeChatPeer)}
        peer={activeChatPeer}
        messages={activeChatPuuid ? chatThreads[activeChatPuuid] || [] : []}
        connected={status === "connected"}
        loadingArchive={loadingArchive}
        theme={theme}
        onSend={handleSendMessage}
        onOpenHistory={(peer) => {
          handleCloseChat();
          handleOpenFriendHistory(peer);
        }}
        onClose={handleCloseChat}
      />

      <LiveGameModal
        visible={Boolean(liveGameFriend)}
        friend={liveGameFriend}
        duoFriends={liveGameFriend ? duoMapByPuuid.get(liveGameFriend.puuid) || [] : []}
        friendForm={liveFriendForm}
        spectator={liveSpectator}
        rosterByRiotId={rosterByRiotId}
        hasApiKey={Boolean(settings.riotApiKey && settings.riotApiKey.trim())}
        theme={theme}
        fallbackSplashUrl={activeChamp.splash}
        onRefresh={() => liveGameFriend && loadLiveGameFor(liveGameFriend)}
        onSaveApiKey={(key) => {
          handleUpdateSettings({ riotApiKey: key });
          if (liveGameFriend) loadLiveGameFor(liveGameFriend, { apiKeyOverride: key });
        }}
        onOpenHistory={(player) => {
          handleCloseLiveGame();
          handleOpenFriendHistory(player);
        }}
        onOpenChat={(peer) => {
          handleCloseLiveGame();
          handleOpenChat(peer);
        }}
        onClose={handleCloseLiveGame}
      />
    </View>
  );
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    ChakraPetch_600SemiBold,
    ChakraPetch_700Bold,
    BeVietnamPro_400Regular,
    BeVietnamPro_500Medium,
    BeVietnamPro_600SemiBold,
    BeVietnamPro_700Bold,
    JetBrainsMono_500Medium,
    JetBrainsMono_600SemiBold,
    JetBrainsMono_700Bold,
  });

  if (!fontsLoaded && !fontError) {
    return (
      <View style={styles.splashLoader}>
        <StatusBar style="light" />
        <ActivityIndicator size="large" color="#3D82FF" />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <MainScreen />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  splashLoader: {
    flex: 1,
    backgroundColor: "#03060E",
    alignItems: "center",
    justifyContent: "center",
  },
  root: { flex: 1 },
  safe: { flex: 1 },
  topBarWrap: {
    marginHorizontal: 12,
    marginTop: 6,
  },
  topBarRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 8,
  },
  brandLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    flex: 1,
    minWidth: 0,
  },
  brandText: {
    flex: 1,
    minWidth: 0,
  },
  brandTitle: {
    fontFamily: FONTS.display,
    color: "#FFFFFF",
    fontSize: 14,
    letterSpacing: 1.5,
  },
  brandSub: {
    fontFamily: FONTS.monoSemi,
    fontSize: 9.5,
    letterSpacing: 1.2,
    marginTop: 1,
  },
  topRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  topChipInner: {
    paddingVertical: 4,
    paddingHorizontal: 9,
  },
  topChipText: {
    fontFamily: FONTS.display,
    fontSize: 10,
    letterSpacing: 0.9,
  },
  toastWrap: {
    marginHorizontal: 12,
    marginTop: 8,
  },
  toastInner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  toastText: {
    fontFamily: FONTS.bodySemi,
    color: "#FFFFFF",
    fontSize: 12,
    flex: 1,
  },
  rosterFixedHead: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 4,
    gap: 9,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    borderWidth: 1,
    paddingHorizontal: 13,
    height: 42,
  },
  searchInput: {
    fontFamily: FONTS.bodyMed,
    flex: 1,
    color: "#FFFFFF",
    fontSize: 13,
    paddingVertical: 0,
  },
  listContent: {
    paddingHorizontal: 12,
    paddingTop: 10,
    flexGrow: 1,
  },
  listHeader: {
    marginBottom: 10,
    gap: 12,
  },
  sectionBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 2,
    paddingHorizontal: 2,
  },
  sectionTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  sectionTitle: {
    fontFamily: FONTS.display,
    color: "#F8FAFC",
    fontSize: 11.5,
    letterSpacing: 1.4,
  },
  sectionCount: {
    fontFamily: FONTS.mono,
    color: "#64748B",
    fontSize: 10,
    letterSpacing: 0.8,
  },
  slantedFilterRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
  },
  filterPillInner: {
    paddingVertical: 5,
    paddingHorizontal: 9,
  },
  filterPillText: {
    fontFamily: FONTS.display,
    color: "#94A3B8",
    fontSize: 10.5,
    letterSpacing: 0.8,
  },
  feedHeadRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 11,
    paddingHorizontal: 2,
  },
  feedHeadRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  realtimeTag: {
    fontFamily: FONTS.monoSemi,
    fontSize: 9.5,
    letterSpacing: 1.0,
  },
  feedClearText: {
    fontFamily: FONTS.display,
    color: "#94A3B8",
    fontSize: 10.5,
    letterSpacing: 0.9,
  },
  eventCard: {
    borderWidth: 1,
    marginBottom: 8,
    position: "relative",
    overflow: "hidden",
  },
  eventLeftBar: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
  },
  eventRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 11,
    paddingLeft: 14,
    paddingRight: 13,
    gap: 11,
  },
  eventBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  eventTitle: {
    fontFamily: FONTS.bodyBold,
    color: "#F8FAFC",
    fontSize: 13.5,
  },
  eventDetail: {
    fontFamily: FONTS.body,
    color: "#94A3B8",
    fontSize: 12,
  },
  eventTime: {
    fontFamily: FONTS.monoSemi,
    fontSize: 11.5,
  },
  emptyBox: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 42,
    paddingHorizontal: 22,
    gap: 8,
    marginTop: 6,
  },
  emptyTitle: {
    fontFamily: FONTS.display,
    color: "#E2E8F0",
    fontSize: 14,
    letterSpacing: 0.5,
    textAlign: "center",
  },
  emptySub: {
    fontFamily: FONTS.body,
    color: "#94A3B8",
    fontSize: 12,
    textAlign: "center",
    lineHeight: 18,
  },
  dockWrap: {
    position: "absolute",
    left: 14,
    right: 14,
    shadowColor: "#000",
    shadowOpacity: 0.65,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 14,
  },
  dockRow: {
    flexDirection: "row",
    height: 60,
  },
  dockItem: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    position: "relative",
  },
  dockActiveBar: {
    position: "absolute",
    top: 0,
    left: "20%",
    right: "20%",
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
    right: -14,
    minWidth: 16,
    height: 14,
    paddingHorizontal: 3.5,
    alignItems: "center",
    justifyContent: "center",
  },
  dockBadgeText: {
    fontFamily: FONTS.monoBold,
    color: "#05080F",
    fontSize: 8.5,
  },
  dockLabel: {
    fontFamily: FONTS.display,
    color: "#94A3B8",
    fontSize: 8.5,
    letterSpacing: 0.5,
  },
});
