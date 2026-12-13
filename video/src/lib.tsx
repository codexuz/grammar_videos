import React from "react";
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig, Easing } from "remotion";
import { C, KIND_COLOR, fontBody, fontHead, shadow, FPS } from "./theme";

/* ---------------- types ---------------- */
export type Part = { start: number; dur: number; file?: string; v?: string; pause?: boolean; words?: [string, number, number][] };
export type TlScene = { id: string; start: number; dur: number; parts: Part[] };
export type ScScene = { id: string; type: string; kind?: string; img?: string; chapter?: string; audio: any[]; props: any };
export type SceneProps = { sc: ScScene; tl: TlScene; lesson: any };

export const unitDir = (lesson: any) => `lessons/${String(lesson.unit).padStart(3, "0")}`;
export const img = (lesson: any, key: string) => staticFile(`${unitDir(lesson)}/img/${key}.jpg`);
export const cueF = (tl: TlScene, i: number) => (tl.parts[i] ? Math.round(tl.parts[i].start * FPS) : 0);
export const partEndF = (tl: TlScene, i: number) => (tl.parts[i] ? Math.round((tl.parts[i].start + tl.parts[i].dur) * FPS) : 0);

/* ---------------- animation helpers ---------------- */
export const usePop = (at: number, damping = 12) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: f - at, fps, config: { damping, stiffness: 140, mass: 0.7 } });
};
export const appear = (f: number, at: number, len = 12) =>
  interpolate(f, [at, at + len], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });

export const FadeUp: React.FC<{ at: number; children: React.ReactNode; dy?: number; style?: React.CSSProperties }> = ({ at, children, dy = 40, style }) => {
  const f = useCurrentFrame();
  const p = appear(f, at, 14);
  return <div style={{ opacity: p, transform: `translateY(${(1 - p) * dy}px)`, ...style }}>{children}</div>;
};
export const Pop: React.FC<{ at: number; children: React.ReactNode; style?: React.CSSProperties; from?: number }> = ({ at, children, style, from = 0.4 }) => {
  const s = usePop(at);
  const f = useCurrentFrame();
  if (f < at) return <div style={{ opacity: 0, ...style }}>{children}</div>;
  return <div style={{ transform: `scale(${from + (1 - from) * s})`, opacity: Math.min(1, s * 1.5), ...style }}>{children}</div>;
};

/* ---------------- background ---------------- */
export const Bg: React.FC<{ tint?: string }> = ({ tint }) => {
  const f = useCurrentFrame();
  // radial gradients instead of CSS blur: same soft look, far cheaper to render
  const blob = (x: number, y: number, r: number, col: string, sp: number) => (
    <div
      style={{
        position: "absolute", left: x + Math.sin(f / sp) * 40 - r * 0.4, top: y + Math.cos(f / (sp * 1.3)) * 30 - r * 0.4,
        width: r * 1.8, height: r * 1.8, background: `radial-gradient(circle, ${col}CC 0%, ${col}55 35%, ${col}00 68%)`,
      }}
    />
  );
  return (
    <AbsoluteFill style={{ background: `linear-gradient(135deg, ${C.bg} 0%, ${tint || C.bg2} 100%)`, overflow: "hidden" }}>
      {blob(-150, -150, 600, "#FFD6A5", 70)}
      {blob(1400, 600, 700, "#FDE2E4", 90)}
      {blob(900, -250, 500, "#CDEAC0", 110)}
      <AbsoluteFill
        style={{
          backgroundImage: "radial-gradient(rgba(31,41,55,0.07) 2px, transparent 2px)",
          backgroundSize: "36px 36px",
        }}
      />
    </AbsoluteFill>
  );
};

/* ---------------- basic UI ---------------- */
export const Card: React.FC<{ children: React.ReactNode; style?: React.CSSProperties }> = ({ children, style }) => (
  <div style={{ background: C.card, borderRadius: 32, boxShadow: shadow, padding: 40, ...style }}>{children}</div>
);
export const Pill: React.FC<{ children: React.ReactNode; bg?: string; color?: string; style?: React.CSSProperties; size?: number }> = ({
  children, bg = C.brand, color = "#fff", style, size = 30,
}) => (
  <span
    style={{
      display: "inline-flex", alignItems: "center", gap: 10, background: bg, color, borderRadius: 999,
      padding: `${size * 0.35}px ${size * 0.8}px`, fontFamily: fontHead, fontWeight: 800, fontSize: size, ...style,
    }}
  >
    {children}
  </span>
);

export const KenBurns: React.FC<{ src: string; dur: number; from?: number; style?: React.CSSProperties; dir?: number }> = ({ src, dur, from = 0, style, dir = 1 }) => {
  const f = useCurrentFrame();
  const t = interpolate(f - from, [0, Math.max(1, dur)], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const sc = 1.04 + 0.08 * t;
  return (
    <div style={{ overflow: "hidden", ...style }}>
      <Img src={src} style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${sc}) translateX(${dir * (t - 0.5) * 24}px)` }} />
    </div>
  );
};

/* ---------------- sentence colouring ---------------- */
export type Tok = { text: string; kind: string; wi: number; space: boolean };
const AUX = new Set(["am", "is", "are", "was", "were"]);
const PRON = new Set(["i", "he", "she", "it", "we", "you", "they"]);
const NOT_ING = new Set(["thing", "something", "nothing", "anything", "everything", "morning", "evening", "king", "ring", "sing", "bring", "spring", "during", "ceiling", "building"]);
const TIME = ["right now", "at the moment", "this week", "these days", "this month", "this year", "now", "today", "tonight", "look!", "listen!"];
const SKIP_SUBJ = new Set(["and", "but", "so", "hi", "wow", "look", "listen", "really", "well", "oh"]);

export function colorize(sentence: string, opts: { subj?: boolean } = {}): Tok[] {
  const words = sentence.split(/\s+/).filter(Boolean);
  const toks: Tok[] = [];
  words.forEach((w, wi) => {
    const m = w.match(/^([A-Za-z]+)(['’])(m|s|re)([.,!?]*)$/);
    if (m && PRON.has(m[1].toLowerCase())) {
      toks.push({ text: m[1], kind: "subj", wi, space: false });
      toks.push({ text: m[2] + m[3] + m[4], kind: "aux", wi, space: true });
      return;
    }
    const n = w.match(/^([A-Za-z]+)(n['’]t)([.,!?]*)$/);
    if (n && AUX.has(n[1].toLowerCase())) {
      toks.push({ text: n[1], kind: "aux", wi, space: false });
      toks.push({ text: n[2] + n[3], kind: "neg", wi, space: true });
      return;
    }
    const core = w.replace(/[.,!?]+$/, "");
    const punct = w.slice(core.length);
    const low = core.toLowerCase();
    if (AUX.has(low)) return toks.push({ text: w, kind: "aux", wi, space: true });
    if (low === "not") return toks.push({ text: w, kind: "neg", wi, space: true });
    if (low.endsWith("ing") && low.length >= 5 && !NOT_ING.has(low)) {
      toks.push({ text: core.slice(0, -3), kind: "verb", wi, space: false });
      toks.push({ text: "ing" + punct, kind: "ing", wi, space: true });
      return;
    }
    toks.push({ text: w, kind: "plain", wi, space: true });
  });
  // time phrases
  const lows = words.map((w) => w.toLowerCase().replace(/[.,?]+$/, ""));
  for (const ph of TIME) {
    const pw = ph.split(" ");
    for (let i = 0; i + pw.length <= lows.length; i++) {
      if (pw.every((p, k) => lows[i + k] === p || lows[i + k] + "!" === p)) {
        for (let k = 0; k < pw.length; k++) toks.forEach((t) => t.wi === i + k && t.kind === "plain" && (t.kind = "time"));
      }
    }
  }
  // subject: tokens before first aux (statement) or between aux and -ing verb (question)
  if (opts.subj !== false) {
    const ai = toks.findIndex((t) => t.kind === "aux");
    if (ai >= 0) {
      const isQ = /\?\s*$/.test(sentence);
      if (isQ) {
        const vi = toks.findIndex((t, k) => k > ai && (t.kind === "verb" || t.kind === "neg"));
        for (let k = ai + 1; k < (vi < 0 ? toks.length : vi); k++) if (toks[k].kind === "plain") toks[k].kind = "subj";
      } else {
        let s = 0;
        for (let k = 0; k < ai; k++) if (/[!,.?]$/.test(toks[k].text) || SKIP_SUBJ.has(toks[k].text.toLowerCase().replace(/[!,.?]/g, ""))) s = k + 1;
        for (let k = s; k < ai; k++) if (toks[k].kind === "plain") toks[k].kind = "subj";
      }
    }
  }
  return toks;
}

export const partsToToks = (parts: [string, string][]): Tok[] =>
  parts.map(([text, kind], i) => ({ text, kind, wi: i, space: !(kind === "verb" && parts[i + 1]?.[1] === "ing") && parts[i + 1]?.[0] !== "?" }));

/** Renders a colour-coded sentence; highlights the word being spoken (karaoke) if `part` given. */
export const Sentence: React.FC<{
  text?: string; toks?: Tok[]; size?: number; part?: Part; sceneFrameOffset?: number; color?: boolean;
  style?: React.CSSProperties; weight?: number; blank?: React.ReactNode; dimAll?: boolean;
}> = ({ text, toks, size = 56, part, color = true, style, weight = 700, blank, dimAll }) => {
  const f = useCurrentFrame();
  const t = f / FPS;
  const list = toks || colorize(text || "");
  let active = -1;
  if (part?.words && t >= part.start && t <= part.start + part.dur + 0.1) {
    const rel = t - part.start;
    part.words.forEach(([, s, e], i) => rel >= s - 0.03 && rel <= e + 0.05 && (active = i));
  }
  return (
    <div style={{ fontFamily: fontHead, fontSize: size, fontWeight: weight, color: C.ink, lineHeight: 1.35, ...style }}>
      {groupWords(list).map((g, gi) => (
        <React.Fragment key={gi}>
          <span style={{ whiteSpace: "nowrap", display: "inline-block" }}>
            {g.map((tk, i) => {
              if (tk.text.startsWith("___")) {
                return (
                  <span key={i}>
                    {blank ?? <span style={{ display: "inline-block", width: size * 3.2, borderBottom: `${size * 0.09}px solid ${C.ink}`, margin: "0 6px" }} />}
                    {tk.text.slice(3)}
                  </span>
                );
              }
              const col = color ? KIND_COLOR[tk.kind] || C.ink : C.ink;
              const on = tk.wi === active;
              return (
                <span
                  key={i}
                  style={{
                    color: col, fontWeight: tk.kind === "plain" ? weight : 800, opacity: dimAll ? 0.35 : 1,
                    background: on ? "rgba(255,214,10,0.45)" : "transparent", borderRadius: 10, padding: "0 4px", margin: "0 -4px",
                    textShadow: tk.kind === "ing" ? "0 0 18px rgba(16,185,129,0.45)" : undefined,
                    display: "inline-block", transform: on ? "translateY(-3px)" : undefined,
                  }}
                >
                  {tk.text}
                </span>
              );
            })}
          </span>
          {g[g.length - 1].space || g[g.length - 1].text.startsWith("___") ? " " : ""}
        </React.Fragment>
      ))}
    </div>
  );
};

/** group tokens of the same source word so a word never breaks across lines */
export const groupWords = (list: Tok[]): Tok[][] => {
  const out: Tok[][] = [];
  list.forEach((t, i) => {
    const prev = list[i - 1];
    if (prev && !prev.space && !prev.text.startsWith("___")) out[out.length - 1].push(t);
    else out.push([t]);
  });
  return out;
};

/** Language badge (flag emoji do not render in headless Chrome on Windows). */
export const Lang: React.FC<{ code: "EN" | "UZ"; size?: number }> = ({ code, size = 30 }) => (
  <span style={{
    display: "inline-flex", alignItems: "center", justifyContent: "center", borderRadius: size * 0.4, padding: `${size * 0.2}px ${size * 0.45}px`,
    fontFamily: fontHead, fontWeight: 900, fontSize: size, color: "#fff", flexShrink: 0,
    background: code === "EN" ? "linear-gradient(135deg,#1E3A8A,#DC2626)" : "linear-gradient(135deg,#0099B5,#1EB53A)",
  }}>{code === "EN" ? "ENG" : "O‘ZB"}</span>
);

export const Uz: React.FC<{ children: React.ReactNode; size?: number; style?: React.CSSProperties }> = ({ children, size = 34, style }) => (
  <div style={{ fontFamily: fontBody, fontSize: size, fontWeight: 600, color: C.sub, fontStyle: "italic", ...style }}>{children}</div>
);

/* ---------------- countdown ring ---------------- */
export const Countdown: React.FC<{ from: number; dur: number; size?: number }> = ({ from, dur, size = 220 }) => {
  const f = useCurrentFrame();
  const total = dur * FPS;
  const el = Math.max(0, Math.min(total, f - from));
  const left = Math.ceil((total - el) / FPS);
  const p = el / total;
  const r = size / 2 - 14;
  const circ = 2 * Math.PI * r;
  const running = f >= from && f < from + total;
  const done = f >= from + total;
  const col = left <= 2 && running ? C.neg : C.brand;
  const pulse = running ? 1 + 0.06 * Math.max(0, Math.cos(((f - from) % FPS) / FPS * Math.PI)) : 1;
  return (
    <div style={{ position: "relative", width: size, height: size, transform: `scale(${pulse})` }}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} stroke="#F3E8DA" strokeWidth={18} fill="#fff" />
        <circle
          cx={size / 2} cy={size / 2} r={r} stroke={done ? C.ok : col} strokeWidth={18} fill="none" strokeLinecap="round"
          strokeDasharray={circ} strokeDashoffset={circ * p} transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: fontHead, fontWeight: 900, fontSize: size * 0.36, color: done ? C.ok : C.ink }}>
        {done ? "✓" : running ? left : dur}
      </div>
    </div>
  );
};
