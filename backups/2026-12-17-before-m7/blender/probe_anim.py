"""Probe: the bowler rig's rest skeleton and the Quaternius run cycles (stride, period, pelvis height)."""
import bpy, os, sys
from mathutils import Vector
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
bpy.ops.wm.open_mainfile(filepath=os.path.join(ROOT, "art", "bowler.blend"))
rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
print("RIG", rig.name, "loc", tuple(rig.location), "bones", len(rig.data.bones))
for b in rig.data.bones:
    if b.name in ("root", "pelvis", "spine_01", "spine_03", "neck_01", "head", "clavicle_r", "upperarm_r", "lowerarm_r", "hand_r",
                  "thigh_l", "calf_l", "foot_l", "ball_l", "thigh_r", "calf_r", "foot_r", "ball_r"):
        print(f"  {b.name:12s} parent={b.parent.name if b.parent else None:12s} head={tuple(round(c,3) for c in b.head_local)} "
              f"tail={tuple(round(c,3) for c in b.tail_local)} len={b.length:.3f}")
print("ACTIONS before import", [a.name for a in bpy.data.actions])
bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, "art", "src", "quaternius", "UAL1_Standard.glb"))
src = [o for o in bpy.context.selected_objects if o.type == "ARMATURE"][0]
print("SRC", src.name, "scale", tuple(round(c, 4) for c in src.scale), "rot", tuple(round(c, 3) for c in src.rotation_euler))
for b in src.data.bones:
    if b.name in ("root", "pelvis", "thigh_l", "calf_l", "foot_l", "ball_l", "upperarm_r", "hand_r", "Head", "neck_01"):
        print(f"  {b.name:12s} head={tuple(round(c,3) for c in b.head_local)} tail={tuple(round(c,3) for c in b.tail_local)} len={b.length:.3f}")
for name in ("Sprint_Loop", "Jog_Fwd_Loop", "Walk_Loop", "Idle_Loop"):
    act = bpy.data.actions.get(name)
    if not act:
        print("missing", name); continue
    src.animation_data.action = act
    f0, f1 = (int(x) for x in act.frame_range)
    pel, fl, fr = [], [], []
    for f in range(f0, f1 + 1):
        bpy.context.scene.frame_set(f)
        M = src.matrix_world
        pel.append(M @ src.pose.bones["pelvis"].head)
        fl.append(M @ src.pose.bones["foot_l"].head)
        fr.append(M @ src.pose.bones["foot_r"].head)
    import statistics
    ys = [p.y for p in fl]
    print(f"CLIP {name}: frames {f0}-{f1} fps {bpy.context.scene.render.fps} pelvis z {min(p.z for p in pel):.3f}-{max(p.z for p in pel):.3f} "
          f"pelvis y {pel[0].y:.3f}->{pel[-1].y:.3f} foot_l y range {min(ys):.3f}..{max(ys):.3f} "
          f"foot_l z {min(p.z for p in fl):.3f}..{max(p.z for p in fl):.3f}")
