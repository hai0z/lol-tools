// Exact Desktop V2 typography stack:
// - Chakra Petch (600/700): sharp esports numbers, uppercase headers, slanted pills
// - Be Vietnam Pro (400/500/600/700): crisp Vietnamese body copy & Riot IDs
// - JetBrains Mono (500/600/700): technical timestamps, #tags, live counters
//
// IMPORTANT on iOS: never pair a loaded custom TTF family with fontWeight: "700"/"900",
// or iOS CoreText falls back to system San Francisco. Always pick the weight via FONTS.*.
export const FONTS = {
  displaySemi: "ChakraPetch_600SemiBold",
  display: "ChakraPetch_700Bold",
  body: "BeVietnamPro_400Regular",
  bodyMed: "BeVietnamPro_500Medium",
  bodySemi: "BeVietnamPro_600SemiBold",
  bodyBold: "BeVietnamPro_700Bold",
  mono: "JetBrainsMono_500Medium",
  monoSemi: "JetBrainsMono_600SemiBold",
  monoBold: "JetBrainsMono_700Bold",
};
