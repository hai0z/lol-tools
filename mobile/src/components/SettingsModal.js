import React, { useState } from "react";
import {
  ImageBackground,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { RIOT_PLATFORMS } from "../riot/livegame";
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
  watchlistCount = 0,
  bottomPadding,
  onUpdateSettings,
  onSyncWatchlist,
  onTestWorkerPush,
  onLogin,
  onLogout,
}) {
  const activeChamp = getRegionChampion(theme, settings.regionChamps);
  const [apiKeyDraft, setApiKeyDraft] = useState(settings.riotApiKey || "");
  const [apiSaved, setApiSaved] = useState(false);
  const [workerUrlDraft, setWorkerUrlDraft] = useState(settings.notifyWorkerUrl || "");
  const [workerSecretDraft, setWorkerSecretDraft] = useState(settings.notifyWorkerSecret || "");
  const [workerNote, setWorkerNote] = useState("");
  const [workerBusy, setWorkerBusy] = useState(false);

  const handleSaveApiKey = () => {
    onUpdateSettings({ riotApiKey: apiKeyDraft.trim() });
    setApiSaved(true);
    setTimeout(() => setApiSaved(false), 2000);
  };

  const handleSaveAndSyncWorker = async () => {
    const cleanUrl = workerUrlDraft.trim().replace(/\/+$/, "");
    const cleanSecret = workerSecretDraft.trim();
    onUpdateSettings({ notifyWorkerUrl: cleanUrl, notifyWorkerSecret: cleanSecret });
    if (!cleanUrl) {
      setWorkerNote("Đã tắt đồng bộ Cloudflare Worker.");
      return;
    }
    setWorkerBusy(true);
    setWorkerNote("Đang đồng bộ danh sách ★ lên Cloudflare…");
    try {
      const res = await onSyncWatchlist?.({ url: cleanUrl, secret: cleanSecret });
      if (res?.ok) {
        setWorkerNote(`Đã đồng bộ ${res.count} bạn ★ lên Cloudflare Worker!`);
      } else {
        setWorkerNote(`Lỗi đồng bộ: ${res?.error || "Kiểm tra lại URL / Secret"}`);
      }
    } finally {
      setWorkerBusy(false);
    }
  };

  const handleTestPush = async () => {
    const cleanUrl = workerUrlDraft.trim().replace(/\/+$/, "");
    const cleanSecret = workerSecretDraft.trim();
    if (!cleanUrl) {
      setWorkerNote("Nhập Worker URL trước khi test.");
      return;
    }
    onUpdateSettings({ notifyWorkerUrl: cleanUrl, notifyWorkerSecret: cleanSecret });
    setWorkerBusy(true);
    setWorkerNote("Đang gửi thông báo test qua Cloudflare…");
    try {
      const res = await onTestWorkerPush?.({ url: cleanUrl, secret: cleanSecret });
      setWorkerNote(
        res?.ok
          ? "Đã bắn thông báo test về iPhone (Bark)!"
          : `Test thất bại: ${res?.error || "Kiểm tra lại URL / Secret"}`,
      );
    } finally {
      setWorkerBusy(false);
    }
  };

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

      {/* 5. Optional Riot API Key for Live 5v5 Opponent Scouting */}
      <View style={[styles.sectionHeadRow, { marginTop: 20 }]}>
        <DiamondDot size={6} color="#F43F5E" />
        <Text style={styles.sectionLabel}>SOI TRẬN LIVE 5V5 (RIOT API KEY — TÙY CHỌN)</Text>
      </View>
      <ChamferCard
        fillTop={theme.surface2}
        fillBottom={theme.surface}
        borderColor={theme.borderSubtle}
        contentStyle={styles.cardPad}
      >
        <Text style={styles.toggleSub}>
          Xem đồng hồ, tướng, Duo & phong độ bạn bè không cần key. Dán Riot API Key (developer.riotgames.com) để soi thêm đủ 10 người (5v5 đối thủ, phép bổ trợ, lượt cấm).
        </Text>

        <View style={styles.platRow}>
          {RIOT_PLATFORMS.map((p) => {
            const active = (settings.riotPlatform || "vn2") === p.id;
            return (
              <TouchableOpacity
                key={p.id}
                onPress={() => onUpdateSettings({ riotPlatform: p.id })}
                style={[
                  styles.platChip,
                  {
                    borderColor: active ? theme.primary : "rgba(255,255,255,0.12)",
                    backgroundColor: active ? theme.primarySoft : "rgba(0,0,0,0.3)",
                  },
                ]}
              >
                <Text style={[styles.platChipText, active && { color: theme.primary }]}>
                  {p.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.apiInputRow}>
          <TextInput
            value={apiKeyDraft}
            onChangeText={setApiKeyDraft}
            placeholder="RGAPI-xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
            placeholderTextColor="#64748B"
            style={[
              styles.apiInput,
              { backgroundColor: theme.bgDeep, borderColor: theme.borderSubtle },
            ]}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry={false}
          />
          <TouchableOpacity
            onPress={handleSaveApiKey}
            style={[styles.apiSaveBtn, { backgroundColor: theme.primary }]}
            activeOpacity={0.78}
          >
            <Text style={styles.apiSaveText}>{apiSaved ? "ĐÃ LƯU" : "LƯU"}</Text>
          </TouchableOpacity>
        </View>
      </ChamferCard>

      {/* 6. Cloudflare Worker 24/7 Push Watchlist Auto-Sync */}
      <View style={[styles.sectionHeadRow, { marginTop: 20 }]}>
        <DiamondDot size={6} color="#FACC15" />
        <Text style={styles.sectionLabel}>
          ĐỒNG BỘ PUSH 24/7 (CLOUDFLARE · {watchlistCount} BẠN ★)
        </Text>
      </View>
      <ChamferCard
        fillTop={theme.surface2}
        fillBottom={theme.surface}
        borderColor={theme.borderSubtle}
        contentStyle={styles.cardPad}
      >
        <Text style={styles.toggleSub}>
          Mỗi lần bạn bấm sao ★ thêm/bỏ bạn bè trên app sẽ tự cập nhật danh sách theo dõi lên Cloudflare Worker.
        </Text>

        <TextInput
          value={workerUrlDraft}
          onChangeText={setWorkerUrlDraft}
          placeholder="https://lol-tools.hainguyen56211.workers.dev"
          placeholderTextColor="#64748B"
          style={[
            styles.apiInput,
            { backgroundColor: theme.bgDeep, borderColor: theme.borderSubtle, marginTop: 8 },
          ]}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
        />

        <TextInput
          value={workerSecretDraft}
          onChangeText={setWorkerSecretDraft}
          placeholder="CRON_SECRET (vd: 2026_lol)"
          placeholderTextColor="#64748B"
          style={[
            styles.apiInput,
            { backgroundColor: theme.bgDeep, borderColor: theme.borderSubtle, marginTop: 8 },
          ]}
          autoCapitalize="none"
          autoCorrect={false}
        />

        <View style={styles.btnRow}>
          <SlantedPill
            onPress={workerBusy ? undefined : handleSaveAndSyncWorker}
            fill={theme.primary}
            borderColor={theme.primary}
            style={{ flex: 1, alignSelf: "stretch" }}
            contentStyle={styles.modalBtnInner}
          >
            <Ionicons name="cloud-upload-outline" size={14} color="#05080F" />
            <Text style={styles.primaryBtnText}>
              {workerBusy ? "ĐANG ĐỒNG BỘ…" : "LƯU & ĐỒNG BỘ ★"}
            </Text>
          </SlantedPill>

          <SlantedPill
            onPress={workerBusy ? undefined : handleTestPush}
            fill="rgba(255,255,255,0.06)"
            borderColor={theme.border}
            contentStyle={styles.modalBtnInner}
          >
            <Text style={[styles.primaryBtnText, { color: "#F8FAFC" }]}>TEST PUSH</Text>
          </SlantedPill>
        </View>

        {workerNote ? (
          <Text style={[styles.toggleSub, { color: theme.accent, marginTop: 8 }]}>
            {workerNote}
          </Text>
        ) : null}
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
  platRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 8,
  },
  platChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderWidth: 1,
    borderRadius: 4,
  },
  platChipText: {
    fontFamily: FONTS.monoSemi,
    color: "#94A3B8",
    fontSize: 10.5,
  },
  apiInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 10,
  },
  apiInput: {
    flex: 1,
    height: 38,
    borderWidth: 1,
    borderRadius: 5,
    paddingHorizontal: 10,
    fontFamily: FONTS.mono,
    color: "#F8FAFC",
    fontSize: 11.5,
  },
  apiSaveBtn: {
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  apiSaveText: {
    fontFamily: FONTS.display,
    color: "#05080F",
    fontSize: 11,
    letterSpacing: 0.8,
  },
  footnote: {
    fontFamily: FONTS.mono,
    color: "#64748B",
    fontSize: 10,
    textAlign: "center",
    marginTop: 22,
    lineHeight: 16,
  },
});
