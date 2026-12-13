# Grammar Video Series: Methodology & Format

## 1. What the reference videos taught us

| # | Video | Format | Strengths | Weaknesses |
|---|---|---|---|---|
| 1 | Navigate B1+ (Miro board) | Webcam + Miro sticky notes, English | Context-first vocabulary, real coursebook flow | Static, cluttered screen, no edits, low energy |
| 2 | Speedo: Present Continuous | Teacher at whiteboard, Uzbek | Clear Uzbek explanation, colour-coded table, morpheme logic ("-ing = *-yapman*") | 10+ min of one camera angle, handwriting small, no on-screen motion |
| 3 | Speedo: Present Simple | Same | Strong *"use → form → negative → question"* order, translation pairs | Same visual monotony; CTA interrupts teaching at 1:30 |
| 4 | Muxtasar English: Present Perfect | Presenter + tablet whiteboard, story | **Best hook** ("after this lesson you won't ask anyone about this topic"); **story with characters** (Raul choosing Vanessa vs Barchin → a "battle"); humour; audience splits into teams; Uzbek names (Gulsara, palov) | Long talky stretches, picture quality uneven |
| 5 | Easy Grammar English: object pronouns | Presenter over clean slides, icons | **Cleanest visual system**: white bg, yellow pill headers, icons; "EXERCISES" → "EXERCISES with Answers" reveal; "See you next class" outro | Exercises have no pause cue/timer; slides fully static |

**What we keep:** Uzbek-language explanation with English examples; Uzbek morpheme mapping (*-ing → -yapti*); colour-coded formula tables; story + local characters (Aziz, Madina, palov, choy); exercise → answer reveal; a strong first-10-second hook.

**What we fix (our edge):** no talking-head monotony. Every 5–10 s something moves: a builder animation, a scene change, a quiz timer. Native English audio for every example sentence (pronunciation model). Built-in pauses with countdowns so the viewer *actually answers* (self-study). One consistent visual system across all 145 units.

## 2. Pedagogical framework (per video)

Based on **PPP + Guided discovery + Retrieval practice**, with the cognitive-load principles of Mayer's multimedia learning (signalling, segmenting, dual coding, voice + visual, never voice + long on-screen text).

| Block | Time | Purpose | Source in unit JSON |
|---|---|---|---|
| 1. **Hook** | 0:00–0:20 | Relatable question + promise of the payoff | `summary` |
| 2. **Story / context** | ~1 min | Show the structure in a situation *before* naming the rule (noticing) | examples from `explanation` |
| 3. **Meaning: when do we use it?** | 2–3 min | Each use = picture + timeline + 2 examples (EN native voice + UZ translation) | `explanation` `<h3>` sections |
| 4. **Form: how do we build it?** | 1–2 min | Animated formula builder, colour code, + / − / ? table | table + "Esda tuting" |
| 5. **Common mistakes** | ~1 min | ❌ → ✅ animated correction | `mistakes` |
| 6. **Practice (interactive)** | 3–4 min | 8–10 tasks, each: question → **⏸ countdown** → answer + one-line reason | `games` (all 6 types) |
| 7. **Recap card** | 20 s | One-screen cheat sheet: "screenshot this" | derived |
| 8. **Homework + CTA** | 20 s | Write 3 sentences in the comments; next lesson | next unit title |

Target length is **8–12 minutes**, with YouTube chapters generated from the blocks.

### Beginner-friendliness rules
- Uzbek narration, short sentences (≤ 18 words), one idea per sentence.
- Every English sentence is **heard (native voice), seen (colour-coded) and translated**.
- Grammar terms are introduced with an Uzbek equivalent: *ega (subject)*, *yordamchi fe'l (am/is/are)*.
- The source units are B1. For video we **pre-teach** prerequisites in one line (e.g., *to be: am/is/are*) and keep examples to high-frequency verbs.
- Time-limited pauses: 5 s for choice tasks, 8 s for fill-in and translation. The viewer can always pause longer.

### Colour code (constant across the whole series)
- **Subject / ega**: blue `#3B82F6`
- **Auxiliary / yordamchi fe'l** (am/is/are, do/does, have…): orange `#F59E0B`
- **Main verb / asosiy fe'l + ending**: green `#10B981` (ending such as *-ing* highlighted in brighter green)
- **Negative "not"**: red `#EF4444`
- **Time words** (now, at the moment…): purple `#8B5CF6`

## 3. Production pipeline

```
units/NNN.json ──► lessons/NNN/script.json  (methodologist-written lesson script)
                       │
                       ├─► ElevenLabs eleven_v4  (Uzbek narrator)   ┐
                       ├─► ElevenLabs (English native voice, examples)├─► lessons/NNN/timeline.json
                       ├─► Google Flow (scene images, Nano Banana)   ┘
                       ▼
                 Remotion (video/) ──► out/NNN.mp4 + chapters.txt + thumbnail
```

- Voices: narrator = Uzbek eleven_v4 voice (all 6 Uzbek voices passed a speech-to-text round-trip check); examples = British/American educator voice.
- Animation is synced to narration via the TTS character timestamps.
- Visual identity: warm off-white background, rounded cards, bold sans (Montserrat/Nunito), 3D-cartoon recurring characters **Aziz** and **Madina** (consistent across units).
