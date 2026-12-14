"""
Builds LessonBoard's icon set from one 24-unit stroke grid.

    python tools/build_icons.py [--sheet preview.png]

Writes  Icons.xaml      (path data, one x:String per icon, 20x20 units)
        Assets/app.ico  (application icon, 16-256 px)

Needs: pip install shapely pillow

Why generate: PathIcon can only fill, not stroke. Every icon is drawn here as
strokes with one shared weight and round caps, then expanded to a filled outline,
so the whole toolbar has the same visual weight and follows Foreground colours.
Several outlines are adapted from Lucide (https://lucide.dev, ISC licence).
"""
import math
import re
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent.parent
GRID = 24.0
OUT = 20.0
STROKE = 1.9

TOKEN = re.compile(r"([MmLlHhVvCcAaZz])|(-?(?:\d+\.\d*|\.\d+|\d+)(?:e-?\d+)?)")
ARGS = {"M": 2, "L": 2, "H": 1, "V": 1, "C": 6, "A": 7, "Z": 0}


def arc_points(x1, y1, rx, ry, phi, large, sweep, x2, y2):
    """SVG elliptical arc -> points (W3C implementation notes, F.6.5)."""
    if rx == 0 or ry == 0 or (x1 == x2 and y1 == y2):
        return [(x2, y2)]
    p = math.radians(phi)
    c, s = math.cos(p), math.sin(p)
    dx, dy = (x1 - x2) / 2, (y1 - y2) / 2
    xp, yp = c * dx + s * dy, -s * dx + c * dy
    lam = (xp / rx) ** 2 + (yp / ry) ** 2
    if lam > 1:
        rx, ry = rx * math.sqrt(lam), ry * math.sqrt(lam)
    num = rx**2 * ry**2 - rx**2 * yp**2 - ry**2 * xp**2
    k = math.sqrt(max(0.0, num / (rx**2 * yp**2 + ry**2 * xp**2)))
    if large == sweep:
        k = -k
    cxp, cyp = k * rx * yp / ry, -k * ry * xp / rx
    cx, cy = c * cxp - s * cyp + (x1 + x2) / 2, s * cxp + c * cyp + (y1 + y2) / 2
    a1 = math.atan2((yp - cyp) / ry, (xp - cxp) / rx)
    da = math.atan2((-yp - cyp) / ry, (-xp - cxp) / rx) - a1
    if sweep and da < 0:
        da += 2 * math.pi
    if not sweep and da > 0:
        da -= 2 * math.pi
    n = max(4, int(abs(da) / math.radians(6)))
    pts = []
    for i in range(1, n + 1):
        a = a1 + da * i / n
        pts.append((cx + rx * math.cos(a) * c - ry * math.sin(a) * s, cy + rx * math.cos(a) * s + ry * math.sin(a) * c))
    pts[-1] = (x2, y2)
    return pts


def parse(d):
    """SVG path text -> list of (points, closed)."""
    toks = [(m.group(1), m.group(2)) for m in TOKEN.finditer(d)]
    subs, cur, closed = [], [], False
    x = y = sx = sy = 0.0
    i, cmd = 0, None
    while i < len(toks):
        if toks[i][0]:
            cmd = toks[i][0]
            i += 1
        up, rel = cmd.upper(), cmd.islower()
        if up == "Z":
            subs.append((cur, True))
            x, y, cur = sx, sy, [(sx, sy)]
            continue
        n = ARGS[up]
        a = [float(toks[i + j][1]) for j in range(n)]
        i += n
        ox, oy = (x, y) if rel else (0.0, 0.0)
        if up == "M":
            if len(cur) > 1:
                subs.append((cur, False))
            x, y = ox + a[0], oy + a[1]
            sx, sy, cur = x, y, [(x, y)]
            cmd = "l" if rel else "L"
        elif up == "L":
            x, y = ox + a[0], oy + a[1]
            cur.append((x, y))
        elif up == "H":
            x = ox + a[0]
            cur.append((x, y))
        elif up == "V":
            y = oy + a[0]
            cur.append((x, y))
        elif up == "C":
            p = [(x, y)] + [(ox + a[k], oy + a[k + 1]) for k in (0, 2, 4)]
            for t in (j / 12 for j in range(1, 13)):
                u = 1 - t
                w = (u**3, 3 * u * u * t, 3 * u * t * t, t**3)
                cur.append((sum(w[q] * p[q][0] for q in range(4)), sum(w[q] * p[q][1] for q in range(4))))
            x, y = p[3]
        elif up == "A":
            ex, ey = ox + a[5], oy + a[6]
            cur += arc_points(x, y, a[0], a[1], a[2], bool(a[3]), bool(a[4]), ex, ey)
            x, y = ex, ey
    if len(cur) > 1:
        subs.append((cur, False))
    return subs


def stroke(d, w=STROKE):
    parts = []
    for pts, closed in parse(d):
        if closed:
            pts = pts + [pts[0]]
        parts.append(LineString(pts).buffer(w / 2, quad_segs=8))
    return unary_union(parts)


def fill(d, rounding=0.0):
    g = unary_union([Polygon(p) for p, _ in parse(d) if len(p) > 2])
    return g.buffer(-rounding).buffer(rounding * 2, quad_segs=8).buffer(-rounding) if rounding else g


def rrect(x, y, w, h, r):
    return box(x + r, y + r, x + w - r, y + h - r).buffer(r, quad_segs=10) if r else box(x, y, x + w, y + h)


def rect_line(x, y, w, h, r=2.0, sw=STROKE):
    outer = rrect(x - sw / 2, y - sw / 2, w + sw, h + sw, r + sw / 2)
    return outer.difference(rrect(x + sw / 2, y + sw / 2, w - sw, h - sw, max(0.2, r - sw / 2)))


def ring(cx, cy, r, sw=STROKE):
    return Point(cx, cy).buffer(r + sw / 2, quad_segs=24).difference(Point(cx, cy).buffer(r - sw / 2, quad_segs=24))


def dot(cx, cy, r=1.2):
    return Point(cx, cy).buffer(r, quad_segs=16)


def U(*g):
    return unary_union(g)


MIC = U(rect_line(9, 2, 6, 13, 3), stroke("M19 10v2a7 7 0 0 1-14 0v-2 M12 19v3"))

ICONS = {
    # ---- tools ----
    "Select": stroke("M4.5 4 L10.4 19.6 L12.9 12.9 L19.6 10.4 Z"),
    "Pan": stroke("M18 11V6a2 2 0 0 0-4 0 M14 10V4a2 2 0 0 0-4 0v6 M10 10.5V6a2 2 0 0 0-4 0v8 "
                  "M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"),
    "Pen": stroke("M21.17 6.81a1 1 0 0 0-3.98-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32"
                  "a2 2 0 0 0 .83-.5z M15 5l4 4"),
    "Highlighter": stroke("M9 11l-6 6v3h9l3-3 M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"),
    "Eraser": stroke("M7 21l-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21 M22 21H7 M5 11l9 9"),
    "Line": stroke("M4.5 19.5L19.5 4.5"),
    "Arrow": stroke("M5 19L19 5 M9 5H19V15"),
    "DoubleArrow": stroke("M2.5 12H21.5 M7 7.5L2.5 12L7 16.5 M17 7.5L21.5 12L17 16.5"),
    "Rect": rect_line(3, 5, 18, 14, 2),
    "Ellipse": ring(12, 12, 9),
    "Callout": stroke("M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"),
    "Text": stroke("M4 7V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v2 M9 20h6 M12 4v16"),
    "Sticky": stroke("M15.5 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5Z M15 3.5v4a1.5 1.5 0 0 0 1.5 1.5h4"),
    "Badge": U(ring(12, 12, 9), stroke("M10.2 9.2L12.6 7.6V16.4")),
    "Image": U(rect_line(3, 3, 18, 18, 2), ring(8.8, 8.8, 1.7), stroke("M21 15l-3.1-3.1a2 2 0 0 0-2.8 0L6 21")),
    "Laser": U(stroke("M3 21L10.5 13.5", 3.1), dot(15, 9, 2.3),
               stroke("M15 2.6v2 M21.4 9h-2 M19.5 4.5l-1.4 1.4 M10.5 4.5l1.4 1.4 M19.5 13.5l-1.4-1.4")),
    "Spotlight": U(ring(12, 12, 9), dot(12, 12, 4)),
    "Curtain": U(rect_line(3, 3, 18, 18, 2), box(3, 12, 21, 19).union(rrect(3, 14, 18, 7, 2))),
    # ---- window chrome ----
    "PanelLeft": U(rect_line(3, 3, 18, 18, 2), stroke("M9 3v18")),
    "PanelRight": U(rect_line(3, 3, 18, 18, 2), stroke("M15 3v18")),
    "Book": stroke("M12 7v14 M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4a4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13"
                   "a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3a3 3 0 0 0-3-3z"),
    "FilePlus": stroke("M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5Z M14 2.5v4a1.5 1.5 0 0 0 1.5 1.5h4 M9 15h6 M12 18v-6"),
    "Plus": stroke("M5 12h14 M12 5v14"),
    "Minus": stroke("M5 12h14"),
    "Close": stroke("M6 6l12 12 M18 6L6 18"),
    "Undo": stroke("M9 14L4 9l5-5 M4 9h10.5a5.5 5.5 0 0 1 0 11H11"),
    "Redo": stroke("M15 14l5-5l-5-5 M20 9H9.5a5.5 5.5 0 0 0 0 11H13"),
    "Trash": stroke("M3 6h18 M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6 M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2 M10 11v6 M14 11v6"),
    "Camera": U(rect_line(2, 6, 14, 12, 2), stroke("M16 13l5.2 3.5a.5.5 0 0 0 .8-.4V7.9a.5.5 0 0 0-.8-.4L16 10.5")),
    "Mic": MIC,
    "MicOff": MIC.difference(stroke("M2.5 2.5L21.5 21.5", 5.4)).union(stroke("M3 3L21 21")),
    "Settings": stroke("M21 5H14 M10 5H3 M21 12H12 M8 12H3 M21 19H16 M12 19H3 M14 3v4 M8 10v4 M16 17v4"),
    "Keyboard": U(rect_line(2, 5, 20, 14, 2), dot(6.5, 9.6), dot(10.2, 9.6), dot(13.8, 9.6), dot(17.5, 9.6), stroke("M8 14.6h8")),
    "Stop": rrect(5, 5, 14, 14, 2.6),
    "Pause": U(rrect(5.5, 4.5, 4.6, 15, 1.5), rrect(13.9, 4.5, 4.6, 15, 1.5)),
    "Play": fill("M7 4L20 12L7 20Z", 1.0),
    "ChevronLeft": stroke("M15 18l-6-6l6-6"),
    "ChevronRight": stroke("M9 18l6-6l-6-6"),
    "ChevronUp": stroke("M18 15l-6-6l-6 6"),
    "ChevronDown": stroke("M6 9l6 6l6-6"),
    "BringFront": U(rrect(7, 7, 10, 10, 2), stroke("M4 10a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2 "
                                                  "M14 20a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2v-4a2 2 0 0 0-2-2").difference(rrect(5, 5, 14, 14, 3))),
    "SendBack": U(rrect(1.5, 1.5, 9, 9, 2), rrect(13.5, 13.5, 9, 9, 2), stroke("M7 14v1a2 2 0 0 0 2 2h1 M14 7h1a2 2 0 0 1 2 2v1")),
    "Duplicate": U(rect_line(8, 8, 14, 14, 2), stroke("M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2")),
    "Upload": stroke("M12 3v12 M17 8l-5-5l-5 5 M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"),
    "Download": stroke("M12 15V3 M7 10l5 5l5-5 M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"),
    "Folder": stroke("M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9L9.6 3.9A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"),
    "Save": stroke("M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z "
                   "M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7 M7 3v4a1 1 0 0 0 1 1h7"),
    "Clock": U(ring(12, 12, 9), stroke("M12 7v5l3.4 2")),
    "Reset": stroke("M3 12a9 9 0 1 0 9-9a9.75 9.75 0 0 0-6.74 2.74L3 8 M3 3v5h5"),
    "Notes": stroke("M4 6h16 M4 12h16 M4 18h10"),
    "Bold": stroke("M6.5 12h8.5a4 4 0 0 1 0 8H7.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1H14a4 4 0 0 1 0 8", 2.6),
    "TextBox": U(rect_line(2, 4, 20, 16, 4), stroke("M8.3 8.8h7.4 M12 8.8v6.8")),
    # ---- recording sources ----
    "Board": stroke("M2 3h20 M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3 M7 21l5-5l5 5"),
    "Window": U(rect_line(2, 4, 20, 16, 2), stroke("M2 9h20"), dot(5.8, 6.6, 0.85), dot(8.7, 6.6, 0.85)),
    "Screen": U(rect_line(2, 3, 20, 14, 2), stroke("M8 21h8 M12 17v4")),
    "Follow": U(stroke("M3 8V5a2 2 0 0 1 2-2h3 M16 3h3a2 2 0 0 1 2 2v3 M21 16v3a2 2 0 0 1-2 2h-3 M8 21H5a2 2 0 0 1-2-2v-3"),
                fill("M8.2 8.2L17 11.4L13.1 13.1L11.4 17Z", 0.4)),
    # ---- script ----
    "AutoScroll": stroke("M3 5h10 M3 11h10 M3 17h6 M18 4v15 M14 15.2L18 19.2L22 15.2"),
    "ToTop": stroke("M5 3.5h14 M12 21V8.5 M6 14l6-6l6 6"),
}


def to_path(g):
    k = OUT / GRID
    polys = [g] if g.geom_type == "Polygon" else list(g.geoms)
    out = []
    for p in polys:
        p = p.simplify(0.012)
        for r in [p.exterior, *p.interiors]:
            pts = list(r.coords)[:-1]
            out.append("M" + " L".join(f"{x * k:.2f},{y * k:.2f}" for x, y in pts) + " Z")
    return "F0 " + " ".join(out)  # even-odd, so holes need no winding order


def write_xaml():
    rows = [f'    <x:String x:Key="Ico{n}">{to_path(g)}</x:String>' for n, g in ICONS.items()]
    text = "\r\n".join([
        '<?xml version="1.0" encoding="utf-8"?>',
        "<!-- Generated by tools/build_icons.py. Edit the shapes there, not here. -->",
        "<ResourceDictionary",
        '    xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"',
        '    xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml">',
        *rows, "</ResourceDictionary>", ""])
    (ROOT / "Icons.xaml").write_bytes(text.encode("utf-8"))


def mask(g, px, unit):
    ss = 8 if px <= 64 else 4
    m = Image.new("L", (px * ss, px * ss), 0)
    d = ImageDraw.Draw(m)
    s = px * ss / unit
    # Largest first: a shape inside another shape's hole must be painted after the hole.
    for p in sorted([g] if g.geom_type == "Polygon" else g.geoms, key=lambda q: -Polygon(q.exterior).area):
        d.polygon([(x * s, y * s) for x, y in p.exterior.coords], fill=255)
        for h in p.interiors:
            d.polygon([(x * s, y * s) for x, y in h.coords], fill=0)
    return m.resize((px, px), Image.LANCZOS)


def app_icon(px):
    """White board on a blue tile, a pen stroke across it and the red record light."""
    small = px <= 24
    tile = rrect(2, 2, 60, 60, 14)
    board = rrect(11, 14, 42, 30, 5) if not small else rrect(9, 13, 46, 32, 5)
    legs = stroke("M24.500 53L28 44 M37 53L33.500 44", 4.5) if not small else stroke("M21 54L25 45 M34 54L31 45", 6)
    ink = stroke("M19 33C23 19 27 19 29 27C30.500 34.500 34.500 34 38 23.500", 4 if not small else 6)
    rec, halo = Point(49, 45).buffer(8.5 if not small else 11), Point(49, 45).buffer(12 if not small else 15)

    grad = Image.linear_gradient("L").resize((px, px))
    top, bottom = Image.new("RGBA", (px, px), "#3D7BFF"), Image.new("RGBA", (px, px), "#1B45C9")
    base = Image.composite(bottom, top, grad)
    img = Image.new("RGBA", (px, px), (0, 0, 0, 0))
    tile_mask = mask(tile, px, 64)
    img.paste(base, (0, 0), tile_mask)
    paper = U(board, legs).difference(halo)
    img.paste(Image.new("RGBA", (px, px), "#FFFFFF"), (0, 0), mask(paper, px, 64))
    img.paste(Image.new("RGBA", (px, px), "#2456E0"), (0, 0), mask(ink.difference(halo), px, 64))
    img.paste(Image.new("RGBA", (px, px), "#FF4B4B"), (0, 0), mask(rec, px, 64))
    img.putalpha(ImageChops.multiply(img.getchannel("A"), tile_mask.point(lambda v: 255 if v else 0)))
    return img


def write_ico():
    sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
    imgs = [app_icon(s) for s in sizes]
    imgs[-1].save(ROOT / "Assets" / "app.ico", format="ICO", sizes=[(s, s) for s in sizes], append_images=imgs[:-1])


def sheet(path):
    cols, cell = 10, 92
    rows = math.ceil(len(ICONS) / cols)
    im = Image.new("RGB", (cols * cell, rows * cell + 290), "#FBFBFD")
    d = ImageDraw.Draw(im)
    for i, (n, g) in enumerate(ICONS.items()):
        x, y = i % cols * cell, i // cols * cell
        im.paste("#3C4350", (x + 22, y + 8), mask(g, 48, 24))
        im.paste("#3C4350", (x + 4, y + 8), mask(g, 18, 24))
        d.text((x + 10, y + 64), n, fill="#6B7280")
    x = 10
    for s in (256, 128, 64, 48, 32, 24, 16):
        ic = app_icon(s)
        im.paste(ic, (x, rows * cell + 20), ic)
        x += s + 16
    im.save(path)


if __name__ == "__main__":
    write_xaml()
    write_ico()
    if "--sheet" in sys.argv:
        sheet(sys.argv[sys.argv.index("--sheet") + 1])
    print(f"{len(ICONS)} icons")
