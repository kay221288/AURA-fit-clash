"""
Build a 3D chrome rolling clothes rack with wooden hangers and 12 garments
matching the user's reference image, using Blender's bpy/bmesh API.

Run with:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/build_clothes_rack.py
"""

import math
import os
import random
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler


# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BLEND_OUT = os.path.join(REPO_ROOT, "blender", "clothes_rack.blend")
GLB_OUT = os.path.join(REPO_ROOT, "blender", "clothes_rack.glb")
RENDER_DIR = os.environ.get(
    "AURA_RENDER_DIR",
    os.path.join(REPO_ROOT, "blender", "renders"),
)
os.makedirs(os.path.dirname(BLEND_OUT), exist_ok=True)
os.makedirs(RENDER_DIR, exist_ok=True)


# ---------------------------------------------------------------------------
# Scene Reset & Collection Helpers
# ---------------------------------------------------------------------------
def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0


def get_or_create_collection(name, parent=None):
    if name in bpy.data.collections:
        return bpy.data.collections[name]
    col = bpy.data.collections.new(name)
    if parent is None:
        bpy.context.scene.collection.children.link(col)
    else:
        parent.children.link(col)
    return col


def link_obj(obj, col):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)


def set_smooth(obj):
    if obj.type != "MESH" or not obj.data.polygons:
        return
    obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))
    obj.data.update()


def add_subsurf(obj, levels=1, render_levels=2):
    mod = obj.modifiers.new(name="Subsurf", type="SUBSURF")
    mod.levels = levels
    mod.render_levels = render_levels
    return mod


# ---------------------------------------------------------------------------
# Procedural Packed Image Textures (Fair Isle, Plaid, Varsity Rib)
# ---------------------------------------------------------------------------
def _srgb_to_linear(c):
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def _hex_rgb(h):
    h = h.lstrip("#")
    return tuple(_srgb_to_linear(int(h[i:i+2], 16) / 255.0) for i in (0, 2, 4))


def _hex_srgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i+2], 16) / 255.0 for i in (0, 2, 4))


def create_packed_image(name, width, height, pixel_fn):
    img = bpy.data.images.new(name=name, width=width, height=height, alpha=False)
    pixels = [0.0] * (width * height * 4)
    for y in range(height):
        for x in range(width):
            r, g, b = pixel_fn(x, y, width, height)
            idx = (y * width + x) * 4
            pixels[idx] = r
            pixels[idx + 1] = g
            pixels[idx + 2] = b
            pixels[idx + 3] = 1.0
    img.pixels.foreach_set(pixels)
    img.pack()
    return img


def make_fair_isle_texture(name, palette, seed=1):
    """
    Generate an authentic horizontal Fair Isle Nordic knit pattern texture.
    palette: dict with keys base, accent1, accent2, accent3, dark, light
    """
    w, h = 256, 256
    rng = random.Random(seed)
    c_base = _hex_srgb(palette["base"])
    c_a1 = _hex_srgb(palette["accent1"])
    c_a2 = _hex_srgb(palette["accent2"])
    c_a3 = _hex_srgb(palette["accent3"])
    c_dark = _hex_srgb(palette["dark"])
    c_light = _hex_srgb(palette["light"])

    # Pre-generate fine knit stitch grain per cell (4x4 px stitch)
    stitch_noise = {}
    for sy in range(h // 2):
        for sx in range(w // 2):
            stitch_noise[(sx, sy)] = (rng.random() - 0.5) * 0.045

    def pixel(x, y, W, H):
        # Stitch coordinates (each knit V-stitch is ~3x3 px)
        sx = x // 3
        sy = y // 3
        # Vertical band cycle repeats every 48 stitches
        by = sy % 44
        bx = sx % 12

        col = c_base
        # Horizontal Fair Isle band structure
        if by in (0, 1, 21, 22):
            col = c_dark
        elif by in (2, 20):
            col = c_a1 if (sx % 2 == 0) else c_light
        elif by in (3, 19):
            col = c_base
        elif 4 <= by <= 10:
            # Diamond / Nordic star band
            cy = abs(by - 7)
            cx = abs((sx % 8) - 4)
            if cx + cy == 3:
                col = c_dark
            elif cx + cy < 3:
                col = c_a1 if (cx + cy) % 2 == 0 else c_light
            elif cx == 4 and cy == 0:
                col = c_a2
            else:
                col = c_base
        elif by in (11, 12):
            col = c_a2 if (sx % 3 != 0) else c_light
        elif 13 <= by <= 18:
            # Chevron / zigzag motif
            zy = by - 13
            zx = abs((sx % 6) - 3)
            if abs(zy - zx) <= 1:
                col = c_a3
            elif zy in (0, 5):
                col = c_dark if (sx % 2 == 0) else c_base
            else:
                col = c_base
        elif 23 <= by <= 27:
            # Fine dot / checker band
            if by == 25:
                col = c_a1 if (sx % 4 == 0) else (c_light if sx % 2 == 0 else c_a2)
            elif by in (24, 26):
                col = c_a2 if (sx % 2 == 0) else c_dark
            else:
                col = c_base
        elif 28 <= by <= 36:
            # Large Nordic snowflake / pine motif
            cy = abs(by - 32)
            cx = abs((sx % 10) - 5)
            if (cx == 0 and cy <= 3) or (cy == 0 and cx <= 3) or (cx == cy and cx <= 2):
                col = c_light
            elif cx + cy == 4:
                col = c_a1
            elif cx == 5 and cy == 0:
                col = c_a3
            else:
                col = c_dark if (by in (28, 36) and sx % 2 == 0) else c_a2
        elif 37 <= by <= 40:
            col = c_a1 if (by in (38, 39) and (sx + by) % 2 == 0) else c_base
        else:
            col = c_dark if (sx % 2 == 0) else c_light

        # Add knit V-stitch shading
        lx = x % 3
        ly = y % 3
        stitch_shade = 1.0
        if lx == 1 and ly == 0:
            stitch_shade = 0.90
        elif lx == 0 and ly == 2:
            stitch_shade = 1.06
        elif lx == 2 and ly == 2:
            stitch_shade = 1.04
        n = stitch_noise.get((x // 2, y // 2), 0.0)
        return (
            max(0.0, min(1.0, col[0] * stitch_shade + n)),
            max(0.0, min(1.0, col[1] * stitch_shade + n)),
            max(0.0, min(1.0, col[2] * stitch_shade + n)),
        )

    return create_packed_image(name, w, h, pixel)


def make_plaid_texture(name):
    """
    Generate a red, navy, burgundy, and cream tartan plaid brushed flannel texture.
    """
    w, h = 256, 256
    c_navy = _hex_srgb("#1c263b")
    c_burgundy = _hex_srgb("#6e222a")
    c_red = _hex_srgb("#a83333")
    c_cream = _hex_srgb("#dfd4c2")
    c_slate = _hex_srgb("#4a5368")

    def band_color(pos):
        p = pos % 64
        if p < 16:
            return c_navy
        elif p < 20:
            return c_cream
        elif p < 24:
            return c_navy
        elif p < 38:
            return c_burgundy
        elif p < 42:
            return c_red
        elif p < 46:
            return c_cream
        elif p < 50:
            return c_red
        elif p < 58:
            return c_slate
        else:
            return c_navy

    def pixel(x, y, W, H):
        wx = band_color(x)
        wy = band_color(y)
        # Diagonal twill weave alternation
        twill = ((x + y) % 4) < 2
        if twill:
            mix = 0.68
        else:
            mix = 0.32
        r = wx[0] * mix + wy[0] * (1.0 - mix)
        g = wx[1] * mix + wy[1] * (1.0 - mix)
        b = wx[2] * mix + wy[2] * (1.0 - mix)
        # Subtle fine flannel texture
        f = 0.97 + 0.06 * (((x * 37 ^ y * 17) & 7) / 7.0)
        return (min(1.0, r * f), min(1.0, g * f), min(1.0, b * f))

    return create_packed_image(name, w, h, pixel)


def make_varsity_rib_texture(name):
    """Navy-and-cream striped knit rib texture for varsity collar/cuffs/hem."""
    w, h = 64, 64
    c_navy = _hex_srgb("#151c2e")
    c_cream = _hex_srgb("#e4dccb")

    def pixel(x, y, W, H):
        # Horizontal stripes along V (y)
        v = y / float(H)
        if (0.22 < v < 0.36) or (0.64 < v < 0.78):
            col = c_cream
        else:
            col = c_navy
        # Vertical rib ridges along U (x)
        rib = 0.92 + 0.14 * (0.5 + 0.5 * math.sin(x * math.pi * 0.5))
        return (min(1.0, col[0] * rib), min(1.0, col[1] * rib), min(1.0, col[2] * rib))

    return create_packed_image(name, w, h, pixel)


# ---------------------------------------------------------------------------
# Materials
# ---------------------------------------------------------------------------
def _get_bsdf(mat):
    return next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def _set_input(bsdf, name, val):
    if name in bsdf.inputs:
        bsdf.inputs[name].default_value = val


def make_chrome_material(name="Mat_Chrome"):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = _get_bsdf(mat)
    _set_input(bsdf, "Base Color", (0.86, 0.88, 0.90, 1.0))
    _set_input(bsdf, "Metallic", 1.0)
    _set_input(bsdf, "Roughness", 0.08)
    _set_input(bsdf, "Coat Weight", 0.25)
    _set_input(bsdf, "Coat Roughness", 0.04)
    return mat


def make_rubber_material(name="Mat_BlackRubber"):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = _get_bsdf(mat)
    _set_input(bsdf, "Base Color", (0.04, 0.04, 0.045, 1.0))
    _set_input(bsdf, "Metallic", 0.0)
    _set_input(bsdf, "Roughness", 0.62)
    return mat


def make_wood_material(name="Mat_HangerWood"):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = _get_bsdf(mat)
    # Direct Principled BSDF baseColorFactor so glTF 2.0 exports warm oak wood cleanly
    _set_input(bsdf, "Base Color", (*_hex_rgb("#b98958"), 1.0))
    _set_input(bsdf, "Roughness", 0.38)
    _set_input(bsdf, "Coat Weight", 0.12)
    return mat


def make_fabric_material(
    name,
    hex_color,
    roughness=0.86,
    sheen=0.14,
    bump_scale=180.0,
    bump_strength=0.14,
    noise_color_var=0.05,
    image=None,
    uv_scale=(1.0, 1.0),
    is_ribbed=False,
    metallic=0.0,
    coat=0.0,
):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = _get_bsdf(mat)

    tex_coord = nt.nodes.new("ShaderNodeTexCoord")

    if image is not None:
        mapping = nt.nodes.new("ShaderNodeMapping")
        mapping.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
        tex_img = nt.nodes.new("ShaderNodeTexImage")
        tex_img.image = image
        nt.links.new(tex_coord.outputs["UV"], mapping.inputs["Vector"])
        nt.links.new(mapping.outputs["Vector"], tex_img.inputs["Vector"])
        nt.links.new(tex_img.outputs["Color"], bsdf.inputs["Base Color"])
        sheen_rgb = (0.35, 0.35, 0.35)
    else:
        base_rgb = _hex_rgb(hex_color)
        sheen_rgb = tuple(min(1.0, c * 1.25 + 0.04) for c in base_rgb)
        # Direct Principled BSDF Base Color so glTF 2.0 / Three.js exports exact rich garment colors
        _set_input(bsdf, "Base Color", (*base_rgb, 1.0))

    # Fabric micro-bump (weave or ribbed)
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = bump_strength
    bump.inputs["Distance"].default_value = 0.003

    if is_ribbed:
        wave = nt.nodes.new("ShaderNodeTexWave")
        wave.wave_type = "BANDS"
        wave.bands_direction = "X"
        wave.inputs["Scale"].default_value = 38.0
        wave.inputs["Distortion"].default_value = 0.6
        nt.links.new(tex_coord.outputs["UV"], wave.inputs["Vector"])
        nt.links.new(wave.outputs["Fac"], bump.inputs["Height"])
    else:
        weave = nt.nodes.new("ShaderNodeTexNoise")
        weave.inputs["Scale"].default_value = bump_scale
        weave.inputs["Detail"].default_value = 8.0
        weave.inputs["Roughness"].default_value = 0.65
        nt.links.new(tex_coord.outputs["Object"], weave.inputs["Vector"])
        nt.links.new(weave.outputs["Fac"], bump.inputs["Height"])

    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    _set_input(bsdf, "Roughness", roughness)
    _set_input(bsdf, "Metallic", metallic)
    _set_input(bsdf, "Sheen Weight", sheen)
    _set_input(bsdf, "Sheen Roughness", 0.65)
    if "Sheen Tint" in bsdf.inputs:
        st_in = bsdf.inputs["Sheen Tint"]
        if len(st_in.default_value) == 4:
            st_in.default_value = (*sheen_rgb, 1.0)
    _set_input(bsdf, "Coat Weight", coat)
    return mat


# ---------------------------------------------------------------------------
# Geometry Utilities
# ---------------------------------------------------------------------------
def create_tube_along_points(name, points, radius, col, mat, bevel_res=10, closed=False):
    curve_data = bpy.data.curves.new(name=name + "_Curve", type="CURVE")
    curve_data.dimensions = "3D"
    curve_data.bevel_depth = radius
    curve_data.bevel_resolution = bevel_res
    curve_data.use_fill_caps = True

    spline = curve_data.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for i, p in enumerate(points):
        spline.points[i].co = (p[0], p[1], p[2], 1.0)
    spline.use_cyclic_u = closed

    obj = bpy.data.objects.new(name, curve_data)
    link_obj(obj, col)
    obj.data.materials.append(mat)
    return obj


def create_smooth_curve_tube(name, points, radius, col, mat, bevel_res=8):
    curve_data = bpy.data.curves.new(name=name + "_Curve", type="CURVE")
    curve_data.dimensions = "3D"
    curve_data.bevel_depth = radius
    curve_data.bevel_resolution = bevel_res
    curve_data.use_fill_caps = True

    spline = curve_data.splines.new("NURBS")
    spline.points.add(len(points) - 1)
    for i, p in enumerate(points):
        spline.points[i].co = (p[0], p[1], p[2], 1.0)
    spline.use_endpoint_u = True
    spline.order_u = min(4, len(points))

    obj = bpy.data.objects.new(name, curve_data)
    link_obj(obj, col)
    obj.data.materials.append(mat)
    return obj


def create_cylinder(name, p0, p1, radius, col, mat, segs=24):
    v0 = Vector(p0)
    v1 = Vector(p1)
    dv = v1 - v0
    length = dv.length
    mid = (v0 + v1) * 0.5

    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=radius,
        radius2=radius,
        depth=length,
    )
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    link_obj(obj, col)
    obj.location = mid
    if length > 1e-6:
        rot_quat = Vector((0, 0, 1)).rotation_difference(dv.normalized())
        obj.rotation_mode = "QUATERNION"
        obj.rotation_quaternion = rot_quat
    obj.data.materials.append(mat)
    set_smooth(obj)
    return obj


# ---------------------------------------------------------------------------
# 1. Chrome Rolling Clothes Rack
# ---------------------------------------------------------------------------
def build_clothes_rack(col, mat_chrome, mat_rubber):
    """
    Build a polished chrome industrial rolling garment rack:
    - Top horizontal crossbar at Z = 1.62, X in [-0.75, +0.75]
    - Side uprights at X = +/- 0.70 curving inward near the bottom to X = +/- 0.60 at Z = 0.14
    - Twin bottom base crossbars at Y = +/- 0.20, Z = 0.14
    - 4 black swivel caster wheels resting on Z = 0.0
    """
    rack_root = bpy.data.objects.new("ClothesRack_Root", None)
    link_obj(rack_root, col)

    r_bar = 0.0145
    z_top = 1.62
    x_up = 0.70
    x_bar_end = 0.76  # Slight overhang for cap & end-caps
    z_base = 0.14
    y_base = 0.20
    x_base = 0.60

    parts = []

    # Top crossbar
    parts.append(create_cylinder("Rack_TopBar", (-x_bar_end, 0, z_top), (x_bar_end, 0, z_top), r_bar, col, mat_chrome))

    # End caps on top crossbar
    for side, sx in (("L", -x_bar_end), ("R", x_bar_end)):
        parts.append(create_cylinder(f"Rack_TopCap_{side}", (sx, 0, z_top), (sx + (0.012 if sx > 0 else -0.012), 0, z_top), r_bar * 1.18, col, mat_chrome))

    # Left and right uprights with angled lower bend (matching reference)
    for side, sgn in (("L", -1.0), ("R", 1.0)):
        pts = [
            (sgn * x_up, 0.0, z_top),
            (sgn * x_up, 0.0, 0.42),
            (sgn * x_up, 0.0, 0.36),
            (sgn * (x_up - 0.03), 0.0, 0.28),
            (sgn * (x_base + 0.02), 0.0, 0.19),
            (sgn * x_base, 0.0, z_base),
        ]
        parts.append(create_smooth_curve_tube(f"Rack_Upright_{side}", pts, r_bar, col, mat_chrome))

        # Top T-joint clamp collar
        parts.append(create_cylinder(f"Rack_TopClamp_{side}", (sgn * (x_up - 0.022), 0, z_top), (sgn * (x_up + 0.022), 0, z_top), r_bar * 1.32, col, mat_chrome))
        parts.append(create_cylinder(f"Rack_TopClampV_{side}", (sgn * x_up, 0, z_top - 0.035), (sgn * x_up, 0, z_top + 0.005), r_bar * 1.28, col, mat_chrome))

        # Lower cross-tube (along Y) connecting front and back base rails
        parts.append(create_cylinder(f"Rack_BaseSide_{side}", (sgn * x_base, -y_base - 0.025, z_base), (sgn * x_base, y_base + 0.025, z_base), r_bar, col, mat_chrome))

        # Center T-clamp where upright meets side base tube
        parts.append(create_cylinder(f"Rack_BaseMidClamp_{side}", (sgn * x_base, -0.028, z_base), (sgn * x_base, 0.028, z_base), r_bar * 1.32, col, mat_chrome))

    # Twin bottom horizontal rails (front & back) + subtle lower reinforcement bar
    for fb, sy in (("Front", -y_base), ("Back", y_base)):
        parts.append(create_cylinder(f"Rack_BaseRail_{fb}", (-x_base - 0.025, sy, z_base), (x_base + 0.025, sy, z_base), r_bar, col, mat_chrome))

    # Inner lower horizontal bar (parallel double-rail look at bottom)
    parts.append(create_cylinder("Rack_BaseInnerRail_F", (-x_base, -y_base + 0.055, z_base - 0.022), (x_base, -y_base + 0.055, z_base - 0.022), r_bar * 0.72, col, mat_chrome))
    parts.append(create_cylinder("Rack_BaseInnerRail_B", (-x_base, y_base - 0.055, z_base - 0.022), (x_base, y_base - 0.055, z_base - 0.022), r_bar * 0.72, col, mat_chrome))

    # 4 Corner clamps + Swivel Caster Wheels resting cleanly on Z = 0.0
    wheel_r = 0.042
    wheel_w = 0.024
    swivel_angles = [0.35, -0.4, 2.7, -2.5]
    corners = [
        ("FL", -x_base, -y_base),
        ("FR", x_base, -y_base),
        ("BL", -x_base, y_base),
        ("BR", x_base, y_base),
    ]
    for idx, (tag, cx, cy) in enumerate(corners):
        # Corner T-fitting
        parts.append(create_cylinder(f"Rack_CornerClamp_{tag}", (cx, cy, z_base - 0.025), (cx, cy, z_base + 0.025), r_bar * 1.38, col, mat_chrome))
        # Vertical caster stem
        parts.append(create_cylinder(f"Caster_Stem_{tag}", (cx, cy, z_base - 0.015), (cx, cy, 0.092), 0.0085, col, mat_chrome))
        # Swivel collar plate
        parts.append(create_cylinder(f"Caster_Collar_{tag}", (cx, cy, 0.088), (cx, cy, 0.098), 0.019, col, mat_chrome))

        ang = swivel_angles[idx]
        dx = math.cos(ang) * 0.016
        dy = math.sin(ang) * 0.016
        wx, wy, wz = cx + dx, cy + dy, wheel_r

        # Fork arms (two angled chrome plates)
        nx, ny = -math.sin(ang) * (wheel_w * 0.62), math.cos(ang) * (wheel_w * 0.62)
        for s_idx, fsgn in enumerate((-1.0, 1.0)):
            parts.append(create_cylinder(
                f"Caster_Fork_{tag}_{s_idx}",
                (cx + nx * fsgn * 0.6, cy + ny * fsgn * 0.6, 0.090),
                (wx + nx * fsgn, wy + ny * fsgn, wz),
                0.0045,
                col,
                mat_chrome,
                segs=10,
            ))

        # Black rubber wheel
        parts.append(create_cylinder(
            f"Caster_Wheel_{tag}",
            (wx - nx * 0.85, wy - ny * 0.85, wz),
            (wx + nx * 0.85, wy + ny * 0.85, wz),
            wheel_r,
            col,
            mat_rubber,
            segs=28,
        ))
        # Chrome hub axle
        parts.append(create_cylinder(
            f"Caster_Axle_{tag}",
            (wx - nx * 1.08, wy - ny * 1.08, wz),
            (wx + nx * 1.08, wy + ny * 1.08, wz),
            0.008,
            col,
            mat_chrome,
            segs=16,
        ))

    for p in parts:
        p.parent = rack_root

    return rack_root


# ---------------------------------------------------------------------------
# 2. Wooden Hanger
# ---------------------------------------------------------------------------
def build_wooden_hanger(name, x_pos, col, mat_wood, mat_chrome, tilt_z=0.0):
    """
    Build a classic contoured wooden clothes hanger with a chrome hook resting
    on the top crossbar (Z = 1.62, radius = 0.0145).
    Hanger shoulder bar runs along the Y axis (front -Y to back +Y).
    """
    hanger_root = bpy.data.objects.new(name, None)
    link_obj(hanger_root, col)
    hanger_root.location = (x_pos, 0.0, 0.0)
    hanger_root.rotation_euler = (0.0, 0.0, tilt_z)

    z_bar = 1.62
    # Chrome hook in Y-Z plane curving smoothly over the X-axis crossbar
    hook_pts = [
        (0.0, 0.0, 1.500),
        (0.0, 0.0, 1.565),
        (0.0, -0.018, 1.595),
        (0.0, -0.022, 1.622),
        (0.0, -0.012, 1.644),
        (0.0, 0.006, 1.647),
        (0.0, 0.021, 1.635),
        (0.0, 0.023, 1.615),
    ]
    hook = create_smooth_curve_tube(f"{name}_Hook", hook_pts, 0.0023, col, mat_chrome, bevel_res=6)
    hook.parent = hanger_root

    # Small metal ferrule at hook base
    ferrule = create_cylinder(f"{name}_Ferrule", (0, 0, 1.498), (0, 0, 1.512), 0.0048, col, mat_chrome, segs=12)
    ferrule.parent = hanger_root

    # Sculpted wooden shoulder bar along Y using bmesh loft
    # Sized to sit cleanly INSIDE the garment shoulders (only center neck peeks out of collar)
    bm = bmesh.new()
    n_y = 25
    n_prof = 12
    half_span = 0.192
    rings = []
    for i in range(n_y):
        t = (i / (n_y - 1)) * 2.0 - 1.0  # -1 to +1
        y = t * half_span
        # Classic hanger arch: highest at center (1.500), curving smoothly down to 1.404 at ends
        z_center = 1.500 - 0.096 * (abs(t) ** 1.45)
        # Slight forward-back thickness taper & rounded tips
        tip_scale = math.sqrt(max(0.08, 1.0 - (abs(t) ** 8) * 0.90))
        hx = (0.0068 + 0.0022 * (abs(t) ** 2)) * tip_scale
        hz = (0.0135 - 0.0030 * abs(t)) * tip_scale
        x_off = 0.002 * (1.0 - t * t)

        ring = []
        for j in range(n_prof):
            ang = (j / n_prof) * 2.0 * math.pi
            vx = x_off + math.cos(ang) * hx
            vz = z_center + math.sin(ang) * hz
            ring.append(bm.verts.new((vx, y, vz)))
        rings.append(ring)

    for i in range(n_y - 1):
        for j in range(n_prof):
            jn = (j + 1) % n_prof
            bm.faces.new((rings[i][j], rings[i][jn], rings[i + 1][jn], rings[i + 1][j]))

    # Cap ends
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    mesh = bpy.data.meshes.new(f"{name}_WoodMesh")
    bm.to_mesh(mesh)
    bm.free()

    wood_obj = bpy.data.objects.new(f"{name}_Wood", mesh)
    link_obj(wood_obj, col)
    wood_obj.data.materials.append(mat_wood)
    set_smooth(wood_obj)
    wood_obj.parent = hanger_root

    return hanger_root


# ---------------------------------------------------------------------------
# 3. Parametric Hanging Garment Builder
# ---------------------------------------------------------------------------
def build_hanging_garment(
    name,
    x_pos,
    col,
    mat_body,
    mat_sleeve=None,
    mat_rib=None,
    mat_accent=None,
    style="hoodie",
    half_width_y=0.225,
    half_thick_x=0.042,
    length_z=0.66,
    sleeve_len=0.58,
    sleeve_r_top=0.056,
    sleeve_r_bot=0.036,
    has_hood=False,
    has_kangaroo=False,
    has_drawstrings=False,
    has_collar=False,
    collar_type="crew",
    baffle_count=0,
    rib_hem=True,
    seed=42,
    tilt_z=0.0,
):
    """
    Build a detailed, organically draped hanging garment aligned to a hanger at x_pos:
    - Hanger shoulder axis is Y (-half_width_y to +half_width_y)
    - Garment front faces -X, back faces +X (so from front camera at -Y, we see the
      profile/sleeve of each hanging garment packed along X, matching the reference photo!)
    - Includes sculpted torso with natural vertical cloth folds, both sleeves drooping
      naturally down with cuffed wrists, and garment-specific 3D details (hood, pockets,
      baffles, collar, drawstrings, buttons).
    """
    if mat_sleeve is None:
        mat_sleeve = mat_body
    if mat_rib is None:
        mat_rib = mat_body
    if mat_accent is None:
        mat_accent = mat_body

    rng = random.Random(seed)
    root = bpy.data.objects.new(name, None)
    link_obj(root, col)
    root.location = (x_pos, 0.0, 0.0)
    root.rotation_euler = (0.0, 0.0, tilt_z)

    z_neck = 1.495
    z_shoulder_drop = 0.078
    z_hem = z_neck - length_z

    # Random fold phases so no two garments drape identically
    ph1 = rng.uniform(0, 6.28)
    ph2 = rng.uniform(0, 6.28)
    ph3 = rng.uniform(0, 6.28)
    sway_x = rng.uniform(-0.008, 0.008)

    # ------------------------------------------------------------------
    # A) TORSO MESH (Two-zone loft: Shoulder Yoke over hanger + Hanging Body)
    # ------------------------------------------------------------------
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    n_yoke = 8
    n_body = 30 if baffle_count > 0 else 22
    n_z = n_yoke + n_body
    n_th = 44
    rings = []

    z_collar_rim = 1.496
    z_shoulder_edge = 1.422
    y_collar = 0.064
    x_collar = 0.028

    for iz in range(n_z):
        if iz < n_yoke:
            # Zone 1: Shoulder yoke arching OVER the wooden hanger (completely encloses it!)
            s = iz / float(n_yoke)  # 0 at collar rim -> ~1 at outer shoulder edge
            t = s * 0.14  # normalized garment height for UVs/baffles
            y_rad = y_collar + (half_width_y - y_collar) * (s ** 0.85)
            x_rad = x_collar + (half_thick_x - x_collar) * (math.sin(s * math.pi * 0.5))
            # Arch cleanly above the wooden hanger curve (wood is 1.500 - 0.096*|y/0.192|^1.45 + 0.013)
            z_base = z_collar_rim - (z_collar_rim - z_shoulder_edge) * (s ** 1.35) + 0.018 * math.sin(s * math.pi)
            in_yoke = True
        else:
            # Zone 2: Hanging torso body from outer shoulder down to bottom hem
            u_body = (iz - n_yoke) / float(n_body - 1)  # 0 at shoulder edge -> 1 at hem
            t = 0.14 + u_body * 0.86
            y_rad = half_width_y * (1.0 - 0.035 * math.sin(u_body * math.pi))
            x_rad = half_thick_x * (0.98 + 0.10 * math.sin(u_body * math.pi * 0.85))
            if rib_hem and t > 0.88:
                hem_t = (t - 0.88) / 0.12
                y_rad *= 1.0 - 0.08 * hem_t
                x_rad *= 1.0 - 0.14 * hem_t
            z_base = z_shoulder_edge * (1.0 - u_body) + z_hem * u_body
            in_yoke = False

        ring = []
        for ith in range(n_th):
            u = ith / float(n_th)
            theta = u * 2.0 * math.pi  # 0 = +X (back), pi/2 = +Y, pi = -X (front), 3pi/2 = -Y

            ct = math.cos(theta)
            st = math.sin(theta)
            pow_e = 0.82 if in_yoke else 0.78
            sx = math.copysign(abs(ct) ** pow_e, ct)
            sy = math.copysign(abs(st) ** pow_e, st)

            # Slight neck dip in front (-X) at collar rim, fading out down the torso
            front_dip = -0.014 * max(0.0, -ct) * max(0.0, 1.0 - t * 4.0)
            # Curved shirttail hem for flannel
            hem_curve = 0.0
            if style == "flannel" and not in_yoke:
                hem_curve = 0.028 * (abs(st) ** 1.8) * ((t - 0.14) / 0.86)

            z = z_base + front_dip + hem_curve

            # Organic vertical cloth folds (grow smoothly below the shoulder yoke)
            fold_env = max(0.0, (t - 0.16) / 0.84) ** 1.15
            fold = (
                0.0055 * math.sin(theta * 3.0 + ph1 + t * 1.1)
                + 0.0038 * math.sin(theta * 5.0 + ph2 - t * 0.8)
                + 0.0022 * math.sin(theta * 8.0 + ph3)
            ) * fold_env

            # Puffer horizontal quilted baffles (only below shoulder yoke)
            baffle_push = 0.0
            if baffle_count > 0 and 0.12 < t < 0.96:
                bt = (t - 0.12) / 0.84 * baffle_count * math.pi
                baffle_push = 0.013 * (abs(math.sin(bt)) ** 0.55) - 0.005

            vx = sx * (x_rad + baffle_push) + fold + sway_x * t
            vy = sy * (y_rad + baffle_push * 0.45) + fold * 0.35

            ring.append(bm.verts.new((vx, vy, z)))
        rings.append(ring)

    # Material slots: 0 = body, 1 = rib
    use_rib_slot = rib_hem and (mat_rib != mat_body)

    for iz in range(n_z - 1):
        t_mid = (iz + 0.5) / float(n_z - 1)
        is_rib_face = use_rib_slot and t_mid > 0.88
        mat_idx = 1 if is_rib_face else 0
        for ith in range(n_th):
            ith_n = (ith + 1) % n_th
            f = bm.faces.new((
                rings[iz][ith],
                rings[iz + 1][ith],
                rings[iz + 1][ith_n],
                rings[iz][ith_n],
            ))
            f.material_index = mat_idx
            # Clean UVs: U wraps around circumference, V runs from 0 (hem) to 1 (top)
            u0 = ith / float(n_th) * 2.0
            u1 = (ith + 1) / float(n_th) * 2.0
            if is_rib_face:
                # Remap rib band V cleanly to [0, 1] so varsity stripes show crisply
                v0 = max(0.0, min(1.0, (1.0 - iz / float(n_z - 1)) / 0.12))
                v1 = max(0.0, min(1.0, (1.0 - (iz + 1) / float(n_z - 1)) / 0.12))
            else:
                v0 = 1.0 - (iz / float(n_z - 1))
                v1 = 1.0 - ((iz + 1) / float(n_z - 1))
            loops = f.loops
            loops[0][uv_layer].uv = (u0, v0)
            loops[1][uv_layer].uv = (u0, v1)
            loops[2][uv_layer].uv = (u1, v1)
            loops[3][uv_layer].uv = (u1, v0)

    # Close bottom hem slightly recessed inward so there's no paper-thin hollow underside
    hem_center_z = z_hem + 0.015
    c_bot = bm.verts.new((sway_x, 0.0, hem_center_z))
    for ith in range(n_th):
        ith_n = (ith + 1) % n_th
        f = bm.faces.new((rings[-1][ith_n], rings[-1][ith], c_bot))
        f.material_index = 1 if use_rib_slot else 0

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    torso_mesh = bpy.data.meshes.new(f"{name}_TorsoMesh")
    bm.to_mesh(torso_mesh)
    bm.free()

    torso_obj = bpy.data.objects.new(f"{name}_Torso", torso_mesh)
    link_obj(torso_obj, col)
    torso_obj.data.materials.append(mat_body)
    if use_rib_slot:
        torso_obj.data.materials.append(mat_rib)
    set_smooth(torso_obj)
    # Give slight cloth thickness via Solidify at neck opening
    sol = torso_obj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.005
    sol.offset = -1.0
    torso_obj.parent = root

    # ------------------------------------------------------------------
    # B) TWO DROOPING SLEEVES (Front -Y and Back +Y)
    # ------------------------------------------------------------------
    for side_tag, ysgn in (("Front", -1.0), ("Back", 1.0)):
        bm_s = bmesh.new()
        uv_s = bm_s.loops.layers.uv.new("UVMap")
        n_sz = 28 if baffle_count > 0 else 24
        n_sth = 24
        s_rings = []
        s_ph = rng.uniform(0, 6.28)
        # Natural organic elbow bend & forward/back slight sway
        elbow_bend_x = rng.uniform(-0.022, 0.016)
        cuff_drift_y = rng.uniform(-0.012, 0.010)

        for iz in range(n_sz):
            t = iz / float(n_sz - 1)  # 0 at shoulder cap, 1 at wrist cuff
            # Smoothly drape from over the outer shoulder seam (fully covering hanger tip) then down
            shoulder_arch = math.sin(min(1.0, t * 2.8) * math.pi * 0.5)
            y_center = ysgn * (half_width_y * 0.86 + 0.056 * shoulder_arch - 0.022 * (t ** 1.3)) + cuff_drift_y * t
            x_center = sway_x * t + elbow_bend_x * math.sin(t * math.pi * 0.95)
            z_center = (z_shoulder_edge + 0.016) - (t ** 0.96) * sleeve_len

            # Radius tapers gently from rounded shoulder cap to wrist, tightening crisply at ribbed cuff
            r_base = sleeve_r_top * (1.0 - t) + sleeve_r_bot * t
            if t < 0.10:
                # Smoothly rounded shoulder dome so top of sleeve blends seamlessly into torso shoulder
                r_base *= 0.45 + 0.55 * math.sin((t / 0.10) * math.pi * 0.5)
            if rib_hem and t > 0.86:
                cuff_t = (t - 0.86) / 0.14
                r_base *= 1.0 - 0.22 * cuff_t

            # Puffer horizontal baffles on sleeve too!
            b_push = 0.0
            if baffle_count > 0 and 0.05 < t < 0.94:
                bt = (t - 0.05) / 0.89 * (baffle_count + 1) * math.pi
                b_push = 0.011 * (abs(math.sin(bt)) ** 0.52) - 0.004

            ring = []
            for ith in range(n_sth):
                ang = (ith / float(n_sth)) * 2.0 * math.pi
                # Slightly flattened along X when hanging on a packed rack
                rx = (r_base * 0.82 + b_push)
                ry = (r_base * 1.06 + b_push * 0.7)
                # Natural vertical cloth drape folds + elbow creasing
                crease = (
                    0.0045 * math.sin(ang * 3.0 + t * 3.8 + s_ph)
                    + 0.0028 * math.sin(ang * 5.0 - t * 2.5 + s_ph * 1.7)
                ) * math.sin(t * math.pi)
                vx = x_center + math.cos(ang) * rx + crease
                vy = y_center + math.sin(ang) * ry + crease * 0.55
                # Shoulder cap slopes gently inward at top to blend over hanger
                vz = z_center + (0.024 * (1.0 - t / 0.28) * (-ysgn * math.sin(ang)) if t < 0.28 else 0.0)
                ring.append(bm_s.verts.new((vx, vy, vz)))
            s_rings.append(ring)

        use_s_rib = rib_hem and (mat_rib != mat_sleeve)
        for iz in range(n_sz - 1):
            t_mid = (iz + 0.5) / float(n_sz - 1)
            is_cuff = use_s_rib and t_mid > 0.86
            mat_idx = 1 if is_cuff else 0
            for ith in range(n_sth):
                ith_n = (ith + 1) % n_sth
                f = bm_s.faces.new((
                    s_rings[iz][ith],
                    s_rings[iz + 1][ith],
                    s_rings[iz + 1][ith_n],
                    s_rings[iz][ith_n],
                ))
                f.material_index = mat_idx
                u0 = ith / float(n_sth)
                u1 = (ith + 1) / float(n_sth)
                if is_cuff:
                    # Remap cuff V cleanly to [0, 1] so varsity striped cuffs render crisply!
                    v0 = max(0.0, min(1.0, (1.0 - iz / float(n_sz - 1)) / 0.14))
                    v1 = max(0.0, min(1.0, (1.0 - (iz + 1) / float(n_sz - 1)) / 0.14))
                else:
                    v0 = 1.0 - (iz / float(n_sz - 1))
                    v1 = 1.0 - ((iz + 1) / float(n_sz - 1))
                f.loops[0][uv_s].uv = (u0, v0)
                f.loops[1][uv_s].uv = (u0, v1)
                f.loops[2][uv_s].uv = (u1, v1)
                f.loops[3][uv_s].uv = (u1, v0)

        # Cap top and cuff end
        bm_s.faces.new(list(reversed(s_rings[0])))
        c_cuff = bm_s.verts.new((x_center, y_center, z_center + 0.012))
        for ith in range(n_sth):
            ith_n = (ith + 1) % n_sth
            f = bm_s.faces.new((s_rings[-1][ith_n], s_rings[-1][ith], c_cuff))
            f.material_index = 1 if use_s_rib else 0

        bmesh.ops.recalc_face_normals(bm_s, faces=bm_s.faces)
        s_mesh = bpy.data.meshes.new(f"{name}_Sleeve_{side_tag}_Mesh")
        bm_s.to_mesh(s_mesh)
        bm_s.free()

        s_obj = bpy.data.objects.new(f"{name}_Sleeve_{side_tag}", s_mesh)
        link_obj(s_obj, col)
        s_obj.data.materials.append(mat_sleeve)
        if use_s_rib:
            s_obj.data.materials.append(mat_rib)
        set_smooth(s_obj)
        s_obj.parent = root

    # ------------------------------------------------------------------
    # C) COLLAR (Stand collar, Crew rib, Folded Shirt collar)
    # ------------------------------------------------------------------
    if has_collar:
        bm_c = bmesh.new()
        uv_c = bm_c.loops.layers.uv.new("UVMap")
        c_rings = []
        n_cz = 8
        n_cth = 28
        if collar_type == "stand":
            c_height = 0.052
            c_rx, c_ry = 0.034, 0.066
            flare = 0.004
        elif collar_type == "shirt":
            c_height = 0.042
            c_rx, c_ry = 0.032, 0.064
            flare = 0.016
        else:  # crew / varsity rib
            c_height = 0.026
            c_rx, c_ry = 0.030, 0.066
            flare = 0.002

        for iz in range(n_cz):
            t = iz / float(n_cz - 1)
            ring = []
            for ith in range(n_cth):
                ang = (ith / float(n_cth)) * 2.0 * math.pi
                # Folded shirt collar flares out at top
                fl = flare * (t ** 1.4)
                vx = math.cos(ang) * (c_rx + fl)
                vy = math.sin(ang) * (c_ry + fl)
                # Slightly lower in front (-X)
                dip = -0.012 * max(0.0, -math.cos(ang))
                vz = z_neck - 0.008 + t * c_height + dip
                ring.append(bm_c.verts.new((vx, vy, vz)))
            c_rings.append(ring)

        for iz in range(n_cz - 1):
            for ith in range(n_cth):
                ith_n = (ith + 1) % n_cth
                f = bm_c.faces.new((c_rings[iz][ith], c_rings[iz + 1][ith], c_rings[iz + 1][ith_n], c_rings[iz][ith_n]))
                u0, u1 = ith / float(n_cth), (ith + 1) / float(n_cth)
                v0, v1 = iz / float(n_cz - 1), (iz + 1) / float(n_cz - 1)
                f.loops[0][uv_c].uv = (u0, v0)
                f.loops[1][uv_c].uv = (u0, v1)
                f.loops[2][uv_c].uv = (u1, v1)
                f.loops[3][uv_c].uv = (u1, v0)

        bmesh.ops.recalc_face_normals(bm_c, faces=bm_c.faces)
        c_mesh = bpy.data.meshes.new(f"{name}_CollarMesh")
        bm_c.to_mesh(c_mesh)
        bm_c.free()

        c_obj = bpy.data.objects.new(f"{name}_Collar", c_mesh)
        link_obj(c_obj, col)
        c_obj.data.materials.append(mat_rib if collar_type == "crew" else mat_body)
        set_smooth(c_obj)
        sol_c = c_obj.modifiers.new("Solidify", "SOLIDIFY")
        sol_c.thickness = 0.010 if collar_type == "stand" else 0.006
        c_obj.parent = root

    # ------------------------------------------------------------------
    # D) DRAPED HOOD (for hoodies & parka — soft volume resting behind neck)
    # ------------------------------------------------------------------
    if has_hood:
        bm_h = bmesh.new()
        n_hu = 16
        n_hv = 14
        grid = []
        for iu in range(n_hu):
            u = iu / float(n_hu - 1)  # 0 at neck rim, 1 at draped back tip
            row = []
            for iv in range(n_hv):
                v = (iv / float(n_hv - 1)) * 2.0 - 1.0  # -1 to +1 along Y
                arch_y = v * (0.088 * (1.0 - 0.30 * u))
                # Wraps tightly behind the collar (+X) and drapes naturally down
                hx = 0.008 + 0.052 * math.sin(u * math.pi * 0.78) + 0.014 * (1.0 - v * v)
                hz = (z_neck + 0.012) - 0.155 * (u ** 1.25) + 0.016 * math.cos(v * math.pi * 0.5) * (1.0 - u * 0.6)
                row.append(bm_h.verts.new((hx, arch_y, hz)))
            grid.append(row)

        for iu in range(n_hu - 1):
            for iv in range(n_hv - 1):
                bm_h.faces.new((grid[iu][iv], grid[iu + 1][iv], grid[iu + 1][iv + 1], grid[iu][iv + 1]))

        bmesh.ops.recalc_face_normals(bm_h, faces=bm_h.faces)
        h_mesh = bpy.data.meshes.new(f"{name}_HoodMesh")
        bm_h.to_mesh(h_mesh)
        bm_h.free()

        h_obj = bpy.data.objects.new(f"{name}_Hood", h_mesh)
        link_obj(h_obj, col)
        h_obj.data.materials.append(mat_body)
        set_smooth(h_obj)
        sol_h = h_obj.modifiers.new("Solidify", "SOLIDIFY")
        sol_h.thickness = 0.012
        h_obj.parent = root

    # ------------------------------------------------------------------
    # E) KANGAROO POCKET & DRAWSTRINGS (for hoodies)
    # ------------------------------------------------------------------
    if has_kangaroo:
        bm_k = bmesh.new()
        # Trapezoidal curved patch on the front (-X) lower torso
        w_top, w_bot = 0.105, 0.145
        z_kt, z_kb = z_hem + 0.22, z_hem + 0.075
        x_front = -(half_thick_x + 0.008)
        v1 = bm_k.verts.new((x_front, -w_top, z_kt))
        v2 = bm_k.verts.new((x_front, w_top, z_kt))
        v3 = bm_k.verts.new((x_front - 0.004, w_bot, z_kb))
        v4 = bm_k.verts.new((x_front - 0.004, -w_bot, z_kb))
        bm_k.faces.new((v1, v2, v3, v4))
        bmesh.ops.recalc_face_normals(bm_k, faces=bm_k.faces)
        k_mesh = bpy.data.meshes.new(f"{name}_PocketMesh")
        bm_k.to_mesh(k_mesh)
        bm_k.free()
        k_obj = bpy.data.objects.new(f"{name}_Pocket", k_mesh)
        link_obj(k_obj, col)
        k_obj.data.materials.append(mat_body)
        set_smooth(k_obj)
        sol_k = k_obj.modifiers.new("Solidify", "SOLIDIFY")
        sol_k.thickness = 0.008
        k_obj.parent = root

    if has_drawstrings:
        for ds_tag, ys in (("L", -0.022), ("R", 0.022)):
            pts = [
                (-(half_thick_x * 0.7), ys, z_neck - 0.015),
                (-(half_thick_x + 0.006), ys * 1.15, z_neck - 0.075),
                (-(half_thick_x + 0.008), ys * 1.05 + rng.uniform(-0.005, 0.005), z_neck - 0.145),
            ]
            ds = create_smooth_curve_tube(f"{name}_Drawstring_{ds_tag}", pts, 0.0022, col, mat_body, bevel_res=4)
            ds.parent = root

    # ------------------------------------------------------------------
    # F) FRONT PLACKET / ZIPPER / POCKET TRIM (hugs torso cleanly)
    # ------------------------------------------------------------------
    if style in ("puffer", "fleece", "varsity", "parka"):
        z_zip_top = z_neck - 0.055
        z_zip_bot = z_neck - 0.22 if style == "fleece" else z_hem + 0.04
        x_zip = -(half_thick_x * 0.96)
        placket = create_cylinder(
            f"{name}_ZipPlacket",
            (x_zip, 0.0, z_zip_top),
            (x_zip, 0.0, z_zip_bot),
            0.0038,
            col,
            mat_accent,
            segs=8,
        )
        placket.parent = root

    if style == "varsity":
        # Cream-trimmed angled welt pockets on front (-X)
        for p_tag, ys in (("L", -0.10), ("R", 0.10)):
            welt = create_cylinder(
                f"{name}_Welt_{p_tag}",
                (-(half_thick_x * 0.98), ys, z_hem + 0.21),
                (-(half_thick_x * 0.98), ys + (0.045 if ys > 0 else -0.045), z_hem + 0.13),
                0.0055,
                col,
                mat_sleeve,
                segs=8,
            )
            welt.parent = root

    return root


# ---------------------------------------------------------------------------
# 4. Blue Baseball Cap (Hanging on Right End of Chrome Bar)
# ---------------------------------------------------------------------------
def build_baseball_cap(col, mat_cap, mat_button):
    """
    Build a washed blue 6-panel baseball cap with curved brim, hanging naturally
    off the right end of the chrome crossbar (X = +0.75, Z = 1.62).
    """
    cap_root = bpy.data.objects.new("BlueBaseballCap_Root", None)
    link_obj(cap_root, col)
    # Draped vertically on the right end nub of the chrome crossbar, brim hanging down like reference
    cap_root.location = (0.725, -0.025, 1.545)
    cap_root.rotation_euler = (math.radians(96), math.radians(-8), math.radians(-76))

    # 1) 6-panel domed crown
    bm = bmesh.new()
    n_u = 24
    n_v = 12
    rx, ry, rz = 0.092, 0.106, 0.105
    rings = []
    for iv in range(n_v):
        phi = (iv / float(n_v - 1)) * (math.pi * 0.52)  # 0 at bottom rim, pi/2 at crown top
        ring = []
        for iu in range(n_u):
            th = (iu / float(n_u)) * 2.0 * math.pi
            # Subtle 6-panel seam ridges
            seam = 1.0 - 0.012 * (abs(math.cos(th * 3.0)) ** 12)
            vx = math.cos(th) * math.cos(phi) * rx * seam
            vy = math.sin(th) * math.cos(phi) * ry * seam
            vz = math.sin(phi) * rz
            ring.append(bm.verts.new((vx, vy, vz)))
        rings.append(ring)

    for iv in range(n_v - 1):
        for iu in range(n_u):
            iun = (iu + 1) % n_u
            bm.faces.new((rings[iv][iu], rings[iv][iun], rings[iv + 1][iun], rings[iv + 1][iu]))

    top_v = bm.verts.new((0.0, 0.0, rz * 1.01))
    for iu in range(n_u):
        iun = (iu + 1) % n_u
        bm.faces.new((rings[-1][iu], rings[-1][iun], top_v))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    crown_mesh = bpy.data.meshes.new("Cap_CrownMesh")
    bm.to_mesh(crown_mesh)
    bm.free()

    crown_obj = bpy.data.objects.new("Cap_Crown", crown_mesh)
    link_obj(crown_obj, col)
    crown_obj.data.materials.append(mat_cap)
    set_smooth(crown_obj)
    sol = crown_obj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.004
    crown_obj.parent = cap_root

    # 2) Curved visor / brim extending forward (-Y)
    bm_b = bmesh.new()
    n_bu = 18
    n_bv = 8
    b_grid = []
    for iv in range(n_bv):
        t = iv / float(n_bv - 1)  # 0 at crown rim, 1 at brim front tip
        row = []
        for iu in range(n_bu):
            s = (iu / float(n_bu - 1)) * 2.0 - 1.0  # -1 to +1 left-to-right
            ang = -math.pi * 0.5 + s * (math.pi * 0.36)
            brim_len = 0.072 * (1.0 - 0.32 * (s * s))
            vx = math.cos(ang) * (rx + brim_len * t)
            vy = math.sin(ang) * (ry + brim_len * t)
            # Classic curved baseball cap brim arch
            vz = -0.010 * t - 0.016 * (s * s) * t
            row.append(bm_b.verts.new((vx, vy, vz)))
        b_grid.append(row)

    for iv in range(n_bv - 1):
        for iu in range(n_bu - 1):
            bm_b.faces.new((b_grid[iv][iu], b_grid[iv][iu + 1], b_grid[iv + 1][iu + 1], b_grid[iv + 1][iu]))

    bmesh.ops.recalc_face_normals(bm_b, faces=bm_b.faces)
    brim_mesh = bpy.data.meshes.new("Cap_BrimMesh")
    bm_b.to_mesh(brim_mesh)
    bm_b.free()

    brim_obj = bpy.data.objects.new("Cap_Brim", brim_mesh)
    link_obj(brim_obj, col)
    brim_obj.data.materials.append(mat_cap)
    set_smooth(brim_obj)
    sol_b = brim_obj.modifiers.new("Solidify", "SOLIDIFY")
    sol_b.thickness = 0.0055
    brim_obj.parent = cap_root

    # 3) Top button
    btn = create_cylinder("Cap_TopButton", (0, 0, rz), (0, 0, rz + 0.007), 0.0085, col, mat_button, segs=14)
    btn.parent = cap_root

    return cap_root


# ---------------------------------------------------------------------------
# 5. Studio Backdrop, Lighting & Cameras
# ---------------------------------------------------------------------------
def build_studio(col):
    # Seamless white-grey studio cyclorama with smooth large-radius curve
    bm = bmesh.new()
    w = 10.0
    profile = [(-5.5, 0.0), (1.0, 0.0)]
    # Smooth quarter-circle sweep from Y=1.0..2.8, Z=0.0..1.8
    r_cyc = 1.8
    for i in range(1, 17):
        ang = (i / 16.0) * (math.pi * 0.5)
        profile.append((1.0 + math.sin(ang) * r_cyc, r_cyc - math.cos(ang) * r_cyc))
    profile.append((1.0 + r_cyc, 5.5))

    rows = []
    for y, z in profile:
        rows.append((bm.verts.new((-w, y, z)), bm.verts.new((w, y, z))))
    for i in range(len(rows) - 1):
        bm.faces.new((rows[i][0], rows[i][1], rows[i + 1][1], rows[i + 1][0]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    cyc_mesh = bpy.data.meshes.new("Studio_CycloramaMesh")
    bm.to_mesh(cyc_mesh)
    bm.free()
    cyc_obj = bpy.data.objects.new("Studio_Cyclorama", cyc_mesh)
    link_obj(cyc_obj, col)
    set_smooth(cyc_obj)

    mat_cyc = bpy.data.materials.new("Mat_StudioBackdrop")
    mat_cyc.use_nodes = True
    bsdf = _get_bsdf(mat_cyc)
    _set_input(bsdf, "Base Color", (0.84, 0.84, 0.84, 1.0))
    _set_input(bsdf, "Roughness", 0.94)
    cyc_obj.data.materials.append(mat_cyc)

    # Subtle studio world ambient so dark garments stay deep and rich
    world = bpy.data.worlds.new("StudioWorld")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.76, 0.77, 0.78, 1.0)
    bg.inputs["Strength"].default_value = 0.24

    # Key softbox light (front-left high, matching reference shadow direction)
    def add_area_light(name, loc, target, energy, size_x, size_y, color=(1.0, 0.99, 0.97)):
        ldata = bpy.data.lights.new(name=name, type="AREA")
        ldata.energy = energy
        ldata.shape = "RECTANGLE"
        ldata.size = size_x
        ldata.size_y = size_y
        ldata.color = color
        lobj = bpy.data.objects.new(name, ldata)
        link_obj(lobj, col)
        lobj.location = loc
        direction = Vector(target) - Vector(loc)
        lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        return lobj

    add_area_light("KeyLight", (-2.3, -2.7, 2.7), (0.0, 0.0, 0.95), 480.0, 2.2, 2.0, (1.0, 0.99, 0.97))
    add_area_light("FillLight", (2.7, -2.1, 1.8), (0.0, 0.0, 0.95), 140.0, 2.4, 2.0, (0.96, 0.98, 1.0))
    add_area_light("RimLight", (0.2, 2.0, 2.6), (0.0, 0.0, 1.1), 120.0, 2.4, 1.0, (1.0, 1.0, 1.0))

    # Main front camera
    cam_data = bpy.data.cameras.new("MainCamera")
    cam_data.lens = 52.0
    cam_obj = bpy.data.objects.new("MainCamera", cam_data)
    link_obj(cam_obj, col)
    cam_obj.location = (0.0, -3.55, 0.98)
    cam_obj.rotation_euler = (Vector((0.0, 0.0, 0.90)) - cam_obj.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam_obj
    return cam_obj


# ---------------------------------------------------------------------------
# Main Assembly
# ---------------------------------------------------------------------------
def build_scene():
    reset_scene()

    col_rack = get_or_create_collection("ClothesRack")
    col_hangers = get_or_create_collection("WoodenHangers")
    col_clothes = get_or_create_collection("HangingClothes")
    col_studio = get_or_create_collection("Studio")

    # Shared structural materials
    mat_chrome = make_chrome_material()
    mat_rubber = make_rubber_material()
    mat_wood = make_wood_material()
    mat_dark_zip = make_fabric_material("Mat_DarkZip", "#141618", roughness=0.35, sheen=0.1, metallic=0.6)

    # Custom procedural packed textures
    img_fair_cream = make_fair_isle_texture(
        "Tex_FairIsle_Cream",
        palette={
            "base": "#d8ccb8",
            "accent1": "#8f4232",
            "accent2": "#4d3c32",
            "accent3": "#2a3545",
            "dark": "#2c2420",
            "light": "#ece4d5",
        },
        seed=11,
    )
    img_fair_dark = make_fair_isle_texture(
        "Tex_FairIsle_Dark",
        palette={
            "base": "#36383b",
            "accent1": "#a3472c",
            "accent2": "#2a4a5e",
            "accent3": "#b88948",
            "dark": "#1f2124",
            "light": "#d8ceb8",
        },
        seed=22,
    )
    img_plaid = make_plaid_texture("Tex_Plaid_Flannel")
    img_varsity_rib = make_varsity_rib_texture("Tex_Varsity_Rib")

    # Garment materials (rich, deep studio-accurate colors matching reference photo)
    mat_puffer = make_fabric_material("Mat_BlackPuffer", "#111418", roughness=0.42, sheen=0.08, bump_scale=260.0, bump_strength=0.06, coat=0.10)
    mat_fleece = make_fabric_material("Mat_OliveFleece", "#222e1d", roughness=0.95, sheen=0.18, bump_scale=95.0, bump_strength=0.38, noise_color_var=0.08)
    mat_hoodie_green = make_fabric_material("Mat_Hoodie_ForestGreen", "#0f3626", roughness=0.88, sheen=0.14, bump_scale=180.0, bump_strength=0.15)
    mat_hoodie_red = make_fabric_material("Mat_Hoodie_Crimson", "#7e0e20", roughness=0.88, sheen=0.14, bump_scale=180.0, bump_strength=0.15)
    mat_hoodie_navy = make_fabric_material("Mat_Hoodie_Navy", "#121a30", roughness=0.88, sheen=0.14, bump_scale=180.0, bump_strength=0.15)
    mat_hoodie_orange = make_fabric_material("Mat_Hoodie_Orange", "#e04d0e", roughness=0.86, sheen=0.12, bump_scale=180.0, bump_strength=0.15)

    mat_fair_cream = make_fabric_material("Mat_Sweater_FairIsleCream", "#d8ccb8", roughness=0.92, sheen=0.16, bump_scale=120.0, bump_strength=0.28, image=img_fair_cream, uv_scale=(1.5, 1.4))
    mat_fair_cream_rib = make_fabric_material("Mat_Sweater_CreamRib", "#cfc2ac", roughness=0.92, sheen=0.16, bump_strength=0.28, is_ribbed=True)

    mat_fair_dark = make_fabric_material("Mat_Sweater_FairIsleDark", "#282a2e", roughness=0.92, sheen=0.16, bump_scale=120.0, bump_strength=0.28, image=img_fair_dark, uv_scale=(1.5, 1.4))
    mat_fair_dark_rib = make_fabric_material("Mat_Sweater_DarkRib", "#202226", roughness=0.92, sheen=0.16, bump_strength=0.28, is_ribbed=True)

    mat_flannel = make_fabric_material("Mat_PlaidFlannel", "#6e222a", roughness=0.90, sheen=0.15, bump_scale=200.0, bump_strength=0.16, image=img_plaid, uv_scale=(2.4, 2.2))

    mat_varsity_body = make_fabric_material("Mat_Varsity_NavyWool", "#101728", roughness=0.90, sheen=0.14, bump_scale=160.0, bump_strength=0.18)
    mat_varsity_sleeve = make_fabric_material("Mat_Varsity_CreamSleeve", "#e3dac8", roughness=0.56, sheen=0.08, bump_scale=220.0, bump_strength=0.08)
    mat_varsity_rib = make_fabric_material("Mat_Varsity_StripedRib", "#101728", roughness=0.88, sheen=0.14, bump_strength=0.26, image=img_varsity_rib, uv_scale=(2.0, 1.0), is_ribbed=True)

    mat_parka = make_fabric_material("Mat_RustParka", "#8f311c", roughness=0.72, sheen=0.10, bump_scale=240.0, bump_strength=0.10)
    mat_cap = make_fabric_material("Mat_BlueCap", "#284f7d", roughness=0.86, sheen=0.14, bump_scale=220.0, bump_strength=0.16)

    # 1. Build Chrome Rack
    build_clothes_rack(col_rack, mat_chrome, mat_rubber)

    # 2. Build 11 Hanging Garments + Wooden Hangers from left to right
    # Carefully spaced along X in [-0.57, +0.58] so they pack naturally like the photo
    garment_specs = [
        dict(
            name="01_Black_Puffer_Jacket",
            x=-0.56,
            mat_body=mat_puffer,
            mat_accent=mat_dark_zip,
            style="puffer",
            half_width_y=0.235,
            half_thick_x=0.056,
            length_z=0.65,
            sleeve_len=0.57,
            sleeve_r_top=0.068,
            sleeve_r_bot=0.046,
            has_collar=True,
            collar_type="stand",
            baffle_count=6,
            rib_hem=False,
            seed=101,
            tilt_z=0.03,
        ),
        dict(
            name="02_Olive_Fleece_QuarterZip",
            x=-0.44,
            mat_body=mat_fleece,
            mat_accent=mat_dark_zip,
            style="fleece",
            half_width_y=0.228,
            half_thick_x=0.046,
            length_z=0.64,
            sleeve_len=0.56,
            sleeve_r_top=0.058,
            sleeve_r_bot=0.040,
            has_collar=True,
            collar_type="stand",
            rib_hem=False,
            seed=102,
            tilt_z=-0.02,
        ),
        dict(
            name="03_ForestGreen_Hoodie",
            x=-0.33,
            mat_body=mat_hoodie_green,
            style="hoodie",
            half_width_y=0.225,
            half_thick_x=0.044,
            length_z=0.66,
            sleeve_len=0.58,
            has_hood=True,
            has_kangaroo=True,
            has_drawstrings=True,
            rib_hem=True,
            seed=103,
            tilt_z=0.015,
        ),
        dict(
            name="04_CrimsonRed_Hoodie",
            x=-0.22,
            mat_body=mat_hoodie_red,
            style="hoodie",
            half_width_y=0.225,
            half_thick_x=0.044,
            length_z=0.66,
            sleeve_len=0.58,
            has_hood=True,
            has_kangaroo=True,
            has_drawstrings=True,
            rib_hem=True,
            seed=104,
            tilt_z=-0.015,
        ),
        dict(
            name="05_NavyBlue_Hoodie",
            x=-0.11,
            mat_body=mat_hoodie_navy,
            style="hoodie",
            half_width_y=0.225,
            half_thick_x=0.044,
            length_z=0.66,
            sleeve_len=0.58,
            has_hood=True,
            has_kangaroo=True,
            has_drawstrings=True,
            rib_hem=True,
            seed=105,
            tilt_z=0.02,
        ),
        dict(
            name="06_BrightOrange_Hoodie",
            x=0.00,
            mat_body=mat_hoodie_orange,
            style="hoodie",
            half_width_y=0.225,
            half_thick_x=0.044,
            length_z=0.66,
            sleeve_len=0.58,
            has_hood=True,
            has_kangaroo=True,
            has_drawstrings=True,
            rib_hem=True,
            seed=106,
            tilt_z=-0.01,
        ),
        dict(
            name="07_Cream_FairIsle_Sweater",
            x=0.11,
            mat_body=mat_fair_cream,
            mat_rib=mat_fair_cream_rib,
            style="sweater",
            half_width_y=0.222,
            half_thick_x=0.040,
            length_z=0.65,
            sleeve_len=0.57,
            sleeve_r_top=0.054,
            sleeve_r_bot=0.036,
            has_collar=True,
            collar_type="crew",
            rib_hem=True,
            seed=107,
            tilt_z=0.018,
        ),
        dict(
            name="08_Dark_FairIsle_Sweater",
            x=0.21,
            mat_body=mat_fair_dark,
            mat_rib=mat_fair_dark_rib,
            style="sweater",
            half_width_y=0.222,
            half_thick_x=0.040,
            length_z=0.66,
            sleeve_len=0.58,
            sleeve_r_top=0.054,
            sleeve_r_bot=0.036,
            has_collar=True,
            collar_type="crew",
            rib_hem=True,
            seed=108,
            tilt_z=-0.02,
        ),
        dict(
            name="09_Plaid_Flannel_Shirt",
            x=0.31,
            mat_body=mat_flannel,
            style="flannel",
            half_width_y=0.220,
            half_thick_x=0.034,
            length_z=0.67,
            sleeve_len=0.58,
            sleeve_r_top=0.050,
            sleeve_r_bot=0.034,
            has_collar=True,
            collar_type="shirt",
            rib_hem=False,
            seed=109,
            tilt_z=0.01,
        ),
        dict(
            name="10_NavyCream_Varsity_Jacket",
            x=0.42,
            mat_body=mat_varsity_body,
            mat_sleeve=mat_varsity_sleeve,
            mat_rib=mat_varsity_rib,
            mat_accent=mat_varsity_sleeve,
            style="varsity",
            half_width_y=0.230,
            half_thick_x=0.046,
            length_z=0.64,
            sleeve_len=0.57,
            sleeve_r_top=0.060,
            sleeve_r_bot=0.040,
            has_collar=True,
            collar_type="crew",
            rib_hem=True,
            seed=110,
            tilt_z=-0.015,
        ),
        dict(
            name="11_Rust_Hooded_Parka",
            x=0.54,
            mat_body=mat_parka,
            mat_accent=mat_parka,
            style="parka",
            half_width_y=0.232,
            half_thick_x=0.046,
            length_z=0.68,
            sleeve_len=0.58,
            sleeve_r_top=0.058,
            sleeve_r_bot=0.042,
            has_hood=True,
            rib_hem=False,
            seed=111,
            tilt_z=0.02,
        ),
    ]

    for idx, spec in enumerate(garment_specs, start=1):
        hanger = build_wooden_hanger(
            f"Hanger_{idx:02d}",
            spec["x"],
            col_hangers,
            mat_wood,
            mat_chrome,
            tilt_z=spec.get("tilt_z", 0.0),
        )
        garment = build_hanging_garment(
            name=spec["name"],
            x_pos=spec["x"],
            col=col_clothes,
            mat_body=spec["mat_body"],
            mat_sleeve=spec.get("mat_sleeve"),
            mat_rib=spec.get("mat_rib"),
            mat_accent=spec.get("mat_accent"),
            style=spec["style"],
            half_width_y=spec.get("half_width_y", 0.225),
            half_thick_x=spec.get("half_thick_x", 0.044),
            length_z=spec.get("length_z", 0.66),
            sleeve_len=spec.get("sleeve_len", 0.58),
            sleeve_r_top=spec.get("sleeve_r_top", 0.056),
            sleeve_r_bot=spec.get("sleeve_r_bot", 0.036),
            has_hood=spec.get("has_hood", False),
            has_kangaroo=spec.get("has_kangaroo", False),
            has_drawstrings=spec.get("has_drawstrings", False),
            has_collar=spec.get("has_collar", False),
            collar_type=spec.get("collar_type", "crew"),
            baffle_count=spec.get("baffle_count", 0),
            rib_hem=spec.get("rib_hem", True),
            seed=spec.get("seed", 42),
            tilt_z=spec.get("tilt_z", 0.0),
        )
        # Keep hanger & garment neatly paired in hierarchy
        garment.parent = hanger
        garment.location = (0.0, 0.0, 0.0)
        garment.rotation_euler = (0.0, 0.0, 0.0)

    # 3. Build 12th Item: Blue Baseball Cap hanging on the right end of the chrome bar
    build_baseball_cap(col_clothes, mat_cap, mat_cap)

    # 4. Studio lighting & camera
    cam = build_studio(col_studio)

    # Configure render settings (Cycles CPU + Denoise for crisp studio quality)
    scene = bpy.context.scene
    try:
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = 48
        scene.cycles.use_denoising = True
    except TypeError:
        pass
    scene.render.resolution_x = 960
    scene.render.resolution_y = 1200
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX" if "AgX" in [
        i.identifier for i in scene.view_settings.bl_rna.properties["view_transform"].enum_items
    ] else "Filmic"

    # Save .blend file (with packed procedural textures)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT)
    print(f"SAVED_BLEND: {BLEND_OUT}")

    # Export .glb (rack + hangers + clothes, excluding studio cyclorama/lights)
    bpy.ops.object.select_all(action="DESELECT")
    for col in (col_rack, col_hangers, col_clothes):
        for o in col.objects:
            o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=GLB_OUT,
        use_selection=True,
        export_format="GLB",
        export_apply=True,
    )
    print(f"SAVED_GLB: {GLB_OUT}")

    if not os.environ.get("AURA_SKIP_RENDERS"):
        # Render 3 studio preview views (Front, Three-Quarter, Close-up of hangers/patterns)
        views = [
            ("front", (0.0, -3.55, 0.96), (0.0, 0.0, 0.90), 52.0, 960, 1150),
            ("three_quarter", (-2.15, -2.95, 1.32), (0.04, 0.0, 0.96), 48.0, 1024, 1024),
            ("closeup", (0.28, -1.65, 1.28), (0.25, 0.0, 1.20), 56.0, 1024, 768),
        ]
        for tag, loc, target, lens, rx, ry in views:
            cam.location = loc
            cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
            cam.data.lens = lens
            scene.render.resolution_x = rx
            scene.render.resolution_y = ry
            out_path = os.path.join(RENDER_DIR, f"clothes_rack_{tag}.png")
            scene.render.filepath = out_path
            bpy.ops.render.render(write_still=True)
            print(f"RENDERED: {out_path}")

    # Restore main front camera in saved .blend
    cam.location = (0.0, -3.55, 0.96)
    cam.rotation_euler = (Vector((0.0, 0.0, 0.90)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = 52.0
    scene.render.resolution_x = 960
    scene.render.resolution_y = 1150
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT)


if __name__ == "__main__":
    build_scene()
