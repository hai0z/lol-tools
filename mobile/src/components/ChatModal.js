import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { FONTS } from "../theme/typography";
import { DiamondDot, HexAvatar, SlantedPill } from "./HextechPrimitives";

const QUICK_REPLIES = [
  "Alo đi rank ko?",
  "Làm ván ARAM nhé!",
  "Đợi tớ 5p nha",
  "Xong trận gọi tớ!",
];

function formatMsgTime(ts) {
  const d = new Date(ts || Date.now());
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function dayKey(ts) {
  const d = new Date(ts || Date.now());
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function formatDayLabel(ts) {
  const now = new Date();
  const d = new Date(ts || Date.now());
  const todayStr = dayKey(now.getTime());
  const yestStr = dayKey(now.getTime() - 86_400_000);
  const key = dayKey(d.getTime());
  if (key === todayStr) return "HÔM NAY";
  if (key === yestStr) return "HÔM QUA";
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
}

const MessageBubble = React.memo(function MessageBubble({ item, theme }) {
  if (item.kind === "day") {
    return (
      <View style={styles.dayDivider}>
        <View style={styles.dayLine} />
        <Text style={styles.dayText}>{item.label}</Text>
        <View style={styles.dayLine} />
      </View>
    );
  }

  const isOut = item.direction === "out";
  return (
    <View style={[styles.msgRow, isOut ? styles.msgRowOut : styles.msgRowIn]}>
      <View
        style={[
          styles.bubble,
          isOut
            ? {
                backgroundColor: theme.primarySoft,
                borderColor: theme.primary,
                borderBottomRightRadius: 2,
              }
            : {
                backgroundColor: theme.surfaceSolid,
                borderColor: "rgba(255,255,255,0.12)",
                borderBottomLeftRadius: 2,
              },
        ]}
      >
        {isOut ? (
          <View style={[styles.bubbleAccent, { backgroundColor: theme.primary, right: 0 }]} />
        ) : (
          <View style={[styles.bubbleAccent, { backgroundColor: theme.accent, left: 0 }]} />
        )}
        <Text style={[styles.msgBody, isOut && styles.msgBodyOut]} selectable>
          {item.body}
        </Text>
        <View style={styles.msgMetaRow}>
          <Text style={[styles.msgTime, isOut && { color: theme.accent }]}>
            {formatMsgTime(item.ts)}
          </Text>
          {isOut ? (
            <Ionicons
              name={item.failed ? "alert-circle" : "checkmark-done"}
              size={11}
              color={item.failed ? "#FB7185" : theme.primary}
            />
          ) : null}
        </View>
      </View>
    </View>
  );
});

export const ChatModal = React.memo(function ChatModal({
  visible,
  peer,
  messages,
  connected,
  loadingArchive,
  theme,
  onSend,
  onOpenHistory,
  onClose,
}) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);

  const initials = (peer?.gameName || peer?.label || "?").slice(0, 2).toUpperCase();
  const isIngame = peer?.online && peer?.state === "dnd";
  const statusColor = !peer?.online
    ? "#64748B"
    : peer.state === "dnd"
      ? "#F43F5E"
      : peer.state === "away"
        ? "#F59E0B"
        : peer.state === "mobile"
          ? "#0EA5E9"
          : "#10B981";

  const statusLine = useMemo(() => {
    if (!peer) return "";
    if (!peer.online) return "Ngoại tuyến · Tin nhắn sẽ gửi vào hộp thư chờ Riot";
    if (peer.summary?.queue || peer.summary?.champion) {
      return [peer.summary.queue, peer.summary.champion].filter(Boolean).join(" · ");
    }
    if (peer.state === "dnd") return "Đang trong trận (nhận qua khung chat /r)";
    if (peer.state === "away") return "Đang treo máy (AFK)";
    return "Đang trực tuyến ở sảnh";
  }, [peer]);

  // Build inverted FlatList items (newest at index 0) with day dividers inserted cleanly
  const listItems = useMemo(() => {
    const sorted = Array.isArray(messages) ? messages : [];
    if (sorted.length === 0) return [];
    const chronological = [];
    let lastDay = null;
    for (const m of sorted) {
      const dk = dayKey(m.ts);
      if (dk !== lastDay) {
        lastDay = dk;
        chronological.push({ kind: "day", id: `day_${dk}`, label: formatDayLabel(m.ts) });
      }
      chronological.push({ kind: "msg", ...m });
    }
    return chronological.reverse();
  }, [messages]);

  const handleSendText = useCallback(
    async (textToSend) => {
      const clean = String(textToSend ?? draft).trim();
      if (!clean || !peer || sending) return;
      setSending(true);
      try {
        const ok = await onSend?.(peer, clean);
        if (ok !== false && textToSend == null) {
          setDraft("");
        }
      } finally {
        setSending(false);
      }
    },
    [draft, onSend, peer, sending],
  );

  const renderItem = useCallback(
    ({ item }) => <MessageBubble item={item} theme={theme} />,
    [theme],
  );
  const keyExtractor = useCallback((item) => item.id, []);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <SafeAreaProvider>
        <SafeAreaView
          style={[styles.root, { backgroundColor: theme.bgDeep }]}
          edges={["top", "left", "right", "bottom"]}
        >
          {/* Header */}
          <View
            style={[
              styles.header,
              { backgroundColor: theme.surfaceSolid, borderBottomColor: theme.border },
            ]}
          >
            <TouchableOpacity onPress={onClose} style={styles.backBtn} hitSlop={8}>
              <Ionicons name="chevron-back" size={22} color="#E2E8F0" />
            </TouchableOpacity>

            <View style={styles.headerLeft}>
              <View style={styles.avatarWrap}>
                <HexAvatar
                  size={40}
                  uri={peer?.avatarUrl}
                  initials={initials}
                  borderColor={statusColor}
                  bgColor={theme.bgDeep}
                  textColor={theme.primary}
                />
                <View style={[styles.statusNode, { backgroundColor: theme.surfaceSolid }]}>
                  <DiamondDot size={6} color={statusColor} />
                </View>
              </View>

              <View style={styles.headerTextCol}>
                <View style={styles.headerNameRow}>
                  <Text style={styles.headerName} numberOfLines={1}>
                    {peer?.gameName || peer?.label || "Bạn bè"}
                  </Text>
                  {peer?.tagLine ? (
                    <Text style={[styles.headerTag, { color: theme.primary }]} numberOfLines={1}>
                      #{peer.tagLine}
                    </Text>
                  ) : null}
                </View>
                <Text
                  style={[styles.headerSub, isIngame && { color: "#FDA4AF" }]}
                  numberOfLines={1}
                >
                  {statusLine}
                </Text>
              </View>
            </View>

            {onOpenHistory && peer ? (
              <TouchableOpacity
                onPress={() => onOpenHistory(peer)}
                style={[styles.iconBtn, { borderColor: theme.border }]}
                hitSlop={8}
              >
                <Ionicons name="time-outline" size={18} color={theme.primary} />
              </TouchableOpacity>
            ) : null}
          </View>

          {/* Connection notice bar */}
          {!connected ? (
            <View style={styles.offlineBanner}>
              <Ionicons name="cloud-offline-outline" size={14} color="#FBBF24" />
              <Text style={styles.offlineBannerText}>
                Đang mất kết nối Riot XMPP — không thể gửi tin nhắn lúc này.
              </Text>
            </View>
          ) : loadingArchive ? (
            <View style={[styles.archiveBar, { borderBottomColor: theme.borderSubtle }]}>
              <ActivityIndicator size="small" color={theme.primary} />
              <Text style={styles.archiveText}>Đang đồng bộ tin nhắn từ Riot…</Text>
            </View>
          ) : null}

          <KeyboardAvoidingView
            style={styles.flex}
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            keyboardVerticalOffset={0}
          >
            {listItems.length === 0 ? (
              <View style={styles.emptyWrap}>
                <View
                  style={[
                    styles.emptyIconBox,
                    { backgroundColor: theme.primarySoft, borderColor: theme.border },
                  ]}
                >
                  <Ionicons name="chatbubble-ellipses-outline" size={28} color={theme.primary} />
                </View>
                <Text style={styles.emptyTitle}>
                  Bắt đầu trò chuyện với {peer?.gameName || "bạn bè"}
                </Text>
                <Text style={styles.emptySub}>
                  Tin nhắn đi thẳng qua Riot XMPP — hiển thị tức thì trên League Client (kể cả khi đang trong trận) & Riot Mobile.
                </Text>

                <View style={styles.quickRow}>
                  {QUICK_REPLIES.map((q) => (
                    <SlantedPill
                      key={q}
                      onPress={() => handleSendText(q)}
                      fill={theme.surface}
                      borderColor={theme.border}
                      contentStyle={styles.quickPillInner}
                    >
                      <Text style={styles.quickPillText}>{q}</Text>
                    </SlantedPill>
                  ))}
                </View>
              </View>
            ) : (
              <FlatList
                data={listItems}
                inverted
                keyExtractor={keyExtractor}
                renderItem={renderItem}
                contentContainerStyle={styles.msgListContent}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                initialNumToRender={20}
                maxToRenderPerBatch={15}
                windowSize={7}
              />
            )}

            {/* Composer Bar */}
            <View
              style={[
                styles.composerBar,
                { backgroundColor: theme.surfaceSolid, borderTopColor: theme.border },
              ]}
            >
              <TextInput
                value={draft}
                onChangeText={setDraft}
                placeholder={
                  connected
                    ? `Nhắn tin cho ${peer?.gameName || "bạn bè"}…`
                    : "Đang chờ kết nối Riot XMPP…"
                }
                placeholderTextColor="#64748B"
                style={[
                  styles.input,
                  { backgroundColor: theme.bgDeep, borderColor: theme.borderSubtle },
                ]}
                multiline
                maxLength={500}
                editable={connected}
                returnKeyType="default"
              />
              <TouchableOpacity
                onPress={() => handleSendText()}
                disabled={!connected || !draft.trim() || sending}
                style={[
                  styles.sendBtn,
                  {
                    backgroundColor:
                      connected && draft.trim() ? theme.primary : "rgba(255,255,255,0.08)",
                    borderColor:
                      connected && draft.trim() ? theme.primary : "rgba(255,255,255,0.14)",
                  },
                ]}
                activeOpacity={0.78}
              >
                <Ionicons
                  name="paper-plane"
                  size={17}
                  color={connected && draft.trim() ? "#05080F" : "#64748B"}
                />
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
});

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  backBtn: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  headerLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minWidth: 0,
  },
  avatarWrap: {
    position: "relative",
    width: 40,
    height: 40,
  },
  statusNode: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 12,
    height: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTextCol: {
    flex: 1,
    minWidth: 0,
  },
  headerNameRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 5,
  },
  headerName: {
    fontFamily: FONTS.display,
    color: "#FFFFFF",
    fontSize: 15,
    flexShrink: 1,
  },
  headerTag: {
    fontFamily: FONTS.monoSemi,
    fontSize: 11,
  },
  headerSub: {
    fontFamily: FONTS.body,
    color: "#94A3B8",
    fontSize: 11.5,
    marginTop: 1,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderWidth: 1,
    backgroundColor: "rgba(0,0,0,0.34)",
    alignItems: "center",
    justifyContent: "center",
  },
  offlineBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: "rgba(245, 158, 11, 0.14)",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(245, 158, 11, 0.32)",
  },
  offlineBannerText: {
    fontFamily: FONTS.bodySemi,
    color: "#FDE68A",
    fontSize: 11.5,
    flex: 1,
  },
  archiveBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 6,
    borderBottomWidth: 1,
  },
  archiveText: {
    fontFamily: FONTS.body,
    color: "#94A3B8",
    fontSize: 11,
  },
  msgListContent: {
    paddingHorizontal: 12,
    paddingVertical: 14,
  },
  dayDivider: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginVertical: 12,
  },
  dayLine: {
    flex: 1,
    height: 1,
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  dayText: {
    fontFamily: FONTS.monoSemi,
    color: "#64748B",
    fontSize: 10,
    letterSpacing: 1.1,
  },
  msgRow: {
    marginBottom: 8,
    flexDirection: "row",
  },
  msgRowOut: {
    justifyContent: "flex-end",
  },
  msgRowIn: {
    justifyContent: "flex-start",
  },
  bubble: {
    maxWidth: "82%",
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    position: "relative",
    overflow: "hidden",
  },
  bubbleAccent: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: 2.5,
  },
  msgBody: {
    fontFamily: FONTS.body,
    color: "#E2E8F0",
    fontSize: 14,
    lineHeight: 20,
  },
  msgBodyOut: {
    color: "#FFFFFF",
  },
  msgMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 4,
    marginTop: 4,
  },
  msgTime: {
    fontFamily: FONTS.mono,
    color: "#64748B",
    fontSize: 9.5,
  },
  emptyWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 26,
    gap: 10,
  },
  emptyIconBox: {
    width: 56,
    height: 56,
    borderWidth: 1,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  emptyTitle: {
    fontFamily: FONTS.display,
    color: "#F8FAFC",
    fontSize: 15,
    textAlign: "center",
  },
  emptySub: {
    fontFamily: FONTS.body,
    color: "#94A3B8",
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: "center",
  },
  quickRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 8,
    marginTop: 10,
  },
  quickPillInner: {
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  quickPillText: {
    fontFamily: FONTS.bodySemi,
    color: "#E2E8F0",
    fontSize: 12,
  },
  composerBar: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderTopWidth: 1,
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 108,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingTop: Platform.OS === "ios" ? 10 : 8,
    paddingBottom: Platform.OS === "ios" ? 10 : 8,
    fontFamily: FONTS.body,
    color: "#FFFFFF",
    fontSize: 14,
  },
  sendBtn: {
    width: 42,
    height: 40,
    borderWidth: 1,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
});
