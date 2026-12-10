import {
  BoxGeometry,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Shape,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
} from 'three';

const steel = () => new MeshStandardMaterial({ color: 0xc3c9d1, metalness: 0.9, roughness: 0.28 });
const dark = () => new MeshStandardMaterial({ color: 0x353a42, metalness: 0.6, roughness: 0.45 });
const blue = () => new MeshStandardMaterial({ color: 0x2f7cf6, metalness: 0.55, roughness: 0.32 });
const orange = () => new MeshStandardMaterial({ color: 0xff8a3d, metalness: 0.35, roughness: 0.4 });
const teal = () => new MeshStandardMaterial({ color: 0x2ec4b6, metalness: 0.35, roughness: 0.4 });
const brass = () => new MeshStandardMaterial({ color: 0xd4a64a, metalness: 0.85, roughness: 0.3 });

/** A spur gear outline: `teeth` teeth between the root and tip radius. */
function gearGeometry(teeth: number, rRoot: number, rTip: number, depth: number, bore: number): BufferGeometry {
  const s = new Shape();
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    const pts: Array<[number, number]> = [
      [rRoot, a],
      [rTip, a + step * 0.18],
      [rTip, a + step * 0.45],
      [rRoot, a + step * 0.63],
    ];
    pts.forEach(([r, t], k) => {
      const x = r * Math.cos(t);
      const y = r * Math.sin(t);
      if (i === 0 && k === 0) s.moveTo(x, y);
      else s.lineTo(x, y);
    });
  }
  s.closePath();
  const hole = new Shape();
  hole.absarc(0, 0, bore, 0, Math.PI * 2, true);
  s.holes.push(hole);
  const g = new ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 1, curveSegments: 6 });
  g.translate(0, 0, -depth / 2);
  return g;
}

/** A cylinder lying along Z (the pump's axis, pointing at the viewer). */
function alongZ(geo: CylinderGeometry): CylinderGeometry {
  geo.rotateX(Math.PI / 2);
  return geo;
}

function part(name: string, geo: BufferGeometry, mat: MeshStandardMaterial, at: [number, number, number], explode?: [number, number, number]): Mesh<BufferGeometry, MeshStandardMaterial> {
  const m = new Mesh(geo, mat);
  m.name = name;
  m.position.set(...at);
  if (explode) m.userData.explode = new Vector3(...explode);
  return m;
}

/**
 * Built-in demo: a small gear pump (housing, two meshing gears on shafts,
 * bearings, covers, bolts, ports, motor and fan), so the viewer and its
 * exploded view work without a file. Parts come apart along the pump's axis.
 */
export function buildDemoModel(): Object3D {
  const root = new Group();
  root.name = 'Gear Pump';

  root.add(part('Base Plate', new BoxGeometry(3.0, 0.16, 2.6), dark(), [0, -1.18, -0.5], [0, -0.825, 0]));
  root.add(part('Foot', new BoxGeometry(0.5, 0.18, 1.6), dark(), [0, -1.02, -0.5], [0, -0.675, 0]));

  const housing = part('Housing', alongZ(new CylinderGeometry(1, 1, 1.1, 64, 1, true)), blue(), [0, 0, 0]);
  housing.material.side = DoubleSide;
  root.add(housing);
  root.add(part('Housing Ring', new TorusGeometry(1.0, 0.05, 12, 64), blue(), [0, 0, 0.55]));

  root.add(part('Back Plate', alongZ(new CylinderGeometry(1.06, 1.06, 0.12, 64)), steel(), [0, 0, -0.61], [0, 0, -0.75]));
  root.add(part('Motor', alongZ(new CylinderGeometry(0.72, 0.72, 1.2, 48)), dark(), [0, 0, -1.3], [0, 0, -1.5]));
  root.add(part('Motor Cap', alongZ(new CylinderGeometry(0.62, 0.72, 0.16, 48)), steel(), [0, 0, -1.98], [0, 0, -1.875]));
  const fan = new Group();
  fan.name = 'Fan';
  fan.position.set(0, 0, -2.18);
  fan.userData.explode = new Vector3(0, 0, -2.25);
  for (let i = 0; i < 6; i++) {
    const blade = new Mesh(new BoxGeometry(0.1, 0.5, 0.04), orange());
    blade.name = 'Fan';
    blade.position.set(Math.cos((i * Math.PI) / 3) * 0.3, Math.sin((i * Math.PI) / 3) * 0.3, 0);
    blade.rotation.z = (i * Math.PI) / 3 - Math.PI / 2;
    blade.rotation.y = 0.5;
    fan.add(blade);
  }
  fan.add(Object.assign(new Mesh(alongZ(new CylinderGeometry(0.12, 0.12, 0.12, 24)), steel()), { name: 'Fan' }));
  root.add(fan);

  // Two meshing gears (pitch radius ≈ 0.42) on their shafts.
  const gearA = part('Drive Gear', gearGeometry(12, 0.36, 0.48, 0.5, 0.08), orange(), [-0.42, 0, 0], [-0.413, 0, 0.938]);
  const gearB = part('Idler Gear', gearGeometry(12, 0.36, 0.48, 0.5, 0.08), teal(), [0.42, 0, 0], [0.413, 0, 0.938]);
  gearB.rotation.z = Math.PI / 12;
  root.add(gearA, gearB);
  root.add(part('Drive Shaft', alongZ(new CylinderGeometry(0.075, 0.075, 3.0, 24)), steel(), [-0.42, 0, -0.5], [-0.413, 0, 0.45]));
  root.add(part('Idler Shaft', alongZ(new CylinderGeometry(0.075, 0.075, 1.3, 24)), steel(), [0.42, 0, 0], [0.413, 0, 0.45]));
  root.add(part('Bearing', new TorusGeometry(0.14, 0.05, 12, 32), brass(), [-0.42, 0, 0.47], [-0.413, 0, 1.425]));
  root.add(part('Bearing', new TorusGeometry(0.14, 0.05, 12, 32), brass(), [0.42, 0, 0.47], [0.413, 0, 1.425]));

  root.add(part('Front Cover', alongZ(new CylinderGeometry(1.06, 1.06, 0.14, 64)), blue(), [0, 0, 0.62], [0, 0, 1.95]));

  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    const bolt = new Group();
    bolt.name = 'Bolt';
    bolt.position.set(Math.cos(a) * 0.88, Math.sin(a) * 0.88, 0.72);
    bolt.userData.explode = new Vector3(Math.cos(a) * 0.3, Math.sin(a) * 0.3, 2.7);
    bolt.add(Object.assign(new Mesh(alongZ(new CylinderGeometry(0.085, 0.085, 0.08, 6)), steel()), { name: 'Bolt' }));
    const stem = new Mesh(alongZ(new CylinderGeometry(0.04, 0.04, 0.5, 12)), steel());
    stem.name = 'Bolt';
    stem.position.z = -0.27;
    bolt.add(stem);
    root.add(bolt);
  }

  // Inlet / outlet ports on the sides.
  for (const sx of [-1, 1]) {
    const port = part(sx < 0 ? 'Inlet Port' : 'Outlet Port', new CylinderGeometry(0.2, 0.2, 0.45, 32), brass(), [sx * 1.15, 0, 0], [sx * 1.2, 0, 0]);
    port.rotation.z = Math.PI / 2;
    root.add(port);
    root.add(part(sx < 0 ? 'Inlet Flange' : 'Outlet Flange', new TorusGeometry(0.22, 0.05, 10, 32), brass(), [sx * 1.38, 0, 0], [sx * 1.7, 0, 0]).rotateY(Math.PI / 2));
  }
  return root;
}
