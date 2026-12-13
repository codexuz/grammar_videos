import React from "react";
import { AbsoluteFill, Audio, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import { SceneProps, ScScene, TlScene, cueF } from "./lib";
import { C, FPS, fontHead } from "./theme";
import { Hook, Section, Title } from "./scenes/Intro";
import { Story } from "./scenes/Story";
import { Use } from "./scenes/Use";
import { Formula, Forms, Mistakes, Spelling } from "./scenes/Grammar";
import { Quiz } from "./scenes/Quiz";
import { Outro, Recap } from "./scenes/End";

const MAP: Record<string, React.FC<SceneProps>> = {
  hook: Hook, title: Title, section: Section, story: Story, use: Use, formula: Formula,
  forms: Forms, spelling: Spelling, mistakes: Mistakes, quiz: Quiz, recap: Recap, outro: Outro,
};

const SceneWrap: React.FC<{ children: React.ReactNode; len: number }> = ({ children, len }) => {
  const f = useCurrentFrame();
  const op = interpolate(f, [0, 8, len - 6, len], [0, 1, 1, 0.0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return <AbsoluteFill style={{ opacity: op }}>{children}</AbsoluteFill>;
};

const Overlay: React.FC<{ lesson: any; tl: any; sceneIdx: (f: number) => number }> = ({ lesson, tl, sceneIdx }) => {
  const f = useCurrentFrame();
  const total = tl.total * FPS;
  const i = sceneIdx(f);
  const type = lesson.scenes[i]?.type;
  const chapters = lesson.scenes.map((s: any, k: number) => ({ s, t: tl.scenes[k] })).filter((x: any) => x.s.chapter);
  const showTag = !["hook", "title", "outro"].includes(type);
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      {showTag && (
        <div style={{ position: "absolute", left: 30, bottom: 26, fontFamily: fontHead, fontWeight: 800, fontSize: 22, color: "rgba(31,41,55,0.55)" }}>
          {lesson.lessonNo}-dars · {lesson.title}
        </div>
      )}
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 10, background: "rgba(31,41,55,0.08)" }}>
        <div style={{ width: `${(f / total) * 100}%`, height: "100%", background: `linear-gradient(90deg, ${C.brand}, ${C.brand2})` }} />
        {chapters.map((c: any, k: number) => (
          <div key={k} style={{ position: "absolute", left: `${(c.t.start * FPS / total) * 100}%`, top: 0, width: 4, height: 10, background: "#fff" }} />
        ))}
      </div>
    </AbsoluteFill>
  );
};

export const Lesson: React.FC<{ lesson: any; tl: any }> = ({ lesson, tl }) => {
  const scenes: { sc: ScScene; t: TlScene; from: number; len: number }[] = lesson.scenes.map((sc: ScScene, i: number) => {
    const t = tl.scenes[i];
    const from = Math.round(t.start * FPS);
    const next = tl.scenes[i + 1] ? Math.round(tl.scenes[i + 1].start * FPS) : Math.round(tl.total * FPS);
    return { sc, t, from, len: next - from };
  });
  const sceneIdx = (f: number) => {
    let k = 0;
    scenes.forEach((s, i) => f >= s.from && (k = i));
    return k;
  };
  // pause windows (global frames) for music swell
  const pauses: [number, number][] = [];
  scenes.forEach(({ t, from }) => t.parts.forEach((p) => p.pause && pauses.push([from + Math.round(p.start * FPS), from + Math.round((p.start + p.dur) * FPS)])));
  const musicVol = (f: number) => {
    const inP = pauses.some(([a, b]) => f >= a && f < b);
    return inP ? 0.13 : 0.055;
  };
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      {scenes.map(({ sc, t, from, len }, i) => {
        const Comp = MAP[sc.type];
        return (
          <Sequence key={sc.id} from={from} durationInFrames={len} name={sc.id}>
            <SceneWrap len={len}>{Comp ? <Comp sc={sc} tl={t} lesson={lesson} /> : null}</SceneWrap>
          </Sequence>
        );
      })}
      {/* narration */}
      {scenes.map(({ t, from }) =>
        t.parts.map((p, k) =>
          p.file ? (
            <Sequence key={`${t.id}-${k}`} from={from + Math.round(p.start * FPS)} durationInFrames={Math.ceil(p.dur * FPS) + 2} layout="none">
              <Audio src={staticFile(p.file)} volume={p.v === "uz" ? 1 : 0.95} />
            </Sequence>
          ) : null,
        ),
      )}
      {/* sfx */}
      {scenes.map(({ sc, t, from }, i) => (
        <React.Fragment key={`sfx-${i}`}>
          {i > 0 && (
            <Sequence from={from} durationInFrames={20} layout="none"><Audio src={staticFile("sfx/whoosh.mp3")} volume={0.25} /></Sequence>
          )}
          {t.parts.map((p, k) =>
            p.pause ? (
              <React.Fragment key={k}>
                {[...Array(Math.round(p.dur))].map((_, s) => (
                  <Sequence key={s} from={from + Math.round((p.start + s) * FPS)} durationInFrames={15} layout="none">
                    <Audio src={staticFile("sfx/tick.mp3")} volume={0.5} />
                  </Sequence>
                ))}
              </React.Fragment>
            ) : null,
          )}
          {sc.type === "quiz" && (
            <Sequence from={from + cueF(t, sc.props.reveal) - 6} durationInFrames={36} layout="none">
              <Audio src={staticFile("sfx/correct.mp3")} volume={0.4} />
            </Sequence>
          )}
        </React.Fragment>
      ))}
      <Audio src={staticFile("sfx/bed.mp3")} loop volume={musicVol} />
      <Overlay lesson={lesson} tl={tl} sceneIdx={sceneIdx} />
    </AbsoluteFill>
  );
};
