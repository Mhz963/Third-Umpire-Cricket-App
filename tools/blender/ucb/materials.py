"""glTF-friendly materials (Principled BSDF + image textures). Alpha mode is encoded in the material name
suffix (".mask" / ".blend") and applied by the post-process step, which is deterministic across Blender versions."""
import bpy, os


def _img(path, non_color=False):
    if not path:
        return None
    name = os.path.basename(path)
    img = bpy.data.images.get(name)
    if img is None or os.path.normpath(bpy.path.abspath(img.filepath)) != os.path.normpath(path):
        img = bpy.data.images.load(path, check_existing=True)
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    return img


def pbr(name, base=None, normal=None, orm=None, color=(1, 1, 1, 1), roughness=0.6, metallic=0.0,
        normal_strength=1.0, emissive=None, alpha_from_base=False, uv_map=None, double_sided=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = not double_sided  # glTF doubleSided = not backface culling
    nt = mat.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    bsdf.inputs["Base Color"].default_value = color
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    uv = None
    if uv_map:
        uv = nt.nodes.new("ShaderNodeUVMap")
        uv.uv_map = uv_map

    def tex(path, non_color):
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = _img(path, non_color)
        if uv:
            nt.links.new(uv.outputs["UV"], t.inputs["Vector"])
        return t

    if base:
        t = tex(base, False)
        nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
        if alpha_from_base:
            nt.links.new(t.outputs["Alpha"], bsdf.inputs["Alpha"])
    if normal:
        t = tex(normal, True)
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = normal_strength
        if uv_map:
            nm.uv_map = uv_map
        nt.links.new(t.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    if orm:
        t = tex(orm, True)
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(t.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
    if emissive is not None:
        bsdf.inputs["Emission Color"].default_value = emissive
        bsdf.inputs["Emission Strength"].default_value = 1.0
    return mat


def assign(obj, mat):
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.material_index = 0
