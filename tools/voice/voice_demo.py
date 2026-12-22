"""The commentator's voice, for the user to hear and approve (22 December 2026).

The user asked for the commentary in proper English with a South Asian accent and a male voice. This PC has only
American voices, so this uses Kokoro (Apache 2.0; model and voice pack in art/src/voice/kokoro/) with its two Hindi
male voices, hm_omega and hm_psi. They are given English pronunciations reshaped the way Indian and Pakistani speakers
say English:
- mild: retroflex t and d, a tapped r that is sounded (as in "your", "before"), long e and o vowels
- medium: and "th" as a dental t or d
- strong: and v and w as one sound

    tools/voice/.venv/Scripts/python.exe -I tools/voice/voice_demo.py <kokoro.onnx> <voices.bin> <voice.ts> <out_dir>

It writes WAV listening files to <out_dir>, each line announced by its code in a different (British female) voice.
tools/voice/encode_mp3.py, run by Blender, turns them into MP3.
"""
import difflib
import os
import re
import sys
import wave

import numpy as np
from kokoro_onnx import Kokoro

sys.stdout.reconfigure(encoding='utf-8')
MODEL, VOICES, VOICE_TS, OUT = sys.argv[1:5]
if OUT != '--phonemes':
    os.makedirs(OUT, exist_ok=True)
k = Kokoro(MODEL, VOICES)
RATE = 24000
SPEED = 1.05

# ---- the lines -------------------------------------------------------------------------------------------------
# New lines for a wrong call: the user's English list, then their Urdu list put into proper English.
NEW_WRONG = [
    'Bro, uninstall your eyes!',
    'What a brainless decision!',
    'Did you buy your umpire badge?',
    'Even the stumps are laughing at you!',
    "That's embarrassing, mate!",
    'Have you ever watched cricket before?',
    "Go home, mate. You're done!",
    "Someone check this umpire's eyesight!",
    "Hey, are you blind? Can't you see?",                     # اوئے اندھے! نظر نہیں آ رہا؟
    'Did you leave your brain at home?',                      # اوئے دماغ گھر چھوڑ آیا ہے؟
    'Are you an umpire, or is this a joke?',                  # امپائر ہے یا مذاق کر رہا ہے؟
    'Put your glasses on first!',                             # اوئے چشمہ لگا لے پہلے!
    'Is that a decision, or just wishful thinking?',          # یہ فیصلہ ہے یا تیرے دل کی خواہش؟
    'Are you asleep out there?',                              # اوئے سویا ہوا ہے کیا؟
    'Have some shame, umpire!',                               # شرم کر کچھ تو!
    'Are you here for cricket, or for a circus?',             # اوئے کرکٹ کھیلنے آیا ہے یا تماشہ کرنے؟
    'A monkey would make a better decision than that!',       # اس سے اچھا فیصلہ تو بندر کر لے!
    "Donate your eyes, you're not using them!",               # اوئے آنکھیں عطیہ کر دے!
    'Brother, who made you an umpire?',                       # بھائی، تجھے کس نے امپائر بنایا؟
    'Look, even the wicket is laughing at you!',              # اوئے وکٹ بھی تجھ پر ہنس رہی ہے!
    'Use your brain, not the remote!',                        # دماغ استعمال کر، ریموٹ نہیں!
    'Go home, brother. This job is beyond you!',              # گھر جا بھائی، تیرے بس کی بات نہیں!
    'Is this umpiring, or a lottery?',                        # اوئے یہ امپائرنگ ہے یا لاٹری؟
]


def lists(block: str) -> dict[str, list[str]]:
    """The string lists of one `export const NAME = { key: [...], ... }` block in voice.ts."""
    src = open(VOICE_TS, encoding='utf-8').read()
    body = src[src.index(f'export const {block} = {{'):]
    body = body[:body.index('} as const;')]
    out = {}
    for key, items in re.findall(r'(\w+):\s*\[(.*?)\]', body, re.S):
        out[key] = [a or b for a, b in re.findall(r"'((?:[^'\\]|\\.)*)'|\"((?:[^\"\\]|\\.)*)\"", items)]
    return out


ON_BALL, ON_CALL = lists('ON_BALL'), lists('ON_CALL')


# ---- the accent ------------------------------------------------------------------------------------------------
def rhotic(gb: str, us: str) -> str:
    """British vowels, with the r sounded wherever the American pronunciation has one, as South Asian English does."""
    a, b = gb.split(' '), us.split(' ')
    if len(a) != len(b):
        a, b = [gb], [us]
    words = []
    for g, u in zip(a, b):
        w = []
        for op, i1, i2, j1, j2 in difflib.SequenceMatcher(a=g, b=u, autojunk=False).get_opcodes():
            seg = g[i1:i2]
            if op in ('insert', 'replace') and re.search('[ɹɚɝ]', u[j1:j2]) and 'ɹ' not in seg:
                seg += 'ɾ'
            w.append(seg)
        words.append(''.join(w))
    return ' '.join(words)


def desi(p: str, strength: str) -> str:
    """English phonemes said the South Asian way (see the module's notes for the three strengths)."""
    p = p.replace('tʃ', 'ʧ').replace('dʒ', 'ʤ')  # the affricates keep their t and d
    p = p.replace('ɹ', 'ɾ')
    p = p.replace('t', 'ʈ').replace('d', 'ɖ')
    p = p.replace('eɪ', 'eː').replace('əʊ', 'oː').replace('ɒ', 'ɔ').replace('ɜː', 'ʌɾ').replace('ɐ', 'ə')
    if strength in ('medium', 'strong'):
        p = p.replace('θ', 'tʰ').replace('ð', 'd')
    if strength == 'strong':
        p = p.replace('w', 'ʋ').replace('v', 'ʋ')
        p = re.sub('a(?![ɪʊː])', 'æ', p)
    return re.sub('ɾ+', 'ɾ', p)  # one r where the British and American both had one


def speak(text: str, voice: str, strength: str | None) -> np.ndarray:
    if strength is None:
        audio, _ = k.create(text, voice=voice, speed=SPEED, lang='en-gb')
    else:
        ph = desi(rhotic(k.tokenizer.phonemize(text, 'en-gb'), k.tokenizer.phonemize(text, 'en-us')), strength)
        audio, _ = k.create(ph, voice=voice, speed=SPEED, is_phonemes=True)
    audio = np.asarray(audio, dtype=np.float32)
    return audio * (0.7 / max(1e-6, float(np.abs(audio).max())))  # every line peaks at -3 dBFS


def label(code: str) -> np.ndarray:
    return speak(code, 'bf_emma', None) * 0.75


def gap(s: float) -> np.ndarray:
    return np.zeros(int(s * RATE), dtype=np.float32)


def write(name: str, parts: list[np.ndarray]) -> None:
    x = np.concatenate(parts)
    with wave.open(os.path.join(OUT, name + '.wav'), 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes())
    print(f'{name}: {len(x) / RATE:.0f} s')


if OUT == '--phonemes':  # show what the voices are given, for checking by eye
    for t in sys.argv[5:]:
        gb, us = k.tokenizer.phonemize(t, 'en-gb'), k.tokenizer.phonemize(t, 'en-us')
        print(t, '|', gb, '|', ' / '.join(desi(rhotic(gb, us), s) for s in ('mild', 'medium', 'strong')))
    sys.exit(0)

# ---- the listening files ---------------------------------------------------------------------------------------
CANDIDATES = [('Voice 1.', 'hm_omega', 'medium'), ('Voice 2.', 'hm_psi', 'medium'),
              ('Voice 3.', 'hm_omega', 'strong'), ('Voice 4.', 'hm_psi', 'strong')]
SAMPLES = ['Did you leave your brain at home?', 'Superb call! Millimetres in it, and you nailed it!',
           'Lovely outswing! What a delivery!']
DEFAULT = CANDIDATES[0]


def coded(entries: list[tuple[str, str]], who=DEFAULT) -> list[np.ndarray]:
    parts = []
    for code, text in entries:
        parts += [label(code[0] + ' ' + code[1:] + '.'), gap(0.3), speak(text, who[1], who[2]), gap(0.9)]
    return parts


def numbered(letter: str, texts: list[str], start: int = 1) -> list[tuple[str, str]]:
    return [(f'{letter}{start + i}', t) for i, t in enumerate(texts)]


pick = []
for name, voice, strength in CANDIDATES:
    pick += [label(name), gap(0.35)]
    for t in SAMPLES:
        pick += [speak(t, voice, strength), gap(0.7)]
    pick.append(gap(0.6))
write('voice_1_pick', pick)

wrong = numbered('W', NEW_WRONG) + numbered('W', ON_CALL['wrong'], len(NEW_WRONG) + 1)
write('voice_2_wrong_calls', coded(wrong + numbered('L', ON_CALL['streakLost']) + numbered('T', ON_CALL['late'])))
write('voice_3_right_calls', coded(numbered('R', ON_CALL['right'] + ON_CALL['rightClose']) + numbered('S', ON_CALL['saved'])))
write('voice_4_ball_commentary', coded(numbered('B', [t for v in ON_BALL.values() for t in v])))

# the codes, for the message to the user
for code, text in (wrong + numbered('L', ON_CALL['streakLost']) + numbered('T', ON_CALL['late'])
                   + numbered('R', ON_CALL['right'] + ON_CALL['rightClose']) + numbered('S', ON_CALL['saved'])
                   + numbered('B', [t for v in ON_BALL.values() for t in v])):
    print(code, text)
