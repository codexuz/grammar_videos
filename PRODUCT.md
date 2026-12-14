# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack
Print artifacts: static HTML/CSS/SVG rendered to 16:9 PDF with headless Chrome; Python build script. No web app ships from here.

## Users
- **The teacher**, who shows the book full-screen in LessonBoard Studio, draws on it live, and reads a private script beside it while recording for YouTube.
- **The viewer**: Uzbek speakers learning English grammar alone on YouTube, very often on a phone, who can pause but cannot ask a question.

## Product Purpose
145 English grammar units taught in Uzbek. Each unit becomes a YouTube lesson: a spoken script split page by page, and a 16:9 illustrated book the teacher annotates on camera. Success: a viewer stays to the end, answers aloud before the teacher does, and can build the structure alone.

## Positioning
The page is not finished until the teacher draws on it. Every page leaves one thing for the pen to do (circle, join, strike, fill), so the viewer watches the grammar being worked out instead of reading slides.

## Operating Context
- Stage 1920x1080. LessonBoard imports one PDF page per lesson page, with pen, highlighter, arrows, curtain, spotlight, optional webcam bubble (bottom right by default), and follow-cursor zoom of about 1.25-4x.
- The script sits in a narrow private panel with auto-scroll at 2-60 lines a minute.
- Source content: `units/NNN.json` (Uzbek explanation, common mistakes, six exercise types).

## Capabilities and Constraints
- Teaching language: Uzbek, Latin script (o‘, g‘). English for examples only, each with an Uzbek translation.
- Grammar terms come with the Uzbek equivalent: ega (subject), yordamchi fe’l (auxiliary), fe’l (verb).
- Grammar colour code is constant: subject blue, auxiliary orange, verb and -ing green, not red, time words purple.
- Public repository: no scans, quotations or exercises from published textbooks; examples are original.

## Brand Commitments
- The first pilot's art, videos and characters (Aziz, Madina) are retired by the user; a new recurring cast replaces them. The grammar content of the units stays.
- Local everyday life (choy, osh, Tashkent, Samarkand) is the setting.

## Product Principles
1. One idea per page, readable on a phone.
2. Meaning before form: show a situation, then name the rule.
3. The viewer answers first; the answer always lives on a later page.
4. Leave room for the pen.
5. The source unit is the authority on grammar content.

## Accessibility & Inclusion
Colour never carries grammar alone: position, shape or label repeats it.
