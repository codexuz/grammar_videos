"""script.json -> per-part audio + timeline.json (seconds) into video/public/lessons/NNN/"""
import json, sys, shutil, subprocess, pathlib
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from tts import tts, ROOT

GAP = 0.35; LEAD = 0.5; TAIL = 0.8

def dur(p):
    return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", p]).decode().strip())

def words(text, al):
    """character alignment -> list of (word, start, end)"""
    if not al: return []
    chars, st, en = al["characters"], al["character_start_times_seconds"], al["character_end_times_seconds"]
    out, cur, s = [], "", None
    for c, a, b in zip(chars, st, en):
        if c.isspace():
            if cur: out.append([cur, s, e]); cur = ""
            continue
        if not cur: s = a
        cur += c; e = b
    if cur: out.append([cur, s, e])
    return out

def main(unit):
    lesson = ROOT / "lessons" / unit
    sc = json.loads((lesson / "script.json").read_text(encoding="utf-8"))
    pub = ROOT / "video" / "public" / "lessons" / unit / "audio"
    pub.mkdir(parents=True, exist_ok=True)
    jobs = []
    for s in sc["scenes"]:
        for i, p in enumerate(s["audio"]):
            if "v" in p: jobs.append((s["id"], i, p))
    def run(j):
        sid, i, p = j; v = sc["voices"][p["v"]]
        settings = {"stability": 0.45, "similarity_boost": 0.8, "style": 0.2, "use_speaker_boost": True} if p["v"] != "uz" else None
        mp3, al = tts(p["t"], v["id"], v["model"], settings=settings)
        name = f"{sid}_{i}.mp3"; shutil.copy(mp3, pub / name)
        return (sid, i), {"file": f"lessons/{unit}/audio/{name}", "dur": dur(mp3), "words": words(p["t"], al)}
    with ThreadPoolExecutor(3) as ex:
        res = dict(ex.map(run, jobs))
    tl = {"unit": sc["unit"], "fps": 30, "scenes": []}
    total = 0
    for s in sc["scenes"]:
        t = LEAD; parts = []
        for i, p in enumerate(s["audio"]):
            if "pause" in p:
                parts.append({"start": t, "dur": p["pause"], "pause": True}); t += p["pause"] + GAP
            else:
                r = res[(s["id"], i)]
                parts.append({"start": t, "dur": r["dur"], "file": r["file"], "v": p["v"], "words": r["words"]})
                t += r["dur"] + (GAP + 0.25 if p["v"] != "uz" else GAP)
        d = t - GAP + TAIL
        tl["scenes"].append({"id": s["id"], "start": total, "dur": d, "parts": parts})
        total += d
    tl["total"] = total
    (lesson / "timeline.json").write_text(json.dumps(tl, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"scenes={len(tl['scenes'])} total={total/60:.2f} min")
    for s in tl["scenes"]: print(f"  {s['id']:10s} {s['start']:7.1f}s  dur {s['dur']:5.1f}s")

if __name__ == "__main__":
    main(sys.argv[1])
