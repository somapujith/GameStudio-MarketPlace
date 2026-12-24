"""Instruments, drums and mixing for the original Iron Warrior soundtrack.

Everything is computed: plucked strings are Karplus-Strong loops, amplifiers are waveshapers behind a
minimum-phase speaker cabinet, cymbals are banks of inharmonic modes. No samples or recordings are read.
"""
import numpy as np
from functools import lru_cache
from scipy import signal as sg
from scipy.ndimage import maximum_filter1d, uniform_filter1d

SR = 44100
rng = np.random.default_rng(20261)


def hz(midi):
    return 440.0 * 2 ** ((midi - 69) / 12)


def db(x):
    return 10 ** (x / 20)


def filt(x, kind, f, order=2):
    return sg.sosfilt(sg.butter(order, f, kind, fs=SR, output="sos"), x, axis=-1)


def peak(x, f, gain, q=0.9):
    a, w = 10 ** (gain / 40), 2 * np.pi * f / SR
    al, c = np.sin(w) / (2 * q), np.cos(w)
    b0, a0 = 1 + al * a, 1 + al / a
    return sg.lfilter([b0, -2 * c, 1 - al * a], [a0, -2 * c, 1 - al / a], x, axis=-1)


def shelf(x, f, gain, high=True):
    split = filt(x, "high" if high else "low", f, 1)
    return x + (db(gain) - 1) * split


# ---------------------------------------------------------------- strings
@lru_cache(maxsize=None)
def pluck(midi, seconds, mute, take, bright=0.5, t60=5.0):
    """One plucked string. mute shortens the loop and darkens it like the side of a picking hand."""
    r = np.random.default_rng(hash((midi, int(seconds * 1000), mute, take)) & 0xFFFFFFFF)
    f = hz(midi) * 2 ** (r.normal(0, 1.6) / 1200)
    s = 0.5 if mute else 0.5 - 0.34 * bright
    decay = 0.34 if mute else t60 * (110 / f) ** 0.35
    g = 10 ** (-3 / (f * decay))
    period = SR / f - s
    whole = int(period) - 1
    d = period - whole  # third-order Lagrange interpolation around the middle taps
    lag = np.array([-(d - 1) * (d - 2) * (d - 3) / 6, d * (d - 2) * (d - 3) / 2, -d * (d - 1) * (d - 3) / 2, d * (d - 1) * (d - 2) / 6])
    loop = np.convolve(lag, [1 - s, s]) * g
    den = np.zeros(whole + len(loop))
    den[0] = 1
    den[whole:] -= loop
    n = int(seconds * SR)
    x = np.zeros(n)
    burst = min(int(period) + 1, n)
    pick = r.uniform(-1, 1, burst)
    pick = sg.lfilter([1], [1, -(0.55 if mute else 0.25)], pick) * np.hanning(burst * 2)[burst // 2: burst // 2 + burst] ** 0.3
    x[:burst] = pick - pick.mean()
    comb = max(1, int(period * (0.11 + 0.03 * r.random())))
    x[comb:] -= 0.85 * x[:-comb].copy()
    y = sg.lfilter([1], den, x)
    tap = max(1, int(period * 0.17))
    y[tap:] -= 0.6 * y[:-tap].copy()
    click = r.normal(0, 1, min(n, 130)) * np.exp(-np.arange(min(n, 130)) / 22)
    y[:len(click)] += click * (0.3 if mute else 0.18) * np.abs(y).max()
    y /= np.sqrt(np.mean(y[:min(n, 5000)] ** 2)) + 1e-9
    fade = min(n, 260)
    y[-fade:] *= np.linspace(1, 0, fade)
    return y


def bend(y, cents):
    """Play a rendered string through a moving pitch (slides, bends, vibrato)."""
    pos = np.cumsum(2 ** (cents / 1200))
    return np.interp(pos, np.arange(len(y)), y, right=0)


def add(buf, start, y, gain=1.0):
    i = int(round(start * SR))
    if i < 0:
        y, i = y[..., -i:], 0
    n = min(y.shape[-1], buf.shape[-1] - i)
    if n > 0:
        buf[..., i:i + n] += y[..., :n] * gain


# ---------------------------------------------------------------- amplifier and cabinet
@lru_cache(maxsize=None)
def cabinet(seed, tilt=0.0):
    r = np.random.default_rng(seed)
    pts = [(0, -60), (45, -26), (75, -7), (105, 1.5), (150, 1.5), (240, 0), (380, -2), (560, -1.5), (850, -.5), (1300, .5), (2000, 2),
           (2700, 3.5), (3400, 2), (4200, -2), (5000, -8), (6200, -18), (8000, -30), (11000, -46), (22050, -80)]
    f = np.geomspace(20, 22050, 600)
    mag = np.interp(np.log(f), np.log([max(p[0], 10) for p in pts]), [p[1] for p in pts])
    ripple = np.interp(np.log(f), np.log(np.geomspace(20, 22050, 42)), r.normal(0, 1.35, 42))
    mag = mag + ripple + tilt * np.log2(f / 900)
    ff = np.concatenate([[0], f])
    ff[-1] = 22050
    fir = sg.firwin2(2047, ff, np.concatenate([[0], db(mag)]), fs=SR)
    ir = sg.minimum_phase(fir, method="homomorphic", half=True)
    ir = np.pad(ir, (0, 900))
    for ms, level in ((1.9, .16), (3.7, -.11), (6.4, .08), (10.3, .05)):  # close walls of the booth
        k = int(ms * SR / 1000)
        ir[k:] += level * ir[:-k].copy()
    return ir


def amp(di, gain, cab_seed, tight=105, tilt=0.0, sag=0.25):
    x = filt(di, "high", tight, 2)
    x = x + 0.9 * filt(x, "band", (620, 1900), 1)
    env = np.sqrt(sg.lfilter([1 - 0.9993], [1, -0.9993], x * x) + 1e-9)
    x = x / (1 + sag * env)
    up = sg.resample_poly(x, 4, 1) * gain
    up = np.tanh(up + 0.18) - np.tanh(0.18)
    up = sg.sosfilt(sg.butter(1, 130, "high", fs=SR * 4, output="sos"), up)
    up = np.tanh(up * 2.4 - 0.1)
    y = sg.resample_poly(up, 1, 4)
    return sg.fftconvolve(y, cabinet(cab_seed, tilt))[:len(di)]


# ---------------------------------------------------------------- drums (cached one-shots with round robins)
def env(n, tau, attack=0.0004):
    t = np.arange(n) / SR
    return np.exp(-t / tau) * np.minimum(1, t / attack)


@lru_cache(maxsize=None)
def kick(rr, deep=False):
    n, r = int(.42 * SR), np.random.default_rng(900 + rr)
    t = np.arange(n) / SR
    base = 46 if deep else 53
    f = base + 135 * np.exp(-t / .011) + 48 * np.exp(-t / .042)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * env(n, .13 if deep else .095)
    knock = filt(r.normal(0, 1, n), "band", (150, 480)) * env(n, .018) * .9
    beater = filt(r.normal(0, 1, n), "band", (2600, 6500)) * env(n, .0045) * 1.15
    return np.tanh((body * 1.25 + knock + beater) * 1.5)


@lru_cache(maxsize=None)
def snare(rr, fat=False):
    n, r = int(.5 * SR), np.random.default_rng(700 + rr)
    t = np.arange(n) / SR
    base = 172 if fat else 196
    shell = sum(a * np.sin(2 * np.pi * (base * k * t + .55 * (1 - np.exp(-t / .012))) + p) * env(n, d)
                for k, a, d, p in ((1, 1, .072, 0), (1.72, .55, .046, 1), (2.41, .34, .031, 2), (3.3, .2, .021, .4)))
    wires = r.normal(0, 1, n)
    wires = filt(wires, "band", (1700, 9800), 1) * (0.8 * env(n, .05) + .42 * env(n, .15 if fat else .115))
    crack = filt(r.normal(0, 1, n), "high", 2500) * env(n, .0035) * 1.4
    return np.tanh((shell * 1.05 + wires * 1.35 + crack) * 1.25)


@lru_cache(maxsize=None)
def modes(seed, count, lo, hi, long, short, seconds, attack=.0008):
    n, r = int(seconds * SR), np.random.default_rng(seed)
    t = np.arange(n) / SR
    f = np.exp(r.uniform(np.log(lo), np.log(hi), count))
    out = np.zeros(n)
    for k in f:
        life = long * (short / long) ** (np.log(k / lo) / np.log(hi / lo)) * r.uniform(.7, 1.3)
        out += r.uniform(.3, 1) * (k / lo) ** -.12 * np.sin(2 * np.pi * k * t + r.uniform(0, 6.28)) * np.exp(-t / life)
    return out * np.minimum(1, t / attack) / np.sqrt(count)


@lru_cache(maxsize=None)
def hat(rr, length):
    seconds = min(.7, length * 6)
    n, r = int(seconds * SR), np.random.default_rng(500 + rr)
    metal = modes(31 + rr % 4, 60, 3200, 15500, length * 1.5, length * .9, seconds)
    hiss = filt(r.normal(0, 1, n), "band", (6500, 15000), 1) * env(n, length)
    return filt(metal * .8 + hiss * .8, "high", 5200) * 1.1


@lru_cache(maxsize=None)
def crash(rr):
    sides = []
    for side in (0, 1):
        r = np.random.default_rng(300 + rr * 2 + side)
        n = int(2.8 * SR)
        wash = modes(100 + rr * 2 + side, 170, 380, 15000, 1.25, .42, 2.8, .003)
        hiss = filt(r.normal(0, 1, n), "band", (3500, 14000), 1) * (env(n, .5, .004) * .4 + env(n, .03) * .7)
        sides.append(filt(wash * 1.1 + hiss, "high", 420))
    return np.array(sides)


@lru_cache(maxsize=None)
def ride(rr):
    ping = modes(210 + rr, 26, 2700, 11000, .32, .12, 1.1)
    wash = modes(250, 70, 900, 13000, .8, .4, 1.1, .006)
    return filt(ping * 1.1 + wash * .4, "high", 900)


@lru_cache(maxsize=None)
def tom(midi, rr):
    n, r = int(.6 * SR), np.random.default_rng(400 + rr + midi)
    t = np.arange(n) / SR
    f = hz(midi) * (1 + .42 * np.exp(-t / .028))
    ph = 2 * np.pi * np.cumsum(f) / SR
    body = np.sin(ph) * env(n, .17) + .35 * np.sin(1.59 * ph) * env(n, .07) + .16 * np.sin(2.14 * ph) * env(n, .05)
    stick = filt(r.normal(0, 1, n), "band", (900, 5200)) * env(n, .007) * .9
    return np.tanh((body + stick) * 1.35)


@lru_cache(maxsize=None)
def anvil(rr):
    """Struck plate for the industrial tracks: a few strong modes, driven."""
    y = modes(610 + rr, 22, 420, 7800, .19, .05, .8) + .5 * env(int(.8 * SR), .006) * np.random.default_rng(rr).normal(0, 1, int(.8 * SR))
    return np.tanh(y * 2.2) * .7


# ---------------------------------------------------------------- synthesisers
def table(kind, midi, cutoff, res=1.0):
    k = np.arange(1, max(2, int(min(17000, SR / 2) / hz(midi))))
    f = k * hz(midi)
    a = 1 / k if kind == "saw" else np.where(k % 2, 1 / k, 0) if kind == "square" else np.where(k % 2, 1 / k, .35 / k)
    ratio = f / cutoff
    a = a * (1 / np.sqrt(1 + ratio ** 6)) * (1 + res * np.exp(-(np.log2(ratio + 1e-9) / .35) ** 2))
    phase = np.arange(2048) / 2048
    return (a[:, None] * np.sin(2 * np.pi * k[:, None] * phase)).sum(0)


@lru_cache(maxsize=None)
def tables(kind, midi, res):
    return [table(kind, midi, c, res) for c in np.geomspace(180, 14000, 12)]


def osc(kind, midi, n, cutoff, detune=0.0, phase=0.0, res=1.0):
    """Wavetable oscillator with a moving resonant low-pass: cutoff is a scalar or an array in Hz."""
    bank = np.array([np.append(t, t[0]) for t in tables(kind, midi, res)])
    ph = (np.arange(n) * hz(midi) * 2 ** (detune / 1200) / SR + phase) % 1 * 2048
    i = ph.astype(int)
    fr = ph - i
    pos = np.clip(np.log(np.broadcast_to(cutoff, n) / 180) / np.log(14000 / 180) * 11, 0, 10.999)
    b = pos.astype(int)
    m = pos - b
    lo = bank[b, i] * (1 - fr) + bank[b, i + 1] * fr
    hi = bank[b + 1, i] * (1 - fr) + bank[b + 1, i + 1] * fr
    return lo * (1 - m) + hi * m


def pad(midis, seconds, cut0, cut1, take=0):
    n = int(seconds * SR)
    r = np.random.default_rng(take + 77)
    cut = np.geomspace(cut0, cut1, n)
    out = np.zeros((2, n))
    for m in midis:
        for d, p in ((-11, -.8), (-5, .5), (1, 0), (6, -.5), (12, .8)):
            y = osc("saw", m, n, cut, d + r.normal(0, 1), r.random(), .3)
            out[0] += y * np.sqrt((1 - p) / 2)
            out[1] += y * np.sqrt((1 + p) / 2)
    a = min(n // 3, int(.12 * SR))
    e = np.ones(n)
    e[:a] = np.linspace(0, 1, a) ** .7
    e[-a:] *= np.linspace(1, 0, a)
    return out * e / np.sqrt(len(midis))


# ---------------------------------------------------------------- space and mixing
@lru_cache(maxsize=None)
def room(seconds, lo, hi, pre, seed):
    n = int(seconds * SR * 1.6)
    r = np.random.default_rng(seed)
    t = np.arange(n) / SR
    out = []
    for _ in range(2):
        y = r.normal(0, 1, n)
        dark = filt(y, "low", hi * .35) * np.exp(-6.9 * t / seconds)
        air = filt(y, "high", hi * .35) * np.exp(-6.9 * t / (seconds * .55))
        y = filt(filt(dark + air, "high", lo), "low", hi)
        y[:int(.004 * SR)] *= np.linspace(0, 1, int(.004 * SR))
        out.append(np.concatenate([np.zeros(int(pre * SR)), y]))
    out = np.array(out)
    return out / np.sqrt((out ** 2).sum(-1, keepdims=True))


def reverb(x, *a):
    x = np.atleast_2d(x)
    ir = room(*a)
    return np.array([sg.fftconvolve(x[min(i, len(x) - 1)], ir[i])[:x.shape[-1]] for i in (0, 1)])


def smooth_env(level, attack, release):
    """Peak-ish follower: a fast rise and slow fall, computed at 1/32 rate."""
    hop = 32
    m = len(level) // hop
    p = level[:m * hop].reshape(m, hop).max(1)
    a, b = np.exp(-hop / SR / attack), np.exp(-hop / SR / release)
    out = np.empty(m)
    v = 0.0
    for i, x in enumerate(p.tolist()):
        v = x + (v - x) * (a if x > v else b)
        out[i] = v
    return np.interp(np.arange(len(level)), np.arange(m) * hop + hop / 2, out)


def compress(x, threshold, ratio, attack=.008, release=.12, key=None):
    level = np.abs(np.atleast_2d(x if key is None else key)).max(0)
    e = 20 * np.log10(smooth_env(level, attack, release) + 1e-7)
    over = np.maximum(0, e - threshold)
    return x * db(-over * (1 - 1 / ratio))


def loudness(x):
    """Integrated loudness (ITU-R BS.1770 weighting and gates)."""
    x = np.atleast_2d(x)
    y = sg.lfilter([1.53090959, -2.65116903, 1.16916686], [1, -1.66363794, .71238065], x, axis=-1)
    y = sg.lfilter([1, -2, 1], [1, -1.98916967, .98919159], y, axis=-1)
    hop, win = int(.1 * SR), int(.4 * SR)
    p = np.cumsum(np.concatenate([np.zeros((len(y), 1)), y ** 2], 1), 1)
    starts = np.arange(0, y.shape[-1] - win, hop)
    blocks = ((p[:, starts + win] - p[:, starts]) / win).sum(0)
    l = -.691 + 10 * np.log10(blocks + 1e-12)
    keep = blocks[l > -70]
    if not len(keep):
        return -99.0
    gate = -.691 + 10 * np.log10(keep.mean()) - 10
    return -.691 + 10 * np.log10(blocks[(l > -70) & (l > gate)].mean())


def limit(x, ceiling=-1.4, look=.0035, release=.09):
    c = db(ceiling)
    over = np.maximum(1, np.abs(sg.resample_poly(x, 4, 1, axis=-1)).max(0).reshape(-1, 4).max(1) / c)
    w = int(look * SR)
    held = maximum_filter1d(over, 2 * w + 1)
    held = smooth_env(held, 1e-5, release) if held.max() > 1 else held
    held = np.maximum(uniform_filter1d(held, w), 1)
    held = np.maximum(held, over)
    return x / held
