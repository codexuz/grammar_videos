import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { Lang, Bg, Card, Countdown, FadeUp, Pill, Pop, SceneProps, Sentence, Uz, cueF, appear, colorize, usePop } from "../lib";
import { C, FPS, fontBody, fontHead, shadow } from "../theme";

const LABEL: Record<string, string> = {
  choice: "To‘g‘ri variantni tanlang",
  fill: "Bo‘shliqni to‘ldiring",
  error: "Xatoni toping",
  build: "So‘zlardan gap tuzing",
  translate: "Ingliz tiliga tarjima qiling",
};

const ansToks = (s: string) => colorize(s);

export const Quiz: React.FC<SceneProps> = ({ sc, tl }) => {
  const f = useCurrentFrame();
  const p = sc.props;
  const pi = tl.parts.findIndex((x) => x.pause);
  const pauseAt = cueF(tl, pi);
  const pauseDur = tl.parts[pi]?.dur || 5;
  const rev = cueF(tl, p.reveal);
  const revealed = f >= rev;
  const r = appear(f, rev, 10);
  const expl = sc.audio[p.reveal + 1]?.t;
  const thinking = f >= pauseAt && f < rev;
  const kind = sc.kind!;
  return (
    <AbsoluteFill>
      <Bg tint={revealed ? "#DDF5E3" : "#FFE9CC"} />
      {/* header */}
      <div style={{ position: "absolute", left: 80, top: 60, display: "flex", alignItems: "center", gap: 24 }}>
        <Pop at={0}><Pill bg={C.navy} size={38}>🎯 Mashq {p.n}/{p.of}</Pill></Pop>
        <FadeUp at={4} dy={16}><span style={{ fontFamily: fontHead, fontWeight: 800, fontSize: 44, color: C.ink }}>{LABEL[kind]}</span></FadeUp>
      </div>
      <div style={{ position: "absolute", right: 80, top: 78, display: "flex", gap: 12 }}>
        {[...Array(p.of)].map((_, i) => (
          <div key={i} style={{ width: 22, height: 22, borderRadius: "50%", background: i < p.n - 1 ? C.ok : i === p.n - 1 ? C.brand : "#E5D5C0", transform: i === p.n - 1 ? `scale(${1.2 + Math.sin(f / 5) * 0.15})` : undefined }} />
        ))}
      </div>
      {/* countdown */}
      <div style={{ position: "absolute", right: 110, top: 250, display: "flex", flexDirection: "column", alignItems: "center", gap: 22 }}>
        <Pop at={6}><Countdown from={pauseAt} dur={pauseDur} size={250} /></Pop>
        <div style={{ height: 60 }}>
          {thinking && <Pill bg={C.neg} size={32} style={{ opacity: 0.75 + 0.25 * Math.sin(f / 4) }}>⏸ Pauza qiling!</Pill>}
          {revealed && <Pop at={rev}><Pill bg={C.ok} size={36}>Javob ✓</Pill></Pop>}
        </div>
      </div>
      {/* body */}
      <div style={{ position: "absolute", left: 80, top: 200, width: 1340, height: 640 }}>
        {kind === "choice" && <Choice p={p} rev={rev} f={f} tl={tl} />}
        {kind === "fill" && <Fill p={p} rev={rev} f={f} tl={tl} />}
        {kind === "error" && <ErrorSpot p={p} rev={rev} f={f} tl={tl} />}
        {kind === "build" && <Build p={p} rev={rev} f={f} tl={tl} />}
        {kind === "translate" && <Translate p={p} rev={rev} f={f} tl={tl} />}
      </div>
      {/* explanation */}
      {expl && (
        <FadeUp at={cueF(tl, p.reveal + 1)} style={{ position: "absolute", left: 80, right: 80, bottom: 70 }}>
          <div style={{ background: C.navy, color: "#fff", borderRadius: 28, padding: "24px 36px", fontFamily: fontBody, fontWeight: 700, fontSize: 36, display: "flex", gap: 18, alignItems: "center" }}>
            <span style={{ fontSize: 44 }}>💡</span>{expl}
          </div>
        </FadeUp>
      )}
    </AbsoluteFill>
  );
};

type QP = { p: any; rev: number; f: number; tl: any };

const Choice: React.FC<QP> = ({ p, rev, f, tl }) => {
  const revealed = f >= rev;
  const s = usePop(rev);
  const ans = p.options[p.answer];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 50 }}>
      <FadeUp at={8}>
        <Card style={{ padding: "44px 50px" }}>
          <Sentence text={p.prompt} size={64} part={revealed ? undefined : undefined}
            blank={revealed ? <span style={{ color: "#fff", background: C.ok, borderRadius: 16, padding: "0 16px", display: "inline-block", transform: `scale(${0.6 + 0.4 * s})` }}>{ans}</span> : undefined} />
        </Card>
      </FadeUp>
      <div style={{ display: "flex", gap: 30 }}>
        {p.options.map((o: string, i: number) => {
          const ok = i === p.answer;
          const col = revealed ? (ok ? C.ok : "#fff") : "#fff";
          return (
            <Pop key={i} at={16 + i * 6} style={{ flex: 1 }}>
              <div style={{
                background: col, borderRadius: 30, padding: "30px 30px", boxShadow: shadow, display: "flex", alignItems: "center", gap: 22,
                opacity: revealed && !ok ? 0.4 : 1, transform: revealed && ok ? `scale(${1 + 0.08 * s})` : undefined,
                border: `4px solid ${revealed && ok ? C.ok : "#F1E4D3"}`,
              }}>
                <div style={{ width: 74, height: 74, borderRadius: "50%", background: revealed && ok ? "#fff" : C.brand, color: revealed && ok ? C.ok : "#fff", fontFamily: fontHead, fontWeight: 900, fontSize: 42, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  {revealed && ok ? "✓" : "ABC"[i]}
                </div>
                <div style={{ fontFamily: fontHead, fontWeight: 800, fontSize: 46, color: revealed && ok ? "#fff" : C.ink }}>{o}</div>
              </div>
            </Pop>
          );
        })}
      </div>
    </div>
  );
};

const Fill: React.FC<QP> = ({ p, rev, f }) => {
  const revealed = f >= rev;
  const n = Math.floor(interpolate(f, [rev, rev + 18], [0, Number(p.answer.length)], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  const toks = colorize(p.prompt, { subj: false }).map((t) => (t.text.startsWith("(") || t.text.endsWith(")") ? { ...t, kind: "time" } : t));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 40 }}>
      <FadeUp at={8}>
        <Card style={{ padding: "50px 50px" }}>
          <Sentence toks={toks} size={66}
            blank={revealed
              ? <span style={{ color: C.ok, borderBottom: `6px solid ${C.ok}`, padding: "0 8px" }}>{p.answer.slice(0, n)}<span style={{ opacity: n < p.answer.length ? 1 : 0 }}>|</span></span>
              : undefined} />
        </Card>
      </FadeUp>
      <FadeUp at={20}>
        <div style={{ fontFamily: fontBody, fontWeight: 700, fontSize: 34, color: C.sub }}>✏️ Qavs ichidagi fe’lni to‘g‘ri shaklda yozing</div>
      </FadeUp>
    </div>
  );
};

const ErrorSpot: React.FC<QP> = ({ p, rev, f }) => {
  const revealed = f >= rev;
  const k = appear(f, rev, 12);
  const shake = revealed && f < rev + 14 ? Math.sin((f - rev) * 2.2) * 10 : 0;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 22, marginTop: 120 }}>
      {p.words.map((w: string, i: number) => {
        const err = i === p.errorIndex;
        return (
          <Pop key={i} at={10 + i * 4}>
            <div style={{ position: "relative" }}>
              {err && revealed && (
                <div style={{ position: "absolute", left: "50%", top: -110, transform: `translateX(-50%) translateY(${(1 - k) * 30}px)`, opacity: k, background: C.ok, color: "#fff", fontFamily: fontHead, fontWeight: 900, fontSize: 56, borderRadius: 22, padding: "8px 26px", whiteSpace: "nowrap", boxShadow: shadow }}>
                  {p.fix}
                </div>
              )}
              <div style={{
                background: err && revealed ? "#FDE2E2" : "#fff", border: `4px solid ${err && revealed ? C.bad : "#F1E4D3"}`, borderRadius: 24,
                padding: "22px 30px", fontFamily: fontHead, fontWeight: 800, fontSize: 60, color: err && revealed ? C.bad : C.ink,
                boxShadow: shadow, transform: err ? `translateX(${shake}px)` : undefined, textDecoration: err && revealed ? "line-through" : undefined,
              }}>{w}</div>
            </div>
          </Pop>
        );
      })}
    </div>
  );
};

const Build: React.FC<QP> = ({ p, rev, f }) => {
  const FS = 46, CW = 27, PAD = 22, GAP = 14, W = 1340;
  const w = (s: string) => s.length * CW + PAD * 2;
  const layout = (arr: string[]) => {
    const total = arr.reduce((a, s) => a + w(s), 0) + GAP * (arr.length - 1);
    let x = (W - total) / 2;
    return arr.map((s) => { const r = x; x += w(s) + GAP; return r; });
  };
  const half = Math.ceil(p.tiles.length / 2);
  const poolA = layout(p.tiles.slice(0, half)), poolB = layout(p.tiles.slice(half));
  const poolX = [...poolA, ...poolB];
  const poolY = p.tiles.map((_: string, i: number) => (i < half ? 20 : 140));
  const target = p.answer as string[];
  const targetX = layout(target);
  const used = new Set<number>();
  const map = p.tiles.map((t: string) => {
    const j = target.findIndex((a, k) => !used.has(k) && a.replace(/[?.!]$/, "") === t);
    if (j >= 0) used.add(j);
    return j;
  });
  return (
    <div style={{ position: "relative", width: W, height: 600 }}>
      <FadeUp at={6} style={{ position: "absolute", left: 0, right: 0, top: 330 }}>
        <div style={{ height: 130, border: "5px dashed #E2CFB5", borderRadius: 30, background: "rgba(255,255,255,0.5)" }} />
      </FadeUp>
      {p.tiles.map((t: string, i: number) => {
        const j = map[i];
        const d = interpolate(f, [rev + i * 3, rev + i * 3 + 16], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
        const isExtra = j < 0;
        const x = isExtra ? poolX[i] : poolX[i] + (targetX[j] - poolX[i]) * d;
        const y0 = poolY[i];
        const y = isExtra ? y0 + d * 40 : y0 + (352 - y0) * d - Math.sin(d * Math.PI) * 80;
        const label = isExtra ? t : d > 0.5 ? target[j] : t;
        return (
          <Pop key={i} at={10 + i * 4} style={{ position: "absolute", left: x, top: y }}>
            <div style={{
              width: w(label), height: 96, borderRadius: 24, display: "flex", alignItems: "center", justifyContent: "center",
              background: isExtra && d > 0 ? "#FDE2E2" : d > 0.95 ? "#E3F7EA" : "#fff", border: `4px solid ${isExtra && d > 0 ? C.bad : d > 0.95 ? C.ok : "#F1E4D3"}`,
              fontFamily: fontHead, fontWeight: 800, fontSize: FS, color: isExtra && d > 0 ? C.bad : C.ink, boxShadow: shadow,
              opacity: isExtra ? 1 - d * 0.6 : 1, textDecoration: isExtra && d > 0.5 ? "line-through" : undefined,
            }}>{label}</div>
          </Pop>
        );
      })}
    </div>
  );
};

const Translate: React.FC<QP> = ({ p, rev, f, tl }) => (
  <div style={{ display: "flex", flexDirection: "column", gap: 24, marginTop: 20 }}>
    <FadeUp at={8}>
      <Card style={{ padding: "34px 44px", display: "flex", alignItems: "center", gap: 30 }}>
        <Lang code="UZ" size={34} />
        <span style={{ fontFamily: fontHead, fontWeight: 800, fontSize: 56, color: C.ink }}>{p.uz}</span>
      </Card>
    </FadeUp>
    <div style={{ fontSize: 50, textAlign: "center", width: 140, color: C.sub }}>⬇</div>
    {f >= rev ? (
      <Pop at={rev}>
        <Card style={{ padding: "30px 44px", border: `5px solid ${C.ok}` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 30 }}>
            <Lang code="EN" size={34} />
            <Sentence text={p.answer} size={56} part={tl.parts[p.reveal]} />
          </div>
          {p.alt && <Uz size={32} style={{ marginLeft: 124, marginTop: 4 }}>yoki: {p.alt}</Uz>}
        </Card>
      </Pop>
    ) : (
      <FadeUp at={14}>
        <div style={{ height: 160, border: "5px dashed #E2CFB5", borderRadius: 32, display: "flex", alignItems: "center", paddingLeft: 50, gap: 30 }}>
          <span style={{ opacity: 0.4 }}><Lang code="EN" size={34} /></span>
          <span style={{ fontFamily: fontHead, fontWeight: 800, fontSize: 56, color: "#D6C3A8" }}>. . .</span>
        </div>
      </FadeUp>
    )}
  </div>
);
