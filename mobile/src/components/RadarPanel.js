import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";

// Mobile V2 evolution of Desktop's Unified Friend Radar Panel (#dash-radar-card).
// Combines live telemetry (Online, In-Game + queue breakdown, Watchlist) with a
// proportional in-game/idle activity waist bar inside sharp frosted obsidian glass.
export function RadarPanel({ theme, counts, activeFilter, onSelectFilter, regionName, champName }) {
  const totalOnline = counts.online;
  const ingame = counts.ingame;
  const idle = Math.max(0, totalOnline - ingame);
  const ingamePct = totalOnline > 0 ? Math.round((ingame / totalOnline) * 100) : 0;
  const onlinePctStr =
    counts.total > 0 && totalOnline > 0
      ? `${((totalOnline / counts.total) * 100).toFixed(totalOnline / counts.total >= 0.1 ? 0 : 1)}% danh sách`
      : counts.total > 0
        ? "Chưa ai online"
        : "Đang đồng bộ";

  return (
    <View style={[styles.outer, { borderColor: theme.border }]}>
      <BlurView intensity={34} tint="dark" style={[styles.blurInner, { backgroundColor: theme.surface }]}>
        {/* Top specular Hextech accent hairline */}
        <LinearGradient
          colors={[theme.primary, theme.accent, "transparent"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={styles.topBeam}
        />

        {/* Subtle Hextech corner brackets */}
        <View style={[styles.cornerTL, { borderColor: theme.primary }]} pointerEvents="none" />
        <View style={[styles.cornerBR, { borderColor: theme.accent }]} pointerEvents="none" />

        {/* Header strip */}
        <View style={[styles.headRow, { borderBottomColor: theme.borderSubtle }]}>
          <View style={styles.headLeft}>
            <View
              style={[
                styles.liveDot,
                { backgroundColor: totalOnline > 0 ? "#10B981" : "#475569" },
              ]}
            />
            <Text style={styles.headTitle}>RADAR BẠN BÈ</Text>
          </View>
          <View style={styles.headRight}>
            <Text style={[styles.headRegion, { color: theme.primary }]} numberOfLines={1}>
              {regionName} · {champName}
            </Text>
            <View style={[styles.countChip, { borderColor: theme.borderSubtle }]}>
              <Text style={styles.countChipText}>{counts.total} BẠN</Text>
            </View>
          </View>
        </View>

        {/* 3 Hairline-divided KPI columns */}
        <View style={styles.grid}>
          <TouchableOpacity
            onPress={() => onSelectFilter("online")}
            activeOpacity={0.75}
            style={[
              styles.cell,
              activeFilter === "online" && { backgroundColor: theme.primarySoft },
            ]}
          >
            <View style={styles.cellLabelRow}>
              <View style={[styles.miniDot, { backgroundColor: "#10B981" }]} />
              <Text style={styles.cellLabel}>ONLINE</Text>
            </View>
            <View style={styles.valRow}>
              <Text style={styles.valNum}>{totalOnline}</Text>
              {counts.total > 0 ? <Text style={styles.valDenom}>/{counts.total}</Text> : null}
            </View>
            <Text style={styles.cellSub} numberOfLines={1}>
              {onlinePctStr}
            </Text>
          </TouchableOpacity>

          <View style={[styles.vSep, { backgroundColor: theme.borderSubtle }]} />

          <TouchableOpacity
            onPress={() => onSelectFilter("ingame")}
            activeOpacity={0.75}
            style={[
              styles.cell,
              activeFilter === "ingame" && { backgroundColor: "rgba(244, 63, 94, 0.14)" },
            ]}
          >
            <View style={styles.cellLabelRow}>
              <View style={[styles.miniDot, { backgroundColor: "#F43F5E" }]} />
              <Text style={styles.cellLabel}>IN-GAME</Text>
            </View>
            <View style={styles.valRow}>
              <Text style={[styles.valNum, ingame > 0 && { color: "#FB7185" }]}>{ingame}</Text>
              {totalOnline > 0 ? (
                <Text style={[styles.valPct, { color: "#FB7185" }]}>{ingamePct}%</Text>
              ) : null}
            </View>
            <Text style={styles.cellSub} numberOfLines={1}>
              {counts.ingameQueueText}
            </Text>
          </TouchableOpacity>

          <View style={[styles.vSep, { backgroundColor: theme.borderSubtle }]} />

          <TouchableOpacity
            onPress={() => onSelectFilter("watched")}
            activeOpacity={0.75}
            style={[
              styles.cell,
              activeFilter === "watched" && { backgroundColor: "rgba(250, 204, 21, 0.13)" },
            ]}
          >
            <View style={styles.cellLabelRow}>
              <Ionicons name="star" size={9} color="#FACC15" />
              <Text style={styles.cellLabel}>WATCHLIST</Text>
            </View>
            <View style={styles.valRow}>
              <Text
                style={[
                  styles.valNum,
                  counts.watchedOnline > 0 && { color: "#FACC15" },
                ]}
              >
                {counts.watchedOnline}
              </Text>
              <Text style={styles.valDenom}>/{counts.watchedTotal}</Text>
            </View>
            <Text style={styles.cellSub} numberOfLines={1}>
              {counts.watchedSummary}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Proportional live Activity Waist Bar */}
        <View style={[styles.waist, { borderTopColor: theme.borderSubtle }]}>
          <View style={styles.waistLegendRow}>
            <View style={styles.waistLegendLeft}>
              <View style={styles.legendItem}>
                <View style={[styles.legendSwatch, { backgroundColor: "#F43F5E" }]} />
                <Text style={styles.legendText}>{ingame} đang đánh</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendSwatch, { backgroundColor: "#10B981" }]} />
                <Text style={styles.legendText}>{idle} ngoài trận</Text>
              </View>
            </View>
            <Text style={[styles.waistRatio, { color: ingame > 0 ? "#FB7185" : "#64748B" }]}>
              {totalOnline > 0 ? `${ingamePct}% IN-GAME` : "CHỜ HOẠT ĐỘNG"}
            </Text>
          </View>

          <View style={styles.barTrack}>
            {totalOnline > 0 ? (
              <>
                {ingame > 0 ? (
                  <LinearGradient
                    colors={["#F43F5E", "#FB7185"]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={[styles.barSeg, { flex: ingame }]}
                  />
                ) : null}
                {ingame > 0 && idle > 0 ? <View style={styles.barGap} /> : null}
                {idle > 0 ? (
                  <LinearGradient
                    colors={["#059669", "#34D399"]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={[styles.barSeg, { flex: idle }]}
                  />
                ) : null}
              </>
            ) : null}
          </View>
        </View>
      </BlurView>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    borderWidth: 1,
    borderRadius: 2,
    overflow: "hidden",
    position: "relative",
  },
  blurInner: {
    position: "relative",
  },
  topBeam: {
    height: 1.5,
    width: "100%",
  },
  cornerTL: {
    position: "absolute",
    top: 0,
    left: 0,
    width: 10,
    height: 10,
    borderTopWidth: 2,
    borderLeftWidth: 2,
    zIndex: 3,
  },
  cornerBR: {
    position: "absolute",
    bottom: 0,
    right: 0,
    width: 10,
    height: 10,
    borderBottomWidth: 2,
    borderRightWidth: 2,
    zIndex: 3,
  },
  headRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  headTitle: {
    color: "#F8FAFC",
    fontSize: 10.5,
    fontWeight: "900",
    letterSpacing: 1.8,
  },
  headRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    flexShrink: 1,
  },
  headRegion: {
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.4,
    flexShrink: 1,
  },
  countChip: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.03)",
  },
  countChipText: {
    color: "#94A3B8",
    fontSize: 9.5,
    fontWeight: "800",
    letterSpacing: 0.8,
    fontVariant: ["tabular-nums"],
  },
  grid: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  cell: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 10,
    minWidth: 0,
  },
  vSep: {
    width: StyleSheet.hairlineWidth,
    marginVertical: 8,
  },
  cellLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  miniDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  cellLabel: {
    color: "#94A3B8",
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1.1,
  },
  valRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 3,
    marginTop: 4,
  },
  valNum: {
    color: "#FFFFFF",
    fontSize: 22,
    fontWeight: "900",
    fontVariant: ["tabular-nums"],
    letterSpacing: -0.5,
  },
  valDenom: {
    color: "#64748B",
    fontSize: 11,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  valPct: {
    fontSize: 10.5,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
    marginLeft: 2,
  },
  cellSub: {
    color: "#94A3B8",
    fontSize: 10.5,
    marginTop: 3,
  },
  waist: {
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  waistLegendRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  waistLegendLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  legendSwatch: {
    width: 7,
    height: 3,
    borderRadius: 1,
  },
  legendText: {
    color: "#CBD5E1",
    fontSize: 10.5,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  waistRatio: {
    fontSize: 9.5,
    fontWeight: "800",
    letterSpacing: 0.8,
    fontVariant: ["tabular-nums"],
  },
  barTrack: {
    height: 4,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    flexDirection: "row",
    overflow: "hidden",
  },
  barSeg: {
    height: "100%",
  },
  barGap: {
    width: 2,
    backgroundColor: "rgba(0,0,0,0.7)",
  },
});
