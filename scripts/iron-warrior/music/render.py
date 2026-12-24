"""Render the original Iron Warrior soundtrack: python scripts/iron-warrior/music/render.py [song ...] [--wav DIR]

Needs Python with numpy and scipy, plus ffmpeg. Writes public/iron-warrior/music/<id>.mp3 at about -14 LUFS.
"""
import re
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np
from synth import (SR, add, amp, anvil, bend, compress, crash, db, filt, hat, kick, limit, loudness, osc, pad, peak, pluck, reverb, ride, shelf, snare,
                   smooth_env, tom)
from songs import SONGS

OUT = Path(__file__).resolve().parents[3] / "public/iron-warrior/music"
VEL = {"X": 1.0, "x": .74, "o": .4}


def tokens(rows, bars, steps):
    """Flatten bars into (step, kind, pitch, length) with holds joined across bar lines."""
    out = []
    for i in range(bars * steps):
        tok = rows[(i // steps) % len(rows)][i % steps]
        if tok == ".":
            if out and out[-1][4]:
                out[-1][3] += 1
        elif tok == "-":
            if out:
                out[-1][4] = False
        else:
            kind, pitch, tail = re.fullmatch(r"([A-Za-z]?)(-?\d+)([v/b]*)", tok).groups()
            out.append([i, kind + tail, int(pitch), 1, True])
    return out


def render(song):
    r = np.random.default_rng(song["seed"])
    steps, root = song["steps"], song["root"]
    step = 240 / song["bpm"] / steps
    bars = sum(s["bars"] for s in song["sections"])
    n = int((bars * steps * step + 3.2) * SR)
    di = np.zeros((4, n))          # four guitar performances
    bass, lead, kicks, sub = (np.zeros(n) for _ in range(4))
    drums, cymbals, synth, pads, fx = (np.zeros((2, n)) for _ in range(5))
    guitar_gain = np.ones(n)
    lofi = np.zeros(n)

    def when(i):
        swing = song["swing"] * step if i % 2 and steps == 16 else 0
        return i * step + swing

    def hit(lane, t, v):
        t += r.normal(0, .0022)
        v *= r.uniform(.9, 1.06)
        rr = int(r.integers(4))
        if lane == "K":
            add(kicks, t, kick(rr, bool(song.get("deep"))), v)
        elif lane == "S":
            y = snare(rr, bool(song.get("fat")))
            y = y if v > .6 else filt(y, "low", 5200, 1)
            add(drums, t, np.array([y, y]), v * .92)
            if song.get("clap") and v > .6:
                for k, d in enumerate((0, .011, .021)):
                    c = filt(r.normal(0, 1, 4200) * np.exp(-np.arange(4200) / (300 if k < 2 else 1700)), "band", (900, 5200), 1)
                    add(drums, t + d, np.array([c * .8, c]) * .3, v)
        elif lane in "HO":
            y = hat(rr, .034 if lane == "H" else .24)
            add(cymbals, t, np.array([y * .55, y]) * (.46 if lane == "H" else .5), v)
        elif lane == "R":
            y = ride(rr)
            add(cymbals, t, np.array([y, y * .5]) * .42, v)
        elif lane == "C":
            y = crash(rr % 2)
            add(cymbals, t, y if rr < 2 else y[::-1], v * .74)
        elif lane == "A":
            y = anvil(rr)
            add(drums, t, np.array([y * .9, y * .45]) if rr % 2 else np.array([y * .45, y * .9]), v * .4)
        else:
            m, p = dict(T=(50, .35), U=(45, .5), V=(41, .68))[lane]
            y = tom(m, rr)
            add(drums, t, np.array([y * (1 - p), y * p]) * 1.5, v)

    at = 0
    for si, sec in enumerate(song["sections"]):
        count, t0 = sec["bars"], when(at)
        i0, i1 = int(t0 * SR), int((at + count * steps) * step * SR)
        if "g" in sec:
            for i, kind, pitch, length, _ in tokens(sec["g"], count, steps):
                t, muted = when(at + i), kind in "pm"
                long = 5.5 if sec.get("ring") else min(5.5, length * step)
                hold = min(long, .3) if muted else long + .012
                shape = {"P": ((0, 1), (7, .8), (12, .62)), "p": ((0, 1), (7, .62)), "m": ((0, 1.15),), "o": ((0, 1),), "D": ((0, 1), (12, .8))}[kind]
                accent = (1.12 if i % (steps // 4) == 0 else .93) * (.88 if muted else 1)
                for take in range(4 if sec.get("wide") or sec.get("ring") else 2):
                    late = abs(r.normal(0, .0042)) + .0012 * take
                    for k, (semi, level) in enumerate(shape):
                        y = pluck(root + pitch + semi, round(hold, 3), muted, take * 2 + int(r.integers(2)), .56, 5.5)
                        add(di[take], t + late + k * r.uniform(.0008, .0035), y, level * accent * r.uniform(.93, 1.05))
                if sec.get("b") == "follow":
                    low = root + pitch - 12
                    low += 12 if low < 25 else 0
                    y = pluck(low, round(max(.12, min(long, 4) * (.85 if muted else 1)), 3), False, int(r.integers(3)), .3, 3.4)
                    add(bass, t + abs(r.normal(0, .002)), y, .95 * accent)
                    m = max(int(min(long, 4) * SR), 2000)
                    s = np.sin(2 * np.pi * 440 * 2 ** ((low - 69) / 12) * np.arange(m) / SR)
                    s *= np.minimum(1, np.arange(m) / 300) * np.minimum(1, (m - np.arange(m)) / 600) * np.exp(-np.arange(m) / SR / 1.6)
                    add(sub, t, s, .9)
            guitar_gain[i0:i1] = db(-sec.get("quiet", 0) - (1.6 if sec.get("solo") else 0))
        if sec.get("lofi"):
            lofi[i0:i1] = 1
        if "lead" in sec:
            events, prev = tokens(sec["lead"], count, steps), None
            for i, flags, pitch, length, _ in events:
                note = song["lead_root"] + pitch
                long = length * step * (1.0 if length > 1 else 1.08) + (.35 if "v" in flags and length > 5 else .02)
                t = np.arange(int(long * SR)) / SR
                cents = np.zeros(len(t))
                if "b" in flags:
                    cents = -200 * (1 - np.clip(t / min(.17, long * .5), 0, 1) ** 1.6)
                elif "/" in flags and prev:
                    cents = (prev - note) * 100 * np.clip(1 - t / .085, 0, 1)
                deep = 26 if set(flags) & set("vb") else 0
                cents = cents + deep * np.sin(2 * np.pi * 5.5 * np.maximum(0, t - .2)) * np.clip((t - .2) / .3, 0, 1)
                y = bend(pluck(note, round(long + .3, 3), False, i % 4, .8, 9.0), cents)
                y[-300:] *= np.linspace(1, 0, 300)
                add(lead, when(at + i) + r.normal(0, .003) + .004, y, 1.0)
                prev = note
        for key, cutkey in (("arp", "arpcut"), ("seq", "seqcut")):
            if key not in sec:
                continue
            c0, c1 = sec[cutkey]
            rows = sec[key] if key == "seq" else [sec[key]]
            total = count * steps
            for i in range(total):
                p = int(rows[(i // steps) % len(rows)][i % steps])
                m = int(step * .92 * SR) if key == "arp" else int(step * 1.05 * SR)
                top = c0 * (c1 / c0) ** (i / total)
                sweep = top * (.35 + 1.5 * np.exp(-np.arange(m) / SR / .07)) * (1.25 if i % 4 == 0 else 1)
                e = np.minimum(1, np.arange(m) / 90) * np.minimum(1, (m - np.arange(m)) / 250)
                base = root + p + (0 if key == "seq" else 12)
                a, b2 = osc("saw", base, m, sweep, -7, .1, 1.6), osc("saw", base, m, sweep, 7, .6, 1.6)
                q = osc("square", base - 12, m, sweep * .7, 0, 0, .6) * .7
                side = .16 * (1 if i % 2 else -1)
                add(synth, when(at + i), np.array([(a * .8 + b2 * .35) * (1 - side) + q, (a * .35 + b2 * .8) * (1 + side) + q]) * e, .8)
        if "pad" in sec:
            for b in range(count):
                chord = tuple(root + 12 + x for x in sec["pad"][b % len(sec["pad"])])
                y = pad(chord, steps * step + .12, 900, 2600 if sec.get("wide") else 1500, b % 2)
                add(pads, when(at + b * steps), y, .5)
                if sec.get("choir"):
                    for f, g in ((520, 6), (1150, 5), (2600, 4)):
                        y = peak(y, f, g, 3)
                    add(pads, when(at + b * steps) + .02, y[::-1], .22)
        if sec.get("riser"):
            m = int(2 * steps * step * SR)
            t = np.arange(m) / m
            noise = r.normal(0, 1, (2, m))
            up = sum(filt(noise, "band", (f, f * 2.2), 1) * np.exp(-((t - c) / .2) ** 2) for f, c in ((400, .1), (900, .35), (2000, .6), (4200, .82), (7000, 1)))
            add(fx, when(at + count * steps) - m / SR, up * t ** 2.2 * np.minimum(1, (1 - t) * 60), .55)
        for lane, text in sec.get("d", {}).items():
            rows = text.split("|")
            for b in range(count):
                last = "fill" in sec and b == count - 1
                fourth = b % 4 == 3 and not last
                if last and lane not in "C":
                    continue
                row = rows[b % len(rows)] if lane != "C" or len(rows) != 2 else rows[b % 4 and 1]
                for i, ch in enumerate(row):
                    if ch in VEL:
                        hit(lane, when(at + b * steps + i), VEL[ch])
                    elif fourth and lane == "S" and i == steps - 1:
                        hit("S", when(at + b * steps + i), .42)
        if "fill" in sec:
            for lane, row in song["fills"][sec["fill"]].items():
                for i, ch in enumerate(row):
                    if ch in VEL:
                        hit(lane, when(at + (count - 1) * steps + i), VEL[ch] * (.8 + .2 * i / steps))
        at += count * steps

    # ---- channels
    gain = song["gain"]
    left, right = amp(di[0], gain, 3), amp(di[1], gain * .94, 8, 110, .3)
    if di[2].any():
        left += .62 * amp(di[2], gain * .6, 14, 120, .7)
        right += .62 * amp(di[3], gain * .6, 19, 120, .5)
    guitars = np.array([left + .1 * right, right + .1 * left]) * guitar_gain
    if lofi.any():
        thin = filt(filt(guitars, "high", 480), "low", 2600) * 1.3
        w = smooth_env(lofi, .004, .004)
        guitars = guitars * (1 - w) + thin * w
    guitars = compress(peak(guitars, 420, -1.5, .8), -13, 1.8, .012, .16)

    grit = np.tanh(filt(bass, "band", (240, 2600), 1) * 1.6) * .5
    bass_mix = filt(np.tanh(filt(bass, "low", 900) * .55) + grit * .55, "high", 34) + .55 * sub
    bass_mix = compress(bass_mix, -14, 4, .006, .1)
    solo = amp(lead, 9, 27, 190, -.35, .1)
    solo = filt(solo, "high", 220)

    kick_env = smooth_env(np.abs(kicks), .001, .085)
    duck = 1 - .5 * np.clip(kick_env / (kick_env.max() + 1e-9), 0, 1)
    dry = drums + kicks
    ambience = reverb(drums + .1 * kicks, .62 if song.get("fat") else .45, 260, 7600, .004, 5)
    kit = dry + .24 * ambience + .06 * reverb(cymbals, .7, 500, 9000, .008, 6)
    crushed = compress(dry, -26, 8, .002, .07) * 1.9
    kit = kit + .3 * crushed

    def set_level(x, target):
        x = np.array([x, x]) if x.ndim == 1 else x
        level = loudness(x)
        return x * db(target - level) if level > -90 else x

    echo = np.zeros((2, n))
    for k in range(1, 5):
        d = int(k * 3 * step * SR)
        echo[(k + 1) % 2, d:] += filt(solo, "low", 3600, 1)[:-d] * .3 * .62 ** k
    solo2 = np.array([solo, solo]) + echo + .2 * reverb(np.array([solo, solo]), 1.7, 350, 6200, .024, 9)
    pads = filt(pads, "high", 190)
    pads = (pads + .3 * reverb(pads, 2.2, 300, 6500, .02, 12)) * (1 - .35 * (1 - duck) * 2)
    synth_bed = filt(synth, "high", 62) * (1 - (1 - duck) * .9)

    stems = dict(drums=set_level(kit, -15.6), cymbals=set_level(filt(cymbals, "high", 300), -27), bass=set_level(bass_mix * duck, -20.5), guitars=set_level(guitars, -17.4),
                 lead=set_level(solo2, -20.6), pads=set_level(pads, -27.5), synth=set_level(synth_bed, song.get("synth", -20.5 if song.get("clap") else -25)), fx=set_level(fx, -30))
    mix = sum(stems.values())
    lead_env = smooth_env(np.abs(solo), .02, .25)
    mix -= stems["guitars"] * .13 * np.clip(lead_env / (lead_env.max() + 1e-9) * 2, 0, 1)

    # ---- mastering
    mix = filt(mix, "high", 28)
    low = filt((mix[0] + mix[1]) / 2, "low", 120)
    side = filt((mix[0] - mix[1]) / 2, "high", 130)
    mid = (mix[0] + mix[1]) / 2
    mix = np.array([mid + side, mid - side])
    mix = mix * db(-15 - loudness(mix))
    mix = compress(mix, -13, 1.7, .02, .18)
    mix = shelf(shelf(mix, 3200, -2.6), 11000, 1.2)
    mix = np.tanh(mix * 1.05) / 1.05
    for _ in range(3):
        mix = limit(mix * db(-14.0 - loudness(mix)))
    tail = n - int(2.2 * SR)
    mix[:, tail:] *= np.linspace(1, 0, n - tail) ** 1.7
    return mix, stems


def save(path, x):
    pcm = np.clip(x.T * 32767 + np.random.default_rng(1).triangular(-1, 0, 1, x.T.shape), -32768, 32767).astype("<i2")
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2), w.setsampwidth(2), w.setframerate(SR), w.writeframes(pcm.tobytes())


if __name__ == "__main__":
    args = sys.argv[1:]
    wavs = Path(args[args.index("--wav") + 1]) if "--wav" in args else None
    names = [a for a in args if a in SONGS] or list(SONGS)
    OUT.mkdir(parents=True, exist_ok=True)
    for name in names:
        mix, stems = render(SONGS[name])
        folder = wavs or OUT
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / f"{name}.wav"
        save(path, mix)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(path), "-c:a", "libmp3lame", "-b:a", "128k", "-joint_stereo", "1", "-map_metadata", "-1",
                        "-metadata", f"title={SONGS[name]['title']}", "-metadata", "artist=Jalebi Games", str(OUT / f"{name}.mp3")], check=True)
        if not wavs:
            path.unlink()
        print(f"{name}: {mix.shape[1] / SR:.1f} s, {loudness(mix):.1f} LUFS, peak {20 * np.log10(np.abs(mix).max()):.2f} dB; " +
              ", ".join(f"{k} {loudness(v):.0f}" for k, v in stems.items() if np.abs(v).max() > 0))
