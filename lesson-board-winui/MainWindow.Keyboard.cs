using LessonBoardWinUI.Models;
using LessonBoardWinUI.Services;
using Microsoft.UI;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Controls.Primitives;
using Microsoft.UI.Xaml.Input;
using Microsoft.UI.Xaml.Media;
using Windows.System;

namespace LessonBoardWinUI;

public sealed partial class MainWindow
{
    private bool _capturingShortcut;

    /// <summary>True when keyboard focus is in something you type into.</summary>
    private bool IsTypingFocus()
    {
        var f = FocusManager.GetFocusedElement(RootGrid.XamlRoot);
        return f is TextBox or PasswordBox or RichEditBox or AutoSuggestBox or NumberBox;
    }

    private static bool IsArrowSensitiveFocus(object? f) => f is Slider or ComboBox or ListViewItem or RadioButton or ToggleSwitch;

    // PreviewKeyDown runs before the focused control sees the key, so Space never "clicks"
    // the last button you pressed and letters never jump around inside a combo box.
    private async void RootGrid_PreviewKeyDown(object sender, KeyRoutedEventArgs e)
    {
        if (_capturingShortcut || _dialogOpen) return;
        var key = e.Key;
        if (ShortcutService.IsModifier(key)) return;

        bool ctrl = IsKeyDown(VirtualKey.Control);
        bool shift = IsKeyDown(VirtualKey.Shift);
        bool alt = IsKeyDown(VirtualKey.Menu);
        bool typing = IsTypingFocus();
        bool repeat = e.KeyStatus.WasKeyDown;

        // --- Fixed keys (not remappable) ---
        if (key == VirtualKey.Escape)
        {
            if (_isCountdownActive) { CancelCountdown(); e.Handled = true; return; }
            if (_editingItemId is not null) { CloseInlineEditor(commit: true); e.Handled = true; return; }
            if (_focusMode) { ToggleFocusMode(); e.Handled = true; return; }
            if (_selectedId is not null)
            {
                _selectedId = null;
                SyncPropertiesVisibility();
                StageCanvas.Invalidate();
                e.Handled = true;
                return;
            }
            if (typing) { StageCanvas.Focus(FocusState.Programmatic); e.Handled = true; }
            return;
        }

        if (!typing && key == VirtualKey.Space && !ctrl && !alt)
        {
            if (!_spacePanning)
            {
                _spacePanning = true;
                SetStageCursor(Microsoft.UI.Input.InputSystemCursorShape.SizeAll);
            }
            e.Handled = true;
            return;
        }

        // Arrow keys nudge the selected item (Shift = 10 px); otherwise Left/Right turn pages.
        if (!typing && !ctrl && !alt && key is VirtualKey.Left or VirtualKey.Right or VirtualKey.Up or VirtualKey.Down
            && !IsArrowSensitiveFocus(FocusManager.GetFocusedElement(RootGrid.XamlRoot)))
        {
            if (_selectedId is not null)
            {
                float step = shift ? 10f : 1f;
                NudgeSelection(key == VirtualKey.Left ? -step : key == VirtualKey.Right ? step : 0, key == VirtualKey.Up ? -step : key == VirtualKey.Down ? step : 0);
                e.Handled = true;
                return;
            }
            if (key is VirtualKey.Left or VirtualKey.Right)
            {
                _ = SelectPageAsync(_activePageIndex + (key == VirtualKey.Right ? 1 : -1));
                e.Handled = true;
                return;
            }
        }

        // --- Remappable shortcuts ---
        string combo = ShortcutService.Combo(key, ctrl, shift, alt);
        if (!_shortcuts.TryLookup(combo, out var action)) return;
        var def = ShortcutService.Def(action);
        if (typing && !def.WhileTyping) return;
        if (repeat && !def.Repeat) { e.Handled = true; return; }

        e.Handled = true;
        await RunActionAsync(action);
    }

    private void RootGrid_PreviewKeyUp(object sender, KeyRoutedEventArgs e)
    {
        if (e.Key == VirtualKey.Space && _spacePanning)
        {
            _spacePanning = false;
            SetStageCursor(null);
            e.Handled = !IsTypingFocus();
        }
        if (_nudgeCommitPending && e.Key is VirtualKey.Left or VirtualKey.Right or VirtualKey.Up or VirtualKey.Down)
        {
            _nudgeCommitPending = false;
            CommitChange();
        }
    }

    private async Task RunActionAsync(ShortcutAction a)
    {
        switch (a)
        {
            case ShortcutAction.ToolSelect: SelectTool(ToolType.Select); break;
            case ShortcutAction.ToolPan: SelectTool(ToolType.Pan); break;
            case ShortcutAction.ToolPen: SelectTool(ToolType.Pen); break;
            case ShortcutAction.ToolHighlighter: SelectTool(ToolType.Highlighter); break;
            case ShortcutAction.ToolEraser: SelectTool(ToolType.Eraser); break;
            case ShortcutAction.ToolLine: SelectTool(ToolType.Line); break;
            case ShortcutAction.ToolArrow: SelectTool(ToolType.Arrow); break;
            case ShortcutAction.ToolDoubleArrow: SelectTool(ToolType.DoubleArrow); break;
            case ShortcutAction.ToolRect: SelectTool(ToolType.Rect); break;
            case ShortcutAction.ToolEllipse: SelectTool(ToolType.Ellipse); break;
            case ShortcutAction.ToolCallout: SelectTool(ToolType.Callout); break;
            case ShortcutAction.ToolText: SelectTool(ToolType.Text); break;
            case ShortcutAction.ToolSticky: SelectTool(ToolType.Sticky); break;
            case ShortcutAction.ToolBadge: SelectTool(ToolType.Badge); break;
            case ShortcutAction.ToolLaser: SelectTool(ToolType.Laser); break;
            case ShortcutAction.ToolSpotlight: SelectTool(ToolType.Spotlight); break;
            case ShortcutAction.InsertImage: BtnInsertImage_Click(this, new RoutedEventArgs()); break;
            case ShortcutAction.PasteImage: await TryPasteClipboardImageAsync(); break;
            case ShortcutAction.ToggleCurtain: ToggleCurtain(); break;
            case ShortcutAction.ToggleWebcam: await ToggleWebcamAsync(); break;

            case ShortcutAction.RecToggle: await ToggleRecordingAsync(); break;
            case ShortcutAction.RecPause:
                if (_recorder.IsRecording) await TogglePauseAsync();
                else ShowToast($"Not recording — {_shortcuts.Primary(ShortcutAction.RecToggle)} starts a recording");
                break;
            case ShortcutAction.MicToggle: ToggleMic(); break;
            case ShortcutAction.RecSource: await ChangeSourceAsync(); break;

            case ShortcutAction.ScriptScroll: ToggleAutoScroll(); break;
            case ShortcutAction.ScriptSlower: ChangeScrollSpeed(-2); break;
            case ShortcutAction.ScriptFaster: ChangeScrollSpeed(2); break;

            case ShortcutAction.PagePrev: await SelectPageAsync(_activePageIndex - 1); break;
            case ShortcutAction.PageNext: await SelectPageAsync(_activePageIndex + 1); break;
            case ShortcutAction.PageFirst: await SelectPageAsync(0); break;
            case ShortcutAction.PageLast: await SelectPageAsync(_pages.Count - 1); break;
            case ShortcutAction.NewBoard: InsertBlankAfter(_activePageIndex); break;
            case ShortcutAction.MovePageUp: MoveActivePage(-1); break;
            case ShortcutAction.MovePageDown: MoveActivePage(1); break;
            case ShortcutAction.ClearPage: await ClearPageAsync(); break;

            case ShortcutAction.Undo: DoUndo(); break;
            case ShortcutAction.Redo: DoRedo(); break;
            case ShortcutAction.Duplicate: DuplicateSelection(); break;
            case ShortcutAction.Delete: DeleteSelection(); break;
            case ShortcutAction.BringFront: Reorder(front: true); break;
            case ShortcutAction.SendBack: Reorder(front: false); break;

            case ShortcutAction.ZoomIn: AdjustZoom(1.15f); break;
            case ShortcutAction.ZoomOut: AdjustZoom(1f / 1.15f); break;
            case ShortcutAction.ZoomReset: ResetZoom(); break;
            case ShortcutAction.ToggleSpread: CyclePdfLayout(); break;
            case ShortcutAction.TogglePages: TogglePages(); break;
            case ShortcutAction.ToggleDrawer: ToggleDrawer(); break;
            case ShortcutAction.FocusMode: ToggleFocusMode(); break;
            case ShortcutAction.Fullscreen: ToggleFullscreen(); break;

            case ShortcutAction.NewLesson: await NewLessonAsync(); break;
            case ShortcutAction.Save: await SaveAsync(saveAs: false); break;
            case ShortcutAction.Open: BtnLoadProject_Click(this, new RoutedEventArgs()); break;
            case ShortcutAction.AddPdf: BtnOpenPdf_Click(this, new RoutedEventArgs()); break;
            case ShortcutAction.ExportPng: await ExportPngAsync(); break;
            case ShortcutAction.Shortcuts: await ShowShortcutsDialogAsync(); break;
            case ShortcutAction.Settings: await ShowRecordingSettingsAsync(); break;
        }
    }

    // ==================== TOOLTIPS & MENU HINTS ====================

    private void ApplyShortcutHints()
    {
        string K(ShortcutAction a) => _shortcuts.Primary(a);
        void Tip(DependencyObject o, ShortcutAction a, string label) => ToolTipService.SetToolTip(o, _shortcuts.WithKey(a, label));

        var toolActions = new Dictionary<ToolType, (ShortcutAction A, string Label)>
        {
            [ToolType.Select] = (ShortcutAction.ToolSelect, "Select, move and resize"),
            [ToolType.Pan] = (ShortcutAction.ToolPan, "Pan the board (or hold Space)"),
            [ToolType.Pen] = (ShortcutAction.ToolPen, "Pen"),
            [ToolType.Highlighter] = (ShortcutAction.ToolHighlighter, "Highlighter"),
            [ToolType.Eraser] = (ShortcutAction.ToolEraser, "Eraser — removes whole drawings"),
            [ToolType.Line] = (ShortcutAction.ToolLine, "Line — hold Shift for 45°"),
            [ToolType.Arrow] = (ShortcutAction.ToolArrow, "Arrow"),
            [ToolType.DoubleArrow] = (ShortcutAction.ToolDoubleArrow, "Double arrow"),
            [ToolType.Rect] = (ShortcutAction.ToolRect, "Rectangle — Shift for square"),
            [ToolType.Ellipse] = (ShortcutAction.ToolEllipse, "Ellipse — Shift for circle"),
            [ToolType.Callout] = (ShortcutAction.ToolCallout, "Speech bubble"),
            [ToolType.Text] = (ShortcutAction.ToolText, "Text"),
            [ToolType.Sticky] = (ShortcutAction.ToolSticky, "Sticky note"),
            [ToolType.Badge] = (ShortcutAction.ToolBadge, "Step numbers 1, 2, 3…"),
            [ToolType.Laser] = (ShortcutAction.ToolLaser, "Laser pointer (fades)"),
            [ToolType.Spotlight] = (ShortcutAction.ToolSpotlight, "Spotlight"),
        };
        foreach (var child in ToolRailPanel.Children)
        {
            if (child is Button b && b.Tag is string tag && Enum.TryParse<ToolType>(tag, out var t) && toolActions.TryGetValue(t, out var ta))
                Tip(b, ta.A, ta.Label);
        }
        Tip(BtnRailImage, ShortcutAction.InsertImage, "Insert image (or paste / drop one)");
        Tip(BtnRailCurtain, ShortcutAction.ToggleCurtain, "Answer curtain — drag its edge to reveal");
        Tip(BtnTogglePages, ShortcutAction.TogglePages, "Show or hide pages");
        Tip(BtnToggleDrawer, ShortcutAction.ToggleDrawer, "Show or hide script & studio panel");
        Tip(BtnOpenPdf, ShortcutAction.AddPdf, "Add PDF pages to this lesson");
        Tip(BtnAddBoard, ShortcutAction.NewBoard, "Add a blank board after this page");
        Tip(BtnUndo, ShortcutAction.Undo, "Undo");
        Tip(BtnRedo, ShortcutAction.Redo, "Redo");
        Tip(BtnClearPage, ShortcutAction.ClearPage, "Clear this page");
        Tip(BtnStartRec, ShortcutAction.RecToggle, "Start recording");
        Tip(BtnStopRec, ShortcutAction.RecToggle, "Stop and save the video");
        Tip(BtnPauseResume, ShortcutAction.RecPause, "Pause / resume");
        Tip(BtnRecSettings, ShortcutAction.Settings, "Recording settings");
        Tip(BtnRecSource, ShortcutAction.RecSource, "Choose what to record: board, window, screen or follow the pointer");
        Tip(BtnAutoScroll, ShortcutAction.ScriptScroll, "Scroll the script by itself");
        ToolTipService.SetToolTip(SliderScrollSpeed, $"Script speed  ({K(ShortcutAction.ScriptSlower)} slower, {K(ShortcutAction.ScriptFaster)} faster)");
        Tip(BtnShortcuts, ShortcutAction.Shortcuts, "Keyboard shortcuts — change any key");
        Tip(BtnPrevPage, ShortcutAction.PagePrev, "Previous page");
        Tip(BtnNextPage, ShortcutAction.PageNext, "Next page");
        Tip(BtnZoomIn, ShortcutAction.ZoomIn, "Zoom in (Ctrl + wheel)");
        Tip(BtnZoomOut, ShortcutAction.ZoomOut, "Zoom out");
        Tip(BtnZoomReset, ShortcutAction.ZoomReset, "Fit board");
        Tip(BtnBringFront, ShortcutAction.BringFront, "Bring to front");
        Tip(BtnSendBack, ShortcutAction.SendBack, "Send to back");
        Tip(BtnDuplicateSel, ShortcutAction.Duplicate, "Duplicate");
        Tip(BtnDeleteSel, ShortcutAction.Delete, "Delete");
        Tip(RbPdfLayout, ShortcutAction.ToggleSpread, "Show PDF pages one at a time, side by side, or as a book");
        SyncMicButton();

        MnuNew.KeyboardAcceleratorTextOverride = K(ShortcutAction.NewLesson);
        MnuOpen.KeyboardAcceleratorTextOverride = K(ShortcutAction.Open);
        MnuSave.KeyboardAcceleratorTextOverride = K(ShortcutAction.Save);
        MnuAddPdf.KeyboardAcceleratorTextOverride = K(ShortcutAction.AddPdf);
        MnuInsertImage.KeyboardAcceleratorTextOverride = K(ShortcutAction.InsertImage);
        MnuExportPng.KeyboardAcceleratorTextOverride = K(ShortcutAction.ExportPng);
        MnuShortcuts.KeyboardAcceleratorTextOverride = K(ShortcutAction.Shortcuts);
        MnuSettings.KeyboardAcceleratorTextOverride = K(ShortcutAction.Settings);

        TxtHint.Text = $"Hold Space to pan · {K(ShortcutAction.RecToggle)} record · {K(ShortcutAction.PagePrev)} {K(ShortcutAction.PageNext)} pages · {K(ShortcutAction.Shortcuts)} all shortcuts";
        TxtEmptyClips.Text = $"Press Record or {K(ShortcutAction.RecToggle)} to make an MP4.";
    }

    // ==================== SHORTCUTS DIALOG ====================

    private async void BtnShortcuts_Click(object sender, RoutedEventArgs e) => await ShowShortcutsDialogAsync();

    private async Task ShowShortcutsDialogAsync()
    {
        if (_dialogOpen) return;
        var search = new AutoSuggestBox { PlaceholderText = "Search actions or keys…", QueryIcon = new SymbolIcon(Symbol.Find) };
        var status = new InfoBar { IsOpen = false, IsClosable = true };
        var list = new StackPanel { Spacing = 2 };
        var scroller = new ScrollViewer { Content = list, Height = 470, Padding = new Thickness(0, 0, 14, 0) };

        void Rebuild()
        {
            list.Children.Clear();
            string q = search.Text?.Trim() ?? "";
            foreach (var group in ShortcutService.All.GroupBy(d => d.Group))
            {
                var rows = group.Where(d => q.Length == 0
                    || d.Label.Contains(q, StringComparison.OrdinalIgnoreCase)
                    || _shortcuts.Get(d.Action).Any(c => ShortcutService.Pretty(c).Contains(q, StringComparison.OrdinalIgnoreCase))).ToList();
                if (rows.Count == 0) continue;
                list.Children.Add(new TextBlock { Text = group.Key.ToUpperInvariant(), Style = (Style)Application.Current.Resources["SectionLabelStyle"], Margin = new Thickness(0, 12, 0, 4) });
                foreach (var d in rows) list.Children.Add(BuildShortcutRow(d, Rebuild, status));
            }
            list.Children.Add(new TextBlock
            {
                Text = "Always available: Space (hold) pan · Esc cancel/deselect · arrows nudge selection or turn pages · Ctrl+wheel zoom · wheel turns pages",
                FontSize = 11.5,
                TextWrapping = TextWrapping.Wrap,
                Foreground = TB("StudioTextMuted"),
                Margin = new Thickness(0, 14, 0, 0),
            });
        }
        search.TextChanged += (_, _) => Rebuild();
        Rebuild();

        var resetAll = new HyperlinkButton { Content = "Reset all to defaults" };
        resetAll.Click += (_, _) => { _shortcuts.ResetAll(); Rebuild(); status.Severity = InfoBarSeverity.Informational; status.Message = "All shortcuts reset."; status.IsOpen = true; };

        var header = new Grid { ColumnSpacing = 8 };
        header.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        header.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        header.Children.Add(search);
        Grid.SetColumn(resetAll, 1);
        header.Children.Add(resetAll);

        var root = new StackPanel { Spacing = 8, Width = 560 };
        root.Children.Add(new TextBlock { Text = "Click + to add a key for an action. Click a key to remove it. Keys that clash are moved, never shared.", FontSize = 12.5, TextWrapping = TextWrapping.Wrap, Foreground = TB("StudioTextSecondary") });
        root.Children.Add(header);
        root.Children.Add(status);
        root.Children.Add(scroller);

        var dlg = NewDialog("Keyboard shortcuts", root, null, "Done");
        await ShowDialogAsync(dlg);
        SaveSettingsNow();
    }

    private Grid BuildShortcutRow(ShortcutDef d, Action rebuild, InfoBar status)
    {
        var row = new Grid { MinHeight = 36, ColumnSpacing = 6 };
        row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var label = new TextBlock { Text = d.Label, FontSize = 13, VerticalAlignment = VerticalAlignment.Center };
        if (d.WhileTyping) ToolTipService.SetToolTip(label, "Works even while typing in a text box");
        row.Children.Add(label);

        var keys = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 4, VerticalAlignment = VerticalAlignment.Center };
        foreach (var combo in _shortcuts.Get(d.Action))
        {
            var chip = new Button
            {
                Content = ShortcutService.Pretty(combo),
                FontFamily = new FontFamily("Consolas"),
                FontSize = 12,
                Height = 28,
                Padding = new Thickness(8, 0, 8, 0),
                CornerRadius = new CornerRadius(6),
            };
            ToolTipService.SetToolTip(chip, "Click to remove this key");
            chip.Click += (_, _) => { _shortcuts.Remove(d.Action, combo); rebuild(); };
            keys.Children.Add(chip);
        }
        if (_shortcuts.Get(d.Action).Count == 0)
            keys.Children.Add(new TextBlock { Text = "no key", FontSize = 12, Foreground = TB("StudioTextMuted"), VerticalAlignment = VerticalAlignment.Center });
        Grid.SetColumn(keys, 1);
        row.Children.Add(keys);

        var buttons = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 2 };
        var add = new Button { Content = new Ico("Plus", 14), Height = 28, Width = 32, Padding = new Thickness(0) };
        ToolTipService.SetToolTip(add, "Add a key");
        add.Click += (_, _) => CaptureShortcut(d, add, rebuild, status);
        buttons.Children.Add(add);
        var reset = new Button { Content = new Ico("Reset", 14), Height = 28, Width = 32, Padding = new Thickness(0) };
        ToolTipService.SetToolTip(reset, "Reset to default: " + string.Join(", ", d.Defaults.Select(ShortcutService.Pretty)));
        reset.Click += (_, _) => { _shortcuts.ResetOne(d.Action); rebuild(); };
        buttons.Children.Add(reset);
        Grid.SetColumn(buttons, 2);
        row.Children.Add(buttons);
        return row;
    }

    private void CaptureShortcut(ShortcutDef d, Button anchor, Action rebuild, InfoBar status)
    {
        var prompt = new TextBlock { Text = $"Press the new key for “{d.Label}”…\n(Esc to cancel)", TextAlignment = TextAlignment.Center, FontSize = 13 };
        var box = new Border { Padding = new Thickness(18, 14, 18, 14), Child = prompt, IsTabStop = true };
        var flyout = new Flyout { Content = box, Placement = FlyoutPlacementMode.Left };
        _capturingShortcut = true;

        void Handler(object s, KeyRoutedEventArgs e)
        {
            var key = e.Key;
            e.Handled = true;
            if (ShortcutService.IsModifier(key)) return;
            if (key == VirtualKey.Escape) { flyout.Hide(); return; }
            string combo = ShortcutService.Combo(key, IsKeyDown(VirtualKey.Control), IsKeyDown(VirtualKey.Shift), IsKeyDown(VirtualKey.Menu));
            if (ShortcutService.ReservedReason(combo) is string why)
            {
                prompt.Text = $"{ShortcutService.Pretty(combo)} can't be used.\n{why}\nTry another key, or Esc.";
                return;
            }
            var taken = _shortcuts.Assign(d.Action, combo);
            flyout.Hide();
            status.Severity = taken is null ? InfoBarSeverity.Success : InfoBarSeverity.Warning;
            status.Message = taken is null
                ? $"{ShortcutService.Pretty(combo)} → {d.Label}"
                : $"{ShortcutService.Pretty(combo)} now does “{d.Label}”. It was removed from “{ShortcutService.Def(taken.Value).Label}”.";
            status.IsOpen = true;
            rebuild();
        }

        box.PreviewKeyDown += Handler;
        flyout.Opened += (_, _) => box.Focus(FocusState.Programmatic);
        flyout.Closed += (_, _) => { _capturingShortcut = false; box.PreviewKeyDown -= Handler; };
        flyout.ShowAt(anchor);
    }
}
