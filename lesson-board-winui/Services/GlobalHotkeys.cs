using System.Runtime.InteropServices;

namespace LessonBoardWinUI.Services;

/// <summary>
/// System-wide shortcuts, held only while another window or a screen is being recorded,
/// so the teacher can pause or stop without coming back to this app.
/// </summary>
public sealed class GlobalHotkeys : IDisposable
{
    private const uint WM_HOTKEY = 0x0312;
    private const uint MOD_NOREPEAT = 0x4000;
    private const nuint SubclassId = 0x4C42; // "LB"

    private readonly nint _hwnd;
    private readonly SubclassProc _proc; // kept so the callback is not collected
    private readonly Dictionary<int, Action> _actions = [];
    private bool _hooked;

    public GlobalHotkeys(nint hwnd)
    {
        _hwnd = hwnd;
        _proc = WndProc;
    }

    /// <summary>Returns false when another program already owns the key.</summary>
    public bool Add(string combo, Action action)
    {
        if (ShortcutService.ToHotKey(combo) is not (uint mods, uint key)) return false;
        if (!_hooked) _hooked = SetWindowSubclass(_hwnd, _proc, SubclassId, 0);
        int id = _actions.Count + 1;
        if (!_hooked || !RegisterHotKey(_hwnd, id, mods | MOD_NOREPEAT, key)) return false;
        _actions[id] = action;
        return true;
    }

    public void Clear()
    {
        foreach (int id in _actions.Keys) UnregisterHotKey(_hwnd, id);
        _actions.Clear();
        if (_hooked) RemoveWindowSubclass(_hwnd, _proc, SubclassId);
        _hooked = false;
    }

    private nint WndProc(nint hwnd, uint msg, nuint wParam, nint lParam, nuint id, nuint data)
    {
        if (msg == WM_HOTKEY && _actions.TryGetValue((int)wParam, out var action))
        {
            action();
            return 0;
        }
        return DefSubclassProc(hwnd, msg, wParam, lParam);
    }

    public void Dispose() => Clear();

    private delegate nint SubclassProc(nint hwnd, uint msg, nuint wParam, nint lParam, nuint id, nuint data);

    [DllImport("comctl32.dll")] private static extern bool SetWindowSubclass(nint hwnd, SubclassProc proc, nuint id, nuint data);
    [DllImport("comctl32.dll")] private static extern bool RemoveWindowSubclass(nint hwnd, SubclassProc proc, nuint id);
    [DllImport("comctl32.dll")] private static extern nint DefSubclassProc(nint hwnd, uint msg, nuint wParam, nint lParam);
    [DllImport("user32.dll")] private static extern bool RegisterHotKey(nint hwnd, int id, uint mods, uint vk);
    [DllImport("user32.dll")] private static extern bool UnregisterHotKey(nint hwnd, int id);
}
