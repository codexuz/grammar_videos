import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { Lang, Bg, Card, FadeUp, KenBurns, Pill, Pop, SceneProps, Sentence, Uz, cueF, img, usePop, appear } from "../lib";
import { C, FPS, fontBody, fontHead, shadow } from "../theme";

export const Hook: React.FC<SceneProps> = ({ sc, tl, lesson }) => {
  const f = useCurrentFrame();
  const d = tl.dur * FPS;
  const p = sc.props;
  const qOut = appear(f, cueF(tl, 1) + 4, 10);
  return (
    <AbsoluteFill>
      <KenBurns src={img(lesson, sc.img!)} dur={d} style={{ position: "absolute", inset: 0 }} />
      <AbsoluteFill style={{ background: "linear-gradient(90deg, rgba(0,0,0,0) 35%, rgba(255,247,236,0.92) 62%)" }} />
      <div style={{ position: "absolute", right: 90, top: 150, width: 760, display: "flex", flexDirection: "column", gap: 34 }}>
        <Pop at={4}>
          <Card style={{ padding: "36px 44px", borderRadius: 40, position: "relative", transform: `scale(${1 - 0.12 * qOut})`, transformOrigin: "top left" }}>
            <div style={{ fontFamily: fontHead, fontWeight: 900, fontSize: 74, color: C.ink, lineHeight: 1.1 }}>{p.question}</div>
            <div style={{ position: "absolute", left: -26, top: 60, width: 0, height: 0, borderTop: "22px solid transparent", borderBottom: "22px solid transparent", borderRight: "30px solid #fff" }} />
          </Card>
        </Pop>
        <Pop at={cueF(tl, 1)}>
          <Pill bg={C.ok} size={40}>✓ {p.confirm}</Pill>
        </Pop>
        <FadeUp at={cueF(tl, p.answer.at)}>
          <Card style={{ padding: "34px 44px", border: `4px solid ${C.brand2}` }}>
            <div style={{ marginBottom: 10 }}><Lang code="EN" size={26} /></div>
            <Sentence text={p.answer.en} size={62} part={tl.parts[p.answer.at]} />
            <Uz style={{ marginTop: 10 }}>{p.answer.uz}</Uz>
          </Card>
        </FadeUp>
        <div style={{ display: "flex", gap: 20 }}>
          {(p.badges || []).map((b: string, i: number) => (
            <Pop key={i} at={cueF(tl, 3) + 30 + i * 30}><Pill bg={[C.navy, C.time, C.brand][i % 3]} size={34}>{b}</Pill></Pop>
          ))}
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const Title: React.FC<SceneProps> = ({ sc, tl }) => {
  const f = useCurrentFrame();
  const p = sc.props;
  const s = usePop(2, 10);
  const words = p.title.split(" ");
  return (
    <AbsoluteFill>
      <Bg tint="#FFD8B0" />
      {[...Array(14)].map((_, i) => {
        const x = (i * 137) % 1920, y = ((i * 263) % 1080);
        const r = 30 + (i % 4) * 22;
        const cols = [C.subj, C.aux, C.verb, C.time, C.brand];
        return (
          <div key={i} style={{
            position: "absolute", left: x, top: y + Math.sin((f + i * 20) / 25) * 25, width: r, height: r,
            borderRadius: i % 3 === 0 ? "50%" : 14, background: cols[i % 5], opacity: 0.18 * s, transform: `rotate(${f * (i % 2 ? 1 : -1) + i * 30}deg)`,
          }} />
        );
      })}
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 30 }}>
        <Pop at={0}><Pill bg={C.navy} size={44}>{p.kicker}</Pill></Pop>
        <div style={{ display: "flex", gap: 28 }}>
          {words.map((w: string, i: number) => (
            <Pop key={i} at={6 + i * 6} from={0.2}>
              <div style={{ fontFamily: fontHead, fontWeight: 900, fontSize: 150, color: i === 0 ? C.brand : C.ink, letterSpacing: -3, textShadow: "0 10px 0 rgba(0,0,0,0.06)" }}>{w}</div>
            </Pop>
          ))}
        </div>
        <FadeUp at={22}><div style={{ fontFamily: fontBody, fontWeight: 800, fontSize: 56, color: C.sub }}>{p.sub}</div></FadeUp>
        <Pop at={34}>
          <div style={{ marginTop: 10, background: "#fff", borderRadius: 24, padding: "18px 40px", boxShadow: shadow }}>
            <Sentence text={p.pattern} size={60} />
          </div>
        </Pop>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export const Section: React.FC<SceneProps> = ({ sc }) => {
  const f = useCurrentFrame();
  const p = sc.props;
  return (
    <AbsoluteFill>
      <Bg tint="#FFE0C2" />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 24 }}>
        <Pop at={0} from={0}>
          <div style={{ fontSize: 170, transform: `rotate(${Math.sin(f / 6) * 8}deg)` }}>{p.icon}</div>
        </Pop>
        <Pop at={6} from={0.3}>
          <div style={{ fontFamily: fontHead, fontWeight: 900, fontSize: 120, color: C.ink }}>{p.title}</div>
        </Pop>
        <FadeUp at={16}><Pill bg={C.brand} size={44}>{p.sub}</Pill></FadeUp>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
