"""Build one unit of the grammar book: 16:9 PDF, scripts, YouTube notes and a ready LessonBoard file.

    python books/build.py 001            # everything
    python books/build.py 001 --preview  # also page PNGs and a contact sheet in build/

One source per unit: books/units/NNN/lesson.json (page content and the private script side by side).
Inline grammar marks: {s:ega} {a:yordamchi fe'l} {v:fe'l}{i:ing} {n:not} {t:vaqt} {x:tushadi} {d:ikkilanadi}
Needs: Chrome or Edge, and `pip install pymupdf pillow`.
"""
import html, json, re, shutil, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SVG = ROOT / "assets" / "svg"
# One lead colour per course section. None of them is a grammar colour.
LEADS = {
    "firuza": ("#08868E", "#DDF3F3"), "anor": ("#A3124A", "#FBE3EB"), "siyoh": ("#2B3A67", "#E4E8F4"),
    "zargarlik": ("#8A5A00", "#FFF0CC"), "archa": ("#2F5D50", "#E0EEE9"), "behi": ("#6B6A00", "#F4F3CC"),
    "binafsha": ("#6A2C70", "#F3E3F4"), "gisht": ("#8C3B1F", "#F9E6DE"),
}


def svg(name, cls=""):
    s = (SVG / f"{name}.svg").read_text(encoding="utf8").strip()
    return s.replace("<svg ", f'<svg class="{cls}" aria-hidden="true" ', 1)


def g(text):
    """Inline grammar marks to spans."""
    out = html.escape(text, quote=False)
    return re.sub(r"\{([a-z]):([^{}]*)\}", r'<b class="g-\1">\2</b>', out)


def plain(text):
    return re.sub(r"\{[a-z]:([^{}]*)\}", r"\1", text)


def blank(text):
    return g(text).replace("___", '<i class="gap"></i>')


def img(key, cls=""):
    return f'<img class="{cls}" src="../img/{key}.jpg" alt="">'


def h1(p):
    return f'<h1>{html.escape(p["title"], quote=False)}</h1>'


def tab(n):
    return f'<div class="tab">{n}-sinov</div>'


def pause():
    return f'<div class="pause">{svg("pause")}<span>Pauza qiling</span></div>'


def rows(items, cls=""):
    return f'<div class="rows {cls}">' + "".join(f"<div>{x}</div>" for x in items) + "</div>"


# ---- page templates -------------------------------------------------------------------------

def t_cover(p, d):
    """First page: the topic and the three characters, no lesson content."""
    return "drench lattice cover", (f'<div class="cv-tag">{p["tag"]}</div><h1 class="cv-h">{p["title"]}</h1><p class="cv-sub">{p["sub"]}</p>'
                                    f'<div class="cv-floor"></div><img class="cv-cast" src="../img/{p["img"]}.png" alt="">')


def t_hook(p, d):
    return "bleed", f'{img(p["img"], "full")}<div class="shout">{"<br>".join(p["title"])}</div>'


def t_title(p, d):
    lis = "".join(f'<li>{svg("star8")}<span>{x}</span></li>' for x in p.get("promise", []))
    return "drench lattice", (f'<div class="t-left"><h1>{p["title"].replace(" ", "<br>")}</h1><p>{p["sub"]}</p>{f"<ul>{lis}</ul>" if lis else ""}</div>'
                              f'<div class="arch">{img(p["img"])}</div>')


def t_quiz(p, d):
    """The break between the rules and the run of exercises."""
    lis = "".join(f'<li>{svg("star8")}<span>{x}</span></li>' for x in p["list"])
    return "drench lattice", f'<div class="t-left quiz"><h1>{p["title"]}</h1><ul>{lis}</ul></div><div class="arch">{img(p["img"])}</div>'


def t_dialogue(p, d):
    b = lambda s, c: f'<div class="bubble {c}"><q>{g(s["en"])}</q><span>{s["uz"]}</span></div>'
    return "", (h1(p) + img(p["left"]["img"], "dl") + b(p["left"], "bl") + img(p["right"]["img"], "dr") + b(p["right"], "br"))


def t_contrast(p, d):
    c = lambda s, k: f'<section class="{k}"><div class="pic">{img(s["img"])}</div><h2>{s["tag"]}</h2><q>{g(s["en"])}</q><span>{s["uz"]}</span></section>'
    return "split", h1(p) + c(p["left"], "cl") + c(p["right"], "cr")


def t_notice(p, d):
    return "", h1(p) + rows([f'{img(r["img"])}<q>{g(r["en"])}</q>' for r in p["rows"]], "notice")


def t_formula(p, d):
    """The rule on top, one real sentence word by word under it."""
    cols = "<em>+</em>".join(f'<div class="f-{b["k"]}"><section><q>{g(b["f"])}</q><span>{b["uz"]}</span></section><b>{g(b["en"])}</b></div>' for b in p["blocks"])
    return "", (h1(p) + f'<div class="formula">{cols}</div><p class="f-uz">{p["uz"]}</p>'
                f'<div class="map"><q>{g(p["map"]["en"])}</q><em>=</em><q>{g(p["map"]["uz"])}</q></div>')


def t_be(p, d):
    return "", h1(p) + '<div class="be">' + "".join(f'<div><section><q>{a}</q><span>{uz}</span></section>{svg("arrow-right")}<b>{b}</b></div>' for a, uz, b in p["rows"]) + "</div>"


def num(n, p):
    return f'<h1 class="numbered"><span class="n">{svg("star8")}<b>{n}</b></span>{p["title"]}</h1>'


def words(p):
    return '<div class="words">' + "".join(f"<span>{w}</span>" for w in p["words"]) + "</div>"


def t_when(p, d):
    """Overview of the uses before each one gets its own page."""
    return "", (h1(p) + f'<h2 class="when-sub">{p["sub"]}</h2><div class="when">' + "".join(
        f'<div>{img(k)}<i class="n">{svg("star8")}<b>{i}</b></i><h2>{name}</h2><span>{uz}</span><em>{en}</em></div>' for i, (k, name, uz, en) in enumerate(p["cards"], 1)) + "</div>")


def t_use(p, d):
    return "", (num(p["n"], p) + img(p["img"], "use-pic") + f'<div class="use-side">{svg("time-" + p["timeline"])}{words(p)}</div>'
                f'<div class="line"><q>{g(p["en"])}</q><span>{p["uz"]}</span></div>')


def t_use_wide(p, d):
    return "", (num(p["n"], p) + img(p["img"], "wide-pic") + f'<div class="wide-side">{words(p)}</div>'
                f'<div class="line low"><q>{g(p["en"])}</q><span>{p["uz"]}</span></div>')


def keyline(p):
    return '<div class="key">' + "".join(f'<span><b>{i}</b>{k}</span>' for i, k in enumerate(p["key"], 1)) + "</div>"


def t_sort(p, d):
    r = rows([f'<i class="ring"></i><q>{g(x)}</q>' for x in p["items"]], "sort")
    return "try", h1(p) + keyline(p) + img(p["img"], "corner") + f'<div class="panel p-sort">{tab(p["n"])}{r}</div>' + pause()


def t_sort_answers(p, d):
    q = d["by_n"][p["of"]]
    r = rows([f'<i class="ring on">{a}</i><div><q>{g(x)}</q><span>{w}</span></div>' for x, a, w in zip(q["items"], q["answers"], q["why"])], "sort")
    return "answer", f'<h1>Javoblar</h1>{keyline(q)}<div class="panel p-sort">{r}</div>'


def t_negative(p, d):
    sh = "".join(f'<div><span>{a}</span>{svg("arrow-right")}<b>{b}</b></div>' for a, b in p["short"])
    return "", h1(p) + f'<div class="big"><q>{g(p["en"])}</q><span>{p["uz"]}</span></div>{img(p["img"], "right-pic")}<div class="short">{sh}</div>'


def t_question(p, d):
    return "", (h1(p) + f'<div class="swap"><q>{g(p["from"])}</q><q>{g(p["to"])}</q></div>{img(p["img"], "right-pic q-pic")}'
                f'<div class="wh"><q>{g(p["wh"])}</q><span>{p["whUz"]}</span></div>')


def t_spelling(p, d):
    r = rows([f'<span>{x["rule"]}</span><q>{g(x["from"])}</q>{svg("arrow-right")}<q>{g(x["to"])}</q>' for x in p["rows"]], "spell")
    t = "".join(f'<div><q>{x["try"]}</q><i></i></div>' for x in p["rows"])
    return "", h1(p) + img(p["img"], "spell-pic") + r + f'<div class="tryit">{t}</div>'


def t_mistakes(p, d):
    r = rows([f'<b>{i}</b><q>{g(x)}</q>' for i, x in enumerate(p["items"], 1)], "err")
    return "try", h1(p) + f'<div class="panel p-err">{tab(p["n"])}{r}</div>{img(p["img"], "err-pic")}' + pause()


def t_mistakes_answers(p, d):
    q = d["by_n"][p["of"]]
    r = rows([f'{svg("tick", "ok")}<div><s>{g(a)}</s><q>{g(b)}</q></div><span>{w}</span>' for a, b, w in zip(q["items"], q["fixed"], q["why"])], "fixed")
    return "answer", f'<h1>Javoblar</h1><div class="panel p-fixed">{r}</div>'


def t_choice(p, d):
    r = rows([f'<b>{i}</b><q>{blank(x["q"])}</q><div class="opts">' + "".join(f'<span><i>{"ABC"[k]}</i>{o}</span>' for k, o in enumerate(x["o"])) + "</div>"
              for i, x in enumerate(p["items"], 1)], "choice")
    return "try", h1(p) + f'<div class="panel p-choice">{tab(p["n"])}{r}</div>' + pause()


def t_choice_answers(p, d):
    q = d["by_n"][p["of"]]
    r = rows([f'<b>{"ABC"[x["a"]]}</b><q>{g(x["q"]).replace("___", "<mark>" + x["o"][x["a"]] + "</mark>")}</q><span>{x["why"]}</span>' for x in q["items"]], "chosen")
    return "answer", f'<h1>Javoblar</h1><div class="panel p-fixed">{r}</div>'


def t_picture(p, d):
    m = "".join(f'<div class="spot" style="left:{s["x"]}%;top:{s["y"]}%">{svg("star8")}<b>{i}</b></div>' for i, s in enumerate(p["spots"], 1))
    return "bleed", f'{img(p["img"], "full")}{m}<h1 class="plate">{p["title"]}</h1>'


def t_picture_answers(p, d):
    q = d["by_n"][p["of"]]
    m = "".join(f'<div class="say" style="left:{s.get("lx", s["x"])}%;top:{s.get("ly", s["y"])}%"><b>{i}</b><q>{g(s["en"])}</q></div>' for i, s in enumerate(q["spots"], 1))
    return "bleed", f'{img(q["img"], "full")}{m}'


def t_translate(p, d):
    r = rows([f'<b>{i}</b><div><span>{x["uz"]}</span><i></i></div>' for i, x in enumerate(p["items"], 1)], "tr")
    return "try", h1(p) + f'<div class="panel p-tr">{tab(p["n"])}{r}</div>' + pause()


def t_translate_answers(p, d):
    q = d["by_n"][p["of"]]
    r = rows([f'<b>{i}</b><div><span>{x["uz"]}</span><q>{g(x["en"])}</q></div>' for i, x in enumerate(q["items"], 1)], "tr done")
    return "answer", f'<h1>Javoblar</h1><div class="panel p-fixed">{r}</div>'


def t_payoff(p, d):
    return "bleed", f'{img(p["img"], "full")}<div class="end"><h1>{p["title"]}</h1><q>{"<br>".join(p["lines"])}</q></div>'


def t_recap(p, d):
    f = "".join(f"<div><b>{a}</b><q>{g(b)}</q></div>" for a, b in p["forms"])
    be = "".join(f'<tr><td>{a}</td><td><b class="g-a">{b}</b></td></tr>' for a, b in p["be"])
    u = "".join(f"<li><b>{i}</b>{x}</li>" for i, x in enumerate(p["uses"], 1))
    sp = "".join(f"<span>{x}</span>" for x in p["spell"])
    return "", (f'<div class="r-forms">{f}</div><table class="r-be">{be}</table><ol class="r-uses">{u}</ol>'
                f'<div class="r-spell">{sp}</div>{img(p["img"], "r-pic")}<h1 class="r-h">{d["topic"]}</h1>')


def t_homework(p, d):
    r = "".join(f"<div><b>{a}</b><q>{b}</q><i></i></div>" for a, b in p["prompts"])
    return "", h1(p) + f'<div class="cbox"><h2>{svg("comment")}{p["task"]}</h2>{r}</div>{img(p["img"], "hw-pic")}'


def t_bye(p, d):
    """Last page: goodbye, one more sentence with the story's stork, and the subscribe bar."""
    return "", (f'<div class="bye"><h1>{p["title"]}</h1><q>{g(p["en"])}</q><span>{p["uz"]}</span></div>'
                f'{img(p["img"], "bye-pic")}<div class="nextbar">{p["bar"]}{svg("arrow-right")}</div>')


def t_next(p, d):
    b = lambda x: f'<div><q>{g(x["en"])}</q><span>{x["uz"]}</span></div>'
    return "", h1(p) + f'<div class="versus">{b(p["a"])}{b(p["b"])}</div>{img(p["img"], "nx-pic")}<div class="nextbar">{p["next"]}{svg("arrow-right")}</div>'


# ---- build ------------------------------------------------------------------------------------

def chrome():
    for c in (r"C:\Program Files\Google\Chrome\Application\chrome.exe", r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
              shutil.which("google-chrome"), shutil.which("chromium"), shutil.which("chrome")):
        if c and Path(c).exists():
            return c
    sys.exit("Chrome or Edge is needed to make the PDF.")


CHECK = """<script>window.addEventListener('load',async()=>{await document.fonts.ready;const bad=[];
for(const pg of document.querySelectorAll('.page')){const P=pg.getBoundingClientRect();
 for(const e of pg.querySelectorAll('h1,h2,q,span,li,td,b,text,mark,s,.tab')){if(!e.textContent.trim())continue;
  const r=document.createRange();r.selectNodeContents(e);const b=r.getBoundingClientRect();
  if(b.left<P.left+100||b.right>P.right-30||b.top<P.top+20||b.bottom>P.bottom-20)bad.push(pg.id+' outside: '+e.textContent.trim().slice(0,50));
  const pan=e.closest('.panel,.bubble,.cbox,.formula section,.say');if(pan&&!e.closest('.tab')){const q=pan.getBoundingClientRect();if(b.right>q.right-8||b.bottom>q.bottom-4)bad.push(pg.id+' spills: '+e.textContent.trim().slice(0,50));}
  if(e.ownerSVGElement===null||e.ownerSVGElement===undefined){const fs=parseFloat(getComputedStyle(e).fontSize);if(fs<34)bad.push(pg.id+' small '+fs+'px: '+e.textContent.trim().slice(0,30));}}
 const T=[...pg.querySelectorAll('h1,q,span,s,td,.tab')].filter(e=>e.textContent.trim()&&!e.querySelector('q,span,td'));
 const R=T.map(e=>{const r=document.createRange();r.selectNodeContents(e);return r.getBoundingClientRect()});
 for(let i=0;i<T.length;i++)for(let j=i+1;j<T.length;j++){if(T[i].contains(T[j])||T[j].contains(T[i]))continue;const a=R[i],b=R[j];
  const w=Math.min(a.right,b.right)-Math.max(a.left,b.left),h=Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);
  if(w>6&&h>Math.min(a.height,b.height)*.3)bad.push(pg.id+' overlap: '+T[i].textContent.trim().slice(0,24)+' / '+T[j].textContent.trim().slice(0,24));}}
for(const i of document.images)if(!i.naturalWidth)bad.push('missing image '+i.getAttribute('src'));
const o=document.createElement('pre');o.id='report';o.hidden=true;o.textContent=bad.join('\\n');document.body.append(o);});</script>"""


def page_html(d, check=False):
    n = len(d["pages"])
    lead, tint = LEADS[d["lead"]]
    out = []
    for i, p in enumerate(d["pages"], 1):
        cls, body = globals()["t_" + p["type"]](p, d)
        stars = "".join(f'<span class="{"now" if k == i else "done" if k < i else ""}">{svg("star8" if k <= i else "star8-line")}</span>' for k in range(1, n + 1))
        out.append(f'<section class="page {cls}" id="p{i}"><aside>{stars}</aside>{body}</section>')
    return (f'<!doctype html><html lang="uz"><meta charset="utf-8"><title>{d["topic"]}</title><link rel="stylesheet" href="../../../book.css">'
            f'<style>:root{{--lead:{lead};--tint:{tint}}}</style><body>{"".join(out)}{CHECK if check else ""}</body></html>')


def minutes(d):
    """Speaking time: about 115 words a minute plus every [KUTING n s] and [QALAM]."""
    starts, t = [], 0.0
    for p in d["pages"]:
        starts.append(t)
        txt = " ".join(p["script"])
        wait = sum(int(x) for x in re.findall(r"KUTING (\d+) (?:s|soniya)", txt)) + 2.5 * txt.count("[QALAM")
        t += len(re.sub(r"\[.*?\]|[▸—]", " ", txt).split()) / 115 * 60 + wait + 1.5
    return starts, t


def mmss(s):
    return f"{int(s) // 60}:{int(s) % 60:02d}"


def sound_sheet(unit, d, starts, problems):
    """Which sound goes where when the recording is edited. Every cue is tied to a line of the script."""
    snd = ROOT / "assets" / "sound"
    def ok(kind, name, i):
        if not (snd / kind / f"{name}.mp3").exists():
            problems.append(f"p{i} sound file missing: {kind}/{name}.mp3")
        return f"`{name}`"
    out = [f'# {unit}. {d["topic"]}: sounds for the edit', "",
           "Import `books/assets/sound/` into the video editor once. `bg/` goes on one audio track, `fx/` on another, your voice on a third.", "",
           "- **Background** files are already quiet. Start at 100% volume and lower them if your voice is soft. Fade in and out for 1 second where the background changes.",
           "- **Effects** are loud on purpose. Start at about 30% volume (-10 dB).",
           "- **countdown** files tick for the length of the pause and ring at the end. Put the start where you stop talking.",
           "- Times come from the script length. Your recording will differ, so follow the page number and the script line.", "",
           "## Background track", "", "| Pages | From | File |", "|---|---|---|"]
    runs = []
    for i, p in enumerate(d["pages"], 1):
        if runs and runs[-1][2] == p.get("bg"): runs[-1][1] = i
        else: runs.append([i, i, p.get("bg")])
    for a, z, name in runs:
        out.append(f'| {a if a == z else f"{a}–{z}"} | {mmss(starts[a - 1])} | {ok("bg", name, a) if name else "none: voice only"} |')
    out += ["", "## Effects track", "", "| Page | From | At this line | File |", "|---|---|---|---|"]
    for i, p in enumerate(d["pages"], 1):
        cues, fx = [], p.get("fx", [])
        for name, at in fx:
            if at == "start": cues.append((-1, "page appears", name)); continue
            hit = [k for k, x in enumerate(p["script"]) if x.startswith(at)]
            if not hit: problems.append(f"p{i} sound cue has no script line: {at}")
            cues += [(k, p["script"][k], name) for k in hit]
        if not any(c[0] == -1 for c in cues) and i > 1: cues.append((-1, "page appears", "page-turn"))
        taken = {c[0] for c in cues}
        for k, x in enumerate(p["script"]):
            for sec in re.findall(r"\[KUTING (\d+) (?:s|soniya)\]", x):
                if int(sec) >= 3: cues.append((k, x, f"countdown-{int(sec):02d}s"))
            if "[QALAM" in x and "[KUTING" not in x and k not in taken: cues.append((k, x, "pencil"))
        for n, (k, line, name) in enumerate(sorted(cues, key=lambda c: c[0])):
            out.append(f'| {i if n == 0 else ""} | {mmss(starts[i - 1]) if n == 0 else ""} | {line.replace("|", "/")} | {ok("fx", name, i)} |')
    return "\n".join(out) + "\n"


THUMB = """<!doctype html><html><meta charset="utf-8"><style>
@font-face { font-family: Gabarito; src: url(../../../assets/fonts/Gabarito.ttf); font-weight: 400 900; }
* { margin: 0; box-sizing: border-box; }
body { width: 1280px; height: 720px; overflow: hidden; position: relative; background: %(lead)s; font-family: Gabarito; }
body::before { content: ""; position: absolute; inset: 0; background: url(../../../assets/svg/panjara-white.svg) 0 0 / 150px; opacity: .13; }
.tag { position: absolute; left: 56px; top: 40px; background: #FFC933; color: #0B2E38; font: 800 40px/1 Gabarito; padding: 10px 24px 13px; border-radius: 20px; }
h1 { position: absolute; left: 50px; top: 98px; font: 900 122px/1 Gabarito; letter-spacing: -.03em; color: #fff; white-space: nowrap;
     text-shadow: 0 6px 0 #00000030; }
.floor { position: absolute; left: 640px; bottom: 0; width: 900px; height: 80px; transform: translateX(-50%%); background: radial-gradient(closest-side, #00000040, #0000); }
img { position: absolute; left: 640px; bottom: 16px; height: 488px; transform: translateX(-50%%); }
</style><body><div class="tag">%(tag)s</div><h1>%(title)s</h1><div class="floor"></div><img src="../img/%(img)s.png" alt=""></body></html>"""


def thumbnail(d, U, B, base, slug):
    """YouTube thumbnail, 1280x720, from the cover page."""
    p = next((p for p in d["pages"] if p["type"] == "cover"), None)
    if not p:
        return None
    (B / "thumb.html").write_text(THUMB % {"lead": LEADS[d["lead"]][0], "tag": p["tag"], "title": p["title"], "img": p["img"]}, encoding="utf8")
    out = U / f"{slug}-thumbnail.png"
    subprocess.run(base + ["--hide-scrollbars", "--window-size=1280,720", f"--screenshot={out}", (B / "thumb.html").as_uri()], capture_output=True, timeout=120, check=True)
    return out


def main():
    unit = sys.argv[1].zfill(3)
    U = ROOT / "units" / unit
    B = U / "build"
    B.mkdir(exist_ok=True)
    d = json.loads((U / "lesson.json").read_text(encoding="utf8"))
    d["by_n"] = {p["n"]: p for p in d["pages"] if "n" in p and p["type"] in ("sort", "mistakes", "choice", "picture", "translate")}
    slug = f'unit-{unit}-{re.sub(r"[^a-z0-9]+", "-", d["topic"].lower()).strip("-")}'

    (B / "book.html").write_text(page_html(d), encoding="utf8")
    (B / "check.html").write_text(page_html(d, True), encoding="utf8")
    base = [chrome(), "--headless=new", "--disable-gpu", "--no-first-run", f"--user-data-dir={B / 'chrome'}", "--allow-file-access-from-files", "--virtual-time-budget=20000"]
    dom = subprocess.run(base + ["--window-size=1920,1080", "--dump-dom", (B / "check.html").as_uri()], capture_output=True, timeout=180).stdout.decode("utf8", "replace")
    rep = re.search(r'<pre id="report"[^>]*>(.*?)</pre>', dom, re.S)
    problems = [x for x in html.unescape(rep.group(1)).split("\n") if x] if rep else ["layout check did not run"]
    pdf = U / f"{slug}.pdf"
    subprocess.run(base + ["--no-pdf-header-footer", f"--print-to-pdf={B / 'book.pdf'}", (B / "book.html").as_uri()], capture_output=True, timeout=180, check=True)
    # LessonBoard locks the PDF it has open: then the new book goes beside it as -2 and the lesson file points there
    for name in (f"{slug}.pdf", f"{slug}-2.pdf", f"{slug}-3.pdf"):
        try:
            shutil.copyfile(B / "book.pdf", U / name)
        except OSError:
            continue
        if name != pdf.name:
            print(f"{pdf.name} is open in another program, so this build is {name}")
        pdf = U / name
        break
    else:
        sys.exit("Every copy of the PDF is open in another program. Close the lesson there and build again.")
    for old in U.glob(f"{slug}-*.pdf"):
        if old != pdf:
            try: old.unlink()
            except OSError: pass

    import pymupdf
    doc = pymupdf.open(B / "book.pdf")
    if doc.page_count != len(d["pages"]):
        problems.append(f"PDF has {doc.page_count} pages, expected {len(d['pages'])}")
    sizes = {(round(x.rect.width), round(x.rect.height)) for x in doc}
    if sizes != {(1440, 810)}:
        problems.append(f"page sizes {sizes}")

    # the browser check sees the screen layout; compare the printed page too, where Chrome may split a box at the edge
    for i, (pg, p) in enumerate(zip(doc, d["pages"]), 1):
        for x0, y0, x1, y1, word, *_ in pg.get_text("words"):
            if y1 > 806 or x1 > 1428:
                problems.append(f"p{i} printed off the page: {word}")

    # private script, one part per page
    starts, total = minutes(d)
    md = [f'# {unit}. {d["topic"]} — video dars ssenariysi', "", f'Taxminiy davomiyligi: {mmss(total)} · {len(d["pages"])} bet · kitob: `{pdf.name}`', "",
          "`▸` inglizcha gap: sekin va aniq o‘qing. `[KUTING]` jim turing. `[QALAM]` shu paytda chizing.", ""]
    for i, (p, s) in enumerate(zip(d["pages"], starts), 1):
        md += [f'## {i}-bet · {p["label"]} · {mmss(s)}', "", *([f'**Ekrandagi topshiriq:** {p["pen"]}', ""] if p.get("pen") else [])] + [x + "  " for x in p["script"]] + [""]
    (U / "script.md").write_text("\n".join(md), encoding="utf8", newline="\n")

    (U / "sounds.md").write_text(sound_sheet(unit, d, starts, problems), encoding="utf8", newline="\n")

    y = d["youtube"]
    ch = [(0.0 if i == 0 else s, p["chapter"]) for i, (p, s) in enumerate(zip(d["pages"], starts)) if "chapter" in p]
    yt = [f"# {unit}. YouTube to‘plami", "", "## Sarlavha (bittasini tanlang)", ""] + [f"{i}. {t}" for i, t in enumerate(y["titles"], 1)]
    yt += ["", "## Muqova (thumbnail) matni", ""] + [f'- **{t["text"]}** · rasm `img/{t["image"]}.jpg` · {t["note"]}' for t in y["thumbnail"]]
    yt += ["", "## Tavsif", ""] + y["description"] + ["", "Bo‘limlar (yozib bo‘lgach, vaqtni haqiqiy videoga moslang):"] + [f"{mmss(s)} {c}" for s, c in ch]
    yt += ["", "## Birinchi izoh (qadab qo‘ying)", "", y["pinned"], "", "## Teglar", "", ", ".join(y["tags"]), ""]
    (U / "youtube.md").write_text("\n".join(yt), encoding="utf8", newline="\n")

    # LessonBoard file: PDF pages with each page's script in the private panel
    lesson = {"Version": 2, "LessonTitle": f'{d["unit"]}. {d["topic"]}', "PdfPath": str(pdf), "Pdfs": [{"Id": "book", "Path": str(pdf)}],
              "LowerThird": {"Visible": False, "Title": d["topic"], "Subtitle": f'{d["unit"]}-dars · {d["topicUz"]}', "AccentHex": LEADS[d["lead"]][0]},
              "Pages": [{"Kind": "pdf", "Label": f'{i}. {p["label"]}', "PdfId": "book", "PdfPageNumber": i, "Background": 0, "Items": [],
                         "SpeakerNotes": "\n\n".join(p["script"])} for i, p in enumerate(d["pages"], 1)], "ActivePage": 0}
    (U / f"{slug}.lesson.json").write_text(json.dumps(lesson, ensure_ascii=False, indent=2), encoding="utf8")

    long = [f"p{i} script line too long ({len(x)}): {x}" for i, p in enumerate(d["pages"], 1) for x in p["script"] if len(x) > 160]
    if "--preview" in sys.argv:
        from PIL import Image
        pv = B / "pages"
        shutil.rmtree(pv, ignore_errors=True)
        pv.mkdir()
        ims = []
        for i, pg in enumerate(doc, 1):
            f = pv / f"{i:02d}.png"
            pg.get_pixmap(matrix=pymupdf.Matrix(4 / 3, 4 / 3)).save(f)
            ims.append(Image.open(f).convert("RGB").resize((640, 360), Image.LANCZOS))
        sheet = Image.new("RGB", (4 * 650, -(-len(ims) // 4) * 370), "#666")
        for k, im in enumerate(ims):
            sheet.paste(im, (k % 4 * 650, k // 4 * 370))
        sheet.save(B / "contact.png")
    th = thumbnail(d, U, B, base, slug)
    shutil.rmtree(B / "chrome", ignore_errors=True)
    if th: print(f"{th.name}: 1280x720")
    print(f"{pdf.name}: {doc.page_count} pages, {pdf.stat().st_size / 1e6:.1f} MB, about {mmss(total)} of speech")
    print("\n".join(problems + long) or "layout check: clean")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf8")
    main()
