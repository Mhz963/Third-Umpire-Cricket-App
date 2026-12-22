"""GLB export of one character (skeleton + meshes + actions)."""
import bpy, os
from .common import set_active


def export_glb(rig, meshes, path, animations=True):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.object.mode_set(mode="OBJECT") if bpy.context.object and bpy.context.object.mode != "OBJECT" else None
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    rig.select_set(True)
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_skins=True,
        export_def_bones=True,
        export_morph=False,
        export_animations=animations,
        export_animation_mode="ACTIONS",
        export_force_sampling=True,
        export_anim_slide_to_zero=True,
        export_frame_range=False,
        export_anim_single_armature=True,
        export_reset_pose_bones=True,
        export_lights=False,
        export_cameras=False,
        export_extras=True,
        export_vertex_color="ACTIVE",
    )
    print("exported", path, os.path.getsize(path) // 1024, "KB")


def export_prop(obj, path):
    """Static prop GLB (no skin): the object at the origin in its own frame."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_yup=True,
        export_texcoords=True, export_normals=True, export_materials="EXPORT", export_image_format="AUTO",
        export_skins=False, export_animations=False, export_extras=True, export_vertex_color="ACTIVE",
    )
    print("exported", path, os.path.getsize(path) // 1024, "KB")


def export_objects(objs, path):
    """Static multi-object GLB (no skin), objects keep their names and parenting."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_yup=True,
        export_texcoords=True, export_normals=True, export_materials="EXPORT", export_image_format="AUTO",
        export_skins=False, export_animations=False, export_extras=True, export_vertex_color="ACTIVE",
    )
    print("exported", path, os.path.getsize(path) // 1024, "KB")
