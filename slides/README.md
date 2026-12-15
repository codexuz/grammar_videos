# Teacher slide decks (animated .pptx)

For lessons a real teacher records by screen recording: the teacher talks and
clicks, and each click reveals the next piece of the lesson.

```bash
cd slides && npm install      # once
./build.sh 001                # -> out/001_present_continuous_slides.pptx
```

`build_deck.js` reads the same `lessons/NNN/script.json` as the video pipeline
and builds the slides. Then `animate.py` adds the click animations and fade
transitions, which pptxgenjs cannot write itself.

## What the teacher gets
- **Click-by-click reveals.** Examples, formula blocks, mistakes and answers fade in one click at a time.
- **Exercise countdown.** In each exercise, the first click starts a countdown bar that fills by itself. The next click shows the answer.
- **Speaker notes with a script.** The notes hold the Uzbek script, with `▶ KLIK n` before the line where each click belongs and a teaching tip.
- **Webcam corner.** The bottom-right corner (about 2.3" × 1.9") stays empty on every slide for a webcam bubble.
- **Colour code from the videos.** The subject is blue, *am/is/are* brown-orange, *verb + ing* green, *not* and wrong forms red, time words purple.

## Recording tips
Present in Slide Show (F5) with Presenter View, so the notes are visible only to
the teacher. Record with OBS, Loom or PowerPoint's own *Record* tab, and put the
webcam in the bottom-right corner.

## Animation naming (for new slide types)
Give a shape `objectName: "s{N}_name"` to fade it in on step N. A countdown bar
uses `"w{N}_{seconds}_name"`, which wipes in over that many seconds. Shapes with
the same N appear on the same click.
