# Grammar book: 16:9 pages, scripts and LessonBoard files

Each unit becomes one picture-book PDF the teacher draws on in LessonBoard Studio, plus a private script split page by page.
The list of all 145 units is in [UNITS.md](UNITS.md). Unit 1 is the pattern for the rest.

| In a unit folder | What it is |
|---|---|
| `lesson.json` | **The only file you write.** Page content and the script of that page, side by side, plus YouTube titles |
| `images.json` | What each picture shows |
| `img/` | Finished pictures |
| `unit-NNN-*.pdf` | The book, 1920×1080 pages |
| `unit-NNN-*.lesson.json` | Ready lesson: open it in LessonBoard and every page has its script |
| `script.md` | The same script to print or proofread, with times |
| `youtube.md` | Titles, thumbnail text, description with chapters, pinned comment, tags |

`.pdf`, `.lesson.json`, `script.md` and `youtube.md` are generated. Edit `lesson.json` and build again.

## Make the next unit

1. Read `units/NNN.json`. It is the authority on the grammar.
2. Copy `books/units/001/lesson.json` and `images.json` to the new folder and rewrite them.
3. Write the scene list for Google Flow, about 20 pictures and 0 credits:
   ```powershell
   python books/images.py 002 prompts
   ```
   Send `build/flow-scenes.json` to the Flow tool (`flow_generate`), then bring the results in:
   ```powershell
   python books/images.py 002 import C:\path\to\downloaded\folder
   ```
4. Build:
   ```powershell
   python books/build.py 002 --preview
   ```
   The build measures every page and names text that overflows, overlaps or is too small. Then look at `build/contact.png` and the pages in `build/pages/`.
5. Open the `.lesson.json` in LessonBoard. The file stores the full path of the PDF, so build again if you move the folder.

## Sounds for the edit

`assets/sound/fx/` has the short effects and `assets/sound/bg/` the backgrounds (about 3 minutes each). `preview.mp3` plays them all in a row. They are made from scratch by `python books/sounds.py`, so there is nothing to license.

The build writes `sounds.md` for each unit: which file goes at which script line. In `lesson.json` a page has `"bg": "kitchen"` (or `null` for silence) and `"fx": [["laylak-munch", "Laylak esa"]]`, a sound and the start of the script line it belongs to. `"start"` means when the page appears, and `"▸"` means every English sentence. Page turns, countdowns and pencil sounds are added by themselves.

## The cast

`assets/cast/` holds the reference pictures and `style.json`, which every picture prompt uses.

- **Zuhra**: black bob, round red glasses, yellow jacket. Sure of herself, misses what is behind her.
- **Temur**: curls, crooked doppi, coral hoodie. Asks what the viewer is thinking, makes the typical mistakes.
- **Laylak**: the stork with the turquoise scarf. Never speaks, always up to something.

Write the names in capitals in `images.json` (`ZUHRA`, `TEMUR`, `LAYLAK`); the right references are attached automatically.

## Page rules

- White page: we learn. Tinted panel: the viewer tries. Yellow page: answers.
- The stars on the left are progress, one per page.
- Subject blue, am/is/are in an orange box, verb green with `-ing` underlined, not red, time words purple.
- One idea per page. Nothing smaller than 34 px. Leave the bottom-right corner without text for the webcam bubble.
- Every page has a job for the pen; it is written in `pen`.

Marks inside sentences: `{s:He} {a:is} {n:not} {v:eat}{i:ing} {t:now}`, plus `{x:e}` for a dropped letter and `{d:n}` for a doubled one.

Page types: `hook` `title` `dialogue` `contrast` `notice` `formula` `be` `when` `use` `use_wide` `negative` `question` `spelling` `quiz` `payoff` `recap` `homework` `bye` (or `next`),
and the practice pairs `sort` `mistakes` `choice` `picture` `translate`, each with its `…_answers` page (`"of"` is the number of the exercise).

One lead colour per course section, set in `lead`: `firuza` `anor` `siyoh` `zargarlik` `archa` `behi` `binafsha` `gisht`.

## Script shape that keeps people watching

1. A question about a funny picture in the first seconds. Its ending comes only on the last pages.
2. The topic in one plain sentence: what the viewer will be able to say by the end.
3. A short scene first, the rule after it.
4. Something to answer out loud every minute or so, then the answer on the next page.
5. The typical mistakes, found by the viewer.
6. The end of the story, a recap to screenshot, three sentences for the comments, and an open question that leads to the next lesson.

Write the script as it is spoken: one whole sentence per line, plain words, every new term explained the first time, and the reason as well as the rule. The script panel wraps long lines; never break a sentence in the middle. `▸` is an English line, `[KUTING 5 s]` is silence, `[QALAM: …]` is a drawing cue.

Needs Python with `pip install pymupdf pillow`, and Chrome or Edge. Fonts (Gabarito, Atkinson Hyperlegible Next) are in `assets/fonts` under the SIL Open Font License.
