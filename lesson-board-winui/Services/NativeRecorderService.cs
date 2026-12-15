using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.WindowsRuntime;
using System.Text;
using System.Text.RegularExpressions;
using LessonBoardWinUI.Models;
using Microsoft.Graphics.Canvas;

namespace LessonBoardWinUI.Services;

/// <summary>
/// Records the 16:9 studio stage, or a live window / screen, to MP4 with FFmpeg.
///
/// Frames are rendered, read back from the GPU and piped to FFmpeg on a
/// dedicated background thread at a constant frame rate. The UI thread only
/// publishes a cheap scene snapshot, so drawing, page turns and dialogs never
/// stall while recording, and video length always matches wall-clock time
/// (frames are repeated, never dropped silently), keeping the voice in sync.
/// </summary>
public sealed partial class NativeRecorderService : IDisposable
{
    private Process? _ffmpeg;
    private Stream? _stdin;
    private readonly object _pipeGate = new();
    private readonly List<string> _segments = [];
    private string _finalOutputPath = string.Empty;
    private RecordingSettings _settings = new();
    private string _encoderName = "libx264";
    private DateTime _segmentStartedUtc;
    private TimeSpan _accumulated = TimeSpan.Zero;
    private volatile bool _isRecording;
    private volatile bool _isPaused;
    private int _w, _h;
    private string _lastStderr = string.Empty;

    // Studio frame worker
    private Thread? _worker;
    private volatile bool _workerRun;
    private volatile RenderContext? _latest;
    private CanvasDevice? _device;
    private ScreenCaptureSource? _source;
    private CursorFollower? _boardFollower;
    private readonly WebcamFeed _cameraFeed;
    private Func<long>? _clockMs;
    private readonly AutoResetEvent _wake = new(false);
    private long _segmentFrames;
    private long _segmentTicksStart;

    public NativeRecorderService(WebcamFeed cameraFeed) => _cameraFeed = cameraFeed;

    public bool IsRecording => _isRecording;
    public bool IsPaused => _isPaused;
    /// <summary>What went wrong, in words a teacher can act on (FFmpeg's own text when there is no better one).</summary>
    public string LastError => ExplainFfmpegError(_lastStderr, _settings.MicDeviceName);

    public static string ExplainFfmpegError(string stderr, string? mic)
    {
        if (string.IsNullOrWhiteSpace(stderr)) return string.Empty;
        bool micProblem = stderr.Contains("audio only device", StringComparison.OrdinalIgnoreCase)
            || (stderr.Contains("audio=", StringComparison.OrdinalIgnoreCase) && stderr.Contains("Error opening input", StringComparison.OrdinalIgnoreCase));
        return micProblem
            ? $"the microphone “{mic}” couldn't be opened. Close other apps that use it, pick another one in Recording settings, or turn the microphone off."
            : stderr;
    }
    public string EncoderName => _encoderName;
    public long DroppedFrames { get; private set; }
    public long DuplicatedFrames { get; private set; }
    public long FramesWritten { get; private set; }

    /// <summary>Raised on a background thread when FFmpeg dies mid-recording.</summary>
    public event Action<string>? Faulted;

    public TimeSpan Elapsed =>
        !_isRecording ? TimeSpan.Zero
        : _isPaused ? _accumulated
        : _accumulated + (DateTime.UtcNow - _segmentStartedUtc);

    public long EstimatedBytes
    {
        get
        {
            long total = 0;
            foreach (var seg in _segments)
            {
                try { if (File.Exists(seg)) total += new FileInfo(seg).Length; } catch { }
            }
            return total;
        }
    }

    // ==================== FFMPEG DISCOVERY ====================

    private static string? _cachedFfmpeg;

    public static string? FindFfmpegPath()
    {
        if (_cachedFfmpeg is not null && File.Exists(_cachedFfmpeg)) return _cachedFfmpeg;

        // 1. Bundled next to the app (installer ships it here)
        foreach (var rel in new[] { Path.Combine("ffmpeg", "ffmpeg.exe"), "ffmpeg.exe" })
        {
            var p = Path.Combine(AppContext.BaseDirectory, rel);
            if (File.Exists(p)) return _cachedFfmpeg = p;
        }

        // 2. PATH
        var pathEnv = Environment.GetEnvironmentVariable("PATH") ?? string.Empty;
        foreach (var dir in pathEnv.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
        {
            try
            {
                var candidate = Path.Combine(dir.Trim().Trim('"'), "ffmpeg.exe");
                if (File.Exists(candidate)) return _cachedFfmpeg = candidate;
            }
            catch { }
        }

        // 3. WinGet packages
        var wingetDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Microsoft", "WinGet", "Packages");
        if (Directory.Exists(wingetDir))
        {
            try
            {
                var found = Directory.GetFiles(wingetDir, "ffmpeg.exe", SearchOption.AllDirectories)
                    .OrderByDescending(f => new FileInfo(f).Length) // prefer static builds over stubs
                    .FirstOrDefault();
                if (!string.IsNullOrEmpty(found)) return _cachedFfmpeg = found;
            }
            catch { }
        }
        return null;
    }

    public static async Task<List<string>> DiscoverMicrophonesAsync()
    {
        var devices = new List<string>();
        var ffmpeg = FindFfmpegPath();
        if (ffmpeg is null) return devices;
        try
        {
            var (_, err) = await RunFfmpegAsync(ffmpeg, ["-hide_banner", "-list_devices", "true", "-f", "dshow", "-i", "dummy"], 8000);
            var rx = AudioDeviceRegex();
            foreach (Match m in rx.Matches(err))
            {
                string name = m.Groups[1].Value.Trim();
                if (!string.IsNullOrEmpty(name) && !devices.Contains(name)) devices.Add(name);
            }
        }
        catch { }
        return devices;
    }

    /// <summary>
    /// FFmpeg always writes UTF-8. Left to itself .NET reads it in the PC's local code page, which turns a
    /// Russian or Uzbek device name such as "Микрофон" into "РњРёРєСЂРѕС„РѕРЅ", and FFmpeg can't find it later.
    /// </summary>
    private static readonly Encoding FfmpegText = new UTF8Encoding(false);

    [GeneratedRegex("\"([^\"]+)\"\\s*\\(audio\\)", RegexOptions.IgnoreCase)]
    private static partial Regex AudioDeviceRegex();

    private static string? _hwEncoder;
    private static bool _hwProbed;

    /// <summary>Find a working GPU H.264 encoder (NVIDIA, Intel, AMD). Cached for the session.</summary>
    public static async Task<string?> ProbeHardwareEncoderAsync()
    {
        if (_hwProbed) return _hwEncoder;
        var ffmpeg = FindFfmpegPath();
        if (ffmpeg is null) return null;
        foreach (var enc in new[] { "h264_nvenc", "h264_qsv", "h264_amf" })
        {
            try
            {
                var (code, _) = await RunFfmpegAsync(ffmpeg,
                    ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=black:s=640x360:d=0.2",
                     "-frames:v", "3", "-pix_fmt", enc == "h264_nvenc" ? "yuv420p" : "nv12", "-c:v", enc, "-f", "null", "-"], 10000);
                if (code == 0)
                {
                    _hwEncoder = enc;
                    break;
                }
            }
            catch { }
        }
        _hwProbed = true;
        return _hwEncoder;
    }

    private static async Task<(int Code, string Err)> RunFfmpegAsync(string ffmpeg, string[] args, int timeoutMs)
    {
        var psi = new ProcessStartInfo
        {
            FileName = ffmpeg,
            UseShellExecute = false,
            RedirectStandardError = true,
            RedirectStandardOutput = true,
            StandardErrorEncoding = FfmpegText,
            StandardOutputEncoding = FfmpegText,
            CreateNoWindow = true,
        };
        foreach (var a in args) psi.ArgumentList.Add(a);
        using var proc = Process.Start(psi) ?? throw new InvalidOperationException("ffmpeg did not start");
        var errTask = proc.StandardError.ReadToEndAsync();
        _ = proc.StandardOutput.ReadToEndAsync();
        using var cts = new CancellationTokenSource(timeoutMs);
        try { await proc.WaitForExitAsync(cts.Token); }
        catch (OperationCanceledException) { try { proc.Kill(true); } catch { } return (-1, ""); }
        return (proc.ExitCode, await errTask);
    }

    // ==================== RECORDING LIFECYCLE ====================

    /// <param name="device">The Win2D device that owns the stage's bitmaps (PDF pages, images, webcam).</param>
    /// <param name="clockMs">Shared animation clock (laser trails / ripples fade by it).</param>
    /// <param name="source">Window or screen to record; null records the studio board. The recorder disposes it.</param>
    public async Task StartAsync(string lessonTitle, RecordingSettings settings, CanvasDevice? device, Func<long> clockMs, ScreenCaptureSource? source = null)
    {
        if (_isRecording) return;
        if (device is null) throw new InvalidOperationException("Graphics device not ready.");
        var ffmpeg = FindFfmpegPath()
            ?? throw new InvalidOperationException("FFmpeg was not found. Reinstall LessonBoard Studio or run: winget install Gyan.FFmpeg.Essentials");

        Directory.CreateDirectory(settings.OutputFolder);
        _settings = settings;
        _segments.Clear();
        _accumulated = TimeSpan.Zero;
        _lastStderr = string.Empty;
        DroppedFrames = DuplicatedFrames = FramesWritten = 0;
        _device = source?.Device ?? device;
        _clockMs = clockMs;

        _encoderName = "libx264";
        if (settings.Encoder == EncoderChoice.Auto)
        {
            _encoderName = await ProbeHardwareEncoderAsync() ?? "libx264";
        }

        (_w, _h, _) = StudioConstants.GetResolutionSpec(settings.Resolution);

        string safeTitle = SafeNameRegex().Replace(string.IsNullOrWhiteSpace(lessonTitle) ? "Lesson" : lessonTitle.Trim(), "_").Trim('_');
        if (safeTitle.Length == 0) safeTitle = "Lesson";
        if (safeTitle.Length > 48) safeTitle = safeTitle[..48];
        _finalOutputPath = Path.Combine(settings.OutputFolder, $"{safeTitle}_{DateTime.Now:yyyy-MM-dd_HH-mm-ss}.mp4");

        await Task.Run(() => StartSegment(ffmpeg));
        _source = source;
        _boardFollower = source is null && settings.Mode == CaptureMode.FollowCursor
            ? new CursorFollower(StudioConstants.StageWidth, StudioConstants.StageHeight, settings.FollowZoom) : null;
        if (source is not null) source.Closed += OnSourceClosed;
        _isRecording = true;
        _isPaused = false;
        _workerRun = true;
        _worker = new Thread(WorkerLoop) { IsBackground = true, Name = "LessonBoard frame encoder", Priority = ThreadPriority.AboveNormal };
        _worker.Start();
    }

    private void OnSourceClosed()
    {
        if (_isRecording) Faulted?.Invoke("the window or screen being recorded was closed. The video up to here is saved.");
    }

    [GeneratedRegex(@"[^\p{L}\p{N}_\-]+")]
    private static partial Regex SafeNameRegex();

    /// <summary>Called by the UI whenever the stage changes. Cheap: just swaps a reference.</summary>
    public void PublishFrame(RenderContext snapshot)
    {
        _latest = snapshot;
    }

    private void StartSegment(string ffmpegPath)
    {
        int segIdx = _segments.Count + 1;
        string output = segIdx == 1
            ? _finalOutputPath
            : Path.Combine(Path.GetDirectoryName(_finalOutputPath)!, $"{Path.GetFileNameWithoutExtension(_finalOutputPath)}_part{segIdx}.mp4");
        _segments.Add(output);

        var args = new List<string> { "-y", "-hide_banner", "-loglevel", "error", "-nostats" };
        args.AddRange(["-thread_queue_size", "64", "-f", "rawvideo", "-pix_fmt", "bgra",
            "-s", $"{_w}x{_h}", "-framerate", _settings.Fps.ToString(), "-i", "pipe:0"]);

        bool useMic = _settings.MicEnabled && !string.IsNullOrWhiteSpace(_settings.MicDeviceName);
        if (useMic)
        {
            // Small DirectShow buffer: the default (500 ms) makes the voice lag behind the picture.
            args.AddRange(["-thread_queue_size", "1024", "-f", "dshow", "-audio_buffer_size", "50",
                "-i", $"audio={_settings.MicDeviceName}"]);
        }

        args.AddRange(["-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2"]);
        args.AddRange(EncoderArgs(_encoderName, _settings.Quality, _settings.Fps));
        args.AddRange(["-movflags", "+faststart"]);
        args.AddRange(useMic ? ["-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2", "-shortest"] : ["-an"]);
        args.Add(output);

        var psi = new ProcessStartInfo
        {
            FileName = ffmpegPath,
            UseShellExecute = false,
            RedirectStandardInput = true,
            RedirectStandardError = true,
            StandardErrorEncoding = FfmpegText,
            CreateNoWindow = true,
        };
        foreach (var a in args) psi.ArgumentList.Add(a);

        var proc = Process.Start(psi) ?? throw new InvalidOperationException("Failed to start FFmpeg.");
        try { proc.PriorityClass = ProcessPriorityClass.AboveNormal; } catch { }

        _ = Task.Run(async () =>
        {
            try
            {
                string err = await proc.StandardError.ReadToEndAsync();
                if (!string.IsNullOrWhiteSpace(err)) _lastStderr = err.Trim();
            }
            catch { }
        });

        lock (_pipeGate)
        {
            _ffmpeg = proc;
            _stdin = proc.StandardInput.BaseStream;
            _segmentStartedUtc = DateTime.UtcNow;
            _segmentTicksStart = Stopwatch.GetTimestamp();
            _segmentFrames = 0;
        }
    }

    private static IEnumerable<string> EncoderArgs(string encoder, QualityPreset q, int fps)
    {
        string gop = (fps * 2).ToString();
        return encoder switch
        {
            "h264_nvenc" => ["-c:v", "h264_nvenc", "-preset", "p4", "-rc", "vbr", "-cq", q switch { QualityPreset.Lite => "27", QualityPreset.Balanced => "23", _ => "19" },
                "-b:v", "0", "-g", gop, "-pix_fmt", "yuv420p"],
            "h264_qsv" => ["-c:v", "h264_qsv", "-preset", "faster", "-global_quality", q switch { QualityPreset.Lite => "28", QualityPreset.Balanced => "24", _ => "20" },
                "-g", gop, "-pix_fmt", "nv12"],
            "h264_amf" => ["-c:v", "h264_amf", "-quality", "balanced", "-rc", "cqp",
                "-qp_i", q switch { QualityPreset.Lite => "28", QualityPreset.Balanced => "24", _ => "20" },
                "-qp_p", q switch { QualityPreset.Lite => "30", QualityPreset.Balanced => "26", _ => "22" },
                "-g", gop, "-pix_fmt", "nv12"],
            _ => ["-c:v", "libx264", "-preset", q == QualityPreset.Lite ? "ultrafast" : "veryfast", "-tune", "stillimage",
                "-crf", q switch { QualityPreset.Lite => "24", QualityPreset.Balanced => "20", _ => "17" },
                "-g", gop, "-pix_fmt", "yuv420p"],
        };
    }

    // ==================== FRAME WORKER (background thread) ====================

    [LibraryImport("winmm.dll")]
    private static partial uint timeBeginPeriod(uint ms);

    [LibraryImport("winmm.dll")]
    private static partial uint timeEndPeriod(uint ms);

    private void WorkerLoop()
    {
        timeBeginPeriod(1);
        CanvasRenderTarget? rt = null;
        using var webcam = new WebcamPicture();
        try
        {
            rt = new CanvasRenderTarget(_device!, _w, _h, 96f);
            var frame = new byte[_w * _h * 4];
            var frameBuffer = frame.AsBuffer();
            bool haveFrame = false;
            long lastFollowMs = -1;
            RenderContext? lastRendered = null;
            long ticksPerFrame = Stopwatch.Frequency / Math.Max(1, _settings.Fps);
            long maxBacklog = _settings.Fps * 2L;

            while (_workerRun)
            {
                if (_isPaused)
                {
                    _wake.WaitOne(50);
                    continue;
                }

                Stream? pipe;
                long frameIdx, segStart;
                lock (_pipeGate)
                {
                    pipe = _stdin;
                    frameIdx = _segmentFrames;
                    segStart = _segmentTicksStart;
                }
                if (pipe is null)
                {
                    _wake.WaitOne(10);
                    continue;
                }

                // Wait for this frame's slot on the wall clock.
                long due = segStart + frameIdx * ticksPerFrame;
                long now = Stopwatch.GetTimestamp();
                if (now < due)
                {
                    int ms = (int)((due - now) * 1000 / Stopwatch.Frequency);
                    if (ms > 1) _wake.WaitOne(ms - 1);
                    while (Stopwatch.GetTimestamp() < due) Thread.SpinWait(50);
                    if (!_workerRun || _isPaused) continue;
                }

                // Render only when the scene changed or something is animating.
                var ctx = _latest;
                long nowMs = _clockMs?.Invoke() ?? 0;
                bool animating = ctx is not null && (ctx.WebcamOptions is { Enabled: true }
                    || (_source is null && (ctx.LaserTrail.Count > 0 || ctx.ClickRipples.Count > 0)));
                bool sourceMoved = _source is not null && _source.Advance(nowMs);
                if (_boardFollower is not null && ctx is not null)
                {
                    // Off the board the pointer has no position; hold the shot until it comes back.
                    if (ctx.PointerStagePos is StagePoint p)
                        sourceMoved = _boardFollower.Step(p.X, p.Y, lastFollowMs < 0 ? 0 : (nowMs - lastFollowMs) / 1000.0);
                    lastFollowMs = nowMs;
                }
                if (ctx is not null && (!haveFrame || !ReferenceEquals(ctx, lastRendered) || animating || sourceMoved))
                {
                    try
                    {
                        bool drawn = true;
                        var published = ctx;
                        if (ctx.WebcamOptions is { Enabled: true }) ctx = ctx with { Webcam = webcam.Update(_device!, _cameraFeed) };
                        if (_source is null)
                        {
                            using var ds = rt.CreateDrawingSession();
                            Win2DStudioRenderer.Render(ds, rt, _w, _h, ctx with { NowMs = nowMs, IsExportFrame = true, SelectedId = null, View = _boardFollower?.View });
                        }
                        else
                        {
                            drawn = _source.Draw(rt, _w, _h, nowMs, ds => Win2DStudioRenderer.RenderPresenterOverlays(ds, rt, _w, _h, ctx));
                        }
                        if (drawn)
                        {
                            rt.GetPixelBytes(frameBuffer);
                            haveFrame = true;
                            lastRendered = published;
                        }
                    }
                    catch (Exception ex) when (ex is not OutOfMemoryException)
                    {
                        // A resource was swapped mid-frame (e.g. page evicted). Reuse the previous frame.
                        Debug.WriteLine($"Frame render skipped: {ex.Message}");
                    }
                }
                if (!haveFrame)
                {
                    _wake.WaitOne(5);
                    continue;
                }

                // How many frames does the clock say we owe? Repeat the frame to catch up so
                // video duration == real time (keeps voice in sync). Give up on huge backlogs.
                long owed = (Stopwatch.GetTimestamp() - segStart) / ticksPerFrame - frameIdx + 1;
                if (owed > maxBacklog)
                {
                    long skip = owed - 1;
                    DroppedFrames += skip;
                    lock (_pipeGate) { if (ReferenceEquals(pipe, _stdin)) _segmentFrames += skip; }
                    owed = 1;
                }
                owed = Math.Max(1, owed);

                try
                {
                    for (long i = 0; i < owed && _workerRun && !_isPaused; i++)
                    {
                        pipe.Write(frame, 0, frame.Length);
                        FramesWritten++;
                        if (i > 0) DuplicatedFrames++;
                        lock (_pipeGate)
                        {
                            if (!ReferenceEquals(pipe, _stdin)) break;
                            _segmentFrames++;
                        }
                    }
                }
                catch (Exception ex) when (ex is IOException or ObjectDisposedException)
                {
                    bool stillCurrent;
                    lock (_pipeGate) stillCurrent = ReferenceEquals(pipe, _stdin);
                    if (stillCurrent && _workerRun && !_isPaused)
                    {
                        _workerRun = false;
                        Faulted?.Invoke(string.IsNullOrWhiteSpace(_lastStderr) ? "FFmpeg stopped unexpectedly." : LastError);
                    }
                }
            }
        }
        catch (Exception ex)
        {
            Faulted?.Invoke($"Recorder error: {ex.Message}");
        }
        finally
        {
            rt?.Dispose();
            timeEndPeriod(1);
        }
    }

    // ==================== PAUSE / RESUME / STOP ====================

    public async Task PauseAsync()
    {
        if (!_isRecording || _isPaused) return;
        _isPaused = true;
        _accumulated += DateTime.UtcNow - _segmentStartedUtc;
        await Task.Run(FinalizeCurrentSegment);
    }

    public async Task ResumeAsync()
    {
        if (!_isRecording || !_isPaused) return;
        var ffmpeg = FindFfmpegPath();
        if (ffmpeg is null) return;
        await Task.Run(() => StartSegment(ffmpeg));
        _isPaused = false;
        _wake.Set();
    }

    private void FinalizeCurrentSegment()
    {
        Process? proc;
        Stream? stdin;
        lock (_pipeGate)
        {
            proc = _ffmpeg;
            stdin = _stdin;
            _ffmpeg = null;
            _stdin = null;
        }
        if (proc is null) return;

        try
        {
            stdin?.Flush();
            stdin?.Close();
        }
        catch { }

        if (!proc.WaitForExit(15000))
        {
            try { proc.Kill(entireProcessTree: true); } catch { }
        }
        proc.Dispose();
    }

    public async Task<RecordedClip?> StopAsync()
    {
        if (!_isRecording) return null;
        if (!_isPaused) _accumulated += DateTime.UtcNow - _segmentStartedUtc;
        _isRecording = false;

        _workerRun = false;
        _wake.Set();
        var worker = _worker;
        _worker = null;
        _isPaused = false;
        var source = _source;

        return await Task.Run(async () =>
        {
            worker?.Join(3000);
            if (source is not null)
            {
                source.Closed -= OnSourceClosed;
                source.Dispose();
                _source = null;
            }
            FinalizeCurrentSegment();
            _latest = null;

            string finalPath = _finalOutputPath;
            var existing = _segments.Where(f => File.Exists(f) && new FileInfo(f).Length > 0).ToList();
            if (existing.Count == 0) return null;

            if (existing.Count > 1) await MergeSegmentsAsync(existing, finalPath);
            if (!File.Exists(finalPath)) return null;

            var info = new FileInfo(finalPath);
            return new RecordedClip
            {
                FileName = info.Name,
                FilePath = info.FullName,
                Duration = _accumulated < TimeSpan.FromSeconds(1) ? TimeSpan.FromSeconds(1) : _accumulated,
                SizeBytes = info.Length,
                Resolution = $"{_w}x{_h}",
                Fps = _settings.Fps,
                CreatedAt = DateTime.Now,
            };
        });
    }

    private static async Task MergeSegmentsAsync(List<string> parts, string finalPath)
    {
        var ffmpeg = FindFfmpegPath();
        if (ffmpeg is null) return;
        string listFile = Path.Combine(Path.GetTempPath(), $"lb_concat_{Guid.NewGuid():N}.txt");
        string merged = Path.Combine(Path.GetDirectoryName(finalPath)!, $"{Path.GetFileNameWithoutExtension(finalPath)}_merged.mp4");
        try
        {
            await File.WriteAllLinesAsync(listFile, parts.Select(p => $"file '{p.Replace("'", "'\\''")}'"));
            var (code, _) = await RunFfmpegAsync(ffmpeg,
                ["-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", listFile, "-c", "copy", "-movflags", "+faststart", merged], 600000);
            if (code == 0 && File.Exists(merged))
            {
                foreach (var s in parts) { try { File.Delete(s); } catch { } }
                File.Move(merged, finalPath, overwrite: true);
            }
        }
        finally
        {
            try { File.Delete(listFile); } catch { }
        }
    }

    public static string FormatDuration(TimeSpan d) =>
        d.TotalHours >= 1 ? $"{(int)d.TotalHours:00}:{d.Minutes:00}:{d.Seconds:00}" : $"{d.Minutes:00}:{d.Seconds:00}";

    public static string FormatBytes(long bytes)
    {
        if (bytes < 1024) return $"{bytes} B";
        if (bytes < 1024 * 1024) return $"{bytes / 1024.0:0.0} KB";
        if (bytes < 1024L * 1024 * 1024) return $"{bytes / (1024.0 * 1024.0):0.0} MB";
        return $"{bytes / (1024.0 * 1024.0 * 1024.0):0.00} GB";
    }

    public static string EncoderLabel(string encoder) => encoder switch
    {
        "h264_nvenc" => "NVIDIA GPU",
        "h264_qsv" => "Intel GPU",
        "h264_amf" => "AMD GPU",
        _ => "CPU (x264)",
    };

    public void Dispose()
    {
        _workerRun = false;
        _wake.Set();
        _worker?.Join(1000);
        _source?.Dispose();
        _source = null;
        lock (_pipeGate)
        {
            try { _ffmpeg?.Kill(entireProcessTree: true); } catch { }
            _ffmpeg?.Dispose();
            _ffmpeg = null;
            _stdin = null;
        }
    }
}
