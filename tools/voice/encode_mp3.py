"""Run by Blender: WAV files to MP3, with the MP3 encoder in Blender's audaspace (as build_sounds.py uses).

    D:/Tools/blender-4.5.18-windows-x64/blender.exe -b --python tools/voice/encode_mp3.py -- <kbps> <wav> <mp3> [...]
    D:/Tools/blender-4.5.18-windows-x64/blender.exe -b --python tools/voice/encode_mp3.py -- <kbps> --dir <wavs> <mp3s>

With --dir, every WAV in <wavs> becomes <mp3s>/<name>.mp3, and MP3s there with no WAV are removed (lines dropped).
"""
import os
import sys

import aud

args = sys.argv[sys.argv.index('--') + 1:]
kbps = int(args[0])
if args[1] == '--dir':
    wavs, mp3s = args[2], args[3]
    os.makedirs(mp3s, exist_ok=True)
    names = sorted(f[:-4] for f in os.listdir(wavs) if f.endswith('.wav'))
    for f in os.listdir(mp3s):
        if f.endswith('.mp3') and f[:-4] not in names:
            os.remove(os.path.join(mp3s, f))
    pairs = [(os.path.join(wavs, n + '.wav'), os.path.join(mp3s, n + '.mp3')) for n in names]
else:
    pairs = list(zip(args[1::2], args[2::2]))
for src, dst in pairs:
    s = aud.Sound(src)
    s.write(dst, rate=int(s.specs[0]), channels=aud.CHANNELS_MONO, format=aud.FORMAT_S16,
            container=aud.CONTAINER_MP3, codec=aud.CODEC_MP3, bitrate=kbps * 1000)
print('wrote', len(pairs), 'MP3s')
sys.exit(0)
