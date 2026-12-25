"""Looks at the holo room through Cycles, before baking it.

  python tools/holoroom/render.py [view ...] [--samples=48] [--size=960x540] [--sky=dusk|day] [--holo=1]
"""
import math
import sys
from pathlib import Path

import bpy
from mathutils import Euler

sys.path.insert(0, str(Path(__file__).resolve().parent))
import shade
from model import build

BUILD = Path(__file__).resolve().parent / 'build'
# name: eye, yaw (left +), pitch (up +), vertical field of view
VIEWS = {
    'front': ((0, 0, 1.65), 0, -10, 50),
    'left': ((0, 0, 1.65), 70, -6, 50),
    'right': ((0, 0, 1.65), -75, -8, 50),
    'back': ((0, 0.4, 1.65), 180, -4, 55),
    'corner': ((-6.6, -3.9, 1.75), -38, -7, 58),
    'fire': ((2.6, -2.2, 1.45), -62, -10, 46),
    'far': ((5.8, 7.6, 1.7), 128, -8, 60),
}
arg = lambda k, d: next((a.split('=', 1)[1] for a in sys.argv if a.startswith(f'--{k}=')), d)


def main():
    build()
    shade.setup(sky=arg('sky', 'dusk'), holo=float(arg('holo', 1)), lamps=float(arg('lamps', 1)), fire=float(arg('lamps', 1)))
    s = bpy.context.scene
    w, h = map(int, arg('size', '960x540').split('x'))
    s.render.resolution_x, s.render.resolution_y = w, h
    s.cycles.samples = int(arg('samples', 48))
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    s.collection.objects.link(cam)
    s.camera = cam
    cam.data.sensor_fit = 'VERTICAL'
    for v in [a for a in sys.argv[1:] if a in VIEWS] or ['front']:
        eye, yaw, pitch, fov = VIEWS[v]
        cam.location = eye
        cam.rotation_euler = Euler((math.radians(90 + pitch), 0, math.radians(yaw)))
        cam.data.angle = math.radians(fov)
        s.render.filepath = str(BUILD / f'look-{v}.png')
        bpy.ops.render.render(write_still=True)


main()
