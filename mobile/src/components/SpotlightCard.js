import React from "react";
import { Image, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { FONTS } from "../theme/typography";
import { ChamferCard, DiamondDot, HexAvatar, SlantedPill } from "./HextechPrimitives";

// Mobile evolution of Desktop V2's Cinematic Hero Spotlight Card (.dash-self-card).
// Frames the 16:9 Champion Splash top-aligned at 1.0x natural width (never chops off the
// champion's face!), shows your real Summoner Avatar + Level + Riot ID, and opens your
// own match history on tap.
export const SpotlightCard = React.memo(function SpotlightCard({
  theme,
  activeChamp,
  selfAccount,
  selfAvatarUrl,
  selfLevel,
  status,
  statusNote,
  onCycleChampion,
  onTogglePause,
  onRefresh,
  onLogin,
  onOpenSelfHistory,
}) {
  const [gameName, tagLine] = (selfAccount || "").split("#");
  const initials = (gameName || "LT").slice(0, 2).toUpperCase();

  const isConnected = status === "connected";
  const isPaused = status === "paused";
  const needsLogin = status === "needs_login";
  const isError = status === "error" || status === "expo_go";

  const statusColor = isConnected
    ? "#10B981"
    : isPaused
      ? "#F59E0B"
      : needsLogin || isError
        ? "#FB7185"
        : theme.primary;

  const statusFill = isConnected
    ? "rgba(16, 185, 129, 0.18)"
    : isPaused
      ? "rgba(245, 158, 11, 0.18)"
      : needsLogin || isError
        ? "rgba(244, 63, 94, 0.18)"
        : theme.primarySoft;

  const statusText = isConnected
    ? "ẨN DANH · AN TOÀN VAN 185"
    : isPaused
      ? "ĐÃ NGẮT XMPP · CHỐNG VAN 185"
      : needsLogin
        ? "CHƯA KẾT NỐI TÀI KHOẢN"
        : isError
          ? "MẤT KẾT NỐI XMPP"
          : "ĐANG ĐỒNG BỘ RIOT XMPP…";

  return (
    <ChamferCard
      chamfer={13}
      bevelBg={theme.bgDeep}
      fillTop={theme.surfaceSolid}
      fillBottom={theme.bgDeep}
      borderColor={isConnected ? theme.border : "rgba(255,255,255,0.14)"}
      topBeamColors={[theme.primary, theme.accent]}
      cornerAccentColor={theme.primary}
    >
      {/* Card Header Strip */}
      <View style={[styles.header, { borderBottomColor: "rgba(255,255,255,0.08)" }]}>
        <View style={styles.headerLeft}>
          <Ionicons name="flame" size={14} color={theme.accent} />
          <Text style={styles.headerTitle}>TRẠNG THÁI CỦA BẠN</Text>
        </View>

        <View style={styles.headerControls}>
          <TouchableOpacity
            onPress={onCycleChampion}
            style={[styles.ctrlBtn, { borderColor: theme.borderSubtle }]}
            activeOpacity={0.72}
            hitSlop={4}
          >
            <Ionicons name="image-outline" size={14} color={theme.accent} />
          </TouchableOpacity>

          {isConnected || isPaused ? (
            <TouchableOpacity
              onPress={onTogglePause}
              style={[
                styles.ctrlBtn,
                {
                  borderColor: isPaused ? "rgba(16,185,129,0.5)" : "rgba(245,158,11,0.45)",
                  backgroundColor: isPaused ? "rgba(16,185,129,0.12)" : "rgba(245,158,11,0.10)",
                },
              ]}
              activeOpacity={0.72}
              hitSlop={4}
            >
              <Ionicons
                name={isPaused ? "play" : "shield-checkmark-outline"}
                size={14}
                color={isPaused ? "#10B981" : "#FBBF24"}
              />
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            onPress={onRefresh}
            style={[styles.ctrlBtn, { borderColor: theme.borderSubtle }]}
            activeOpacity={0.72}
            hitSlop={4}
          >
            <Ionicons name="refresh-outline" size={14} color="#CBD5E1" />
          </TouchableOpacity>
        </View>
      </View>

      {/* Top-aligned 16:9 Champion Splash Stage (1.0x natural width — champion face always intact!) */}
      <View style={styles.stageWrap}>
        <Image
          source={{ uri: activeChamp.splash }}
          resizeMode="cover"
          style={styles.stageArt}
          fadeDuration={0}
        />

        {/* Smooth vertical bottom fade + left obsidian vignette for crisp text readability */}
        <LinearGradient
          colors={[
            `${theme.bgDeep}18`,
            `${theme.bgDeep}72`,
            `${theme.surfaceSolid}E8`,
            theme.surfaceSolid,
          ]}
          locations={[0, 0.36, 0.72, 1]}
          style={StyleSheet.absoluteFillObject}
          pointerEvents="none"
        />
        <LinearGradient
          colors={[`${theme.surfaceSolid}DC`, `${theme.surfaceSolid}55`, "transparent"]}
          locations={[0, 0.45, 0.85]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={StyleSheet.absoluteFillObject}
          pointerEvents="none"
        />

        {/* Top-right Region & Champion Art Tag */}
        <View style={styles.artCaptionRow}>
          <View style={[styles.artTag, { borderColor: theme.borderSubtle }]}>
            <Text style={styles.artTagText}>
              {theme.name.toUpperCase()} · {activeChamp.name.toUpperCase()}
            </Text>
          </View>

          {selfAccount && onOpenSelfHistory ? (
            <TouchableOpacity
              onPress={onOpenSelfHistory}
              activeOpacity={0.76}
              style={[styles.historyChip, { borderColor: theme.border, backgroundColor: "rgba(5,8,15,0.68)" }]}
            >
              <Ionicons name="time-outline" size={12} color={theme.primary} />
              <Text style={[styles.historyChipText, { color: "#F8FAFC" }]}>LỊCH SỬ</Text>
              <Ionicons name="chevron-forward" size={11} color={theme.primary} />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Bottom-docked Profile Row (Real Summoner Avatar + Riot ID + Status Pill) */}
        <View style={styles.stageContent}>
          <View style={styles.profileRow}>
            <View style={styles.selfAvatarWrap}>
              <HexAvatar
                size={54}
                uri={selfAvatarUrl}
                initials={initials}
                borderColor={statusColor}
                bgColor={theme.bgDeep}
                textColor={theme.primary}
              />
              {selfLevel ? (
                <View style={[styles.lvlBadge, { backgroundColor: theme.bgDeep, borderColor: theme.border }]}>
                  <Text style={styles.lvlText}>{selfLevel}</Text>
                </View>
              ) : null}
            </View>

            <View style={styles.identityCol}>
              <View style={styles.nameRow}>
                <Text style={styles.riotName} numberOfLines={1}>
                  {gameName || "Chưa đăng nhập"}
                </Text>
                {tagLine ? (
                  <Text style={[styles.riotTag, { color: theme.primary }]} numberOfLines={1}>
                    #{tagLine}
                  </Text>
                ) : null}
              </View>

              <View style={styles.pillWrap}>
                <SlantedPill
                  fill={statusFill}
                  borderColor={`${statusColor}90`}
                  contentStyle={styles.statusPillInner}
                >
                  <DiamondDot size={5} color={statusColor} />
                  <Text style={[styles.statusPillText, { color: statusColor }]} numberOfLines={1}>
                    {statusText}
                  </Text>
                </SlantedPill>
              </View>
            </View>
          </View>

          {/* Always show Login CTA immediately whenever user isn't signed in yet */}
          {!selfAccount && !isConnected && !isPaused ? (
            <View style={styles.ctaRow}>
              <SlantedPill
                onPress={onLogin}
                fill={theme.primary}
                borderColor={theme.primary}
                style={{ alignSelf: "stretch" }}
                contentStyle={styles.ctaBtnInner}
              >
                <Ionicons name="log-in-outline" size={15} color="#05080F" />
                <Text style={styles.ctaBtnText}>ĐĂNG NHẬP RIOT NGAY (0 SERVER)</Text>
              </SlantedPill>
              {statusNote ? (
                <Text style={styles.noteText} numberOfLines={2}>
                  {statusNote}
                </Text>
              ) : null}
            </View>
          ) : isPaused || isError ? (
            <View style={styles.noteRow}>
              <Text style={styles.noteText} numberOfLines={2}>
                {statusNote}
              </Text>
              {status !== "expo_go" ? (
                <View style={styles.miniActions}>
                  <SlantedPill
                    onPress={onRefresh}
                    fill={theme.primary}
                    borderColor={theme.primary}
                    contentStyle={styles.miniBtnInner}
                  >
                    <Text style={styles.miniBtnDarkText}>KẾT NỐI LẠI</Text>
                  </SlantedPill>
                  <SlantedPill
                    onPress={onLogin}
                    fill="rgba(255,255,255,0.06)"
                    borderColor={theme.border}
                    contentStyle={styles.miniBtnInner}
                  >
                    <Text style={styles.miniBtnLightText}>ĐĂNG NHẬP LẠI</Text>
                  </SlantedPill>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      </View>
    </ChamferCard>
  );
});

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    height: 44,
    borderBottomWidth: 1,
    backgroundColor: "rgba(0,0,0,0.22)",
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  headerTitle: {
    fontFamily: FONTS.display,
    color: "#F8FAFC",
    fontSize: 12,
    letterSpacing: 1.4,
  },
  headerControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  ctrlBtn: {
    width: 28,
    height: 26,
    borderWidth: 1,
    backgroundColor: "rgba(0,0,0,0.34)",
    alignItems: "center",
    justifyContent: "center",
  },
  stageWrap: {
    position: "relative",
    minHeight: 164,
    justifyContent: "space-between",
    overflow: "hidden",
  },
  stageArt: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 215,
  },
  artCaptionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingTop: 10,
    zIndex: 2,
  },
  artTag: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderWidth: 1,
    backgroundColor: "rgba(5, 8, 15, 0.58)",
  },
  artTagText: {
    fontFamily: FONTS.monoSemi,
    color: "#E2E8F0",
    fontSize: 9,
    letterSpacing: 1.0,
  },
  historyChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderWidth: 1,
  },
  historyChipText: {
    fontFamily: FONTS.display,
    fontSize: 9.5,
    letterSpacing: 0.9,
  },
  stageContent: {
    paddingHorizontal: 14,
    paddingTop: 34,
    paddingBottom: 14,
    gap: 11,
    zIndex: 2,
  },
  profileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
  },
  selfAvatarWrap: {
    position: "relative",
    width: 54,
    height: 54,
  },
  lvlBadge: {
    position: "absolute",
    bottom: -6,
    alignSelf: "center",
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderWidth: 1,
  },
  lvlText: {
    fontFamily: FONTS.monoBold,
    color: "#F8FAFC",
    fontSize: 8.5,
  },
  identityCol: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 5,
  },
  riotName: {
    fontFamily: FONTS.display,
    color: "#FFFFFF",
    fontSize: 19,
    letterSpacing: 0.3,
    flexShrink: 1,
    textShadowColor: "rgba(0,0,0,0.9)",
    textShadowRadius: 8,
    textShadowOffset: { width: 0, height: 1 },
  },
  riotTag: {
    fontFamily: FONTS.monoSemi,
    fontSize: 12.5,
  },
  pillWrap: {
    marginTop: 2,
  },
  statusPillInner: {
    paddingVertical: 3.5,
    paddingHorizontal: 9,
  },
  statusPillText: {
    fontFamily: FONTS.display,
    fontSize: 9.5,
    letterSpacing: 0.9,
  },
  ctaRow: {
    marginTop: 4,
    gap: 6,
  },
  ctaBtnInner: {
    paddingVertical: 9,
  },
  ctaBtnText: {
    fontFamily: FONTS.display,
    color: "#05080F",
    fontSize: 12,
    letterSpacing: 1.0,
  },
  noteRow: {
    gap: 8,
    paddingTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255,255,255,0.12)",
  },
  noteText: {
    fontFamily: FONTS.body,
    color: "#CBD5E1",
    fontSize: 11.5,
    lineHeight: 16,
  },
  miniActions: {
    flexDirection: "row",
    gap: 8,
  },
  miniBtnInner: {
    paddingVertical: 6,
  },
  miniBtnDarkText: {
    fontFamily: FONTS.display,
    color: "#05080F",
    fontSize: 10.5,
    letterSpacing: 0.9,
  },
  miniBtnLightText: {
    fontFamily: FONTS.display,
    color: "#E2E8F0",
    fontSize: 10.5,
    letterSpacing: 0.9,
  },
});
