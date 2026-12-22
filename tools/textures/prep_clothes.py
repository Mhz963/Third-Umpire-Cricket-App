"""Turn the MakeHuman clothing textures into kit-ready maps (run with system Python: Pillow + numpy).

Outputs in art/tex/:
  kit_shirt_detail.png   greyscale fabric detail (folds/AO), multiplied by the runtime kit colour
  kit_shirt_n.png        normal map (OpenGL, as glTF expects)
  kit_shirt_orm.png      R=1, G=roughness, B=metallic(0)
  kit_trousers_*         same for the trousers
  spikes_base.png        white running-shoe "spikes", RGB detail + A = accent mask (team colour at runtime)
"""
import os, sys
import numpy as np
from PIL import Image, ImageFilter

MH = r"D:/Tools/blender-4.5.18-windows-x64/portable/extensions/.user/user_default/mpfb/data"
OUT = os.path.join(os.path.dirname(__file__), "..", "..", "art", "tex")
os.makedirs(OUT, exist_ok=True)
SIZE = int(os.environ.get("UC_TEX", "2048"))


def load(p, mode="RGB"):
    return Image.open(p).convert(mode)


def save(arr, name, mode=None):
    arr = np.clip(arr, 0, 1)
    im = Image.fromarray((arr * 255 + 0.5).astype(np.uint8), mode)
    if im.size[0] != SIZE:
        im = im.resize((SIZE, SIZE), Image.LANCZOS)
    im.save(os.path.join(OUT, name), optimize=True)
    print("wrote", name, im.size)


def lum(a):
    return a[..., 0] * 0.2126 + a[..., 1] * 0.7152 + a[..., 2] * 0.0722


def detail_from(base_path, lo=0.55, hi=1.06, hole_thresh=0.08):
    a = np.asarray(load(base_path), dtype=np.float32) / 255.0
    L = lum(a)
    valid = L > hole_thresh
    med = np.median(L[valid])
    d = L / med
    # fill dark holes (button/blob islands) with neutral
    d = np.where(valid, d, 1.0)
    d = np.clip(d, lo, hi) / hi
    return d


def orm(rough):
    h, w = rough.shape
    out = np.zeros((h, w, 3), np.float32)
    out[..., 0] = 1.0
    out[..., 1] = rough
    return out


# ---- polo shirt -------------------------------------------------------------
P = os.path.join(MH, "clothes", "namuhekam_male_polo_shirt")
d = detail_from(os.path.join(P, "Polo_Base_Color.png"))
save(np.dstack([d, d, d]), "kit_shirt_detail.png", "RGB")
nrm = load(os.path.join(P, "Polo_Normal_OpenGL.png"))
nrm.resize((SIZE, SIZE), Image.LANCZOS).save(os.path.join(OUT, "kit_shirt_n.png"), optimize=True)
r = np.asarray(load(os.path.join(P, "Polo_Roughness.png"), "L"), dtype=np.float32) / 255.0
# athletic polyester: a little sheen -> pull roughness into 0.55..0.8
r = 0.55 + 0.25 * (r - r.min()) / max(1e-3, r.max() - r.min())
save(orm(r), "kit_shirt_orm.png", "RGB")

# ---- trousers (Mindfront m_trousers_02) -----------------------------------
T = os.path.join(MH, "clothes", "mindfront_male_trousers_2")
d = detail_from(os.path.join(T, "M_Trousers_02.png"), lo=0.45, hi=1.12, hole_thresh=0.0)
save(np.dstack([d, d, d]), "kit_trousers_detail.png", "RGB")
load(os.path.join(T, "M_Trousers_02_NRM.png")).resize((SIZE, SIZE), Image.LANCZOS).save(os.path.join(OUT, "kit_trousers_n.png"), optimize=True)
s = np.asarray(load(os.path.join(T, "M_Trousers_02_SPEC.png"), "L"), dtype=np.float32) / 255.0
save(orm(np.clip(0.86 - 0.35 * s, 0.45, 0.92)), "kit_trousers_orm.png", "RGB")

# ---- spikes (punkduck running shoes, recoloured white, yellow -> accent mask) ----
S = os.path.join(MH, "clothes", "punkduck_running_shoes_01")
a = np.asarray(load(os.path.join(S, "runningshoes.png")), dtype=np.float32) / 255.0
R, G, B = a[..., 0], a[..., 1], a[..., 2]
L = lum(a)
yellow = np.clip(((R + G) * 0.5 - B - 0.18) * 4.0, 0, 1)  # saturated yellow areas (laces, prints, tread)
# high-pass detail of the upper so stitching / mesh survives the recolour
blur = np.asarray(Image.fromarray((L * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(6)), np.float32) / 255.0
hp = L - blur
white = np.clip(0.93 + hp * 1.6, 0.55, 1.0)
# keep the already-white midsole as is, darken nothing else
base = np.where(L > 0.6, np.clip(L * 1.02, 0, 1), white)
mask = np.clip(yellow, 0, 1)
rgba = np.dstack([base, base, base, mask])
save(rgba, "spikes_base.png", "RGBA")
print("done")
