"""Probe the Quaternius run cycles: planted frames, foot speed, cadence."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
import bpy
import ucb.anim as AN
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
bpy.ops.wm.open_mainfile(filepath=os.path.join(ROOT, "art", "bowler.blend"))
bpy.context.scene.render.fps = 30
rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
RT = AN.Retarget(rig, os.path.join(ROOT, "art", "src", "quaternius", "UAL1_Standard.glb"))
for clip in ("Sprint_Loop", "Jog_Fwd_Loop", "Walk_Loop"):
    for side in "lr":
        planted, v, zs, ys = RT.foot_contacts(clip, side)
        print(clip, side, "frames", RT.frames[:], "planted", planted, "speed %.2f" % v)
        print("   z", " ".join("%.3f" % z for z in zs))
        print("   y", " ".join("%.3f" % y for y in ys))
    RT.use(clip)
    import math
    pz = [ (bpy.context.scene.frame_set(f), RT.src.pose.bones["pelvis"].head.copy())[1] for f in range(int(RT.frames[0]), int(RT.frames[1]) + 1)]
    print("   pelvis z", " ".join("%.3f" % p.z for p in pz))
