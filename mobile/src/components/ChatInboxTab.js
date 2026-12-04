import React, { useCallback } from "react";
import { FlatList, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { FONTS } from "../theme/typography";
import { ChamferCard, DiamondDot, HexAvatar, SlantedPill } from "./HextechPrimitives";

function formatShortTime(ts) {
  if (!ts) return "";
  const now = Date.now();
  const diffMin = Math.max(0, Math.floor((now - ts) / 60_000));
  if (diffMin < 1) return "Vừa xong";
  if (diffMin < 60) return `${diffMin}p`;
  const hrs = Math.floor(diffMin / 60);
  if (hrs < 24) {
    const d = new Date(ts);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
  const d = new Date(ts);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
}

const ThreadRow = React.memo(function ThreadRow({ item, theme, onOpenChat }) {
  const { peer, lastMsg, unread } = item;
  const initials = (peer.gameName || peer.label || "?").slice(0, 2).toUpperCase();
  const statusColor = !peer.online
    ? "#64748B"
    : peer.state === "dnd"
      ? "#F43F5E"
      : peer.state === "away"
        ? "#F59E0B"
        : "#10B981";

  return (
    <TouchableOpacity
      onPress={() => onOpenChat(peer)}
      activeOpacity={0.78}
      style={[
        styles.threadCard,
        {
          backgroundColor: unread > 0 ? theme.surface2 : theme.surface,
          borderColor: unread > 0 ? theme.primary : theme.borderSubtle,
        },
      ]}
    >
      {unread > 0 ? (
        <View style={[styles.unreadBar, { backgroundColor: theme.primary }]} />
      ) : null}

      <View style={styles.avatarWrap}>
        <HexAvatar
          size={44}
          uri={peer.avatarUrl}
          initials={initials}
          borderColor={unread > 0 ? theme.primary : statusColor}
          bgColor={theme.bgDeep}
          textColor={theme.primary}
        />
        <View style={[styles.statusNode, { backgroundColor: theme.bgDeep }]}>
          <DiamondDot size={6.5} color={statusColor} />
        </View>
      </View>

      <View style={styles.threadMid}>
        <View style={styles.threadTopRow}>
          <Text style={styles.threadName} numberOfLines={1}>
            {peer.gameName || peer.label}
          </Text>
          <Text style={[styles.threadTime, unread > 0 && { color: theme.primary }]}>
            {formatShortTime(lastMsg?.ts)}
          </Text>
        </View>

        <View style={styles.threadBotRow}>
          <Text
            style={[styles.threadPreview, unread > 0 && styles.threadPreviewUnread]}
            numberOfLines={1}
          >
            {lastMsg?.direction === "out" ? `Bạn: ${lastMsg.body}` : lastMsg?.body || ""}
          </Text>
          {unread > 0 ? (
            <View style={[styles.unreadBadge, { backgroundColor: theme.primary }]}>
              <Text style={styles.unreadBadgeText}>{unread > 99 ? "99+" : unread}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </TouchableOpacity>
  );
});

export const ChatInboxTab = React.memo(function ChatInboxTab({
  threads,
  onlineFriends,
  totalUnread,
  theme,
  bottomPadding,
  onOpenChat,
}) {
  const renderItem = useCallback(
    ({ item }) => <ThreadRow item={item} theme={theme} onOpenChat={onOpenChat} />,
    [theme, onOpenChat],
  );
  const keyExtractor = useCallback((item) => item.puuid, []);

  return (
    <FlatList
      data={threads}
      keyExtractor={keyExtractor}
      renderItem={renderItem}
      contentContainerStyle={[styles.listContent, { paddingBottom: bottomPadding }]}
      showsVerticalScrollIndicator={false}
      initialNumToRender={14}
      maxToRenderPerBatch={12}
      windowSize={7}
      ListHeaderComponent={
        <View style={styles.headerBlock}>
          {/* Online friends quick-start chat strip */}
          {onlineFriends.length > 0 ? (
            <View style={styles.quickSection}>
              <View style={styles.sectionTitleRow}>
                <DiamondDot size={6} color="#10B981" />
                <Text style={styles.sectionTitle}>
                  NHẮN NHANH ({onlineFriends.length} ĐANG ONLINE)
                </Text>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.onlineStrip}
              >
                {onlineFriends.slice(0, 20).map((f) => {
                  const statusColor =
                    f.state === "dnd" ? "#F43F5E" : f.state === "away" ? "#F59E0B" : "#10B981";
                  return (
                    <TouchableOpacity
                      key={f.puuid}
                      onPress={() => onOpenChat(f)}
                      style={styles.onlineChip}
                      activeOpacity={0.78}
                    >
                      <View style={styles.onlineAvatarWrap}>
                        <HexAvatar
                          size={46}
                          uri={f.avatarUrl}
                          initials={(f.gameName || "?").slice(0, 2).toUpperCase()}
                          borderColor={statusColor}
                          bgColor={theme.bgDeep}
                          textColor={theme.primary}
                        />
                        <View style={[styles.onlineDot, { backgroundColor: theme.bgDeep }]}>
                          <DiamondDot size={6.5} color={statusColor} />
                        </View>
                      </View>
                      <Text style={styles.onlineName} numberOfLines={1}>
                        {f.gameName || f.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}

          <View style={styles.inboxHeadRow}>
            <View style={styles.sectionTitleRow}>
              <DiamondDot size={6} color={theme.primary} />
              <Text style={styles.sectionTitle}>CUỘC TRÒ CHUYỆN</Text>
            </View>
            {totalUnread > 0 ? (
              <SlantedPill
                fill={theme.primarySoft}
                borderColor={theme.primary}
                contentStyle={{ paddingVertical: 2, paddingHorizontal: 8 }}
              >
                <Text style={[styles.unreadPillText, { color: theme.primary }]}>
                  {totalUnread} CHƯA ĐỌC
                </Text>
              </SlantedPill>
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
          <Ionicons name="chatbubbles-outline" size={28} color={theme.primary} />
          <Text style={styles.emptyTitle}>Chưa có tin nhắn nào</Text>
          <Text style={styles.emptySub}>
            Bấm vào bạn bè online phía trên hoặc nút bong bóng chat ở danh sách Bạn bè để nhắn trực tiếp qua Riot XMPP.
          </Text>
        </ChamferCard>
      }
    />
  );
});

const styles = StyleSheet.create({
  listContent: {
    paddingHorizontal: 12,
    paddingTop: 10,
  },
  headerBlock: {
    marginBottom: 8,
  },
  quickSection: {
    marginBottom: 14,
  },
  sectionTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  sectionTitle: {
    fontFamily: FONTS.display,
    color: "#E2E8F0",
    fontSize: 11.5,
    letterSpacing: 1.3,
  },
  onlineStrip: {
    paddingTop: 10,
    gap: 12,
  },
  onlineChip: {
    width: 62,
    alignItems: "center",
    gap: 5,
  },
  onlineAvatarWrap: {
    position: "relative",
    width: 46,
    height: 46,
  },
  onlineDot: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 13,
    height: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  onlineName: {
    fontFamily: FONTS.bodyMedium,
    color: "#CBD5E1",
    fontSize: 10.5,
    textAlign: "center",
  },
  inboxHeadRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 2,
  },
  unreadPillText: {
    fontFamily: FONTS.monoBold,
    fontSize: 9.5,
    letterSpacing: 0.7,
  },
  threadCard: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderWidth: 1,
    marginBottom: 8,
    gap: 11,
    position: "relative",
    overflow: "hidden",
  },
  unreadBar: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
  },
  avatarWrap: {
    position: "relative",
    width: 44,
    height: 44,
  },
  statusNode: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 13,
    height: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  threadMid: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  threadTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  threadName: {
    fontFamily: FONTS.display,
    color: "#F8FAFC",
    fontSize: 14,
    flex: 1,
  },
  threadTime: {
    fontFamily: FONTS.mono,
    color: "#64748B",
    fontSize: 10.5,
  },
  threadBotRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  threadPreview: {
    fontFamily: FONTS.body,
    color: "#94A3B8",
    fontSize: 12.5,
    flex: 1,
  },
  threadPreviewUnread: {
    fontFamily: FONTS.bodySemi,
    color: "#F8FAFC",
  },
  unreadBadge: {
    minWidth: 20,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  unreadBadgeText: {
    fontFamily: FONTS.monoBold,
    color: "#05080F",
    fontSize: 10,
  },
  emptyBox: {
    padding: 24,
    alignItems: "center",
    gap: 8,
    marginTop: 8,
  },
  emptyTitle: {
    fontFamily: FONTS.display,
    color: "#F8FAFC",
    fontSize: 14,
    textAlign: "center",
  },
  emptySub: {
    fontFamily: FONTS.body,
    color: "#94A3B8",
    fontSize: 12,
    textAlign: "center",
    lineHeight: 18,
  },
});
