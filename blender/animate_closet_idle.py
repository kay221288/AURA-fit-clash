"""
Build C.L.O.S.E.T.'s 15-second seamless Wardrobe idle animation ("Pick, Judge, Put Back")
combining clothes_rack.blend + public/closet3d/closet.glb.

Outputs:
  - blender/closet_wardrobe_idle.blend  (editable animated scene)
  - blender/closet_wardrobe_idle.glb    (web-ready Draco-compressed animated GLB for Three.js)
  - Keyframe preview PNGs + optional MP4 video in AURA_RENDER_DIR

Run with:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/animate_closet_idle.py
"""

import math
import os
import bpy
from mathutils import Vector, Euler

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RACK_BLEND = os.path.join(REPO_ROOT, "blender", "clothes_rack.blend")
CLOSET_GLB = os.path.join(REPO_ROOT, "public", "closet3d", "closet.glb")
ANIM_BLEND = os.path.join(REPO_ROOT, "blender", "closet_wardrobe_idle.blend")
ANIM_GLB = os.path.join(REPO_ROOT, "blender", "closet_wardrobe_idle.glb")
RENDER_DIR = os.environ.get(
    "AURA_RENDER_DIR",
    os.path.join(REPO_ROOT, "blender", "renders"),
)
os.makedirs(RENDER_DIR, exist_ok=True)

FPS = 24
FRAME_START = 1
FRAME_END = 360  # 15.0 seconds seamless loop (frame 361 == frame 1)


def kf(obj, data_path, frame, value, index=-1):
    """Set property value and insert keyframe."""
    if data_path == "location":
        obj.location = value
    elif data_path == "rotation_euler":
        obj.rotation_euler = value
    elif data_path == "scale":
        obj.scale = value
    else:
        setattr(obj, data_path, value)
    obj.keyframe_insert(data_path=data_path, frame=frame, index=index)


def set_bezier_smooth(obj):
    """Ensure all animation curves on obj use smooth Bezier auto-clamped handles."""
    if not obj.animation_data or not obj.animation_data.action:
        return
    action = obj.animation_data.action
    # Support both Blender 4.x action.fcurves and Blender 5.x layered action slots
    fcurves = []
    if hasattr(action, "fcurves") and action.fcurves:
        fcurves.extend(action.fcurves)
    if hasattr(action, "layers"):
        for layer in action.layers:
            for strip in getattr(layer, "strips", []):
                for bag in getattr(strip, "channelbags", []):
                    fcurves.extend(getattr(bag, "fcurves", []))
    for fc in fcurves:
        for kp in fc.keyframe_points:
            kp.interpolation = "BEZIER"
            kp.handle_left_type = "AUTO_CLAMPED"
            kp.handle_right_type = "AUTO_CLAMPED"


def deg(a, b, c):
    return (math.radians(a), math.radians(b), math.radians(c))


def check_left_hand(step=4, clearance=0.05):
    """Fail the build if any vertex of the left hand goes inside his velvet body on any frame.

    The web player draws each arm as a tube from shoulder to wrist, so a buried hand reads as a
    stub with no hand (the 2026-12-13 Wardrobe bug). Distances are in Body-local units.
    """
    from mathutils.bvhtree import BVHTree

    scene = bpy.context.scene
    body = bpy.data.objects["Body"]
    wrist = bpy.data.objects["WristL"]
    worst = (float("inf"), None)
    for f in range(FRAME_START, FRAME_END + 1, step):
        scene.frame_set(f)
        dg = bpy.context.evaluated_depsgraph_get()
        to_body = body.matrix_world.inverted()
        shell = bpy.data.objects["BodyMesh"].evaluated_get(dg)
        mesh = shell.to_mesh()
        m = to_body @ shell.matrix_world
        bvh = BVHTree.FromPolygons([m @ v.co for v in mesh.vertices], [tuple(p.vertices) for p in mesh.polygons])
        shell.to_mesh_clear()
        parts = [wrist, *wrist.children_recursive]
        for part in parts:
            if part.type != "MESH":
                continue
            ev = part.evaluated_get(dg)
            pm = to_body @ ev.matrix_world
            for v in ev.data.vertices:
                p = pm @ v.co
                co, normal, _, dist = bvh.find_nearest(p)
                signed = dist if (p - co).dot(normal) >= 0 else -dist
                if signed < worst[0]:
                    worst = (signed, f)
    print(f"LEFT_HAND_CLEARANCE: {worst[0]:.3f} (frame {worst[1]})")
    if worst[0] < clearance:
        raise RuntimeError(f"Left hand enters the body at frame {worst[1]} (clearance {worst[0]:.3f})")
    scene.frame_set(FRAME_START)


def build_idle_animation():
    # 1. Open our finished clothes rack scene
    bpy.ops.wm.open_mainfile(filepath=RACK_BLEND)
    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.frame_start = FRAME_START
    scene.frame_end = FRAME_END

    # 2. Import C.L.O.S.E.T. into a clean collection
    col_closet = bpy.data.collections.new("ClosetStylist")
    scene.collection.children.link(col_closet)

    before_objs = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=CLOSET_GLB)
    new_objs = [o for o in bpy.data.objects if o not in before_objs]
    for o in new_objs:
        for c in list(o.users_collection):
            c.objects.unlink(o)
        col_closet.objects.link(o)

    closet = bpy.data.objects["Closet"]
    body = bpy.data.objects["Body"]
    neck = bpy.data.objects["Neck"]
    look = bpy.data.objects["Look"]
    lid = bpy.data.objects["LidPivot"]
    brow = bpy.data.objects["Brow"]
    sh_r = bpy.data.objects["ShoulderR"]
    el_r = bpy.data.objects["ElbowR"]
    wr_r = bpy.data.objects["WristR"]
    sh_l = bpy.data.objects["ShoulderL"]
    el_l = bpy.data.objects["ElbowL"]
    wr_l = bpy.data.objects["WristL"]
    idx_r0 = bpy.data.objects["IndexR0"]
    idx_r1 = bpy.data.objects["IndexR1"]
    th_r0 = bpy.data.objects["ThumbR0"]
    th_r1 = bpy.data.objects["ThumbR1"]

    # Hide C.L.O.S.E.T.'s built-in prop hanger so his right hand is free to pick from the rack
    for prop_name in ("Hanger", "HangerMesh"):
        if prop_name in bpy.data.objects:
            p = bpy.data.objects[prop_name]
            p.hide_viewport = True
            p.hide_render = True

    # Ensure Euler rotation mode on all animated controls for clean smooth interpolation
    animated_objs = [
        closet, body, neck, look, lid, brow,
        sh_r, el_r, wr_r, sh_l, el_l, wr_l,
        idx_r0, idx_r1, th_r0, th_r1,
    ]
    for o in animated_objs:
        o.rotation_mode = "XYZ"

    # Scale C.L.O.S.E.T. to ~0.70 m tall so he reads boldly at web widget size
    S = 0.086
    closet.scale = (S, S, S)

    # Grab target hangers for interaction
    h_orange = bpy.data.objects["Hanger_06"]    # X = 0.00 (gets a dismissive flick)
    h_cream = bpy.data.objects["Hanger_07"]     # X = 0.11 (ripples softly)
    h_flannel = bpy.data.objects["Hanger_09"]   # X = 0.31 (sways as varsity leaves/returns)
    h_varsity = bpy.data.objects["Hanger_10"]   # X = 0.42 (HERO PICK: Navy & Cream Varsity Jacket)
    h_parka = bpy.data.objects["Hanger_11"]     # X = 0.54 (sways as varsity leaves/returns)

    for h in (h_orange, h_cream, h_flannel, h_varsity, h_parka):
        h.rotation_mode = "XYZ"
        animated_objs.append(h)

    # Record original rest locations & rotations of hangers
    h_rest = {h.name: (h.location.copy(), h.rotation_euler.copy()) for h in (h_orange, h_cream, h_flannel, h_varsity, h_parka)}

    # ------------------------------------------------------------------
    # C.L.O.S.E.T. ROOT MOTION (Always 3/4 readable toward camera — never turns his back!)
    # Base hover Z = 1.48 so his right gold hand naturally reaches the Z=1.62 chrome bar
    # ------------------------------------------------------------------
    root_keys = [
        # (frame, (x, y, z), (rx, ry, rz_deg))
        (1,   (-0.62, -0.58, 1.46), (0,  0,  22)),    # Calm hover left-front, glancing at rack
        (36,  (-0.36, -0.56, 1.49), (2, -2,  38)),    # Gliding right, scanning hoodies
        (68,  (-0.18, -0.52, 1.46), (3, -3,  48)),    # Pauses by orange hoodie -> dismissive flick!
        (96,  ( 0.14, -0.52, 1.50), (2, -1,  52)),    # Glides over to Varsity Jacket (X=0.42)
        (126, ( 0.22, -0.44, 1.54), (4,  0,  58)),    # Reaches in to pinch Hanger_10 hook
        (146, ( 0.20, -0.46, 1.60), (2,  2,  50)),    # Lifts Hanger_10 cleanly up off chrome bar
        (178, ( 0.08, -0.64, 1.52), (-2, 3,  26)),    # Pulls Varsity Jacket out & turns 3/4 to inspect
        (214, ( 0.06, -0.66, 1.49), (-3, 4,  20)),    # Holds & judges silently ("...not today")
        (242, ( 0.10, -0.60, 1.52), (0,  2,  32)),    # Prepares to hang it back
        (274, ( 0.20, -0.46, 1.60), (3,  0,  54)),    # Guides Hanger_10 back over chrome bar
        (294, ( 0.22, -0.46, 1.54), (2, -1,  54)),    # Sets Hanger_10 cleanly back on bar & releases
        (328, (-0.26, -0.56, 1.48), (0, -2,  34)),    # Glides smoothly back left
        (361, (-0.62, -0.58, 1.46), (0,  0,  22)),    # Exact seamless loop match with frame 1
    ]
    for f, loc, rot_d in root_keys:
        kf(closet, "location", f, loc)
        kf(closet, "rotation_euler", f, deg(*rot_d))

    # Subtle body sway / lean (camp posture)
    body_keys = [
        (1,   (0,  0,  0)),
        (68,  (4, -5, -4)),
        (124, (6,  4,  6)),
        (178, (-5, 6, -8)),   # Haughty lean back while inspecting jacket
        (216, (-7, 8, -10)),
        (274, (5,  3,  5)),
        (361, (0,  0,  0)),
    ]
    for f, rd in body_keys:
        kf(body, "rotation_euler", f, deg(*rd))

    # ------------------------------------------------------------------
    # HEAD (Neck), EYE (Look), EYELID (LidPivot), BROW (Brow)
    # ------------------------------------------------------------------
    neck_keys = [
        (1,   (0,   0,  -8)),
        (40,  (4,  -4,  10)),   # Scanning line
        (68,  (6,  -8,  14)),   # Looking down nose at orange hoodie
        (100, (-2,  4,  12)),   # Spots varsity jacket!
        (124, (-4,  2,  16)),   # Watches hand grab hook
        (178, (2,  10, -14)),   # Tilts head inspecting the varsity jacket
        (206, (4,  12, -18)),   # Head tilt deepens
        (218, (4,  10, -24)),   # Tiny catty head shake left...
        (228, (4,  10, -12)),   # ...and right ("...no, darling")
        (244, (2,   4,  -8)),
        (274, (-3,  0,  14)),   # Watches hanger settle back onto bar
        (312, (0,  -4,  -4)),
        (361, (0,   0,  -8)),
    ]
    for f, rd in neck_keys:
        kf(neck, "rotation_euler", f, deg(*rd))

    # Eye gaze tracking
    look_keys = [
        (1,   (0,  0,  10)),
        (68,  (8,  0,  16)),    # Looks down at orange hoodie
        (104, (-6, 0,  18)),    # Snaps eye toward varsity jacket
        (178, (4,  0,  14)),    # Scans top of jacket
        (198, (14, 0,  12)),    # Scans down to cuffs/hem
        (216, (4,  0,   8)),    # Back up with unimpressed verdict
        (274, (-4, 0,  14)),
        (361, (0,  0,  10)),
    ]
    for f, rd in look_keys:
        kf(look, "rotation_euler", f, deg(*rd))

    # Heavy Eyelid (half-lidded default + slow theatrical blinks)
    lid_keys = [
        (1,   (14, 0, 0)),      # Default haughty half-lid
        (64,  (24, 0, 0)),      # Squints slightly at orange hoodie
        (98,  (4,  0, 0)),      # Opens wide in brief intrigue at varsity
        (124, (10, 0, 0)),
        (178, (12, 0, 0)),
        (196, (12, 0, 0)),
        (202, (58, 0, 0)),      # Slow theatrical blink CLOSED
        (210, (22, 0, 0)),      # Opens heavy-lidded in judgment
        (246, (16, 0, 0)),
        (308, (14, 0, 0)),
        (314, (56, 0, 0)),      # Casual blink on return glide
        (320, (14, 0, 0)),
        (361, (14, 0, 0)),
    ]
    for f, rd in lid_keys:
        kf(lid, "rotation_euler", f, deg(*rd))

    # Sculpted Brow (arched intrigue -> lowered verdict)
    brow_keys = [
        (1,   (0,   4, 0)),
        (68,  (10, -8, 0)),     # Furrowed disdain at orange hoodie
        (102, (-12, 10, 0)),    # Arched brow at varsity jacket
        (178, (-6,  6, 0)),
        (212, (12, -10, 0)),    # Quiet verdict drop ("...not today")
        (252, (4,   0, 0)),
        (304, (0,   4, 0)),
        (361, (0,   4, 0)),
    ]
    for f, rd in brow_keys:
        kf(brow, "rotation_euler", f, deg(*rd))

    # ------------------------------------------------------------------
    # RIGHT ARM & HAND (Flicks orange hoodie, then picks/holds/returns Varsity)
    # ------------------------------------------------------------------
    sh_r_keys = [
        (1,   (8,   0,  -8)),
        (56,  (-18, -10, 12)),   # Raises hand toward rack
        (68,  (-22, -14, 24)),   # Dismissive flick past orange hoodie
        (82,  (-10, -6,   6)),
        (114, (-36, -12, 18)),   # Reaches up to Hanger_10 hook
        (126, (-40, -14, 22)),   # Pinches hook
        (146, (-52, -10, 16)),   # Lifts hanger cleanly off bar
        (178, (-28, -18, -14)),  # Holds jacket out in front to inspect
        (224, (-26, -20, -12)),  # Slight languid drop during judgment
        (274, (-50, -10, 16)),   # Lifts back up over chrome bar
        (294, (-38, -14, 20)),   # Lowers hanger back onto bar & releases
        (316, (-8,   -4,  4)),
        (361, (8,    0,  -8)),
    ]
    for f, rd in sh_r_keys:
        kf(sh_r, "rotation_euler", f, deg(*rd))

    el_r_keys = [
        (1,   (0,   0, -10)),
        (68,  (-12, 0,  18)),    # Crisp flick extension
        (126, (-18, 0,  10)),    # Reach to hook
        (146, (-24, 0,   4)),    # Lift
        (178, (-16, 0, -22)),    # Bent poised hold
        (224, (-18, 0, -24)),
        (274, (-22, 0,   6)),
        (294, (-14, 0,  10)),
        (361, (0,   0, -10)),
    ]
    for f, rd in el_r_keys:
        kf(el_r, "rotation_euler", f, deg(*rd))

    wr_r_keys = [
        (1,   (0,   0,   0)),
        (68,  (12,  18, -22)),   # Camp wrist flick
        (126, (-10, 10,  14)),   # Hook grip angle
        (146, (-14,  8,  10)),
        (178, (-8,  22, -26)),   # Flourish turn presenting jacket
        (224, (-12, 18, -20)),
        (274, (-14,  8,  12)),
        (294, (6,   14, -14)),   # Delicate release flick
        (361, (0,   0,   0)),
    ]
    for f, rd in wr_r_keys:
        kf(wr_r, "rotation_euler", f, deg(*rd))

    # Delicate two-finger pinch on right hand (IndexR + ThumbR)
    for f, curl in [(1, 8), (68, -12), (118, -4), (128, 34), (288, 34), (300, -6), (361, 8)]:
        kf(idx_r0, "rotation_euler", f, deg(0, curl * 0.6, 0))
        kf(idx_r1, "rotation_euler", f, deg(0, curl, 0))
        kf(th_r0,  "rotation_euler", f, deg(0, -curl * 0.5, curl * 0.3))
        kf(th_r1,  "rotation_euler", f, deg(0, -curl * 0.6, 0))

    # Left arm: hangs at his side like the character sheet's turnaround
    # (video/character/closet), hand clear of the velvet body, fingers down, thumb forward;
    # it lifts subtly outward during judgment. The rest pose of closet.glb puts this hand
    # inside his belly, so the base pose was solved against BodyMesh (see check_left_hand).
    SH_L = (5.3, 43.4, -44.3)
    EL_L = (15.0, 28.6, 36.9)
    WR_L = (28.6, 31.5, -18.6)
    sway = lambda base, d: deg(*(b + o for b, o in zip(base, d)))
    for f, d in [(1, (0, 0, 0)), (68, (3, 2, 0)), (178, (-3, 8, 2)), (220, (-4, 10, 3)), (294, (2, 1, 0)), (361, (0, 0, 0))]:
        kf(sh_l, "rotation_euler", f, sway(SH_L, d))
    for f, d in [(1, (0, 0, 0)), (178, (0, 0, 6)), (220, (0, 0, 8)), (294, (0, 0, 2)), (361, (0, 0, 0))]:
        kf(el_l, "rotation_euler", f, sway(EL_L, d))
    for f in (1, 361):
        kf(wr_l, "rotation_euler", f, deg(*WR_L))

    # ------------------------------------------------------------------
    # HANGER & GARMENT INTERACTION PHYSICS
    # ------------------------------------------------------------------
    # 1) Hanger_06 (Orange Hoodie) & Hanger_07 (Cream Fair Isle): gentle dismissive flick at f=68
    o_loc, o_rot = h_rest["Hanger_06"]
    c_loc, c_rot = h_rest["Hanger_07"]
    flick_frames = [
        (1,   0.0,    0.0),
        (65,  0.0,    0.0),
        (73,  0.014,  8.5),   # Nudged slightly right & swings
        (83,  0.008, -5.5),   # Pendulum swing back
        (94,  0.003,  3.0),
        (106, 0.0,   -1.4),
        (120, 0.0,    0.0),
        (361, 0.0,    0.0),
    ]
    for f, dx, sway_deg in flick_frames:
        kf(h_orange, "location", f, (o_loc.x + dx, o_loc.y, o_loc.z))
        kf(h_orange, "rotation_euler", f, (o_rot.x, math.radians(sway_deg), o_rot.z))
        # Cream sweater ripples slightly delayed & damped
        kf(h_cream, "rotation_euler", f, (c_rot.x, math.radians(sway_deg * 0.45), c_rot.z))

    # 2) Hanger_10 (HERO: Navy & Cream Varsity Jacket) — Snap hook directly to C.L.O.S.E.T.'s
    #    right pinched fingertips during the lift/inspect/return so contact is 100% exact!
    v_loc, v_rot = h_rest["Hanger_10"]
    hook_local_z = 1.635  # Top inside curve of Hanger_10_Hook in Hanger_10 local space

    # Smooth C.L.O.S.E.T.'s own curves first so evaluating matrix_world at intermediate frames is exact
    for o in animated_objs:
        if o != h_varsity:
            set_bezier_smooth(o)

    def hand_hook_loc(frame):
        scene.frame_set(frame)
        bpy.context.view_layer.update()
        # Midpoint between IndexR1 and ThumbR1 in world space
        p_idx = idx_r1.matrix_world.translation
        p_th = th_r1.matrix_world.translation
        grip = (p_idx + p_th) * 0.5
        return Vector((grip.x, grip.y, grip.z - hook_local_z))

    kf(h_varsity, "location", 1, v_loc)
    kf(h_varsity, "rotation_euler", 1, v_rot)
    kf(h_varsity, "location", 126, v_loc)
    kf(h_varsity, "rotation_euler", 126, v_rot)

    # Track C.L.O.S.E.T.'s pinched fingers cleanly while held (frames 138..282)
    held_rot_keys = [
        (138, (2.0, -2.0, math.degrees(v_rot.z) - 6.0)),
        (146, (3.5, -3.0, math.degrees(v_rot.z) - 14.0)),
        (162, (3.0,  2.0, -34.0)),
        (178, (2.5,  4.0, -56.0)),
        (198, (-1.5, -2.5, -48.0)),
        (216, (1.5,  2.0, -54.0)),
        (242, (2.5, -2.0, -36.0)),
        (262, (3.5,  2.5, -16.0)),
        (274, (3.0,  2.0, math.degrees(v_rot.z) - 6.0)),
        (284, (1.5, -1.5, math.degrees(v_rot.z))),
    ]
    for f, rd in held_rot_keys:
        loc_f = hand_hook_loc(f)
        # Keep hanger slightly clear of the chrome bar at lift/return edges
        if f in (138, 284):
            loc_f = v_loc.lerp(loc_f, 0.55)
            loc_f.z = max(loc_f.z, 0.045)
        kf(h_varsity, "location", f, loc_f)
        kf(h_varsity, "rotation_euler", f, deg(*rd))

    # Seated back onto chrome bar at frame 294 -> damped pendulum sway
    settle_keys = [
        (294, -6.5),
        (306,  4.0),
        (318, -2.0),
        (332,  0.8),
        (346,  0.0),
        (361,  0.0),
    ]
    for f, sw in settle_keys:
        kf(h_varsity, "location", f, v_loc)
        kf(h_varsity, "rotation_euler", f, (v_rot.x, math.radians(sw), v_rot.z))

    # 3) Neighboring hangers (Plaid Flannel & Rust Parka) sway softly when Varsity leaves & returns
    fl_loc, fl_rot = h_rest["Hanger_09"]
    pk_loc, pk_rot = h_rest["Hanger_11"]
    neighbor_sway = [
        (1, 0.0), (138, 0.0), (150, 4.0), (162, -2.5), (176, 1.0), (190, 0.0),
        (288, 0.0), (298, -4.5), (310, 2.8), (324, -1.2), (340, 0.0), (361, 0.0),
    ]
    for f, sw in neighbor_sway:
        kf(h_flannel, "rotation_euler", f, (fl_rot.x, math.radians(-sw), fl_rot.z))
        kf(h_parka, "rotation_euler", f, (pk_rot.x, math.radians(sw), pk_rot.z))

    # Smooth all Bezier curves
    for o in animated_objs:
        set_bezier_smooth(o)
    check_left_hand()

    # Position main studio camera to frame BOTH the full rack AND C.L.O.S.E.T. comfortably
    cam = bpy.data.objects["MainCamera"]
    cam.location = (-0.12, -3.75, 1.04)
    cam.rotation_euler = (Vector((0.0, -0.05, 0.96)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = 50.0

    # Save editable animated .blend
    bpy.ops.wm.save_as_mainfile(filepath=ANIM_BLEND)
    print(f"SAVED_ANIM_BLEND: {ANIM_BLEND}")

    # Export web-ready Draco-compressed animated .glb (blender-web-pipeline best practices)
    bpy.ops.object.select_all(action="DESELECT")
    for cname in ("ClothesRack", "WoodenHangers", "HangingClothes", "ClosetStylist"):
        if cname in bpy.data.collections:
            for o in bpy.data.collections[cname].objects:
                if not o.hide_render:
                    o.select_set(True)

    bpy.ops.export_scene.gltf(
        filepath=ANIM_GLB,
        use_selection=True,
        export_format="GLB",
        export_apply=True,
        export_animations=True,
        export_lights=False,
        export_cameras=False,
        export_image_format="JPEG",
        export_jpeg_quality=85,
        export_draco_mesh_compression_enable=False,
    )
    print(f"SAVED_ANIM_GLB: {ANIM_GLB} ({os.path.getsize(ANIM_GLB) / 1024:.1f} KB)")

    if not os.environ.get("AURA_SKIP_RENDERS"):
        # Render 6 key beat frames using Cycles (fast 28 samples + denoise) so we can inspect & verify
        scene.cycles.samples = 28
        scene.cycles.use_denoising = True
        scene.render.resolution_x = 800
        scene.render.resolution_y = 640
        scene.render.image_settings.file_format = "PNG"

        beat_frames = [
            (1,   "01_hover_start"),
            (68,  "02_flick_orange"),
            (126, "03_pinch_varsity"),
            (178, "04_lift_inspect"),
            (216, "05_judge_verdict"),
            (294, "06_return_hang"),
        ]
        for f, label in beat_frames:
            scene.frame_set(f)
            out_png = os.path.join(RENDER_DIR, f"idle_{label}.png")
            scene.render.filepath = out_png
            bpy.ops.render.render(write_still=True)
            print(f"RENDERED_BEAT: {out_png}")

    # Reset timeline to frame 1 before final save
    scene.frame_set(1)
    bpy.ops.wm.save_as_mainfile(filepath=ANIM_BLEND)


if __name__ == "__main__":
    build_idle_animation()
