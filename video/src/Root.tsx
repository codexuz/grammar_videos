import React from "react";
import { Composition, Still } from "remotion";
import { Lesson } from "./Lesson";
import { Thumb } from "./Thumb";
import { LESSONS } from "./lessons";
import { FPS } from "./theme";

export const RemotionRoot: React.FC = () => (
  <>
    {LESSONS.map((l) => (
      <React.Fragment key={l.id}>
        <Composition id={`Lesson${l.id}`} component={Lesson as any} durationInFrames={Math.ceil(l.timeline.total * FPS)} fps={FPS} width={1920} height={1080}
          defaultProps={{ lesson: l.script, tl: l.timeline }} />
        <Still id={`Thumb${l.id}`} component={Thumb as any} width={1280} height={720} defaultProps={{ lesson: l.script }} />
      </React.Fragment>
    ))}
  </>
);
