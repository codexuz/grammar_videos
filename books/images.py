"""Pictures for one unit, described in books/units/NNN/images.json.

    python books/images.py 002 prompts            # write build/flow-scenes.json for flow_generate
    python books/images.py 002 import <folder>    # scene-01.jpeg ... -> img/<key>.jpg, in order
    python books/images.py 002 import <folder> hook,yard   # only these keys, in this order

Flow images cost 0 credits. Every scene gets the reference picture of each cast member it names.
"""
import json, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def scenes(unit):
    d = json.loads((ROOT / "units" / unit / "images.json").read_text(encoding="utf8"))
    style = json.loads((ROOT / "assets" / "cast" / "style.json").read_text(encoding="utf8"))
    for im in d["images"]:
        who = [k for k in style["cast"] if k in im["p"]]
        look = style["style"].replace("{cast}", "; ".join(style["cast"][k] for k in who))
        yield im["key"], {"type": "image", "max_credits": 0, "aspect_ratio": im["ar"], "prompt": f'{im["p"]} {style[im["bg"]]} {look}',
                          "reference_images": [str(ROOT / "assets" / "cast" / f"{k.lower()}.png") for k in who][:3]}


def trim(im, cut):
    """Drop the empty white margin so the figure fills its place. `cut`: a waist-up figure stands on the bottom edge."""
    from PIL import Image
    x0, y0, x1, y1 = im.convert("L").point(lambda v: 255 if v < 244 else 0).getbbox()
    w, h = x1 - x0, y1 - y0
    m = round(max(w, h) * .03)
    W, H = w + 2 * m, h + (m if cut else 2 * m)
    if im.width == im.height: W = H = max(W, H)
    out = Image.new("RGB", (W, H), "white")
    out.paste(im.crop((x0, y0, x1, y1)), ((W - w) // 2, H - h if cut else (H - h) // 2))
    return out


def cutout(im):
    """White background -> transparent: flood the near-white area that touches the edge, so white inside a figure stays."""
    from PIL import Image, ImageDraw, ImageFilter
    m = im.convert("L").point(lambda v: 255 if v >= 246 else 0)
    for x, y in [(x, y) for x in range(0, m.width, 8) for y in (0, m.height - 1)] + [(x, y) for y in range(0, m.height, 8) for x in (0, m.width - 1)]:
        if m.getpixel((x, y)) == 255:
            ImageDraw.floodfill(m, (x, y), 128)
    alpha = m.point(lambda v: 0 if v == 128 else 255).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(.8))
    out = im.convert("RGBA")
    out.putalpha(alpha)
    return out.crop(alpha.getbbox())


def main():
    unit, cmd = sys.argv[1].zfill(3), sys.argv[2]
    U = ROOT / "units" / unit
    if cmd == "prompts":
        out = U / "build" / "flow-scenes.json"
        out.parent.mkdir(exist_ok=True)
        s = [x for _, x in scenes(unit)]
        out.write_text(json.dumps(s, ensure_ascii=False, indent=1), encoding="utf8")
        print(f"{len(s)} scenes, 0 credits -> {out}")
    elif cmd == "import":
        from PIL import Image
        keys = sys.argv[4].split(",") if len(sys.argv) > 4 else [k for k, _ in scenes(unit)]
        info = {i["key"]: i for i in json.loads((U / "images.json").read_text(encoding="utf8"))["images"]}
        (U / "img").mkdir(exist_ok=True)
        for n, key in enumerate(keys, 1):
            src = next(iter(sorted(Path(sys.argv[3]).glob(f"scene-{n:02d}*.*"))), None)
            if not src:
                print("not there yet:", key)
                continue
            im = Image.open(src).convert("RGB")
            if info[key]["bg"] == "white":  # near-white paper tone -> true white, so the picture sits on the page without a box
                im = im.point(lambda v: 255 if v >= 251 else v)
                im = trim(im, "waist up" in info[key]["p"])
            im.save(U / "img" / f"{key}.jpg", quality=93, subsampling=0)
            if info[key].get("cut"):  # also a see-through PNG, for a picture placed on a coloured page
                cutout(im).save(U / "img" / f"{key}.png")
            print(key, im.size)


main()
