"""The commentator's recorded lines: every line in apps/preview/src/phone/voice.ts, in the voice the user picked on
22 December 2026 (Kokoro's hm_psi, the medium South Asian accent: tools/voice/accent.py).

    TMP=tools/voice/tmp tools/voice/.venv/Scripts/python.exe -I tools/voice/build_voice.py \
        art/src/voice/kokoro/kokoro-v1.0.onnx art/src/voice/kokoro/voices-v1.0.bin apps/preview/src/phone/voice.ts \
        tools/voice/tmp/clips art/export/audio
    blender -b --python tools/voice/encode_mp3.py -- 48 --dir tools/voice/tmp/clips art/export/audio/voice
    node tools/assets/pack.mjs audio/voice                # -> apps/preview/public/assets/audio/

Writes one WAV a line (trimmed, 24 kHz mono) and voice.json, which maps each line's text to its clip; the game
(src/lib/sound.ts) plays the clip whose text the commentator says, and the phone's own voice says a line that has
none. Change a line in voice.ts and run this again.
"""
import json
import os
import sys
import wave

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from accent import RATE, Speaker, lists  # noqa: E402

sys.stdout.reconfigure(encoding='utf-8')
MODEL, VOICES, VOICE_TS, WAVS, EXPORT = sys.argv[1:6]
VOICE, ACCENT = 'hm_psi', 'medium'


def trim(x: np.ndarray) -> np.ndarray:
    """Cut the silence before and after (40 ms kept), with 5 ms fades."""
    hop = RATE // 100
    env = np.array([np.abs(x[i:i + hop]).max() for i in range(0, len(x), hop)])
    on = np.nonzero(env > 10 ** (-45 / 20))[0]
    a, b = max(0, on[0] * hop - RATE * 40 // 1000), min(len(x), (on[-1] + 1) * hop + RATE * 40 // 1000)
    x = x[a:b].copy()
    f = RATE * 5 // 1000
    x[:f] *= np.linspace(0, 1, f)
    x[-f:] *= np.linspace(1, 0, f)
    return x


def write_wav(path: str, x: np.ndarray):
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes())


os.makedirs(WAVS, exist_ok=True)
for f in os.listdir(WAVS):  # this script's own clips from before
    if f.endswith('.wav'):
        os.remove(os.path.join(WAVS, f))
speaker = Speaker(MODEL, VOICES)
lines: dict[str, str] = {}
total = 0.0
for block, prefix in (('ON_BALL', 'ball'), ('ON_CALL', 'call')):
    for key, texts in lists(VOICE_TS, block).items():
        for i, text in enumerate(texts):
            if text in lines:
                continue
            name = f'{prefix}_{key}_{i}'
            x = trim(speaker.say(text, VOICE, ACCENT))
            write_wav(os.path.join(WAVS, name + '.wav'), x)
            lines[text] = f'voice/{name}.mp3'
            total += len(x) / RATE
            print(f'{name:22s} {len(x) / RATE:4.1f} s  {text}')
os.makedirs(EXPORT, exist_ok=True)
with open(os.path.join(EXPORT, 'voice.json'), 'w', encoding='utf-8', newline='\n') as f:
    json.dump({'voice': VOICE, 'accent': ACCENT, 'lines': lines}, f, ensure_ascii=False, indent=1)
print(f'{len(lines)} lines, {total:.0f} s in all')
