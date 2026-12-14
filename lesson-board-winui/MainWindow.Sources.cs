using System.Runtime.InteropServices.WindowsRuntime;
using LessonBoardWinUI.Models;
using LessonBoardWinUI.Services;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Media.Imaging;
using WinRT.Interop;

namespace LessonBoardWinUI;

/// <summary>Choosing what to record: the board, a window, a screen, or a view that follows the pointer.</summary>
public sealed partial class MainWindow
{
    private nint _sourceWindow; // only valid until that window closes, so it is never saved
    private string _sourceWindowTitle = string.Empty;
    private GlobalHotkeys? _hotkeys;
    private bool _hiddenFromCapture;

    private nint Hwnd => WindowNative.GetWindowHandle(this);

    private static (string Icon, string Name, string Detail) DescribeMode(CaptureMode m) => m switch
    {
        CaptureMode.Window => ("Window", "Window", "One app, even if others cover it"),
        CaptureMode.FullScreen => ("Screen", "Screen", "Everything on one monitor"),
        CaptureMode.FollowCursor => ("Follow", "Follow cursor", "Zooms in and follows the pointer"),
        _ => ("Board", "Board", "Only the board. Panels stay private"),
    };

    private static readonly CaptureMode[] ModeOrder = [CaptureMode.StudioCanvas, CaptureMode.Window, CaptureMode.FullScreen, CaptureMode.FollowCursor];

    private async void BtnRecSource_Click(object sender, RoutedEventArgs e) => await ChangeSourceAsync();

    private async Task ChangeSourceAsync()
    {
        if (_recorder.IsRecording) { ShowToast("Stop recording to change what is recorded"); return; }
        await ChooseSourceAsync(startAfter: false);
    }

    /// <summary>True when Record can go ahead without asking first.</summary>
    private bool SourceIsReady() => !_recSettings.AskSource
        && (_recSettings.Mode != CaptureMode.Window || CaptureTargets.WindowExists(_sourceWindow));

    /// <returns>True when a source was chosen.</returns>
    private async Task<bool> ChooseSourceAsync(bool startAfter)
    {
        if (_dialogOpen) return false;
        var monitors = CaptureTargets.ListMonitors();
        var windows = CaptureTargets.ListWindows();

        var modes = new GridView { SelectionMode = ListViewSelectionMode.Single, HorizontalAlignment = HorizontalAlignment.Stretch };
        foreach (var m in ModeOrder) modes.Items.Add(BuildModeCard(m));

        var targets = new GridView { SelectionMode = ListViewSelectionMode.Single };
        var hint = new TextBlock { FontSize = 12.5, TextWrapping = TextWrapping.Wrap, Foreground = TB("StudioTextSecondary"), VerticalAlignment = VerticalAlignment.Center };
        var refresh = new HyperlinkButton { Content = "Refresh list", FontSize = 12.5, Padding = new Thickness(6, 2, 6, 2), HorizontalAlignment = HorizontalAlignment.Right };
        var zoomLabel = new TextBlock { FontSize = 12.5, VerticalAlignment = VerticalAlignment.Center, Width = 78 };
        var zoom = new Slider { Minimum = 1.25, Maximum = 4, StepFrequency = 0.25, Value = Math.Clamp(_recSettings.FollowZoom, 1.25, 4), Width = 200 };
        void ZoomText() => zoomLabel.Text = $"Zoom {zoom.Value:0.##}×";
        zoom.ValueChanged += (_, _) => ZoomText();
        ZoomText();
        var zoomRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8, Children = { zoomLabel, zoom } };
        var hide = new CheckBox { Content = "Keep LessonBoard out of the video, so your script stays private", IsChecked = _recSettings.HideStudio };
        var ask = new CheckBox { Content = "Ask every time I press Record", IsChecked = _recSettings.AskSource };

        CaptureMode Mode() => ModeOrder[Math.Max(0, modes.SelectedIndex)];
        // Follow cursor can also stay on the board, which is the first item in its list.
        bool FollowingBoard() => Mode() == CaptureMode.FollowCursor && targets.SelectedIndex == 0;

        string primary = startAfter ? "Start recording" : "Use this";
        ContentDialog dlg = NewDialog("What do you want to record?", new Grid(), primary);
        dlg.Resources["ContentDialogMaxWidth"] = 760.0;

        void SyncOptions()
        {
            var mode = Mode();
            bool needsTarget = mode != CaptureMode.StudioCanvas;
            zoomRow.Visibility = mode == CaptureMode.FollowCursor ? Visibility.Visible : Visibility.Collapsed;
            hide.Visibility = mode == CaptureMode.FullScreen || (mode == CaptureMode.FollowCursor && !FollowingBoard()) ? Visibility.Visible : Visibility.Collapsed;
            dlg.IsPrimaryButtonEnabled = !needsTarget || targets.SelectedIndex >= 0;
        }

        void ShowTargets()
        {
            targets.Items.Clear();
            var mode = Mode();
            refresh.Visibility = mode == CaptureMode.Window ? Visibility.Visible : Visibility.Collapsed;
            targets.Visibility = mode == CaptureMode.StudioCanvas ? Visibility.Collapsed : Visibility.Visible;
            switch (mode)
            {
                case CaptureMode.StudioCanvas:
                    hint.Text = "Records the board with your drawings, camera and title. The script, page list and toolbars never appear.";
                    break;
                case CaptureMode.Window:
                    hint.Text = windows.Count == 0 ? "No other windows are open." : "Pick a window.";
                    foreach (var w in windows) AddTarget(w.Title, w.Minimized ? $"{w.AppName} · minimised" : w.AppName, "Window", () => CaptureTargets.ThumbnailOf(w, 360, 200));
                    targets.SelectedIndex = windows.Count == 0 ? -1 : Math.Max(0, windows.FindIndex(w => w.Handle == _sourceWindow));
                    break;
                default:
                    hint.Text = mode == CaptureMode.FullScreen ? "Pick a screen." : "Pick where to follow the pointer.";
                    if (mode == CaptureMode.FollowCursor) AddTarget("The board", "Zooms inside your lesson", "Board", null);
                    foreach (var m in monitors) AddTarget(m.Label, m.Detail, "Screen", () => CaptureTargets.ThumbnailOf(m, 360, 200));
                    int screen = Math.Max(0, monitors.FindIndex(m => m.DeviceName == _recSettings.ScreenDevice));
                    targets.SelectedIndex = mode == CaptureMode.FollowCursor ? (_recSettings.FollowBoard ? 0 : screen + 1) : screen;
                    break;
            }
            SyncOptions();
        }

        void AddTarget(string title, string detail, string icon, Func<ThumbnailPixels?>? thumbnail) =>
            targets.Items.Add(BuildTargetCard(title, detail, icon, thumbnail));

        refresh.Click += (_, _) => { windows = CaptureTargets.ListWindows(); ShowTargets(); };
        targets.SelectionChanged += (_, _) => SyncOptions();

        var head = new Grid { MinHeight = 30, Children = { hint, refresh } };
        // Fixed heights: the dialog is centred, so if it grew, the cards would move away from under the pointer.
        var targetArea = new Grid { Height = 216, Children = { targets } };
        var options = new StackPanel { Height = 72, Spacing = 8, Children = { zoomRow, hide } };
        dlg.Content = new StackPanel { Spacing = 8, Width = 688, Children = { modes, head, targetArea, options, ask } };
        modes.SelectedIndex = Math.Max(0, Array.IndexOf(ModeOrder, _recSettings.Mode));
        modes.SelectionChanged += (_, _) => ShowTargets();
        ShowTargets();

        if (await ShowDialogAsync(dlg) != ContentDialogResult.Primary) return false;

        var chosen = Mode();
        int pick = targets.SelectedIndex;
        if (chosen == CaptureMode.Window) (_sourceWindow, _sourceWindowTitle) = (windows[pick].Handle, windows[pick].Title);
        if (chosen == CaptureMode.FullScreen) _recSettings.ScreenDevice = monitors[pick].DeviceName;
        if (chosen == CaptureMode.FollowCursor)
        {
            _recSettings.FollowBoard = pick == 0;
            if (pick > 0) _recSettings.ScreenDevice = monitors[pick - 1].DeviceName;
            _recSettings.FollowZoom = zoom.Value;
        }
        _recSettings.Mode = chosen;
        _recSettings.HideStudio = hide.IsChecked == true;
        _recSettings.AskSource = ask.IsChecked == true;
        SyncRecordingBadge();
        SaveSettingsNow();
        return true;
    }

    private FrameworkElement BuildModeCard(CaptureMode mode)
    {
        var (icon, name, detail) = DescribeMode(mode);
        var card = new StackPanel { Width = 162, Height = 104, Spacing = 4, Padding = new Thickness(12, 12, 10, 8) };
        card.Children.Add(new Ico(icon, 24) { HorizontalAlignment = HorizontalAlignment.Left });
        card.Children.Add(new TextBlock { Text = name, FontSize = 13.5, FontWeight = Microsoft.UI.Text.FontWeights.SemiBold });
        card.Children.Add(new TextBlock { Text = detail, FontSize = 11.5, TextWrapping = TextWrapping.Wrap, Foreground = TB("StudioTextMuted") });
        Microsoft.UI.Xaml.Automation.AutomationProperties.SetName(card, $"{name}. {detail}");
        return card;
    }

    private FrameworkElement BuildTargetCard(string title, string detail, string icon, Func<ThumbnailPixels?>? thumbnail)
    {
        var picture = new Grid { Height = 90, Background = TB("StudioWellBg"), CornerRadius = new CornerRadius(6) };
        picture.Children.Add(new Ico(icon, 28) { Opacity = 0.55 });

        var card = new StackPanel { Width = 208, Spacing = 2, Padding = new Thickness(8) };
        card.Children.Add(picture);
        card.Children.Add(new TextBlock { Text = title, FontSize = 12.5, FontWeight = Microsoft.UI.Text.FontWeights.SemiBold, TextTrimming = TextTrimming.CharacterEllipsis, Margin = new Thickness(0, 4, 0, 0) });
        card.Children.Add(new TextBlock { Text = detail, FontSize = 11, Foreground = TB("StudioTextMuted"), TextTrimming = TextTrimming.CharacterEllipsis });
        Microsoft.UI.Xaml.Automation.AutomationProperties.SetName(card, $"{title}, {detail}");
        ToolTipService.SetToolTip(card, title);
        if (thumbnail is not null) _ = LoadThumbnailAsync(picture, thumbnail);
        return card;
    }

    private static async Task LoadThumbnailAsync(Grid host, Func<ThumbnailPixels?> load)
    {
        try
        {
            var px = await Task.Run(load);
            if (px is null) return;
            var bmp = new WriteableBitmap(px.Width, px.Height);
            px.Bgra.CopyTo(bmp.PixelBuffer);
            bmp.Invalidate();
            host.Children.Clear();
            host.Children.Add(new Image { Source = bmp, Stretch = Stretch.Uniform });
        }
        catch { } // the icon stays; a missing picture is no reason to fail the dialog
    }

    // ==================== RECORDING A WINDOW OR SCREEN ====================

    /// <summary>Open the live picture for the chosen source. Null means "record the board".</summary>
    private async Task<ScreenCaptureSource?> OpenSourceAsync()
    {
        if (_recSettings.RecordsBoard) return null;
        if (!ScreenCaptureSource.IsSupported) throw new InvalidOperationException("recording windows and screens needs Windows 10 version 1903 or newer.");

        bool cursor = _recSettings.ShowCursorInStudio, ripples = _recSettings.ShowClickRipples;
        ScreenCaptureSource source;
        if (_recSettings.Mode == CaptureMode.Window)
        {
            if (!CaptureTargets.WindowExists(_sourceWindow)) throw new InvalidOperationException("that window was closed. Press Record and pick another one.");
            CaptureTargets.BringToFront(_sourceWindow);
            source = await ScreenCaptureSource.ForWindowAsync(_sourceWindow, cursor, ripples);
        }
        else
        {
            var monitors = CaptureTargets.ListMonitors();
            var monitor = monitors.FirstOrDefault(m => m.DeviceName == _recSettings.ScreenDevice) ?? monitors.First();
            if (_recSettings.HideStudio) _hiddenFromCapture = CaptureTargets.SetHiddenFromCapture(Hwnd, true);
            source = await ScreenCaptureSource.ForMonitorAsync(monitor, _recSettings.Mode == CaptureMode.FollowCursor ? _recSettings.FollowZoom : null, cursor, ripples);
        }
        try
        {
            await source.WaitForFirstFrameAsync();
            return source;
        }
        catch
        {
            source.Dispose();
            throw;
        }
    }

    /// <summary>Let the record keys work while another app has the keyboard.</summary>
    private void HoldGlobalKeys()
    {
        _hotkeys ??= new GlobalHotkeys(Hwnd);
        foreach (var action in new[] { ShortcutAction.RecToggle, ShortcutAction.RecPause, ShortcutAction.ScriptScroll })
        {
            foreach (var combo in _shortcuts.Get(action))
                _hotkeys.Add(combo, () => DispatcherQueue.TryEnqueue(async () => await RunActionAsync(action)));
        }
    }

    /// <summary>Undo everything that was only meant to last for the recording.</summary>
    private void ReleaseSource()
    {
        _hotkeys?.Clear();
        if (_hiddenFromCapture) CaptureTargets.SetHiddenFromCapture(Hwnd, false);
        _hiddenFromCapture = false;
    }

    private string SourceDescription() => _recSettings.Mode switch
    {
        CaptureMode.Window => $"“{_sourceWindowTitle}”",
        CaptureMode.FullScreen => "the screen",
        CaptureMode.FollowCursor => _recSettings.FollowBoard ? "the board, following the pointer" : "the screen, following the pointer",
        _ => "the board",
    };
}
