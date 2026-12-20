/**
 * What the walk-around (sop.ts) checks on the dozer, as parts of the machine: the fuel and engine oil
 * sight gauges, the fire extinguisher on the left walkway and its pressure gauge (all always there, at
 * their right readings), and
 * the faults a run can plant: oil leaking from a lift cylinder hose (drips, a puddle on the fender and
 * on the ground), shoe bolts backed out of the left track, a level low in a sight gauge, the
 * extinguisher's needle in the red. Dozer frame; added to the dozer's group.
 */
import {
  BoxGeometry,
  CircleGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  RingGeometry,
  SphereGeometry,
  type Material,
} from 'three';
import type { Kit } from './materials';

export interface SopChecks {
  group: Group;
  /** Show these faults (step ids; the rest as they should be). */
  show(faults: string[]): void;
  /** The faults shown now. */
  readonly shown: string[];
}

type V3 = [number, number, number];

/** The walkway extinguisher (left fender, by the steps up at the back: x, z, standing on y), the fuel and oil sight gauges. */
const EXT = { x: -1.43, z: 1.3, y: 1.455, r: 0.085, h: 0.5 };
const FUEL_GAUGE = { x: 0.2, y0: 1.56, h: 0.32, z: 1.978 };
const OIL_GAUGE = { x: 0.792, y: 1.52, z: -2.62, h: 0.15 };

export function buildDozerChecks(kit: Kit): SopChecks {
  const group = new Group();
  group.name = 'walkaround-checks';
  // Oil: dark brown-black and wet (glossy).
  const oil = new MeshStandardMaterial({ color: '#33261a', roughness: 0.1, metalness: 0.2, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const wet = new MeshStandardMaterial({ color: '#141210', roughness: 0.12, metalness: 0.4 });
  const fuel = new MeshStandardMaterial({ color: '#e3a92c', roughness: 0.2, metalness: 0, emissive: '#3a2c08', transparent: true, opacity: 0.92 });
  const engOil = new MeshStandardMaterial({ color: '#a8671a', roughness: 0.2, metalness: 0, emissive: '#2a1604', transparent: true, opacity: 0.94 });
  const face = new MeshStandardMaterial({ color: '#f1efe8', roughness: 0.5, metalness: 0 });
  const green = new MeshStandardMaterial({ color: '#1f9a3a', roughness: 0.5, side: DoubleSide });
  const redM = new MeshStandardMaterial({ color: '#c42318', roughness: 0.5, side: DoubleSide });
  const bright = new MeshStandardMaterial({ color: '#c9c4bb', roughness: 0.25, metalness: 0.95 });
  const variants = new Map<string, { ok: Group; bad: Group }>();
  const add = (id: string) => {
    const ok = new Group();
    const bad = new Group();
    ok.name = `check-${id}-ok`;
    bad.name = `check-${id}-fault`;
    bad.visible = false;
    group.add(ok, bad);
    variants.set(id, { ok, bad });
    return { ok, bad };
  };
  const mesh = (g: Group, geo: BoxGeometry | CircleGeometry | CylinderGeometry | RingGeometry | SphereGeometry, mat: Material, p: V3, r: V3 = [0, 0, 0], s: V3 = [1, 1, 1]) => {
    const m = new Mesh(geo, mat);
    m.position.set(...p);
    m.rotation.set(...r);
    m.scale.set(...s);
    m.castShadow = false;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };

  // Fuel: the column in the tank's sight gauge (on the back, facing +z), full-ish or nearly empty; a red mark at the bottom.
  {
    const { ok, bad } = add('fuel');
    const G = FUEL_GAUGE;
    const col = (g: Group, share: number) => mesh(g, new BoxGeometry(0.022, G.h * share, 0.006), fuel, [G.x, G.y0 + (G.h * share) / 2, G.z]);
    col(ok, 0.72);
    col(bad, 0.07);
    mesh(group, new BoxGeometry(0.05, 0.008, 0.004), redM, [G.x, G.y0 + G.h * 0.12, G.z + 0.005]);
    mesh(group, new BoxGeometry(0.05, 0.008, 0.004), green, [G.x, G.y0 + G.h * 0.9, G.z + 0.005]);
  }

  // Engine oil: a sight gauge on the right side of the engine, on the panel under the doors (facing +x), a mark for low and for full.
  {
    const { ok, bad } = add('engine-r');
    const G = OIL_GAUGE;
    mesh(group, new BoxGeometry(0.012, G.h + 0.04, 0.07), kit.black, [G.x - 0.008, G.y, G.z]);
    mesh(group, new BoxGeometry(0.006, G.h, 0.034), kit.darkGlass, [G.x, G.y, G.z]);
    const col = (g: Group, share: number) => mesh(g, new BoxGeometry(0.006, G.h * share, 0.026), engOil, [G.x + 0.002, G.y - G.h / 2 + (G.h * share) / 2, G.z]);
    col(ok, 0.8);
    col(bad, 0.08);
    mesh(group, new BoxGeometry(0.004, 0.007, 0.06), redM, [G.x + 0.006, G.y - G.h / 2 + G.h * 0.2, G.z]);
    mesh(group, new BoxGeometry(0.004, 0.007, 0.06), green, [G.x + 0.006, G.y - G.h / 2 + G.h * 0.9, G.z]);
  }

  // The walkway extinguisher: a red bottle in a bracket strapped to the fender, its valve, handle, pin and
  // hose; a gauge on the valve facing out (green band at the top, red either side), its needle in one.
  {
    const { ok, bad } = add('extinguisher');
    const { x, z, y, r, h } = EXT;
    mesh(group, new CylinderGeometry(r, r, h, 18), kit.red, [x, y + h / 2, z]);
    mesh(group, new SphereGeometry(r, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), kit.red, [x, y + h, z]);
    mesh(group, new BoxGeometry(0.2, 0.03, 0.2), kit.darkSteel, [x, y + 0.015, z]);
    for (const k of [0.2, 0.75]) mesh(group, new CylinderGeometry(r + 0.006, r + 0.006, 0.03, 18, 1, true), kit.darkSteel, [x, y + h * k, z]);
    mesh(group, new BoxGeometry(0.03, h * 0.75, 0.05), kit.darkSteel, [x + r + 0.01, y + h * 0.48, z]);
    const vy = y + h + r * 0.75;
    mesh(group, new CylinderGeometry(0.026, 0.03, 0.08, 12), kit.chrome, [x, vy, z]);
    mesh(group, new BoxGeometry(0.16, 0.016, 0.035), kit.black, [x - 0.03, vy + 0.05, z], [0, 0, 0.15]);
    mesh(group, new BoxGeometry(0.16, 0.016, 0.035), kit.black, [x - 0.03, vy + 0.025, z], [0, 0, -0.05]);
    mesh(group, new CylinderGeometry(0.004, 0.004, 0.06, 6), kit.yellow, [x, vy + 0.035, z + 0.03], [Math.PI / 2, 0, 0]);
    mesh(group, new CylinderGeometry(0.012, 0.012, h * 0.7, 8), kit.hose, [x + 0.02, y + h * 0.6, z - r - 0.012]);
    const R = 0.032;
    const gx = x - 0.045;
    const gy = vy - 0.005;
    const dial = new Group();
    dial.position.set(gx, gy, z);
    dial.rotation.y = -Math.PI / 2;
    group.add(dial);
    mesh(dial, new CylinderGeometry(R + 0.006, R + 0.006, 0.014, 20), kit.chrome, [0, 0, -0.008], [Math.PI / 2, 0, 0]);
    mesh(dial, new CircleGeometry(R, 24), face, [0, 0, 0.0005]);
    // Charged band at the top (green), red either side of it (empty on the left, over-pressure on the right).
    mesh(dial, new RingGeometry(R * 0.55, R * 0.92, 16, 1, Math.PI / 2 - 0.5, 1.0), green, [0, 0, 0.001]);
    mesh(dial, new RingGeometry(R * 0.55, R * 0.92, 16, 1, Math.PI / 2 + 0.5, 1.4), redM, [0, 0, 0.001]);
    mesh(dial, new RingGeometry(R * 0.55, R * 0.92, 16, 1, Math.PI / 2 - 1.5, 1.0), redM, [0, 0, 0.001]);
    const needle = (g: Group, ang: number) => {
      const n = new Group();
      n.position.set(gx, gy, z);
      n.rotation.set(0, -Math.PI / 2, 0);
      g.add(n);
      const piv = new Group();
      piv.rotation.z = ang;
      n.add(piv);
      mesh(piv, new BoxGeometry(0.004, R * 0.85, 0.002), kit.black, [0, (R * 0.85) / 2, 0.002]);
      mesh(piv, new CircleGeometry(0.004, 10), kit.black, [0, 0, 0.0025]);
    };
    needle(ok, 0);
    needle(bad, 1.25);
  }

  // A lift cylinder hose leaking, left: oil on the fitting and down it, drops on the fender below, a pool there
  // and one on the ground beside the track, where it ran off the fender's edge.
  {
    const { bad } = add('hoses-l');
    mesh(bad, new SphereGeometry(0.035, 10, 8), wet, [-1.0, 2.49, -2.38], [0, 0, 0], [1, 1.4, 1]);
    // Run down the hood door under the fitting (dark on the grille, plain on the paint below it), widening to the fender.
    const Z = -2.62;
    mesh(bad, new BoxGeometry(0.004, 0.62, 0.045), oil, [-0.799, 2.12, Z]);
    mesh(bad, new BoxGeometry(0.004, 0.2, 0.08), oil, [-0.799, 1.7, Z]);
    mesh(bad, new BoxGeometry(0.004, 0.16, 0.14), oil, [-0.799, 1.535, Z - 0.01]);
    mesh(bad, new BoxGeometry(0.03, 0.004, 0.18), oil, [-0.815, 1.4575, Z - 0.01]);
    for (const [y, r] of [[2.3, 0.02], [1.98, 0.018], [1.62, 0.022]] as const) mesh(bad, new SphereGeometry(r, 8, 6), oil, [-0.81, y, Z + 0.02], [0, 0, 0], [0.6, 1.7, 1]);
    // Pools: a few overlapping blobs each, so the edge is ragged, not a disc.
    const pool = (x: number, y: number, z: number, r: number, blobs: [number, number, number][]) => {
      for (const [dx, dz, k] of blobs) mesh(bad, new CircleGeometry(r * k, 18), oil, [x + dx * r, y, z + dz * r], [-Math.PI / 2, 0, 0], [1.25, 1, 1]);
    };
    pool(-1.0, 1.4565, -2.4, 0.13, [[0, 0, 1], [0.8, 0.5, 0.6], [-0.6, -0.7, 0.55], [1.6, -0.2, 0.35]]);
    // Run over the outer lip and down it.
    mesh(bad, new BoxGeometry(0.004, 0.13, 0.04), oil, [-1.728, 1.38, -2.36]);
    pool(-1.95, 0.012, -2.34, 0.2, [[0, 0, 1], [0.9, 0.4, 0.6], [-0.7, 0.8, 0.5], [0.3, -0.9, 0.45]]);
  }

  // The left track: shoe bolts backed out on the top run (seen from the ground under the fender's edge):
  // heads standing proud, bright thread showing.
  {
    const { bad } = add('track-l');
    const top = 1.225;
    for (const [x, z, up, tilt] of [[-1.505, -0.62, 0.075, 0.25], [-1.385, -0.6, 0.05, -0.15], [-1.505, -0.1, 0.085, 0.35]] as const) {
      const b = new Group();
      b.position.set(x, top, z);
      b.rotation.set(tilt, 0, tilt * 0.6);
      bad.add(b);
      mesh(b, new CylinderGeometry(0.011, 0.011, up, 8), bright, [0, up / 2, 0]);
      mesh(b, new CylinderGeometry(0.026, 0.026, 0.02, 6), kit.wornSteel, [0, up + 0.01, 0]);
      // Rust run from the hole it is working out of.
      mesh(bad, new BoxGeometry(0.03, 0.004, 0.09), kit.rust, [x - 0.02, top + 0.002, z + 0.05]);
    }
  }

  const shown: string[] = [];
  return {
    group,
    shown,
    show(faults: string[]) {
      shown.length = 0;
      for (const [id, v] of variants) {
        const bad = faults.includes(id);
        v.ok.visible = !bad;
        v.bad.visible = bad;
        if (bad) shown.push(id);
      }
    },
  };
}
