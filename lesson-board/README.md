# LessonBoard

A whiteboard and PDF annotation studio for recording video lessons, in the browser or as a Windows desktop app.

## Run

| What | Command |
| --- | --- |
| Browser (dev) | `npm run dev`, then open http://localhost:5173 |
| Desktop app (dev, hot reload) | `npm run desktop` |
| Desktop installer (`.exe` / `.msi`) | `npm run desktop:build`, output in `src-tauri/target/release/bundle/` |

The desktop build needs Rust (stable) and the MSVC build tools. WebView2 ships with Windows 10/11; the installer fetches it if it's missing.

## Desktop vs browser

| | Browser | Desktop |
| --- | --- | --- |
| Recording storage | in memory until you press **Save video** | streamed to disk every second (default `Videos\LessonBoard`), so long lessons use no extra RAM and a crash keeps what was recorded |
| Recording hotkeys | only while the window is focused | optional: F9 / F10 / M work from other apps too (Shortcuts → “Recording keys work in other apps”) |
| Save / Export | browser download | native Save dialog |

## Lessons and files

- **Drag and drop** PDFs, images or `.lesson.json` onto the board or the pages panel. PDFs are inserted after the current page (or at the drop position); images land where you drop them, or **onto** a page when dropped on the middle of its thumbnail.
- Drag thumbnails to reorder pages. Alt+↑ / Alt+↓ moves the current page.
- **Two-page view** (key `2`, or the Single / Two-page / Book switch at the bottom). Annotations move with their page when you switch views.
- The lesson autosaves on this device (PDFs included). **Save** (Ctrl+S) writes a portable `.lesson.json` that embeds the PDFs.

## Keyboard

Press `?` for the shortcut editor. Every action can be remapped; conflicts are detected and you choose whether to move the key. Shortcuts follow the physical key, so they work the same in Latin, Cyrillic and Uzbek keyboard layouts. Shortcuts never fire while you type in a text field.

Fixed keys: Space (hold to pan), Esc (cancel / deselect / close), arrows (nudge selection, Shift = ×10; otherwise turn pages), Ctrl+wheel (zoom at cursor).
