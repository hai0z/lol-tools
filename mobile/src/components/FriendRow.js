import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { formatDuration } from "../riot/presence";
import { FONTS } from "../theme/typography";
import {
  ChamferPortrait,
  DiamondDot,
  HexAvatar,
  SlantedPill,
} from "./HextechPrimitives";

const STATUS_META = {
  dnd: {
    label: "IN-GAME",
    color: "#FB7185",
    bar: "#F43F5E",
    bg: "rgba(244, 63, 94, 0.18)",
    border: "rgba(244, 63, 94, 0.52)",
  },
  chat: {
    label: "ONLINE",
    color: "#34D399",
    bar: "#10B981",
    bg: "rgba(16, 185, 129, 0.16)",
    border: "rgba(16, 185, 129, 0.45)",
  },
  away: {
    label: "AFK",
    color: "#FBBF24",
    bar: "#F59E0B",
    bg: "rgba(245, 158, 11, 0.16)",
    border: "rgba(245, 158, 11, 0.45)",
  },
  mobile: {
    label: "MOBILE",
    color: "#38BDF8",
    bar: "#0EA5E9",
    bg: "rgba(14, 165, 233, 0.16)",
    border: "rgba(14, 165, 233, 0.45)",
  },
  offline: {
    label: "OFFLINE",
    color: "#64748B",
    bar: "#334155",
    bg: "rgba(100, 116, 139, 0.12)",
    border: "rgba(100, 116, 139, 0.28)",
  },
};

// 120 FPS Ultra-fast Memoized Esports Friend Card (ZERO SVG, ZERO LinearGradient per row!).
// Tap row to view Match History; tap red IN-GAME pill to open Live Game Scout; tap chat to message; tap ★ for Watchlist.
export const FriendRow = React.memo(function FriendRow({
  friend,
  theme,
  nowMinute,
  unreadCount = 0,
  duoCount = 0,
  onToggleWatch,
  onOpenHistory,
  onOpenChat,
  onOpenLiveGame,
}) {
  const stKey = friend.online ? friend.state || "chat" : "offline";
  const st = STATUS_META[stKey] || STATUS_META.offline;
  const isIngame = friend.online && friend.state === "dnd";
  const canLiveScout =
    isIngame && (!friend.product || friend.product === "lol" || friend.product === "tft_mobile");
  const initials = (friend.gameName || "?").slice(0, 2).toUpperCase();

  const summary = friend.summary || null;
  const elapsed =
    isIngame && summary?.startedAt && nowMinute * 60_000 > summary.startedAt
      ? formatDuration(nowMinute * 60_000 - summary.startedAt)
      : null;

  const primaryLine = summary?.queue
    ? summary.queue
    : friend.online
      ? friend.state === "away"
        ? "Đang treo máy"
        : friend.state === "dnd"
          ? "Đang trong trận"
          : "Đang ở sảnh"
      : "Ngoại tuyến";

  const cardBg = friend.watched ? "rgba(38, 30, 12, 0.84)" : theme.surface;
  const cardBorder = friend.watched
    ? "rgba(250, 204, 21, 0.46)"
    : isIngame
      ? "rgba(244, 63, 94, 0.34)"
      : theme.borderSubtle;
  const leftBar = friend.watched ? "#FACC15" : st.bar;

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: cardBg,
          borderColor: cardBorder,
          opacity: friend.online ? 1 : 0.56,
        },
      ]}
    >
      {/* 3px Left Status Laser Bar */}
      <View style={[styles.leftBar, { backgroundColor: leftBar }]} />

      {/* Top 1px specular sheen */}
      <View style={styles.topSheen} />

      <TouchableOpacity
        onPress={() => onOpenHistory?.(friend)}
        activeOpacity={0.76}
        style={styles.row}
      >
        {/* Angular Hextech Summoner Avatar + Diamond status node */}
        <View style={styles.avatarWrap}>
          <HexAvatar
            size={44}
            uri={friend.avatarUrl}
            initials={initials}
            borderColor={friend.watched ? "#FACC15" : st.bar}
            bgColor={theme.bgDeep}
            textColor={theme.primary}
          />
          <View style={[styles.statusNodeWrap, { backgroundColor: theme.bgDeep }]}>
            <DiamondDot size={6.5} color={st.bar} />
          </View>
        </View>

        {/* Identity + Match Telemetry */}
        <View style={styles.infoCol}>
          <View style={styles.nameRow}>
            {friend.watched ? (
              <Ionicons name="star" size={11} color="#FACC15" style={{ marginRight: 2 }} />
            ) : null}
            <Text style={styles.gameName} numberOfLines={1}>
              {friend.gameName || friend.label}
            </Text>
            {friend.tagLine ? (
              <Text style={styles.tagLine} numberOfLines={1}>
                #{friend.tagLine}
              </Text>
            ) : null}
          </View>

          <View style={styles.matchRow}>
            {summary?.championIcon ? (
              <ChamferPortrait
                size={20}
                uri={summary.championIcon}
                borderColor={isIngame ? "#F43F5E" : theme.primary}
                bgColor={theme.bgDeep}
              />
            ) : null}
            <Text
              style={[styles.queueText, isIngame && styles.queueTextActive]}
              numberOfLines={1}
            >
              {primaryLine}
            </Text>
            {summary?.champion ? (
              <>
                <Text style={styles.sepDot}>·</Text>
                <Text style={[styles.champName, { color: theme.accent }]} numberOfLines={1}>
                  {summary.champion}
                </Text>
              </>
            ) : null}
          </View>

          {summary?.rank || duoCount > 0 ? (
            <View style={styles.rankRow}>
              {summary?.rank ? (
                <Text style={styles.rankText} numberOfLines={1}>
                  {summary.rank.toUpperCase()}
                </Text>
              ) : null}
              {duoCount > 0 ? (
                <View style={styles.duoBadge}>
                  <Ionicons name="people" size={9.5} color="#FACC15" />
                  <Text style={styles.duoBadgeText}>DUO +{duoCount}</Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>

        {/* Right: GPU Slanted Status / Live Timer Pill (tappable for Live Scout!) + Chat + ★ */}
        <View style={styles.rightCol}>
          <SlantedPill
            onPress={canLiveScout && onOpenLiveGame ? () => onOpenLiveGame(friend) : undefined}
            fill={st.bg}
            borderColor={st.border}
            contentStyle={styles.pillInner}
          >
            {isIngame ? <DiamondDot size={5} color={st.bar} /> : null}
            <Text style={[styles.pillText, { color: st.color }]}>
              {elapsed || st.label}
            </Text>
            {canLiveScout ? <Ionicons name="eye-outline" size={11} color={st.color} /> : null}
          </SlantedPill>

          <View style={styles.rightSubRow}>
            <TouchableOpacity
              onPress={() => onOpenChat?.(friend)}
              style={[
                styles.chatBtn,
                unreadCount > 0 && {
                  backgroundColor: theme.primarySoft,
                  borderColor: theme.primary,
                },
              ]}
              hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
              activeOpacity={0.72}
            >
              <Ionicons
                name={unreadCount > 0 ? "chatbubble-ellipses" : "chatbubble-ellipses-outline"}
                size={13}
                color={unreadCount > 0 ? theme.primary : "#94A3B8"}
              />
              {unreadCount > 0 ? (
                <Text style={[styles.chatUnreadText, { color: theme.primary }]}>
                  {unreadCount > 9 ? "9+" : unreadCount}
                </Text>
              ) : null}
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => onToggleWatch(friend)}
              style={[
                styles.starBtn,
                friend.watched && styles.starBtnActive,
              ]}
              hitSlop={{ top: 8, bottom: 8, left: 6, right: 8 }}
              activeOpacity={0.72}
            >
              <Ionicons
                name={friend.watched ? "star" : "star-outline"}
                size={14}
                color={friend.watched ? "#FACC15" : "#64748B"}
              />
            </TouchableOpacity>
          </View>
        </View>
      </TouchableOpacity>
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    marginBottom: 8,
    position: "relative",
    overflow: "hidden",
  },
  leftBar: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
  },
  topSheen: {
    position: "absolute",
    top: 0,
    left: 3,
    right: 0,
    height: 1,
    backgroundColor: "rgba(255,255,255,0.06)",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    paddingLeft: 13,
    paddingRight: 11,
    gap: 11,
  },
  avatarWrap: {
    position: "relative",
    width: 44,
    height: 44,
  },
  statusNodeWrap: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 13,
    height: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  infoCol: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 4,
  },
  gameName: {
    fontFamily: FONTS.bodyBold,
    color: "#FFFFFF",
    fontSize: 14,
    flexShrink: 1,
  },
  tagLine: {
    fontFamily: FONTS.mono,
    color: "#94A3B8",
    fontSize: 11,
  },
  matchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  queueText: {
    fontFamily: FONTS.bodyMed,
    color: "#94A3B8",
    fontSize: 11.5,
    flexShrink: 1,
  },
  queueTextActive: {
    color: "#F8FAFC",
    fontFamily: FONTS.bodySemi,
  },
  sepDot: {
    color: "#475569",
    fontSize: 11,
  },
  champName: {
    fontFamily: FONTS.display,
    fontSize: 12,
    flexShrink: 1,
  },
  rankRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  rankText: {
    fontFamily: FONTS.mono,
    color: "rgba(203, 213, 225, 0.55)",
    fontSize: 9.5,
    letterSpacing: 0.8,
  },
  duoBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 5,
    paddingVertical: 1,
    backgroundColor: "rgba(250, 204, 21, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(250, 204, 21, 0.45)",
    borderRadius: 3,
  },
  duoBadgeText: {
    fontFamily: FONTS.monoBold,
    color: "#FACC15",
    fontSize: 8.5,
    letterSpacing: 0.5,
  },
  rightCol: {
    alignItems: "flex-end",
    justifyContent: "center",
    gap: 6,
  },
  rightSubRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  chatBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    minWidth: 28,
    height: 24,
    paddingHorizontal: 6,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.09)",
    backgroundColor: "rgba(0,0,0,0.28)",
  },
  chatUnreadText: {
    fontFamily: FONTS.monoBold,
    fontSize: 9.5,
  },
  pillInner: {
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  pillText: {
    fontFamily: FONTS.display,
    fontSize: 10,
    letterSpacing: 0.8,
  },
  starBtn: {
    width: 28,
    height: 24,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.09)",
    backgroundColor: "rgba(0,0,0,0.28)",
    alignItems: "center",
    justifyContent: "center",
  },
  starBtnActive: {
    borderColor: "rgba(250, 204, 21, 0.55)",
    backgroundColor: "rgba(250, 204, 21, 0.14)",
  },
});
