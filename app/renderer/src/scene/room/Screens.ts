import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  Group,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  type MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  type Texture,
  Vector3,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type { ScreenPlace } from '../../screens/ScreenManager';
import { directionFromAngles, type ScreenLayout, type VirtualScreen } from '../../screens/VirtualScreen';
import { EYE_H } from './HoloRoom';
import { MAX_LIT, type ScreenLight, TILE } from './screenLight';

/**
 * The computer's screens as things in the hall: thin panels on wires from the ceiling, behind the
 * hologram table, let down and drawn up like a war room's. They are part of the room's picture, so the
 * hologram, the lamps and the furniture stand before them as they should; what they show is kept as it
 * is (RoomPass leaves it out of the film response). They light the hall about them, and the polished
 * floor mirrors them (screenLight.ts, in the baked materials).
 *
 * Their places are those of the workspace's screens (angles and a distance from the start point), so
 * they are moved, resized and entered as anywhere else; this only keeps them inside the hall.
 */

/** Where the panels may hang (room frame): clear of the walls, the glass, the beams and the floor. */
const LOW = new Vector3(-7.1, 0.12, -8.35);
const TOP = new Vector3(7.1, 4.36, 4.3);
/** The ceiling's boards: what is above them isn't seen. */
const CEILING = 4.8;
/** The panel's frame round the picture, its thickness, the wire's (m). */
const RIM = 0.011;
const THICK = 0.024;
const WIRE = 0.0028;
/** How long a panel takes on its way down (s). */
const DOWN = 1.7;

/** Where one stands to work with them: how far back, and how the hologram stands then (lower, so that it leaves the screens free). */
export const DESK = { tilt: 18, lift: 0.3, z: 1.2 };
/** As seen from there: a screen's largest width and height (degrees). */
const WIDE = 36;
const HIGH = 20.4;
/**
 * The spots, in the order they are taken: the way there from the desk (degrees, left positive), how far,
 * and the lower edge's height. The first is over the hologram; the board stands between it and the third.
 */
const SPOTS: Array<[yaw: number, away: number, low: number]> = [
  [0, 8.1, 0.92],
  [37.6, 7.2, 0.95],
  [-52.5, 6.3, 1.2],
  [75.5, 5.2, 1.3],
  [-91, 5.2, 1.3],
  [113, 4.6, 1.3],
  [-128, 4.4, 1.3],
];

const START = new Vector3(0, EYE_H, 0);
const UNIT = new Vector3(1, 1, 1);
const PLANE = new PlaneGeometry(1, 1);
const BOX = new BoxGeometry(1, 1, 1);
const ROD = new CylinderGeometry(1, 1, 1, 8, 1, true).translate(0, 0.5, 0);
/** The frame's edge while the cursor is on the screen's display, or it is selected, or pointed at (light, linear). */
const MARKS = { active: new Color(0.25, 2.6, 0.7), selected: new Color(0.5, 1.25, 2.6), hover: new Color(0.35, 0.42, 0.5) };

/** One screen's panel. */
class Panel {
  readonly group = new Group();
  readonly picture: Mesh<PlaneGeometry, MeshBasicMaterial>;
  readonly wires: Mesh[];
  private readonly body: Mesh;
  /** What its works are in, on its back. */
  private readonly works: Mesh;
  private readonly edge: Mesh<PlaneGeometry, MeshBasicMaterial>;
  /** Where it hangs when it is down (room frame): its middle and how it is turned; its picture's size. */
  readonly at = new Vector3();
  readonly turn = new Quaternion();
  w = 1;
  h = 1;
  /** 0: up over the ceiling, 1: down; and how far its picture has come on. */
  down = 0;
  lit = 0;
  /** Still one of the screens. */
  here = true;
  readonly right = new Vector3();
  readonly up = new Vector3();
  private readonly v = new Vector3();

  constructor(body: MeshStandardMaterial) {
    this.body = new Mesh(BOX, body);
    this.works = new Mesh(BOX, body);
    // (Outside the film response, alpha 0 says so: RoomPass.)
    const picture = new MeshBasicMaterial({ toneMapped: false });
    picture.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', 'gl_FragColor = vec4(outgoingLight, 0.0);');
    };
    picture.customProgramCacheKey = () => 'holo-room-screen';
    this.picture = new Mesh(PLANE, picture);
    this.edge = new Mesh(PLANE, new MeshBasicMaterial({ toneMapped: false }));
    this.wires = [0, 1].map(() => new Mesh(ROD, body));
    this.group.add(this.body, this.works, this.edge, this.picture, ...this.wires);
    for (const m of this.group.children) m.matrixAutoUpdate = false;
  }

  /** How far it is drawn up now (m). */
  get lift(): number {
    const k = this.down;
    const eased = k * k * k * (k * (k * 6 - 15) + 10);
    return (1 - eased) * (CEILING + 0.05 - (this.at.y - this.high));
  }

  /** Half its height as it hangs (m, upright). */
  private get high(): number {
    return (Math.abs(this.up.y) * this.h) / 2 + (Math.abs(this.right.y) * this.w) / 2 + RIM + THICK;
  }

  place(l: ScreenLayout, s: VirtualScreen): void {
    this.at.copy(s.group.position).add(START);
    this.turn.copy(s.group.quaternion);
    this.w = l.width;
    this.h = l.height;
    this.right.set(1, 0, 0).applyQuaternion(this.turn);
    this.up.set(0, 1, 0).applyQuaternion(this.turn);
  }

  /** What it shows now, and its frame's edge. */
  show(texture: Texture | null, mark: VirtualScreen['mark']): void {
    const m = this.picture.material;
    if (m.map !== texture) {
      m.map = texture;
      m.needsUpdate = true;
    }
    m.color.setScalar(this.lit);
    // (Off, the dark panel itself is seen, the hall in it.)
    this.picture.visible = !!texture && this.lit > 0;
    this.edge.visible = !!mark && this.down >= 1;
    if (mark) this.edge.material.color.copy(MARKS[mark]);
  }

  lay(): void {
    const y = this.at.y + this.lift;
    const { x, z } = this.at;
    const { w, h, turn, v } = this;
    const put = (o: Mesh, fwd: number, sx: number, sy: number, sz: number) => {
      v.set(0, 0, fwd).applyQuaternion(turn);
      o.matrix.compose(v.set(v.x + x, v.y + y, v.z + z), turn, SIZE.set(sx, sy, sz));
      o.matrixWorldNeedsUpdate = true;
    };
    // (Its front a little before the screen's own plane, where the pointer meets it.)
    put(this.body, -THICK / 2, w + 2 * RIM, h + 2 * RIM, THICK);
    put(this.works, -THICK - 0.014, w * 0.46, h * 0.5, 0.028);
    put(this.edge, 0.001, w + 2 * RIM, h + 2 * RIM, 1);
    put(this.picture, 0.002, w, h, 1);
    for (const [i, o] of this.wires.entries()) {
      v.set((i ? 0.37 : -0.37) * w, h / 2 + RIM * 0.5, -THICK / 2).applyQuaternion(turn);
      const top = CEILING - (v.y + y);
      o.visible = top > 0.01;
      o.matrix.compose(v.set(v.x + x, v.y + y, v.z + z), LEVEL, SIZE.set(WIRE, Math.max(top, 0.01), WIRE));
      o.matrixWorldNeedsUpdate = true;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.picture.material.dispose();
    this.edge.material.dispose();
  }
}
const SIZE = new Vector3();
const LEVEL = new Quaternion();

export class HungScreens implements ScreenPlace {
  readonly key = 'room';
  /** In the room's scene. */
  readonly group = new Group();
  /** Wanted: let down, or drawn up. */
  up = true;
  /** How many of them light the hall (detail.ts). */
  most = MAX_LIT;
  private readonly panels = new Map<string, Panel>();
  private readonly small: WebGLRenderTarget;
  private readonly quad: FullScreenQuad;
  private readonly shrink: ShaderMaterial;
  private since = 1;
  private readonly m = new Matrix4();
  private readonly v = new Vector3();

  /** `body`: what the panels and their wires are made of; `light`: what the hall's materials read of them (null: they don't light it). */
  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly body: MeshStandardMaterial,
    private readonly light: ScreenLight | null,
  ) {
    this.group.name = 'screens';
    this.small = new WebGLRenderTarget(TILE * MAX_LIT, TILE, { type: HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter });
    this.shrink = new ShaderMaterial({
      uniforms: { tFrom: { value: null }, uDecode: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      // (A video comes as it is coded: three decodes it in its own materials only.)
      fragmentShader: /* glsl */ `
varying vec2 vUv; uniform sampler2D tFrom; uniform float uDecode;
void main() {
  vec3 c = vec3(0.0);
  for (int y = 0; y < 6; y++) for (int x = 0; x < 6; x++) {
    vec3 s = texture2D(tFrom, vUv + (vec2(x, y) - 2.5) / 6.0 / ${TILE.toFixed(1)}).rgb;
    c += uDecode > 0.5 ? pow(s, vec3(2.2)) : s;
  }
  gl_FragColor = vec4(c / 36.0, 1.0);
}`,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.quad = new FullScreenQuad(this.shrink);
    if (light) light.tScreens.value = this.small.texture;
  }

  /** Is any of them to be seen? */
  get any(): boolean {
    return this.group.children.length > 0;
  }

  /** Once a frame. `screens`: those that show something now (none while they are put away: the panels are drawn up dark). */
  update(dt: number, screens: readonly VirtualScreen[]): void {
    for (const p of this.panels.values()) p.here = false;
    for (const s of screens) {
      let p = this.panels.get(s.id);
      if (!p) {
        this.panels.set(s.id, (p = new Panel(this.body)));
        this.group.add(p.group);
      }
      p.here = true;
      p.place(s.layout, s);
      p.show(s.source.texture, s.mark);
    }
    for (const [id, p] of this.panels) {
      const on = this.up && p.here;
      if (!p.here) p.show(null, null);
      p.down = MathUtils.clamp(p.down + ((on ? 1 : -1.25) * dt) / DOWN, 0, 1);
      // Its picture comes on as it settles.
      p.lit = MathUtils.clamp(p.lit + (on && p.down > 0.72 ? dt / 0.45 : -dt / 0.12), 0, 1);
      if (!on && p.down <= 0) {
        p.dispose();
        this.panels.delete(id);
      } else p.lay();
    }
    this.shine(dt, screens);
  }

  /** What the hall's surfaces are told of them. */
  private shine(dt: number, screens: readonly VirtualScreen[]): void {
    const l = this.light;
    if (!l) return;
    const lit = screens.slice(0, this.most);
    l.uScreens.value = lit.length;
    if (!lit.length) return;
    this.since += dt;
    const again = this.since > 0.1;
    if (again) this.since = 0;
    const was = this.renderer.getRenderTarget();
    const auto = this.renderer.autoClear;
    this.renderer.autoClear = false;
    for (const [i, s] of lit.entries()) {
      const p = this.panels.get(s.id)!;
      l.uScreenAt.value[i].set(p.at.x, p.at.y + p.lift, p.at.z, p.lit);
      l.uScreenR.value[i].copy(p.right).multiplyScalar(p.w / 2);
      l.uScreenU.value[i].copy(p.up).multiplyScalar(p.h / 2);
      if (!again) continue;
      const t = s.source.texture as Texture & { isVideoTexture?: boolean };
      this.shrink.uniforms.tFrom.value = t;
      this.shrink.uniforms.uDecode.value = t.isVideoTexture ? 1 : 0;
      this.small.viewport.set(i * TILE, 0, TILE, TILE);
      // (The smaller copies are made once, with the last of them.)
      this.small.texture.generateMipmaps = i === lit.length - 1;
      this.renderer.setRenderTarget(this.small);
      this.quad.render(this.renderer);
    }
    this.renderer.autoClear = auto;
    this.renderer.setRenderTarget(was);
  }

  /** The nearest panel a ray (room frame) meets, how far along it (Infinity: none). From the back too. */
  along(origin: Vector3, dir: Vector3): number {
    let least = Infinity;
    for (const p of this.panels.values()) {
      this.v.crossVectors(p.right, p.up);
      const down = this.v.dot(dir);
      if (Math.abs(down) < 1e-5) continue;
      const [cx, cy, cz] = [p.at.x - origin.x, p.at.y + p.lift - origin.y, p.at.z - origin.z];
      const t = (this.v.x * cx + this.v.y * cy + this.v.z * cz) / down;
      if (t <= 0 || t >= least) continue;
      this.v.set(dir.x * t - cx, dir.y * t - cy, dir.z * t - cz);
      if (Math.abs(this.v.dot(p.right)) < p.w / 2 + RIM && Math.abs(this.v.dot(p.up)) < p.h / 2 + RIM) least = t;
    }
    return least;
  }

  /** Is a point (room frame) behind one of the panels, for that eye? */
  hides(eye: Vector3, p: Vector3): boolean {
    if (!this.panels.size) return false;
    const d = this.way.copy(p).sub(eye);
    const far = d.length();
    return this.along(eye, d.divideScalar(far)) < far - 0.02;
  }
  private readonly way = new Vector3();

  // ---- their places (ScreenPlace) ----------------------------------------------

  /**
   * Inside the hall: it slides along the ceiling and the floor, comes nearer where a wall or the glass is in its way,
   * and is made smaller only when the hall hasn't room for it. (One that fits is left as it is.)
   */
  fit(l: ScreenLayout): void {
    const least = 1.1;
    l.distance = Math.max(least, l.distance);
    for (let i = 0; i < 12; i++) {
      let done = true;
      const shrink = (k: number) => {
        if (k >= 1 - 1e-9) return;
        done = false;
        l.width *= k;
        l.height *= k;
      };
      let { d, r, u } = axes(l);
      const reach = (k: 'x' | 'y' | 'z') => (Math.abs(r[k]) * l.width + Math.abs(u[k]) * l.height) / 2;
      const [over, under] = [TOP.y - START.y, START.y - LOW.y];
      shrink((over + under) / (2 * reach('y')));
      const y = d.y * l.distance;
      const at = MathUtils.clamp(y, reach('y') - under, over - reach('y'));
      if (Math.abs(at - y) > 1e-6) {
        done = false;
        l.pitch = MathUtils.radToDeg(Math.asin(MathUtils.clamp(at / l.distance, -1, 1)));
        ({ d, r, u } = axes(l));
      }
      for (const k of ['x', 'z'] as const) {
        const ahead = d[k] >= 0 ? TOP[k] - START[k] : START[k] - LOW[k];
        const behind = d[k] >= 0 ? START[k] - LOW[k] : TOP[k] - START[k];
        const way = Math.abs(d[k]);
        shrink(Math.max(0.02, ahead - way * least) / reach(k));
        if (way * l.distance > ahead - reach(k) + 1e-6) {
          done = false;
          l.distance = Math.max(least, (ahead - reach(k)) / way);
        }
        shrink((behind + way * l.distance) / reach(k));
      }
      if (done) return;
    }
  }

  put(aspect: number, taken: readonly ScreenLayout[]): Pick<ScreenLayout, 'yaw' | 'pitch' | 'distance' | 'width' | 'height'> {
    const at = (l: ScreenLayout) => directionFromAngles(l.yaw, l.pitch).multiplyScalar(l.distance).add(START);
    const spot = (s: (typeof SPOTS)[number]) => {
      const [yaw, away, low] = s;
      const width = 2 * away * Math.tan(MathUtils.degToRad(Math.min(WIDE / 2, MathUtils.radToDeg(Math.atan(Math.tan(MathUtils.degToRad(HIGH / 2)) * aspect)))));
      const a = MathUtils.degToRad(yaw);
      return { p: new Vector3(-Math.sin(a) * away, low + width / aspect / 2, DESK.z - Math.cos(a) * away), width };
    };
    const free = SPOTS.find((s) => {
      const { p, width } = spot(s);
      return taken.every((l) => at(l).distanceTo(p) > (width + l.width) * 0.42);
    });
    const { p, width } = spot(free ?? SPOTS[taken.length % SPOTS.length]);
    const v = p.sub(START);
    const distance = v.length();
    return { yaw: MathUtils.radToDeg(Math.atan2(-v.x, -v.z)), pitch: MathUtils.radToDeg(Math.asin(v.y / distance)), distance, width, height: width / aspect };
  }

  /** How it hangs (for the tests): its corners in the room. */
  corners(id: string): Vector3[] | null {
    const p = this.panels.get(id);
    if (!p) return null;
    this.m.compose(this.v.copy(p.at).setY(p.at.y + p.lift), p.turn, UNIT);
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => new Vector3((x * p.w) / 2, (y * p.h) / 2, 0).applyMatrix4(this.m));
  }

  panel(id: string): { down: number; lit: number } | null {
    return this.panels.get(id) ?? null;
  }

  /** Down (or up) at once, without the way there. */
  settle(): void {
    for (const p of this.panels.values()) p.down = p.lit = this.up && p.here ? 1 : 0;
  }
}

/** The way to a screen, its right and its up, as it faces the start point. */
function axes(l: ScreenLayout): { d: Vector3; r: Vector3; u: Vector3 } {
  const [y, p] = [MathUtils.degToRad(l.yaw), MathUtils.degToRad(l.pitch)];
  return {
    d: directionFromAngles(l.yaw, l.pitch),
    r: new Vector3(Math.cos(y), 0, -Math.sin(y)),
    u: new Vector3(Math.sin(y) * Math.sin(p), Math.cos(p), Math.cos(y) * Math.sin(p)),
  };
}
