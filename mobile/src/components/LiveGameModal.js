import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { FONTS } from "../theme/typography";
import { formatLiveClock } from "../riot/livegame";
import {
  ChamferCard,
  ChamferPortrait,
  DiamondDot,
  HexAvatar,
  SlantedPill,
} from "./HextechPrimitives";

const LivePlayerRow = React.memo(function LivePlayerRow({
  player,
  form,
  isRosterFriend,
  theme,
  onInspectPlayer,
}) {
  const threat = form?.threatTag || null;
  const threatStyle =
    threat?.kind === "hot"
      ? { bg: "rgba(16,185,129,0.20)", border: "#10B981", color: "#34D399" }
      : threat?.kind === "tilt"
        ? { bg: "rgba(244,63,94,0.20)", border: "#F43F5E", color: "#FB7185" }
        : threat?.kind === "carry"
          ? { bg: "rgba(245,158,11,0.20)", border: "#F59E0B", color: "#FBBF24" }
          : { bg: theme.primarySoft, border: theme.primary, color: theme.primary };

  const wrColor =
    form?.winRate == null
      ? "#64748B"
      : form.winRate >= 55
        ? "#34D399"
        : form.winRate >= 45
          ? "#E2E8F0"
          : "#FB7185";

  return (
    <TouchableOpacity
      onPress={() => onInspectPlayer?.(player)}
      activeOpacity={0.76}
      style={[
        styles.pRow,
        player.isTarget && {
          backgroundColor: theme.primarySoft,
          borderLeftWidth: 2.5,
          borderLeftColor: theme.primary,
        },
        !player.isTarget && isRosterFriend && {
          backgroundColor: "rgba(250, 204, 21, 0.08)",
          borderLeftWidth: 2,
          borderLeftColor: "#FACC15",
        },
      ]}
    >
      {/* Champion Portrait + 2 Summoner Spells */}
      <ChamferPortrait
        size={34}
        uri={player.championIcon}
        borderColor={player.isTarget ? theme.primary : "rgba(255,255,255,0.22)"}
        bgColor={theme.bgDeep}
      />
      <View style={styles.spellsCol}>
        <View style={styles.spellSlot}>
          {player.spell1Icon ? (
            <Image source={{ uri: player.spell1Icon }} style={styles.spellImg} fadeDuration={0} />
          ) : null}
        </View>
        <View style={styles.spellSlot}>
          {player.spell2Icon ? (
            <Image source={{ uri: player.spell2Icon }} style={styles.spellImg} fadeDuration={0} />
          ) : null}
        </View>
      </View>

      {/* Player Name + Champion + Threat Badge */}
      <View style={styles.pMid}>
        <View style={styles.pNameRow}>
          <Text
            style={[styles.pName, player.isTarget && { color: "#FFFFFF" }]}
            numberOfLines={1}
          >
            {player.gameName}
          </Text>
          {isRosterFriend && !player.isTarget ? (
            <Ionicons name="people" size={11} color="#FACC15" />
          ) : null}
          {threat ? (
            <View
              style={[
                styles.threatPill,
                { backgroundColor: threatStyle.bg, borderColor: threatStyle.border },
              ]}
            >
              <Text style={[styles.threatText, { color: threatStyle.color }]}>
                {threat.label}
              </Text>
            </View>
          ) : null}
        </View>

        <View style={styles.pSubRow}>
          <Text style={styles.pChampText} numberOfLines={1}>
            {player.champion}
          </Text>
          {form?.masteryText ? (
            <Text style={styles.pFamiliarText} numberOfLines={1}>
              · {form.masteryText}
            </Text>
          ) : null}
        </View>
      </View>

      {/* Right: Real Ranked Tier + LP + Season Winrate (LEAGUE-V4) */}
      <View style={styles.pRight}>
        {form ? (
          <>
            <Text style={styles.pRankText} numberOfLines={1}>
              {form.rankText}
            </Text>
            {form.games > 0 ? (
              <View style={styles.pStatTop}>
                <Text style={[styles.pWrText, { color: wrColor }]}>{form.winRate}%</Text>
                <Text style={styles.pKdaText}>
                  {form.wins}T-{form.losses}B
                </Text>
              </View>
            ) : (
              <Text style={styles.pNoData}>
                {isRosterFriend ? "Xem LSĐ ›" : "—"}
              </Text>
            )}
          </>
        ) : (
          <Text style={styles.pNoData}>{isRosterFriend ? "Xem LSĐ ›" : "…"}</Text>
        )}
      </View>
    </TouchableOpacity>
  );
});

export const LiveGameModal = React.memo(function LiveGameModal({
  visible,
  friend,
  duoFriends = [],
  friendForm,
  spectator, // { loading, reason, message, game, scouting, formsMap }
  rosterByRiotId,
  hasApiKey,
  theme,
  fallbackSplashUrl,
  onRefresh,
  onSaveApiKey,
  onOpenHistory,
  onOpenChat,
  onClose,
}) {
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [quickKey, setQuickKey] = useState("");

  // Live 1-second ticking clock while modal is visible!
  useEffect(() => {
    if (!visible) return undefined;
    setNowSec(Math.floor(Date.now() / 1000));
    const t = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, [visible]);

  const summary = friend?.summary || null;
  const specGame = spectator?.game || null;

  const startedAtMs = specGame?.startedAt || summary?.startedAt || null;
  const elapsedSec = startedAtMs
    ? Math.max(0, nowSec - Math.floor(startedAtMs / 1000))
    : specGame?.gameLength ?? null;

  const isChampSelect = summary?.gameStatus === "championSelect" && !specGame;
  const championName =
    specGame?.targetPlayer?.champion || summary?.champion || (isChampSelect ? "Đang chọn tướng" : "Đang trong trận");
  const championSplash =
    specGame?.targetPlayer?.championSplash || summary?.championSplash || fallbackSplashUrl;
  const queueText = specGame?.queueLabel || summary?.queue || "League of Legends";
  const initials = (friend?.gameName || "?").slice(0, 2).toUpperCase();

  // Order teams so friend's team is ALWAYS shown first as "PHE ĐỒNG ĐỘI", and enemies as "PHE ĐỐI THỦ"!
  const orderedTeams = useMemo(() => {
    if (!specGame) return [];
    const allyIsRed = specGame.targetTeamId === 200;
    const blue = {
      id: 100,
      title: allyIsRed ? "PHE ĐỐI THỦ (XANH)" : "PHE ĐỒNG ĐỘI (XANH)",
      color: allyIsRed ? "#FB7185" : "#38BDF8",
      players: specGame.blueTeam,
      bans: specGame.bans.blue,
    };
    const red = {
      id: 200,
      title: allyIsRed ? "PHE ĐỒNG ĐỘI (ĐỎ)" : "PHE ĐỐI THỦ (ĐỎ)",
      color: allyIsRed ? "#38BDF8" : "#FB7185",
      players: specGame.redTeam,
      bans: specGame.bans.red,
    };
    return allyIsRed ? [red, blue] : [blue, red];
  }, [specGame]);

  const handleInlineKeySave = () => {
    const clean = quickKey.trim();
    if (!clean) return;
    onSaveApiKey?.(clean);
    setQuickKey("");
  };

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
          <View
            style={[
              styles.header,
              { backgroundColor: theme.surfaceSolid, borderBottomColor: theme.border },
            ]}
          >
            <TouchableOpacity onPress={onClose} style={styles.backBtn} hitSlop={8}>
              <Ionicons name="chevron-back" size={22} color="#E2E8F0" />
            </TouchableOpacity>
            <View style={styles.headerLeft}>
              <View style={styles.liveDotBadge}>
                <DiamondDot size={6} color="#F43F5E" />
                <Text style={styles.liveDotText}>LIVE GAME</Text>
              </View>
              <Text style={styles.headerTitle} numberOfLines={1}>
                {friend?.gameName || "Đang trong trận"}
              </Text>
            </View>

            <View style={styles.headerActions}>
              {onOpenChat && friend ? (
                <TouchableOpacity
                  onPress={() => onOpenChat(friend)}
                  style={[styles.iconBtn, { borderColor: theme.borderSubtle }]}
                  hitSlop={6}
                >
                  <Ionicons name="chatbubble-ellipses-outline" size={16} color={theme.primary} />
                </TouchableOpacity>
              ) : null}
              {onOpenHistory && friend ? (
                <TouchableOpacity
                  onPress={() => onOpenHistory(friend)}
                  style={[styles.iconBtn, { borderColor: theme.borderSubtle }]}
                  hitSlop={6}
                >
                  <Ionicons name="time-outline" size={16} color={theme.primary} />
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

          <ScrollView
            contentContainerStyle={styles.body}
            showsVerticalScrollIndicator={false}
          >
            {/* 1. Cinematic Live Champion Splash + Ticking Clock Stage */}
            <ChamferCard
              fillTop={theme.surfaceSolid}
              fillBottom={theme.bgDeep}
              borderColor="rgba(244, 63, 94, 0.45)"
              topBeamColors={["#F43F5E", theme.accent]}
              cornerAccentColor="#F43F5E"
            >
              <View style={styles.heroWrap}>
                {championSplash ? (
                  <Image
                    source={{ uri: championSplash }}
                    resizeMode="cover"
                    style={styles.heroArt}
                    fadeDuration={0}
                  />
                ) : null}
                <LinearGradient
                  colors={[
                    `${theme.bgDeep}20`,
                    `${theme.bgDeep}80`,
                    `${theme.surfaceSolid}EE`,
                    theme.surfaceSolid,
                  ]}
                  locations={[0, 0.42, 0.78, 1]}
                  style={StyleSheet.absoluteFillObject}
                />

                {/* Top Queue + Ticking Timer */}
                <View style={styles.heroTopRow}>
                  <SlantedPill
                    fill="rgba(244, 63, 94, 0.22)"
                    borderColor="rgba(244, 63, 94, 0.6)"
                    contentStyle={{ paddingVertical: 3, paddingHorizontal: 9 }}
                  >
                    <DiamondDot size={5} color="#F43F5E" />
                    <Text style={styles.queuePillText}>
                      {isChampSelect ? "CHỌN TƯỚNG" : queueText.toUpperCase()}
                    </Text>
                  </SlantedPill>

                  <View style={styles.clockBox}>
                    <Ionicons name="stopwatch-outline" size={14} color="#FDA4AF" />
                    <Text style={styles.clockText}>
                      {elapsedSec != null ? formatLiveClock(elapsedSec) : isChampSelect ? "PICK" : "LIVE"}
                    </Text>
                  </View>
                </View>

                {/* Bottom Friend Identity + Champion + Rank */}
                <View style={styles.heroBotRow}>
                  <HexAvatar
                    size={50}
                    uri={friend?.avatarUrl}
                    initials={initials}
                    borderColor="#F43F5E"
                    bgColor={theme.bgDeep}
                    textColor={theme.primary}
                  />
                  <View style={styles.heroInfo}>
                    <View style={styles.heroNameRow}>
                      <Text style={styles.heroName} numberOfLines={1}>
                        {friend?.gameName || "Bạn bè"}
                      </Text>
                      {friend?.tagLine ? (
                        <Text style={[styles.heroTag, { color: theme.primary }]}>
                          #{friend.tagLine}
                        </Text>
                      ) : null}
                    </View>
                    <View style={styles.heroChampRow}>
                      <Text style={[styles.heroChamp, { color: theme.accent }]} numberOfLines={1}>
                        {championName}
                      </Text>
                      {summary?.rank ? (
                        <>
                          <Text style={styles.dotSep}>·</Text>
                          <Text style={styles.heroRank}>{summary.rank.toUpperCase()}</Text>
                        </>
                      ) : null}
                    </View>
                  </View>
                </View>
              </View>

              {/* Duo / Party Friends Banner (detected automatically via XMPP gameId!) */}
              {duoFriends.length > 0 ? (
                <View style={styles.duoBar}>
                  <Ionicons name="people" size={14} color="#FACC15" />
                  <Text style={styles.duoText} numberOfLines={2}>
                    Đang đánh cùng: {duoFriends.map((d) => d.gameName).join(", ")}
                  </Text>
                </View>
              ) : null}
            </ChamferCard>

            {/* 2. Friend's Recent Form & Champion Familiarity (Works 100% WITHOUT API Key!) */}
            {friendForm && friendForm.games > 0 ? (
              <ChamferCard
                fillTop={theme.surface2}
                fillBottom={theme.surface}
                borderColor={theme.borderSubtle}
                style={{ marginTop: 10 }}
                contentStyle={styles.formPad}
              >
                <View style={styles.formHead}>
                  <View style={styles.sectionTitleRow}>
                    <DiamondDot size={5.5} color={theme.primary} />
                    <Text style={styles.sectionTitle}>PHONG ĐỘ 10 TRẬN GẦN NHẤT</Text>
                  </View>
                  {friendForm.threatTag ? (
                    <Text style={styles.formThreatText}>{friendForm.threatTag.label}</Text>
                  ) : null}
                </View>

                <View style={styles.formGrid}>
                  <View style={styles.formCell}>
                    <Text style={styles.formLbl}>TỈ LỆ THẮNG</Text>
                    <Text
                      style={[
                        styles.formBig,
                        { color: friendForm.winRate >= 50 ? "#34D399" : "#FB7185" },
                      ]}
                    >
                      {friendForm.winRate}%
                    </Text>
                    <Text style={styles.formSub}>
                      {friendForm.wins}W – {friendForm.losses}L
                    </Text>
                  </View>

                  <View style={styles.formSep} />

                  <View style={styles.formCell}>
                    <Text style={styles.formLbl}>KDA TB</Text>
                    <Text style={[styles.formBig, { color: theme.accent }]}>
                      {friendForm.kdaRatio}
                    </Text>
                    <Text style={styles.formSub}>
                      {friendForm.avgK}/{friendForm.avgD}/{friendForm.avgA}
                    </Text>
                  </View>

                  <View style={styles.formSep} />

                  <View style={styles.formCell}>
                    <Text style={styles.formLbl}>TƯỚNG ĐANG CẦM</Text>
                    <Text style={styles.formBig}>
                      {friendForm.champGames > 0 ? `${friendForm.champWinRate}%` : "Mới"}
                    </Text>
                    <Text style={styles.formSub}>
                      {friendForm.champGames > 0
                        ? `${friendForm.champGames} trận (${friendForm.champWins}W)`
                        : "Chưa cầm gần đây"}
                    </Text>
                  </View>
                </View>

                <View style={styles.wlRow}>
                  <Text style={styles.wlLbl}>5 TRẬN GẦN NHẤT</Text>
                  <View style={styles.wlTrack}>
                    {friendForm.recentWL.map((wl, idx) => (
                      <View
                        key={idx}
                        style={[
                          styles.wlChip,
                          {
                            backgroundColor:
                              wl === "W" ? "rgba(16,185,129,0.22)" : "rgba(244,63,94,0.22)",
                            borderColor:
                              wl === "W" ? "rgba(16,185,129,0.55)" : "rgba(244,63,94,0.55)",
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.wlChipText,
                            { color: wl === "W" ? "#34D399" : "#FB7185" },
                          ]}
                        >
                          {wl}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
              </ChamferCard>
            ) : null}

            {/* 3. Full 5v5 Live Opponents & Teammates Scout */}
            <View style={styles.sectionBar}>
              <View style={styles.sectionTitleRow}>
                <DiamondDot size={6} color="#F43F5E" />
                <Text style={styles.sectionTitle}>ĐỘI HÌNH 5V5 & ĐỐI THỦ LIVE</Text>
              </View>
              {spectator?.scouting ? (
                <View style={styles.scoutingRow}>
                  <ActivityIndicator size="small" color={theme.primary} />
                  <Text style={styles.scoutingText}>Đang soi 10 người…</Text>
                </View>
              ) : null}
            </View>

            {spectator?.loading ? (
              <ChamferCard
                fillTop={theme.surface}
                fillBottom={theme.bgDeep}
                borderColor={theme.borderSubtle}
                contentStyle={styles.stateBox}
              >
                <ActivityIndicator size="large" color="#F43F5E" />
                <Text style={styles.stateTitle}>Đang tải đội hình 5v5 từ Riot Spectator…</Text>
              </ChamferCard>
            ) : orderedTeams.length > 0 ? (
              <View style={styles.teamsWrap}>
                {orderedTeams.map((team) => (
                  <ChamferCard
                    key={team.id}
                    fillTop={theme.surface}
                    fillBottom={theme.bgDeep}
                    borderColor={`${team.color}44`}
                    leftBarColor={team.color}
                    style={{ marginBottom: 10 }}
                  >
                    <View style={styles.teamHead}>
                      <View style={styles.sectionTitleRow}>
                        <DiamondDot size={5.5} color={team.color} />
                        <Text style={[styles.teamTitle, { color: team.color }]}>
                          {team.title}
                        </Text>
                      </View>
                      {team.bans.length > 0 ? (
                        <View style={styles.bansRow}>
                          <Text style={styles.banLbl}>CẤM</Text>
                          {team.bans.map((b, i) => (
                            <View key={`${b.championId}_${i}`} style={styles.banSlot}>
                              {b.icon ? (
                                <Image source={{ uri: b.icon }} style={styles.banImg} fadeDuration={0} />
                              ) : null}
                            </View>
                          ))}
                        </View>
                      ) : null}
                    </View>

                    {team.players.map((pl, idx) => {
                      const matchedFriend =
                        rosterByRiotId?.get(String(pl.riotId || "").toLowerCase()) || null;
                      return (
                        <LivePlayerRow
                          key={pl.puuid || String(idx)}
                          player={pl}
                          form={spectator?.formsMap?.get(pl.puuid) || null}
                          isRosterFriend={Boolean(matchedFriend)}
                          theme={theme}
                          onInspectPlayer={() => {
                            if (matchedFriend) {
                              onOpenHistory?.(matchedFriend);
                            } else if (pl.isTarget && friend) {
                              onOpenHistory?.(friend);
                            }
                          }}
                        />
                      );
                    })}
                  </ChamferCard>
                ))}
                <Text style={styles.tapHint}>
                  Hiện Rank, LP, Tỉ lệ thắng mùa & Thông Thạo tướng đang cầm của cả 10 người
                </Text>
              </View>
            ) : (
              <ChamferCard
                fillTop={theme.surface}
                fillBottom={theme.bgDeep}
                borderColor={theme.borderSubtle}
                contentStyle={styles.stateBox}
              >
                <Ionicons
                  name={hasApiKey ? "hourglass-outline" : "key-outline"}
                  size={26}
                  color={hasApiKey ? theme.primary : "#FBBF24"}
                />
                <Text style={styles.stateTitle}>
                  {!hasApiKey
                    ? "Mở khóa soi đủ 10 người (5v5 đối thủ & đồng đội)"
                    : spectator?.reason === "invalid_key"
                      ? "Riot API Key đã hết hạn hoặc không đúng"
                      : "Chưa lấy được bảng 5v5 Spectator"}
                </Text>
                <Text style={styles.stateSub}>
                  {!hasApiKey
                    ? "Riot yêu cầu Riot API Key miễn phí (lấy tại developer.riotgames.com) để đọc danh sách 5 đối thủ đang trong trận. Dán key bên dưới để soi ngay:"
                    : spectator?.message ||
                      "Nếu bạn bè đang ở màn hình Chọn Tướng / Tải Trận, chờ vào game rồi bấm làm mới."}
                </Text>

                {!hasApiKey || spectator?.reason === "invalid_key" ? (
                  <View style={styles.inlineKeyRow}>
                    <TextInput
                      value={quickKey}
                      onChangeText={setQuickKey}
                      placeholder="Dán RGAPI-xxxx… vào đây"
                      placeholderTextColor="#64748B"
                      style={[
                        styles.inlineKeyInput,
                        { backgroundColor: theme.bgDeep, borderColor: theme.border },
                      ]}
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                    <TouchableOpacity
                      onPress={handleInlineKeySave}
                      style={[styles.inlineKeyBtn, { backgroundColor: theme.primary }]}
                      activeOpacity={0.78}
                    >
                      <Text style={styles.inlineKeyBtnText}>SOI NGAY</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <SlantedPill
                    onPress={onRefresh}
                    fill={theme.primary}
                    borderColor={theme.primary}
                    style={{ marginTop: 4 }}
                  >
                    <Text style={styles.retryText}>THỬ TẢI LẠI</Text>
                  </SlantedPill>
                )}
              </ChamferCard>
            )}
          </ScrollView>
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
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  liveDotBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 7,
    paddingVertical: 3,
    backgroundColor: "rgba(244,63,94,0.18)",
    borderWidth: 1,
    borderColor: "rgba(244,63,94,0.5)",
    borderRadius: 4,
  },
  liveDotText: {
    fontFamily: FONTS.display,
    color: "#FDA4AF",
    fontSize: 9.5,
    letterSpacing: 1,
  },
  headerTitle: {
    fontFamily: FONTS.display,
    color: "#FFFFFF",
    fontSize: 15,
    flexShrink: 1,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  iconBtn: {
    width: 32,
    height: 32,
    borderWidth: 1,
    borderRadius: 4,
    backgroundColor: "rgba(0,0,0,0.34)",
    alignItems: "center",
    justifyContent: "center",
  },
  closeBtn: {
    padding: 4,
  },
  body: {
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 32,
  },
  heroWrap: {
    position: "relative",
    minHeight: 162,
    justifyContent: "space-between",
    overflow: "hidden",
  },
  heroArt: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 215,
  },
  heroTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingTop: 11,
  },
  queuePillText: {
    fontFamily: FONTS.display,
    color: "#FDA4AF",
    fontSize: 10,
    letterSpacing: 0.9,
  },
  clockBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: "rgba(5,8,15,0.78)",
    borderWidth: 1,
    borderColor: "rgba(244,63,94,0.5)",
    borderRadius: 4,
  },
  clockText: {
    fontFamily: FONTS.monoBold,
    color: "#FFFFFF",
    fontSize: 13.5,
    letterSpacing: 0.8,
  },
  heroBotRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingHorizontal: 13,
    paddingBottom: 13,
    paddingTop: 18,
  },
  heroInfo: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  heroNameRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
  },
  heroName: {
    fontFamily: FONTS.display,
    color: "#FFFFFF",
    fontSize: 18,
    flexShrink: 1,
  },
  heroTag: {
    fontFamily: FONTS.monoSemi,
    fontSize: 12,
  },
  heroChampRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  heroChamp: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13,
  },
  dotSep: {
    color: "#475569",
    fontSize: 12,
  },
  heroRank: {
    fontFamily: FONTS.monoSemi,
    color: "#CBD5E1",
    fontSize: 11,
  },
  duoBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 13,
    paddingVertical: 8,
    backgroundColor: "rgba(250, 204, 21, 0.12)",
    borderTopWidth: 1,
    borderTopColor: "rgba(250, 204, 21, 0.3)",
  },
  duoText: {
    fontFamily: FONTS.bodySemi,
    color: "#FEF08A",
    fontSize: 12,
    flex: 1,
  },
  formPad: {
    padding: 12,
    gap: 10,
  },
  formHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  formThreatText: {
    fontFamily: FONTS.monoBold,
    color: "#FBBF24",
    fontSize: 10.5,
  },
  formGrid: {
    flexDirection: "row",
    alignItems: "center",
  },
  formCell: {
    flex: 1,
    gap: 2,
  },
  formSep: {
    width: 1,
    height: 36,
    backgroundColor: "rgba(255,255,255,0.08)",
    marginHorizontal: 8,
  },
  formLbl: {
    fontFamily: FONTS.display,
    color: "#94A3B8",
    fontSize: 8.5,
    letterSpacing: 0.9,
  },
  formBig: {
    fontFamily: FONTS.display,
    color: "#FFFFFF",
    fontSize: 18,
  },
  formSub: {
    fontFamily: FONTS.mono,
    color: "#94A3B8",
    fontSize: 10,
  },
  wlRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.07)",
  },
  wlLbl: {
    fontFamily: FONTS.display,
    color: "#94A3B8",
    fontSize: 9,
    letterSpacing: 0.9,
  },
  wlTrack: {
    flexDirection: "row",
    gap: 5,
  },
  wlChip: {
    width: 24,
    height: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    transform: [{ skewX: "-12deg" }],
  },
  wlChipText: {
    fontFamily: FONTS.display,
    fontSize: 10,
    transform: [{ skewX: "12deg" }],
  },
  sectionBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 16,
    marginBottom: 8,
  },
  sectionTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  sectionTitle: {
    fontFamily: FONTS.display,
    color: "#E2E8F0",
    fontSize: 11,
    letterSpacing: 1.2,
  },
  scoutingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  scoutingText: {
    fontFamily: FONTS.body,
    color: "#94A3B8",
    fontSize: 11,
  },
  teamsWrap: {
    gap: 2,
  },
  teamHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.08)",
    backgroundColor: "rgba(0,0,0,0.22)",
  },
  teamTitle: {
    fontFamily: FONTS.display,
    fontSize: 11,
    letterSpacing: 1,
  },
  bansRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  banLbl: {
    fontFamily: FONTS.mono,
    color: "#64748B",
    fontSize: 9,
    marginRight: 2,
  },
  banSlot: {
    width: 18,
    height: 18,
    borderWidth: 1,
    borderColor: "rgba(244,63,94,0.45)",
    opacity: 0.75,
    overflow: "hidden",
  },
  banImg: {
    width: "100%",
    height: "100%",
  },
  pRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 8,
    paddingHorizontal: 11,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.05)",
    gap: 8,
  },
  spellsCol: {
    gap: 2,
  },
  spellSlot: {
    width: 16,
    height: 16,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
    backgroundColor: "#05080F",
    overflow: "hidden",
  },
  spellImg: {
    width: "100%",
    height: "100%",
  },
  pMid: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  pNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  pName: {
    fontFamily: FONTS.bodySemi,
    color: "#E2E8F0",
    fontSize: 12.5,
    flexShrink: 1,
  },
  threatPill: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderWidth: 1,
    borderRadius: 3,
  },
  threatText: {
    fontFamily: FONTS.monoBold,
    fontSize: 8.5,
  },
  pSubRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  pChampText: {
    fontFamily: FONTS.bodyMedium,
    color: "#94A3B8",
    fontSize: 11,
  },
  pFamiliarText: {
    fontFamily: FONTS.mono,
    color: "#64748B",
    fontSize: 10,
    flexShrink: 1,
  },
  pRight: {
    alignItems: "flex-end",
    gap: 2,
    minWidth: 92,
  },
  pRankText: {
    fontFamily: FONTS.bodySemi,
    color: "#E2E8F0",
    fontSize: 10.5,
  },
  pStatTop: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 5,
  },
  pWrText: {
    fontFamily: FONTS.display,
    fontSize: 12.5,
  },
  pKdaText: {
    fontFamily: FONTS.mono,
    color: "#94A3B8",
    fontSize: 9.5,
  },
  miniPipRow: {
    flexDirection: "row",
    gap: 3,
  },
  miniPip: {
    width: 9,
    height: 4,
    borderRadius: 1,
  },
  pNoData: {
    fontFamily: FONTS.mono,
    color: "#64748B",
    fontSize: 10,
  },
  tapHint: {
    fontFamily: FONTS.body,
    color: "#64748B",
    fontSize: 11,
    textAlign: "center",
    marginTop: 4,
  },
  stateBox: {
    padding: 20,
    alignItems: "center",
    gap: 9,
  },
  stateTitle: {
    fontFamily: FONTS.display,
    color: "#F8FAFC",
    fontSize: 13.5,
    textAlign: "center",
  },
  stateSub: {
    fontFamily: FONTS.body,
    color: "#94A3B8",
    fontSize: 12,
    textAlign: "center",
    lineHeight: 17,
  },
  inlineKeyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    alignSelf: "stretch",
    marginTop: 6,
  },
  inlineKeyInput: {
    flex: 1,
    height: 38,
    borderWidth: 1,
    borderRadius: 5,
    paddingHorizontal: 10,
    fontFamily: FONTS.mono,
    color: "#FFFFFF",
    fontSize: 11.5,
  },
  inlineKeyBtn: {
    height: 38,
    paddingHorizontal: 13,
    borderRadius: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  inlineKeyBtnText: {
    fontFamily: FONTS.display,
    color: "#05080F",
    fontSize: 11,
    letterSpacing: 0.7,
  },
  retryText: {
    fontFamily: FONTS.display,
    color: "#05080F",
    fontSize: 11,
    letterSpacing: 0.9,
  },
});
