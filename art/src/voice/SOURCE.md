# The commentator's voice: sources

Downloaded 22 December 2026, with the user's approval, to make the commentary voice (proper English with a South
Asian accent, a male voice). Nothing here ships in the app: only the voice clips made with it would.

| What | Where it came from | Licence |
|---|---|---|
| `kokoro/kokoro-v1.0.onnx` (325.5 MB, sha256 `7d5df8ec…3636a6c5`): Kokoro-82M v1.0 in ONNX form | github.com/thewh1teagle/kokoro-onnx, release `model-files-v1.0` (weights from huggingface.co/hexgrad/Kokoro-82M) | Apache 2.0 (the weights) |
| `kokoro/voices-v1.0.bin` (28.2 MB, sha256 `bca610b8…1fbf7d`): the voice pack, 54 voices | the same release | Apache 2.0 |
| `tools/voice/.venv`: Python 3.12 with `kokoro-onnx` 0.6.1, `onnxruntime` 1.32, `numpy`, `phonemizer` 3.6, `espeakng-loader` 0.2.4 (espeak-ng) | PyPI | MIT (kokoro-onnx), MIT (onnxruntime), BSD (numpy), GPL-3.0 (phonemizer, espeak-ng: used here as tools; the audio they help make is not covered) |

The voices used: `hm_omega` and `hm_psi` (Kokoro's two Hindi male voices) for the commentator, and `bf_emma` (British
female) only to read out the line codes in the listening files. Audio made with Apache 2.0 weights is ours to use in
the app, paid or free. If the clips ship, credit "Kokoro-82M by hexgrad (Apache 2.0)" in `docs/CREDITS.md` and the
in-game Credits.

How the accent is made: `tools/voice/voice_demo.py` (the module's notes).
