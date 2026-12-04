import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { FONTS } from "../theme/typography";
import {
  formatMatchDuration,
  formatMatchStartTime,
  formatRelativeTime,
} from "../riot/matchhistory";
import {
  ChamferCard,
  ChamferPortrait,
  DiamondDot,
  HexAvatar,
  SlantedPill,
} from "./HextechPrimitives";

function fmtK(n) {
  const v = Number(n || 0);
  if (v >= 1000) return `${(v / 1000).toFixed(1)}k`;
  return String(v);
}

const keyExtractorMatch = (item) => item.matchId;

const MatchCard = React.memo(function MatchCard({ match, theme, expanded, onToggleExpand }) {
  const accent = match.isRemake ? "#64748B" : match.win ? "#10B981" : "#F43F5E";
  const resultText = match.isRemake ? "REMAKE" : match.win ? "THẮNG" : "THUA";
  const cardBg = match.isRemake
    ? theme.surface
    : match.win
      ? "rgba(10, 32, 26, 0.84)"
      : "rgba(36, 12, 18, 0.84)";
  const cardBorder = match.isRemake
    ? theme.borderSubtle
    : match.win
      ? "rgba(16, 185, 129, 0.34)"
      : "rgba(244, 63, 94, 0.34)";

  const kdaColor =
    match.kdaRatio >= 4.5
      ? "#FACC15"
      : match.kdaRatio >= 3.0
        ? "#34D399"
        : match.kdaRatio >= 2.0
          ? "#E2E8F0"
          : "#94A3B8";

  const blueTeam = expanded ? match.players.filter((p) => p.teamId === 100) : null;
  const redTeam = expanded ? match.players.filter((p) => p.teamId !== 100) : null;

  return (
    <View style={[styles.matchCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
      <View style={[styles.matchLeftBar, { backgroundColor: accent }]} />

      <TouchableOpacity onPress={() => onToggleExpand(match.matchId)} activeOpacity={0.78} style={styles.matchMain}>
        {/* Top Meta Strip: Result · Queue · Duration · Relative Time */}
        <View style={styles.matchTopRow}>
          <View style={styles.matchTopLeft}>
            <Text style={[styles.resultBadge, { color: accent }]}>{resultText}</Text>
            <Text style={styles.metaSep}>·</Text>
            <Text style={styles.queueName} numberOfLines={1}>
              {match.queueLabel}
            </Text>
            {match.multiKillLabel ? (
              <View style={styles.multiBadge}>
                <Text style={styles.multiBadgeText}>{match.multiKillLabel}</Text>
              </View>
            ) : null}
          </View>
          <View style={styles.matchTopRight}>
            <Text style={styles.timeMeta}>
              {formatMatchStartTime(match.startTimestamp || match.timestamp)
                ? `${formatMatchStartTime(match.startTimestamp || match.timestamp)} · `
                : ""}
              {formatMatchDuration(match.duration)}
            </Text>
            <Ionicons
              name={expanded ? "chevron-up" : "chevron-down"}
              size={13}
              color="#64748B"
            />
          </View>
        </View>

        {/* Middle Telemetry: Champion Portrait + Name/CS/DMG + Big KDA */}
        <View style={styles.matchBodyRow}>
          <View style={styles.champWrap}>
            <ChamferPortrait
              size={44}
              uri={match.championIcon}
              borderColor={accent}
              bgColor={theme.bgDeep}
            />
            {match.champLevel > 0 ? (
              <View style={[styles.champLvl, { backgroundColor: theme.bgDeep, borderColor: accent }]}>
                <Text style={styles.champLvlText}>{match.champLevel}</Text>
              </View>
            ) : null}
          </View>

          <View style={styles.midCol}>
            <Text style={styles.champTitle} numberOfLines={1}>
              {match.champion}
            </Text>
            <View style={styles.subStatsRow}>
              <Text style={styles.subStatText}>{match.cs} CS</Text>
              <Text style={styles.metaSep}>·</Text>
              <Text style={styles.subStatText}>{fmtK(match.damage)} DMG</Text>
              {match.goldEarned > 0 ? (
                <>
                  <Text style={styles.metaSep}>·</Text>
                  <Text style={[styles.subStatText, { color: "#F2CF5B" }]}>{fmtK(match.goldEarned)}g</Text>
                </>
              ) : null}
            </View>
          </View>

          <View style={styles.kdaCol}>
            <View style={styles.kdaNums}>
              <Text style={styles.kdaVal}>{match.kills}</Text>
              <Text style={styles.kdaSlash}>/</Text>
              <Text style={[styles.kdaVal, { color: "#FB7185" }]}>{match.deaths}</Text>
              <Text style={styles.kdaSlash}>/</Text>
              <Text style={styles.kdaVal}>{match.assists}</Text>
            </View>
            <Text style={[styles.kdaRatio, { color: kdaColor }]}>
              {match.deaths === 0 ? "PERFECT" : `${match.kdaRatio.toFixed(2)} KDA`}
            </Text>
          </View>
        </View>

        {/* Item Build Strip (6 Slots + Trinket) */}
        <View style={styles.itemsRow}>
          {[0, 1, 2, 3, 4, 5].map((slot) => {
            const it = match.items[slot];
            return (
              <View
                key={slot}
                style={[styles.itemSlot, { borderColor: it ? "rgba(255,255,255,0.16)" : "rgba(255,255,255,0.06)" }]}
              >
                {it?.icon ? (
                  <Image source={{ uri: it.icon }} style={styles.itemImg} fadeDuration={0} />
                ) : null}
              </View>
            );
          })}
          <View style={styles.trinketGap} />
          <View style={[styles.itemSlot, styles.trinketSlot, { borderColor: theme.borderSubtle }]}>
            {match.trinket?.icon ? (
              <Image source={{ uri: match.trinket.icon }} style={styles.itemImg} fadeDuration={0} />
            ) : null}
          </View>
          <View style={{ flex: 1 }} />
          <Text style={styles.relTimeText}>{formatRelativeTime(match.timestamp)}</Text>
        </View>
      </TouchableOpacity>

      {/* Expandable 10-Player 5v5 Scoreboard (0 extra API calls!) */}
      {expanded && match.players.length > 0 ? (
        <View style={styles.scoreboard}>
          {[
            { label: "PHE XANH", color: "#38BDF8", list: blueTeam },
            { label: "PHE ĐỎ", color: "#FB7185", list: redTeam },
          ].map((team) =>
            team.list && team.list.length > 0 ? (
              <View key={team.label} style={styles.teamBlock}>
                <View style={styles.teamHead}>
                  <DiamondDot size={5} color={team.color} />
                  <Text style={[styles.teamLabel, { color: team.color }]}>
                    {team.label} · {team.list[0].win ? "THẮNG" : "THUA"}
                  </Text>
                </View>
                {team.list.map((pl, idx) => (
                  <View
                    key={`${pl.puuid || idx}`}
                    style={[
                      styles.sbRow,
                      pl.isTarget && { backgroundColor: theme.primarySoft, borderLeftWidth: 2, borderLeftColor: theme.primary },
                    ]}
                  >
                    <ChamferPortrait
                      size={22}
                      uri={pl.championIcon}
                      borderColor={pl.isTarget ? theme.primary : "rgba(255,255,255,0.18)"}
                      bgColor={theme.bgDeep}
                    />
                    <Text
                      style={[styles.sbName, pl.isTarget && { color: "#FFFFFF", fontFamily: FONTS.bodyBold }]}
                      numberOfLines={1}
                    >
                      {pl.name}
                    </Text>
                    <Text style={styles.sbKda}>
                      {pl.kills}/{pl.deaths}/{pl.assists}
                    </Text>
                    <View style={styles.sbDmgCol}>
                      <Text style={styles.sbDmgText}>{fmtK(pl.damage)}</Text>
                      <View style={styles.sbDmgTrack}>
                        <View
                          style={[
                            styles.sbDmgFill,
                            { width: `${pl.damagePct}%`, backgroundColor: team.color },
                          ]}
                        />
                      </View>
                    </View>
                  </View>
                ))}
              </View>
            ) : null,
          )}
        </View>
      ) : null}
    </View>
  );
});

export const MatchHistoryModal = React.memo(function MatchHistoryModal({
  visible,
  player,
  matches,
  loading,
  error,
  theme,
  onRefresh,
  onOpenChat,
  onClose,
}) {
  const [queueFilter, setQueueFilter] = useState("all"); // "all" | "ranked" | "aram" | "other"
  const [expandedId, setExpandedId] = useState(null);

  const handleToggleExpand = useCallback((matchId) => {
    setExpandedId((cur) => (cur === matchId ? null : matchId));
  }, []);

  const filtered = useMemo(() => {
    if (!Array.isArray(matches)) return [];
    if (queueFilter === "all") return matches;
    return matches.filter((m) => m.queueCategory === queueFilter);
  }, [matches, queueFilter]);

  const stats = useMemo(() => {
    const valid = filtered.filter((m) => !m.isRemake);
    const total = valid.length;
    if (!total) return null;
    const wins = valid.filter((m) => m.win).length;
    const losses = total - wins;
    const wr = Math.round((wins / total) * 100);
    const sumK = valid.reduce((a, m) => a + m.kills, 0);
    const sumD = valid.reduce((a, m) => a + m.deaths, 0);
    const sumA = valid.reduce((a, m) => a + m.assists, 0);
    const avgKda = sumD === 0 ? sumK + sumA : (sumK + sumA) / sumD;
    return {
      wins,
      losses,
      wr,
      avgKda: avgKda.toFixed(2),
      avgLine: `${(sumK / total).toFixed(1)} / ${(sumD / total).toFixed(1)} / ${(sumA / total).toFixed(1)}`,
      pips: filtered.slice(0, 10),
    };
  }, [filtered]);

  const renderItem = useCallback(
    ({ item }) => (
      <MatchCard
        match={item}
        theme={theme}
        expanded={expandedId === item.matchId}
        onToggleExpand={handleToggleExpand}
      />
    ),
    [expandedId, handleToggleExpand, theme],
  );

  const initials = (player?.gameName || "LT").slice(0, 2).toUpperCase();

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
          <View style={[styles.header, { backgroundColor: theme.surfaceSolid, borderBottomColor: theme.border }]}>
            <TouchableOpacity onPress={onClose} style={styles.backBtn} hitSlop={8}>
              <Ionicons name="chevron-back" size={22} color="#E2E8F0" />
            </TouchableOpacity>
            <View style={styles.headerLeft}>
              <HexAvatar
                size={38}
                uri={player?.avatarUrl}
                initials={initials}
                borderColor={theme.primary}
                bgColor={theme.bgDeep}
                textColor={theme.primary}
              />
              <View style={styles.headerTextCol}>
                <View style={styles.headerNameRow}>
                  <Text style={styles.headerName} numberOfLines={1}>
                    {player?.gameName || "Lịch sử đấu"}
                  </Text>
                  {player?.tagLine ? (
                    <Text style={[styles.headerTag, { color: theme.primary }]}>
                      #{player.tagLine}
                    </Text>
                  ) : null}
                </View>
                <Text style={styles.headerSub} numberOfLines={1}>
                  LỊCH SỬ ĐẤU GẦN ĐÂY{player?.level ? ` · LV.${player.level}` : ""}
                </Text>
              </View>
            </View>

            <View style={styles.headerActions}>
              {onOpenChat && player && !player.isSelf ? (
                <TouchableOpacity
                  onPress={() => onOpenChat(player)}
                  style={[styles.iconBtn, { borderColor: theme.borderSubtle }]}
                  hitSlop={6}
                >
                  <Ionicons name="chatbubble-ellipses-outline" size={16} color={theme.primary} />
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                onPress={onRefresh}
                style={[styles.iconBtn, { borderColor: theme.borderSubtle }]}
                hitSlop={6}
              >
                <Ionicons name="refresh-outline" size={16} color={theme.primary} />
              </TouchableOpacity>
            </View>
          </View>

          <FlatList
            data={filtered}
            keyExtractor={keyExtractorMatch}
            renderItem={renderItem}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            initialNumToRender={8}
            maxToRenderPerBatch={8}
            windowSize={7}
            removeClippedSubviews
            ListHeaderComponent={
              <View style={styles.listHead}>
                {/* Summary Winrate + KDA Card */}
                {stats ? (
                  <ChamferCard
                    chamfer={12}
                    bevelBg={theme.bgDeep}
                    fillTop={theme.surface2}
                    fillBottom={theme.surface}
                    borderColor={theme.border}
                    topBeamColors={[theme.primary, theme.accent]}
                    contentStyle={styles.summaryPad}
                  >
                    <View style={styles.summaryRow}>
                      <View style={styles.summaryCell}>
                        <Text style={styles.summaryLabel}>TỈ LỆ THẮNG</Text>
                        <View style={styles.summaryValRow}>
                          <Text
                            style={[
                              styles.summaryBig,
                              { color: stats.wr >= 50 ? "#34D399" : "#FB7185" },
                            ]}
                          >
                            {stats.wr}%
                          </Text>
                          <Text style={styles.summarySub}>
                            {stats.wins}T - {stats.losses}B
                          </Text>
                        </View>
                      </View>

                      <View style={styles.summarySep} />

                      <View style={styles.summaryCell}>
                        <Text style={styles.summaryLabel}>KDA TRUNG BÌNH</Text>
                        <View style={styles.summaryValRow}>
                          <Text style={[styles.summaryBig, { color: theme.accent }]}>
                            {stats.avgKda}
                          </Text>
                          <Text style={styles.summarySub}>{stats.avgLine}</Text>
                        </View>
                      </View>
                    </View>

                    {/* Recent W/L Pips Strip */}
                    <View style={styles.pipRow}>
                      {stats.pips.map((m) => (
                        <View
                          key={m.matchId}
                          style={[
                            styles.pip,
                            {
                              backgroundColor: m.isRemake
                                ? "rgba(100,116,139,0.28)"
                                : m.win
                                  ? "rgba(16,185,129,0.24)"
                                  : "rgba(244,63,94,0.24)",
                              borderColor: m.isRemake
                                ? "#64748B"
                                : m.win
                                  ? "#10B981"
                                  : "#F43F5E",
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.pipText,
                              { color: m.isRemake ? "#94A3B8" : m.win ? "#34D399" : "#FB7185" },
                            ]}
                          >
                            {m.isRemake ? "R" : m.win ? "T" : "B"}
                          </Text>
                        </View>
                      ))}
                    </View>
                  </ChamferCard>
                ) : null}

                {/* Queue Filter Chips */}
                <View style={styles.filterRow}>
                  {[
                    { id: "all", label: `TẤT CẢ (${matches?.length || 0})` },
                    { id: "ranked", label: "RANK" },
                    { id: "aram", label: "ARAM" },
                    { id: "other", label: "KHÁC" },
                  ].map((f) => {
                    const active = queueFilter === f.id;
                    return (
                      <SlantedPill
                        key={f.id}
                        onPress={() => setQueueFilter(f.id)}
                        fill={active ? theme.primarySoft : "rgba(0,0,0,0.38)"}
                        borderColor={active ? theme.primary : "rgba(255,255,255,0.12)"}
                        contentStyle={styles.filterInner}
                      >
                        <Text style={[styles.filterText, active && { color: theme.primary }]}>
                          {f.label}
                        </Text>
                      </SlantedPill>
                    );
                  })}
                </View>

                <Text style={styles.tapHint}>Bấm vào từng trận để xem bảng điểm 5v5 chi tiết</Text>
              </View>
            }
            ListEmptyComponent={
              <ChamferCard
                chamfer={12}
                fillTop={theme.surface}
                fillBottom={theme.bgDeep}
                borderColor={theme.borderSubtle}
                contentStyle={styles.emptyBox}
              >
                {loading ? (
                  <>
                    <ActivityIndicator size="large" color={theme.primary} />
                    <Text style={styles.emptyTitle}>Đang tải lịch sử đấu từ Riot…</Text>
                  </>
                ) : error ? (
                  <>
                    <Ionicons name="alert-circle-outline" size={28} color="#FB7185" />
                    <Text style={styles.emptyTitle}>Không tải được lịch sử đấu</Text>
                    <Text style={styles.emptySub}>{error}</Text>
                    <SlantedPill
                      onPress={onRefresh}
                      fill={theme.primary}
                      borderColor={theme.primary}
                      style={{ marginTop: 6 }}
                    >
                      <Text style={styles.retryText}>THỬ LẠI</Text>
                    </SlantedPill>
                  </>
                ) : (
                  <>
                    <Ionicons name="game-controller-outline" size={28} color={theme.primary} />
                    <Text style={styles.emptyTitle}>Chưa có trận đấu phù hợp</Text>
                    <Text style={styles.emptySub}>
                      Người chơi này chưa đánh trận nào gần đây ở chế độ đang lọc.
                    </Text>
                  </>
                )}
              </ChamferCard>
            }
          />
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
});

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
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
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
    minWidth: 0,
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
    fontSize: 16,
    flexShrink: 1,
  },
  headerTag: {
    fontFamily: FONTS.monoSemi,
    fontSize: 11.5,
  },
  headerSub: {
    fontFamily: FONTS.mono,
    color: "#94A3B8",
    fontSize: 9.5,
    letterSpacing: 1.0,
    marginTop: 1,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  iconBtn: {
    width: 30,
    height: 30,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.3)",
  },
  closeBtn: { padding: 4 },
  listContent: {
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 32,
    flexGrow: 1,
  },
  listHead: {
    gap: 10,
    marginBottom: 10,
  },
  summaryPad: {
    padding: 13,
    gap: 10,
  },
  summaryRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  summaryCell: {
    flex: 1,
    gap: 2,
  },
  summarySep: {
    width: 1,
    height: 36,
    backgroundColor: "rgba(255,255,255,0.08)",
    marginHorizontal: 12,
  },
  summaryLabel: {
    fontFamily: FONTS.display,
    color: "#94A3B8",
    fontSize: 9.5,
    letterSpacing: 1.1,
  },
  summaryValRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 7,
  },
  summaryBig: {
    fontFamily: FONTS.display,
    fontSize: 24,
    lineHeight: 27,
  },
  summarySub: {
    fontFamily: FONTS.mono,
    color: "#CBD5E1",
    fontSize: 11,
  },
  pipRow: {
    flexDirection: "row",
    gap: 5,
    flexWrap: "wrap",
  },
  pip: {
    width: 22,
    height: 19,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    transform: [{ skewX: "-10deg" }],
  },
  pipText: {
    fontFamily: FONTS.display,
    fontSize: 10,
    transform: [{ skewX: "10deg" }],
  },
  filterRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
  },
  filterInner: {
    paddingVertical: 4.5,
    paddingHorizontal: 9,
  },
  filterText: {
    fontFamily: FONTS.display,
    color: "#94A3B8",
    fontSize: 10,
    letterSpacing: 0.8,
  },
  tapHint: {
    fontFamily: FONTS.body,
    color: "#64748B",
    fontSize: 11,
  },
  matchCard: {
    borderWidth: 1,
    marginBottom: 9,
    position: "relative",
    overflow: "hidden",
  },
  matchLeftBar: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
  },
  matchMain: {
    paddingVertical: 10,
    paddingLeft: 13,
    paddingRight: 11,
    gap: 8,
  },
  matchTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  matchTopLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    flex: 1,
    minWidth: 0,
  },
  resultBadge: {
    fontFamily: FONTS.display,
    fontSize: 10.5,
    letterSpacing: 1.0,
  },
  metaSep: {
    color: "#475569",
    fontSize: 11,
  },
  queueName: {
    fontFamily: FONTS.bodySemi,
    color: "#CBD5E1",
    fontSize: 11,
    flexShrink: 1,
  },
  multiBadge: {
    backgroundColor: "rgba(250, 204, 21, 0.2)",
    borderWidth: 1,
    borderColor: "rgba(250, 204, 21, 0.55)",
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  multiBadgeText: {
    fontFamily: FONTS.display,
    color: "#FACC15",
    fontSize: 8.5,
    letterSpacing: 0.6,
  },
  matchTopRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  timeMeta: {
    fontFamily: FONTS.mono,
    color: "#94A3B8",
    fontSize: 10,
  },
  matchBodyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  champWrap: {
    position: "relative",
    width: 44,
    height: 44,
  },
  champLvl: {
    position: "absolute",
    right: -3,
    bottom: -3,
    paddingHorizontal: 4,
    paddingVertical: 0.5,
    borderWidth: 1,
  },
  champLvlText: {
    fontFamily: FONTS.monoBold,
    color: "#FFFFFF",
    fontSize: 8.5,
  },
  midCol: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  champTitle: {
    fontFamily: FONTS.display,
    color: "#FFFFFF",
    fontSize: 15,
    letterSpacing: 0.3,
  },
  subStatsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    flexWrap: "wrap",
  },
  subStatText: {
    fontFamily: FONTS.mono,
    color: "#94A3B8",
    fontSize: 10.5,
  },
  kdaCol: {
    alignItems: "flex-end",
    gap: 2,
  },
  kdaNums: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  kdaVal: {
    fontFamily: FONTS.display,
    color: "#FFFFFF",
    fontSize: 15.5,
  },
  kdaSlash: {
    fontFamily: FONTS.mono,
    color: "#475569",
    fontSize: 12,
  },
  kdaRatio: {
    fontFamily: FONTS.monoSemi,
    fontSize: 10,
  },
  itemsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  itemSlot: {
    width: 24,
    height: 24,
    borderWidth: 1,
    backgroundColor: "rgba(0,0,0,0.42)",
    overflow: "hidden",
  },
  trinketGap: {
    width: 5,
  },
  trinketSlot: {
    borderRadius: 12,
  },
  itemImg: {
    width: "100%",
    height: "100%",
  },
  relTimeText: {
    fontFamily: FONTS.mono,
    color: "#64748B",
    fontSize: 10,
  },
  scoreboard: {
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.08)",
    backgroundColor: "rgba(0,0,0,0.34)",
    paddingHorizontal: 11,
    paddingVertical: 9,
    gap: 10,
  },
  teamBlock: {
    gap: 4,
  },
  teamHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 2,
  },
  teamLabel: {
    fontFamily: FONTS.display,
    fontSize: 10,
    letterSpacing: 1.1,
  },
  sbRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 3.5,
    paddingHorizontal: 5,
  },
  sbName: {
    fontFamily: FONTS.body,
    color: "#CBD5E1",
    fontSize: 11.5,
    flex: 1,
  },
  sbKda: {
    fontFamily: FONTS.monoSemi,
    color: "#E2E8F0",
    fontSize: 10.5,
    width: 58,
    textAlign: "right",
  },
  sbDmgCol: {
    width: 54,
    alignItems: "flex-end",
    gap: 2,
  },
  sbDmgText: {
    fontFamily: FONTS.mono,
    color: "#94A3B8",
    fontSize: 9.5,
  },
  sbDmgTrack: {
    width: "100%",
    height: 3,
    backgroundColor: "rgba(255,255,255,0.1)",
  },
  sbDmgFill: {
    height: "100%",
  },
  emptyBox: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 44,
    paddingHorizontal: 22,
    gap: 8,
    marginTop: 8,
  },
  emptyTitle: {
    fontFamily: FONTS.display,
    color: "#E2E8F0",
    fontSize: 14,
    textAlign: "center",
  },
  emptySub: {
    fontFamily: FONTS.body,
    color: "#94A3B8",
    fontSize: 12,
    textAlign: "center",
    lineHeight: 17,
  },
  retryText: {
    fontFamily: FONTS.display,
    color: "#05080F",
    fontSize: 11,
    letterSpacing: 0.9,
  },
});
