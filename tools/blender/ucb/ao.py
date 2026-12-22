"""Per-vertex ambient occlusion, baked with Cycles in the bind pose into a colour attribute named "AO".
It is exported as COLOR_0; the viewer applies it to indirect light (and a little to direct light) instead of
tinting the albedo, so it stays right whatever the kit colours are."""
import bpy, time


def bake_vertex_ao(rig, objs, samples=128, distance=0.2):
    scene = bpy.context.scene
    prev = (scene.render.engine, rig.data.pose_position)
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    if scene.world is None:
        scene.world = bpy.data.worlds.new("World")
    scene.world.light_settings.distance = distance
    rig.data.pose_position = "REST"
    bpy.context.view_layer.update()
    t = time.time()
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in objs:
        me = o.data
        for ca in list(me.color_attributes):
            me.color_attributes.remove(ca)
        ca = me.color_attributes.new("AO", "BYTE_COLOR", "POINT")
        me.color_attributes.active_color = ca
        me.color_attributes.render_color_index = list(me.color_attributes).index(ca)
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.bake(type="AO", target="VERTEX_COLORS", margin=0)
    for o in objs:
        vals = [d.color[0] for d in o.data.color_attributes["AO"].data]
        print(f"AO {o.name:28s} mean {sum(vals) / len(vals):.2f} min {min(vals):.2f}")
    scene.render.engine, rig.data.pose_position = prev
    bpy.context.view_layer.update()
    print(f"AO baked on {len(objs)} meshes in {time.time() - t:.1f}s")


def delete_enclosed(obj, thr=0.03):
    """Drop faces whose vertices are all (nearly) fully occluded in the bind pose: mouth cavity, sockets,
    skin trapped under gear. They can never be seen, so they only cost triangles."""
    import bmesh
    me = obj.data
    vals = [d.color[0] for d in me.color_attributes["AO"].data]
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    n0 = len(bm.faces)
    kill = [f for f in bm.faces if max(vals[v.index] for v in f.verts) < thr]
    bmesh.ops.delete(bm, geom=kill, context="FACES_ONLY")
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.to_mesh(me)
    bm.free()
    me.update()
    print(f"AO delete_enclosed {obj.name}: removed {len(kill)}/{n0} faces")
