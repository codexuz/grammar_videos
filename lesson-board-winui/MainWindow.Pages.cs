using LessonBoardWinUI.Models;
using LessonBoardWinUI.Services;
using Microsoft.Graphics.Canvas.UI.Xaml;
using Microsoft.UI;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using Windows.ApplicationModel.DataTransfer;
using Windows.Foundation;
using Windows.Storage;
using Windows.UI;

namespace LessonBoardWinUI;

public sealed partial class MainWindow
{
    private readonly Dictionary<string, CanvasImageSource> _thumbs = [];
    private string? _draggingPageId;
    private bool _thumbQueueRunning;

    // ==================== SIDEBAR ====================

    private void RebuildPagesSidebar()
    {
        TxtPagesHeader.Text = $"PAGES · {_pages.Count}";
        PagesListPanel.Children.Clear();

        string? lastPdf = null;
        for (int i = 0; i < _pages.Count; i++)
        {
            var page = _pages[i];
            // Small divider label when a different PDF starts (lessons can mix several PDFs).
            if (page.IsPdf && _pdfs.Documents.Count > 1 && _pdfs.Resolve(page.PdfId) != lastPdf)
            {
                PagesListPanel.Children.Add(new TextBlock
                {
                    Text = Path.GetFileNameWithoutExtension(_pdfs.FileName(page.PdfId)) ?? "PDF",
                    FontSize = 11,
                    Foreground = TB("StudioAccentText"),
                    TextTrimming = TextTrimming.CharacterEllipsis,
                    Margin = new Thickness(2, 4, 0, -2),
                });
            }
            lastPdf = page.IsPdf ? _pdfs.Resolve(page.PdfId) : null;
            PagesListPanel.Children.Add(BuildPageCard(i));
        }
        QueueThumbnails();
    }

    private Border BuildPageCard(int idx)
    {
        var page = _pages[idx];
        bool active = idx == _activePageIndex;

        var card = new Border
        {
            CornerRadius = new CornerRadius(8),
            Padding = new Thickness(5),
            Background = active ? TB("StudioAccentSoft") : new SolidColorBrush(Colors.Transparent),
            BorderThickness = new Thickness(2),
            BorderBrush = active ? TB("StudioAccentBrush") : new SolidColorBrush(Colors.Transparent),
            Tag = page.Id,
            CanDrag = true,
            AllowDrop = true,
        };

        var stack = new StackPanel { Spacing = 5 };
        var thumbGrid = new Grid
        {
            Height = 94,
            CornerRadius = new CornerRadius(4),
            Background = new SolidColorBrush(Colors.White),
            BorderBrush = TB("StudioBorderBrush"),
            BorderThickness = new Thickness(1),
        };
        var img = new Image { Stretch = Stretch.Uniform };
        if (_thumbs.TryGetValue(page.Id, out var src)) img.Source = src;
        thumbGrid.Children.Add(img);

        if (page.Items.Count > 0)
        {
            thumbGrid.Children.Add(new Border
            {
                HorizontalAlignment = HorizontalAlignment.Right,
                VerticalAlignment = VerticalAlignment.Bottom,
                Margin = new Thickness(4),
                CornerRadius = new CornerRadius(8),
                Padding = new Thickness(6, 0, 6, 1),
                Background = TB("StudioAccentBrush"),
                Child = new TextBlock { Text = page.Items.Count.ToString(), FontSize = 10, FontWeight = Microsoft.UI.Text.FontWeights.SemiBold, Foreground = new SolidColorBrush(Colors.White) },
            });
        }
        stack.Children.Add(thumbGrid);

        var footer = new Grid();
        footer.Children.Add(new TextBlock
        {
            Text = $"{idx + 1}  {PageTitle(page)}",
            FontSize = 11.5,
            Foreground = active ? TB("StudioTextPrimary") : TB("StudioTextSecondary"),
            TextTrimming = TextTrimming.CharacterEllipsis,
            Margin = new Thickness(2, 0, 24, 0),
            VerticalAlignment = VerticalAlignment.Center,
        });
        if (!string.IsNullOrWhiteSpace(page.SpeakerNotes))
        {
            var noteIcon = new Ico("Notes", 13) { HorizontalAlignment = HorizontalAlignment.Right, Margin = new Thickness(0, 0, 4, 0) };
            noteIcon.Opacity = 0.6;
            noteIcon.IsHitTestVisible = true;
            noteIcon.Background = new SolidColorBrush(Colors.Transparent);
            ToolTipService.SetToolTip(noteIcon, "Has script notes");
            footer.Children.Add(noteIcon);
        }
        stack.Children.Add(footer);
        card.Child = stack;

        card.Tapped += (_, _) => _ = SelectPageAsync(IndexOfPage(page.Id));
        card.ContextFlyout = BuildPageMenu(page);
        ToolTipService.SetToolTip(card, "Click to open · drag to reorder · right-click for more");

        card.DragStarting += (_, e) =>
        {
            _draggingPageId = page.Id;
            e.Data.SetText("lessonboard-page:" + page.Id);
            e.Data.RequestedOperation = DataPackageOperation.Move;
        };
        card.DropCompleted += (_, _) => { _draggingPageId = null; ClearDropIndicators(); };
        card.DragOver += (s, e) =>
        {
            bool internalMove = _draggingPageId is not null;
            bool files = e.DataView.Contains(StandardDataFormats.StorageItems);
            if (!internalMove && !files) return;
            e.AcceptedOperation = internalMove ? DataPackageOperation.Move : DataPackageOperation.Copy;
            e.DragUIOverride.Caption = internalMove ? "Move here" : "Insert here";
            bool after = e.GetPosition(card).Y > card.ActualHeight / 2;
            ClearDropIndicators();
            card.BorderBrush = TB("StudioAccentBrush");
            card.BorderThickness = after ? new Thickness(0, 0, 0, 3) : new Thickness(0, 3, 0, 0);
            e.Handled = true;
        };
        card.DragLeave += (_, _) => ClearDropIndicators();
        card.Drop += async (s, e) =>
        {
            e.Handled = true;
            bool after = e.GetPosition(card).Y > card.ActualHeight / 2;
            int target = IndexOfPage(page.Id) + (after ? 1 : 0);
            ClearDropIndicators();
            if (_draggingPageId is string movingId)
            {
                _draggingPageId = null;
                MovePageTo(IndexOfPage(movingId), target);
            }
            else if (e.DataView.Contains(StandardDataFormats.StorageItems))
            {
                var items = await e.DataView.GetStorageItemsAsync();
                await ImportFilesAsync(items.OfType<StorageFile>().Select(f => f.Path).ToList(), insertAt: target);
            }
        };
        return card;
    }

    private void ClearDropIndicators()
    {
        foreach (var child in PagesListPanel.Children)
        {
            if (child is Border b && b.Tag is string id)
            {
                bool active = _pages.Count > _activePageIndex && ActivePage.Id == id;
                b.BorderThickness = new Thickness(2);
                b.BorderBrush = active ? TB("StudioAccentBrush") : new SolidColorBrush(Colors.Transparent);
            }
        }
    }

    private MenuFlyout BuildPageMenu(LessonPage page)
    {
        var menu = new MenuFlyout();
        MenuFlyoutItem Item(string text, string icon, Action act)
        {
            var it = new MenuFlyoutItem { Text = text, Icon = Ico.Element(icon) };
            it.Click += (_, _) => act();
            menu.Items.Add(it);
            return it;
        }
        Item("Insert blank board after", "Plus", () => InsertBlankAfter(IndexOfPage(page.Id)));
        Item("Duplicate", "Duplicate", () => DuplicatePage(IndexOfPage(page.Id)));
        Item("Rename…", "Pen", () => _ = RenamePageAsync(page));
        menu.Items.Add(new MenuFlyoutSeparator());
        Item("Move up", "ChevronUp", () => MovePageTo(IndexOfPage(page.Id), IndexOfPage(page.Id) - 1)).IsEnabled = IndexOfPage(page.Id) > 0;
        Item("Move down", "ChevronDown", () => MovePageTo(IndexOfPage(page.Id), IndexOfPage(page.Id) + 2)).IsEnabled = IndexOfPage(page.Id) < _pages.Count - 1;
        menu.Items.Add(new MenuFlyoutSeparator());
        var del = Item("Delete page", "Trash", () => _ = DeletePageAsync(IndexOfPage(page.Id)));
        del.IsEnabled = _pages.Count > 1;
        return menu;
    }

    private int IndexOfPage(string id) => _pages.FindIndex(p => p.Id == id);

    // ==================== THUMBNAILS ====================

    private void RefreshThumbnail(int index)
    {
        if (index < 0 || index >= _pages.Count || !StageCanvas.IsLoaded || StageCanvas.Device is null) return;
        var page = _pages[index];
        try
        {
            if (!_thumbs.TryGetValue(page.Id, out var cis))
            {
                cis = new CanvasImageSource(StageCanvas, 320, 180, 96);
                _thumbs[page.Id] = cis;
            }
            using (var ds = cis.CreateDrawingSession(Colors.White))
            {
                Win2DStudioRenderer.Render(ds, StageCanvas, 320, 180, BuildRenderContext(isExportFrame: true, pageOverride: page));
            }
            // Point the card's Image at the source if it was built before the thumbnail existed.
            foreach (var child in PagesListPanel.Children)
            {
                if (child is Border b && (string)b.Tag == page.Id && b.Child is StackPanel sp && sp.Children[0] is Grid g && g.Children[0] is Image im)
                {
                    im.Source = cis;
                    break;
                }
            }
        }
        catch
        {
            // Device lost mid-render: thumbnails are rebuilt on the next refresh.
        }
    }

    /// <summary>Render missing thumbnails a few at a time so a 300-page PDF never freezes the window.</summary>
    private async void QueueThumbnails()
    {
        if (_thumbQueueRunning) return;
        _thumbQueueRunning = true;
        try
        {
            // Drop thumbnails of pages that no longer exist.
            var live = _pages.Select(p => p.Id).ToHashSet();
            foreach (var dead in _thumbs.Keys.Where(k => !live.Contains(k)).ToList()) _thumbs.Remove(dead);

            for (int i = 0; i < _pages.Count; i++)
            {
                var page = _pages[i];
                if (_thumbs.ContainsKey(page.Id)) continue;
                if (page.IsPdf)
                {
                    await _pdfs.RenderThumbAsync(StageCanvas, page.PdfId, page.PdfPageNumber!.Value);
                    if (page.PdfPageNumber2 is int n2) await _pdfs.RenderThumbAsync(StageCanvas, page.PdfId, n2);
                }
                int idx = IndexOfPage(page.Id);
                if (idx >= 0) RefreshThumbnail(idx);
                if (i % 4 == 3) await Task.Delay(1);
            }
        }
        catch { }
        finally
        {
            _thumbQueueRunning = false;
        }
    }

    // ==================== NAVIGATION & PAGE OPS ====================

    private Task SelectPageAsync(int index)
    {
        if (index < 0 || index >= _pages.Count) return Task.CompletedTask;
        CloseInlineEditor(commit: true);
        CommitQueuedStyle();
        if (_dragKind != DragKind.None) FinishDrag();
        bool changed = index != _activePageIndex;
        if (changed) RefreshThumbnail(_activePageIndex);
        _activePageIndex = index;
        _selectedId = null;
        _draftItem = null;
        if (changed && _camera.Zoom != 1f) ResetZoom();

        EnsureActivePdfLoaded();
        SyncPageFooterAndNotes();
        if (changed) ScriptToTop();
        SyncPropertiesVisibility();
        UpdateActiveCardHighlight();
        StageCanvas.Invalidate();
        return Task.CompletedTask;
    }

    private void UpdateActiveCardHighlight()
    {
        Border? activeCard = null;
        foreach (var child in PagesListPanel.Children)
        {
            if (child is Border b && b.Tag is string id)
            {
                bool active = id == ActivePage.Id;
                b.Background = active ? TB("StudioAccentSoft") : new SolidColorBrush(Colors.Transparent);
                b.BorderBrush = active ? TB("StudioAccentBrush") : new SolidColorBrush(Colors.Transparent);
                b.BorderThickness = new Thickness(2);
                if (active) activeCard = b;
            }
        }
        activeCard?.StartBringIntoView(new BringIntoViewOptions { VerticalAlignmentRatio = 0.4, AnimationDesired = true });
    }

    private void BtnAddBoard_Click(object sender, RoutedEventArgs e) => InsertBlankAfter(_activePageIndex);
    private void BtnPrevPage_Click(object sender, RoutedEventArgs e) => _ = SelectPageAsync(_activePageIndex - 1);
    private void BtnNextPage_Click(object sender, RoutedEventArgs e) => _ = SelectPageAsync(_activePageIndex + 1);
    private void MnuDuplicatePage_Click(object sender, RoutedEventArgs e) => DuplicatePage(_activePageIndex);

    private void InsertBlankAfter(int idx)
    {
        int boards = _pages.Count(p => !p.IsPdf) + 1;
        var newPage = NewBoard($"Board {boards}");
        if (idx >= 0 && idx < _pages.Count && !_pages[idx].IsPdf) newPage.Background = _pages[idx].Background;
        _pages.Insert(idx + 1, newPage);
        _dirty = true;
        RebuildPagesSidebar();
        _ = SelectPageAsync(idx + 1);
    }

    private void DuplicatePage(int idx)
    {
        if (idx < 0) return;
        _pages.Insert(idx + 1, _pages[idx].Duplicate());
        _dirty = true;
        RebuildPagesSidebar();
        _ = SelectPageAsync(idx + 1);
        ShowToast("Page duplicated");
    }

    private async Task DeletePageAsync(int idx)
    {
        if (_pages.Count <= 1 || idx < 0) return;
        var page = _pages[idx];
        if (page.HasContent && !_recorder.IsRecording)
        {
            var dlg = NewDialog("Delete this page?", $"\"{PageTitle(page)}\" has drawings or notes. This can't be undone.", "Delete");
            if (await ShowDialogAsync(dlg) != ContentDialogResult.Primary) return;
        }
        _pages.RemoveAt(idx);
        _thumbs.Remove(page.Id);
        int next = Math.Clamp(_activePageIndex > idx ? _activePageIndex - 1 : _activePageIndex, 0, _pages.Count - 1);
        _activePageIndex = Math.Min(_activePageIndex, _pages.Count - 1);
        _dirty = true;
        RebuildPagesSidebar();
        await SelectPageAsync(next);
    }

    /// <summary>Move page at <paramref name="from"/> so it lands before the page currently at <paramref name="insertBefore"/>.</summary>
    private void MovePageTo(int from, int insertBefore)
    {
        if (from < 0 || from >= _pages.Count) return;
        insertBefore = Math.Clamp(insertBefore, 0, _pages.Count);
        if (insertBefore == from || insertBefore == from + 1) return;
        var activeId = ActivePage.Id;
        var page = _pages[from];
        _pages.RemoveAt(from);
        if (insertBefore > from) insertBefore--;
        _pages.Insert(insertBefore, page);
        _activePageIndex = IndexOfPage(activeId);
        _dirty = true;
        RebuildPagesSidebar();
        SyncPageFooterAndNotes();
    }

    private void MoveActivePage(int delta)
    {
        int i = _activePageIndex;
        int j = i + delta;
        if (j < 0 || j >= _pages.Count) return;
        MovePageTo(i, delta > 0 ? j + 1 : j);
        ShowToast($"Moved to position {_activePageIndex + 1}");
    }

    private async Task RenamePageAsync(LessonPage page)
    {
        var box = new TextBox { Text = page.Label, SelectionStart = 0, SelectionLength = page.Label.Length };
        var dlg = NewDialog("Rename page", box, "Rename");
        if (await ShowDialogAsync(dlg) != ContentDialogResult.Primary) return;
        if (!string.IsNullOrWhiteSpace(box.Text)) page.Label = box.Text.Trim();
        if (page.IsPdf) ShowToast("PDF pages keep their page numbers; the new name shows in the script panel.");
        _dirty = true;
        RebuildPagesSidebar();
        SyncPageFooterAndNotes();
    }

    // ==================== TWO-PAGE / BOOK VIEW ====================

    private void RbPdfLayout_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (_suppressUiEvents || RbPdfLayout.SelectedIndex < 0) return;
        ApplyPdfLayout((PdfLayoutMode)RbPdfLayout.SelectedIndex);
    }

    private void CyclePdfLayout()
    {
        if (!_pages.Any(p => p.IsPdf)) { ShowToast("Add a PDF first to use the two-page view"); return; }
        var next = _settings.PdfLayout == PdfLayoutMode.Single ? PdfLayoutMode.Spread : PdfLayoutMode.Single;
        ApplyPdfLayout(next);
    }

    /// <summary>
    /// Regroup PDF pages as single pages, side-by-side spreads (1-2, 3-4…) or a book (cover, 2-3, 4-5…).
    /// Drawings move with their page, so nothing is lost when switching back and forth.
    /// </summary>
    private void ApplyPdfLayout(PdfLayoutMode mode)
    {
        CloseInlineEditor(commit: true);
        _settings.PdfLayout = mode;
        bool prev = _suppressUiEvents;
        _suppressUiEvents = true;
        RbPdfLayout.SelectedIndex = (int)mode;
        _suppressUiEvents = prev;

        var active = ActivePage;
        int? activePdfPage = active.IsPdf ? active.PdfPageNumber : null;
        string? activePdf = active.IsPdf ? _pdfs.Resolve(active.PdfId) : null;

        // 1. Split every spread back into single pages.
        var singles = new List<LessonPage>();
        foreach (var p in _pages)
        {
            if (p.IsPdf && p.PdfPageNumber2 is int n2) singles.AddRange(SplitSpread(p, n2));
            else singles.Add(p);
        }

        // 2. Pair neighbouring pages of the same PDF.
        var result = new List<LessonPage>();
        for (int i = 0; i < singles.Count; i++)
        {
            var a = singles[i];
            if (mode != PdfLayoutMode.Single && a.IsPdf && i + 1 < singles.Count)
            {
                var b = singles[i + 1];
                int na = a.PdfPageNumber!.Value;
                bool startsPair = mode == PdfLayoutMode.Spread ? na % 2 == 1 : na % 2 == 0;
                if (startsPair && b.IsPdf && _pdfs.Resolve(b.PdfId) == _pdfs.Resolve(a.PdfId) && b.PdfPageNumber == na + 1)
                {
                    result.Add(MergeSpread(a, b));
                    i++;
                    continue;
                }
            }
            result.Add(a);
        }

        _pages.Clear();
        _pages.AddRange(result);
        _thumbs.Clear();

        int idx = _pages.FindIndex(p => p.Id == active.Id);
        if (idx < 0 && activePdfPage is int ap)
        {
            idx = _pages.FindIndex(p => p.IsPdf && _pdfs.Resolve(p.PdfId) == activePdf && (p.PdfPageNumber == ap || p.PdfPageNumber2 == ap));
        }
        _activePageIndex = Math.Max(0, idx);
        _dirty = true;
        RebuildPagesSidebar();
        _ = SelectPageAsync(_activePageIndex);
        SaveSettingsNow();
        ShowToast(mode switch
        {
            PdfLayoutMode.Spread => "Two-page view",
            PdfLayoutMode.Book => "Book view — cover on its own, then facing pages",
            _ => "Single-page view",
        });
    }

    private static (float K, float Dx, float Dy) MapRect(Rect from, Rect to)
    {
        float k = (float)(to.Width / Math.Max(1, from.Width));
        return (k, (float)(to.X - from.X * k), (float)(to.Y - from.Y * k));
    }

    private LessonPage MergeSpread(LessonPage a, LessonPage b)
    {
        var sa = PdfPageSize(a, a.PdfPageNumber!.Value);
        var sb = PdfPageSize(b, b.PdfPageNumber!.Value);
        var (left, right) = Win2DStudioRenderer.GetPdfRects(sa, sb);
        var single1 = Win2DStudioRenderer.GetPdfRects(sa, null).First;
        var single2 = Win2DStudioRenderer.GetPdfRects(sb, null).First;

        var merged = new LessonPage
        {
            Kind = "pdf",
            PdfId = a.PdfId,
            PdfPageNumber = a.PdfPageNumber,
            PdfPageNumber2 = b.PdfPageNumber,
            Label = a.Label,
            Background = a.Background,
            SpeakerNotes = JoinNotes(a.SpeakerNotes, b.SpeakerNotes),
        };
        var (k1, dx1, dy1) = MapRect(single1, left);
        foreach (var it in a.Items) { var c = it.Clone(); ItemTransform.Apply(c, k1, dx1, dy1); merged.Items.Add(c); }
        var (k2, dx2, dy2) = MapRect(single2, right!.Value);
        foreach (var it in b.Items) { var c = it.Clone(); ItemTransform.Apply(c, k2, dx2, dy2); merged.Items.Add(c); }
        merged.ResetHistory();
        return merged;
    }

    private IEnumerable<LessonPage> SplitSpread(LessonPage p, int n2)
    {
        var s1 = PdfPageSize(p, p.PdfPageNumber!.Value);
        var s2 = PdfPageSize(p, n2);
        var (left, right) = Win2DStudioRenderer.GetPdfRects(s1, s2);
        var single1 = Win2DStudioRenderer.GetPdfRects(s1, null).First;
        var single2 = Win2DStudioRenderer.GetPdfRects(s2, null).First;
        float split = (float)(left.Right + right!.Value.Left) / 2f;

        var a = new LessonPage { Kind = "pdf", PdfId = p.PdfId, PdfPageNumber = p.PdfPageNumber, Label = $"PDF p.{p.PdfPageNumber}", Background = p.Background, SpeakerNotes = p.SpeakerNotes };
        var b = new LessonPage { Kind = "pdf", PdfId = p.PdfId, PdfPageNumber = n2, Label = $"PDF p.{n2}", Background = p.Background };
        var (k1, dx1, dy1) = MapRect(left, single1);
        var (k2, dx2, dy2) = MapRect(right.Value, single2);
        foreach (var it in p.Items)
        {
            var c = it.Clone();
            if (ItemTransform.Center(c).X < split) { ItemTransform.Apply(c, k1, dx1, dy1); a.Items.Add(c); }
            else { ItemTransform.Apply(c, k2, dx2, dy2); b.Items.Add(c); }
        }
        a.ResetHistory();
        b.ResetHistory();
        return [a, b];
    }

    private static string JoinNotes(string x, string y) =>
        string.IsNullOrWhiteSpace(y) ? x : string.IsNullOrWhiteSpace(x) ? y : x.TrimEnd() + "\n\n" + y;
}
