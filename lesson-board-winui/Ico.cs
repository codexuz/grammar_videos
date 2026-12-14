using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Markup;
using Microsoft.UI.Xaml.Media;

namespace LessonBoardWinUI;

/// <summary>
/// One icon from Icons.xaml: &lt;local:Ico Kind="Pen" /&gt;. It takes the Foreground of
/// whatever it sits in, so buttons colour it for normal, active and disabled states.
/// </summary>
public sealed partial class Ico : Grid
{
    private readonly Viewbox _box = new() { Width = 18, Height = 18 };
    private readonly PathIcon _icon = new() { Width = 20, Height = 20 };
    private string _kind = string.Empty;

    public Ico()
    {
        HorizontalAlignment = HorizontalAlignment.Center;
        VerticalAlignment = VerticalAlignment.Center;
        IsHitTestVisible = false;
        _box.Child = _icon;
        Children.Add(_box);
    }

    public Ico(string kind, double size) : this()
    {
        Size = size;
        Kind = kind;
    }

    public string Kind
    {
        get => _kind;
        set
        {
            if (_kind == value) return;
            _kind = value;
            _icon.Data = GeometryOf(value);
        }
    }

    public double Size
    {
        get => _box.Width;
        set => _box.Width = _box.Height = value;
    }

    /// <summary>For places that want an IconElement, such as menu items.</summary>
    public static PathIcon Element(string kind) => new() { Data = GeometryOf(kind) };

    private static Geometry GeometryOf(string kind) =>
        (Geometry)XamlBindingHelper.ConvertValue(typeof(Geometry), (string)Application.Current.Resources["Ico" + kind]);
}
