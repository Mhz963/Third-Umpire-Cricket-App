"""Procedural detail textures for the cricket gear (system Python: numpy + Pillow). All original, no third-party art.

Layouts match the parametric UVs in tools/blender/ucb/gear.py, gloves.py and bat.py.
Base maps are RGBA: RGB = shading detail (multiplied by the material colour), A = team-accent mask
(apps/preview/src/lib/kit.ts recolours masked texels with the team's accent colour).
Normal maps are tangent space, OpenGL convention (+Y = +v), as glTF expects."""
import os
import numpy as np
from PIL import Image, ImageFilter

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "art", "tex")
os.makedirs(OUT, exist_ok=True)
N = int(os.environ.get("UC_TEX", "1024"))
rng = np.random.default_rng(7)


def grid(n=N):
    """u, v in Blender UV convention (v up); arrays indexed [row, col] with row 0 = top (v = 1)."""
    c = (np.arange(n) + 0.5) / n
    u, v = np.meshgrid(c, 1.0 - c)
    return u, v


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def noise(n, scale, octaves=4, seed=0):
    r = np.random.default_rng(seed)
    out = np.zeros((n, n), np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        s = max(2, int(n / scale * 2 ** o))
        small = r.random((s, s)).astype(np.float32)
        img = Image.fromarray((small * 255).astype(np.uint8)).resize((n, n), Image.BICUBIC)
        out += amp * (np.asarray(img, np.float32) / 255.0 - 0.5)
        tot += amp
        amp *= 0.5
    return out / tot


def tube_profile(x):
    """x in [0,1] across one bolster -> rounded height with a stitched valley at both ends."""
    y = np.sqrt(np.clip(1 - (2 * x - 1) ** 2, 0, 1))
    return y ** 0.7


def normal_from_height(h, width_m, height_m, depth_m):
    """h in [0,1] indexed [row, col] (row 0 = top = +v). Returns RGB uint8 normal map."""
    n = h.shape[0]
    hp = h * depth_m
    dx = width_m / n
    dy = height_m / n
    gx = (np.roll(hp, -1, 1) - np.roll(hp, 1, 1)) / (2 * dx)
    gy = (np.roll(hp, 1, 0) - np.roll(hp, -1, 0)) / (2 * dy)  # +v is up = previous row
    nx, ny, nz = -gx, -gy, np.ones_like(hp)
    l = np.sqrt(nx * nx + ny * ny + nz * nz)
    rgb = np.dstack([nx / l, ny / l, nz / l]) * 0.5 + 0.5
    return (np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8)


def save_rgba(rgb, a, name):
    arr = np.dstack([np.clip(rgb, 0, 1), np.clip(a, 0, 1)[..., None]]) if rgb.ndim == 3 else None
    Image.fromarray((arr * 255 + 0.5).astype(np.uint8), "RGBA").save(os.path.join(OUT, name), optimize=True)
    print("wrote", name)


def save_rgb(arr, name):
    if arr.dtype != np.uint8:
        arr = (np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8)
    Image.fromarray(arr, "RGB").save(os.path.join(OUT, name), optimize=True)
    print("wrote", name)


def groove(d, w):
    """Narrow stitched groove: 1 at the line, 0 away from it (d = distance in uv units, w = half width)."""
    return np.clip(1 - np.abs(d) / w, 0, 1) ** 1.5


# ============================================================================================= pads
def pads():
    u, v = grid()
    span = 0.70  # z_top - z_foot (m), matches gear.batting_pads
    a = np.abs(2 * u - 1)
    v_bot = 0.050 * a ** 1.7 / span
    v_top = 1 - 0.070 * a ** 2 / span
    h = np.full_like(u, 0.55)
    stitch = np.zeros_like(u)

    # shin: 7 vertical canes across the front
    shin = (v > 0.095) & (v < 0.598)
    u0, u1, nb = 0.235, 0.765, 7
    x = (u - u0) / (u1 - u0) * nb
    inside = (x >= 0) & (x < nb)
    prof = tube_profile(np.mod(x, 1.0))
    h = np.where(shin & inside, 0.25 + 0.75 * prof, h)
    stitch += np.where(shin & inside, groove(np.mod(x + 0.5, 1.0) - 0.5, 0.035), 0)

    # knee roll: three horizontal rolls
    kr = (v >= 0.598) & (v < 0.728) & (u > 0.17) & (u < 0.83)
    y = (v - 0.598) / (0.728 - 0.598) * 3
    h = np.where(kr, 0.35 + 0.65 * tube_profile(np.mod(y, 1.0)), h)
    stitch += np.where(kr, groove(np.mod(y + 0.5, 1.0) - 0.5, 0.05), 0)

    # thigh flap: 5 narrower canes
    th = (v >= 0.735) & (u > 0.27) & (u < 0.73)
    x2 = (u - 0.27) / 0.46 * 5
    h = np.where(th, 0.3 + 0.7 * tube_profile(np.mod(x2, 1.0)), h)
    stitch += np.where(th, groove(np.mod(x2 + 0.5, 1.0) - 0.5, 0.04), 0)

    # instep flap: two stitched segments
    ins = (v <= 0.095) & (u > 0.25) & (u < 0.75)
    y2 = v / 0.095 * 2
    h = np.where(ins, 0.4 + 0.5 * tube_profile(np.mod(y2, 1.0)), h)

    # seams between the sections
    for vv in (0.095, 0.598, 0.735):
        stitch += groove(v - vv, 0.004)
    stitch += groove(u - 0.235, 0.003) + groove(u - 0.765, 0.003)

    # wings: flat with a stitch line parallel to the edge
    d_edge = np.minimum.reduce([u, 1 - u, (v - v_bot) * 2.0, (v_top - v) * 2.0])
    stitch += groove(d_edge - 0.032, 0.0035)

    # perimeter binding (team accent), slightly raised
    binding = (d_edge < 0.022).astype(np.float32)
    h = np.where(binding > 0, 0.7, h)

    grain = noise(N, 6, 3, seed=11) * 0.05
    h = np.clip(h - 0.30 * np.clip(stitch, 0, 1) + grain, 0, 1)
    hb = np.asarray(Image.fromarray((h * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)), np.float32) / 255
    nm = normal_from_height(hb, 0.34, 0.70, 0.006)
    save_rgb(nm, "pads_n.png")

    ao = 0.72 + 0.28 * smooth(0.05, 0.6, hb)
    base = 0.94 * ao - 0.10 * np.clip(stitch, 0, 1)
    base += noise(N, 3, 2, seed=5) * 0.02
    # strap swatch corner (straps sample uv 0.985, 0.985)
    corner = (u > 0.97) & (v > 0.97)
    acc = np.clip(binding + corner, 0, 1)
    save_rgba(np.dstack([base, base, base * 0.985]), acc, "pads_base.png")


# ============================================================================================= gloves
def gloves():
    u, v = grid()
    base = np.full_like(u, 0.94)
    h = np.full_like(u, 0.5)
    acc = np.zeros_like(u)
    stitch = np.zeros_like(u)
    # fingers / thumb region u in [0, 0.5): angle around the finger (0 = back), v along the finger
    f = u < 0.5
    ang = u / 0.5  # 0..1 around, back at 0/1, palm at 0.5
    back = np.cos(ang * 2 * np.pi) > 0.0
    for r in (0.3, 0.6, 0.9):
        stitch += np.where(f & back, groove(v - r, 0.012), 0)
    # palm side of the fingers: softer leather, slightly darker
    base = np.where(f & ~back, 0.86, base)
    stitch += np.where(f, groove(np.abs(np.cos(ang * 2 * np.pi)) - 0.02, 0.05) * 0.6, 0)
    # back-of-hand block u in [0.5, 0.75): k=0 back, 0.5 palm
    p = (u >= 0.5) & (u < 0.75)
    ang2 = (u - 0.5) / 0.25
    backp = np.cos(ang2 * 2 * np.pi) > -0.2
    base = np.where(p & ~backp, 0.84, base)
    # accent side bar on the little-finger side and a stripe across the back
    side_bar = p & (np.abs(ang2 - 0.75) < 0.07)
    acc = np.where(side_bar, 1.0, acc)
    stripe = p & backp & (np.abs(v - 0.35) < 0.06)
    acc = np.where(stripe, 1.0, acc)
    stitch += np.where(p, groove(v - 0.62, 0.01) + groove(v - 0.86, 0.01), 0)
    # cuff u in [0.75, 1]: accent with a white band and stitched edges
    c = u >= 0.75
    acc = np.where(c & ~((v > 0.42) & (v < 0.58)), 1.0, acc)
    stitch += np.where(c, groove(v - 0.08, 0.02) + groove(v - 0.92, 0.02), 0)
    grain = noise(N, 4, 3, seed=21) * 0.03
    h = np.clip(h - 0.4 * np.clip(stitch, 0, 1) + grain, 0, 1)
    nm = normal_from_height(h, 0.12, 0.12, 0.0015)
    save_rgb(nm, "gloves_n.png")
    base = base - 0.12 * np.clip(stitch, 0, 1) + grain
    save_rgba(np.dstack([base, base, base * 0.99]), acc, "gloves_base.png")


# ============================================================================================= bat
def bat():
    u, v = grid()
    # u: around the section (face is u < ~0.5, back u > ~0.5), v: toe (0) -> handle top (1)
    wood = np.array([0.86, 0.74, 0.55])
    n1 = noise(N, 40, 3, seed=3)
    grains = 0.5 + 0.5 * np.sin((u * 2 * np.pi * 11) + n1 * 1.6 + np.sin(v * 5) * 0.25)
    fine = noise(N, 1.5, 2, seed=4)
    shade = 0.93 + 0.07 * grains ** 6 * -1 + fine * 0.05
    rgb = np.dstack([wood[0] * shade, wood[1] * shade, wood[2] * shade])
    acc = np.zeros_like(u)
    # toe guard
    toe = v < 0.02
    rgb[toe] = 0.06
    # handle grip (v > 0.73): dark rubber with rings, accent coloured
    grip = v > 0.73
    rings = 0.5 + 0.5 * np.sin(v * 2 * np.pi * 90)
    g = 0.16 + 0.10 * rings
    rgb[grip] = np.dstack([g, g, g])[grip]
    acc = np.where(grip, 1.0, acc)
    # back sticker: accent band down the spine with a pale outline (made-up "UC" style block, no brands)
    backside = (u > 0.53) & (u < 0.97)
    sticker = backside & (v > 0.20) & (v < 0.55)
    outline = backside & (v > 0.19) & (v < 0.56) & ~sticker
    rgb[outline] = 0.95
    rgb[sticker] = 0.9
    acc = np.where(sticker, 1.0, acc)
    # stripes inside the sticker
    stripes = sticker & (np.abs(np.mod(v * 40, 1.0) - 0.5) < 0.08)
    rgb[stripes] = 0.98
    acc = np.where(stripes, 0.0, acc)
    # face: maker-style sticker under the shoulders (made up: white panel, accent chevron and rule, no brand)
    fu = (u - 0.08) / 0.34
    fv = (v - 0.49) / 0.14
    panel = (fu > 0) & (fu < 1) & (fv > 0) & (fv < 1)
    rgb[panel] = 0.95
    chevron = panel & (np.abs(np.abs(fu - 0.5) * 1.1 - (fv - 0.25)) < 0.09)
    rule = panel & (np.abs(fv - 0.12) < 0.035)
    acc = np.where(chevron | rule, 1.0, acc)
    rgb[chevron | rule] = 0.9
    # toe label
    toe_lab = (u > 0.12) & (u < 0.38) & (v > 0.06) & (v < 0.10)
    rgb[toe_lab] = 0.92
    acc = np.where(toe_lab, 1.0, acc)
    save_rgba(rgb, acc, "bat_base.png")


# ============================================================================================= helmet
def helmet():
    u, v = grid()
    x, y = (u - 0.5) / 0.3, (v - 0.5) / 0.3   # polar projection: q = |(x, y)| (1 = 90 deg from the crown)
    q = np.sqrt(x * x + y * y)
    base = np.ones_like(u)
    h = np.full_like(u, 0.6)
    # vents on top: 2 x 3 elongated slots running front-back (front = -y)
    for cx in (-0.17, 0.17):
        for cy, ln in ((-0.25, 0.12), (0.05, 0.14), (0.38, 0.12)):
            dx = np.abs(x - cx) / 0.045
            dy = np.abs(y - cy) / ln
            d = np.maximum(dx, dy)
            slot = d < 1.0
            rim = (d >= 1.0) & (d < 1.35)
            base = np.where(slot, 0.08, base)
            h = np.where(slot, 0.0, h)
            h = np.where(rim, 0.6 + 0.3 * (1.35 - d) / 0.35, h)
    # ear vents: rings of small holes at the sides (theta = +-90 deg, q ~ 1.2)
    for side in (-1, 1):
        cxe, cye = side * 1.18, 0.0
        for k in range(7):
            ang = k / 7 * 2 * np.pi
            hx, hy = cxe + 0.075 * np.cos(ang), cye + 0.075 * np.sin(ang)
            d = np.sqrt((x - hx) ** 2 + (y - hy) ** 2)
            hole = d < 0.022
            base = np.where(hole, 0.1, base)
            h = np.where(hole, 0.0, h)
        d = np.sqrt((x - cxe) ** 2 + (y - cye) ** 2)
        base = np.where(d < 0.025, 0.1, base)
        h = np.where(d < 0.025, 0.0, h)
    # soft AO towards the lower shell edge and around vents
    hb = np.asarray(Image.fromarray((h * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2.0)), np.float32) / 255
    ao = 0.82 + 0.18 * smooth(0.0, 0.5, hb)
    base = base * ao * (1 - 0.08 * smooth(1.0, 1.5, q))
    nm = normal_from_height(hb, 0.5, 0.5, 0.004)
    save_rgb(nm, "helmet_n.png")
    save_rgb(np.dstack([base, base, base]), "helmet_base.png")


# ============================================================================================= cap
# Layout (matches gear.cap): crown in a polar disc centred (0.30, 0.50), 0.22 uv per 90 deg from the button;
# peak top u 0.62..0.98 x v 0.55..0.95 (v along the peak, base -> tip); peak underside v 0.08..0.45; inside v < 0.05.
# Alpha: 1 = team colour, 0.5 = team accent, 0 = as painted (underside, inside).
CAP_C, CAP_S = (0.30, 0.50), 0.22


def cap():
    u, v = grid()
    x, y = (u - CAP_C[0]) / CAP_S, (v - CAP_C[1]) / CAP_S   # q = |(x, y)|: 1 = 90 deg from the button
    q = np.sqrt(x * x + y * y)
    th = np.arctan2(x, -y)                                  # 0 at the front (-y), + towards the wearer's left
    crown = q < 1.32
    base = np.ones_like(u)
    h = np.full_like(u, 0.6)
    a = np.zeros_like(u)
    stitch = np.zeros_like(u)
    # six panels: seams every 60 deg from the front centre, double top-stitching either side
    k = np.mod(th / (np.pi / 3) + 0.5, 1.0) - 0.5             # -0.5..0.5 within a panel, 0 on a seam
    d_seam = np.abs(k) * (np.pi / 3) * np.maximum(q, 0.05)   # distance from the seam in "radians at radius q"
    seam = groove(d_seam, 0.010)
    topst = groove(np.abs(d_seam - 0.030), 0.005) * smooth(0.06, 0.12, q)
    h = np.where(crown, 0.6 - 0.35 * seam + 0.08 * smooth(0.0, 0.03, d_seam) - 0.15 * topst, h)
    stitch += np.where(crown, topst, 0)
    # eyelets on each panel near the top
    for i in range(6):
        ang = (i + 0.5) * np.pi / 3
        ex, ey = 0.50 * np.sin(ang), -0.50 * np.cos(ang)
        d = np.sqrt((x - ex) ** 2 + (y - ey) ** 2)
        base = np.where(d < 0.017, 0.25, base)
        h = np.where(d < 0.017, 0.1, np.where(d < 0.03, 0.75, h))
    # soft fabric folds and sweat-band stitch line above the rim
    fold = noise(N, 5, 3, seed=31)
    h = h + np.where(crown, 0.05 * fold, 0)
    stitch += np.where(crown, groove(q - 1.06, 0.010) * 0.8, 0)
    a = np.where(crown, 1.0, a)
    # the button
    btn = q < 0.055
    a = np.where(btn, 0.5, a)
    h = np.where(btn, 0.9 - 2.0 * q, h)
    # peak top: 6 rows of stitching parallel to the front edge (v along the peak), accent piping at the edge
    pt = (u >= 0.6) & (v >= 0.53) & (v <= 0.97)
    pv = (v - 0.55) / 0.40
    pu = (u - 0.62) / 0.36
    rows = np.zeros_like(u)
    for r in np.linspace(0.30, 0.86, 6):
        rows += groove(pv - r, 0.010)
    h = np.where(pt, 0.62 - 0.2 * rows, h)
    stitch += np.where(pt, rows, 0)
    a = np.where(pt, 1.0, a)
    a = np.where(pt & (pv > 0.955), 0.5, a)
    # peak underside: dark grey-green, as painted
    pb = (u >= 0.6) & (v >= 0.06) & (v <= 0.47)
    base = np.where(pb, 0.16, base)
    a = np.where(pb, 0.0, a)
    # inside / sweat band: near black
    ins = (u >= 0.6) & (v < 0.05)
    base = np.where(ins, 0.07, base)
    a = np.where(ins, 0.0, a)
    grain = noise(N, 2, 2, seed=33) * 0.03
    hb = np.asarray(Image.fromarray((np.clip(h + grain, 0, 1) * 255).astype(np.uint8))
                    .filter(ImageFilter.GaussianBlur(1.0)), np.float32) / 255
    nm = normal_from_height(hb, 0.25, 0.25, 0.0025)
    save_rgb(nm, "cap_n.png")
    shade = base * (0.86 + 0.14 * smooth(0.2, 0.7, hb)) - 0.10 * np.clip(stitch, 0, 1) + grain
    rgb = np.dstack([shade, shade, shade])
    under = pb[..., None]
    rgb = np.where(under, np.dstack([shade * 0.85, shade * 1.05, shade * 0.9]), rgb)
    save_rgba(rgb, a, "cap_base.png")


# ============================================================================================= umpire's hat
# Layout (matches gear.umpire_hat): crown top in a polar disc centred (0.25, 0.75) radius 0.2; crown wall
# u 0..0.5 (around) x v 0.08..0.5 (band -> top edge); band ribbon u 0.55..0.98 x v 0.88..0.96; brim top
# u 0.5..1 (around) x v 0.50..0.84 (band -> edge); brim underside v 0.12..0.46; inside v < 0.06.
def umpire_hat():
    u, v = grid()
    cream = np.array([0.93, 0.91, 0.85])
    base = np.ones_like(u)
    h = np.full_like(u, 0.5)
    # fine cotton twill weave everywhere
    tw = 0.5 + 0.5 * np.sin((u * N + v * N) * np.pi / 2.0)
    h += 0.06 * tw
    stitch = np.zeros_like(u)
    # crown top: concentric top-stitching
    x, y = (u - 0.25) / 0.2, (v - 0.75) / 0.2
    q = np.sqrt(x * x + y * y)
    top = q < 1.05
    for r in (0.35, 0.55, 0.75, 0.92):
        stitch += np.where(top, groove(q - r, 0.012), 0)
    # crown wall: stitching rows round the crown
    wall = (u < 0.5) & (v >= 0.06) & (v <= 0.52)
    wv = (v - 0.08) / 0.42
    for r in (0.25, 0.45, 0.65, 0.85):
        stitch += np.where(wall, groove(wv - r, 0.010), 0)
    # brim top / underside: rows parallel to the edge
    brim = (u >= 0.5) & (v >= 0.10) & (v <= 0.86)
    bv = np.where(v >= 0.48, (v - 0.50) / 0.34, (v - 0.12) / 0.34)
    for r in np.linspace(0.18, 0.92, 9):
        stitch += np.where(brim, groove(bv - r, 0.008), 0)
    under = (u >= 0.5) & (v >= 0.10) & (v < 0.48)
    base = np.where(under, 0.86, base)
    # band ribbon: black grosgrain (fine horizontal ribs)
    band = (u >= 0.53) & (v >= 0.87) & (v <= 0.97)
    rib = 0.5 + 0.5 * np.sin(v * N * np.pi / 1.5)
    h = np.where(band, 0.5 + 0.15 * rib, h)
    # inside: dark lining
    ins = (u >= 0.5) & (v < 0.06)
    grain = noise(N, 3, 3, seed=41) * 0.04
    h = np.clip(h - 0.25 * np.clip(stitch, 0, 1) + grain, 0, 1)
    hb = np.asarray(Image.fromarray((h * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8)), np.float32) / 255
    save_rgb(normal_from_height(hb, 0.3, 0.3, 0.0012), "hat_n.png")
    shade = base * (0.9 + 0.1 * hb) - 0.08 * np.clip(stitch, 0, 1) + grain * 0.5
    rgb = np.dstack([shade * cream[0], shade * cream[1], shade * cream[2]])
    rgb = np.where(band[..., None], np.dstack([0.05 + 0.03 * rib] * 3), rgb)
    rgb = np.where(ins[..., None], 0.12, rgb)
    save_rgb(np.clip(rgb, 0, 1), "hat_base.png")


# ============================================================================================= keeper pads
def keeper_pads():
    """Same grid as the batting pads (gear.batting_pads with the keeper's shorter span): moulded horizontal rolls
    over the shin, a domed knee and accent binding. Lighter than batting pads."""
    u, v = grid()
    span = 0.55
    a = np.abs(2 * u - 1)
    v_bot = 0.050 * a ** 1.7 / span
    v_top = 1 - 0.060 * a ** 2 / span
    h = np.full_like(u, 0.55)
    stitch = np.zeros_like(u)
    shin = (v > 0.10) & (v < 0.66) & (u > 0.16) & (u < 0.84)
    y = (v - 0.10) / 0.56 * 7
    h = np.where(shin, 0.3 + 0.7 * tube_profile(np.mod(y, 1.0)), h)
    stitch += np.where(shin, groove(np.mod(y + 0.5, 1.0) - 0.5, 0.05), 0)
    # knee dome
    kx, ky = (u - 0.5) / 0.30, (v - 0.80) / 0.11
    kd = np.sqrt(kx * kx + ky * ky)
    knee = kd < 1.0
    h = np.where(knee, 0.45 + 0.5 * np.sqrt(np.clip(1 - kd * kd, 0, 1)), h)
    stitch += groove(kd - 1.0, 0.03)
    # instep
    ins = (v <= 0.10) & (u > 0.25) & (u < 0.75)
    h = np.where(ins, 0.5, h)
    stitch += groove(v - 0.10, 0.004) + groove(v - 0.66, 0.004)
    d_edge = np.minimum.reduce([u, 1 - u, (v - v_bot) * 2.0, (v_top - v) * 2.0])
    stitch += groove(d_edge - 0.030, 0.0035)
    binding = (d_edge < 0.024).astype(np.float32)
    h = np.where(binding > 0, 0.7, h)
    grain = noise(N, 6, 3, seed=13) * 0.05
    h = np.clip(h - 0.30 * np.clip(stitch, 0, 1) + grain, 0, 1)
    hb = np.asarray(Image.fromarray((h * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)), np.float32) / 255
    save_rgb(normal_from_height(hb, 0.30, 0.55, 0.005), "kpads_n.png")
    ao = 0.74 + 0.26 * smooth(0.05, 0.6, hb)
    base = 0.95 * ao - 0.10 * np.clip(stitch, 0, 1) + noise(N, 3, 2, seed=6) * 0.02
    corner = (u > 0.97) & (v > 0.97)
    acc = np.clip(binding + corner, 0, 1)
    save_rgba(np.dstack([base, base, base * 0.985]), acc, "kpads_base.png")


# ============================================================================================= keeper gloves
def keeper_gloves():
    """Same layout as the batting gloves (fingers u < 0.5, hand block 0.5..0.75, cuff 0.75..1) plus the web swatch
    at (0.47, 0.97). White padded backs, dimpled dark rubber palms and web, team-accent cuff and back panel."""
    u, v = grid()
    base = np.full_like(u, 0.95)
    h = np.full_like(u, 0.5)
    acc = np.zeros_like(u)
    stitch = np.zeros_like(u)
    rubber = np.zeros_like(u, dtype=bool)
    f = u < 0.5
    ang = u / 0.5
    back = np.cos(ang * 2 * np.pi) > -0.1
    rubber |= f & ~back
    stitch += np.where(f & back, groove(v - 0.5, 0.012), 0)
    p = (u >= 0.5) & (u < 0.75)
    ang2 = (u - 0.5) / 0.25
    backp = np.cos(ang2 * 2 * np.pi) > -0.25
    rubber |= p & ~backp
    acc = np.where(p & backp & (np.abs(v - 0.45) < 0.16) & (np.abs(np.mod(ang2 + 0.5, 1.0) - 0.5) < 0.18), 1.0, acc)
    stitch += np.where(p, groove(v - 0.2, 0.01) + groove(v - 0.75, 0.01), 0)
    c = u >= 0.75
    acc = np.where(c & ~((v > 0.40) & (v < 0.60)), 1.0, acc)
    stitch += np.where(c, groove(v - 0.08, 0.02) + groove(v - 0.92, 0.02), 0)
    web = (u > 0.44) & (u < 0.5) & (v > 0.94)
    rubber |= web
    # rubber dimples
    dim = (np.sin(u * N * np.pi / 6) * np.sin(v * N * np.pi / 6)) > 0.6
    h = np.where(rubber & dim, 0.35, h)
    base = np.where(rubber, 0.16, base)
    grain = noise(N, 4, 3, seed=23) * 0.03
    h = np.clip(h - 0.4 * np.clip(stitch, 0, 1) + grain, 0, 1)
    save_rgb(normal_from_height(h, 0.14, 0.14, 0.0018), "kgloves_n.png")
    base = base - 0.12 * np.clip(stitch, 0, 1) + grain
    save_rgba(np.dstack([base, base, base * 0.99]), acc, "kgloves_base.png")


if __name__ == "__main__":
    import sys
    only = sys.argv[1:]
    for fn in (pads, gloves, bat, helmet, cap, umpire_hat, keeper_pads, keeper_gloves):
        if not only or fn.__name__ in only:
            fn()
