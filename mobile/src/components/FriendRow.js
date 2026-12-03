import React from "react";
import { Image, ImageBackground, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { formatDuration } from "../riot/presence";

const STATUS_META = {
  dnd: { label: "IN-GAME", color: "#F43F5E", bg: "rgba(244, 63, 94, 0.20)", border: "rgba(244, 63, 94, 0.48)" },
  chat: { label: "ONLINE", color: "#10B981", bg: "rgba(16, 185, 129, 0.16)", border: "rgba(16, 185, 129, 0.42)" },
  away: { label: "AFK", color: "#F59E0B", bg: "rgba(245, 158, 11, 0.16)", border: "rgba(245, 158, 11, 0.42)" },
  offline: { label: "OFFLINE", color: "#64748B", bg: "rgba(100, 116, 139, 0.12)", border: "rgba(100, 116, 139, 0.25)" },
};

// V2 Esports Broadcast Friend Card:
// - Sharp angular Hextech geometry (borderRadius: 2) + specular top hairline
// - In-game friends display their Champion Splash Art softly fading in on the right
// - Summoner portrait + overlaid Champion icon badge + tabular live timer pill + Watchlist ★
export function FriendRow({ friend, theme, nowMs, onToggleWatch }) {
  const stKey = friend.online ? friend.state || "chat" : "offline";
  const st = STATUS_META[stKey] || STATUS_META.offline;
  const isIngame = friend.online && friend.state === "dnd";
  const initials = (friend.gameName || "?").slice(0, 2).toUpperCase();

  const summary = friend.summary || null;
  const elapsed =
    isIngame && summary?.startedAt && nowMs > summary.startedAt
      ? formatDuration(nowMs - summary.startedAt)
      : null;

  const hasSplash = Boolean(isIngame && summary?.championSplash);

  const primaryLine = summary?.queue
    ? summary.queue
    : friend.online
      ? friend.state === "away"
        ? "Đang treo máy"
        : friend.state === "dnd"
          ? "Đang trong trận"
          : "Đang ở sảnh"
      : "Ngoại tuyến";

  const cardBorder = friend.watched
    ? "rgba(250, 204, 21, 0.48)"
    : isIngame
      ? "rgba(244, 63, 94, 0.34)"
      : theme.borderSubtle;

  const innerContent = (
    <View style={styles.innerRow}>
      {/* Left Hextech status laser bar */}
      <View style={[styles.leftBar, { backgroundColor: st.color }]} />

      {/* Top specular highlight */}
      <LinearGradient
        colors={[
          friend.watched ? "rgba(250, 204, 21, 0.45)" : isIngame ? "rgba(244, 63, 94, 0.40)" : theme.border,
          "transparent",
        ]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={styles.topLine}
      />

      {/* Portrait stack: Summoner Avatar + Champion Badge when in-game */}
      <View style={styles.avatarWrap}>
        <View
          style={[
            styles.avatarFrame,
            {
              borderColor: friend.watched ? "#FACC15" : st.color,
              backgroundColor: theme.surfaceSolid,
            },
          ]}
        >
          {friend.avatarUrl ? (
            <Image source={{ uri: friend.avatarUrl }} style={styles.avatarImg} />
          ) : (
            <Text style={[styles.avatarInitials, { color: theme.primary }]}>{initials}</Text>
          )}
        </View>

        {summary?.championIcon ? (
          <View style={[styles.champBadgeWrap, { borderColor: st.color, backgroundColor: theme.bgDeep }]}>
            <Image source={{ uri: summary.championIcon }} style={styles.champBadgeImg} />
          </View>
        ) : (
          <View style={[styles.statusDot, { backgroundColor: st.color, borderColor: theme.bgDeep }]} />
        )}
      </View>

      {/* Player identity & live match telemetry */}
      <View style={styles.infoCol}>
        <View style={styles.nameRow}>
          {friend.watched ? <Ionicons name="star" size={11} color="#FACC15" style={{ marginRight: 2 }} /> : null}
          <Text style={styles.gameName} numberOfLines={1}>
            {friend.gameName || friend.label}
          </Text>
          {friend.tagLine ? (
            <Text style={styles.tagLine} numberOfLines={1}>
              #{friend.tagLine}
            </Text>
          ) : null}
        </View>

        <View style={styles.metaRow}>
          <Text style={[styles.queueText, isIngame && { color: "#F8FAFC", fontWeight: "700" }]} numberOfLines={1}>
            {primaryLine}
          </Text>
          {summary?.champion ? (
            <>
              <Text style={styles.sepDot}>·</Text>
              <Text style={[styles.champText, { color: theme.accent }]} numberOfLines={1}>
                {summary.champion}
              </Text>
            </>
          ) : null}
        </View>

        {summary?.rank ? (
          <View style={styles.rankRow}>
            <View style={[styles.rankPill, { borderColor: theme.borderSubtle }]}>
              <Text style={styles.rankText}>{summary.rank}</Text>
            </View>
          </View>
        ) : null}
      </View>

      {/* Right telemetry pill + 1-tap Watchlist star */}
      <View style={styles.rightCol}>
        <View style={[styles.stateBadge, { backgroundColor: st.bg, borderColor: st.border }]}>
          {isIngame ? <View style={[styles.pulseDot, { backgroundColor: st.color }]} /> : null}
          <Text style={[styles.stateBadgeText, { color: st.color }]}>
            {elapsed ? elapsed : st.label}
          </Text>
        </View>

        <TouchableOpacity
          onPress={() => onToggleWatch(friend)}
          style={[
            styles.starBtn,
            friend.watched && { backgroundColor: "rgba(250, 204, 21, 0.14)", borderColor: "rgba(250, 204, 21, 0.4)" },
          ]}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          activeOpacity={0.7}
        >
          <Ionicons
            name={friend.watched ? "star" : "star-outline"}
            size={15}
            color={friend.watched ? "#FACC15" : "#64748B"}
          />
        </TouchableOpacity>
      </View>
    </View>
  );

  if (hasSplash) {
    return (
      <View style={[styles.cardWrap, { borderColor: cardBorder, backgroundColor: theme.surfaceSolid }]}>
        <ImageBackground
          source={{ uri: summary.championSplash }}
          resizeMode="cover"
          imageStyle={styles.splashImgStyle}
          style={styles.splashBg}
        >
          <LinearGradient
            colors={[
              `${theme.surfaceSolid}F8`,
              `${theme.surfaceSolid}DC`,
              `${theme.surfaceSolid}85`,
              `${theme.surfaceSolid}55`,
            ]}
            locations={[0, 0.42, 0.76, 1]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={styles.splashFade}
          >
            {innerContent}
          </LinearGradient>
        </ImageBackground>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.cardWrap,
        {
          borderColor: cardBorder,
          backgroundColor: theme.surface,
          opacity: friend.online ? 1 : 0.6,
        },
      ]}
    >
      {innerContent}
    </View>
  );
}

const styles = StyleSheet.create({
  cardWrap: {
    borderWidth: 1,
    borderRadius: 2,
    marginBottom: 8,
    overflow: "hidden",
    position: "relative",
  },
  splashBg: {
    width: "100%",
  },
  splashImgStyle: {
    opacity: 0.58,
  },
  splashFade: {
    width: "100%",
  },
  innerRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 11,
    paddingLeft: 13,
    paddingRight: 11,
    position: "relative",
  },
  leftBar: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
  },
  topLine: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 1,
  },
  avatarWrap: {
    width: 46,
    height: 46,
    marginRight: 12,
    position: "relative",
  },
  avatarFrame: {
    width: 46,
    height: 46,
    borderRadius: 2,
    borderWidth: 1.25,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarImg: {
    width: "100%",
    height: "100%",
  },
  avatarInitials: {
    fontSize: 14,
    fontWeight: "900",
    letterSpacing: 0.8,
  },
  champBadgeWrap: {
    position: "absolute",
    right: -4,
    bottom: -4,
    width: 22,
    height: 22,
    borderRadius: 2,
    borderWidth: 1.5,
    overflow: "hidden",
  },
  champBadgeImg: {
    width: "100%",
    height: "100%",
  },
  statusDot: {
    position: "absolute",
    right: -3,
    bottom: -3,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
  },
  infoCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  gameName: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontWeight: "800",
    letterSpacing: 0.2,
    flexShrink: 1,
  },
  tagLine: {
    color: "#94A3B8",
    fontSize: 11.5,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 1,
  },
  queueText: {
    color: "#94A3B8",
    fontSize: 12,
    fontWeight: "600",
    flexShrink: 1,
  },
  sepDot: {
    color: "#64748B",
    fontSize: 12,
    fontWeight: "800",
  },
  champText: {
    fontSize: 12,
    fontWeight: "800",
    flexShrink: 1,
  },
  rankRow: {
    flexDirection: "row",
    marginTop: 3,
  },
  rankPill: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 2,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    backgroundColor: "rgba(0,0,0,0.35)",
  },
  rankText: {
    color: "#CBD5E1",
    fontSize: 9.5,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  rightCol: {
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 7,
    marginLeft: 8,
  },
  stateBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 2,
    borderWidth: 1,
  },
  pulseDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  stateBadgeText: {
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.7,
    fontVariant: ["tabular-nums"],
  },
  starBtn: {
    width: 28,
    height: 26,
    borderRadius: 2,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    backgroundColor: "rgba(0,0,0,0.28)",
    alignItems: "center",
    justifyContent: "center",
  },
});
