using System.Text.Json.Serialization;
using Windows.UI;

namespace LessonBoardWinUI.Models;

public enum ToolType
{
    Select,
    Pan,
    Pen,
    Highlighter,
    Eraser,
    Line,
    Arrow,
    DoubleArrow,
    Rect,
    Ellipse,
    Callout,
    Text,
    Sticky,
    Badge,
    Laser,
    Spotlight,
}

public enum BoardBackground
{
    White,
    Cream,
    DotGrid,
    SquareGrid,
    Lined,
    Dark,
    Chalk,
}

public enum StickyTheme
{
    Yellow,
    Mint,
    Sky,
    Rose,
    Lavender,
}

public enum PdfLayoutMode
{
    Single,
    Spread,
    Book,
}

public enum ThemeChoice
{
    System,
    Light,
    Dark,
}

public enum EncoderChoice
{
    Auto,
    Cpu,
}

public enum WebcamCorner
{
    BottomRight,
    BottomLeft,
    TopRight,
    TopLeft,
}

public enum WebcamShape
{
    Circle,
    Rounded,
}

/// <summary>What the video shows. Saved as a number, so only add new values at the end.</summary>
public enum CaptureMode
{
    StudioCanvas,
    FullScreen,
    Window,
    FollowCursor,
}

public enum ResolutionPreset
{
    Hd720p,
    FullHd1080p,
    Qhd1440p,
    Uhd4K,
}

public enum QualityPreset
{
    Lite,
    Balanced,
    High,
}

public enum LowerThirdPosition
{
    BottomLeft,
    BottomCenter,
    TopLeft,
}

public static class StudioConstants
{
    public const float StageWidth = 1920f;
    public const float StageHeight = 1080f;

    public static readonly string[] ColorSwatches =
    [
        "#EF4444", // Red
        "#F97316", // Orange
        "#EAB308", // Yellow
        "#22C55E", // Green
        "#06B6D4", // Cyan
        "#3B82F6", // Blue
        "#8B5CF6", // Violet
        "#EC4899", // Pink
        "#0F172A", // Slate
        "#FFFFFF", // White
    ];

    public static (int Width, int Height, string Label) GetResolutionSpec(ResolutionPreset preset) => preset switch
    {
        ResolutionPreset.Hd720p => (1280, 720, "720p HD (Lite)"),
        ResolutionPreset.FullHd1080p => (1920, 1080, "1080p Full HD (YouTube)"),
        ResolutionPreset.Qhd1440p => (2560, 1440, "1440p 2K QHD"),
        ResolutionPreset.Uhd4K => (3840, 2160, "2160p 4K Ultra"),
        _ => (1920, 1080, "1080p Full HD"),
    };

    public static (Color Bg, Color Header, Color Border, Color Text) GetStickyColors(StickyTheme theme) => theme switch
    {
        StickyTheme.Mint => (ParseHex("#D1FAE5"), ParseHex("#6EE7B7"), ParseHex("#10B981"), ParseHex("#064E3B")),
        StickyTheme.Sky => (ParseHex("#E0F2FE"), ParseHex("#7DD3FC"), ParseHex("#0284C7"), ParseHex("#0C4A6E")),
        StickyTheme.Rose => (ParseHex("#FFE4E6"), ParseHex("#FDA4AF"), ParseHex("#E11D48"), ParseHex("#4C0519")),
        StickyTheme.Lavender => (ParseHex("#EDE9FE"), ParseHex("#C4B5FD"), ParseHex("#7C3AED"), ParseHex("#2E1065")),
        _ => (ParseHex("#FEF3C7"), ParseHex("#FDE047"), ParseHex("#EAB308"), ParseHex("#422006")),
    };

    public static Color ParseHex(string hex, byte alpha = 255)
    {
        if (string.IsNullOrWhiteSpace(hex)) return Color.FromArgb(alpha, 239, 68, 68);
        hex = hex.Trim().TrimStart('#');
        if (hex.Length == 6)
        {
            byte r = Convert.ToByte(hex[..2], 16);
            byte g = Convert.ToByte(hex[2..4], 16);
            byte b = Convert.ToByte(hex[4..6], 16);
            return Color.FromArgb(alpha, r, g, b);
        }
        if (hex.Length == 8)
        {
            byte a = Convert.ToByte(hex[..2], 16);
            byte r = Convert.ToByte(hex[2..4], 16);
            byte g = Convert.ToByte(hex[4..6], 16);
            byte b = Convert.ToByte(hex[6..8], 16);
            return Color.FromArgb(a, r, g, b);
        }
        return Color.FromArgb(alpha, 239, 68, 68);
    }

    public static string ToHex(Color c) => $"#{c.R:X2}{c.G:X2}{c.B:X2}";
}

public record struct StagePoint(float X, float Y);

[JsonPolymorphic(TypeDiscriminatorPropertyName = "$type")]
[JsonDerivedType(typeof(StrokeItem), "stroke")]
[JsonDerivedType(typeof(ShapeItem), "shape")]
[JsonDerivedType(typeof(TextItem), "text")]
[JsonDerivedType(typeof(StickyNoteItem), "sticky")]
[JsonDerivedType(typeof(BadgeItem), "badge")]
[JsonDerivedType(typeof(ImageItem), "image")]
public abstract class AnnotationItem
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public abstract AnnotationItem Clone();
}

public sealed class StrokeItem : AnnotationItem
{
    public bool IsHighlighter { get; set; }
    public List<StagePoint> Points { get; set; } = [];
    public string ColorHex { get; set; } = "#EF4444";
    public float Width { get; set; } = 5f;
    public float Opacity { get; set; } = 1f;

    public override AnnotationItem Clone() => new StrokeItem
    {
        Id = Id,
        IsHighlighter = IsHighlighter,
        Points = [.. Points],
        ColorHex = ColorHex,
        Width = Width,
        Opacity = Opacity,
    };
}

public sealed class ShapeItem : AnnotationItem
{
    public ToolType ShapeKind { get; set; } = ToolType.Arrow;
    public float X1 { get; set; }
    public float Y1 { get; set; }
    public float X2 { get; set; }
    public float Y2 { get; set; }
    public string StrokeColorHex { get; set; } = "#EF4444";
    public string FillColorHex { get; set; } = "#3B82F6";
    public float FillOpacity { get; set; } = 0.15f;
    public float StrokeWidth { get; set; } = 5f;
    public bool Dashed { get; set; }

    public override AnnotationItem Clone() => new ShapeItem
    {
        Id = Id,
        ShapeKind = ShapeKind,
        X1 = X1,
        Y1 = Y1,
        X2 = X2,
        Y2 = Y2,
        StrokeColorHex = StrokeColorHex,
        FillColorHex = FillColorHex,
        FillOpacity = FillOpacity,
        StrokeWidth = StrokeWidth,
        Dashed = Dashed,
    };
}

public sealed class TextItem : AnnotationItem
{
    public float X { get; set; }
    public float Y { get; set; }
    public float Width { get; set; } = 360f;
    public string Text { get; set; } = "Lesson Note";
    public float FontSize { get; set; } = 34f;
    public string FontFamily { get; set; } = "Segoe UI";
    public bool Bold { get; set; } = true;
    public string ColorHex { get; set; } = "#0F172A";
    public bool BgEnabled { get; set; }
    public string BgColorHex { get; set; } = "#FEF08A";

    public override AnnotationItem Clone() => new TextItem
    {
        Id = Id,
        X = X,
        Y = Y,
        Width = Width,
        Text = Text,
        FontSize = FontSize,
        FontFamily = FontFamily,
        Bold = Bold,
        ColorHex = ColorHex,
        BgEnabled = BgEnabled,
        BgColorHex = BgColorHex,
    };
}

public sealed class StickyNoteItem : AnnotationItem
{
    public float X { get; set; }
    public float Y { get; set; }
    public float Width { get; set; } = 300f;
    public float Height { get; set; } = 210f;
    public string Title { get; set; } = "Grammar Tip";
    public string Text { get; set; } = "Key rule or example...";
    public StickyTheme Theme { get; set; } = StickyTheme.Yellow;

    public override AnnotationItem Clone() => new StickyNoteItem
    {
        Id = Id,
        X = X,
        Y = Y,
        Width = Width,
        Height = Height,
        Title = Title,
        Text = Text,
        Theme = Theme,
    };
}

public sealed class BadgeItem : AnnotationItem
{
    public float X { get; set; }
    public float Y { get; set; }
    public int Number { get; set; } = 1;
    public string ColorHex { get; set; } = "#EF4444";
    public float Radius { get; set; } = 26f;

    public override AnnotationItem Clone() => new BadgeItem
    {
        Id = Id,
        X = X,
        Y = Y,
        Number = Number,
        ColorHex = ColorHex,
        Radius = Radius,
    };
}

public sealed class ImageItem : AnnotationItem
{
    public float X { get; set; }
    public float Y { get; set; }
    public float Width { get; set; } = 480f;
    public float Height { get; set; } = 320f;
    public string ImageKey { get; set; } = string.Empty;
    public string Base64Png { get; set; } = string.Empty;

    public override AnnotationItem Clone() => new ImageItem
    {
        Id = Id,
        X = X,
        Y = Y,
        Width = Width,
        Height = Height,
        ImageKey = ImageKey,
        Base64Png = Base64Png,
    };
}

public sealed class LessonPage
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string Kind { get; set; } = "blank"; // "blank" | "pdf"
    public string Label { get; set; } = "Board 1";
    /// <summary>Which loaded PDF this page shows (null = first PDF, for older lesson files).</summary>
    public string? PdfId { get; set; }
    public int? PdfPageNumber { get; set; }
    /// <summary>Second page when two PDF pages are shown side by side.</summary>
    public int? PdfPageNumber2 { get; set; }
    public BoardBackground Background { get; set; } = BoardBackground.DotGrid;
    public List<AnnotationItem> Items { get; set; } = [];
    public string SpeakerNotes { get; set; } = string.Empty;

    [JsonIgnore]
    public List<List<AnnotationItem>> History { get; set; } = [[]];

    [JsonIgnore]
    public int HistoryIndex { get; set; }

    public void PushHistory()
    {
        if (HistoryIndex < History.Count - 1)
        {
            History.RemoveRange(HistoryIndex + 1, History.Count - HistoryIndex - 1);
        }
        History.Add(Items.Select(i => i.Clone()).ToList());
        if (History.Count > 80)
        {
            History.RemoveAt(0);
        }
        HistoryIndex = History.Count - 1;
    }

    [JsonIgnore]
    public bool IsPdf => Kind == "pdf" && PdfPageNumber is not null;

    [JsonIgnore]
    public bool HasContent => Items.Count > 0 || !string.IsNullOrWhiteSpace(SpeakerNotes);

    public void ResetHistory()
    {
        History = [Items.Select(i => i.Clone()).ToList()];
        HistoryIndex = 0;
    }

    public LessonPage Duplicate()
    {
        var p = new LessonPage
        {
            Kind = Kind,
            Label = Label + " (copy)",
            PdfId = PdfId,
            PdfPageNumber = PdfPageNumber,
            PdfPageNumber2 = PdfPageNumber2,
            Background = Background,
            SpeakerNotes = SpeakerNotes,
            Items = Items.Select(i =>
            {
                var c = i.Clone();
                c.Id = Guid.NewGuid().ToString("N");
                return c;
            }).ToList(),
        };
        p.ResetHistory();
        return p;
    }

    [JsonIgnore]
    public bool CanUndo => HistoryIndex > 0;

    [JsonIgnore]
    public bool CanRedo => HistoryIndex < History.Count - 1;

    public void Undo()
    {
        if (!CanUndo) return;
        HistoryIndex--;
        Items = History[HistoryIndex].Select(i => i.Clone()).ToList();
    }

    public void Redo()
    {
        if (!CanRedo) return;
        HistoryIndex++;
        Items = History[HistoryIndex].Select(i => i.Clone()).ToList();
    }
}

public sealed class ToolStyle
{
    public string ColorHex { get; set; } = "#EF4444";
    public string FillColorHex { get; set; } = "#3B82F6";
    public float FillOpacity { get; set; } = 0.15f;
    public float StrokeWidth { get; set; } = 5f;
    public float HighlighterWidth { get; set; } = 32f;
    public bool Dashed { get; set; }
    public float FontSize { get; set; } = 34f;
    public string FontFamily { get; set; } = "Segoe UI";
    public bool Bold { get; set; } = true;
    public bool TextBgEnabled { get; set; }
    public string TextBgColorHex { get; set; } = "#FEF08A";
    public StickyTheme StickyTheme { get; set; } = StickyTheme.Yellow;
    public string LaserColorHex { get; set; } = "#EF4444";
}

public sealed class AppSettings
{
    public ThemeChoice Theme { get; set; } = ThemeChoice.System;
    public PdfLayoutMode PdfLayout { get; set; } = PdfLayoutMode.Single;
    public BoardBackground DefaultBackground { get; set; } = BoardBackground.DotGrid;
    public bool ShowPages { get; set; } = true;
    public bool ShowDrawer { get; set; } = true;
    public ToolStyle Style { get; set; } = new();
    public RecordingSettings Recording { get; set; } = new();
    public ScriptSettings Script { get; set; } = new();
    public WebcamSettings Webcam { get; set; } = new();
    public Dictionary<string, List<string>> Shortcuts { get; set; } = [];
    public List<string> RecentFiles { get; set; } = [];
}

public sealed class ScriptSettings
{
    public const double MinSpeed = 2, MaxSpeed = 60;

    public bool AutoScroll { get; set; }
    /// <summary>Lines per minute, so the pace stays the same when the text size changes.</summary>
    public double LinesPerMinute { get; set; } = 14;
    public bool StartWithRecording { get; set; } = true;
    public double FontSize { get; set; } = 16;
}

public sealed class RecordingSettings
{
    public CaptureMode Mode { get; set; } = CaptureMode.StudioCanvas;
    /// <summary>Show the source picker every time Record is pressed.</summary>
    public bool AskSource { get; set; } = true;
    /// <summary>Last chosen screen, e.g. \\.\DISPLAY1.</summary>
    public string ScreenDevice { get; set; } = string.Empty;
    /// <summary>Follow the pointer on the board itself instead of on a screen.</summary>
    public bool FollowBoard { get; set; } = true;
    public double FollowZoom { get; set; } = 2.0;
    [JsonIgnore]
    public bool RecordsBoard => Mode == CaptureMode.StudioCanvas || (Mode == CaptureMode.FollowCursor && FollowBoard);
    /// <summary>Screen recordings leave out this app's own window, so the script stays private.</summary>
    public bool HideStudio { get; set; } = true;
    public ResolutionPreset Resolution { get; set; } = ResolutionPreset.FullHd1080p;
    public int Fps { get; set; } = 30;
    public QualityPreset Quality { get; set; } = QualityPreset.High;
    public bool Countdown { get; set; } = true;
    public bool MicEnabled { get; set; } = true;
    public string MicDeviceName { get; set; } = string.Empty;
    public bool ShowClickRipples { get; set; } = true;
    public bool ShowCursorInStudio { get; set; } = true;
    public EncoderChoice Encoder { get; set; } = EncoderChoice.Auto;
    public string OutputFolder { get; set; } = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.MyVideos),
        "LessonBoard");
}

public sealed class WebcamSettings
{
    public bool Enabled { get; set; }
    public string DeviceId { get; set; } = string.Empty;
    public WebcamCorner Corner { get; set; } = WebcamCorner.BottomRight;
    public WebcamShape Shape { get; set; } = WebcamShape.Circle;
    /// <summary>Bubble size as a fraction of stage height (0.15 – 0.45).</summary>
    public float Size { get; set; } = 0.26f;
    public bool Mirror { get; set; } = true;
}

public sealed class LowerThirdConfig
{
    public bool Visible { get; set; }
    public string Title { get; set; } = "Present Simple Tense";
    public string Subtitle { get; set; } = "Lesson 1 · Step-by-Step Guide";
    public string AccentHex { get; set; } = "#3B82F6";
    public LowerThirdPosition Position { get; set; } = LowerThirdPosition.BottomLeft;
}

public sealed class CurtainState
{
    public bool Enabled { get; set; }
    public float PositionY { get; set; } = 0.52f;
    public bool FromTop { get; set; }
}

public sealed class CameraTransform
{
    public float Zoom { get; set; } = 1f;
    public float PanX { get; set; }
    public float PanY { get; set; }
}

public static class ItemTransform
{
    /// <summary>Scale an annotation by <paramref name="k"/> then translate by (dx, dy).</summary>
    public static void Apply(AnnotationItem item, float k, float dx, float dy)
    {
        float X(float v) => v * k + dx;
        float Y(float v) => v * k + dy;
        switch (item)
        {
            case StrokeItem s:
                for (int i = 0; i < s.Points.Count; i++) s.Points[i] = new StagePoint(X(s.Points[i].X), Y(s.Points[i].Y));
                s.Width = MathF.Max(1f, s.Width * k);
                break;
            case ShapeItem sh:
                sh.X1 = X(sh.X1); sh.Y1 = Y(sh.Y1); sh.X2 = X(sh.X2); sh.Y2 = Y(sh.Y2);
                sh.StrokeWidth = MathF.Max(1f, sh.StrokeWidth * k);
                break;
            case TextItem t:
                t.X = X(t.X); t.Y = Y(t.Y); t.Width *= k; t.FontSize = MathF.Max(8f, t.FontSize * k);
                break;
            case StickyNoteItem n:
                n.X = X(n.X); n.Y = Y(n.Y); n.Width = MathF.Max(120f, n.Width * k); n.Height = MathF.Max(90f, n.Height * k);
                break;
            case BadgeItem b:
                b.X = X(b.X); b.Y = Y(b.Y); b.Radius = Math.Clamp(b.Radius * k, 12f, 64f);
                break;
            case ImageItem img:
                img.X = X(img.X); img.Y = Y(img.Y); img.Width *= k; img.Height *= k;
                break;
        }
    }

    public static (float X, float Y) Center(AnnotationItem item) => item switch
    {
        StrokeItem s when s.Points.Count > 0 => (s.Points.Average(p => p.X), s.Points.Average(p => p.Y)),
        ShapeItem sh => ((sh.X1 + sh.X2) / 2f, (sh.Y1 + sh.Y2) / 2f),
        TextItem t => (t.X + t.Width / 2f, t.Y),
        StickyNoteItem n => (n.X + n.Width / 2f, n.Y + n.Height / 2f),
        BadgeItem b => (b.X, b.Y),
        ImageItem i => (i.X + i.Width / 2f, i.Y + i.Height / 2f),
        _ => (0f, 0f),
    };
}

public record struct LaserTrailPoint(float X, float Y, long TimestampMs);
public record struct ClickRipple(float X, float Y, long TimestampMs, string ColorHex);

public sealed class RecordedClip
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string FileName { get; set; } = string.Empty;
    public string FilePath { get; set; } = string.Empty;
    public TimeSpan Duration { get; set; }
    public long SizeBytes { get; set; }
    public string Resolution { get; set; } = "1920x1080";
    public int Fps { get; set; } = 30;
    public DateTime CreatedAt { get; set; } = DateTime.Now;
}
