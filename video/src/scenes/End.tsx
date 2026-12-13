import React from "react";
import { AbsoluteFill, Img, interpolate, useCurrentFrame } from "remotion";
import { Bg, Card, FadeUp, Pill, Pop, SceneProps, Sentence, cueF, img, appear, usePop } from "../lib";
import { C, KIND_COLOR, FPS, fontBody, fontHead, shadow } from "../theme";

/** Recap: one-screen cheat sheet derived from the lesson's own scenes. */
export const Recap: React.FC<SceneProps> = ({ tl, lesson }) => {
  const f = useCurrentFrame();
  const uses = lesson.scenes.filter((s: any) => s.type === "use");
  const formula = lesson.scenes.find((s: any) => s.type === "formula");
  const forms = lesson.scenes.find((s: any) => s.type === "forms");
  const icons = ["⏱", "📅", "📈", "🔁", "✨"];
  const shot = cueF(tl, 2);
  const flash = f >= shot && f < shot + 8 ? 1 - (f - shot) / 8 : 0;
  const KC: Record<string, string> = { subj: C.subj, aux: C.aux, verb: C.verb };
  return (
    <AbsoluteFill>
      <Bg />
      <FadeUp at={0} dy={20} style={{ position: "absolute", left: 80, top: 50, display: "flex", alignItems: "center", gap: 24 }}>
        <Pill bg={C.brand} size={40}>📌 Xulosa</Pill>
        <span style={{ fontFamily: fontHead, fontWeight: 900, fontSize: 64, color: C.ink }}>{lesson.title}</span>
        <span style={{ fontFamily: fontBody, fontWeight: 700, fontSize: 40, color: C.sub }}>({lesson.pattern})</span>
      </FadeUp>
      <div style={{ position: "absolute", left: 80, right: 80, top: 170, bottom: 60, display: "grid", gridTemplateColumns: "1fr 1.25fr", gap: 36 }}>
        <FadeUp at={8}>
          <Card style={{ height: "100%", boxSizing: "border-box" }}>
            <div style={{ fontFamily: fontHead, fontWeight: 900, fontSize: 46, color: C.navy, marginBottom: 26 }}>Qachon?</div>
            {uses.map((u: any, i: number) => (
              <div key={i} style={{ marginBottom: 46, opacity: appear(f, 20 + i * 15, 10) }}>
                <div style={{ fontFamily: fontHead, fontWeight: 800, fontSize: 42, color: C.ink }}>{icons[i]} {u.props.title}</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 10 }}>
                  {u.props.chips.items.slice(0, 3).map((c: string, j: number) => <Pill key={j} bg={C.time} size={30}>{c}</Pill>)}
                </div>
              </div>
            ))}
          </Card>
        </FadeUp>
        <div style={{ display: "flex", flexDirection: "column", gap: 36 }}>
          <FadeUp at={30}>
            <Card>
              <div style={{ fontFamily: fontHead, fontWeight: 900, fontSize: 46, color: C.navy, marginBottom: 22 }}>Formula</div>
              <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
                {formula.props.blocks.map((b: any, i: number) => (
                  <React.Fragment key={i}>
                    {i > 0 && <span style={{ fontFamily: fontHead, fontWeight: 900, fontSize: 50, color: C.sub }}>+</span>}
                    <div style={{ background: KC[b.kind], color: "#fff", borderRadius: 20, padding: "16px 26px", fontFamily: fontHead, fontWeight: 900, fontSize: 40 }}>{b.label}</div>
                  </React.Fragment>
                ))}
              </div>
            </Card>
          </FadeUp>
          <FadeUp at={45} style={{ flex: 1 }}>
            <Card style={{ height: "100%", boxSizing: "border-box" }}>
              {forms.props.rows.map((r: any, i: number) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 26, marginBottom: 34 }}>
                  <div style={{ width: 70, height: 70, borderRadius: "50%", background: [C.ok, C.neg, C.subj][i], color: "#fff", fontFamily: fontHead, fontWeight: 900, fontSize: 50, display: "flex", alignItems: "center", justifyContent: "center" }}>{r.sign}</div>
                  <div style={{ fontFamily: fontHead, fontWeight: 900, fontSize: 66 }}>
                    {r.parts.map(([t, k]: string[], j: number) => <span key={j} style={{ color: KIND_COLOR[k] }}>{t}{r.parts[j + 1]?.[0] === "?" ? "" : " "}</span>)}
                  </div>
                </div>
              ))}
            </Card>
          </FadeUp>
        </div>
      </div>
      {f >= shot && (
        <Pop at={shot} style={{ position: "absolute", right: 120, bottom: 110 }}>
          <div style={{ transform: "rotate(6deg)" }}><Pill bg={C.neg} size={44}>📸 Skrinshot qiling!</Pill></div>
        </Pop>
      )}
      <AbsoluteFill style={{ background: "#fff", opacity: flash }} />
    </AbsoluteFill>
  );
};

export const Outro: React.FC<SceneProps> = ({ sc, tl, lesson }) => {
  const f = useCurrentFrame();
  const p = sc.props;
  const nextAt = cueF(tl, 1);
  const click = nextAt + 70;
  const pressed = f >= click && f < click + 8;
  const subbed = f >= click + 4;
  const cursor = interpolate(f, [nextAt + 30, click], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill>
      <Bg tint="#FFD9A8" />
      <FadeUp at={0} style={{ position: "absolute", left: -40, top: 60 }}>
        <Img src={img(lesson, "thumb")} style={{ width: 1100, height: 620, objectFit: "cover", borderRadius: 40, boxShadow: shadow, clipPath: "inset(0 25% 0 0 round 40px)" }} />
      </FadeUp>
      <div style={{ position: "absolute", left: 860, top: 80, width: 980, display: "flex", flexDirection: "column", gap: 30 }}>
        <Pop at={6}>
          <Card style={{ border: `5px solid ${C.brand2}` }}>
            <Pill bg={C.brand} size={34}>🏠 Uyga vazifa</Pill>
            <div style={{ fontFamily: fontHead, fontWeight: 800, fontSize: 46, color: C.ink, marginTop: 20, lineHeight: 1.25 }}>{p.task}</div>
            <div style={{ marginTop: 18, background: "#F7F2EA", borderRadius: 20, padding: "16px 24px" }}>
              <span style={{ fontFamily: fontBody, fontWeight: 700, fontSize: 28, color: C.sub }}>Namuna: </span>
              <Sentence text={p.example} size={38} style={{ display: "inline" }} />
            </div>
          </Card>
        </Pop>
        <FadeUp at={nextAt}>
          <Card style={{ display: "flex", alignItems: "center", gap: 24, padding: "28px 40px" }}>
            <span style={{ fontSize: 60 }}>⏭</span>
            <div>
              <div style={{ fontFamily: fontBody, fontWeight: 800, fontSize: 30, color: C.sub }}>Keyingi dars</div>
              <div style={{ fontFamily: fontHead, fontWeight: 900, fontSize: 52, color: C.ink }}>{p.next}</div>
            </div>
          </Card>
        </FadeUp>
      </div>
      {f >= nextAt + 10 && (
        <Pop at={nextAt + 10} style={{ position: "absolute", left: 260, top: 780 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 30 }}>
            <div style={{
              background: subbed ? "#9CA3AF" : "#FF0000", color: "#fff", borderRadius: 18, padding: "26px 50px", fontFamily: fontHead, fontWeight: 900, fontSize: 52,
              transform: `scale(${pressed ? 0.92 : 1})`, boxShadow: shadow,
            }}>{subbed ? "✓ OBUNA BO‘LINDI" : "OBUNA BO‘LING"}</div>
            <div style={{ fontSize: 80, transform: `rotate(${subbed ? Math.sin(f / 2) * 18 * Math.max(0, 1 - (f - click) / 40) : 0}deg)` }}>🔔</div>
            <div style={{ fontSize: 70 }}>👍</div>
          </div>
          <div style={{ position: "absolute", left: 330 + (1 - cursor) * 500, top: 60 + (1 - cursor) * 200, fontSize: 70, opacity: cursor > 0 ? 1 : 0 }}>👆</div>
        </Pop>
      )}
    </AbsoluteFill>
  );
};
