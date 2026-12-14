using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using Windows.Foundation;

namespace LessonBoardWinUI.Services;

public sealed record MonitorTarget(nint Handle, string DeviceName, int Number, bool Primary, int X, int Y, int Width, int Height)
{
    public string Label => $"Screen {Number}{(Primary ? " (main)" : "")}";
    public string Detail => $"{Width} × {Height}";
}

public sealed record WindowTarget(nint Handle, string Title, string AppName, bool Minimized);

/// <summary>A small BGRA picture for the source picker.</summary>
public sealed record ThumbnailPixels(byte[] Bgra, int Width, int Height);

/// <summary>Lists the screens and windows that can be recorded, plus the few Win32 calls around them.</summary>
public static partial class CaptureTargets
{
    // ==================== LISTING ====================

    public static List<MonitorTarget> ListMonitors()
    {
        var found = new List<MonitorTarget>();
        EnumDisplayMonitors(0, 0, (hMon, _, _, _) =>
        {
            var info = new MONITORINFOEX { cbSize = Marshal.SizeOf<MONITORINFOEX>() };
            if (GetMonitorInfo(hMon, ref info))
            {
                var r = info.rcMonitor;
                found.Add(new MonitorTarget(hMon, info.szDevice, 0, (info.dwFlags & 1) != 0, r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top));
            }
            return true;
        }, 0);
        // Main screen first, then left to right.
        return found.OrderByDescending(m => m.Primary).ThenBy(m => m.X).ThenBy(m => m.Y)
            .Select((m, i) => m with { Number = i + 1 }).ToList();
    }

    /// <summary>Top-level windows a person would recognise, front-most first. This app is left out.</summary>
    public static List<WindowTarget> ListWindows()
    {
        var list = new List<WindowTarget>();
        uint self = (uint)Environment.ProcessId;
        nint shell = GetShellWindow();
        EnumWindows((hwnd, _) =>
        {
            if (hwnd == shell || !IsWindowVisible(hwnd)) return true;
            int len = GetWindowTextLength(hwnd);
            if (len == 0) return true;
            GetWindowThreadProcessId(hwnd, out uint pid);
            if (pid == self) return true;

            long ex = GetWindowLongPtr(hwnd, GWL_EXSTYLE);
            if ((ex & WS_EX_TOOLWINDOW) != 0 && (ex & WS_EX_APPWINDOW) == 0) return true;
            // Suspended store apps and windows on other virtual desktops are "cloaked": visible to Win32, not to people.
            if (DwmGetWindowAttributeInt(hwnd, DWMWA_CLOAKED, out int cloaked, sizeof(int)) == 0 && cloaked != 0) return true;

            bool min = IsIconic(hwnd);
            if (!min && GetWindowRect(hwnd, out var r) && (r.Right - r.Left < 80 || r.Bottom - r.Top < 60)) return true;

            var sb = new StringBuilder(len + 1);
            GetWindowText(hwnd, sb, sb.Capacity);
            list.Add(new WindowTarget(hwnd, sb.ToString(), AppNameOf(pid), min));
            return true;
        }, 0);
        return list;
    }

    private static string AppNameOf(uint pid)
    {
        try
        {
            using var p = Process.GetProcessById((int)pid);
            return p.ProcessName;
        }
        catch { return string.Empty; }
    }

    public static bool WindowExists(nint hwnd) => hwnd != 0 && IsWindow(hwnd);

    /// <summary>A minimised window has no picture to record, so restore it, then bring it to the front.</summary>
    public static void BringToFront(nint hwnd)
    {
        if (IsIconic(hwnd)) ShowWindow(hwnd, SW_RESTORE);
        SetForegroundWindow(hwnd);
    }

    /// <summary>The visible part of a window in screen pixels (without the invisible resize border).</summary>
    public static Rect? WindowBounds(nint hwnd)
    {
        if (DwmGetWindowAttributeRect(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, out var r, Marshal.SizeOf<RECT>()) != 0 && !GetWindowRect(hwnd, out r)) return null;
        return new Rect(r.Left, r.Top, Math.Max(1, r.Right - r.Left), Math.Max(1, r.Bottom - r.Top));
    }

    // ==================== POINTER ====================

    public static (int X, int Y) CursorPosition() => GetCursorPos(out var p) ? (p.X, p.Y) : (0, 0);

    public static bool MouseButtonDown() => (GetAsyncKeyState(0x01) & 0x8000) != 0 || (GetAsyncKeyState(0x02) & 0x8000) != 0;

    // ==================== PRIVACY ====================

    private static nint _popupHook;
    private static readonly WinEventProc OnOwnWindow = (_, _, hwnd, idObject, _, _, _) =>
    {
        if (idObject == 0 && GetAncestor(hwnd, GA_ROOT) == hwnd) SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE);
    };

    /// <summary>
    /// Keep LessonBoard on the teacher's screen but out of every capture. Tooltips and menus are
    /// windows of their own, so those that open later are hidden as they appear. Call on the UI thread.
    /// Returns false on Windows versions older than 10 2004.
    /// </summary>
    public static bool SetHiddenFromCapture(nint main, bool hidden)
    {
        if (_popupHook != 0) UnhookWinEvent(_popupHook);
        _popupHook = 0;
        bool ok = SetWindowDisplayAffinity(main, hidden ? WDA_EXCLUDEFROMCAPTURE : WDA_NONE);
        foreach (var w in OwnWindows()) SetWindowDisplayAffinity(w, hidden ? WDA_EXCLUDEFROMCAPTURE : WDA_NONE);
        if (hidden && ok)
            _popupHook = SetWinEventHook(EVENT_OBJECT_CREATE, EVENT_OBJECT_SHOW, 0, OnOwnWindow, (uint)Environment.ProcessId, 0, 0);
        return ok;
    }

    /// <summary>How many of our visible windows a capture would show right now.</summary>
    public static int OwnWindowsInCapture() =>
        OwnWindows().Count(w => IsWindowVisible(w) && GetWindowDisplayAffinity(w, out uint a) && a == WDA_NONE);

    private static List<nint> OwnWindows()
    {
        var list = new List<nint>();
        EnumWindows((h, _) =>
        {
            GetWindowThreadProcessId(h, out uint pid);
            if (pid == (uint)Environment.ProcessId) list.Add(h);
            return true;
        }, 0);
        return list;
    }

    // ==================== THUMBNAILS ====================

    public static ThumbnailPixels? ThumbnailOf(MonitorTarget m, int maxW, int maxH)
    {
        nint screen = GetDC(0);
        try { return Shrink(screen, m.X, m.Y, m.Width, m.Height, maxW, maxH); }
        finally { _ = ReleaseDC(0, screen); }
    }

    /// <summary>Call off the UI thread: the other app draws itself for this and can be slow.</summary>
    public static ThumbnailPixels? ThumbnailOf(WindowTarget w, int maxW, int maxH)
    {
        if (w.Minimized || IsHungAppWindow(w.Handle) || !GetWindowRect(w.Handle, out var r)) return null;
        int width = r.Right - r.Left, height = r.Bottom - r.Top;
        if (width <= 0 || height <= 0) return null;
        nint screen = GetDC(0);
        nint dc = CreateCompatibleDC(screen);
        nint bmp = CreateCompatibleBitmap(screen, width, height);
        nint old = SelectObject(dc, bmp);
        try
        {
            return PrintWindow(w.Handle, dc, PW_RENDERFULLCONTENT) ? Shrink(dc, 0, 0, width, height, maxW, maxH) : null;
        }
        finally
        {
            SelectObject(dc, old);
            DeleteObject(bmp);
            DeleteDC(dc);
            _ = ReleaseDC(0, screen);
        }
    }

    private static ThumbnailPixels? Shrink(nint srcDc, int x, int y, int w, int h, int maxW, int maxH)
    {
        double k = Math.Min(1.0, Math.Min((double)maxW / w, (double)maxH / h));
        int tw = Math.Max(1, (int)(w * k)), th = Math.Max(1, (int)(h * k));
        var bi = new BITMAPINFOHEADER { biSize = Marshal.SizeOf<BITMAPINFOHEADER>(), biWidth = tw, biHeight = -th, biPlanes = 1, biBitCount = 32 };
        nint dc = CreateCompatibleDC(srcDc);
        nint dib = CreateDIBSection(dc, ref bi, 0, out nint bits, 0, 0);
        if (dib == 0) { DeleteDC(dc); return null; }
        nint old = SelectObject(dc, dib);
        try
        {
            SetStretchBltMode(dc, HALFTONE);
            if (!StretchBlt(dc, 0, 0, tw, th, srcDc, x, y, w, h, SRCCOPY)) return null;
            GdiFlush();
            var px = new byte[tw * th * 4];
            Marshal.Copy(bits, px, 0, px.Length);
            for (int i = 3; i < px.Length; i += 4) px[i] = 255; // GDI leaves alpha at 0
            return new ThumbnailPixels(px, tw, th);
        }
        finally
        {
            SelectObject(dc, old);
            DeleteObject(dib);
            DeleteDC(dc);
        }
    }

    // ==================== WIN32 ====================

    private const int GWL_EXSTYLE = -20;
    private const long WS_EX_TOOLWINDOW = 0x80, WS_EX_APPWINDOW = 0x40000;
    private const int DWMWA_EXTENDED_FRAME_BOUNDS = 9, DWMWA_CLOAKED = 14;
    private const int SW_RESTORE = 9;
    private const uint PW_RENDERFULLCONTENT = 2;
    private const uint WDA_NONE = 0, WDA_EXCLUDEFROMCAPTURE = 0x11;
    private const int HALFTONE = 4;
    private const uint SRCCOPY = 0x00CC0020;

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    private struct POINT { public int X, Y; }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct MONITORINFOEX
    {
        public int cbSize;
        public RECT rcMonitor;
        public RECT rcWork;
        public int dwFlags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string szDevice;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BITMAPINFOHEADER
    {
        public int biSize, biWidth, biHeight;
        public short biPlanes, biBitCount;
        public int biCompression, biSizeImage, biXPelsPerMeter, biYPelsPerMeter, biClrUsed, biClrImportant;
    }

    private delegate bool MonitorEnumProc(nint hMon, nint hdc, nint rect, nint data);
    private delegate bool WindowEnumProc(nint hwnd, nint data);

    [DllImport("user32.dll")] private static extern bool EnumDisplayMonitors(nint hdc, nint clip, MonitorEnumProc cb, nint data);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "GetMonitorInfoW")] private static extern bool GetMonitorInfo(nint hMon, ref MONITORINFOEX info);
    [DllImport("user32.dll")] private static extern bool EnumWindows(WindowEnumProc cb, nint data);
    [DllImport("user32.dll")] private static extern nint GetShellWindow();
    [DllImport("user32.dll")] private static extern bool IsWindow(nint hwnd);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(nint hwnd);
    [DllImport("user32.dll")] private static extern bool IsIconic(nint hwnd);
    [DllImport("user32.dll")] private static extern bool IsHungAppWindow(nint hwnd);
    [DllImport("user32.dll", EntryPoint = "GetWindowTextLengthW")] private static extern int GetWindowTextLength(nint hwnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "GetWindowTextW")] private static extern int GetWindowText(nint hwnd, StringBuilder sb, int max);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(nint hwnd, out uint pid);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] private static extern nint GetWindowLongPtr(nint hwnd, int index);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(nint hwnd, out RECT r);
    [DllImport("user32.dll")] private static extern bool ShowWindow(nint hwnd, int cmd);
    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(nint hwnd);
    [DllImport("user32.dll")] private static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int vk);
    [DllImport("user32.dll")] private static extern bool SetWindowDisplayAffinity(nint hwnd, uint affinity);
    [DllImport("user32.dll")] private static extern bool GetWindowDisplayAffinity(nint hwnd, out uint affinity);
    [DllImport("user32.dll")] private static extern nint GetAncestor(nint hwnd, uint flags);
    [DllImport("user32.dll")] private static extern nint SetWinEventHook(uint min, uint max, nint module, WinEventProc proc, uint pid, uint tid, uint flags);
    [DllImport("user32.dll")] private static extern bool UnhookWinEvent(nint hook);
    private delegate void WinEventProc(nint hook, uint ev, nint hwnd, int idObject, int idChild, uint thread, uint time);
    private const uint EVENT_OBJECT_CREATE = 0x8000, EVENT_OBJECT_SHOW = 0x8002, GA_ROOT = 2;
    [DllImport("user32.dll")] private static extern bool PrintWindow(nint hwnd, nint hdc, uint flags);
    [DllImport("user32.dll")] private static extern nint GetDC(nint hwnd);
    [DllImport("user32.dll")] private static extern int ReleaseDC(nint hwnd, nint hdc);
    [DllImport("dwmapi.dll", EntryPoint = "DwmGetWindowAttribute")] private static extern int DwmGetWindowAttributeInt(nint hwnd, int attr, out int value, int size);
    [DllImport("dwmapi.dll", EntryPoint = "DwmGetWindowAttribute")] private static extern int DwmGetWindowAttributeRect(nint hwnd, int attr, out RECT value, int size);
    [DllImport("gdi32.dll")] private static extern nint CreateCompatibleDC(nint hdc);
    [DllImport("gdi32.dll")] private static extern nint CreateCompatibleBitmap(nint hdc, int w, int h);
    [DllImport("gdi32.dll")] private static extern nint CreateDIBSection(nint hdc, ref BITMAPINFOHEADER bi, uint usage, out nint bits, nint section, uint offset);
    [DllImport("gdi32.dll")] private static extern nint SelectObject(nint hdc, nint obj);
    [DllImport("gdi32.dll")] private static extern bool DeleteObject(nint obj);
    [DllImport("gdi32.dll")] private static extern bool DeleteDC(nint hdc);
    [DllImport("gdi32.dll")] private static extern int SetStretchBltMode(nint hdc, int mode);
    [DllImport("gdi32.dll")] private static extern bool StretchBlt(nint dst, int x, int y, int w, int h, nint src, int sx, int sy, int sw, int sh, uint rop);
    [DllImport("gdi32.dll")] private static extern bool GdiFlush();
}
