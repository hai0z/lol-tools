import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { FONTS } from "../theme/typography";
import { ChamferCard, DiamondDot } from "./HextechPrimitives";

// Exact 1-to-1 Mobile port of Desktop V2's Unified 2x2 Hextech Friend Radar Panel (#dash-radar-card):
// - Row 1: ĐANG ONLINE (big 34px Chakra Petch) | ĐANG TRONG TRẬN (big 34px crimson + queue breakdown)
// - Waist Band: Proportional dual-segment In-Game / Idle bar with live diamond legend
// - Row 2: ĐANG THEO DÕI (Watchlist ★) | GẦN NHẤT › (Latest event clock -> opens Live Feed)
export const RadarPanel = React.memo(function RadarPanel({
  theme,
  counts,
  activeFilter,
  latestEventClock,
  eventCount,
  onSelectFilter,
  onOpenFeed,
}) {
  const totalOnline = counts.online;
  const ingame = counts.ingame;
  const idle = Math.max(0, totalOnline - ingame);
  const ingamePct = totalOnline > 0 ? Math.round((ingame / totalOnline) * 100) : 0;

  const onlinePctStr =
    counts.total > 0 && totalOnline > 0
      ? `${((totalOnline / counts.total) * 100).toFixed(totalOnline / counts.total >= 0.1 ? 0 : 1)}% danh sách`
      : counts.total > 0
        ? "Chưa có ai online"
        : "Đang đồng bộ roster";

  return (
    <ChamferCard
      chamfer={13}
      bevelBg={theme.bgDeep}
      fillTop={theme.surface2}
      fillBottom={theme.surface}
      borderColor={theme.border}
      topBeamColors={[theme.primary, theme.accent]}
      cornerAccentColor={theme.primary}
    >
      {/* Header Strip */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Ionicons name="radio" size={14} color={theme.primary} />
          <Text style={styles.headerTitle}>RADAR BẠN BÈ</Text>
        </View>
        <View style={styles.headerRight}>
          <DiamondDot size={6} color={totalOnline > 0 ? "#10B981" : "#475569"} />
          <Text style={styles.headerMeta}>{counts.total} bạn bè</Text>
        </View>
      </View>

      {/* Primary Row: ĐANG ONLINE | ĐANG TRONG TRẬN */}
      <View style={styles.row}>
        <TouchableOpacity
          onPress={() => onSelectFilter("online")}
          activeOpacity={0.75}
          style={[
            styles.cell,
            styles.cellRightBorder,
            activeFilter === "online" && { backgroundColor: theme.primarySoft },
          ]}
        >
          {activeFilter === "online" ? (
            <View style={[styles.activeTopBar, { backgroundColor: "#10B981" }]} />
          ) : null}
          <View style={styles.labelRow}>
            <DiamondDot size={6} color="#10B981" />
            <Text style={styles.cellLabel}>ĐANG ONLINE</Text>
          </View>
          <View style={styles.valRow}>
            <Text style={styles.valBig}>{totalOnline}</Text>
            {counts.total > 0 ? <Text style={styles.valDenom}>/{counts.total}</Text> : null}
          </View>
          <Text style={styles.cellSub} numberOfLines={1}>
            {onlinePctStr}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => onSelectFilter("ingame")}
          activeOpacity={0.75}
          style={[
            styles.cell,
            activeFilter === "ingame" && { backgroundColor: "rgba(244, 63, 94, 0.14)" },
          ]}
        >
          {activeFilter === "ingame" ? (
            <View style={[styles.activeTopBar, { backgroundColor: "#F43F5E" }]} />
          ) : null}
          <View style={styles.labelRow}>
            <DiamondDot size={6} color="#F43F5E" />
            <Text style={styles.cellLabel}>ĐANG TRONG TRẬN</Text>
          </View>
          <View style={styles.valRow}>
            <Text style={[styles.valBig, ingame > 0 && { color: "#FB7185" }]}>{ingame}</Text>
            {totalOnline > 0 ? (
              <Text style={[styles.valDenom, ingame > 0 && { color: "#FB7185" }]}>
                {ingamePct}%
              </Text>
            ) : null}
          </View>
          <Text style={styles.cellSub} numberOfLines={1}>
            {counts.ingameQueueText}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Unified Proportional Activity Waist Band */}
      <View style={styles.waistBand}>
        <View style={styles.waistHead}>
          <View style={styles.waistLegend}>
            <View style={styles.legendItem}>
              <DiamondDot size={5} color="#F43F5E" />
              <Text style={styles.legendText}>{ingame} đang đánh</Text>
            </View>
            <Text style={styles.legendSep}>·</Text>
            <View style={styles.legendItem}>
              <DiamondDot size={5} color="#10B981" />
              <Text style={styles.legendText}>{idle} ngoài trận</Text>
            </View>
          </View>
          <Text style={[styles.waistPct, ingame > 0 && { color: "#FB7185" }]}>
            {totalOnline > 0 ? `${ingamePct}% in-game` : "0% in-game"}
          </Text>
        </View>

        <View style={styles.track}>
          {totalOnline > 0 ? (
            <>
              {ingame > 0 ? (
                <LinearGradient
                  colors={["#F43F5E", "#FB7185"]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={[styles.trackSeg, { flex: ingame }]}
                />
              ) : null}
              {ingame > 0 && idle > 0 ? <View style={styles.trackGap} /> : null}
              {idle > 0 ? (
                <LinearGradient
                  colors={["#059669", "#34D399"]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={[styles.trackSeg, { flex: idle }]}
                />
              ) : null}
            </>
          ) : null}
        </View>
      </View>

      {/* Secondary Row: ĐANG THEO DÕI | GẦN NHẤT › */}
      <View style={styles.row}>
        <TouchableOpacity
          onPress={() => onSelectFilter("watched")}
          activeOpacity={0.75}
          style={[
            styles.cell,
            styles.cellSecondary,
            styles.cellRightBorder,
            activeFilter === "watched" && { backgroundColor: "rgba(250, 204, 21, 0.13)" },
          ]}
        >
          {activeFilter === "watched" ? (
            <View style={[styles.activeTopBar, { backgroundColor: "#FACC15" }]} />
          ) : null}
          <View style={styles.labelRow}>
            <DiamondDot size={6} color="#FACC15" />
            <Text style={styles.cellLabel}>ĐANG THEO DÕI</Text>
          </View>
          <View style={styles.valRow}>
            <Text style={[styles.valMed, counts.watchedOnline > 0 && { color: "#FACC15" }]}>
              {counts.watchedOnline}
            </Text>
            <Text style={styles.valDenom}>/ {counts.watchedTotal}</Text>
          </View>
          <Text style={styles.cellSub} numberOfLines={1}>
            {counts.watchedSummary}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={onOpenFeed}
          activeOpacity={0.75}
          style={[styles.cell, styles.cellSecondary]}
        >
          <View style={styles.labelRow}>
            <DiamondDot size={6} color={theme.primary} />
            <Text style={styles.cellLabel}>GẦN NHẤT</Text>
            <Ionicons name="chevron-forward" size={12} color="#64748B" style={{ marginLeft: "auto" }} />
          </View>
          <View style={styles.valRow}>
            <Text style={styles.valMed}>{latestEventClock || "—"}</Text>
          </View>
          <Text style={styles.cellSub} numberOfLines={1}>
            <Text style={{ fontFamily: FONTS.bodySemi, color: "#E2E8F0" }}>{eventCount}</Text> sự kiện phiên này
          </Text>
        </TouchableOpacity>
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
    height: 40,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.08)",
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
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  headerMeta: {
    fontFamily: FONTS.mono,
    color: "#94A3B8",
    fontSize: 11,
  },
  row: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  cell: {
    flex: 1,
    paddingHorizontal: 15,
    paddingVertical: 13,
    minWidth: 0,
    position: "relative",
    gap: 5,
  },
  cellSecondary: {
    paddingVertical: 11,
  },
  cellRightBorder: {
    borderRightWidth: 1,
    borderRightColor: "rgba(255,255,255,0.07)",
  },
  activeTopBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 2,
  },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  cellLabel: {
    fontFamily: FONTS.display,
    color: "rgba(226, 232, 240, 0.65)",
    fontSize: 10,
    letterSpacing: 0.9,
  },
  valRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
    marginTop: 1,
  },
  valBig: {
    fontFamily: FONTS.display,
    color: "#FFFFFF",
    fontSize: 33,
    lineHeight: 36,
    letterSpacing: -0.6,
  },
  valMed: {
    fontFamily: FONTS.display,
    color: "#FFFFFF",
    fontSize: 25,
    lineHeight: 28,
    letterSpacing: -0.3,
  },
  valDenom: {
    fontFamily: FONTS.monoSemi,
    color: "rgba(203, 213, 225, 0.48)",
    fontSize: 12.5,
  },
  cellSub: {
    fontFamily: FONTS.body,
    color: "rgba(203, 213, 225, 0.56)",
    fontSize: 11,
    lineHeight: 15,
  },
  waistBand: {
    paddingHorizontal: 15,
    paddingTop: 9,
    paddingBottom: 11,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: "rgba(255,255,255,0.07)",
    backgroundColor: "rgba(0, 0, 0, 0.30)",
    gap: 7,
  },
  waistHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  waistLegend: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  legendText: {
    fontFamily: FONTS.bodyMed,
    color: "rgba(226, 232, 240, 0.72)",
    fontSize: 11,
  },
  legendSep: {
    color: "rgba(255,255,255,0.28)",
    fontSize: 12,
  },
  waistPct: {
    fontFamily: FONTS.monoSemi,
    color: "rgba(203, 213, 225, 0.55)",
    fontSize: 10.5,
  },
  track: {
    height: 4,
    backgroundColor: "rgba(255, 255, 255, 0.09)",
    flexDirection: "row",
    overflow: "hidden",
  },
  trackSeg: {
    height: "100%",
  },
  trackGap: {
    width: 2,
    backgroundColor: "rgba(0,0,0,0.8)",
  },
});
