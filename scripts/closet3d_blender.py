"""Models and rigs C.L.O.S.E.T. in Blender, measured off ui-redesign/assets/closet2d/green/idle.png.

``/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P scripts/closet3d_blender.py``

Writes closet.blend, closet.glb and two renders (idle and a rig test) to
ui-redesign/assets/closet3d/, and copies the model to public/closet3d/ for src/lib/closetGlb.js. Every measurement is in the pixels of the 1024px drawing, and the
camera is orthographic, so a front render lies on top of the 2D art. The rig is a tree of named
pivots over rigid parts: turn Neck, LidPivot, Brow, ShoulderL, ElbowL, WristL (and ...R).
"""

from __future__ import annotations

import math
import shutil
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "ui-redesign" / "assets" / "closet3d"
PUBLIC = ROOT / "public" / "closet3d"  # what the app loads


def at(px: float, py: float, depth: float = 0.0) -> Vector:
    """A drawing pixel -> world. Depth is toward the camera when negative."""
    return Vector(((px - 512) / 100, depth, (512 - py) / 100))


def linear(rgb: tuple[int, int, int]) -> tuple[float, float, float, float]:
    channel = lambda v: v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return (*(channel(c / 255) for c in rgb), 1.0)


def material(name, rgb, rough, metal=0.0, coat=0.0, glow=0.0, vertex=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = linear(rgb)
    shader.inputs["Roughness"].default_value = rough
    shader.inputs["Metallic"].default_value = metal
    shader.inputs["Coat Weight"].default_value = coat
    if glow:
        shader.inputs["Emission Color"].default_value = linear(rgb)
        shader.inputs["Emission Strength"].default_value = glow
    if vertex:
        colours = mat.node_tree.nodes.new("ShaderNodeVertexColor")
        colours.layer_name = "Col"
        mat.node_tree.links.new(colours.outputs["Color"], shader.inputs["Base Color"])
    return mat


def pivot(name, where, parent=None):
    node = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(node)
    node.location = where
    attach(node, parent)
    return node


def attach(node, parent):
    if parent:
        bpy.context.view_layer.update()
        node.parent = parent
        node.matrix_parent_inverse = parent.matrix_world.inverted()


def add(name, bm, mat, parent=None, smooth=True):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat)
    for face in mesh.polygons:
        face.use_smooth = smooth
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    attach(obj, parent)
    return obj


def ball(name, centre, radii, mat, parent=None, tilt=0.0):
    bm = bmesh.new()
    u = max(10, min(48, int(10 + max(radii) * 17)))
    bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=max(7, u * 5 // 8), radius=1)
    turn = Euler((0, tilt, 0)).to_matrix()
    for v in bm.verts:
        v.co = turn @ Vector((v.co.x * radii[0], v.co.y * radii[1], v.co.z * radii[2])) + centre
    return add(name, bm, mat, parent)


def tube(name, points, radius, mat, parent=None, taper=None, caps=True):
    """A smooth tube with round ends through the points."""
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = 1.0
    curve.bevel_resolution = 4 if radius > 0.08 else 1
    curve.resolution_u = 8 if radius > 0.08 else 3
    curve.use_fill_caps = True
    spline = curve.splines.new("BEZIER")
    spline.bezier_points.add(len(points) - 1)
    for index, (point, co) in enumerate(zip(spline.bezier_points, points)):
        point.co = co
        point.handle_left_type = point.handle_right_type = "AUTO"
        point.radius = radius if taper is None else taper[index]
    temp = bpy.data.objects.new(name + "Curve", curve)
    bpy.context.scene.collection.objects.link(temp)
    mesh = bpy.data.meshes.new_from_object(temp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(temp)
    mesh.materials.clear()
    mesh.materials.append(mat)
    for face in mesh.polygons:
        face.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    attach(obj, parent)
    ends = (0, len(points) - 1) if caps else ()
    for end in ends:
        r = radius if taper is None else taper[end]
        ball(f"{name}End{end}", points[end], (r, r, r), mat, obj)
    return obj


def ring(name, centre, major, minor, mat, parent=None, axis=Vector((0, 1, 0))):
    """A torus whose hole faces along the axis."""
    bm = bmesh.new()
    turn = Vector((0, 0, 1)).rotation_difference(axis.normalized()).to_matrix()
    around, across = (80, 16) if major > 1 else (28, 8)
    grid = []
    for i in range(around):
        a = i / around * math.tau
        row = []
        for j in range(across):
            b = j / across * math.tau
            r = major + minor * math.cos(b)
            row.append(bm.verts.new(turn @ Vector((r * math.cos(a), r * math.sin(a), minor * math.sin(b))) + centre))
        grid.append(row)
    for i in range(around):
        for j in range(across):
            bm.faces.new((grid[i][j], grid[(i + 1) % around][j], grid[(i + 1) % around][(j + 1) % across], grid[i][(j + 1) % across]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return add(name, bm, mat, parent)


def segment(name, a, b, ra, rb, mat, seam, parent):
    """One rigid length of arm or finger, with the dark seams the drawing has near each end."""
    part = tube(name, [a, a.lerp(b, 0.5), b], ra, mat, parent, taper=[ra, (ra + rb) / 2, rb])
    along = b - a
    for t in (0.18, 0.84):
        r = ra + (rb - ra) * t
        ring(f"{name}Seam{int(t * 100)}", a.lerp(b, t), r * 0.985, r * 0.075, seam, part, along)
    return part


def palm(name, lumps, mat, parent):
    """The smooth skin stretched over a few balls: wrist, heel and the root of each digit."""
    bm = bmesh.new()
    for centre, radius in lumps:
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=radius, matrix=Matrix.Translation(centre))
    result = bmesh.ops.convex_hull(bm, input=bm.verts)
    spare = {v for v in result["geom_interior"] if isinstance(v, bmesh.types.BMVert)}
    bmesh.ops.delete(bm, geom=list(spare), context="VERTS")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj = add(name, bm, mat, parent)
    soft = obj.modifiers.new("Soft", "SUBSURF")
    soft.levels = soft.render_levels = 1
    return obj


def plate(name, outline, depth, thick, mat, parent=None, bevel=0.06):
    """A cut-out of the drawing (pixel outline) wrapped onto the surface y = depth(x, z)."""
    edge = []
    corners = [at(px, py) for px, py in outline]
    for a, b in zip(corners, corners[1:] + corners[:1]):
        steps = max(1, int((b - a).length / 0.1))
        edge += [Vector((a.x, a.z)).lerp(Vector((b.x, b.z)), i / steps) for i in range(steps)]
    loop = [(i, (i + 1) % len(edge)) for i in range(len(edge))]
    xs, zs = [p.x for p in edge], [p.y for p in edge]
    inner = []
    x = min(xs)
    while x < max(xs):
        z = min(zs)
        while z < max(zs):
            if all((Vector((x, z)) - p).length > 0.07 for p in edge):
                inner.append(Vector((x, z)))
            z += 0.14
        x += 0.14
    verts, _, faces, *_ = delaunay_2d_cdt(edge + inner, loop, [list(range(len(edge)))], 1, 1e-5)
    bm = bmesh.new()
    made = [bm.verts.new((v.x, depth(v.x, v.y), v.y)) for v in verts]
    for face in faces:
        bm.faces.new([made[i] for i in face])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if sum(f.normal.y for f in bm.faces) > 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    obj = add(name, bm, mat, parent)
    solid = obj.modifiers.new("thick", "SOLIDIFY")
    solid.thickness = thick
    solid.offset = 0
    round_off = obj.modifiers.new("round", "BEVEL")
    round_off.width = min(bevel, thick * 0.45)
    round_off.segments = 3
    round_off.limit_method = "ANGLE"
    return obj


def smooth_run(x, stops):
    """A smooth curve through (x, y) stops, flat past the ends."""
    if x <= stops[0][0]:
        return stops[0][1]
    for i, ((a, low), (b, high)) in enumerate(zip(stops, stops[1:])):
        if x <= b:
            k = (x - a) / (b - a)
            before = stops[max(i - 1, 0)]
            after = stops[min(i + 2, len(stops) - 1)]
            m0 = (high - before[1]) / (b - before[0]) * (b - a)
            m1 = (after[1] - low) / (after[0] - a) * (b - a)
            return ((2 * k**3 - 3 * k**2 + 1) * low + (k**3 - 2 * k**2 + k) * m0
                    + (-2 * k**3 + 3 * k**2) * high + (k**3 - k**2) * m1)
    return stops[-1][1]


# the collar's lower edge as the drawing has it: a round tip at each shoulder, a point beside the bow
HEM = [(190, 538), (205, 562), (262, 592), (340, 624), (380, 604), (424, 556), (468, 604), (510, 626), (585, 596), (642, 564), (660, 538)]
HEM_MID, HEM_HALF = 424, 235


def collar_point(turn, v, out=0.0):
    """A point on the collar: turn goes round the neck (0 faces us), v from the neck (0) to the hem (1)."""
    px = HEM_MID + HEM_HALF * math.sin(turn)
    hem = smooth_run(px, HEM) if math.cos(turn) > 0 else smooth_run(px, [(190, 538), (424, 556), (660, 538)])
    flare = v * 0.55 + math.sin(v * math.pi / 2) * 0.45  # a short fall from the neck onto the jacket
    rx = 1.84 + (HEM_HALF / 100 - 1.84) * flare + out
    ry = 1.68 + (2.19 - 1.68) * flare + out
    top = at(HEM_MID, 494)
    low = at(HEM_MID, hem)
    return Vector((at(HEM_MID, 0).x + rx * math.sin(turn), -ry * math.cos(turn), top.z + (low.z - top.z) * v))


def collar(mat, thread, parent):
    """One piece all round the neck, so its edge stays crisp and nothing floats at the sides."""
    around, down = 128, 10
    bm = bmesh.new()
    grid = [[bm.verts.new(collar_point(i / around * math.tau - math.pi, j / down)) for j in range(down + 1)] for i in range(around)]
    for i in range(around):
        for j in range(down):
            bm.faces.new((grid[i][j], grid[i][j + 1], grid[(i + 1) % around][j + 1], grid[(i + 1) % around][j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj = add("Collar", bm, mat, parent)
    solid = obj.modifiers.new("thick", "SOLIDIFY")
    solid.thickness = 0.11
    solid.offset = 0
    round_off = obj.modifiers.new("round", "BEVEL")
    round_off.width = 0.045
    round_off.segments = 3
    round_off.limit_method = "ANGLE"
    steps = 150
    for i in range(0, steps, 2):  # stitches, set in from the hem on the collar's own surface
        if abs((i + 0.5) / steps * 2.5 - 1.25) < 0.17:
            continue  # behind the bow
        pair = [collar_point((i + k * 1.05) / steps * 2.5 - 1.25, 0.84, 0.062) for k in (0, 1)]
        tube(f"Stitch{i}", pair, 0.011, thread, parent, caps=False)


def dome(cx, cz, rx, ry, rz):
    """The front of an ellipsoid as a depth function."""
    return lambda x, z: -ry * math.sqrt(max(0.06, 1 - ((x - cx) / rx) ** 2 - ((z - cz) / rz) ** 2))


def painted_dome(name, centre, radius, bulge, mat, parent, shade):
    """A shallow dome facing the camera with colour per vertex (survives the glTF export)."""
    bm = bmesh.new()
    rings, around = 14, 48
    layer = bm.loops.layers.float_color.new("Col")
    rows = [[bm.verts.new(centre + Vector((0, -bulge, 0)))]]
    for i in range(1, rings + 1):
        t = i / rings
        rows.append([bm.verts.new(centre + Vector((radius * t * math.cos(j / around * math.tau),
                                                   -bulge * (1 - t * t),
                                                   radius * t * math.sin(j / around * math.tau)))) for j in range(around)])
    for j in range(around):
        bm.faces.new((rows[0][0], rows[1][j], rows[1][(j + 1) % around]))
        for i in range(1, rings):
            bm.faces.new((rows[i][j], rows[i + 1][j], rows[i + 1][(j + 1) % around], rows[i][(j + 1) % around]))
    for face in bm.faces:
        for corner in face.loops:
            rel = corner.vert.co - centre
            corner[layer] = linear(shade(math.hypot(rel.x, rel.z) / radius, math.atan2(rel.z, rel.x)))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return add(name, bm, mat, parent)


def iris_colour(t, angle):
    stops = [(0.0, (60, 22, 6)), (0.55, (120, 52, 12)), (0.68, (205, 120, 40)), (0.86, (150, 72, 20)), (0.95, (70, 30, 10)), (1.0, (45, 20, 8))]
    for (a, low), (b, high) in zip(stops, stops[1:]):
        if t <= b:
            k = (t - a) / (b - a)
            grain = 1 + 0.16 * math.sin(angle * 47) * math.sin(angle * 19 + 2) if 0.55 < t < 0.9 else 1
            lower = 1 + 0.25 * max(0, -math.sin(angle)) * t
            return tuple(min(255, int((l + (h - l) * k) * grain * lower)) for l, h in zip(low, high))
    return stops[-1][1]


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    porcelain = material("Porcelain", (240, 210, 190), 0.46, coat=0.2)
    gold = material("Gold", (234, 170, 86), 0.34, metal=1.0, coat=0.15)
    seam = material("GoldSeam", (112, 70, 30), 0.45, metal=1.0)
    wine = material("Burgundy", (122, 2, 16), 0.82)
    wine.node_tree.nodes["Principled BSDF"].inputs["Specular IOR Level"].default_value = 0.18
    cream = material("Collar", (246, 213, 188), 0.55, coat=0.08)
    stitch = material("Stitch", (196, 136, 96), 0.7)
    satin = material("Satin", (34, 24, 24), 0.36, coat=0.1)
    white = material("Sclera", (232, 217, 206), 0.12, coat=1.0)
    black = material("Pupil", (12, 6, 4), 0.08, coat=1.0)
    spark = material("Glint", (255, 255, 255), 0.1, glow=2.5)
    iris = material("Iris", (150, 72, 20), 0.1, coat=1.0, vertex=True)

    root = pivot("Closet", Vector((0, 0, 0)))
    body = pivot("Body", at(416, 700), root)
    ball("Torso", at(416, 702), (2.37, 2.0, 2.14), wine, body)

    # collar and shirt front
    trunk = dome((416 - 512) / 100, (512 - 702) / 100, 2.37, 2.0, 2.14)
    collar(cream, stitch, body)
    front = lambda x, z: min(trunk(x, z), -0.35) - 0.1
    plate("Shirt", [(338, 560), (545, 560), (574, 645), (520, 728), (456, 816), (398, 730), (345, 650)], front, 0.1, cream, body)

    def laid(name, run, lift, radius, mat, step=1):
        """A line of thread or a pressed seam lying on the shirt front."""
        points = [at(px, py) for px, py in run]
        dense = [a.lerp(b, i / 14) for a, b in zip(points, points[1:]) for i in range(14)] + points[-1:]
        for i in range(0, len(dense) - 1, 3 if step == 1 else step):
            end = dense[min(i + (1 if step == 1 else step), len(dense) - 1)]
            pair = [Vector((p.x, front(p.x, p.z) - lift, p.z)) for p in (dense[i], end)]
            tube(f"{name}{i}", pair, radius, mat, body, caps=False)

    laid("StitchV", [(356, 645), (404, 724), (456, 796), (512, 724), (562, 648)], 0.065, 0.011, stitch)
    for side, run in (("L", [(415, 618), (432, 690), (454, 786)]), ("R", [(497, 618), (478, 690), (456, 786)])):
        laid(f"Placket{side}", run, 0.052, 0.011, stitch, step=2)

    # bow tie: two full wings pinched into a wrapped band
    tie = lambda lift: (lambda x, z: -2.43 - lift)
    plate("BowL", [(337, 556), (343, 543), (356, 542), (390, 557), (418, 567), (418, 592), (390, 604), (358, 627), (344, 626), (337, 612), (341, 584)], tie(0), 0.4, satin, body, 0.18)
    plate("BowR", [(438, 567), (466, 556), (510, 541), (524, 542), (531, 555), (527, 584), (532, 612), (525, 625), (509, 624), (466, 604), (438, 592)], tie(0), 0.4, satin, body, 0.18)
    plate("Knot", [(414, 564), (420, 560), (436, 560), (442, 564), (440, 579), (442, 595), (436, 599), (420, 599), (414, 595), (416, 579)], tie(0.17), 0.36, satin, body, 0.1)
    for i, run in enumerate(([(414, 573), (392, 568), (370, 559)], [(414, 587), (392, 592), (370, 606)], [(442, 573), (464, 567), (490, 558)], [(442, 587), (464, 593), (490, 607)])):
        tube(f"Crease{i}", [at(px, py, -2.615) for px, py in run], 0.02, satin, body, taper=[0.03, 0.018, 0.002], caps=False)

    # head
    neck = pivot("Neck", at(425, 520), root)
    ball("Head", at(425, 338), (2.4, 2.2, 2.26), porcelain, neck)
    eye = at(437, 366, -1.93)
    ring("Socket", at(437, 366, -2.02), 1.27, 0.2, gold, neck)
    ring("SocketLip", at(437, 366, -2.2), 1.15, 0.055, gold, neck)
    ball("Eyeball", eye, (1.13, 0.54, 1.13), white, neck)
    look = pivot("Look", eye, neck)
    painted_dome("IrisDisc", at(449, 358, -2.43), 0.69, 0.13, iris, look, iris_colour)
    ball("PupilDisc", at(449, 356, -2.55), (0.41, 0.05, 0.41), black, look)
    ball("GlintBig", at(474, 338, -2.62), (0.12, 0.03, 0.11), spark, look)
    ball("GlintSmall", at(428, 378, -2.6), (0.035, 0.02, 0.035), spark, look)

    lid_pivot = pivot("LidPivot", eye, neck)
    radii = Vector((1.17, 0.74, 1.17))
    slope, rise = 0.325, 0.40  # the lid's edge in the drawing, relative to the eye's middle
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=72, v_segments=56, radius=1)
    for v in bm.verts:
        v.co = Vector((v.co.x * radii.x, v.co.y * radii.y, v.co.z * radii.z))
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, rise),
                           plane_no=(-slope, 0, 1), clear_inner=True)
    rim = sorted((v.co.copy() for v in bm.verts if abs(v.co.z - rise - slope * v.co.x) < 1e-4 and v.co.y < -0.02), key=lambda c: c.x)
    for v in bm.verts:
        v.co += eye
    add("Lid", bm, gold, lid_pivot)
    lip = [c + eye for c in rim[::3]] + [rim[-1] + eye]
    tube("LidEdge", lip, 0.055, gold, lid_pivot)
    tube("LidShadow", [p + Vector((0, 0.02, -0.075)) for p in lip], 0.022, seam, lid_pivot)

    brow = pivot("Brow", at(437, 170, -1.75), neck)
    tube("BrowArch", [at(304, 214, -1.62), at(346, 181, -1.84), at(425, 156, -1.98), at(505, 158, -1.9), at(572, 188, -1.6)],
         0.17, gold, brow, taper=[0.15, 0.17, 0.175, 0.17, 0.15])

    # arms: shoulder -> elbow -> wrist -> hand, each a pivot
    # His arms are tentacles: the browser grows them from these pivots (src/lib/closetGlb.js), so only
    # the sockets they come out of and the hands they end in are modelled here.
    def arm(side, shoulder, elbow, wrist, radius):
        out = (elbow - shoulder).normalized()
        ring(f"Socket{side}", shoulder - out * 0.03, radius * 1.02, radius * 0.22, gold, body, out)
        top = pivot(f"Shoulder{side}", shoulder, body)
        mid = pivot(f"Elbow{side}", elbow, top)
        end = pivot(f"Wrist{side}", wrist, mid)
        return end

    def finger(name, joints, radius, hand):
        parent = hand
        for i, (a, b) in enumerate(zip(joints, joints[1:])):
            parent = pivot(f"{name}{i}", a, parent)
            r = radius * (1 - 0.09 * i)
            tube(f"{name}Bone{i}", [a, b], r, gold, parent, taper=[r, r * 0.9])
            if i:
                ring(f"{name}Joint{i}", a, r * 0.96, r * 0.09, seam, parent, b - a)

    def hand_of(side, shoulder, elbow, wrist, radius, bulk, digits):
        """A shaped palm, a thumb and three fingers."""
        end = arm(side, shoulder, elbow, wrist, radius)
        roots = [(run[0], r * 1.2) for _, run, r in digits]
        knuckles = sum((p for p, _ in roots[:3]), Vector()) / 3
        ring(f"Cuff{side}", wrist, bulk * 0.92, bulk * 0.2, gold, end, knuckles - wrist)
        palm(f"Palm{side}", [(wrist, bulk), (wrist.lerp(knuckles, 0.55), bulk * 1.12), *roots], gold, end)
        for name, run, r in digits:
            finger(name + side, run, r, end)
        return end

    def digit_runs(rows):
        return [(name, [at(*p) for p in run], r) for name, run, r in rows]

    # in the order Index, Middle, Ring, Thumb
    hand_of("L", at(205, 588, -0.9), at(104, 748, -1.6), at(270, 712, -2.4), 0.33, 0.25, digit_runs((
        ("Index", [(346, 662, -2.66), (385, 640, -2.76), (418, 626, -2.74), (448, 614, -2.68)], 0.14),
        ("Middle", [(362, 689, -2.7), (398, 672, -2.82), (428, 663, -2.8), (457, 655, -2.74)], 0.14),
        ("Ring", [(356, 714, -2.62), (389, 702, -2.74), (418, 692, -2.72), (443, 683, -2.66)], 0.132),
        ("Thumb", [(296, 672, -2.58), (303, 640, -2.76), (329, 613, -2.72)], 0.16))))

    hand = hand_of("R", at(646, 612, -0.7), at(704, 672, -1.05), at(738, 530, -1.2), 0.31, 0.23, digit_runs((
        ("Index", [(800, 466, -1.38), (843, 455, -1.5), (872, 479, -1.45), (885, 512, -1.3)], 0.135),
        ("Middle", [(818, 484, -1.1), (855, 477, -1.14), (881, 498, -1.11), (891, 522, -1.09)], 0.13),
        ("Ring", [(815, 504, -0.9), (846, 501, -0.9), (869, 515, -0.92)], 0.12),
        ("Thumb", [(776, 520, -1.38), (815, 530, -1.46), (847, 533, -1.4), (872, 523, -1.3)], 0.15))))

    hanger = pivot("Hanger", at(882, 538, -1.22), hand)
    ring("HangerEye", at(882, 538, -1.22), 0.17, 0.052, gold, hanger, Vector((0.15, 1, 0)))
    tube("HangerNeck", [at(882, 556, -1.22), at(883, 580, -1.22)], 0.075, gold, hanger)
    plate("HangerBar", [(884, 574), (902, 584), (988, 640), (996, 652), (992, 663), (980, 664), (884, 612), (788, 664), (775, 663), (771, 652), (780, 640), (868, 584)],
          lambda x, z: -1.22, 0.2, gold, hanger, 0.08)


def weld():
    """Joins the rigid meshes that hang from each pivot, so the browser draws one per moving part."""
    bpy.context.view_layer.update()
    groups = {}
    for obj in [o for o in bpy.data.objects if o.type == "MESH"]:
        for mod in list(obj.modifiers):
            bpy.context.view_layer.objects.active = obj
            bpy.ops.object.modifier_apply(modifier=mod.name)
        owner = obj.parent
        while owner.type != "EMPTY":
            owner = owner.parent
        groups.setdefault(owner.name, []).append(obj)
    for name, parts in groups.items():
        for obj in parts:
            world = obj.matrix_world.copy()
            obj.parent = None
            obj.matrix_world = world
        bpy.ops.object.select_all(action="DESELECT")
        for obj in parts:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = parts[0]
        if len(parts) > 1:
            bpy.ops.object.join()
        parts[0].name = f"{name}Mesh"
        attach(parts[0], bpy.data.objects[name])


def shade(pivots=("Body", "Neck"), rays=28, reach=0.75, strength=0.6):
    """Bakes contact shadow into vertex colours (under the collar and bow, round the sockets), which
    the browser's lights can't work out for themselves."""
    bpy.context.view_layer.update()
    verts, faces = [], []
    meshes = [bpy.data.objects[f"{name}Mesh"] for name in pivots]
    for obj in meshes:
        base = len(verts)
        verts += [obj.matrix_world @ v.co for v in obj.data.vertices]
        # thread lies on the cloth without shading it (its shade would blot the shirt's wide triangles)
        faces += [[base + i for i in f.vertices] for f in obj.data.polygons if obj.data.materials[f.material_index].name != "Stitch"]
    tree = BVHTree.FromPolygons(verts, faces)
    golden = math.pi * (3 - math.sqrt(5))
    dome_ = [Vector((math.cos(i * golden) * math.sqrt(1 - z * z), math.sin(i * golden) * math.sqrt(1 - z * z), z))
             for i in range(rays) for z in [(i + 0.5) / rays]]
    for obj in meshes:
        turn = obj.matrix_world.to_3x3().inverted().transposed()
        colours = obj.data.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
        for v in obj.data.vertices:
            normal = (turn @ v.normal).normalized()
            to = Vector((0, 0, 1)).rotation_difference(normal)
            start = obj.matrix_world @ v.co + normal * 0.012
            hit = 0.0
            for ray in dome_:
                far = tree.ray_cast(start, to @ ray, reach)[3]
                if far is not None:
                    hit += 1 - far / reach
            light = max(0.35, 1 - strength * min(1.0, hit / rays * 1.8))
            colours.data[v.index].color = (light, light * (0.97 + 0.03 * light), light * (0.95 + 0.05 * light), 1)
        obj.data.color_attributes.active_color = colours


def stage():
    scene = bpy.context.scene
    camera = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = 10.24
    camera.location = (0, -20, 0)
    camera.rotation_euler = (math.pi / 2, 0, 0)
    scene.collection.objects.link(camera)
    scene.camera = camera
    world = bpy.data.worlds.new("Room")
    world.use_nodes = True
    nodes, links = world.node_tree.nodes, world.node_tree.links
    where = nodes.new("ShaderNodeTexCoord")
    split = nodes.new("ShaderNodeSeparateXYZ")
    ramp = nodes.new("ShaderNodeValToRGB")
    lift = nodes.new("ShaderNodeMapRange")
    lift.inputs["From Min"].default_value = -1
    links.new(where.outputs["Generated"], split.inputs[0])
    links.new(split.outputs["Z"], lift.inputs["Value"])
    links.new(lift.outputs["Result"], ramp.inputs["Fac"])
    stops = ramp.color_ramp.elements
    stops[0].position, stops[0].color = 0.2, linear((120, 66, 46))
    stops[1].position, stops[1].color = 0.95, linear((255, 240, 220))
    middle = stops.new(0.55)
    middle.color = linear((190, 150, 124))
    links.new(ramp.outputs["Color"], nodes["Background"].inputs["Color"])
    nodes["Background"].inputs["Strength"].default_value = 0.95
    scene.world = world
    for name, where_, power, size, colour in (("Key", (-6, -9, 8), 820, 8, (1.0, 0.95, 0.88)), ("Fill", (9, -8, 0), 260, 7, (1.0, 0.9, 0.82)),
                                              ("Rim", (7, 4, 5), 700, 3, (1.0, 0.82, 0.62)), ("Under", (-2, -7, -8), 120, 5, (1.0, 0.75, 0.55))):
        light = bpy.data.lights.new(name, "AREA")
        light.energy, light.size, light.color = power, size, colour
        node = bpy.data.objects.new(name, light)
        node.location = where_
        node.rotation_euler = (-Vector(where_)).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(node)
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 96
    scene.cycles.use_denoising = True
    scene.render.film_transparent = True
    scene.render.resolution_x = scene.render.resolution_y = 1024
    scene.view_settings.view_transform = "Standard"
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"


def render(name):
    bpy.context.scene.render.filepath = str(OUT / f"{name}.png")
    bpy.ops.render.render(write_still=True)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    build()
    weld()
    shade()
    for obj in bpy.data.objects:  # joining forgets which colours are in use: say so, or the iris goes grey
        if obj.type == "MESH" and "Col" in obj.data.color_attributes:
            obj.data.color_attributes.active_color = obj.data.color_attributes["Col"]
            obj.data.color_attributes.render_color_index = obj.data.color_attributes.find("Col")
    stage()
    render("idle")
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT / "closet.blend"))
    bpy.ops.export_scene.gltf(filepath=str(OUT / "closet.glb"), export_format="GLB", export_apply=True,
                              export_cameras=False, export_lights=False, export_vertex_color="ACTIVE")
    PUBLIC.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(OUT / "closet.glb", PUBLIC / "closet.glb")
    # rig test: head turned, lid shut further, brow up, free arm swung out, hanger arm raised
    pose = {"Neck": (0, 0.1, 0.42), "LidPivot": (0.45, 0, 0), "ShoulderL": (0, 0.55, 0), "ElbowL": (0, 0.35, 0), "ShoulderR": (0, -0.3, 0)}
    for name, turn in pose.items():
        bpy.data.objects[name].rotation_euler = turn
    bpy.data.objects["Brow"].location.z += 0.22
    render("rig-test")
    print("parts", len([o for o in bpy.data.objects if o.type == "MESH"]), "glb", (OUT / "closet.glb").stat().st_size // 1024, "KB")


main()
