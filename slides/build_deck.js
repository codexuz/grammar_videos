// Builds an animated teacher deck (.pptx) from lessons/NNN/script.json.
// usage: node build_deck.js 001   ->  out/001_<slug>_slides.pptx
// Then:  python animate.py <deck>   (build.sh runs both)
const path = require("path");
const fs = require("fs");
const pptxgen = require("pptxgenjs");
const { icon } = require("./icons");
const { applyTheme } = require("./apply_theme");

const NO = process.argv[2] || "001";
const ROOT = path.resolve(__dirname, "..");
const L = JSON.parse(fs.readFileSync(path.join(ROOT, "lessons", NO, "script.json"), "utf8"));
const IMG = path.join(ROOT, "video", "public", "lessons", NO, "img");
const OUT = path.join(ROOT, "out", `${NO}_${L.title.toLowerCase().replace(/[^a-z]+/g, "_")}_slides.pptx`);

const THEME = {
  name: "Grammar Lessons",
  headFontFace: "Arial",
  bodyFontFace: "Calibri",
  colors: {
    dk1: "1F2937", lt1: "FFFFFF", dk2: "1E2A4A", lt2: "F3F4F6",
    accent1: "E8590C", // brand orange
    accent2: "2563EB", // subject (blue)
    accent3: "C2410C", // to be (amber-brown, readable on white)
    accent4: "059669", // verb + ing (green)
    accent5: "DC2626", // negative / wrong (red)
    accent6: "7C3AED", // time words (purple)
    hlink: "2563EB", folHlink: "7C3AED",
  },
};
const HEX = THEME.colors;
const MUTED = "6B7280";

const pres = new pptxgen();
pres.layout = "LAYOUT_WIDE"; // 13.333 x 7.5
pres.title = `${L.unit ? L.unit + " · " : ""}${L.title}`;
pres.author = "Grammar lessons";
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
const C = pres.SchemeColor;
// Sections are created the first time a slide asks for one.
const sections = new Set();
const _addSlide = pres.addSlide.bind(pres);
pres.addSlide = (o) => {
  if (o.sectionTitle && !sections.has(o.sectionTitle)) { pres.addSection({ title: o.sectionTitle }); sections.add(o.sectionTitle); }
  return _addSlide(o);
};

const KIND = { subj: C.accent2, aux: C.accent3, verb: C.accent4, ing: C.accent4, neg: C.accent5, time: C.accent6, plain: C.text1 };
const KIND_HEX = { subj: HEX.accent2, aux: HEX.accent3, verb: HEX.accent4, ing: HEX.accent4, neg: HEX.accent5, time: HEX.accent6 };
const KIND_LABEL = { subj: "Ega", aux: "to be", verb: "fe’l + ing" };

// The bottom-right corner (x > 11.0", y > 5.6") is kept empty on every content
// slide for the teacher's webcam bubble.
const FOOT = `${L.lessonNo}-dars · ${L.title}`;

pres.defineSlideMaster({
  title: "CONTENT",
  background: { color: C.background1 },
  objects: [
    { text: { text: FOOT, options: { x: 0.6, y: 6.95, w: 6, h: 0.3, fontSize: 11, color: MUTED, margin: 0 } } },
    { placeholder: { options: { name: "title", type: "title", x: 0.6, y: 0.4, w: 12.1, h: 0.85, fontSize: 34, bold: true, color: C.text1, align: "left", valign: "middle", margin: 0 }, text: "" } },
  ],
});
pres.defineSlideMaster({
  title: "DARK",
  background: { color: C.text2 },
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.8, y: 2.2, w: 11.7, h: 1.3, fontSize: 54, bold: true, color: C.background1, align: "left", valign: "middle", margin: 0 }, text: "" } },
    { placeholder: { options: { name: "body", type: "body", x: 0.8, y: 3.55, w: 11.7, h: 0.7, fontSize: 26, color: C.background2, align: "left", valign: "top", margin: 0 }, text: "" } },
  ],
});

pres.defineSlideMaster({
  title: "TITLE",
  background: { color: C.text2 },
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.8, y: 2.1, w: 6.4, h: 1.75, fontSize: 50, bold: true, color: C.background1, align: "left", valign: "middle", margin: 0 }, text: "" } },
    { placeholder: { options: { name: "body", type: "body", x: 0.8, y: 3.95, w: 6.4, h: 0.6, fontSize: 26, color: C.background2, align: "left", valign: "top", margin: 0 }, text: "" } },
  ],
});

// ---------- helpers ----------
const shadow = () => ({ type: "outer", color: "000000", opacity: 0.12, blur: 8, offset: 2, angle: 90 });
const img = (n) => path.join(IMG, `${n}.jpg`);
const stripEmoji = (s) => s.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/gu, "").trim();
const nm = (step, name) => `s${step || 0}_${name}`;

function card(slide, x, y, w, h, o = {}) {
  slide.addShape(pres.shapes.ROUNDED_RECTANGLE, {
    x, y, w, h, rectRadius: o.r ?? 0.14,
    fill: { color: o.fill ?? C.background1, transparency: o.transparency ?? 0 },
    line: o.line ? { color: o.line, width: o.lineW ?? 1.5 } : { color: C.background1, width: 0, transparency: 100 },
    shadow: o.noShadow ? undefined : shadow(),
    objectName: o.name,
  });
}

function chip(slide, text, x, y, o = {}) {
  const fs = o.fontSize ?? 16;
  const w = o.w ?? Math.max(0.6, text.length * fs * 0.0068 + 0.32);
  slide.addText(text, {
    shape: pres.shapes.ROUNDED_RECTANGLE, rectRadius: (o.h ?? 0.44) / 2, isTextBox: true,
    x, y, w, h: o.h ?? 0.44, fontSize: fs, bold: true, align: "center", valign: "middle", margin: 0,
    color: o.color ?? C.background1, fill: { color: o.fill ?? C.accent1, transparency: o.transparency ?? 0 },
    objectName: o.name,
  });
  return w;
}

async function iconCircle(slide, name, x, y, d, fill, o = {}) {
  slide.addShape(pres.shapes.OVAL, { x, y, w: d, h: d, fill: { color: fill }, line: { color: fill, width: 0 }, objectName: o.name ? o.name + "_bg" : undefined });
  const p = d * 0.27;
  slide.addImage({ data: await icon(name, "#FFFFFF"), x: x + p, y: y + p, w: d - 2 * p, h: d - 2 * p, objectName: o.name ? o.name + "_ic" : undefined, altText: o.alt ?? "" });
}

// Colour-code an English sentence: subject / to be / not / verb+ing / time words.
const AUX = new Set(["am", "is", "are", "isn’t", "aren’t", "isn't", "aren't"]);
const CONTR = /^(I|he|she|it|we|you|they)(['’](?:m|s|re))$/i;
const WH = new Set(["what", "where", "why", "who", "how", "when"]);
const TIME = ["right now", "at the moment", "this week", "these days", "this month", "now"];
function colorize(sent) {
  const toks = sent.split(" ");
  const core = (t) => t.toLowerCase().replace(/[.,!?]/g, "");
  const kinds = toks.map(() => "plain");
  let out = toks.map((t) => [t]);
  let aux = toks.findIndex((t) => AUX.has(core(t)) || CONTR.test(t.replace(/[.,!?]/g, "")));
  if (aux >= 0) {
    const m = toks[aux].replace(/[.,!?]/g, "").match(CONTR);
    if (m) out[aux] = [m[1], m[2] + toks[aux].slice(m[0].length)];
    const ing = toks.findIndex((t, i) => i > aux && /ing$/.test(core(t)) && core(t).length > 4);
    const question = aux === 0 || WH.has(core(toks[aux - 1] || ""));
    const subjFrom = question ? aux + 1 : (() => { let s = 0; toks.forEach((t, i) => { if (i < aux && /[!?]$/.test(t)) s = i + 1; }); return s; })();
    const subjTo = question ? (ing > 0 ? ing : toks.length) : aux;
    for (let i = subjFrom; i < subjTo; i++) if (core(toks[i]) !== "not") kinds[i] = "subj";
    kinds[aux] = m ? "contr" : "aux";
    toks.forEach((t, i) => { if (core(t) === "not") kinds[i] = "neg"; });
    if (ing > 0) kinds[ing] = "verb";
  }
  // time phrases
  const low = toks.map(core);
  for (const ph of TIME) {
    const p = ph.split(" ");
    for (let i = 0; i + p.length <= low.length; i++)
      if (p.every((w, j) => low[i + j] === w) && kinds.slice(i, i + p.length).every((k) => k === "plain")) for (let j = 0; j < p.length; j++) kinds[i + j] = "time";
  }
  const runs = [];
  toks.forEach((t, i) => {
    const k = kinds[i];
    const sep = i < toks.length - 1 ? " " : "";
    if (k === "contr") { runs.push([out[i][0], "subj"], [out[i][1] + sep, "aux"]); return; }
    if (k === "aux" && /n['’]t/.test(t)) { const s = t.search(/n['’]t/); runs.push([t.slice(0, s), "aux"], [t.slice(s) + sep, "neg"]); return; }
    runs.push([t + sep, k]);
  });
  return runs;
}
const runsToText = (runs, base = {}) =>
  runs.map(([t, k]) => ({ text: t, options: { ...base, color: KIND[k] ?? C.text1, bold: k !== "plain" ? true : base.bold } }));

function sentenceCard(slide, x, y, w, h, en, uz, o = {}) {
  card(slide, x, y, w, h, { name: o.name && o.name + "_card", fill: o.fill, transparency: o.transparency });
  const parts = [...runsToText(colorize(en), { fontSize: o.fontSize ?? 22, bold: true })];
  if (uz) parts.push({ text: "", options: { breakLine: true } }, { text: uz, options: { fontSize: o.uzSize ?? 15, italic: true, color: MUTED, bold: false } });
  slide.addText(parts, { x: x + 0.25, y, w: w - 0.5, h, valign: "middle", margin: 0, isTextBox: true, paraSpaceAfter: 2, objectName: o.name && o.name + "_txt" });
}

// Speaker notes: the narration becomes the teacher's script, with a
// "▶ KLIK" marker at each line that has a reveal on the slide.
function notes(slide, scene, steps, extra) {
  const clicks = [...new Set(steps.filter((s) => s > 0))].sort((a, b) => a - b);
  const lines = [];
  (scene.audio || []).forEach((a, i) => {
    const mark = clicks.includes(i) ? `▶ KLIK ${clicks.indexOf(i) + 1}: ` : "";
    if (a.pause) lines.push(`${mark}(${a.pause} soniya kuting — o‘quvchilar javob bersin)`);
    else if (a.v === "uz") lines.push(mark + a.t);
    else lines.push(`${mark}[EN${a.v !== "en" ? " — " + a.v : ""}] ${a.t}`);
  });
  if (extra) lines.push("", extra);
  slide.addNotes(lines.join("\n"));
}

// ---------- slide builders ----------
const B = {};

B.title = async (s) => {
  const p = s.props;
  const slide = pres.addSlide({ masterName: "TITLE", sectionTitle: "Kirish" });
  chip(slide, p.kicker.toUpperCase(), 0.8, 1.35, { fontSize: 18, h: 0.5 });
  slide.addText(p.title, { placeholder: "title" });
  slide.addText(p.sub, { placeholder: "body" });
  slide.addText(runsToText(colorize(p.pattern), { fontSize: 30, bold: true }).map((r) => ({ ...r, options: { ...r.options, color: r.options.color === C.text1 ? C.text1 : r.options.color } })), {
    shape: pres.shapes.ROUNDED_RECTANGLE, rectRadius: 0.35, x: 0.8, y: 4.85, w: 3.6, h: 0.8, fill: { color: C.background1 }, align: "center", valign: "middle", margin: 0, isTextBox: true,
  });
  slide.addImage({ path: img("hook"), x: 7.55, y: 1.35, w: 5.2, h: 2.925, altText: "Divanda telefon ko‘rayotgan qiz", sizing: { type: "cover", w: 5.2, h: 2.925 } });
  notes(slide, s, [], "Salomlashing, o‘zingizni tanishtiring. Mavzu nomini ekrandan o‘qing.");
};

B.hook = async (s) => {
  const p = s.props;
  const slide = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Kirish" });
  slide.addText(p.question, { placeholder: "title" });
  slide.addImage({ path: img("hook"), x: 0.6, y: 1.5, w: 6.3, h: 3.544, altText: "Telefon ko‘rayotgan qiz", rounding: false });
  // step 1: confirmation
  slide.addText([{ text: "✓  ", options: { bold: true } }, { text: p.confirm, options: { bold: true } }], {
    shape: pres.shapes.ROUNDED_RECTANGLE, rectRadius: 0.3, x: 7.3, y: 1.6, w: 5.4, h: 0.9, fill: { color: C.accent4 }, color: C.background1, fontSize: 20, valign: "middle", margin: [0, 18, 0, 18], isTextBox: true, objectName: nm(1, "confirm"),
  });
  // step 2: the English sentence
  sentenceCard(slide, 7.3, 2.85, 5.4, 1.45, p.answer.en, p.answer.uz, { name: nm(p.answer.at, "answer"), fontSize: 26 });
  // step 3: what is coming
  slide.addText("Bugun: 3 ta holat · formula · 10 ta mashq", { x: 7.3, y: 4.6, w: 5.4, h: 0.45, fontSize: 16, color: MUTED, margin: 0, isTextBox: true, objectName: nm(3, "agenda") });
  notes(slide, s, [1, p.answer.at, 3], "Avval o‘quvchilardan so‘rang: «Hozir nima qilyapsiz?» — javob kutib turing, keyin klik qiling.");
};

B.story = async (s) => {
  const p = s.props;
  const slide = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Hikoya" });
  slide.addText("Suhbatni tinglang", { placeholder: "title" });
  p.frames.forEach((f, i) =>
    slide.addImage({ path: img(f.img), x: 0.6, y: 1.45, w: 5.4, h: 3.038, altText: f.img.replace("story_", "Hikoya: "), objectName: nm(i === 0 ? 0 : f.at, f.img) }));
  const steps = p.frames.map((f) => f.at);
  const bh = 0.74, gap = 0.1;
  p.lines.forEach((l, i) => {
    const y = 1.35 + i * (bh + gap);
    const aziz = l.who === "Aziz";
    const x = 6.35;
    card(slide, x, y, 6.35, bh, { fill: aziz ? C.accent2 : C.accent1, transparency: 88, noShadow: true, name: nm(l.at, `line${i}_bg`), r: 0.2 });
    slide.addText([
      { text: l.who + ":  ", options: { bold: true, color: aziz ? C.accent2 : C.accent1, fontSize: 15 } },
      ...l.en.split(/(\b\w+ing\b)/).filter(Boolean).map((t) => ({ text: t, options: { fontSize: 16, bold: true, color: /ing$/.test(t) && t.length > 4 ? C.accent4 : C.text1 } })),
      { text: "", options: { breakLine: true } },
      { text: l.uz, options: { fontSize: 13, italic: true, color: MUTED } },
    ], { x: x + 0.2, y, w: 6.0, h: bh, valign: "middle", margin: 0, isTextBox: true, objectName: nm(l.at, `line${i}_txt`) });
    steps.push(l.at);
  });
  // notice: the -ing words
  const n = p.notice;
  slide.addText("E’tibor bering:", { x: 0.6, y: 4.75, w: 1.6, h: 0.5, fontSize: 16, bold: true, color: C.text1, margin: 0, valign: "middle", isTextBox: true, objectName: nm(n.at, "notice_lbl") });
  let cx = 2.2;
  n.words.forEach((w, i) => { cx += chip(slide, w, cx, 4.78, { fill: C.accent4, fontSize: 16, name: nm(n.at, `notice${i}`) }) + 0.15; });
  slide.addText("Harakat aynan hozir davom etyapti → Present Continuous", { x: 0.6, y: 5.35, w: 6.0, h: 0.4, fontSize: 15, italic: true, color: MUTED, margin: 0, isTextBox: true, objectName: nm(n.at, "notice_txt") });
  steps.push(n.at);
  notes(slide, s, steps, "Dialogni o‘zingiz rollarda o‘qing (Aziz / Madina ovozini o‘zgartiring) yoki o‘quvchilarga takrorlating.");
};

B.section = async (s) => {
  const p = s.props;
  const isPractice = s.id === "practice";
  const slide = pres.addSlide({ masterName: "DARK", sectionTitle: isPractice ? "Mashq" : "Qoida" });
  await iconCircle(slide, isPractice ? "FaBullseye" : "FaClock", 0.8, 0.9, 1.1, C.accent1);
  slide.addText(p.title, { placeholder: "title" });
  slide.addText(p.sub, { placeholder: "body" });
  if (!isPractice) {
    const uses = ["Aynan hozir", "Vaqtinchalik holat", "O‘zgarib borayotgan holat"];
    const ic = ["FaBolt", "FaCalendarAlt", "FaChartLine"];
    for (let i = 0; i < 3; i++) {
      const x = 0.8 + i * 3.9;
      await iconCircle(slide, ic[i], x, 4.7, 0.75, C.accent1);
      slide.addText(`${i + 1}. ${uses[i]}`, { x: x + 0.9, y: 4.7, w: 2.85, h: 0.75, fontSize: 18, bold: true, color: C.background1, valign: "middle", margin: 0, isTextBox: true });
    }
  } else {
    const tips = [["FaStopwatch", "Taymer tugaguncha o‘ylang"], ["FaCommentDots", "Javobni ovoz chiqarib ayting"], ["FaPencilAlt", "Daftarga yozib boring"]];
    for (let i = 0; i < 3; i++) {
      const x = 0.8 + i * 3.9;
      await iconCircle(slide, tips[i][0], x, 4.7, 0.75, C.accent1);
      slide.addText(tips[i][1], { x: x + 0.9, y: 4.7, w: 2.7, h: 0.75, fontSize: 18, bold: true, color: C.background1, valign: "middle", margin: 0, isTextBox: true });
    }
  }
  notes(slide, s, []);
};

async function timeline(slide, kind, x, y, w, step) {
  card(slide, x, y, w, 1.55, { name: nm(step, "tl_card") });
  const ly = y + 0.85, x0 = x + 0.4, x1 = x + w - 0.4, mid = (x0 + x1) / 2;
  slide.addShape(pres.shapes.LINE, { x: x0, y: ly, w: x1 - x0, h: 0, line: { color: C.text1, width: 2.5, endArrowType: "triangle" }, objectName: nm(step, "tl_line") });
  const lbl = (t, cx, o = {}) => slide.addText(t, { x: cx - 1.0, y: ly + 0.15, w: 2.0, h: 0.35, fontSize: 13, align: "center", margin: 0, color: o.color ?? MUTED, bold: !!o.bold, isTextBox: true, objectName: nm(step, "tl_" + t.slice(0, 4)) });
  lbl("o‘tgan", x0 + 0.5); lbl("HOZIR", mid, { color: C.accent1, bold: true }); lbl("kelajak", x1 - 0.5);
  if (kind === "temporary") {
    slide.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: mid - 1.3, y: ly - 0.22, w: 2.6, h: 0.44, rectRadius: 0.22, fill: { color: C.accent6, transparency: 75 }, line: { color: C.accent6, width: 1.5 }, objectName: nm(step, "tl_span") });
    slide.addText("shu hafta / shu kunlarda", { x: mid - 1.6, y: y + 0.12, w: 3.2, h: 0.35, fontSize: 13, bold: true, color: C.accent6, align: "center", margin: 0, isTextBox: true, objectName: nm(step, "tl_note") });
  }
  if (kind === "change") {
    slide.addShape(pres.shapes.LINE, { x: x0 + 1.0, y: y + 0.2, w: x1 - x0 - 1.6, h: ly - y - 0.35, flipV: true, line: { color: C.accent4, width: 3, endArrowType: "triangle" }, objectName: nm(step, "tl_rise") });
    slide.addText("o‘zgaryapti", { x: x1 - 2.3, y: y + 0.08, w: 1.6, h: 0.3, fontSize: 13, bold: true, color: C.accent4, margin: 0, isTextBox: true, objectName: nm(step, "tl_note") });
  }
  slide.addShape(pres.shapes.OVAL, { x: mid - 0.13, y: ly - 0.13, w: 0.26, h: 0.26, fill: { color: C.accent1 }, line: { color: C.background1, width: 2 }, objectName: nm(step, "tl_now") });
}

B.use = async (s) => {
  const p = s.props;
  const slide = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Qoida" });
  slide.addText([{ text: `${p.n}-holat:  `, options: { color: C.accent1 } }, { text: p.title }], { placeholder: "title" });
  const pic = { now: "use_now", temporary: "use_temp", change: "use_change" }[p.timeline];
  slide.addImage({ path: img(pic), x: 0.6, y: 1.45, w: 5.6, h: 3.15, altText: p.title });
  await timeline(slide, p.timeline, 6.6, 1.45, 6.1, 0);
  const steps = [];
  p.examples.forEach((e, i) => {
    sentenceCard(slide, 6.6, 3.15 + i * 1.2, 6.1, 1.05, e.en, e.uz, { name: nm(e.at, `ex${i}`) });
    steps.push(e.at);
  });
  slide.addText("Signal so‘zlar:", { x: 0.6, y: 5.75, w: 1.9, h: 0.44, fontSize: 16, bold: true, color: C.text1, margin: 0, valign: "middle", isTextBox: true, objectName: nm(p.chips.at, "sig_lbl") });
  let cx = 2.4;
  p.chips.items.forEach((t, i) => { cx += chip(slide, t, cx, 5.75, { fill: C.accent6, fontSize: 15, name: nm(p.chips.at, `sig${i}`) }) + 0.12; });
  steps.push(p.chips.at);
  notes(slide, s, steps, "Har bir misoldan keyin o‘quvchilardan o‘z misolini so‘rang.");
};

B.formula = async (s) => {
  const p = s.props;
  const slide = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Qoida" });
  slide.addText("Formula: gap qanday tuziladi?", { placeholder: "title" });
  const steps = [];
  const bw = 3.6, gap = 0.65;
  p.blocks.forEach((b, i) => {
    const x = 0.6 + i * (bw + gap);
    if (i > 0) slide.addText("+", { x: x - gap, y: 1.5, w: gap, h: 1.25, fontSize: 40, bold: true, color: MUTED, align: "center", valign: "middle", margin: 0, isTextBox: true, objectName: nm(b.at, `plus${i}`) });
    slide.addText([{ text: b.label, options: { fontSize: 28, bold: true, breakLine: true } }, { text: b.en, options: { fontSize: 15 } }], {
      shape: pres.shapes.ROUNDED_RECTANGLE, rectRadius: 0.18, x, y: 1.5, w: bw, h: 1.25, fill: { color: KIND[b.kind] }, color: C.background1, align: "center", valign: "middle", margin: 0, isTextBox: true, objectName: nm(b.at, `block${i}`),
    });
    steps.push(b.at);
  });
  // example sentence
  card(slide, 0.6, 3.15, 6.3, 1.25, { name: nm(p.example.at, "ex_card") });
  slide.addText(p.example.parts.map(([t, k], i) => ({ text: t + (k === "verb" || i === p.example.parts.length - 1 ? "" : " "), options: { color: KIND[k], bold: true, fontSize: 40, underline: k === "ing" ? { style: "heavy", color: HEX.accent4 } : undefined } })), {
    x: 0.85, y: 3.15, w: 5.8, h: 1.25, valign: "middle", margin: 0, isTextBox: true, objectName: nm(p.example.at, "ex_txt") });
  steps.push(p.example.at);
  // -ing = -yapti
  card(slide, 0.6, 4.6, 6.3, 0.85, { fill: C.accent4, transparency: 88, noShadow: true, name: nm(p.uzmap.at, "uz_card") });
  slide.addText([
    { text: p.uzmap.en, options: { bold: true, color: C.accent4 } }, { text: "  =  ", options: { color: MUTED } }, { text: p.uzmap.uz, options: { bold: true, color: C.text1 } },
    { text: "     -ing  ≈  -yapti / -yapman", options: { fontSize: 15, italic: true, color: MUTED } },
  ], { x: 0.85, y: 4.6, w: 5.8, h: 0.85, fontSize: 22, valign: "middle", margin: 0, isTextBox: true, objectName: nm(p.uzmap.at, "uz_txt") });
  steps.push(p.uzmap.at);
  // pronoun table
  const at = p.pronouns.at;
  card(slide, 7.3, 3.15, 5.4, 2.3, { name: nm(at, "pr_card") });
  slide.addText("Qaysi egaga qaysi to be?", { x: 7.55, y: 3.25, w: 5, h: 0.45, fontSize: 16, bold: true, color: MUTED, margin: 0, isTextBox: true, objectName: nm(at, "pr_head") });
  p.pronouns.rows.forEach(([who, be], i) => {
    const y = 3.8 + i * 0.52;
    slide.addText(who, { x: 7.55, y, w: 3.0, h: 0.45, fontSize: 22, bold: true, color: C.accent2, margin: 0, valign: "middle", isTextBox: true, objectName: nm(at, `pr${i}a`) });
    slide.addText("→", { x: 10.5, y, w: 0.5, h: 0.45, fontSize: 20, color: MUTED, margin: 0, valign: "middle", isTextBox: true, objectName: nm(at, `pr${i}b`) });
    slide.addText(be, { x: 11.1, y, w: 1.3, h: 0.45, fontSize: 24, bold: true, color: C.accent3, margin: 0, valign: "middle", isTextBox: true, objectName: nm(at, `pr${i}c`) });
  });
  steps.push(at);
  notes(slide, s, steps, "Formulani doskaga yozgandek, har blokni barmoq bilan ko‘rsating.");
};

B.forms = async (s) => {
  const p = s.props;
  const slide = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Qoida" });
  slide.addText("Darak · Inkor · So‘roq", { placeholder: "title" });
  const fill = { "+": C.accent4, "−": C.accent5, "?": C.accent2 };
  const steps = [];
  p.rows.forEach((r, i) => {
    const y = 1.45 + i * 1.15;
    const st = r.at === 0 ? 0 : r.at;
    card(slide, 0.6, y, 12.1, 0.98, { name: nm(st, `row${i}`) });
    slide.addText(r.sign, { shape: pres.shapes.OVAL, x: 0.8, y: y + 0.17, w: 0.64, h: 0.64, fill: { color: fill[r.sign] }, color: C.background1, fontSize: 28, bold: true, align: "center", valign: "middle", margin: 0, isTextBox: true, objectName: nm(st, `sign${i}`) });
    slide.addText(r.label, { x: 1.65, y, w: 1.6, h: 0.98, fontSize: 20, bold: true, color: MUTED, valign: "middle", margin: 0, isTextBox: true, objectName: nm(st, `lbl${i}`) });
    slide.addText(r.parts.map(([t, k], j) => ({ text: t + (j < r.parts.length - 1 && r.parts[j + 1][0] !== "?" ? " " : ""), options: { color: KIND[k] ?? C.text1, bold: true } })), {
      x: 3.3, y, w: 5.2, h: 0.98, fontSize: 34, valign: "middle", margin: 0, isTextBox: true, objectName: nm(st, `sent${i}`) });
    const rule = [`ega + am/is/are + fe’l-ing`, `am/is/are + not`, `to be ega oldiga chiqadi`][i];
    slide.addText(rule, { x: 8.6, y, w: 3.9, h: 0.98, fontSize: 16, italic: true, color: MUTED, valign: "middle", margin: 0, isTextBox: true, objectName: nm(st, `rule${i}`) });
    steps.push(st);
  });
  slide.addText("Qisqa shakllar:", { x: 0.6, y: 5.0, w: 2.0, h: 0.46, fontSize: 16, bold: true, color: C.text1, margin: 0, valign: "middle", isTextBox: true, objectName: nm(p.short.at, "short_lbl") });
  let cx = 2.6;
  p.short.items.forEach((t, i) => { cx += chip(slide, t, cx, 5.01, { fill: C.text2, fontSize: 17, name: nm(p.short.at, `short${i}`) }) + 0.12; });
  steps.push(p.short.at);
  notes(slide, s, steps);
};

B.spelling = async (s) => {
  const p = s.props;
  const slide = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Qoida" });
  slide.addText("-ing qo‘shish: 3 ta imlo qoidasi", { placeholder: "title" });
  const expl = ["Ko‘p fe’llarga shunchaki -ing qo‘shiladi", "Oxirdagi jim e tushib qoladi", "Qisqa fe’l: oxirgi undosh ikkilanadi"];
  const steps = [];
  for (let i = 0; i < p.rules.length; i++) {
    const r = p.rules[i];
    const x = 0.6 + i * 4.15;
    card(slide, x, 1.5, 3.8, 3.75, { name: nm(r.at, `c${i}`) });
    chip(slide, r.title, x + 0.3, 1.8, { fill: C.accent1, fontSize: 18, name: nm(r.at, `t${i}`), w: 2.0 });
    slide.addText(expl[i], { x: x + 0.3, y: 2.4, w: 3.2, h: 0.8, fontSize: 16, color: C.text1, valign: "top", margin: 0, isTextBox: true, objectName: nm(r.at, `e${i}`) });
    r.pairs.forEach(([a, b], j) => {
      const stem = b.replace(/ing$/, "");
      slide.addText([
        { text: a, options: { color: C.text1 } }, { text: "  →  ", options: { color: MUTED, bold: false } },
        { text: stem, options: { color: C.accent4 } }, { text: "ing", options: { color: C.accent4, underline: { style: "heavy", color: HEX.accent4 } } },
      ], { x: x + 0.3, y: 3.35 + j * 0.75, w: 3.3, h: 0.6, fontSize: 26, bold: true, valign: "middle", margin: 0, isTextBox: true, objectName: nm(r.at, `p${i}${j}`) });
    });
    steps.push(r.at);
  }
  notes(slide, s, steps, "Doskada yana bir nechta misol bering: swim → swimming, dance → dancing, read → reading.");
};

B.mistakes = async (s) => {
  const p = s.props;
  const slide = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Xatolar" });
  slide.addText("3 ta ko‘p uchraydigan xato", { placeholder: "title" });
  const steps = [];
  for (let i = 0; i < p.items.length; i++) {
    const m = p.items[i];
    const y = 1.45 + i * 1.3;
    card(slide, 0.6, y, 5.5, 1.1, { fill: C.accent5, transparency: 90, noShadow: true, name: nm(m.at, `w${i}_bg`) });
    await iconCircle(slide, "FaTimes", 0.8, y + 0.3, 0.5, C.accent5, { name: nm(m.at, `w${i}`) });
    slide.addText(m.wrong, { x: 1.45, y, w: 4.5, h: 1.1, fontSize: 19, bold: true, color: C.text1, strike: "sngStrike", valign: "middle", margin: 0, isTextBox: true, objectName: nm(m.at, `w${i}_txt`) });
    slide.addText("→", { x: 6.1, y, w: 0.5, h: 1.1, fontSize: 28, bold: true, color: MUTED, align: "center", valign: "middle", margin: 0, isTextBox: true, objectName: nm(m.fixAt, `arr${i}`) });
    card(slide, 6.6, y, 6.1, 1.1, { fill: C.accent4, transparency: 90, noShadow: true, name: nm(m.fixAt, `r${i}_bg`) });
    await iconCircle(slide, "FaCheck", 6.8, y + 0.3, 0.5, C.accent4, { name: nm(m.fixAt, `r${i}`) });
    slide.addText([...runsToText(colorize(m.right), { fontSize: 19, bold: true }), { text: "", options: { breakLine: true } }, { text: m.tip, options: { fontSize: 14, italic: true, color: MUTED } }], {
      x: 7.45, y, w: 5.1, h: 1.1, valign: "middle", margin: 0, isTextBox: true, objectName: nm(m.fixAt, `r${i}_txt`) });
    steps.push(m.at, m.fixAt);
  }
  notes(slide, s, steps, "Xatoli gapni ko‘rsatgach, klik qilishdan oldin o‘quvchilardan xatoni topishni so‘rang.");
};

// ---- quiz ----
function progress(slide, n, of) {
  for (let i = 0; i < of; i++)
    slide.addShape(pres.shapes.OVAL, { x: 3.4 + i * 0.26, y: 7.02, w: 0.17, h: 0.17, fill: { color: i < n - 1 ? C.accent4 : i === n - 1 ? C.accent1 : "D1D5DB" }, line: { color: C.background1, width: 0 } });
}
function timer(slide, secs, step) {
  slide.addText(`⏱  ${secs} s`, { x: 0.6, y: 4.5, w: 1.0, h: 0.3, fontSize: 14, bold: true, color: C.accent1, margin: 0, valign: "middle", isTextBox: true, objectName: nm(step, "timer_lbl") });
  slide.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 1.65, y: 4.57, w: 8.5, h: 0.16, rectRadius: 0.08, fill: { color: "E5E7EB" }, line: { color: "E5E7EB", width: 0 }, objectName: nm(step, "timer_track") });
  slide.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 1.65, y: 4.57, w: 8.5, h: 0.16, rectRadius: 0.08, fill: { color: C.accent1 }, line: { color: C.accent1, width: 0 }, objectName: `w${step}_${secs}_timer_bar` });
}
function answerCard(slide, en, expl, step, alt) {
  const parts = [...runsToText(colorize(en), { fontSize: 22, bold: true })];
  if (alt) parts.push({ text: `   (${alt})`, options: { fontSize: 15, color: MUTED } });
  parts.push({ text: "", options: { breakLine: true } }, { text: expl, options: { fontSize: 15, italic: true, color: MUTED } });
  card(slide, 0.6, 4.95, 9.6, 1.0, { fill: C.accent4, transparency: 90, noShadow: true, name: nm(step, "ans_bg") });
  slide.addText(parts, { x: 0.85, y: 4.95, w: 9.2, h: 1.0, valign: "middle", margin: 0, isTextBox: true, objectName: nm(step, "ans_txt") });
}

B.quiz = async (s) => {
  const p = s.props;
  const slide = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Mashq" });
  const audio = s.audio;
  const pauseIdx = audio.findIndex((a) => a.pause);
  const secs = audio[pauseIdx]?.pause ?? 5;
  const enIdx = audio.findIndex((a, i) => i > pauseIdx && a.v === "en");
  const explIdx = audio.findIndex((a, i) => i > enIdx && a.v === "uz");
  const expl = audio[explIdx]?.t ?? "";
  const answerEn = audio[enIdx].t;

  const instr = {
    options: "To‘g‘ri variantni tanlang", fill: "Fe’lni to‘g‘ri shaklga qo‘ying", error: "Xatoni toping",
    tiles: "So‘zlardan so‘roq gap tuzing", translate: "Ingliz tiliga tarjima qiling",
  };
  const type = p.options ? "options" : p.words ? "error" : p.tiles ? "tiles" : p.uz ? "translate" : "fill";
  slide.addText([{ text: `Mashq ${p.n}/${p.of}:  `, options: { color: C.accent1 } }, { text: instr[type] }], { placeholder: "title" });
  progress(slide, p.n, p.of);
  timer(slide, secs, pauseIdx);
  const steps = [pauseIdx, enIdx, explIdx];

  if (type === "options" || type === "fill") {
    card(slide, 0.6, 1.5, 12.1, 1.35);
    const segs = p.prompt.split(/(___|\([a-z]+\))/);
    slide.addText(segs.filter(Boolean).map((t) => ({ text: t === "___" ? " ________ " : t, options: { color: /^\(/.test(t) ? C.accent6 : C.text1, bold: true } })), {
      x: 0.9, y: 1.5, w: 11.5, h: 1.35, fontSize: 34, valign: "middle", margin: 0, isTextBox: true });
  }
  if (type === "options") {
    p.options.forEach((o, i) => {
      const x = 0.6 + i * 4.1;
      slide.addText([{ text: "ABC"[i] + "   ", options: { color: MUTED } }, { text: o, options: { color: C.text1 } }], {
        shape: pres.shapes.ROUNDED_RECTANGLE, rectRadius: 0.16, x, y: 3.15, w: 3.8, h: 1.0, fill: { color: C.background2 }, line: { color: "D1D5DB", width: 1 },
        fontSize: 26, bold: true, valign: "middle", margin: [0, 20, 0, 20], isTextBox: true });
    });
    const x = 0.6 + p.answer * 4.1;
    slide.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: x - 0.06, y: 3.09, w: 3.92, h: 1.12, rectRadius: 0.19, fill: { color: C.accent4, transparency: 85 }, line: { color: C.accent4, width: 3.5 }, objectName: nm(enIdx, "pick") });
    await iconCircle(slide, "FaCheck", x + 3.15, 3.35, 0.6, C.accent4, { name: nm(enIdx, "pick_ok") });
  }
  if (type === "fill") {
    slide.addText(p.answer, { shape: pres.shapes.ROUNDED_RECTANGLE, rectRadius: 0.25, x: 0.6, y: 3.2, w: 4.0, h: 0.9, fill: { color: C.accent4 }, color: C.background1, fontSize: 30, bold: true, align: "center", valign: "middle", margin: 0, isTextBox: true, objectName: nm(enIdx, "fillans") });
  }
  if (type === "error") {
    let x = 0.6;
    p.words.forEach((w, i) => {
      const wd = Math.max(0.85, w.length * 0.19 + 0.45);
      slide.addText(w, { shape: pres.shapes.ROUNDED_RECTANGLE, rectRadius: 0.14, x, y: 2.1, w: wd, h: 0.9, fill: { color: C.background2 }, line: { color: "D1D5DB", width: 1 }, fontSize: 28, bold: true, color: C.text1, align: "center", valign: "middle", margin: 0, isTextBox: true });
      if (i === p.errorIndex) {
        slide.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: x - 0.05, y: 2.05, w: wd + 0.1, h: 1.0, rectRadius: 0.16, fill: { color: C.accent5, transparency: 85 }, line: { color: C.accent5, width: 3.5 }, objectName: nm(enIdx, "err") });
        slide.addText(p.fix, { shape: pres.shapes.ROUNDED_RECTANGLE, rectRadius: 0.14, x: x - 0.2, y: 3.25, w: Math.max(wd + 0.4, p.fix.length * 0.24 + 0.7), h: 0.85, fill: { color: C.accent4 }, color: C.background1, fontSize: 28, bold: true, align: "center", valign: "middle", margin: 0, isTextBox: true, objectName: nm(enIdx, "fix") });
      }
      x += wd + 0.15;
    });
  }
  if (type === "tiles") {
    let x = 0.6;
    p.tiles.forEach((w) => {
      const wd = Math.max(0.85, w.length * 0.19 + 0.45);
      slide.addText(w, { shape: pres.shapes.ROUNDED_RECTANGLE, rectRadius: 0.14, x, y: 1.8, w: wd, h: 0.9, fill: { color: C.background2 }, line: { color: "D1D5DB", width: 1 }, fontSize: 28, bold: true, color: C.text1, align: "center", valign: "middle", margin: 0, isTextBox: true });
      if (w === p.extra) slide.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: x - 0.05, y: 1.75, w: wd + 0.1, h: 1.0, rectRadius: 0.16, fill: { color: C.accent5, transparency: 85 }, line: { color: C.accent5, width: 3.5 }, objectName: nm(enIdx, "extra") });
      x += wd + 0.15;
    });
    slide.addText("Bitta so‘z ortiqcha!", { x: 0.6, y: 2.95, w: 5, h: 0.4, fontSize: 16, italic: true, color: C.accent5, margin: 0, isTextBox: true });
  }
  if (type === "translate") {
    card(slide, 0.6, 1.5, 12.1, 1.35);
    slide.addText([{ text: "UZ   ", options: { color: MUTED, fontSize: 18 } }, { text: p.uz, options: { color: C.text1 } }], { x: 0.9, y: 1.5, w: 11.5, h: 1.35, fontSize: 34, bold: true, valign: "middle", margin: 0, isTextBox: true });
    slide.addText([{ text: "EN   ", options: { color: MUTED, fontSize: 18 } }, { text: "_ _ _ _ _ _ _ _ _ _ _ _", options: { color: "9CA3AF" } }], { x: 0.9, y: 3.1, w: 11.5, h: 0.9, fontSize: 30, bold: true, valign: "middle", margin: 0, isTextBox: true });
  }
  answerCard(slide, answerEn, expl, enIdx, type === "translate" ? p.alt : null);
  steps.push(explIdx);
  // the explanation shares the answer card, so notes mark only the timer and the answer
  notes(slide, s, [pauseIdx, enIdx], "KLIK 1 taymerni ishga tushiradi (u o‘zi to‘ladi). Javobni aytishdan oldin 1–2 o‘quvchidan so‘rang.");
};

B.recap = async (s) => {
  const slide = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Xulosa" });
  slide.addText("Xulosa: Present Continuous", { placeholder: "title" });
  // left: when
  card(slide, 0.6, 1.45, 5.0, 3.95);
  slide.addText("Qachon?", { x: 0.9, y: 1.6, w: 4, h: 0.5, fontSize: 22, bold: true, color: C.text2, margin: 0, isTextBox: true });
  const uses = [["FaBolt", "Aynan hozir", "now, at the moment"], ["FaCalendarAlt", "Vaqtinchalik", "this week, these days"], ["FaChartLine", "O‘zgarish", "getting, changing"]];
  for (let i = 0; i < 3; i++) {
    const y = 2.25 + i * 1.0;
    await iconCircle(slide, uses[i][0], 0.9, y + 0.08, 0.6, C.accent1);
    slide.addText([{ text: uses[i][1], options: { bold: true, fontSize: 18, color: C.text1, breakLine: true } }, { text: uses[i][2], options: { fontSize: 15, color: C.accent6, italic: true } }], { x: 1.7, y, w: 3.7, h: 0.8, valign: "middle", margin: 0, isTextBox: true });
  }
  // right: formula + forms
  card(slide, 6.0, 1.45, 6.7, 3.95);
  slide.addText("Formula", { x: 6.3, y: 1.6, w: 4, h: 0.5, fontSize: 22, bold: true, color: C.text2, margin: 0, isTextBox: true });
  let x = 6.3;
  [["Ega", "subj"], ["am / is / are", "aux"], ["fe’l + ing", "verb"]].forEach(([t, k], i) => {
    if (i) { slide.addText("+", { x, y: 2.2, w: 0.35, h: 0.6, fontSize: 24, bold: true, color: MUTED, align: "center", valign: "middle", margin: 0, isTextBox: true }); x += 0.35; }
    const w = [1.1, 2.1, 1.8][i];
    slide.addText(t, { shape: pres.shapes.ROUNDED_RECTANGLE, rectRadius: 0.12, x, y: 2.2, w, h: 0.6, fill: { color: KIND[k] }, color: C.background1, fontSize: 17, bold: true, align: "center", valign: "middle", margin: 0, isTextBox: true });
    x += w;
  });
  const rows = [["+", C.accent4, "He is reading."], ["−", C.accent5, "He isn’t reading."], ["?", C.accent2, "Is he reading?"]];
  rows.forEach(([sg, col, sent], i) => {
    const y = 3.05 + i * 0.75;
    slide.addText(sg, { shape: pres.shapes.OVAL, x: 6.3, y: y + 0.05, w: 0.5, h: 0.5, fill: { color: col }, color: C.background1, fontSize: 20, bold: true, align: "center", valign: "middle", margin: 0, isTextBox: true });
    slide.addText(runsToText(colorize(sent), { fontSize: 24, bold: true }), { x: 7.0, y, w: 5.5, h: 0.6, valign: "middle", margin: 0, isTextBox: true });
  });
  await iconCircle(slide, "FaCamera", 0.6, 5.62, 0.5, C.accent1);
  slide.addText("Bu sahifani skrinshot qilib oling!", { x: 1.25, y: 5.62, w: 6, h: 0.5, fontSize: 18, bold: true, color: C.accent1, valign: "middle", margin: 0, isTextBox: true });
  notes(slide, s, []);
};

B.outro = async (s) => {
  const p = s.props;
  const slide = pres.addSlide({ masterName: "DARK", sectionTitle: "Xulosa" });
  await iconCircle(slide, "FaPencilAlt", 0.8, 0.8, 1.0, C.accent1);
  slide.addText("Uyga vazifa", { x: 2.05, y: 0.8, w: 8, h: 1.0, fontSize: 44, bold: true, color: C.background1, valign: "middle", margin: 0, isTextBox: true });
  card(slide, 0.8, 2.15, 11.7, 1.9, { fill: C.background1 });
  slide.addText([
    { text: stripEmoji(p.task), options: { fontSize: 24, bold: true, color: C.text1, breakLine: true } },
    { text: "Namuna:  ", options: { fontSize: 18, color: MUTED } }, ...runsToText(colorize(p.example), { fontSize: 22, bold: true }),
  ], { x: 1.15, y: 2.15, w: 11.0, h: 1.9, valign: "middle", margin: 0, isTextBox: true, paraSpaceAfter: 8 });
  slide.addText([{ text: "Keyingi dars:  ", options: { color: C.background2 } }, { text: p.next, options: { bold: true, color: C.background1 } }], { x: 0.8, y: 4.55, w: 9, h: 0.6, fontSize: 26, valign: "middle", margin: 0, isTextBox: true });
  chip(slide, "Obuna bo‘ling!", 0.8, 5.45, { fill: C.accent5, fontSize: 20, h: 0.6, w: 2.8 });
  notes(slide, s, []);
};

(async () => {
  // the title slide opens the deck; the hook question follows it
  const scenes = [...L.scenes.filter((s) => s.type === "title"), ...L.scenes.filter((s) => s.type !== "title")];
  for (const s of scenes) {
    const fn = B[s.type];
    if (!fn) { console.warn("no builder for", s.type); continue; }
    await fn(s);
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  await pres.writeFile({ fileName: OUT });
  await applyTheme(OUT, THEME);
  console.log(OUT);
})();
