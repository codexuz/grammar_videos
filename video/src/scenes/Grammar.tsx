import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { Bg, Card, FadeUp, Pill, Pop, SceneProps, Sentence, Uz, cueF, partsToToks, appear, colorize } from "../lib";
import { C, KIND_COLOR, FPS, fontBody, fontHead, shadow } from "../theme";

const Head: React.FC<{ children: React.ReactNode; icon?: string }> = ({ children, icon }) => (
  <FadeUp at={0} dy={20} style={{ position: "absolute", left: 0, right: 0, top: 56, textAlign: "center" }}>
    <span style={{ fontFamily: fontHead, fontWeight: 900, fontSize: 60, color: C.ink }}>{icon} {children}</span>
  </FadeUp>
);

const KCOL: Record<string, string> = { subj: C.subj, aux: C.aux, verb: C.verb };

export const Formula: React.FC<SceneProps> = ({ sc, tl }) => {
  const f = useCurrentFrame();
  const p = sc.props;
  const pronAt = cueF(tl, p.pronouns.at);
  const out = appear(f, pronAt, 12);
  const pron = appear(f, pronAt + 6, 14);
  return (
    <AbsoluteFill>
      <Bg />
      <Head icon="🧩">Gap qanday tuziladi?</Head>
      <div style={{ position: "absolute", top: 190, left: 0, right: 0, display: "flex", justifyContent: "center", alignItems: "center", gap: 26 }}>
        {p.blocks.map((b: any, i: number) => (
          <React.Fragment key={i}>
            {i > 0 && <Pop at={cueF(tl, b.at)}><div style={{ fontFamily: fontHead, fontWeight: 900, fontSize: 80, color: C.sub }}>+</div></Pop>}
            <Pop at={cueF(tl, b.at)}>
              <div style={{ width: 440, height: 190, borderRadius: 34, background: KCOL[b.kind], boxShadow: shadow, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", color: "#fff" }}>
                <div style={{ fontFamily: fontHead, fontWeight: 900, fontSize: 60 }}>{b.label}</div>
                <div style={{ fontFamily: fontBody, fontWeight: 700, fontSize: 30, opacity: 0.9 }}>{b.en}</div>
              </div>
            </Pop>
          </React.Fragment>
        ))}
      </div>
      {/* example + uzbek mapping */}
      <div style={{ position: "absolute", top: 480, left: 0, right: 0, display: "flex", justifyContent: "center", gap: 60, alignItems: "center", opacity: 1 - out }}>
        <Pop at={cueF(tl, p.example.at)}>
          <Card style={{ padding: "30px 60px" }}>
            <Sentence toks={partsToToks(p.example.parts)} size={110} part={tl.parts[p.example.at]} />
          </Card>
        </Pop>
        <Pop at={cueF(tl, p.uzmap.at)}>
          <Card style={{ padding: "30px 50px", border: `5px dashed ${C.ing}` }}>
            <div style={{ fontFamily: fontHead, fontWeight: 900, fontSize: 64 }}>
              <span style={{ color: C.verb }}>{p.uzmap.en.slice(0, -3)}</span>
              <span style={{ color: "#fff", background: C.ing, borderRadius: 14, padding: "0 10px" }}>ing</span>
            </div>
            <div style={{ fontFamily: fontHead, fontWeight: 900, fontSize: 40, color: C.sub, textAlign: "center" }}>⇅</div>
            <div style={{ fontFamily: fontHead, fontWeight: 900, fontSize: 64 }}>
              <span style={{ color: C.ink }}>{p.uzmap.uz.split("-")[0]}</span>
              <span style={{ color: "#fff", background: C.ing, borderRadius: 14, padding: "0 10px", marginLeft: 4 }}>{p.uzmap.uz.split("-")[1]}</span>
            </div>
          </Card>
        </Pop>
      </div>
      {/* pronoun table */}
      {f >= pronAt && (
        <div style={{ position: "absolute", top: 470, left: 0, right: 0, display: "flex", justifyContent: "center", opacity: pron, transform: `translateY(${(1 - pron) * 40}px)` }}>
          <Card style={{ padding: "26px 50px", display: "flex", flexDirection: "column", gap: 14 }}>
            {p.pronouns.rows.map(([a, b]: string[], i: number) => {
              const at = pronAt + 30 + i * 45;
              const k = appear(f, at, 10);
              return (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 40, opacity: k, transform: `translateX(${(1 - k) * -40}px)` }}>
                  <div style={{ width: 640, textAlign: "right", fontFamily: fontHead, fontWeight: 900, fontSize: 70, color: C.subj, whiteSpace: "nowrap" }}>{a}</div>
                  <div style={{ fontSize: 60, color: C.sub }}>➜</div>
                  <div style={{ width: 220, fontFamily: fontHead, fontWeight: 900, fontSize: 84, color: "#fff", background: C.aux, borderRadius: 22, textAlign: "center" }}>{b}</div>
                </div>
              );
            })}
          </Card>
        </div>
      )}
    </AbsoluteFill>
  );
};

export const Forms: React.FC<SceneProps> = ({ sc, tl }) => {
  const f = useCurrentFrame();
  const p = sc.props;
  const signCol: Record<string, string> = { "+": C.ok, "−": C.neg, "?": C.subj };
  return (
    <AbsoluteFill>
      <Bg />
      <Head icon="📋">Darak · Inkor · So‘roq</Head>
      <div style={{ position: "absolute", top: 190, left: 160, right: 160, display: "flex", flexDirection: "column", gap: 34 }}>
        {p.rows.map((r: any, i: number) => {
          const at = cueF(tl, r.at);
          const sayAt = cueF(tl, r.say);
          const swap = r.swap ? appear(f, at + 10, 26) : 1;
          return (
            <FadeUp key={i} at={at}>
              <Card style={{ display: "flex", alignItems: "center", gap: 40, padding: "28px 44px" }}>
                <div style={{ width: 110, height: 110, borderRadius: "50%", background: signCol[r.sign], color: "#fff", fontFamily: fontHead, fontWeight: 900, fontSize: 80, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{r.sign}</div>
                <div style={{ width: 230, fontFamily: fontBody, fontWeight: 800, fontSize: 42, color: C.sub }}>{r.label}</div>
                <div style={{ display: "flex", alignItems: "center", gap: 22, fontFamily: fontHead, fontWeight: 900, fontSize: 84 }}>
                  {r.parts.map(([t, k]: string[], j: number) => {
                    const isMover = r.swap && j === 0;
                    const tx = isMover ? (1 - swap) * 200 : 0;
                    const ty = isMover ? -Math.sin(swap * Math.PI) * 70 : 0;
                    return (
                      <span key={j} style={{ color: KIND_COLOR[k], transform: `translate(${tx}px, ${ty}px)`, display: "inline-block", marginLeft: t === "?" ? -18 : 0 }}>{t}</span>
                    );
                  })}
                </div>
                {f >= sayAt && <div style={{ marginLeft: "auto", fontSize: 50, opacity: appear(f, sayAt, 8) }}>🔊</div>}
              </Card>
            </FadeUp>
          );
        })}
      </div>
      <div style={{ position: "absolute", top: 880, left: 0, right: 0, display: "flex", justifyContent: "center", gap: 18, alignItems: "center" }}>
        {f >= cueF(tl, p.short.at) && <FadeUp at={cueF(tl, p.short.at)}><span style={{ fontFamily: fontBody, fontWeight: 800, fontSize: 38, color: C.sub, marginRight: 10 }}>Qisqa shakllar:</span></FadeUp>}
        {p.short.items.map((s: string, i: number) => (
          <Pop key={i} at={cueF(tl, p.short.at) + 20 + i * 10}><Pill bg={i > 2 ? C.neg : C.aux} size={40}>{s}</Pill></Pop>
        ))}
      </div>
    </AbsoluteFill>
  );
};

const diffWord = (a: string, b: string) => {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return { base: a.slice(0, i), removed: a.slice(i), added: b.slice(i) };
};

export const Spelling: React.FC<SceneProps> = ({ sc, tl }) => {
  const f = useCurrentFrame();
  const p = sc.props;
  return (
    <AbsoluteFill>
      <Bg />
      <Head icon="✍️">-ing qo‘shish qoidalari</Head>
      <div style={{ position: "absolute", top: 200, left: 90, right: 90, display: "flex", gap: 40 }}>
        {p.rules.map((r: any, i: number) => {
          const at = cueF(tl, r.at);
          return (
            <FadeUp key={i} at={at} style={{ flex: 1 }}>
              <Card style={{ height: 700, display: "flex", flexDirection: "column", alignItems: "center", gap: 40, paddingTop: 50 }}>
                <Pill bg={[C.verb, C.aux, C.time][i]} size={44}>{r.title}</Pill>
                {r.pairs.map(([a, b]: string[], j: number) => {
                  const d = diffWord(a, b);
                  const k = appear(f, at + 20 + j * 40, 14);
                  return (
                    <div key={j} style={{ textAlign: "center", opacity: k, transform: `translateY(${(1 - k) * 30}px)` }}>
                      <div style={{ fontFamily: fontHead, fontWeight: 800, fontSize: 56, color: C.sub }}>
                        {d.base}<span style={{ color: C.neg, textDecoration: d.removed ? "line-through" : undefined }}>{d.removed}</span>
                      </div>
                      <div style={{ fontSize: 40, color: C.sub }}>↓</div>
                      <div style={{ fontFamily: fontHead, fontWeight: 900, fontSize: 70, color: C.ink }}>
                        {d.base}
                        {d.added.length > 3 && <span style={{ color: "#fff", background: C.time, borderRadius: 12, padding: "0 6px", marginRight: 4 }}>{d.added.slice(0, -3)}</span>}
                        <span style={{ color: C.ing, background: "rgba(16,185,129,0.15)", borderRadius: 12, padding: "0 6px" }}>{d.added.slice(-3)}</span>
                      </div>
                    </div>
                  );
                })}
              </Card>
            </FadeUp>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

export const Mistakes: React.FC<SceneProps> = ({ sc, tl }) => {
  const f = useCurrentFrame();
  const p = sc.props;
  return (
    <AbsoluteFill>
      <Bg tint="#FFE3E3" />
      <Head icon="⚠️">Ko‘p uchraydigan xatolar</Head>
      <div style={{ position: "absolute", top: 190, left: 80, right: 80, display: "flex", flexDirection: "column", gap: 40 }}>
        {p.items.map((it: any, i: number) => {
          const at = cueF(tl, it.at);
          const fix = cueF(tl, it.fixAt);
          const strike = appear(f, fix - 6, 12);
          const ok = appear(f, fix, 12);
          return (
            <FadeUp key={i} at={at}>
              <Card style={{ padding: "30px 44px", display: "flex", flexDirection: "column", gap: 16 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
                  <span style={{ fontSize: 38, width: 50 }}>❌</span>
                  <span style={{ position: "relative", fontFamily: fontHead, fontWeight: 800, fontSize: 48, color: C.bad, opacity: 1 - 0.45 * ok }}>
                    {it.wrong}
                    <span style={{ position: "absolute", left: 0, top: "54%", height: 5, background: C.bad, width: `${strike * 100}%`, borderRadius: 4 }} />
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 18, opacity: ok, transform: `translateX(${(1 - ok) * 40}px)` }}>
                  <span style={{ fontSize: 38, width: 50 }}>✅</span>
                  <Sentence text={it.right} size={54} part={tl.parts[it.fixAt]} />
                  <span style={{ marginLeft: "auto", fontFamily: fontBody, fontWeight: 800, fontSize: 30, color: "#fff", background: C.brand, borderRadius: 999, padding: "10px 22px", whiteSpace: "nowrap" }}>💡 {it.tip}</span>
                </div>
              </Card>
            </FadeUp>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
