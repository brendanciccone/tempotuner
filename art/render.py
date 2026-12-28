"""Renders the moulded parts of the panel: keys, pad, knob, switch, lamps, screws,
wood and the recesses. Every part is modelled here as a height map, one unit to a
CSS pixel, and path-traced under the same softbox, so highlights and shadows agree.

    uv run --python 3.13 --with bpy==5.3.1 --with numpy --with pillow art/render.py [part ...]

Writes its pictures to src/assets/panel/. Not part of the build: run it after changing
a part, and commit what it writes. No outside models, textures or photographs.
"""

import math
import os
import sys
import tempfile
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from PIL import Image

OUT = Path(__file__).resolve().parent.parent / "src" / "assets" / "panel"
SCALE = 3  # Image pixels to a CSS pixel.
DRAFT = "DRAFT" in os.environ  # Noisier and much quicker, to try a change out.
UNIT = 0.1  # Blender units to a CSS pixel.
EXPOSURE = 1.24  # Set with the grey card at the end.


def srgb(value):
    """'#rrggbb' to linear light, which is what Cycles works in."""
    channels = np.array([int(value[i : i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(channels <= 0.04045, channels / 12.92, ((channels + 0.055) / 1.055) ** 2.4)


# --- Shapes: distances and profiles over a grid of points ----------------------


def rounded_box(x, y, width, height, radius):
    """Signed distance to a rounded rectangle: negative inside."""
    qx, qy = np.abs(x) - width / 2 + radius, np.abs(y) - height / 2 + radius
    return np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - radius


def smoothstep(a, b, value):
    t = np.clip((value - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def cap_profile(depth, height, draft, fillet):
    """Height of a moulded cap `depth` in from its edge: a drafted wall, then a
    quarter-round into the top."""
    wall = np.clip(depth / draft, 0, 1) * (height - fillet)
    t = np.clip((depth - draft) / fillet, 0, 1)
    return wall + fillet * np.sqrt(np.clip(1 - (1 - t) ** 2, 0, 1))


def noise(x, y, z=0.0, octaves=4, seed=0):
    """Smooth value noise, in numpy so a part never depends on Blender's version."""
    rng = np.random.default_rng(seed)
    total, amplitude, norm = np.zeros(np.broadcast(x, y).shape), 1.0, 0.0
    for octave in range(octaves):
        table = rng.random((256, 256))
        fx, fy = x * 2**octave + 17.3 * octave, y * 2**octave + 9.1 * octave + z
        ix, iy = np.floor(fx).astype(int), np.floor(fy).astype(int)
        tx, ty = fx - ix, fy - iy
        tx, ty = tx * tx * (3 - 2 * tx), ty * ty * (3 - 2 * ty)
        corner = lambda dx, dy: table[(ix + dx) % 256, (iy + dy) % 256]
        total += amplitude * (
            (corner(0, 0) * (1 - tx) + corner(1, 0) * tx) * (1 - ty)
            + (corner(0, 1) * (1 - tx) + corner(1, 1) * tx) * ty
        )
        norm += amplitude
        amplitude *= 0.5
    return total / norm


# --- Scene ---------------------------------------------------------------------


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.render.film_transparent = True
    scene.view_settings.view_transform = "Standard"
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "16"
    return scene


def area_light(position, target, size, power, colour=(1, 1, 1)):
    light = bpy.data.lights.new("light", "AREA")
    light.shape, light.size, light.size_y = "RECTANGLE", *size
    light.energy, light.color = power, colour
    holder = bpy.data.objects.new("light", light)
    holder.location = position
    holder.rotation_euler = (Vector(target) - Vector(position)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.collection.objects.link(holder)
    return holder


def light_room(scene, extent, fill=0.2):
    """One large softbox above, centred so nothing looks skewed, a strip behind it
    for the top edges, and a dim room. Placed in proportion to the part, so every size matches. The
    powers are set so that a flat matt part comes out the colour it was given."""
    e = max(extent, 60) * UNIT
    area_light((0, 2.6 * e, 4.2 * e), (0, 0, 0), (3 * e, 1.4 * e), EXPOSURE * 150 * e * e, (1, 0.985, 0.955))
    area_light((0, 5 * e, 1.3 * e), (0, 0, 0), (6 * e, 0.7 * e), EXPOSURE * 70 * e * e)
    world = bpy.data.worlds.new("room")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (1, 0.985, 0.97, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = EXPOSURE * fill


def camera(scene, width, height, tilt=0.0, distance=400):
    """Straight down, or from slightly in front by `tilt` degrees."""
    data = bpy.data.cameras.new("camera")
    data.type, data.clip_end = "ORTHO", 5000
    holder = bpy.data.objects.new("camera", data)
    radians = math.radians(tilt)
    holder.location = (0, -math.sin(radians) * distance * UNIT, math.cos(radians) * distance * UNIT)
    holder.rotation_euler = (radians, 0, 0)
    bpy.context.collection.objects.link(holder)
    scene.camera = holder
    scene.render.resolution_x, scene.render.resolution_y = round(width * SCALE), round(height * SCALE)
    data.sensor_fit, data.ortho_scale = "HORIZONTAL", width * UNIT
    # The tilt foreshortens the panel. Pixels wider than they are tall stretch it
    # back, so a cut-out 44 pixels high is 44 pixels high in the picture.
    scene.render.pixel_aspect_x, scene.render.pixel_aspect_y = 1 / math.cos(radians), 1


def uber_material(sheen=0.5):
    """Colour, roughness and metal read from the mesh, so one part can mix them.
    Less sheen keeps a strong colour strong, and the lettering on it readable."""
    material = bpy.data.materials.new("part")
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    shader = nodes["Principled BSDF"]
    colour = nodes.new("ShaderNodeAttribute")
    colour.attribute_name = "tint"
    links.new(colour.outputs["Color"], shader.inputs["Base Color"])
    finish = nodes.new("ShaderNodeAttribute")
    finish.attribute_name = "finish"
    split = nodes.new("ShaderNodeSeparateXYZ")
    links.new(finish.outputs["Vector"], split.inputs[0])
    links.new(split.outputs[0], shader.inputs["Roughness"])
    links.new(split.outputs[1], shader.inputs["Metallic"])
    glow = nodes.new("ShaderNodeAttribute")
    glow.attribute_name = "glow"
    links.new(glow.outputs["Color"], shader.inputs["Emission Color"])
    shader.inputs["Emission Strength"].default_value = 1
    shader.inputs["Specular IOR Level"].default_value = sheen
    return material


def height_map(width, height, shape, density=4, material=None):
    """A mesh from shape(x, y) -> dict(z, inside, tint, rough, metal, glow).

    Seen from above, every part here is a height map. Faces outside `inside` are
    dropped, so the shadow falls on the panel behind."""
    nx, ny = int(width * density) + 1, int(height * density) + 1
    xs, ys = np.linspace(-width / 2, width / 2, nx), np.linspace(-height / 2, height / 2, ny)
    x, y = np.meshgrid(xs, ys)
    part = shape(x, y)
    z = np.broadcast_to(part["z"], x.shape)
    points = np.stack([x, y, z], -1).reshape(-1, 3) * UNIT
    index = np.arange(nx * ny).reshape(ny, nx)
    quads = np.stack([index[:-1, :-1], index[:-1, 1:], index[1:, 1:], index[1:, :-1]], -1).reshape(-1, 4)
    inside = np.broadcast_to(part.get("inside", True), x.shape).reshape(-1)
    quads = quads[inside[quads].any(1)]

    mesh = bpy.data.meshes.new("part")
    mesh.vertices.add(len(points))
    mesh.vertices.foreach_set("co", points.astype(np.float32).ravel())
    mesh.loops.add(quads.size)
    mesh.loops.foreach_set("vertex_index", quads.astype(np.int32).ravel())
    mesh.polygons.add(len(quads))
    mesh.polygons.foreach_set("loop_start", np.arange(0, quads.size, 4, dtype=np.int32))
    mesh.update(calc_edges=True)
    mesh.polygons.foreach_set("use_smooth", np.ones(len(quads), dtype=bool))

    def colour_layer(name, value):
        layer = mesh.attributes.new(name, "FLOAT_COLOR", "POINT")
        rgb = np.broadcast_to(value, (*x.shape, 3)).reshape(-1, 3)
        layer.data.foreach_set("color", np.column_stack([rgb, np.ones(len(rgb))]).astype(np.float32).ravel())

    colour_layer("tint", part.get("tint", (0.8, 0.8, 0.8)))
    colour_layer("glow", part.get("glow", (0, 0, 0)))
    finish = np.stack(
        [np.broadcast_to(part.get("rough", 0.4), x.shape), np.broadcast_to(part.get("metal", 0), x.shape), np.zeros(x.shape)], -1
    )
    colour_layer("finish", finish)
    mesh.materials.append(material or uber_material())
    holder = bpy.data.objects.new("part", mesh)
    bpy.context.collection.objects.link(holder)
    return holder


def panel_shadow(width, height):
    """The panel itself, invisible but for the shadows that land on it."""
    mesh = bpy.data.meshes.new("panel")
    w, h = width * UNIT * 4, height * UNIT * 4
    mesh.from_pydata([(-w, -h, 0), (w, -h, 0), (w, h, 0), (-w, h, 0)], [], [(0, 1, 2, 3)])
    holder = bpy.data.objects.new("panel", mesh)
    holder.is_shadow_catcher = True
    bpy.context.collection.objects.link(holder)
    return holder


def shoot(scene, samples=64):
    scene.cycles.samples = 24 if DRAFT else samples
    with tempfile.TemporaryDirectory() as folder:
        scene.render.filepath = os.path.join(folder, "shot.png")
        bpy.ops.render.render(write_still=True)
        return Image.open(scene.render.filepath).convert("RGBA").copy()


def feather(image, margin):
    """Fades the shadow out over the margin, so it never ends in a line."""
    pixels = np.asarray(image).astype(float)
    height, width = pixels.shape[:2]
    y, x = np.mgrid[0:height, 0:width]
    edge = np.minimum.reduce([x, y, width - 1 - x, height - 1 - y]) / (margin * SCALE)
    pixels[..., 3] *= smoothstep(0, 0.8, edge)
    return Image.fromarray(pixels.round().astype(np.uint8))


def trim(image, outline):
    """Clears everything outside outline(x, y), measured in CSS pixels."""
    pixels = np.asarray(image).astype(float)
    height, width = pixels.shape[:2]
    y, x = np.mgrid[0:height, 0:width]
    distance = outline((x + 0.5 - width / 2) / SCALE, (height / 2 - y - 0.5) / SCALE)
    pixels[..., 3] *= np.clip(0.5 - distance * SCALE, 0, 1)
    return Image.fromarray(pixels.round().astype(np.uint8))


def bleed(image):
    """Gives clear pixels the colour of the part beside them instead of black,
    which would smear into its edge when the browser scales the picture."""
    pixels = np.asarray(image).astype(float)
    colour, known = pixels[..., :3].copy(), pixels[..., 3] > 200
    if not known.any():
        return image
    for _ in range(8):
        padded, weight = np.pad(colour * known[..., None], ((1, 1), (1, 1), (0, 0))), np.pad(known.astype(float), 1)
        shifts = [(0, 1), (0, -1), (1, 0), (-1, 0)]
        total = sum(np.roll(padded, s, (0, 1)) for s in shifts)[1:-1, 1:-1]
        count = sum(np.roll(weight, s, (0, 1)) for s in shifts)[1:-1, 1:-1]
        grow = (pixels[..., 3] == 0) & ~known & (count > 0)
        colour[grow] = total[grow] / count[grow][:, None]
        known |= grow
    return Image.fromarray(np.dstack([colour, pixels[..., 3]]).round().astype(np.uint8))


def save(image, name, quality=95, alpha_quality=100):
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f"{name}.webp"
    if image.mode == "RGBA":
        image = bleed(image)
    image.save(path, quality=quality, alpha_quality=alpha_quality, method=6, exact=True)
    print(f"{name}: {image.width}x{image.height}, {path.stat().st_size / 1024:.1f} KB", flush=True)


# --- Parts ---------------------------------------------------------------------

CREAM, CHARCOAL = "#e9e1cf", "#2d2219"
CREAM_IN_SHADE = "#d9cfba"  # Down in its hole.
TILT = 13


def key(name, tint, pressed=False, rough=0.38, sheen=0.5):
    """A cap with a slight crown, standing in a cut-out. Pressed, it sits below the
    panel, whose edge shades it. Nothing varies along the middle, so CSS can
    stretch it to any width."""
    width, height, margin, radius = 60, 44, 16, 6
    scene = reset()
    light_room(scene, 100)
    camera(scene, width + 2 * margin, height + 2 * margin, TILT)
    stand = -3.4 if pressed else 7
    linear = srgb(tint)
    slot = lambda x, y, grow=0.0: rounded_box(x, y, width + 2 * grow, height + 2 * grow, radius + grow)

    # Light from above falls brightest on the half of the crown that faces it.
    def cap(x, y):
        depth = -slot(x, y, -0.45)
        z = cap_profile(np.maximum(depth, 0), stand + 8, 0.25, 1.9) - 8
        return {"z": z - 0.95 * (y / (height / 2)) ** 2, "inside": depth > 0, "tint": linear, "rough": rough}

    # What shows in the gap around the cap: when it is down, the wall of the hole.
    def gap(x, y):
        wall = -9.6 * np.clip(-slot(x, y) / 0.3, 0, 1) if pressed else 0.06
        return {"z": wall, "inside": slot(x, y) < 0, "tint": srgb("#7a6a55" if pressed else "#2a221a"), "rough": 0.9}

    height_map(width, height, cap, material=uber_material(sheen))
    height_map(width, height, gap, density=8)
    if pressed:
        blocker(slot, 120)
        save(trim(shoot(scene), slot), name)
    else:
        panel_shadow(width, height)
        save(feather(shoot(scene), margin), name)


def blocker(hole, extent):
    """The panel around a recess: it shades the floor but is not in the picture."""
    holder = height_map(extent, extent, lambda x, y: {"z": -0.05, "inside": hole(x, y) > 0}, density=5)
    holder.visible_camera = False
    return holder


def recess(name, rim, wall, depth, size=64, radius=6, margin=4):
    """A window let into the panel: a chamfered rim, the wall, and the shadow it
    throws. The floor stays clear, so CSS lays this over whatever is inside."""
    scene = reset()
    light_room(scene, 100)
    camera(scene, size + 2 * margin, size + 2 * margin)
    outline = lambda x, y, grow=0.0: rounded_box(x, y, size + 2 * grow, size + 2 * grow, radius + grow)

    def edge(x, y):
        inner = -outline(x, y)
        z = -smoothstep(-1.1, 0.4, inner) * 0.9 - np.clip((inner - 0.4) / 0.9, 0, 1) * depth
        tint = np.where((inner < 0.2)[..., None], srgb(rim), srgb(wall))
        return {"z": z, "inside": (inner > -1.6) & (inner < 1.6), "tint": tint, "rough": 0.4}

    height_map(size + 6, size + 6, edge, density=8)
    blocker(lambda x, y: outline(x, y, 1), 110)
    floor = panel_shadow(size / 4, size / 4)
    floor.location.z = -depth * UNIT
    save(trim(shoot(scene), lambda x, y: outline(x, y, 0.9)), name)


def door(name, size=64, radius=5, margin=8):
    """The edge of a door that stands just proud of the panel, the gap around it and
    the shadow it throws. It hangs a little high in its hole, so the gap is widest at
    the foot. The rest stays clear, because it is painted like the panel."""
    scene = reset()
    light_room(scene, 100)
    camera(scene, size + 2 * margin, size + 2 * margin)
    outline = lambda x, y, grow=0.0: rounded_box(x, y, size + 2 * grow, size + 2 * grow, radius + grow)

    def leaf(x, y):
        inner = -outline(x, y)
        depth = -outline(x, y - 0.5, -0.8)
        z = cap_profile(np.maximum(depth, 0), 3, 0.2, 2)
        is_gap = depth < 0
        tint = np.where(is_gap[..., None], srgb("#17110c"), srgb("#d9d2c2"))
        return {"z": np.where(is_gap, 0.04, z), "inside": inner > 0, "tint": tint, "rough": 0.5}

    height_map(size + 2, size + 2, leaf, density=10)
    panel_shadow(size, size)
    # The face fades into the plate, whose colour runs from top to bottom.
    pixels = np.asarray(feather(shoot(scene), margin)).astype(float)
    height, width = pixels.shape[:2]
    y, x = np.mgrid[0:height, 0:width]
    inner = -outline((x + 0.5 - width / 2) / SCALE, (height / 2 - y - 0.5) / SCALE)
    pixels[..., 3] *= 1 - smoothstep(2.4, 5, inner)
    save(Image.fromarray(pixels.round().astype(np.uint8)), name)


def scoop(name):
    """The dish in the door that a thumb goes into to open it."""
    width, height, margin = 44, 20, 2
    scene = reset()
    light_room(scene, 100)
    camera(scene, width + 2 * margin, height + 2 * margin)

    def dish(x, y):
        inner = -rounded_box(x, y, width, height, height / 2)
        z = -6.5 * np.sqrt(1 - (1 - np.clip(inner / 9.5, 0, 1)) ** 2)
        return {"z": z, "inside": inner > -0.6, "tint": srgb("#d9d2c2"), "rough": 0.5}

    height_map(width + 4, height + 4, dish, density=10)
    blocker(lambda x, y: rounded_box(x, y, width + 0.4, height + 0.4, height / 2 + 0.2), 100)
    save(trim(shoot(scene), lambda x, y: rounded_box(x, y, width, height, height / 2)), name)


def grille(name):
    """Two louvres of the loudspeaker's grille, one above the other, to repeat along
    the panel. Each is pressed in at the top, so its floor slopes up into the light."""
    pitch, height, slot_width, slot_height = 44, 24, 36, 6
    scene = reset()
    light_room(scene, 100)
    camera(scene, pitch, height)

    def slot(x, y, grow=0.0):
        across = (x + pitch / 2) % pitch - pitch / 2
        return rounded_box(across, np.abs(y) - height / 4, slot_width + 2 * grow, slot_height + 2 * grow, slot_height / 2 + grow)

    def cut(x, y):
        inner = -slot(x, y)
        up = (y - np.where(y > 0, 1, -1) * height / 4) / slot_height + 0.5
        floor = -1 - 8 * np.clip(up, 0, 1)
        z = np.where(inner > 0.2, floor, -0.6 * smoothstep(-0.9, 0.2, inner))
        depth = np.clip(up, 0, 1)[..., None]
        tint = np.where((inner > 0.2)[..., None], srgb("#4b443b") * (1 - depth) + srgb("#0f0b08") * depth, srgb("#d9d2c2"))
        return {"z": z, "inside": inner > -1.3, "tint": tint, "rough": 0.55}

    height_map(3 * pitch, height + 2, cut, density=9)
    save(trim(shoot(scene), lambda x, y: slot(x, y, 0.9)), name)


def block(name, tint, size=72, radius=8, height=7, fillet=2.6, rough=0.5, margin=18, gasket=0.0, glow=None, sheen=0.5):
    """A flat-topped moulding: the meter's bezel, the menus and the tap pad."""
    scene = reset()
    light_room(scene, 100)
    camera(scene, size + 2 * margin, size + 2 * margin, TILT)
    inner = size - 2 * gasket

    def body(x, y):
        depth = -rounded_box(x, y, inner, inner, radius - gasket * 0.6)
        part = {"z": cap_profile(np.maximum(depth, 0), height, 0.25, fillet), "inside": depth > 0, "tint": srgb(tint), "rough": rough}
        if glow:
            part["glow"] = srgb(glow) * (0.35 + 0.65 * smoothstep(0, 9, depth))[..., None]
        return part

    height_map(size, size, body, material=uber_material(sheen))
    if gasket:
        ring = lambda x, y: {"z": cap_profile(np.maximum(-rounded_box(x, y, size, size, radius), 0), 2.6, 0.25, 1.5), "inside": rounded_box(x, y, size, size, radius) < 0, "tint": srgb("#1a1613"), "rough": 0.6}
        height_map(size, size, ring, material=uber_material(sheen=0.4))
    panel_shadow(size, size)
    save(feather(shoot(scene), margin), name)


def plaque(name, tint):
    """A section bar: enamel run into a shallow slot, so it is highest at its rim."""
    width, height, margin, radius = 48, 24, 3, 3
    scene = reset()
    light_room(scene, 100)
    camera(scene, width + 2 * margin, height + 2 * margin)

    def enamel(x, y):
        inner = -rounded_box(x, y, width, height, radius)
        lip = smoothstep(-1, 0.2, inner)
        z = -1.6 * lip + 1.2 * np.exp(-np.maximum(inner - 0.2, 0) / 1.4) * lip
        return {"z": z, "inside": inner > -2, "tint": np.where((inner < -0.3)[..., None], srgb("#d9d2c2"), srgb(tint)), "rough": 0.4}

    height_map(width + 4, height + 4, enamel, density=8, material=uber_material(sheen=0.12))
    blocker(lambda x, y: rounded_box(x, y, width + 2, height + 2, radius + 1), 100)
    save(trim(shoot(scene), lambda x, y: rounded_box(x, y, width + 1.4, height + 1.4, radius + 0.7)), name)


def stripes(name):
    """The three stripes: enamelled strips side by side in one groove."""
    width, height = 8, 11
    scene = reset()
    light_room(scene, 100)
    camera(scene, width, height)

    def strips(x, y):
        at = height / 2 - y  # Down from the top edge.
        lane = np.clip(np.floor((at - 1) / 3), 0, 2).astype(int)
        across = (at - 1) - lane * 3 - 1.5
        z = 0.9 - 0.55 * np.abs(across / 1.5) ** 4
        tint = np.stack([srgb(c) for c in ("#c23422", "#dd7728", "#e8b53a")])[lane]
        outside = (at < 1) | (at > 10)
        return {"z": np.where(outside, 1.6, z), "tint": np.where(outside[..., None], srgb("#171310"), tint), "rough": 0.3}

    height_map(60, height, strips, density=10)
    save(shoot(scene), name)


KNOB, KNOB_MARGIN, KNOB_FLUTES, KNOB_FRAMES = 112, 30, 40, 6


def knob_frame(turn):
    """The knob turned by `turn` degrees, under light that stays where it is."""
    scene = reset()
    light_room(scene, 130, fill=0.16)
    camera(scene, KNOB + 2 * KNOB_MARGIN, KNOB + 2 * KNOB_MARGIN, TILT)
    outer, insert = KNOB / 2 - 1, KNOB / 2 - 17

    def body(x, y):
        r, angle = np.hypot(x, y), np.arctan2(y, x) + math.radians(turn)
        scallop = 1.9 * (0.5 + 0.5 * np.cos(angle * KNOB_FLUTES)) ** 0.8
        depth = outer - 1.9 + scallop - r
        z = cap_profile(np.maximum(depth, 0), 13, 3.2, 2.2)
        # The skirt steps in to a shoulder, then up to the spun insert.
        z += 5 * smoothstep(insert + 7.5, insert + 3.5, r)
        z -= 2.2 * smoothstep(insert + 1.5, insert + 0.7, r) * (1 - smoothstep(insert - 0.4, insert - 1.2, r))
        z -= 1.1 * np.clip(1 - (r / insert) ** 2, 0, 1) * (r < insert)
        is_metal = r < insert - 0.4
        is_cut = is_metal & (r > insert - 2.2)
        tint = np.where(is_metal[..., None], srgb("#6d6761"), srgb("#1f1813"))
        tint = np.where(is_cut[..., None], srgb("#cfc8bd"), tint)
        z = z - np.where(is_cut, (r - insert + 2.2) * 0.75, 0)
        return {"z": z, "inside": depth > 0, "tint": tint, "rough": np.where(is_cut, 0.3, np.where(is_metal, 0.32, 0.36)), "metal": is_metal.astype(float)}

    material = uber_material()
    nodes, links = material.node_tree.nodes, material.node_tree.links
    shader = nodes["Principled BSDF"]
    # Turned on a lathe, so it catches the light towards the lamp and away from it.
    shader.inputs["Anisotropic"].default_value = 0.85
    shader.inputs["Anisotropic Rotation"].default_value = 0.25
    spin = nodes.new("ShaderNodeTangent")
    spin.direction_type, spin.axis = "RADIAL", "Z"
    links.new(spin.outputs[0], shader.inputs["Tangent"])
    height_map(KNOB, KNOB, body, density=5, material=material)
    panel_shadow(KNOB, KNOB)
    return feather(shoot(scene), KNOB_MARGIN)


def knob(name):
    """Turning the knob by one flute looks the same as not turning it, so a few
    steps between two flutes cover the whole travel."""
    size = (KNOB + 2 * KNOB_MARGIN) * 2
    strip = Image.new("RGBA", (size, size * KNOB_FRAMES))
    for frame in range(KNOB_FRAMES):
        # Turning clockwise on screen is a falling angle in the maths above.
        strip.paste(knob_frame(frame * 360 / KNOB_FLUTES / KNOB_FRAMES).resize((size, size), Image.LANCZOS), (0, size * frame))
    save(strip, name, quality=82, alpha_quality=90)


def meter_cover(name):
    """The moulding at the foot of the meter that hides what the needle turns on: the
    top of a low dome, whose middle is well below the window, with the slotted screw
    that sets the needle to zero."""
    width, height, radius, middle = 136, 40, 60, 36
    scene = reset()
    light_room(scene, 100)
    camera(scene, width, height, TILT)
    # The picture's lower edge is the window's, so the dome runs on past it.
    outline = lambda x, y: np.hypot(x, y + middle + height / 2) - radius
    screw_at, screw_size, turn = 9.2 - height / 2, 5.4, math.radians(24)

    def dome(x, y):
        depth = -outline(x, y)
        z = cap_profile(np.maximum(depth, 0), 10, 0.25, 4) + 6 * (1 - (1 - np.clip(depth / radius, 0, 1)) ** 2)
        # A step moulded in just inside the rim.
        z -= 1.3 * smoothstep(5.2, 6.4, depth)
        r = np.hypot(x, y - screw_at)
        top = 15.4 + 0.9 * np.sqrt(np.clip(1 - (r / (screw_size + 0.6)) ** 2, 0, 1))
        slot = 1 - smoothstep(0.75, 1.15, np.abs(x * math.sin(turn) - (y - screw_at) * math.cos(turn)))
        is_screw, is_well = r < screw_size, r < screw_size + 1
        z = np.where(is_well, z - 3.5, z)
        z = np.where(is_screw, z + 3.2 + (top - 15.4) - 2 * slot, z)
        is_metal = is_screw & (slot < 0.6)
        tint = np.where(is_metal[..., None], srgb("#7f776b"), srgb("#261d16"))
        return {"z": z, "inside": depth > 0, "tint": tint, "rough": np.where(is_metal, 0.42, 0.4), "metal": is_metal.astype(float)}

    height_map(2 * radius + 4, 3 * height, dome, density=6, material=uber_material(sheen=0.3))
    panel_shadow(width, 4 * height)
    pixels = np.asarray(shoot(scene)).astype(float)
    y, x = np.mgrid[0 : pixels.shape[0], 0 : pixels.shape[1]]
    # Only the lower edge is cut off, so only the others fade.
    edge = np.minimum.reduce([x, y, pixels.shape[1] - 1 - x]) / (16 * SCALE)
    pixels[..., 3] *= smoothstep(0, 1, edge)
    save(Image.fromarray(pixels.round().astype(np.uint8)), name)


def switch_cap(name):
    """The ribbed thumb of a slide switch."""
    width, height, margin = 28, 24, 6
    scene = reset()
    light_room(scene, 100)
    camera(scene, width + 2 * margin, height + 2 * margin, TILT)

    def cap(x, y):
        depth = -rounded_box(x, y, width - 0.6, height - 0.6, 2.4)
        ribs = 1.5 * np.abs(np.sin(np.pi * (x + 10) / 4)) ** 0.6 * (np.abs(x) < 10) * smoothstep(1.6, 3, depth)
        return {"z": cap_profile(np.maximum(depth, 0), 5.5, 0.6, 1.4) - ribs, "inside": depth > 0, "tint": srgb("#e4dccb"), "rough": 0.34}

    height_map(width, height, cap, density=8)
    panel_shadow(width, height)
    save(feather(shoot(scene), margin), name)


def lamp(name, tint, glow=None, heat=(0.42, 0.42, 0.42)):
    """A 5 mm LED in its black clip. The dome is tinted plastic, lit or not."""
    size, margin = 16, 2
    scene = reset()
    light_room(scene, 60)
    camera(scene, size + 2 * margin, size + 2 * margin)

    def body(x, y):
        r = np.hypot(x, y)
        dome = 5.2 * np.sqrt(np.clip(1 - (r / 6) ** 2, 0, 1))
        clip = 1.7 * np.sqrt(np.clip(1 - ((r - 7) / 1) ** 2, 0, 1))
        is_dome = r < 6
        part = {"z": np.where(is_dome, dome + 0.2, clip), "inside": r < 8, "tint": np.where(is_dome[..., None], srgb(tint), srgb("#171412")), "rough": np.where(is_dome, 0.16, 0.42)}
        if glow:
            core = np.clip(1 - (r / 6) ** 2, 0, 1)[..., None]
            part["glow"] = np.where(is_dome[..., None], srgb(glow) * (0.75 + 0.5 * core) + np.array(heat) * core**2.2, 0)
        return part

    height_map(size, size, body, density=14)
    panel_shadow(size, size)
    save(feather(shoot(scene), margin * 0.6), name)


def screw(name, turn):
    """A slotted, countersunk screw, turned on a lathe and nickel plated."""
    size, margin = 20, 1
    scene = reset()
    light_room(scene, 60, fill=0.35)
    camera(scene, size + 2 * margin, size + 2 * margin)
    cos, sin = math.cos(math.radians(turn)), math.sin(math.radians(turn))

    def body(x, y):
        r, across = np.hypot(x, y), np.abs(x * sin + y * cos)
        head = -0.5 + 0.9 * np.sqrt(np.clip(1 - (r / 9) ** 2, 0, 1))
        slot = 1 - smoothstep(1.0, 1.5, across)
        z = np.where(r < 8.3, head - 2.8 * slot, -2.2)
        # The panel is countersunk, so the hole's lower lip catches the light.
        lip = r > 8.45
        z = np.where(lip, -1.1 * np.clip((9.4 - r) / 0.8, 0, 1), z)
        dark = ((slot > 0.8) | (r >= 8.3)) & ~lip
        tint = np.where(dark[..., None], srgb("#2c2824"), srgb("#d8d0c2"))
        return {"z": z, "inside": r < 9.5, "tint": tint, "rough": np.where(dark | lip, 0.6, 0.3), "metal": np.where(dark, 0.2, np.where(lip, 0.0, 1.0))}

    material = uber_material()
    material.node_tree.nodes["Principled BSDF"].inputs["Anisotropic"].default_value = 0.6
    height_map(size, size, body, density=12, material=material)
    blocker(lambda x, y: np.hypot(x, y) - 9.5, 60)
    save(shoot(scene), name)


def wood(name):
    """Two oiled walnut cheeks, side by side in one picture. The grain runs up
    them, so CSS can stretch the height."""
    width, height = 24, 720
    halves = []
    for seed in (3, 8):
        scene = reset()
        light_room(scene, 1000)
        camera(scene, width, height)

        def plank(x, y):
            sway = 5.5 * (noise(x * 0.012, y * 0.0055, octaves=2, seed=seed) - 0.5) * 2
            rings = noise((x + sway * 2.2) * 0.34, y * 0.0022, octaves=2, seed=seed + 1)
            fibres = noise((x + sway) * 2.1, y * 0.013, octaves=3, seed=seed + 2)
            pores = smoothstep(0.62, 0.85, noise((x + sway) * 2.6, y * 0.06, octaves=2, seed=seed + 3))
            figure = noise(x * 0.05, y * 0.035, octaves=2, seed=seed + 4)
            tone = np.clip(0.1 + 0.62 * smoothstep(0.28, 0.76, rings) + 0.5 * (fibres - 0.5) + 0.32 * (figure - 0.5), 0, 1)[..., None]
            tint = srgb("#35180a") * (1 - tone) + srgb("#a35a22") * tone
            tint = tint * (1 - 0.62 * pores[..., None])
            edge = width / 2 - np.abs(x)
            z = cap_profile(np.maximum(edge, 0), 9, 0.4, 8.6) - 0.16 * pores - 0.12 * (1 - fibres)
            return {"z": z, "tint": tint, "rough": 0.5 + 0.2 * pores}

        height_map(width, height, plank, density=4, material=uber_material(sheen=0.2))
        halves.append(shoot(scene))
    both = Image.new("RGB", (halves[0].width * 2, halves[0].height))
    for index, half in enumerate(halves):
        both.paste(half.convert("RGB"), (index * half.width, 0))
    save(both.resize((width * 2 * 2, height * 2), Image.LANCZOS), name, quality=80)


def ink(name, brushed=False):
    """How thickly print covers the surface under it, as a tile to mask text with: a
    little uneven all over, and thin where the grain of the surface stands proud. Not
    rendered, and a PNG, because a mask that fails to load hides what it is on. Few
    enough levels to stay under 4 KB, where the build puts it in the stylesheet."""
    size = 112  # Two pixels to a CSS pixel.
    spectrum = np.fft.fft2(np.random.default_rng(7).standard_normal((size, size)))
    ups, across = np.meshgrid(np.fft.fftfreq(size), np.fft.fftfreq(size), indexing="ij")
    wave = np.hypot(ups, across * 14 if brushed else across)

    def grain(low, high):
        """Noise between two frequencies, which repeats without a seam."""
        layer = np.fft.ifft2(spectrum * np.exp(-((wave / high) ** 2)) * (1 - np.exp(-((wave / low) ** 2)))).real
        return layer / layer.std()

    if brushed:  # Hairlines, a little uneven along their length.
        cover = 0.95 - 0.014 * grain(0.05, 0.3)
    else:
        cover = 0.95 - 0.018 * grain(0.01, 0.05) - 0.03 * grain(0.12, 0.42) - 0.12 * smoothstep(1.1, 3.0, grain(0.14, 0.42))
    levels = np.round(np.clip(cover, 0, 1) * 15).astype(np.uint8)
    picture = Image.fromarray(levels, "P")
    picture.putpalette([0, 0, 0] * 16)
    path = OUT / f"{name}.png"
    picture.save(path, transparency=bytes(level * 17 for level in range(16)), bits=4, optimize=True)
    print(f"{name}: {size}x{size}, {path.stat().st_size / 1024:.1f} KB, mean {np.clip(cover, 0, 1).mean():.2f}")


def grey_card(_):
    """Prints how far EXPOSURE is from giving a flat part its own colour back."""
    scene = reset()
    light_room(scene, 100)
    camera(scene, 40, 40, TILT)
    card = lambda x, y: {"z": 0, "tint": (0.5, 0.5, 0.5), "rough": 0.42}
    height_map(60, 60, card, density=1)
    middle = np.asarray(shoot(scene, 64))[60, 60, :3] / 255
    print("grey card came out", srgb("#%02x%02x%02x" % tuple(int(c * 255) for c in middle)) / 0.5)


PARTS = {
    "grey-card": grey_card,
    "bezel": lambda n: block(n, "#261d16", height=8, fillet=3.2, rough=0.42, sheen=0.28),
    "pad": lambda n: block(n, "#2a2018", radius=12, height=6, fillet=4.6, rough=0.55, gasket=1.8, sheen=0.3),
    "pad-lit": lambda n: block(n, "#e07a30", radius=12, height=6, fillet=4.2, rough=0.62, gasket=1.8, glow="#c8641c"),
    "recess": lambda n: recess(n, rim="#d9d2c2", wall="#1b1714", depth=7),
    "recess-dark": lambda n: recess(n, rim="#1d1a18", wall="#1b1714", depth=9, radius=4),
    "plaque-red": lambda n: plaque(n, "#8e2a1e"),
    "plaque-blue": lambda n: plaque(n, "#2b4d63"),
    "plaque-green": lambda n: plaque(n, "#2c5a3a"),
    "stripes": stripes,
    "knob": knob,
    "meter-cover": meter_cover,
    "door": door,
    "scoop": scoop,
    "grille": grille,
    "switch-cap": switch_cap,
    "lamp-red-off": lambda n: lamp(n, "#4a1710"),
    "lamp-red-on": lambda n: lamp(n, "#ff4422", glow="#ff3212", heat=(0.5, 0.25, 0.12)),
    "lamp-green-off": lambda n: lamp(n, "#1d3a24"),
    "lamp-green-on": lambda n: lamp(n, "#4fd46c", glow="#2fc850"),
    "screw-left": lambda n: screw(n, 38),
    "screw-right": lambda n: screw(n, -62),
    "wood": wood,
    "ink": ink,
    "ink-brushed": lambda n: ink(n, brushed=True),
    "key-cream": lambda n: key(n, CREAM),
    "key-cream-down": lambda n: key(n, CREAM_IN_SHADE, pressed=True),
    "key-dark": lambda n: key(n, CHARCOAL, rough=0.44, sheen=0.28),
    "key-dark-down": lambda n: key(n, CHARCOAL, pressed=True, rough=0.44, sheen=0.28),
    "key-red": lambda n: key(n, "#a62617", sheen=0.1),
    "key-red-down": lambda n: key(n, "#a62617", sheen=0.1, pressed=True),
    "key-orange": lambda n: key(n, "#e07f2e", sheen=0.1),
    "key-orange-down": lambda n: key(n, "#e07f2e", sheen=0.1, pressed=True),
}

if __name__ == "__main__":
    # The grey card is no part: it only prints how true the exposure is, when asked for.
    for part in sys.argv[1:] or [part for part in PARTS if part != "grey-card"]:
        PARTS[part](part)
