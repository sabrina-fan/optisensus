"""Original, deterministic instrumental beds for CY Studio's book edits.

Set data['musicSpec'] = plan['musicSpec'] = book_music.select(job) for new edits.
Pass the spec through the mix request and use render(spec, RATE, n) where
n is the narration's sample count. Output: gain-staged float32 stereo (n, 2).
No third-party audio, network, executable, or mutable shared RNG is used.
Only the isolated audio worker needs NumPy, never the Studio server.
"""
from functools import lru_cache
import hashlib
import math
import random
from typing import NamedTuple


class _Score(NamedTuple):
    id: str
    title: str
    bpm: int
    meter: int
    changes: str
    rhythm: str
    offbeats: tuple
    lead: str
    motif: tuple  # (pulse, chord voice); voices 4..7 sound an octave higher
    kicks: tuple
    backbeat: str
    accents: tuple
    texture: str
    ticks: tuple
    bassline: tuple  # (pulse, interval from the bass root)
    swing: float = 0.


# Eight-bar phrases. Pulses are sixteenth notes; 6/8 and 3/4 have different accents.
# Keep the first four hand-played arrangements in their original order for old edits.
_SCORES = (
    _Score('sprout', '新芽 · 马林巴切分', 113, 4, 'C6 G Am7 Em7 Fmaj7 C Dm7 G7',
           'guitar',(0,3,6,10,14),'mallet',((0,2),(2,3),(5,4),(8,2),(11,1)),
           (0,6,8,13),'wood',(4,12),'shaker',(2,5,7,10,13,15),((0,0),(6,7),(10,12),(14,7))),
    _Score('midnight', '夜色 · 磁带慢拍', 84, 4, 'Dm7 Am7 Bbmaj7 Gm7 Fmaj7 Em7 Dm7 A7',
           'keys',(0,10),'reed',((2,1),(7,2),(10,3),(14,2)),
           (0,7,10),'snare',(4,12),'hat',(0,2,4,6,8,9,10,14),((0,0),(7,12),(10,0)),.37),
    _Score('aerial', '云端 · 流动琶音', 128, 4, 'A E Bm7 Dmaj7 F#m7 D E A',
           'pad',(0,8),'arp',((0,0),(2,1),(4,2),(7,3),(9,2),(12,4),(14,1)),
           (0,4,8,12),'rim',(4,12),'hat',(2,6,10,14,15),((2,0),(6,12),(10,0),(14,7))),
    _Score('waltz', '暖灯 · 钢琴圆舞', 101, 3, 'Fmaj7 C Dm7 Am7 Bbmaj7 F Gm7 C7',
           'felt',(4,8),'guitar',((0,2),(3,3),(6,4),(10,2)),
           (0,),'brush',(4,8),'shaker',(2,6,10),((0,0),(8,7)),.15),
    _Score('marina', '海湾 · 尼龙弦波萨', 107, 4, 'Gmaj7 G6 Am7 D7 Bm7 E7 Am7 D7',
           'guitar',(0,3,6,10,12,15),'keys',((3,3),(6,2),(10,1),(13,3)),
           (0,6,8,14),'rim',(0,6,12),'brush',(3,7,11,15),((0,0),(6,7),(8,7),(14,0))),
    _Score('kinetic', '飞梭 · 碎拍合成器', 132, 4, 'Bm7 G A F#m7 D A Em7 F#7',
           'organ',(2,7,10,14),'pluck',((0,3),(3,1),(6,4),(9,0),(11,2),(15,3)),
           (0,3,7,10,14),'snare',(4,12),'hat',(1,2,5,6,9,10,13,15),((0,0),(3,0),(7,12),(10,7),(13,0))),
    _Score('orchard', '果园 · 木箱轻拍', 96, 6, 'D G D A Bm7 G Em7 A7',
           'guitar',(0,4,6,10),'mallet',((0,1),(4,2),(6,3),(8,4),(10,3)),
           (0,8),'wood',(4,6,10),'shaker',(2,4,8,10),((0,0),(6,7),(10,12))),
    _Score('polaroid', '拍立得 · 复古键盘', 116, 4, 'Ebmaj7 Cm7 Fm7 Bb7 Gm7 Cm7 Abmaj7 Bb7',
           'organ',(2,6,9,12,14),'guitar',((0,0),(1,2),(4,3),(7,2),(10,1),(14,3)),
           (0,4,8,12),'snare',(4,12),'shaker',(0,2,6,8,10,14),((0,0),(3,7),(6,12),(9,7),(12,0),(14,12)),.12),
    _Score('atlas', '远行 · 弦乐脉冲', 119, 4, 'Em7 Cmaj7 G D Em7 Am7 C B7',
           'strings',(0,8),'pizz',((0,0),(3,2),(6,3),(8,1),(11,3),(14,4)),
           (0,8,11),'tom',(3,6,12,14),'brush',(2,10),((0,0),(8,0),(11,7))),
    _Score('mist', '晨雾 · 毛毡琴', 79, 4, 'Bbmaj7 F Gm7 Dm7 Ebmaj7 Bb Cm7 F7',
           'pad',(0,),'felt',((0,1),(3,2),(8,3),(12,4),(14,2)),
           (0,),'brush',(4,12),'shaker',(6,14),((0,0),(10,7))),
    _Score('sketch', '速写 · 弦乐小跳步', 125, 3, 'Am7 Dm7 G7 Cmaj7 Fmaj7 Dm7 E7 Am7',
           'pizz',(0,4,7,8,11),'reed',((1,2),(4,3),(8,2),(10,1)),
           (0,6),'wood',(4,8),'hat',(2,5,9,10),((0,0),(4,12),(8,7))),
    _Score('mint', '薄荷 · 雷鬼反拍', 92, 4, 'Amaj7 Dmaj7 E D F#m7 Bm7 E7 A6',
           'organ',(2,6,10,14),'mallet',((3,1),(5,2),(8,3),(11,2),(15,0)),
           (2,8,14),'rim',(8,),'shaker',(0,3,4,7,8,11,12,15),((0,0),(3,7),(7,0),(10,12),(15,7)),.19),
    _Score('noir', '暗房 · 低音悬念', 98, 4, 'F#m7 Dmaj7 Bm7 C#7 F#m7 A Bm7 C#7',
           'strings',(0,11),'keys',((0,0),(6,2),(10,3),(13,1)),
           (0,6,12),'tom',(4,7,11,14),'hat',(2,5,8,10,13),((0,0),(6,0),(8,12),(12,7))),
    _Score('breeze', '风铃 · 六拍摇曳', 88, 6, 'G6 D Em7 Cmaj7 Am7 Bm7 Cmaj7 D7',
           'felt',(0,6),'chime',((2,2),(4,1),(6,3),(10,2)),
           (0,6),'brush',(3,9),'shaker',(0,2,4,6,8,10),((0,0),(4,7),(6,12))),
    _Score('pixel', '像素 · 游戏跳音', 135, 4, 'C G F G Am7 Em7 F G7',
           'pluck',(0,3,7,10,14),'arp',((0,3),(2,1),(3,2),(6,4),(8,3),(11,1),(12,0),(14,2)),
           (0,4,10,12),'wood',(4,9,12),'hat',(2,6,8,10,14),((0,0),(2,12),(4,0),(6,7),(8,0),(10,12),(14,7))),
    _Score('latte', '拿铁 · 爵士三连音', 105, 4, 'Dm7 G7 Cmaj7 A7 Dm7 G7 Em7 A7',
           'keys',(0,6,10,14),'reed',((2,2),(6,1),(8,2),(10,3),(14,4)),
           (0,8),'brush',(4,12),'hat',(0,4,6,8,12,14),((0,0),(4,7),(8,12),(12,7)),.61),
    _Score('shore', '海岸 · 轻摇滚', 120, 4, 'E B C#m7 A E G#m7 A B7',
           'guitar',(0,2,4,7,8,10,12,14),'organ',((0,1),(6,3),(8,2),(12,4)),
           (0,2,8,10,14),'snare',(4,12),'hat',(0,2,4,6,8,10,12,14),((0,0),(4,0),(8,7),(10,12),(12,7))),
    _Score('postcard', '明信片 · 木琴小调', 109, 6, 'Bm7 Em7 A7 Dmaj7 Gmaj7 Em7 F#7 Bm7',
           'pizz',(2,4,8,10),'mallet',((0,2),(2,3),(5,1),(6,2),(9,4),(10,1)),
           (0,5,6),'rim',(3,9),'shaker',(1,2,4,7,8,10),((0,0),(5,7),(6,0),(9,12))),
    _Score('velvet', '天鹅绒 · 灵魂慢摇', 82, 4, 'Abmaj7 Gm7 Fm7 Ebmaj7 Dbmaj7 Cm7 Fm7 Bb7',
           'organ',(0,7,11),'keys',((1,3),(5,2),(10,4),(14,1)),
           (0,5,7,11),'snare',(4,12),'brush',(2,6,10,14),((0,0),(5,7),(7,12),(11,0)),.26),
    _Score('tram', '电车 · 都市放克', 115, 4, 'E7 A7 E7 B7 A7 E7 F#m7 B7',
           'guitar',(1,3,6,9,11,14),'pluck',((0,1),(2,2),(6,3),(7,1),(10,4),(13,2)),
           (0,3,8,11,14),'rim',(4,10,12),'shaker',(1,2,6,7,9,10,14,15),((0,0),(3,12),(5,7),(8,0),(11,7),(14,12)),.09),
    _Score('glacier', '冰川 · 空间电子', 100, 4, 'Cm7 Abmaj7 Eb Bb Fm7 Cm7 Abmaj7 G7',
           'pad',(0,12),'chime',((2,1),(6,2),(11,0),(14,3)),
           (0,10),'tom',(8,14),'shaker',(2,3,6,10,11,14),((0,0),(7,7),(10,0))),
    _Score('kites', '风筝 · 轻快民谣', 126, 4, 'D A G D Bm7 F#m7 G A7',
           'guitar',(0,4,6,10,12,14),'felt',((0,1),(4,2),(7,3),(10,4),(12,2)),
           (0,6,8),'wood',(4,12),'shaker',(2,4,6,8,10,12,14),((0,0),(6,7),(8,12),(12,7))),
    _Score('ink', '墨迹 · 极简拨奏', 94, 3, 'Em7 D Cmaj7 B7 Am7 D7 G B7',
           'strings',(0,),'pizz',((0,0),(2,2),(4,1),(7,3),(8,2),(10,4)),
           (0,),'rim',(8,),'brush',(4,10),((0,0),(6,7))),
    _Score('pulse', '脉冲 · 车库律动', 130, 4, 'Gm7 Ebmaj7 F Dm7 Gm7 Bb Cm7 D7',
           'arp',(2,5,10,13),'organ',((0,2),(4,3),(7,1),(11,2),(14,0)),
           (0,5,10,15),'snare',(4,12),'hat',(2,3,6,9,10,13,14),((0,0),(5,12),(8,7),(10,0),(15,7)),.34),
    _Score('linen', '棉麻 · 三拍指弹', 112, 3, 'A6 E F#m7 C#m7 Dmaj7 Bm7 E7 A6',
           'keys',(0,8),'guitar',((0,0),(2,1),(4,3),(6,2),(8,1),(10,2)),
           (0,8),'brush',(4,),'wood',(2,6,10),((0,0),(4,7),(8,12))),
    _Score('orbit', '星轨 · 合成器长线', 118, 6, 'C#m7 B Amaj7 E F#m7 A B G#7',
           'strings',(0,6),'arp',((0,0),(2,2),(4,3),(6,4),(7,3),(8,2),(10,1)),
           (0,4,6,10),'snare',(6,),'hat',(2,4,5,8,10,11),((0,0),(4,12),(6,7),(10,12))),
)
_ARRANGEMENTS = {score.id: score for score in _SCORES}

_THEMES = (
    ('ledger', '算盘轻跳 · 拨弦放克', 110, 4),
    ('prism', '清风透镜 · 电子律动', 122, 4),
    ('paper', '窗边书页 · 电钢慢摇', 91, 4),
    ('stride', '散步手记 · 木吉他六拍', 103, 6),
) + tuple(score[:4] for score in _SCORES)
THEME_COUNT = len(_THEMES)


def select(job, index=None):
    """Freeze one score per project. Consecutive batch slots use different ensembles."""
    ident = str(job.get('id') or job.get('jobId') or job.get('name') or '')
    key = f"{job.get('batchId','')}:{job.get('batchIndex','')}:{ident}"
    seed = int.from_bytes(hashlib.sha256(key.encode('utf-8')).digest()[:4], 'little')
    if index is None:
        index = int(job['batchIndex']) - 1 if job.get('batchIndex') else seed % len(_THEMES)
    serial = max(0, int(index)) // len(_THEMES)
    theme, title, bpm, meter = _THEMES[int(index) % len(_THEMES)]
    # Give a second pass through an ensemble a new tempo as well as new voicings.
    delta = (0, 4, -4, 7, -6, 2, -2, 5)[serial % 8]
    return dict(version=1, id=theme, title=title, bpm=bpm+delta, seed=seed, meter=meter)


# MIDI bass and the upper voices. Inversions keep the chord hand in a narrow
# register; no parallel transposition of one riff across the four arrangements.
_CHORDS = {
    'ledger': ((40, 55, 59, 62, 66), (45, 55, 59, 61, 64), (40, 55, 59, 62, 66), (38, 54, 57, 60, 64),
               (43, 55, 59, 62, 66), (42, 54, 57, 61, 64), (45, 55, 59, 61, 64), (47, 54, 57, 63, 66)),
    'prism':  ((37, 56, 61, 64, 71), (33, 57, 61, 64, 71), (40, 56, 59, 64, 66), (35, 54, 59, 63, 66),
               (37, 56, 61, 64, 68), (33, 57, 59, 61, 64), (42, 54, 57, 61, 64), (35, 54, 59, 63, 71)),
    'paper':  ((41, 57, 60, 64, 67), (40, 55, 59, 62, 67), (38, 53, 57, 60, 64), (43, 53, 57, 59, 62),
               (36, 52, 55, 59, 62), (45, 52, 55, 60, 64), (38, 53, 57, 60, 64), (43, 53, 57, 59, 64)),
    'stride': ((38, 50, 57, 62, 66), (45, 52, 57, 61, 64), (35, 54, 59, 62, 66), (43, 50, 55, 59, 62),
               (38, 54, 57, 62, 66), (42, 54, 57, 61, 64), (43, 55, 59, 62, 69), (45, 52, 57, 61, 64)),
}


def _voicing(symbol):
    root = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}[symbol[0]]
    quality = symbol[1:]
    if quality[:1] in ('#', 'b'):
        root += 1 if quality[0] == '#' else -1
        quality = quality[1:]
    bass = 36 + (root + 2) % 12 - 2
    intervals = {'': (0, 4, 7, 12), '6': (0, 4, 7, 9), 'maj7': (0, 4, 7, 11),
                 '7': (0, 4, 7, 10), 'm7': (0, 3, 7, 10)}[quality]
    # Move the root and third into a compact register, and keep both roots
    # distinct for a triad. The bass remains an octave or more below them.
    hand = sorted(54 + (bass + i - 54) % 12 for i in intervals if i < 12)
    if len(hand) == 3:
        hand.append(66 + (bass - 54) % 12)
    return (bass, *hand)


_CHORDS.update({s.id: tuple(_voicing(c) for c in s.changes.split()) for s in _SCORES})


def _bank(np, rate, seed):
    """Small, render-local instrument bank. All envelopes start and end at zero."""
    rng = np.random.default_rng(seed)
    tau = math.tau
    def noise(size, width=1):
        raw = rng.standard_normal(size + width, dtype=np.float32)
        if width == 1:
            return raw[1:] - raw[:-1]
        acc = np.cumsum(raw, dtype=np.float64)
        return ((acc[width:] - acc[:-width]) / math.sqrt(width)).astype('f4')

    @lru_cache(maxsize=128)
    def note(kind, key=0):
        seconds = {'kick': .36, 'rim': .18, 'snare': .27, 'hat': .105, 'brush': .35,
                   'shaker': .14, 'wood': .15, 'bass': 1.4, 'pluck': .60,
                   'chime': 1.13, 'keys': 2.15, 'pad': 2.34, 'arp': .88, 'guitar': 1.24,
                   'reed': 1.33, 'strings': 2.31, 'organ': 1.62, 'mallet': .73,
                   'felt': 1.91, 'tom': .39, 'pizz': .59}[kind]
        n = round(rate * seconds)
        t = np.arange(n, dtype='f4') / rate
        w = t * (tau * 440 * 2 ** ((key - 69)/12))
        sin, exp = np.sin, np.exp
        attack = .0025
        if kind == 'kick':
            x = sin(tau * (55*t + 2.3*(1-exp(-48*t)))) * exp(-14*t)
            x += .08 * noise(n, 8) * exp(-220*t)
        elif kind in ('rim', 'wood'):
            f = 510 if kind == 'rim' else 365
            x = (sin(tau*f*t) + .45*sin(tau*f*1.57*t) + .18*noise(n, 6)) * exp(-48*t)
            x += .21*noise(n, 4)*exp(-81*t)
        elif kind == 'snare':
            x = .49 * sin(tau*188*t) * exp(-33*t) + (.13*noise(n)+.26*noise(n, 5))*exp(-21*t)
            x += .11*noise(n, 10)*exp(-36*np.abs(t-.018))
        elif kind in ('hat', 'shaker', 'brush'):
            attack = {'hat': .0017, 'shaker': .019, 'brush': .039}[kind]
            s = {'hat': 55, 'shaker': 34, 'brush': 14}[kind]
            x = (.29*noise(n) + .25*noise(n, 4))*exp(-t*s)
        elif kind == 'bass':
            x = sin(w - .11*exp(-32*t)) + .34*sin(w*2)*exp(-4*t) + .12*sin(w*3)*exp(-9*t)
            x *= exp(-1.95*t)
            attack = .009
        elif kind == 'pluck':
            x = (sin(w) + .42*sin(2*w)*exp(-7*t) + .16*sin(3*w)*exp(-13*t))*exp(-8*t)
            x += .05*noise(n, 7)*exp(-115*t)
        elif kind == 'keys':
            attack = .009
            x = .65*sin(w+.64*exp(-4.7*t)*sin(2.003*w)) + .35*sin(w*1.0017)
            x += .13 * sin(2*w) * exp(-4*t)
            x *= exp(-1.7*t) * (.97+.03*sin(tau*4.1*t))
        elif kind == 'pad':
            attack = .114
            x = (.5*sin(w) + .31*sin(.995*w) + .31*sin(1.004*w) + .09*sin(2*w))*exp(-.69*t)
        elif kind == 'chime':
            attack = .004
            x = (sin(w) + .15*sin(3.995*w)*exp(-7*t) + .055*sin(7.98*w)*exp(-15*t))*exp(-4.15*t)
        elif kind == 'arp':
            attack = .009
            x = (sin(w + .96*exp(-9*t)*sin(w))+.21*sin(2.002*w)*exp(-4*t))*exp(-5.5*t)
        elif kind == 'tom':
            x = (sin(tau*(104*t+1.06*(1-exp(-42*t))))+.06*noise(n, 7)*exp(-65*t))*exp(-13*t)
        elif kind == 'mallet':
            x = (sin(w) + .3*sin(3.99*w)*exp(-22*t) + .07*sin(8.96*w)*exp(-34*t))*exp(-6*t)
        elif kind == 'felt':
            attack = .006
            x = (.56*sin(w)+.44*sin(1.002*w)+.22*sin(2.002*w)*exp(-2.6*t)
                 +.1*sin(3.007*w)*exp(-4*t)+.035*noise(n, 12)*exp(-59*t))*exp(-2.55*t)
        elif kind == 'organ':
            attack = .018
            x = (.6*sin(w)+.23*sin(2*w)+.15*sin(3*w)+.09*sin(4*w))*exp(-1.1*t)
            x *= .94+.06*sin(tau*5.3*t)
        elif kind == 'reed':
            attack = .036
            v = w+.053*sin(tau*5.1*t)
            x = (.85*sin(v)+.2*sin(3*v)+.052*sin(5*v))*exp(-1.61*t)
        elif kind == 'strings':
            attack = .081
            v = w+.063*sin(tau*4.8*t)
            x = (.4*sin(v)+.32*sin(v*1.003)+.23*sin(v*.997)+.22*sin(2*v)+.085*sin(3*v))*exp(-.78*t)
        elif kind == 'pizz':
            attack = .005
            x = (sin(w)+.28*sin(2.003*w)+.23*sin(3*w)*exp(-11*t)+.07*noise(n, 5)*exp(-91*t))*exp(-9*t)
        elif kind == 'guitar':
            # A damped string: its upper partials die away faster than the body.
            x = (sin(w)+.41*sin(2.001*w)*exp(-3.1*t)+.21*sin(3.004*w)*exp(-4.8*t)
                 +.08*sin(5.009*w)*exp(-8*t))*exp(-3.5*t)
            x += .075*noise(n, 11)*exp(-73*t)
        ramp = max(2, round(rate*attack))
        x[:ramp] *= np.linspace(0, 1, ramp, dtype='f4')
        release = min(n//3, round(rate*.056))
        x[-release:] *= np.linspace(1, 0, release, dtype='f4')
        return x.astype('f4', copy=False)
    return note


def render(spec, rate, n):
    """Render a complete narration bed. The last phrase resolves before the CTA ends."""
    import numpy as np
    theme, tempo, seed = spec['id'], int(spec['bpm']), int(spec['seed'])
    if theme not in _CHORDS or spec.get('version') != 1 or not 72 <= tempo <= 150 or n < 1:
        raise ValueError('配乐配置或时长无效。')
    rng = random.Random(seed)
    transpose = rng.choice((-2, -1, 0, 1, 2, 3))
    pick = rng.randrange(4)
    note = _bank(np, rate, seed)
    out = np.zeros((n, 2), dtype='f4')
    # In 6/8 the indicated tempo refers to the dotted quarter.
    score = _ARRANGEMENTS.get(theme)
    meter = score.meter if score else 4
    units = 6 if theme == 'stride' else 16 if meter == 4 else 12
    divisions = 3 if theme == 'stride' else 6 if meter == 6 else 4
    step = 60 * rate / tempo / divisions
    bar = step * units
    end = max(0, round((n - .98*rate)/(bar/2))*(bar/2))
    if n - end < .47*rate:
        end = max(0, end-bar/2)
    chords = _CHORDS[theme]

    def add(at, inst, key, volume, pan=0., gate=None):
        start = max(0, round(at))
        if start >= n:
            return
        sample = note(inst, 0 if key is None else key + transpose)
        upto = min(len(sample), n-start)
        if gate is not None and round(gate*step) < upto:
            upto = max(1, round(gate*step))
            sample = sample[:upto].copy()
            tail = min(upto//2, round(.049*rate))
            if tail:
                sample[-tail:] *= np.linspace(1, 0, tail, dtype='f4')
        target = out[start:start+upto]
        volume *= rng.uniform(.935, 1.065)
        target[:, 0] += sample[:upto]*(volume*math.sqrt(1-pan))
        target[:, 1] += sample[:upto]*(volume*math.sqrt(1+pan))

    for b in range(math.ceil(end/bar)):
        base = b*bar
        bass, *hand = chords[b % 8]
        next_bass = chords[(b+1) % 8][0]
        part = (b//4) % 8
        # Drops, fills and answers between phrases, not a short four-bar loop.
        light = part in (2, 6) and b%4 < 2
        full = part in (1, 3, 5, 7)
        fill = b%4 == 3
        variant = (b//4 + pick) % 4

        def play(u, inst, pitch, v, pan=0., gate=None, lag=0.):
            pos = base + u*step
            if pos >= end-1:
                return
            if inst not in ('kick','bass'):
                pos += rate * (rng.uniform(-.004, .004) + lag)
            if pitch is not None and pos + 2.4*rate > end:
                gate = min(20 if gate is None else gate, max(.05, (end-pos)/step))
            add(pos, inst, pitch, v, pan, gate)

        def chord(u, inst, v, gate, spread=.009, reverse=False):
            keys = hand[::-1] if reverse else hand
            for k, pitch in enumerate(keys):
                play(u, inst, pitch, v, (k-1.5)*.18, gate, k*spread)

        if score:
            # Independent drum, bass, chord and melody patterns. Syncopate each
            # layer on the same grid; alternate the answer every two bars.
            def pulse(u):
                return u + (score.swing if u % 4 == 2 else 0.)

            for j, u in enumerate(score.kicks):
                if j == 0 or not light:
                    play(pulse(u), 'kick', None, .34 if j == 0 else .24)
            for u in score.accents:
                play(pulse(u), score.backbeat, None, .26 if score.backbeat in ('snare', 'brush') else .156, -.16)
            if not light:
                for j, u in enumerate(score.ticks):
                    play(pulse(u), score.texture, None, .115 if j % 2 else .081, .26)
            for j, (u, interval) in enumerate(score.bassline):
                following = score.bassline[j+1][0] if j+1 < len(score.bassline) else units
                play(pulse(u), 'bass', bass+interval, .26 if not j else .195,
                     gate=max(.4, pulse(following)-pulse(u)-.26))
            for j, u in enumerate(score.offbeats):
                if light and j % 2:
                    continue
                sustain = score.rhythm in ('strings', 'pad')
                following = score.offbeats[j+1] if j+1 < len(score.offbeats) else units
                gate = pulse(following) - pulse(u)
                if not sustain:
                    gate *= .56 if score.rhythm in ('organ','guitar') else .86
                chord(pulse(u), score.rhythm, .103 if sustain else .117, max(.65,gate),
                      .013 if score.rhythm == 'guitar' else .005, bool(j%2))
            for j, (u, voice) in enumerate(score.motif):
                if (light and j) or (not full and b % 2 and j > 1):
                    continue
                if b % 2:
                    voice = (voice + (1 if variant in (1, 2) else -1)) % 4
                k = (voice + variant) % 4
                key = hand[k] + (12 if voice >= 4 and hand[k] <= 65 else 0)
                following = score.motif[j+1][0] if j+1 < len(score.motif) else units
                gate = max(.6, pulse(following)-pulse(u)-.12)
                play(pulse(u), score.lead, key, .135 if j else .17, .18 if j%2 else -.21, gate)
            if fill:
                play(units-1.5, 'tom' if score.backbeat == 'snare' else 'brush', None, .15, .2)
                play(units-.68, score.texture, None, .107, -.23)
        elif theme == 'ledger':
            for u in ((0, 6, 10, 14) if b%2 else (0, 6, 8, 13)):
                play(u, 'kick', None, .35 if u == 0 else .24)
            for u in (4, 12):
                play(u, 'rim' if light else 'snare', None, .19 if light else .33, -.13, lag=.009)
            for u in range(0, 16, 2 if not light else 4):
                play(u, 'hat', None, .13 if u%4 else .07, .32)
            play(0, 'bass', bass, .38, gate=4.6)
            play(6, 'bass', bass+12, .22, gate=1.65)
            play(8.2 if b%2 else 10, 'bass', bass+7, .31, gate=3.1)
            if not light:
                play(14, 'bass', next_bass-1 if fill else bass+12, .26, gate=1.75)
            for u in ((2, 7, 12) if b%2 else (2, 5.2, 10, 14)):
                if light and u>8:
                    continue
                chord(u, 'pluck', .17 if u == 2 else .115, 1.35, .006, u > 8)
            if b%2 == 0 and not light:
                for j, u in enumerate(((.08, 3, 8), (0, 7, 9.2), (0, 3.2, 6.2), (0, 9, 11.3))[variant]):
                    play(u, 'chime', hand[(variant-j)%4]+12, .09, -.25, 2.7)
            if fill:
                play(15.25, 'rim', None, .14, .21)
        elif theme == 'prism':
            chord(0, 'pad', .12, 16)
            for u in range(0, 16, 4):
                if light and u in (4, 12):
                    continue
                play(u, 'kick', None, .49)
                play(u+2, 'hat', None, .15, .24)
                play(u+1.7, 'bass', bass+12 if fill and u == 12 else bass, .29, gate=2.25)
            for u in (4, 12):
                play(u, 'snare', None, .29, -.1)
            if not light:
                arp = ((0, 2, 1, 3), (1, 3, 0, 2), (3, 2, 0, 1), (0, 1, 3, 2))[variant]
                for j, u in enumerate((0, 3, 6, 10, 12, 14) if full else (0, 3, 6, 10)):
                    pitch = hand[arp[j%4]] + (12 if j == 2 or (j == 5 and fill) else 0)
                    play(u, 'arp', pitch, .155 if j == 0 else .125, (-1)**j*.36, 4.8)
                    play(u+3, 'arp', pitch, .048, (-1)**(j+1)*.37, 2.9)
            if fill:
                for j in range(3):
                    play(13+j, 'hat', None, .052+j*.032, -.25)
        elif theme == 'paper':
            chord(.08, 'keys', .154, 10 if b%2 else 12, .012)
            chord(11.2 if b%2 else 13.2, 'keys', .088, 2.6, .018, True)
            play(0, 'bass', bass, .285, gate=7.1)
            play(8, 'bass', bass+7 if b%2 else bass, .22, gate=5.8)
            if full:
                play(14.5, 'bass', next_bass+1, .13, gate=1.3)
            for u in ((0, 6.45, 10.48) if b%2 else (0, 8)):
                play(u, 'kick', None, .21 if u == 0 else .155)
            for u in (4, 12):
                play(u, 'brush', None, .33, -.23, lag=.014)
                if not light:
                    play(u, 'rim', None, .092, .12, lag=.024)
            if not light:
                for u in (2.56, 6.56, 10.56, 14.56):
                    play(u, 'shaker', None, .094, .3)
            if b%2 == 0 or fill:
                for j, u in enumerate(((1.9, 4.1, 6.52), (2.45, 4, 10.56), (6.52, 8, 12.1), (0, 6.5, 10.57))[variant]):
                    play(u, 'keys', hand[(j+variant)%4]+12, .094, .24, 4.75)
        else:  # stride: two groups of three, alternating finger-picking and strumming.
            play(0, 'kick', None, .28)
            play(3, 'wood', None, .20, -.13)
            play(0, 'bass', bass, .27, gate=2.7)
            play(3, 'bass', bass+7 if b%2 else bass, .18, gate=2.55)
            if not light:
                for u in (1, 2, 4, 5):
                    play(u, 'shaker', None, .17 if u%3 == 2 else .10, .31)
            if full:
                chord(0, 'guitar', .13, 2.86, .013)
                chord(2, 'guitar', .073, .78, .009, True)
                chord(3, 'guitar', .105, 2.9, .013)
                chord(5, 'guitar', .063, .75, .008, True)
            else:
                pattern = ((0, 2, 3, 1, 3, 2), (0, 1, 2, 3, 2, 1),
                           (0, 3, 1, 2, 3, 2), (1, 2, 3, 0, 1, 2))[variant]
                for u, k in enumerate(pattern):
                    play(u, 'guitar', hand[k], .195 if u%3==0 else .145, -.22+.14*k, 3.7)
            if b%2 == 0 and not light:
                play(0, 'chime', hand[2]+12, .069, -.29, 3.8)
                play(3, 'chime', hand[1]+12, .064, -.25, 2.9)
            if fill:
                play(5.4, 'wood', None, .10, .15)

    # Resolve with a real last chord whose decay fits in the speech outro.
    bass, *hand = chords[4 if theme == 'paper' else 0]
    end_inst = score.rhythm if score else dict(ledger='pluck', prism='arp', paper='keys', stride='guitar')[theme]
    add(end, 'bass', bass, .24)
    add(end, 'kick', None, .17)
    for k, key in enumerate(hand):
        add(end + k*.017*rate, end_inst, key, .14, (k-1.5)*.16)
    note.cache_clear()
    # Keep the music below speech in each phrase. Interpolate gains over a
    # full block so there are no abrupt pumping steps at arrangement changes.
    chunk = round(2*bar)
    anchors, gains = [], []
    for i in range(0, n, chunk):
        segment = out[i:i+chunk]
        if len(segment) < chunk*.55 and anchors:
            break
        level = math.sqrt(float(np.mean(segment**2, dtype=np.float64)))
        anchors.append(i + len(segment)//2)
        gains.append(min(.42, 10**(-32.25/20)/max(.001, level)))
    for i in range(0, n, chunk):
        segment = out[i:i+chunk]
        gain = np.interp(np.arange(i, i+len(segment)), anchors, gains).astype('f4')
        segment *= gain[:, None]
    # A separate master fade is fine, but this source is also safe to audition alone.
    head = min(n//3, round(.033*rate))
    tail = min(n//3, round(.32*rate))
    if head:
        out[:head] *= np.linspace(0, 1, head, dtype='f4')[:, None]
    if tail:
        out[-tail:] *= np.linspace(1, 0, tail, dtype='f4')[:, None]
    return out
