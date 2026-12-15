"""Build a narrated MP4 of a unit from its book PDF, voice chunks and sounds.

python books/video.py 001            ->  units/001/video/unit-001-....mp4
python books/video.py 001 --static   ->  ...-static.mp4: same sound, plain pages, no zoom or transitions

Needs units/NNN/build/voice/chunks.json (from voice_chunks.py) and one audio
file per spoken chunk, units/NNN/build/voice/pNN-K.mp3. Each page stays on
screen for its narration and pauses with a slow, eased zoom; pages dissolve
into each other, and a new section opens with a soft wipe as its name slides
in. An effect lands on the script line its cue
names, timed by how much of the chunk's text comes before that line. The page
turn plays as each page from 2 appears, a countdown fills each pause of 3 s or
more, and each page's background plays quietly under the voice."""
import json, re, subprocess, sys
from pathlib import Path
import numpy as np
import pymupdf as fitz

ROOT = Path(__file__).resolve().parent
unit = sys.argv[1]
U = ROOT / "units" / unit
V, OUT = U / "build" / "voice", U / "video"
SND = ROOT / "assets" / "sound"
d = json.loads((U / "lesson.json").read_text(encoding="utf8"))
chunks = json.loads((V / "chunks.json").read_text(encoding="utf8"))
pdf = next(U.glob("unit-*.pdf"))
OUT.mkdir(exist_ok=True)
FR, LEAD, TAIL, COVER = 44100, 0.6, 0.7, 4.0            # sample rate; silence before and after each page's voice
LEADC = __import__("build").LEADS[d["lead"]][0]            # the unit's lead colour, as in the book
VOL = {"fx": 0.3, "turn": 0.3, "count": 0.25, "bg": 0.7}
WAIT = re.compile(r"\[KUTING (\d+) (?:s|soniya)\]")


def dur(f):
    return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(f)]))


def spoken(line):
    """The words of a script line that reach the voice (as voice_chunks.py sends them)."""
    line = re.sub(r"\[QALAM[^\]]*\]", "", WAIT.sub("", line)).strip()
    return line.lstrip("▸").strip()


# 1. timeline: per page, each chunk's audio then its wait
pages, t = [], 0.0
for i, p in enumerate(d["pages"], 1):
    parts, pt = [], LEAD
    for c in (c for c in chunks if c["page"] == i):
        f = V / f"p{i:02d}-{c['part']}.mp3"
        a = 0.0
        if c["text"]:
            if not f.exists(): sys.exit(f"missing voice: {f.name}")
            a = dur(f)
        parts.append({"file": f if c["text"] else None, "at": pt, "len": a, "wait": c["wait"]})
        pt += a + c["wait"]
    L = pt + TAIL if parts else COVER                    # a page with no voice (the cover) still gets a few seconds
    pages.append({"i": i, "start": t, "len": L, "parts": parts, "p": p})
    t += L
total = t
print(f"{len(pages)} pages, {total / 60:.1f} min")

# YouTube chapters: build.py writes estimates; put this video's real page starts in their place
yt = U / "youtube.md"
if yt.exists():
    head, sep, rest = yt.read_text(encoding="utf8").partition("\nBo‘limlar")
    if sep:
        rest = rest.split("\n\n", 1)[1] if "\n\n" in rest else ""
        ch = [f"{int(pg['start'] // 60)}:{int(pg['start'] % 60):02d} {pg['p']['chapter']}" for pg in pages if "chapter" in pg["p"]]
        yt.write_text(head + "\nBo‘limlar (shu videoga mos):\n" + "\n".join(ch) + "\n\n" + rest, encoding="utf8", newline="\n")


# 2. when each script line is spoken: walk the lines the way voice_chunks.py cut them
def line_times(pg):
    lines, out, ci, buf = pg["p"]["script"], [], 0, []
    marks = []                                   # (line index, chunk index, characters before it in that chunk)
    for k, x in enumerate(lines):
        marks.append((k, ci, sum(len(s) + 1 for s in buf)))
        if spoken(x): buf.append(spoken(x))
        for _ in WAIT.findall(x):
            ci, buf = ci + 1, []
    full = {}                                    # characters in each chunk
    ci, buf = 0, []
    for x in lines:
        if spoken(x): buf.append(spoken(x))
        for _ in WAIT.findall(x):
            full[ci] = sum(len(s) + 1 for s in buf); ci, buf = ci + 1, []
    full[ci] = sum(len(s) + 1 for s in buf)
    for k, c, off in marks:
        part = pg["parts"][min(c, len(pg["parts"]) - 1)]
        out.append(pg["start"] + part["at"] + part["len"] * off / max(1, full.get(c, 1)))
    return out


cues = []                                         # (time, file, volume)
for pg in pages:
    p, i, s = pg["p"], pg["i"], pg["start"]
    when = line_times(pg)
    if i > 1:
        cues.append((s, "page-turn", VOL["turn"]))
    for name, at in p.get("fx", []):
        if at == "start":
            cues.append((s + (0.3 if i > 1 else 0), name, VOL["fx"])); continue
        hit = [k for k, x in enumerate(p["script"]) if x.startswith(at)]
        if not hit: print(f"  p{i}: cue {name} has no line '{at}'")
        cues += [(when[k], name, VOL["fx"]) for k in hit]
    for part in pg["parts"]:
        cd = f"countdown-{part['wait']:02d}s"
        if part["wait"] >= 3 and (SND / "fx" / f"{cd}.mp3").exists():
            cues.append((s + part["at"] + part["len"] + 0.1, cd, VOL["count"]))

# 3. slides, rendered at twice the size so the slow zoom stays sharp
doc = fitz.open(pdf)
assert len(doc) == len(pages), f"PDF has {len(doc)} pages, lesson {len(pages)}"
for pg, page in zip(pages, doc):
    pg["png"] = OUT / f"slide-{pg['i']:02d}.png"
    page.get_pixmap(matrix=fitz.Matrix(3840 / page.rect.width, 2160 / page.rect.height)).save(pg["png"])


def banner(text, out):
    """A yellow tag with the section's name, slid in when a section starts."""
    from PIL import Image, ImageDraw, ImageFilter, ImageFont
    f = ImageFont.truetype(str(ROOT / "assets" / "fonts" / "Gabarito.ttf"), 54)
    f.set_variation_by_axes([800])
    tw = int(f.getlength(text))
    w, h, pad = tw + 130, 96, 24
    im = Image.new("RGBA", (w + 2 * pad, h + 2 * pad), (0, 0, 0, 0))
    sh = Image.new("RGBA", im.size, (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle((pad, pad + 8, pad + w, pad + h + 8), 48, fill=(0, 0, 0, 90))
    im.alpha_composite(sh.filter(ImageFilter.GaussianBlur(10)))
    dr = ImageDraw.Draw(im)
    dr.rounded_rectangle((pad, pad, pad + w, pad + h), 48, fill="#FFC933")
    dr.ellipse((pad + 30, pad + 33, pad + 60, pad + 63), fill=LEADC)
    dr.text((pad + 84, pad + h / 2), text, font=f, fill="#0B2E38", anchor="lm")
    im.save(out)

# 4. audio, mixed in memory: voice (one gain to -16 LUFS), effects, background
def pcm(f, af=None, secs=None):
    cmd = ["ffmpeg", "-v", "error"] + (["-stream_loop", "-1"] if secs else []) + ["-i", str(f)]
    cmd += (["-af", af] if af else []) + (["-t", f"{secs:.3f}"] if secs else []) + ["-f", "f32le", "-ac", "2", "-ar", str(FR), "-"]
    return np.frombuffer(subprocess.check_output(cmd), np.float32).reshape(-1, 2)


def put(track, x, at, gain=1.0):
    a = int(round(max(0, at) * FR)); x = x[: max(0, len(track) - a)]
    track[a:a + len(x)] += x * gain


N = int(total * FR) + FR
voice, rest = np.zeros((N, 2), np.float32), np.zeros((N, 2), np.float32)
for pg in pages:
    for part in pg["parts"]:
        if part["file"]: put(voice, pcm(part["file"]), pg["start"] + part["at"])
wav = OUT / "voice.wav"
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ac", "2", "-ar", str(FR), "-i", "-", str(wav)], input=voice.tobytes(), check=True)
m = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(wav), "-af", "loudnorm=print_format=json", "-f", "null", "-"], capture_output=True, text=True).stderr
lufs = float(json.loads(m[m.rindex("{"):m.rindex("}") + 1])["input_i"])
voice *= 10 ** ((-16 - lufs) / 20)
for at, name, vol in cues:
    put(rest, pcm(SND / "fx" / f"{name}.mp3"), at, vol)
runs = []
for pg in pages:
    b = pg["p"].get("bg")
    if runs and runs[-1][0] == b: runs[-1][2] = pg["start"] + pg["len"]
    else: runs.append([b, pg["start"], pg["start"] + pg["len"]])
for b, s, e in runs:
    if not b: continue
    L = e - s
    put(rest, pcm(SND / "bg" / f"{b}.mp3", f"afade=t=in:d=1,afade=t=out:st={max(0, L - 1.2):.3f}:d=1.2", L), s, VOL["bg"])
mix = OUT / "mix.wav"
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ac", "2", "-ar", str(FR), "-i", "-", "-af", "alimiter=limit=0.89:level=false",
                "-t", f"{total:.3f}", str(mix)], input=(voice + rest).tobytes(), check=True)
wav.unlink()
print(f"voice was {lufs:.1f} LUFS, now -16")

# 5. video: each page is its own clip with a slow zoom, then the clips slide into each other
T = 0.6                                                   # transition length; the next page starts to appear at its start time
FOCUS = [(.5, .5), (.15, .25), (.85, .3), (.5, .15), (.2, .7), (.8, .75)]


def clip(k, pg):
    last = k == len(pages) - 1
    D = pg["len"] + (0 if last else T)
    n = max(1, round(D * 30))
    fx, fy = FOCUS[k % len(FOCUS)]
    out = OUT / f"clip-{pg['i']:02d}.mp4"
    ease = f"(3*pow(on/{n},2)-2*pow(on/{n},3))"            # starts and stops softly, like a camera move
    z = f"1+0.03*{ease}" if k % 2 == 0 else f"1.03-0.03*{ease}"   # in on one page, out on the next
    zoom = f"zoompan=z='{z}':x='(iw-iw/zoom)*{fx}':y='(ih-ih/zoom)*{fy}':d=1:s=1920x1080:fps=30"
    cmd = ["ffmpeg", "-v", "error", "-y", "-loop", "1", "-framerate", "30", "-t", f"{D:.3f}", "-i", str(pg["png"])]
    if k and "chapter" in pg["p"]:                         # a new section: its name slides in at the bottom right, then out
        ban = OUT / f"banner-{pg['i']:02d}.png"
        banner(pg["p"]["chapter"], ban)
        ease_in, ease_out = "pow(max(0,1-(t-0.5)/0.5),3)", "pow(min(1,max(0,(t-4.2)/0.5)),3)"
        x = f"W-w-40+(w+60)*if(lt(t,2),{ease_in},{ease_out})"
        cmd += ["-loop", "1", "-framerate", "30", "-t", f"{D:.3f}", "-i", str(ban),
                "-filter_complex", f"[0]{zoom}[z];[z][1]overlay=x='{x}':y=H-h-56:enable='lt(t,4.8)'"]
    else:
        cmd += ["-vf", zoom]
    cmd += ["-frames:v", str(n), "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p", str(out)]
    subprocess.run(cmd, check=True)
    return out


if "--static" in sys.argv:                                # plain pages, cut on each page's start
    lst = OUT / "slides.txt"
    lst.write_text("".join(f"file '{pg['png'].name}'\nduration {pg['len']:.3f}\n" for pg in pages) + f"file '{pages[-1]['png'].name}'\n", encoding="utf8")
    mp4 = OUT / f"{pdf.stem}-static.mp4"
    cmd = ["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(lst), "-i", str(mix),
           "-vf", "scale=1920:1080:flags=lanczos,fps=30,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-tune", "stillimage",
           "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-t", f"{total:.3f}", str(mp4)]
    if subprocess.run(cmd).returncode: sys.exit("ffmpeg failed")
    clips = []
else:
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(4) as ex:
        clips = list(ex.map(lambda a: clip(*a), enumerate(pages)))
    print(f"{len(clips)} page clips made")

    g, prev = [], "0:v"
    for k in range(1, len(pages)):
        kind = "smoothleft" if "chapter" in pages[k]["p"] else "fade"   # a soft wipe opens a section, other pages dissolve
        g.append(f"[{prev}][{k}:v]xfade=transition={kind}:duration={T}:offset={pages[k]['start']:.3f}[x{k}]")
        prev = f"x{k}"
    g.append(f"[{prev}]format=yuv420p[v]")
    fg = OUT / "graph.txt"
    fg.write_text(";\n".join(g), encoding="utf8")
    mp4 = OUT / f"{pdf.stem}.mp4"
    cmd = ["ffmpeg", "-v", "error", "-y"] + sum([["-i", str(c)] for c in clips], []) + ["-i", str(mix), "-/filter_complex", str(fg),
           "-map", "[v]", "-map", f"{len(clips)}:a", "-c:v", "libx264", "-preset", "medium", "-crf", "20",
           "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-t", f"{total:.3f}", str(mp4)]
    if subprocess.run(cmd).returncode: sys.exit("ffmpeg failed")
    for c in clips: c.unlink()
print(f"{mp4.name}: {dur(mp4) / 60:.1f} min, {mp4.stat().st_size / 1e6:.0f} MB, {len(cues)} sound cues")
(OUT / "cues.txt").write_text("\n".join(f"{int(a // 60)}:{a % 60:05.2f}  {n}" for a, n, _ in sorted(cues)), encoding="utf8")
