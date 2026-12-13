"""ElevenLabs TTS helper with timestamps + disk cache."""
import base64, hashlib, json, os, sys, urllib.request, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
def _key():
    for line in (ROOT / ".env").read_text().splitlines():
        if line.startswith("ELEVENLABS_API_KEY="):
            return line.split("=", 1)[1].strip()
    raise SystemExit("no key")

CACHE = ROOT / "work" / "tts_cache"
CACHE.mkdir(parents=True, exist_ok=True)

def tts(text, voice_id, model_id="eleven_v4", out=None, settings=None, lang=None):
    """Returns (mp3_path, alignment dict). Cached by content hash."""
    body = {"text": text, "model_id": model_id}
    if settings: body["voice_settings"] = settings
    if lang: body["language_code"] = lang
    h = hashlib.sha1(json.dumps(body, sort_keys=True).encode() + voice_id.encode()).hexdigest()[:16]
    mp3 = CACHE / f"{h}.mp3"; js = CACHE / f"{h}.json"
    if not mp3.exists():
        req = urllib.request.Request(
            f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}/with-timestamps?output_format=mp3_44100_128",
            data=json.dumps(body).encode(), headers={"xi-api-key": _key(), "Content-Type": "application/json"})
        try:
            r = json.load(urllib.request.urlopen(req, timeout=300))
        except urllib.error.HTTPError as e:
            raise SystemExit(f"TTS error {e.code}: {e.read().decode()[:500]}")
        mp3.write_bytes(base64.b64decode(r["audio_base64"]))
        js.write_text(json.dumps({"text": text, "alignment": r.get("alignment")}, ensure_ascii=False), encoding="utf-8")
    if out:
        pathlib.Path(out).write_bytes(mp3.read_bytes())
    return str(mp3), json.loads(js.read_text(encoding="utf-8"))["alignment"]

if __name__ == "__main__":
    voice, model, text, out = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
    print(tts(text, voice, model, out)[0])
