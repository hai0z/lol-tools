// Dynamic Champion Color Palette Engine.
// Extracts the dominant & accent hues directly from any Riot Champion Splash Art
// via an offscreen <canvas> and converts them into perceptually balanced DaisyUI 5 OKLCH tokens.
// Works automatically for all 170+ champions (and any future champion releases).

const paletteCache = new Map(); // splashUrl -> { h1, h2 }

const OVERRIDE_PROPS = [
  "--color-base-100",
  "--color-base-200",
  "--color-base-300",
  "--color-primary",
  "--color-primary-content",
  "--color-secondary",
  "--color-secondary-content",
  "--color-accent",
  "--color-accent-content",
  "--hex-cyan",
  "--hex-gold",
  "--hud-line",
  "--hud-line-gold",
];

let activeSplashUrl = null;
let extractSeq = 0;

function srgbToLinear(c) {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

// Convert RGB (0..255) -> OKLCH { L, C, H }
function rgbToOklch(r, g, b) {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);

  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);

  const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;

  const C = Math.sqrt(A * A + B * B);
  let H = (Math.atan2(B, A) * 180) / Math.PI;
  if (H < 0) H += 360;
  return { L, C, H };
}

function hueDist(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

function extractHuesFromImage(img) {
  const w = 64;
  const h = 36;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;

  const BINS = 36; // 10-degree OKLCH hue buckets
  const binWeight = new Float64Array(BINS);
  const binSin = new Float64Array(BINS);
  const binCos = new Float64Array(BINS);

  for (let y = 0; y < h; y++) {
    const ny = y / h;
    for (let x = 0; x < w; x++) {
      const nx = x / w;
      const idx = (y * w + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];
      if (a < 200) continue;

      const { L, C, H } = rgbToOklch(r, g, b);
      // Skip near-black shadows, blown-out highlights, and muddy desaturated grays
      if (L < 0.22 || L > 0.90 || C < 0.055) continue;

      // Riot splash art usually frames the champion & VFX in the center-right area
      const inSubject = nx >= 0.18 && nx <= 0.92 && ny >= 0.08 && ny <= 0.88;
      const posWeight = inSubject ? 1.5 : 0.85;
      const midLWeight = 1 - Math.abs(L - 0.56) * 1.25;
      const weight = Math.pow(C, 1.7) * Math.max(0.2, midLWeight) * posWeight;

      const bin = Math.floor(H / 10) % BINS;
      const rad = (H * Math.PI) / 180;
      binWeight[bin] += weight;
      binSin[bin] += Math.sin(rad) * weight;
      binCos[bin] += Math.cos(rad) * weight;
    }
  }

  // Smooth bin weights slightly with immediate neighbors to pick true dominant family
  let bestBin = -1;
  let bestScore = 0;
  for (let i = 0; i < BINS; i++) {
    const prev = (i + BINS - 1) % BINS;
    const next = (i + 1) % BINS;
    const score = binWeight[i] + 0.45 * (binWeight[prev] + binWeight[next]);
    if (score > bestScore) {
      bestScore = score;
      bestBin = i;
    }
  }

  if (bestBin < 0 || bestScore <= 0) {
    return { h1: 86, h2: 248 }; // Fallback gilded Demacia-like pair
  }

  // Compute precise circular mean hue around bestBin
  let s1 = 0;
  let c1 = 0;
  for (const offset of [-1, 0, 1]) {
    const k = (bestBin + offset + BINS) % BINS;
    s1 += binSin[k];
    c1 += binCos[k];
  }
  let h1 = (Math.atan2(s1, c1) * 180) / Math.PI;
  if (h1 < 0) h1 += 360;

  // Find distinct secondary accent hue at least 42 degrees away
  let secondBin = -1;
  let secondScore = 0;
  for (let i = 0; i < BINS; i++) {
    const centerHue = i * 10 + 5;
    if (hueDist(centerHue, h1) < 42) continue;
    const prev = (i + BINS - 1) % BINS;
    const next = (i + 1) % BINS;
    const score = binWeight[i] + 0.4 * (binWeight[prev] + binWeight[next]);
    if (score > secondScore) {
      secondScore = score;
      secondBin = i;
    }
  }

  let h2;
  if (secondBin >= 0 && secondScore >= bestScore * 0.16) {
    let s2 = 0;
    let c2 = 0;
    for (const offset of [-1, 0, 1]) {
      const k = (secondBin + offset + BINS) % BINS;
      s2 += binSin[k];
      c2 += binCos[k];
    }
    h2 = (Math.atan2(s2, c2) * 180) / Math.PI;
    if (h2 < 0) h2 += 360;
  } else {
    h2 = (h1 + 36) % 360;
  }

  return { h1: Math.round(h1), h2: Math.round(h2) };
}

function primaryMetricsForHue(h) {
  // Tune perceptual lightness & chroma by OKLCH hue sector so buttons, badges,
  // and rings stay ultra-vivid and high-contrast on dark obsidian surfaces.
  if (h < 38 || h >= 345) {
    // Crimson / Scarlet / Blood Red (Vladimir, Darius, Aatrox, Swain, Zed)
    return { L: 65, C: 0.225, contentL: 98 };
  }
  if (h < 108) {
    // Burnt Copper / Amber / Royal Gold (Graves, Azir, Lux, Leona, Ezreal)
    return { L: 79, C: 0.165, contentL: 14 };
  }
  if (h < 175) {
    // Emerald / Viridian / Venom / Spectral Jade (Thresh, Qiyana, Twitch, Viego)
    return { L: 77, C: 0.175, contentL: 13 };
  }
  if (h < 230) {
    // Ice Cyan / Sea Teal / Hextech Blue (Ashe, Lissandra, Pyke, Yasuo)
    return { L: 78, C: 0.155, contentL: 13 };
  }
  if (h < 300) {
    // Royal Cobalt / Cosmic Indigo / Arcane Violet (Aurelion Sol, Ryze, Kassadin)
    return { L: 72, C: 0.19, contentL: 98 };
  }
  // Rift Magenta / Neon Rose / Void Purple (Kai'Sa, Evelynn, Ahri, Morgana)
  return { L: 71, C: 0.22, contentL: 98 };
}

function applyPaletteToRoot({ h1, h2 }, splashUrl) {
  const root = document.documentElement;
  const p = primaryMetricsForHue(h1);
  const s = primaryMetricsForHue(h2);

  const primary = `oklch(${p.L}% ${p.C} ${h1})`;
  const primaryContent = `oklch(${p.contentL}% 0.015 ${h1})`;
  const secondary = `oklch(${Math.min(82, s.L + 2)}% ${Math.min(0.18, s.C)} ${h2})`;
  const secondaryContent = `oklch(${s.contentL}% 0.015 ${h2})`;
  const accent = `oklch(${Math.min(86, s.L + 6)}% ${Math.min(0.15, s.C * 0.85)} ${h2})`;

  root.style.setProperty("--color-base-100", `oklch(11.5% 0.026 ${h1})`);
  root.style.setProperty("--color-base-200", `oklch(16% 0.032 ${h1})`);
  root.style.setProperty("--color-base-300", `oklch(22.5% 0.038 ${h1})`);
  root.style.setProperty("--color-primary", primary);
  root.style.setProperty("--color-primary-content", primaryContent);
  root.style.setProperty("--color-secondary", secondary);
  root.style.setProperty("--color-secondary-content", secondaryContent);
  root.style.setProperty("--color-accent", accent);
  root.style.setProperty("--color-accent-content", secondaryContent);
  root.style.setProperty("--hex-cyan", primary);
  root.style.setProperty("--hex-gold", secondary);
  root.style.setProperty("--hud-line", `color-mix(in oklch, ${primary} 34%, transparent)`);
  root.style.setProperty("--hud-line-gold", `color-mix(in oklch, ${secondary} 52%, transparent)`);
  if (splashUrl) {
    root.style.setProperty("--v2-splash", `url("${splashUrl}")`);
  }
  root.setAttribute("data-champ-theme", "active");
}

function loadAndExtract(splashUrl) {
  if (paletteCache.has(splashUrl)) {
    return Promise.resolve(paletteCache.get(splashUrl));
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const res = extractHuesFromImage(img);
        paletteCache.set(splashUrl, res);
        resolve(res);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = splashUrl;
  });
}

export async function applyChampionDynamicTheme(splashUrl) {
  if (!splashUrl) return false;
  if (activeSplashUrl === splashUrl && document.documentElement.getAttribute("data-champ-theme") === "active") {
    return true;
  }
  activeSplashUrl = splashUrl;
  document.documentElement.style.setProperty("--v2-splash", `url("${splashUrl}")`);
  const seq = ++extractSeq;
  const palette = await loadAndExtract(splashUrl);
  // Ensure we didn't switch to another champion or exit the game while image was loading
  if (seq !== extractSeq || activeSplashUrl !== splashUrl) return false;
  if (!palette) return false;
  applyPaletteToRoot(palette, splashUrl);
  return true;
}

export function clearChampionDynamicTheme(restoreSplashUrl = null) {
  extractSeq++;
  const wasActive =
    activeSplashUrl !== null ||
    document.documentElement.getAttribute("data-champ-theme") === "active";
  activeSplashUrl = null;
  if (!wasActive) return false;

  const root = document.documentElement;
  for (const prop of OVERRIDE_PROPS) {
    root.style.removeProperty(prop);
  }
  root.removeAttribute("data-champ-theme");
  if (restoreSplashUrl) {
    root.style.setProperty("--v2-splash", `url("${restoreSplashUrl}")`);
  }
  return true;
}
