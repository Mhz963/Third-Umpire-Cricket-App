"""The commentator's South Asian English, made with Kokoro (Apache 2.0; model and voice pack in art/src/voice/kokoro/).

Kokoro's two Hindi male voices (hm_omega, hm_psi) are given English pronunciations reshaped the way Indian and
Pakistani speakers say English:
- mild: retroflex t and d, a tapped r that is sounded (as in "your", "before"), long e and o vowels
- medium: and "th" as a dental t or d
- strong: and v and w as one sound
The British pronunciation gives the vowels; the American one shows where an r is sounded.
"""
import difflib
import re

import numpy as np
from kokoro_onnx import Kokoro

RATE = 24000


def lists(voice_ts: str, block: str) -> dict[str, list[str]]:
    """The string lists of one `export const NAME = { key: [...], ... }` block in voice.ts."""
    src = open(voice_ts, encoding='utf-8').read()
    body = src[src.index(f'export const {block} = {{'):]
    body = body[:body.index('} as const;')]
    body = re.sub(r'//[^\n]*', '', body)  # comments
    out = {}
    for key, items in re.findall(r'(\w+):\s*\[(.*?)\]', body, re.S):
        out[key] = [a or b for a, b in re.findall(r"'((?:[^'\\]|\\.)*)'|\"((?:[^\"\\]|\\.)*)\"", items)]
    return out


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
    """English phonemes said the South Asian way (the three strengths are in the module's notes)."""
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


class Speaker:
    def __init__(self, model: str, voices: str, speed: float = 1.05):
        self.k = Kokoro(model, voices)
        self.speed = speed

    def phonemes(self, text: str, strength: str) -> str:
        tok = self.k.tokenizer
        return desi(rhotic(tok.phonemize(text, 'en-gb'), tok.phonemize(text, 'en-us')), strength)

    def say(self, text: str, voice: str, strength: str | None) -> np.ndarray:
        """One line, its peak at -3 dBFS. strength None: Kokoro's own British English (the demo's code reader)."""
        if strength is None:
            audio, _ = self.k.create(text, voice=voice, speed=self.speed, lang='en-gb')
        else:
            audio, _ = self.k.create(self.phonemes(text, strength), voice=voice, speed=self.speed, is_phonemes=True)
        audio = np.asarray(audio, dtype=np.float32)
        return audio * (0.7 / max(1e-6, float(np.abs(audio).max())))
