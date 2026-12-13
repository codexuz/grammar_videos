# Grammar Videos: Uzbek-language English grammar lessons for YouTube

145 units (`units/NNN.json`) → animated, interactive lesson videos with Uzbek narration.
Methodology and format: [docs/METHODOLOGY.md](docs/METHODOLOGY.md).

## Folder map
| Path | What |
|---|---|
| `units/` | Source content (explanation, mistakes, 6 exercise types) |
| `lessons/NNN/script.json` | Lesson script written by the methodologist: scenes, narration, image prompts |
| `lessons/NNN/timeline.json` | Generated: audio timings per scene/part |
| `pipeline/` | Python/Node tools (TTS, Flow image grabbing, YouTube metadata) |
| `video/` | Remotion project (design system + scene components) |
| `video/public/lessons/NNN/` | Generated audio + images for the render |
| `out/` | Final MP4, thumbnail, SRT, YouTube description |

## Produce a lesson (example: unit 002)
1. **Script**: write `lessons/002/script.json` (copy 001 as the template; same scene types).
2. **Voice**:
   ```powershell
   python pipeline/build_audio.py 002
   ```
   ElevenLabs: Uzbek narrator `eleven_v4`, English examples/dialogue `eleven_multilingual_v2`. Cached in `work/tts_cache`. Max 3 parallel requests.
3. **Images**: generate each `images.*` prompt in Google Flow (project "Grammar Lessons", Nano Banana, 16:9). Use `work/flow/ref_aziz.png` / `ref_madina.png` as references for recurring characters. Then download the newest N tiles:
   ```powershell
   node pipeline/flow_grab.mjs work/flow/<name> 2
   ```
   Save the chosen picks as `video/public/lessons/002/img/<key>.jpg` (1920×1080).
4. **Register**: add the lesson to `video/src/lessons.ts`.
5. **Check frames**: `cd video; node stills.mjs 002` → `out/stills/002/`.
6. **Render**:
   ```powershell
   cd video; npx remotion render src/index.ts Lesson002 ../out/002.mp4 --codec=h264 --crf=18
   ```
   ```powershell
   cd video; npx remotion still src/index.ts Thumb002 ../out/002_thumb.png
   ```
7. **YouTube package**: `python pipeline/youtube_meta.py 002` → `out/002_youtube.md` + `out/002.srt`.

Live preview while editing: `cd video; npm run studio`.

## Scene types
`hook`, `title`, `section`, `story`, `use`, `formula`, `forms`, `spelling`, `mistakes`, `quiz` (kind: `choice`, `fill`, `error`, `build`, `translate`), `recap`, `outro`.
Animations sync to narration through `at` = index of the audio part in that scene.
English sentences are colour-coded automatically (subject, auxiliary, verb, -ing, not, time words), with word-by-word karaoke from the TTS timestamps.
