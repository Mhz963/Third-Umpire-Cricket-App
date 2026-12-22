"""Cut, level and encode the game's recorded sounds.

    bash tools/blender/run.sh build_sounds.py          # -> art/export/audio/*.mp3 + sounds.json
    node tools/assets/pack.mjs audio/                   # -> apps/preview/public/assets/audio/

Runs in Blender only for its audio library (audaspace, with FFmpeg inside): it reads the MP3 sources and writes
MP3, which every phone browser decodes. Sources, each downloaded with the user's approval (licences and credits in
docs/CREDITS.md):

    art/src/audio/oga_quendel_crowd/   "Free Crowd Cheering Sounds" by Gregor Quendel, CC BY 4.0 (needs the credit)
    art/src/audio/freesound/<id>/      the sounds the user picked by ear: from 27 candidates on 18 Dec 2026, and the
                                       boo and the cheer from 15 more on 21 Dec 2026. Freesound's preview MP3s of CC0
                                       recordings (SOURCES.tsv there lists each one's page)
    art/src/audio/user/                sounds the user chose and sent: ball_hitting_stumps.mp3 (21 Dec 2026), the
                                       stumps, used with permission (the user confirmed it; docs/CREDITS.md)

What the game does with them (src/lib/sound.ts):
  bed_*     the crowd between balls, played from random points with long crossfades, so nothing repeats on a beat
  swell_*   a part of the ground cheering something, now and then
  roar_*    the whole ground after a wicket or an overturned call
  groan_0   the fielding side's fans when an appeal is turned down
  ooh_0     the crowd at a near miss (the ball just past the edge or the stumps)
  boo_0     the ground booing the umpire: a call the review overturns, a streak thrown away
  cheer_0   the huge cheer for the umpire when the review says the call was right
  edge_0, pad_0, stumps_0   the ball on the bat, on the pad, into the stumps (the keeper's gloves make no sound)
Clips are mono (the game places them in stereo), at their source's sample rate.
"""
import json
import os
import sys

import aud
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = os.path.join(ROOT, 'art', 'src', 'audio')
OUT = os.path.join(ROOT, 'art', 'export', 'audio')

QUENDEL = {
    '01': 'Strong cheering and strong rhythmic cheering',
    '02': 'Strong cheering and soft rhythmic cheering',
    '03': 'Strong cheering - I',
    '05': 'Soft cheering - I',
    '06': 'Soft cheering - II',
    '07': 'Soft cheering and chatter',
    '09': 'Ambience and cheering',
    '10': 'Ambience',
    '11': 'Full recording',
}


def freesound(sid):
    return os.path.join(SRC, 'freesound', str(sid), 'preview.mp3')


def user(name):
    return os.path.join(SRC, 'user', name)


def quendel(n):
    d = os.path.join(SRC, 'oga_quendel_crowd', 'Gregor Quendel - Free Crowd Cheering Sounds - MP3')
    return os.path.join(d, f'Gregor Quendel - Crowd Cheering Sounds - {n} - {QUENDEL[n]}.mp3')


# id, kind, source, start s, end s, fade in s, fade out s, kbit/s.
# Picked from loudness curves and spectrograms (tools: none kept; see docs/PLAN.md, milestone 8):
#   beds: the steadiest stretches (level within +-3 dB), swells and roars: rises with a natural decay.
CROWD = [
    ('bed_calm', 'bed', quendel('11'), 154.75, 182.75, 0.0, 0.0, 64),   # murmur between plays, 28 s
    ('bed_busy', 'bed', quendel('10'), 13.75, 29.75, 0.0, 0.0, 64),     # a full, buzzing ground, 16 s
    ('swell_a', 'swell', quendel('05'), 6.0, 14.5, 1.0, 2.5, 64),
    ('swell_b', 'swell', quendel('06'), 1.5, 11.0, 1.0, 2.0, 64),
    ('swell_c', 'swell', quendel('09'), 12.0, 20.5, 0.8, 2.0, 64),
    ('swell_d', 'swell', quendel('07'), 17.5, 24.5, 0.8, 2.0, 64),
    ('roar_a', 'roar', quendel('02'), 3.9, 15.0, 0.08, 3.0, 80),       # a sudden eruption
    ('roar_b', 'roar', quendel('03'), 5.5, 17.5, 0.25, 3.5, 80),
    ('roar_c', 'roar', quendel('01'), 4.6, 13.5, 0.15, 2.5, 80),
    # the user's picks (cut as auditioned: 40 ms in, the last fifth faded out)
    ('ooh_0', 'ooh', freesound(264499), 5.85, 7.8, 0.04, 0.39, 80),    # "Crowd Ooohs and Ahhhs in Excitement", noah0189
    ('groan_0', 'groan', freesound(870631), 0.15, 3.15, 0.04, 0.6, 80),  # "Group Groan 2", CHallSmith
    # 21 Dec 2026, the user's picks (BO1, CH1) of the candidates sent to listen to, cut as auditioned
    ('boo_0', 'boo', freesound(25270), 0.20, 3.70, 0.06, 0.9, 80),     # "To_Be_Booed2_ses1", the Freesound team (300 people)
    ('cheer_0', 'cheer', freesound(463492), 5.05, 9.05, 0.03, 1.2, 80),  # "Golo", PARROT_ (a stadium's roar at a goal)
]

# Levels: beds by their average (RMS), events by their loudest half second; nothing peaks over -1 dBFS.
BED_RMS_DB = -20.0
EVENT_PEAK_RMS_DB = -12.0
PEAK_MAX = 10 ** (-1 / 20)

_cache = {}


def load(path):
    """The whole file as float32 [samples, channels], and its sample rate (kept: no resampling here)."""
    if path not in _cache:
        s = aud.Sound(path)
        _cache[path] = (s.data(), int(s.specs[0]))
    return _cache[path]


def fades(x, fin, fout, rate):
    n = len(x)
    if fin > 0:
        k = min(n, int(fin * rate))
        x[:k] *= np.sin(np.linspace(0, np.pi / 2, k)) ** 2
    if fout > 0:
        k = min(n, int(fout * rate))
        x[n - k:] *= np.cos(np.linspace(0, np.pi / 2, k)) ** 2
    return x


def rms_db(x):
    return 20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-12)


def loudest_half_second_db(x, rate):
    hop = rate // 2
    return max(rms_db(x[i:i + hop]) for i in range(0, max(1, len(x) - hop), hop // 2))


def write_mp3(path, x, kbps, rate):
    snd = aud.Sound.buffer(np.ascontiguousarray(x.reshape(-1, 1), dtype=np.float32), rate)
    snd.write(path, rate=rate, channels=aud.CHANNELS_MONO, format=aud.FORMAT_S16,
              container=aud.CONTAINER_MP3, codec=aud.CODEC_MP3, bitrate=kbps * 1000)


def build(clips, manifest):
    for cid, kind, src, t0, t1, fin, fout, kbps in clips:
        if not os.path.exists(src):
            print(f'  {cid}: source missing, skipped ({os.path.relpath(src, ROOT)})')
            continue
        d, rate = load(src)
        x = d[int(t0 * rate):int(t1 * rate)].mean(axis=1).astype(np.float64)
        x = fades(x, fin, fout, rate)
        target = BED_RMS_DB if kind == 'bed' else EVENT_PEAK_RMS_DB
        now = rms_db(x) if kind == 'bed' else loudest_half_second_db(x, rate)
        x *= 10 ** ((target - now) / 20)
        peak = float(np.abs(x).max())
        if peak > PEAK_MAX:
            x *= PEAK_MAX / peak
        out = os.path.join(OUT, f'{cid}.mp3')
        write_mp3(out, x.astype(np.float32), kbps, rate)
        manifest['clips'][cid] = {'file': f'{cid}.mp3', 'kind': kind, 'secs': round(len(x) / rate, 3)}
        print(f'  {cid:9s} {kind:6s} {len(x) / rate:5.2f} s  gain {target - now:+5.1f} dB  peak {20 * np.log10(np.abs(x).max()):5.1f} dBFS'
              f'  {os.path.getsize(out) / 1024:6.1f} KB')


# id, kind, source, the strike's time in it (s), length kept (s), high-pass (Hz, 0: none): the user's picks, cut as
# auditioned. The high-passes take out what no speaker plays and the level shouldn't follow: almost all of the bat
# recording's energy is a slow swing under 20 Hz (no sound, but it set the peak, so the knock came out 20 dB down),
# and most of the pad's a 40-60 Hz thump that a phone or laptop speaker can't play. What is heard stays as it was,
# only louder.
HITS = [
    ('edge_0', 'edge', freesound(162886), 0.06, 0.5, 50),      # "Bat Hit 9 FF095", martinimeniscus (a wooden bat)
    ('pad_0', 'pad', freesound(619816), 0.99, 0.35, 80),       # "hit - soft impact - ladle on padding", chonkdonk
    # The stumps: the recording the user sent (21 Dec 2026). From its main crack (0.25 s in), with the second crack
    # and the wood's ring after it. The three faint knocks before the crack (about 20 dB down) are left out, so the
    # crack lands as the ball hits. Before it: "Wood sticks 4" by SuperSoundEater (Freesound 761886, candidate ST1),
    # and before that "wooden_rod_drop" by loganzsound (774269).
    ('stumps_0', 'stumps', user('ball_hitting_stumps.mp3'), 0.25, 0.2, 70),
]


def highpass(x, rate, fc):
    """4th-order Butterworth high-pass (two biquads), run forwards like any filter."""
    for q in (0.5412, 1.3066):
        w = 2 * np.pi * fc / rate
        al, cs = np.sin(w) / (2 * q), np.cos(w)
        a0 = 1 + al
        b0, b1, b2 = (1 + cs) / 2 / a0, -(1 + cs) / a0, (1 + cs) / 2 / a0
        a1, a2 = -2 * cs / a0, (1 - al) / a0
        y = np.empty_like(x)
        x1 = x2 = y1 = y2 = 0.0
        for i, v in enumerate(x):
            o = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
            x2, x1, y2, y1 = x1, v, y1, o
            y[i] = o
        x = y
    return x


def build_hits(clips, manifest):
    """Short hits: from 2 ms before the strike (the first sample over a third of the loudest within 40 ms of `at`:
    a swish before it is dropped, and one strike of a recording of several is taken), `keep` seconds, the tail faded,
    peaks at -1 dBFS."""
    for cid, kind, src, at, keep, hp in clips:
        if not os.path.exists(src):
            print(f'  {cid}: source missing, skipped ({os.path.relpath(src, ROOT)})')
            continue
        d, rate = load(src)
        x = d.mean(axis=1).astype(np.float64)
        if hp:
            # (from half a second before the strike, so the filter has settled by the cut)
            a0 = max(0, int((at - 0.5) * rate))
            x = x[a0:int((at + keep + 0.2) * rate)]
            x = highpass(x, rate, hp)
            at -= a0 / rate
        lo, hi = max(0, int((at - 0.04) * rate)), int((at + 0.04) * rate)
        a = np.abs(x[lo:hi])
        on = lo + int(np.argmax(a > a.max() / 3))
        x = x[max(0, on - int(0.002 * rate)):][:int(keep * rate)].copy()
        x = fades(x, 0.002, min(0.1, len(x) / rate * 0.3), rate)
        x *= PEAK_MAX / np.abs(x).max()
        out = os.path.join(OUT, f'{cid}.mp3')
        write_mp3(out, x.astype(np.float32), 96, rate)
        manifest['clips'][cid] = {'file': f'{cid}.mp3', 'kind': kind, 'secs': round(len(x) / rate, 3)}
        print(f'  {cid:9s} {kind:6s} {len(x) / rate:5.2f} s  strike at {on / rate * 1000:5.1f} ms  {os.path.getsize(out) / 1024:5.1f} KB')


def main():
    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):  # nothing left over from an earlier set
        if f.endswith('.mp3'):
            os.remove(os.path.join(OUT, f))
    manifest = {'clips': {}}
    print('crowd (Gregor Quendel, CC BY 4.0; the ooh and the groan: Freesound, CC0):')
    build(CROWD, manifest)
    print('the ball on bat, pad and stumps (Freesound, CC0):')
    build_hits(HITS, manifest)
    with open(os.path.join(OUT, 'sounds.json'), 'w') as f:
        json.dump(manifest, f, indent=1)
    total = sum(os.path.getsize(os.path.join(OUT, c['file'])) for c in manifest['clips'].values())
    print(f'{len(manifest["clips"])} clips, {total / 1024:.0f} KB -> {os.path.relpath(OUT, ROOT)}')


main()
sys.exit(0)
