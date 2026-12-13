import React from "react";
import { AbsoluteFill, Img } from "remotion";
import { img } from "./lib";
import { C, KIND_COLOR, fontHead } from "./theme";

/** YouTube thumbnail 1280x720: character left, big bold title right. */
export const Thumb: React.FC<{ lesson: any }> = ({ lesson }) => {
  const words: string[] = lesson.title.toUpperCase().split(" ");
  return (
    <AbsoluteFill style={{ background: "linear-gradient(135deg,#FFC94D,#FF7A2F)" }}>
      <Img src={img(lesson, "thumb")} style={{ position: "absolute", left: -60, top: 0, width: 1340, height: 720, objectFit: "cover" }} />
      <div style={{ position: "absolute", right: 40, top: 70, width: 700, display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 10 }}>
        <div style={{ background: C.navy, color: "#fff", fontFamily: fontHead, fontWeight: 900, fontSize: 44, padding: "8px 26px", borderRadius: 16, transform: "rotate(-3deg)" }}>
          {lesson.lessonNo}-DARS
        </div>
        {words.map((w, i) => (
          <div key={i} style={{ fontFamily: fontHead, fontWeight: 900, fontSize: w.length > 8 ? 92 : 120, lineHeight: 1, color: i === 0 ? "#fff" : C.navy,
            WebkitTextStroke: i === 0 ? `14px ${C.navy}` : undefined, paintOrder: "stroke fill", textShadow: "0 8px 0 rgba(0,0,0,0.18)", textAlign: "right" } as any}>{w}</div>
        ))}
        <div style={{ marginTop: 18, background: "#fff", borderRadius: 22, padding: "12px 28px", fontFamily: fontHead, fontWeight: 900, fontSize: 54, boxShadow: "0 10px 0 rgba(0,0,0,0.15)" }}>
          {(lesson.thumb?.formula || []).map(([t, k]: string[], i: number) => <span key={i} style={{ color: KIND_COLOR[k] }}>{t}</span>)}
        </div>
        <div style={{ marginTop: 10, fontFamily: fontHead, fontWeight: 900, fontSize: 40, color: "#fff", background: C.neg, padding: "6px 20px", borderRadius: 14 }}>
          {lesson.thumb?.badge}
        </div>
      </div>
    </AbsoluteFill>
  );
};
