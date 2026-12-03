import React, { useEffect, useRef } from "react";
import {
  ActivityIndicator,
  Modal,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { WebView } from "react-native-webview";
import { Ionicons } from "@expo/vector-icons";
import { AUTHORIZE_URL, REDIRECT_URI, parseTokenFromRedirect } from "../riot/rso";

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
      <SafeAreaView style={[styles.modalRoot, { backgroundColor: theme.bg }]}>
        <View style={[styles.modalHeader, { borderBottomColor: theme.border }]}>
          <View style={styles.modalTitleRow}>
            <Ionicons name="shield-checkmark" size={18} color={theme.primary} />
            <Text style={styles.modalTitle}>Đăng nhập Riot Games</Text>
          </View>
          <TouchableOpacity onPress={onCancel} style={styles.closeBtn} hitSlop={10}>
            <Ionicons name="close" size={22} color="#CBD5E1" />
          </TouchableOpacity>
        </View>

        <View style={[styles.tipBar, { backgroundColor: theme.primarySoft, borderBottomColor: theme.border }]}>
          <Ionicons name="information-circle-outline" size={15} color={theme.primary} />
          <Text style={styles.tipText}>
            Tích <Text style={{ fontWeight: "700", color: "#F8FAFC" }}>Stay signed in</Text> để lần sau mở app tự kết nối không cần đăng nhập lại.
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
    gap: 8,
  },
  modalTitle: {
    color: "#F8FAFC",
    fontSize: 16,
    fontWeight: "700",
    letterSpacing: 0.3,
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
    flex: 1,
    color: "#CBD5E1",
    fontSize: 12,
    lineHeight: 16,
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  loadingText: {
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
