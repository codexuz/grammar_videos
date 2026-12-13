"""lessons/NNN -> out/NNN_youtube.md (title, description with chapters, tags) + out/NNN.srt"""
import json, sys, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent


def ts(t, srt=False):
    h, m, s = int(t // 3600), int(t % 3600 // 60), t % 60
    if srt:
        return f"{h:02d}:{m:02d}:{int(s):02d},{int((s % 1) * 1000):03d}"
    return f"{h}:{m:02d}:{int(s):02d}" if h else f"{m}:{int(s):02d}"


def chunks(words, text, maxw=9):
    """split a part's word timings into subtitle-sized chunks, preferring punctuation breaks"""
    if not words:
        return []
    out, cur = [], []
    for w in words:
        cur.append(w)
        if len(cur) >= maxw or (w[0][-1] in ".!?," and len(cur) >= 4):
            out.append(cur); cur = []
    if cur:
        if out and len(cur) < 3:
            out[-1].extend(cur)
        else:
            out.append(cur)
    return [(" ".join(x[0] for x in c), c[0][1], c[-1][2]) for c in out]


def main(unit):
    sc = json.loads((ROOT / "lessons" / unit / "script.json").read_text(encoding="utf-8"))
    tl = json.loads((ROOT / "lessons" / unit / "timeline.json").read_text(encoding="utf-8"))
    out = ROOT / "out"; out.mkdir(exist_ok=True)
    # chapters
    chaps = [(t["start"], s["chapter"]) for s, t in zip(sc["scenes"], tl["scenes"]) if s.get("chapter")]
    chaps[0] = (0, chaps[0][1])
    # srt
    cues = []
    for s, t in zip(sc["scenes"], tl["scenes"]):
        for a, p in zip(s["audio"], t["parts"]):
            if "pause" in a:
                cues.append((t["start"] + p["start"], t["start"] + p["start"] + p["dur"], "⏸ ..."))
                continue
            base = t["start"] + p["start"]
            for txt, st, en in chunks(p.get("words"), a["t"]):
                cues.append((base + st, base + en + 0.15, txt))
    srt = "\n".join(f"{i+1}\n{ts(a, True)} --> {ts(b, True)}\n{txt}\n" for i, (a, b, txt) in enumerate(cues))
    (out / f"{unit}.srt").write_text(srt, encoding="utf-8")

    n, title, sub = sc["lessonNo"], sc["title"], sc["subtitle"]
    quizzes = [s for s in sc["scenes"] if s["type"] == "quiz"]
    uses = [s["props"]["title"] for s in sc["scenes"] if s["type"] == "use"]
    md = f"""# YouTube package: lesson {n}

## Title (pick one)
1. {title} | {sub} — {n}-dars | Ingliz tili grammatikasi noldan
2. {title}: am/is/are + -ing — 8 daqiqada tushunib oling! ({n}-dars)
3. "Hozir nima qilyapsiz?" — {title} oson tushuntirish + {len(quizzes)} ta mashq

## Description
{title} ({sc['pattern']}): ingliz tilidagi eng ko‘p ishlatiladigan zamonlardan biri. Bu darsda:
""" + "".join(f"✅ {u}\n" for u in uses) + f"""✅ Gap tuzilishi: darak, inkor, so‘roq
✅ Ko‘p uchraydigan xatolar
✅ {len(quizzes)} ta interaktiv mashq: taymer bilan o‘zingizni sinang!

🏠 Uyga vazifa: izohlarda {title} da 3 ta gap yozing 👇

⏱ Bo‘limlar:
""" + "".join(f"{ts(a)} {c}\n" for a, c in chaps) + f"""
⏭ Keyingi dars: {sc['next']}

#inglizTili #englishgrammar #{title.replace(' ', '')} #ingliztilinioorganish #grammatika

## Tags
ingliz tili, ingliz tili grammatikasi, {title}, {title.lower()}, {sub.lower()}, ingliz tili noldan, english grammar uzbek, ingliz tili darslari, am is are, ing qo'shimchasi, ingliz tili o'rganish, grammar in use uzbek

## Files
- Video: out/{unit}_*.mp4
- Thumbnail: out/{unit}_thumb.png
- Subtitles (upload as Uzbek CC): out/{unit}.srt
"""
    (out / f"{unit}_youtube.md").write_text(md, encoding="utf-8")
    print(f"wrote out/{unit}_youtube.md and out/{unit}.srt ({len(cues)} cues)")


if __name__ == "__main__":
    main(sys.argv[1])
