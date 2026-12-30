"""The holo room's materials: the texture (textures.py) and its tile in metres, tint, roughness and
metalness; for the lights, what they give (linear colour, strength for the bake) and their group.

The groups are baked apart and mixed by the app: `lamps` (the warm electric light), `fire` (it
flickers), `holo` (the projection over the table), and the sky, by dusk and by day (the world, not a
material).
"""

WARM = (1.0, 0.74, 0.47)

MATERIALS = {
    'terrazzo': dict(tex='terrazzo', tile=(1.5, 1.5), tint=(0.92, 0.90, 0.87), rough=0.95, normal=0.5),
    'basalt': dict(tex='terrazzo', tile=(1.1, 1.1), tint=(0.34, 0.335, 0.34), rough=1.15, normal=0.5),
    'paving': dict(tex='terrazzo', tile=(1.1, 1.1), tint=(0.44, 0.435, 0.43), rough=1.1, normal=0.5),
    'travertine': dict(tex='travertine', tile=(2.4, 2.4), tint=(0.90, 0.86, 0.80), normal=1.0),
    'plaster': dict(tex='plaster', tile=(1.6, 1.6), tint=(0.92, 0.89, 0.84), normal=1.0),
    'plaster_dark': dict(tex='plaster', tile=(1.6, 1.6), tint=(0.10, 0.095, 0.09), normal=0.6),
    'oak': dict(tex='oak', tile=(1.2, 2.4), tint=(0.86, 0.78, 0.70), normal=1.0),
    'oak_dark': dict(tex='oak', tile=(1.2, 2.4), tint=(0.62, 0.52, 0.44), normal=1.0),
    'walnut': dict(tex='walnut', tile=(1.2, 2.4), tint=(1.0, 0.96, 0.92), normal=0.8),
    'walnut_dark': dict(tex='walnut', tile=(1.2, 2.4), tint=(0.45, 0.42, 0.40), normal=0.8),
    'boucle': dict(tex='boucle', tile=(0.36, 0.36), tint=(1.0, 0.98, 0.95), normal=1.0),
    'linen_dark': dict(tex='linen', tile=(0.16, 0.16), tint=(0.22, 0.23, 0.25), normal=1.0),
    'voile': dict(tex='linen', tile=(0.22, 0.22), tint=(1.0, 0.95, 0.87), normal=0.8),
    'wool': dict(tex='linen', tile=(0.34, 0.34), tint=(1.02, 0.95, 0.84), normal=1.3),
    'wool_blue': dict(tex='linen', tile=(0.30, 0.30), tint=(0.14, 0.24, 0.30), normal=1.3),
    'carpet': dict(tex='carpet', tile=(0.40, 0.40), tint=(0.86, 0.80, 0.72), normal=1.0),
    'carpet_edge': dict(tex='carpet', tile=(0.40, 0.40), tint=(0.34, 0.30, 0.26), normal=1.0),
    'carpet_dark': dict(tex='carpet', tile=(0.40, 0.40), tint=(0.115, 0.12, 0.13), normal=1.0),
    'leather': dict(tex='leather', tile=(0.30, 0.30), tint=(1.0, 1.0, 1.0), normal=1.0),
    'bronze_dark': dict(tex='bronze', tile=(0.5, 0.5), tint=(0.115, 0.098, 0.085), rough=1.1, metal=1.0, normal=0.5),
    'brass': dict(tex='bronze', tile=(0.5, 0.5), tint=(0.95, 0.70, 0.40), rough=0.75, metal=1.0, normal=0.4),
    'soot': dict(tint=(0.018, 0.017, 0.016), rough=0.85),
    'ceramic': dict(tint=(0.74, 0.70, 0.64), rough=0.55),
    'ceramic_dark': dict(tint=(0.045, 0.046, 0.05), rough=0.38),
    'ceramic_blue': dict(tint=(0.10, 0.17, 0.21), rough=0.25),
    'soil': dict(tint=(0.05, 0.036, 0.026), rough=1.0),
    'bark': dict(tint=(0.20, 0.155, 0.12), rough=0.95),
    'birch': dict(tint=(0.52, 0.49, 0.45), rough=0.9),
    'coffee': dict(tint=(0.022, 0.011, 0.006), rough=0.08),
    # Leaves (plants.py): their texture coordinates carry tint and openness to the light.
    'leaf': dict(kind='leaf', tint=(0.150, 0.180, 0.105), rough=0.50),
    'leaf_big': dict(kind='leaf', tint=(0.060, 0.135, 0.040), rough=0.36),
    'leaf_out': dict(kind='leaf', tint=(0.130, 0.190, 0.060), rough=0.60),
    'grass': dict(kind='leaf', tint=(0.230, 0.235, 0.110), rough=0.70),
    'paper': dict(tint=(0.80, 0.76, 0.68), rough=0.9),
    'books': dict(tex='books', tint=(0.92, 0.92, 0.92)),
    'print': dict(tex='print', tint=(1, 1, 1)),
    'cover_a': dict(tint=(0.10, 0.13, 0.17), rough=0.6),
    'cover_b': dict(tint=(0.62, 0.55, 0.44), rough=0.7),
    'cover_c': dict(tint=(0.33, 0.12, 0.08), rough=0.6),
    'glass': dict(kind='glass'),
    'glass_black': dict(tint=(0.012, 0.013, 0.015), rough=0.06),
    'water': dict(kind='water', tint=(0.01, 0.014, 0.018), rough=0.03),
    # Lights: colour, strength (W/m2-ish, Blender emission), group.
    'led': dict(light=WARM, power=15, group='lamps'),
    'led_wash': dict(light=WARM, power=95, group='lamps'),
    'led_shelf': dict(light=WARM, power=22, group='lamps'),
    'led_out': dict(light=WARM, power=70, group='lamps'),
    'ring_light': dict(light=(1.0, 0.80, 0.58), power=140, group='lamps'),
    'ring_up': dict(light=(1.0, 0.78, 0.54), power=190, group='lamps'),
    'shade': dict(light=(1.0, 0.74, 0.47), power=18, group='lamps'),
    'shade_linen': dict(light=(1.0, 0.72, 0.45), power=16, group='lamps'),
    'fire': dict(light=(1.0, 0.36, 0.09), power=26, group='fire'),
    'holo_line': dict(light=(0.30, 0.85, 1.0), power=6, group='holo'),
}
