"""Eye texture fix-up (system Python: numpy + Pillow): MakeHuman's brown_eye.png (CC0) has a red-leaning iris
and pink-veined whites that read as bloodshot in game lighting. Warm-brown the iris and calm the sclera."""
import sys, os
import numpy as np
from PIL import Image

src = sys.argv[1]
out = os.path.join(os.path.dirname(__file__), "..", "..", "art", "tex", "eyes_base.png")
im = Image.open(src).convert("RGBA")
a = np.asarray(im).astype(np.float32) / 255.0
rgb, alpha = a[..., :3], a[..., 3:]
mx, mn = rgb.max(-1), rgb.min(-1)
lum = rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32)
sat = np.where(mx > 1e-4, (mx - mn) / np.maximum(mx, 1e-4), 0)
iris = (sat > 0.35) & (lum < 0.45)
# iris: hue toward a natural dark brown (less red, a touch more green), keep the fibre detail via luminance
brown = np.array([0.27, 0.165, 0.09], np.float32)
detail = (lum / np.maximum(lum[iris].mean() if iris.any() else 0.2, 1e-3))[..., None]
rgb = np.where(iris[..., None], np.clip(brown * detail, 0, 1), rgb)
# sclera: bright, low saturation regions -> mostly desaturate the pink veins, lift a little
scl = (lum > 0.45) & ~iris
grey = lum[..., None].repeat(3, -1)
calm = grey * 0.78 + rgb * 0.22
calm = calm * np.array([1.0, 0.99, 0.97], np.float32) * 1.04
rgb = np.where(scl[..., None], np.clip(calm, 0, 1), rgb)
Image.fromarray((np.concatenate([rgb, alpha], -1) * 255 + 0.5).astype(np.uint8), "RGBA").save(out, optimize=True)
print("wrote", out, "iris px", int(iris.sum()), "sclera px", int(scl.sum()))
