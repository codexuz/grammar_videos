using System.Diagnostics;
using LessonBoardWinUI.Models;
using LessonBoardWinUI.Services;
using Microsoft.Graphics.Canvas;
using Microsoft.UI;
using Microsoft.UI.Dispatching;
using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using Windows.Graphics;
using Windows.UI;
using WinRT.Interop;
using DispatcherQueueTimer = Microsoft.UI.Dispatching.DispatcherQueueTimer;

namespace LessonBoardWinUI;

public sealed partial class MainWindow : Window
{
    private readonly AppSettings _settings;
    private readonly ShortcutService _shortcuts;
    private readonly List<LessonPage> _pages = [];
    private int _activePageIndex;
    private string _lessonTitle = "English Grammar Lesson 1";
    private string? _currentFilePath;
    private bool _dirty;
    private ToolType _activeTool = ToolType.Pen;
    private readonly ToolStyle _style;
    private readonly CameraTransform _camera = new();
    private readonly LowerThirdConfig _lowerThird = new();
    private readonly CurtainState _curtain = new();
    private readonly RecordingSettings _recSettings;
    private readonly List<RecordedClip> _clips = [];

    private readonly PdfLibrary _pdfs = new();
    private readonly WebcamPicture _webcamPicture = new();
    private readonly NativeRecorderService _recorder;
    private readonly WebcamService _webcam = new();
    private readonly Dictionary<string, CanvasBitmap> _imageCache = [];

    private string? _selectedId;
    private string? _editingItemId;
    private int _nextBadgeNum = 1;
    private bool _spacePanning;
    private bool _showPagesSidebar;
    private bool _showPresenterDrawer;
    private bool _focusMode;
    private string _activeDrawerTab = "script";
    private bool _isCountdownActive;
    private CancellationTokenSource? _countdownCts;
    private bool _suppressUiEvents = true;

    private AnnotationItem? _draftItem;
    private readonly List<LaserTrailPoint> _laserTrail = [];
    private readonly List<ClickRipple> _clickRipples = [];
    private StagePoint? _pointerStagePos;
    private readonly Stopwatch _clock = Stopwatch.StartNew();

    private readonly DispatcherQueueTimer _animTimer;
    private readonly DispatcherQueueTimer _recHudTimer;
    private readonly DispatcherQueueTimer _toastTimer;
    private readonly DispatcherQueueTimer _autosaveTimer;
    private readonly DispatcherQueueTimer _thumbTimer;
    private List<string> _microphones = [];
    private AppWindow? _appWindow;

    private LessonPage ActivePage => _pages[_activePageIndex];

    /// <summary>Set by App when started with --selftest.</summary>
    public static bool SelfTestMode { get; set; }

    public MainWindow()
    {
        InitializeComponent();

        _recorder = new NativeRecorderService(_webcam.Feed);
        _settings = ProjectStorageService.LoadSettings();
        _style = _settings.Style;
        _recSettings = _settings.Recording;
        _shortcuts = new ShortcutService(_settings.Shortcuts);
        _shortcuts.Changed += ApplyShortcutHints;
        _showPagesSidebar = _settings.ShowPages;
        _showPresenterDrawer = _settings.ShowDrawer;

        ConfigureWindowChrome();
        _pages.Add(NewBoard("Board 1"));

        _animTimer = DispatcherQueue.CreateTimer();
        _animTimer.Interval = TimeSpan.FromMilliseconds(16);
        _animTimer.Tick += AnimTimer_Tick;
        _animTimer.Start();

        _recHudTimer = DispatcherQueue.CreateTimer();
        _recHudTimer.Interval = TimeSpan.FromMilliseconds(250);
        _recHudTimer.Tick += RecHudTimer_Tick;

        _toastTimer = DispatcherQueue.CreateTimer();
        _toastTimer.Interval = TimeSpan.FromSeconds(2.8);
        _toastTimer.Tick += (_, _) => { ToastBanner.Visibility = Visibility.Collapsed; _toastTimer.Stop(); };

        _autosaveTimer = DispatcherQueue.CreateTimer();
        _autosaveTimer.Interval = TimeSpan.FromSeconds(20);
        _autosaveTimer.Tick += async (_, _) => await AutosaveAsync();
        _autosaveTimer.Start();

        _thumbTimer = DispatcherQueue.CreateTimer();
        _thumbTimer.Interval = TimeSpan.FromMilliseconds(350);
        _thumbTimer.IsRepeating = false;
        _thumbTimer.Tick += (_, _) => { CommitQueuedStyle(); RefreshThumbnail(_activePageIndex); };

        _recorder.Faulted += msg => DispatcherQueue.TryEnqueue(async () =>
        {
            ShowToast($"Recording stopped: {msg}");
            await StopRecordingFlowAsync();
        });
        _webcam.FrameArrived += () => _webcamDirty = true;

        InitInlineEditor();
        ApplyTheme();
        ApplyPanelLayout();
        RestoreUiFromSettings();
        InitScript();
        BuildColorSwatches();
        SyncDrawerTabStyles();
        SyncToolRailHighlights();
        SyncPropertiesVisibility();
        RebuildPagesSidebar();
        SyncPageFooterAndNotes();
        SyncRecordingBadge();
        ApplyShortcutHints();
        _suppressUiEvents = false;

        _ = DiscoverDevicesOnStartupAsync();
        RootGrid.Loaded += async (_, _) =>
        {
            if (SelfTestMode) { await RunSelfTestAsync(); return; }
            StageCanvas.Focus(FocusState.Programmatic); // shortcuts work at once; otherwise the title box has the keyboard
            await RestoreAutosaveAsync();
        };
        AppWindowClosingHook();
        Closed += MainWindow_Closed;
    }

    private volatile bool _webcamDirty;

    private LessonPage NewBoard(string label) => new()
    {
        Kind = "blank",
        Label = label,
        Background = _settings.DefaultBackground,
    };

    private void ConfigureWindowChrome()
    {
        var hwnd = WindowNative.GetWindowHandle(this);
        var windowId = Win32Interop.GetWindowIdFromWindow(hwnd);
        _appWindow = AppWindow.GetFromWindowId(windowId);
        _appWindow.Resize(new SizeInt32(1480, 900));
        try
        {
            var icon = Path.Combine(AppContext.BaseDirectory, "Assets", "app.ico");
            if (File.Exists(icon))
            {
                _appWindow.SetIcon(icon);
                ImgAppMark.Source = new Microsoft.UI.Xaml.Media.Imaging.BitmapImage(new Uri(icon)) { DecodePixelWidth = 64 };
            }
        }
        catch { }
    }

    private void SyncTitleBarColors()
    {
        if (_appWindow is null || !AppWindowTitleBar.IsCustomizationSupported()) return;
        bool light = RootGrid.ActualTheme == ElementTheme.Light;
        var tb = _appWindow.TitleBar;
        var bg = light ? StudioConstants.ParseHex("#FBFBFD") : StudioConstants.ParseHex("#15181F");
        var fg = light ? StudioConstants.ParseHex("#141821") : StudioConstants.ParseHex("#F1F3F7");
        tb.BackgroundColor = bg;
        tb.InactiveBackgroundColor = bg;
        tb.ButtonBackgroundColor = bg;
        tb.ButtonInactiveBackgroundColor = bg;
        tb.ForegroundColor = fg;
        tb.ButtonForegroundColor = fg;
        tb.ButtonHoverBackgroundColor = light ? StudioConstants.ParseHex("#E6E8EE") : StudioConstants.ParseHex("#262B36");
        tb.ButtonHoverForegroundColor = fg;
        tb.InactiveForegroundColor = light ? StudioConstants.ParseHex("#8A919E") : StudioConstants.ParseHex("#6B7280");
        tb.ButtonInactiveForegroundColor = tb.InactiveForegroundColor;
    }

    private async Task DiscoverDevicesOnStartupAsync()
    {
        _microphones = await NativeRecorderService.DiscoverMicrophonesAsync();
        if (_microphones.Count > 0 && (string.IsNullOrEmpty(_recSettings.MicDeviceName) || !_microphones.Contains(_recSettings.MicDeviceName)))
        {
            _recSettings.MicDeviceName = _microphones[0];
        }
        SyncMicButton();
        _ = NativeRecorderService.ProbeHardwareEncoderAsync();
        await RefreshCameraListAsync();
    }

    private bool _closingConfirmed;

    private void AppWindowClosingHook()
    {
        if (_appWindow is null) return;
        _appWindow.Closing += async (s, e) =>
        {
            if (_closingConfirmed) return;
            if (_recorder.IsRecording)
            {
                e.Cancel = true;
                ShowToast("Saving the recording before closing…");
                await StopRecordingFlowAsync();
                _closingConfirmed = true;
                Close();
                return;
            }
            CloseInlineEditor(commit: true, focusBoard: false);
            SaveSettingsNow();
            try { await AutosaveAsync(force: true); } catch { }
        };
    }

    private void MainWindow_Closed(object sender, WindowEventArgs args)
    {
        _animTimer.Stop();
        _recHudTimer.Stop();
        _autosaveTimer.Stop();
        _scriptTimer?.Stop();
        ReleaseSource();
        SaveSettingsNow();
        _recorder.Dispose();
        _webcam.Dispose();
        _webcamPicture.Dispose();
        _pdfs.Dispose();
        foreach (var bmp in _imageCache.Values) bmp.Dispose();
        _imageCache.Clear();
    }

    // ==================== SETTINGS, THEME, PANELS ====================

    private void SaveSettingsNow()
    {
        _settings.Shortcuts = _shortcuts.Export();
        _settings.ShowPages = _showPagesSidebar;
        _settings.ShowDrawer = _showPresenterDrawer;
        ProjectStorageService.SaveSettings(_settings);
    }

    private void RestoreUiFromSettings()
    {
        TxtOutputFolder.Text = _recSettings.OutputFolder;
        ChkRipples.IsChecked = _recSettings.ShowClickRipples;
        ChkStudioCursor.IsChecked = _recSettings.ShowCursorInStudio;
        var cam = _settings.Webcam;
        cam.Enabled = false; // camera always starts off; the teacher turns it on
        CmbCamCorner.SelectedIndex = (int)cam.Corner;
        CmbCamShape.SelectedIndex = (int)cam.Shape;
        SliderCamSize.Value = Math.Round(cam.Size * 100);
        ChkCamMirror.IsChecked = cam.Mirror;
        RbPdfLayout.SelectedIndex = (int)_settings.PdfLayout;
        for (int i = 0; i < CmbFontFamily.Items.Count; i++)
        {
            if (CmbFontFamily.Items[i] is ComboBoxItem it && (string)it.Content == _style.FontFamily) CmbFontFamily.SelectedIndex = i;
        }
        SliderFontSize.Value = _style.FontSize;
        ChkTextPill.IsChecked = _style.TextBgEnabled;
        ChkDashed.IsChecked = _style.Dashed;
        SliderFillOpacity.Value = Math.Round(_style.FillOpacity * 100);
    }

    /// <summary>The studio uses one clean light theme (no dark mode).</summary>
    private void ApplyTheme()
    {
        RootGrid.RequestedTheme = ElementTheme.Light;
        OnThemeApplied();
    }

    private void RootGrid_ActualThemeChanged(FrameworkElement sender, object args) => OnThemeApplied();

    private void OnThemeApplied()
    {
        SyncTitleBarColors();
        BuildColorSwatches();
        SyncToolRailHighlights();
        SyncDrawerTabStyles();
        SyncMicButton();
        SyncScriptUi();
        RebuildPagesSidebar();
        RebuildClipsPanel();
    }

    /// <summary>Resolve a theme brush for the window's current light/dark theme.</summary>
    private Brush TB(string key)
    {
        string theme = RootGrid.ActualTheme == ElementTheme.Light ? "Light" : "Dark";
        var dicts = Application.Current.Resources.ThemeDictionaries;
        if (dicts.TryGetValue(theme, out var d) && d is ResourceDictionary rd && rd.TryGetValue(key, out var b) && b is Brush brush)
            return brush;
        return new SolidColorBrush(Colors.Gray);
    }

    private Color TC(string key) => TB(key) is SolidColorBrush sb ? sb.Color : Colors.Gray;

    private void ApplyPanelLayout()
    {
        bool pages = _showPagesSidebar && !_focusMode;
        bool drawer = _showPresenterDrawer && !_focusMode;
        PagesSidebar.Visibility = pages ? Visibility.Visible : Visibility.Collapsed;
        ColPages.Width = pages ? new GridLength(196) : new GridLength(0);
        PresenterDrawer.Visibility = drawer ? Visibility.Visible : Visibility.Collapsed;
        ColDrawer.Width = drawer ? new GridLength(296) : new GridLength(0);
    }

    private void BtnTogglePages_Click(object sender, RoutedEventArgs e) => TogglePages();

    private void TogglePages()
    {
        _focusMode = false;
        _showPagesSidebar = !_showPagesSidebar;
        ApplyPanelLayout();
    }

    private void BtnToggleDrawer_Click(object sender, RoutedEventArgs e) => ToggleDrawer();

    private void ToggleDrawer()
    {
        _focusMode = false;
        _showPresenterDrawer = !_showPresenterDrawer;
        ApplyPanelLayout();
    }

    private void ToggleFocusMode()
    {
        _focusMode = !_focusMode;
        ApplyPanelLayout();
        ShowToast(_focusMode ? $"Focus mode — press {_shortcuts.Primary(ShortcutAction.FocusMode)} to bring panels back" : "Panels restored");
    }

    private void ToggleFullscreen()
    {
        if (_appWindow is null) return;
        bool full = _appWindow.Presenter.Kind == AppWindowPresenterKind.FullScreen;
        _appWindow.SetPresenter(full ? AppWindowPresenterKind.Default : AppWindowPresenterKind.FullScreen);
    }

    private void ShowToast(string message)
    {
        TxtToast.Text = message;
        ToastBanner.Visibility = Visibility.Visible;
        _toastTimer.Stop();
        _toastTimer.Start();
    }

    private bool _styleCommitQueued;

    /// <summary>Sliders fire many times; record one undo step when they settle.</summary>
    private void QueueStyleCommit()
    {
        _styleCommitQueued = _editingItemId is null; // an open editor records its own step when it closes
        MarkDirty();
    }

    private void CommitQueuedStyle()
    {
        if (!_styleCommitQueued) return;
        _styleCommitQueued = false;
        ActivePage.PushHistory();
        SyncPageFooterAndNotes();
    }

    private void MarkDirty()
    {
        _dirty = true;
        _thumbTimer.Stop();
        _thumbTimer.Start();
    }

    // ==================== UI SYNC ====================

    private void BuildColorSwatches()
    {
        ColorSwatchPanel.Children.Clear();
        string currentHex = _activeTool == ToolType.Laser ? _style.LaserColorHex : CurrentTextItem?.ColorHex ?? _style.ColorHex;
        var ring = TC("StudioTextPrimary");

        foreach (var hex in StudioConstants.ColorSwatches)
        {
            bool active = string.Equals(hex, currentHex, StringComparison.OrdinalIgnoreCase);
            var btn = new Button
            {
                Width = 22,
                Height = 22,
                Padding = new Thickness(0),
                CornerRadius = new CornerRadius(11),
                Background = new SolidColorBrush(StudioConstants.ParseHex(hex)),
                BorderThickness = new Thickness(active ? 2.5 : 1),
                BorderBrush = new SolidColorBrush(active ? ring : Color.FromArgb(60, 128, 128, 128)),
                IsTabStop = false,
                Tag = hex,
            };
            ToolTipService.SetToolTip(btn, hex);
            btn.Click += (_, _) =>
            {
                if (_activeTool == ToolType.Laser) _style.LaserColorHex = hex;
                else _style.ColorHex = hex;
                ApplyColorToSelection(hex);
                SyncActiveInlineTextStyle();
                BuildColorSwatches();
                StageCanvas.Invalidate();
            };
            ColorSwatchPanel.Children.Add(btn);
        }
    }

    private void ApplyColorToSelection(string hex)
    {
        if (_selectedId is null) return;
        var item = ActivePage.Items.FirstOrDefault(i => i.Id == _selectedId);
        switch (item)
        {
            case StrokeItem s: s.ColorHex = hex; break;
            case ShapeItem sh: sh.StrokeColorHex = hex; break;
            case TextItem t: t.ColorHex = hex; break;
            case BadgeItem b: b.ColorHex = hex; break;
            default: return;
        }
        QueueStyleCommit();
    }

    private void SyncToolRailHighlights()
    {
        var accent = TB("StudioAccentBrush");
        var onAccent = TB("StudioOnAccent");
        var normal = TB("StudioTextSecondary");
        foreach (var child in ToolRailPanel.Children)
        {
            if (child is Button btn && btn.Tag is string tag && Enum.TryParse<ToolType>(tag, out var tool))
            {
                bool active = tool == _activeTool;
                btn.Background = active ? accent : new SolidColorBrush(Colors.Transparent);
                btn.Foreground = active ? onAccent : normal;
            }
        }
        BtnRailCurtain.Background = _curtain.Enabled ? accent : new SolidColorBrush(Colors.Transparent);
        BtnRailCurtain.Foreground = _curtain.Enabled ? onAccent : normal;
        TxtToolName.Text = ToolDisplayName(_activeTool).ToUpperInvariant();
    }

    private static string ToolDisplayName(ToolType t) => t switch
    {
        ToolType.DoubleArrow => "Double arrow",
        ToolType.Badge => "Step number",
        ToolType.Sticky => "Sticky note",
        ToolType.Rect => "Rectangle",
        ToolType.Laser => "Laser",
        _ => t.ToString(),
    };

    private void SyncPropertiesVisibility()
    {
        bool prev = _suppressUiEvents;
        _suppressUiEvents = true;
        bool isShape = _activeTool is ToolType.Line or ToolType.Arrow or ToolType.DoubleArrow
            or ToolType.Rect or ToolType.Ellipse or ToolType.Callout;

        ColorSwatchPanel.Visibility = _activeTool is ToolType.Eraser or ToolType.Pan or ToolType.Spotlight or ToolType.Sticky
            ? Visibility.Collapsed : Visibility.Visible;
        PanelStrokeSize.Visibility = (_activeTool is ToolType.Pen or ToolType.Highlighter || isShape) ? Visibility.Visible : Visibility.Collapsed;

        if (_activeTool == ToolType.Highlighter)
        {
            SliderSize.Minimum = 14;
            SliderSize.Maximum = 60;
            SliderSize.Value = _style.HighlighterWidth;
            TxtSizeLabel.Text = $"WIDTH {(int)_style.HighlighterWidth}";
        }
        else
        {
            SliderSize.Minimum = 2;
            SliderSize.Maximum = 24;
            SliderSize.Value = _style.StrokeWidth;
            TxtSizeLabel.Text = $"SIZE {(int)_style.StrokeWidth}";
        }

        PanelShapeOpts.Visibility = isShape ? Visibility.Visible : Visibility.Collapsed;
        var text = CurrentTextItem;
        PanelTextOpts.Visibility = _activeTool == ToolType.Text || text is not null ? Visibility.Visible : Visibility.Collapsed;
        SliderFontSize.Value = text?.FontSize ?? _style.FontSize;
        ChkTextPill.IsChecked = text?.BgEnabled ?? _style.TextBgEnabled;
        BtnBold.IsChecked = text?.Bold ?? _style.Bold;
        string font = text?.FontFamily ?? _style.FontFamily;
        CmbFontFamily.SelectedItem = CmbFontFamily.Items.OfType<ComboBoxItem>().FirstOrDefault(i => (string)i.Content == font);
        PanelStickyThemes.Visibility = _activeTool == ToolType.Sticky ? Visibility.Visible : Visibility.Collapsed;
        PanelBadgeOpts.Visibility = _activeTool == ToolType.Badge ? Visibility.Visible : Visibility.Collapsed;
        PanelSelectionActions.Visibility = !string.IsNullOrEmpty(_selectedId) ? Visibility.Visible : Visibility.Collapsed;

        TxtNextStamp.Text = $"Next #{_nextBadgeNum}";
        BuildColorSwatches();
        _suppressUiEvents = prev;
    }

    private void SyncPageFooterAndNotes()
    {
        bool prev = _suppressUiEvents;
        _suppressUiEvents = true;
        var page = ActivePage;
        TxtPageCounter.Text = $"{_activePageIndex + 1} / {_pages.Count}";
        TxtActivePageLabel.Text = PageTitle(page);
        BtnPrevPage.IsEnabled = _activePageIndex > 0;
        BtnNextPage.IsEnabled = _activePageIndex < _pages.Count - 1;
        BtnUndo.IsEnabled = page.CanUndo;
        BtnRedo.IsEnabled = page.CanRedo;
        TxtScriptHeader.Text = $"Notes · {PageTitle(page)}";
        if (TxtSpeakerNotes.Text != page.SpeakerNotes) TxtSpeakerNotes.Text = page.SpeakerNotes;

        for (int i = 0; i < CmbBoardBg.Items.Count; i++)
        {
            if (CmbBoardBg.Items[i] is ComboBoxItem item && item.Tag?.ToString() == page.Background.ToString())
            {
                CmbBoardBg.SelectedIndex = i;
                break;
            }
        }
        CmbBoardBg.IsEnabled = !page.IsPdf || true;
        PanelPdfLayout.Visibility = _pages.Any(p => p.IsPdf) ? Visibility.Visible : Visibility.Collapsed;
        _suppressUiEvents = prev;
    }

    private string PageTitle(LessonPage p)
    {
        if (!p.IsPdf) return p.Label;
        string pages = p.PdfPageNumber2 is int n2 ? $"pp. {p.PdfPageNumber}–{n2}" : $"p. {p.PdfPageNumber}";
        bool multi = _pdfs.Documents.Count > 1;
        string? file = multi ? Path.GetFileNameWithoutExtension(_pdfs.FileName(p.PdfId)) : null;
        return file is null ? $"PDF {pages}" : $"{file} · {pages}";
    }

    private void SyncRecordingBadge()
    {
        string res = _recSettings.Resolution switch
        {
            ResolutionPreset.Hd720p => "720p",
            ResolutionPreset.Qhd1440p => "1440p",
            ResolutionPreset.Uhd4K => "4K",
            _ => "1080p",
        };
        TxtModeBadge.Text = $"{res} · {_recSettings.Fps}fps";
        var (icon, name, _) = DescribeMode(_recSettings.Mode);
        IcoRecSource.Kind = icon;
        TxtRecSource.Text = name;
    }

    private void SyncMicButton()
    {
        bool on = _recSettings.MicEnabled && !string.IsNullOrWhiteSpace(_recSettings.MicDeviceName);
        IconMic.Kind = on ? "Mic" : "MicOff";
        TxtMicStatus.Text = on ? "Mic" : "Muted";
        BtnMicToggle.Foreground = on ? TB("StudioTextSecondary") : TB("StudioDangerText");
        ToolTipService.SetToolTip(BtnMicToggle, _shortcuts.WithKey(ShortcutAction.MicToggle,
            on ? $"Microphone: {_recSettings.MicDeviceName}" : "Microphone muted"));
    }

    private void SyncDrawerTabStyles()
    {
        void StyleTab(Button b, bool active)
        {
            b.Background = active ? TB("StudioAccentSoft") : new SolidColorBrush(Colors.Transparent);
            b.Foreground = active ? TB("StudioAccentText") : TB("StudioTextMuted");
        }
        StyleTab(TabScript, _activeDrawerTab == "script");
        StyleTab(TabStudio, _activeDrawerTab == "studio");
        StyleTab(TabVideos, _activeDrawerTab == "videos");
        DrawerScriptPanel.Visibility = _activeDrawerTab == "script" ? Visibility.Visible : Visibility.Collapsed;
        DrawerStudioPanel.Visibility = _activeDrawerTab == "studio" ? Visibility.Visible : Visibility.Collapsed;
        DrawerVideosPanel.Visibility = _activeDrawerTab == "videos" ? Visibility.Visible : Visibility.Collapsed;
    }

    private void DrawerTab_Click(object sender, RoutedEventArgs e)
    {
        if (sender is Button b && b.Tag is string tab)
        {
            _activeDrawerTab = tab;
            SyncDrawerTabStyles();
        }
    }

    private void RebuildClipsPanel()
    {
        TabVideos.Content = _clips.Count > 0 ? $"Videos ({_clips.Count})" : "Videos";
        ClipsListPanel.Children.Clear();
        if (_clips.Count == 0)
        {
            ClipsListPanel.Children.Add(EmptyClipsCard);
            return;
        }

        foreach (var clip in _clips)
        {
            var card = new Border
            {
                Background = TB("StudioSurfaceBg"),
                BorderBrush = TB("StudioBorderBrush"),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(12),
            };
            var stack = new StackPanel { Spacing = 8 };
            stack.Children.Add(new TextBlock { Text = clip.FileName, FontSize = 12.5, FontWeight = Microsoft.UI.Text.FontWeights.SemiBold, TextWrapping = TextWrapping.Wrap });
            stack.Children.Add(new TextBlock
            {
                Text = $"{NativeRecorderService.FormatDuration(clip.Duration)} · {clip.Resolution} · {clip.Fps} fps · {NativeRecorderService.FormatBytes(clip.SizeBytes)}",
                FontSize = 11.5,
                Foreground = TB("StudioTextMuted"),
            });

            var row = new Grid { ColumnSpacing = 6 };
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            var btnPlay = new Button { Content = "Play", HorizontalAlignment = HorizontalAlignment.Stretch, Height = 30, Style = (Style)Application.Current.Resources["AccentButtonStyle"] };
            btnPlay.Click += (_, _) => { if (File.Exists(clip.FilePath)) Process.Start(new ProcessStartInfo(clip.FilePath) { UseShellExecute = true }); };
            row.Children.Add(btnPlay);

            var btnFolder = new Button { Height = 30, Padding = new Thickness(9, 0, 9, 0), Content = new Ico("Folder", 15) };
            ToolTipService.SetToolTip(btnFolder, "Show in File Explorer");
            btnFolder.Click += (_, _) => { if (File.Exists(clip.FilePath)) Process.Start("explorer.exe", $"/select,\"{clip.FilePath}\""); };
            Grid.SetColumn(btnFolder, 1);
            row.Children.Add(btnFolder);

            var btnDel = new Button { Height = 30, Padding = new Thickness(9, 0, 9, 0), Foreground = TB("StudioDangerText"), Content = new Ico("Close", 14) };
            ToolTipService.SetToolTip(btnDel, "Remove from this list (the file stays on disk)");
            btnDel.Click += (_, _) => { _clips.Remove(clip); RebuildClipsPanel(); };
            Grid.SetColumn(btnDel, 2);
            row.Children.Add(btnDel);

            stack.Children.Add(row);
            card.Child = stack;
            ClipsListPanel.Children.Add(card);
        }
    }

    // ==================== SIMPLE CONTROL HANDLERS ====================

    private void TxtLessonTitle_TextChanged(object sender, TextChangedEventArgs e)
    {
        if (_suppressUiEvents) return;
        _lessonTitle = TxtLessonTitle.Text;
        MarkDirty();
    }

    private void SliderSize_ValueChanged(object sender, Microsoft.UI.Xaml.Controls.Primitives.RangeBaseValueChangedEventArgs e)
    {
        if (_suppressUiEvents) return;
        float val = (float)e.NewValue;
        if (_activeTool == ToolType.Highlighter)
        {
            _style.HighlighterWidth = val;
            TxtSizeLabel.Text = $"WIDTH {(int)val}";
        }
        else
        {
            _style.StrokeWidth = val;
            TxtSizeLabel.Text = $"SIZE {(int)val}";
        }
    }

    private void ShapeOpt_Changed(object sender, RoutedEventArgs e)
    {
        if (_suppressUiEvents) return;
        _style.Dashed = ChkDashed.IsChecked == true;
    }

    private void SliderFillOpacity_ValueChanged(object sender, Microsoft.UI.Xaml.Controls.Primitives.RangeBaseValueChangedEventArgs e)
    {
        if (_suppressUiEvents || TxtFillLabel is null) return;
        _style.FillOpacity = (float)(e.NewValue / 100.0);
        TxtFillLabel.Text = $"FILL {(int)e.NewValue}%";
    }

    private void CmbFontFamily_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (_suppressUiEvents || CmbFontFamily.SelectedItem is not ComboBoxItem item) return;
        _style.FontFamily = item.Content?.ToString() ?? "Segoe UI";
        if (ActivePage.Items.FirstOrDefault(i => i.Id == _selectedId) is TextItem t)
        {
            t.FontFamily = _style.FontFamily;
            QueueStyleCommit();
            StageCanvas.Invalidate();
        }
        SyncActiveInlineTextStyle();
    }

    private void SliderFontSize_ValueChanged(object sender, Microsoft.UI.Xaml.Controls.Primitives.RangeBaseValueChangedEventArgs e)
    {
        if (_suppressUiEvents) return;
        _style.FontSize = (float)e.NewValue;
        if (ActivePage.Items.FirstOrDefault(i => i.Id == _selectedId) is TextItem t)
        {
            t.FontSize = _style.FontSize;
            QueueStyleCommit();
            StageCanvas.Invalidate();
        }
        SyncActiveInlineTextStyle();
    }

    private void TextOpt_Changed(object sender, RoutedEventArgs e)
    {
        if (_suppressUiEvents) return;
        _style.TextBgEnabled = ChkTextPill.IsChecked == true;
        if (ActivePage.Items.FirstOrDefault(i => i.Id == _selectedId) is TextItem t)
        {
            t.BgEnabled = _style.TextBgEnabled;
            QueueStyleCommit();
            StageCanvas.Invalidate();
        }
        SyncActiveInlineTextStyle();
    }

    private void StickyTheme_Click(object sender, RoutedEventArgs e)
    {
        if (sender is Button b && b.Tag is string tag && Enum.TryParse<StickyTheme>(tag, out var theme))
        {
            _style.StickyTheme = theme;
            if (ActivePage.Items.FirstOrDefault(i => i.Id == _selectedId) is StickyNoteItem s)
            {
                s.Theme = theme;
                ActivePage.PushHistory();
                MarkDirty();
                StageCanvas.Invalidate();
            }
            ShowToast($"Sticky colour: {theme}");
        }
    }

    private void BtnResetStamp_Click(object sender, RoutedEventArgs e)
    {
        _nextBadgeNum = 1;
        TxtNextStamp.Text = "Next #1";
    }

    private void CmbBoardBg_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (_suppressUiEvents || _pages.Count == 0) return;
        if (CmbBoardBg.SelectedItem is ComboBoxItem item && item.Tag is string tag && Enum.TryParse<BoardBackground>(tag, out var bg))
        {
            ActivePage.Background = bg;
            if (!ActivePage.IsPdf) _settings.DefaultBackground = bg;
            MarkDirty();
            RebuildPagesSidebar();
            StageCanvas.Invalidate();
        }
    }



    private void LowerThird_Changed(object sender, RoutedEventArgs e)
    {
        if (_suppressUiEvents) return;
        _lowerThird.Visible = SwLowerThird.IsOn;
        MarkDirty();
        StageCanvas.Invalidate();
    }

    private void LowerThirdText_Changed(object sender, TextChangedEventArgs e)
    {
        if (_suppressUiEvents) return;
        _lowerThird.Title = TxtLtTitle.Text;
        _lowerThird.Subtitle = TxtLtSubtitle.Text;
        MarkDirty();
        StageCanvas.Invalidate();
    }

    private void LowerThirdPos_Changed(object sender, SelectionChangedEventArgs e)
    {
        if (_suppressUiEvents) return;
        _lowerThird.Position = (LowerThirdPosition)Math.Clamp(CmbLtPos.SelectedIndex, 0, 2);
        StageCanvas.Invalidate();
    }

    private void SyncLowerThirdUi()
    {
        bool prev = _suppressUiEvents;
        _suppressUiEvents = true;
        SwLowerThird.IsOn = _lowerThird.Visible;
        TxtLtTitle.Text = _lowerThird.Title;
        TxtLtSubtitle.Text = _lowerThird.Subtitle;
        CmbLtPos.SelectedIndex = (int)_lowerThird.Position;
        _suppressUiEvents = prev;
    }

    private void SwCurtain_Toggled(object sender, RoutedEventArgs e)
    {
        if (_suppressUiEvents) return;
        _curtain.Enabled = SwCurtain.IsOn;
        SyncToolRailHighlights();
        StageCanvas.Invalidate();
    }

    private void BtnToggleCurtain_Click(object sender, RoutedEventArgs e) => ToggleCurtain();

    private void ToggleCurtain()
    {
        _curtain.Enabled = !_curtain.Enabled;
        bool prev = _suppressUiEvents;
        _suppressUiEvents = true;
        SwCurtain.IsOn = _curtain.Enabled;
        _suppressUiEvents = prev;
        SyncToolRailHighlights();
        StageCanvas.Invalidate();
        if (_curtain.Enabled) ShowToast("Curtain on — drag its edge on the board to reveal answers");
    }

    private void CurtainOpt_Changed(object sender, RoutedEventArgs e)
    {
        if (_suppressUiEvents) return;
        _curtain.FromTop = ChkCurtainTop.IsChecked == true;
        StageCanvas.Invalidate();
    }

    private void SliderCurtainPos_ValueChanged(object sender, Microsoft.UI.Xaml.Controls.Primitives.RangeBaseValueChangedEventArgs e)
    {
        if (_suppressUiEvents) return;
        _curtain.PositionY = (float)(e.NewValue / 100.0);
        StageCanvas.Invalidate();
    }

    private void StudioFx_Changed(object sender, RoutedEventArgs e)
    {
        if (_suppressUiEvents || ChkRipples is null || ChkStudioCursor is null) return;
        _recSettings.ShowClickRipples = ChkRipples.IsChecked == true;
        _recSettings.ShowCursorInStudio = ChkStudioCursor.IsChecked == true;
    }

    private void BtnOpenVideosFolder_Click(object sender, RoutedEventArgs e)
    {
        Directory.CreateDirectory(_recSettings.OutputFolder);
        Process.Start("explorer.exe", _recSettings.OutputFolder);
    }

    private async void BtnChangeVideosFolder_Click(object sender, RoutedEventArgs e)
    {
        var picker = new Windows.Storage.Pickers.FolderPicker();
        picker.FileTypeFilter.Add("*");
        InitializeWithWindow.Initialize(picker, WindowNative.GetWindowHandle(this));
        var folder = await picker.PickSingleFolderAsync();
        if (folder is null) return;
        _recSettings.OutputFolder = folder.Path;
        TxtOutputFolder.Text = folder.Path;
        SaveSettingsNow();
        ShowToast("Recordings will be saved to " + folder.Path);
    }

    private ContentDialog NewDialog(string title, object content, string? primary, string close = "Cancel")
    {
        var dlg = new ContentDialog
        {
            Title = title,
            Content = content,
            CloseButtonText = close,
            DefaultButton = primary is null ? ContentDialogButton.Close : ContentDialogButton.Primary,
            XamlRoot = RootGrid.XamlRoot,
            RequestedTheme = RootGrid.ActualTheme,
        };
        if (primary is not null) dlg.PrimaryButtonText = primary;
        return dlg;
    }

    private bool _dialogOpen;

    private async Task<ContentDialogResult> ShowDialogAsync(ContentDialog dlg)
    {
        if (_dialogOpen) return ContentDialogResult.None;
        _dialogOpen = true;
        try { return await dlg.ShowAsync(); }
        finally { _dialogOpen = false; }
    }
}
