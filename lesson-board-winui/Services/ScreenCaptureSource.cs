
using System.Runtime.InteropServices;
using LessonBoardWinUI.Models;
using Microsoft.Graphics.Canvas;
using Windows.Foundation;
using Windows.Graphics;
using Windows.Graphics.Capture;
using Windows.Graphics.DirectX;
using Windows.UI;
using WinRT;

namespace LessonBoardWinUI.Services;

/// <summary>
/// Moves a 16:9 "camera" over a screen so the pointer stays in shot.
/// The camera rests while the pointer is near the middle, then glides after it,
/// so small hand movements never shake the video.
/// </summary>
public sealed class CursorFollower(double screenW, double screenH, double zoom)
{
    /// <summary>Half-size of the resting area, as a fraction of the view.</summary>
    private const double DeadZone = 0.22;
    /// <summary>Higher = the camera catches up faster (1/seconds).</summary>
    private const double Speed = 5.0;

    private readonly double _viewW = ViewSize(screenW, screenH, zoom).W;
    private readonly double _viewH = ViewSize(screenW, screenH, zoom).H;
    private double _targetX = screenW / 2, _targetY = screenH / 2;
    private double _x = screenW / 2, _y = screenH / 2;
    private bool _placed;

    private static (double W, double H) ViewSize(double w, double h, double zoom)
    {
        zoom = Math.Clamp(zoom, 1.0, 5.0);
        double vw = Math.Min(w, h * 16.0 / 9.0) / zoom;
        return (vw, vw * 9.0 / 16.0);
    }

    public Rect View => new(_x - _viewW / 2, _y - _viewH / 2, _viewW, _viewH);

    /// <summary>Advance by <paramref name="dt"/> seconds. Returns true while the camera is moving.</summary>
    public bool Step(double cursorX, double cursorY, double dt)
    {
        _targetX = Chase(_targetX, cursorX, _viewW, screenW);
        _targetY = Chase(_targetY, cursorY, _viewH, screenH);
        if (!_placed)
        {
            // Start on the pointer instead of flying in from the middle.
            (_x, _y, _placed) = (_targetX, _targetY, true);
            return true;
        }
        double dx = _targetX - _x, dy = _targetY - _y;
        if (Math.Abs(dx) < 0.25 && Math.Abs(dy) < 0.25) return false;
        double k = 1 - Math.Exp(-Speed * Math.Clamp(dt, 0, 0.25));
        _x += dx * k;
        _y += dy * k;
        return true;
    }

    private static double Chase(double target, double cursor, double view, double screen)
    {
        double slack = view * DeadZone;
        if (cursor > target + slack) target = cursor - slack;
        else if (cursor < target - slack) target = cursor + slack;
        return screen <= view ? screen / 2 : Math.Clamp(target, view / 2, screen - view / 2);
    }
}

/// <summary>
/// Live picture of one window or one screen, from Windows Graphics Capture.
/// The recorder thread fetches and draws the newest picture; the UI thread only starts and stops it.
/// </summary>
public sealed class ScreenCaptureSource : IDisposable
{
    // Keeps Dispose (UI thread) away from a picture the recorder thread is using.
    private readonly object _gate = new();
    // Its own graphics device, so copying big frames never holds up drawing on the board.
    private readonly CanvasDevice _device = new();
    private readonly GraphicsCaptureItem _item;
    private readonly Direct3D11CaptureFramePool _pool;
    private readonly GraphicsCaptureSession _session;
    private readonly nint _window;
    private readonly MonitorTarget? _monitor;
    private readonly CursorFollower? _follower;
    private readonly bool _ripples;
    private readonly TaskCompletionSource _firstFrame = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private SizeInt32 _poolSize;
    private CanvasRenderTarget? _latest;
    private bool _disposed;

    private long _lastStepMs = -1;
    private bool _buttonWasDown;
    private readonly List<(double X, double Y, long Ms)> _clicks = [];
    private const long RippleMs = 480;

    /// <summary>Video frames for this source must be drawn with this device.</summary>
    public CanvasDevice Device => _device;

    /// <summary>The recorded window was closed, or the screen was unplugged.</summary>
    public event Action? Closed;

    public static bool IsSupported
    {
        get
        {
            try { return GraphicsCaptureSession.IsSupported(); }
            catch { return false; }
        }
    }

    // Capture objects stay tied to the kind of thread that makes them. Made on the UI thread, the
    // recorder thread isn't allowed to resize the frame pool, so they are made on a worker thread.
    public static Task<ScreenCaptureSource> ForWindowAsync(nint hwnd, bool showCursor, bool ripples) => Task.Run(() =>
        new ScreenCaptureSource(CreateItem(hwnd, isWindow: true), hwnd, null, null, showCursor, ripples));

    public static Task<ScreenCaptureSource> ForMonitorAsync(MonitorTarget monitor, double? followZoom, bool showCursor, bool ripples) => Task.Run(() =>
        new ScreenCaptureSource(CreateItem(monitor.Handle, isWindow: false), 0, monitor,
            followZoom is double z ? new CursorFollower(monitor.Width, monitor.Height, z) : null, showCursor, ripples));

    private ScreenCaptureSource(GraphicsCaptureItem item, nint window, MonitorTarget? monitor, CursorFollower? follower, bool showCursor, bool ripples)
    {
        _item = item;
        _window = window;
        _monitor = monitor;
        _follower = follower;
        _ripples = ripples;
        _poolSize = new SizeInt32(Math.Max(1, item.Size.Width), Math.Max(1, item.Size.Height));
        _pool = Direct3D11CaptureFramePool.CreateFreeThreaded(_device, DirectXPixelFormat.B8G8R8A8UIntNormalized, 2, _poolSize);
        _pool.FrameArrived += OnFrameArrived;
        _session = _pool.CreateCaptureSession(item);
        if (OperatingSystem.IsWindowsVersionAtLeast(10, 0, 19041)) _session.IsCursorCaptureEnabled = showCursor;
        _item.Closed += OnItemClosed;
        _session.StartCapture();
    }

    /// <summary>Completes once there is a picture to record.</summary>
    public async Task WaitForFirstFrameAsync(int timeoutMs = 4000)
    {
        if (await Task.WhenAny(_firstFrame.Task, Task.Delay(timeoutMs)) != _firstFrame.Task)
            throw new InvalidOperationException("Windows didn't send a picture of it. Make sure it isn't minimised, then try again.");
    }

    private void OnItemClosed(GraphicsCaptureItem sender, object args)
    {
        if (!_disposed) Closed?.Invoke();
    }

    /// <summary>
    /// Only signals. Windows can raise this while it holds the Direct3D device lock, so any
    /// Direct2D call in here deadlocks against a thread that is drawing. The recorder thread
    /// fetches the picture itself in <see cref="FetchNewest"/>.
    /// </summary>
    private void OnFrameArrived(Direct3D11CaptureFramePool pool, object args) => _firstFrame.TrySetResult();

    /// <summary>Copy the newest waiting picture into <see cref="_latest"/>. Returns true if there was one. Call with the gate held.</summary>
    private bool FetchNewest()
    {
        Direct3D11CaptureFrame? frame = null;
        try
        {
            while (_pool.TryGetNextFrame() is { } next)
            {
                frame?.Dispose();
                frame = next;
            }
            if (frame is null) return false;
            var size = frame.ContentSize;
            if (size.Width <= 0 || size.Height <= 0) return false;

            // The pool's surface can lag behind a window that is being resized.
            int w = Math.Min(size.Width, _poolSize.Width), h = Math.Min(size.Height, _poolSize.Height);
            using (var bmp = CanvasBitmap.CreateFromDirect3D11Surface(_device, frame.Surface, 96f))
            {
                if (_latest is null || _latest.SizeInPixels.Width != w || _latest.SizeInPixels.Height != h)
                {
                    _latest?.Dispose();
                    _latest = new CanvasRenderTarget(_device, w, h, 96f);
                }
                using var ds = _latest.CreateDrawingSession();
                ds.Clear(Color.FromArgb(255, 0, 0, 0));
                var r = new Rect(0, 0, w, h);
                ds.DrawImage(bmp, r, r);
            }
            if (size.Width != _poolSize.Width || size.Height != _poolSize.Height)
            {
                frame.Dispose();
                frame = null;
                _poolSize = size;
                _pool.Recreate(_device, DirectXPixelFormat.B8G8R8A8UIntNormalized, 2, size);
            }
            return true;
        }
        catch (Exception ex) when (ex is ObjectDisposedException or COMException)
        {
            // The graphics device is being reset. The last picture stays up.
            return false;
        }
        finally
        {
            frame?.Dispose();
        }
    }

    /// <summary>Track the pointer and camera. Returns true when the video needs a new picture.</summary>
    public bool Advance(long nowMs)
    {
        bool dirty;
        lock (_gate) dirty = !_disposed && FetchNewest();

        double dt = _lastStepMs < 0 ? 0 : (nowMs - _lastStepMs) / 1000.0;
        _lastStepMs = nowMs;
        var (cx, cy) = CaptureTargets.CursorPosition();

        if (_follower is not null && _monitor is not null)
            dirty |= _follower.Step(cx - _monitor.X, cy - _monitor.Y, dt);

        if (_ripples)
        {
            bool down = CaptureTargets.MouseButtonDown();
            if (down && !_buttonWasDown && SourceOrigin() is Rect o && cx >= o.Left && cx < o.Right && cy >= o.Top && cy < o.Bottom)
                _clicks.Add((cx - o.X, cy - o.Y, nowMs));
            _buttonWasDown = down;
            if (_clicks.Count > 0)
            {
                _clicks.RemoveAll(c => nowMs - c.Ms > RippleMs);
                dirty = true; // also redraws once more to clear the last ring
            }
        }
        return dirty;
    }

    private Rect? SourceOrigin() => _monitor is { } m ? new Rect(m.X, m.Y, m.Width, m.Height) : CaptureTargets.WindowBounds(_window);

    /// <summary>Draw the newest picture into a video frame, then whatever goes on top. Returns false until there is one.</summary>
    public bool Draw(CanvasRenderTarget target, float outW, float outH, long nowMs, Action<CanvasDrawingSession> overlay)
    {
        lock (_gate)
        {
            if (_latest is null) return false;
            var src = _follower?.View ?? new Rect(0, 0, _latest.Size.Width, _latest.Size.Height);
            var dst = FitInside(src.Width, src.Height, outW, outH);
            using var ds = target.CreateDrawingSession();
            ds.Clear(Color.FromArgb(255, 13, 15, 20));
            // The best filter is slow on older graphics chips, so use it only where text would get visibly soft.
            double scale = dst.Width / src.Width;
            var filter = scale is > 0.999 and < 1.001 && _follower is null ? CanvasImageInterpolation.NearestNeighbor
                : scale > 1 ? CanvasImageInterpolation.Linear
                : CanvasImageInterpolation.HighQualityCubic;
            ds.DrawImage(_latest, dst, src, 1f, filter);
            DrawClicks(ds, src, dst, outH, nowMs);
            overlay(ds);
            return true;
        }
    }

    private void DrawClicks(CanvasDrawingSession ds, Rect src, Rect dst, float outH, long nowMs)
    {
        double k = dst.Width / src.Width;
        float unit = outH / 1080f;
        foreach (var c in _clicks)
        {
            float p = (nowMs - c.Ms) / (float)RippleMs;
            if (p is < 0f or > 1f) continue;
            float x = (float)(dst.X + (c.X - src.X) * k), y = (float)(dst.Y + (c.Y - src.Y) * k);
            ds.DrawCircle(x, y, (12f + p * 44f) * unit, Color.FromArgb((byte)((1f - p) * 210), 76, 141, 255), 5f * unit * (1f - p * 0.5f));
        }
    }

    /// <summary>Largest rectangle with the source's shape that fits the video, centred.</summary>
    public static Rect FitInside(double w, double h, double outW, double outH)
    {
        double k = Math.Min(outW / w, outH / h);
        return new Rect((outW - w * k) / 2, (outH - h * k) / 2, w * k, h * k);
    }

    public void Dispose()
    {
        lock (_gate)
        {
            if (_disposed) return;
            _disposed = true;
        }
        try { _item.Closed -= OnItemClosed; } catch { }
        _pool.FrameArrived -= OnFrameArrived;
        _session.Dispose();
        _pool.Dispose();
        lock (_gate)
        {
            _latest?.Dispose();
            _latest = null;
        }
        _device.Dispose();
    }

    // ==================== INTEROP ====================

    [ComImport, Guid("3628E81B-3CAC-4C60-B7F4-23CE0E0C3356"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IGraphicsCaptureItemInterop
    {
        nint CreateForWindow(nint window, in Guid iid);
        nint CreateForMonitor(nint monitor, in Guid iid);
    }

    private static readonly Guid CaptureItemIid = new("79C3F95B-31F7-4EC2-A464-632EF5D30760");

    private static GraphicsCaptureItem CreateItem(nint handle, bool isWindow)
    {
        var interop = GraphicsCaptureItem.As<IGraphicsCaptureItemInterop>();
        nint abi = 0;
        try
        {
            abi = isWindow ? interop.CreateForWindow(handle, CaptureItemIid) : interop.CreateForMonitor(handle, CaptureItemIid);
            return GraphicsCaptureItem.FromAbi(abi);
        }
        catch (Exception ex) when (ex is ArgumentException or COMException)
        {
            throw new InvalidOperationException(isWindow ? "That window can't be recorded." : "That screen can't be recorded.", ex);
        }
        finally
        {
            if (abi != 0) Marshal.Release(abi);
        }
    }
}
