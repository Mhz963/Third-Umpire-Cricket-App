"""Build the static game props (stumps + LED bails).
blender -b --python tools/blender/build_props.py"""
import sys, os, importlib
sys.path.insert(0, os.path.dirname(__file__))
import bpy
import ucb.common as C
import ucb.materials as MAT
import ucb.export as EX
import ucb.stumps as ST
for m in (C, MAT, EX, ST):
    importlib.reload(m)

C.reset_scene()
T = lambda n: os.path.join(C.TEX_OUT, n)
mats = {
    "stump": MAT.pbr("stump", base=T("stumps_base.png"), roughness=0.32),
    "stump_led": MAT.pbr("stump_led", color=(0.93, 0.93, 0.92, 1), roughness=0.22),
    "bail": MAT.pbr("bail_led", color=(0.95, 0.95, 0.94, 1), roughness=0.25),
    "cam": MAT.pbr("stump_cam", color=(0.01, 0.01, 0.012, 1), roughness=0.08),
}
objs = ST.build(mats)
print("TRIS wicket", sum(C.tri_count(o) for o in objs))
EX.export_objects(objs, os.path.join(C.PUBLIC, "props", "stumps.glb"))
