import React, { useEffect, useState } from "react";
import { Image, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { FONTS } from "../theme/typography";
import {
  ChamferCard,
  ChamferPortrait,
  DiamondDot,
  HexAvatar,
  SlantedPill,
} from "./HextechPrimitives";

// Mobile Desktop-V2 Esports Broadcast HUD Spotlight Card:
// - Top-aligned 16:9 Champion Splash Art on the right (champion face intact)
// - Left HUD: Real Summoner Avatar + Level + Riot ID + Status + Big Winrate box (73% | 8W - 3L)
// - Middle 3-column Telemetry Dock: KDA TRUNG BÌNH | SÁT THƯƠNG TB | TƯỚNG TỦ
// - Bottom Streak Strip: CHUỖI TRẬN with slanted Hextech W/L tiles
export const SpotlightCard = React.memo(function SpotlightCard({
  theme,
  activeChamp,
  selfAccount,
  selfAvatarUrl,
  selfLevel,
  selfStats,
  status,
  statusNote,
  onCycleChampion,
  onTogglePause,
  onRefresh,
  onLogin,
  onOpenSelfHistory,
}) {
  const [range, setRange] = useState("auto"); // "auto" | "today" | "recent"
  const [gameName, tagLine] = (selfAccount || "").split("#");
  const initials = (gameName || "LT").slice(0, 2).toUpperCase();

  useEffect(() => {
    if (!selfAccount) setRange("auto");
  }, [selfAccount]);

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

  const effectiveRange =
    range === "auto"
      ? selfStats?.today?.games > 0
        ? "today"
        : "recent"
      : range;
  const bucket = selfStats?.ready
    ? effectiveRange === "today"
      ? selfStats.today
      : selfStats.recent
    : null;
  const hasGames = Boolean(bucket && bucket.games > 0);
  const wrColor = !hasGames
    ? "#64748B"
    : bucket.winRate >= 55
      ? "#34D399"
      : bucket.winRate >= 45
        ? theme.primary
        : "#FB7185";
  const rangeWord = effectiveRange === "today" ? "hôm nay" : "gần đây";

  const toggleRange = () => {
    setRange(effectiveRange === "today" ? "recent" : "today");
  };

  return (
    <ChamferCard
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
          {bucket?.streak ? (
            <View
              style={[
                styles.streakChip,
                {
                  backgroundColor:
                    bucket.streak.type === "win"
                      ? "rgba(16,185,129,0.20)"
                      : "rgba(244,63,94,0.20)",
                  borderColor:
                    bucket.streak.type === "win"
                      ? "rgba(16,185,129,0.5)"
                      : "rgba(244,63,94,0.5)",
                },
              ]}
            >
              <Text
                style={[
                  styles.streakChipText,
                  { color: bucket.streak.type === "win" ? "#34D399" : "#FB7185" },
                ]}
              >
                {bucket.streak.type === "win"
                  ? `${bucket.streak.count}W`
                  : `${bucket.streak.count}L`}
              </Text>
            </View>
          ) : null}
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

      {/* Top-aligned 16:9 Champion Splash Stage */}
      <View style={styles.stageWrap}>
        <Image
          source={{ uri: activeChamp.splash }}
          resizeMode="cover"
          style={styles.stageArt}
          fadeDuration={0}
        />

        {/* Bottom fade + strong left vignette so Desktop-style left HUD reads super cleanly */}
        <LinearGradient
          colors={[
            `${theme.bgDeep}14`,
            `${theme.bgDeep}66`,
            `${theme.surfaceSolid}E6`,
            theme.surfaceSolid,
          ]}
          locations={[0, 0.42, 0.78, 1]}
          style={StyleSheet.absoluteFillObject}
          pointerEvents="none"
        />
        <LinearGradient
          colors={[`${theme.bgDeep}EC`, `${theme.bgDeep}B8`, `${theme.bgDeep}26`, "transparent"]}
          locations={[0, 0.42, 0.72, 1]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={StyleSheet.absoluteFillObject}
          pointerEvents="none"
        />

        {/* Top Art Tag & History CTA */}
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
              style={[
                styles.historyChip,
                { borderColor: theme.border, backgroundColor: "rgba(5,8,15,0.72)" },
              ]}
            >
              <Ionicons name="time-outline" size={12} color={theme.primary} />
              <Text style={styles.historyChipText}>LỊCH SỬ</Text>
              <Ionicons name="chevron-forward" size={11} color={theme.primary} />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Left Broadcast HUD: Avatar + Identity + Big Winrate Pill */}
        <View style={styles.stageContent}>
          <View style={styles.profileRow}>
            <View style={styles.selfAvatarWrap}>
              <HexAvatar
                size={50}
                uri={selfAvatarUrl}
                initials={initials}
                borderColor={statusColor}
                bgColor={theme.bgDeep}
                textColor={theme.primary}
              />
              {selfLevel ? (
                <View
                  style={[
                    styles.lvlBadge,
                    { backgroundColor: theme.bgDeep, borderColor: theme.border },
                  ]}
                >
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

          {/* Desktop Screenshot 3 Winrate Broadcast Box (tappable to toggle Today / Recent 10) */}
          {selfAccount && hasGames ? (
            <TouchableOpacity
              onPress={toggleRange}
              activeOpacity={0.78}
              style={[styles.wrBox, { borderColor: "rgba(255,255,255,0.12)" }]}
            >
              <Text style={[styles.wrBigNum, { color: wrColor }]}>{bucket.winRate}%</Text>
              <View style={styles.wrMetaCol}>
                <View style={styles.wrWlRow}>
                  <Text style={styles.wrWinText}>{bucket.wins}W</Text>
                  <Text style={styles.wrDash}>–</Text>
                  <Text style={styles.wrLossText}>{bucket.losses}L</Text>
                </View>
                <Text style={styles.wrGamesSub}>
                  {bucket.games} trận {rangeWord} ⇄
                </Text>
              </View>
            </TouchableOpacity>
          ) : null}

          {/* Login / Error CTAs when not signed in or paused */}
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

      {/* Desktop Screenshot 3 Bottom Telemetry Dock: 3-Column Metrics + CHUỖI TRẬN */}
      {selfAccount && hasGames ? (
        <View style={[styles.dockWrap, { borderTopColor: "rgba(255,255,255,0.08)" }]}>
          <View style={styles.metricsRow}>
            {/* Col 1: KDA TRUNG BÌNH */}
            <View style={[styles.metricCell, styles.metricCellBorder]}>
              <Text style={styles.metricLabel}>KDA TRUNG BÌNH</Text>
              <Text style={styles.metricBig}>{bucket.kdaRatio.toFixed(2)}</Text>
              <Text style={styles.metricSub} numberOfLines={1}>
                {bucket.avgKills.toFixed(1)}/{bucket.avgDeaths.toFixed(1)}/{bucket.avgAssists.toFixed(1)}
              </Text>
            </View>

            {/* Col 2: SÁT THƯƠNG TB */}
            <View style={[styles.metricCell, styles.metricCellBorder]}>
              <Text style={styles.metricLabel}>SÁT THƯƠNG TB</Text>
              <View style={styles.dmgRow}>
                <Text style={[styles.metricBig, { color: "#FBBF24" }]}>
                  {bucket.avgDamageText}
                </Text>
                <Text style={styles.metricUnit}>/ trận</Text>
              </View>
            </View>

            {/* Col 3: TƯỚNG TỦ */}
            <View style={[styles.metricCell, { flex: 1.15 }]}>
              <Text style={styles.metricLabel}>TƯỚNG TỦ</Text>
              {bucket.topChamp ? (
                <View style={styles.topChampRow}>
                  <ChamferPortrait
                    size={28}
                    uri={bucket.topChamp.icon}
                    borderColor={theme.primary}
                    bgColor={theme.bgDeep}
                  />
                  <View style={styles.topChampTextCol}>
                    <Text style={styles.topChampName} numberOfLines={1}>
                      {bucket.topChamp.name}
                    </Text>
                    <Text style={styles.metricSub} numberOfLines={1}>
                      {bucket.topChamp.games} trận · {bucket.topChamp.wins}W
                    </Text>
                  </View>
                </View>
              ) : (
                <Text style={styles.metricSub}>—</Text>
              )}
            </View>
          </View>

          {/* Bottom Streak Row (CHUỖI TRẬN) */}
          <View style={styles.streakRow}>
            <Text style={styles.streakLabel}>CHUỖI TRẬN</Text>
            <View style={styles.streakTrack}>
              {bucket.history.map((m) => {
                const bg = m.isRemake
                  ? "rgba(100,116,139,0.26)"
                  : m.win
                    ? "rgba(16,185,129,0.22)"
                    : "rgba(244,63,94,0.22)";
                const border = m.isRemake
                  ? "rgba(148,163,184,0.45)"
                  : m.win
                    ? "rgba(16,185,129,0.52)"
                    : "rgba(244,63,94,0.52)";
                const color = m.isRemake ? "#94A3B8" : m.win ? "#34D399" : "#FB7185";
                return (
                  <View
                    key={m.matchId}
                    style={[
                      styles.wlTile,
                      { backgroundColor: bg, borderColor: border },
                    ]}
                  >
                    <Text style={[styles.wlTileText, { color }]}>
                      {m.isRemake ? "R" : m.win ? "W" : "L"}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>
        </View>
      ) : selfAccount && selfStats?.ready && !hasGames ? (
        <TouchableOpacity
          onPress={toggleRange}
          activeOpacity={0.78}
          style={[styles.emptyDock, { borderTopColor: "rgba(255,255,255,0.08)" }]}
        >
          <Text style={styles.emptyDockText}>
            Hôm nay chưa có trận nào · Bấm để xem 10 trận gần đây ({selfStats.recent.wins}W–{selfStats.recent.losses}L)
          </Text>
        </TouchableOpacity>
      ) : null}
    </ChamferCard>
  );
});

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    height: 42,
    borderBottomWidth: 1,
    backgroundColor: "rgba(0,0,0,0.24)",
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
  streakChip: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderWidth: 1,
    borderRadius: 3,
  },
  streakChipText: {
    fontFamily: FONTS.monoBold,
    fontSize: 9.5,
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
    borderRadius: 4,
    backgroundColor: "rgba(0,0,0,0.34)",
    alignItems: "center",
    justifyContent: "center",
  },
  stageWrap: {
    position: "relative",
    minHeight: 176,
    justifyContent: "space-between",
    overflow: "hidden",
  },
  stageArt: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 224,
  },
  artCaptionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingTop: 10,
    gap: 8,
  },
  artTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderWidth: 1,
    borderRadius: 3,
    backgroundColor: "rgba(5, 8, 15, 0.64)",
  },
  artTagText: {
    fontFamily: FONTS.monoSemi,
    color: "rgba(241, 245, 249, 0.85)",
    fontSize: 9,
    letterSpacing: 1.1,
  },
  historyChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderWidth: 1,
    borderRadius: 3,
  },
  historyChipText: {
    fontFamily: FONTS.display,
    color: "#F8FAFC",
    fontSize: 10,
    letterSpacing: 0.9,
  },
  stageContent: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
    gap: 10,
  },
  profileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  selfAvatarWrap: {
    position: "relative",
    width: 50,
    height: 50,
  },
  lvlBadge: {
    position: "absolute",
    bottom: -5,
    alignSelf: "center",
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderWidth: 1,
    borderRadius: 3,
  },
  lvlText: {
    fontFamily: FONTS.monoBold,
    color: "#F8FAFC",
    fontSize: 8.5,
  },
  identityCol: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
  },
  riotName: {
    fontFamily: FONTS.display,
    color: "#FFFFFF",
    fontSize: 19,
    letterSpacing: 0.3,
    flexShrink: 1,
  },
  riotTag: {
    fontFamily: FONTS.monoSemi,
    fontSize: 12.5,
    letterSpacing: 0.5,
  },
  pillWrap: {
    alignSelf: "flex-start",
  },
  statusPillInner: {
    paddingVertical: 3,
    paddingHorizontal: 9,
  },
  statusPillText: {
    fontFamily: FONTS.display,
    fontSize: 9.5,
    letterSpacing: 0.9,
  },
  wrBox: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: "rgba(5, 8, 16, 0.72)",
    borderWidth: 1,
    borderRadius: 4,
  },
  wrBigNum: {
    fontFamily: FONTS.display,
    fontSize: 27,
    lineHeight: 30,
    letterSpacing: 0.3,
  },
  wrMetaCol: {
    gap: 1,
  },
  wrWlRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  wrWinText: {
    fontFamily: FONTS.display,
    color: "#34D399",
    fontSize: 12.5,
  },
  wrDash: {
    fontFamily: FONTS.mono,
    color: "rgba(255,255,255,0.35)",
    fontSize: 12,
  },
  wrLossText: {
    fontFamily: FONTS.display,
    color: "#FB7185",
    fontSize: 12.5,
  },
  wrGamesSub: {
    fontFamily: FONTS.body,
    color: "#94A3B8",
    fontSize: 11,
  },
  dockWrap: {
    borderTopWidth: 1,
    backgroundColor: "rgba(4, 7, 14, 0.62)",
  },
  metricsRow: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  metricCell: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 10,
    gap: 3,
    minWidth: 0,
  },
  metricCellBorder: {
    borderRightWidth: 1,
    borderRightColor: "rgba(255,255,255,0.07)",
  },
  metricLabel: {
    fontFamily: FONTS.display,
    color: "rgba(203, 213, 225, 0.62)",
    fontSize: 8.5,
    letterSpacing: 0.9,
  },
  metricBig: {
    fontFamily: FONTS.display,
    color: "#FFFFFF",
    fontSize: 17,
    lineHeight: 20,
  },
  metricSub: {
    fontFamily: FONTS.mono,
    color: "#94A3B8",
    fontSize: 9.5,
  },
  dmgRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 3,
    marginTop: 2,
  },
  metricUnit: {
    fontFamily: FONTS.body,
    color: "#94A3B8",
    fontSize: 10,
  },
  topChampRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginTop: 2,
  },
  topChampTextCol: {
    flex: 1,
    minWidth: 0,
  },
  topChampName: {
    fontFamily: FONTS.bodyBold,
    color: "#F8FAFC",
    fontSize: 11.5,
  },
  streakRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.07)",
  },
  streakLabel: {
    fontFamily: FONTS.display,
    color: "rgba(203, 213, 225, 0.62)",
    fontSize: 9,
    letterSpacing: 1,
  },
  streakTrack: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  wlTile: {
    flex: 1,
    maxWidth: 28,
    height: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    transform: [{ skewX: "-12deg" }],
  },
  wlTileText: {
    fontFamily: FONTS.display,
    fontSize: 10,
    transform: [{ skewX: "12deg" }],
  },
  emptyDock: {
    borderTopWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    backgroundColor: "rgba(4, 7, 14, 0.56)",
  },
  emptyDockText: {
    fontFamily: FONTS.body,
    color: "#94A3B8",
    fontSize: 11.5,
  },
  ctaRow: {
    gap: 8,
    marginTop: 2,
  },
  ctaBtnInner: {
    paddingVertical: 9,
    paddingHorizontal: 14,
  },
  ctaBtnText: {
    fontFamily: FONTS.display,
    color: "#05080F",
    fontSize: 11.5,
    letterSpacing: 1.1,
  },
  noteRow: {
    gap: 8,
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
    paddingVertical: 5,
    paddingHorizontal: 11,
  },
  miniBtnDarkText: {
    fontFamily: FONTS.display,
    color: "#05080F",
    fontSize: 10,
    letterSpacing: 0.9,
  },
  miniBtnLightText: {
    fontFamily: FONTS.display,
    color: "#F8FAFC",
    fontSize: 10,
    letterSpacing: 0.9,
  },
});
