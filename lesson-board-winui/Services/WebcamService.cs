using System.Runtime.InteropServices.WindowsRuntime;

using Windows.Devices.Enumeration;
using Windows.Graphics.Imaging;
using Windows.Media.Capture;
using Windows.Media.Capture.Frames;
using Windows.Media.MediaProperties;

namespace LessonBoardWinUI.Services;

public sealed record CameraInfo(string Id, string Name);

/// <summary>
/// Webcam picture-in-picture. Frames arrive on a MediaCapture worker thread and are
/// copied into <see cref="Feed"/> as plain pixels; the stage and the recorder each turn
/// them into a bitmap on their own graphics device (<see cref="WebcamPicture"/>).
/// </summary>
public sealed class WebcamService : IDisposable
{
    private MediaCapture? _capture;
    private MediaFrameReader? _reader;

    private int _busy;

    public WebcamFeed Feed { get; } = new();
    public bool IsRunning => _reader is not null;
    public string? ActiveDeviceId { get; private set; }

    /// <summary>Raised (on a background thread) after each new frame.</summary>
    public event Action? FrameArrived;

    public static async Task<List<CameraInfo>> ListCamerasAsync()
    {
        var list = new List<CameraInfo>();
        try
        {
            var devices = await DeviceInformation.FindAllAsync(DeviceClass.VideoCapture);
            foreach (var d in devices) list.Add(new CameraInfo(d.Id, d.Name));
        }
        catch { }
        return list;
    }

    public async Task StartAsync(string? deviceId)
    {
        await StopAsync();

        var cams = await ListCamerasAsync();
        if (cams.Count == 0) throw new InvalidOperationException("No camera was found.");
        var cam = cams.FirstOrDefault(c => c.Id == deviceId) ?? cams[0];

        var capture = new MediaCapture();
        bool hasExclusive = false;
        try
        {
            await capture.InitializeAsync(new MediaCaptureInitializationSettings
            {
                VideoDeviceId = cam.Id,
                StreamingCaptureMode = StreamingCaptureMode.Video,
                MemoryPreference = MediaCaptureMemoryPreference.Cpu,
                SharingMode = MediaCaptureSharingMode.ExclusiveControl,
            });
            hasExclusive = true;
        }
        catch (UnauthorizedAccessException)
        {
            capture.Dispose();
            throw new InvalidOperationException("Camera access is blocked. Turn on Settings › Privacy › Camera › \"Let desktop apps access your camera\".");
        }
        catch
        {
            capture.Dispose();
            capture = new MediaCapture();
            await capture.InitializeAsync(new MediaCaptureInitializationSettings
            {
                VideoDeviceId = cam.Id,
                StreamingCaptureMode = StreamingCaptureMode.Video,
                MemoryPreference = MediaCaptureMemoryPreference.Cpu,
                SharingMode = MediaCaptureSharingMode.SharedReadOnly,
            });
        }

        var source = capture.FrameSources.Values.FirstOrDefault(s => s.Info.SourceKind == MediaFrameSourceKind.Color
                         && s.Info.MediaStreamType is Windows.Media.Capture.MediaStreamType.VideoRecord or Windows.Media.Capture.MediaStreamType.VideoPreview)
                     ?? capture.FrameSources.Values.FirstOrDefault(s => s.Info.SourceKind == MediaFrameSourceKind.Color);
        if (source is null)
        {
            capture.Dispose();
            throw new InvalidOperationException("This camera has no colour stream.");
        }

        // Prefer ~720p at 30 fps: plenty for a bubble, light on the CPU.
        try
        {
            var fmt = source.SupportedFormats
                .Where(f => f.VideoFormat.Width <= 1280 && f.FrameRate.Denominator > 0)
                .OrderByDescending(f => f.VideoFormat.Width * f.VideoFormat.Height)
                .ThenByDescending(f => (double)f.FrameRate.Numerator / f.FrameRate.Denominator)
                .FirstOrDefault();
            if (fmt is not null && hasExclusive) await source.SetFormatAsync(fmt);
        }
        catch { }

        var reader = await capture.CreateFrameReaderAsync(source, MediaEncodingSubtypes.Bgra8);
        reader.AcquisitionMode = MediaFrameReaderAcquisitionMode.Realtime;
        reader.FrameArrived += Reader_FrameArrived;
        var status = await reader.StartAsync();
        if (status != MediaFrameReaderStartStatus.Success)
        {
            reader.Dispose();
            capture.Dispose();
            throw new InvalidOperationException(status == MediaFrameReaderStartStatus.ExclusiveControlNotAvailable
                ? "The camera is being used by another app."
                : $"Camera could not start ({status}).");
        }

        _capture = capture;
        _reader = reader;
        ActiveDeviceId = cam.Id;
    }

    private void Reader_FrameArrived(MediaFrameReader sender, MediaFrameArrivedEventArgs args)
    {
        if (Interlocked.Exchange(ref _busy, 1) == 1) return;
        try
        {
            using var mf = sender.TryAcquireLatestFrame();
            var sb = mf?.VideoMediaFrame?.SoftwareBitmap;
            if (sb is null) return;

            SoftwareBitmap bgra = sb.BitmapPixelFormat == BitmapPixelFormat.Bgra8 && sb.BitmapAlphaMode == BitmapAlphaMode.Premultiplied
                ? sb
                : SoftwareBitmap.Convert(sb, BitmapPixelFormat.Bgra8, BitmapAlphaMode.Premultiplied);
            try
            {
                Feed.Publish(bgra.PixelWidth, bgra.PixelHeight, px => bgra.CopyToBuffer(px.AsBuffer()));
            }
            finally
            {
                if (!ReferenceEquals(bgra, sb)) bgra.Dispose();
                sb.Dispose();
            }
            FrameArrived?.Invoke();
        }
        catch
        {
            // Device lost / camera unplugged: keep the last frame.
        }
        finally
        {
            Interlocked.Exchange(ref _busy, 0);
        }
    }

    public async Task StopAsync()
    {
        var reader = _reader;
        var capture = _capture;
        _reader = null;
        _capture = null;
        ActiveDeviceId = null;
        if (reader is not null)
        {
            reader.FrameArrived -= Reader_FrameArrived;
            try { await reader.StopAsync(); } catch { }
            reader.Dispose();
        }
        capture?.Dispose();
        Feed.Clear();
    }

    public void Dispose()
    {
        _ = StopAsync();
    }
}
