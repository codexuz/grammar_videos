using System.Numerics;
using LessonBoardWinUI.Models;
using Microsoft.Graphics.Canvas;
using Microsoft.Graphics.Canvas.Brushes;
using Microsoft.Graphics.Canvas.Geometry;
using Microsoft.Graphics.Canvas.Text;
using Microsoft.UI.Text;
using Windows.Foundation;
using Windows.UI;

namespace LessonBoardWinUI.Services;

/// <summary>
/// Newest camera picture as plain BGRA bytes. The lock only ever covers a memory copy:
/// touching Direct2D while holding it can deadlock with a thread that is busy drawing.
/// </summary>
public sealed class WebcamFeed
{
    private readonly object _gate = new();
    private byte[]? _pixels;
    private int _width, _height;
    private long _version;

    public void Publish(int width, int height, Action<byte[]> fill)
    {
        lock (_gate)
        {
            int len = width * height * 4;
            if (_pixels is null || _pixels.Length != len) _pixels = new byte[len];
            fill(_pixels);
            (_width, _height) = (width, height);
            _version++;
        }
    }

    public void Clear()
    {
        lock (_gate)
        {
            _pixels = null;
            _version++;
        }
    }

    /// <summary>Copy out the picture if it is newer than <paramref name="seen"/>. Width 0 means the camera is off or still starting.</summary>
    public bool TryRead(ref long seen, ref byte[] buffer, out int width, out int height)
    {
        lock (_gate)
        {
            (width, height) = _pixels is null ? (0, 0) : (_width, _height);
            if (_version == seen) return false;
            seen = _version;
            if (_pixels is null) return true;
            if (buffer.Length != _pixels.Length) buffer = new byte[_pixels.Length];
            _pixels.CopyTo(buffer, 0);
            return true;
        }
    }
}

/// <summary>The camera picture as a bitmap. Each drawing thread keeps its own, on its own device.</summary>
public sealed class WebcamPicture : IDisposable
{
    private CanvasBitmap? _bitmap;
    private CanvasDevice? _device;
    private byte[] _buffer = [];
    private long _seen;

    public CanvasBitmap? Update(CanvasDevice device, WebcamFeed feed)
    {
        if (!ReferenceEquals(device, _device))
        {
            Dispose();
            _device = device;
            _seen = -1;
        }
        if (!feed.TryRead(ref _seen, ref _buffer, out int w, out int h)) return _bitmap;
        if (w == 0 || _bitmap is null || _bitmap.SizeInPixels.Width != w || _bitmap.SizeInPixels.Height != h)
        {
            _bitmap?.Dispose();
            _bitmap = w == 0 ? null : CanvasBitmap.CreateFromBytes(device, _buffer, w, h, Windows.Graphics.DirectX.DirectXPixelFormat.B8G8R8A8UIntNormalized, 96f);
        }
        else
        {
            _bitmap.SetPixelBytes(_buffer);
        }
        return _bitmap;
    }

    public void Dispose()
    {
        _bitmap?.Dispose();
        _bitmap = null;
    }
}

public sealed record RenderContext
{
    public required BoardBackground Background { get; init; }
    public CanvasBitmap? PdfBitmap { get; init; }
    public CanvasBitmap? PdfBitmap2 { get; init; }
    /// <summary>Page sizes (any unit) so layout is stable before bitmaps load.</summary>
    public Size PdfSize1 { get; init; }
    public Size? PdfSize2 { get; init; }
    public bool IsPdf { get; init; }
    /// <summary>Camera picture on the device being drawn with; null while the camera starts.</summary>
    public CanvasBitmap? Webcam { get; init; }
    public WebcamSettings? WebcamOptions { get; init; }
    public required IReadOnlyList<AnnotationItem> Items { get; init; }
    public AnnotationItem? DraftItem { get; init; }
    public string? SelectedId { get; init; }
    public string? EditingId { get; init; }
    public required CameraTransform Camera { get; init; }
    public required IReadOnlyDictionary<string, CanvasBitmap> ImageCache { get; init; }
    public required IReadOnlyList<LaserTrailPoint> LaserTrail { get; init; }
    public required string LaserColorHex { get; init; }
    public bool SpotlightActive { get; init; }
    public StagePoint? PointerStagePos { get; init; }
    public required IReadOnlyList<ClickRipple> ClickRipples { get; init; }
    public required CurtainState Curtain { get; init; }
    public required LowerThirdConfig LowerThird { get; init; }
    public bool ShowClickRipples { get; init; }
    public bool ShowCursorInStudio { get; init; }
    public bool IsExportFrame { get; init; }
    /// <summary>Part of the stage to fill the video with (cursor tracking). Null shows all of it.</summary>
    public Rect? View { get; init; }
    public long NowMs { get; init; }
}

public static class Win2DStudioRenderer
{
    private static readonly CanvasStrokeStyle RoundStroke = new()
    {
        StartCap = CanvasCapStyle.Round,
        EndCap = CanvasCapStyle.Round,
        LineJoin = CanvasLineJoin.Round,
    };

    private static readonly CanvasStrokeStyle SquareStroke = new()
    {
        StartCap = CanvasCapStyle.Square,
        EndCap = CanvasCapStyle.Square,
        LineJoin = CanvasLineJoin.Round,
    };

    private static readonly CanvasStrokeStyle DashedStroke = new()
    {
        StartCap = CanvasCapStyle.Round,
        EndCap = CanvasCapStyle.Round,
        LineJoin = CanvasLineJoin.Round,
        DashStyle = CanvasDashStyle.Dash,
    };

    public static void Render(
        CanvasDrawingSession ds,
        ICanvasResourceCreator creator,
        float targetWidth,
        float targetHeight,
        RenderContext ctx)
    {
        if (targetWidth <= 0 || targetHeight <= 0) return;

        ds.Antialiasing = CanvasAntialiasing.Antialiased;
        ds.TextAntialiasing = CanvasTextAntialiasing.Grayscale;

        float sx = targetWidth / StudioConstants.StageWidth;
        float sy = targetHeight / StudioConstants.StageHeight;
        var frameTransform = Matrix3x2.CreateScale(sx, sy);
        var baseTransform = ctx.View is Rect view
            ? Matrix3x2.CreateTranslation(-(float)view.X, -(float)view.Y)
                * Matrix3x2.CreateScale((float)(StudioConstants.StageWidth / view.Width), (float)(StudioConstants.StageHeight / view.Height))
                * frameTransform
            : frameTransform;
        ds.Transform = baseTransform;

        // 1. Board background
        DrawBoardBackground(ds, ctx.Background);

        // 2. World-space camera transform (zoom + pan around center)
        var camMatrix =
            Matrix3x2.CreateTranslation(-StudioConstants.StageWidth / 2f, -StudioConstants.StageHeight / 2f) *
            Matrix3x2.CreateScale(ctx.Camera.Zoom) *
            Matrix3x2.CreateTranslation(
                StudioConstants.StageWidth / 2f + ctx.Camera.PanX,
                StudioConstants.StageHeight / 2f + ctx.Camera.PanY);

        ds.Transform = camMatrix * baseTransform;

        // 2a. Fitted PDF page(s) — one page, or a two-page spread
        if (ctx.IsPdf)
        {
            var (r1, r2) = GetPdfRects(ctx.PdfSize1, ctx.PdfSize2);
            DrawPaper(ds, ctx.PdfBitmap, r1);
            if (r2 is Rect rr) DrawPaper(ds, ctx.PdfBitmap2, rr);
        }

        // 2b. Annotations
        foreach (var item in ctx.Items)
        {
            if (!ctx.IsExportFrame && item is TextItem && item.Id == ctx.EditingId) continue;
            DrawAnnotation(ds, creator, item, ctx.ImageCache);
        }
        if (ctx.DraftItem is not null)
        {
            DrawAnnotation(ds, creator, ctx.DraftItem, ctx.ImageCache);
        }

        // 2c. Selection outline (editor only — never baked into recorded video!)
        if (!ctx.IsExportFrame && !string.IsNullOrEmpty(ctx.SelectedId) && ctx.SelectedId != ctx.EditingId)
        {
            var sel = ctx.Items.FirstOrDefault(i => i.Id == ctx.SelectedId);
            if (sel is not null)
            {
                DrawSelectionBox(ds, sel);
            }
        }

        // 3. Stage-space Presenter Overlays
        ds.Transform = baseTransform;

        if (ctx.Curtain.Enabled)
        {
            DrawRevealCurtain(ds, ctx.Curtain);
        }

        if (ctx.SpotlightActive && ctx.PointerStagePos is StagePoint sp)
        {
            DrawSpotlight(ds, creator, sp);
        }

        if (ctx.LaserTrail.Count > 0)
        {
            DrawLaserTrail(ds, ctx.LaserTrail, ctx.LaserColorHex, ctx.NowMs);
        }

        if (ctx.ShowClickRipples && ctx.ClickRipples.Count > 0)
        {
            DrawClickRipples(ds, ctx.ClickRipples, ctx.NowMs);
        }

        // Presenter pointer dot in recorded video
        if (ctx.IsExportFrame && ctx.ShowCursorInStudio && ctx.PointerStagePos is StagePoint ptr && !ctx.SpotlightActive)
        {
            ds.FillCircle(ptr.X, ptr.Y, 9f, Color.FromArgb(235, 255, 255, 255));
            ds.DrawCircle(ptr.X, ptr.Y, 9f, Color.FromArgb(255, 15, 23, 42), 3f);
        }

        // Camera and title belong to the video frame, so they stay put while the view moves.
        ds.Transform = frameTransform;

        // 4. Webcam picture-in-picture
        if (ctx.WebcamOptions is { Enabled: true } wopt)
        {
            DrawWebcam(ds, creator, ctx.Webcam, wopt);
        }

        // 5. YouTube Lower-Third Banner
        if (ctx.LowerThird.Visible)
        {
            DrawLowerThird(ds, creator, ctx.LowerThird);
        }
    }

    /// <summary>Camera bubble and lower-third title on top of a window / screen recording.</summary>
    public static void RenderPresenterOverlays(CanvasDrawingSession ds, ICanvasResourceCreator creator, float targetWidth, float targetHeight, RenderContext ctx)
    {
        ds.Transform = Matrix3x2.CreateScale(targetWidth / StudioConstants.StageWidth, targetHeight / StudioConstants.StageHeight);
        if (ctx.WebcamOptions is { Enabled: true } wopt) DrawWebcam(ds, creator, ctx.Webcam, wopt);
        if (ctx.LowerThird.Visible) DrawLowerThird(ds, creator, ctx.LowerThird);
    }

    private static void DrawBoardBackground(CanvasDrawingSession ds, BoardBackground bg)
    {
        Color fill = bg switch
        {
            BoardBackground.Cream => StudioConstants.ParseHex("#FAF6EE"),
            BoardBackground.Dark => StudioConstants.ParseHex("#0F172A"),
            BoardBackground.Chalk => StudioConstants.ParseHex("#133126"),
            BoardBackground.DotGrid => StudioConstants.ParseHex("#FCFDFF"),
            BoardBackground.SquareGrid => StudioConstants.ParseHex("#FCFDFF"),
            BoardBackground.Lined => StudioConstants.ParseHex("#FFFDF8"),
            _ => Color.FromArgb(255, 255, 255, 255),
        };
        ds.Clear(fill);

        if (bg == BoardBackground.DotGrid)
        {
            var dotColor = Color.FromArgb(72, 100, 116, 139);
            for (float x = 36f; x < StudioConstants.StageWidth; x += 36f)
            {
                for (float y = 36f; y < StudioConstants.StageHeight; y += 36f)
                {
                    ds.FillCircle(x, y, 2f, dotColor);
                }
            }
        }
        else if (bg == BoardBackground.SquareGrid)
        {
            var gridColor = Color.FromArgb(62, 148, 163, 184);
            for (float x = 40f; x < StudioConstants.StageWidth; x += 40f)
                ds.DrawLine(x, 0, x, StudioConstants.StageHeight, gridColor, 1f);
            for (float y = 40f; y < StudioConstants.StageHeight; y += 40f)
                ds.DrawLine(0, y, StudioConstants.StageWidth, y, gridColor, 1f);
        }
        else if (bg == BoardBackground.Lined)
        {
            var ruleColor = Color.FromArgb(46, 59, 130, 246);
            for (float y = 90f; y < StudioConstants.StageHeight; y += 52f)
                ds.DrawLine(0, y, StudioConstants.StageWidth, y, ruleColor, 1.5f);
            ds.DrawLine(140f, 0, 140f, StudioConstants.StageHeight, Color.FromArgb(95, 239, 68, 68), 2f);
        }
    }

    /// <summary>
    /// Stage rectangles for one page, or two pages side by side with a small gutter.
    /// Shared by the renderer and by the page split/merge code so annotations line up.
    /// </summary>
    public static (Rect First, Rect? Second) GetPdfRects(Size s1, Size? s2)
    {
        const float pad = 28f;
        const float gutter = 18f;
        float availW = StudioConstants.StageWidth - pad * 2;
        float availH = StudioConstants.StageHeight - pad * 2;
        float w1 = (float)Math.Max(1, s1.Width), h1 = (float)Math.Max(1, s1.Height);

        if (s2 is not Size sz2)
        {
            float k = MathF.Min(availW / w1, availH / h1);
            float dw = w1 * k, dh = h1 * k;
            return (new Rect((StudioConstants.StageWidth - dw) / 2f, (StudioConstants.StageHeight - dh) / 2f, dw, dh), null);
        }

        float w2 = (float)Math.Max(1, sz2.Width), h2 = (float)Math.Max(1, sz2.Height);
        // Normalise both pages to the same height, then fit the pair.
        float a1 = w1 / h1, a2 = w2 / h2;
        float hFit = MathF.Min(availH, (availW - gutter) / (a1 + a2));
        float pw1 = a1 * hFit, pw2 = a2 * hFit;
        float total = pw1 + gutter + pw2;
        float x0 = (StudioConstants.StageWidth - total) / 2f;
        float y0 = (StudioConstants.StageHeight - hFit) / 2f;
        return (new Rect(x0, y0, pw1, hFit), new Rect(x0 + pw1 + gutter, y0, pw2, hFit));
    }

    private static void DrawPaper(CanvasDrawingSession ds, CanvasBitmap? bmp, Rect r)
    {
        float dx = (float)r.X, dy = (float)r.Y, dw = (float)r.Width, dh = (float)r.Height;
        ds.FillRectangle(dx + 6, dy + 8, dw, dh, Color.FromArgb(38, 15, 23, 42));
        ds.FillRectangle(dx, dy, dw, dh, Color.FromArgb(255, 255, 255, 255));
        if (bmp is null) return;
        try
        {
            ds.DrawImage(bmp, r, bmp.Bounds, 1f, CanvasImageInterpolation.HighQualityCubic);
        }
        catch (ObjectDisposedException)
        {
            // Page was evicted from the cache between snapshot and draw; next frame picks the new one.
        }
    }

    public static Rect GetWebcamRect(WebcamSettings opt)
    {
        float size = Math.Clamp(opt.Size, 0.12f, 0.5f) * StudioConstants.StageHeight;
        float w = opt.Shape == WebcamShape.Circle ? size : size * 16f / 9f;
        float h = size;
        const float m = 36f;
        float x = opt.Corner is WebcamCorner.BottomLeft or WebcamCorner.TopLeft ? m : StudioConstants.StageWidth - w - m;
        float y = opt.Corner is WebcamCorner.TopLeft or WebcamCorner.TopRight ? m : StudioConstants.StageHeight - h - m;
        return new Rect(x, y, w, h);
    }

    private static void DrawWebcam(CanvasDrawingSession ds, ICanvasResourceCreator creator, CanvasBitmap? bmp, WebcamSettings opt)
    {
        var r = GetWebcamRect(opt);
        float x = (float)r.X, y = (float)r.Y, w = (float)r.Width, h = (float)r.Height;
        bool circle = opt.Shape == WebcamShape.Circle;
        float radius = circle ? w / 2f : 22f;

        ds.FillRoundedRectangle(x + 4, y + 8, w, h, radius, radius, Color.FromArgb(80, 2, 6, 23));

        using var clip = CanvasGeometry.CreateRoundedRectangle(creator, x, y, w, h, radius, radius);
        using (ds.CreateLayer(1f, clip))
        {
            ds.FillRectangle(x, y, w, h, Color.FromArgb(255, 30, 41, 59));
            if (bmp is not null)
            {
                // Cover-fit: crop the camera image to the bubble's aspect ratio.
                double bw = bmp.Size.Width, bh = bmp.Size.Height;
                double target = w / h;
                Rect src = bw / bh > target
                    ? new Rect((bw - bh * target) / 2, 0, bh * target, bh)
                    : new Rect(0, (bh - bw / target) / 2, bw, bw / target);

                var old = ds.Transform;
                if (opt.Mirror)
                {
                    ds.Transform = Matrix3x2.CreateScale(-1f, 1f, new Vector2(x + w / 2f, y + h / 2f)) * old;
                }
                ds.DrawImage(bmp, new Rect(x, y, w, h), src, 1f, CanvasImageInterpolation.Linear);
                ds.Transform = old;
            }
            else
            {
                using var fmt = new CanvasTextFormat
                {
                    FontSize = 22f,
                    HorizontalAlignment = CanvasHorizontalAlignment.Center,
                    VerticalAlignment = CanvasVerticalAlignment.Center,
                };
                ds.DrawText("Camera starting…", new Rect(x, y, w, h), Color.FromArgb(200, 226, 232, 240), fmt);
            }
        }
        if (circle) ds.DrawCircle(x + w / 2f, y + h / 2f, w / 2f, Color.FromArgb(235, 255, 255, 255), 5f);
        else ds.DrawRoundedRectangle(x, y, w, h, radius, radius, Color.FromArgb(235, 255, 255, 255), 5f);
    }

    private static void DrawAnnotation(
        CanvasDrawingSession ds,
        ICanvasResourceCreator creator,
        AnnotationItem item,
        IReadOnlyDictionary<string, CanvasBitmap> imageCache)
    {
        switch (item)
        {
            case StrokeItem stroke:
                DrawStroke(ds, creator, stroke);
                break;
            case ShapeItem shape:
                DrawShape(ds, creator, shape);
                break;
            case TextItem txt:
                DrawTextItem(ds, creator, txt);
                break;
            case StickyNoteItem sticky:
                DrawStickyNote(ds, creator, sticky);
                break;
            case BadgeItem badge:
                DrawBadge(ds, badge);
                break;
            case ImageItem img:
                if (imageCache.TryGetValue(img.ImageKey, out var bmp))
                {
                    ds.FillRoundedRectangle(img.X + 4, img.Y + 6, img.Width, img.Height, 10, 10, Color.FromArgb(40, 15, 23, 42));
                    ds.DrawImage(bmp, new Rect(img.X, img.Y, img.Width, img.Height), bmp.Bounds, 1f, CanvasImageInterpolation.HighQualityCubic);
                }
                break;
        }
    }

    private static void DrawStroke(CanvasDrawingSession ds, ICanvasResourceCreator creator, StrokeItem item)
    {
        if (item.Points.Count == 0) return;
        byte alpha = (byte)Math.Clamp(MathF.Round(item.Opacity * 255f), 0, 255);
        var color = StudioConstants.ParseHex(item.ColorHex, alpha);

        if (item.Points.Count == 1)
        {
            ds.FillCircle(item.Points[0].X, item.Points[0].Y, item.Width / 2f, color);
            return;
        }

        using var pb = new CanvasPathBuilder(creator);
        pb.BeginFigure(item.Points[0].X, item.Points[0].Y);
        for (int i = 1; i < item.Points.Count - 1; i++)
        {
            float mx = (item.Points[i].X + item.Points[i + 1].X) / 2f;
            float my = (item.Points[i].Y + item.Points[i + 1].Y) / 2f;
            pb.AddQuadraticBezier(new Vector2(item.Points[i].X, item.Points[i].Y), new Vector2(mx, my));
        }
        var last = item.Points[^1];
        pb.AddLine(last.X, last.Y);
        pb.EndFigure(CanvasFigureLoop.Open);

        using var geo = CanvasGeometry.CreatePath(pb);
        ds.DrawGeometry(geo, color, item.Width, item.IsHighlighter ? SquareStroke : RoundStroke);
    }

    private static void DrawArrowHead(
        CanvasDrawingSession ds,
        ICanvasResourceCreator creator,
        float fromX,
        float fromY,
        float toX,
        float toY,
        float strokeWidth,
        Color color)
    {
        float angle = MathF.Atan2(toY - fromY, toX - fromX);
        float headLen = MathF.Max(18f, strokeWidth * 3.6f);

        using var pb = new CanvasPathBuilder(creator);
        pb.BeginFigure(toX, toY);
        pb.AddLine(
            toX - headLen * MathF.Cos(angle - MathF.PI / 6.5f),
            toY - headLen * MathF.Sin(angle - MathF.PI / 6.5f));
        pb.AddLine(
            toX - headLen * 0.72f * MathF.Cos(angle),
            toY - headLen * 0.72f * MathF.Sin(angle));
        pb.AddLine(
            toX - headLen * MathF.Cos(angle + MathF.PI / 6.5f),
            toY - headLen * MathF.Sin(angle + MathF.PI / 6.5f));
        pb.EndFigure(CanvasFigureLoop.Closed);

        using var geo = CanvasGeometry.CreatePath(pb);
        ds.FillGeometry(geo, color);
    }

    private static void DrawShape(CanvasDrawingSession ds, ICanvasResourceCreator creator, ShapeItem item)
    {
        var strokeColor = StudioConstants.ParseHex(item.StrokeColorHex);
        var style = item.Dashed ? DashedStroke : RoundStroke;
        byte fillAlpha = (byte)Math.Clamp(MathF.Round(item.FillOpacity * 255f), 0, 255);
        var fillColor = StudioConstants.ParseHex(item.FillColorHex, fillAlpha);

        float x = MathF.Min(item.X1, item.X2);
        float y = MathF.Min(item.Y1, item.Y2);
        float w = MathF.Abs(item.X2 - item.X1);
        float h = MathF.Abs(item.Y2 - item.Y1);

        if (item.ShapeKind is ToolType.Line or ToolType.Arrow or ToolType.DoubleArrow)
        {
            float angle = MathF.Atan2(item.Y2 - item.Y1, item.X2 - item.X1);
            float shrink = MathF.Max(8f, item.StrokeWidth * 1.8f);
            float sx = item.ShapeKind == ToolType.DoubleArrow ? item.X1 + MathF.Cos(angle) * shrink : item.X1;
            float sy = item.ShapeKind == ToolType.DoubleArrow ? item.Y1 + MathF.Sin(angle) * shrink : item.Y1;
            float ex = item.ShapeKind != ToolType.Line ? item.X2 - MathF.Cos(angle) * shrink : item.X2;
            float ey = item.ShapeKind != ToolType.Line ? item.Y2 - MathF.Sin(angle) * shrink : item.Y2;

            ds.DrawLine(sx, sy, ex, ey, strokeColor, item.StrokeWidth, style);
            if (item.ShapeKind is ToolType.Arrow or ToolType.DoubleArrow)
                DrawArrowHead(ds, creator, item.X1, item.Y1, item.X2, item.Y2, item.StrokeWidth, strokeColor);
            if (item.ShapeKind == ToolType.DoubleArrow)
                DrawArrowHead(ds, creator, item.X2, item.Y2, item.X1, item.Y1, item.StrokeWidth, strokeColor);
        }
        else if (item.ShapeKind == ToolType.Rect)
        {
            if (fillAlpha > 2)
                ds.FillRoundedRectangle(x, y, w, h, 10f, 10f, fillColor);
            ds.DrawRoundedRectangle(x, y, w, h, 10f, 10f, strokeColor, item.StrokeWidth, style);
        }
        else if (item.ShapeKind == ToolType.Ellipse)
        {
            float cx = x + w / 2f;
            float cy = y + h / 2f;
            float rx = MathF.Max(1f, w / 2f);
            float ry = MathF.Max(1f, h / 2f);
            if (fillAlpha > 2)
                ds.FillEllipse(cx, cy, rx, ry, fillColor);
            ds.DrawEllipse(cx, cy, rx, ry, strokeColor, item.StrokeWidth, style);
        }
        else if (item.ShapeKind == ToolType.Callout)
        {
            float tailH = MathF.Min(28f, MathF.Max(14f, h * 0.22f));
            float bodyH = MathF.Max(22f, h - tailH);
            float r = MathF.Min(16f, MathF.Min(w / 4f, bodyH / 4f));

            using var pb = new CanvasPathBuilder(creator);
            pb.BeginFigure(x + r, y);
            pb.AddLine(x + w - r, y);
            pb.AddQuadraticBezier(new Vector2(x + w, y), new Vector2(x + w, y + r));
            pb.AddLine(x + w, y + bodyH - r);
            pb.AddQuadraticBezier(new Vector2(x + w, y + bodyH), new Vector2(x + w - r, y + bodyH));
            pb.AddLine(x + MathF.Min(w * 0.38f, r + 48f), y + bodyH);
            pb.AddLine(x + MathF.Min(w * 0.2f, r + 14f), y + bodyH + tailH);
            pb.AddLine(x + MathF.Min(w * 0.24f, r + 24f), y + bodyH);
            pb.AddLine(x + r, y + bodyH);
            pb.AddQuadraticBezier(new Vector2(x, y + bodyH), new Vector2(x, y + bodyH - r));
            pb.AddLine(x, y + r);
            pb.AddQuadraticBezier(new Vector2(x, y), new Vector2(x + r, y));
            pb.EndFigure(CanvasFigureLoop.Closed);

            using var geo = CanvasGeometry.CreatePath(pb);
            if (fillAlpha > 2) ds.FillGeometry(geo, fillColor);
            ds.DrawGeometry(geo, strokeColor, item.StrokeWidth, style);
        }
    }

    private static void DrawTextItem(CanvasDrawingSession ds, ICanvasResourceCreator creator, TextItem item)
    {
        if (string.IsNullOrEmpty(item.Text)) return;

        using var layout = TextItemLayout.Create(creator, item);
        var (padX, padY) = TextItemLayout.Padding(item);
        var (boxW, boxH) = TextItemLayout.BoxSize(layout, item);

        if (item.BgEnabled)
        {
            ds.FillRoundedRectangle(item.X + 3, item.Y + 4, boxW, boxH, 10f, 10f, Color.FromArgb(40, 15, 23, 42));
            ds.FillRoundedRectangle(item.X, item.Y, boxW, boxH, 10f, 10f, StudioConstants.ParseHex(item.BgColorHex));
        }

        ds.DrawTextLayout(layout, item.X + padX, item.Y + padY, StudioConstants.ParseHex(item.ColorHex));
    }

    private static void DrawStickyNote(CanvasDrawingSession ds, ICanvasResourceCreator creator, StickyNoteItem item)
    {
        var (bg, header, border, textCol) = StudioConstants.GetStickyColors(item.Theme);
        float headerH = 40f;

        // Soft drop shadow
        ds.FillRoundedRectangle(item.X + 5, item.Y + 8, item.Width, item.Height, 14f, 14f, Color.FromArgb(52, 15, 23, 42));
        // Card body
        ds.FillRoundedRectangle(item.X, item.Y, item.Width, item.Height, 14f, 14f, bg);

        using var clipGeo = CanvasGeometry.CreateRoundedRectangle(creator, item.X, item.Y, item.Width, item.Height, 14f, 14f);
        using (ds.CreateLayer(1f, clipGeo))
        {
            ds.FillRectangle(item.X, item.Y, item.Width, headerH, header);

            using var titleFmt = new CanvasTextFormat
            {
                FontFamily = "Segoe UI",
                FontSize = 18f,
                FontWeight = FontWeights.Bold,
                VerticalAlignment = CanvasVerticalAlignment.Center,
            };
            ds.DrawText(item.Title ?? "Note", new Rect(item.X + 14, item.Y, item.Width - 28, headerH), textCol, titleFmt);

            using var bodyFmt = new CanvasTextFormat
            {
                FontFamily = "Segoe UI",
                FontSize = 21f,
                FontWeight = FontWeights.Normal,
                WordWrapping = CanvasWordWrapping.Wrap,
            };
            ds.DrawText(
                item.Text ?? string.Empty,
                new Rect(item.X + 14, item.Y + headerH + 10, item.Width - 28, MathF.Max(10, item.Height - headerH - 18)),
                textCol,
                bodyFmt);
        }

        ds.DrawRoundedRectangle(item.X, item.Y, item.Width, item.Height, 14f, 14f, border, 2.2f);
    }

    private static void DrawBadge(CanvasDrawingSession ds, BadgeItem item)
    {
        var fill = StudioConstants.ParseHex(item.ColorHex);
        ds.FillCircle(item.X + 2, item.Y + 4, item.Radius, Color.FromArgb(65, 15, 23, 42));
        ds.FillCircle(item.X, item.Y, item.Radius, fill);
        ds.DrawCircle(item.X, item.Y, item.Radius, Color.FromArgb(255, 255, 255, 255), 3.5f);

        using var fmt = new CanvasTextFormat
        {
            FontFamily = "Segoe UI",
            FontSize = item.Radius * 1.15f,
            FontWeight = FontWeights.ExtraBold,
            HorizontalAlignment = CanvasHorizontalAlignment.Center,
            VerticalAlignment = CanvasVerticalAlignment.Center,
        };
        ds.DrawText(
            item.Number.ToString(),
            new Rect(item.X - item.Radius, item.Y - item.Radius, item.Radius * 2, item.Radius * 2),
            Color.FromArgb(255, 255, 255, 255),
            fmt);
    }

    private static void DrawSelectionBox(CanvasDrawingSession ds, AnnotationItem item)
    {
        var b = HitTestHelper.GetBounds(item);
        var blue = StudioConstants.ParseHex("#3B82F6");
        ds.DrawRectangle(b, blue, 2.5f, DashedStroke);

        (double X, double Y)[] corners =
        [
            (b.Left, b.Top),
            (b.Right, b.Top),
            (b.Left, b.Bottom),
            (b.Right, b.Bottom),
        ];
        foreach (var (hx, hy) in corners)
        {
            ds.FillCircle((float)hx, (float)hy, 7f, Color.FromArgb(255, 255, 255, 255));
            ds.DrawCircle((float)hx, (float)hy, 7f, blue, 2.5f);
        }
    }

    private static void DrawRevealCurtain(CanvasDrawingSession ds, CurtainState curtain)
    {
        float splitY = Math.Clamp(curtain.PositionY, 0.04f, 0.96f) * StudioConstants.StageHeight;
        var dark = Color.FromArgb(245, 15, 23, 42);
        var accent = StudioConstants.ParseHex("#3B82F6");
        var grip = StudioConstants.ParseHex("#334155");

        if (curtain.FromTop)
        {
            ds.FillRectangle(0, 0, StudioConstants.StageWidth, splitY, dark);
            ds.FillRectangle(0, splitY - 5, StudioConstants.StageWidth, 5, accent);
            ds.FillRoundedRectangle(StudioConstants.StageWidth / 2f - 90f, splitY - 24f, 180f, 20f, 10f, 10f, grip);
        }
        else
        {
            ds.FillRectangle(0, splitY, StudioConstants.StageWidth, StudioConstants.StageHeight - splitY, dark);
            ds.FillRectangle(0, splitY, StudioConstants.StageWidth, 5, accent);
            ds.FillRoundedRectangle(StudioConstants.StageWidth / 2f - 90f, splitY + 8f, 180f, 20f, 10f, 10f, grip);
        }
    }

    private static void DrawSpotlight(CanvasDrawingSession ds, ICanvasResourceCreator creator, StagePoint pos)
    {
        float radius = 215f;
        var stops = new[]
        {
            new CanvasGradientStop { Position = 0f, Color = Color.FromArgb(0, 2, 6, 23) },
            new CanvasGradientStop { Position = 0.65f, Color = Color.FromArgb(28, 2, 6, 23) },
            new CanvasGradientStop { Position = 1f, Color = Color.FromArgb(196, 2, 6, 23) },
        };
        using var brush = new CanvasRadialGradientBrush(creator, stops)
        {
            Center = new Vector2(pos.X, pos.Y),
            RadiusX = radius * 1.15f,
            RadiusY = radius * 1.15f,
        };
        ds.FillRectangle(0, 0, StudioConstants.StageWidth, StudioConstants.StageHeight, brush);
        ds.DrawCircle(pos.X, pos.Y, radius * 0.9f, Color.FromArgb(95, 255, 255, 255), 3f);
    }

    private static void DrawLaserTrail(
        CanvasDrawingSession ds,
        IReadOnlyList<LaserTrailPoint> trail,
        string laserHex,
        long nowMs)
    {
        const float maxAge = 750f;
        var active = trail.Where(p => nowMs - p.TimestampMs < maxAge).ToList();
        if (active.Count == 0) return;

        for (int i = 1; i < active.Count; i++)
        {
            var p0 = active[i - 1];
            var p1 = active[i];
            float life = Math.Clamp(1f - (nowMs - p1.TimestampMs) / maxAge, 0f, 1f);
            byte a = (byte)(life * 220);
            var glowCol = StudioConstants.ParseHex(laserHex, (byte)(life * 90));
            var coreCol = StudioConstants.ParseHex(laserHex, a);
            ds.DrawLine(p0.X, p0.Y, p1.X, p1.Y, glowCol, MathF.Max(6f, life * 22f), RoundStroke);
            ds.DrawLine(p0.X, p0.Y, p1.X, p1.Y, coreCol, MathF.Max(2f, life * 10f), RoundStroke);
        }

        var head = active[^1];
        float headLife = Math.Clamp(1f - (nowMs - head.TimestampMs) / maxAge, 0f, 1f);
        ds.FillCircle(head.X, head.Y, 18f, StudioConstants.ParseHex(laserHex, (byte)(headLife * 90)));
        ds.FillCircle(head.X, head.Y, 11f, StudioConstants.ParseHex(laserHex, (byte)(headLife * 255)));
        ds.FillCircle(head.X, head.Y, 5f, Color.FromArgb((byte)(headLife * 255), 255, 255, 255));
    }

    private static void DrawClickRipples(CanvasDrawingSession ds, IReadOnlyList<ClickRipple> ripples, long nowMs)
    {
        const float dur = 480f;
        foreach (var r in ripples)
        {
            float progress = (nowMs - r.TimestampMs) / dur;
            if (progress < 0f || progress > 1f) continue;
            byte a = (byte)((1f - progress) * 190);
            var col = StudioConstants.ParseHex(r.ColorHex, a);
            ds.DrawCircle(r.X, r.Y, 10f + progress * 48f, col, 4f * (1f - progress * 0.5f));
        }
    }

    private static void DrawLowerThird(CanvasDrawingSession ds, ICanvasResourceCreator creator, LowerThirdConfig cfg)
    {
        if (string.IsNullOrWhiteSpace(cfg.Title) && string.IsNullOrWhiteSpace(cfg.Subtitle)) return;

        using var titleFmt = new CanvasTextFormat { FontFamily = "Segoe UI", FontSize = 30f, FontWeight = FontWeights.ExtraBold };
        using var subFmt = new CanvasTextFormat { FontFamily = "Segoe UI", FontSize = 20f, FontWeight = FontWeights.SemiBold };
        using var titleLayout = new CanvasTextLayout(creator, cfg.Title ?? string.Empty, titleFmt, 1400f, 80f);
        using var subLayout = new CanvasTextLayout(creator, cfg.Subtitle ?? string.Empty, subFmt, 1400f, 60f);

        bool hasSub = !string.IsNullOrWhiteSpace(cfg.Subtitle);
        float maxTextW = MathF.Max((float)titleLayout.LayoutBounds.Width, hasSub ? (float)subLayout.LayoutBounds.Width : 0f);
        float boxW = MathF.Min(StudioConstants.StageWidth - 120f, MathF.Max(310f, maxTextW + 76f));
        float boxH = hasSub ? 96f : 68f;

        float x = 52f;
        float y = StudioConstants.StageHeight - boxH - 44f;
        if (cfg.Position == LowerThirdPosition.BottomCenter)
            x = (StudioConstants.StageWidth - boxW) / 2f;
        else if (cfg.Position == LowerThirdPosition.TopLeft)
            y = 40f;

        ds.FillRoundedRectangle(x + 4, y + 8, boxW, boxH, 16f, 16f, Color.FromArgb(115, 2, 6, 23));
        ds.FillRoundedRectangle(x, y, boxW, boxH, 16f, 16f, Color.FromArgb(232, 15, 23, 42));
        ds.DrawRoundedRectangle(x, y, boxW, boxH, 16f, 16f, Color.FromArgb(42, 255, 255, 255), 1.5f);

        // Accent bar
        ds.FillRoundedRectangle(x + 14f, y + 14f, 7f, boxH - 28f, 4f, 4f, StudioConstants.ParseHex(cfg.AccentHex));

        ds.DrawTextLayout(titleLayout, x + 36f, y + (hasSub ? 14f : 16f), StudioConstants.ParseHex("#F8FAFC"));
        if (hasSub)
        {
            ds.DrawTextLayout(subLayout, x + 36f, y + 54f, StudioConstants.ParseHex("#CBD5E1"));
        }
    }
}
