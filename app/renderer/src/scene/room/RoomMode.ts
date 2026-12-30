import { MathUtils, type PerspectiveCamera, Ray, Vector3, type WebGLRenderer } from 'three';
import type { ModelGallery } from '../../models/ModelGallery';
import { ModelStage } from '../../models/ModelStage';
import { Slices } from '../../perf/slices';
import type { ScreenManager } from '../../screens/ScreenManager';
import type { MineScene } from '../mine/MineScene';
import { mineHost } from '../mine/host';
import { Board } from './Board';
import { DETAILS, RANGE } from './detail';
import { type DayTime, EYE_H, HoloRoom, STANDING, TABLE, WELL_R } from './HoloRoom';
import { HoloTable, type HoloStyle } from './HoloTable';
import { GroundLayer } from './GroundLines';
import { Labels } from './Labels';
import { Pen } from './Pen';
import { Review } from './Review';
import { RoomPass } from './RoomPass';
import { RouteLine } from './RouteLine';
import { DESK, HungScreens } from './Screens';

/** What stands on the table: the live mine, or the 3D models. */
export type RoomContent = 'mine' | 'models';

export interface RoomHooks {
  toast(msg: string): void;
  /** The table's content changed: the models are to be put out on its stage, or away. */
  content(c: RoomContent): void;
  models: ModelGallery;
  /** The computer's screens, and what is to know that they were let down or drawn up. */
  screens: ScreenManager;
  changed(): void;
  /** The room is being fetched: how much of it is there (0..1). */
  progress(share: number): void;
  /** The mine is ready for the table, and about to come up. */
  ready(): void;
  /** Pick a saved assessed run (null: none picked). */
  openRun(): Promise<unknown>;
  /** The instructor's console, on the laptop. */
  console(): void;
}

interface Kept {
  day?: DayTime;
  style?: HoloStyle;
  board?: boolean;
  screens?: boolean;
}

const STORE = 'vow.room';
/** Walking pace (m/s), and how near the walls and the well one may go (m). */
const PACE = 1.7;
const WALLS = { x: 6.3, z0: -8.0, z1: 3.9 };
/**
 * How the hologram stands and how far back one starts, by how much the display shows at once.
 * Glasses show 29 degrees of height: there it is lifted and leans more, and one starts further
 * back, so that nearly all of it is in the picture with the head a little (some 10 degrees) down.
 */
const STANDS = {
  wide: { tilt: 20, lift: 0.72, z: 0 },
  narrow: { tilt: 25, lift: 1.1, z: 0.85 },
};
/** With a run or a scenario on the table one stands further back (m): the strip before it is in the picture too. */
const REVIEW_Z = { wide: 0.85, narrow: 1.5 };
/** Vertical field of view (degrees) under which a display counts as narrow. */
const NARROW_FOV = 40;
/** Turning by hand: how far the hologram turns, tilts (degrees) and slides (m, at the disc) for a radian of the pointer's way as the eye sees it. */
const TURN_GAIN = 3.2;
const TILT_GAIN = 90;
const HELD = new Set(['w', 'a', 's', 'd', 'i', 'k', 'j', 'l', 'z']);
/** With the models on the table also: moving the cut. */
const HELD_MODELS = new Set(['[', ']']);

/**
 * The holo room as a place to be in: walk round it, turn and scale what the table shows, pick a
 * machine to stay with. Main draws it in place of the scenery; the pointer's presses that land on
 * nothing else come here (Interaction's stage).
 */
export class RoomMode {
  readonly table = new HoloTable();
  readonly labels = new Labels();
  readonly board = new Board();
  /** What is laid over the hologram's ground: a road, the way of a run, what is drawn by hand. */
  readonly ground = new GroundLayer();
  readonly route = new RouteLine(this.ground);
  readonly review: Review;
  readonly pen: Pen;
  /** The computer's screens, hung behind the table. */
  readonly hung: HungScreens;
  /** What was pressed on, by its id (a board's line, a number): a drag from there may be its own. */
  private grip: string | null = null;
  private reviewing = false;
  /** Where the 3D models stand, when they are what the table shows. */
  readonly stage = new ModelStage();
  /** The machine pointed at. */
  private hot: string | null = null;
  readonly pass: RoomPass;
  content: RoomContent = 'mine';
  /** Where the viewer's start point stands in the room (m; the head moves from there). */
  readonly stand = new Vector3(0, EYE_H, 0);
  private readonly want = new Vector3(0, EYE_H, 0);
  private narrow = false;
  private walked = false;
  private shown = false;
  private readonly held = new Set<string>();
  private shift = false;
  private readonly ray = new Ray();
  private readonly eye = new Vector3();
  private readonly v = new Vector3();
  private readonly kept: Kept;
  private greeted = false;
  private attached: MineScene | null = null;
  /** The mine being made ready for the table, and the one that is. */
  private warming: MineScene | null = null;
  private ready: MineScene | null = null;
  /** It opens out of the dark (0..1). */
  private open = 0;
  private detail_ = -1;

  private constructor(
    private readonly renderer: WebGLRenderer,
    readonly room: HoloRoom,
    private readonly hooks: RoomHooks,
    kept: Kept,
  ) {
    this.pass = new RoomPass(renderer);
    this.review = new Review(this.ground, this.board, this.table, { toast: (m) => hooks.toast(m), openRun: () => hooks.openRun() });
    this.pen = new Pen(this.ground);
    this.labels.only = this.review.tags;
    this.hung = new HungScreens(renderer, room.panel, room.uniforms);
    this.setDetail(0);
    this.hung.up = !!kept.screens;
    room.apart.add(this.hung.group);
    this.labels.hidden = this.review.pins.hidden = (at) => this.hung.hides(this.eye, at);
    this.kept = kept;
    if (kept.style === 'real') this.table.setStyle('real');
    this.board.on = kept.board !== false;
    window.addEventListener('keydown', this.onKeyDown, { capture: true });
    window.addEventListener('keyup', this.onKeyUp, { capture: true });
    window.addEventListener('blur', () => this.held.clear());
  }

  static async load(renderer: WebGLRenderer, hooks: RoomHooks): Promise<RoomMode> {
    let kept: Kept = {};
    try {
      kept = JSON.parse(mineHost.store.get(STORE) ?? '{}') as Kept;
    } catch {
      // As new.
    }
    const day: DayTime = kept.day === 'day' ? 'day' : 'dusk';
    const { samples } = DETAILS[RANGE[mineHost.quality][0]];
    const mode = new RoomMode(renderer, await HoloRoom.load(renderer, day, samples, hooks.progress), hooks, kept);
    await mode.pass.warm(mode.table, mode.ground, new Slices(10));
    return mode;
  }

  /** How many steps of detail it can give up (perf/AutoResolution.ts). */
  get details(): number {
    const [first, last] = RANGE[mineHost.quality];
    return last - first;
  }

  /** Give up so many steps of detail (detail.ts). */
  setDetail(down: number): void {
    const [first, last] = RANGE[mineHost.quality];
    const at = Math.min(first + down, last);
    if (at === this.detail_) return;
    this.detail_ = at;
    const d = DETAILS[at];
    this.pass.setDetail(d);
    this.table.setDetail(d);
    this.room.setGrass(d.grass);
    this.hung.most = d.screens;
  }

  /** The step of detail it is drawn at (0: the finest). */
  get detail(): number {
    return this.detail_;
  }

  /** Make the mine ready to be drawn on the table, a little a frame, before it comes up. */
  private async warm(mine: MineScene): Promise<void> {
    this.warming = mine;
    try {
      await this.table.warm(mine, this.pass.samples, new Slices(6));
    } catch (err) {
      // It comes up all the same: slowly.
      console.error(err);
    }
    this.warming = null;
    this.ready = mine;
    this.hooks.ready();
  }

  private keep(): void {
    this.kept.day = this.room.dayTime;
    this.kept.style = this.table.style;
    this.kept.board = this.board.on;
    this.kept.screens = this.hung.up;
    mineHost.store.set(STORE, JSON.stringify(this.kept));
  }

  /** Is the live mine wanted this frame (it runs, and is drawn)? */
  get wantsMine(): boolean {
    return this.shown && !!this.attached && (this.content === 'mine' || this.table.on);
  }

  /** Come in, or leave: the mine is let go when one leaves. */
  setShown(on: boolean, mine: MineScene | null): void {
    if (on) {
      if (mine && this.ready !== mine) {
        if (!this.warming) void this.warm(mine);
      } else if (mine && !this.attached) {
        this.attached = mine;
        this.table.attach(mine);
        if (this.content === 'mine') this.table.raise(true);
      }
      if (!this.shown && !this.greeted) {
        this.greeted = true;
        this.hooks.toast('Holo Room · drag the hologram: turn and tilt · wheel: closer · click a machine: stay with it · ⇧G: replay a run · ⇧T: scenarios · T: the board · Q: 3D models · ⇧Q: your screens · H: all keys · ⇧1: the desktop');
      }
    } else if (this.shown) {
      this.held.clear();
      this.review.leave(this.attached);
      this.pen.wipe();
      this.pen.on = false;
      this.table.attach(null);
      this.attached = null;
      this.pass.dispose();
      this.open = 0;
    }
    this.shown = on;
  }

  setContent(c: RoomContent): void {
    if (c === this.content) return;
    this.content = c;
    this.table.raise(c === 'mine' && !!this.attached);
    this.hooks.content(c);
    this.hooks.toast(c === 'mine' ? 'On the table: the mine, live' : 'On the table: 3D models · drag: turn · wheel: larger · X: explode · V: cut open · T: names · O: open a file · Q: back to the mine');
  }

  async setDay(day: DayTime): Promise<void> {
    await this.room.setDayTime(day);
    this.keep();
    this.hooks.toast(day === 'day' ? 'Outside: a clear day' : 'Outside: dusk');
  }

  setStyle(s: HoloStyle): void {
    this.table.setStyle(s);
    this.keep();
    this.hooks.toast(s === 'laser' ? 'Hologram: laser lines, contours every 5 m' : 'Hologram: as it is');
  }

  /** The board beside the table, shown or not. */
  setBoard(on: boolean): void {
    this.board.on = on;
    this.keep();
    this.hooks.toast(on ? 'The board: the pit’s work, live · click a machine there to stay with it' : 'The board is put away · T: back');
  }

  /** The computer's screens let down behind the table, or drawn up. */
  setScreens(on: boolean): void {
    this.hung.up = on;
    this.keep();
    this.settle();
    this.hooks.changed();
    this.hooks.toast(on ? 'Your screens hang behind the table · click one: the mouse goes onto it · drag: move · corner or wheel: larger · ⇧Q: draw them up' : 'The screens are drawn up · ⇧Q: let them down');
  }

  /** Is the display's view narrow (the glasses)? */
  get onGlasses(): boolean {
    return this.narrow;
  }

  /** Stand and hold the hologram as suits the display: where one has walked or set it oneself, that stays, unless `again`. */
  private settle(again = false): void {
    const s = this.hung.up ? DESK : this.narrow ? STANDS.narrow : STANDS.wide;
    this.table.setHome(s.tilt, s.lift, again);
    this.labels.size = this.narrow ? 1.1 : 1;
    this.board.size = this.narrow ? 1.12 : 1;
    this.stage.narrow = this.narrow;
    this.review.pins.size = this.narrow ? 1.1 : 1;
    this.review.strip.size = this.narrow ? 1.12 : 1;
    this.hooks.models.refit();
    this.board.lower = this.narrow ? 0.2 : 0;
    this.board.aside = this.narrow ? 0.26 : 0;
    if (again) this.walked = false;
    if (!this.walked) this.want.set(0, EYE_H, Math.max(s.z, this.reviewing ? (this.narrow ? REVIEW_Z.narrow : REVIEW_Z.wide) : 0));
  }

  /** Once a frame, before the mine's update. */
  update(dt: number, head: PerspectiveCamera): void {
    if (!this.shown) return;
    if (head.fov < NARROW_FOV !== this.narrow) {
      this.narrow = !this.narrow;
      this.settle();
    }
    this.open = Math.min(1, this.open + dt / 1.1);
    this.pass.fade = this.open * this.open * (3 - 2 * this.open);
    this.move(dt, head);
    const m = this.pass.roomFromHead.makeTranslation(this.stand.x, this.stand.y, this.stand.z);
    this.table.update(dt, head.position, m);
    const up = this.content === 'models' ? 1 : this.table.show;
    const real = this.table.style === 'real' && this.content === 'mine';
    // The light it throws: the laser's cyan, or the pale gold of the ground itself.
    const tint = this.room.holoTint;
    const k = 1 - Math.exp(-dt * 3);
    tint.x += ((real ? 1.0 : 0.42) - tint.x) * k;
    tint.y += ((real ? 0.88 : 1.1) - tint.y) * k;
    tint.z += ((real ? 0.7 : 1.3) - tint.z) * k;
    this.room.holo += (up - this.room.holo) * (1 - Math.exp(-dt * 2.4));
    this.hung.update(dt, this.hooks.screens.shown);
    this.room.update(dt);
    this.eye.copy(head.position).applyMatrix4(m);
    this.ground.update(dt, this.table, this.eye);
    this.review.update(dt, this.attached, this.eye);
    const reviewing = this.review.on && this.content === 'mine';
    if (reviewing !== this.reviewing) {
      this.reviewing = reviewing;
      this.settle();
    }
    this.pen.update(dt, this.table.show > 0.95);
    // (While something is being shown, or time stands still, it doesn't turn by itself.)
    if (this.pen.on || this.attached?.hold) this.table.still();
    this.labels.others = this.review.pins.spots;
    this.labels.update(dt, this.table, this.eye);
    this.board.held = !!this.attached?.hold;
    this.board.update(dt, this.table, this.eye);
    for (const p of [this.board, this.review.strip]) p.behind = p.showing && this.hung.hides(this.eye, p.middle);
    this.stage.on = this.content === 'models';
    this.stage.update(dt, this.v.set(TABLE.x, TABLE.y, TABLE.z), this.stand, head.position, Math.atan(Math.tan(MathUtils.degToRad(head.fov) / 2) * head.aspect), this.hooks.models.items, this.room.environment);
    this.route.update(dt, this.table, this.table.on ? (this.hot ?? this.table.followed) : null);
  }

  /** Held keys: walking (towards where one looks), and the table's. */
  private move(dt: number, head: PerspectiveCamera): void {
    const on = (k: string) => (this.held.has(k) ? 1 : 0);
    const fwd = on('w') - on('s');
    const side = on('d') - on('a');
    if (fwd || side) {
      this.walked = true;
      const e = head.matrixWorld.elements;
      const l = Math.hypot(e[8], e[10]) || 1;
      const [fx, fz] = [-e[8] / l, -e[10] / l];
      const n = (PACE * (this.shift ? 1.8 : 1) * dt) / Math.hypot(fwd, side);
      this.want.x += (fx * fwd - fz * side) * n;
      this.want.z += (fz * fwd + fx * side) * n;
    }
    // Kept in the hall, off what stands in it, and out of the well.
    const w = this.want;
    for (const [x, z, rx, rz] of STANDING) {
      const [a, b] = [(w.x - x) / rx, (w.z - z) / rz];
      const d = Math.hypot(a, b);
      if (d >= 1) continue;
      w.x = d > 1e-3 ? x + (a / d) * rx : x - Math.sign(x) * rx;
      w.z = d > 1e-3 ? z + (b / d) * rz : z;
    }
    w.x = Math.max(-WALLS.x, Math.min(WALLS.x, w.x));
    w.z = Math.max(WALLS.z0, Math.min(WALLS.z1, w.z));
    const d = Math.hypot(w.x - TABLE.x, w.z - TABLE.z);
    const r = WELL_R + 0.3;
    if (d < r) {
      const k = d > 1e-3 ? r / d : 1;
      w.x = TABLE.x + (w.x - TABLE.x) * k;
      w.z = d > 1e-3 ? TABLE.z + (w.z - TABLE.z) * k : TABLE.z + r;
    }
    this.stand.lerp(w, 1 - Math.exp(-dt * 9));
    if (this.content === 'models') {
      const m = this.hooks.models;
      if (on('j') || on('l')) m.turnAll((on('l') - on('j')) * 70 * dt, 0);
      if (on('i') || on('k')) {
        if (this.shift) m.turnAll(0, (on('i') - on('k')) * 45 * dt);
        else this.stage.raiseBy((on('i') - on('k')) * 0.45 * dt);
      }
      if (on('z')) m.zoomAll(Math.exp((this.shift ? -1 : 1) * 1.1 * dt));
      if (on('[') || on(']')) m.moveCut((on(']') - on('[')) * 0.4 * dt);
      return;
    }
    const t = this.table;
    if (on('j') || on('l')) t.turn((on('j') - on('l')) * 1.1 * dt, 0);
    if (on('i') || on('k')) {
      if (this.shift) t.turn(0, (on('i') - on('k')) * 32 * dt);
      else t.raiseBy((on('i') - on('k')) * 0.45 * dt);
    }
    if (on('z')) t.zoom(Math.exp((this.shift ? 1 : -1) * 1.1 * dt));
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.shown || e.metaKey || e.ctrlKey || e.altKey || document.body.classList.contains('setup-open')) return;
    const k = e.key.toLowerCase();
    this.shift = e.shiftKey;
    const models = this.content === 'models';
    if (HELD.has(k) || (models && HELD_MODELS.has(k))) this.held.add(k);
    else if (!models && (!e.repeat || k === 'arrowleft' || k === 'arrowright') && this.review.key(k, e.shiftKey)) {
      // (It was for the run or the scenario on the table.)
    } else if (e.repeat) return;
    else if (models && k === 'v') {
      if (e.shiftKey) this.hooks.models.flipCut();
      else {
        const m = this.hooks.models.nextCut();
        if (m) this.hooks.toast(m.cut.axis ? `Cut open from the ${{ x: 'side', y: 'top', z: 'front' }[m.cut.axis]} · [ ]: move the cut · ⇧V: the other half · V: next` : 'Whole again');
      }
    } else if (models && k === 't') this.hooks.toast(this.hooks.models.toggleNames() ? 'Names of the parts: shown while it is apart or cut open' : 'Names of the parts: off');
    else if (models && k === 'g') {
      this.hooks.models.resetAll();
      this.stage.home();
      this.walked = false;
      this.settle(true);
    } else if (models && k === 'tab') this.hooks.models.touchNext(e.shiftKey ? -1 : 1);
    else if (k === 'u') this.setStyle(this.table.style === 'laser' ? 'real' : 'laser');
    else if (k === 'q' && e.shiftKey) this.setScreens(!this.hung.up);
    else if (k === 'q') this.setContent(this.content === 'mine' ? 'models' : 'mine');
    else if (k === 'n') void this.setDay(this.room.dayTime === 'dusk' ? 'day' : 'dusk');
    else if (!models && k === 'g' && e.shiftKey) void this.review.run();
    else if (k === 'g') this.whole();
    else if (!models && k === 't' && e.shiftKey) this.turnPage();
    else if (k === 't') this.setBoard(!this.board.on);
    else if (!models && k === ' ') this.review.hold();
    else if (!models && k === 'x') this.setPen(e.shiftKey ? null : !this.pen.on);
    else if (!models && k === 'backspace' && !e.shiftKey && this.pen.count) this.pen.undo();
    else if (!models && k === 'p') this.hooks.console();
    else if (k === 'e') {
      if (this.content !== 'mine') this.setContent('mine');
      else this.table.raise(!this.table.raised);
    } else if (k === 'tab') this.next(e.shiftKey ? -1 : 1);
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.shift = e.shiftKey;
    this.held.delete(e.key.toLowerCase());
  };

  /** The board's next page: the pit, a run, the scenarios. */
  private turnPage(): void {
    if (!this.board.on) this.setBoard(true);
    this.review.turn();
  }

  /** Draw on the ground with the pointer, or turn the hologram with it again; null: wipe what is drawn. */
  setPen(on: boolean | null): void {
    if (on === null) {
      this.pen.wipe();
      this.hooks.toast('What was drawn is wiped');
      return;
    }
    this.pen.on = on;
    this.hooks.toast(on ? 'Pen: drag to draw on the ground · ⌫: the last line out · ⇧X: wipe it all · X: turn the hologram again' : 'Drag turns the hologram again · ⇧X: wipe what is drawn');
  }

  /** What a run or a scenario on the table is about; there already (or neither on), the whole pit again, and the viewer back where they came in; a second time, its height and tilt too. */
  whole(): void {
    if (this.review.goTo()) return;
    const again = this.table.isWhole;
    this.table.whole();
    this.walked = false;
    this.settle(again);
  }

  /** Go through the machines at work. */
  private next(step: number): void {
    const t = this.table;
    if (!t.on || !t.unitCount) return;
    const ids = t.units.slice(0, t.unitCount).map((u) => u.id);
    const at = t.followed ? ids.indexOf(t.followed) : step > 0 ? -1 : ids.length;
    this.stay(ids[(at + step + ids.length) % ids.length]);
  }

  private stay(id: string): void {
    const u = this.table.follow(id);
    if (u) this.hooks.toast(`${u.name}: staying with it · G: the whole pit`);
  }

  // ---- the pointer (rays in the viewer's frame) -------------------------------

  private toRoom(ray: Ray): Ray {
    return this.ray.copy(ray).applyMatrix4(this.pass.roomFromHead);
  }

  leave(): void {
    this.point(null);
  }

  /**
   * What a ray (room frame) is on: a machine by its tag or itself, a number on the ground, or a place on the board or
   * the strip (what is right under the ray first, the tags being nearer; then what is close to it). `off`: how far, where that isn't on a pane.
   */
  private pick(r: Ray, coarse: boolean): { line: { at: Vector3 } | null; id: string | null; off: number } {
    const { pins, strip } = this.review;
    const bar = strip.pick(r);
    if (bar) return { line: bar, id: bar.id === 'bar' ? `moment:${strip.moment(bar.x).toFixed(2)}` : bar.id, off: 0 };
    const pin = pins.pick(r);
    if (pin) return { line: null, id: pin, off: pins.at };
    const id = this.labels.pick(r);
    if (id) return { line: null, id, off: this.labels.tagAt };
    const line = this.board.pick(r);
    if (line) return { line, id: line.id, off: 0 };
    if (!coarse) return { line: null, id: null, off: 0 };
    const near = pins.pick(r, true);
    return near ? { line: null, id: near, off: pins.at } : { line: null, id: this.labels.pick(r, true), off: this.labels.tagAt };
  }

  private point(id: string | null): void {
    // (Ids with a colon are places on the panes and numbers on the ground; the others are machines.)
    this.hot = id?.includes(':') ? null : id;
    this.labels.hover(this.hot);
    this.board.hover(id);
    this.review.strip.hover(id);
    this.review.pins.hover(id);
  }

  /** Is the pointer on what the table shows? The point (viewer's frame), for the cursor. */
  over(ray: Ray, coarse: boolean): Vector3 | null {
    if (!this.shown || this.content !== 'mine') {
      this.leave();
      return null;
    }
    const r = this.toRoom(ray);
    const { line, id, off } = this.pick(r, coarse);
    this.point(id);
    this.grip = line ? (id ?? 'pane') : null;
    if (line) return line.at.sub(this.stand);
    // (On a tag, at the tag's own distance: else each eye sees the cursor beside it.)
    if (id && off > 0) return r.at(off, new Vector3()).sub(this.stand);
    const at = this.table.hit(r)?.applyMatrix4(this.table.roomFromDisc);
    if (at && !this.hung.hides(r.origin, at)) return at.sub(this.stand);
    return id ? r.at(this.eye.distanceTo(this.v.set(TABLE.x, TABLE.y + 1, TABLE.z)), new Vector3()).sub(this.stand) : null;
  }

  /** Dragged so far to the right and down (radians, as the eye sees it): its near side goes along and it tilts, or (`slide`) the ground moves under the disc. */
  drag(right: number, down: number, slide: boolean, ray: Ray): void {
    if (this.grip) {
      // From a pane: along the strip's bar the run follows; from elsewhere on one nothing does.
      if (this.grip.startsWith('moment:')) this.review.scrub(right, this.eye);
    } else if (this.pen.on && !slide) this.pen.draw(this.table, this.toRoom(ray));
    else if (slide) {
      // Along what the viewer sees as right and near: the ground stays under the pointer (a step down the picture is a longer one over the ground).
      const a = Math.atan2(this.eye.x - TABLE.x, this.eye.z - TABLE.z);
      const far = Math.hypot(this.eye.x - TABLE.x, this.eye.z - TABLE.z);
      const [x, z] = [right * far, down * far * 1.6];
      this.table.pan(Math.cos(a) * x + Math.sin(a) * z, -Math.sin(a) * x + Math.cos(a) * z);
    } else this.table.turn(-right * TURN_GAIN, down * TILT_GAIN);
  }

  drop(): void {
    this.pen.lift(this.table.scale);
  }

  zoom(k: number, ray: Ray | null): void {
    if (this.content === 'models') return this.hooks.models.zoomAll(1 / k);
    const at = ray ? this.table.hit(this.toRoom(ray)) : null;
    this.table.zoom(k, at);
  }

  click(ray: Ray, coarse: boolean): void {
    const r = this.toRoom(ray);
    const { id } = this.pick(r, coarse);
    if (!id) return;
    if (id.includes(':')) this.review.act(id);
    else if (this.table.unit(id)) this.stay(id);
    else this.hooks.toast(`${this.board.ops?.trucks.find((t) => t.id === id)?.name ?? 'It'} is out of the pit, at the crusher`);
  }

  render(eye: PerspectiveCamera): void {
    this.pass.render(this.room, eye, this.attached ? this.table : null, this.ground, this.stage);
    this.stage.chrome(this.renderer, eye);
    this.board.render(this.renderer, this.pass.camera);
    this.labels.render(this.renderer, this.pass.camera);
    this.review.pins.render(this.renderer, this.pass.camera);
    this.review.strip.render(this.renderer, this.pass.camera);
  }
}
