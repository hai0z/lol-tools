export const REGION_THEMES = {
  demacia: {
    id: "demacia",
    name: "Demacia",
    bg: "#070B14",
    surface: "#0E1525",
    surface2: "#131C30",
    border: "rgba(96, 165, 250, 0.22)",
    primary: "#60A5FA",
    primarySoft: "rgba(96, 165, 250, 0.14)",
    gold: "#E8C676",
  },
  noxus: {
    id: "noxus",
    name: "Noxus",
    bg: "#0E0709",
    surface: "#180D10",
    surface2: "#221216",
    border: "rgba(244, 63, 94, 0.24)",
    primary: "#FB7185",
    primarySoft: "rgba(244, 63, 94, 0.14)",
    gold: "#E2E8F0",
  },
  zaun: {
    id: "zaun",
    name: "Zaun",
    bg: "#070F0A",
    surface: "#0D1A12",
    surface2: "#122419",
    border: "rgba(132, 204, 22, 0.24)",
    primary: "#A3E635",
    primarySoft: "rgba(132, 204, 22, 0.14)",
    gold: "#FACC15",
  },
  shurima: {
    id: "shurima",
    name: "Shurima",
    bg: "#100C06",
    surface: "#1B140A",
    surface2: "#241B0E",
    border: "rgba(245, 158, 11, 0.25)",
    primary: "#FBBF24",
    primarySoft: "rgba(245, 158, 11, 0.14)",
    gold: "#FDE68A",
  },
  shadowisles: {
    id: "shadowisles",
    name: "Shadow Isles",
    bg: "#050B0B",
    surface: "#0B1617",
    surface2: "#102022",
    border: "rgba(45, 212, 191, 0.24)",
    primary: "#2DD4BF",
    primarySoft: "rgba(45, 212, 191, 0.14)",
    gold: "#99F6E4",
  },
  ionia: {
    id: "ionia",
    name: "Ionia",
    bg: "#10080E",
    surface: "#1B1018",
    surface2: "#241520",
    border: "rgba(244, 114, 182, 0.24)",
    primary: "#F472B6",
    primarySoft: "rgba(244, 114, 182, 0.14)",
    gold: "#FDE047",
  },
};

export const REGION_LIST = Object.values(REGION_THEMES);

export function getRegionTheme(id) {
  return REGION_THEMES[id] || REGION_THEMES.demacia;
}
