"""Split a unit's script into speech chunks for TTS.

python books/voice_chunks.py 001  ->  units/001/build/voice/chunks.json

Each page becomes one or more chunks: [KUTING n soniya] ends a chunk and adds n
seconds of silence after it, [QALAM ...] is dropped, and English lines (▸) get
short pauses around them so they stand apart from the Uzbek."""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
unit = sys.argv[1]
d = json.loads((ROOT / "units" / unit / "lesson.json").read_text(encoding="utf8"))
WAIT = re.compile(r"\[KUTING (\d+) (?:s|soniya)\]")
# Spellings sent to the voice only, where it would stretch a short Uzbek vowel.
SAY = {"Bir daqiqa...": "Br daqiqa.", "Bir daqiqa": "Br daqiqa"}
out = []
for i, p in enumerate(d["pages"], 1):
    chunks, cur = [], []

    def flush(wait):
        text = " ".join(cur).strip()
        if text or wait:
            chunks.append({"text": text, "wait": wait})
        cur.clear()

    for line in p["script"]:
        waits = [int(x) for x in WAIT.findall(line)]
        line = re.sub(r"\[QALAM[^\]]*\]", "", WAIT.sub("", line)).strip()
        for a, b in SAY.items():
            line = line.replace(a, b)
        if line.startswith("▸"):
            line = "[short pause] " + line[1:].strip() + " [short pause]"
        if line:
            cur.append(line)
        for w in waits:
            flush(w)
    flush(0)
    chunks = [c for c in chunks if c["text"] or c["wait"]]
    if chunks and chunks[0]["text"] and not out:  # the lesson's first words
        chunks[0]["text"] = "[warmly] " + chunks[0]["text"]
    for k, c in enumerate(chunks):
        out.append({"page": i, "part": k + 1, **c})
dst = ROOT / "units" / unit / "build" / "voice" / "chunks.json"
dst.parent.mkdir(parents=True, exist_ok=True)
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf8")
print(len(out), "chunks,", sum(len(c["text"]) for c in out), "characters")
