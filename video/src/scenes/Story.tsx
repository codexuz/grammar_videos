import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { Bg, KenBurns, Pop, SceneProps, Sentence, cueF, img, appear } from "../lib";
import { C, FPS, fontBody, fontHead, shadow } from "../theme";

/** Story: illustration on the left, phone-chat transcript on the right, then a "notice" card. */
export const Story: React.FC<SceneProps> = ({ sc, tl, lesson }) => {
  const f = useCurrentFrame();
  const p = sc.props;
  const frames = p.frames as { at: number; img: string }[];
  const noticeAt = cueF(tl, p.notice.at);
  const notice = appear(f, noticeAt, 14);
  const lines = (p.lines as any[]).filter((l) => f >= cueF(tl, l.at));
  const visible = lines.slice(-4);
  const people = Array.from(new Set((p.lines as any[]).map((l) => l.who)));
  return (
    <AbsoluteFill>
      <Bg />
      {/* image stack */}
      <div style={{ position: "absolute", left: 70, top: 110, width: 1060, height: 860, borderRadius: 40, overflow: "hidden", boxShadow: shadow, background: "#000" }}>
        {frames.map((fr, i) => {
          const a = cueF(tl, fr.at);
          const next = frames[i + 1] ? cueF(tl, frames[i + 1].at) : 1e9;
          const op = i === 0 ? 1 : appear(f, a, 12);
          if (f >= next + 14) return null;
          return <KenBurns key={i} src={img(lesson, fr.img)} dur={(Math.min(next, tl.dur * FPS) - a) + 20} from={a} dir={i % 2 ? -1 : 1}
            style={{ position: "absolute", inset: 0, opacity: f < a ? 0 : op }} />;
        })}
        <div style={{ position: "absolute", left: 30, top: 30 }}>
          <span style={{ background: "rgba(0,0,0,0.55)", color: "#fff", fontFamily: fontHead, fontWeight: 800, fontSize: 28, padding: "10px 22px", borderRadius: 999 }}>📞 Telefon suhbati</span>
        </div>
      </div>
      {/* chat column */}
      <div style={{ position: "absolute", left: 1170, top: 110, width: 690, height: 860, display: "flex", flexDirection: "column", justifyContent: "flex-end", gap: 22 }}>
        {visible.map((l, i) => {
          const a = cueF(tl, l.at);
          const k = appear(f, a, 10);
          const left = l.who === people[0];
          const part = tl.parts[l.at];
          return (
            <div key={l.at} style={{ alignSelf: left ? "flex-start" : "flex-end", maxWidth: 600, opacity: k * (1 - notice * 0.6), transform: `translateY(${(1 - k) * 40}px) scale(${0.9 + 0.1 * k})` }}>
              <div style={{ fontFamily: fontHead, fontWeight: 800, fontSize: 24, color: left ? C.subj : C.brand, margin: left ? "0 0 6px 18px" : "0 18px 6px 0", textAlign: left ? "left" : "right" }}>{l.who}</div>
              <div style={{ background: left ? "#EAF2FF" : "#FFF1D6", borderRadius: 30, borderBottomLeftRadius: left ? 6 : 30, borderBottomRightRadius: left ? 30 : 6, padding: "20px 28px", boxShadow: "0 6px 16px rgba(0,0,0,0.06)" }}>
                <Sentence text={l.en} size={38} part={part} />
                <div style={{ fontFamily: fontBody, fontStyle: "italic", fontWeight: 600, fontSize: 25, color: C.sub, marginTop: 4 }}>{l.uz}</div>
              </div>
            </div>
          );
        })}
      </div>
      {/* notice card */}
      {f >= noticeAt && (
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", background: `rgba(255,247,236,${0.75 * notice})` }}>
          <div style={{ transform: `scale(${0.8 + 0.2 * notice})`, opacity: notice, background: "#fff", borderRadius: 44, padding: "50px 80px", boxShadow: shadow, textAlign: "center" }}>
            <div style={{ fontFamily: fontHead, fontWeight: 900, fontSize: 48, color: C.ink, marginBottom: 30 }}>👀 E’tibor bering!</div>
            <div style={{ display: "flex", gap: 40 }}>
              {p.notice.words.map((w: string, i: number) => (
                <Pop key={i} at={noticeAt + 30 + i * 22}>
                  <div style={{ fontFamily: fontHead, fontWeight: 900, fontSize: 84 }}>
                    <span style={{ color: C.verb }}>{w.slice(0, -3)}</span>
                    <span style={{ color: "#fff", background: C.ing, borderRadius: 16, padding: "0 12px", marginLeft: 4 }}>ing</span>
                  </div>
                </Pop>
              ))}
            </div>
            <Pop at={noticeAt + 110}>
              <div style={{ marginTop: 36, fontFamily: fontBody, fontWeight: 800, fontSize: 40, color: C.brand }}>= hozir davom etyapti ⏳</div>
            </Pop>
          </div>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};
