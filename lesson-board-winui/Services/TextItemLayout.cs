using LessonBoardWinUI.Models;
using Microsoft.Graphics.Canvas;
using Microsoft.Graphics.Canvas.Text;
using Microsoft.UI.Text;

namespace LessonBoardWinUI.Services;

/// <summary>
/// The one place that decides how a text item is laid out. The renderer, hit-testing,
/// the selection box and the inline editor all use it, so text never jumps or re-wraps
/// when you finish typing.
/// </summary>
public static class TextItemLayout
{
    public const float MinWidth = 140f;

    public static float WrapWidth(TextItem item) => MathF.Max(MinWidth, item.Width);

    public static (float X, float Y) Padding(TextItem item) => item.BgEnabled ? (14f, 8f) : (4f, 2f);

    public static Windows.UI.Text.FontWeight Weight(TextItem item) => item.Bold ? FontWeights.Bold : FontWeights.Normal;

    /// <summary>Text boxes report line breaks as \r; everything else here expects \n.</summary>
    public static string NormalizeLines(string? text) => (text ?? string.Empty).Replace("\r\n", "\n").Replace('\r', '\n');

    public static CanvasTextLayout Create(ICanvasResourceCreator creator, TextItem item)
    {
        using var format = new CanvasTextFormat
        {
            FontFamily = item.FontFamily,
            FontSize = item.FontSize,
            FontWeight = Weight(item),
            WordWrapping = CanvasWordWrapping.Wrap,
        };
        string text = NormalizeLines(item.Text);
        return new CanvasTextLayout(creator, text.Length == 0 ? " " : text, format, WrapWidth(item), 4000f);
    }

    public static (float Width, float Height) BoxSize(CanvasTextLayout layout, TextItem item)
    {
        var (padX, padY) = Padding(item);
        var b = layout.LayoutBounds;
        return (MathF.Max((float)b.Width + padX * 2f, 44f), MathF.Max((float)b.Height, item.FontSize) + padY * 2f);
    }

    /// <summary>Size of the box on the board, measured with the real font.</summary>
    public static (float Width, float Height) Measure(TextItem item)
    {
        using var layout = Create(CanvasDevice.GetSharedDevice(), item);
        return BoxSize(layout, item);
    }

    /// <summary>Pull the wrap width in to the text you can see, so a resize handle starts where it is drawn.</summary>
    public static void SnapWidthToText(TextItem item)
    {
        using var layout = Create(CanvasDevice.GetSharedDevice(), item);
        item.Width = MathF.Min(WrapWidth(item), MathF.Max(MinWidth, MathF.Ceiling((float)layout.LayoutBounds.Width) + 1f));
    }
}
