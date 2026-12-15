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
        string outDir = SelfTestOut ?? Path.Combine(Path.GetTempPath(), "lb_selftest");
        Directory.CreateDirectory(outDir);
        string logPath = Path.Combine(outDir, "selftest.log");
        void Check(bool ok, string what)
        {
            log.AppendLine($"{(ok ? "PASS" : "FAIL")}  {what}");
            if (!ok) failures++;
            File.WriteAllText(logPath, log.ToString()); // after every step, so a hang shows where it happened
        }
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

            Check(ShortcutService.ToHotKey("F9") == (0u, 0x78u) && ShortcutService.ToHotKey("Ctrl+Shift+Z") == (6u, 0x5Au), "Shortcut text converts to a system-wide key");

            // --- Cursor tracking ---
            var cam = new CursorFollower(1920, 1080, 2);
            cam.Step(960, 540, 0);
            var rest = cam.View;
            Check(rest.Width == 960 && rest.Height == 540, "2x zoom shows a quarter of the screen, 16:9");
            cam.Step(1000, 560, 0.1);
            Check(cam.View == rest, "Small pointer movements don't move the camera");
            for (int i = 0; i < 200; i++) cam.Step(1919, 1079, 0.033);
            Check(Math.Abs(cam.View.Right - 1920) < 1 && Math.Abs(cam.View.Bottom - 1080) < 1, "Camera follows to the corner and stops at the screen edge");
            var tall = new CursorFollower(1080, 1920, 1);
            tall.Step(540, 1900, 0);
            Check(tall.View is { Width: 1080 } tv && Math.Abs(tv.Bottom - 1920) < 1, "Follows on a portrait screen");

            // --- Text ---
            await TestInlineTextAsync(Check);
            await TestScriptScrollAsync(Check);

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
            _recSettings.AskSource = false;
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

            // --- Microphone names and errors ---
            const string ruMic = "Микрофон (Realtek High Definition Audio(SST))";
            System.Text.Encoding.RegisterProvider(System.Text.CodePagesEncodingProvider.Instance);
            string misread = System.Text.Encoding.GetEncoding(1251).GetString(System.Text.Encoding.UTF8.GetBytes(ruMic));
            Check(Garbled(misread) && !Garbled(ruMic), $"Garbling check spots the old bug ({misread[..12]}…)");
            string explained = NativeRecorderService.ExplainFfmpegError($"Could not find audio only device with name [{ruMic}] among source devices of type audio.\nError opening input files: I/O error", ruMic);
            Check(explained.StartsWith("the microphone “Микрофон"), "A missing microphone is explained in plain words");
            var mics = await NativeRecorderService.DiscoverMicrophonesAsync();
            Check(mics.Count > 0 && !mics.Any(Garbled), $"Microphone names read correctly ({string.Join(", ", mics)})");

            // --- Camera pictures reach the drawing (made-up picture, the real camera stays off) ---
            var feed = new WebcamFeed();
            using (var camera = new WebcamPicture())
            {
                Check(camera.Update(StageCanvas.Device, feed) is null, "No camera picture before the first frame");
                feed.Publish(4, 2, px => { for (int i = 0; i < px.Length; i += 4) (px[i], px[i + 1], px[i + 2], px[i + 3]) = (10, 20, 200, 255); });
                var shot = camera.Update(StageCanvas.Device, feed);
                var c = shot?.GetPixelColors()[0];
                Check(shot?.SizeInPixels.Width == 4 && c is { R: 200, G: 20, B: 10 }, "Camera picture arrives with the right size and colours");
                feed.Publish(4, 2, px => Array.Fill(px, (byte)255));
                Check(camera.Update(StageCanvas.Device, feed)?.GetPixelColors()[0].G == 255, "Next camera picture replaces it");
                feed.Clear();
                Check(camera.Update(StageCanvas.Device, feed) is null, "Switching the camera off clears the picture");
            }

            // --- The other sources ---
            _recSettings.Mode = CaptureMode.FollowCursor;
            _recSettings.FollowBoard = true;
            _recSettings.FollowZoom = 2;
            await TestSourceAsync("follow-board", Check, log, outDir, i => { _pointerStagePos = new StagePoint(300 + i * 150, 300 + i * 60); StageCanvas.Invalidate(); });
            _recSettings.FollowBoard = false;
            await TestSourceAsync("follow-screen", Check, log, outDir, _ => { });
            _recSettings.Mode = CaptureMode.FullScreen;
            _recSettings.HideStudio = true;
            var tip = new Microsoft.UI.Xaml.Controls.ToolTip { Content = "Self-test tooltip" };
            Microsoft.UI.Xaml.Controls.ToolTipService.SetToolTip(StageFrameBorder, tip);
            await TestSourceAsync("screen", Check, log, outDir, i =>
            {
                if (i == 2) tip.IsOpen = true;
                if (i == 8)
                {
                    Check(tip.IsOpen && CaptureTargets.OwnWindowsInCapture() == 0, "screen: tooltips stay out of the video too");
                    tip.IsOpen = false;
                }
            });
            Microsoft.UI.Xaml.Controls.ToolTipService.SetToolTip(StageFrameBorder, null);
            var app = CaptureTargets.ListWindows().FirstOrDefault(w => w.Title.Contains("LB-CAPTURE-TARGET"));
            if (app is not null)
            {
                _recSettings.Mode = CaptureMode.Window;
                _sourceWindow = app.Handle;
                await TestSourceAsync("window", Check, log, outDir, _ => { });
            }
            else log.AppendLine("SKIP  window recording (no window titled LB-CAPTURE-TARGET)");
        }
        catch (Exception ex)
        {
            log.AppendLine($"FAIL  exception: {ex}");
            failures++;
        }

        log.AppendLine(failures == 0 ? "RESULT OK" : $"RESULT {failures} FAILURE(S)");
        await File.WriteAllTextAsync(logPath, log.ToString());
        _closingConfirmed = true;
        Application.Current.Exit();
    }

    /// <summary>UTF-8 Cyrillic read as Windows-1251: "Р" or "С" followed by a character UTF-8 never starts a letter with.</summary>
    private static bool Garbled(string s) =>
        System.Text.RegularExpressions.Regex.IsMatch(s, "[РС][ЂЃ‚ѓ„…†‡€‰Љ‹ЊЌЋЏђ‘’“”•–—™љ›њќћџ\u00A0ЎўЈ¤Ґ¦§Ё©Є«¬\u00AD®Ї°±Ііґµ¶·ё№є»јЅѕї]");

    private async Task TestSourceAsync(string name, Action<bool, string> check, StringBuilder log, string outDir, Action<int> act)
    {
        _lessonTitle = "selftest-" + name;
        await StartRecordingFlowAsync();
        check(_recorder.IsRecording, $"{name}: recording started ({TxtToast.Text})");
        if (!_recorder.IsRecording) return;
        check(_hiddenFromCapture == (_recSettings is { RecordsBoard: false, HideStudio: true, Mode: not CaptureMode.Window }), $"{name}: app hidden from capture = {_hiddenFromCapture}");
        for (int i = 0; i < 10; i++) { act(i); await Task.Delay(200); }
        await StopRecordingFlowAsync();
        var clip = _clips.FirstOrDefault();
        check(clip is not null && clip.FileName.Contains("selftest-" + name) && clip.SizeBytes > 5_000, $"{name}: MP4 written ({NativeRecorderService.FormatBytes(clip?.SizeBytes ?? 0)})");
        check(!_hiddenFromCapture, $"{name}: app visible to capture again");
        log.AppendLine($"CLIP  {clip?.FilePath}");
    }

    private async Task TestInlineTextAsync(Action<bool, string> check)
    {
        int steps = ActivePage.History.Count;
        var txt = AddTextItemAt(new StagePoint(300, 300));
        OpenInlineEditorFromClick(txt, isNew: true);
        check(InlineTextBox.Visibility == Visibility.Visible && IsTypingFocus(), "Text box takes the keyboard during the click, not later");
        await Task.Delay(150);
        check(InlineTextBox.Visibility == Visibility.Visible && IsTypingFocus(), "New text box opens with the keyboard in it");
        InlineTextBox.Text = "She is reading\rThey are playing football in the park with all of their friends from school today and again tomorrow";
        await Task.Delay(150);
        check(txt.Text.Split('\n').Length == 2 && !txt.Text.Contains('\r'), "Line breaks are stored as \\n");

        double scale = StageCanvas.ActualWidth / StudioConstants.StageWidth;
        var (boxW, boxH) = TextItemLayout.Measure(txt);
        check(Math.Abs(InlineTextBox.ActualHeight - boxH * scale) < 6, $"Editor height matches the drawn text ({InlineTextBox.ActualHeight:0.0} vs {boxH * scale:0.0})");
        check(Math.Abs(InlineTextBox.ActualWidth - boxW * scale) < 10, $"Editor width matches the drawn text ({InlineTextBox.ActualWidth:0.0} vs {boxW * scale:0.0})");

        _style.ColorHex = "#22C55E";
        float size = txt.FontSize;
        ApplyColorToSelection("#22C55E");
        SyncActiveInlineTextStyle();
        check(_editingItemId == txt.Id && txt.ColorHex == "#22C55E" && txt.FontSize == size, "Changing colour keeps the editor open and the size unchanged");
        CloseInlineEditor(commit: true);
        check(ActivePage.History.Count == steps + 1, $"Typing is one undo step ({ActivePage.History.Count - steps})");

        OpenInlineEditor(txt);
        CloseInlineEditor(commit: true);
        check(ActivePage.History.Count == steps + 1, "Opening and closing without a change adds no undo step");

        OpenInlineEditor(AddTextItemAt(new StagePoint(1900, 1070)), isNew: true);
        var edge = (TextItem)EditingItem!;
        check(edge.X + 240 < StudioConstants.StageWidth && edge.Y + edge.FontSize < StudioConstants.StageHeight, "Text started in the corner stays on the board");
        CloseInlineEditor(commit: true);
        check(ActivePage.Items.Count == 1 && ActivePage.History.Count == steps + 1, "An empty text box leaves nothing behind");
        DoUndo();
        check(ActivePage.Items.Count == 0, "Undo removes the text");
    }

    private async Task TestScriptScrollAsync(Action<bool, string> check)
    {
        _showPresenterDrawer = true;
        _activeDrawerTab = "script";
        ApplyPanelLayout();
        SyncDrawerTabStyles();
        TxtSpeakerNotes.Text = string.Join("\r", Enumerable.Range(1, 120).Select(i => $"Line {i} of the script"));
        await Task.Delay(300);
        check(ScriptScroller is { ScrollableHeight: > 500 }, "Long script can scroll");
        if (ScriptScroller is not { } sv) return;

        async Task<double> Measure(double speed)
        {
            SliderScrollSpeed.Value = speed;
            SetAutoScroll(true, fromTop: true);
            await Task.Delay(400);
            double from = sv.VerticalOffset;
            var sw = Stopwatch.StartNew();
            await Task.Delay(1500);
            return (sv.VerticalOffset - from) / sw.Elapsed.TotalSeconds;
        }
        _scriptHoldUntilMs = 0;
        double slow = await Measure(10), wantSlow = ScriptPixelsPerSecond;
        double fast = await Measure(40), wantFast = ScriptPixelsPerSecond;
        check(Math.Abs(slow - wantSlow) < wantSlow * 0.2, $"10 lines/min scrolls at {slow:0.0} px/s (wanted {wantSlow:0.0})");
        check(Math.Abs(fast - wantFast) < wantFast * 0.2, $"40 lines/min scrolls at {fast:0.0} px/s (wanted {wantFast:0.0})");

        SetAutoScroll(false);
        await Task.Delay(100);
        double still = sv.VerticalOffset;
        await Task.Delay(400);
        check(Math.Abs(sv.VerticalOffset - still) < 0.5, "Switching it off stops the script");

        sv.ChangeView(null, 900, null, true);
        await Task.Delay(100);
        SetAutoScroll(true);
        await Task.Delay(300);
        check(sv.VerticalOffset >= 900, $"Carries on from where you scrolled to ({sv.VerticalOffset:0})");
        SetAutoScroll(false);
        TxtSpeakerNotes.Text = "";
        await Task.Delay(200);
        check(ActivePage.SpeakerNotes.Length == 0, "Script text is stored on the page");
    }
}
