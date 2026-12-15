# CEFR exam track (B1–C1)

Grammar lessons for viewers preparing for the CEFR (Multilevel) exam. It sits beside the children's picture book in `books/units/`, which stays as it is.
The topic list is in [SYLLABUS.md](SYLLABUS.md): 41 units, all written. Each one is built with `python books/cefr/book.py NNN`.

There is no story and no characters: every page is a rule, a table, examples or an exam-style task. Explanations are in Uzbek, terms in English and Uzbek, examples in English.

## Build a unit

```powershell
python books/cefr/book.py 001 --preview
```

Edit only `units/NNN/lesson.json`. The build makes the PDF, `script.md`, `youtube.md` and a `.lesson.json` for LessonBoard. It checks every page for text that overflows, overlaps or is smaller than 34 px. Look at `build/contact.png` and the pages in `build/pages/`.

## The look

The same shapes as the children's book (`books/book.css`), without pictures or characters:

- The coloured strip on the left with one star per page. Set its colour with `"lead"` in `lesson.json` (`firuza`, `anor`, `siyoh` …, as in the children's book).
- Cover: the lead colour with the lattice pattern and the white arch. The arch holds the unit's key words (`"words"`).
- White page: we learn. Light panel with a `N-mashq` tab: the viewer tries. Yellow page: answers.
- Gabarito headings, Atkinson text, yellow star numbers and the hand-drawn tick, cross, arrow, pause and comment icons from `books/assets/svg`.
- Level tags are outlined: B1 green, B2 blue, C1 purple.
- Leave the bottom-right corner empty for the webcam bubble.

## Marks inside English sentences

They nest, so a clause can hold a subject and a verb.

| Mark | Shows | Looks like |
|---|---|---|
| `{m:…}` | main clause | solid blue underline |
| `{u:…}` | dependent clause | dashed purple underline |
| `{c:…}` | connector | orange box, like am/is/are in the children's book |
| `{p:,}` | punctuation to notice | large orange comma |
| `{s:…}` `{v:…}` | subject, verb | blue, green |
| `{k:…}` | key words | yellow highlight |
| `{h:…}` | a term in an explanation | bold |
| `{x:…}` | wrong, struck out | red strike |
| `___` | gap to fill | a line |

## Page types

A unit is built like a reference grammar: a chart with the rule and examples, then numbered exercises on it, then the answers.

- `chart`: a grammar chart. `"n": "1.2"` is its number; each row has `ex` (examples, lettered (a), (b) … across the chart) and `note` (the explanation beside them). An example that starts with `!` is wrong and gets a cross.
- `task`: a numbered exercise (`"n"`), with `instr`, `ref` (the chart it practises), `example` (the worked example shown first) and `items`. `kind` is `classify` (answer in the circle; `key` lists the codes), `gap` (with an optional word `bank`), `punct` (add punctuation: write `{p:,}`, `{p:.}` or `{p:;}` where it belongs; the task page hides it), `error` (find and fix) or `join` (two sentences into one with a given `word`).
- `answers`: the answers to task `"of"`, on a yellow page.
- `cover` opens the unit and `homework` closes it (the writing exercise and the next lesson).

Older page types still work: `compare` `define` `types` `rule` `table` `mistakes` `ladder` `recap`.

Exercises and answer pages need no speech of their own: when a `task` or `answers` page has no `script`, `label`, `chapter` or `pen`, the build writes them (the instructions, the worked example, then each answer with its explanation). A `chart` gets its label from its number and title. Leave `next` out of the last unit's `homework` and its page ends without the next-lesson bar.

Every page has `label`, `script` (one spoken sentence per line, `▸` for English, `[KUTING 5 s]` for a pause, `[QALAM: …]` for a drawing cue) and `pen`, the job for the teacher's pen. A page with `chapter` starts a YouTube chapter.
