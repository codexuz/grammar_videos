using System.Diagnostics;
using System.Text;
using LessonBoardWinUI.Models;
using LessonBoardWinUI.Services;
using Microsoft.UI.Xaml;

namespace LessonBoardWinUI;

/// <summary>
/// Automated smoke test: LessonBoardStudio.exe --selftest &lt;pdf&gt; &lt;outDir&gt;.
/// Exercises PDF import, two-page/book regrouping, drawing, undo, save/load, the
/// shortcut conflict logic and a real recording (with a deliberate UI stall),
/// then writes selftest.log and exits.
/// </summary>
public sealed partial class MainWindow
{
    public static string? SelfTestPdf { get; set; }
    public static string? SelfTestOut { get; set; }

    private async Task RunSelfTestAsync()
    {
        var log = new StringBuilder();
        int failures = 0;
        void Check(bool ok, string what)
        {
            log.AppendLine($"{(ok ? "PASS" : "FAIL")}  {what}");
            if (!ok) failures++;
        }

        string outDir = SelfTestOut ?? Path.Combine(Path.GetTempPath(), "lb_selftest");
        Directory.CreateDirectory(outDir);
        try
        {
            await Task.Delay(800);

            // --- Shortcuts ---
            var sc = new ShortcutService(null);
            Check(sc.TryLookup("P", out var a1) && a1 == ShortcutAction.ToolPen, "P selects pen");
            Check(sc.TryLookup("Ctrl+Shift+Z", out var a2) && a2 == ShortcutAction.Redo, "Ctrl+Shift+Z is redo");
            var taken = sc.Assign(ShortcutAction.ToolLaser, "P");
            Check(taken == ShortcutAction.ToolPen && sc.TryLookup("P", out var a3) && a3 == ShortcutAction.ToolLaser && sc.Get(ShortcutAction.ToolPen).Count == 0,
                "Reassigning P moves it from Pen to Laser (no double binding)");
            Check(ShortcutService.ReservedReason("Space") is not null && ShortcutService.ReservedReason("Ctrl+C") is not null, "Space / Ctrl+C are reserved");
            var dupes = ShortcutService.All.SelectMany(d => d.Defaults.Select(c => (c, d.Action))).GroupBy(x => x.c).Where(g => g.Count() > 1).Select(g => g.Key).ToList();
            Check(dupes.Count == 0, "No default shortcut is bound twice" + (dupes.Count > 0 ? ": " + string.Join(",", dupes) : ""));

            // --- PDF import ---
            if (SelfTestPdf is null || !File.Exists(SelfTestPdf)) throw new FileNotFoundException("Self-test PDF missing", SelfTestPdf);
            await AddPdfAsync(SelfTestPdf, null);
            int pdfPages = _pdfs.PageCount(null);
            Check(pdfPages > 0 && _pages.Count == pdfPages, $"PDF imported as {pdfPages} pages (lesson has {_pages.Count})");
            await Task.Delay(500);
            Check(_pdfs.TryGetPage(ActivePage.PdfId, 1) is not null, "First page bitmap rendered");

            // Draw on page 2 (if any) and check it survives regrouping.
            int target = Math.Min(1, _pages.Count - 1);
            await SelectPageAsync(target);
            var stroke = new StrokeItem { ColorHex = "#EF4444", Width = 6, Points = [new(700, 400), new(900, 500), new(1100, 450)] };
            ActivePage.Items.Add(stroke);
            CommitChange();
            Check(ActivePage.CanUndo, "Drawing creates an undo step");
            DoUndo();
            Check(ActivePage.Items.Count == 0, "Undo removes the drawing");
            DoRedo();
            Check(ActivePage.Items.Count == 1, "Redo restores it");

            if (pdfPages >= 2)
            {
                ApplyPdfLayout(PdfLayoutMode.Spread);
                int expected = (pdfPages + 1) / 2;
                Check(_pages.Count == expected, $"Two-page view: {pdfPages} pages → {_pages.Count} spreads (expected {expected})");
                Check(_pages[0].PdfPageNumber == 1 && _pages[0].PdfPageNumber2 == 2, "First spread shows pages 1–2");
                Check(_pages.Sum(p => p.Items.Count) == 1, "Drawing kept in two-page view");

                ApplyPdfLayout(PdfLayoutMode.Book);
                Check(_pages[0].PdfPageNumber2 is null && (_pages.Count < 2 || _pages[1].PdfPageNumber == 2), "Book view: cover alone, then 2–3");

                ApplyPdfLayout(PdfLayoutMode.Single);
                Check(_pages.Count == pdfPages, "Back to single pages");
                var back = _pages[target].Items.OfType<StrokeItem>().FirstOrDefault();
                Check(back is not null && MathF.Abs(back.Points[0].X - 700) < 1 && MathF.Abs(back.Points[0].Y - 400) < 1,
                    $"Drawing returns to the same page and position ({back?.Points[0].X:0.0},{back?.Points[0].Y:0.0})");
            }

            // --- Page ops ---
            int before = _pages.Count;
            InsertBlankAfter(0);
            Check(_pages.Count == before + 1 && !_pages[1].IsPdf && _activePageIndex == 1, "Insert blank board after page 1");
            MovePageTo(1, 0);
            Check(!_pages[0].IsPdf, "Drag-reorder moves the board to the top");
            DuplicatePage(0);
            Check(_pages.Count == before + 2, "Duplicate page");

            // --- Save / load ---
            string proj = Path.Combine(outDir, "selftest.lesson.json");
            _currentFilePath = proj;
            Check(await SaveAsync(saveAs: false) && File.Exists(proj), "Lesson saved");
            int savedCount = _pages.Count;
            await LoadProjectFileAsync(proj, quiet: true);
            Check(_pages.Count == savedCount && _pages.Sum(p => p.Items.Count) == 1, "Lesson re-opened with pages and drawings");

            // --- Recording (stall the UI thread on purpose; video must still be continuous) ---
            _recSettings.MicEnabled = false;
            _recSettings.Countdown = false;
            _recSettings.Mode = CaptureMode.StudioCanvas;
            _recSettings.Resolution = ResolutionPreset.FullHd1080p;
            _recSettings.Fps = 30;
            _recSettings.OutputFolder = outDir;
            _recSettings.Encoder = EncoderChoice.Auto;
            await SelectPageAsync(1);
            await StartRecordingFlowAsync();
            Check(_recorder.IsRecording, $"Recording started ({_recorder.EncoderName})");
            var sw = Stopwatch.StartNew();
            for (int i = 0; i < 8; i++)
            {
                await Task.Delay(400);
                await SelectPageAsync((_activePageIndex + 1) % _pages.Count);
                _laserTrail.Add(new LaserTrailPoint(300 + i * 100, 300, _clock.ElapsedMilliseconds));
                if (i == 3) Thread.Sleep(700); // simulated freeze of the UI thread
            }
            await TogglePauseAsync();
            await Task.Delay(1000);
            await TogglePauseAsync();
            await Task.Delay(1000);
            double recorded = _recorder.Elapsed.TotalSeconds;
            long written = _recorder.FramesWritten, dup = _recorder.DuplicatedFrames, dropped = _recorder.DroppedFrames;
            await StopRecordingFlowAsync();
            var clip = _clips.FirstOrDefault();
            Check(clip is not null && File.Exists(clip.FilePath) && new FileInfo(clip.FilePath).Length > 10_000,
                $"MP4 written: {clip?.FilePath} ({NativeRecorderService.FormatBytes(clip?.SizeBytes ?? 0)})");
            log.AppendLine($"INFO  recorded {recorded:0.00}s (pause excluded) · frames {written} · repeated {dup} · dropped {dropped} · encoder {_recorder.EncoderName}");
            log.AppendLine($"CLIP  {clip?.FilePath}");
            log.AppendLine($"EXPECT_SECONDS {recorded:0.00}");
        }
        catch (Exception ex)
        {
            log.AppendLine($"FAIL  exception: {ex}");
            failures++;
        }

        log.AppendLine(failures == 0 ? "RESULT OK" : $"RESULT {failures} FAILURE(S)");
        await File.WriteAllTextAsync(Path.Combine(outDir, "selftest.log"), log.ToString());
        _closingConfirmed = true;
        Application.Current.Exit();
    }
}
