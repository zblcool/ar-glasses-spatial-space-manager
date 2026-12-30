import { BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, MeshStandardMaterial, PlaneGeometry, BoxGeometry } from 'three';
import { canvasTexture, makeCanvas } from '../../ui/canvasKit';

/**
 * The excavator's 2D machine guidance (block E7), as machines of its class are fitted with it: angle sensors
 * on the boom, the stick and the bucket's link, each reading its angle to the level as an inclinometer does,
 * so the system knows where the teeth are against the machine, not in the world.
 *
 *  - The operator rests the teeth on a benchmark (X): from then on the target is a depth below it and a slope
 *    away from it. FLAT, a level floor; SLOPE, a plane rising (+) or falling (-) away from the machine;
 *    TRENCH, a bucket-wide bottom at that depth and fall, its sides at a batter. The system sees only the
 *    target's height at the teeth: a trench is lined up by eye, on the stakes and the offset line.
 *  - The cab monitor's GRADE page draws the bucket from the side over the target line, how far the teeth are
 *    above it (CUT: still to dig) or below it (OVER: dug too deep), the depth and the slope; a light bar on the
 *    cab's front post and a tone say the same without looking down (slow beeps above, faster as the teeth
 *    come down to it, a steady tone on grade, fast beeps below).
 *  - Tracked or turned, the readings no longer hold (the machine's own height has changed): it says so and
 *    goes dark until the teeth touch the benchmark hub again (X), which carries the benchmark over.
 *  - On the ground: the benchmark hub (blue top), offset stakes marked with their cut and their offset, and
 *    offset lines painted outside the work, where the bucket won't dig them out.
 */

export type GradeKind = 'flat' | 'slope' | 'trench';
export const GRADE_KINDS: readonly GradeKind[] = ['flat', 'slope', 'trench'];
export const GRADE_NAME: Record<GradeKind, string> = { flat: 'FLAT', slope: 'SLOPE', trench: 'TRENCH' };

export const GRADE = {
  /** On grade within this (m): the light bar's green, the steady tone. */
  tol: 0.03,
  /** The light bar's bands each side of it (m). */
  near: 0.1,
  far: 0.3,
  /** The tone starts this far above the target (m). */
  toneFrom: 0.5,
  /** The keys' steps: depth (m), slope (%). */
  depthStep: 0.1,
  slopeStep: 0.5,
  depth: [-3, 8] as const,
  slope: [-60, 60] as const,
  /** A new target's depth below the benchmark (m). */
  depth0: 1,
  /** The trench: its bottom as wide as the bucket (m), its sides' batter (across per down). */
  trenchWidth: 1.4,
  trenchBatter: 0.5,
  /** Moved this far (m) or turned this far (rad) since the bench: the readings no longer hold. */
  moved: 0.2,
  turned: 0.035,
  /** Setting a benchmark: the teeth on the ground, this far above it at most (m) or this far in. */
  benchOver: 0.25,
  benchIn: 0.2,
  /** Touching the benchmark again: the teeth this close to the hub (m, across). */
  benchReach: 0.6,
  /** The stakes stand this far outside the work (m). FLAT and SLOPE are staked as a pad round the benchmark (half its side, m); TRENCH along its length (m from the benchmark, out), a stake every few metres. */
  offset: 1,
  pad: 3,
  trench: [-2, 10] as const,
  stakeEvery: 4,
  /** The display's reading settles over this (s): the sensors' noise. */
  smooth: 0.15,
} as const;

export interface GradeTarget {
  kind: GradeKind;
  /** The benchmark (world, m): where the teeth touched it. */
  bm: [number, number, number];
  /** The way the work runs out from the machine at the bench (world x, z; unit). */
  dir: [number, number];
  /** Below the benchmark (m) and rising away from the machine (%). */
  depth: number;
  slope: number;
}

/** Along the target's way out from the benchmark and across it (+ to the right, looking out), m. */
export function gradeFrame(t: GradeTarget, x: number, z: number): [number, number] {
  const ax = x - t.bm[0];
  const az = z - t.bm[2];
  return [ax * t.dir[0] + az * t.dir[1], -ax * t.dir[1] + az * t.dir[0]];
}

/** The world point `along` out and `across` to the right of the benchmark (x, z). */
export function gradePoint(t: GradeTarget, along: number, across: number): [number, number] {
  return [t.bm[0] + t.dir[0] * along - t.dir[1] * across, t.bm[2] + t.dir[1] * along + t.dir[0] * across];
}

/** The target's bottom (the floor, the plane, the trench's bottom carried across) under (x, z). */
export function gradeBottom(t: GradeTarget, x: number, z: number): number {
  const [along] = gradeFrame(t, x, z);
  return t.bm[1] - t.depth + (t.kind === 'flat' ? 0 : (t.slope / 100) * along);
}

/** The design surface under (x, z): the bottom, and a trench's sides rising from it. */
export function gradeDesign(t: GradeTarget, x: number, z: number): number {
  const b = gradeBottom(t, x, z);
  if (t.kind !== 'trench') return b;
  const [, across] = gradeFrame(t, x, z);
  return b + Math.max(0, Math.abs(across) - GRADE.trenchWidth / 2) / GRADE.trenchBatter;
}

/** The light bar's lit lamp for an error (m, + above): 0 the top (far above) .. 3 on grade .. 6 the bottom (far below). */
export function gradeLamp(err: number): number {
  if (err > GRADE.far) return 0;
  if (err > GRADE.near) return 1;
  if (err > GRADE.tol) return 2;
  if (err >= -GRADE.tol) return 3;
  if (err >= -GRADE.near) return 4;
  if (err >= -GRADE.far) return 5;
  return 6;
}
/** Its lamps' colours, top to bottom: above (amber), on grade (green), below (red). */
export const GRADE_LAMPS = ['#ffb21a', '#ffb21a', '#ffb21a', '#3ddc84', '#ff4030', '#ff4030', '#ff4030'] as const;
/** And dark. */
export const GRADE_LAMPS_OFF = ['#3a2806', '#3a2806', '#3a2806', '#0b2e18', '#3a0e0a', '#3a0e0a', '#3a0e0a'] as const;

/** The tone for an error: 0 none, 1 above (beeps a second: faster as it nears), 2 on grade (steady), 3 below (fast). */
export function gradeTone(err: number): { tone: 0 | 1 | 2 | 3; rate: number } {
  if (err > GRADE.toneFrom) return { tone: 0, rate: 0 };
  if (err > GRADE.tol) return { tone: 1, rate: 1 + 5 * (1 - (err - GRADE.tol) / (GRADE.toneFrom - GRADE.tol)) };
  if (err >= -GRADE.tol) return { tone: 2, rate: 0 };
  return { tone: 3, rate: 8 };
}

/** What the system reads: the teeth's height over the machine's own reference (m; from the angle sensors), how far out they reach from the swing centre (m). */
export interface GradeReading {
  y: number;
  reach: number;
}
/** Where the machine stands (its tracks: m, rad). */
export interface GradePose {
  x: number;
  z: number;
  yaw: number;
}

/**
 * The guidance's state: the target, the bench, what it shows now. Pure logic: MineScene reads the sensors
 * into a GradeReading, the world's teeth and heading for the stakes.
 */
export class GradeGuide {
  target: GradeTarget | null = null;
  /** The next target's settings (kept when the target is cleared). */
  kind: GradeKind = 'flat';
  depth: number = GRADE.depth0;
  slope = 0;
  /** The tone on (⇧'). */
  toneOn = true;
  /** Tracked or turned since the bench: the readings no longer hold. */
  moved = false;
  /** Shown now: the error (m, + above the target: to dig; null with no target or moved), its lamp (-1 dark), the tone. */
  err: number | null = null;
  lamp = -1;
  tone: 0 | 1 | 2 | 3 = 0;
  rate = 0;
  /** The target's height at the teeth on the system's reckoning (over the machine's reference, m), the teeth's reach (m). */
  targetY = 0;
  reach = 0;
  /** How far the benchmark was missed when it was last touched again (m: the teeth over the hub's top). */
  missed = 0;
  /** The system's reading at the bench (the benchmark: over the machine's reference, m), its reach (m), where the machine stood. */
  private benchY = 0;
  private benchReach = 0;
  private readonly at: GradePose = { x: 0, z: 0, yaw: 0 };
  private shown: number | null = null;

  /** A new benchmark at the teeth (world: `teeth`, the way out `dir`): the target from it with the settings. */
  bench(read: GradeReading, teeth: [number, number, number], dir: [number, number], pose: GradePose): GradeTarget {
    this.target = { kind: this.kind, bm: [...teeth], dir: [...dir], depth: this.depth, slope: this.slope };
    this.benchY = read.y;
    this.benchReach = read.reach;
    this.missed = 0;
    this.stand(pose);
    return this.target;
  }

  /** The teeth on the benchmark again (`over`: how far above its top they really are): carried over to where the machine stands now. */
  rebench(read: GradeReading, over: number, pose: GradePose): void {
    this.benchY = read.y;
    this.benchReach = read.reach;
    this.missed = over;
    this.stand(pose);
  }

  private stand(pose: GradePose): void {
    this.at.x = pose.x;
    this.at.z = pose.z;
    this.at.yaw = pose.yaw;
    this.moved = false;
    this.shown = null;
  }

  clear(): void {
    this.target = null;
    this.moved = false;
    this.err = this.shown = null;
    this.lamp = -1;
    this.tone = 0;
    this.rate = 0;
  }

  /** The settings into the target (a key changed them). */
  apply(): void {
    const t = this.target;
    if (!t) return;
    t.kind = this.kind;
    t.depth = this.depth;
    t.slope = this.slope;
  }

  /** Each frame: what the system makes of the teeth now (`on`: the engine running, the monitor lit). */
  step(read: GradeReading, pose: GradePose, dt: number, on: boolean): void {
    const t = this.target;
    this.reach = read.reach;
    if (!t) return;
    let dyaw = Math.abs(pose.yaw - this.at.yaw) % (2 * Math.PI);
    if (dyaw > Math.PI) dyaw = 2 * Math.PI - dyaw;
    if (Math.hypot(pose.x - this.at.x, pose.z - this.at.z) > GRADE.moved || dyaw > GRADE.turned) this.moved = true;
    this.targetY = this.benchY - t.depth + (t.kind === 'flat' ? 0 : (t.slope / 100) * (read.reach - this.benchReach));
    const raw = read.y - this.targetY;
    this.shown = this.shown === null ? raw : this.shown + (raw - this.shown) * (1 - Math.exp(-dt / GRADE.smooth));
    if (this.moved || !on) {
      this.err = null;
      this.lamp = -1;
      this.tone = 0;
      this.rate = 0;
      return;
    }
    this.err = this.shown;
    this.lamp = gradeLamp(this.err);
    const tn = gradeTone(this.err);
    this.tone = this.toneOn ? tn.tone : 0;
    this.rate = this.toneOn ? tn.rate : 0;
  }

  /** What it reads even when it can't be trusted (moved): for the tests. */
  get raw(): number | null {
    return this.shown;
  }
}

/** A stake as it is marked: where it stands, the ground there, its cut (+) or fill (-) to the target, its offset to the work. */
export interface GradeStake {
  kind: 'bm' | 'offset';
  x: number;
  z: number;
  ground: number;
  cut: number;
  offset: number;
  label: [string, string];
}

const LINE_W = 0.09;
const LINE_STEP = 0.5;

/**
 * The stakes and the painted lines (block E7): the benchmark hub with its lath, the offset stakes (laths with
 * flagging tape and a marked card: the cut or fill to the target and the offset to the work's edge, as a
 * surveyor writes them: "C 1.20", "O/S 1.0"), the offset lines painted on the ground outside the work.
 */
export class GradeMarks {
  readonly group = new Group();
  stakes: GradeStake[] = [];
  /** The painted lines (world x, z), as polylines. */
  lines: Array<Array<[number, number]>> = [];
  private readonly wood = new MeshStandardMaterial({ color: '#c9a77c', roughness: 0.9 });
  private readonly tape = new MeshStandardMaterial({ color: '#ff3d8b', roughness: 0.7, side: DoubleSide });
  private readonly blue = new MeshStandardMaterial({ color: '#2a6cff', roughness: 0.6 });
  private readonly paint = new MeshStandardMaterial({ color: '#ff5a1f', emissive: '#ff5a1f', emissiveIntensity: 0.15, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  private readonly lath = new BoxGeometry(0.05, 1.2, 0.018);
  private readonly hub = new BoxGeometry(0.06, 0.3, 0.06);
  private readonly hubTop = new BoxGeometry(0.066, 0.025, 0.066);
  private readonly flag = new PlaneGeometry(0.05, 0.3);
  private readonly card = new PlaneGeometry(0.3, 0.19);
  private paintMesh: Mesh | null = null;

  constructor() {
    this.group.name = 'grade-marks';
  }

  clear(): void {
    this.group.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      if (m.userData.ownMat) {
        const mat = m.material as MeshStandardMaterial;
        mat.map?.dispose();
        mat.dispose();
      }
      if (m.userData.ownGeo) m.geometry.dispose();
    });
    this.group.clear();
    this.stakes = [];
    this.lines = [];
    this.paintMesh = null;
  }

  /** Stake out `t`: `height` the ground's height, `look` where the cards face (the machine). */
  build(t: GradeTarget, height: (x: number, z: number) => number, look: [number, number]): void {
    this.clear();
    const O = GRADE.offset;
    // The benchmark hub (its top is the benchmark), a lath beside it.
    const [bx, , bz] = t.bm;
    const bg = height(bx, bz);
    const top = Math.max(t.bm[1], bg + 0.02);
    const hub = new Mesh(this.hub, this.wood);
    hub.position.set(bx, top - 0.15, bz);
    const cap = new Mesh(this.hubTop, this.blue);
    cap.position.set(bx, top - 0.0125, bz);
    this.group.add(hub, cap);
    const [lx, lz] = gradePoint(t, 0, -0.35);
    this.stake(lx, lz, height(lx, lz), look, this.blue, ['BM', `${(t.bm[1] - bg >= 0 ? '+' : '')}${(t.bm[1] - bg).toFixed(2)}`], { kind: 'bm', x: bx, z: bz, ground: bg, cut: 0, offset: 0 });
    const cutTo = (x: number, z: number, gx: number, gz: number) => height(x, z) - gradeDesign(t, gx, gz);
    const mark = (c: number) => (c >= 0 ? `C ${c.toFixed(2)}` : `F ${(-c).toFixed(2)}`);
    if (t.kind !== 'trench') {
      // A pad round the benchmark: a stake off each corner, the line round it.
      const P = GRADE.pad;
      for (const [a, c] of [
        [-P, -P],
        [-P, P],
        [P, P],
        [P, -P],
      ]) {
        const [sx, sz] = gradePoint(t, a + Math.sign(a) * O, c + Math.sign(c) * O);
        const [ex, ez] = gradePoint(t, a, c);
        const cut = cutTo(sx, sz, ex, ez);
        this.stake(sx, sz, height(sx, sz), look, this.tape, [mark(cut), `O/S ${O.toFixed(1)}`], { kind: 'offset', x: sx, z: sz, ground: height(sx, sz), cut, offset: O });
      }
      const R = P + O;
      const ring: Array<[number, number]> = [
        [-R, -R],
        [-R, R],
        [R, R],
        [R, -R],
        [-R, -R],
      ];
      this.lines.push(this.polyline(t, ring));
    } else {
      // Along the trench's left side: its top edge (where the batter meets the ground) and the offset past it.
      const half = GRADE.trenchWidth / 2 + GRADE.trenchBatter * Math.max(0, bg - gradeBottom(t, bx, bz));
      const across = -(half + O);
      const [a0, a1] = GRADE.trench;
      for (let a = 0; a <= a1 + 1e-6; a += GRADE.stakeEvery) {
        const [sx, sz] = gradePoint(t, a, across);
        const [cx, cz] = gradePoint(t, a, 0);
        const sg = height(sx, sz);
        const cut = sg - gradeBottom(t, cx, cz);
        this.stake(sx, sz, sg, look, this.tape, [mark(cut), `O/S ${(-across).toFixed(1)} CL`], { kind: 'offset', x: sx, z: sz, ground: sg, cut, offset: -across });
      }
      this.lines.push(this.polyline(t, [
        [a0, across],
        [a1, across],
      ]));
    }
    this.drape(height);
  }

  private stake(x: number, z: number, g: number, look: [number, number], flag: MeshStandardMaterial, label: [string, string], info: Omit<GradeStake, 'label'>): void {
    const s = new Group();
    s.position.set(x, g, z);
    s.rotation.y = Math.atan2(look[0] - x, look[1] - z);
    const lath = new Mesh(this.lath, this.wood);
    lath.position.y = 0.5;
    lath.rotation.z = 0.03;
    const tape = new Mesh(this.flag, flag);
    tape.position.set(0.04, 1.0, 0);
    tape.rotation.set(0, 0.9, 0.25);
    const [c, gc] = makeCanvas(256, 160);
    gc.fillStyle = '#f4f1e8';
    gc.fillRect(0, 0, 256, 160);
    gc.fillStyle = '#141414';
    gc.textAlign = 'center';
    gc.textBaseline = 'middle';
    gc.font = '800 64px system-ui, sans-serif';
    gc.fillText(label[0], 128, 52);
    gc.font = '700 44px system-ui, sans-serif';
    gc.fillText(label[1], 128, 118);
    const card = new Mesh(this.card, new MeshStandardMaterial({ map: canvasTexture(c), roughness: 0.85, side: DoubleSide }));
    card.userData.ownMat = true;
    card.position.set(0, 0.72, 0.015);
    s.add(lath, tape, card);
    this.group.add(s);
    this.stakes.push({ ...info, label });
  }

  /** A polyline in the target's frame (along, across), cut into short steps so it lies on the ground. */
  private polyline(t: GradeTarget, pts: Array<[number, number]>): Array<[number, number]> {
    const out: Array<[number, number]> = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      const [a0, c0] = pts[i];
      const [a1, c1] = pts[i + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(a1 - a0, c1 - c0) / LINE_STEP));
      for (let k = i === 0 ? 0 : 1; k <= n; k++) out.push(gradePoint(t, a0 + ((a1 - a0) * k) / n, c0 + ((c1 - c0) * k) / n));
    }
    return out;
  }

  /** Lay the painted lines on the ground as it is now (it changes as the work goes on). */
  drape(height: (x: number, z: number) => number): void {
    if (!this.lines.length) return;
    let nv = 0;
    for (const l of this.lines) nv += l.length * 2;
    if (!this.paintMesh) {
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(nv * 3), 3));
      const nrm = new Float32Array(nv * 3);
      for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
      g.setAttribute('normal', new BufferAttribute(nrm, 3));
      const idx: number[] = [];
      let base = 0;
      for (const l of this.lines) {
        for (let i = 0; i + 1 < l.length; i++) {
          const a = base + i * 2;
          // (Wound to face up.)
          idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
        base += l.length * 2;
      }
      g.setIndex(idx);
      const m = new Mesh(g, this.paint);
      m.name = 'grade-paint';
      m.userData.ownGeo = true;
      m.frustumCulled = false;
      m.receiveShadow = true;
      this.paintMesh = m;
      this.group.add(m);
    }
    const pos = this.paintMesh.geometry.getAttribute('position') as BufferAttribute;
    const a = pos.array as Float32Array;
    let v = 0;
    for (const l of this.lines) {
      for (let i = 0; i < l.length; i++) {
        const [x, z] = l[i];
        const [px, pz] = l[Math.max(0, i - 1)];
        const [nx, nz] = l[Math.min(l.length - 1, i + 1)];
        let ux = nx - px;
        let uz = nz - pz;
        const n = Math.hypot(ux, uz) || 1;
        ux /= n;
        uz /= n;
        for (const s of [-1, 1]) {
          const qx = x - uz * s * (LINE_W / 2);
          const qz = z + ux * s * (LINE_W / 2);
          a[v++] = qx;
          a[v++] = height(qx, qz) + 0.015;
          a[v++] = qz;
        }
      }
    }
    pos.needsUpdate = true;
    this.paintMesh.geometry.computeBoundingSphere();
  }
}
