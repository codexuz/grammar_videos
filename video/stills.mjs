// node stills.mjs 001 [sceneId,...]  -> renders a "fully built" frame per scene (+ quiz mid-pause) into ../out/stills/NNN/
import { bundle } from "@remotion/bundler";
import { selectComposition, renderStill } from "@remotion/renderer";
import fs from "fs"; import path from "path";
const id = process.argv[2] || "001"; const only = process.argv[3]?.split(",");
const tl = JSON.parse(fs.readFileSync(`../lessons/${id}/timeline.json`, "utf8"));
const outDir = `../out/stills/${id}`; fs.mkdirSync(outDir, { recursive: true });
const serveUrl = await bundle({ entryPoint: path.resolve("src/index.ts") });
const comp = await selectComposition({ serveUrl, id: `Lesson${id}` });
const jobs = [];
for (const s of tl.scenes) {
  if (only && !only.includes(s.id)) continue;
  const end = Math.round((s.start + s.dur) * 30) - 12;
  jobs.push([s.id + "_end", end]);
  const pz = s.parts.find((p) => p.pause);
  if (pz) jobs.push([s.id + "_pause", Math.round((s.start + pz.start + 2) * 30)]);
  if (s.id === "story") jobs.push([s.id + "_mid", Math.round((s.start + s.parts[4].start + 1) * 30)]);
  if (s.id === "formula") jobs.push([s.id + "_mid", Math.round((s.start + s.parts[5].start + 2) * 30)]);
}
for (const [name, frame] of jobs) {
  await renderStill({ composition: comp, serveUrl, output: `${outDir}/${name}.jpg`, frame, imageFormat: "jpeg", jpegQuality: 80, scale: 0.5 });
  console.log("ok", name, frame);
}
