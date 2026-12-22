"""Procedural ground textures (system Python: numpy + Pillow). All original, no third-party art.

grass_a.jpg / grass_n.png : tileable mown turf, 1024^2 covering GRASS_TILE metres. Blades lean along +v
                            (the mowing direction); the stripe shader flips their apparent shade per stripe.
pitch_a.jpg / pitch_n.png : the prepared pitch strip, 512 x 4096 covering PITCH_W x PITCH_L metres, centred on
                            the pitch (u across, v along, v = 0 at the -Z end). Creases are drawn in the shader.
Normal maps are tangent space, OpenGL convention (+Y = +v)."""
import math
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "apps", "preview", "public", "tex")
os.makedirs(OUT, exist_ok=True)
GRASS_TILE = 1.5
PITCH_W, PITCH_L = 3.66, 24.4
rng = np.random.default_rng(20261216)


def fbm(h, w, cells, octaves=5, seed=0, wrap=True):
    """Value-noise fBm on an h x w grid; `cells` = lattice cells across the width at the first octave."""
    r = np.random.default_rng(seed)
    out = np.zeros((h, w), np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        cw = max(2, int(cells * 2 ** o))
        ch = max(2, int(round(cw * h / w)))
        lat = r.random((ch + 1, cw + 1)).astype(np.float32)
        if wrap:
            lat[-1, :] = lat[0, :]
            lat[:, -1] = lat[:, 0]
        img = Image.fromarray(lat).resize((w, h), Image.BICUBIC)  # mode F keeps precision
        out += amp * (np.asarray(img, np.float32) - 0.5)
        tot += amp
        amp *= 0.5
    return out / tot


def normal_from_height(hm, px_w_m, px_h_m, depth_m):
    gx = (np.roll(hm, -1, 1) - np.roll(hm, 1, 1)) * depth_m / (2 * px_w_m)
    gy = (np.roll(hm, 1, 0) - np.roll(hm, -1, 0)) * depth_m / (2 * px_h_m)  # row 0 = top = +v
    n = np.dstack([-gx, -gy, np.ones_like(hm)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return (np.clip(n * 0.5 + 0.5, 0, 1) * 255 + 0.5).astype(np.uint8)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ============================================================================================== grass
def grass(N=1024, S=2, blades=190000):
    D = N * S
    base = np.zeros((D, D, 3), np.float32)
    n0 = fbm(D, D, 6, 4, seed=1)
    for c, v in enumerate((44, 58, 26)):
        base[..., c] = v * (1 + 0.35 * n0)
    img = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8))
    hgt = Image.new("L", (D, D), 0)
    dc, dh = ImageDraw.Draw(img), ImageDraw.Draw(hgt)
    for i in range(blades):
        t = i / blades
        x, y = rng.random() * D, rng.random() * D
        L = rng.uniform(9, 24) * S / 2
        ang = math.pi / 2 + rng.normal(0, 0.45)  # lean along +v (image up = -y)
        dx, dy = math.cos(ang) * L, -math.sin(ang) * L
        k = rng.random()
        if k < 0.07:
            col = (128, 140, 62)        # sun-bleached tips
        elif k < 0.17:
            col = (48, 98, 52)          # blue-green rye
        else:
            col = (36, 70, 25)
        lift = 0.35 + 0.75 * t ** 0.8
        jit = rng.normal(0, 0.06)
        col = tuple(int(min(255, max(0, c * (lift + jit) + (1.0 - lift) * 8))) for c in col)
        w = 2 if rng.random() < 0.7 else 3
        hv = int(40 + 215 * t)
        xs = [0]
        ys = [0]
        if x < L + 4: xs.append(D)
        if x > D - L - 4: xs.append(-D)
        if y < L + 4: ys.append(D)
        if y > D - L - 4: ys.append(-D)
        for ox in xs:
            for oy in ys:
                seg = [(x + ox, y + oy), (x + ox + dx, y + oy + dy)]
                dc.line(seg, fill=col, width=w)
                dh.line(seg, fill=hv, width=w)
    a = img.resize((N, N), Image.LANCZOS)
    h = np.asarray(hgt.resize((N, N), Image.LANCZOS), np.float32) / 255.0
    a.save(os.path.join(OUT, "grass_a.jpg"), quality=92)
    nm = normal_from_height(h, GRASS_TILE / N, GRASS_TILE / N, 0.0025)
    Image.fromarray(nm).save(os.path.join(OUT, "grass_n.png"), optimize=True)
    print("grass: mean colour", np.asarray(a, np.float32).reshape(-1, 3).mean(0).round(1))


# ============================================================================================== pitch
def voronoi_edges(xm, zm, cell, seed):
    """Distance to the nearest Voronoi edge (F2 - F1 approximation, metres) on a jittered grid of `cell` metres."""
    r = np.random.default_rng(seed)
    gx, gz = np.floor(xm / cell).astype(np.int64), np.floor(zm / cell).astype(np.int64)
    nx, nz = gx.max() - gx.min() + 4, gz.max() - gz.min() + 4
    ox, oz = gx.min() - 1, gz.min() - 1
    jit = r.random((nz, nx, 2)).astype(np.float32)
    f1 = np.full(xm.shape, 1e9, np.float32)
    f2 = np.full(xm.shape, 1e9, np.float32)
    for dz in (-1, 0, 1):
        for dx in (-1, 0, 1):
            cx, cz = gx + dx, gz + dz
            j = jit[cz - oz, cx - ox]
            px = (cx + 0.1 + 0.8 * j[..., 0]) * cell
            pz = (cz + 0.1 + 0.8 * j[..., 1]) * cell
            d = np.hypot(xm - px, zm - pz)
            f2 = np.where(d < f1, f1, np.minimum(f2, d))
            f1 = np.minimum(f1, d)
    return f2 - f1


def pitch(W=512, H=4096):
    u = (np.arange(W) + 0.5) / W
    v = 1.0 - (np.arange(H) + 0.5) / H              # row 0 = top = v 1 (+Z end)
    U, V = np.meshgrid(u, v)
    xm = (U - 0.5) * PITCH_W
    zm = (V - 0.5) * PITCH_L
    ax, az = np.abs(xm), np.abs(zm)

    n1 = fbm(H, W, 3, 5, seed=11, wrap=False)
    n2 = fbm(H, W, 24, 3, seed=12, wrap=False)
    fine = fbm(H, W, 90, 2, seed=13, wrap=False)
    light = np.array([212, 192, 154], np.float32)
    mid = np.array([186, 163, 124], np.float32)
    dark = np.array([150, 128, 96], np.float32)
    t = np.clip(0.55 + 0.8 * n1 + 0.35 * n2, 0, 1)[..., None]
    col = np.where(t < 0.5, dark + (mid - dark) * (t / 0.5), mid + (light - mid) * ((t - 0.5) / 0.5))
    # polished central track where the ball pitches: a touch lighter and smoother
    track = (1 - smooth(0.45, 0.95, ax)) * (1 - smooth(9.0, 11.5, az))
    col *= (1 + 0.06 * track)[..., None]

    # dry cracks: a sparse, broken Voronoi network, only where the surface has dried out (mid-pitch track)
    e1 = voronoi_edges(xm, zm, 0.16, 21)
    e2 = voronoi_edges(xm, zm, 0.45, 22)
    cw = 0.0012 + 0.0008 * (0.5 + n2)
    keep1 = smooth(0.05, 0.25, fbm(H, W, 40, 2, seed=31, wrap=False))       # breaks lines into segments
    keep2 = smooth(-0.05, 0.15, fbm(H, W, 18, 2, seed=32, wrap=False))
    crack = (1 - smooth(0.0, 1.0, e1 / cw)) * keep1 * 0.6 + (1 - smooth(0.0, 1.0, e2 / (cw * 1.5))) * keep2
    crack = np.clip(crack, 0, 1) * (0.25 + 0.75 * track) * smooth(-0.25, 0.2, n1)
    col *= (1 - 0.38 * crack)[..., None]

    # grass remnants, stronger towards the edges and the ends of the strip
    edge = smooth(0.9, 1.75, ax) + 0.6 * smooth(10.5, 12.2, az)
    gmask = np.clip(edge * (0.55 + 1.6 * n2) + 0.25 * smooth(0.1, 0.35, fine), 0, 1)
    gcol = np.array([112, 128, 72], np.float32)
    col = col * (1 - 0.55 * gmask[..., None]) + gcol * (0.55 * gmask[..., None])

    # bowlers' footmarks and follow-through scuffs at both ends; batters' guard marks
    hole = np.zeros_like(xm)
    rough = np.zeros_like(xm)
    def mark(cx, cz, a, b, th, depth):
        """One spike/heel mark: an irregular ellipse with a crisp edge (computed in a local window only)."""
        r = max(a, b) * 1.6
        i0 = max(0, int(((cz + r) / PITCH_L + 0.5) * -H + H))
        i1 = min(H, int(((cz - r) / PITCH_L + 0.5) * -H + H) + 2)
        j0 = max(0, int(((cx - r) / PITCH_W + 0.5) * W))
        j1 = min(W, int(((cx + r) / PITCH_W + 0.5) * W) + 2)
        if i0 >= i1 or j0 >= j1:
            return
        X, Z = xm[i0:i1, j0:j1] - cx, zm[i0:i1, j0:j1] - cz
        c, s_ = math.cos(th), math.sin(th)
        x1, z1 = X * c + Z * s_, -X * s_ + Z * c
        d2 = (x1 / a) ** 2 + (z1 / b) ** 2 + 0.35 * fine[i0:i1, j0:j1]
        m = np.clip(1.0 - d2, 0, 1) ** 0.45 * depth
        hole[i0:i1, j0:j1] = np.maximum(hole[i0:i1, j0:j1], m)

    for sgn in (-1, 1):
        zc = sgn * 8.84                                   # popping crease at this end
        # bowlers' front-foot landing (heel just behind the line) and back-foot landing, over and round the wicket
        for side in (-1, 1):
            for k in range(26 if side < 0 else 14):
                mark(side * 0.33 + rng.normal(0, 0.13), zc + sgn * abs(rng.normal(0.12, 0.16)),
                     rng.uniform(0.035, 0.075), rng.uniform(0.018, 0.04), rng.normal(math.pi / 2, 0.35),
                     rng.uniform(0.45, 1.0))
            for k in range(12 if side < 0 else 7):
                mark(side * 0.45 + rng.normal(0, 0.14), zc + sgn * rng.uniform(0.9, 1.5),
                     rng.uniform(0.03, 0.06), rng.uniform(0.018, 0.035), rng.normal(math.pi / 2, 0.5),
                     rng.uniform(0.3, 0.8))
        # batters' feet at the crease, on the leg side
        for k in range(10):
            mark(0.35 + rng.normal(0, 0.12), zc - sgn * rng.uniform(-0.15, 0.45), rng.uniform(0.03, 0.05),
                 rng.uniform(0.015, 0.03), rng.normal(0.0, 0.6), rng.uniform(0.25, 0.6))
        # follow-through rough outside the line of the stumps
        for xc in (-0.95, 0.95):
            d = ((xm - xc) / 0.45) ** 2 + ((zm - (zc - sgn * 3.2)) / 2.6) ** 2
            rough += np.exp(-d * 1.4)
        # guard mark scratched on the batting crease in front of middle/leg
        gm = (np.abs(zm - (zc - sgn * 0.02)) < 0.008) & (np.abs(xm - 0.03) < 0.12)
        hole += gm * 0.45
    rough = np.clip(rough * (0.6 + 1.2 * np.abs(n2) * 2), 0, 1)
    hole = np.clip(hole, 0, 1)
    # scuffs read as scratched, dusty soil (not stains): break the rough up with fine noise
    scuff = np.clip(rough * smooth(0.0, 0.25, fine + 0.1 * n2), 0, 1)
    core = smooth(0.15, 0.45, hole)                 # dug-out heel/toe marks with crisp edges
    rim = np.clip(smooth(0.02, 0.15, hole) - core, 0, 1) * 0.8
    col *= (1 - 0.08 * scuff - 0.16 * core + 0.06 * rim)[..., None]
    col = col * (1 + 0.08 * fine[..., None]) + np.array([6, 4, -2], np.float32) * (scuff + rim)[..., None]
    hole = core
    rough = scuff

    # specks of grit
    sp = rng.random(xm.shape)
    col = np.where((sp > 0.9993)[..., None], col * 0.55, col)
    col = np.where(((sp < 0.0006))[..., None], np.minimum(col * 1.25, 255), col)

    a = Image.fromarray(np.clip(col, 0, 255).astype(np.uint8))
    a.save(os.path.join(OUT, "pitch_a.jpg"), quality=92)
    hgt = 0.5 + 0.12 * fine - 0.9 * crack * 0.6 - 0.8 * hole + 0.05 * n2 - 0.15 * rough * np.abs(fine) * 4
    nm = normal_from_height(hgt.astype(np.float32), PITCH_W / W, PITCH_L / H, 0.004)
    Image.fromarray(nm).save(os.path.join(OUT, "pitch_n.png"), optimize=True)
    print("pitch: mean colour", np.asarray(a, np.float32).reshape(-1, 3).mean(0).round(1))


if __name__ == "__main__":
    import sys
    which = sys.argv[1:] or ["grass", "pitch"]
    if "grass" in which:
        grass()
    if "pitch" in which:
        pitch()
