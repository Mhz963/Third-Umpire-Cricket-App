"""Build one player GLB.
blender -b --python tools/blender/build_player.py -- <role> [--no-gear] [--save-blend]"""
import sys, os, time, importlib
sys.path.insert(0, os.path.dirname(__file__))
import bpy
import ucb.common as C
import ucb.human as H
import ucb.cover as CV
import ucb.materials as MAT
import ucb.export as EX
import ucb.kit as KIT
for m in (C, H, CV, MAT, EX, KIT):
    importlib.reload(m)

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ROLE = argv[0] if argv else "batter"
NO_GEAR = "--no-gear" in argv
SAVE_BLEND = "--save-blend" in argv

ROLES = {
    "batter": {
        "macro": {"gender": 1.0, "age": 0.5, "muscle": 0.62, "weight": 0.48, "height": 0.54, "proportions": 0.75},
        "race": {"caucasian": 0.6, "african": 0.25, "asian": 0.15},
        "skin": "skins/toigo_light_skin_male_bronze/toigo_light_skin_male_bronze.mhmat",
        "eyes": "eyes/low-poly/low-poly.mhclo",
        "eyebrows": "eyebrows/eyebrow001/eyebrow001.mhclo",
        "eyelashes": "eyelashes/eyelashes01/eyelashes01.mhclo",
        "hair": "hair/short02/short02.mhclo",
        "clothes": ["polo", "trousers_mf", "spikes"],
        "gear": ["helmet", "pads", "gloves", "bat"],
        "pose": "stance",
        # triangle budget (with the 936-triangle bat <= 20k): the hands go under the gloves, the shins under the pads
        "lod": {"other": 0.75, "head": 0.82},
        "trousers_ratio": 0.26,
        "spikes_ratio": 0.42,
    },
    # fast bowler for the opposing side: taller and leaner, no batting gear (clips are added by anim_bowler.py)
    "bowler": {
        "macro": {"gender": 1.0, "age": 0.45, "muscle": 0.6, "weight": 0.42, "height": 0.66, "proportions": 0.75},
        "race": {"african": 0.75, "caucasian": 0.15, "asian": 0.10},
        "skin": "skins/young_african_male/young_african_male.mhmat",
        "eyes": "eyes/low-poly/low-poly.mhclo",
        "eyebrows": "eyebrows/eyebrow001/eyebrow001.mhclo",
        "eyelashes": "eyelashes/eyelashes01/eyelashes01.mhclo",
        "hair": "hair/short03/short03.mhclo",
        "clothes": ["polo", "trousers_mf", "spikes"],
        "gear": [],
        "lod": {"hand": 0.36, "other": 0.75, "head": 0.82},
    },
    # spinner for the opposing side: shorter and slighter than the quick, bare-headed (clips: anim_spinner.py)
    "spinner": {
        "macro": {"gender": 1.0, "age": 0.55, "muscle": 0.5, "weight": 0.47, "height": 0.52, "proportions": 0.75},
        "race": {"caucasian": 0.75, "asian": 0.15, "african": 0.10},
        "skin": "skins/young_caucasian_male2/young_caucasian_male2.mhmat",
        "eyes": "eyes/low-poly/low-poly.mhclo",
        "eyebrows": "eyebrows/eyebrow004/eyebrow004.mhclo",
        "eyelashes": "eyelashes/eyelashes01/eyelashes01.mhclo",
        "hair": "hair/short02/short02.mhclo",
        "clothes": ["polo", "trousers_mf", "spikes"],
        "gear": [],
        # short02 is the fuller cut (3.3k triangles): a coarser head keeps him inside 20k
        "lod": {"hand": 0.36, "other": 0.75, "head": 0.80},
    },
    # ring / outfielder: cap, bare hands. One body is shared by the nine fielders (skin tone swapped at runtime)
    "fielder": {
        "macro": {"gender": 1.0, "age": 0.42, "muscle": 0.6, "weight": 0.46, "height": 0.56, "proportions": 0.75},
        "race": {"asian": 0.55, "caucasian": 0.3, "african": 0.15},
        "skin": "skins/young_asian_male/young_asian_male.mhmat",
        "eyes": "eyes/low-poly/low-poly.mhclo",
        "eyebrows": "eyebrows/eyebrow002/eyebrow002.mhclo",
        "eyelashes": "eyelashes/eyelashes01/eyelashes01.mhclo",
        "hair": "hair/short04/short04.mhclo",
        "clothes": ["polo", "trousers_mf", "spikes"],
        "gear": ["cap"],
        "lod": {"hand": 0.36, "other": 0.75, "head": 0.82},
    },
    # wicket-keeper standing back: shorter and stockier, cap, keeper pads and webbed gloves
    "keeper": {
        "macro": {"gender": 1.0, "age": 0.46, "muscle": 0.62, "weight": 0.52, "height": 0.42, "proportions": 0.75},
        "race": {"caucasian": 0.7, "asian": 0.2, "african": 0.1},
        "skin": "skins/young_caucasian_male/young_caucasian_male.mhmat",
        "eyes": "eyes/low-poly/low-poly.mhclo",
        "eyebrows": "eyebrows/eyebrow003/eyebrow003.mhclo",
        "eyelashes": "eyelashes/eyelashes01/eyelashes01.mhclo",
        "hair": "hair/short03/short03.mhclo",
        "clothes": ["polo", "trousers_mf", "spikes"],
        "gear": ["cap", "kpads", "kgloves"],
        "lod": {"other": 0.75, "head": 0.82},   # the hands go under the gloves
    },
    # umpire: older and heavier, sun hat; shirt and trousers are a plain umpire "kit" (no name, no number)
    "umpire": {
        "macro": {"gender": 1.0, "age": 0.7, "muscle": 0.42, "weight": 0.64, "height": 0.52, "proportions": 0.7},
        "race": {"asian": 0.6, "caucasian": 0.3, "african": 0.1},
        "skin": "skins/middleage_asian_male/middleage_asian_male.mhmat",
        "eyes": "eyes/low-poly/low-poly.mhclo",
        "eyebrows": "eyebrows/eyebrow006/eyebrow006.mhclo",
        "eyelashes": "eyelashes/eyelashes01/eyelashes01.mhclo",
        "hair": "hair/short01/short01.mhclo",
        "clothes": ["polo", "trousers_mf", "spikes"],
        "gear": ["hat"],
        "lod": {"hand": 0.36, "other": 0.75, "head": 0.82},
        # Tests: a second outfit over the first, a dark suit with white shirt and tie (CC0 MakeHuman, shoes included);
        # the game shows one outfit or the other
        "outfit2": "clothes/male_elegantsuit01/male_elegantsuit01.mhclo",
        "outfit2_ratio": 0.4,
    },
}

t0 = time.time()
C.clear_objects()
spec = ROLES[ROLE]
h = H.build_human(spec)
rig, body = h["rig"], h["body"]
suit = None
if spec.get("outfit2"):
    # the second outfit's delete mask is dropped, so the body under it stays whole for the first outfit
    from bl_ext.user_default.mpfb.services.humanservice import HumanService
    before = {m.name for m in body.modifiers}
    suit = HumanService.add_mhclo_asset(C.mh(spec["outfit2"]), body, asset_type="Clothes", subdiv_levels=0)
    suit["mhclo"] = C.mh(spec["outfit2"])
    suit.name = "Suit"
    for m in list(body.modifiers):
        if m.name not in before and m.type == "MASK":
            print("SUIT drops mask", m.name, m.vertex_group)
            body.modifiers.remove(m)
H.bake_body(body)

# --- materials -------------------------------------------------------------
skin = C.parse_mhmat(h["skin_mhmat"])
MAT.assign(body, MAT.pbr("skin", base=skin.get("diffuseTexture"), normal=skin.get("normalmapTexture"), roughness=0.55))
for kind, o in h["parts"].items():
    mm = C.parse_mhmat(C.mhclo_material_path(o["mhclo"]))
    suffix = {"eyes": "", "eyebrows": ".blend", "eyelashes": ".blend", "hair": ".mask"}[kind]
    base_tex = mm.get("diffuseTexture")
    if kind == "eyes" and os.path.exists(os.path.join(C.ART, "tex", "eyes_base.png")):
        base_tex = os.path.join(C.ART, "tex", "eyes_base.png")  # tools/textures/prep_eyes.py: less bloodshot
    MAT.assign(o, MAT.pbr(kind + suffix, base=base_tex, normal=mm.get("normalmapTexture"),
                          roughness=0.45 if kind == "eyes" else 0.7, alpha_from_base=bool(suffix),
                          double_sided=bool(suffix)))
T = lambda n: os.path.join(C.ART, "tex", n)
for key, o in h["clothes"].items():
    if key == "polo":
        KIT.decimate(o, 0.72)
        CV.straighten_hem(o)
        KIT.kit_uv_shirt(o, rig)
        mat = MAT.pbr("kit_shirt", base=T("kit_shirt_detail.png"), normal=T("kit_shirt_n.png"), orm=T("kit_shirt_orm.png"),
                      double_sided=True)
    elif key.startswith("trousers"):
        KIT.decimate(o, spec.get("trousers_ratio", 0.3 if "pads" in spec.get("gear", []) else 0.24))
        KIT.kit_uv_trousers(o, rig)
        mat = MAT.pbr("kit_trousers", base=T("kit_trousers_detail.png"), normal=T("kit_trousers_n.png"),
                      orm=T("kit_trousers_orm.png"), double_sided=True)
    elif key == "spikes":
        KIT.decimate(o, spec.get("spikes_ratio", 0.55))
        mat = MAT.pbr("spikes", base=T("spikes_base.png"), roughness=0.55)
    MAT.assign(o, mat)
if suit:
    KIT.decimate(suit, spec.get("outfit2_ratio", 0.4))
    sm = C.parse_mhmat(C.mhclo_material_path(suit["mhclo"]))
    MAT.assign(suit, MAT.pbr("umpire_suit", base=sm.get("diffuseTexture"), roughness=0.74, double_sided=True))

# --- hide body under clothes -----------------------------------------------
CV.delete_covered(body, [o for k, o in h["clothes"].items()], max_dist=0.08, margin_rings=2)
# trouser waist hidden under the (untucked) shirt pokes through at the hem: remove it
shirt = h["clothes"].get("polo")
trousers = next((o for k, o in h["clothes"].items() if k.startswith("trousers")), None)
if shirt and trousers:
    CV.tuck_under(trousers, shirt, gap=0.009)
    CV.delete_covered(trousers, [shirt], max_dist=0.06, margin_rings=3)

if spec.get("lod"):
    import ucb.lod as LOD
    importlib.reload(LOD)
    LOD.decimate_body(body, spec["lod"])

gear = []
if not NO_GEAR and spec.get("gear"):
    import ucb.gear as G
    importlib.reload(G)
    face = G.face_landmarks(body, h["parts"]["eyes"])
    print("FACE", {k: (tuple(round(x, 3) for x in v) if hasattr(v, "x") else round(v, 3)) for k, v in face.items()})
    if "helmet" in spec["gear"]:
        hm = {
            "shell": MAT.pbr("helmet_shell", base=T("helmet_base.png"), normal=T("helmet_n.png"), roughness=0.3),
            "liner": MAT.pbr("helmet_liner", color=(0.035, 0.035, 0.04, 1), roughness=0.92),
            "trim": MAT.pbr("helmet_trim", color=(0.025, 0.025, 0.025, 1), roughness=0.55),
            "steel": MAT.pbr("grille_steel", color=(0.78, 0.79, 0.8, 1), metallic=1.0, roughness=0.28),
        }
        hobj, inside = G.helmet(rig, [body, h["parts"]["hair"]], face, hm)
        CV.delete_inside(body, inside, margin_rings=1)
        CV.delete_inside(h["parts"]["hair"], inside, margin_rings=0)
        gear.append(hobj)
    if "cap" in spec["gear"] or "hat" in spec["gear"]:
        import ucb.headwear as HW
        importlib.reload(HW)
        hair = h["parts"]["hair"]
        if "cap" in spec["gear"]:
            hobj, inside = HW.cap(rig, body, hair, face, MAT.pbr("cap", base=T("cap_base.png"), normal=T("cap_n.png"),
                                                                roughness=0.82, double_sided=True))
        else:
            hobj, inside = HW.umpire_hat(rig, body, hair, face, MAT.pbr("hat", base=T("hat_base.png"),
                                                                       normal=T("hat_n.png"), roughness=0.88,
                                                                       double_sided=True))
        CV.delete_inside(body, inside, margin_rings=1)
        CV.delete_inside(hair, inside, margin_rings=0)
        gear.append(hobj)
    if "kpads" in spec["gear"]:
        legs = [o for k, o in h["clothes"].items() if k.startswith("trousers")]
        kp = G.batting_pads(rig, legs, MAT.pbr("kpads", base=T("kpads_base.png"), normal=T("kpads_n.png"), roughness=0.5,
                                               double_sided=True),
                            name="KeeperPads", top_h=0.09, front=0.72, wing=0.7,
                            straps=[("ankle", 0.12), ("knee", -0.10), ("knee", 0.07)])
        for lg in legs:
            CV.delete_covered(lg, [kp], max_dist=0.08, margin_rings=2)
        gear.append(kp)
    if "kgloves" in spec["gear"]:
        import ucb.gloves as GL
        importlib.reload(GL)
        kg = GL.gloves(rig, body, MAT.pbr("kgloves", base=T("kgloves_base.png"), normal=T("kgloves_n.png"), roughness=0.6),
                       name="KeeperGloves", pad=0.0085, block=0.011, cuff_pad=0.004, web=True)
        CV.delete_covered(body, [kg], max_dist=0.04, margin_rings=1)
        gear.append(kg)
    if "pads" in spec["gear"]:
        legs = [o for k, o in h["clothes"].items() if k.startswith("trousers")]
        pads = G.batting_pads(rig, legs, MAT.pbr("pads", base=T("pads_base.png"), normal=T("pads_n.png"), roughness=0.5,
                                                  double_sided=True))
        for lg in legs:
            CV.delete_covered(lg, [pads], max_dist=0.09, margin_rings=2)
        gear.append(pads)
    if "gloves" in spec["gear"]:
        import ucb.gloves as GL
        importlib.reload(GL)
        gl = GL.gloves(rig, body, MAT.pbr("gloves", base=T("gloves_base.png"), normal=T("gloves_n.png"), roughness=0.55))
        CV.delete_covered(body, [gl], max_dist=0.035, margin_rings=1)
        gear.append(gl)

meshes = [body] + list(h["parts"].values()) + list(h["clothes"].values()) + gear + ([suit] if suit else [])
GROUND_Z = 0.0
if "spikes" in h["clothes"]:
    sp = h["clothes"]["spikes"]
    GROUND_Z = min((sp.matrix_world @ v.co).z for v in sp.data.vertices)
print(f"GROUND_Z {GROUND_Z * 1000:.1f} mm (lowest sole point in the bind pose)")
tot = 0
for o in meshes:
    n = C.tri_count(o)
    tot += n
    print(f"TRIS {o.name:40s} {n}")
print("TRIS TOTAL", tot)

extras = []
animated = False
if not NO_GEAR and spec.get("pose") == "stance":
    import ucb.pose as PO
    import ucb.bat as BAT
    importlib.reload(PO)
    importlib.reload(BAT)
    M_bat = PO.batting_stance(rig, ground=GROUND_Z, handle_back=BAT.handle_back())
    extras.append(PO.attach_socket(rig, "bat_socket", "hand_l", M_bat))
    PO.bake_pose(rig, "stance", frames=(1, 30))
    animated = True
    # the bat is its own prop (attached at runtime to bat_socket)
    bat = BAT.build(MAT.pbr("bat", base=T("bat_base.png"), roughness=0.45))
    print(f"TRIS Bat (prop) {C.tri_count(bat)}")
    EX.export_prop(bat, os.path.join(C.PUBLIC, "props", "bat.glb"))
    bpy.data.objects.remove(bat, do_unlink=True)

import ucb.ao as AO
importlib.reload(AO)
NO_AO = ("hair", "eyebrow", "eyelash")  # alpha cards: AO would only make them muddy
# (the second outfit is left out of the first bake, so the body under it isn't darkened and deleted as enclosed)
if suit:
    suit.hide_render = True
AO.bake_vertex_ao(rig, [o for o in meshes if o is not suit
                        if not any(k in m.name.lower() for m in o.data.materials if m for k in NO_AO)])
AO.delete_enclosed(body)
if suit:
    suit.hide_render = False
    AO.bake_vertex_ao(rig, [suit])
tot = sum(C.tri_count(o) for o in meshes)
print("TRIS TOTAL after cull", tot)
# shoe soles sit below the MakeHuman foot: lift the whole rig so they rest on the turf (y = 0 in the GLB)
rig.location.z = -GROUND_Z

out = os.path.join(C.PUBLIC, "players", f"{ROLE}{'_base' if NO_GEAR else ''}.glb")
EX.export_glb(rig, meshes + extras, out, animations=animated)
if SAVE_BLEND:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(C.ART, f"{ROLE}.blend"))
print("DONE in %.1fs" % (time.time() - t0))
