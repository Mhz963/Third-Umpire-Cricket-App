"""Delete body geometry that is hidden under clothes and gear (saves triangles, stops skin poking through)."""
import bpy, bmesh
from mathutils.bvhtree import BVHTree


def delete_covered(body, coverers, max_dist=0.07, margin_rings=2, eps=0.0015, protect_groups=()):
    dg = bpy.context.evaluated_depsgraph_get()
    trees = [BVHTree.FromObject(c, dg) for c in coverers]
    mw = body.matrix_world
    nmat = mw.to_3x3().inverted().transposed()
    me = body.data
    me.calc_loop_triangles() if hasattr(me, "calc_loop_triangles") else None

    protected = set()
    for gname in protect_groups:
        g = body.vertex_groups.get(gname)
        if g is None:
            continue
        gi = g.index
        for v in me.vertices:
            for ge in v.groups:
                if ge.group == gi and ge.weight > 0.5:
                    protected.add(v.index)

    covered = set()
    for v in me.vertices:
        if v.index in protected:
            continue
        co = mw @ v.co
        n = (nmat @ v.normal).normalized()
        o = co + n * eps
        for t in trees:
            hit = t.ray_cast(o, n, max_dist)
            if hit[0] is not None:
                covered.add(v.index)
                break

    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    deletable = set(covered)
    for _ in range(margin_rings):
        keep = set()
        for i in deletable:
            for e in bm.verts[i].link_edges:
                if e.other_vert(bm.verts[i]).index not in deletable:
                    keep.add(i)
                    break
        deletable -= keep
    faces = [f for f in bm.faces if all(v.index in deletable for v in f.verts)]
    n_before = len(bm.faces)
    bmesh.ops.delete(bm, geom=faces, context="FACES_ONLY")
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.to_mesh(me)
    bm.free()
    me.update()
    print(f"delete_covered: {len(covered)} covered verts, removed {len(faces)}/{n_before} faces")
    return len(faces)


def delete_inside(obj, inside_fn, margin_rings=1):
    """Delete faces whose vertices are all inside a closed piece of gear (inside_fn(world_co) -> bool)."""
    me = obj.data
    mw = obj.matrix_world
    covered = {v.index for v in me.vertices if inside_fn(mw @ v.co)}
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    deletable = set(covered)
    for _ in range(margin_rings):
        keep = set()
        for i in deletable:
            for e in bm.verts[i].link_edges:
                if e.other_vert(bm.verts[i]).index not in deletable:
                    keep.add(i)
                    break
        deletable -= keep
    faces = [f for f in bm.faces if all(v.index in deletable for v in f.verts)]
    n_before = len(bm.faces)
    bmesh.ops.delete(bm, geom=faces, context="FACES_ONLY")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(me)
    bm.free()
    me.update()
    print(f"delete_inside {obj.name}: {len(covered)} inside verts, removed {len(faces)}/{n_before} faces")
    return len(faces)


def tuck_under(obj, cover, gap=0.008, reach=0.05, cos_min=0.6, smooth_iters=3):
    """Push the parts of `obj` that lie beside `cover`'s surface (e.g. a trouser waist under an untucked shirt)
    to at least `gap` inside it, so nothing pokes through and no cut edge is needed near the hem.
    Vertices past the cover's edge (nearest point on its boundary, off to the side) are left alone."""
    dg = bpy.context.evaluated_depsgraph_get()
    tree = BVHTree.FromObject(cover, dg)
    mw = obj.matrix_world
    mwi = mw.inverted()
    me = obj.data
    disp = {}
    for v in me.vertices:
        co = mw @ v.co
        loc, n, _i, d = tree.find_nearest(co, reach)
        if loc is None:
            continue
        w = co - loc
        if w.length > 0.002 and abs(w.normalized().dot(n)) < cos_min:
            continue
        along = w.dot(n)
        if along > -gap:
            disp[v.index] = -n * (along + gap)
    if not disp:
        print("tuck_under: nothing to move")
        return 0
    # smooth the displacement field over the mesh so the moved band has no creases
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    from mathutils import Vector
    field = {i: disp.get(i, Vector()) for i in range(len(bm.verts))}
    for _ in range(smooth_iters):
        nxt = {}
        for v in bm.verts:
            nb = [field[e.other_vert(v).index] for e in v.link_edges]
            avg = sum(nb, Vector()) / len(nb) if nb else Vector()
            f = field[v.index]
            # never shrink a required push: keep the larger of own and averaged displacement
            nxt[v.index] = f if f.length >= avg.length else (f + avg) * 0.5
        field = nxt
    bm.free()
    moved = 0
    for i, dvec in field.items():
        if dvec.length > 1e-5:
            v = me.vertices[i]
            v.co = mwi @ ((mw @ v.co) + dvec)
            moved += 1
    me.update()
    print(f"tuck_under: {len(disp)} verts outside/too close, {moved} moved (max {max(d.length for d in disp.values()) * 1000:.1f} mm)")
    return moved


def straighten_hem(obj, band=0.10, margin=0.001):
    """The fitted shirt's bottom edge zig-zags by ~3 cm. Cut it along the plane through the top of the notches
    (z - t*y = c, tilt t fitted so the cut stays closest to the hem), giving a clean, straight hem."""
    import math
    from mathutils import Vector
    mw = obj.matrix_world
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bverts = {v for e in bm.edges if e.is_boundary for v in e.verts}
    pts = [mw @ v.co for v in bverts]
    zmin = min(p.z for p in pts)
    hem = [p for p in pts if p.z < zmin + band]
    best = None
    for k in range(-20, 21):
        t = k * 0.01
        q = [p.z - t * p.y for p in hem]
        c = max(q)
        cost = sum(c - x for x in q)
        if best is None or cost < best[0]:
            best = (cost, t, c)
    _cost, t, c = best
    n_w = Vector((0.0, -t, 1.0)).normalized()
    p_w = Vector((0.0, 0.0, c + margin))
    mwi = mw.inverted()
    p_l = mwi @ p_w
    n_l = (mw.to_3x3().transposed() @ n_w).normalized()
    n0 = len(bm.faces)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=p_l, plane_no=n_l,
                           clear_inner=True)
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.to_mesh(me)
    n1 = len(bm.faces)
    bm.free()
    me.update()
    print(f"straighten_hem: tilt {t:+.2f}, cut at z={c + margin:.3f} (hem was {zmin:.3f}..{max(p.z for p in hem):.3f}), "
          f"faces {n0} -> {n1}")
