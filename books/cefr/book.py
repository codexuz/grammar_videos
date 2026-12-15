"""Build one unit of the CEFR exam-track book (B1–C1): 16:9 PDF, script, YouTube notes and a LessonBoard file.

    python books/cefr/book.py 001            # everything
    python books/cefr/book.py 001 --preview  # also page PNGs and a contact sheet in build/

Source: books/cefr/units/NNN/lesson.json. No pictures and no characters: every page is type, tables and tasks.
Marks inside English sentences (they nest):
  {m:main clause}  {u:dependent clause}  {c:connector}  {p:,} punctuation to notice
  {s:subject}  {v:verb}  {k:key word}  {h:bold term}  {x:wrong, struck out}   ___ is a gap to fill
Needs Chrome or Edge, and `pip install pymupdf pillow`.
"""
import html, json, re, shutil, subprocess, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import build as kids  # chrome(), minutes(), mmss() are shared with the children's book

def icon(name, cls=""):
    """The children's book's hand-drawn icons."""
    return kids.svg({"check": "tick", "cross": "cross", "arrow": "arrow-right", "pause": "pause", "chat": "comment", "star": "star8"}[name], f"ic {cls}".strip())


def g(text):
    """Marks to spans, innermost first, so a clause can hold a subject and a verb."""
    out = html.escape(text, quote=False).replace("___", '<i class="gap"></i>')
    pat = re.compile(r"\{([a-z]):([^{}]*)\}")
    while pat.search(out):
        out = pat.sub(r'<b class="g-\1">\2</b>', out)
    return out


def esc(s):
    return html.escape(s, quote=False)


def levels(ls):
    return '<span class="lv">' + "".join(f'<b class="lv-{x.lower()}">{x}</b>' for x in ls) + "</span>"


def head(p):
    lv = levels(p["level"]) if p.get("level") else ""
    return f'<header><h1>{esc(p["title"])}</h1>{lv}</header>'


def star(n, cls="n"):
    """A number on the yellow eight-point star."""
    return f'<i class="{cls}">{icon("star")}<b>{n}</b></i>'


def ex(e, cls="ex"):
    """An English example with its Uzbek meaning under it."""
    uz = f'<span>{esc(e["uz"])}</span>' if e.get("uz") else ""
    return f'<div class="{cls}"><q>{g(e["en"])}</q>{uz}</div>'


def note(text):
    return f'<p class="note">{icon("star")}<span>{esc(text)}</span></p>' if text else ""


def pause():
    return f'<div class="pause">{icon("pause")}<span>Pauza qiling</span></div>'


# ---- page templates: the shapes of the children's book, without pictures ---------------------

def t_cover(p, d):
    out = "".join(f'<li>{icon("star")}<span>{esc(x)}</span></li>' for x in p["outcomes"])
    # the arch is narrow: a long word gets a smaller size so it stays on one line
    words = "".join(f'<q style="font-size:{min(92, 92 * 9 // max(len(plain(w)), 1))}px">{g(w)}</q>' for w in p["words"])
    return "drench lattice cover", (f'<div class="t-left"><div class="c-unit">{int(d["unit"])}-dars{levels(d["levels"])}</div>'
                                    f'<h1>{esc(d["topic"])}</h1><p>{esc(d["topicUz"])}</p><ul>{out}</ul></div>'
                                    f'<div class="arch"><div class="words">{words}</div></div>')


def t_compare(p, d):
    """Two versions of the same text: plain on the left, on the lead colour on the right."""
    col = lambda c, k: f'<section class="{k}"><h2>{esc(c["label"])}</h2><q>{g(c["en"])}</q></section>'
    return "split", head(p) + f'<div class="cmp">{col(p["left"], "weak")}{col(p["right"], "strong")}</div>{note(p.get("note"))}'


def t_define(p, d):
    rows = "".join(f'<div class="{"ok" if r["ok"] else "no"}">{icon("check" if r["ok"] else "cross")}<q>{g(r["en"])}</q><span>{esc(r["why"])}</span></div>' for r in p["rows"])
    return "", head(p) + f'<div class="def"><q>{g(p["rule"])}</q><span>{esc(p["ruleUz"])}</span></div><div class="checks">{rows}</div>'


def t_types(p, d):
    cards = "".join(f'<section>{star(i)}<h2>{esc(c["name"])}</h2><span class="uz">{esc(c["uz"])}</span><div class="pat">{g(c["pattern"])}</div><q>{g(c["en"])}</q></section>'
                    for i, c in enumerate(p["cards"], 1))
    return "", head(p) + f'<div class="types">{cards}</div>'


def t_rule(p, d):
    pts = "".join(f'<li>{icon("star")}<span>{esc(x)}</span></li>' for x in p.get("points", []))
    exs = "".join(ex(e) for e in p["examples"])
    return "", head(p) + f'<div class="pat big">{g(p["pattern"])}</div>' + (f'<ul class="pts">{pts}</ul>' if pts else "") + f'<div class="exs">{exs}</div>'


def t_table(p, d):
    th = "".join(f"<th>{esc(x)}</th>" for x in p["cols"])
    tr = "".join("<tr>" + "".join(f"<td>{g(x)}</td>" for x in r) + "</tr>" for r in p["rows"])
    return "", head(p) + f'<table class="tb n{len(p["cols"])}"><thead><tr>{th}</tr></thead><tbody>{tr}</tbody></table>{note(p.get("note"))}'


def t_mistakes(p, d):
    rows = "".join(f'<div>{icon("cross", "mk")}<q class="bad">{g(r["bad"])}</q>{icon("check", "mk ok")}<q>{g(r["good"])}</q><span>{esc(r["why"])}</span></div>' for r in p["rows"])
    return "", head(p) + f'<div class="mist">{rows}</div>'


def t_ladder(p, d):
    rows = "".join(f'<div><b class="lv-{r["lv"].lower()}">{r["lv"]}</b><q>{g(r["en"])}</q><span>{esc(r["how"])}</span></div>' for r in p["rows"])
    return "", head(p) + f'<div class="ladder">{rows}</div>'


def fill(text, gap, answer, wrap=lambda w: w):
    """Put the answer into the gaps; "do / think" fills two gaps one word each."""
    parts = answer.split(" / ") if text.count(gap) > 1 and " / " in answer else [answer] * text.count(gap)
    for w in parts:
        text = text.replace(gap, wrap(w), 1)
    return text


def item(kind, i, x, solved=False, demo=False):
    """One exercise line. demo: the worked example a grammar book puts first."""
    n = f'<b class="no">{"Misol" if demo else i}</b>'
    cls = "it demo" if demo else "it"
    if kind == "classify":
        a = f'<i class="ring on">{x["a"]}</i>' if solved else '<i class="ring"></i>'
        why = f'<span>{esc(x["why"])}</span>' if solved and not demo and x.get("why") else ""
        return f'<div class="{cls}">{n if demo else ""}{a}<div><q>{g(x["en"])}</q>{why}</div></div>'
    if kind == "gap":
        q = fill(g(x["en"]), '<i class="gap"></i>', x["a"], lambda w: f'<mark>{esc(w)}</mark>') if solved else g(x["en"])
        why = f'<span>{esc(x["why"])}</span>' if solved and not demo and x.get("why") else ""
        return f'<div class="{cls}">{n}<div><q>{q}</q>{why}</div></div>'
    if kind == "punct":
        q = g(x["en"]) if solved else g(re.sub(r"\{p:[^{}]*\}", "", x["en"]))
        why = f'<span>{esc(x["why"])}</span>' if solved and not demo and x.get("why") else ""
        return f'<div class="{cls}">{n}<div><q>{q}</q>{why}</div></div>'
    if kind == "error":
        if solved:
            why = f'<span>{esc(x["why"])}</span>' if x.get("why") and not demo else ""
            return f'<div class="{cls}">{n if demo else icon("check", "okb")}<div><s>{g(x["en"])}</s><q>{g(x["fix"])}</q>{why}</div></div>'
        return f'<div class="{cls}">{n}<div><q>{g(x["en"])}</q></div></div>'
    if kind == "join":
        body = f'<q>{g(x["fix"])}</q>' if solved else '<i class="line"></i>'
        return f'<div class="{cls}">{n}<div><span class="src">{g(x["en"])}</span><div class="key"><b>{esc(x["word"])}</b>{body}</div></div></div>'
    raise ValueError(kind)


def keyline(p):
    return '<div class="keyline">' + "".join(f'<span><b>{k}</b>{esc(v)}</span>' for k, v in p["key"]) + "</div>" if p.get("key") else ""


def t_task(p, d):
    """A numbered exercise: directions, the worked example, then the items."""
    bank = f'<div class="bank">{"".join(f"<b>{esc(w)}</b>" for w in p["bank"])}</div>' if p.get("bank") else ""
    demo = item(p["kind"], 0, p["example"], True, True) if p.get("example") else ""
    its = demo + "".join(item(p["kind"], i, x) for i, x in enumerate(p["items"], 1))
    ref = f' <em>({esc(p["ref"])})</em>' if p.get("ref") else ""
    return "try", (f'{head(p)}<p class="instr">{esc(p["instr"])}{ref}</p>{keyline(p)}{bank}'
                   f'<div class="panel"><div class="tab">{p["n"]}-mashq</div><div class="items k-{p["kind"]}">{its}</div></div>{pause()}')


def t_answers(p, d):
    q = d["by_n"][p["of"]]
    its = "".join(item(q["kind"], i, x, True) for i, x in enumerate(q["items"], 1))
    return "answer", f'<header><h1>{q["n"]}-mashq: javoblar</h1></header>{keyline(q)}<div class="panel"><div class="items k-{q["kind"]} solved">{its}</div></div>'


def t_chart(p, d):
    """A grammar chart as in a reference grammar: lettered examples on the left, the explanation beside them.
    An example that starts with ! is wrong and gets a cross."""
    rows, k = [], 0
    for r in p["rows"]:
        exs = ""
        for e in r["ex"]:
            bad = e.startswith("!")
            exs += f'<p class="e{" bad" if bad else ""}"><i>({"abcdefghijklmnop"[k]})</i>{icon("cross", "x") if bad else ""}<q>{g(e.lstrip("!"))}</q></p>'
            k += 1
        rows.append(f'<div class="row"><div class="cx">{exs}</div><div class="cn">{g(r["note"])}</div></div>')
    return "", head(p) + f'<div class="chart"><div class="tab">Jadval {esc(p["n"])}</div>{"".join(rows)}</div>'


def t_recap(p, d):
    rows = "".join(f'<div>{star(i)}<h2>{esc(r[0])}</h2><span>{g(r[1])}</span><q>{g(r[2])}</q></div>' for i, r in enumerate(p["rows"], 1))
    return "", head(p) + f'<div class="recap">{rows}</div>'


def t_homework(p, d):
    rows = "".join(f'<div><b>{esc(a)}</b><i class="line"></i></div>' for a in p["prompts"])
    return "", (head(p) + f'<div class="cbox"><h2>{icon("chat")}<span>{esc(p["task"])}</span></h2>{rows}</div>'
                + (f'<div class="nextbar"><span>Keyingi dars: {esc(p["next"])}</span>{icon("arrow")}</div>' if p.get("next") else ""))


# ---- build ------------------------------------------------------------------------------------

CHECK = kids.CHECK


def page_html(d, check=False):
    n = len(d["pages"])
    lead, tint = kids.LEADS[d["lead"]]
    out = []
    for i, p in enumerate(d["pages"], 1):
        cls, body = globals()["t_" + p["type"]](p, d)
        stars = "".join(f'<span class="{"now" if k == i else "done" if k < i else ""}">{kids.svg("star8" if k <= i else "star8-line")}</span>' for k in range(1, n + 1))
        out.append(f'<section class="page {cls}" id="p{i}"><aside>{stars}</aside>{body}</section>')
    return (f'<!doctype html><html lang="uz"><meta charset="utf-8"><title>{esc(d["topic"])}</title><link rel="stylesheet" href="../../../cefr.css">'
            f'<style>:root{{--lead:{lead};--tint:{tint}}}</style><body>{"".join(out)}{CHECK if check else ""}</body></html>')


def plain(t):
    """Text without grammar marks, for the speech script."""
    while re.search(r"\{[a-z]:[^{}]*\}", t):
        t = re.sub(r"\{[a-z]:([^{}]*)\}", r"\1", t)
    return t.lstrip("!")


def solved_text(kind, x):
    if kind == "gap":
        return re.sub(r" \([^)]*\)", "", fill(plain(x["en"]), "___", x["a"]))  # the (verb) hint is not read out
    if kind in ("error", "join"):
        return plain(x["fix"])
    if kind == "classify":
        return f'{plain(x["en"])} — {x["a"]}'
    return plain(x["en"])


def defaults(d):
    """Exercises and their answers rarely need hand-written speech: fill what a unit leaves out."""
    for p in d["pages"]:
        t = p["type"]
        if t == "task":
            p.setdefault("label", f'{p["n"]}-mashq')
            p.setdefault("chapter", f'{p["n"]}-mashq')
            p.setdefault("pen", "Birinchi bandni birga bajaring.")
            ex = p.get("example")
            p.setdefault("script", [f'{p["n"]}-mashq. {p["instr"]}']
                         + ([f'Misol: ▸ {solved_text(p["kind"], ex)}'] if ex else [])
                         + ([p["tip"]] if p.get("tip") else []) + ["Videoni to‘xtating va bajaring. [KUTING 5 s]"])
        elif t == "answers":
            q = d["by_n"][p["of"]]
            p.setdefault("label", f'{q["n"]}-mashq javoblari')
            p.setdefault("pen", "To‘g‘ri javoblarga belgi qo‘ying.")
            p.setdefault("script", ["Javoblar."] + [f'▸ {solved_text(q["kind"], x)}' + (f' {x["why"]}' if x.get("why") else "") for x in q["items"]])
        elif t == "chart":
            p.setdefault("label", f'Jadval {p["n"]}: {plain(p["title"])}')
            p.setdefault("pen", "Har bir misolda asosiy so‘zni aylana bilan belgilang.")


def main():
    unit = sys.argv[1].zfill(3)
    U = HERE / "units" / unit
    B = U / "build"
    B.mkdir(exist_ok=True)
    d = json.loads((U / "lesson.json").read_text(encoding="utf8"))
    d["unit"] = unit
    d["by_n"] = {p["n"]: p for p in d["pages"] if p["type"] == "task"}
    defaults(d)
    slug = f'cefr-{unit}-{re.sub(r"[^a-z0-9]+", "-", d["topic"].lower()).strip("-")}'

    (B / "book.html").write_text(page_html(d), encoding="utf8")
    (B / "check.html").write_text(page_html(d, True), encoding="utf8")
    base = [kids.chrome(), "--headless=new", "--disable-gpu", "--no-first-run", f"--user-data-dir={B / 'chrome'}", "--allow-file-access-from-files", "--virtual-time-budget=20000"]
    dom = subprocess.run(base + ["--window-size=1920,1080", "--dump-dom", (B / "check.html").as_uri()], capture_output=True, timeout=180).stdout.decode("utf8", "replace")
    rep = re.search(r'<pre id="report"[^>]*>(.*?)</pre>', dom, re.S)
    problems = [x for x in html.unescape(rep.group(1)).split("\n") if x] if rep else ["layout check did not run"]
    subprocess.run(base + ["--no-pdf-header-footer", f"--print-to-pdf={B / 'book.pdf'}", (B / "book.html").as_uri()], capture_output=True, timeout=180, check=True)
    # LessonBoard locks the PDF it has open: then the new book goes beside it as -2 and the lesson file points there
    for name in (f"{slug}.pdf", f"{slug}-2.pdf", f"{slug}-3.pdf"):
        try:
            shutil.copyfile(B / "book.pdf", U / name)
        except OSError:
            continue
        if name != f"{slug}.pdf":
            print(f"{slug}.pdf is open in another program, so this build is {name}")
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
    for i, pg in enumerate(doc, 1):
        for x0, y0, x1, y1, word, *_ in pg.get_text("words"):
            if y1 > 806 or x1 > 1428:
                problems.append(f"p{i} printed off the page: {word}")

    mmss = kids.mmss
    starts, total = kids.minutes(d)
    md = [f'# CEFR {unit}. {d["topic"]} — video dars ssenariysi', "", f'Taxminiy davomiyligi: {mmss(total)} · {len(d["pages"])} bet · kitob: `{pdf.name}`', "",
          "`▸` inglizcha gap: sekin va aniq o‘qing. `[KUTING]` jim turing. `[QALAM]` shu paytda chizing.", ""]
    for i, (p, s) in enumerate(zip(d["pages"], starts), 1):
        md += [f'## {i}-bet · {p["label"]} · {mmss(s)}', "", *([f'**Ekrandagi topshiriq:** {p["pen"]}', ""] if p.get("pen") else [])] + [x + "  " for x in p["script"]] + [""]
    (U / "script.md").write_text("\n".join(md), encoding="utf8", newline="\n")

    y = d["youtube"]
    ch = [(0.0 if i == 0 else s, p["chapter"]) for i, (p, s) in enumerate(zip(d["pages"], starts)) if "chapter" in p]
    yt = [f"# CEFR {unit}. YouTube to‘plami", "", "## Sarlavha (bittasini tanlang)", ""] + [f"{i}. {t}" for i, t in enumerate(y["titles"], 1)]
    yt += ["", "## Tavsif", ""] + y["description"] + ["", "Bo‘limlar (yozib bo‘lgach, vaqtni haqiqiy videoga moslang):"] + [f"{mmss(s)} {c}" for s, c in ch]
    yt += ["", "## Birinchi izoh (qadab qo‘ying)", "", y["pinned"], "", "## Teglar", "", ", ".join(y["tags"]), ""]
    (U / "youtube.md").write_text("\n".join(yt), encoding="utf8", newline="\n")

    lesson = {"Version": 2, "LessonTitle": f'CEFR {int(unit)}. {d["topic"]}', "PdfPath": pdf.name, "Pdfs": [{"Id": "book", "Path": pdf.name}],
              "LowerThird": {"Visible": False, "Title": d["topic"], "Subtitle": f'{d["topicUz"]} · {"–".join(d["levels"][::max(1, len(d["levels"]) - 1)])}', "AccentHex": kids.LEADS[d["lead"]][0]},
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
    shutil.rmtree(B / "chrome", ignore_errors=True)
    print(f"{pdf.name}: {doc.page_count} pages, {pdf.stat().st_size / 1e6:.1f} MB, about {mmss(total)} of speech")
    print("\n".join(problems + long) or "layout check: clean")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf8")
    main()
