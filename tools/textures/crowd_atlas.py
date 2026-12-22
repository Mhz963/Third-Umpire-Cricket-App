"""Pack the crowd sprite renders (tools/blender/build_crowd.py) into the runtime atlas.

crowd_a.png  RGBA, 12 x 6 cells of 64 x 128 px: person p, frame f (sit, clap, cheer) at column p % 12,
             row (p // 12) * 3 + f (row 0 at the top). Colours are edge-padded so mipmaps do not fringe.
crowd_m.png  L, same layout: shirt mask (1 = recolour with the spectator's shirt colour at runtime). Derived from
             the light-shirt and dark-shirt renders of each frame."""
import json, os, sys, glob
import numpy as np
from PIL import Image

SRC = sys.argv[1] if len(sys.argv) > 1 else r"D:\Tools\tmp\crowd"
OUT = os.path.join(os.path.dirname(__file__), "..", "..", "apps", "preview", "public", "assets", "stadium")
CW, CH, COLS, FRAMES = 64, 128, 12, ("sit", "clap", "cheer")


def lin(a):
    return (a / 255.0) ** 2.2


def dilate(rgb, alpha, iters=12):
    """Fill transparent texels with the average colour of their opaque neighbours (repeatedly)."""
    rgb = rgb.copy()
    known = alpha > 0.02
    for _ in range(iters):
        acc = np.zeros_like(rgb)
        cnt = np.zeros(alpha.shape, np.float32)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dx == 0 and dy == 0:
                    continue
                k = np.roll(np.roll(known, dy, 0), dx, 1)
                acc += np.roll(np.roll(rgb, dy, 0), dx, 1) * k[..., None]
                cnt += k
        grow = (~known) & (cnt > 0)
        rgb[grow] = acc[grow] / cnt[grow][..., None]
        known = known | grow
    return rgb


def main():
    people = sorted({int(os.path.basename(p)[1:3]) for p in glob.glob(os.path.join(SRC, "p??_sit.png"))})
    rows = ((len(people) + COLS - 1) // COLS) * len(FRAMES)
    atlas = np.zeros((rows * CH, COLS * CW, 4), np.float32)
    mask = np.zeros((rows * CH, COLS * CW), np.float32)
    tintable = []
    for p in people:
        for f, fr in enumerate(FRAMES):
            a = np.asarray(Image.open(os.path.join(SRC, f"p{p:02d}_{fr}.png")).convert("RGBA"), np.float32)
            dark_path = os.path.join(SRC, f"p{p:02d}_{fr}_dark.png")
            if os.path.exists(dark_path):
                b = np.asarray(Image.open(dark_path).convert("RGBA"), np.float32)
                la = lin(a[..., :3]) @ np.array([0.2126, 0.7152, 0.0722])
                lb = lin(b[..., :3]) @ np.array([0.2126, 0.7152, 0.0722])
                m = np.clip((la - lb) / np.maximum(la, 1e-4) / (1 - 0.03 / 0.78), 0, 1)
                m = np.clip((m - 0.15) / 0.45, 0, 1) * (a[..., 3] / 255.0)
                if f == 0:
                    tintable.append(p)
            else:
                m = np.zeros(a.shape[:2], np.float32)
            # premultiplied downsample, then un-premultiply
            al = a[..., 3:4] / 255.0
            pm = np.concatenate([a[..., :3] * al, al * 255.0], axis=2)
            small = np.asarray(Image.fromarray(pm.astype(np.uint8), "RGBA").resize((CW, CH), Image.LANCZOS), np.float32)
            sa = small[..., 3] / 255.0
            rgb = np.where(sa[..., None] > 1e-3, small[..., :3] / np.maximum(sa[..., None], 1e-3), 0)
            rgb = dilate(np.clip(rgb, 0, 255), sa)
            sm = np.asarray(Image.fromarray((m * 255).astype(np.uint8), "L").resize((CW, CH), Image.LANCZOS), np.float32) / 255
            col = p % COLS
            row = (p // COLS) * len(FRAMES) + f
            y0, x0 = row * CH, col * CW
            atlas[y0:y0 + CH, x0:x0 + CW, :3] = rgb
            atlas[y0:y0 + CH, x0:x0 + CW, 3] = sa * 255
            mask[y0:y0 + CH, x0:x0 + CW] = sm
    os.makedirs(OUT, exist_ok=True)
    Image.fromarray(np.clip(atlas, 0, 255).astype(np.uint8), "RGBA").save(os.path.join(OUT, "crowd_a.png"), optimize=True)
    Image.fromarray(np.clip(mask * 255, 0, 255).astype(np.uint8), "L").save(os.path.join(OUT, "crowd_m.png"), optimize=True)
    meta = {"people": len(people), "cols": COLS, "rows": rows, "frames": list(FRAMES), "cell": [CW, CH],
            "frame_m": [1.0, 2.0], "tintable": tintable}
    with open(os.path.join(OUT, "crowd.json"), "w") as fh:
        json.dump(meta, fh)
    print(f"crowd atlas {COLS * CW}x{rows * CH}: {len(people)} people, {len(tintable)} with team shirts")


if __name__ == "__main__":
    main()
