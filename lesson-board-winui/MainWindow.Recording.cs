using LessonBoardWinUI.Models;
using LessonBoardWinUI.Services;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using DispatcherQueueTimer = Microsoft.UI.Dispatching.DispatcherQueueTimer;

namespace LessonBoardWinUI;

public sealed partial class MainWindow
{
    private List<CameraInfo> _cameras = [];

    // ==================== RECORDING ====================

    private async void BtnStartRec_Click(object sender, RoutedEventArgs e) => await StartRecordingFlowAsync();
    private async void BtnStopRec_Click(object sender, RoutedEventArgs e) => await StopRecordingFlowAsync();
    private async void BtnPauseResume_Click(object sender, RoutedEventArgs e) => await TogglePauseAsync();

    private async Task ToggleRecordingAsync()
    {
        if (_isCountdownActive) { CancelCountdown(); return; }
        if (_recorder.IsRecording) await StopRecordingFlowAsync();
        else await StartRecordingFlowAsync();
    }

    private void CancelCountdown()
    {
        _countdownCts?.Cancel();
    }

    private async Task StartRecordingFlowAsync()
    {
        if (_recorder.IsRecording || _isCountdownActive || _recordingBusy) return;
        if (NativeRecorderService.FindFfmpegPath() is null)
        {
            ShowToast("The video encoder (FFmpeg) is missing. Reinstall LessonBoard Studio.");
            return;
        }

        CloseInlineEditor(commit: true);
        if (!SourceIsReady() && !await ChooseSourceAsync(startAfter: true)) return;
        if (_recorder.IsRecording || _isCountdownActive || _recordingBusy) return;
        if (!await MicrophoneReadyAsync()) return;
        if (_recSettings.Countdown)
        {
            _isCountdownActive = true;
            _countdownCts = new CancellationTokenSource();
            CountdownOverlay.Visibility = Visibility.Visible;
            try
            {
                for (int n = 3; n >= 1; n--)
                {
                    TxtCountdownNum.Text = n.ToString();
                    await Task.Delay(800, _countdownCts.Token);
                }
            }
            catch (OperationCanceledException)
            {
                ShowToast("Recording cancelled");
                return;
            }
            finally
            {
                CountdownOverlay.Visibility = Visibility.Collapsed;
                _isCountdownActive = false;
            }
        }

        _recordingBusy = true;
        BtnStartRec.IsEnabled = false;
        ScreenCaptureSource? source = null;
        try
        {
            // Sharp page bitmaps (not thumbnails) for the video.
            if (ActivePage.IsPdf)
            {
                await _pdfs.RenderPageAsync(StageCanvas, ActivePage.PdfId, ActivePage.PdfPageNumber!.Value);
                if (ActivePage.PdfPageNumber2 is int n2) await _pdfs.RenderPageAsync(StageCanvas, ActivePage.PdfId, n2);
            }
            _recorder.PublishFrame(BuildRenderContext(isExportFrame: true, snapshot: true));
            source = await OpenSourceAsync();
            await _recorder.StartAsync(_lessonTitle, _recSettings, StageCanvas.Device, () => _clock.ElapsedMilliseconds, source);
            if (source is not null) HoldGlobalKeys();

            _recHudTimer.Start();
            ScriptOnRecordingStarted();
            if (!IsTypingFocus()) StageCanvas.Focus(FocusState.Programmatic); // or hiding the button sends focus to the title box
            BtnStartRec.Visibility = Visibility.Collapsed;
            BtnRecSource.Visibility = Visibility.Collapsed; // makes room for the timer
            PanelRecLive.Visibility = Visibility.Visible;
            TxtOnAir.Text = "REC";
            if (_recSettings.RecordsBoard)
            {
                // The red frame means "this is in the video", so it only shows when the board is.
                BadgeOnAir.Visibility = Visibility.Visible;
                StageFrameBorder.BorderBrush = TB("StudioDangerBrush");
                StageFrameBorder.BorderThickness = new Thickness(2);
            }
            IconPauseResume.Kind = "Pause";
            DotRecLive.Fill = TB("StudioDangerBrush");
            StageCanvas.Invalidate();

            var (_, _, label) = StudioConstants.GetResolutionSpec(_recSettings.Resolution);
            string mic = _recSettings.MicEnabled && !string.IsNullOrEmpty(_recSettings.MicDeviceName) ? $"microphone “{_recSettings.MicDeviceName}”" : "no microphone";
            ShowToast($"Recording {SourceDescription()}, {label}, {_recSettings.Fps} fps, {mic} · {NativeRecorderService.EncoderLabel(_recorder.EncoderName)}");
        }
        catch (Exception ex)
        {
            source?.Dispose();
            ReleaseSource();
            ShowToast($"Recording couldn't start: {ex.Message}");
        }
        finally
        {
            BtnStartRec.IsEnabled = true;
            _recordingBusy = false;
        }
    }

    private bool _recordingBusy;

    /// <summary>
    /// Check the chosen microphone is still plugged in before recording starts, so a lesson is never
    /// recorded only to find at the end that no video was written. Listing them takes a fraction of a second.
    /// </summary>
    private async Task<bool> MicrophoneReadyAsync()
    {
        if (!_recSettings.MicEnabled) return true;
        _microphones = await NativeRecorderService.DiscoverMicrophonesAsync();
        if (_microphones.Contains(_recSettings.MicDeviceName)) return true;
        if (_microphones.Count == 0)
        {
            ShowToast("No microphone was found. Plug one in, or turn the microphone off to record without sound.");
            return false;
        }
        // The one chosen before is gone (unplugged, renamed, or saved garbled by an older version): use the first.
        _recSettings.MicDeviceName = _microphones[0];
        SyncMicButton();
        SaveSettingsNow();
        return true;
    }

    private void RecHudTimer_Tick(DispatcherQueueTimer sender, object args)
    {
        if (!_recorder.IsRecording) return;
        TxtRecTimer.Text = NativeRecorderService.FormatDuration(_recorder.Elapsed);
        TxtRecSize.Text = NativeRecorderService.FormatBytes(_recorder.EstimatedBytes);
        // Keep pointer/animations flowing into the video even when nothing else redraws.
        if (_recSettings.RecordsBoard && (_recSettings.ShowCursorInStudio || _webcam.IsRunning)) StageCanvas.Invalidate();
    }

    private async Task TogglePauseAsync()
    {
        if (!_recorder.IsRecording || _recordingBusy) return;
        _recordingBusy = true;
        try
        {
            if (_recorder.IsPaused)
            {
                await _recorder.ResumeAsync();
                IconPauseResume.Kind = "Pause";
                DotRecLive.Fill = TB("StudioDangerBrush");
                TxtOnAir.Text = "REC";
                ShowToast("Recording resumed");
            }
            else
            {
                await _recorder.PauseAsync();
                IconPauseResume.Kind = "Play";
                DotRecLive.Fill = TB("StudioWarnText");
                TxtOnAir.Text = "PAUSED";
                ShowToast($"Paused — {_shortcuts.Primary(ShortcutAction.RecPause)} to continue");
            }
        }
        finally
        {
            _recordingBusy = false;
        }
    }

    private async Task StopRecordingFlowAsync()
    {
        if (!_recorder.IsRecording) return;
        _recHudTimer.Stop();
        ScriptOnRecordingStopped();
        bool wasElsewhere = !_recSettings.RecordsBoard;
        if (!IsTypingFocus()) StageCanvas.Focus(FocusState.Programmatic);
        BtnRecSource.Visibility = Visibility.Visible;
        BtnStartRec.Visibility = Visibility.Visible;
        BtnStartRec.IsEnabled = false;
        PanelRecLive.Visibility = Visibility.Collapsed;
        BadgeOnAir.Visibility = Visibility.Collapsed;
        StageFrameBorder.BorderBrush = TB("StudioStageFrame");
        StageFrameBorder.BorderThickness = new Thickness(1);

        ShowToast("Finishing the video…");
        RecordedClip? clip = null;
        try
        {
            clip = await _recorder.StopAsync();
        }
        catch (Exception ex)
        {
            ShowToast($"Saving the video failed: {ex.Message}");
        }
        finally
        {
            ReleaseSource(); // only now: the script must stay hidden until the last frame is written
            BtnStartRec.IsEnabled = true;
        }

        if (wasElsewhere) Activate(); // stopped from another app: come back and show the video
        if (clip is not null)
        {
            _clips.Insert(0, clip);
            _showPresenterDrawer = true;
            _focusMode = false;
            ApplyPanelLayout();
            _activeDrawerTab = "videos";
            SyncDrawerTabStyles();
            RebuildClipsPanel();
            string extra = _recorder.DroppedFrames > 0 ? $" ({_recorder.DroppedFrames} frames skipped — try a lower resolution)" : "";
            ShowToast($"Saved {clip.FileName}{extra}");
        }
        else
        {
            ShowToast(string.IsNullOrWhiteSpace(_recorder.LastError) ? "No video was written" : $"No video was written: {_recorder.LastError}");
        }
    }

    private void BtnMicToggle_Click(object sender, RoutedEventArgs e) => ToggleMic();

    private void ToggleMic()
    {
        if (_recorder.IsRecording)
        {
            ShowToast("The microphone can be changed after this recording");
            return;
        }
        if (string.IsNullOrEmpty(_recSettings.MicDeviceName))
        {
            ShowToast("No microphone found — check Recording settings");
            return;
        }
        _recSettings.MicEnabled = !_recSettings.MicEnabled;
        SyncMicButton();
        SaveSettingsNow();
        ShowToast(_recSettings.MicEnabled ? "Microphone on" : "Microphone muted for the next recording");
    }

    // ==================== RECORDING SETTINGS DIALOG ====================

    private async void BtnRecSettings_Click(object sender, RoutedEventArgs e) => await ShowRecordingSettingsAsync();

    private async Task ShowRecordingSettingsAsync()
    {
        if (_recorder.IsRecording) { ShowToast("Stop recording to change settings"); return; }
        _microphones = await NativeRecorderService.DiscoverMicrophonesAsync();
        var ffmpeg = NativeRecorderService.FindFfmpegPath();
        string? hw = await NativeRecorderService.ProbeHardwareEncoderAsync();

        var modeCombo = new ComboBox { Header = "What to record", HorizontalAlignment = HorizontalAlignment.Stretch };
        foreach (var m in ModeOrder)
        {
            var (_, name, detail) = DescribeMode(m);
            modeCombo.Items.Add($"{name} — {char.ToLowerInvariant(detail[0])}{detail[1..]}");
        }
        modeCombo.SelectedIndex = Math.Max(0, Array.IndexOf(ModeOrder, _recSettings.Mode));
        var chkAsk = new CheckBox { Content = "Ask what to record every time I press Record", IsChecked = _recSettings.AskSource };

        var resCombo = new ComboBox { Header = "Video size", HorizontalAlignment = HorizontalAlignment.Stretch };
        resCombo.Items.Add("720p — small files");
        resCombo.Items.Add("1080p — YouTube standard");
        resCombo.Items.Add("1440p");
        resCombo.Items.Add("4K — needs a fast computer");
        resCombo.SelectedIndex = (int)_recSettings.Resolution;

        var fpsCombo = new ComboBox { Header = "Frame rate", HorizontalAlignment = HorizontalAlignment.Stretch };
        fpsCombo.Items.Add("30 fps (recommended for lessons)");
        fpsCombo.Items.Add("60 fps (smoother pointer, bigger files)");
        fpsCombo.SelectedIndex = _recSettings.Fps == 60 ? 1 : 0;

        var qualCombo = new ComboBox { Header = "Quality", HorizontalAlignment = HorizontalAlignment.Stretch };
        qualCombo.Items.Add("Light — smallest files");
        qualCombo.Items.Add("Balanced");
        qualCombo.Items.Add("High — best for YouTube");
        qualCombo.SelectedIndex = (int)_recSettings.Quality;

        var encCombo = new ComboBox { Header = "Encoder", HorizontalAlignment = HorizontalAlignment.Stretch };
        encCombo.Items.Add(hw is null ? "Automatic (no graphics-card encoder found — uses CPU)" : $"Automatic — {NativeRecorderService.EncoderLabel(hw)} (keeps the computer responsive)");
        encCombo.Items.Add("CPU only (x264)");
        encCombo.SelectedIndex = (int)_recSettings.Encoder;

        var micCombo = new ComboBox { Header = "Microphone", HorizontalAlignment = HorizontalAlignment.Stretch };
        micCombo.Items.Add("None — silent video");
        int micSel = 0;
        for (int i = 0; i < _microphones.Count; i++)
        {
            micCombo.Items.Add(_microphones[i]);
            if (_recSettings.MicEnabled && _microphones[i] == _recSettings.MicDeviceName) micSel = i + 1;
        }
        micCombo.SelectedIndex = micSel;

        var chkCountdown = new CheckBox { Content = "Count down 3-2-1 before recording", IsChecked = _recSettings.Countdown };

        var status = new InfoBar
        {
            IsOpen = true,
            IsClosable = false,
            Severity = ffmpeg is null ? InfoBarSeverity.Error : InfoBarSeverity.Success,
            Title = ffmpeg is null ? "Video encoder missing" : "Ready to record",
            Message = ffmpeg is null ? "FFmpeg was not found. Reinstall LessonBoard Studio." : $"Videos are saved to {_recSettings.OutputFolder}",
        };

        var content = new StackPanel { Spacing = 12, Width = 460 };
        foreach (var c in new UIElement[] { status, modeCombo, chkAsk, resCombo, fpsCombo, qualCombo, encCombo, micCombo, chkCountdown }) content.Children.Add(c);

        var dialog = NewDialog("Recording settings", new ScrollViewer { Content = content, MaxHeight = 560 }, "Save");
        if (await ShowDialogAsync(dialog) != ContentDialogResult.Primary) return;

        _recSettings.Mode = ModeOrder[Math.Max(0, modeCombo.SelectedIndex)];
        _recSettings.AskSource = chkAsk.IsChecked == true;
        _recSettings.Resolution = (ResolutionPreset)Math.Clamp(resCombo.SelectedIndex, 0, 3);
        _recSettings.Fps = fpsCombo.SelectedIndex == 1 ? 60 : 30;
        _recSettings.Quality = (QualityPreset)Math.Clamp(qualCombo.SelectedIndex, 0, 2);
        _recSettings.Encoder = (EncoderChoice)Math.Clamp(encCombo.SelectedIndex, 0, 1);
        _recSettings.Countdown = chkCountdown.IsChecked == true;
        if (micCombo.SelectedIndex <= 0) _recSettings.MicEnabled = false;
        else
        {
            _recSettings.MicEnabled = true;
            _recSettings.MicDeviceName = _microphones[micCombo.SelectedIndex - 1];
        }
        SyncRecordingBadge();
        SyncMicButton();
        SaveSettingsNow();
        ShowToast("Recording settings saved");
    }

    // ==================== WEBCAM ====================

    private async Task RefreshCameraListAsync()
    {
        _cameras = await WebcamService.ListCamerasAsync();
        bool prev = _suppressUiEvents;
        _suppressUiEvents = true;
        CmbCamera.Items.Clear();
        foreach (var c in _cameras) CmbCamera.Items.Add(c.Name);
        int sel = _cameras.FindIndex(c => c.Id == _settings.Webcam.DeviceId);
        CmbCamera.SelectedIndex = _cameras.Count == 0 ? -1 : Math.Max(0, sel);
        CmbCamera.IsEnabled = _cameras.Count > 0;
        _suppressUiEvents = prev;
        ToolTipService.SetToolTip(BtnWebcam, _shortcuts.WithKey(ShortcutAction.ToggleWebcam,
            _cameras.Count == 0 ? "No camera found" : "Show your camera in a corner of the board (also recorded)"));
    }

    private async void BtnWebcam_Click(object sender, RoutedEventArgs e) => await SetWebcamAsync(BtnWebcam.IsChecked == true);

    private async void SwWebcam_Toggled(object sender, RoutedEventArgs e)
    {
        if (_suppressUiEvents) return;
        await SetWebcamAsync(SwWebcam.IsOn);
    }

    private async Task ToggleWebcamAsync() => await SetWebcamAsync(!_webcam.IsRunning);

    private bool _webcamBusy;

    private async Task SetWebcamAsync(bool on)
    {
        if (_webcamBusy) return;
        _webcamBusy = true;
        try
        {
            if (on)
            {
                if (_cameras.Count == 0) await RefreshCameraListAsync();
                if (_cameras.Count == 0) throw new InvalidOperationException("No camera was found.");
                string? id = CmbCamera.SelectedIndex >= 0 ? _cameras[CmbCamera.SelectedIndex].Id : null;
                _settings.Webcam.Enabled = true;
                StageCanvas.Invalidate();
                await _webcam.StartAsync(id);
                _settings.Webcam.DeviceId = _webcam.ActiveDeviceId ?? "";
                ShowToast("Camera on — change corner, shape and size in Studio");
            }
            else
            {
                _settings.Webcam.Enabled = false;
                await _webcam.StopAsync();
            }
        }
        catch (Exception ex)
        {
            _settings.Webcam.Enabled = false;
            await _webcam.StopAsync();
            ShowToast(ex.Message);
        }
        finally
        {
            bool prev = _suppressUiEvents;
            _suppressUiEvents = true;
            BtnWebcam.IsChecked = _webcam.IsRunning;
            SwWebcam.IsOn = _webcam.IsRunning;
            _suppressUiEvents = prev;
            _webcamBusy = false;
            StageCanvas.Invalidate();
        }
    }

    private async void CmbCamera_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (_suppressUiEvents || CmbCamera.SelectedIndex < 0) return;
        _settings.Webcam.DeviceId = _cameras[CmbCamera.SelectedIndex].Id;
        if (_webcam.IsRunning) await SetWebcamAsync(true);
    }

    private void WebcamOpt_Changed(object sender, SelectionChangedEventArgs e) => ReadWebcamOptions();
    private void WebcamOpt_Changed2(object sender, RoutedEventArgs e) => ReadWebcamOptions();
    private void WebcamSize_Changed(object sender, Microsoft.UI.Xaml.Controls.Primitives.RangeBaseValueChangedEventArgs e) => ReadWebcamOptions();

    private void ReadWebcamOptions()
    {
        if (_suppressUiEvents || CmbCamCorner is null || CmbCamShape is null || SliderCamSize is null || ChkCamMirror is null) return;
        var w = _settings.Webcam;
        w.Corner = (WebcamCorner)Math.Max(0, CmbCamCorner.SelectedIndex);
        w.Shape = (WebcamShape)Math.Max(0, CmbCamShape.SelectedIndex);
        w.Size = (float)(SliderCamSize.Value / 100.0);
        w.Mirror = ChkCamMirror.IsChecked == true;
        StageCanvas.Invalidate();
    }
}
