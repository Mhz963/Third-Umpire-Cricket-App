"""Resize the Poly Haven HDRIs (CC0) for the app: art/src/env/*_2k.hdr -> apps/preview/public/env/*_1k.hdr.

The skies light the scene through PMREM (256 px cube faces from a 1k map, the same as three.js uses for any
environment map up to 1k wide) and the day skies are also the background. Night uses a procedural sky as its
background and the studio map is only lighting, so 1k loses nothing there; for the day skies see docs/ASSETS.md.

    bash tools/blender/run.sh pack_env.py [width]        (default 1024)
"""
import bpy, os, sys, glob

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
W = int(argv[0]) if argv else 1024
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SRC = os.path.join(REPO, "art", "src", "env")
OUT = os.path.join(REPO, "apps", "preview", "public", "env")
os.makedirs(OUT, exist_ok=True)

scene = bpy.context.scene
scene.render.image_settings.file_format = "HDR"
scene.view_settings.view_transform = "Standard"
scene.display_settings.display_device = "sRGB"
for src in sorted(glob.glob(os.path.join(SRC, "*_2k.hdr"))):
    img = bpy.data.images.load(src)
    w, h = img.size
    img.scale(W, W // 2)
    dst = os.path.join(OUT, os.path.basename(src).replace("_2k.hdr", f"_{W // 1024}k.hdr" if W % 1024 == 0 else f"_{W}.hdr"))
    # save_render writes linear float data for HDR (no view transform for float formats)
    img.save_render(dst, scene=scene)
    print(f"{os.path.basename(src)} {w}x{h} {os.path.getsize(src) // 1024} KB -> {os.path.basename(dst)} "
          f"{W}x{W // 2} {os.path.getsize(dst) // 1024} KB")
    bpy.data.images.remove(img)
