import React from "react";
import { ImageBackground, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { FONTS } from "../theme/typography";
import { ChamferCard, DiamondDot, HexAvatar, SlantedPill } from "./HextechPrimitives";

// Mobile evolution of Desktop V2's iconic Cinematic Hero Spotlight Card (.dash-self-card).
// Features the active Region Champion Splash sweeping from the right behind an obsidian scrim,
// Hexagon Summoner portrait, Riot ID, stealth/Vanguard status pill, and quick HUD icon controls.
export const SpotlightCard = React.memo(function SpotlightCard({
  theme,
  activeChamp,
  selfAccount,
  status,
  statusNote,
  onCycleChampion,
  onTogglePause,
  onRefresh,
  onLogin,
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
    ? "rgba(16, 185, 129, 0.16)"
    : isPaused
      ? "rgba(245, 158, 11, 0.16)"
      : needsLogin || isError
        ? "rgba(244, 63, 94, 0.16)"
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
      {/* Card Header Strip matching Desktop V2 .dash-self-card .bento-header */}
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

      {/* Cinematic Champion Splash Stage sweeping smoothly from the right */}
      <ImageBackground
        source={{ uri: activeChamp.splash }}
        resizeMode="cover"
        style={styles.stage}
        imageStyle={styles.stageImg}
      >
        <LinearGradient
          colors={[
            `${theme.surfaceSolid}FA`,
            `${theme.surfaceSolid}EB`,
            `${theme.surfaceSolid}96`,
            `${theme.surfaceSolid}30`,
          ]}
          locations={[0, 0.34, 0.66, 1]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={styles.stageScrim}
        >
          <View style={styles.profileRow}>
            <HexAvatar
              size={52}
              initials={initials}
              borderColor={statusColor}
              bgColor={theme.bgDeep}
              textColor={theme.primary}
              strokeWidth={1.8}
            />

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

              <Text style={styles.regionMeta} numberOfLines={1}>
                {theme.name.toUpperCase()} · {activeChamp.name.toUpperCase()}
              </Text>

              <View style={styles.pillWrap}>
                <SlantedPill
                  skew={5}
                  fill={statusFill}
                  borderColor={`${statusColor}88`}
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
        </LinearGradient>
      </ImageBackground>
    </ChamferCard>
  );
});

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    height: 46,
    borderBottomWidth: 1,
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
  stage: {
    width: "100%",
  },
  stageImg: {
    opacity: 0.72,
  },
  stageScrim: {
    paddingHorizontal: 15,
    paddingVertical: 14,
    gap: 12,
  },
  profileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
  },
  identityCol: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 5,
  },
  riotName: {
    fontFamily: FONTS.display,
    color: "#FFFFFF",
    fontSize: 18,
    letterSpacing: 0.3,
    flexShrink: 1,
  },
  riotTag: {
    fontFamily: FONTS.monoSemi,
    fontSize: 12,
  },
  regionMeta: {
    fontFamily: FONTS.mono,
    color: "#94A3B8",
    fontSize: 10,
    letterSpacing: 1.1,
  },
  pillWrap: {
    marginTop: 5,
  },
  statusPillInner: {
    paddingVertical: 3.5,
  },
  statusPillText: {
    fontFamily: FONTS.display,
    fontSize: 9.5,
    letterSpacing: 0.9,
  },
  ctaRow: {
    marginTop: 2,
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
    paddingTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255,255,255,0.1)",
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
