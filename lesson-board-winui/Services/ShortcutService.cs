using System.Text.Json;
using LessonBoardWinUI.Models;
using Windows.System;

namespace LessonBoardWinUI.Services;

public enum ShortcutAction
{
    ToolSelect, ToolPan, ToolPen, ToolHighlighter, ToolEraser, ToolLine, ToolArrow, ToolDoubleArrow,
    ToolRect, ToolEllipse, ToolCallout, ToolText, ToolSticky, ToolBadge, ToolLaser, ToolSpotlight,
    InsertImage, PasteImage, ToggleCurtain, ToggleWebcam,
    RecToggle, RecPause, MicToggle, RecSource,
    ScriptScroll, ScriptSlower, ScriptFaster,
    PagePrev, PageNext, PageFirst, PageLast, NewBoard, MovePageUp, MovePageDown, ClearPage,
    Undo, Redo, Duplicate, Delete, BringFront, SendBack,
    ZoomIn, ZoomOut, ZoomReset, ToggleSpread, TogglePages, ToggleDrawer, FocusMode, Fullscreen,
    NewLesson, Save, Open, AddPdf, ExportPng, Shortcuts, Settings,
}

public sealed record ShortcutDef(
    ShortcutAction Action,
    string Label,
    string Group,
    string[] Defaults,
    bool WhileTyping = false,
    bool Repeat = false);

/// <summary>
/// Remappable keyboard shortcuts. Combos are stored as text ("Ctrl+Shift+Z").
/// Letter keys use virtual-key codes, which stay on the same physical keys in
/// Latin, Uzbek and Cyrillic layouts.
/// </summary>
public sealed class ShortcutService
{
    public static readonly IReadOnlyList<ShortcutDef> All =
    [
        new(ShortcutAction.ToolSelect, "Select / move", "Tools", ["V"]),
        new(ShortcutAction.ToolPan, "Pan board", "Tools", ["G"]),
        new(ShortcutAction.ToolPen, "Pen", "Tools", ["P"]),
        new(ShortcutAction.ToolHighlighter, "Highlighter", "Tools", ["H"]),
        new(ShortcutAction.ToolEraser, "Eraser", "Tools", ["E"]),
        new(ShortcutAction.ToolLine, "Line", "Tools", ["L"]),
        new(ShortcutAction.ToolArrow, "Arrow", "Tools", ["A"]),
        new(ShortcutAction.ToolDoubleArrow, "Double arrow", "Tools", ["D"]),
        new(ShortcutAction.ToolRect, "Rectangle", "Tools", ["R"]),
        new(ShortcutAction.ToolEllipse, "Ellipse", "Tools", ["O"]),
        new(ShortcutAction.ToolCallout, "Speech callout", "Tools", ["C"]),
        new(ShortcutAction.ToolText, "Text", "Tools", ["T"]),
        new(ShortcutAction.ToolSticky, "Sticky note", "Tools", ["N"]),
        new(ShortcutAction.ToolBadge, "Step number", "Tools", ["K"]),
        new(ShortcutAction.ToolLaser, "Laser pointer", "Tools", ["Z"]),
        new(ShortcutAction.ToolSpotlight, "Spotlight", "Tools", ["S"]),
        new(ShortcutAction.InsertImage, "Insert image…", "Tools", ["I"]),
        new(ShortcutAction.PasteImage, "Paste image", "Tools", ["Ctrl+V"]),
        new(ShortcutAction.ToggleCurtain, "Answer curtain", "Tools", ["U"]),
        new(ShortcutAction.ToggleWebcam, "Webcam on / off", "Recording", ["W"]),

        new(ShortcutAction.RecToggle, "Start / stop recording", "Recording", ["F9"], WhileTyping: true),
        new(ShortcutAction.RecPause, "Pause / resume recording", "Recording", ["F10"], WhileTyping: true),
        new(ShortcutAction.MicToggle, "Microphone on / off", "Recording", ["M"]),
        new(ShortcutAction.RecSource, "Choose what to record…", "Recording", ["Shift+F9"], WhileTyping: true),

        new(ShortcutAction.ScriptScroll, "Auto-scroll on / off", "Script", ["F8"], WhileTyping: true),
        new(ShortcutAction.ScriptSlower, "Scroll slower", "Script", ["F6"], WhileTyping: true, Repeat: true),
        new(ShortcutAction.ScriptFaster, "Scroll faster", "Script", ["F7"], WhileTyping: true, Repeat: true),

        new(ShortcutAction.PagePrev, "Previous page", "Pages", ["[", "PageUp"], Repeat: true),
        new(ShortcutAction.PageNext, "Next page", "Pages", ["]", "PageDown"], Repeat: true),
        new(ShortcutAction.PageFirst, "First page", "Pages", ["Home"]),
        new(ShortcutAction.PageLast, "Last page", "Pages", ["End"]),
        new(ShortcutAction.NewBoard, "New blank board", "Pages", ["Ctrl+B"]),
        new(ShortcutAction.MovePageUp, "Move page up", "Pages", ["Alt+Up"]),
        new(ShortcutAction.MovePageDown, "Move page down", "Pages", ["Alt+Down"]),
        new(ShortcutAction.ClearPage, "Clear page", "Pages", ["Ctrl+Shift+Delete"]),

        new(ShortcutAction.Undo, "Undo", "Edit", ["Ctrl+Z"], Repeat: true),
        new(ShortcutAction.Redo, "Redo", "Edit", ["Ctrl+Y", "Ctrl+Shift+Z"], Repeat: true),
        new(ShortcutAction.Duplicate, "Duplicate selection", "Edit", ["Ctrl+D"]),
        new(ShortcutAction.Delete, "Delete selection", "Edit", ["Delete", "Back"]),
        new(ShortcutAction.BringFront, "Bring to front", "Edit", ["Ctrl+]"]),
        new(ShortcutAction.SendBack, "Send to back", "Edit", ["Ctrl+["]),

        new(ShortcutAction.ZoomIn, "Zoom in", "View", ["=", "Ctrl+="], Repeat: true),
        new(ShortcutAction.ZoomOut, "Zoom out", "View", ["-", "Ctrl+-"], Repeat: true),
        new(ShortcutAction.ZoomReset, "Reset zoom", "View", ["0", "Ctrl+0"]),
        new(ShortcutAction.ToggleSpread, "Single / two-page PDF", "View", ["2"]),
        new(ShortcutAction.TogglePages, "Pages panel", "View", ["Ctrl+1"]),
        new(ShortcutAction.ToggleDrawer, "Script & studio panel", "View", ["Ctrl+3"]),
        new(ShortcutAction.FocusMode, "Focus mode (hide panels)", "View", ["F"]),
        new(ShortcutAction.Fullscreen, "Full screen", "View", ["F11"], WhileTyping: true),

        new(ShortcutAction.NewLesson, "New lesson", "File", ["Ctrl+N"], WhileTyping: true),
        new(ShortcutAction.Save, "Save lesson", "File", ["Ctrl+S"], WhileTyping: true),
        new(ShortcutAction.Open, "Open lesson…", "File", ["Ctrl+O"], WhileTyping: true),
        new(ShortcutAction.AddPdf, "Add PDF…", "File", ["Ctrl+Shift+O"], WhileTyping: true),
        new(ShortcutAction.ExportPng, "Export slide as PNG", "File", ["Ctrl+Shift+E"], WhileTyping: true),
        new(ShortcutAction.Shortcuts, "Keyboard shortcuts", "File", ["Shift+/", "F1"]),
        new(ShortcutAction.Settings, "Recording settings", "File", ["Ctrl+,"], WhileTyping: true),
    ];

    private readonly Dictionary<ShortcutAction, List<string>> _map = [];
    private Dictionary<string, ShortcutAction> _lookup = [];

    public event Action? Changed;

    public ShortcutService(Dictionary<string, List<string>>? saved)
    {
        foreach (var d in All)
        {
            _map[d.Action] = saved is not null && saved.TryGetValue(d.Action.ToString(), out var v) ? [.. v] : [.. d.Defaults];
        }
        Rebuild();
    }

    public static ShortcutDef Def(ShortcutAction a) => All.First(d => d.Action == a);

    public IReadOnlyList<string> Get(ShortcutAction a) => _map[a];

    public string Primary(ShortcutAction a) => _map[a].Count > 0 ? Pretty(_map[a][0]) : string.Empty;

    public string WithKey(ShortcutAction a, string label)
    {
        var k = Primary(a);
        return string.IsNullOrEmpty(k) ? label : $"{label}  ({k})";
    }

    public bool TryLookup(string combo, out ShortcutAction action) => _lookup.TryGetValue(combo, out action);

    public Dictionary<string, List<string>> Export() => _map.ToDictionary(kv => kv.Key.ToString(), kv => kv.Value.ToList());

    private void Rebuild()
    {
        _lookup = [];
        foreach (var (a, combos) in _map)
            foreach (var c in combos)
                _lookup.TryAdd(c, a);
        Changed?.Invoke();
    }

    /// <summary>Assign a combo; returns the action it was taken from (if any).</summary>
    public ShortcutAction? Assign(ShortcutAction action, string combo)
    {
        ShortcutAction? taken = null;
        foreach (var (a, combos) in _map)
        {
            if (a != action && combos.Remove(combo)) taken = a;
        }
        if (!_map[action].Contains(combo)) _map[action].Add(combo);
        Rebuild();
        return taken;
    }

    public void Remove(ShortcutAction action, string combo)
    {
        _map[action].Remove(combo);
        Rebuild();
    }

    public void ResetOne(ShortcutAction action)
    {
        foreach (var c in Def(action).Defaults)
            foreach (var (a, combos) in _map)
                if (a != action) combos.Remove(c);
        _map[action] = [.. Def(action).Defaults];
        Rebuild();
    }

    public void ResetAll()
    {
        foreach (var d in All) _map[d.Action] = [.. d.Defaults];
        Rebuild();
    }

    public static string? ReservedReason(string combo) => combo switch
    {
        "Space" => "Space is held down to pan the board.",
        "Escape" => "Esc cancels, deselects and closes dialogs.",
        "Tab" or "Shift+Tab" => "Tab moves between controls.",
        "Enter" => "Enter confirms dialogs and buttons.",
        "Ctrl+C" or "Ctrl+X" or "Ctrl+A" => "Needed for copy, cut and select-all in text boxes.",
        "Alt+F4" => "Alt+F4 closes the app.",
        "Left" or "Right" or "Up" or "Down" or "Shift+Left" or "Shift+Right" or "Shift+Up" or "Shift+Down"
            => "Arrow keys nudge the selection or turn pages.",
        _ => null,
    };

    public static bool IsModifier(VirtualKey k) => k is VirtualKey.Control or VirtualKey.LeftControl or VirtualKey.RightControl
        or VirtualKey.Shift or VirtualKey.LeftShift or VirtualKey.RightShift
        or VirtualKey.Menu or VirtualKey.LeftMenu or VirtualKey.RightMenu
        or VirtualKey.LeftWindows or VirtualKey.RightWindows or VirtualKey.CapitalLock;

    public static string KeyName(VirtualKey k) => (int)k switch
    {
        186 => ";",
        187 => "=",
        188 => ",",
        189 => "-",
        190 => ".",
        191 => "/",
        192 => "`",
        219 => "[",
        220 => "\\",
        221 => "]",
        222 => "'",
        107 => "=", // numpad +
        109 => "-", // numpad -
        >= 48 and <= 57 => ((int)k - 48).ToString(),
        _ => k.ToString(),
    };

    /// <summary>Turn "Ctrl+F9" back into a virtual key and RegisterHotKey modifier flags. Null when the key has no name we know.</summary>
    public static (uint Modifiers, uint Key)? ToHotKey(string combo)
    {
        uint mods = 0;
        string key = combo;
        foreach (var (name, flag) in new[] { ("Ctrl+", 0x2u), ("Alt+", 0x1u), ("Shift+", 0x4u) })
        {
            if (key.Length > name.Length && key.StartsWith(name, StringComparison.Ordinal)) { mods |= flag; key = key[name.Length..]; }
        }
        for (int vk = 8; vk < 255; vk++)
        {
            if (KeyName((VirtualKey)vk) == key) return (mods, (uint)vk);
        }
        return null;
    }

    public static string Combo(VirtualKey key, bool ctrl, bool shift, bool alt)
    {
        var parts = new List<string>(4);
        if (ctrl) parts.Add("Ctrl");
        if (alt) parts.Add("Alt");
        if (shift) parts.Add("Shift");
        parts.Add(KeyName(key));
        return string.Join("+", parts);
    }

    public static string Pretty(string combo) => combo
        .Replace("Back", "Backspace")
        .Replace("PageUp", "PgUp")
        .Replace("PageDown", "PgDn")
        .Replace("Delete", "Del")
        .Replace("Shift+/", "?");
}
