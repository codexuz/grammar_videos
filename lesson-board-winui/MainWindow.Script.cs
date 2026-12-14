using LessonBoardWinUI.Models;
using LessonBoardWinUI.Services;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Controls.Primitives;
using Microsoft.UI.Xaml.Media;
using DispatcherQueueTimer = Microsoft.UI.Dispatching.DispatcherQueueTimer;

namespace LessonBoardWinUI;

/// <summary>Teleprompter: the script glides up at a steady, adjustable pace.</summary>
public sealed partial class MainWindow
{
    private const double ScriptLineHeight = 1.33; // Segoe UI line height, in multiples of the text size

    private DispatcherQueueTimer? _scriptTimer;
    private ScrollViewer? _scriptScroller;
    private double _scriptPos;
    private long _scriptLastMs;
    private long _scriptHoldUntilMs;   // typing in the script pauses scrolling for a moment
    private long _scriptJumpUntilMs;   // we moved it ourselves; don't mistake that for the user scrolling
    private long _scriptStatusMs;
    private bool _scriptStartedByRecording;

    private ScriptSettings Script => _settings.Script;
    private double ScriptPixelsPerSecond => Script.LinesPerMinute / 60.0 * TxtSpeakerNotes.FontSize * ScriptLineHeight;

    private void InitScript()
    {
        Script.LinesPerMinute = Math.Clamp(Script.LinesPerMinute, ScriptSettings.MinSpeed, ScriptSettings.MaxSpeed);
        Script.AutoScroll = false; // never start moving by itself when the app opens
        SliderNotesSize.Value = Script.FontSize;
        TxtSpeakerNotes.FontSize = Script.FontSize;
        SliderScrollSpeed.Value = Script.LinesPerMinute;
        ChkScrollWithRec.IsChecked = Script.StartWithRecording;

        _scriptTimer = DispatcherQueue.CreateTimer();
        _scriptTimer.Interval = TimeSpan.FromMilliseconds(16);
        _scriptTimer.Tick += ScriptTimer_Tick;
        SyncScriptUi();
    }

    private void SetAutoScroll(bool on, bool fromTop = false)
    {
        Script.AutoScroll = on;
        if (fromTop) ScriptToTop();
        _scriptLastMs = _clock.ElapsedMilliseconds;
        _scriptPos = fromTop ? 0 : ScriptScroller?.VerticalOffset ?? 0;
        if (on) _scriptTimer?.Start();
        else _scriptTimer?.Stop();
        SyncScriptUi();
    }

    private void ToggleAutoScroll()
    {
        bool on = !Script.AutoScroll;
        _scriptStartedByRecording = false;
        if (on)
        {
            // The script has to be on screen to be read.
            _focusMode = false;
            _showPresenterDrawer = true;
            _activeDrawerTab = "script";
            ApplyPanelLayout();
            SyncDrawerTabStyles();
        }
        // Pressing it again at the very end reads the page from the top.
        bool atEnd = ScriptScroller is { ScrollableHeight: > 0 } sv && sv.VerticalOffset >= sv.ScrollableHeight - 1;
        SetAutoScroll(on, fromTop: on && atEnd);
    }

    private void ChangeScrollSpeed(double step)
    {
        SliderScrollSpeed.Value = Math.Clamp(Script.LinesPerMinute + step, ScriptSettings.MinSpeed, ScriptSettings.MaxSpeed);
        ShowToast($"Script speed: {Script.LinesPerMinute:0} lines a minute");
    }

    private void ScriptToTop()
    {
        _scriptPos = 0;
        _scriptJumpUntilMs = _clock.ElapsedMilliseconds + 250;
        ScriptScroller?.ChangeView(null, 0, null, disableAnimation: true);
        SyncScriptStatus();
    }

    /// <summary>The scroll area inside the notes text box.</summary>
    private ScrollViewer? ScriptScroller => _scriptScroller ??= FindDescendant<ScrollViewer>(TxtSpeakerNotes);

    private static T? FindDescendant<T>(DependencyObject root) where T : DependencyObject
    {
        for (int i = 0; i < VisualTreeHelper.GetChildrenCount(root); i++)
        {
            var child = VisualTreeHelper.GetChild(root, i);
            if (child is T hit) return hit;
            if (FindDescendant<T>(child) is { } deeper) return deeper;
        }
        return null;
    }

    private void ScriptTimer_Tick(DispatcherQueueTimer sender, object args)
    {
        long now = _clock.ElapsedMilliseconds;
        double dt = Math.Min(0.1, (now - _scriptLastMs) / 1000.0);
        _scriptLastMs = now;

        bool visible = PresenterDrawer.Visibility == Visibility.Visible && DrawerScriptPanel.Visibility == Visibility.Visible;
        if (!visible || _recorder.IsPaused || now < _scriptHoldUntilMs || ScriptScroller is not { } sv) return;

        // The mouse wheel or scroll bar always wins; carry on from wherever it was left.
        if (now > _scriptJumpUntilMs && Math.Abs(sv.VerticalOffset - _scriptPos) > 8) _scriptPos = sv.VerticalOffset;

        _scriptPos = Math.Min(sv.ScrollableHeight, _scriptPos + ScriptPixelsPerSecond * dt);
        sv.ChangeView(null, _scriptPos, null, disableAnimation: true);

        if (now - _scriptStatusMs > 400) SyncScriptStatus();
    }

    private void SyncScriptUi()
    {
        bool on = Script.AutoScroll;
        IcoAutoScroll.Kind = on ? "Pause" : "AutoScroll";
        TxtAutoScroll.Text = on ? "Scrolling" : "Auto-scroll";
        BtnAutoScroll.Background = on ? TB("StudioAccentBrush") : TB("StudioAccentSoft");
        BtnAutoScroll.Foreground = on ? TB("StudioOnAccent") : TB("StudioAccentText");
        TxtScrollSpeed.Text = $"{Script.LinesPerMinute:0} lines/min";
        SyncScriptStatus();
    }

    private void SyncScriptStatus()
    {
        _scriptStatusMs = _clock.ElapsedMilliseconds;
        double left = ScriptScroller is { } sv ? sv.ScrollableHeight - sv.VerticalOffset : 0;
        TxtScriptLeft.Text =
            string.IsNullOrWhiteSpace(TxtSpeakerNotes.Text) ? "No script on this page"
            : ScriptScroller is not { ScrollableHeight: > 1 } ? "Fits without scrolling"
            : left < 1 ? "End of script"
            : $"{NativeRecorderService.FormatDuration(TimeSpan.FromSeconds(Math.Ceiling(left / ScriptPixelsPerSecond)))} left";
    }

    // ==================== RECORDING HOOKS ====================

    private void ScriptOnRecordingStarted()
    {
        if (!Script.StartWithRecording || string.IsNullOrWhiteSpace(ActivePage.SpeakerNotes)) return;
        _scriptStartedByRecording = !Script.AutoScroll;
        SetAutoScroll(true, fromTop: true);
    }

    private void ScriptOnRecordingStopped()
    {
        if (_scriptStartedByRecording) SetAutoScroll(false);
        _scriptStartedByRecording = false;
    }

    // ==================== CONTROLS ====================

    private void BtnAutoScroll_Click(object sender, RoutedEventArgs e) => ToggleAutoScroll();
    private void BtnScriptTop_Click(object sender, RoutedEventArgs e) => ScriptToTop();

    private void SliderScrollSpeed_ValueChanged(object sender, RangeBaseValueChangedEventArgs e)
    {
        if (_suppressUiEvents) return;
        Script.LinesPerMinute = e.NewValue;
        SyncScriptUi();
    }

    private void ChkScrollWithRec_Changed(object sender, RoutedEventArgs e)
    {
        if (_suppressUiEvents) return;
        Script.StartWithRecording = ChkScrollWithRec.IsChecked == true;
    }

    private void SliderNotesSize_ValueChanged(object sender, RangeBaseValueChangedEventArgs e)
    {
        if (_suppressUiEvents || TxtSpeakerNotes is null) return;
        Script.FontSize = e.NewValue;
        TxtSpeakerNotes.FontSize = e.NewValue;
        SyncScriptStatus();
    }

    private void TxtSpeakerNotes_TextChanged(object sender, TextChangedEventArgs e)
    {
        if (_suppressUiEvents || _pages.Count == 0) return;
        DispatcherQueue.TryEnqueue(Microsoft.UI.Dispatching.DispatcherQueuePriority.Low, SyncScriptStatus); // after the new text is laid out
        // This event arrives late, so turning a page lands here too. Only real typing counts as an edit.
        if (TxtSpeakerNotes.Text == ActivePage.SpeakerNotes) return;
        ActivePage.SpeakerNotes = TxtSpeakerNotes.Text;
        _scriptHoldUntilMs = _clock.ElapsedMilliseconds + 1500;
        _dirty = true;
    }
}
