"""The scores. Original riffs and melodies written for Iron Warrior (composition: Jalebi Games).

One token per step (16 steps a bar, 12 in the shuffle). Numbers are semitones above the song's root.
Guitar and bass:  P chord ringing, p chord palm-muted, m single note muted, o single note open, D octave dyad,
                  . hold, - silence.
Lead:             n note, v with vibrato, / slide from the note before, b bend up into it.
Drums:            K kick S snare H hat O open hat R ride C crash A anvil T/U/V toms; X hard, x normal, o soft.
"""


def B(*bars):
    return [b.split() for b in bars]


SONGS = {}

# ------------------------------------------------------------------ 1. hard rock, 126 bpm, E
r1 = B("P0 . - p0 - p0 P10 . - p0 P0 . p0 P7 . -", "P0 . - p0 - p0 P8 . - p0 P3 . P1 . p0 p0",
       "P0 . - p0 - p0 P10 . - p0 P0 . p0 P7 . -", "P3 . p3 P1 . p1 P0 . . . - p0 P-2 . P-1 .")
v1 = B("p0 - p0 - p0 p0 - p0 P3 . - - p0 - p0 -", "p0 - p0 - p0 p0 - p0 P1 . - - P-2 . . -",
       "p0 - p0 - p0 p0 - p0 P3 . - - p0 - p0 -", "p0 - p0 p0 P5 . - p5 P3 . - p3 P1 . P-2 .")
c1 = B("P0 . . . . . P0 . P0 . . . P3 . . .", "P5 . . . . . P5 . P5 . . . P8 . . .",
       "P10 . . . . . P10 . . . P8 . . . P7 .", "P3 . . . P-2 . . . P0 . . p0 p0 - P-2 .")
SONGS["cold-start"] = dict(
    title="Cold Start", bpm=126, root=40, steps=16, gain=7, seed=11, swing=.06, lead_root=64,
    fills=[dict(K="X.....x.X.......", S="X.x.X.xxX.xxXxXx"), dict(K="X...X...X...X...", S="X..xX..x....XxXx", T="....x.x.X.X.....", V="..........X.X.X."),
           dict(K="X.....X.....X...", S="....X..xxxxxX.X.", H="x.x.x.x.........")],
    sections=[
        dict(n="intro", bars=2, g=r1[:2], lofi=1, d=dict(H="x...x...x...x...")),
        dict(n="intro", bars=4, g=r1, b="follow", d=dict(C="X...............|................", K="X..x.xx..xX.....", S="....X.......X...", H="x.x.x.x.x.x.x.x."), fill=1),
        dict(n="verse", bars=8, g=v1, b="follow", quiet=1.5, d=dict(K="X..x....X.x.....", S="....X.......X..o", H="xoxoxoxoxoxoxoxo"), fill=0,
             lead=B("- - - - - - - - - - - - - - - -", "- - - - - - - - 12 . 10 . 7v . . .", "- - - - - - - - - - - - - - - -", "- - - - - - - - - - - - 3 5 6 7")),
        dict(n="pre", bars=4, g=B("P5 . . . p5 p5 P5 . p5 p5 P7 . . . p7 p7", "P8 . . . p8 p8 P8 . p8 p8 P7 . . . p7 p7"), b="follow",
             d=dict(K="X...X...X...X...", T="X.x.X.x.X.x.X.x.", V="..x...x...x...x.", S="............X..."), riser=1, fill=2),
        dict(n="chorus", bars=8, g=c1, b="follow", pad=[(12, 19, 24, 27), (17, 24, 29), (10, 17, 22, 26), (15, 19, 22)], wide=1,
             d=dict(C="X...............|................", K="X.....x.X..x....", S="....X.......X...", R="x.x.x.x.x.x.x.x."), fill=1,
             lead=B("12v . . . . . 15 . 14 . . . 12 . 10 .", "12v . . . . . . . 8/ . . . 10 . . .", "14v . . . . . 17 . 15 . . . 14 . 12 .", "10v . . . 8 . . . 7v . . . . . . .")),
        dict(n="riff", bars=4, g=r1, b="follow", d=dict(C="X...............|................", K="X..x.xx..xX.....", S="....X.......X...", H="x.x.x.x.x.x.x.x."), fill=0),
        dict(n="verse", bars=4, g=v1, b="follow", quiet=1.5, d=dict(K="X..x....X.x.....", S="....X.......X..o", H="xoxoxoxoxoxoxoxo", A="..............x."), fill=2),
        dict(n="chorus", bars=8, g=c1, b="follow", pad=[(12, 19, 24, 27), (17, 24, 29), (10, 17, 22, 26), (15, 19, 22)], wide=1,
             d=dict(C="X...............|................", K="X.....x.X..x....", S="....X.......X...", R="x.x.x.x.x.x.x.x."), fill=1,
             lead=B("12v . . . . . 15 . 14 . . . 12 . 10 .", "12v . . . . . . . 8/ . . . 10 . . .", "14v . . . . . 17 . 15 . . . 14 . 12 .", "10v . . . 8 . . . 7v . . . . . . .")),
        dict(n="bridge", bars=6, g=B("P0 . . . . . . . . . . . P1 . . .", "P0 . . . . . . . P-2 . . . . . . ."), b="follow", pad=[(12, 19, 24), (12, 19, 22)],
             d=dict(C="X...............|................", K="X.........x.....", S="........X.......", H="x...x...x...x..."), fill=2, riser=1),
        dict(n="solo", bars=8, g=r1, b="follow", d=dict(C="X...............|................", K="X..x.xx..xX.....", S="....X.......X...", H="x.x.x.x.x.x.x.x."), fill=0, solo=1,
             lead=B("19b . . 17 19 . 22v . . . 19 17 15 17 15 12", "10 12 15 12 10 12 7v . . . . . 10 . 12 .", "24b . . . 22 . 24v . . . 27 24 22 24 22 19", "17 . 19/ . . . 17 15 14 . 12v . . . . .",
                    "12 15 17 12 15 17 19 15 17 19 22 17 19 22 24 19", "27b . . . . . 24 . 26v . . . 24 . 22 .", "24 22 19 22 19 17 19 17 15 17 15 12 15 12 10 7", "12b . . . 15/ . . . 19v . . . . . . .")),
        dict(n="chorus", bars=8, g=c1, b="follow", pad=[(12, 19, 24, 27), (17, 24, 29), (10, 17, 22, 26), (15, 19, 22)], wide=1,
             d=dict(C="X.......x.......|................", K="X.x...x.X.x..x..", S="....X.......X...", R="x.x.x.x.x.x.x.x."), fill=1,
             lead=B("12v . . . . . 15 . 14 . . . 12 . 10 .", "12v . . . . . . . 8/ . . . 10 . . .", "14v . . . . . 17 . 15 . . . 14 . 12 .", "10v . . . 8 . . . 7v . . . . . . .")),
        dict(n="end", bars=1, g=B("P0 . . . . . . . . . . . . . . ."), b="follow", d=dict(C="X...............", K="X...............", S="X..............."), ring=1),
    ])

# ------------------------------------------------------------------ 2. slow industrial, 88 bpm, drop D
r2 = B("P0 . . . . p0 p0 . P1 . . P0 . . p0 p0", "P0 . . . . p0 p0 . P6 . . P5 . . P3 .",
       "P0 . . . . p0 p0 . P1 . . P0 . . p0 p0", "P0 . p0 p0 P-2 . . . P1 . . . P3 . P1 .")
pulse = "0 0 12 0 0 13 0 0 12 0 0 7 0 0 13 12".split()
c2 = B("P0 . . . . . . . . . P0 . P0 . . .", "P8 . . . . . . . . . P8 . P3 . . .", "P5 . . . . . . . . . P5 . P5 . . .", "P1 . . . . . . . P3 . . . . . p3 p3")
SONGS["reactor-hymn"] = dict(
    title="Reactor Hymn", bpm=88, root=38, steps=16, gain=16, seed=23, swing=0, lead_root=62, fat=1, deep=1,
    fills=[dict(K="X.....X.X.....X.", S="........X...XxXx", V="....X.X...X....."), dict(K="X..X..X..X..X.X.", S="........X..xX.xx"), dict(K="X...............", A="X.x.X.x.XxXxXxXx", S="............X.X.")],
    sections=[
        dict(n="intro", bars=4, arp=pulse, arpcut=(260, 1500), pad=[(0, 7, 12), (1, 8, 13)], d=dict(A="....x.......x..o")),
        dict(n="riff", bars=8, g=r2, b="follow", arp=pulse, arpcut=(700, 1500), d=dict(C="X...............|................|................|................", K="X....xx.X..X....", S="........X.......", H="x...x...x...x...", A="....x.......x..."), fill=0),
        dict(n="verse", bars=6, g=B("m0 - - m0 - - m0 m0 - - m1 - m0 - - -", "m0 - - m0 - - m0 m0 - - m3 - m1 - - -"), b="follow", arp=pulse, arpcut=(900, 2600), quiet=2,
             d=dict(K="X.....x...X.....", S="........X.......", H="x.xox.xox.xox.xo", A="...............x"), fill=1, riser=1,
             lead=B("- - - - - - - - 12v . . . . . 13 .", "12 . 7v . . . . . . . . . - - - -", "- - - - - - - - 15v . . . . . 13 .", "12 . 13v . . . . . . . . . - - - -")),
        dict(n="chorus", bars=8, g=c2, b="follow", pad=[(12, 15, 19, 24), (8, 15, 20, 24), (5, 12, 17, 20), (13, 17, 20, 25)], wide=1, choir=1,
             d=dict(C="X...............|........x.......", K="X.....x...x...x.", S="........X.......", R="x...x...x...x..."), fill=0,
             lead=B("12v . . . . . . . 15 . . . 19 . . .", "20v . . . . . 19 . 15v . . . . . . .", "17v . . . . . . . 20 . . . 24 . . .", "25v . . . . . 24 . 20 . . . 22v . . .")),
        dict(n="riff", bars=4, g=r2, b="follow", arp=pulse, arpcut=(1500, 3500), d=dict(C="X...............|................", K="X....xx.X..X....", S="........X.......", H="x.x.x.x.x.x.x.x.", A="....x.......x..."), fill=2),
        dict(n="bridge", bars=6, g=B("- - - - - - - - - - - - - - - -", "- - - - - - - - - - - - - - - -", "p0 p0 - p0 - p0 p0 - p0 - p0 p0 - p0 - -", "p0 p0 - p0 - p0 p0 - P1 . . . P-2 . . ."), b="follow", arp=pulse, arpcut=(300, 5200),
             pad=[(0, 7, 12, 15), (-4, 8, 12, 15)], d=dict(K="X...............|X...............|XX.X.XX.X.XX.X..", S="................|................|........X.......", A="....x.......x..o"), fill=2, riser=1),
        dict(n="chorus", bars=7, g=c2, b="follow", pad=[(12, 15, 19, 24), (8, 15, 20, 24), (5, 12, 17, 20), (13, 17, 20, 25)], wide=1, choir=1, arp=pulse, arpcut=(2500, 4200),
             d=dict(C="X.......x.......|........x.......", K="X.....x...x..xx.", S="........X.......", R="x.x.x.x.x.x.x.x."), fill=0,
             lead=B("12v . . . . . . . 15 . . . 19 . . .", "20v . . . . . 19 . 15v . . . . . . .", "17v . . . . . . . 20 . . . 24 . . .", "25v . . . . . 24 . 20 . . . 22v . . .")),
        dict(n="end", bars=1, g=B("P0 . . . . . . . . . . . . . . ."), b="follow", d=dict(C="X...............", K="X...............", S="X..............."), ring=1),
    ])

# ------------------------------------------------------------------ 3. synth rock, 118 bpm, A
s3 = "0 12 0 7 0 12 3 0 10 0 12 0 7 3 5 7".split()
s3b = "0 12 0 7 0 12 3 0 8 20 8 15 10 22 10 17".split()
walk = "0 12 0 7 0 12 7 0 12 0 12 0 7 12 7 12".split()


def under(*roots):
    return [[str(int(x) + k) for x in walk] for k in roots]


s3c = under(0, -4, 5, -2)
c3 = B("P0 . . P0 . . P0 . - - P0 . P3 . . .", "P8 . . P8 . . P8 . - - P8 . P10 . . .", "P5 . . P5 . . P5 . - - P5 . P8 . . .", "P10 . . P10 . . P10 . - - P7 . P7 . p7 p7")
four = dict(K="X...X...X...X...", H="..x...x...x...x.", S="....X.......X...")
h3 = B("12 . . 15 . . 19v . . . . . 17 . 15 .", "20v . . . . . 19 . . . 15 . 12v . . .", "17 . . 20 . . 24v . . . . . 22 . 20 .", "22v . . . . . 19 . . . . . 22/ . . .")
SONGS["ninety-below"] = dict(
    title="Ninety Below", bpm=118, root=45, steps=16, gain=11, seed=37, swing=0, lead_root=69, clap=1, deep=1,
    fills=[dict(K="X...X...X...X...", S="....X...X.x.XxXx"), dict(K="X...X...X.......", S="X.X.X.XxXxXxXxXx"), dict(K="X...X...X...X...", S="....X..x..x.X.X.", T="........X.X.....")],
    sections=[
        dict(n="intro", bars=4, seq=[s3, s3b], seqcut=(260, 1900), d=dict(K="X...X...X...X...")),
        dict(n="intro", bars=4, seq=[s3, s3b], seqcut=(1900, 2600), d=four, g=B("- - - - - - - - - - - - - - - -", "- - - - - - - - P-2 . . . P-1 . . ."), fill=0),
        dict(n="verse", bars=8, seq=[s3, s3, s3b, s3b], seqcut=(900, 1700), d=dict(K="X...X...X...X..x", H="..x...x...x...x.", S="....X.......X..."), g=B("m0 - m0 m0 - - m0 - m3 - m0 - - - - -", "m0 - m0 m0 - - m0 - m-2 - m0 - - - - -"), quiet=2.5, fill=0,
             lead=B("- - - - 12 . 15 . 14v . . . 12 . . .", "- - - - 10 . 12 . 7v . . . . . . .", "- - - - 12 . 15 . 17v . . . 15 . . .", "- - - - 15 . 14 . 12v . . . . . . .")),
        dict(n="pre", bars=4, seq=under(-4, -2), seqcut=(1500, 6500), d=dict(K="X...X...X...X...", S="x...x...x...x...|x...x...x...x...|x.x.x.x.x.x.x.x.|xxxxxxxxxxxxXXXX"), pad=[(8, 15, 20), (10, 17, 22)], g=B("P8 . . . . . . . . . . . . . . .", "P10 . . . . . . . . . . . . . . ."), b="follow", riser=1),
        dict(n="chorus", bars=8, seq=s3c, seqcut=(3200, 4200), g=c3, b="follow", pad=[(12, 15, 19, 24), (8, 15, 20, 24), (5, 12, 17, 20), (10, 14, 17, 22)], wide=1,
             d=dict(C="X...............|................", K="X...X...X...X...", O="..x...x...x...x.", S="....X.......X..."), fill=1, lead=h3),
        dict(n="verse", bars=6, seq=[s3, s3b], seqcut=(1100, 2200), d=dict(K="X...X...X...X..x", H="x.xxx.xxx.xxx.xx", S="....X.......X..."), g=B("m0 - m0 m0 - - m0 - P3 . - - P1 . - -", "m0 - m0 m0 - - m0 - P-2 . - - - - - -"), b="follow", quiet=2, fill=0,
             lead=B("- - - - 12 . 15 . 14v . . . 12 . . .", "- - - - 10 . 12 . 7v . . . . . . .", "- - - - 12 . 15 . 17v . . . 15 . . .", "- - - - 15 . 14 . 12v . . . . . . .")),
        dict(n="chorus", bars=8, seq=s3c, seqcut=(3200, 4200), g=c3, b="follow", pad=[(12, 15, 19, 24), (8, 15, 20, 24), (5, 12, 17, 20), (10, 14, 17, 22)], wide=1,
             d=dict(C="X...............|................", K="X...X...X...X...", O="..x...x...x...x.", S="....X.......X..."), fill=1, lead=h3),
        dict(n="bridge", bars=7, seq=under(-4, -5, -7, -9), seqcut=(320, 7000), pad=[(8, 15, 20, 24), (7, 14, 19, 22), (5, 12, 17, 20), (3, 10, 15, 19)], d=dict(K="X...............|X...............|X...............|X...............|X...X...X...X...", H="................|................|................|................|..x...x...x...x."), riser=1,
             lead=B("24v . . . . . . . 22 . . . 20 . . .", "19v . . . . . . . . . . . 15 . . .", "17v . . . . . . . 15 . . . 12 . . .", "10v . . . . . . . . . . . . . . .")),
        dict(n="chorus", bars=9, seq=s3c, seqcut=(3600, 5200), g=c3, b="follow", pad=[(12, 15, 19, 24), (8, 15, 20, 24), (5, 12, 17, 20), (10, 14, 17, 22)], wide=1,
             d=dict(C="X.......x.......|................", K="X...X...X...X.x.", O="..x...x...x...x.", S="....X.......X...", T="..............x."), fill=1, lead=h3),
        dict(n="end", bars=1, g=B("P0 . . . . . . . . . . . . . . ."), b="follow", d=dict(C="X...............", K="X...............", S="X..............."), ring=1),
    ])

# ------------------------------------------------------------------ 4. fast metal, 168 bpm, F#
r4 = B("p0 p0 p0 P6 . p0 p0 P7 . p0 p0 P3 . P5 . p0", "p0 p0 p0 P6 . p0 p0 P7 . p0 P10 . P9 . P6 .",
       "p0 p0 p0 P6 . p0 p0 P7 . p0 p0 P3 . P5 . p0", "P1 . p1 p1 P3 . p3 p3 P2 . p2 p2 P1 . P-1 .")
v4 = B("p0 - p0 p0 p0 - p0 p0 p0 - p0 p0 P1 . . -", "p0 - p0 p0 p0 - p0 p0 p0 - p0 p0 P3 . P1 .")
c4 = B("P0 . . . . . . . P3 . . . . . . .", "P8 . . . . . . . . . . . P10 . . .", "P5 . . . . . . . P8 . . . . . . .", "P10 . . . . . P10 . P7 . . . . . . .")
punk = dict(K="X.....x.X.x.....", S="....X.......X...", H="x.x.x.x.x.x.x.x.")
gallop = dict(K="X.xxX.xxX.xxX.xx", S="....X.......X...", H="x...x...x...x...")
h4 = B("19v . . . . . 17 . 15 . . . 14 . 12 .", "15v . . . . . . . 12 . . . 10 . . .", "17v . . . . . 15 . 20 . . . 19 . 17 .", "22v . . . . . 20/ . 19v . . . . . . .")
SONGS["overtorque"] = dict(
    title="Overtorque", bpm=168, root=42, steps=16, gain=18, seed=41, swing=0, lead_root=66,
    fills=[dict(K="X...X...X...X...", S="X.xxX.xxXxXxXxXx"), dict(K="X.xxX.xxX.xxX.xx", T="X.X.....", S="........", V="....X.X.X.X.....", U="..........XxXxXx"), dict(K="X.......X.......", S="XxxxXxxxXxxxXXXX")],
    sections=[
        dict(n="intro", bars=4, g=r4, lofi=1, d=dict(H="x...x...x...x...", K="................|................|................|X...X...X.X.X.X."), fill=2),
        dict(n="riff", bars=8, g=r4, b="follow", d=dict(C="X...............|................", **gallop), fill=0),
        dict(n="verse", bars=12, g=v4, b="follow", quiet=1, d=punk, fill=1),
        dict(n="chorus", bars=8, g=c4, b="follow", wide=1, pad=[(12, 15, 19), (8, 15, 20), (5, 12, 17), (10, 14, 19)], d=dict(C="X.......x.......|................", K="X..x..x.X..x..x.", S="....X.......X...", R="x.x.x.x.x.x.x.x."), fill=0, lead=h4),
        dict(n="riff", bars=4, g=r4, b="follow", d=dict(C="X...............|................", **gallop), fill=1),
        dict(n="verse", bars=8, g=v4, b="follow", quiet=1, d=punk, fill=1),
        dict(n="chorus", bars=8, g=c4, b="follow", wide=1, pad=[(12, 15, 19), (8, 15, 20), (5, 12, 17), (10, 14, 19)], d=dict(C="X.......x.......|................", K="X..x..x.X..x..x.", S="....X.......X...", R="x.x.x.x.x.x.x.x."), fill=0, lead=h4),
        dict(n="breakdown", bars=8, g=B("P0 . . . - - - - p0 p0 - p0 - - p0 -", "P0 . . . - - - - p0 p0 - p0 P1 . . .", "P0 . . . - - - - p0 p0 - p0 - - p0 -", "P0 . . . P6 . . . P5 . . . P1 . . ."), b="follow",
             d=dict(C="X...............|................", K="X.......xx.x..x.", S="........X.......", H="x...x...x...x...", A="....x..........."), fill=2, riser=1),
        dict(n="solo", bars=8, g=r4, b="follow", d=dict(C="X...............|................", **gallop), fill=0, solo=1,
             lead=B("24 22 19 22 24 22 19 22 27 24 22 24 27 24 22 24", "30b . . . . . . . 27 . 29v . . . . .", "12 15 18 15 12 15 18 21 15 18 21 18 15 18 21 24", "22v . . . . . 19 . 18 . 19 . 22/ . . .",
                    "31 27 24 27 31 27 24 27 29 26 22 26 29 26 22 26", "27b . . . . . . . 24 22 19 17 19v . . .", "12 13 15 17 13 15 17 19 15 17 19 20 17 19 20 24", "25 . 24 . 22 . 24b . . . . . . . . .")),
        dict(n="chorus", bars=8, g=c4, b="follow", wide=1, pad=[(12, 15, 19), (8, 15, 20), (5, 12, 17), (10, 14, 19)], d=dict(C="X.......x.......|................", K="X.xxX.xxX.xxX.xx", S="....X.......X...", R="x.x.x.x.x.x.x.x."), fill=1, lead=h4),
        dict(n="riff", bars=6, g=r4, b="follow", d=dict(C="X...............|................", **gallop), fill=2),
        dict(n="end", bars=1, g=B("P0 . . . . . . . . . . . . . . ."), b="follow", d=dict(C="X...............", K="X...............", S="X..............."), ring=1),
    ])

# ------------------------------------------------------------------ 5. heavy shuffle, 112 bpm, C# (12 steps a bar)
r5 = B("P0 . p0 P0 . p0 P5 . p5 P6 . P5", "P0 . p0 P0 . P3 . . - P10 . P7", "P0 . p0 P0 . p0 P5 . p5 P6 . P5", "P3 . p3 P1 . p1 P0 . . - P-2 P-1")
v5 = B("p0 - p0 p0 - p0 P3 . - p0 - p0", "p0 - p0 p0 - p0 P5 . - P3 . -", "p0 - p0 p0 - p0 P3 . - p0 - p0", "p0 - p0 P6 . p6 P5 . p5 P3 . p3")
c5 = B("P0 . . . . . P7 . . . . P7", "P8 . . . . . P8 . . P5 . .", "P3 . . . . . P3 . . P5 . P6", "P5 . . . . . P1 . . P1 . .")
shuf = dict(K="X..x.xX..x..", S="...X.....X..", H="x.xx.xx.xx.x")
h5 = B("12v . . . . 15 14 . 12 . . 10", "12v . . . . . 8 . . 7 . .", "15v . . . . 17 19 . 17 . . 15", "17v . . . . . 13/ . . . . .")
SONGS["skyline-static"] = dict(
    title="Skyline Static", bpm=112, root=37, steps=12, gain=10, seed=59, swing=0, lead_root=61, fat=1,
    fills=[dict(K="X..X..X..X..", S="X.xX.xXxxXxx"), dict(K="X.....X.....", S="...X.x...XxX", T="......XxX...", V="........X..."), dict(K="X..X..X..X..", T="X.xX.x......", V="......X.xX.x")],
    sections=[
        dict(n="intro", bars=4, d=dict(K="X..x.xX..x..", S="...X.....X..", T="x.x..x..x..x"), g=B("- - - - - - - - - - - -", "- - - - - - - - - - - -", "- - - - - - - - - - - -", "- - - - - - P-2 . . P-1 . ."), fill=2),
        dict(n="riff", bars=8, g=r5, b="follow", d=dict(C="X...........|............", **shuf), fill=0),
        dict(n="verse", bars=8, g=v5, b="follow", quiet=1.5, d=dict(K="X....xX.....", S="...X.....X..", H="x.xx.xx.xx.x"), fill=1,
             lead=B("- - - - - - - - - - - -", "- - - - - - 12 . 10 7v . .", "- - - - - - - - - - - -", "- - - - - - - - - - - -")),
        dict(n="chorus", bars=8, g=c5, b="follow", wide=1, pad=[(12, 15, 19), (8, 15, 20), (3, 10, 15, 19), (5, 13, 17)], d=dict(C="X...........|............", K="X....xX.x...", S="...X.....X..", R="x.xx.xx.xx.x"), fill=0, lead=h5),
        dict(n="riff", bars=4, g=r5, b="follow", d=dict(C="X...........|............", **shuf), fill=2),
        dict(n="bridge", bars=6, g=B("P0 . . . . . . . . . . .", "P-2 . . . . . . . . P1 . ."), b="follow", pad=[(12, 19, 24), (10, 17, 22, 25)], d=dict(K="X.......x...", S="......X.....", R="x..x..x..x.."), fill=1, riser=1,
             lead=B("- - - 12v . . . . . 13 . .", "13v . . . . . . . . . . .", "- - - 15v . . . . . 14 . .", "10v . . . . . . . . . . .")),
        dict(n="solo", bars=8, g=r5, b="follow", d=dict(C="X...........|............", **shuf), fill=0, solo=1,
             lead=B("19b . . 17 15 12 15v . . . 12 10", "12 15 17 12 15 17 18 17 15 12v . .", "22b . . 24 22 19 22 19 17 19 17 15", "17 . 18/ 19v . . . . . 15 17 15",
                    "24b . . . . . 27 24 22 24 22 19", "22 19 17 19 17 15 17 15 12 15 12 10", "12 . 15 17 . 18 19 . 22 24 . 27", "29b . . 27v . . . . . . . .")),
        dict(n="chorus", bars=8, g=c5, b="follow", wide=1, pad=[(12, 15, 19), (8, 15, 20), (3, 10, 15, 19), (5, 13, 17)], d=dict(C="X.....x.....|............", K="X..x.xX.x..x", S="...X.....X..", R="x.xx.xx.xx.x"), fill=0, lead=h5),
        dict(n="end", bars=1, g=B("P0 . . . . . . . . . . ."), b="follow", d=dict(C="X...........", K="X...........", S="X..........."), ring=1),
    ])

for name, song in SONGS.items():
    for sec in song["sections"]:
        rows = sec.get("g", []) + sec.get("lead", []) + sec.get("seq", []) + ([sec["arp"]] if "arp" in sec else [])
        assert all(len(row) == song["steps"] for row in rows), (name, sec["n"], [len(r) for r in rows])
