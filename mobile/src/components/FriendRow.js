import React from "react";
import { Image, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { formatDuration } from "../riot/presence";

const STATUS_META = {
  dnd: { label: "IN-GAME", color: "#F43F5E", bg: "rgba(244, 63, 94, 0.14)" },
  chat: { label: "ONLINE", color: "#10B981", bg: "rgba(16, 185, 129, 0.14)" },
  away: { label: "AFK", color: "#F59E0B", bg: "rgba(245, 158, 11, 0.14)" },
  offline: { label: "OFFLINE", color: "#64748B", bg: "rgba(100, 116, 139, 0.12)" },
};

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

  const detailBits = [];
  if (summary?.queue) detailBits.push(summary.queue);
  if (summary?.champion) detailBits.push(summary.champion);
  if (!detailBits.length && friend.online) {
    detailBits.push(friend.state === "away" ? "Đang treo máy" : friend.state === "dnd" ? "Đang trong trận" : "Đang ở sảnh");
  }
  if (!friend.online) detailBits.push("Ngoại tuyến");

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.surface,
          borderColor: friend.watched ? "rgba(250, 204, 21, 0.35)" : theme.border,
          opacity: friend.online ? 1 : 0.62,
        },
      ]}
    >
      {/* Left accent stripe */}
      <View style={[styles.accentBar, { backgroundColor: st.color }]} />

      {/* Avatar + status dot */}
      <View style={styles.avatarWrap}>
        {friend.avatarUrl ? (
          <Image source={{ uri: friend.avatarUrl }} style={styles.avatarImg} />
        ) : (
          <View style={[styles.avatarFallback, { backgroundColor: theme.surface2, borderColor: theme.border }]}>
            <Text style={[styles.avatarInitials, { color: theme.primary }]}>{initials}</Text>
          </View>
        )}
        <View style={[styles.statusDot, { backgroundColor: st.color, borderColor: theme.surface }]} />
      </View>

      {/* Main info */}
      <View style={styles.infoCol}>
        <View style={styles.nameRow}>
          <Text style={styles.gameName} numberOfLines={1}>
            {friend.gameName || friend.label}
          </Text>
          {friend.tagLine ? (
            <Text style={styles.tagLine} numberOfLines={1}>
              #{friend.tagLine}
            </Text>
          ) : null}
        </View>

        <View style={styles.subRow}>
          {summary?.championIcon ? (
            <Image source={{ uri: summary.championIcon }} style={styles.champMini} />
          ) : null}
          <Text style={[styles.detailText, isIngame && { color: "#E2E8F0" }]} numberOfLines={1}>
            {detailBits.join(" · ")}
          </Text>
        </View>

        {summary?.rank ? (
          <Text style={styles.rankText} numberOfLines={1}>
            {summary.rank}
          </Text>
        ) : null}
      </View>

      {/* Right badges + Watchlist star */}
      <View style={styles.rightCol}>
        <View style={[styles.stateBadge, { backgroundColor: st.bg }]}>
          <Text style={[styles.stateBadgeText, { color: st.color }]}>
            {elapsed ? `${elapsed}` : st.label}
          </Text>
        </View>

        <TouchableOpacity
          onPress={() => onToggleWatch(friend)}
          style={styles.starBtn}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          activeOpacity={0.7}
        >
          <Ionicons
            name={friend.watched ? "star" : "star-outline"}
            size={19}
            color={friend.watched ? "#FACC15" : "#475569"}
          />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 11,
    paddingHorizontal: 12,
    marginBottom: 8,
    overflow: "hidden",
    position: "relative",
  },
  accentBar: {
    position: "absolute",
    left: 0,
    top: 8,
    bottom: 8,
    width: 3,
    borderTopRightRadius: 2,
    borderBottomRightRadius: 2,
  },
  avatarWrap: {
    width: 42,
    height: 42,
    marginLeft: 4,
    marginRight: 11,
    position: "relative",
  },
  avatarImg: {
    width: 42,
    height: 42,
    borderRadius: 8,
    backgroundColor: "#1E293B",
  },
  avatarFallback: {
    width: 42,
    height: 42,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitials: {
    fontSize: 14,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  statusDot: {
    position: "absolute",
    right: -2,
    bottom: -2,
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
    alignItems: "baseline",
    gap: 4,
  },
  gameName: {
    color: "#F8FAFC",
    fontSize: 14.5,
    fontWeight: "700",
    flexShrink: 1,
  },
  tagLine: {
    color: "#64748B",
    fontSize: 12,
    fontWeight: "500",
  },
  subRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 1,
  },
  champMini: {
    width: 16,
    height: 16,
    borderRadius: 3,
  },
  detailText: {
    color: "#94A3B8",
    fontSize: 12.5,
    flexShrink: 1,
  },
  rankText: {
    color: "#94A3B8",
    fontSize: 11,
    opacity: 0.8,
  },
  rightCol: {
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 6,
    marginLeft: 8,
  },
  stateBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 4,
  },
  stateBadgeText: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.6,
  },
  starBtn: {
    padding: 2,
  },
});
