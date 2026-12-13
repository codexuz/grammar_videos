import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { Bg, Card, FadeUp, KenBurns, Pill, Pop, SceneProps, Sentence, Uz, cueF, img, appear } from "../lib";
import { C, FPS, fontBody, fontHead, shadow } from "../theme";

/** Timeline: past ─── NOW ─── future, with a mode-specific overlay. */
const Timeline: React.FC<{ mode: string; at: number }> = ({ mode, at }) => {
  const f = useCurrentFrame();
  const k = appear(f, at, 20);
  const W = 760, H = 190, y = 110, nowX = W / 2;
  const wave = [...Array(41)].map((_, i) => {
    const x = nowX - 90 + (i * 180) / 40;
    return `${i ? "L" : "M"}${x},${y - 34 + Math.sin(i / 2 + f / 5) * 10}`;
  }).join(" ");
  return (
    <svg width={W} height={H} style={{ overflow: "visible", opacity: k }}>
      <line x1={20} y1={y} x2={20 + (W - 40) * k} y2={y} stroke={C.ink} strokeWidth={6} strokeLinecap="round" />
      <polygon points={`${W - 10},${y} ${W - 34},${y - 14} ${W - 34},${y + 14}`} fill={C.ink} opacity={k} />
      <text x={30} y={y + 55} fontFamily={fontBody} fontWeight={700} fontSize={26} fill={C.sub}>o‘tgan</text>
      <text x={W - 120} y={y + 55} fontFamily={fontBody} fontWeight={700} fontSize={26} fill={C.sub}>kelajak</text>
      <circle cx={nowX} cy={y} r={16 + Math.sin(f / 6) * 3} fill={C.brand} />
      <text x={nowX - 45} y={y + 58} fontFamily={fontHead} fontWeight={900} fontSize={30} fill={C.brand}>HOZIR</text>
      {mode === "now" && <path d={wave} stroke={C.verb} strokeWidth={8} fill="none" strokeLinecap="round" />}
      {mode === "temporary" && (
        <g>
          <rect x={nowX - 200} y={y - 60} width={400} height={40} rx={20} fill={C.time} opacity={0.25} />
          <path d={wave.replace(/M[\d.]+/, (m) => m)} stroke={C.verb} strokeWidth={8} fill="none" strokeLinecap="round" />
          <text x={nowX - 120} y={y - 76} fontFamily={fontBody} fontWeight={800} fontSize={26} fill={C.time}>shu kunlarda / shu hafta</text>
        </g>
      )}
      {mode === "change" && (
        <g>
          <path d={`M${nowX - 220},${y - 10} Q${nowX},${y - 30} ${nowX + 200},${y - 95}`} stroke={C.verb} strokeWidth={10} fill="none" strokeLinecap="round"
            strokeDasharray={600} strokeDashoffset={600 * (1 - appear(f, at + 10, 40))} />
          <polygon points={`${nowX + 215},${y - 104} ${nowX + 182},${y - 104} ${nowX + 200},${y - 78}`} fill={C.verb} opacity={appear(f, at + 45, 8)} />
          <text x={nowX + 40} y={y - 110} fontFamily={fontBody} fontWeight={800} fontSize={26} fill={C.verb}>📈 o‘zgaryapti</text>
        </g>
      )}
    </svg>
  );
};

export const Use: React.FC<SceneProps> = ({ sc, tl, lesson }) => {
  const f = useCurrentFrame();
  const p = sc.props;
  const d = tl.dur * FPS;
  return (
    <AbsoluteFill>
      <Bg />
      <div style={{ position: "absolute", left: 70, top: 60, display: "flex", alignItems: "center", gap: 24 }}>
        <Pop at={0}><Pill bg={C.navy} size={40}>{p.n}-holat</Pill></Pop>
        <FadeUp at={6} dy={20}><div style={{ fontFamily: fontHead, fontWeight: 900, fontSize: 64, color: C.ink }}>{p.title}</div></FadeUp>
      </div>
      <FadeUp at={4} style={{ position: "absolute", left: 70, top: 190 }}>
        <KenBurns src={img(lesson, sc.img!)} dur={d} style={{ width: 860, height: 560, borderRadius: 36, boxShadow: shadow }} />
      </FadeUp>
      <div style={{ position: "absolute", left: 70, top: 790, width: 860, display: "flex", flexWrap: "wrap", gap: 16 }}>
        {p.chips.items.map((c: string, i: number) => (
          <Pop key={i} at={cueF(tl, p.chips.at) + 8 + i * 9}><Pill bg={C.time} size={36}>{c}</Pill></Pop>
        ))}
      </div>
      <div style={{ position: "absolute", left: 1000, top: 170, width: 860 }}>
        <Card style={{ padding: "20px 40px 10px" }}><Timeline mode={p.timeline} at={10} /></Card>
      </div>
      <div style={{ position: "absolute", left: 1000, top: 460, width: 860, display: "flex", flexDirection: "column", gap: 26 }}>
        {p.examples.map((e: any, i: number) => (
          <FadeUp key={i} at={cueF(tl, e.at)}>
            <Card style={{ padding: "26px 36px", borderLeft: `12px solid ${C.verb}` }}>
              <Sentence text={e.en} size={44} part={tl.parts[e.at]} />
              <Uz size={30} style={{ marginTop: 6, opacity: appear(f, cueF(tl, e.at + 1), 10) }}>{e.uz}</Uz>
            </Card>
          </FadeUp>
        ))}
      </div>
    </AbsoluteFill>
  );
};
