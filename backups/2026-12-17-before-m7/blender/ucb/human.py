"""MPFB human assembly: body, skeleton, skin, face parts, hair and clothes."""
import bpy, os
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService
from bl_ext.user_default.mpfb.services.exportservice import ExportService
from .common import mh, set_active

CLOTHES = {
    "polo": "clothes/namuhekam_male_polo_shirt/namuhekam_male_polo_shirt.mhclo",
    "trousers": "clothes/elvs_male_trouser/elvs_male_trouser.mhclo",
    "trousers_mf": "clothes/mindfront_male_trousers_2/mindfront_male_trousers_2.mhclo",
    "spikes": "clothes/punkduck_running_shoes_01/punkduck_running_shoes_01.mhclo",
}


def build_human(spec):
    """spec: dict with macro, race, skin, eyes, eyebrows, eyelashes, hair, clothes(list of keys).
    Returns dict(rig=, body=, parts={kind: obj}, clothes={key: obj})."""
    macro = TargetService.get_default_macro_info_dict()
    macro.update(spec.get("macro", {}))
    macro["race"] = spec.get("race", macro["race"])
    body = HumanService.create_human(macro_detail_dict=macro)
    body.name = "Body"
    rig = HumanService.add_builtin_rig(body, "game_engine")
    rig.name = rig.data.name = "Skeleton"

    out = {"rig": rig, "body": body, "parts": {}, "clothes": {}}
    out["skin_mhmat"] = mh(spec["skin"])
    HumanService.set_character_skin(out["skin_mhmat"], body, skin_type="GAMEENGINE")

    def add(rel, asset_type):
        o = HumanService.add_mhclo_asset(mh(rel), body, asset_type=asset_type, subdiv_levels=0)
        o["mhclo"] = mh(rel)
        return o

    for kind, asset_type in (("eyes", "Eyes"), ("eyebrows", "Eyebrows"), ("eyelashes", "Eyelashes"), ("hair", "Hair")):
        rel = spec.get(kind)
        if rel:
            out["parts"][kind] = add(rel, asset_type)
    for key in spec.get("clothes", []):
        out["clothes"][key] = add(CLOTHES[key], "Clothes")
    return out


def bake_body(body):
    """Bake macro shape keys, remove helper geometry and MPFB delete-group masks into real geometry."""
    TargetService.bake_targets(body)
    set_active(body)
    for m in list(body.modifiers):
        if m.type == "MASK":
            if m.vertex_group == "body" and not m.invert_vertex_group:
                bpy.ops.object.modifier_apply(modifier=m.name)
            elif m.vertex_group.startswith("Delete."):
                bpy.ops.object.modifier_apply(modifier=m.name)
            else:
                body.modifiers.remove(m)
    # drop helper/joint vertex groups that are no longer needed (keep bone groups)
    rig = body.parent
    bones = set(rig.data.bones.keys()) if rig else set()
    for g in list(body.vertex_groups):
        if g.name not in bones:
            body.vertex_groups.remove(g)
    return body
