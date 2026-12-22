"""Animation on the MPFB game_engine rig. Everything is in the rig's armature space: forward -Y, left +X, up +Z, and the
shoe soles at z = -0.021 (the rig object is lifted by that much so they rest on the turf).

- Curve: monotone cubic (PCHIP) control curves. Planted feet stay planted and nothing overshoots between keys.
- solve(): builds a full-body pose from controls: pelvis, spine, clavicles, IK arms with hand orientation, IK legs
  with foot roll and toe bend, head aim, finger curl. Uses the posing helpers in pose.py.
- Retarget: Quaternion UAL (UE mannequin names) clips onto the rig through a matched T-pose reference, so world-space
  rotation deltas carry over regardless of the two rigs' different rest poses and bone rolls.
- A pose is captured as world (armature-space) rotations plus the pelvis position, so poses from different sources
  can be cross-faded and then keyed every frame."""
import bpy, math
from mathutils import Vector, Matrix, Quaternion
from . import pose as PO

UP = Vector((0.0, 0.0, 1.0))


def upd():
    bpy.context.view_layer.update()


# ----------------------------------------------------------------------------------------------------------------
# curves
class Curve:
    """Piecewise monotone cubic through (t, value) keys. Values are floats or sequences (each component is its own
    curve). flat_ends=True starts and ends at rest (zero slope)."""

    def __init__(self, keys, flat_ends=True):
        keys = sorted(keys, key=lambda k: k[0])
        self.t = [float(k[0]) for k in keys]
        v0 = keys[0][1]
        self.dim = len(v0) if isinstance(v0, (tuple, list, Vector)) else 0
        if self.dim:
            cols = [[float(k[1][c]) for k in keys] for c in range(self.dim)]
            self.cols = cols
            self.m = [self._slopes(col, flat_ends) for col in cols]
        else:
            self.cols = [[float(k[1]) for k in keys]]
            self.m = [self._slopes(self.cols[0], flat_ends)]

    def _slopes(self, ys, flat_ends):
        ts, n = self.t, len(self.t)
        if n == 1:
            return [0.0]
        d = [(ys[i + 1] - ys[i]) / (ts[i + 1] - ts[i]) for i in range(n - 1)]
        m = [0.0] * n
        for i in range(1, n - 1):
            if d[i - 1] * d[i] <= 0:
                m[i] = 0.0
            else:
                h0, h1 = ts[i] - ts[i - 1], ts[i + 1] - ts[i]
                w1, w2 = 2 * h1 + h0, h1 + 2 * h0
                m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])
        if not flat_ends:
            m[0], m[-1] = d[0], d[-1]
        return m

    def _eval(self, ys, ms, t):
        ts = self.t
        if t <= ts[0]:
            return ys[0]
        if t >= ts[-1]:
            return ys[-1]
        i = 0
        while ts[i + 1] < t:
            i += 1
        h = ts[i + 1] - ts[i]
        s = (t - ts[i]) / h
        h00, h10 = 2 * s ** 3 - 3 * s ** 2 + 1, s ** 3 - 2 * s ** 2 + s
        h01, h11 = -2 * s ** 3 + 3 * s ** 2, s ** 3 - s ** 2
        return h00 * ys[i] + h10 * h * ms[i] + h01 * ys[i + 1] + h11 * h * ms[i + 1]

    def __call__(self, t):
        if self.dim:
            return Vector([self._eval(self.cols[c], self.m[c], t) for c in range(self.dim)])
        return self._eval(self.cols[0], self.m[0], t)


def smooth01(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


# ----------------------------------------------------------------------------------------------------------------
# poses as world rotations
def bone_order(rig):
    depth = {}

    def d(b):
        if b.name not in depth:
            depth[b.name] = 0 if b.parent is None else d(b.parent) + 1
        return depth[b.name]

    return sorted((b.name for b in rig.data.bones), key=lambda n: d(rig.data.bones[n]))


def capture(rig):
    """World (armature-space) rotation of every bone, plus the pelvis head position."""
    return {"rot": {p.name: p.matrix.to_quaternion().normalized() for p in rig.pose.bones},
            "pelvis": rig.pose.bones["pelvis"].head.copy()}


def _slerp(a, b, t):
    if a.dot(b) < 0:
        b = -b
    return a.slerp(b, t)


def blend(a, b, t):
    if t <= 0:
        return a
    if t >= 1:
        return b
    return {"rot": {n: _slerp(a["rot"][n], b["rot"][n], t) for n in a["rot"]},
            "pelvis": a["pelvis"].lerp(b["pelvis"], t)}


def apply_pose(rig, pz):
    """Set every bone's basis from the captured world rotations (parents first) and place the pelvis."""
    for name in bone_order(rig):
        p = rig.pose.bones[name]
        b = p.bone
        W = pz["rot"][name]
        B = b.matrix_local.to_quaternion()
        if b.parent is not None:
            q = B.inverted() @ b.parent.matrix_local.to_quaternion() @ pz["rot"][b.parent.name].inverted() @ W
        else:
            q = B.inverted() @ W
        p.rotation_mode = "QUATERNION"
        p.rotation_quaternion = q.normalized()
        p.location = (0.0, 0.0, 0.0)
        p.scale = (1.0, 1.0, 1.0)
    pel = rig.pose.bones["pelvis"]
    # pelvis basis translation: the Root above it stays at rest, so head = rest_matrix @ location
    pel.location = pel.bone.matrix_local.inverted() @ pz["pelvis"]
    upd()


def bake(rig, name, poses, start=1):
    """Key one captured pose per frame into a new action (quaternion signs kept continuous)."""
    if rig.animation_data is None:
        rig.animation_data_create()
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    rig.animation_data.action = act
    prev = {}
    for i, pz in enumerate(poses):
        apply_pose(rig, pz)
        f = start + i
        for p in rig.pose.bones:
            q = p.rotation_quaternion.copy()
            if p.name in prev and prev[p.name].dot(q) < 0:
                q.negate()
                p.rotation_quaternion = q
            prev[p.name] = q
            p.keyframe_insert("rotation_quaternion", frame=f)
            p.keyframe_insert("location", frame=f)
    return act


# ----------------------------------------------------------------------------------------------------------------
# feet
def foot_vectors(rig, s):
    fb = rig.data.bones[f"foot_{s}"]
    bb = rig.data.bones[f"ball_{s}"]
    return fb.head_local.copy(), bb.head_local.copy()


def foot_quat(yaw, pitch):
    """Foot orientation: yaw about Z (degrees, + turns the toes to the left), then pitch about the turned lateral
    axis (+ = toes down / heel up)."""
    qy = Quaternion(UP, math.radians(yaw))
    lat = qy @ Vector((1.0, 0.0, 0.0))
    return Quaternion(lat, math.radians(pitch)) @ qy, lat


def ankle_for_ball(rig, s, ball, yaw, pitch):
    """Ankle position that puts the ball of the foot (toe joint) at `ball` for the given foot orientation."""
    ank0, ball0 = foot_vectors(rig, s)
    q, _lat = foot_quat(yaw, pitch)
    return ball + q @ (ank0 - ball0)


def set_foot(rig, s, ankle, yaw, pitch=0.0, toe=0.0):
    """Foot and toes from their rest orientation: moved to the ankle, yawed and pitched; toe bends the ball joint
    (degrees, negative bends the toes up relative to the foot)."""
    P = rig.pose.bones
    rest_f = rig.data.bones[f"foot_{s}"].matrix_local.copy()
    rest_b = rig.data.bones[f"ball_{s}"].matrix_local.copy()
    q, lat = foot_quat(yaw, pitch)
    R = Matrix.Translation(ankle) @ q.to_matrix().to_4x4() @ Matrix.Translation(-rest_f.translation)
    P[f"foot_{s}"].matrix = R @ rest_f
    upd()
    bh = R @ rest_b.translation
    Rb = Matrix.Translation(bh) @ Quaternion(lat, math.radians(toe)).to_matrix().to_4x4() @ Matrix.Translation(-bh) @ R
    P[f"ball_{s}"].matrix = Rb @ rest_b
    upd()


# ----------------------------------------------------------------------------------------------------------------
# full-body solver
def _trunk_axes(q):
    return q @ Vector((1.0, 0.0, 0.0)), q @ Vector((0.0, 1.0, 0.0)), q @ Vector((0.0, 0.0, 1.0))


def ypr(yaw, pitch, roll):
    """World rotation from yaw (about Z, + turns left), pitch (+ bends forward), roll (+ leans to the left)."""
    return (Quaternion(UP, math.radians(yaw)) @ Quaternion(Vector((1, 0, 0)), math.radians(pitch))
            @ Quaternion(Vector((0, 1, 0)), math.radians(roll)))


SPINE_SHARE = (("spine_01", 0.25), ("spine_02", 0.35), ("spine_03", 0.40))


def solve(rig, c):
    """Pose the rig from a controls dict:
    pelvis (Vector head position), pelvis_rot (yaw, pitch, roll deg), spine_rot (yaw, pitch, roll deg relative to the
    pelvis), clav_l/clav_r (deg of shoulder lift), hand_l/hand_r (wrist targets), elbow_l/elbow_r (pole directions),
    hand_l_frame/hand_r_frame ((F, D): finger direction and back-of-hand direction), foot_l/foot_r (ankles),
    foot_*_yaw, foot_*_pitch, toe_*, knee_* (pole directions), look (world point for the eyes), fingers_l/fingers_r
    (curl), thumb_l/thumb_r (curl triple)."""
    PO._reset_pose(rig)
    P = rig.pose.bones
    err = {}
    qp = ypr(*c["pelvis_rot"])
    PO.rotate_world(rig, "pelvis", qp)
    PO.translate_world(rig, "pelvis", c["pelvis"] - P["pelvis"].head)
    Xp, Yp, Zp = _trunk_axes(qp)
    sy, sp, sr = (math.radians(a) for a in c.get("spine_rot", (0, 0, 0)))
    for n, f in SPINE_SHARE:
        q = Quaternion(Zp, sy * f) @ Quaternion(Xp, sp * f) @ Quaternion(Yp, sr * f)
        PO.rotate_world(rig, n, q)
    # neck carries a little of the trunk's lean back so the head stays upright-ish (head aim finishes it)
    for s in "lr":
        ang = c.get(f"clav_{s}", 0.0)
        if ang:
            b = P[f"clavicle_{s}"]
            d = (b.tail - b.head).normalized()
            up = (P["spine_03"].tail - P["spine_03"].head).normalized()
            axis = d.cross(up).normalized()
            PO.rotate_world(rig, f"clavicle_{s}", Quaternion(axis, math.radians(ang)))
    for s in "lr":
        tgt = c.get(f"hand_{s}")
        if tgt is None:
            continue
        err[f"hand_{s}"] = PO.two_bone_ik(rig, f"upperarm_{s}", f"lowerarm_{s}", tgt, c.get(f"elbow_{s}", Vector((0, 0.3, -1))))
        fr = c.get(f"hand_{s}_frame")
        if fr:
            F, D = fr
            F = F.normalized()
            D = (D - F * D.dot(F)).normalized()
            Lh = D.cross(F) if s == "r" else F.cross(D)
            # share the wrist twist with the forearm so the skin doesn't candy-wrap
            _H, F0, Lh0, D0 = PO.posed_hand_frame(rig, s)
            R = (PO._frame(F, Lh, D) @ PO._frame(F0, Lh0, D0).inverted()).to_quaternion()
            A = (P[f"lowerarm_{s}"].tail - P[f"lowerarm_{s}"].head).normalized()
            axis, ang = R.to_axis_angle()
            PO.rotate_world(rig, f"lowerarm_{s}", Quaternion(A, axis.dot(A) * ang * 0.5))
            PO.orient_hand(rig, s, F, Lh, D)
    for s in "lr":
        ank = c[f"foot_{s}"]
        yaw = c.get(f"foot_{s}_yaw", 0.0)
        fwd = Quaternion(UP, math.radians(yaw)) @ Vector((0.0, -1.0, 0.0))
        pole = c.get(f"knee_{s}") or (fwd + Vector((0.0, 0.0, 0.05)))
        err[f"foot_{s}"] = PO.two_bone_ik(rig, f"thigh_{s}", f"calf_{s}", ank, pole)
        set_foot(rig, s, P[f"calf_{s}"].tail.copy(), yaw, c.get(f"foot_{s}_pitch", 0.0), c.get(f"toe_{s}", 0.0))
    if c.get("look") is not None:
        PO.aim_head(rig, c["look"] - P["head"].head, neck_share=0.45)
    for s in "lr":
        base = c.get(f"fingers_{s}")
        if base is not None:
            PO.curl_fingers(rig, s, base=base, thumb=c.get(f"thumb_{s}", (0.30, 0.45, 0.35)))
    return err


# ----------------------------------------------------------------------------------------------------------------
# retargeting Quaternius UAL clips
ARM_CHAIN = ("clavicle", "upperarm", "lowerarm", "hand", "thumb", "index", "middle", "ring", "pinky")


def foot_state(rig, s):
    """Ankle position and yaw / pitch / toe angles (as set_foot takes them) of the posed foot."""
    P = rig.pose.bones
    q = P[f"foot_{s}"].matrix.to_quaternion() @ rig.data.bones[f"foot_{s}"].matrix_local.to_quaternion().inverted()
    f = q @ Vector((0.0, -1.0, 0.0))
    yaw = math.degrees(math.atan2(f.x, -f.y))
    pitch = math.degrees(math.asin(max(-1.0, min(1.0, -f.z))))
    qb = P[f"ball_{s}"].matrix.to_quaternion() @ rig.data.bones[f"ball_{s}"].matrix_local.to_quaternion().inverted()
    fb = qb @ Vector((0.0, -1.0, 0.0))
    _q, lat = foot_quat(yaw, pitch)
    toe = math.degrees(math.asin(max(-1.0, min(1.0, f.cross(fb).dot(lat)))))
    return P[f"foot_{s}"].head.copy(), yaw, pitch, toe


def set_foot_world(rig, s, ankle, Wf, Wb):
    """Foot and toes at given armature-space rotations, the foot moved to the ankle."""
    P = rig.pose.bones
    M = Wf.to_matrix().to_4x4()
    M.translation = ankle
    P[f"foot_{s}"].matrix = M
    upd()
    M = Wb.to_matrix().to_4x4()
    M.translation = P[f"ball_{s}"].head
    P[f"ball_{s}"].matrix = M
    upd()


class Retarget:
    """Maps a UAL armature's motion onto the rig. Each target bone gets the source bone's world-space rotation delta
    from a shared reference (the source rest T-pose and the rig posed to match it). The pelvis moves by the source's
    pelvis displacement scaled by the hip-height ratio."""

    def __init__(self, rig, path):
        before = set(bpy.data.objects)
        acts_before = set(bpy.data.actions)
        r = bpy.context.scene.render
        self.fps = r.fps / r.fps_base      # the importer lays the clips out at the scene's frame rate
        bpy.ops.import_scene.gltf(filepath=path)
        self.new_objects = [o for o in bpy.data.objects if o not in before]
        self.new_actions = [a for a in bpy.data.actions if a not in acts_before]
        self.src = next(o for o in self.new_objects if o.type == "ARMATURE")
        for o in self.new_objects:
            o.hide_render = True
        self.rig = rig
        sb = {b.name.lower(): b for b in self.src.data.bones}
        self.map = {}
        for b in rig.data.bones:
            if b.name.lower() in sb and b.name.lower() != "root":
                self.map[b.name] = sb[b.name.lower()].name
        self.Rs0 = {t: self.src.data.bones[s].matrix_local.to_quaternion() for t, s in self.map.items()}
        self.Rt0 = {}
        for t, s in self.map.items():
            bt = rig.data.bones[t]
            if any(k in t for k in ARM_CHAIN):
                # the arms differ (T-pose source, A-pose target): pose ours along the source's rest directions
                dt = (bt.tail_local - bt.head_local).normalized()
                bs = self.src.data.bones[s]
                ds = (bs.tail_local - bs.head_local).normalized()
                self.Rt0[t] = dt.rotation_difference(ds) @ bt.matrix_local.to_quaternion()
            else:
                # trunk, legs, feet: both rests stand upright with flat feet, so the rests match as they are
                self.Rt0[t] = bt.matrix_local.to_quaternion()
        self.src_pelvis0 = self.src.data.bones[self.map["pelvis"]].head_local.copy()
        self.tgt_pelvis0 = rig.data.bones["pelvis"].head_local.copy()
        src_hip = self.src_pelvis0.z
        tgt_hip = self.tgt_pelvis0.z + 0.021
        self.k = tgt_hip / src_hip
        if self.src.animation_data:
            for tr in self.src.animation_data.nla_tracks:
                tr.mute = True
        print(f"RETARGET {len(self.map)} bones mapped, hip scale {self.k:.3f}")

    def use(self, action_name):
        act = bpy.data.actions[action_name]
        self.src.animation_data.action = act
        self.frames = act.frame_range
        return act

    def sample(self, frame):
        """Pose dict for a (fractional) source frame, pelvis relative to the rig's rest pelvis."""
        sc = bpy.context.scene
        fi = math.floor(frame)
        sc.frame_set(int(fi), subframe=frame - fi)
        rot = {}
        for t in bone_order(self.rig):
            if t in self.map:
                Rs = self.src.pose.bones[self.map[t]].matrix.to_quaternion()
                rot[t] = (Rs @ self.Rs0[t].inverted() @ self.Rt0[t]).normalized()
            else:
                b = self.rig.data.bones[t]
                if b.parent is None:
                    rot[t] = b.matrix_local.to_quaternion()
                else:
                    rot[t] = rot[b.parent.name] @ b.parent.matrix_local.to_quaternion().inverted() @ b.matrix_local.to_quaternion()
        ps = self.src.pose.bones[self.map["pelvis"]].head
        pel = self.tgt_pelvis0 + (ps - self.src_pelvis0) * self.k
        return {"rot": rot, "pelvis": pel}

    def foot_contacts(self, action_name, side):
        """Source frames where the foot is planted, and its backward speed on the ground (source units / s)."""
        self.use(action_name)
        f0, f1 = (int(x) for x in self.frames)
        zs, ys = [], []
        for f in range(f0, f1 + 1):
            bpy.context.scene.frame_set(f)
            h = self.src.pose.bones[f"ball_{side}"].head
            zs.append(h.z)
            ys.append(h.y)
        zmin = min(zs)
        planted = [i for i, z in enumerate(zs) if z < zmin + 0.015]
        speeds = [(ys[i + 1] - ys[i]) * self.fps for i in planted if i + 1 < len(ys) and (i + 1) in planted]
        return planted, (sum(speeds) / len(speeds) if speeds else 0.0), zs, ys

    def cleanup(self):
        """Remove the imported armature, meshes and clips (an exporter in ACTIONS mode would pick the clips up)."""
        for o in self.new_objects:
            bpy.data.objects.remove(o, do_unlink=True)
        for a in self.new_actions:
            bpy.data.actions.remove(a)
