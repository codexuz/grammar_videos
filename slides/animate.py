"""Add click-by-click animations and slide transitions to a pptxgenjs deck.

pptxgenjs cannot write animations, so build_deck.js names every animated shape
with a step prefix and this script writes the <p:timing> XML afterwards:

  s{step}_name          fade in on click number {step}
  w{step}_{sec}_name    wipe in from the left over {sec} seconds (countdown bar)

Shapes that share a step appear together on the same click. Steps are ordered
by number; gaps are fine (steps 1, 3, 5 become clicks 1, 2, 3). Shapes without
a prefix are on the slide from the start. Every slide also gets a fade transition.

usage: python animate.py deck.pptx
"""
import re
import shutil
import sys
import tempfile
import zipfile

NAME_RE = re.compile(r'<p:(sp|pic|cxnSp)>\s*<p:nv\w+Pr>\s*<p:cNvPr id="(\d+)" name="([^"]*)"')
STEP_RE = re.compile(r"^(s|w)(\d+)_(?:(\d+(?:\.\d+)?)_)?")


def effect(ctn, spid, node_type, kind, dur_ms):
    if kind == "w":
        preset, subtype, filt = 22, 8, "wipe(left)"
    else:
        preset, subtype, filt = 10, 0, "fade"
    a, b, c = ctn(), ctn(), ctn()
    return (
        f'<p:par><p:cTn id="{a}" presetID="{preset}" presetClass="entr" presetSubtype="{subtype}" '
        f'fill="hold" grpId="0" nodeType="{node_type}"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>'
        f'<p:set><p:cBhvr><p:cTn id="{b}" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn>'
        f'<p:tgtEl><p:spTgt spid="{spid}"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst>'
        f'</p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set>'
        f'<p:animEffect transition="in" filter="{filt}"><p:cBhvr><p:cTn id="{c}" dur="{dur_ms}"/>'
        f'<p:tgtEl><p:spTgt spid="{spid}"/></p:tgtEl></p:cBhvr></p:animEffect>'
        f"</p:childTnLst></p:cTn></p:par>"
    )


def build_timing(shapes):
    """shapes: list of (tag, spid, name)."""
    steps = {}
    for tag, spid, name in shapes:
        m = STEP_RE.match(name)
        if not m or int(m.group(2)) == 0:
            continue
        kind, step, sec = m.group(1), int(m.group(2)), m.group(3)
        dur = int(float(sec) * 1000) if (kind == "w" and sec) else 450
        steps.setdefault(step, []).append((tag, spid, kind, dur))
    if not steps:
        return ""
    counter = iter(range(3, 100000))
    ctn = lambda: next(counter)  # noqa: E731
    clicks = []
    for step in sorted(steps):
        outer, inner = ctn(), ctn()
        effects = "".join(
            effect(ctn, spid, "clickEffect" if i == 0 else "withEffect", kind, dur)
            for i, (_, spid, kind, dur) in enumerate(steps[step])
        )
        clicks.append(
            f'<p:par><p:cTn id="{outer}" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst>'
            f'<p:par><p:cTn id="{inner}" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>'
            f"{effects}</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>"
        )
    bld = "".join(
        f'<p:bldP spid="{spid}" grpId="0" animBg="1"/>'
        for step in sorted(steps)
        for tag, spid, _, _ in steps[step]
        if tag == "sp"
    )
    return (
        '<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>'
        '<p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>'
        + "".join(clicks)
        + "</p:childTnLst></p:cTn>"
        '<p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst>'
        '<p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst>'
        "</p:seq></p:childTnLst></p:cTn></p:par></p:tnLst>"
        + (f"<p:bldLst>{bld}</p:bldLst>" if bld else "")
        + "</p:timing>"
    ), len(steps)


TRANSITION = '<p:transition spd="med"><p:fade/></p:transition>'


def process(path):
    tmp = tempfile.mktemp(suffix=".pptx")
    report = []
    with zipfile.ZipFile(path) as zin, zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            m = re.fullmatch(r"ppt/slides/slide(\d+)\.xml", item.filename)
            if m:
                xml = data.decode("utf-8")
                xml = re.sub(r"<p:transition.*?</p:transition>|<p:timing>.*?</p:timing>", "", xml, flags=re.S)
                shapes = NAME_RE.findall(xml)
                built = build_timing(shapes)
                timing, n = built if built else ("", 0)
                xml = xml.replace("</p:clrMapOvr>", "</p:clrMapOvr>" + TRANSITION + timing, 1)
                report.append((int(m.group(1)), n))
                data = xml.encode("utf-8")
            zout.writestr(item, data)
    shutil.move(tmp, path)
    for num, n in sorted(report):
        print(f"slide {num:2d}: {n} click(s)")


if __name__ == "__main__":
    process(sys.argv[1])
