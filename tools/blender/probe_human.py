"""Probe: build an MPFB human with kit clothes, report objects/modifiers/polycounts.
blender -b --factory-startup? (no: needs the MPFB extension) --python probe_human.py"""
import bpy, os, time, json
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.locationservice import LocationService
from bl_ext.user_default.mpfb.services.targetservice import TargetService

t0 = time.time()
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)

D = LocationService.get_user_data()
macro = TargetService.get_default_macro_info_dict()
macro.update({"gender": 1.0, "age": 0.5, "muscle": 0.62, "weight": 0.48, "height": 0.62, "proportions": 0.75})
macro["race"] = {"caucasian": 0.6, "african": 0.25, "asian": 0.15}
human = HumanService.create_human(macro_detail_dict=macro)
print("human", human.name, len(human.data.vertices), "verts", time.time() - t0)
rig = HumanService.add_builtin_rig(human, "game_engine")
print("rig", rig.name, len(rig.data.bones), "bones")
HumanService.set_character_skin(os.path.join(D, "skins/mindfront_aksel_skin/mindfront_aksel_skin.mhmat"), human, skin_type="GAMEENGINE")

def add(rel, asset_type="Clothes"):
    p = os.path.join(D, rel)
    o = HumanService.add_mhclo_asset(p, human, asset_type=asset_type, subdiv_levels=0)
    print("added", rel, "->", o.name if o else None)
    return o

add("eyes/low-poly/low-poly.mhclo", "Eyes")
add("eyebrows/eyebrow001/eyebrow001.mhclo", "Eyebrows")
add("eyelashes/eyelashes01/eyelashes01.mhclo", "Eyelashes")
add("hair/short02/short02.mhclo", "Hair")
add("clothes/namuhekam_male_polo_shirt/namuhekam_male_polo_shirt.mhclo")
add("clothes/elvs_male_trouser/elvs_male_trouser.mhclo")
add("clothes/punkduck_running_shoes_01/punkduck_running_shoes_01.mhclo")

for o in bpy.data.objects:
    mods = [(m.type, getattr(m, "vertex_group", "")) for m in o.modifiers]
    nverts = len(o.data.vertices) if o.type == 'MESH' else 0
    mats = [m.name for m in o.data.materials] if o.type == 'MESH' else []
    print(f"OBJ {o.name:40s} {o.type:8s} parent={o.parent.name if o.parent else None} verts={nverts} mods={mods} mats={mats}")

bpy.ops.wm.save_as_mainfile(filepath="D:/Stuff/github/umpires-call/art/probe_human.blend")
print("TOTAL", time.time() - t0)
