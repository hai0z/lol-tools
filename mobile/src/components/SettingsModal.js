import React from "react";
import {
  ImageBackground,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { REGION_LIST, champSplashUrl, getRegionChampion } from "../theme/regions";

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
  const activeChamp = getRegionChampion(theme, settings.regionChamps);

  const handlePickChampion = (champKey) => {
    const nextRegionChamps = { ...(settings.regionChamps || {}), [theme.id]: champKey };
    onUpdateSettings({ regionChamps: nextRegionChamps });
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaProvider>
        <SafeAreaView style={[styles.root, { backgroundColor: theme.bg }]} edges={["top", "bottom"]}>
        <View style={[styles.header, { borderBottomColor: theme.border, backgroundColor: theme.surfaceSolid }]}>
          <View style={styles.titleRow}>
            <View style={[styles.headerEmblem, { borderColor: theme.primary, backgroundColor: theme.primarySoft }]}>
              <Ionicons name="color-palette-outline" size={14} color={theme.primary} />
            </View>
            <Text style={styles.title}>GIAO DIỆN & BẢO VỆ VANGUARD</Text>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={10}>
            <Ionicons name="close" size={22} color="#CBD5E1" />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          {/* 12 Runeterra Region Splash Gallery */}
          <Text style={styles.sectionLabel}>12 VÙNG ĐẤT RUNETERRA (ĐỒNG BỘ DESKTOP V2)</Text>
          <View style={styles.regionGrid}>
            {REGION_LIST.map((r) => {
              const active = r.id === settings.themeId;
              const previewChamp = getRegionChampion(r, settings.regionChamps);
              return (
                <TouchableOpacity
                  key={r.id}
                  onPress={() => onUpdateSettings({ themeId: r.id })}
                  activeOpacity={0.82}
                  style={[
                    styles.regionCard,
                    {
                      borderColor: active ? r.primary : r.borderSubtle,
                      borderWidth: active ? 1.5 : 1,
                    },
                  ]}
                >
                  <ImageBackground
                    source={{ uri: previewChamp.splash }}
                    resizeMode="cover"
                    style={styles.regionBg}
                  >
                    <LinearGradient
                      colors={["rgba(0,0,0,0.18)", "rgba(0,0,0,0.68)", `${r.bgDeep}F5`]}
                      locations={[0, 0.55, 1]}
                      style={styles.regionShade}
                    >
                      <View style={styles.regionTopRow}>
                        <View style={styles.swatchRow}>
                          {r.swatches.map((hex, i) => (
                            <View key={i} style={[styles.swatchDot, { backgroundColor: hex }]} />
                          ))}
                        </View>
                        {active ? (
                          <View style={[styles.activeTag, { backgroundColor: r.primary }]}>
                            <Text style={styles.activeTagText}>ĐANG DÙNG</Text>
                          </View>
                        ) : null}
                      </View>

                      <View>
                        <Text style={[styles.regionName, active && { color: r.primary }]} numberOfLines={1}>
                          {r.name}
                        </Text>
                        <Text style={styles.regionSub} numberOfLines={1}>
                          {r.subtitle}
                        </Text>
                      </View>
                    </LinearGradient>
                  </ImageBackground>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Champion Splash Picker for active region */}
          <Text style={styles.sectionLabel}>ẢNH NỀN TƯỚNG ({theme.name.toUpperCase()})</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.champStrip}
          >
            {theme.champions.map((c) => {
              const isSelected = c.key === activeChamp.key;
              return (
                <TouchableOpacity
                  key={c.key}
                  onPress={() => handlePickChampion(c.key)}
                  activeOpacity={0.8}
                  style={[
                    styles.champChip,
                    {
                      borderColor: isSelected ? theme.primary : theme.borderSubtle,
                      borderWidth: isSelected ? 1.5 : 1,
                    },
                  ]}
                >
                  <ImageBackground
                    source={{ uri: champSplashUrl(c.key) }}
                    resizeMode="cover"
                    style={styles.champChipBg}
                  >
                    <LinearGradient
                      colors={["transparent", "rgba(0,0,0,0.85)"]}
                      style={styles.champChipShade}
                    >
                      <Text
                        style={[styles.champChipName, isSelected && { color: theme.primary }]}
                        numberOfLines={1}
                      >
                        {c.name}
                      </Text>
                    </LinearGradient>
                  </ImageBackground>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* Account Card */}
          <Text style={styles.sectionLabel}>TÀI KHOẢN RIOT GAMES</Text>
          <View style={[styles.card, { backgroundColor: theme.surfaceSolid, borderColor: theme.border }]}>
            <Text style={styles.acctName}>{selfAccount || "Chưa đăng nhập"}</Text>
            <Text style={styles.acctSub}>
              {isSignedIn
                ? "Kết nối trực tiếp từ iPhone (Không server) · Ẩn danh hoàn toàn"
                : "Đăng nhập Riot OAuth trực tiếp trên iPhone — không qua server trung gian"}
            </Text>
            <View style={styles.acctBtns}>
              <TouchableOpacity
                onPress={() => {
                  onClose();
                  onLogin();
                }}
                style={[styles.btnPrimary, { backgroundColor: theme.primary }]}
              >
                <Ionicons name="log-in-outline" size={16} color="#05080F" />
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
                  style={styles.btnDanger}
                >
                  <Ionicons name="log-out-outline" size={16} color="#FB7185" />
                  <Text style={styles.btnDangerText}>Đăng xuất</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>

          {/* VAN 185 & Haptics */}
          <Text style={styles.sectionLabel}>BẢO VỆ VANGUARD (VAN 185)</Text>
          <View style={[styles.card, { backgroundColor: theme.surfaceSolid, borderColor: theme.border }]}>
            <View style={styles.toggleRow}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={styles.toggleTitle}>Tự ngắt khi nick đang chơi trên PC</Text>
                <Text style={styles.toggleSub}>
                  Tự đóng XMPP trên iPhone ngay khi phát hiện bạn đang mở LoL trên PC để tránh VAN 185.
                </Text>
              </View>
              <Switch
                value={settings.autoGuardOnPcPlay}
                onValueChange={(v) => onUpdateSettings({ autoGuardOnPcPlay: v })}
                trackColor={{ false: "#1E293B", true: theme.primary }}
                thumbColor="#F8FAFC"
              />
            </View>

            <View style={[styles.divider, { backgroundColor: theme.borderSubtle }]} />

            <View style={styles.toggleRow}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={styles.toggleTitle}>Rung Haptic khi Watchlist ★ online</Text>
                <Text style={styles.toggleSub}>
                  Rung nhẹ + hiện banner thông báo ngay khi bạn bè ghim sao vào game hoặc vừa online.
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

          <Text style={styles.footnote}>
            LOL TRACKER MOBILE · V2 HEXTECH OBSIDIAN EDITION{"\n"}
            Standalone iOS Foreground · 0 Server · Tự đóng socket khi ẩn app
          </Text>
        </ScrollView>
        </SafeAreaView>
      </SafeAreaProvider>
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
  titleRow: { flexDirection: "row", alignItems: "center", gap: 9 },
  headerEmblem: {
    width: 26,
    height: 26,
    borderRadius: 2,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { color: "#F8FAFC", fontSize: 12.5, fontWeight: "900", letterSpacing: 1.4 },
  closeBtn: { padding: 4 },
  body: { padding: 14, paddingBottom: 42 },
  sectionLabel: {
    color: "#94A3B8",
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1.5,
    marginBottom: 9,
    marginTop: 16,
  },
  regionGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 9,
  },
  regionCard: {
    width: "48.8%",
    height: 92,
    borderRadius: 2,
    overflow: "hidden",
  },
  regionBg: {
    flex: 1,
  },
  regionShade: {
    flex: 1,
    padding: 9,
    justifyContent: "space-between",
  },
  regionTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  swatchRow: { flexDirection: "row", gap: 4 },
  swatchDot: {
    width: 8,
    height: 8,
    borderRadius: 1,
    borderWidth: 0.5,
    borderColor: "rgba(255,255,255,0.35)",
  },
  activeTag: {
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 2,
  },
  activeTagText: {
    color: "#05080F",
    fontSize: 8,
    fontWeight: "900",
    letterSpacing: 0.6,
  },
  regionName: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "900",
    letterSpacing: 0.3,
  },
  regionSub: {
    color: "#CBD5E1",
    fontSize: 10,
    marginTop: 1,
  },
  champStrip: {
    gap: 8,
    paddingRight: 8,
  },
  champChip: {
    width: 104,
    height: 62,
    borderRadius: 2,
    overflow: "hidden",
  },
  champChipBg: {
    flex: 1,
  },
  champChipShade: {
    flex: 1,
    justifyContent: "flex-end",
    padding: 6,
  },
  champChipName: {
    color: "#F8FAFC",
    fontSize: 11,
    fontWeight: "800",
  },
  card: {
    borderWidth: 1,
    borderRadius: 2,
    padding: 14,
  },
  acctName: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
  acctSub: { color: "#94A3B8", fontSize: 12, marginTop: 3, lineHeight: 17 },
  acctBtns: { flexDirection: "row", gap: 10, marginTop: 14 },
  btnPrimary: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: 2,
  },
  btnPrimaryText: { color: "#05080F", fontSize: 12.5, fontWeight: "900", letterSpacing: 0.5 },
  btnDanger: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 2,
    borderWidth: 1,
    borderColor: "rgba(244, 63, 94, 0.45)",
    backgroundColor: "rgba(244, 63, 94, 0.10)",
  },
  btnDangerText: { color: "#FB7185", fontSize: 12.5, fontWeight: "800" },
  toggleRow: { flexDirection: "row", alignItems: "center" },
  toggleTitle: { color: "#F1F5F9", fontSize: 13.5, fontWeight: "700" },
  toggleSub: { color: "#94A3B8", fontSize: 11.5, marginTop: 3, lineHeight: 16 },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 12 },
  footnote: {
    color: "#64748B",
    fontSize: 10.5,
    textAlign: "center",
    marginTop: 26,
    lineHeight: 17,
    letterSpacing: 0.4,
  },
});
