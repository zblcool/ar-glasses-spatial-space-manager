import {
  Box3,
  CatmullRomCurve3,
  DataTexture,
  Group,
  InstancedMesh,
  LinearFilter,
  Matrix4,
  Mesh,
  type Object3D,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  RGBAFormat,
  SphereGeometry,
  Vector3,
  type Texture,
} from 'three';
import { Builder } from './build';
import { DUST_COLOUR, type Dust } from './dust';
import type { Ground } from './ground';
import type { Kit } from './materials';
import { rng, Simplex } from './noise';
import { PAD, type Terrain } from './terrain';
import { boxesOverlap, type Obstacle } from './vehicle';
import { Excavator, EXC_PASSES, loadGeometry, truckBody, truckSideAt, TRUCK, TRUCK_PAYLOAD_T, wheelParts } from './vehicles';

const LANE = 4;
const N_TRUCKS = 6;
const SPACING = 22;
/** Shadow offset for the trucks' blob shadows (sun from behind left, high). */
const SHADOW_SHIFT = new Vector3(0.55, 0, -0.75).multiplyScalar(4.2);

/** A polyline with arc length, sampled every ~2 m, on the ground. */
class Route {
  readonly pts: Vector3[];
  readonly cum: Float32Array;
  readonly length: number;

  constructor(points: Vector3[]) {
    this.pts = points;
    this.cum = new Float32Array(points.length);
    for (let i = 1; i < points.length; i++) this.cum[i] = this.cum[i - 1] + points[i].distanceTo(points[i - 1]);
    this.length = this.cum[points.length - 1];
  }

  at(s: number, out: Vector3): Vector3 {
    const c = this.cum;
    if (s <= 0) return out.copy(this.pts[0]);
    if (s >= this.length) return out.copy(this.pts[this.pts.length - 1]);
    let lo = 0;
    let hi = c.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (c[mid] < s) lo = mid;
      else hi = mid;
    }
    const t = (s - c[lo]) / (c[hi] - c[lo] || 1);
    return out.lerpVectors(this.pts[lo], this.pts[hi], t);
  }

  nearest(p: Vector3): number {
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < this.pts.length; i++) {
      const d = this.pts[i].distanceToSquared(p);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return this.cum[best];
  }
}

interface Truck {
  s: number;
  v: number;
  load: number;
  state: 'drive' | 'loading' | 'away';
  timer: number;
  spin: number;
  dustAcc: number;
  /**
   * Pulling round a machine stopped on the road: the sideways shift (m, + right of travel), eased
   * from off0 at r0 to off at s0, held to s1, eased back into lane by r1 (all along the road, m).
   */
  by: Bypass | null;
  /** How long a stopped machine has held it up (s). */
  wait: number;
  /** How long it has stood, pulling round something, before it could swing out (s). */
  stall: number;
  /** How long it has stood in line for the excavator (s; 0: it doesn't). */
  queued: number;
  /** Where it was drawn last: centre and heading (for collisions). */
  cx: number;
  cy: number;
  cz: number;
  yaw: number;
}

interface Bypass {
  off0: number;
  r0: number;
  s0: number;
  s1: number;
  r1: number;
  off: number;
}

/** Something a truck must not drive into: a machine, or the stretch a truck pulling round one is using. */
type Blocker = Dozer & { self: Truck | null };

/** A haul truck's footprint half sizes (m). */
const TRUCK_HX = 3.75;
const TRUCK_HZ = 6.8;

/** A machine as heard: where, engine speed, load 0..1, road speed (m/s). */
export interface MachineSound {
  on: boolean;
  x: number;
  y: number;
  z: number;
  rpm: number;
  load: number;
  speed: number;
}

/** A machine at work, as the holo table labels it. */
export interface FleetUnit {
  id: string;
  name: string;
  kind: 'truck' | 'excavator' | 'loader' | 'dozer' | 'person' | 'pickup';
  /** Its foot (mine frame), and its height (m). */
  x: number;
  y: number;
  z: number;
  h: number;
  /** Road speed (m/s), load (0..1), what it is doing. */
  speed: number;
  load: number;
  state: string;
  /** Where its body is: a box, or two where it bends in the middle. */
  boxes: Obstacle[];
  /** Someone struck, or in the danger zone round the machine in use. */
  alert: boolean;
}

export const newUnit = (): FleetUnit => ({ id: '', name: '', kind: 'truck', x: 0, y: 0, z: 0, h: 5, speed: 0, load: 0, state: '', boxes: [], alert: false });

/** Where a machine is going: to the excavator for a load, or out of the pit with one. */
export interface Trip {
  to: 'excavator' | 'crusher';
  /** Road left to the excavator, or to the end of the road out of the pit (m), and about how long at the speeds it drives, nothing in its way (s). */
  left: number;
  eta: number;
}

/** The pit's work as it stands, for the holo room's board: all of it counted in the simulation. */
export interface PitOps {
  /** How long the pit has been running (s). */
  time: number;
  /** Loads taken out of the pit since, and what they weighed (t). */
  out: number;
  tonnes: number;
  /** Trucks standing in line for the excavator, and how long the first of them has (s). */
  queue: number;
  waited: number;
  /** The share of the time the excavator has been loading trucks (0..1). */
  busy: number;
  /** The truck being loaded: its id, the passes it has had, and how many fill it. */
  loading: { id: string; pass: number; of: number } | null;
  /** Every truck, in the order of their numbers. */
  trucks: TruckOps[];
}

export interface TruckOps {
  id: string;
  name: string;
  state: 'hauling' | 'returning' | 'waiting' | 'loading' | 'away';
  /** How far along its lane it is (0: where the lane begins, 1: where it ends), on the way in or out. */
  way: 'in' | 'out';
  along: number;
  trip: Trip | null;
  /** Waiting: since when; away: when it is due back (s). */
  time: number;
}

/** Where the dozer is, for the trucks to keep clear of it: its footprint box (centre, half sizes, yaw). */
export interface Dozer {
  x: number;
  y: number;
  z: number;
  yaw: number;
  hx: number;
  hz: number;
  /** Moving: the trucks wait for it; stopped a while, they pull round it if the road leaves room. */
  moving?: boolean;
}

/** Ease in and out of a bypass over this length (m) each side, and look this far ahead for something in the way. */
const BYPASS_RAMP = 16;
const LOOK_AHEAD = 40;
/** Seconds behind a stopped machine before pulling round it; seconds stood still before giving a plan up. */
const BYPASS_WAIT = 2.5;
const BYPASS_GIVE_UP = 12;
/**
 * Room kept from a machine (m), to the side and ahead: driving, and creeping past one at bypass speed
 * (also kept from the stretch a truck pulling round has taken: the lanes leave half a metre between trucks).
 */
const ROOM = 1.2;
const ROOM_AHEAD = 4;
const ROOM_PASSING = 0.2;
const ROOM_AHEAD_PASSING = 1.5;
/** Half the truck's track, outside tyre to outside tyre (m): the ground under it when it pulls out. */
const TRACK_HX = 3;

/** Excavator loading cycle: [time, swing (0 = dig, 1 = truck), boom, stick, bucket]. */
const CYCLE: Array<[number, number, number, number, number]> = [
  // Bucket open at the foot of the pile, reached out; crowded in and curled full along the ground.
  [0, 0, 0.1, 0.45, -0.8],
  [5, 0, 0.0, -0.2, 1.5],
  // Lifted as it swings, high enough to pass over the truck's side; tipped out over its middle.
  [8, 0.15, 0.4, -0.1, 1.3],
  [10.5, 0.45, 0.7, 0.3, 1.25],
  [13, 1, 0.72, 0.5, 1.2],
  [15, 1, 0.72, 0.55, -1.0],
  [16.5, 1, 0.7, 0.55, -1.0],
  // Swung back clear of the truck before the boom comes down, lowered, opened for the next pass.
  [18.5, 0.4, 0.72, 0.5, 0.2],
  [22, 0.05, 0.15, 0.4, -0.4],
  [24, 0, 0.1, 0.45, -0.8],
];
const CYCLE_T = 24;
const DUMP_T = 14.4;

/** The cycle's pose at t (s): [swing fraction, boom, stick, bucket], eased between the keys. */
function cyclePose(t: number): [number, number, number, number] {
  let i = 0;
  while (i < CYCLE.length - 2 && CYCLE[i + 1][0] <= t) i++;
  const k0 = CYCLE[i];
  const k1 = CYCLE[i + 1];
  const f = (t - k0[0]) / (k1[0] - k0[0]);
  const e = f * f * (3 - 2 * f);
  const L = (j: number) => k0[j] + (k1[j] - k0[j]) * e;
  return [L(1), L(2), L(3), L(4)];
}

/**
 * Haul trucks running the pit's road (down the ramp past the dozer's bench,
 * along it behind the dozer, down to the loading pad, back up loaded), and the
 * excavator loading them, EXC_PASSES passes a truck (its bucket against their payload).
 */
export class Traffic {
  readonly group = new Group();
  private readonly route: Route;
  private readonly loadS: number;
  private readonly trucks: Truck[] = [];
  private readonly bodies: InstancedMesh[] = [];
  private readonly wheels: InstancedMesh[] = [];
  private readonly loads: InstancedMesh;
  private readonly shadows: InstancedMesh;
  readonly exc: Excavator;
  private readonly swingToTruck: number;
  private readonly swingIdle: number;
  private excT = 0;
  private excWaits = false;
  private excTruck: Truck | null = null;
  private passes = 0;
  /** Counted for ops(): time run, time spent loading trucks (s), loads out of the pit. */
  private readonly count = { time: 0, loading: 0, out: 0 };
  private readonly m = new Matrix4();
  private readonly tmp = { a: new Vector3(), b: new Vector3(), c: new Vector3(), d: new Vector3() };

  constructor(
    private readonly terrain: Terrain,
    ground: Ground,
    kit: Kit,
    private readonly dust: Dust,
  ) {
    this.group.name = 'traffic';
    const { route, loadPoint } = this.buildRoute();
    this.route = route;
    this.loadS = route.nearest(loadPoint);

    // Fleet: one instanced mesh per material, shared by every truck.
    const body = new Builder(1.5);
    truckBody(body, kit);
    for (const child of body.build('truck').children) {
      const mesh = child as Mesh;
      const im = new InstancedMesh(mesh.geometry, mesh.material, N_TRUCKS);
      im.frustumCulled = false;
      this.bodies.push(im);
    }
    for (const part of wheelParts(kit)) {
      const im = new InstancedMesh(part.geo, part.mat, N_TRUCKS * TRUCK.wheels.length);
      im.frustumCulled = false;
      this.wheels.push(im);
    }
    const dirt = new MeshStandardMaterial({ color: '#a08a70', roughness: 0.95 });
    this.loads = new InstancedMesh(loadGeometry(), dirt, N_TRUCKS);
    this.loads.frustumCulled = false;
    const shadowMat = new MeshBasicMaterial({ color: '#000000', map: blobTexture(), transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    this.shadows = new InstancedMesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), shadowMat, N_TRUCKS);
    this.shadows.frustumCulled = false;
    this.group.add(...this.bodies, ...this.wheels, this.loads, this.shadows);

    // Trucks spread along the road; one already at the excavator.
    const r = rng(77);
    for (let i = 0; i < N_TRUCKS; i++) {
      const s = i === 0 ? this.loadS : (route.length * (i + 0.35 + r() * 0.3)) / N_TRUCKS;
      this.trucks.push({ s, v: i === 0 ? 0 : 4, load: s > this.loadS ? 1 : 0, state: i === 0 ? 'loading' : 'drive', timer: 0, spin: r() * 6, dustAcc: 0, by: null, wait: 0, stall: 0, queued: 0, cx: 0, cy: 0, cz: 0, yaw: 0 });
    }

    // Excavator on the pad, digging along the face (+theta), the truck to its side.
    this.exc = new Excavator(kit);
    const t = this.terrain;
    const E = t.polarPoint(PAD.rho, PAD.theta);
    const ahead = t.polarPoint(PAD.rho, PAD.theta + 0.01).sub(t.polarPoint(PAD.rho, PAD.theta - 0.01));
    ahead.y = 0;
    ahead.normalize();
    const yaw = Math.atan2(-ahead.x, -ahead.z);
    this.exc.group.position.copy(E);
    this.exc.group.rotation.y = yaw;
    this.group.add(this.exc.group);
    const toTruck = route.at(this.loadS, new Vector3()).sub(E).applyAxisAngle(new Vector3(0, 1, 0), -yaw);
    this.swingToTruck = Math.atan2(-toTruck.x, -toTruck.z);
    this.swingIdle = this.swingToTruck * 0.35;
    // The blasted rock it digs, heaped against the face in front of it.
    const outward = t.polarPoint(PAD.rho + 1, PAD.theta).sub(t.polarPoint(PAD.rho - 1, PAD.theta)).setY(0).normalize();
    // It is loose soil in the ground: the dozer can push it too.
    const pileAt = E.clone().addScaledVector(ahead, 14).addScaledVector(outward, 4);
    ground.addMound(pileAt.x, pileAt.z, 9, 8, 5.5, yaw, 9, 0.6);
  }

  /**
   * What's heard of the traffic from (x, z): the nearest truck (where, engine speed,
   * how hard it works, road speed) and the excavator (always working).
   */
  sounds(x: number, z: number, truck: MachineSound, exc: MachineSound): void {
    let best: Truck | null = null;
    let bd = Infinity;
    for (const tr of this.trucks) {
      if (tr.state === 'away') continue;
      const d = (tr.cx - x) ** 2 + (tr.cz - z) ** 2;
      if (d < bd) {
        bd = d;
        best = tr;
      }
    }
    if (best) {
      const { a, b } = this.tmp;
      const grade = (this.route.at(best.s + 6, a).y - this.route.at(best.s - 6, b).y) / 12;
      const loaded = best.load > 0.99;
      const moving = Math.min(1, Math.abs(best.v) / 3);
      const climb = grade > 0.03 ? 1 : 0;
      truck.x = best.cx;
      truck.y = best.cy + 2;
      truck.z = best.cz;
      truck.speed = Math.abs(best.v);
      truck.load = Math.min(1, 0.15 + moving * (0.3 + 0.5 * climb * (loaded ? 1 : 0.6)));
      truck.rpm = 700 + moving * (600 + 500 * climb);
      truck.on = true;
    } else truck.on = false;
    const p = this.exc.group.position;
    exc.x = p.x;
    exc.y = p.y + 3;
    exc.z = p.z;
    exc.speed = 0;
    // Its cycle: hardest digging, then swinging loaded; idling while the dozer is in its way.
    const ph = this.excT;
    exc.load = this.excWaits ? 0.05 : ph < 5 ? 0.8 : ph < 13 ? 0.55 : ph < 16.5 ? 0.3 : 0.4;
    exc.rpm = this.excWaits ? 800 : 1450 + 250 * exc.load;
    exc.on = true;
  }

  /** Every truck on the road and the excavator, for the holo table's labels: written into `out` from `n` on; the new count. */
  fleet(out: FleetUnit[], n: number): number {
    this.trucks.forEach((tr, i) => {
      if (tr.state === 'away') return;
      const u = (out[n++] ??= newUnit());
      u.id = `truck-${i + 1}`;
      u.name = `TRUCK ${String(i + 1).padStart(2, '0')}`;
      u.kind = 'truck';
      u.alert = false;
      u.x = tr.cx;
      u.y = tr.cy;
      u.z = tr.cz;
      u.h = 6.5;
      u.speed = Math.abs(tr.v);
      u.load = Math.min(1, tr.load);
      u.boxes = [{ x: tr.cx, z: tr.cz, hx: TRUCK_HX, hz: TRUCK_HZ, yaw: tr.yaw, y0: tr.cy - 1, y1: tr.cy + 7 }];
      u.state = tr.state === 'loading' ? 'loading' : tr.v < 0.2 || tr.queued > 0 ? 'waiting' : tr.load > 0.99 ? 'hauling' : 'returning';
    });
    const p = this.exc.group.position;
    const u = (out[n++] ??= newUnit());
    u.id = 'excavator';
    u.name = 'EXCAVATOR';
    u.kind = 'excavator';
    u.alert = false;
    u.x = p.x;
    u.y = p.y;
    u.z = p.z;
    u.h = 11;
    u.speed = 0;
    u.load = this.excTruck ? Math.min(1, this.passes / EXC_PASSES) : 0;
    // (Its house swings round: a square as far as its tail reaches.)
    u.boxes = [{ x: p.x, z: p.z, hx: 5.6, hz: 5.6, yaw: this.exc.group.rotation.y, y0: p.y - 1, y1: p.y + 12 }];
    u.state = this.excWaits ? 'holding' : this.excTruck ? 'loading' : 'idle';
    return n;
  }

  /** The speed a truck drives at s along the road with nothing in its way (m/s): slower up and down the ramps, and by the excavator. */
  private cruise(s: number, loaded: boolean): number {
    const { a, b } = this.tmp;
    const grade = (this.route.at(s + 6, a).y - this.route.at(s - 6, b).y) / 12;
    let v = loaded ? 7 : 9.5;
    if (grade > 0.04) v = loaded ? 3.4 : 5.5;
    else if (grade < -0.04) v = loaded ? 4.5 : 6.5;
    return Math.abs(s - this.loadS) < 70 ? Math.min(v, 3.6) : v;
  }

  private truck(id: string): Truck | null {
    const i = /^truck-(\d+)$/.exec(id);
    return i ? (this.trucks[+i[1] - 1] ?? null) : null;
  }

  private tripOf(tr: Truck): Trip | null {
    if (tr.state !== 'drive') return null;
    const loaded = tr.load > 0.99;
    const end = loaded ? this.route.length : this.loadS;
    let eta = 0;
    const step = 12;
    for (let s = tr.s; s < end; s += step) eta += Math.min(step, end - s) / this.cruise(s, loaded);
    return { to: loaded ? 'crusher' : 'excavator', left: Math.max(0, end - tr.s), eta };
  }

  /** Where that truck is going, or null (it isn't on the way anywhere, or is no truck of the road's). */
  trip(id: string): Trip | null {
    const tr = this.truck(id);
    return tr && this.tripOf(tr);
  }

  /** The road that truck has before it, as points (x, y, z; mine frame) written into `out`; how many. */
  way(id: string, out: Float32Array): number {
    const tr = this.truck(id);
    const trip = tr && this.tripOf(tr);
    if (!tr || !trip) return 0;
    const room = Math.floor(out.length / 3);
    const from = tr.s + TRUCK_HZ;
    const end = tr.s + trip.left;
    if (end - from < 4) return 0;
    // (Close together where it swings round something just ahead; the same points along the road from one frame to the next, so the line doesn't creep.)
    const step = Math.max(4, Math.ceil((end - tr.s) / (room - 3)));
    let n = 0;
    const p = this.tmp.a;
    const put = (s: number) => {
      this.pointAt(tr, s, p);
      out.set([p.x, p.y, p.z], n * 3);
      n++;
    };
    put(from);
    for (let s = (Math.floor(from / step) + 1) * step; s < end && n < room - 1; s += step) put(s);
    put(end);
    return n;
  }

  /** The pit's work as it stands. */
  ops(): PitOps {
    const c = this.count;
    let [queue, waited] = [0, 0];
    const trucks = this.trucks.map((tr, i): TruckOps => {
      const loaded = tr.load > 0.99;
      const out = loaded || tr.state === 'away';
      if (tr.queued > 0) {
        queue++;
        waited = Math.max(waited, tr.queued);
      }
      return {
        id: `truck-${i + 1}`,
        name: `TRUCK ${String(i + 1).padStart(2, '0')}`,
        state: tr.state === 'away' ? 'away' : tr.state === 'loading' ? 'loading' : tr.queued > 0 ? 'waiting' : loaded ? 'hauling' : 'returning',
        way: out ? 'out' : 'in',
        along: Math.max(0, Math.min(1, out ? (tr.s - this.loadS) / (this.route.length - this.loadS) : tr.s / this.loadS)),
        trip: this.tripOf(tr),
        time: tr.state === 'away' ? Math.max(0, tr.timer) : tr.queued,
      };
    });
    const at = this.excTruck ? this.trucks.indexOf(this.excTruck) : -1;
    return {
      time: c.time,
      out: c.out,
      tonnes: c.out * TRUCK_PAYLOAD_T,
      queue,
      waited,
      busy: c.time > 0 ? c.loading / c.time : 0,
      loading: at < 0 ? null : { id: `truck-${at + 1}`, pass: this.passes, of: EXC_PASSES },
      trucks,
    };
  }

  /** Dev: one haul truck's extent in its own frame (ground y = 0, facing -Z): its body and its wheels, no load. */
  truckBounds(): Box3 {
    const box = new Box3();
    for (const im of this.bodies) {
      im.geometry.computeBoundingBox();
      box.union(im.geometry.boundingBox!);
    }
    const w = new Box3();
    for (const im of this.wheels) {
      im.geometry.computeBoundingBox();
      w.union(im.geometry.boundingBox!);
    }
    for (const [x, z] of TRUCK.wheels) box.union(w.clone().translate(new Vector3(x, TRUCK.tyreR, z)));
    return box;
  }

  /** Trucks on the road and the excavator, as obstacles for the dozer. */
  obstacles(out: Obstacle[]): void {
    for (const tr of this.trucks) {
      if (tr.state === 'away') continue;
      out.push({ x: tr.cx, z: tr.cz, hx: TRUCK_HX, hz: TRUCK_HZ, yaw: tr.yaw, y0: tr.cy - 1, y1: tr.cy + 7, name: 'haul truck' });
    }
    const p = this.exc.group.position;
    out.push({ x: p.x, z: p.z, r: 5.0, y0: p.y - 1, y1: p.y + 8, name: 'excavator' });
  }

  private buildRoute(): { route: Route; loadPoint: Vector3 } {
    const t = this.terrain;
    const P = (rho: number, th: number) => {
      const [x, z] = t.polarToXZ(rho, th);
      return new Vector3(x, 0, z);
    };
    const up = t.up;
    const down = t.down;
    const rim = t.rimRho;
    const thUpEnd = up.th0 + up.dir * (up.n - 1) * up.step;
    // Two-way road: from beyond the rim, down the up-ramp, along the bench behind the dozer, down to -15 m.
    const centre: Vector3[] = [];
    for (const r of [rim + 140, rim + 90, rim + 45, rim + 12]) centre.push(P(r, thUpEnd));
    for (let i = up.n - 1; i >= 0; i -= 8) centre.push(P(up.rho[i], up.th0 + up.dir * i * up.step));
    for (let k = 1; k < 24; k++) {
      const f = k / 24;
      centre.push(P(up.rho[0] + (down.rho[0] - up.rho[0]) * f, up.th0 + (down.th0 - up.th0) * f));
    }
    let th15 = down.th0;
    for (let i = 0; i < down.n; i += 8) {
      th15 = down.th0 + down.dir * i * down.step;
      centre.push(P(down.rho[i], th15));
      if (down.h[i] <= PAD.h) break;
    }
    const c = resample(centre, 2.5);
    const inbound = offset(c, LANE);
    const outbound = offset([...c].reverse(), LANE);
    // On the -15 m bench: along to the excavator, load, a turning loop, back.
    const pad: Vector3[] = [P(147, th15 + 0.07), P(146, PAD.theta - 0.12), P(145.5, PAD.theta - 0.04)];
    const loadPoint = P(145, PAD.theta);
    pad.push(loadPoint, P(145, PAD.theta + 0.06), P(145, PAD.theta + 0.11));
    const last = pad[pad.length - 1];
    const head = last.clone().sub(pad[pad.length - 2]).normalize();
    const right = new Vector3(-head.z, 0, head.x);
    const R = 7;
    const ctr = last.clone().addScaledVector(right, R);
    for (let k = 1; k < 8; k++) {
      const phi = (k / 8) * Math.PI;
      pad.push(ctr.clone().addScaledVector(right, -R * Math.cos(phi)).addScaledVector(head, R * Math.sin(phi)));
    }
    pad.push(P(131, PAD.theta + 0.08), P(131, PAD.theta - 0.12), P(132, th15 + 0.09));
    const all = resample([...inbound, ...pad, ...outbound], 2);
    for (const p of all) p.y = t.height(p.x, p.z);
    // Soften bumps so the trucks don't twitch over every lump.
    const ys = all.map((p) => p.y);
    for (let i = 2; i < all.length - 2; i++) all[i].y = (ys[i - 2] + ys[i - 1] + ys[i] + ys[i + 1] + ys[i + 2]) / 5;
    loadPoint.y = t.height(loadPoint.x, loadPoint.z);
    return { route: new Route(all), loadPoint };
  }

  /** Advance the trucks and the excavator; both keep clear of the machines (the one driven, the one parked). */
  update(dt: number, machines: readonly Dozer[] = []): void {
    const route = this.route;
    const { a, b, c, d } = this.tmp;
    // Order by position along the road, for following distance.
    const active = this.trucks.filter((t) => t.state !== 'away').sort((p, q) => p.s - q.s);
    // What can be in a truck's way: the machines, and the stretch of road each truck pulling round one
    // has still to cover (the others, either way, wait clear of it rather than meet it head on).
    const blockers = this.blockers;
    blockers.length = 0;
    for (const m of machines) blockers.push(this.blocker(m.x, m.y, m.z, m.yaw, m.hx, m.hz, !!m.moving, null));
    for (const tr of active) {
      const by = tr.by;
      if (!by) continue;
      for (let s = tr.s - 4; s < by.r1 + 4; s += 5) {
        this.pointAt(tr, s, a);
        this.pointAt(tr, s + 2, b);
        blockers.push(this.blocker(a.x, a.y, a.z, Math.atan2(b.x - a.x, b.z - a.z), TRUCK_HX, 4, true, tr));
      }
    }
    this.pool.used = 0;
    for (const tr of this.trucks) {
      if (tr.state === 'away') {
        tr.timer -= dt;
        if (tr.timer <= 0 && !active.some((o) => o.s < SPACING * 1.5)) {
          tr.state = 'drive';
          tr.s = 0;
          tr.v = 6;
          tr.load = 0;
        }
        continue;
      }
      if (tr.state === 'loading') {
        tr.v = 0;
        continue;
      }
      const loaded = tr.load > 0.99;
      let vmax = this.cruise(tr.s, loaded);
      let stopAt = Infinity;
      if (!loaded && tr.s < this.loadS) stopAt = this.loadS;
      const idx = active.indexOf(tr);
      const ahead = active[idx + 1];
      if (ahead) stopAt = Math.min(stopAt, ahead.s - SPACING);
      // A machine in the truck's path ahead (not just beside the road): stop short of it. If it stays
      // stopped, pull round it where the road leaves room (clear ground, nothing coming); else wait.
      // (While pulling round, blocked() follows the swung-out path, with less side room at creep speed.)
      let brake = 2;
      let hit = this.blocked(tr, tr.s, LOOK_AHEAD, blockers, !!tr.by);
      if (hit && !hit.m.moving && !(ahead && ahead.s < hit.s + TRUCK_HZ)) {
        // (A truck queued ahead of it at the same machine goes round first.) Already pulling round
        // something, it plans on from where it is: further out, or back into lane.
        tr.wait += dt;
        if (tr.wait > BYPASS_WAIT) {
          tr.wait = 0;
          const plan = this.planBypass(tr, hit, blockers);
          if (plan) {
            tr.by = plan;
            tr.stall = 0;
            hit = this.blocked(tr, tr.s, LOOK_AHEAD, blockers, true);
          }
        }
      } else tr.wait = 0;
      // Held up before it had swung out (something came into the gap): give the plan up, think again.
      if (tr.by && tr.v < 0.1 && Math.abs(this.lateral(tr, tr.s)) < 0.3) tr.stall += dt;
      else tr.stall = 0;
      if (tr.stall > BYPASS_GIVE_UP) {
        tr.by = null;
        tr.stall = 0;
      }
      if (hit) {
        // Short of a moving machine; well short of a stopped one, to leave room to swing out.
        stopAt = Math.min(stopAt, hit.s - (hit.m.moving || tr.by ? 2 : 6));
        brake = 4;
      }
      if (tr.by) {
        vmax = Math.min(vmax, 3);
        if (tr.s > tr.by.r1) tr.by = null;
      }
      const allow = Math.sqrt(2 * 1.3 * Math.max(0, stopAt - tr.s));
      const target = Math.min(vmax, allow);
      tr.v += Math.max(-brake * dt, Math.min(0.9 * dt, target - tr.v));
      tr.v = Math.max(0, tr.v);
      tr.s += tr.v * dt;
      // In line for the excavator: stopped at its loading point's back, or behind a truck that is.
      const inLine = !loaded && tr.s < this.loadS && !tr.by && !hit && (ahead ? ahead.s - tr.s < SPACING + 8 && (ahead.state === 'loading' || ahead.queued > 0) : false);
      tr.queued = inLine && (tr.v < 0.3 || tr.queued > 0) ? tr.queued + dt : 0;
      tr.spin -= (tr.v * dt) / TRUCK.tyreR;
      if (!loaded && tr.s >= this.loadS - 0.5 && tr.v < 0.25) {
        tr.state = 'loading';
        tr.s = this.loadS;
        tr.queued = 0;
      }
      if (tr.s >= route.length) {
        // Out of the pit to the crusher and back: five to seven minutes, which matches the six trucks
        // to the excavator (a truck every 2.5 min or so against its 2.8 min to load one; at most about
        // one waits). A shorter trip queued two to four under it all the time.
        tr.state = 'away';
        tr.timer = 300 + Math.random() * 120;
        tr.queued = 0;
        if (loaded) this.count.out++;
      }
    }
    // The excavator holds still while the dozer works close to it.
    const ep = this.exc.group.position;
    const near = machines.some((m) => Math.hypot(m.x - ep.x, m.z - ep.z) < 16 && Math.abs(m.y - ep.y) < 6);
    this.excWaits = near;
    this.count.time += dt;
    if (this.excTruck && !near) this.count.loading += dt;
    if (!near) this.updateExcavator(dt);
    this.place(dt, c, d);
  }

  private readonly blockers: Blocker[] = [];
  private readonly pool = { list: [] as Blocker[], used: 0 };
  private statics: readonly Obstacle[] = [];
  private readonly pa = new Vector3();
  private readonly pb = new Vector3();

  /** A blocker from the pool (they are rebuilt every step). */
  private blocker(x: number, y: number, z: number, yaw: number, hx: number, hz: number, moving: boolean, self: Truck | null): Blocker {
    const p = this.pool;
    let o = p.list[p.used];
    if (!o) p.list.push((o = { x: 0, y: 0, z: 0, yaw: 0, hx: 0, hz: 0, moving: false, self: null }));
    p.used++;
    o.x = x;
    o.y = y;
    o.z = z;
    o.yaw = yaw;
    o.hx = hx;
    o.hz = hz;
    o.moving = moving;
    o.self = self;
    return o;
  }

  /** Fixed things beside the road (light towers, poles, rocks): a truck pulling round a machine keeps off them. */
  setStatic(obstacles: readonly Obstacle[]): void {
    this.statics = obstacles;
  }

  /** The truck's sideways shift at s along the road (its bypass, eased in and out). */
  private lateral(tr: Truck, s: number): number {
    const by = tr.by;
    if (!by) return 0;
    const ease = (k: number) => {
      const x = Math.max(0, Math.min(1, k));
      return x * x * (3 - 2 * x);
    };
    if (s <= by.s0) return by.off0 + (by.off - by.off0) * ease((s - by.r0) / Math.max(1, by.s0 - by.r0));
    if (s <= by.s1) return by.off;
    return by.off * ease((by.r1 - s) / Math.max(1, by.r1 - by.s1));
  }

  /** A point on the truck's path at s (on its lane, shifted sideways where it is pulling round something). */
  private pointAt(tr: Truck, s: number, out: Vector3, off = this.lateral(tr, s)): Vector3 {
    this.route.at(s, out);
    if (off === 0) return out;
    const n = this.route.at(s + 1, this.pa).sub(this.route.at(s - 1, this.pb));
    const l = Math.hypot(n.x, n.z) || 1;
    const x = out.x + (-n.z / l) * off;
    const z = out.z + (n.x / l) * off;
    out.y += this.terrain.height(x, z) - this.terrain.height(out.x, out.z);
    out.x = x;
    out.z = z;
    return out;
  }

  /** The first blocker the truck's box would meet going from s0 over `dist` metres (with room to spare: less creeping past), and where. */
  private blocked(tr: Truck, s0: number, dist: number, blockers: readonly Blocker[], passing: boolean): { s: number; m: Blocker } | null {
    const { a, b } = this.tmp;
    const room = passing ? ROOM_PASSING : ROOM;
    const ahead = passing ? ROOM_AHEAD_PASSING : ROOM_AHEAD;
    for (let d = 0; d <= dist; d += 2) {
      const s = s0 + d;
      this.pointAt(tr, s, a);
      let yaw = NaN;
      for (const m of blockers) {
        if (m.self === tr) continue;
        const dx = m.x - a.x;
        const dz = m.z - a.z;
        if (Math.abs(a.y - m.y) > 6 || dx * dx + dz * dz > 24 * 24) continue;
        if (Number.isNaN(yaw)) {
          this.pointAt(tr, s + 2, b);
          yaw = Math.atan2(b.x - a.x, b.z - a.z);
        }
        if (boxesOverlap(dx, dz, yaw, TRUCK_HX + (m.self ? ROOM_PASSING : room), TRUCK_HZ + ahead, m.yaw, m.hx, m.hz)) return { s, m };
      }
    }
    return null;
  }

  /**
   * A way past a stopped machine first met at hit.s: creeping by in lane if that leaves room, else the
   * smallest sideways shift, either side, whose path (eased out from where the truck is, and back into
   * lane once the lane is clear) clears it and everything else, stays on ground about as level as the
   * road (not over a bench edge or up the wall), and meets no other truck: none standing on it, none
   * coming that could not stop short of it.
   */
  private planBypass(tr: Truck, hit: { s: number; m: Blocker }, blockers: readonly Blocker[]): Bypass | null {
    const { a, b, c } = this.tmp;
    // Back in lane once the lane itself is clear of stopped machines again (one may be several boxes: the truck's two units).
    // (From where it is: pulling round one thing already, the lane beside it may be taken too.)
    const off0 = this.lateral(tr, tr.s);
    const was = tr.by;
    tr.by = null;
    let last = hit.s;
    for (let s = tr.s + 2; s < hit.s + 60; s += 2) {
      const h = this.blocked(tr, s, 0, blockers, false);
      if (h && !h.m.moving) last = Math.max(last, s);
    }
    const s0 = Math.max(hit.s - 2, tr.s + 10);
    const r0 = Math.max(tr.s, s0 - BYPASS_RAMP);
    const s1 = Math.max(s0, last + 2);
    const r1 = s1 + BYPASS_RAMP;
    const t = this.terrain;
    const others = this.trucks.filter((o) => o !== tr && o.state !== 'away' && !(o.s < tr.s && o.s > tr.s - 80)); // (not those following it)
    const offs = [0];
    for (let o = 1; o <= 11; o++) offs.push(o, -o);
    for (const off of offs) {
      tr.by = { off0, r0, s0, s1, r1, off };
      let ok = true;
      for (let s = r0; s <= r1 && ok; s += 2) {
        const p = this.pointAt(tr, s, a);
        const q = this.route.at(s, b);
        this.route.at(s + 2, c).sub(q);
        const l = Math.hypot(c.x, c.z) || 1;
        const rx = -c.z / l;
        const rz = c.x / l;
        const yaw = Math.atan2(c.x, c.z);
        // Level enough across the truck's width, and close to the road's own height.
        for (const w of [-TRACK_HX, 0, TRACK_HX]) if (Math.abs(t.height(p.x + rx * w, p.z + rz * w) - q.y) > 0.9) ok = false;
        // Nothing fixed in the way.
        for (const st of this.statics) {
          const dx = st.x - p.x;
          const dz = st.z - p.z;
          if (ok && dx * dx + dz * dz < 20 * 20 && boxesOverlap(dx, dz, yaw, TRUCK_HX + 0.6, TRUCK_HZ, st.yaw ?? 0, st.hx ?? st.r ?? 0, st.hz ?? st.r ?? 0)) ok = false;
        }
        // No truck standing there, or coming on too fast to stop short of it (its box stretched over its stopping distance).
        for (const ot of others) {
          if (!ok) break;
          const reach = ot.v > 0.5 ? (ot.v * ot.v) / 8 + 8 : 1;
          const fx = ot.cx + Math.sin(ot.yaw) * reach * 0.5;
          const fz = ot.cz + Math.cos(ot.yaw) * reach * 0.5;
          const dx = fx - p.x;
          const dz = fz - p.z;
          if (dx * dx + dz * dz < 40 * 40 && boxesOverlap(dx, dz, yaw, TRUCK_HX + ROOM_PASSING, TRUCK_HZ + 1, ot.yaw, TRUCK_HX, TRUCK_HZ + reach * 0.5)) ok = false;
        }
      }
      if (ok && this.blocked(tr, tr.s, r1 - tr.s, blockers, true)) ok = false;
      tr.by = was;
      if (ok) return { off0, r0, s0, s1, r1, off };
    }
    return null;
  }

  private updateExcavator(dt: number): void {
    if (!this.excTruck) {
      const next = this.trucks.find((t) => t.state === 'loading' && t.load < 0.99);
      if (next) {
        this.excTruck = next;
        this.passes = 0;
      }
    }
    const before = this.excT;
    this.excT += dt;
    const truck = this.excTruck;
    if (before < DUMP_T && this.excT >= DUMP_T) {
      const at = this.exc.bucketPoint(new Vector3());
      this.dust.burst(at, truck ? 10 : 6, 3, 3, 0.22);
      if (truck) {
        truck.load = Math.min(1, truck.load + 1 / EXC_PASSES + 1e-3);
        this.passes++;
      }
    }
    if (this.excT >= CYCLE_T) {
      this.excT -= CYCLE_T;
      if (truck && truck.load >= 0.99) {
        truck.state = 'drive';
        truck.v = 0;
        this.excTruck = null;
      }
    }
    if (this.excT > 2 && this.excT < 5 && Math.random() < dt * 3) this.dust.burst(this.exc.bucketPoint(new Vector3()), 1, 2, 2.2, 0.16);
    const [sw, boom, stick, bucket] = cyclePose(this.excT);
    this.exc.setPose(sw * (truck ? this.swingToTruck : this.swingIdle), boom, stick, bucket);
  }

  /**
   * Dev: the excavator loading a truck parked at the loading point, through its whole cycle (swung
   * to the truck): how near its bucket comes to the body's sides (or the canopy) where it is over
   * them (m, and when in the cycle), and at the dump where its mouth is in the truck's frame
   * (x right, y up, z back) and whether that is over the body. Its pose is put back.
   */
  dumpCheck(): { clear: number; clearAt: number; mouth: [number, number, number]; inBody: boolean } {
    const e = this.exc;
    const keep: [number, number, number, number] = [e.upper.rotation.y, e.boom.rotation.x, e.stick.rotation.x, e.bucket.rotation.x];
    const f = this.route.at(this.loadS + 3.3, new Vector3());
    const r = this.route.at(this.loadS - 3.3, new Vector3());
    const truck = new Matrix4().lookAt(r, f, new Vector3(0, 1, 0)).setPosition(f.clone().add(r).multiplyScalar(0.5)).invert();
    const fromWorld = this.group.matrixWorld.clone().invert();
    const shell = e.bucket.getObjectByName('excavator-bucket') as Object3D;
    const v = new Vector3();
    let clear = Infinity;
    let clearAt = 0;
    // The whole cycle, a tenth of a second at a time: the bucket never comes down into the truck.
    for (let t = 0; t < CYCLE_T; t += 0.1) {
      const [sw, boom, stick, bucket] = cyclePose(t);
      e.setPose(sw * this.swingToTruck, boom, stick, bucket);
      // Bucket -> traffic frame -> truck frame.
      const toTruck = truck.clone().multiply(fromWorld).multiply(shell.matrixWorld);
      for (const o of shell.children) {
        const pos = (o as Mesh).geometry.getAttribute('position');
        const mo = toTruck.clone().multiply(o.matrix);
        for (let i = 0; i < pos.count; i += 2) {
          v.fromBufferAttribute(pos, i).applyMatrix4(mo);
          if (Math.abs(v.x) > 3.8 || v.z > 6.7 || v.z < -7) continue;
          const c = v.y - (v.z < -3.75 ? 6.7 : truckSideAt(v.z));
          if (c < clear) {
            clear = c;
            clearAt = t;
          }
        }
      }
    }
    const [sw, boom, stick, bucket] = cyclePose(DUMP_T);
    e.setPose(sw * this.swingToTruck, boom, stick, bucket);
    const mouth = e.bucketPoint(new Vector3()).applyMatrix4(fromWorld).applyMatrix4(truck);
    e.setPose(...keep);
    const q = (n: number) => Math.round(n * 100) / 100;
    return { clear: q(clear), clearAt: q(clearAt), mouth: [q(mouth.x), q(mouth.y), q(mouth.z)], inBody: Math.abs(mouth.x) < 3.48 && mouth.z > -3.6 && mouth.z < 6.7 };
  }

  private place(dt: number, f: Vector3, r: Vector3): void {
    const m = this.m;
    const zero = new Matrix4().makeScale(0, 0, 0);
    const up = new Vector3(0, 1, 0);
    const q = new Quaternion();
    const wheelM = new Matrix4();
    const spinM = new Matrix4();
    const centre = new Vector3();
    const v = new Vector3();
    this.trucks.forEach((tr, i) => {
      if (tr.state === 'away') {
        for (const im of this.bodies) im.setMatrixAt(i, zero);
        for (const im of this.wheels) for (let w = 0; w < TRUCK.wheels.length; w++) im.setMatrixAt(i * TRUCK.wheels.length + w, zero);
        this.loads.setMatrixAt(i, zero);
        this.shadows.setMatrixAt(i, zero);
        return;
      }
      this.pointAt(tr, tr.s + 3.3, f);
      this.pointAt(tr, tr.s - 3.3, r);
      centre.addVectors(f, r).multiplyScalar(0.5);
      // +Z of the model points backward: look from the rear axle toward the front.
      m.lookAt(r, f, up);
      m.setPosition(centre);
      tr.cx = centre.x;
      tr.cy = centre.y;
      tr.cz = centre.z;
      tr.yaw = Math.atan2(f.x - r.x, f.z - r.z);
      for (const im of this.bodies) im.setMatrixAt(i, m);
      TRUCK.wheels.forEach(([x, z], w) => {
        spinM.makeRotationX(tr.spin + w * 0.7);
        wheelM.makeTranslation(x, TRUCK.tyreR, z).multiply(spinM);
        wheelM.premultiply(m);
        for (const im of this.wheels) im.setMatrixAt(i * TRUCK.wheels.length + w, wheelM);
      });
      if (tr.load > 0.01) {
        wheelM.makeScale(1, tr.load, 1).premultiply(m);
        this.loads.setMatrixAt(i, wheelM);
      } else this.loads.setMatrixAt(i, zero);
      // Blob shadow on the ground, shifted away from the sun.
      const sx = centre.x + SHADOW_SHIFT.x;
      const sz = centre.z + SHADOW_SHIFT.z;
      const yaw = Math.atan2(f.x - r.x, f.z - r.z);
      q.setFromAxisAngle(up, yaw);
      wheelM.compose(v.set(sx, this.terrain.height(sx, sz) + 0.06, sz), q, new Vector3(8.5, 1, 15));
      this.shadows.setMatrixAt(i, wheelM);
      // Dust off the rear wheels.
      if (tr.v > 1.5) {
        tr.dustAcc += dt * tr.v * 0.9;
        while (tr.dustAcc >= 1) {
          tr.dustAcc -= 1;
          const side = Math.random() < 0.5 ? -2.7 : 2.7;
          const p = new Vector3(side, 0.7, 4.8).applyMatrix4(m);
          const vel = new Vector3((Math.random() - 0.5) * 1.2, 0.5 + Math.random() * 0.6, 1.5 + Math.random()).transformDirection(m).multiplyScalar(1.6);
          this.dust.emit(p, vel, 6 + Math.random() * 4, 1.2, 6.5 + Math.random() * 3, 0.11 + Math.min(0.08, tr.v * 0.008), DUST_COLOUR, 0.12);
        }
      }
    });
    for (const im of [...this.bodies, ...this.wheels, this.loads, this.shadows]) im.instanceMatrix.needsUpdate = true;
  }
}

/** Evenly spaced points along a smooth curve through `pts`. */
function resample(pts: Vector3[], step: number): Vector3[] {
  const curve = new CatmullRomCurve3(pts, false, 'centripetal');
  const n = Math.max(2, Math.round(curve.getLength() / step));
  return curve.getSpacedPoints(n);
}

/** Shift a polyline sideways (positive = to the right of travel), in x/z. */
function offset(pts: Vector3[], d: number): Vector3[] {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const hx = b.x - a.x;
    const hz = b.z - a.z;
    const l = Math.hypot(hx, hz) || 1;
    return new Vector3(p.x + (-hz / l) * d, p.y, p.z + (hx / l) * d);
  });
}

/** A heap of loose material: a lumpy half-ellipsoid. */
export function lumpyMound(rx: number, ry: number, rz: number, seed: number): SphereGeometry {
  const g = new SphereGeometry(1, 36, 14, 0, Math.PI * 2, 0, Math.PI / 2);
  const n = new Simplex(seed);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const k = 1 + 0.16 * n.noise(x * 2.1, z * 2.1) + 0.09 * n.noise(x * 6 + 4, z * 6) + 0.05 * n.noise(x * 13, z * 13 - 2);
    p.setXYZ(i, x * rx * (1 + 0.1 * n.noise(z * 3, 1)), Math.max(0, y * ry * k), z * rz);
  }
  g.computeVertexNormals();
  return g;
}

/** Soft rounded-rectangle shadow. */
function blobTexture(): Texture {
  const S = 64;
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = Math.abs((x + 0.5) / S - 0.5) * 2;
      const v = Math.abs((y + 0.5) / S - 0.5) * 2;
      const d = Math.pow(Math.pow(u, 4) + Math.pow(v, 4), 0.25);
      const a = Math.max(0, Math.min(1, (1 - d) / 0.35));
      const i = (y * S + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(a * a * 255);
    }
  }
  const t = new DataTexture(data, S, S, RGBAFormat);
  t.magFilter = t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}
