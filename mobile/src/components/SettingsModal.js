import React from "react";
import {
  Modal,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { REGION_LIST } from "../theme/regions";

export function SettingsModal({
  visible,
  theme,
  settings,
  selfAccount,
  isSignedIn,
  onUpdateSettings,
  onLogin,
  onLogout,
  onClose,
}) {
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={[styles.root, { backgroundColor: theme.bg }]}>
        <View style={[styles.header, { borderBottomColor: theme.border }]}>
          <View style={styles.titleRow}>
            <Ionicons name="options-outline" size={18} color={theme.primary} />
            <Text style={styles.title}>Cài đặt & Bảo vệ Vanguard</Text>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={10}>
            <Ionicons name="close" size={22} color="#CBD5E1" />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.body}>
          {/* Account card */}
          <Text style={styles.sectionLabel}>TÀI KHOẢN RIOT</Text>
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.acctRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.acctName}>{selfAccount || "Chưa đăng nhập"}</Text>
                <Text style={styles.acctSub}>
                  {isSignedIn
                    ? "Chế độ ẩn danh (Stealth Offline · Không hiện online với bạn bè)"
                    : "Đăng nhập trực tiếp Riot OAuth trên iPhone — không qua server trung gian"}
                </Text>
              </View>
            </View>
            <View style={styles.acctBtns}>
              <TouchableOpacity
                onPress={() => {
                  onClose();
                  onLogin();
                }}
                style={[styles.btnPrimary, { backgroundColor: theme.primary }]}
              >
                <Ionicons name="log-in-outline" size={16} color="#060910" />
                <Text style={styles.btnPrimaryText}>
                  {isSignedIn ? "Đổi tài khoản" : "Đăng nhập Riot"}
                </Text>
              </TouchableOpacity>

              {isSignedIn ? (
                <TouchableOpacity
                  onPress={() => {
                    onClose();
                    onLogout();
                  }}
                  style={[styles.btnGhost, { borderColor: "rgba(244, 63, 94, 0.4)" }]}
                >
                  <Ionicons name="log-out-outline" size={16} color="#FB7185" />
                  <Text style={[styles.btnGhostText, { color: "#FB7185" }]}>Đăng xuất</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>

          {/* VAN 185 Guard */}
          <Text style={styles.sectionLabel}>AN TOÀN VANGUARD (VAN 185)</Text>
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.toggleRow}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={styles.toggleTitle}>Tự ngắt khi nick đang chơi trên PC</Text>
                <Text style={styles.toggleSub}>
                  Tự động đóng kết nối XMPP trên iPhone nếu phát hiện tài khoản đang mở LoL trên máy tính.
                </Text>
              </View>
              <Switch
                value={settings.autoGuardOnPcPlay}
                onValueChange={(v) => onUpdateSettings({ autoGuardOnPcPlay: v })}
                trackColor={{ false: "#1E293B", true: theme.primary }}
                thumbColor="#F8FAFC"
              />
            </View>

            <View style={[styles.divider, { backgroundColor: theme.border }]} />

            <View style={styles.toggleRow}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={styles.toggleTitle}>Rung nhẹ (Haptic) khi Watchlist online</Text>
                <Text style={styles.toggleSub}>
                  Phản hồi rung nhẹ khi bạn bè gắn sao ★ vừa online hoặc vào trận trong lúc bạn đang mở app.
                </Text>
              </View>
              <Switch
                value={settings.hapticsEnabled}
                onValueChange={(v) => onUpdateSettings({ hapticsEnabled: v })}
                trackColor={{ false: "#1E293B", true: theme.primary }}
                thumbColor="#F8FAFC"
              />
            </View>
          </View>

          {/* Theme */}
          <Text style={styles.sectionLabel}>GIAO DIỆN VÙNG ĐẤT RUNETERRA</Text>
          <View style={styles.themeGrid}>
            {REGION_LIST.map((r) => {
              const active = r.id === settings.themeId;
              return (
                <TouchableOpacity
                  key={r.id}
                  onPress={() => onUpdateSettings({ themeId: r.id })}
                  style={[
                    styles.themeChip,
                    {
                      backgroundColor: r.surface,
                      borderColor: active ? r.primary : r.border,
                      borderWidth: active ? 1.5 : 1,
                    },
                  ]}
                  activeOpacity={0.75}
                >
                  <View style={[styles.themeDot, { backgroundColor: r.primary }]} />
                  <Text style={[styles.themeName, active && { color: "#FFFFFF" }]}>{r.name}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={styles.footnote}>
            LoL Tracker Mobile · Standalone iOS Foreground Edition{"\n"}
            Không dùng server trung gian · Tự đóng socket XMPP ngay khi ẩn app.
          </Text>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: 1,
  },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { color: "#F8FAFC", fontSize: 16, fontWeight: "700" },
  closeBtn: { padding: 4 },
  body: { padding: 16, paddingBottom: 40 },
  sectionLabel: {
    color: "#64748B",
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.1,
    marginBottom: 8,
    marginTop: 14,
  },
  card: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
  },
  acctRow: { flexDirection: "row", alignItems: "center" },
  acctName: { color: "#F8FAFC", fontSize: 15, fontWeight: "700" },
  acctSub: { color: "#94A3B8", fontSize: 12, marginTop: 3, lineHeight: 17 },
  acctBtns: { flexDirection: "row", gap: 10, marginTop: 14 },
  btnPrimary: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: 8,
  },
  btnPrimaryText: { color: "#060910", fontSize: 13, fontWeight: "800" },
  btnGhost: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  btnGhostText: { fontSize: 13, fontWeight: "700" },
  toggleRow: { flexDirection: "row", alignItems: "center" },
  toggleTitle: { color: "#F1F5F9", fontSize: 14, fontWeight: "600" },
  toggleSub: { color: "#94A3B8", fontSize: 12, marginTop: 3, lineHeight: 16 },
  divider: { height: 1, marginVertical: 12 },
  themeGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  themeChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 9,
    width: "48.5%",
  },
  themeDot: { width: 10, height: 10, borderRadius: 5 },
  themeName: { color: "#CBD5E1", fontSize: 13, fontWeight: "700" },
  footnote: {
    color: "#64748B",
    fontSize: 11.5,
    textAlign: "center",
    marginTop: 28,
    lineHeight: 18,
  },
});
