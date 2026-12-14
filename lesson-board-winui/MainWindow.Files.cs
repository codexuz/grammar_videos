using System.Runtime.InteropServices.WindowsRuntime;
using LessonBoardWinUI.Models;
using LessonBoardWinUI.Services;
using Microsoft.Graphics.Canvas;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Windows.ApplicationModel.DataTransfer;
using Windows.Storage;
using Windows.Storage.Pickers;
using Windows.Storage.Streams;
using WinRT.Interop;

namespace LessonBoardWinUI;

public sealed partial class MainWindow
{
    private static readonly string[] ImageExts = [".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif"];

    // ==================== PDF ====================

    private async void BtnOpenPdf_Click(object sender, RoutedEventArgs e)
    {
        var picker = new FileOpenPicker { SuggestedStartLocation = PickerLocationId.DocumentsLibrary };
        picker.FileTypeFilter.Add(".pdf");
        InitializeWithWindow.Initialize(picker, WindowNative.GetWindowHandle(this));
        var files = await picker.PickMultipleFilesAsync();
        if (files.Count > 0) await ImportFilesAsync(files.Select(f => f.Path).ToList(), insertAt: null);
    }

    /// <summary>A fresh lesson that is just one untouched board gets replaced instead of kept.</summary>
    private bool LessonIsPristine() => _pages.Count == 1 && !_pages[0].IsPdf && !_pages[0].HasContent;

    /// <summary>Insert every page of a PDF after the current page (or at <paramref name="insertAt"/>).</summary>
    private async Task AddPdfAsync(string path, int? insertAt)
    {
        try
        {
            ShowToast($"Opening {Path.GetFileName(path)}…");
            var (id, count) = await _pdfs.AddAsync(path);
            if (count == 0) { ShowToast("That PDF has no pages"); return; }

            bool replace = LessonIsPristine();
            if (replace)
            {
                _pages.Clear();
                _thumbs.Clear();
                if (_lessonTitle.StartsWith("English Grammar Lesson", StringComparison.Ordinal) || string.IsNullOrWhiteSpace(_lessonTitle))
                {
                    _lessonTitle = Path.GetFileNameWithoutExtension(path);
                    bool prev = _suppressUiEvents;
                    _suppressUiEvents = true;
                    TxtLessonTitle.Text = _lessonTitle;
                    _suppressUiEvents = prev;
                }
            }

            int at = replace ? 0 : Math.Clamp(insertAt ?? _activePageIndex + 1, 0, _pages.Count);
            var newPages = Enumerable.Range(1, count).Select(n => new LessonPage
            {
                Kind = "pdf",
                PdfId = id,
                PdfPageNumber = n,
                Label = $"PDF p.{n}",
                Background = BoardBackground.White,
            }).ToList();
            _pages.InsertRange(at, newPages);
            _activePageIndex = at;
            _dirty = true;

            if (_settings.PdfLayout != PdfLayoutMode.Single)
            {
                ApplyPdfLayout(_settings.PdfLayout);
            }
            else
            {
                RebuildPagesSidebar();
                await SelectPageAsync(at);
            }
            ShowToast($"Added {Path.GetFileName(path)} — {count} page{(count == 1 ? "" : "s")}");
        }
        catch (Exception ex)
        {
            ShowToast($"Couldn't open the PDF: {ex.Message}");
        }
    }

    // ==================== IMAGES ====================

    private async void BtnInsertImage_Click(object sender, RoutedEventArgs e)
    {
        var picker = new FileOpenPicker { SuggestedStartLocation = PickerLocationId.PicturesLibrary };
        foreach (var ext in ImageExts) picker.FileTypeFilter.Add(ext);
        InitializeWithWindow.Initialize(picker, WindowNative.GetWindowHandle(this));
        var files = await picker.PickMultipleFilesAsync();
        int n = 0;
        foreach (var f in files) await AddImageBytesToBoardAsync(await File.ReadAllBytesAsync(f.Path), n++);
    }

    private async Task AddImageBytesToBoardAsync(byte[] bytes, int cascade = 0, StagePoint? at = null)
    {
        try
        {
            using var ms = new InMemoryRandomAccessStream();
            await ms.WriteAsync(bytes.AsBuffer());
            ms.Seek(0);
            var bmp = await CanvasBitmap.LoadAsync(StageCanvas, ms);

            // Store as PNG so lesson files stay portable even for WebP/GIF input.
            string key = Guid.NewGuid().ToString("N");
            _imageCache[key] = bmp;
            using var png = new InMemoryRandomAccessStream();
            await bmp.SaveAsync(png, CanvasBitmapFileFormat.Png);
            var pngBytes = new byte[png.Size];
            png.Seek(0);
            await png.ReadAsync(pngBytes.AsBuffer(), (uint)png.Size, InputStreamOptions.None);

            float scale = MathF.Min(1f, MathF.Min(760f / (float)bmp.Size.Width, 540f / (float)bmp.Size.Height));
            float w = (float)bmp.Size.Width * scale;
            float h = (float)bmp.Size.Height * scale;
            float cx = at?.X ?? StudioConstants.StageWidth / 2f;
            float cy = at?.Y ?? StudioConstants.StageHeight / 2f;

            var item = new ImageItem
            {
                X = cx - w / 2f + cascade * 32f,
                Y = cy - h / 2f + cascade * 32f,
                Width = w,
                Height = h,
                ImageKey = key,
                Base64Png = Convert.ToBase64String(pngBytes),
            };
            ActivePage.Items.Add(item);
            _selectedId = item.Id;
            _activeTool = ToolType.Select;
            SyncToolRailHighlights();
            SyncPropertiesVisibility();
            CommitChange();
            ShowToast("Image added — drag to move, corners to resize");
        }
        catch (Exception ex)
        {
            ShowToast($"Couldn't add the image: {ex.Message}");
        }
    }

    private async Task<bool> TryPasteClipboardImageAsync()
    {
        try
        {
            var content = Clipboard.GetContent();
            if (content.Contains(StandardDataFormats.Bitmap))
            {
                var streamRef = await content.GetBitmapAsync();
                using var stream = await streamRef.OpenReadAsync();
                var bytes = new byte[stream.Size];
                await stream.ReadAsync(bytes.AsBuffer(), (uint)stream.Size, InputStreamOptions.None);
                await AddImageBytesToBoardAsync(bytes);
                return true;
            }
            if (content.Contains(StandardDataFormats.StorageItems))
            {
                var items = await content.GetStorageItemsAsync();
                await ImportFilesAsync(items.OfType<StorageFile>().Select(f => f.Path).ToList(), insertAt: null);
                return true;
            }
            if (content.Contains(StandardDataFormats.Text))
            {
                // Pasted text becomes a text box in the middle of the board.
                string text = (await content.GetTextAsync()).Trim();
                if (text.Length == 0) return false;
                var txt = new TextItem
                {
                    X = 560, Y = 460, Width = 800, Text = text.Length > 600 ? text[..600] : text,
                    FontSize = _style.FontSize, FontFamily = _style.FontFamily, Bold = _style.Bold,
                    ColorHex = _style.TextBgEnabled ? "#0F172A" : _style.ColorHex, BgEnabled = _style.TextBgEnabled, BgColorHex = _style.TextBgColorHex,
                };
                ActivePage.Items.Add(txt);
                _selectedId = txt.Id;
                CommitChange();
                SyncPropertiesVisibility();
                return true;
            }
        }
        catch { }
        ShowToast("Nothing to paste — copy an image, file or text first");
        return false;
    }

    // ==================== DROP ====================

    private void StageViewport_DragOver(object sender, DragEventArgs e)
    {
        if (!e.DataView.Contains(StandardDataFormats.StorageItems) && !e.DataView.Contains(StandardDataFormats.Bitmap)) return;
        e.AcceptedOperation = DataPackageOperation.Copy;
        e.DragUIOverride.Caption = "Add to lesson";
        DropOverlay.Visibility = Visibility.Visible;
    }

    private void StageViewport_DragLeave(object sender, DragEventArgs e) => DropOverlay.Visibility = Visibility.Collapsed;

    private async void StageViewport_Drop(object sender, DragEventArgs e)
    {
        DropOverlay.Visibility = Visibility.Collapsed;
        var pos = e.GetPosition(StageCanvas);
        var world = StageToWorld(ClientToStage(pos));
        if (e.DataView.Contains(StandardDataFormats.StorageItems))
        {
            var items = await e.DataView.GetStorageItemsAsync();
            await ImportFilesAsync(items.OfType<StorageFile>().Select(f => f.Path).ToList(), insertAt: null, dropPoint: world);
        }
        else if (e.DataView.Contains(StandardDataFormats.Bitmap))
        {
            var streamRef = await e.DataView.GetBitmapAsync();
            using var stream = await streamRef.OpenReadAsync();
            var bytes = new byte[stream.Size];
            await stream.ReadAsync(bytes.AsBuffer(), (uint)stream.Size, InputStreamOptions.None);
            await AddImageBytesToBoardAsync(bytes, at: world);
        }
    }

    /// <summary>Handles any mix of PDFs, images and lesson files (drag-drop, paste, file pickers).</summary>
    private async Task ImportFilesAsync(List<string> paths, int? insertAt, StagePoint? dropPoint = null)
    {
        int imageIdx = 0;
        int? at = insertAt;
        foreach (var path in paths)
        {
            string ext = Path.GetExtension(path).ToLowerInvariant();
            if (ext == ".pdf")
            {
                int before = _pages.Count;
                await AddPdfAsync(path, at);
                if (at is int a) at = a + (_pages.Count - before);
            }
            else if (ImageExts.Contains(ext))
            {
                await AddImageBytesToBoardAsync(await File.ReadAllBytesAsync(path), imageIdx++, dropPoint);
            }
            else if (ext == ".json" || path.EndsWith(".lesson", StringComparison.OrdinalIgnoreCase))
            {
                if (await ConfirmDiscardAsync()) await LoadProjectFileAsync(path);
                return;
            }
            else
            {
                ShowToast($"{Path.GetFileName(path)}: only PDF, images and lesson files can be added");
            }
        }
    }

    // ==================== PROJECT FILES ====================

    private SavedLessonProject BuildProjectPayload() => new()
    {
        LessonTitle = _lessonTitle,
        Pdfs = _pdfs.Documents.ToList(),
        PdfPath = _pdfs.Documents.FirstOrDefault()?.Path,
        LowerThird = _lowerThird,
        Pages = _pages,
        ActivePage = _activePageIndex,
    };

    private async void BtnSaveProject_Click(object sender, RoutedEventArgs e) => await SaveAsync(saveAs: false);
    private async void MnuSaveAs_Click(object sender, RoutedEventArgs e) => await SaveAsync(saveAs: true);

    private static string SanitizeFileName(string? name, string fallback)
    {
        var raw = string.IsNullOrWhiteSpace(name) ? fallback : name.Trim();
        var invalid = Path.GetInvalidFileNameChars();
        var clean = new string(raw.Select(c => invalid.Contains(c) ? '_' : c).ToArray()).Trim(' ', '.');
        return string.IsNullOrWhiteSpace(clean) ? fallback : clean;
    }

    private async Task<bool> SaveAsync(bool saveAs)
    {
        CloseInlineEditor(commit: true);
        string? path = saveAs ? null : _currentFilePath;
        if (path is null)
        {
            try
            {
                var picker = new FileSavePicker
                {
                    SuggestedStartLocation = PickerLocationId.DocumentsLibrary,
                    SuggestedFileName = SanitizeFileName(_lessonTitle, "Lesson"),
                };
                // WinRT FileSavePicker only accepts single-dot extensions (compound ".lesson.json" throws 0x80070057)
                picker.FileTypeChoices.Add("LessonBoard Lesson (*.json)", [".json"]);
                picker.FileTypeChoices.Add("LessonBoard File (*.lesson)", [".lesson"]);
                InitializeWithWindow.Initialize(picker, WindowNative.GetWindowHandle(this));
                var file = await picker.PickSaveFileAsync();
                if (file is null) return false;
                path = file.Path;
            }
            catch (Exception ex)
            {
                ShowToast($"Could not open Save dialog: {ex.Message}");
                return false;
            }
        }
        try
        {
            await ProjectStorageService.SaveAsync(path, BuildProjectPayload());
            _currentFilePath = path;
            _dirty = false;
            AddRecent(path);
            UpdateWindowTitle();
            ShowToast($"Saved {Path.GetFileName(path)}");
            return true;
        }
        catch (Exception ex)
        {
            ShowToast($"Save failed: {ex.Message}");
            return false;
        }
    }

    private async void BtnLoadProject_Click(object sender, RoutedEventArgs e)
    {
        if (!await ConfirmDiscardAsync()) return;
        try
        {
            var picker = new FileOpenPicker { SuggestedStartLocation = PickerLocationId.DocumentsLibrary };
            picker.FileTypeFilter.Add(".json");
            picker.FileTypeFilter.Add(".lesson");
            InitializeWithWindow.Initialize(picker, WindowNative.GetWindowHandle(this));
            var file = await picker.PickSingleFileAsync();
            if (file is not null) await LoadProjectFileAsync(file.Path);
        }
        catch (Exception ex)
        {
            ShowToast($"Could not open file picker: {ex.Message}");
        }
    }

    private async Task LoadProjectFileAsync(string path, bool quiet = false, bool isAutosave = false)
    {
        try
        {
            var proj = await ProjectStorageService.LoadAsync(path);
            if (proj is null || proj.Pages.Count == 0) { ShowToast("That lesson file is empty"); return; }

            CloseInlineEditor(commit: false);
            _pdfs.Clear();
            _thumbs.Clear();
            var missing = new List<string>();
            foreach (var pdf in proj.Pdfs)
            {
                if (File.Exists(pdf.Path))
                {
                    try { await _pdfs.AddAsync(pdf.Path, pdf.Id); } catch { missing.Add(Path.GetFileName(pdf.Path)); }
                }
                else missing.Add(Path.GetFileName(pdf.Path));
            }

            // Pages whose PDF is gone become blank boards so the drawings are not lost.
            foreach (var p in proj.Pages.Where(p => p.Kind == "pdf" && _pdfs.Resolve(p.PdfId) != p.PdfId))
            {
                if (_pdfs.Documents.Any(d => d.Id == p.PdfId)) continue;
                p.Kind = "blank";
                p.Label = $"Missing PDF p.{p.PdfPageNumber}";
                p.PdfPageNumber = null;
                p.PdfPageNumber2 = null;
            }

            _lessonTitle = proj.LessonTitle;
            bool prev = _suppressUiEvents;
            _suppressUiEvents = true;
            TxtLessonTitle.Text = _lessonTitle;
            _suppressUiEvents = prev;
            _lowerThird.Visible = proj.LowerThird.Visible;
            _lowerThird.Title = proj.LowerThird.Title;
            _lowerThird.Subtitle = proj.LowerThird.Subtitle;
            _lowerThird.AccentHex = proj.LowerThird.AccentHex;
            _lowerThird.Position = proj.LowerThird.Position;
            SyncLowerThirdUi();

            _pages.Clear();
            _pages.AddRange(proj.Pages);

            foreach (var img in _pages.SelectMany(p => p.Items).OfType<ImageItem>())
            {
                if (string.IsNullOrEmpty(img.Base64Png) || _imageCache.ContainsKey(img.ImageKey)) continue;
                try
                {
                    var bytes = Convert.FromBase64String(img.Base64Png);
                    using var ms = new InMemoryRandomAccessStream();
                    await ms.WriteAsync(bytes.AsBuffer());
                    ms.Seek(0);
                    _imageCache[img.ImageKey] = await CanvasBitmap.LoadAsync(StageCanvas, ms);
                }
                catch { }
            }

            // Keep the saved layout in sync with the current single / two-page setting.
            bool hasSpreads = _pages.Any(p => p.PdfPageNumber2 is not null);
            _activePageIndex = Math.Clamp(proj.ActivePage, 0, _pages.Count - 1);
            _currentFilePath = isAutosave ? null : path;
            _dirty = isAutosave;
            if (!isAutosave) AddRecent(path);
            UpdateWindowTitle();
            ResetZoom();

            prev = _suppressUiEvents;
            _suppressUiEvents = true;
            RbPdfLayout.SelectedIndex = hasSpreads ? (int)(_settings.PdfLayout == PdfLayoutMode.Single ? PdfLayoutMode.Spread : _settings.PdfLayout) : 0;
            _settings.PdfLayout = (PdfLayoutMode)RbPdfLayout.SelectedIndex;
            _suppressUiEvents = prev;

            RebuildPagesSidebar();
            await SelectPageAsync(_activePageIndex);
            if (missing.Count > 0) ShowToast($"Opened, but these PDFs were not found: {string.Join(", ", missing)}");
            else if (!quiet) ShowToast(isAutosave ? "Restored your last session" : $"Opened {Path.GetFileName(path)}");
        }
        catch (Exception ex)
        {
            ShowToast($"Couldn't open the lesson: {ex.Message}");
        }
    }

    private void UpdateWindowTitle()
    {
        string name = _currentFilePath is null ? _lessonTitle : Path.GetFileName(_currentFilePath);
        Title = $"{name} — LessonBoard Studio";
    }

    private void AddRecent(string path)
    {
        _settings.RecentFiles.RemoveAll(p => string.Equals(p, path, StringComparison.OrdinalIgnoreCase));
        _settings.RecentFiles.Insert(0, path);
        if (_settings.RecentFiles.Count > 8) _settings.RecentFiles.RemoveRange(8, _settings.RecentFiles.Count - 8);
        SaveSettingsNow();
        RebuildRecentMenu();
    }

    private void RebuildRecentMenu()
    {
        MnuRecent.Items.Clear();
        var existing = _settings.RecentFiles.Where(File.Exists).ToList();
        if (existing.Count == 0)
        {
            MnuRecent.Items.Add(new MenuFlyoutItem { Text = "No recent lessons", IsEnabled = false });
            return;
        }
        foreach (var path in existing)
        {
            var item = new MenuFlyoutItem { Text = Path.GetFileName(path) };
            ToolTipService.SetToolTip(item, path);
            item.Click += async (_, _) => { if (await ConfirmDiscardAsync()) await LoadProjectFileAsync(path); };
            MnuRecent.Items.Add(item);
        }
    }

    /// <summary>Ask before throwing away unsaved work. Returns true when it is OK to continue.</summary>
    private async Task<bool> ConfirmDiscardAsync()
    {
        if (!_dirty || LessonIsPristine()) return true;
        var dlg = NewDialog("Save changes first?", "This lesson has changes that aren't saved to a file yet.", "Save", "Cancel");
        dlg.SecondaryButtonText = "Don't save";
        var r = await ShowDialogAsync(dlg);
        if (r == ContentDialogResult.Primary) return await SaveAsync(saveAs: false);
        return r == ContentDialogResult.Secondary;
    }

    private async void MnuNew_Click(object sender, RoutedEventArgs e) => await NewLessonAsync();

    private async Task NewLessonAsync()
    {
        if (_recorder.IsRecording) { ShowToast("Stop recording before starting a new lesson"); return; }
        if (!await ConfirmDiscardAsync()) return;
        CloseInlineEditor(commit: false);
        _pdfs.Clear();
        _thumbs.Clear();
        _pages.Clear();
        _pages.Add(NewBoard("Board 1"));
        _activePageIndex = 0;
        _currentFilePath = null;
        _lessonTitle = "English Grammar Lesson";
        bool prev = _suppressUiEvents;
        _suppressUiEvents = true;
        TxtLessonTitle.Text = _lessonTitle;
        _suppressUiEvents = prev;
        _dirty = false;
        _nextBadgeNum = 1;
        UpdateWindowTitle();
        ResetZoom();
        RebuildPagesSidebar();
        await SelectPageAsync(0);
        ShowToast("New lesson");
    }

    // ==================== AUTOSAVE ====================

    private bool _autosaving;

    private async Task AutosaveAsync(bool force = false)
    {
        if (_autosaving || (!_dirty && !force) || SelfTestMode) return;
        if (LessonIsPristine())
        {
            try { File.Delete(ProjectStorageService.AutosavePath); } catch { }
            return;
        }
        _autosaving = true;
        try
        {
            await ProjectStorageService.SaveAsync(ProjectStorageService.AutosavePath, BuildProjectPayload());
            if (_currentFilePath is not null && _dirty)
            {
                // Lessons that already have a file are saved in place too.
                await ProjectStorageService.SaveAsync(_currentFilePath, BuildProjectPayload());
                _dirty = false;
            }
        }
        catch { }
        finally
        {
            _autosaving = false;
        }
    }

    private async Task RestoreAutosaveAsync()
    {
        RebuildRecentMenu();
        var path = ProjectStorageService.AutosavePath;
        if (!File.Exists(path)) return;
        await LoadProjectFileAsync(path, isAutosave: true);
    }

    // ==================== EXPORT ====================

    private async void BtnExportPng_Click(object sender, RoutedEventArgs e) => await ExportPngAsync();

    private async Task ExportPngAsync()
    {
        CloseInlineEditor(commit: true);
        StorageFile? file;
        try
        {
            var picker = new FileSavePicker
            {
                SuggestedStartLocation = PickerLocationId.PicturesLibrary,
                SuggestedFileName = $"{SanitizeFileName(_lessonTitle, "Lesson")}_page-{_activePageIndex + 1}",
            };
            picker.FileTypeChoices.Add("PNG image", [".png"]);
            InitializeWithWindow.Initialize(picker, WindowNative.GetWindowHandle(this));
            file = await picker.PickSaveFileAsync();
        }
        catch (Exception ex)
        {
            ShowToast($"Export failed: {ex.Message}");
            return;
        }
        if (file is null) return;

        // Make sure the sharp page bitmap is ready, not the thumbnail.
        if (ActivePage.IsPdf)
        {
            await _pdfs.RenderPageAsync(StageCanvas, ActivePage.PdfId, ActivePage.PdfPageNumber!.Value);
            if (ActivePage.PdfPageNumber2 is int n2) await _pdfs.RenderPageAsync(StageCanvas, ActivePage.PdfId, n2);
        }
        using var rt = new CanvasRenderTarget(StageCanvas, StudioConstants.StageWidth, StudioConstants.StageHeight, 96f);
        using (var ds = rt.CreateDrawingSession())
        {
            Win2DStudioRenderer.Render(ds, rt, StudioConstants.StageWidth, StudioConstants.StageHeight,
                BuildRenderContext(isExportFrame: true) with { Webcam = _webcamPicture.Update(StageCanvas.Device, _webcam.Feed) });
        }
        using var stream = await file.OpenAsync(FileAccessMode.ReadWrite);
        stream.Size = 0;
        await rt.SaveAsync(stream, CanvasBitmapFileFormat.Png);
        ShowToast($"Exported {file.Name} (1920×1080)");
    }
}
