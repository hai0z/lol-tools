import React, { useEffect, useRef } from "react";
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { Ionicons } from "@expo/vector-icons";
import { AUTHORIZE_URL, REDIRECT_URI, parseTokenFromRedirect } from "../riot/rso";
import { FONTS } from "../theme/typography";

// Interactive Riot Sign-In Modal backed by iOS WKWebView (sharedCookiesEnabled).
// User signs in once (tick "Stay signed in"), and WKHTTPCookieStore preserves the
// `ssid` cookie so future app launches re-authenticate silently via SilentReauthBridge.
export function RiotLoginModal({ visible, theme, onSuccess, onCancel }) {
  const handledRef = useRef(false);

  useEffect(() => {
    if (visible) handledRef.current = false;
  }, [visible]);

  const tryCaptureUrl = (url) => {
    if (handledRef.current || !url) return false;
    if (!url.startsWith(REDIRECT_URI)) return false;
    const tokens = parseTokenFromRedirect(url);
    if (tokens) {
      handledRef.current = true;
      onSuccess(tokens);
      return true;
    }
    return false;
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onCancel}
    >
      <SafeAreaProvider>
        <SafeAreaView style={[styles.modalRoot, { backgroundColor: theme.bg }]} edges={["top", "bottom"]}>
          <View style={[styles.modalHeader, { borderBottomColor: theme.border, backgroundColor: theme.surfaceSolid }]}>
            <View style={styles.modalTitleRow}>
              <View style={[styles.headerEmblem, { borderColor: theme.primary, backgroundColor: theme.primarySoft }]}>
                <Ionicons name="shield-checkmark" size={14} color={theme.primary} />
              </View>
              <Text style={styles.modalTitle}>ĐĂNG NHẬP RIOT GAMES</Text>
            </View>
            <TouchableOpacity onPress={onCancel} style={styles.closeBtn} hitSlop={10}>
              <Ionicons name="close" size={22} color="#CBD5E1" />
            </TouchableOpacity>
          </View>

          <View style={[styles.tipBar, { backgroundColor: theme.primarySoft, borderBottomColor: theme.borderSubtle }]}>
            <Ionicons name="information-circle-outline" size={15} color={theme.primary} />
            <Text style={styles.tipText}>
              Tích <Text style={{ fontFamily: FONTS.bodyBold, color: "#F8FAFC" }}>Stay signed in</Text> để lần sau mở app tự kết nối không cần đăng nhập lại.
            </Text>
          </View>

          <WebView
            source={{ uri: AUTHORIZE_URL }}
            sharedCookiesEnabled
            thirdPartyCookiesEnabled
            incognito={false}
            startInLoadingState
            renderLoading={() => (
              <View style={[styles.loadingOverlay, { backgroundColor: theme.bg }]}>
                <ActivityIndicator size="large" color={theme.primary} />
                <Text style={styles.loadingText}>Đang mở trang đăng nhập Riot…</Text>
              </View>
            )}
            onShouldStartLoadWithRequest={(req) => {
              if (tryCaptureUrl(req?.url)) {
                return false;
              }
              return true;
            }}
            onNavigationStateChange={(nav) => {
              tryCaptureUrl(nav?.url);
            }}
            onError={(ev) => {
              // iOS WKWebView may emit a localhost connection error right on redirect;
              // capture the fragment URL if present!
              tryCaptureUrl(ev?.nativeEvent?.url);
            }}
          />
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

// Hidden 1x1 WKWebView that performs silent OAuth reauth using persisted iOS cookies.
// Never visible to user; fires onTokens(tokens) if ssid is valid or onNeedsLogin() if expired.
export function SilentReauthBridge({ active, attemptId, onTokens, onNeedsLogin }) {
  const settledRef = useRef(false);

  useEffect(() => {
    settledRef.current = false;
    if (!active) return undefined;
    const timer = setTimeout(() => {
      if (!settledRef.current) {
        settledRef.current = true;
        onNeedsLogin();
      }
    }, 12_000);
    return () => clearTimeout(timer);
  }, [active, attemptId, onNeedsLogin]);

  if (!active) return null;

  const inspectUrl = (url) => {
    if (settledRef.current || !url) return false;
    if (url.startsWith(REDIRECT_URI)) {
      const tokens = parseTokenFromRedirect(url);
      if (tokens) {
        settledRef.current = true;
        onTokens(tokens);
        return true;
      }
    }
    if (url.includes("authenticate.riotgames.com/login") || url.includes("/login?")) {
      settledRef.current = true;
      onNeedsLogin();
      return true;
    }
    return false;
  };

  return (
    <View style={styles.hiddenWrap} pointerEvents="none">
      <WebView
        key={`reauth-${attemptId}`}
        source={{ uri: AUTHORIZE_URL }}
        sharedCookiesEnabled
        thirdPartyCookiesEnabled
        incognito={false}
        onShouldStartLoadWithRequest={(req) => {
          if (inspectUrl(req?.url)) return false;
          return true;
        }}
        onNavigationStateChange={(nav) => {
          inspectUrl(nav?.url);
        }}
        onError={(ev) => {
          inspectUrl(ev?.nativeEvent?.url);
        }}
      />
    </View>
  );
}

// Invisible 1x1 logout WebView to clear auth.riotgames.com cookies cleanly on Sign Out.
export function LogoutCookieCleaner({ active, onDone }) {
  useEffect(() => {
    if (!active) return undefined;
    const t = setTimeout(() => onDone?.(), 2200);
    return () => clearTimeout(t);
  }, [active, onDone]);

  if (!active) return null;

  return (
    <View style={styles.hiddenWrap} pointerEvents="none">
      <WebView
        source={{ uri: "https://auth.riotgames.com/logout" }}
        sharedCookiesEnabled
        thirdPartyCookiesEnabled
        onLoadEnd={() => onDone?.()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  modalRoot: {
    flex: 1,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  modalTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  headerEmblem: {
    width: 26,
    height: 26,
    borderRadius: 2,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  modalTitle: {
    fontFamily: FONTS.display,
    color: "#F8FAFC",
    fontSize: 13.5,
    letterSpacing: 1.3,
  },
  closeBtn: {
    padding: 4,
  },
  tipBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderBottomWidth: 1,
  },
  tipText: {
    fontFamily: FONTS.body,
    flex: 1,
    color: "#CBD5E1",
    fontSize: 12,
    lineHeight: 17,
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  loadingText: {
    fontFamily: FONTS.bodyMed,
    color: "#94A3B8",
    fontSize: 13,
  },
  hiddenWrap: {
    position: "absolute",
    width: 1,
    height: 1,
    opacity: 0,
    left: -9999,
    top: -9999,
    overflow: "hidden",
  },
});
