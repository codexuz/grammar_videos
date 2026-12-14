"""Original sound set for the lessons, synthesised from scratch (no samples, nothing to license).

    python books/sounds.py        # writes assets/sound/fx/*.mp3, assets/sound/bg/*.mp3 and preview.mp3

Needs numpy and ffmpeg. Effects peak at -3 dBFS. Backgrounds run about three minutes with
soft ends and are already quiet (-30 LUFS), so they sit under a voice without more mixing.
"""
import subprocess, sys
from pathlib import Path
import numpy as np

SR = 48000
OUT = Path(__file__).resolve().parent / "assets" / "sound"
rng = np.random.default_rng(7)
t_ = lambda s: np.arange(int(s * SR)) / SR
midi = lambda m: 440 * 2 ** ((m - 69) / 12)


def band(x, lo=None, hi=None, circ=False):
    """Band filter in the frequency domain; circular, so looped noise stays seamless."""
    n = len(x) if circ else len(x) + SR // 10
    X, f = np.fft.rfft(x, n), np.fft.rfftfreq(n, 1 / SR)
    if lo: X *= 1 / np.sqrt(1 + (lo / np.maximum(f, 1e-3)) ** 8)
    if hi: X *= 1 / np.sqrt(1 + (f / hi) ** 8)
    return np.fft.irfft(X, n)[:len(x)]


noise = lambda s: rng.standard_normal(int(s * SR))
decay = lambda s, tau: np.exp(-t_(s) / tau)


def edge(x, a=.003, b=.012):
    x = x.copy(); n, m = min(int(a * SR), len(x) // 2), min(int(b * SR), len(x) // 2)
    x[:n] *= np.linspace(0, 1, n); x[-m:] *= np.linspace(1, 0, m)
    return x


def mix(length, parts, circ=False):
    """parts: (start seconds, mono or stereo array, gain, pan -1..1). circ wraps tails to the loop start."""
    n = int(round(length * SR)); y = np.zeros((n, 2))
    for at, x, gain, pan in parts:
        if x.ndim == 1:
            x = np.stack([x * np.cos((pan + 1) * np.pi / 4), x * np.sin((pan + 1) * np.pi / 4)], 1) * 1.414
        i = int(at * SR)
        if circ:
            np.add.at(y, (np.arange(i, i + len(x)) % n,), x * gain)
        else:
            x = x[:max(0, n - i)]; y[i:i + len(x)] += x * gain
    return y


def room(y, size=.22, wet=.12, circ=False):
    n = int(size * SR); ir = np.stack([band(noise(size), 200, 5000), band(noise(size), 200, 5000)], 1) * np.exp(-np.arange(n) / (size * SR / 5))[:, None]
    ir /= np.sqrt((ir ** 2).sum(0))
    L = len(y) if circ else len(y) + n
    w = np.fft.irfft(np.fft.rfft(y, L, axis=0) * np.fft.rfft(ir, L, axis=0), L, axis=0)[:len(y)]
    return y + wet * w


# ---- instruments ---------------------------------------------------------------------------

def marimba(m, s=.7, v=1.):
    f, t = midi(m), t_(s)
    x = np.sin(2 * np.pi * f * t) * np.exp(-t / .22) + .28 * np.sin(2 * np.pi * 3.93 * f * t) * np.exp(-t / .05) + .08 * np.sin(2 * np.pi * 9.2 * f * t) * np.exp(-t / .02)
    return edge(x * v, .001, .05)


def bell(m, s=1.2, v=1.):
    f, t = midi(m), t_(s)
    return edge(v * sum(a * np.sin(2 * np.pi * f * r * t) * np.exp(-t / d) for r, a, d in ((1, 1, .4), (2.76, .35, .18), (5.4, .14, .08))), .001, .1)


def dutar(m, s=1.6, v=1., bright=.5):
    """Plucked silk-and-wood string (Karplus-Strong): two strings a hair apart, like a dutar course."""
    out = np.zeros(int(s * SR))
    for cents in (-3, 4):
        f = midi(m) * 2 ** (cents / 1200); p = SR / f; n = int(p); frac = p - n
        buf = band(rng.uniform(-1, 1, max(n + 1, 64)), None, 1500 + 5000 * bright)[:n + 1]
        y = np.zeros(len(out) + n + 2); y[:n + 1] = buf - buf.mean(); g = .5 ** (1 / (f * .42))
        # period-sized blocks keep this fast in numpy
        for i in range(n + 1, len(y), n - 1):
            j = np.arange(i, min(i + n - 1, len(y)))
            a = y[j - n] * (1 - frac) + y[j - n - 1] * frac
            b = y[j - n + 1] * (1 - frac) + y[j - n] * frac
            y[j] = g * (.78 * a + .22 * b)
        out += y[:len(out)]
    knock = band(noise(.03), 300, 2500) * decay(.03, .006) * .5
    out[:len(knock)] += knock
    out = band(out, 90, 5200)
    return edge(out / np.abs(out).max() * v, .001, .08)


def doira(kind="dum", v=1.):
    if kind == "dum":
        t = t_(.35); x = np.sin(2 * np.pi * (78 * t + 5 * (1 - np.exp(-t / .03)))) * np.exp(-t / .11) + .15 * band(noise(.35), 400, 2500) * np.exp(-t / .012)
    else:
        t = t_(.16); x = band(noise(.16), 900, 5200) * np.exp(-t / .018) + .4 * np.sin(2 * np.pi * 410 * t) * np.exp(-t / .03)
    return edge(x / np.abs(x).max() * v)


def swish(s, lo, hi, up=True, curve=2.):
    """Moving air: noise whose band glides."""
    out = np.zeros(int(s * SR)); n = 1536; hop = n // 4; w = np.hanning(n)
    src = noise(s + .1)
    for i in range(0, len(out) - n, hop):
        k = i / len(out); k = k if up else 1 - k
        c = lo * (hi / lo) ** (k ** 1.2)
        X = np.fft.rfft(src[i:i + n] * w); f = np.fft.rfftfreq(n, 1 / SR)
        out[i:i + n] += np.fft.irfft(X * np.exp(-((np.log2(np.maximum(f, 1) / c)) / .75) ** 2)) * w
    u = np.linspace(0, 1, len(out))
    return edge(out * np.sin(np.pi * u ** (1 / curve)) ** 1.5, .01, .03)


def clack(v=1., f=1500):
    t = t_(.045)
    return edge((np.sin(2 * np.pi * f * t) * np.exp(-t / .006) + .6 * np.sin(2 * np.pi * f * 1.73 * t) * np.exp(-t / .004) + .5 * band(noise(.045), 1200, 7000) * np.exp(-t / .003)) * v, .0005, .01)


def glide(f0, f1, s, v=1., vib=0):
    t = t_(s); f = f0 * (f1 / f0) ** (t / s) * (1 + vib * np.sin(2 * np.pi * 7 * t))
    ph = 2 * np.pi * np.cumsum(f) / SR
    return edge((np.sin(ph) + .18 * np.sin(2 * ph)) * v, .015, .04)


# ---- effects -------------------------------------------------------------------------------

def beak(n=13, v=1.):
    """The white stork's real greeting is a bill clatter: fast wooden clicks that speed up, then slow."""
    p, at = [], 0.
    for i in range(n):
        k = i / (n - 1); p.append((at, clack(.55 + .45 * np.sin(np.pi * k), 1250 + 260 * np.sin(np.pi * k) + rng.uniform(-40, 40)), v, .15 * (-1) ** i))
        at += .088 - .046 * np.sin(np.pi * k)
    return at + .12, p


def countdown(s):
    p = [(i, clack(.55 if i % 2 else .7, 1000 if i % 2 else 1250), 1, 0) for i in range(s)]
    p += [(s - 1 + .5, clack(.5, 1250), 1, 0), (s, bell(83, 1.0, .6), 1, 0), (s + .09, bell(88, 1.1, .6), 1, 0)]
    return room(mix(s + 1.3, p))


def scribble(strokes):
    p, at = [], 0.
    for s in strokes:
        t = t_(s); x = band(noise(s), 1800, 7500) * (.55 + .45 * np.abs(np.sin(2 * np.pi * rng.uniform(9, 13) * t))) * np.sin(np.pi * np.linspace(0, 1, len(t))) ** .5
        p.append((at, edge(x), 1, rng.uniform(-.2, .2))); at += s + .06
    return mix(at + .05, p)


def munch():
    p, at = [], 0.
    for k in range(4):
        for _ in range(7):
            p.append((at + rng.uniform(0, .075), edge(band(noise(.02), 1100, 6000) * decay(.02, .005)), rng.uniform(.4, 1), 0))
        p.append((at + .01, edge(np.sin(2 * np.pi * 190 * t_(.06)) * decay(.06, .02)), .6, 0)); at += .21
    t = t_(.2); g = np.sin(2 * np.pi * np.cumsum(210 + 260 * np.sin(np.pi * t / .2) ** 2) / SR) * np.sin(np.pi * t / .2)
    return mix(at + .35, p + [(at + .06, edge(g), 1.1, 0)])


def ring():
    one = lambda: edge((np.sin(2 * np.pi * 880 * t_(.07)) + .6 * np.sin(2 * np.pi * 1320 * t_(.07))) * .6)
    two = lambda: edge((np.sin(2 * np.pi * 1108 * t_(.07)) + .6 * np.sin(2 * np.pi * 1480 * t_(.07))) * .6)
    return room(mix(2.1, [(b + i * .075, (one if i % 2 else two)(), 1, 0) for b in (0, 1.05) for i in range(8)]), .15, .08)


def snore():
    y = []
    s = 1.1; t = t_(s); e = np.sin(np.pi * t / s) ** 1.4
    y.append((0, band(noise(s), 90, 750) * e * (.45 + .55 * (np.sin(2 * np.pi * 27 * t) > 0)), 2.2, 0))
    y.append((1.25, glide(780, 420, .95, .22, .02) * np.sin(np.pi * np.linspace(0, 1, int(.95 * SR))), 1, 0))
    return mix(2.4, y)


def running():
    p = [(i * .083, edge(band(noise(.05), 250, 2600) * decay(.05, .009) + .8 * np.sin(2 * np.pi * 150 * t_(.05)) * decay(.05, .012)), 1, -.8 + 1.6 * i / 15) for i in range(16)]
    return mix(1.75, p + [(.05, glide(420, 1500, .75, .22), 1, -.2), (.95, swish(.6, 500, 4000), .5, .7)])


def kazan():
    t = t_(2.6); x = sum(a * np.sin(2 * np.pi * f * t + i) * np.exp(-t / d) for i, (f, a, d) in enumerate(((146, 1, .9), (231, .7, .7), (393, .55, .5), (604, .4, .34), (911, .25, .2), (1460, .16, .1))))
    return room(mix(2.7, [(0, edge(x + .0, .001, .2), 1, 0), (0, clack(.8, 900), 1, 0)]), .5, .25)


def shutter():
    c = lambda f: edge(band(noise(.03), 1500, 8000) * decay(.03, .005) + .5 * np.sin(2 * np.pi * f * t_(.03)) * decay(.03, .006))
    return mix(.35, [(0, c(700), 1, 0), (.045, edge(band(noise(.06), 2500, 9000) * .3), 1, 0), (.11, c(500), .9, 0)])


def sting():
    """Series opener: three dutar notes, doira, and Laylak's clatter as the signature."""
    n, b = beak(11, .55)
    p = [(0, dutar(57, 2, .9), 1, -.2), (.22, dutar(61, 2, .8), 1, .1), (.44, dutar(64, 2, .9), 1, .25), (.66, dutar(69, 2.4, 1), 1, 0), (.66, dutar(57, 2.4, .8), 1, -.3)]
    p += [(0, doira("dum", .9), 1, 0), (.33, doira("tak", .5), 1, .3), (.44, doira("tak", .6), 1, -.3), (.66, doira("dum", 1), 1, 0)]
    return room(mix(3.3, p + [(at + 1.15, x, g, pan) for at, x, g, pan in b]), .35, .16)


def effects():
    ln, b = beak()
    pop = edge(np.sin(2 * np.pi * np.cumsum(320 + 900 * np.minimum(t_(.11) / .07, 1) ** 2) / SR) * np.exp(-t_(.11) / .035))
    type_ = [(i * .11 + rng.uniform(0, .03), clack(rng.uniform(.4, .7), rng.uniform(1700, 2300)) * .7, 1, rng.uniform(-.3, .3)) for i in range(9)]
    fx = {
        "intro-sting": sting(),
        "laylak-beak": room(mix(ln, b), .18, .12),
        "laylak-munch": munch(),
        "laylak-run": running(),
        "laylak-snore": snore(),
        "phone-ring": ring(),
        "kazan-empty": kazan(),
        "page-turn": mix(.62, [(0, swish(.42, 900, 5200), .9, -.3), (.2, swish(.34, 4200, 1300, True), .7, .4), (.45, edge(band(noise(.05), 500, 3500) * decay(.05, .012)), .6, .4)]),
        "whoosh": mix(.6, [(0, swish(.55, 350, 3600), 1, 0)]),
        "swap": mix(.75, [(0, swish(.4, 500, 3200), 1, -.7), (.28, swish(.4, 500, 3200), 1, .7)]),
        "pop": mix(.2, [(0, pop, 1, 0)]),
        "star": room(mix(.9, [(0, bell(88, .7, .6), 1, -.1), (.06, bell(95, .8, .5), 1, .1)])),
        "pencil": scribble((.16, .22, .13)),
        "pencil-circle": scribble((.55,)),
        "correct": room(mix(1.0, [(0, marimba(76, .7), 1, -.1), (.12, marimba(83, .9), 1, .1), (.12, bell(95, .8, .2), 1, .1)])),
        "wrong": room(mix(.8, [(0, marimba(58, .5), 1, 0), (.17, marimba(53, .6), 1, 0)])),
        "win": room(mix(1.9, [(0, dutar(69, 1.2, .8), 1, -.2), (.13, dutar(73, 1.2, .8), 1, .1), (.26, dutar(76, 1.4, .9), 1, .2), (.39, dutar(81, 1.5, 1), 1, 0), (0, doira("dum"), .8, 0), (.2, doira("tak"), .5, .2), (.39, doira("dum"), .8, 0), (.39, bell(93, 1.2, .3), 1, 0)])),
        "shutter": shutter(),
        "comment": mix(1.35, type_ + [(1.1, pop, .9, 0)]),
    }
    for s in (3, 5, 6, 8, 10, 12):
        fx[f"countdown-{s:02d}s"] = countdown(s)
    return fx


# ---- backgrounds (loops) ---------------------------------------------------------------------

def pattern(bpm, bars, melody, bass, hits, step=.5, swing=.0, lead=dutar, lead_gain=.5):
    beat = 60 / bpm; L = bars * 4 * beat; p = []
    for i, m in enumerate(melody):
        if m:
            at = i * step * beat + (swing * beat if i % 2 else 0)
            p.append((at + rng.uniform(0, .007), lead(m, 1.5, rng.uniform(.75, 1)), lead_gain, .25 * np.sin(i * 1.7)))
    for i, m in enumerate(bass):
        if m: p.append((i * 2 * beat, dutar(m, 2.2, 1, .12), .55, 0))
    for b in range(bars):
        for at, kind, v in hits: p.append((b * 4 * beat + at * beat, doira(kind, v), .3, .1))
    return room(mix(L, p, True), .3, .18, True)


def bg_lesson():
    A = [69, 0, 73, 76, 0, 73, 71, 0, 69, 0, 71, 73, 0, 0, 69, 0]; B = [66, 0, 69, 73, 0, 71, 69, 0, 68, 0, 71, 68, 0, 0, 64, 0]
    C = [74, 0, 73, 71, 0, 69, 71, 0, 73, 0, 69, 66, 0, 0, 69, 0]; D = [71, 0, 69, 68, 0, 66, 64, 0, 69, 0, 0, 64, 0, 69, 0, 0]
    return pattern(84, 16, (A + B + C + D) * 2, [45, 52, 45, 52, 42, 49, 40, 47, 50, 45, 42, 45, 40, 47, 45, 40] * 2, [(0, "dum", .5), (2.5, "tak", .25)])


def bg_story():
    A = [76, 0, 0, 73, 74, 0, 71, 0, 73, 0, 0, 69, 71, 69, 68, 0]; B = [66, 0, 69, 0, 73, 0, 71, 69, 68, 0, 64, 0, 69, 0, 0, 0]
    lead = lambda m, s, v: marimba(m, .6, v)
    return pattern(104, 8, (A + B) * 2, [45, 0, 50, 0, 42, 47, 40, 45] * 2, [(0, "dum", .6), (1.5, "tak", .4), (2, "dum", .4), (3, "tak", .5)], .5, .06, lead, .42)


def bg_quiz():
    bpm = 120; beat = 60 / bpm; bars = 8; p = []
    for i in range(bars * 4):
        p += [(i * beat, clack(.5, 1250 if i % 2 == 0 else 1000), .35, 0)]
        m = [57, 57, 60, 57, 62, 60, 57, 55][i % 8]; p.append((i * beat, dutar(m - 12, .5, .9, .2), .5, 0))
        if i % 8 == 6: p.append((i * beat + beat / 2, marimba(81, .4, .6), .3, .4))
        if i % 8 == 2: p.append((i * beat + beat / 2, marimba(76, .4, .6), .3, -.4))
    return room(mix(bars * 4 * beat, p, True), .25, .12, True)


def wind(L, lo, hi, depth, cycles):
    n = int(L * SR); x = np.stack([band(rng.standard_normal(n), lo, hi, True) for _ in range(2)], 1)
    u = np.arange(n) / n
    e = 1 + depth * sum(np.sin(2 * np.pi * (c * u + rng.random())) for c in cycles) / len(cycles)
    return x * e[:, None]


def bird(kind):
    if kind == 0: return np.concatenate([np.r_[glide(3900, 3100, .07, .5), np.zeros(int(.05 * SR))] for _ in range(int(rng.integers(2, 5)))])
    if kind == 1: return np.concatenate([np.r_[glide(2600, 3400, .12, .5, .01), np.zeros(int(.06 * SR))], glide(3300, 2500, .18, .5, .015)])
    return np.concatenate([np.r_[glide(4700 + 200 * k, 5200, .03, .4), np.zeros(int(.022 * SR))] for k in range(6)])


def bg_yard():
    L = 48; p = [(0, wind(L, 150, 900, .5, (2, 3, 5)), .10, 0), (0, wind(L, 2500, 7000, .7, (3, 7)), .025, 0)]
    for at in np.sort(rng.uniform(0, L, 26)): p.append((at, bird(int(rng.integers(0, 3))), rng.uniform(.05, .2), rng.uniform(-.9, .9)))
    for at in (9, 31): n, b = beak(9, .13); p += [(at + a, x, g, .7) for a, x, g, _ in b]
    return room(mix(L, p, True), .6, .3, True)


def bg_kitchen():
    L = 32; p = [(0, wind(L, 3000, 9000, .35, (3, 5, 8)), .10, 0), (0, wind(L, 90, 420, .4, (2, 5)), .12, 0)]
    for at in rng.uniform(0, L, 1500): p.append((at, edge(band(noise(.012), 1800, 9000) * decay(.012, .0025), .0004, .003), rng.uniform(.03, .22) ** 1.3 * 2, rng.uniform(-.7, .7)))
    for at in rng.uniform(0, L, 110):
        f = rng.uniform(260, 620); p.append((at, glide(f, f * 1.7, .05, .5), rng.uniform(.05, .16), rng.uniform(-.4, .4)))
    for at in (6.2, 6.75, 19.4, 19.9, 20.4): p.append((at, edge(band(noise(.28), 900, 4200) * np.sin(np.pi * np.linspace(0, 1, int(.28 * SR)))), .12, .2))
    return room(mix(L, p, True), .25, .12, True)


def bg_car():
    L = 24; n = int(L * SR); u = np.arange(n) / SR
    h = sum(a * np.sin(2 * np.pi * f * u + .35 * np.sin(2 * np.pi * u * k / L)) for f, a, k in ((41, 1, 5), (82, .7, 5), (123, .35, 7), (164, .2, 3)))
    h = np.stack([h, np.roll(h, 220)], 1) * (1 + .12 * np.sin(2 * np.pi * u * 6 / L))[:, None]
    p = [(0, h, .09, 0), (0, wind(L, 120, 1100, .3, (2, 5)), .12, 0)]
    for at in (4, 4.5, 5, 5.5, 15, 15.5, 16): p += [(at, clack(.5, 700), .25, -.2), (at + .25, clack(.4, 560), .25, -.2)]
    return mix(L, p, True)


def loudness(y):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-", "-af", "ebur128", "-f", "null", "-"],
                       input=y.astype("<f4").tobytes(), capture_output=True).stderr.decode(errors="ignore")
    return float(r[r.rindex("I:") + 2:].split()[0])


def save(y, path, lufs=None, rate="192k"):
    y = y / np.abs(y).max() * 10 ** (-3 / 20)
    if lufs is not None: y = y * 10 ** ((lufs - loudness(y)) / 20)
    path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-", "-c:a", "libmp3lame", "-b:a", rate, str(path)],
                   input=y.astype("<f4").tobytes(), check=True)
    return y


def long(y, seconds=180):
    """Repeat a seamless loop to about three minutes, with soft ends."""
    y = np.tile(y, (max(1, round(seconds * SR / len(y))), 1)); n = int(1.5 * SR); r = np.linspace(0, 1, n)[:, None]
    y[:n] *= r; y[-n:] *= r[::-1]
    return y


def main():
    fx = {k: save(v, OUT / "fx" / f"{k}.mp3") for k, v in effects().items()}
    bg = {k: save(long(f()), OUT / "bg" / f"{k}.mp3", -30, "128k") for k, f in
          {"music-lesson": bg_lesson, "music-story": bg_story, "music-quiz": bg_quiz, "yard": bg_yard, "kitchen": bg_kitchen, "car": bg_car}.items()}
    parts, at = [], 0.
    for k, v in fx.items():
        if k.startswith("countdown") and k != "countdown-03s": continue
        parts.append((at, v, .8, 0)); at += len(v) / SR + .45
    for k, v in bg.items():
        n = min(len(v), int(9 * SR)); x = v[:n].copy(); r = np.linspace(0, 1, SR)[:, None]; x[:SR] *= r; x[-SR:] *= r[::-1]
        parts.append((at, x, 3.2, 0)); at += n / SR + .2
    save(mix(at, parts), OUT / "preview.mp3")
    for k, v in {**fx, **bg}.items(): print(f"{k:18s} {len(v) / SR:6.2f} s")


if __name__ == "__main__":
    main()
