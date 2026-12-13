import { loadFont as loadMont } from "@remotion/google-fonts/Montserrat";
import { loadFont as loadNunito } from "@remotion/google-fonts/Nunito";

export const fontHead = loadMont("normal", { weights: ["600", "700", "800", "900"], subsets: ["latin", "latin-ext"] }).fontFamily;
export const fontBody = loadNunito("normal", { weights: ["500", "600", "700", "800"], subsets: ["latin", "latin-ext"] }).fontFamily;

export const C = {
  bg: "#FFF7EC",
  bg2: "#FFE9CC",
  ink: "#1F2937",
  sub: "#6B7280",
  card: "#FFFFFF",
  subj: "#3B82F6",
  aux: "#F59E0B",
  verb: "#10B981",
  ing: "#059669",
  neg: "#EF4444",
  time: "#8B5CF6",
  brand: "#FF6B35",
  brand2: "#FFB703",
  ok: "#16A34A",
  bad: "#DC2626",
  navy: "#1E2A4A",
};

export const KIND_COLOR: Record<string, string> = {
  subj: C.subj,
  aux: C.aux,
  verb: C.verb,
  ing: C.ing,
  neg: C.neg,
  time: C.time,
  plain: C.ink,
};

export const shadow = "0 18px 50px rgba(31,41,55,0.12), 0 4px 12px rgba(31,41,55,0.06)";
export const FPS = 30;
