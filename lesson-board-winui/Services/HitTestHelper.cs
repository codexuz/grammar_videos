using LessonBoardWinUI.Models;
using Windows.Foundation;

namespace LessonBoardWinUI.Services;

public enum ResizeHandle
{
    None,
    NW,
    NE,
    SW,
    SE,
}

public static class HitTestHelper
{
    public static Rect GetBounds(AnnotationItem item)
    {
        switch (item)
        {
            case StrokeItem stroke:
                if (stroke.Points.Count == 0) return new Rect(0, 0, 0, 0);
                float minX = float.MaxValue, minY = float.MaxValue, maxX = float.MinValue, maxY = float.MinValue;
                foreach (var p in stroke.Points)
                {
                    if (p.X < minX) minX = p.X;
                    if (p.Y < minY) minY = p.Y;
                    if (p.X > maxX) maxX = p.X;
                    if (p.Y > maxY) maxY = p.Y;
                }
                float pad = MathF.Max(10f, stroke.Width * 0.5f);
                return new Rect(minX - pad, minY - pad, MathF.Max(20f, maxX - minX + pad * 2), MathF.Max(20f, maxY - minY + pad * 2));

            case ShapeItem shape:
                float sx = MathF.Min(shape.X1, shape.X2);
                float sy = MathF.Min(shape.Y1, shape.Y2);
                float sw = MathF.Abs(shape.X2 - shape.X1);
                float sh = MathF.Abs(shape.Y2 - shape.Y1);
                float spad = MathF.Max(8f, shape.StrokeWidth);
                return new Rect(sx - spad, sy - spad, MathF.Max(24f, sw + spad * 2), MathF.Max(24f, sh + spad * 2));

            case TextItem txt:
                var lines = (string.IsNullOrEmpty(txt.Text) ? "A" : txt.Text).Split('\n');
                float lineH = txt.FontSize * 1.32f;
                float textW = lines.Max(l => l.Length * txt.FontSize * 0.56f);
                float padX = txt.BgEnabled ? 28f : 12f;
                float padY = txt.BgEnabled ? 18f : 8f;
                float estW = MathF.Min(MathF.Max(txt.Width, 60f), MathF.Max(60f, textW + padX));
                float estH = MathF.Max(lineH + padY, lines.Length * lineH + padY);
                return new Rect(txt.X, txt.Y, estW, estH);

            case StickyNoteItem sticky:
                return new Rect(sticky.X, sticky.Y, sticky.Width, sticky.Height);

            case ImageItem img:
                return new Rect(img.X, img.Y, img.Width, img.Height);

            case BadgeItem badge:
                return new Rect(badge.X - badge.Radius, badge.Y - badge.Radius, badge.Radius * 2, badge.Radius * 2);

            default:
                return new Rect(0, 0, 0, 0);
        }
    }

    private static float DistToSegment(StagePoint p, StagePoint a, StagePoint b)
    {
        float dx = b.X - a.X;
        float dy = b.Y - a.Y;
        if (dx == 0 && dy == 0) return MathF.Sqrt((p.X - a.X) * (p.X - a.X) + (p.Y - a.Y) * (p.Y - a.Y));
        float t = ((p.X - a.X) * dx + (p.Y - a.Y) * dy) / (dx * dx + dy * dy);
        t = Math.Clamp(t, 0f, 1f);
        float px = a.X + t * dx;
        float py = a.Y + t * dy;
        return MathF.Sqrt((p.X - px) * (p.X - px) + (p.Y - py) * (p.Y - py));
    }

    public static bool HitTest(AnnotationItem item, StagePoint pt, float tolerance = 14f)
    {
        switch (item)
        {
            case StrokeItem stroke:
                float thresh = MathF.Max(tolerance, stroke.Width * 0.65f);
                if (stroke.Points.Count == 1)
                {
                    var p0 = stroke.Points[0];
                    return MathF.Sqrt((pt.X - p0.X) * (pt.X - p0.X) + (pt.Y - p0.Y) * (pt.Y - p0.Y)) <= thresh;
                }
                for (int i = 1; i < stroke.Points.Count; i++)
                {
                    if (DistToSegment(pt, stroke.Points[i - 1], stroke.Points[i]) <= thresh)
                        return true;
                }
                return false;

            case ShapeItem shape:
                if (shape.ShapeKind is ToolType.Line or ToolType.Arrow or ToolType.DoubleArrow)
                {
                    return DistToSegment(pt, new StagePoint(shape.X1, shape.Y1), new StagePoint(shape.X2, shape.Y2)) <= MathF.Max(tolerance, shape.StrokeWidth + 6f);
                }
                var b = GetBounds(shape);
                return pt.X >= b.Left && pt.X <= b.Right && pt.Y >= b.Top && pt.Y <= b.Bottom;

            case BadgeItem badge:
                float d = MathF.Sqrt((pt.X - badge.X) * (pt.X - badge.X) + (pt.Y - badge.Y) * (pt.Y - badge.Y));
                return d <= badge.Radius + 8f;

            default:
                var rect = GetBounds(item);
                return pt.X >= rect.Left - 4 && pt.X <= rect.Right + 4 && pt.Y >= rect.Top - 4 && pt.Y <= rect.Bottom + 4;
        }
    }

    public static AnnotationItem? FindTopmostHit(IReadOnlyList<AnnotationItem> items, StagePoint pt)
    {
        for (int i = items.Count - 1; i >= 0; i--)
        {
            if (HitTest(items[i], pt)) return items[i];
        }
        return null;
    }

    public static ResizeHandle HitTestResizeHandle(Rect bounds, StagePoint pt, float radius = 16f)
    {
        (ResizeHandle Handle, double X, double Y)[] handles =
        [
            (ResizeHandle.NW, bounds.Left, bounds.Top),
            (ResizeHandle.NE, bounds.Right, bounds.Top),
            (ResizeHandle.SW, bounds.Left, bounds.Bottom),
            (ResizeHandle.SE, bounds.Right, bounds.Bottom),
        ];

        foreach (var h in handles)
        {
            double dist = Math.Sqrt((pt.X - h.X) * (pt.X - h.X) + (pt.Y - h.Y) * (pt.Y - h.Y));
            if (dist <= radius) return h.Handle;
        }
        return ResizeHandle.None;
    }

    public static void MoveItem(AnnotationItem item, float dx, float dy)
    {
        switch (item)
        {
            case StrokeItem stroke:
                for (int i = 0; i < stroke.Points.Count; i++)
                {
                    var p = stroke.Points[i];
                    stroke.Points[i] = new StagePoint(p.X + dx, p.Y + dy);
                }
                break;
            case ShapeItem shape:
                shape.X1 += dx;
                shape.Y1 += dy;
                shape.X2 += dx;
                shape.Y2 += dy;
                break;
            case TextItem txt:
                txt.X += dx;
                txt.Y += dy;
                break;
            case StickyNoteItem sticky:
                sticky.X += dx;
                sticky.Y += dy;
                break;
            case ImageItem img:
                img.X += dx;
                img.Y += dy;
                break;
            case BadgeItem badge:
                badge.X += dx;
                badge.Y += dy;
                break;
        }
    }

    public static void ResizeItem(AnnotationItem item, ResizeHandle handle, float dx, float dy)
    {
        switch (item)
        {
            case StickyNoteItem sticky:
            {
                float x = sticky.X, y = sticky.Y, w = sticky.Width, h = sticky.Height;
                ApplyBoxResize(handle, dx, dy, ref x, ref y, ref w, ref h, 120f, 90f);
                sticky.X = x; sticky.Y = y; sticky.Width = w; sticky.Height = h;
                break;
            }
            case ImageItem img:
            {
                float x = img.X, y = img.Y, w = img.Width, h = img.Height;
                ApplyBoxResize(handle, dx, dy, ref x, ref y, ref w, ref h, 80f, 60f);
                img.X = x; img.Y = y; img.Width = w; img.Height = h;
                break;
            }
            case ShapeItem shape:
                if (handle == ResizeHandle.SE) { shape.X2 += dx; shape.Y2 += dy; }
                else if (handle == ResizeHandle.NW) { shape.X1 += dx; shape.Y1 += dy; }
                else if (handle == ResizeHandle.NE) { shape.X2 += dx; shape.Y1 += dy; }
                else if (handle == ResizeHandle.SW) { shape.X1 += dx; shape.Y2 += dy; }
                break;
            case TextItem txt:
                float delta = (handle is ResizeHandle.SE or ResizeHandle.NE) ? dx : -dx;
                txt.Width = MathF.Max(140f, txt.Width + delta);
                break;
            case BadgeItem badge:
                float bDelta = ((handle is ResizeHandle.SE or ResizeHandle.NE) ? dx : -dx) * 0.45f;
                badge.Radius = Math.Clamp(badge.Radius + bDelta, 14f, 64f);
                break;
        }
    }

    private static void ApplyBoxResize(
        ResizeHandle handle,
        float dx,
        float dy,
        ref float x,
        ref float y,
        ref float w,
        ref float h,
        float minW,
        float minH)
    {
        if (handle == ResizeHandle.SE)
        {
            w = MathF.Max(minW, w + dx);
            h = MathF.Max(minH, h + dy);
        }
        else if (handle == ResizeHandle.SW)
        {
            float nextW = MathF.Max(minW, w - dx);
            x += w - nextW;
            w = nextW;
            h = MathF.Max(minH, h + dy);
        }
        else if (handle == ResizeHandle.NE)
        {
            w = MathF.Max(minW, w + dx);
            float nextH = MathF.Max(minH, h - dy);
            y += h - nextH;
            h = nextH;
        }
        else if (handle == ResizeHandle.NW)
        {
            float nextW = MathF.Max(minW, w - dx);
            float nextH = MathF.Max(minH, h - dy);
            x += w - nextW;
            y += h - nextH;
            w = nextW;
            h = nextH;
        }
    }
}
