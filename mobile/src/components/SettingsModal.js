import React from "react";
import {
  ImageBackground,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { REGION_LIST, champSplashUrl, getRegionChampion } from "../theme/regions";
import { FONTS } from "../theme/typography";
import { ChamferCard, DiamondDot, HexSwatch, SlantedPill } from "./HextechPrimitives";

// Dedicated full-screen Settings, Riot Account Login & 12-Region Theme Gallery tab
// (always 1-tap away on the Bottom Dock — zero hidden modals!).
export const SettingsTab = React.memo(function SettingsTab({
  theme,
  settings,
  selfAccount,
  isSignedIn,
  bottomPadding,
  onUpdateSettings,
  onLogin,
  onLogout,
}) {
  const activeChamp = getRegionChampion(theme, settings.regionChamps);

  const handlePickChampion = (champKey) => {
    const nextRegionChamps = { ...(settings.regionChamps || {}), [theme.id]: champKey };
    onUpdateSettings({ regionChamps: nextRegionChamps });
  };

  return (
    <ScrollView
      contentContainerStyle={[styles.body, { paddingBottom: bottomPadding }]}
      showsVerticalScrollIndicator={false}
    >
      {/* 1. Riot Account Login / Switch / Logout right at the TOP! */}
      <View style={styles.sectionHeadRow}>
        <DiamondDot size={6} color={theme.primary} />
        <Text style={styles.sectionLabel}>TÀI KHOẢN RIOT GAMES (0 SERVER)</Text>
      </View>
      <ChamferCard
        chamfer={12}
        bevelBg={theme.bgDeep}
        fillTop={theme.surface2}
        fillBottom={theme.surface}
        borderColor={theme.border}
        topBeamColors={[theme.primary, theme.accent]}
        cornerAccentColor={theme.primary}
        contentStyle={styles.cardPad}
      >
        <View style={styles.accountRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.accountName}>{selfAccount || "Chưa đăng nhập Riot"}</Text>
            <Text style={styles.accountSub}>
              {isSignedIn
                ? "Đang kết nối trực tiếp Riot XMPP (5223/TLS) · Ẩn danh hoàn toàn"
                : "Bấm nút bên dưới để đăng nhập trực tiếp trên iPhone (tích Stay signed in)"}
            </Text>
          </View>
        </View>
        <View style={styles.btnRow}>
          <SlantedPill
            onPress={onLogin}
            fill={theme.primary}
            borderColor={theme.primary}
            style={{ flex: 1, alignSelf: "stretch" }}
            contentStyle={styles.modalBtnInner}
          >
            <Ionicons name="log-in-outline" size={15} color="#05080F" />
            <Text style={styles.primaryBtnText}>
              {isSignedIn ? "ĐỔI TÀI KHOẢN / ĐĂNG NHẬP LẠI" : "ĐĂNG NHẬP RIOT NGAY"}
            </Text>
          </SlantedPill>

          {isSignedIn ? (
            <SlantedPill
              onPress={onLogout}
              fill="rgba(244, 63, 94, 0.14)"
              borderColor="rgba(244, 63, 94, 0.48)"
              contentStyle={styles.modalBtnInner}
            >
              <Text style={styles.dangerBtnText}>ĐĂNG XUẤT</Text>
            </SlantedPill>
          ) : null}
        </View>
      </ChamferCard>

      {/* 2. 12 Runeterra Region Visual Splash Gallery */}
      <View style={[styles.sectionHeadRow, { marginTop: 20 }]}>
        <DiamondDot size={6} color={theme.accent} />
        <Text style={styles.sectionLabel}>ĐỔI THEME · 12 VÙNG ĐẤT RUNETERRA (V2)</Text>
      </View>
      <View style={styles.regionGrid}>
        {REGION_LIST.map((r) => {
          const active = r.id === settings.themeId;
          const previewChamp = getRegionChampion(r, settings.regionChamps);
          return (
            <TouchableOpacity
              key={r.id}
              onPress={() => onUpdateSettings({ themeId: r.id })}
              activeOpacity={0.8}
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
                  colors={["rgba(0,0,0,0.16)", "rgba(0,0,0,0.68)", `${r.bgDeep}F6`]}
                  locations={[0, 0.54, 1]}
                  style={styles.regionShade}
                >
                  <View style={styles.regionTopRow}>
                    <View style={styles.swatchRow}>
                      {r.swatches.map((hex, i) => (
                        <HexSwatch key={i} size={8} color={hex} />
                      ))}
                    </View>
                    {active ? (
                      <SlantedPill
                        fill={r.primary}
                        borderColor={r.primary}
                        contentStyle={{ paddingVertical: 1.5, paddingHorizontal: 7 }}
                      >
                        <Text style={styles.activeTagText}>ACTIVE</Text>
                      </SlantedPill>
                    ) : null}
                  </View>

                  <View>
                    <Text style={[styles.regionName, active && { color: r.primary }]} numberOfLines={1}>
                      {r.name.toUpperCase()}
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

      {/* 3. Champion Splash Selector for active region */}
      <View style={[styles.sectionHeadRow, { marginTop: 18 }]}>
        <DiamondDot size={6} color={theme.accent} />
        <Text style={styles.sectionLabel}>
          ẢNH NỀN TƯỚNG · {theme.name.toUpperCase()} ({activeChamp.name.toUpperCase()})
        </Text>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.champStrip}
      >
        {(theme.champions || []).map((c) => {
          const selected = c.key === activeChamp.key;
          return (
            <TouchableOpacity
              key={c.key}
              onPress={() => handlePickChampion(c.key)}
              activeOpacity={0.82}
              style={[
                styles.champChip,
                {
                  borderColor: selected ? theme.primary : theme.borderSubtle,
                  borderWidth: selected ? 1.5 : 1,
                },
              ]}
            >
              <ImageBackground
                source={{ uri: champSplashUrl(c.key) }}
                resizeMode="cover"
                style={styles.champThumb}
              >
                <LinearGradient
                  colors={["transparent", "rgba(0,0,0,0.88)"]}
                  style={styles.champShade}
                >
                  <Text style={[styles.champLabel, selected && { color: theme.primary }]} numberOfLines={1}>
                    {c.name}
                  </Text>
                </LinearGradient>
              </ImageBackground>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* 4. Vanguard Protection & Haptics */}
      <View style={[styles.sectionHeadRow, { marginTop: 20 }]}>
        <DiamondDot size={6} color="#10B981" />
        <Text style={styles.sectionLabel}>CHỐNG VANGUARD (VAN 185) & RUNG HAPTIC</Text>
      </View>
      <ChamferCard
        chamfer={12}
        fillTop={theme.surface2}
        fillBottom={theme.surface}
        borderColor={theme.borderSubtle}
        contentStyle={styles.cardPad}
      >
        <View style={styles.toggleRow}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={styles.toggleTitle}>Tự ngắt XMPP khi PC vào trận</Text>
            <Text style={styles.toggleSub}>
              Phát hiện tài khoản đang chơi LoL trên PC sẽ tự đóng kết nối iPhone để tuyệt đối tránh VAN 185.
            </Text>
          </View>
          <Switch
            value={settings.autoGuardOnPcPlay}
            onValueChange={(v) => onUpdateSettings({ autoGuardOnPcPlay: v })}
            trackColor={{ false: "#1E293B", true: theme.primary }}
            thumbColor="#F8FAFC"
          />
        </View>

        <View style={[styles.divider, { backgroundColor: "rgba(255,255,255,0.08)" }]} />

        <View style={styles.toggleRow}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={styles.toggleTitle}>Rung Haptic khi Watchlist ★ online</Text>
            <Text style={styles.toggleSub}>
              Rung nhẹ + hiện thông báo ngay khi bạn bè ghim sao vừa online hoặc vào trận.
            </Text>
          </View>
          <Switch
            value={settings.hapticsEnabled}
            onValueChange={(v) => onUpdateSettings({ hapticsEnabled: v })}
            trackColor={{ false: "#1E293B", true: theme.primary }}
            thumbColor="#F8FAFC"
          />
        </View>
      </ChamferCard>

      <Text style={styles.footnote}>
        LOL TRACKER MOBILE · RUNETERRA PRO HUD V2{"\n"}
        Standalone iOS Foreground · 0 Server · Auto-disconnect in background
      </Text>
    </ScrollView>
  );
});

const styles = StyleSheet.create({
  body: { paddingHorizontal: 12, paddingTop: 12 },
  sectionHeadRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginBottom: 9,
  },
  sectionLabel: {
    fontFamily: FONTS.display,
    color: "#94A3B8",
    fontSize: 10.5,
    letterSpacing: 1.3,
  },
  regionGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 9,
  },
  regionCard: {
    width: "48.6%",
    height: 88,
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
  swatchRow: {
    flexDirection: "row",
    gap: 5,
    paddingLeft: 2,
  },
  activeTagText: {
    fontFamily: FONTS.display,
    color: "#05080F",
    fontSize: 8.5,
    letterSpacing: 0.8,
  },
  regionName: {
    fontFamily: FONTS.display,
    color: "#FFFFFF",
    fontSize: 13,
    letterSpacing: 0.6,
  },
  regionSub: {
    fontFamily: FONTS.body,
    color: "#CBD5E1",
    fontSize: 9.5,
    marginTop: 1,
  },
  champStrip: {
    gap: 8,
    paddingVertical: 2,
  },
  champChip: {
    width: 112,
    height: 62,
    overflow: "hidden",
  },
  champThumb: {
    flex: 1,
  },
  champShade: {
    flex: 1,
    justifyContent: "flex-end",
    paddingHorizontal: 7,
    paddingBottom: 5,
  },
  champLabel: {
    fontFamily: FONTS.display,
    color: "#F8FAFC",
    fontSize: 11,
    letterSpacing: 0.4,
  },
  cardPad: {
    padding: 14,
  },
  accountRow: { flexDirection: "row", alignItems: "center" },
  accountName: {
    fontFamily: FONTS.display,
    color: "#F8FAFC",
    fontSize: 16,
    letterSpacing: 0.4,
  },
  accountSub: {
    fontFamily: FONTS.body,
    color: "#94A3B8",
    fontSize: 11.5,
    marginTop: 3,
    lineHeight: 16,
  },
  btnRow: { flexDirection: "row", gap: 10, marginTop: 13 },
  modalBtnInner: { paddingVertical: 9, paddingHorizontal: 10 },
  primaryBtnText: {
    fontFamily: FONTS.display,
    color: "#05080F",
    fontSize: 11,
    letterSpacing: 0.8,
  },
  dangerBtnText: {
    fontFamily: FONTS.display,
    color: "#FB7185",
    fontSize: 11,
    letterSpacing: 0.8,
  },
  toggleRow: { flexDirection: "row", alignItems: "center" },
  toggleTitle: {
    fontFamily: FONTS.bodyBold,
    color: "#F8FAFC",
    fontSize: 13.5,
  },
  toggleSub: {
    fontFamily: FONTS.body,
    color: "#94A3B8",
    fontSize: 11.5,
    marginTop: 3,
    lineHeight: 16,
  },
  divider: { height: 1, marginVertical: 13 },
  footnote: {
    fontFamily: FONTS.mono,
    color: "#64748B",
    fontSize: 10,
    textAlign: "center",
    marginTop: 22,
    lineHeight: 16,
  },
});
