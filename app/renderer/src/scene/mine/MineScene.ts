import {
  ACESFilmicToneMapping,
  Box3,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  DataUtils,
  DirectionalLight,
  FogExp2,
  Group,
  Matrix4,
  Raycaster,
  Mesh,
  type Material,
  type MeshStandardMaterial,
  MeshBasicMaterial,
  Points,
  PointsMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  type Plane,
  PMREMGenerator,
  Quaternion,
  RingGeometry,
  Scene,
  ShaderChunk,
  SpotLight,
  ConeGeometry,
  Vector3,
  type Camera,
  type LOD,
  type Object3D,
  type Texture,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { Builder } from './build';
import { ADT_DISPLAY, ADT_EYE, ADT_PLAN, BODY, buildAdt, HEAP_Z, TRUCK_DIMS, TRUCK_RANGES, type AdtModel, type TruckState } from './adt';
import { buildDozer, CAB_FLOOR, DOZER_DIMS, DOZER_PARTS, EYE, LIFT_MAX, LIFT_MIN, TILT_MAX, type Dozer } from './dozer';
import { compareDims, compareParts, compareRanges, DOZER_PART_REF, DOZER_REF, EXC_REF,
  EXC30_REF, HAUL_REF, LOADER_REF, LOADER_WORK_REF, TRUCK_RANGE_REF, TRUCK_REF, TRUCK_WORK_REF, type DimCheck } from './reference';
import { blocks, fieldOfView, type FieldOfView } from './visibility';
import { DUST_COLOUR, Dust } from './dust';
import { Turbo } from './exhaust';
import { Ground } from './ground';
import { DriveInput, type DriveEvent } from './input';
import { TrackMarks } from './marks';
import { GLARE, Kit, RETRO, SUN_MAP } from './materials';
import { CabMount, DOZER_MOUNT, TRUCK_MOUNT } from './mount';
import { Props } from './props';
import { SpillRocks } from './spill';
import { Clods } from './clods';
import { EX30, EX30_BUCKET_M3, EX30_EYE, Excavator30, isoControls } from './excavator30';
import { LOAD_TARGET, LoadDrill, type LoadResult } from './loadout';
import { LiveView, lookWords, POINT_FOR, type LiveFrame } from './live';
import { DOZER_WALKAROUND, EXCAVATOR_WALKAROUND, SopRun, TRUCK_WALKAROUND, type SopProcedure } from './sop';
import { buildDozerChecks, buildExcavatorChecks, buildTruckChecks, type SopChecks } from './sopfaults';
import { Digger, DIG_RATE, EX30_ENGINE, TRAVEL_TOP, type DigControls, type DigSoil } from './digger';
import { HYD, MODES } from './hydraulics';
import { EXC, EXC_PASSES, TRUCK, truckSideAt, type Strut } from './vehicles';
import { silhouettes, type Silhouette, type SilhouetteView } from './silhouette';
import { DISPLAY_H, DISPLAY_W, LAYER_MACHINE, LAYER_OVERLAY, SurroundView, type SurroundState } from './surround';
import type { SiteSurface } from './site/surface';
import { DRILL_COUNT, DRILL_INFO, Training } from './training';
import { mineHost, quality } from './host';
import { TrainingMenu, type MenuItem } from './menu';
import { Tour, type TourCtx } from './tour';
import type { TrainingPanelState } from '../../ui/TrainingPanel';
import { MineSound } from './sound';
import { silentParams, type Send } from './synth';
import { Terrain, VIEW_SCALE } from './terrain';
import { compileSlowly, drawables, drawSlowly, finish, type Slices, tinyTarget } from '../../perf/slices';
import { gravelTexture, rockTexture, setAnisotropy } from './textures';
import { type FleetUnit, newUnit, type PitOps, Traffic, type Trip, type Dozer as RoadBox, type MachineSound } from './traffic';
import { GHOST_GAIN, GlassGhosts } from './cabghost';
import type { Attitude } from './hud';
import type { GuideState } from '../../ui/KeyGuide';
import { GRAVEL, SOILS } from './soil';
import { Assessment, EXCAVATOR_SAMPLE, Replay, RULES, type Mark, type Note, type Observed, type RunEvent, type RunRecord } from './assessment';
import { RAMP_GRADE, ZONES, speedLimit, type Limit } from './zones';
import { QUIZ_PASS, Quiz } from './quiz';
import { LightVehicles, type VehicleScript, vehiclePath } from './lightvehicle';
import { Rain } from './rain';
import { ScenarioRun, clock as mmss, describe, parse as parseScenario, type Fault, type Scenario, type ScenarioAction } from './scenario';
import { EX_ASSESSMENT, EX_DRILLS, HAUL_DRILL, STAGE_LABEL, TraineeBook, courses as makeCourses, gate, progress, type BookData, type Course, type CourseDef, type Settings, type Stage } from './trainees';
import { ADT, BODY_UP, Hauler, HOIST_TIMES } from './hauler';
import { bucketMaterial } from './bucketload';
import { CAM_REGION, LAMP_AT, monitorLamps, PAGE_TITLE, type MonitorData } from './exmonitor';
import { GRADE, GRADE_KINDS, GRADE_NAME, GradeGuide, GradeMarks, gradeBottom, gradeDesign, type GradeReading, type GradeStake, type GradeTarget } from './grade';
import { ARM_DUMP, ARM_LOW, BUCKET_CARRY, BUCKET_DUMP, LOADER, LOADER_CAB_TOP, LOADER_CYCLE, ZBAR_LINK } from './loader';
import { BAND, HaulDrill } from './haul';
import { FACE, FaceSite, standMarker, trenchPipe } from './face';
import { ExShift, LOAD, SHIFT, type ShiftFrame, type ShiftReport, type ShiftSnapshot, type ShiftStageId } from './shift';
import { slopeStand, surveySlope, type SlopeSurvey } from './slope';
import { TRENCH, trenchStand, type TrenchGround } from './trench';
import { EdgeScan, Guidance, type Card, type CardLine, type GuidanceState, type Hazard } from './guidance';
import { PROX, type ScriptPath, Workers, type DozerPose, type WorkerEvent, workerPath, type WorkerScript } from './workers';
import { CAPACITY, CARRY_LIFT, PITCH_MAX, RIPPER_DEPTH, RIPPER_Z, ROLL_MAX, footprintDistance, sideOf, Vehicle, type Controls, type Obstacle, type World } from './vehicle';
import { ViewRig, type ViewPrefs, type ViewSubject, type WalkFootprint } from './view';

/** Sun: from behind and to the left of the dozer's start, mid-morning. */
const SUN_ELEVATION = 36;
const SUN_AZIMUTH = 38; // degrees from straight behind (+Z) toward the left (-X)
// At dusk: low (7° up) and further round, so it rakes across the benches and the machines' sides.
const DUSK_ELEVATION = 7;
const DUSK_AZIMUTH = 64;
/**
 * The excavator's balance this close (m) to an edge of its tracks: the tipping warning (block E2). About 90 %
 * of the tipping load stretched out over the side (the load chart's rated load is 75 %).
 */
const TIP_MARGIN = 0.12;
/** The ground round a dig settles for this long after the last bite (s), a step every so often (s), over this radius (m) (block E6). */
const SETTLE_FOR = 120;
const SETTLE_STEP = 0.1;
const SETTLE_R = 7;
/** How fast the excavator's tracks press loose soil down (per metre travelled: a pass over a 4.9 m track presses most of it). */
const TRACK_COMPACT = 0.25;

/** Stars on a dome (a couple of thousand, brighter ones fewer), for clear nights; it follows the eye. */
function starField(): Points {
  const n = 2200;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) {
    // Uniform over the upper hemisphere, from 3° above the horizon.
    const y = 0.05 + rnd() * 0.95;
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    pos.set([Math.cos(a) * r * 4000, y * 4000, Math.sin(a) * r * 4000], i * 3);
    const b = 0.25 + Math.pow(rnd(), 6) * 0.75;
    const warm = rnd();
    col.set([b * (0.85 + warm * 0.15), b * 0.9, b * (1 - warm * 0.15)], i * 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('color', new BufferAttribute(col, 3));
  const m = new PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, fog: false, depthWrite: false, transparent: true, toneMapped: false });
  const p = new Points(g, m);
  p.frustumCulled = false;
  p.renderOrder = 1001;
  p.visible = false;
  p.name = 'stars';
  return p;
}

/** The arm cylinders' head and rod pressures (bar) as flat state fields. */
function cylinders(c: Record<'boom' | 'stick' | 'bucket', { head: number; rod: number; force: number }>): Record<string, number> {
  const o: Record<string, number> = {};
  for (const j of ['boom', 'stick', 'bucket'] as const) {
    const J = j[0].toUpperCase() + j.slice(1);
    o[`cyl${J}Head`] = Math.round(c[j].head);
    o[`cyl${J}Rod`] = Math.round(c[j].rod);
    o[`cyl${J}Force`] = Math.round(c[j].force);
  }
  return o;
}
/** A load (t) for the state: -1 where it is unlimited. */
const fin = (t: number) => (Number.isFinite(t) ? Math.round(t * 100) / 100 : -1);

function sunVector(azimuth: number, elevation: number): Vector3 {
  const az = (azimuth * Math.PI) / 180;
  const el = (elevation * Math.PI) / 180;
  return new Vector3(-Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
}

/** The sky's haze: clear and blue by day; thicker and redder with the sun low. */
const SKY_DAY = { turbidity: 6.5, rayleigh: 1.4, mieCoefficient: 0.0055, mieDirectionalG: 0.84 };
const SKY_DUSK = { turbidity: 9, rayleigh: 2.6, mieCoefficient: 0.009, mieDirectionalG: 0.9 };
/**
 * The dusk sky as light: the same sky without most of its haze. Seen, the glow round a low sun is
 * right; as light from every side it is far too bright and paints the machines orange even in shadow.
 */
const SKY_DUSK_LIGHT = { turbidity: 2, rayleigh: 1.2, mieCoefficient: 0.0015, mieDirectionalG: 0.7 };
const EXPOSURE = 0.62;
/** How far from the pit centre the dozer may go: 40 m past the rim. */
const BEYOND_RIM = 40;
/** Side slope a dozer goes over at (held for 1.5 s): well past any it should work on (about 15-20 degrees). */
const TIP_ROLL = (33 * Math.PI) / 180;
/** The articulated truck, parked to begin with on the bench beside the dozer (on its right, off the haul road), facing the same way. */
const TRUCK_PARK = { x: 9, z: -3, yaw: 0 };
/** Where the 30 t excavator stands at the start: on the floor ahead and left of the dozer, 10 m clear of anything, 20 m off the haul road. */
export const DIG_PARK = { x: -14, z: -6, yaw: 0.4 };
/** The shift's excavator parked overnight: the boom down, the stick under, the bucket on the ground (rad). */
const SHIFT_PARKED = { boom: 0.16, stick: 0.1, bucket: 0.6 };
/** The air the excavator's oil cools to (°C) outside the shift's cool morning. */
const AIR = 25;
/**
 * The work face's loading (block E11): each bay's floor (about its body's middle: half its width; from the
 * excavator's slew centre, from in front of the truck's front to behind its tail), where spill is cleaned up;
 * how far round a truck's front unit the bucket is over its cab (m).
 */
const BAY_FLOOR = { hx: 2.6, z0: -9.5, z1: 2.9 };
const CAB_MARGIN = 0.3;
/** The loading drill: the truck body's middle from the excavator's slew centre (m). */
const LOAD_REACH = 6.3;
/** The three machines you can sit in (M: the dozer and the truck; ⇧M or the training menu: the excavator). */
export type Machine = 'dozer' | 'truck' | 'excavator';

/** A machine's walk-around: the run, its rings (in the mine), the checked parts, the part each step is on. */
interface WalkKit {
  machine: Machine;
  run: SopRun;
  marks: Group;
  checks: SopChecks;
  /** The machine; the parts of it its footprint is taken from, and one left out (the excavator's boom, out in front). */
  root: Object3D;
  bodies: Object3D[];
  skip: Object3D | null;
  /** Each step's part of the machine (its matrixWorld places the step in the mine). */
  frames: Object3D[];
  foot: WalkFootprint;
}
const DIG_EYE = new Vector3(...EX30_EYE);
/** The truck goes over at this side slope; tipping with its body up (the load high), much sooner. */
const TRUCK_TIP = (26 * Math.PI) / 180;
const TRUCK_TIP_BODY = (14 * Math.PI) / 180;
/** Where the instructor's rule switches are kept (the groups switched off). */
const RULES_KEY = 'vow.mine.rulesOff';
/** The trainees and their logs (trainees.ts), kept in the browser's local storage. */
const TRAINEES_KEY = 'vow.mine.trainees';
function loadTrainees(): string | null {
  return mineHost.store.get(TRAINEES_KEY);
}
/** The speed zones that say so when driven into (not the road or the ramp limit). */
const ZONE_NAMES = new Set(ZONES.map((z) => z.name));
/** What still answers while the theory quiz is on the card (the views, the sound): nothing that moves or starts anything. */
const QUIZ_KEYS: ReadonlySet<DriveEvent> = new Set<DriveEvent>(['sound', 'view', 'camera', 'seeThrough', 'instructor', 'stop', 'lights']);
/** What a key may do while a replay plays: look, listen, stop it; the rest would move the machines under it. */
const REPLAY_KEYS: ReadonlySet<DriveEvent> = new Set<DriveEvent>([
  'view', 'camera', 'seeThrough', 'guidance', 'sound', 'lights', 'replay', 'instructor', 'site',
  'replayPlay', 'replayBack', 'replayFwd', 'replayPrev', 'replayNext', 'replayRate',
]);
const BACK_TO_PIT = '⇧P takes you back (or the instructor console)';

/**
 * "Dozer Cab": you sit in the operator's seat of a crawler dozer on a working
 * bench of an open-pit mine, and can drive it: down the haul ramps to the pit
 * floor and up to the rim, pushing soil with the blade. Built procedurally on
 * first use.
 *
 * The mine stays put and the camera rides in the cab (its pose times the
 * seat times the head), so sky, sun and fog need nothing special. The view
 * rig can also put it behind the dozer, or make the mine a sand table in the room.
 *
 * Rendered as its own pass before the VOW scene (screens, UI), with its own
 * camera clip planes, tone mapping and shadows; the workspace is drawn on top
 * so the cab's pillars never hide a screen.
 */
/** The soil steps at this fixed interval (s). */
const SOIL_DT = 1 / 30;

/** What an instructor (the console on the laptop) can do to a run. */
export type InstructorCommand =
  | { type: 'assess'; on: boolean; operator?: string }
  | { type: 'worker'; script: WorkerScript }
  | { type: 'clearWorkers' }
  | { type: 'fault'; what: Fault; on: boolean }
  | { type: 'weather'; fog?: boolean; night?: boolean; dusk?: boolean; rain?: boolean; dust?: boolean }
  /** A light vehicle (a pickup) sent in on a script round the machine. */
  | { type: 'vehicle'; script: VehicleScript }
  /** Run a scenario (scenario.ts: checked here), or stop the one running; `skip`: on to its next event; `show`: lay it out on the holo room's table instead (false: take it off). */
  | { type: 'scenario'; scenario?: unknown; stop?: boolean; skip?: boolean; show?: boolean }
  | { type: 'detection'; on: boolean }
  | { type: 'drill'; i: number }
  | { type: 'reset' }
  | { type: 'message'; text: string }
  /** The replay on or off; `shift`: the excavator's last shift or drill (block E12), else the last assessed run. */
  | { type: 'replay'; on: boolean; shift?: boolean }
  | { type: 'save' }
  | { type: 'map' }
  | { type: 'replayRecord'; record: RunRecord }
  | { type: 'site'; name: string; data: ArrayBuffer }
  | { type: 'pit' }
  | { type: 'machine'; to: Machine }
  | { type: 'rule'; id: string; on: boolean }
  /** The replay (after-action review): play / pause, go to a time, step (s), jump to the next / previous mark, the speed. */
  | { type: 'replayCtl'; play?: boolean; seek?: number; step?: number; jump?: 1 | -1; rate?: number }
  /** An instructor's note at this moment: of the replay, or of the run in progress; and taking one out. */
  | { type: 'note'; text: string }
  | { type: 'unnote'; i: number }
  /** Training management: the trainees (the book is sent again on { type: 'trainees' }). */
  | TraineeCommand
  | { type: 'trainees' }
  /** The theory quiz for a course (on false: leave it). */
  | { type: 'quiz'; on: boolean; course?: Course }
  /** The excavator's shift (shift.ts): start it, or end the one running. */
  | { type: 'shift'; on: boolean }
  /** The live view: send pictures (asked again every couple of seconds while wanted). */
  | { type: 'live'; on: boolean }
  /** The instructor points at (u, v) (0..1 across, down) on live picture `id`: a marker there in the operator's view. */
  | { type: 'point'; id: number; u: number; v: number };

/** The console's training-management commands. */
export type TraineeCommand =
  | { type: 'trainee'; op: 'add'; name: string; employee?: string }
  | { type: 'trainee'; op: 'select'; id: string | null }
  | { type: 'trainee'; op: 'remove'; id: string }
  | { type: 'trainee'; op: 'rename'; id: string; name: string; employee?: string }
  /** Sign the theory off, or release the trainee past practice / the assessment (on false: take it back). */
  | { type: 'trainee'; op: 'sign'; id: string; course: Course; stage: Stage; on: boolean }
  | { type: 'trainee'; op: 'settings'; settings: Partial<Settings> }
  /** A backup (or another computer's book) merged in: trainees.ts TraineeBook.merge. */
  | { type: 'trainee'; op: 'import'; json: string; file?: string };

/** The replay as the timeline panel in the glasses shows it. */
export interface ReplayView {
  t: number;
  duration: number;
  rate: number;
  playing: boolean;
  operator: string;
  score: number;
  passed: boolean;
  marks: Mark[];
  /** The latest event or note passed. */
  last: string;
  free: boolean;
  pad: boolean;
}

/** From the cab to the instructor's console. */
export type ConsoleMessage =
  | { kind: 'snapshot'; snap: MineSnapshot }
  /** What the operator sees (live.ts): a picture a few times a second, while the console asks. */
  | LiveFrame
  /** `whole`: the whole site (else the close-up round the machine). */
  | { kind: 'map'; whole: boolean; cx: number; cz: number; half: number; n: number; heights: number[]; lo: number; hi: number; site: string }
  /** The trainees (sent when the book changes, or when the console asks). */
  | { kind: 'trainees'; version: number; book: BookData; courses: Record<Course, CourseDef> }
  /** How an import went (the console says so under the trainee card). */
  | { kind: 'imported'; ok: boolean; text: string };

/** The run as the instructor's console shows it (sent a few times a second). */
export interface MineSnapshot {
  t: number;
  dozer: { x: number; z: number; y: number; yaw: number; speed: number; gear: string; load: number; stall: number; lift: number; ripper: number; rpm: number; engine: string; ground: string; cutting: string; pitch: number; roll: number; driving: boolean };
  head: { yaw: number; pitch: number };
  view: string;
  /** The mine is on the holo room's table. */
  room: boolean;
  /** The scenario laid out there from the instructor's console, by its name. */
  table: string | null;
  belt: boolean;
  lights: boolean;
  weather: { fog: boolean; night: boolean; dusk: boolean; rain: boolean; dust: boolean };
  faults: { hydraulic: boolean; overheat: boolean; brakes: boolean };
  detection: boolean;
  workers: Array<{ x: number; z: number; state: string; level: number; name: string }>;
  vehicles: Array<{ x: number; z: number; yaw: number; state: string; name: string }>;
  /** The scenario running: its clock, the events fired and the next, the last few fired. */
  scenario: { name: string; notes: string; t: number; fired: number; of: number; next: string | null; nextAt: number | null; log: string[] } | null;
  machines: Array<{ x: number; z: number; name: string }>;
  edges: number[];
  edge: number;
  drill: { name: string; score: number } | null;
  drills: string[];
  assessment: { active: boolean; phase: string; score: number; passed: boolean; elapsed: number; checks: Array<{ label: string; done: boolean; optional?: boolean }>; events: RunEvent[]; notes: Note[] } | null;
  replay: { t: number; duration: number; rate: number; playing: boolean; operator: string; score: number; passed: boolean; marks: Mark[]; notes: Note[] } | null;
  hasRecord: boolean;
  /** The machine driven ('dozer' fills the dozer block with the truck's numbers when in the truck). */
  machine: Machine;
  truck: { payload: number; rated: number; body: number; dir: string; limit: number; zone: string; retarder: boolean };
  /** The rule groups (assessment RULES) and whether each is on. */
  rules: Array<{ id: string; label: string; on: boolean }>;
  /** The trainee in the seat (null: free practice): the course of the machine in use, what it asks next, the last gate that held them back. */
  trainee: { id: string; name: string; course: Course; line: string; blocked: string } | null;
  /** The book's version: the console asks for it again when it differs from what it has. */
  book: number;
  /** The theory quiz on in the cab. */
  quiz: { course: Course; n: number; of: number; correct: number; done: boolean; passed: boolean } | null;
  /** The excavator's shift, stage by stage (null: none run yet). */
  shift: ShiftSnapshot | null;
  /** In the excavator (block E13): what its monitor and the safety rules read, for the console (null: another machine). */
  excavator: ExcavatorLive | null;
}

export interface ExcavatorLive {
  engine: string;
  rpm: number;
  /** The safety lock lever up (the controls dead), the travel range, the tracks' mean speed (m/s). */
  locked: boolean;
  range: string;
  track: number;
  /** The upper's swing (rad, + left), the teeth over the ground (m). */
  swing: number;
  teethUp: number;
  /** In the bucket (m^3 loose, t); the scale's truck total and its target (t). */
  fill: number;
  bucketT: number;
  truckT: number;
  target: number;
  /** The load chart where the bucket is (t, m), the balance from the tracks' edge (m), which edge. */
  load: number;
  rated: number;
  radius: number;
  margin: number;
  edge: string;
  /** Hydraulic oil and coolant (°C), fuel (share of the tank). */
  oilT: number;
  coolant: number;
  fuel: number;
  /** The monitor's lamps lit now. */
  lamps: string[];
  /** The nearest person to the machine (m; null: none about). */
  person: number | null;
  /** The safety rules broken in the shift so far (exrules.ts), the last first: when (s into it), how bad, what. */
  rules: Array<{ t: number; severity: string; text: string }>;
}

/** The mine's large pieces, made before the rest (MineScene.build). */
interface MineParts {
  kit: Kit;
  gravel: Texture;
  rock: Texture;
  terrain: Terrain;
  land: Group;
  ground: Ground;
  dozer: Dozer;
  adt: AdtModel;
  ex30: Excavator30;
  props: Props;
  dust: Dust;
  traffic: Traffic;
  haul: HaulDrill;
}

export class MineScene {
  readonly scene = new Scene();
  /** When the places to make ground ahead for are next looked at (s), and each drill's start. */
  private warmT = 0;
  private drillStarts: { x: number; z: number }[] | null = null;
  private readonly cam = new PerspectiveCamera();
  private readonly sun: DirectionalLight;
  private readonly kit: Kit;
  /** The night sky: stars, shown on clear nights. */
  private readonly stars: Points;
  /** Each cab on its rubber mounts: rocks with the machine's speeding up and braking, gives to jolts. */
  private readonly dozerMount = new CabMount(DOZER_MOUNT);
  private readonly truckMount = new CabMount(TRUCK_MOUNT);
  /** The dials and screens in the two cabs: backlit with the engine, dimmed at night. */
  private readonly backlit: { mat: MeshStandardMaterial; kind: 'dial' | 'screen'; truck: boolean }[] = [];
  /** Each cab's lit dials and screens mirrored in its windscreen (cabghost.ts): shown after dark, in the cab you sit in. */
  private readonly ghosts: { dozer: GlassGhosts; truck: GlassGhosts };
  /** Dev: off to compare. */
  private ghostsOn = true;
  private readonly sunDir: Vector3;
  private readonly sky: Sky;
  private readonly ground: Ground;
  private readonly terrain: Terrain;
  private readonly dozer: Dozer;
  private readonly adt: AdtModel;
  private readonly props: Props;
  private readonly spill: SpillRocks;
  /** Lumps of soil off the blade's ends and the truck's tail. */
  private readonly lumps: Clods;
  /** The 30 t excavator you will drive (block 10): built and checked, not yet out in the pit. */
  readonly ex30: Excavator30;
  private readonly traffic: Traffic;
  private readonly dust: Dust;
  private readonly marks: TrackMarks;
  /** The 360 camera system (cab display, see-through) and the training yard. */
  readonly surround = new SurroundView();
  private readonly surroundState: SurroundState;
  /** The cameras still need their turn this frame (after the first eye's view). */
  private surroundDue = false;
  /** The truck's mirrors still need drawing this frame (after the first eye's view: from that eye). */
  private mirrorsDue = false;
  /** The excavator's cab monitor (its rear and right cameras) still needs drawing this frame. */
  private digCamsDue = false;
  private readonly mirrorEye = new Vector3();
  private readonly passCost = { calls: 0, triangles: 0 };
  /** The floating 360° panel is in front of the eyes (set by the app each frame): run the cameras every frame. */
  surroundWatched = false;
  /** ... and looked at squarely (set by the app each frame). */
  surroundLooked = false;
  readonly training: Training;
  /** The haul drill on the pit floor, and its wheel loader. */
  readonly haul: HaulDrill;
  /** The excavator's work face (block E8): the muckpile, the truck bays, the trucks, the trench to dig. */
  readonly face: FaceSite;
  readonly vehicle = new Vehicle();
  /** The articulated truck: the other machine (M climbs across). */
  readonly truck = new Hauler();
  /** Which machine the operator sits in. */
  machine: Machine = 'dozer';
  /** The 30 t excavator's physics (where it stands, its joints, its tracks); `ex30` is its model. */
  readonly digger = new Digger();
  private readonly digCmd: DigControls = { swing: 0, boom: 0, stick: 0, bucket: 0, left: 0, right: 0 };
  /** Where the excavator's bucket last let go: 'truck' (into the ADT's body), 'ground', or ''. */
  private digPourTo: '' | 'truck' | 'ground' = '';
  /** The excavator's loading drill (loadout.ts): the truck on the cab's side, loaded to a target, scored. */
  readonly digLoad = new LoadDrill(EX30_BUCKET_M3);
  /**
   * The pre-start walk-arounds (sop.ts), one for each machine: its procedure's run, its AR markers (a
   * ring at each checkpoint, filling as it is looked at), the parts checked (gauges, and the faults
   * planted there), the part each step is on.
   */
  private walks!: Record<Machine, WalkKit>;
  private readonly walkEye = new Vector3();
  private readonly walkGaze = new Vector3();
  private readonly walkInv = new Matrix4();
  private readonly walkCam = new Matrix4();
  private readonly walkBox = new Box3();
  private readonly walkPart = new Box3();
  /** When the walk-around finished (s), for the card's result. */
  private walkShown = -100;
  private digLoadShown = -100;
  private digPoured = 0;
  private readonly digInv = new Matrix4();
  private readonly digV = new Vector3();
  /** The excavator's bucket against the mine: it cuts the ground, and lets go into the truck or onto the ground. */
  private readonly digSoil: DigSoil = {
    carve: (x0, z0, x1, z1, floor, room) => {
      const res = this.ground.carve(x0, z0, x1, z1, floor, room);
      if (res.loose > 0) {
        this.marks.erase(x0, z0, x1, z1, (x, z) => this.ground.height(x, z));
        this.settleAt((x0 + x1) / 2, (z0 + z1) / 2);
      }
      return res;
    },
    // Loose soil under the tracks, pressed down: a pass compacts most of it (block E6).
    tracked: (x, z, yaw, dist) => {
      if (dist <= 0) return;
      const s = Math.sin(yaw);
      const c = Math.cos(yaw);
      const half = EX30.idlerZ + EX30.beltR;
      const R = half + EX30.gauge / 2 + EX30.shoe;
      const share = 1 - Math.exp(-TRACK_COMPACT * dist);
      const lost = this.ground.compact(x - R, z - R, x + R, z + R, (px, pz) => {
        // In the machine's frame: across (x) and along (z) the tracks.
        const dx = px - x;
        const dz = pz - z;
        const u = dx * c - dz * s;
        const w = dx * s + dz * c;
        return Math.abs(w) < half && Math.abs(Math.abs(u) - EX30.gauge / 2) < EX30.shoe / 2 + 0.05;
      }, share);
      if (lost > 0) this.digCompacted += lost;
    },
    hard: (x, z) => (this.terrain.site ? -Infinity : Math.max(this.props.supportAt(x, z), this.face.hard(x, z))),
    pour: (p, vol, mass, soil, spill) => {
      // Over a truck's body (inside its sides, between the headboard and the tail, above its floor)?
      // The truck driven, parked; the trucks in the work face's bays (block E8).
      let near = false;
      for (const b of this.digBodies()) {
        const q = this.digV.copy(p).applyMatrix4(this.digInv.copy(b.body.matrixWorld).invert());
        if (Math.abs(q.x) < BODY.inner && q.z > BODY.front && q.z < BODY.tail && q.y > BODY.floor - 0.3 && q.y < BODY.side + 4) {
          const k = b.k;
          k.payload += mass;
          k.shake = Math.min(1.2, k.shake + mass * 0.06);
          this.digPourTo = 'truck';
          this.digPourFleet = b.fleet;
          if (b.fleet) {
            const lp = this.loadPass;
            lp.fleet = b.fleet;
            lp.mass += mass;
            lp.vol += vol;
            lp.soil = soil;
          }
          if (k === this.truck) {
            // Parked, the truck's model isn't redrawn: keep it up to date while it is being loaded.
            this.truckLeft = this.t;
            this.digLoad.pour(this.t, vol, mass, { x: q.x, z: q.z - HEAP_Z }, false);
          }
          return;
        }
        // Beside a truck (within 2 m of its body): spilled, for the loading drill.
        if (Math.abs(q.x) < BODY.half + 2 && q.z > BODY.front - 2 && q.z < BODY.tail + 2) near = true;
      }
      // (Lost off the heap on the way, anywhere: spilled too; it falls in clods.)
      this.digLoad.pour(this.t, vol, mass, null, near || !!spill);
      if ((near || spill) && this.face.active) this.loadSpill += vol;
      if (spill) this.lumps.tailBurst(p, this.digV.set(0, -1, 0), Math.min(0.5, 0.15 + vol), SOILS[soil]);
      this.ground.drop(p.x, p.z, vol, soil);
      this.marks.erase(p.x - 4, p.z - 4, p.x + 4, p.z + 4, (x, z) => this.ground.height(x, z));
      this.digPourTo = 'ground';
      if (this.shift.active && this.shiftFr.pours.length < 64) this.shiftFr.pours.push({ x: p.x, y: p.y, z: p.z, vol });
    },
    // The articulated truck's body: its sides and headboard (up to their tops) and its floor are steel;
    // inside them, above the floor, is the room for the load. The tail is open.
    solid: (pts) => {
      let deepest = 0;
      for (const b of this.digBodies()) deepest = Math.max(deepest, this.bodySolid(b.body, pts));
      return deepest;
    },
  };
  /** The truck bodies the bucket can meet: the truck driven (when out), the work face's trucks in their bays. */
  private readonly digBodyList: Array<{ body: Object3D; k: Hauler; fleet: string }> = [];
  private digBodies(): Array<{ body: Object3D; k: Hauler; fleet: string }> {
    const out = this.digBodyList;
    out.length = 0;
    const body = this.adtBody ?? (this.adtBody = this.adt.group.getObjectByName('adt-body') ?? null);
    if (body && this.adt.group.visible) out.push({ body, k: this.truck, fleet: '' });
    this.face.bodies(out);
    return out;
  }
  private adtBody: Object3D | null = null;
  /** Which truck the last of the bucket went into ('': the truck driven; a fleet number: a work face truck). */
  private digPourFleet = '';
  /** How far the bucket's points are into a truck body's steel (m). */
  private bodySolid(body: Object3D, pts: readonly Vector3[]): number {
    {
      const inv = this.digInv.copy(body.matrixWorld).invert();
      let deepest = 0;
      for (const p of pts) {
        const q = this.digV.copy(p).applyMatrix4(inv);
        const B = BODY;
        if (q.z < B.front - 0.2 || q.z > B.tail || q.y < 0) continue;
        const ax = Math.abs(q.x);
        if (ax > B.half + 0.05) continue;
        const rearFrom = B.tail - 1.2;
        const top = q.z > rearFrom ? B.side + ((B.tailSide - B.side) * (q.z - rearFrom)) / 1.2 : B.side;
        if (q.y > top) continue;
        const into = ax >= B.inner || q.z < B.front ? top - q.y : Math.max(0, B.floor - q.y);
        if (into > deepest) deepest = into;
      }
      return deepest;
    }
  }
  private digLeft = -10;
  /** The machine driven, this frame (the truck: midway along it): for the ground, people, the chase view. */
  private readonly act = { x: 0, y: 0, z: 0, yaw: 0, speed: 0, pitch: 0, roll: 0 };
  private readonly machineBoxes_: RoadBox[] = [];
  private readonly boxTmp: Obstacle[] = [];
  /** The task card rides in whichever cab: the truck's is shifted to its eye. */
  private readonly cardMatrix = new Matrix4();
  private readonly cardShift = new Matrix4().makeTranslation(ADT_EYE.x - EYE.x, ADT_EYE.y - EYE.y, ADT_EYE.z - EYE.z);
  /** The card in the excavator's cab: where it is in the dozer's, from the seated eye (it swings with the upper). */
  private readonly digCardShift = new Matrix4().makeTranslation(DIG_EYE.x - EYE.x, DIG_EYE.y - EYE.y, DIG_EYE.z - EYE.z);
  private lastTip = 0;
  private parkedHintAt = -10;
  /** The speed limit where the machine is (zones.ts), the zone last seen, the retarder hint's last time. */
  private readonly lim: Limit = { limit: Infinity, zone: '' };
  private zoneSeen = '';
  private retarderHintAt = -100;
  private replayHintAt = -10;
  /** The training menu (T) and the guided tour (the first time in the mine). */
  readonly menu = new TrainingMenu();
  readonly tour = new Tour();
  private tourChecked = false;
  /** Last "selector in N" hint (the accelerator pressed in N). */
  private gasHintAt = -10;
  private digHitAt = -10;
  /** The excavator's shift (block E9): its stages, the stand marked at the face, the horn blown this frame, when it ended. */
  readonly shift = new ExShift(FACE.stand, FACE.spoil);
  /** A whole shift, or only its loading (the loading drill, block E11), or its trench and backfill (the trench drill, block E10). */
  shiftPlan: 'shift' | 'trench' | 'load' | 'batter' = 'shift';
  /** The last shift's (or drill's) report (block E12), and its record (its replay: ⇧G in the excavator). */
  shiftReport: ShiftReport | null = null;
  shiftRecord: RunRecord | null = null;
  private readonly shiftMark = standMarker();
  /** The pipe laid in the trench for the backfill (block E10). */
  private readonly trenchPipe = trenchPipe(TRENCH.to - TRENCH.from, TRENCH.pipe);
  private shiftHorn = false;
  private shiftShown = -100;
  /** The ground as the trench's survey reads it (block E10). */
  private readonly trenchGround: TrenchGround = {
    surface: (x, z) => this.ground.height(x, z),
    firm: (x, z) => this.ground.height(x, z) - this.ground.looseAt(x, z),
    made: (x, z) => this.ground.height(x, z) - this.ground.deltaAt(x, z),
    account: (x0, z0, x1, z1) => this.ground.account(x0, z0, x1, z1),
  };
  /** The upper's swing angle a frame ago (its rate, for the safety rules). */
  private swingWas = NaN;
  private readonly shiftFr: ShiftFrame = {
    t: 0, dt: 0, walk: { active: false, finished: false, count: 0, of: 0, score: 0, found: 0, faults: 0, falseAlarms: 0 }, onFoot: false, belt: false, engine: 'off', locked: true, oilT: 25,
    lever: { boom: 0, stick: 0, bucket: 0, swing: 0, left: 0, right: 0 }, joints: { swing: 0, boom: 0, stick: 0, bucket: 0 }, x: 0, z: 0, yaw: 0, pitch: 0, roll: 0, v: 0, track: 0, hi: false, cabForward: true, teethUp: 0, hit: false, horn: false, pad: false,
    teeth: [0, 0, 0], grade: { hub: false, slope: false, moved: false }, pours: [], fell: 0, design: null, ground: null, slope: null,
    load: { passes: [], sent: [], knocks: 0, spilled: 0, overCab: '', floor: 0, bays: 0, waiting: false, total: 0, target: FACE.target, scalePasses: 0, pending: false, tared: false },
    tape: { y: 0, rpm: 0, headYaw: 0, headPitch: 0, fill: 0, soil: 0 },
    safety: { personTeeth: Infinity, personMachine: Infinity, reach: 0, swingRate: 0, over: false, tip: false, load: 0, rated: 0, radius: 0 },
  };
  /** The work face's loading (block E11): soil spilled there (m^3, running), the bucket going into a face truck now, when the bays' floor was last measured. */
  private loadSpill = 0;
  private readonly loadPass = { fleet: '', mass: 0, vol: 0, soil: 0 };
  private loadFloorAt = -10;
  private digLockAt = -10;
  /** The bucket's spill said (m^3 when, s) and its stuck clay (block E5). */
  /** Where the excavator has dug lately: the ground there settles (block E6), until when (s). */
  private readonly settling: Array<{ x: number; z: number; until: number }> = [];
  private settleAcc = 0;
  /** Ground lost to the excavator's tracks pressing loose soil down (m^3; block E6). */
  digCompacted = 0;
  /** What the cut faces dropped (m^3, loose) since the start. */
  wallFell = 0;
  private wallFellNow = 0;
  private wallSaidAt = -100;
  /** The excavator's 2D grade guidance (block E7): the system, and its stakes and painted lines on the ground. */
  readonly grade = new GradeGuide();
  readonly gradeMarks = new GradeMarks();
  /** Its links (m): the boom's foot to the stick's pin, to the bucket's pin, to the teeth. */
  private gradeLinks: [number, number, number] | null = null;
  private gradeDrapedAt = 0;
  private readonly gv1 = new Vector3();
  private readonly gv2 = new Vector3();
  private readonly gv3 = new Vector3();
  private readonly gradeOutline: Vector3[] = [];
  private digSpillSaid = 0;
  private digSpillAt = -10;
  private digStuckSaid = false;
  /** The cab monitor: when it was last drawn, and the lamps lit last time (said as each lights). */
  private monDrawnAt = -10;
  private monLit = new Set<string>();
  /** The most the bucket has held (m^3, loose) since it last emptied, -1 while it empties (for the payload scale: it adds a bucket when it empties into the truck). */
  private digPeak = 0;
  /** Over the load chart / close to tipping (block E2), and when each was last said. */
  private digOver = false;
  private digTip = false;
  private digChartAt = -10;
  /** The next 'stop' is the refused start's own (no toast). */
  private digQuietStop = false;
  /** When each machine was last left (its moving parts and screens settle, then stop being drawn). */
  private dozerLeft = -1;
  private truckLeft = 0;
  private readonly ts: TruckState = {
    phi: 0, spinF: 0, spinR: 0, tip: 0, payload: 0, steer: 0, lift: 0, dir: 0, rpm: 0, gear: 'P', speed: 0, brake: 1, pitch: 0, roll: 0, heading: 0,
    wheels: [0, 0, 0, 0, 0, 0], leanF: 0, leanR: 0,
    engine: 'off', mode: 'OFF', passes: 0, lastPass: 0, band: [35, 41], status: '', faults: [], limit: 30, retarder: false, retarding: false,
  };
  readonly input = new DriveInput();
  private readonly sound = new MineSound();
  /** What the synth is told each frame, and where things are heard from. */
  private readonly sp = silentParams();
  private readonly truckSnd: MachineSound = { on: false, x: 0, y: 0, z: 0, rpm: 0, load: 0, speed: 0 };
  private readonly excSnd: MachineSound = { on: false, x: 0, y: 0, z: 0, rpm: 0, load: 0, speed: 0 };
  private readonly loaderSnd: MachineSound = { on: false, x: 0, y: 0, z: 0, rpm: 0, load: 0, speed: 0 };
  private readonly aiSnd: MachineSound = { on: false, x: 0, y: 0, z: 0, rpm: 0, load: 0, speed: 0 };
  private readonly listener = new Matrix4();
  private readonly lisPos = new Vector3();
  private readonly lisRight = new Vector3();
  private lastLift = 0;
  private lastTilt = 0;
  private lastShake = 0;
  private readonly world: World;
  private readonly obstacles: Obstacle[] = [];
  private readonly textures: Texture[] = [];
  private brightness = 1;
  private t = 0;
  /** The eye in the dozer's frame when moved for a look round (dev); else the seat's. */
  private eyeOverride: Vector3 | null = null;
  private readonly eye = EYE.clone();
  /** Cab, chase or sand table: where the mine is seen from. */
  readonly view: ViewRig;
  private readonly subject: ViewSubject;
  private shadowHalf = 0;
  private readonly camPos = new Vector3();
  private readonly tmp = new Vector3();
  private readonly tmp2 = new Vector3();
  private readonly dustAcc = [0, 0, 0];
  /** Turbo lag at each stack: black puffs when the load comes on faster than the boost (exhaust.ts). */
  private readonly turbo = { dozer: new Turbo(), truck: new Turbo() };
  /** Last blade position the soil saw, and whether that step changed anything. */
  private lastBlade = '';
  private soilBusy = true;
  private readonly attitude: Attitude = { pitch: 0, roll: 0, heading: 0, elevation: 0, speed: 0, bladeGap: 1, noseLift: 0, blocked: 'none', overload: 0, gear: 2, pitchMax: PITCH_MAX, rollMax: ROLL_MAX };
  private soilAcc = 0;
  /** What most of the load on the blade is (soil.ts). */
  private loadSoil = 0;
  /** Messages for the user (main wires this to the toast). */
  onToast: (msg: string) => void = () => {};
  /** A finished run's record, to be saved (main wires this to the file system). */
  /** An assessed run is over (or the console asked for it): save it (record, and a CSV of it). */
  onRecord: (r: RunRecord, csv: string) => void = () => {};
  /** P: open the instructor's console (a window on the laptop). */
  onInstructor: () => void = () => {};
  /** ⇧P: pick a site survey to import. */
  onSiteRequest: () => void = () => {};
  /** Messages for the instructor's console: the run (5 Hz) and the ground's heights (when asked). */
  onConsole: (m: ConsoleMessage) => void = () => {};

  // ---- operator aids, people, the assessed run --------------------------------------
  readonly guidance: Guidance;
  private readonly edges: EdgeScan;
  readonly workers = new Workers();
  /** The instructor watching live, and pointing (live.ts). */
  readonly live = new LiveView(LAYER_OVERLAY);
  readonly assessment = new Assessment();
  /** Training management: the trainees, their courses and logs. */
  readonly trainees = new TraineeBook(loadTrainees());
  readonly courseDefs = makeCourses(DRILL_INFO.map((d) => d.name));
  private traineesSent = -1;
  /** The last gate that held the trainee back (for the console), and the course of the assessed run on. */
  private gateMsg = '';
  private runCourse: Course = 'dozer';
  /** The theory quiz on the card (null: none). */
  quiz: Quiz | null = null;
  private replay: Replay | null = null;
  /** The last run's record (for replay and saving). */
  lastRecord: RunRecord | null = null;
  belt = false;
  lights = false;
  readonly weather = { fog: false, night: false, dusk: false, rain: false, dust: false };
  /** The site's pickups, sent in by the instructor or a scenario. */
  readonly lightVehicles = new LightVehicles();
  private readonly rain = new Rain();
  /** How wet the ground is (0..1): rain soaks it in under a minute, it dries over a few. */
  wet = 0;
  /** The scenario running (null: none), and what it has done (for the console). */
  scenario: ScenarioRun | null = null;
  private scenarioLog: string[] = [];
  private readonly workerEvents: WorkerEvent[] = [];
  private readonly replayEvents: RunEvent[] = [];
  private readonly spots: SpotLight[] = [];
  private readonly gaze: Mesh;
  private message: { text: string; until: number } | null = null;
  private lastEvent: { text: string; until: number; severity: string } | null = null;
  private hornHeld = false;
  private lastHitShake = 0;
  private readonly obs: Observed = {
    t: 0, dt: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 0, v: 0, gear: 2, lift: 0, tilt: 0, ripper: 0, load: 0, rpm: 0,
    engine: 'off', driving: false, blocked: 'none', headYaw: 0, headPitch: 0, view: 'cab', orbit: null, walked: null, displayWatched: false, cameraWatched: false,
    belt: false, horn: false, lights: false, dark: false, edge: Infinity, person: Infinity, bladeGap: 1,
    faults: { hydraulic: false, overheat: false }, hit: null, drill: null, machine: 'dozer', body: 0, limit: Infinity, zone: '',
    gas: 0, brakePedal: 0, dir: 0, retarder: false, loaded: false,
  };

  /**
   * The large pieces of the mine, one a step: with them made, what is left of its making is short.
   * build() takes the steps a few a frame; the constructor alone takes them at once.
   */
  private static *parts(): Generator<void, MineParts> {
    const kit = new Kit();
    yield;
    const gravel = gravelTexture();
    yield;
    const rock = rockTexture();
    yield;
    const terrain = new Terrain();
    const land = yield* terrain.build(sunVector(SUN_AZIMUTH, SUN_ELEVATION), gravel, rock);
    const ground = new Ground(terrain);
    yield* ground.lay(0, 0);
    const dozer = buildDozer(kit);
    yield;
    const adt = buildAdt(kit);
    yield;
    const ex30 = new Excavator30(kit);
    yield;
    const props = new Props(terrain, ground, kit, gravel, rock);
    yield;
    const dust = new Dust();
    const traffic = new Traffic(terrain, ground, kit, dust);
    yield;
    const haul = new HaulDrill(kit, ground, dust);
    yield;
    haul.heap();
    yield;
    return { kit, gravel, rock, terrain, land, ground, dozer, adt, ex30, props, dust, traffic, haul };
  }

  /** The mine, made a few steps a frame. */
  static async build(renderer: WebGLRenderer, slices: Slices): Promise<MineScene> {
    const parts = await slices.run(MineScene.parts());
    await slices.step();
    return new MineScene(renderer, parts);
  }

  constructor(
    private readonly renderer: WebGLRenderer,
    parts: MineParts = finish(MineScene.parts()),
  ) {
    patchFog();
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    // Shadows are rendered once per frame (in update), not once per eye.
    renderer.shadowMap.autoUpdate = false;

    const sunDir = sunVector(SUN_AZIMUTH, SUN_ELEVATION);
    this.sunDir = sunDir.clone();

    // Sky with drifting clouds; it follows the eye so it stays at infinity.
    this.sky = new Sky();
    this.sky.scale.setScalar(10000);
    // Drawn after the ground and everything else opaque: it sits on the far plane, so the depth test
    // skips its (costly, cloudy) shader wherever something hides it.
    this.sky.renderOrder = 1000;
    const u = this.sky.material.uniforms;
    for (const [k, v] of Object.entries(SKY_DAY)) u[k].value = v;
    u.sunPosition.value.copy(sunDir);
    u.cloudCoverage.value = 0.34;
    u.cloudDensity.value = 0.5;
    u.cloudScale.value = 0.00018;
    u.cloudSpeed.value = 0.00004;
    u.cloudElevation.value = 0.55;
    this.scene.add(this.sky);
    this.stars = starField();
    this.scene.add(this.stars);
    this.scene.fog = new FogExp2(new Color('#bfb6a8'), 0.00042);

    // Sunlight with a tight shadow box that follows the dozer: crisp pillar shadows in the cab.
    this.sun = new DirectionalLight('#ffe4c2', 4.3);
    this.sun.shadow.mapSize.set(quality().shadowMap, quality().shadowMap);
    this.view = new ViewRig(sunDir);
    this.view.onToast = (msg) => this.onToast(msg);
    this.sun.shadow.bias = -0.0003;
    this.sun.shadow.normalBias = 0.025;
    this.sun.castShadow = true;
    this.scene.add(this.sun, this.sun.target);

    const { kit, gravel, rock, terrain } = parts;
    this.kit = kit;
    this.textures.push(...kit.textures, gravel, rock);

    this.terrain = terrain;
    this.scene.add(parts.land);
    this.ground = parts.ground;
    this.scene.add(this.ground.mesh);
    this.dozer = parts.dozer;
    this.mountDisplay(kit);
    // The machine on its own layer (glass in see-through, out of its own cameras); its screens stay solid.
    this.dozer.group.traverse((o) => o.layers.set(o.userData.overlay ? LAYER_OVERLAY : LAYER_MACHINE));
    this.scene.add(this.dozer.group, this.surround.decal);
    this.adt = parts.adt;
    this.scene.add(this.adt.group);
    // The cab's backlit dials and screens, each with the machine it's in.
    for (const [group, truck] of [
      [this.dozer.group, false],
      [this.adt.group, true],
    ] as const) {
      group.traverse((o) => {
        const mat = (o as Mesh).material as MeshStandardMaterial | undefined;
        const kind = mat?.userData?.backlit as 'dial' | 'screen' | undefined;
        if (kind && !this.backlit.some((b) => b.mat === mat)) this.backlit.push({ mat: mat!, kind, truck });
      });
    }
    // The lit dials and screens seen in each windscreen after dark.
    this.ghosts = { dozer: new GlassGhosts(this.dozer.group, [kit.windscreen, kit.glass]), truck: new GlassGhosts(this.adt.group, [kit.windscreen, kit.glass]) };
    this.props = parts.props;
    this.spill = new SpillRocks(rock);
    this.scene.add(this.spill.mesh);
    this.ex30 = parts.ex30;
    this.ex30.group.matrixAutoUpdate = false;
    this.scene.add(this.ex30.group);
    // The instructor's marker; what a point on the live picture can land on, by name.
    this.scene.add(this.live.marker);
    this.dozer.group.userData.label = 'the dozer';
    this.adt.group.userData.label = 'the truck';
    this.ex30.group.userData.label = 'the excavator';
    // The walk-arounds: each machine's checked parts on it, and its AR rings (on the overlay layer,
    // drawn over the machine; placed each frame where their step's part of the machine is).
    {
      const dz = buildDozerChecks(kit, this.dozer.group);
      for (const g of dz.groups) g.traverse((o) => o.layers.set(LAYER_MACHINE));
      const ex = this.ex30;
      this.walks = {
        dozer: this.walkKit('dozer', DOZER_WALKAROUND, dz, this.dozer.group, {}),
        truck: this.walkKit('truck', TRUCK_WALKAROUND, buildTruckChecks(kit, this.adt.front, this.adt.rear), this.adt.group, { 'adt-front': this.adt.front, 'adt-rear': this.adt.rear }),
        excavator: this.walkKit('excavator', EXCAVATOR_WALKAROUND, buildExcavatorChecks(kit, ex.under, ex.upper), ex.group, { 'excavator30-under': ex.under, 'excavator30-upper': ex.upper, 'excavator30-bucket': ex.bucket }, [ex.under, ex.upper], ex.boom),
      };
    }
    this.lumps = new Clods();
    this.scene.add(this.lumps.mesh);
    // The load off the tail is blasted rock with its fines: clods of it go with each rock.
    this.spill.onLip = (p, v, r) => this.lumps.tailBurst(p, v, r, SOILS[GRAVEL]);
    this.scene.add(this.props.group);
    this.dust = parts.dust;
    this.scene.add(this.dust.mesh);
    this.traffic = parts.traffic;
    this.traffic.setStatic(this.props.obstacles);
    this.scene.add(this.traffic.group);
    this.haul = parts.haul;
    this.scene.add(this.haul.group);
    this.haul.onToast = (msg) => this.onToast(msg);
    this.face = new FaceSite(kit);
    this.scene.add(this.face.group);
    this.face.onSay = (msg) => this.onToast(msg);
    this.shift.onSay = (msg) => this.onToast(msg);
    this.shift.onDone = (r) => {
      this.shiftReport = r;
      // Its record (the replay's), kept like an assessed run's: saved with the training records, ⇧G plays it.
      const rec = this.shift.record(this.trainees.current?.name ?? 'Operator', this.weatherNow());
      this.shiftRecord = rec;
      if (rec) this.onRecord(rec, Assessment.csv(rec));
      // In the trainee's log (block E13): the whole shift is the excavator course's assessment, each drill its practice.
      this.logShift(r);
    };
    this.shiftMark.position.set(FACE.stand.x, 0, FACE.stand.z);
    this.shiftMark.rotation.y = FACE.stand.yaw;
    this.scene.add(this.shiftMark);
    this.scene.add(this.trenchPipe);
    this.face.onSpot = (q) => {
      // A truck in its bay: the scale starts on it, unless the other bay's truck is still being loaded.
      const other = this.face.inBay((-q.bay) as 1 | -1);
      if (!other || other.state !== 'loading') this.digger.scale.clear(FACE.target);
    };
    // A truck sent off: the scale starts on the next (in the other bay, or still to come).
    this.face.onSent = (q) => {
      this.digger.scale.clear(FACE.target);
      if (this.shift.active) this.shiftFr.load.sent.push({ fleet: q.fleet, payload: q.ai.k.payload });
    };
    this.haul.onNote = (text) => {
      if (this.assessment.active) this.assessment.note(this.obs, text);
    };
    this.haul.onDone = (score, secs) => this.logDrill('truck', HAUL_DRILL, score * 100, secs);
    this.haul.onCharge = (rule, sev, text, cool) => this.assessment.penalty(rule, sev, text, this.obs, cool);
    try {
      const off = JSON.parse(mineHost.store.get(RULES_KEY) ?? '[]') as unknown;
      if (Array.isArray(off)) for (const id of off) if (RULES.some((g) => g.id === id)) this.assessment.off.add(id);
    } catch {
      // A bad entry: all rules on.
    }
    this.marks = new TrackMarks();
    this.textures.push(this.marks.texture);
    this.scene.add(this.marks.mesh);
    setAnisotropy(this.textures, Math.min(8, renderer.capabilities.getMaxAnisotropy()));

    const ground = this.ground;
    const props = this.props;
    this.world = {
      support: (x, z) => (terrain.site ? ground.height(x, z) : Math.max(ground.height(x, z), props.supportAt(x, z))),
      firm: (x, z) => ground.height(x, z) - ground.looseAt(x, z),
      wall: (b) => ground.wall(b),
      surface: (x, z) => ground.surfaceAt(x, z),
      bank: (x, z) => ground.bankAt(x, z),
      obstacles: this.obstacles,
      inBounds: (x, z) => terrain.inBounds(x, z, BEYOND_RIM),
    };
    // The way the dozer came in: tracks across the bench behind it.
    const h = (x: number, z: number) => ground.height(x, z);
    for (let z = 38; z >= 0; z -= 0.3) {
      this.marks.lay(0, -1.275, z, 0, -1, h);
      this.marks.lay(1, 1.275, z, 0, -1, h);
    }
    this.vehicle.place(0, 0, 0, this.world);
    this.truck.place(TRUCK_PARK.x, TRUCK_PARK.z, TRUCK_PARK.yaw, this.world);
    this.digger.place(DIG_PARK.x, DIG_PARK.z, DIG_PARK.yaw, this.world);
    // The payload scale's target: the truck's rated payload (the loading drill sets its own).
    this.digger.scale.target = ADT.rated;
    this.digger.pose(this.ex30);
    const v = this.vehicle;
    this.subject = { x: 0, y: 0, z: 0, yaw: 0, matrix: v.matrix, height: (x, z) => ground.drawnHeight(x, z) };
    this.surroundState = { matrix: v.matrix, x: 0, y: 0, z: 0, yaw: 0, reversing: false, height: (x, z) => ground.drawnHeight(x, z) };
    this.training = new Training({
      height: (x, z) => ground.height(x, z),
      sculpt: (x0, z0, x1, z1, shape) => ground.sculpt(x0, z0, x1, z1, shape),
      settle: (x0, z0, x1, z1) => {
        ground.flush();
        this.marks.erase(x0, z0, x1, z1, h);
      },
    });
    this.training.onToast = (msg) => this.onToast(msg);
    this.training.onDone = (name, score, secs) => this.logDrill('dozer', name, score * 100, secs);
    this.scene.add(this.training.group, this.gradeMarks.group);
    this.guidance = new Guidance(h);
    this.edges = new EdgeScan(h);
    this.scene.add(this.guidance.group, this.workers.group, this.lightVehicles.group, this.rain.lines);
    this.assessment.onEvent = (e) => this.runEvent(e);
    // Work lights: two floods on the front of the hood (over the blade, the hood behind them stays dark)
    // and one on the back, over the ripper.
    // The truck's: the headlights' floods on the cab roof's front, one over the body from the cab's back.
    const truckLights = [
      [-0.66, 3.9, 0.95, -1.2, -24],
      [0.66, 3.9, 0.95, 1.2, -24],
      [0, 3.95, 3.0, 0, 16],
    ] as const;
    for (const [i, [x, y, z, ax, aim, power]] of ([
      [-0.8, 2.45, -4.05, -1.6, -22, 2600],
      [0.8, 2.45, -4.05, 1.6, -22, 2600],
      [0, 2.7, 2.45, 0, 14, 1500],
    ] as const).entries()) {
      const l = new SpotLight('#fff3dc', 0, 0, aim < 0 ? 0.62 : 0.8, 0.55, 2);
      l.userData.power = power;
      l.userData.local = new Vector3(x, y, z);
      l.userData.aim = new Vector3(ax, -2, aim);
      const tl = truckLights[i];
      l.userData.truckLocal = new Vector3(tl[0], tl[1], tl[2]);
      l.userData.truckAim = new Vector3(tl[3], -2.6, tl[4]);
      this.spots.push(l);
      this.scene.add(l, l.target);
    }
    // In replay: where the operator was looking, a beam from the seat.
    this.gaze = new Mesh(new ConeGeometry(0.5, 6, 20, 1, true).translate(0, -3, 0).rotateX(Math.PI / 2), new MeshBasicMaterial({ color: '#41f0ff', transparent: true, opacity: 0.25, depthWrite: false, toneMapped: false }));
    this.gaze.visible = false;
    this.gaze.layers.set(LAYER_OVERLAY);
    this.scene.add(this.gaze);
    // Soil seeded above (spoil, windrows, the excavator's muck pile) into the pit mesh, then the patch.
    ground.flush();
    ground.update(0, 0);

    this.environment(sunDir);
    // Sky light fills the shadows; kept low so the sun reads as a clear, hard morning light.
    this.scene.environmentIntensity = 0.5;
    this.placeCamera(new Vector3(), 0);
  }

  /**
   * The 360 view's display: on a short stand on the right of the dash, below
   * the blade's corner as seen from the seat, turned to the operator.
   */
  private mountDisplay(kit: Kit): void {
    const F = CAB_FLOOR;
    const at = new Vector3(0.42, F + 0.685, -0.735);
    const q = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(EYE, at, new Vector3(0, 1, 0)));
    const d = this.surround.display;
    d.position.copy(at);
    d.quaternion.copy(q);
    d.userData.overlay = true;
    const bezel = new Mesh(new BoxGeometry(DISPLAY_W + 0.03, DISPLAY_H + 0.03, 0.03), kit.plastic);
    bezel.position.copy(at).add(new Vector3(0, 0, -0.017).applyQuaternion(q));
    bezel.quaternion.copy(q);
    bezel.castShadow = bezel.receiveShadow = true;
    const stand = new Builder(1);
    const foot = new Vector3(0, -DISPLAY_H / 2 + 0.03, -0.05).applyQuaternion(q).add(at);
    stand.rod(kit.darkSteel, [foot.x, foot.y, foot.z], [foot.x, F + 0.56, foot.z - 0.01], 0.02);
    stand.box(kit.plastic, [0.12, 0.015, 0.09], [foot.x, F + 0.567, foot.z - 0.01]);
    this.dozer.group.add(bezel, d, stand.build('surround-stand'));
  }

  /** Image-based light from the same sky (no sun disc) over a dirt-coloured ground. */
  private environment(sunDir: Vector3, dusk = false): void {
    const envScene = new Scene();
    const sky = new Sky();
    sky.scale.setScalar(80);
    const u = sky.material.uniforms;
    for (const key of Object.keys(u)) {
      const src = this.sky.material.uniforms[key].value;
      u[key].value = src?.clone ? src.clone() : src;
    }
    if (dusk) for (const [k, v] of Object.entries(SKY_DUSK_LIGHT)) u[k].value = v;
    u.sunPosition.value.copy(sunDir);
    u.showSunDisc.value = 0;
    envScene.add(sky);
    const ground = new Mesh(new CircleGeometry(60, 32), new MeshBasicMaterial({ color: new Color('#6b5a48') }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -4;
    envScene.add(ground);
    const pmrem = new PMREMGenerator(this.renderer);
    const env = pmrem.fromScene(envScene, 0.02, 0.1, 200).texture;
    pmrem.dispose();
    sky.material.dispose();
    sky.geometry.dispose();
    ground.geometry.dispose();
    (ground.material as MeshBasicMaterial).dispose();
    this.scene.environment?.dispose();
    this.scene.environment = env;
  }

  /**
   * Where the sun is: high by day and at night (the moon, then), low and warm
   * at dusk. Moving it bakes the pit's shadows again (a fraction of a second)
   * and remakes the sky's light from the new sky.
   */
  private placeSun(dusk: boolean): void {
    const dir = dusk ? sunVector(DUSK_AZIMUTH, DUSK_ELEVATION) : sunVector(SUN_AZIMUTH, SUN_ELEVATION);
    if (dir.distanceTo(this.sunDir) < 1e-6) return;
    this.sunDir.copy(dir);
    const u = this.sky.material.uniforms;
    for (const [k, v] of Object.entries(dusk ? SKY_DUSK : SKY_DAY)) u[k].value = v;
    u.sunPosition.value.copy(dir);
    this.terrain.resun(dir);
    this.ground.resun();
    this.view.sunAt(dir);
    this.environment(dir, dusk);
    this.shadowHalf = 0;
    this.renderer.shadowMap.needsUpdate = true;
  }

  // ---- dev hooks (tests) -----------------------------------------------------

  /** Dev: look from another point of the dozer's frame (null = back in the seat). */
  viewFrom(p: { x: number; y: number; z: number } | null): void {
    this.eyeOverride = p ? new Vector3(p.x, p.y, p.z) : null;
  }

  /** Dev: what the machine driven hides from the seat where it is (after ISO 5006's 12 m test circle), a bearing every `step` degrees. */
  visibility(step = 2): FieldOfView {
    if (this.machine === 'truck') return fieldOfView(this.adt.group, this.view.seatEye(new Vector3(), ADT_EYE), step, this.truck.front);
    // The excavator: from its seat in the upper, bearings from where the cab faces (it swings with it).
    // Its frame: the upper's, dropped to the ground under it (the test circle lies on the ground).
    if (this.machine === 'excavator') {
      const e = this.ex30;
      e.group.updateMatrixWorld(true);
      const frame = new Matrix4().makeTranslation(0, -EX30.upperY, 0).premultiply(e.upper.matrixWorld);
      const eye = this.view.seatEye(new Vector3(), DIG_EYE);
      eye.y += EX30.upperY;
      return fieldOfView(e.group, eye, step, frame);
    }
    this.dozer.group.matrix.copy(this.vehicle.matrix);
    return fieldOfView(this.dozer.group, this.view.seatEye(new Vector3()), step);
  }

  /**
   * Dev: from the excavator's seat, what is in the way of the operator's line of sight to each point (world,
   * m): the names of the parts that hide it, none when it is in view (glass doesn't count, see visibility.ts).
   */
  digSight(points: Array<[number, number, number]>): string[][] {
    const e = this.ex30;
    e.group.updateMatrixWorld(true);
    const eye = this.view.seatEye(new Vector3(), DIG_EYE).applyMatrix4(e.upper.matrixWorld);
    const meshes: Object3D[] = [];
    e.group.traverseVisible((o) => {
      if (blocks(o)) meshes.push(o);
    });
    const ray = new Raycaster();
    ray.layers.enableAll();
    const dir = new Vector3();
    return points.map(([x, y, z]) => {
      dir.set(x, y, z).sub(eye);
      const far = dir.length() - 0.3;
      ray.set(eye, dir.normalize());
      ray.far = Math.max(0.01, far);
      const names = new Set<string>();
      for (const h of ray.intersectObjects(meshes, false)) {
        let o: Object3D | null = h.object;
        while (o && !o.name) o = o.parent;
        names.add(o?.name || 'part');
      }
      return [...names];
    });
  }

  /** Dev: the machine driven, its model's sizes against the reference figures. */
  dims(): DimCheck[] {
    return this.machine === 'truck' ? compareDims(TRUCK_REF, TRUCK_DIMS) : compareDims(DOZER_REF, DOZER_DIMS);
  }

  /**
   * Dev: the loader's sizes against its class, measured on the model in the front frame's ground
   * coordinates (frames straight): the length with the bucket flat on the ground, the hinge pin's
   * height and the lowest point of the bucket (its teeth) at full lift tipped 45°.
   */
  loaderDims(): Array<{ key: string; label: string; model: number; lo: number; hi: number; unit: string; ok: boolean }> {
    const ld = this.haul.loader;
    const inv = new Matrix4();
    const v = new Vector3();
    const extent = (root: Object3D) => {
      const b = new Box3();
      root.traverse((o) => {
        const m = o as Mesh;
        if (!m.isMesh || m.name === 'loader-load' || (m as { isInstancedMesh?: boolean }).isInstancedMesh) return;
        const pos = m.geometry.getAttribute('position');
        for (let i = 0; i < pos.count; i++) b.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).applyMatrix4(inv));
      });
      return b;
    };
    const bucket = ld.group.getObjectByName('loader-bucket')!.parent!;
    ld.pins(ARM_LOW, 0, 0);
    inv.copy(ld.frontFrame.matrixWorld).invert();
    const all = extent(ld.group);
    ld.pins(ARM_DUMP, -Math.PI / 4, 0);
    inv.copy(ld.frontFrame.matrixWorld).invert();
    const pin = bucket.getWorldPosition(new Vector3()).applyMatrix4(inv);
    const dump = extent(bucket);
    ld.pins(ld.arm, ld.tilt, ld.yawF - ld.yawR);
    const r = (x: number) => Math.round(x * 1000) / 1000;
    return compareRanges(LOADER_REF, {
      wheelbase: LOADER.lf + LOADER.lr,
      tread: 2 * LOADER.track,
      widthOverTyres: 2 * LOADER.track + LOADER.tyreW,
      cabTop: LOADER_CAB_TOP,
      bucketWidth: LOADER.bucketW,
      lengthBucketDown: r(all.max.z - all.min.z),
      hingePinMax: r(pin.y),
      dumpClearance: r(dump.min.y),
    });
  }

  /**
   * Dev: while set, every frame the loader's bucket is checked against the driven truck's body sides:
   * `min` is the lowest any part of the bucket came over a side wall (m above its top, the wall's own
   * thickness and 3 cm either side; negative is through it), `over` how many frames some of it was over
   * a wall, `at` and `state` where and when the lowest was.
   */
  bucketWatch: { min: number; over: number; at?: number[]; state?: string } | null = null;
  private readonly bwInv = new Matrix4();
  private readonly bwV = new Vector3();

  private watchBucket(w: { min: number; over: number; at?: number[]; state?: string }): void {
    const body = this.adt.group.getObjectByName('adt-body');
    const bucket = this.haul.loader.group.getObjectByName('loader-bucket')?.parent;
    if (!body || !bucket) return;
    const inv = this.bwInv.copy(body.matrixWorld).invert();
    const v = this.bwV;
    let low = Infinity;
    let at: number[] = [];
    bucket.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh || m.name === 'loader-load' || !m.geometry) return;
      const pos = m.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).applyMatrix4(inv);
        const x = Math.abs(v.x);
        if (x < BODY.inner - 0.03 || x > BODY.half + 0.03 || v.z < BODY.front || v.z > BODY.tail) continue;
        if (v.y - BODY.side < low) {
          low = v.y - BODY.side;
          at = [v.x, v.y, v.z].map((n) => Math.round(n * 100) / 100);
        }
      }
    });
    if (low < Infinity) {
      w.over++;
      if (low < w.min) {
        w.min = low;
        w.at = at;
        w.state = `${this.haul.loader.state} arm ${this.haul.loader.arm.toFixed(2)} tilt ${this.haul.loader.tilt.toFixed(2)}`;
      }
    }
  }

  /** Dev: the background haul trucks' sizes against their class, measured on the model (one truck, no load). */
  haulDims(): Array<{ key: string; label: string; model: number; lo: number; hi: number; unit: string; ok: boolean }> {
    const b = this.traffic.truckBounds();
    const r = (x: number) => Math.round(x * 1000) / 1000;
    const rear = TRUCK.wheels.filter(([, z]) => z > 0).map(([x]) => Math.abs(x));
    return compareRanges(HAUL_REF, {
      wheelbase: r(TRUCK.rearAxle - TRUCK.frontAxle),
      frontTread: r(2 * Math.abs(TRUCK.wheels[0][0])),
      rearTread: r(2 * (rear.reduce((a, x) => a + x, 0) / rear.length)),
      length: r(b.max.z - b.min.z),
      width: r(b.max.x - b.min.x),
      canopy: r(b.max.y),
      cabTop: TRUCK.cabTop,
      loadingHeight: r(truckSideAt(TRUCK.rearAxle)),
    });
  }

  /**
   * Dev: the excavator at the pad against its class (sizes and working range, measured on the model),
   * how many passes fill a truck, and its bucket against the truck it loads through a whole cycle.
   */
  excDims(): { dims: Array<{ key: string; label: string; model: number; lo: number; hi: number; unit: string; ok: boolean }>; passes: number; dump: ReturnType<Traffic['dumpCheck']> } {
    return { dims: compareRanges(EXC_REF, this.traffic.exc.sizes()), passes: EXC_PASSES, dump: this.traffic.dumpCheck() };
  }

  /** Dev: the 30 t excavator's sizes and working range against its class, and the ISO control pattern. */
  ex30Dims(): { dims: Array<{ key: string; label: string; model: number; lo: number; hi: number; unit: string; ok: boolean }>; iso: Record<string, ReturnType<typeof isoControls>> } {
    const L = (x: number, y: number) => isoControls({ x, y }, { x: 0, y: 0 });
    const R = (x: number, y: number) => isoControls({ x: 0, y: 0 }, { x, y });
    return {
      dims: compareRanges(EXC30_REF, this.ex30.sizes()),
      iso: { leftLeft: L(-1, 0), leftFwd: L(0, 1), rightFwd: R(0, 1), rightLeft: R(-1, 0) },
    };
  }

  /** Dev: the dozer's counted parts (track shoes, rollers) against the reference. */
  parts(): Array<{ key: string; label: string; model: number; ref: number; ok: boolean }> {
    return compareParts(DOZER_PART_REF, DOZER_PARTS);
  }

  /** Dev: whether the driven machine's small parts (bolts, latches, clamps) were drawn in the last frame (they drop out far away). */
  detailShown(): boolean {
    const lod = (this.machine === 'truck' ? this.adt.group.getObjectByName('adt-detail-front') : this.dozer.group.getObjectByName('dozer-detail')) as LOD | undefined;
    return !!lod && lod.getCurrentLevel() === 0 && lod.levels[0].object.visible;
  }

  /** Dev: the truck's figures that its class spans (the body's tipping angle), against the reference. */
  ranges(): Array<{ key: string; label: string; model: number; lo: number; hi: number; unit: string; ok: boolean }> {
    return compareRanges(TRUCK_RANGE_REF, TRUCK_RANGES);
  }

  /** Dev: the working speeds (the truck's hoist, the loader's hydraulic cycle) against the class's published times. */
  workRanges(): Array<{ key: string; label: string; model: number; lo: number; hi: number; unit: string; ok: boolean }> {
    return [...compareRanges(TRUCK_WORK_REF, HOIST_TIMES), ...compareRanges(LOADER_WORK_REF, LOADER_CYCLE)];
  }

  /** Dev: what the last main pass for one eye cost (draw calls and triangles; mirrors and the 360 cameras not counted). */
  drawCost(): { calls: number; triangles: number } {
    return { ...this.passCost };
  }

  /**
   * Dev: the cab on its mounts now: rocked back (+) or forward (degrees), the eye moved by it
   * (m, + to the rear), up or down on a jolt (m), and the fore-aft acceleration felt (m/s^2).
   */
  mount(): { machine: string; pitch: number; surge: number; heave: number; accel: number } {
    const truck = this.machine === 'truck';
    const m = truck ? this.truckMount : this.dozerMount;
    const r = (x: number, k = 1000) => Math.round(x * k) / k;
    return { machine: this.machine, pitch: r((m.pitch * 180) / Math.PI, 100), surge: r(m.surge(truck ? 1.2 : EYE.y - CAB_FLOOR), 10000), heave: r(m.heave, 10000), accel: r(m.accel, 100) };
  }

  /**
   * Dev: how the truck stands: its payload (t), each unit's settle under it and the suspension's
   * share of that (m), its lean out of a turn (degrees, + right side up), the acceleration across
   * (m/s^2, + left), how far each tyre's bottom is from the ground at its middle and from the ground
   * the truck finds under it (m: below it where the tyre flattens), and whether the body holds carry-back.
   */
  stance(): { payload: number; sagF: number; sagR: number; suspF: number; suspR: number; leanF: number; leanR: number; lateral: number; tyres: number[]; contact: number[]; carry: boolean } {
    const k = this.truck;
    const r = (x: number, n = 10000) => Math.round(x * n) / n;
    const tyres: number[] = [];
    const contact: number[] = [];
    const p = new Vector3();
    this.adt.group.updateMatrixWorld(true);
    this.adt.group.traverse((o) => {
      if (o.name !== 'adt-wheel-front' && o.name !== 'adt-wheel-rear') return;
      o.getWorldPosition(p);
      tyres.push(r(p.y - ADT.tyreR - this.world.support(p.x, p.z)));
      // Against the ground the truck finds under that tyre (the highest across its footprint).
      contact.push(r(p.y - ADT.tyreR - k.under[contact.length]));
    });
    const deg = (x: number) => r((x * 180) / Math.PI, 1000);
    return { payload: r(k.payload, 100), sagF: r(k.sagF), sagR: r(k.sagR), suspF: r(k.suspF), suspR: r(k.suspR), leanF: deg(k.leanF), leanR: deg(k.leanR), lateral: r(k.lateral, 100), tyres, contact, carry: this.adt.group.getObjectByName('adt-carryback')?.visible === true };
  }

  /**
   * Dev: the machines' silhouettes for the regression test (silhouette.ts): each alone, flat, from
   * fixed places in its own frame (outside, and from the seat with the glass left out), the dozer's
   * blade and ripper, the truck's body and the loader's arms in set poses. Each is put back after.
   */
  silhouettes(): Silhouette[] {
    const V = (name: string, machine: Object3D, frame: Object3D, eye: [number, number, number], look: [number, number, number], fov: number): SilhouetteView => ({ name, machine, frame, eye, look, fov });
    const seat = (name: string, machine: Object3D, frame: Object3D, e: Vector3): SilhouetteView[] =>
      (
        [
          ['front', [0, -0.25, -1]],
          ['left', [-1, -0.2, 0]],
          ['right', [1, -0.2, 0]],
          ['rear', [0, -0.3, 1]],
        ] as const
      ).map(([n, d]) => V(`${name}-seat-${n}`, machine, frame, [e.x, e.y, e.z], [e.x + d[0], e.y + d[1], e.z + d[2]], 70));
    const ld = this.haul.loader;
    const ex = this.ex30;
    const dz = this.dozer.group;
    const tf = this.adt.front;
    const views: SilhouetteView[] = [
      V('dozer-side', dz, dz, [16, 2.2, -1.5], [0, 2, -1.5], 30),
      V('dozer-front34', dz, dz, [-10, 5, -14], [0, 2, -2], 32),
      V('dozer-rear34', dz, dz, [10, 5, 10], [0, 2, -1], 32),
      ...seat('dozer', dz, dz, EYE),
      V('truck-side', this.adt.group, tf, [17, 2.2, 1.6], [0, 2, 1.6], 32),
      V('truck-front34', this.adt.group, tf, [-8, 4, -8], [0, 2, 2], 34),
      V('truck-rear34', this.adt.group, tf, [8, 5, 13], [0, 2, 3], 34),
      ...seat('truck', this.adt.group, tf, ADT_EYE),
      V('loader-side', ld.group, ld.frontFrame, [13, 2.2, 1.6], [0, 2, 1.6], 34),
      V('loader-front34', ld.group, ld.frontFrame, [-7, 4, -7], [0, 2, 0], 34),
      // The 30 t excavator, its arm in a digging pose, from the ground round it and from its seat (in the upper).
      V('excavator30-side', ex.group, ex.group, [-18, 2.2, -1], [0, 2.4, -1], 34),
      V('excavator30-front34', ex.group, ex.group, [-11, 5, -13], [0, 2.4, -2], 36),
      V('excavator30-rear34', ex.group, ex.group, [9, 5, 12], [0, 2.2, -1], 36),
      ...seat('excavator30', ex.group, ex.upper, DIG_EYE),
    ];
    const v = this.vehicle;
    const shown = [dz.visible, this.adt.group.visible, ld.group.visible, ex.group.visible];
    dz.visible = this.adt.group.visible = ld.group.visible = ex.group.visible = true;
    const exPose = ex.pose;
    // What they carry comes and goes with the work: left out, so the masks are the machines'.
    const cargo = ['adt-load', 'adt-carryback', 'loader-load', 'excavator30-load'].map((n) => this.scene.getObjectByName(n)).filter((o): o is Object3D => !!o);
    const cargoShown = cargo.map((o) => o.visible);
    for (const o of cargo) o.visible = false;
    this.dozer.pins(0, 0, 0);
    this.adt.pins(0, 0);
    ld.pins(-0.38, 0.72);
    ex.setPose(0, 0.3, 0.4, 0.6);
    try {
      return silhouettes(this.scene, views);
    } finally {
      [dz.visible, this.adt.group.visible, ld.group.visible, ex.group.visible] = shown;
      ex.setPose(...exPose);
      cargo.forEach((o, i) => (o.visible = cargoShown[i]));
      this.dozer.pins(v.lift, v.tilt, v.ripper);
      this.adt.update(this.t, 0, this.ts, this.truck.front, this.truck.rear);
      ld.pins(ld.arm, ld.tilt, ld.yawF - ld.yawR);
    }
  }

  /**
   * Dev: the sky's light in the cabs (cabshade.ts): for the dozer and the driven truck, how many
   * vertices are inside their cab, their mean sky view (0..1, 1 out in the open), the materials
   * copied for it, and whether the paint outside kept the shared material.
   */
  cabShade(): Record<'dozer' | 'truck' | 'excavator', { inside: number; mean: number; min: number; materials: number }> {
    const stat = (root: Object3D) => {
      let inside = 0, sum = 0, min = 1;
      const mats = new Set<Material>();
      root.traverse((o) => {
        const g = (o as Mesh).geometry;
        const a = g?.getAttribute?.('skyView');
        if (!a) return;
        mats.add((o as Mesh).material as Material);
        for (let i = 0; i < a.count; i++) {
          const v = a.getX(i);
          if (v < 1) {
            inside++;
            sum += v;
            min = Math.min(min, v);
          }
        }
      });
      const r = (x: number) => Math.round(x * 1000) / 1000;
      return { inside, mean: r(inside ? sum / inside : 1), min: r(min), materials: mats.size };
    };
    return { dozer: stat(this.dozer.group), truck: stat(this.adt.group), excavator: stat(this.ex30.upper) };
  }

  /** Dev: each stack's turbo (exhaust.ts): fuel, boost and the soot in the puffs, 0..1. */
  smoke(): Record<'dozer' | 'truck' | 'loader', { fuel: number; boost: number; soot: number }> {
    const r = (t: Turbo) => ({ fuel: Math.round(t.fuel * 1000) / 1000, boost: Math.round(t.boost * 1000) / 1000, soot: Math.round(t.soot * 1000) / 1000 });
    return { dozer: r(this.turbo.dozer), truck: r(this.turbo.truck), loader: r(this.haul.loader.turbo) };
  }

  /**
   * Dev: each machine's hydraulic cylinders over its whole range (the dozer's blade lifted and tilted
   * both ways and its ripper down; the truck's body tipped and its hitch turned both ways; the loader's
   * arms and bucket over their travel and its frames turned; the excavator's boom, stick and bucket
   * over theirs): each cylinder's pins nearest and furthest
   * apart (m) against its barrel and rod, its stroke at both (0 fully in .. 1 fully out), and the
   * loader's Z-bar link's length, which should not change. Each machine is put back after.
   */
  cylinderSweep(): { cylinders: Array<{ machine: string; name: string; min: number; max: number; barrel: number; rod: number; stroke: [number, number] }>; link: [number, number]; linkLength: number } {
    const out: Array<{ machine: string; name: string; min: number; max: number; barrel: number; rod: number; stroke: [number, number] }> = [];
    const r = (x: number) => Math.round(x * 1000) / 1000;
    const track = (machine: string, struts: Strut[], poses: Array<() => void>) => {
      const lo = struts.map(() => Infinity);
      const hi = struts.map(() => 0);
      for (const pose of poses) {
        pose();
        struts.forEach((s, i) => {
          lo[i] = Math.min(lo[i], s.dist);
          hi[i] = Math.max(hi[i], s.dist);
        });
      }
      struts.forEach((s, i) => {
        const at = (d: number) => r((d - s.len) / (s.rodLen - 0.12));
        out.push({ machine, name: s.name, min: r(lo[i]), max: r(hi[i]), barrel: s.len, rod: s.rodLen, stroke: [at(lo[i]), at(hi[i])] });
      });
    };
    const grid = (a: number, b: number, n: number) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
    // The dozer.
    const v = this.vehicle;
    const dz: Array<() => void> = [];
    for (const l of grid(LIFT_MIN, LIFT_MAX, 10)) for (const tl of grid(-TILT_MAX, TILT_MAX, 6)) dz.push(() => this.dozer.pins(l, tl, 0));
    for (const rp of grid(0, 1, 10)) dz.push(() => this.dozer.pins(0, 0, rp));
    const matrix = this.dozer.group.matrix.clone();
    this.dozer.group.matrix.identity();
    track('dozer', this.dozer.struts, dz);
    this.dozer.group.matrix.copy(matrix);
    this.dozer.pins(v.lift, v.tilt, v.ripper);
    // The truck.
    const ad: Array<() => void> = [];
    for (const tip of grid(0, ADT.tipMax, 14)) for (const phi of grid(-ADT.phiMax, ADT.phiMax, 8)) ad.push(() => this.adt.pins(tip, phi));
    track('truck', this.adt.struts, ad);
    this.adt.update(this.t, 0, this.ts, this.truck.front, this.truck.rear);
    // The loader: its arms and bucket as they go in a cycle (the bucket against the arms within its travel).
    const ld = this.haul.loader;
    const lp: Array<() => void> = [];
    let lmin = Infinity;
    let lmax = 0;
    for (const arm of grid(ARM_LOW, ARM_DUMP, 12))
      for (const tilt of grid(BUCKET_DUMP, BUCKET_CARRY, 12)) {
        const rel = tilt - arm;
        if (rel < -1.58 || rel > 1.3) continue;
        lp.push(() => {
          const len = ld.pins(arm, tilt);
          lmin = Math.min(lmin, len);
          lmax = Math.max(lmax, len);
        });
      }
    for (const phi of grid(-0.7, 0.7, 6)) lp.push(() => ld.pins(ARM_LOW, 0, phi));
    track('loader', ld.struts, lp);
    ld.pins(ld.arm, ld.tilt, ld.yawF - ld.yawR);
    // The excavator at the pad: each joint over its travel (each cylinder works one joint).
    const ex = this.traffic.exc;
    const keep: [number, number, number, number] = [ex.upper.rotation.y, ex.boom.rotation.x, ex.stick.rotation.x, ex.bucket.rotation.x];
    const xp: Array<() => void> = [];
    for (const a of grid(...EXC.boom, 16)) xp.push(() => ex.setPose(0, a, 0, 0));
    for (const a of grid(...EXC.stick, 16)) xp.push(() => ex.setPose(0, 0, a, 0));
    for (const a of grid(...EXC.bucket, 16)) xp.push(() => ex.setPose(0, 0, 0, a));
    track('excavator', ex.struts, xp);
    ex.setPose(...keep);
    // The 30 t excavator: the same, joint by joint.
    const e3 = this.ex30;
    const keep3 = e3.pose;
    const ep: Array<() => void> = [];
    for (const a of grid(...EX30.boom, 16)) ep.push(() => e3.setPose(0, a, 0, 0));
    for (const a of grid(...EX30.stick, 16)) ep.push(() => e3.setPose(0, 0, a, 0));
    for (const a of grid(...EX30.bucket, 16)) ep.push(() => e3.setPose(0, 0, 0, a));
    track('excavator30', e3.struts, ep);
    e3.setPose(...keep3);
    return { cylinders: out, link: [r(lmin), r(lmax)], linkLength: r(ZBAR_LINK) };
  }

  /** Dev: the clods let go so far by source, and each one out now (mine frame, the ground under it). */
  clods(): { emitted: { blade: number; tail: number }; clods: Array<{ src: string; state: string; x: number; y: number; z: number; r: number; ground: number }> } {
    return { emitted: { ...this.lumps.emitted }, clods: this.lumps.list(this.world) };
  }

  /** Dev: the rocks out of the body: how many were let go, and each one now (mine frame, the ground under it). */
  spillRocks(): { emitted: number; rocks: Array<{ state: string; x: number; y: number; z: number; r: number; ground: number }> } {
    return { emitted: this.spill.emitted, rocks: this.spill.list(this.world) };
  }

  /**
   * Dev: the lit dials and screens mirrored in the cab glass: turn them off (or back on) and up (`gain`,
   * 1 as glass reflects) to compare, and which are showing now, each cab's panes and what each shows.
   */
  glassGhosts(on?: boolean, gain?: number): { on: boolean; shown: string[]; dozer: ReturnType<GlassGhosts['describe']>; truck: ReturnType<GlassGhosts['describe']> } {
    if (on !== undefined) this.ghostsOn = on;
    if (gain !== undefined) GHOST_GAIN.value = gain;
    const shown = [...this.ghosts.dozer.ghosts, ...this.ghosts.truck.ghosts].filter((g) => g.visible).map((g) => g.name);
    return { on: this.ghostsOn, shown, dozer: this.ghosts.dozer.describe(), truck: this.ghosts.truck.describe() };
  }

  /** Dev: how much the cab glass reflects (1 as glass does, 0 none), to compare. */
  setGlare(v: number): void {
    GLARE.value = Math.max(0, Math.min(1, v));
  }

  /**
   * Dev: the light now. `time` of day, the sun's height (degrees), its and the
   * sky's strength, how much sun reaches the machine driven through the pit's
   * baked shadows (0..1, as its materials get it), and how many machine
   * materials wear at the edges and take that baked sun.
   */
  lighting(): { time: 'day' | 'dusk' | 'night'; sunElevation: number; sun: number; sky: number; sunAtMachine: number; worn: number; sunMapped: number; map: number[]; retro: number; stars: boolean; lamps: number; ownLamps: number[]; glare: number; backlit: string[]; tape: string[] } {
    const w = this.weather;
    const m = this.machine === 'truck' ? this.truck.front : this.vehicle.matrix;
    const p = new Vector3().setFromMatrixPosition(m);
    const g = this.ground.height(p.x, p.z);
    let worn = 0;
    let mapped = 0;
    const seen = new Set<Material>();
    for (const root of [this.dozer.group, this.adt.group]) {
      root.traverse((o) => {
        const mat = (o as Mesh).material as Material | undefined;
        if (!mat || Array.isArray(mat) || seen.has(mat)) return;
        seen.add(mat);
        if (mat.userData.edgeWear) worn++;
        if ((mat as MeshStandardMaterial).customProgramCacheKey?.().endsWith(':sunmap')) mapped++;
      });
    }
    return {
      time: w.night ? 'night' : w.dusk ? 'dusk' : 'day',
      sunElevation: Math.round((Math.asin(this.sunDir.y) * 180) / Math.PI * 10) / 10,
      sun: Math.round(this.sun.intensity * 100) / 100,
      sky: Math.round(this.scene.environmentIntensity * 1000) / 1000,
      sunAtMachine: Math.round(this.terrain.sun.visibility(p.x, g + 1.6, p.z) * 100) / 100,
      worn,
      sunMapped: mapped,
      retro: RETRO.value,
      stars: this.stars.visible,
      lamps: this.kit.lens.emissiveIntensity,
      ownLamps: [this.kit.dozerLamp.emissiveIntensity, this.kit.truckLamp.emissiveIntensity],
      glare: GLARE.value,
      backlit: this.backlit.map((b) => `${b.truck ? 'truck' : 'dozer'} ${b.kind} ${Math.round(b.mat.emissiveIntensity * 100) / 100}`),
      tape: (() => {
        const names: string[] = [];
        this.scene.traverse((o) => {
          if ((o as Mesh).material === this.kit.reflector) names.push(o.name.split(':')[0]);
        });
        return [...new Set(names)].sort();
      })(),
      map: (() => {
        const im = SUN_MAP.tex.value.image as { width: number; height: number; data: Uint8Array };
        const b = SUN_MAP.box.value;
        const i = Math.floor((p.x - b.x) * b.z * im.width);
        const j = Math.floor((p.z - b.y) * b.w * im.height);
        return [im.width, im.height, im.data[j * im.width + i] ?? -1];
      })(),
    };
  }

  /** Dev: the machine driven, its plan outline (rectangles x0, x1, z0, z1 in its frame), where the model gives one. */
  plan(): Array<[number, number, number, number]> | null {
    if (this.machine === 'excavator') {
      // In the upper's frame (the eye's), swung straight: the crawlers, the upper's deck, the boom's foot.
      const g = EX30.gauge / 2;
      const t = EX30.idlerZ + EX30.beltR;
      return [
        [-g - EX30.shoe / 2, -g + EX30.shoe / 2, -t, t],
        [g - EX30.shoe / 2, g + EX30.shoe / 2, -t, t],
        [-1.49, 1.49, -1.6, 2.58],
        [-0.2, 0.5, -3.2, -1.0],
      ];
    }
    return this.machine === 'truck' ? ADT_PLAN : null;
  }

  /**
   * Dev: the excavator's cab monitor: pictures drawn so far, and for each camera whether it sees ground
   * points behind and right of the machine (m from the slew centre, along the upper's heading) and how
   * busy its picture is (the spread of its pixels' brightness: 0 for a blank screen).
   */
  digCams(points: Array<{ name: string; back: number; right: number }> = []): { drawn: number; sees: Record<string, string[]>; spread: number[] } {
    const e = this.ex30;
    e.upper.updateWorldMatrix(true, false);
    e.cams.place(e.upper.matrixWorld);
    const sees: Record<string, string[]> = {};
    const p = new Vector3();
    for (const pt of points) {
      p.set(pt.right, 0, pt.back).applyMatrix4(e.upper.matrixWorld);
      p.y = this.world.support(p.x, p.z);
      sees[pt.name] = e.cams.specs.filter((_, i) => e.cams.sees(i, p)).map((s) => s.name);
    }
    const rt = e.cams.rt;
    const n = e.cams.cams.length;
    const w = rt.width / n;
    const buf = new Uint16Array(w * rt.height * 4);
    const spread = e.cams.cams.map((_, i) => {
      this.renderer.readRenderTargetPixels(rt, i * w, 0, w, rt.height, buf);
      let sum = 0;
      let sq = 0;
      const k = w * rt.height;
      for (let j = 0; j < k; j++) {
        const v = DataUtils.fromHalfFloat(buf[j * 4]) + DataUtils.fromHalfFloat(buf[j * 4 + 1]) + DataUtils.fromHalfFloat(buf[j * 4 + 2]);
        sum += v;
        sq += v * v;
      }
      const mean = sum / k;
      return Math.round(Math.sqrt(Math.max(0, sq / k - mean * mean)) * 1000) / 1000;
    });
    return { drawn: e.cams.drawn, sees, spread };
  }

  /** Dev: the truck's mirrors: pictures drawn so far, and what each shows from the seat (shares of its glass). */
  mirrorView(): { drawn: number; glasses: Array<{ name: string; widen: number; seen: Record<string, number> }> } | null {
    const m = this.adt.mirrors;
    if (!m) return null;
    const kind = (o: Object3D): string => {
      for (let p: Object3D | null = o; p; p = p.parent) {
        if (p.name === 'adt-wheel-rear') return 'rear wheels';
        if (p.name === 'adt-wheel-front') return 'front wheels';
        if (p.name === 'adt-tipper') return 'body';
        if (p.name === 'adt-rear') return 'rear frame';
        if (p.name === 'adt-front') return 'own cab';
      }
      return 'other';
    };
    this.adt.group.updateMatrixWorld(true);
    return { drawn: m.drawn, glasses: m.probe(this.view.seatEye(new Vector3(), ADT_EYE), this.truck.front, [this.adt.group], kind) };
  }

  /** Dev: set the view (mode, seat, zoom, ...). */
  setView(p: Partial<ViewPrefs>): void {
    this.view.set(p);
  }

  /** Dev: drive with these commands instead of keys and pads (null = hand back). */
  drive(c: Partial<Controls> | null): void {
    this.input.override = c;
    if (c) (this.machine === 'truck' ? this.truck : this.machine === 'excavator' ? this.digger : this.vehicle).runEngine();
  }

  /** Dev: put the machine driven somewhere (mine frame), facing yaw (0 = -Z); the truck by its front axle. */
  teleport(x: number, z: number, yaw = 0): void {
    this.dozerMount.reset();
    this.truckMount.reset();
    if (this.machine === 'truck') {
      this.truck.place(x, z, yaw, this.world);
      return;
    }
    if (this.machine === 'excavator') {
      this.digger.place(x, z, yaw, this.world);
      this.digger.pose(this.ex30);
      return;
    }
    this.vehicle.place(x, z, yaw, this.world);
    this.marks.lift();
  }

  /** For the key guide beside the view. */
  guideState(): GuideState {
    const v = this.vehicle;
    const g = this.guide;
    g.driving = this.input.driving;
    g.source = this.input.source;
    g.view = this.view.mode;
    g.seeThrough = this.surround.seeThrough;
    g.drill = this.training.name;
    g.gear = ['1st', '2nd', '3rd'][v.gear - 1];
    g.push = Math.min(1, v.load / v.pushStall);
    g.slow = v.pushStart / v.pushStall;
    g.gearN = v.gear;
    g.ripper = v.ripperDown;
    g.lights = this.lights;
    g.belt = this.belt;
    g.guidance = this.guidance.enabled;
    if (this.machine === 'excavator') g.grade = this.grade.target ? `${GRADE_NAME[this.grade.target.kind]} ${this.grade.depth.toFixed(2)} m` : '';
    else g.grade = this.guidance.grade === null ? '' : `${this.guidance.grade.toFixed(2)} m`;
    g.assessing = this.assessment.active || (this.machine === 'excavator' && this.shift.active && this.shiftPlan === 'shift');
    g.replaying = !!this.replay;
    g.machine = this.machine;
    g.travel = this.digger.travel;
    g.walk = this.walk.active ? (this.walk.pending >= 0 ? 'Report' : 'On foot') : '';
    if (this.machine === 'excavator') {
      const h = this.digger.hyd;
      g.gear = this.digger.travel ? 'Travel' : 'Dig';
      g.lock = h.locked;
      g.mode = h.mode;
      g.autoIdle = h.autoIdle;
      g.range = h.range === 'hi' ? 'High' : 'Low';
      const sc = this.digger.scale;
      g.scale = `${sc.total.toFixed(1)} / ${sc.target} t`;
      g.monitor = PAGE_TITLE[this.ex30.monitor.page];
    }
    if (this.machine === 'truck') {
      const k = this.truck;
      g.gear = k.gearLabel;
      g.body = (k.tip * 180) / Math.PI;
      g.payload = k.payload;
      g.retarder = k.retarder;
      g.drill = this.haul.active ? this.haul.name : '';
    }
    return g;
  }

  private readonly guide: GuideState = {
    driving: false,
    source: null,
    view: 'cab',
    seeThrough: false,
    drill: '',
    gear: '',
    push: 0,
    slow: 0.7,
    gearN: 2,
    ripper: false,
    lights: false,
    belt: false,
    guidance: true,
    grade: '',
    assessing: false,
    replaying: false,
    machine: 'dozer',
    travel: false,
    lock: true,
    mode: 'P',
    autoIdle: true,
    range: 'Low',
    scale: '',
    monitor: '',
    body: 0,
    payload: 0,
    retarder: false,
    walk: '',
    rated: ADT.rated,
    band: BAND,
    held: (c) => this.input.held(c),
  };

  /** Dev: what the dozer is doing. */
  state(): Record<string, number | string | boolean> {
    if (this.machine === 'excavator') {
      const d = this.digger;
      const tip = this.ex30.toothTip(this.tmp);
      const r = (x: number, n = 1000) => Math.round(x * n) / n;
      return {
        machine: 'excavator',
        x: r(d.x),
        z: r(d.z),
        y: r(d.y),
        yaw: r(d.yaw, 1e4),
        pitch: r((d.pitch * 180) / Math.PI, 100),
        roll: r((d.roll * 180) / Math.PI, 100),
        speed: r(d.v),
        turn: r(d.w, 1e4),
        swing: r(d.swing, 1e4),
        boom: r(d.boom, 1e4),
        stick: r(d.stick, 1e4),
        bucket: r(d.bucket, 1e4),
        tipX: r(tip.x),
        tipY: r(tip.y),
        tipZ: r(tip.z),
        tipGround: r(this.world.support(tip.x, tip.z)),
        travel: d.travel,
        engine: d.engine,
        rpm: Math.round(d.rpm),
        blocked: d.blocked ?? 'none',
        grounded: d.grounded,
        fill: r(d.fill),
        fillMass: r(d.fillMass),
        fillSoil: SOILS[d.fillSoil].name,
        // What the bucket holds and keeps (block E5).
        bucketCap: r(d.capacity),
        spilled: r(d.spilled),
        spillRate: r(d.spillRate),
        spillOver: d.spillOver,
        stuck: r(d.stuck),
        loadTilt: r(d.tilt),
        swingAlpha: r(d.swingAlpha),
        wallFell: r(this.wallFell),
        compacted: r(this.digCompacted),
        settling: this.settling.length,
        // The 2D grade guidance (block E7): what it shows (gradeShown: lit, gradeErr m above the target), reads, and the truth.
        gradeSet: !!this.grade.target,
        gradeKind: this.grade.target?.kind ?? this.grade.kind,
        gradeDepth: this.grade.depth,
        gradeSlope: this.grade.slope,
        gradeShown: this.grade.err !== null,
        gradeErr: r(this.grade.err ?? 0),
        gradeRaw: r(this.grade.raw ?? 0),
        gradeTrue: r(this.gradeTrue()),
        gradeLamp: this.grade.lamp,
        gradeTone: this.grade.tone,
        gradeRate: r(this.grade.rate),
        gradeToneOn: this.grade.toneOn,
        gradeMoved: this.grade.moved,
        gradeMissed: r(this.grade.missed),
        gradeReach: r(this.grade.reach),
        gradeStakes: this.gradeMarks.stakes.length,
        faceOn: this.face.active,
        faceTrucks: this.face.summary(),
        faceCalls: this.face.calls,
        faceSent: this.face.sent,
        faceLastSent: r(this.face.lastSent),
        faceSaid: this.face.said,
        faceDesignShown: this.face.marks.group.visible,
        pourFleet: this.digPourFleet,
        shiftOn: this.shift.active,
        shiftStage: this.shift.stage?.id ?? '',
        shiftScore: this.shift.score ?? -1,
        shiftDone: this.shift.finished,
        shiftScores: this.shift.stages.map((x) => x.score).join(','),
        shiftMarkShown: this.shiftMark.visible,
        shiftPlan: this.shiftPlan,
        slopeDesignShown: this.face.slopeMarks.group.visible,
        pipeShown: this.trenchPipe.visible,
        loadFloor: r(this.shiftFr.load.floor),
        overCab: this.shiftFr.load.overCab,
        loadSpill: r(this.loadSpill),
        swingInertia: Math.round(d.statics.swingInertia),
        dug: r(d.dug),
        poured: r(d.poured),
        bumps: d.bumps,
        pouredTo: this.digPourTo,
        loadActive: this.digLoad.active,
        loadPasses: this.digLoad.passes.length,
        loadScore: this.digLoad.result?.score ?? -1,
        mouthUp: r(this.ex30.mouthUp()),
        cutting: d.cutRate > 0.05,
        hydMode: d.hyd.mode,
        hydLocked: d.hyd.locked,
        autoIdle: d.hyd.autoIdle,
        idling: d.hyd.idling,
        travelRange: d.hyd.range,
        travelHi: d.travelHi,
        oilT: r(d.hyd.oilT),
        flow: Math.round(d.hyd.pump.a + d.hyd.pump.b),
        pressure: Math.round(Math.max(d.hyd.pump.pa, d.hyd.pump.pb)),
        relief: [...d.hyd.relieving].join(' '),
        hydPower: r(d.hyd.power),
        // The arm's statics and the sensors (block E2): each cylinder's head and rod pressure (bar), the links'
        // inclinometers, the swing angle and the upper's pitch and roll (deg), the balance and the load chart.
        ...cylinders(d.statics.cyl),
        sensBoom: r(d.sensors.boom),
        sensStick: r(d.sensors.stick),
        sensBucket: r(d.sensors.bucket),
        sensSwing: r(d.sensors.swing),
        sensPitch: r(d.sensors.pitch),
        sensRoll: r(d.sensors.roll),
        toothHeight: r(d.sensors.toothHeight),
        toothForce: r(d.toothForce.length()),
        toothUp: r(d.toothForce.y),
        cgX: r(d.statics.stab.x),
        cgZ: r(d.statics.stab.z),
        stabMargin: r(d.statics.stab.margin),
        stabEdge: d.statics.stab.edge,
        loadRadius: r(d.statics.stab.radius),
        tippingLoad: fin(d.statics.stab.tipping),
        hydLoad: fin(d.statics.stab.hydraulic),
        ratedLoad: fin(d.statics.stab.rated),
        ratedBy: d.statics.stab.limit,
        // The cab monitor and the engine's gauges (block E4).
        monitorPage: this.ex30.monitor.page,
        monitorLamps: this.ex30.monitor.lamps.map((l) => l.id).join(','),
        fuel: r(d.fuel),
        fuelRate: r(d.fuelRate),
        coolant: r(d.coolant),
        hours: r(d.hours),
        outOfFuel: d.outOfFuel,
        scaleStatus: d.scale.status,
        scaleBucket: r(d.scale.bucket),
        scaleLive: r(d.scale.live),
        scalePending: d.scale.pending,
        scaleTotal: r(d.scale.total),
        scaleTarget: d.scale.target,
        scalePasses: d.scale.passes,
        scaleUnweighed: d.scale.unweighed,
        scaleVoids: d.scale.voids,
        scaleRemaining: r(d.scale.remaining),
        scaleLast: d.scale.lastPass === null ? -1 : r(d.scale.lastPass),
        scaleTare: r(d.scale.tare),
        overLoad: this.digOver,
        tipWarn: this.digTip,
        driving: this.input.driving,
      };
    }
    if (this.machine === 'truck') {
      const k = this.truck;
      return {
        machine: 'truck',
        x: +k.x.toFixed(3),
        z: +k.z.toFixed(3),
        y: +k.y.toFixed(3),
        yaw: +k.yawF.toFixed(4),
        yawR: +k.yawR.toFixed(4),
        phi: +((k.phi * 180) / Math.PI).toFixed(2),
        rx: +k.rx.toFixed(3),
        rz: +k.rz.toFixed(3),
        pitch: +((k.pitch * 180) / Math.PI).toFixed(2),
        roll: +((this.act.roll * 180) / Math.PI).toFixed(2),
        speed: +k.v.toFixed(3),
        gear: k.gearLabel,
        dir: k.dir,
        tip: +((k.tip * 180) / Math.PI).toFixed(2),
        payload: +k.payload.toFixed(2),
        rpm: Math.round(k.rpm),
        engine: k.engine,
        blocked: k.blocked,
        haul: this.haul.active ? this.haul.phase : '',
        haulCycle: this.haul.cycle,
        loader: this.haul.loader.state,
        limit: this.obs.limit,
        zone: this.obs.zone,
        retarder: k.retarder,
        view: this.view.mode,
        driving: this.input.driving,
        source: this.input.source ?? '',
      };
    }
    const v = this.vehicle;
    return {
      machine: 'dozer',
      x: +v.x.toFixed(3),
      z: +v.z.toFixed(3),
      y: +v.y.toFixed(3),
      yaw: +v.yaw.toFixed(4),
      pitch: +((v.pitch * 180) / Math.PI).toFixed(2),
      roll: +((v.roll * 180) / Math.PI).toFixed(2),
      speed: +v.speed.toFixed(3),
      gear: v.gearLabel,
      lift: +v.lift.toFixed(3),
      tilt: +v.tilt.toFixed(3),
      load: +v.load.toFixed(2),
      slip: +v.slip.toFixed(2),
      rpm: Math.round(v.rpm),
      blocked: v.blocked,
      ground: v.under.name,
      cutting: v.cutting.name,
      ripper: +v.ripper.toFixed(2),
      pushStall: +v.pushStall.toFixed(2),
      view: this.view.mode,
      driving: this.input.driving,
      source: this.input.source ?? '',
    };
  }

  /** Dev: start a drill (0..), or stop the training (-1). */
  drill(i: number): void {
    if (i < 0) this.training.stop();
    else this.startDrill(i);
  }

  /** Dev: see through the machine (the 360 view's memory of the ground under it). */
  seeThrough(on: boolean): void {
    this.surround.seeThrough = on;
  }

  /** Dev: soil moved over a box (m^3, + heaped, - dug) and the ground height at a point. */
  soil(x0: number, z0: number, x1: number, z1: number): number {
    return this.ground.volume(x0, z0, x1, z1);
  }

  /** The soil over a box in its three states, in place, loose and compacted, and all of it as in place (m^3; block E6). */
  soilAccount(x0: number, z0: number, x1: number, z1: number): { firm: number; loose: number; compacted: number; bank: number } {
    return this.ground.account(x0, z0, x1, z1);
  }

  /**
   * Dev: the grade guidance (block E7): the target, its stakes as marked, the painted lines (and how far off
   * the ground they lie at most), the light bar's lamps as lit, the design's height and the target's bottom
   * under a point (the teeth by default), the teeth, the way the upper faces.
   */
  gradeInfo(x?: number, z?: number): {
    target: GradeTarget | null;
    stakes: GradeStake[];
    lines: Array<Array<[number, number]>>;
    paintOff: number;
    bar: string[];
    lit: number;
    design: number | null;
    bottom: number | null;
    teeth: [number, number, number];
    heading: [number, number];
  } {
    const t = this.grade.target;
    const paint = this.gradeMarks.group.getObjectByName('grade-paint') as Mesh | undefined;
    let off = 0;
    if (paint) {
      const a = paint.geometry.getAttribute('position').array as Float32Array;
      for (let i = 0; i < a.length; i += 3) off = Math.max(off, Math.abs(a[i + 1] - 0.015 - this.ground.height(a[i], a[i + 2])));
    }
    const T = this.ex30.toothTip(new Vector3());
    const px = x ?? T.x;
    const pz = z ?? T.z;
    return {
      target: t ? { ...t, bm: [...t.bm], dir: [...t.dir] } : null,
      stakes: this.gradeMarks.stakes.map((s) => ({ ...s, label: [...s.label] as [string, string] })),
      lines: this.gradeMarks.lines.map((l) => l.map((p) => [...p] as [number, number])),
      paintOff: off,
      bar: this.ex30.gradeBar.map((m) => `#${m.color.getHexString()}`),
      lit: this.grade.lamp,
      design: t ? gradeDesign(t, px, pz) : null,
      bottom: t ? gradeBottom(t, px, pz) : null,
      teeth: [T.x, T.y, T.z],
      heading: this.gradeHeading(),
    };
  }

  /** The way the upper faces, out over the bucket (world x, z; unit). */
  private gradeHeading(): [number, number] {
    const e = this.ex30.upper.matrixWorld.elements;
    // (Its forward is -Z.)
    const x = -e[8];
    const z = -e[10];
    const n = Math.hypot(x, z) || 1;
    return [x / n, z / n];
  }

  /**
   * What the 2D guidance reads (block E7): the teeth's height over the machine's own reference (the swing
   * centre) from the boom's, the stick's and the bucket's angle sensors (noise and all) and the boom's foot as
   * the upper's pitch and roll put it; how far out the teeth reach. It knows nothing of the world.
   */
  private gradeRead(): GradeReading {
    const m = this.ex30;
    const s = this.digger.sensors;
    const A = this.gv1.setFromMatrixPosition(m.boom.matrixWorld);
    const O = this.gv2.setFromMatrixPosition(m.upper.matrixWorld);
    if (!this.gradeLinks) {
      const B = new Vector3().setFromMatrixPosition(m.stick.matrixWorld);
      const C = new Vector3().setFromMatrixPosition(m.bucket.matrixWorld);
      this.gradeLinks = [A.distanceTo(B), B.distanceTo(C), C.distanceTo(m.toothTip(new Vector3()))];
    }
    const [l1, l2, l3] = this.gradeLinks;
    const r = Math.PI / 180;
    const y = A.y - O.y + l1 * Math.sin(s.boom * r) + l2 * Math.sin(s.stick * r) + l3 * Math.sin(s.bucket * r);
    const T = m.toothTip(this.gv3);
    const [hx, hz] = this.gradeHeading();
    return { y, reach: (T.x - O.x) * hx + (T.z - O.z) * hz };
  }

  /** The teeth over the target's bottom, as they truly are (m; 0 with none). */
  private gradeTrue(): number {
    const t = this.grade.target;
    if (!t) return 0;
    const T = this.ex30.toothTip(this.gv3);
    return T.y - gradeBottom(t, T.x, T.z);
  }

  /** The target in words. */
  private gradeSays(): string {
    const G = this.grade;
    const sl = `${G.slope >= 0 ? '+' : ''}${G.slope.toFixed(1)} %`;
    if (G.kind === 'flat') return `flat, ${G.depth.toFixed(2)} m below the benchmark`;
    if (G.kind === 'slope') return `a slope ${sl} away from the machine, ${G.depth.toFixed(2)} m below the benchmark at it`;
    return `a trench ${GRADE.trenchWidth.toFixed(1)} m wide, ${G.depth.toFixed(2)} m below the benchmark at it, its bottom ${sl} away from the machine`;
  }

  /** X in the excavator: the teeth on a benchmark: a new one set there, or the one set touched again (carried over). */
  private gradeBench(): void {
    const G = this.grade;
    const d = this.digger;
    const T = this.ex30.toothTip(new Vector3());
    const read = this.gradeRead();
    const pose = { x: d.x, z: d.z, yaw: d.yaw };
    const t = G.target;
    if (t) {
      const off = Math.hypot(T.x - t.bm[0], T.z - t.bm[2]);
      if (off > GRADE.benchReach) {
        this.onToast(`Rest the teeth on the benchmark hub (the blue top, ${off.toFixed(1)} m from them), then X · ⇧X clears the target`);
        return;
      }
      G.rebench(read, T.y - t.bm[1], pose);
      this.onToast(
        Math.abs(G.missed) > 0.02
          ? `Benchmark touched again, but the teeth were ${Math.abs(G.missed).toFixed(2)} m ${G.missed > 0 ? 'over' : 'under'} its top: every reading is out by that · touch it squarely, X again`
          : 'Benchmark touched again: the readings carried over to where the machine stands now',
      );
      return;
    }
    // The work face's trench (block E8) and the bank's batter (E12): the teeth by its hub take its design (kind, depth, slope, the way it runs).
    const F = this.face;
    for (const [D, what, marks] of F.active ? ([[F.design, 'trench', F.marks], [F.slope, 'batter', F.slopeMarks]] as const) : []) {
      if (!D || Math.hypot(T.x - D.bm[0], T.z - D.bm[2]) > GRADE.benchReach) continue;
      G.kind = D.kind;
      G.depth = D.depth;
      G.slope = D.slope;
      G.bench(read, [D.bm[0], D.bm[1], D.bm[2]], [D.dir[0], D.dir[1]], pose);
      G.missed = T.y - D.bm[1];
      marks.group.visible = false;
      this.gradeStake();
      this.ex30.showPage('grade');
      this.digMonitor(this.t, true);
      this.onToast(
        `The ${what}'s design taken from its hub: ${this.gradeSays()}` +
          (Math.abs(G.missed) > 0.02 ? ` · the teeth were ${Math.abs(G.missed).toFixed(2)} m ${G.missed > 0 ? 'over' : 'under'} the hub's top: every reading is out by that · touch it squarely, X again` : ''),
      );
      return;
    }
    const over = T.y - this.ground.height(T.x, T.z);
    if (over > GRADE.benchOver || over < -GRADE.benchIn) {
      this.onToast(`To set a benchmark, rest the teeth on the ground (they are ${Math.abs(over).toFixed(2)} m ${over > 0 ? 'above' : 'into'} it), then X`);
      return;
    }
    G.bench(read, [T.x, T.y, T.z], this.gradeHeading(), pose);
    this.gradeStake();
    this.ex30.showPage('grade');
    this.digMonitor(this.t, true);
    this.onToast(`Benchmark set at the teeth, its hub and the stakes out · target ${this.gradeSays()} · [ ] depth · ⇧[ ⇧] slope · ' flat / slope / trench · ⇧X clear`);
  }

  /** Stake the target out (again: it changed). */
  private gradeStake(): void {
    const t = this.grade.target;
    if (!t) return;
    this.gradeMarks.build(t, (x, z) => this.ground.height(x, z), [this.digger.x, this.digger.z]);
    this.gradeDrapedAt = this.t;
  }

  /** Each frame: the guidance reads the teeth (lit in the excavator with its engine running); the painted lines laid on the ground as it changes. */
  private gradeStep(dt: number, t: number): void {
    const d = this.digger;
    const G = this.grade;
    if (G.target || this.machine === 'excavator') G.step(this.gradeRead(), { x: d.x, z: d.z, yaw: d.yaw }, dt, this.machine === 'excavator' && d.engine === 'running');
    this.ex30.showGradeLamp(G.lamp);
    if (G.target && t - this.gradeDrapedAt > 1) {
      this.gradeDrapedAt = t;
      this.gradeMarks.drape((x, z) => this.ground.height(x, z));
    }
  }

  /** The GRADE page's picture: the bucket's side and the stick about the teeth, in the boom's plane. */
  private gradeView(): MonitorData['grade'] {
    const G = this.grade;
    const m = this.ex30;
    const O = this.gv2.setFromMatrixPosition(m.upper.matrixWorld);
    const [hx, hz] = this.gradeHeading();
    const T = m.toothTip(this.gv3);
    const rT = (T.x - O.x) * hx + (T.z - O.z) * hz;
    const yT = T.y;
    const rel = (p: Vector3): [number, number] => [(p.x - O.x) * hx + (p.z - O.z) * hz - rT, p.y - yT];
    const outline = m.outline(this.gradeOutline).map(rel);
    const pin = rel(this.gv1.setFromMatrixPosition(m.bucket.matrixWorld));
    const pivot = rel(this.gv1.setFromMatrixPosition(m.stick.matrixWorld));
    return {
      set: !!G.target,
      kind: GRADE_NAME[G.target?.kind ?? G.kind],
      depth: G.depth,
      slope: G.slope,
      moved: G.moved,
      err: G.err,
      raw: G.raw,
      lamp: G.lamp,
      tone: G.toneOn,
      reach: G.reach,
      outline,
      stick: [pivot, pin],
    };
  }

  /** The ground round a dig at (x, z) settles for the next while (merged with one nearby). */
  private settleAt(x: number, z: number): void {
    const until = this.t + SETTLE_FOR;
    for (const s of this.settling) {
      if (Math.hypot(s.x - x, s.z - z) < 3) {
        s.x += (x - s.x) * 0.2;
        s.z += (z - s.z) * 0.2;
        s.until = until;
        return;
      }
    }
    if (this.settling.length >= 4) this.settling.shift();
    this.settling.push({ x, z, until });
  }

  /** Each dug place's faces give way as they would, a few times a second (block E6). */
  private settleGround(dt: number): void {
    if (!this.settling.length) return;
    this.settleAcc += dt;
    if (this.settleAcc < SETTLE_STEP) return;
    const step = Math.min(1, this.settleAcc);
    this.settleAcc = 0;
    for (let i = this.settling.length - 1; i >= 0; i--) {
      const s = this.settling[i];
      if (this.t > s.until) {
        this.settling.splice(i, 1);
        continue;
      }
      const res = this.ground.settle(s.x, s.z, SETTLE_R, step);
      this.wallFell += res.fell;
      this.wallFellNow += res.fell;
    }
    // A face falling in, said (once in a while): it is a hazard to the machine on the edge and to anyone below.
    this.wallFellNow *= Math.exp(-step / 3);
    if (this.wallFellNow > 0.4 && this.t - this.wallSaidAt > 20 && this.machine === 'excavator') {
      this.wallSaidAt = this.t;
      this.onToast(`The cut face is falling in: ${this.wallFellNow.toFixed(1)} m³ so far · cut the sides back towards their angle of repose (about 1:1.5), or bench them; don't undercut`);
    }
  }

  heightAt(x: number, z: number): number {
    return this.ground.height(x, z);
  }

  /** Dev: run the mine for `seconds` without drawing (tests: the browser is slow to draw it headless). */
  simulate(head: Camera, seconds: number, step = 1 / 30): void {
    for (let s = 0; s < seconds - 1e-9; s += step) this.update(head, step);
  }

  // ---- frame -------------------------------------------------------------------

  /** Cinema dims the scenery: 1 = normal. */
  setBrightness(k: number): void {
    this.brightness = k;
  }

  /** Whether the mine is on screen (main calls this every frame): keys and sound only then. */
  setShown(on: boolean, keys = on): void {
    this.input.enabled = keys;
    if (!keys && this.input.driving) this.input.stop();
    if (!on) {
      this.menu.close();
      if (this.input.driving) this.input.stop();
      this.sound.update(this.sp, false, this.t);
    }
  }

  private onEvent(e: DriveEvent): void {
    const v = this.vehicle;
    if (e === 'menuUp' || e === 'menuDown' || e === 'menuPick' || e === 'menuClose') {
      this.menuEvent(e);
      return;
    }
    if (this.quiz && !QUIZ_KEYS.has(e)) {
      // The quiz holds the machine: the views and the sound still answer.
      if (this.t - this.replayHintAt > 3) {
        this.replayHintAt = this.t;
        this.onToast('The theory quiz is on the card · Esc leaves it');
      }
      return;
    }
    if (this.replay && !REPLAY_KEYS.has(e) && !(e === 'neutral' && this.machine === 'dozer')) {
      // The recording drives the machines: a key that would move them waits until ⇧G stops it.
      if (e === 'stop') return;
      if (e === 'start') this.input.stop();
      if (this.t - this.replayHintAt > 3) {
        this.replayHintAt = this.t;
        this.onToast('A replay is playing · ⇧G stops it and gives you the machine back');
      }
      return;
    }
    if (e.startsWith('replay') && e !== 'replay') {
      this.replayKey(e);
      return;
    }
    if (e === 'engineOff') {
      this.engineOff();
      return;
    }
    if (e === 'machine') {
      this.menu.close();
      this.switchMachine();
      return;
    }
    if (e === 'digger') {
      // ⇧M: into the excavator (in it, back to the dozer).
      this.menu.close();
      this.switchMachine(this.machine === 'excavator' ? 'dozer' : 'excavator');
      return;
    }
    if (this.machine === 'excavator' && this.digEvent(e)) return;
    if (e === 'scaleZero' || e === 'scaleNext') {
      this.onToast("The payload scale's keys (, and .) are the excavator's · ⇧M: the excavator");
      return;
    }
    if (e.startsWith('grade') && e !== 'grade') {
      this.onToast("The grade guidance's keys ([ ] and ') are the excavator's · ⇧M: the excavator");
      return;
    }
    // ⇧E / ⇧Q are the excavator's (its work mode, its auto-idle): the others take them as E / Q.
    if (e === 'workMode') e = 'gearUp';
    else if (e === 'autoIdle') e = 'gearDown';
    if (this.machine === 'truck' && this.truckEvent(e)) return;
    switch (e) {
      case 'start': {
        const starting = v.startEngine();
        if (starting) this.assessment.engineStart(this.obs);
        // Like an operator moving off: the blade up to carry height first.
        if (v.lift < CARRY_LIFT) v.carryTo = CARRY_LIFT;
        const how =
          this.input.source === 'pad'
            ? 'Driving (gamepad): left stick drive · right stick blade · LB/RB gear · Start: park'
            : 'Driving: W/S go · A/D steer · ↑↓ blade · ←→ tilt · Q/E gear · Esc: park';
        this.onToast(starting ? `Starting the engine… · ${how}` : how);
        break;
      }
      case 'stop':
        this.onToast('Dozer parked · Enter to drive');
        break;
      case 'gearUp':
      case 'gearDown':
        v.shiftGear(e === 'gearUp' ? 1 : -1);
        this.onToast(`Gear ${v.gear}`);
        break;
      case 'reset': {
        this.tipped = false;
        this.tipT = 0;
        // During a drill: back to the drill's start (the soil stays as you left it; ⇧T lays it out again).
        const drill = this.training.current >= 0 && !this.terrain.site;
        const p = drill ? this.training.startPose() : { x: 0, z: 0, yaw: this.terrain.site?.startYaw ?? 0 };
        this.teleport(p.x, p.z, p.yaw);
        v.lift = drill ? CARRY_LIFT : 0;
        v.tilt = 0;
        this.onToast(drill ? "Dozer back at the drill's start · ⇧T: lay the drill out again" : 'Dozer back at the start');
        break;
      }
      case 'view':
        this.view.next();
        break;
      case 'neutral': // (the dozer has no selector: N is its sound, as ⇧N)
      case 'sound':
        this.sound.muted = !this.sound.muted;
        this.onToast(this.sound.muted ? 'Engine sound off · N: on' : 'Engine sound on · N: off');
        break;
      case 'walkOk':
      case 'walkFault':
        this.walkReport(e === 'walkOk' ? 'ok' : 'fault');
        break;
      case 'parked':
        // A drive or blade key while parked: say how to drive (not every press).
        if (this.t - this.parkedHintAt > 4) {
          this.parkedHintAt = this.t;
          this.onToast(`${this.machine === 'truck' ? 'Truck' : this.machine === 'excavator' ? 'Excavator' : 'Dozer'} parked · Enter to drive (or a gamepad) · Tab: control center`);
        }
        break;
      case 'seeThrough': {
        const sv = this.surround;
        sv.seeThrough = !sv.seeThrough;
        this.onToast(
          sv.seeThrough
            ? 'See-through on: the machine turns to glass; the ground under it is what the 4 cameras saw before you drove over it · Y: off'
            : 'See-through off · Y: on · ⇧Y: camera on the 360 display',
        );
        break;
      }
      case 'camera': {
        const f = this.surround.nextFeed();
        this.onToast(f === 'auto' ? '360 display camera: auto (front, rear when reversing)' : `360 display camera: ${f}`);
        break;
      }
      case 'drill':
        this.openMenu();
        break;
      case 'redrill':
        if (this.terrain.site) break;
        this.startDrill(Math.max(0, this.training.current));
        break;
      case 'horn':
        this.workers.horn(this.t, this.pose());
        this.assessment.horn();
        if (this.machine === 'truck') this.haul.horn(this.truck);
        // In the shift's first stages the horn is the warning before moving (the trucks come with the loading).
        if (this.machine === 'excavator' && this.shift.trucks) this.face.horn(this.t);
        this.shiftHorn = true;
        break;
      case 'lights':
        this.lights = !this.lights;
        this.onToast(this.lights ? 'Work lights on · F: off' : 'Work lights off · F: on');
        break;
      case 'belt':
        this.belt = !this.belt;
        this.onToast(this.belt ? 'Seat belt fastened' : 'Seat belt off: fasten it before moving (C)');
        break;
      case 'assess':
        this.toggleAssessment();
        break;
      case 'replay':
        this.toggleReplay();
        break;
      case 'guidance':
        this.guidance.enabled = !this.guidance.enabled;
        this.onToast(this.guidance.enabled ? 'AR guidance on: lightbars, path, crest markers, people · O: off' : 'AR guidance off · O: on');
        break;
      case 'grade':
        if (this.input.shiftHeld) {
          this.guidance.grade = null;
          this.onToast('Reference grade cleared · X: set it at the blade');
        } else {
          const b = v.blade;
          this.guidance.grade = Math.round(((b.yL + b.yR) / 2) * 100) / 100;
          this.onToast(`Reference grade set at the blade's edge (${this.guidance.grade.toFixed(2)} m): the halo shows cut (red) and fill (blue) ahead · ⇧X: clear`);
        }
        break;
      case 'instructor':
        this.onInstructor();
        break;
      case 'site':
        // On an imported site ⇧P goes back to the built-in pit (no dead end without the console).
        if (this.terrain.site) this.usePit();
        else this.onSiteRequest();
        break;
      case 'ripper':
        v.ripperDown = !v.ripperDown;
        this.onToast(v.ripperDown ? 'Ripper down: drive forward slowly in 1st to break up rock · never reverse with it in the ground · R: raise' : 'Ripper up · R: lower it');
        break;
    }
  }

  /** The excavator's own keys (the rest are shared with the dozer); true if handled. */
  /** What the excavator's cab monitor shows (exmonitor.ts). */
  private monitorData(): MonitorData {
    const d = this.digger;
    const H = d.hyd;
    const S = d.statics;
    const sc = d.scale;
    const cyl = (j: 'boom' | 'stick' | 'bucket') => ({ head: S.cyl[j].head, rod: S.cyl[j].rod });
    return {
      engine: d.engine,
      rpm: d.rpm,
      mode: H.mode,
      range: H.range,
      autoIdle: H.autoIdle,
      idling: H.idling,
      locked: H.locked,
      travel: d.travel,
      fuel: d.fuel,
      fuelRate: d.fuelRate,
      coolant: d.coolant,
      oilT: H.oilT,
      hours: d.hours,
      scale: { status: sc.status, bucket: sc.bucket, live: sc.live, pending: sc.pending, total: sc.total, target: sc.target, passes: sc.passes, unweighed: sc.unweighed, remaining: sc.remaining, lastPass: sc.lastPass, mean: sc.mean, zeroed: sc.tare !== 0 },
      cyl: { boom: cyl('boom'), stick: cyl('stick'), bucket: cyl('bucket') },
      pump: { a: H.pump.pa, b: H.pump.pb },
      relief: HYD.relief,
      sens: { boom: d.sensors.boom, stick: d.sensors.stick, bucket: d.sensors.bucket, swing: d.sensors.swing, pitch: d.sensors.pitch, roll: d.sensors.roll, tooth: d.sensors.toothHeight },
      chart: { load: S.stab.load, rated: S.stab.rated, radius: S.stab.radius, margin: S.stab.margin, by: S.stab.limit },
      over: this.digOver,
      tip: this.digTip,
      hydFault: d.hydraulicFault,
      outOfFuel: d.outOfFuel,
      grade: this.gradeView(),
    };
  }

  /**
   * The cab monitor, each frame in the excavator: drawn five times a second while seen from the cab (or when
   * `force`d); the engine's lamps said once as they light (the chart's, the scale's and the lock's have their
   * own words already).
   */
  private digMonitor(t: number, force = false): void {
    const mon = this.ex30.monitor;
    const d = this.digger;
    const data = this.monitorData();
    const lamps = monitorLamps(data, d.hyd.overheated);
    for (const l of lamps) {
      if (this.monLit.has(l.id)) continue;
      if (l.id === 'coolant') this.onToast(`Engine coolant hot: ${Math.round(d.coolant)} °C · idle it, then stop and find the fault (the engine holds itself to 1300 rpm)`);
      else if (l.id === 'fuel') this.onToast(`Fuel low: ${Math.round(d.fuel * 100)} % in the tank, about ${Math.max(1, Math.round((d.fuel * EX30_ENGINE.tank) / Math.max(5, d.fuelRate)))} h at this rate · ⌫ at its stand refuels it`);
      else if (l.id === 'nofuel') this.onToast('Out of fuel: the engine stopped · ⌫ takes it back to its stand to refuel');
      else if (l.id === 'hydoil') this.onToast(`Hydraulic oil hot: ${Math.round(d.hyd.oilT)} °C · ease off and let it cool`);
    }
    this.monLit = new Set(lamps.map((l) => l.id));
    if (force || (this.view.mode === 'cab' && t - this.monDrawnAt > 0.2)) {
      this.monDrawnAt = t;
      mon.draw(data, d.hyd.overheated);
    }
  }

  /** Dev: the excavator's cab monitor drawn now: its page, every text on it, its lamps, the cameras' pictures on it or not. */
  monitorScreen(): { page: string; texts: string[]; lamps: string[]; cams: boolean; fitted: { scale: number; right: number; up: number }; draws: number } {
    this.digMonitor(this.t, true);
    const mon = this.ex30.monitor;
    return { page: mon.page, texts: [...mon.texts], lamps: mon.lamps.map((l) => l.label), cams: this.ex30.cams.group.visible, fitted: { ...this.ex30.cams.fitted }, draws: mon.draws };
  }

  /** ⇧Enter (a pad: Start held): the key turned off (the input parked the machine first). */
  private engineOff(): void {
    const pad = this.input.source === 'pad' || this.input.lastSource === 'pad';
    const again = `${pad ? 'Start' : 'Enter'} starts it again`;
    if (this.machine === 'excavator') {
      const d = this.digger;
      if (d.engine === 'off') {
        this.onToast(`The engine is off · ${pad ? 'Start' : 'Enter'} starts it (the safety lock lever up)`);
        return;
      }
      d.stopEngine();
      const T = this.ex30.toothTip(this.gv3);
      const up = T.y - this.ground.height(T.x, T.z);
      const warn = [
        d.hyd.locked ? '' : `the safety lock lever is still down: raise it (${pad ? 'LB' : 'Q'}) before you leave the seat`,
        up > 0.5 ? `the bucket is ${up.toFixed(1)} m up: it should rest on the ground` : '',
      ].filter(Boolean);
      this.onToast(`Engine off${warn.length ? ` · ⚠ ${warn.join(' · ')}` : ''} · ${again}`);
    } else if (this.machine === 'truck') {
      if (this.truck.engine === 'off') return this.onToast(`The engine is off · ${again.replace(' again', '')}`);
      this.truck.stopEngine();
      this.onToast(`Engine off · ${again}`);
    } else {
      const v = this.vehicle;
      if (v.engine === 'off') return this.onToast(`The engine is off · ${again.replace(' again', '')}`);
      v.engine = 'off';
      v.v = v.w = 0;
      this.onToast(`Engine off · ${again}`);
    }
  }

  private digEvent(e: DriveEvent): boolean {
    const d = this.digger;
    switch (e) {
      case 'start': {
        const starting = d.startEngine();
        const pad = this.input.source === 'pad';
        if (d.startRefused && d.fuel <= 0) {
          this.digQuietStop = true;
          this.input.stop();
          this.onToast('The tank is empty: the engine won\'t start · ⌫ takes it back to its stand to refuel');
          return true;
        }
        if (d.startRefused) {
          // Back to parked (quietly), so raising the lever and Enter again starts it.
          this.digQuietStop = true;
          this.input.stop();
          this.onToast(`The starter won't turn with the safety lock lever down: ${pad ? 'LB' : 'Q'} raises it, then ${pad ? 'Start' : 'Enter'}`);
          return true;
        }
        const how = pad
          ? 'Excavator (gamepad, ISO): left stick swing ↔ and stick ↕ · right stick boom ↕ and bucket ↔ · R3: travel · Start: park'
          : 'Excavator (ISO): A/D swing · W/S stick out/in · ↑↓ boom · ←→ bucket curl/dump · R: travel (W/S, A/D drive the tracks) · Esc: park';
        const lock = d.hyd.locked ? ` · ${pad ? 'LB' : 'Q'}: lower the safety lock lever to work` : '';
        this.onToast(starting ? `Starting the engine… · ${how}${lock}` : `${how}${lock}`);
        return true;
      }
      case 'stop':
        if (this.digQuietStop) {
          this.digQuietStop = false;
          return true;
        }
        // Letting go of the levers: the lock lever is the operator's to raise (nothing moves if a sleeve catches a lever).
        this.onToast(
          d.hyd.locked
            ? 'Excavator parked: safety lock lever up · Enter to drive'
            : `Excavator parked · the safety lock lever is still down: ${this.input.source === 'pad' ? 'LB' : 'Q'} raises it before you leave the seat · Enter to drive`,
        );
        return true;
      case 'ripper':
        // R: the travel pedals (the left stick and W / S / A / D drive the tracks) or back to digging.
        d.travel = !d.travel;
        this.onToast(
          d.travel
            ? `Travel: W/S both tracks, A/D turn (left stick on a pad) · the right stick still works the boom and bucket${d.reversedTravel ? ' · ⚠ the tracks\' drive end is in front of you: the levers work backwards' : ''} · R: dig`
            : 'Dig: the left stick swings and works the stick again · R: travel',
        );
        return true;
      case 'gearDown': {
        // Q / LB: the safety lock lever (the pilot oil cut-off) beside the seat.
        const h = d.hyd;
        h.locked = !h.locked;
        const pad = this.input.source === 'pad';
        this.onToast(
          h.locked
            ? `Safety lock lever up: the hydraulics are locked, no lever moves anything · ${pad ? 'LB' : 'Q'}: lower it to work`
            : `Safety lock lever down: the levers work · raise it (${pad ? 'LB' : 'Q'}) before you leave the seat`,
        );
        return true;
      }
      case 'gearUp': {
        // E / RB: the travel speed switch (the two-speed track motors).
        const h = d.hyd;
        h.range = h.range === 'hi' ? 'lo' : 'hi';
        this.onToast(
          h.range === 'hi'
            ? `Travel speed high: up to ${HYD.travel.hi} km/h, it shifts itself to low on a climb or a turn · ${this.input.source === 'pad' ? 'RB' : 'E'}: low`
            : `Travel speed low: up to ${HYD.travel.lo} km/h, the most pull · ${this.input.source === 'pad' ? 'RB' : 'E'}: high`,
        );
        return true;
      }
      case 'workMode': {
        // ⇧E: the work mode, P → S → E.
        const h = d.hyd;
        h.mode = h.mode === 'P' ? 'S' : h.mode === 'S' ? 'E' : 'P';
        const m = MODES[h.mode];
        this.onToast(`Work mode ${m.label}: ${m.rpm} rpm, ${Math.round(m.power * 100)}% of the engine's power to the pumps · ⇧E: next`);
        return true;
      }
      case 'scaleZero': {
        // , : zero (tare) the payload scale on the empty bucket's last weighing.
        const sc = d.scale;
        if (d.fill > 0.05) this.onToast('Scale: empty the bucket first, lift it steadily (it weighs it on the lift), then , to zero');
        else if (sc.zero()) this.onToast(`Scale zeroed: the empty bucket read ${sc.tare.toFixed(2)} t, now 0.00 t`);
        else this.onToast('Scale: lift the empty bucket steadily first (it weighs it on the lift), then , to zero');
        return true;
      }
      case 'scaleNext': {
        // . : the next truck: the total cleared.
        const was = d.scale.total;
        d.scale.clear(this.digLoad.active ? LOAD_TARGET : this.face.active ? FACE.target : ADT.rated);
        this.onToast(`Scale: next truck · the last one had ${was.toFixed(1)} t · target ${d.scale.target} t`);
        return true;
      }
      case 'autoIdle': {
        const h = d.hyd;
        h.autoIdle = !h.autoIdle;
        this.onToast(
          h.autoIdle
            ? `Auto-idle on: ${HYD.autoIdleAfter} s with every lever in neutral and the engine drops to ${HYD.autoIdleRpm} rpm; a lever brings it back · ⇧Q: off`
            : 'Auto-idle off: the engine holds the work mode\'s speed · ⇧Q: on',
        );
        return true;
      }
      case 'neutral':
      case 'sound':
        this.sound.muted = !this.sound.muted;
        this.onToast(this.sound.muted ? 'Sound off · N: on' : 'Sound on · N: off');
        return true;
      case 'reset':
        this.tipped = false;
        this.tipT = 0;
        d.place(DIG_PARK.x, DIG_PARK.z, DIG_PARK.yaw, this.world);
        // At its stand the fuel truck tops it up.
        if (d.fuel < 0.9) d.fuel = 0.9;
        d.outOfFuel = false;
        d.swing = 0;
        d.boom = 0.1;
        d.stick = 0.1;
        d.bucket = 0.6;
        d.pose(this.ex30);
        this.onToast('Excavator back at its stand');
        return true;
      case 'grade':
        // X: the teeth on a benchmark (a new one, or the one set: carried over); ⇧X: the target cleared.
        if (!this.input.shiftHeld) this.gradeBench();
        else if (this.grade.target) {
          this.grade.clear();
          this.gradeMarks.clear();
          if (this.face.active) {
            this.face.marks.group.visible = true;
            this.face.slopeMarks.group.visible = true;
          }
          this.onToast(`Grade target cleared, its stakes pulled · X: rest the teeth on a benchmark to set one${this.face.active ? " (the trench's or the batter's hub: its design)" : ''}`);
        } else this.onToast('No grade target · X: rest the teeth on a benchmark to set one');
        return true;
      case 'gradeDeeper':
      case 'gradeShallower':
      case 'gradeSlopeUp':
      case 'gradeSlopeDown':
      case 'gradeKind': {
        // [ ] the target's depth, ⇧[ ⇧] its slope, ' its kind: the stakes marked again.
        const G = this.grade;
        const c = (v: number, r: readonly [number, number]) => Math.min(r[1], Math.max(r[0], v));
        const slope = e === 'gradeSlopeUp' || e === 'gradeSlopeDown';
        if (e === 'gradeDeeper' || e === 'gradeShallower') G.depth = c(Math.round((G.depth + (e === 'gradeDeeper' ? 1 : -1) * GRADE.depthStep) * 100) / 100, GRADE.depth);
        else if (e === 'gradeKind') G.kind = GRADE_KINDS[(GRADE_KINDS.indexOf(G.kind) + 1) % GRADE_KINDS.length];
        else G.slope = c(Math.round((G.slope + (e === 'gradeSlopeUp' ? 1 : -1) * GRADE.slopeStep) * 10) / 10, GRADE.slope);
        G.apply();
        if (G.target) this.gradeStake();
        const note = slope && G.kind === 'flat' ? ` · slope ${G.slope >= 0 ? '+' : ''}${G.slope.toFixed(1)} % kept for SLOPE and TRENCH (')` : '';
        this.onToast(`Grade target: ${this.gradeSays()}${note}${G.target ? '' : ' · X: rest the teeth on a benchmark to set it'}`);
        this.digMonitor(this.t, true);
        return true;
      }
      case 'gradeTone':
        this.grade.toneOn = !this.grade.toneOn;
        this.onToast(this.grade.toneOn ? "Grade tone on: slow beeps above the target, faster as the teeth near it, steady on grade, fast below · ⇧': off" : "Grade tone off: the light bar and the monitor still show it · ⇧': on");
        return true;
      case 'seeThrough':
      case 'camera': {
        // Y / A: the cab monitor's next page; ⇧Y the one before (the 360° view is the dozer's).
        const page = this.ex30.monitor.turn(e === 'seeThrough' ? 1 : -1);
        this.ex30.showPage(page);
        this.digMonitor(this.t, true);
        this.onToast(`Monitor: ${PAGE_TITLE[page]} · ${this.input.source === 'pad' ? 'A' : 'Y'}: next page${this.input.source === 'pad' ? '' : ', ⇧Y: back'}`);
        return true;
      }
      case 'assess':
        this.exAssess();
        return true;
      case 'replay':
        this.toggleReplay();
        return true;
      case 'redrill':
        return true;
    }
    return false;
  }

  /** The truck's own keys (the rest are shared with the dozer); true if handled. */
  private truckEvent(e: DriveEvent): boolean {
    const k = this.truck;
    switch (e) {
      case 'start': {
        const starting = k.startEngine();
        if (starting) this.assessment.engineStart(this.obs);
        const how =
          this.input.source === 'pad'
            ? 'Truck (gamepad): RB/LB selector F·N·R · left stick up: gas, down: brake, sideways: steer · right stick: body · Start: park'
            : 'Truck: E/Q selector F·N·R · W gas · S brake · A/D steer · ↑↓ body · R retarder · Esc: park';
        this.onToast(starting ? `Starting the engine… · ${how}` : how);
        return true;
      }
      case 'stop':
        k.dir = 0;
        this.onToast('Truck parked: N, park brake · Enter to drive');
        return true;
      case 'neutral': {
        // N: straight to neutral (as while the loader fills it), at any speed.
        const was = k.dir;
        k.dir = 0;
        this.onToast(was === 0 ? 'Selector already N (neutral) · ⇧N: sound' : 'Selector N (neutral) · E: forward · Q: reverse');
        return true;
      }
      case 'sound':
        this.sound.muted = !this.sound.muted;
        this.onToast(this.sound.muted ? 'Sound off · ⇧N: on' : 'Sound on · ⇧N: off');
        return true;
      case 'gearUp':
      case 'gearDown': {
        const was = k.dir;
        const d = e === 'gearUp' ? 1 : -1;
        const ok = k.select(d);
        const name = (d: number) => (d > 0 ? 'F (forward)' : d < 0 ? 'R (reverse)' : 'N (neutral)');
        if (ok) this.onToast(`Selector ${name(k.dir)}${k.dir < 0 ? ' · reversing alarm on: check the mirrors' : ''}`);
        else if (Math.max(-1, Math.min(1, was + d)) === was) this.onToast(`Selector already ${name(k.dir)}`);
        else {
          // F or R while it still rolls: refused, and a mark in an assessed run.
          this.assessment.shuttle(this.obs);
          this.onToast('Stop first: the selector goes to F or R only at a standstill');
        }
        return true;
      }
      case 'reset':
        this.resetTruck();
        return true;
      case 'ripper':
        // R in the truck: the retarder (the dozer's R is its ripper).
        k.retarder = !k.retarder;
        this.onToast(k.retarder ? 'Retarder on: off the accelerator it holds the truck back · use it loaded down the ramps · R: off' : 'Retarder off: only the engine holds the truck back · R: on');
        return true;
      case 'grade':
        return true;
      case 'seeThrough':
      case 'camera':
        this.onToast('The 360° cameras and see-through are the dozer\'s · M: back to the dozer');
        return true;
      case 'redrill':
        this.startHaul();
        return true;
    }
    return false;
  }

  /** Back to where the truck started (the haul drill's start if it is on), body down, empty. */
  private resetTruck(): void {
    this.tipped = false;
    this.tipT = 0;
    const k = this.truck;
    if (this.haul.active) {
      // This load again (the ones dumped stay scored); ⇧T starts the whole drill over.
      this.haul.retry(k, this.world);
      this.onToast(this.haul.phase === 'done' ? "Truck back at the haul drill's start · T: the drill again" : `Truck back at the haul drill's start, empty · load ${this.haul.cycle + 1} again · ⇧T: the whole drill over`);
      return;
    }
    k.place(TRUCK_PARK.x, TRUCK_PARK.z, TRUCK_PARK.yaw, this.world);
    k.tip = 0;
    k.payload = 0;
    k.dir = 0;
    this.onToast('Truck back at its start');
  }

  // ---- the training menu (T) and the guided tour ----

  /** T (gamepad B): the training menu, on what comes next. Only at a standstill. */
  private openMenu(): void {
    if (Math.abs(this.machine === 'truck' ? this.truck.v : this.vehicle.speed) > 0.5) {
      this.onToast('Stop first: T opens the training menu');
      return;
    }
    const items = this.menuItems();
    const at = (id: string) => Math.max(0, items.findIndex((x) => x.id === id));
    const cur = this.training.current;
    const tr = this.trainees.current;
    const theoryNext = !!tr && progress(tr, this.courseDefs[this.course]).next === 'theory';
    const sel = theoryNext ? at('quiz') : this.terrain.site ? at('free') : this.machine === 'truck' ? at('haul') : cur + 1 < DRILL_COUNT ? at(`drill:${cur + 1}`) : at('free');
    this.menu.show(items, sel);
  }

  private menuItems(): MenuItem[] {
    const site = this.terrain.site ? `In the built-in pit: ${BACK_TO_PIT}` : undefined;
    const cur = this.training.current;
    const haul = this.haul.active;
    const a = this.assessment.active;
    // A trainee in the seat: the drills they have done, and the course's gates.
    const tr = this.trainees.current;
    const held = (c: Course, what: 'drill' | 'assessment') => {
      const g = tr ? gate(tr, this.courseDefs[c], what) : null;
      return g && !g.ok ? g.why : undefined;
    };
    const did = (c: Course, name: string) => (tr && progress(tr, this.courseDefs[c]).drillsDone.includes(name) ? '✓ done' : '');
    return [
      { id: 'free', label: 'Free driving', sub: 'No drill: drive and doze anywhere in the pit', value: cur < 0 && !haul && !this.face.active ? 'Now' : '' },
      ...DRILL_INFO.map((d, i) => ({
        id: `drill:${i}`,
        label: `Dozer drill ${i + 1} · ${d.name}`,
        sub: d.how.charAt(0).toUpperCase() + d.how.slice(1),
        value: cur === i ? 'Now' : did('dozer', d.name),
        disabled: site ?? held('dozer', 'drill'),
      })),
      { id: 'haul', label: 'Haul drill · articulated truck', sub: 'Spot at the loader, check the payload, tip in the bay: three loads', value: haul ? 'Now' : did('truck', HAUL_DRILL), disabled: site ?? held('truck', 'drill') },
      {
        id: 'dig',
        label: 'Excavator · free digging (30 t)',
        sub: 'Climb into the excavator: ISO sticks, R for the tracks · its drills come next (⇧M)',
        value: this.machine === 'excavator' ? 'Now' : '',
        disabled: site ?? (a ? 'End the assessed run first (G)' : undefined),
      },
      {
        id: 'walkaround',
        label: `Pre-start walk-around · ${this.machine === 'truck' ? 'truck' : this.machine}`,
        sub: `Engine off, out of the cab: walk round it and look at each of its ${this.walk.proc.steps.length} checkpoints (${this.machine === 'dozer' ? 'tracks, hoses, lights, fuel, extinguisher' : this.machine === 'truck' ? 'tyres, lights, hitch, hoist, extinguisher' : 'tracks, bucket, boom hoses, engine oil, extinguisher'}…)`,
        value: this.walk.active ? 'Now' : this.walk.finished ? '✓ done' : '',
        disabled: site,
      },
      {
        id: 'digload',
        label: 'Excavator drill · load the truck',
        sub: `The truck on the cab's side: load it to ${LOAD_TARGET} t · scored on full passes, cycle time, no knocks, an even load`,
        value: this.digLoad.active ? 'Now' : this.digLoad.best >= 0 ? `Best ${this.digLoad.best}` : '',
        disabled: site ?? (a ? 'End the assessed run first (G)' : undefined),
      },
      {
        id: 'face',
        label: 'Excavator · the work face',
        sub: `A blasted muckpile on the bench below, a truck bay each side: horn once to call a truck in, twice to send it off loaded (${FACE.target} t) · a trench staked out to dig`,
        value: this.face.active ? 'Now' : '',
        disabled: site ?? (a ? 'End the assessed run first (G)' : undefined),
      },
      {
        id: 'shift',
        label: this.shift.active ? 'End the shift' : 'Excavator · a shift, stage by stage',
        sub: 'Walk round it, start it and warm the oil, travel to the face, set up there, load three trucks, dig the trench to grade and backfill it, trim the batter, park and shut down: each stage\'s goals on the card, scored, the report at the end · the instructor follows it',
        value: this.shift.active ? `Stage ${this.shift.i + 1}/${this.shift.stages.length}` : this.shift.finished ? `${this.shift.score}/100` : '',
        disabled: site ?? (a ? 'End the assessed run first (G)' : this.shift.active ? undefined : held('excavator', 'assessment')),
      },
      {
        id: 'loading',
        label: this.shift.active && this.shiftPlan === 'load' ? 'End the loading drill' : 'Excavator · load three trucks at the face',
        sub: `The shift's loading on its own: set up at the face, three trucks called in and loaded to ${FACE.target} t on the scale (±${Math.round(LOAD.band * 100)} %), every bucket weighed, clear of the cabs, clean; the bays cleaned after · scored`,
        value: this.shift.active && this.shiftPlan === 'load' ? `${Math.min(LOAD.trucks, this.face.sent)}/${LOAD.trucks} trucks` : did('excavator', EX_DRILLS[0]),
        disabled: site ?? (a ? 'End the assessed run first (G)' : this.shift.active && this.shiftPlan === 'load' ? undefined : held('excavator', 'drill')),
      },
      {
        id: 'trench',
        label: this.shift.active && this.shiftPlan === 'trench' ? 'End the trench drill' : 'Excavator · trench to grade, then backfill',
        sub: 'The shift\'s trench and backfill on their own: set up on its line, take its design from the hub, dig it to grade, backfill over the pipe · scored',
        value: this.shift.active && this.shiftPlan === 'trench' ? `Stage ${this.shift.i + 1}/${this.shift.stages.length}` : did('excavator', EX_DRILLS[1]),
        disabled: site ?? (a ? 'End the assessed run first (G)' : this.shift.active && this.shiftPlan === 'trench' ? undefined : held('excavator', 'drill')),
      },
      {
        id: 'batter',
        label: this.shift.active && this.shiftPlan === 'batter' ? 'End the batter drill' : 'Excavator · trim a batter, then shut down',
        sub: 'The shift\'s last two stages on their own: set up at the bank, take its batter\'s design from the hub at its toe, trim its face to grade, then park, the bucket down, the lever up, idle it and turn the key · scored',
        value: this.shift.active && this.shiftPlan === 'batter' ? `Stage ${this.shift.i + 1}/${this.shift.stages.length}` : did('excavator', EX_DRILLS[2]),
        disabled: site ?? (a ? 'End the assessed run first (G)' : this.shift.active && this.shiftPlan === 'batter' ? undefined : held('excavator', 'drill')),
      },
      {
        id: 'quiz',
        label: `Theory quiz · ${this.courseDefs[this.course].title.toLowerCase()}`,
        sub: `Five questions on this machine's safety rules · ${QUIZ_PASS} right to pass${tr ? ' · the course\'s first stage' : ''}`,
        value: tr && progress(tr, this.courseDefs[this.course]).stages[0].done ? '✓ done' : '',
        disabled: a ? 'End the assessed run first (G)' : undefined,
      },
      this.machine === 'excavator' && !a
        ? {
            id: 'exassess',
            label: this.shift.active && this.shiftPlan === 'shift' ? 'End the assessed shift' : 'Assessed shift · excavator',
            sub: 'The course\'s assessment: the whole shift, its safety rules marked throughout · every stage 70 and nothing critical to pass, logged and saved for the instructor (G)',
            value: this.shift.active && this.shiftPlan === 'shift' ? 'On' : '',
            disabled: this.shift.active && this.shiftPlan === 'shift' ? undefined : site ?? held('excavator', 'assessment'),
          }
        : { id: 'assess', label: a ? 'End the assessed run' : 'Assessed run', sub: 'Scored from the pre-start checks on, and saved for the instructor (G)', value: a ? 'On' : '', disabled: a ? undefined : held(this.course, 'assessment') },
      { id: 'tour', label: this.tour.active ? 'End the guided tour' : 'Guided tour', sub: 'A few minutes: take the controls, drive, the blade, gears, this menu, the truck', value: this.tour.active ? 'On' : '' },
    ];
  }

  private menuEvent(e: DriveEvent): void {
    if (this.quiz) {
      this.quizEvent(e);
      return;
    }
    const m = this.menu;
    if (!m.open) return;
    if (e === 'menuUp') m.move(-1);
    else if (e === 'menuDown') m.move(1);
    else if (e === 'menuClose') m.close();
    else {
      const it = m.current;
      if (!it) return;
      if (it.disabled) {
        this.onToast(it.disabled);
        return;
      }
      m.close();
      this.pickMenu(it.id);
    }
  }

  private pickMenu(id: string): void {
    if (id === 'free') {
      if (this.haul.active) this.haul.stop();
      if (this.training.current >= 0) this.training.stop();
      this.digLoad.stop();
      this.face.stop();
      this.endShift();
      this.onToast('Free driving · T: the training menu');
    } else if (id.startsWith('drill:')) this.startDrill(+id.slice(6));
    else if (id === 'haul') this.startHaul();
    else if (id === 'dig') {
      if (this.haul.active) this.haul.stop();
      if (this.training.current >= 0) this.training.stop();
      if (this.digLoad.active) this.digLoad.stop();
      if (this.machine !== 'excavator') this.switchMachine('excavator', true);
    } else if (id === 'digload') this.startDigLoad();
    else if (id === 'face') {
      this.endShift();
      this.startFace();
    } else if (id === 'shift') {
      if (this.shift.active) {
        this.endShift();
        this.onToast('Shift ended · T: the training menu');
      } else this.startShift();
    } else if (id === 'loading') {
      if (this.shift.active && this.shiftPlan === 'load') {
        this.endShift();
        this.onToast('Loading drill ended · T: the training menu');
      } else {
        this.endShift();
        this.startLoading();
      }
    } else if (id === 'trench') {
      if (this.shift.active && this.shiftPlan === 'trench') {
        this.endShift();
        this.onToast('Trench drill ended · T: the training menu');
      } else {
        this.endShift();
        this.startTrench();
      }
    } else if (id === 'batter') {
      if (this.shift.active && this.shiftPlan === 'batter') {
        this.endShift();
        this.onToast('Batter drill ended · T: the training menu');
      } else {
        this.endShift();
        this.startBatter();
      }
    } else if (id === 'walkaround') {
      this.endShift();
      this.startWalkaround();
    }
    else if (id === 'assess') this.toggleAssessment();
    else if (id === 'exassess') this.exAssess();
    else if (id === 'quiz') this.startQuiz(this.course);
    else if (id === 'tour') {
      if (this.tour.active) {
        this.tour.stop();
        this.onToast('Guided tour ended · the training menu (T) starts it again');
      } else this.tour.start(this.tourCtx());
    }
  }

  /** A machine's walk-around kit: its rings, in the mine (placed each frame), and where its steps are. */
  private walkKit(machine: Machine, proc: SopProcedure, checks: SopChecks, root: Object3D, frames: Record<string, Object3D>, bodies: Object3D[] = [root], skip: Object3D | null = null): WalkKit {
    const marks = new Group();
    marks.name = `walkaround-marks-${machine}`;
    marks.visible = false;
    // A ring at each checkpoint (amber to do, cyan next, green checked); the fill a thin ring inside it,
    // growing out: the centre stays clear, to see what is checked.
    const ring = new RingGeometry(0.2, 0.26, 40);
    const disc = new RingGeometry(0.15, 0.19, 40);
    for (const st of proc.steps) {
      const g = new Group();
      g.name = `walk-${st.id}`;
      const mat = () => new MeshBasicMaterial({ color: '#ffb21a', transparent: true, opacity: 0.9, depthTest: false, depthWrite: false, toneMapped: false, fog: false });
      const r = new Mesh(ring, mat());
      const d = new Mesh(disc, mat());
      d.material.opacity = 0.45;
      for (const m of [r, d]) {
        m.renderOrder = 20;
        m.layers.set(LAYER_OVERLAY);
        g.add(m);
      }
      marks.add(g);
    }
    this.scene.add(marks);
    const run = new SopRun(proc);
    const fr = proc.steps.map((st) => (st.frame && frames[st.frame]) || root);
    run.locate = (i, p, n) => {
      const m = fr[i].matrixWorld;
      p.applyMatrix4(m);
      n.transformDirection(m);
    };
    return { machine, run, marks, checks, root, bodies, skip, frames: fr, foot: { hx: 2.5, z0: -4, z1: 4 } };
  }

  /** The walk-around of the machine you are on. */
  get walk(): SopRun {
    return this.walks[this.machine].run;
  }

  /** The machine's frame the view goes by (the dozer's, the truck's front unit, the excavator's upper). */
  private walkFrame(m: Machine): Matrix4 {
    return m === 'dozer' ? this.vehicle.matrix : m === 'truck' ? this.truck.front : this.ex30.upper.matrixWorld;
  }

  private engineOf(m: Machine): string {
    return m === 'dozer' ? this.vehicle.engine : m === 'truck' ? this.truck.engine : this.digger.engine;
  }

  /** The machine's footprint, in the view's frame of it: its parts' boxes there (not the excavator's boom). */
  private footprint(w: WalkKit): WalkFootprint {
    w.root.updateMatrixWorld(true);
    const inv = this.walkInv.copy(this.walkFrame(w.machine)).invert();
    const box = this.walkBox.makeEmpty();
    const part = this.walkPart;
    const m = this.walkCam;
    const visit = (o: Object3D) => {
      if (o === w.skip || !o.visible || o === w.marks) return;
      const g = (o as Mesh).geometry;
      if ((o as Mesh).isMesh && g) {
        if (!g.boundingBox) g.computeBoundingBox();
        part.copy(g.boundingBox!).applyMatrix4(m.multiplyMatrices(inv, o.matrixWorld));
        box.union(part);
      }
      for (const c of o.children) visit(c);
    };
    for (const b of w.bodies) visit(b);
    const f = w.foot;
    if (box.isEmpty()) return f;
    f.hx = Math.max(-box.min.x, box.max.x);
    f.z0 = box.min.z;
    f.z1 = box.max.z;
    return f;
  }

  /**
   * The pre-start walk-around of the machine you are on: out of the cab (the engine stays off) onto the
   * ground beside it, at eye height; walk round it (J / L, or your own feet with the glasses' 6DoF),
   * look at each checkpoint until its ring fills, and report it: 1 OK, 2 fault. One or two faults are
   * planted at random (`faults`: which, by step id, or how many; dev and tests).
   */
  startWalkaround(faults: string[] | number = 1 + Math.floor(Math.random() * 2)): void {
    if (this.haul.active) this.haul.stop();
    if (this.training.current >= 0) this.training.stop();
    this.digLoad.stop();
    const w = this.walks[this.machine];
    if (this.engineOf(this.machine) !== 'off') {
      this.onToast('Shut the engine off for the walk-around (E)');
      return;
    }
    if (this.input.driving) this.input.stop();
    for (const o of Object.values(this.walks)) if (o !== w) o.run.stop();
    this.view.walkRound(this.footprint(w));
    w.run.start(this.t, faults);
    w.checks.show(w.run.faulty.map((f, i) => (f ? w.run.proc.steps[i].id : '')).filter(Boolean));
    this.walkShown = -100;
    this.onToast(`Walk-around on foot: look at each ring until it fills, then 1 OK or 2 fault · J / L go round · first: ${w.run.proc.steps[0].label}`);
  }

  /** Each frame: the gaze checks the walk-around's steps, and the rings show where they stand. */
  private updateWalk(head: Camera, t: number, dt: number): void {
    let reporting = false;
    for (const w of Object.values(this.walks)) {
      const r = w.run;
      const mine = w.machine === this.machine;
      // Off to work: the faults are put right (the backed-out bolts would not ride round with the track).
      if (!r.active && w.checks.shown.length && this.engineOf(w.machine) === 'running') w.checks.show([]);
      if (r.active && !mine) {
        r.stop();
        if (this.view.walking) this.view.set({ mode: 'chase' });
      }
      // (Done and off to work, the engine running: the rings are put away.)
      w.marks.visible = mine && (r.active || (r.finished && this.engineOf(w.machine) !== 'running')) && this.view.mode !== 'cab';
      if (!w.marks.visible) continue;
      w.root.updateMatrixWorld(true);
      // The eye and the gaze in the mine (the view's frame on the head's); the steps placed there too.
      const M = this.walkCam.multiplyMatrices(this.view.cab, head.matrixWorld);
      const eye = this.walkEye.setFromMatrixPosition(M);
      const gaze = this.walkGaze.set(0, 0, -1).transformDirection(M);
      if (r.active) {
        reporting = r.pending >= 0;
        const got = r.update(t, dt, eye, gaze);
        if (got >= 0) {
          this.onToast(`${r.proc.steps[got].label.split(':')[0]}: 1 OK · 2 fault`);
          reporting = true;
        }
      }
      // The rings where their steps are, facing the eye; next in the round cyan, checked green, the rest amber.
      const steps = r.proc.steps;
      w.marks.children.forEach((m, i) => {
        m.position.set(...steps[i].at).applyMatrix4(w.frames[i].matrixWorld);
        m.lookAt(eye);
        const [ring, disc] = m.children as [Mesh<RingGeometry, MeshBasicMaterial>, Mesh<RingGeometry, MeshBasicMaterial>];
        const col = r.done[i] ? '#41f08a' : i === r.next ? '#41f0ff' : '#ffb21a';
        ring.material.color.set(col);
        disc.material.color.set(col);
        disc.scale.setScalar(Math.max(0.001, r.fillOf(i)));
      });
    }
    this.input.walkReport = reporting;
  }

  /** The operator's report on the checkpoint just looked at (1 OK, 2 fault). */
  private walkReport(r: 'ok' | 'fault'): void {
    const w = this.walk;
    const i = w.report(this.t, r);
    if (i < 0) return;
    this.input.walkReport = false;
    const steps = w.proc.steps;
    const name = (k: number) => steps[k].label.split(':')[0];
    if (w.finished) {
      const sc = w.score();
      this.walkShown = this.t;
      this.onToast(`Walk-around done: ${steps.length} checks in ${Math.round(w.endT - w.startT)} s · faults found ${sc.found} of ${sc.faults}${sc.falseAlarms ? ` · ${sc.falseAlarms} false alarm${sc.falseAlarms > 1 ? 's' : ''}` : ''} · score ${sc.score}/100 · U: into the cab`);
    } else this.onToast(`${r === 'ok' ? '✓' : '⚠'} ${name(i)}: ${r === 'ok' ? 'OK' : 'fault reported'} · ${w.count} of ${steps.length} · next: ${name(w.next)}`);
  }

  /**
   * The loading drill: into the excavator at its stand, the bucket empty; the articulated truck parked
   * alongside on the cab's side (the operator sees it: the usual way to set up), the middle of its body
   * a swing of a quarter turn left from the digging face, within easy reach; its payload emptied.
   */
  startDigLoad(): void {
    if (this.haul.active) this.haul.stop();
    if (this.training.current >= 0) this.training.stop();
    if (this.machine !== 'excavator' && !this.switchMachine('excavator', true)) return;
    this.face.stop();
    this.endShift();
    const d = this.digger;
    d.place(DIG_PARK.x, DIG_PARK.z, DIG_PARK.yaw, this.world);
    d.swing = 0;
    d.boom = 0.3;
    d.stick = 0.4;
    d.bucket = 0.6;
    d.empty(this.ex30);
    d.pose(this.ex30);
    const k = this.truck;
    k.stopEngine();
    k.v = 0;
    k.dir = 0;
    k.tip = 0;
    k.payload = 0;
    // The body's middle: 6.3 m from the slew centre, a quarter turn left; the truck heading the same way.
    const yaw = DIG_PARK.yaw;
    const left = yaw + Math.PI / 2;
    const want = new Vector3(DIG_PARK.x - Math.sin(left) * LOAD_REACH, 0, DIG_PARK.z - Math.cos(left) * LOAD_REACH);
    const body = this.adt.group.getObjectByName('adt-body');
    let x = want.x;
    let z = want.z;
    const c = new Vector3();
    for (let i = 0; i < 4; i++) {
      k.place(x, z, yaw, this.world);
      this.adt.update(this.t, 0, this.ts, k.front, k.rear);
      this.adt.group.updateMatrixWorld(true);
      if (!body) break;
      body.localToWorld(c.set(0, 1, HEAP_Z));
      x += want.x - c.x;
      z += want.z - c.z;
    }
    this.truckLeft = this.t;
    this.digPourTo = '';
    this.digLoad.start(this.t, d.bumps);
    d.scale.clear(LOAD_TARGET);
    this.digLoadShown = -100;
    this.onToast(`Loading drill: dig ahead, swing left to the truck, load it to ${LOAD_TARGET} t · full passes, no knocks, keep it even`);
  }

  /**
   * The work face (block E8): into the excavator, standing square to the muckpile on the -15 m bench, the bucket
   * empty; the face laid out afresh (the muckpile, its big rocks, the berm, the trench's stakes, the spoil area);
   * a truck at the hold point and another coming. One blast calls a truck in; two send the loaded one off.
   */
  startFace(): void {
    if (this.terrain.site) {
      this.onToast(`The work face is in the built-in pit: ${BACK_TO_PIT}`);
      return;
    }
    if (this.haul.active) this.haul.stop();
    if (this.training.current >= 0) this.training.stop();
    if (this.machine !== 'excavator' && !this.switchMachine('excavator', true)) return;
    if (this.digLoad.active) this.digLoad.stop();
    if (this.grade.target) {
      this.grade.clear();
      this.gradeMarks.clear();
    }
    const d = this.digger;
    this.face.start(this.ground, this.world);
    this.settleAt(FACE.stand.x, FACE.stand.z + 6);
    d.place(FACE.stand.x, FACE.stand.z, FACE.stand.yaw, this.world);
    d.swing = 0;
    d.boom = 0.3;
    d.stick = 0.4;
    d.bucket = 0.6;
    d.empty(this.ex30);
    d.pose(this.ex30);
    d.scale.clear(FACE.target);
    this.digPourTo = '';
    this.digPourFleet = '';
    this.onToast(`The work face: dig the muckpile, load the trucks to ${FACE.target} t either side · horn once: the next truck backs in · twice: the loaded one leaves`);
  }

  /**
   * The excavator's shift (block E9, shift.ts): stage by stage, from the walk-around to set up at the face.
   * The excavator parked overnight on the bench floor east of the face: engine off, the lock lever up, the
   * bucket down, the oil as cold as the morning; the face laid out and its trucks queued (they come with the
   * loading). `faults`: the walk-around's (dev and tests).
   */
  startShift(faults: string[] | number = 1 + Math.floor(Math.random() * 2)): void {
    if (this.terrain.site) {
      this.onToast(`The shift is in the built-in pit: ${BACK_TO_PIT}`);
      return;
    }
    if (this.assessment.active) {
      this.onToast('End the assessed run first (G)');
      return;
    }
    if (!this.gateOk('excavator', 'assessment')) return;
    if (this.haul.active) this.haul.stop();
    if (this.training.current >= 0) this.training.stop();
    if (this.machine !== 'excavator' && !this.switchMachine('excavator', true)) return;
    this.digLoad.stop();
    if (this.grade.target) {
      this.grade.clear();
      this.gradeMarks.clear();
    }
    if (this.input.driving) this.input.stop();
    this.input.override = null;
    const d = this.digger;
    this.face.start(this.ground, this.world);
    const P = SHIFT.park;
    d.stopEngine();
    d.hyd.locked = true;
    d.travel = false;
    d.hyd.range = 'lo';
    d.place(P.x, P.z, P.yaw, this.world);
    d.swing = 0;
    d.boom = SHIFT_PARKED.boom;
    d.stick = SHIFT_PARKED.stick;
    d.bucket = SHIFT_PARKED.bucket;
    d.empty(this.ex30);
    d.pose(this.ex30);
    d.hyd.ambient = SHIFT.air;
    d.hyd.oilT = SHIFT.air;
    d.coolant = SHIFT.air;
    d.scale.clear(FACE.target);
    this.digPourTo = '';
    this.digPourFleet = '';
    this.belt = false;
    this.shiftMark.visible = false;
    this.trenchPipe.visible = false;
    this.resetLoad();
    this.shiftPlan = 'shift';
    this.shift.start(this.t);
    this.startWalkaround(faults);
  }

  /**
   * The trench drill (block E10): the shift's trench and backfill stages on their own. The excavator warm and
   * running a few metres behind the trench's set-up mark, on its line, facing it, the lock lever down; the face
   * laid out afresh (the trench's ground as it was made, its stakes, the spoil area).
   */
  startTrench(): void {
    if (this.terrain.site) {
      this.onToast(`The trench is in the built-in pit: ${BACK_TO_PIT}`);
      return;
    }
    if (this.assessment.active) {
      this.onToast('End the assessed run first (G)');
      return;
    }
    if (!this.gateOk('excavator', 'drill')) return;
    if (this.haul.active) this.haul.stop();
    if (this.training.current >= 0) this.training.stop();
    if (this.machine !== 'excavator' && !this.switchMachine('excavator', true)) return;
    this.digLoad.stop();
    if (this.grade.target) {
      this.grade.clear();
      this.gradeMarks.clear();
    }
    if (this.input.driving) this.input.stop();
    this.input.override = null;
    const d = this.digger;
    this.face.start(this.ground, this.world);
    const st = trenchStand(this.face.design!);
    const back = 6;
    d.place(st.x + Math.sin(st.yaw) * back, st.z + Math.cos(st.yaw) * back, st.yaw, this.world);
    d.swing = 0;
    d.boom = 0.3;
    d.stick = 0.4;
    d.bucket = 0.6;
    d.empty(this.ex30);
    d.pose(this.ex30);
    // Ready to travel to the mark: the bucket carried low.
    this.carryPose();
    d.hyd.ambient = AIR;
    d.hyd.oilT = Math.max(d.hyd.oilT, 35);
    d.travel = false;
    d.hyd.range = 'lo';
    if (d.engine !== 'running') d.runEngine();
    d.hyd.locked = false;
    d.scale.clear(FACE.target);
    this.digPourTo = '';
    this.digPourFleet = '';
    this.shiftMark.visible = false;
    this.trenchPipe.visible = false;
    // In the seat, belted (the start-up, where it is fastened, is the shift's, not the drill's).
    this.belt = true;
    this.shiftPlan = 'trench';
    this.shift.start(this.t, ['trench', 'backfill'] as ShiftStageId[]);
  }

  /**
   * The loading drill (block E11): the shift's loading on its own. The excavator warm and running, set up on
   * its mark at the face, the lock lever down, the scale not yet zeroed; the face laid out afresh, a truck at
   * the hold point and the next coming.
   */
  startLoading(): void {
    if (this.terrain.site) {
      this.onToast(`The work face is in the built-in pit: ${BACK_TO_PIT}`);
      return;
    }
    if (this.assessment.active) {
      this.onToast('End the assessed run first (G)');
      return;
    }
    if (!this.gateOk('excavator', 'drill')) return;
    if (this.haul.active) this.haul.stop();
    if (this.training.current >= 0) this.training.stop();
    if (this.machine !== 'excavator' && !this.switchMachine('excavator', true)) return;
    this.digLoad.stop();
    if (this.grade.target) {
      this.grade.clear();
      this.gradeMarks.clear();
    }
    if (this.input.driving) this.input.stop();
    this.input.override = null;
    const d = this.digger;
    this.face.start(this.ground, this.world);
    const S = FACE.stand;
    d.place(S.x, S.z, S.yaw, this.world);
    d.swing = 0;
    d.boom = 0.3;
    d.stick = 0.4;
    d.bucket = 0.6;
    d.empty(this.ex30);
    d.pose(this.ex30);
    d.hyd.ambient = AIR;
    d.hyd.oilT = Math.max(d.hyd.oilT, 35);
    d.travel = false;
    d.hyd.range = 'lo';
    if (d.engine !== 'running') d.runEngine();
    d.hyd.locked = false;
    this.digPourTo = '';
    this.digPourFleet = '';
    this.resetLoad();
    this.shiftMark.visible = false;
    this.trenchPipe.visible = false;
    // In the seat, belted (the start-up, where it is fastened, is the shift's, not the drill's).
    this.belt = true;
    this.shiftPlan = 'load';
    this.shift.start(this.t, ['load'] as ShiftStageId[]);
  }

  /**
   * The batter drill (block E12): the shift's last two stages on their own, trimming the bank's batter and
   * shutting down. The excavator warm and running a few metres behind the bank's set-up mark, facing it, the lock
   * lever down; the face laid out afresh (the bank as the dozer left it, its stakes).
   */
  startBatter(): void {
    if (this.terrain.site) {
      this.onToast(`The bank is in the built-in pit: ${BACK_TO_PIT}`);
      return;
    }
    if (this.assessment.active) {
      this.onToast('End the assessed run first (G)');
      return;
    }
    if (!this.gateOk('excavator', 'drill')) return;
    if (this.haul.active) this.haul.stop();
    if (this.training.current >= 0) this.training.stop();
    if (this.machine !== 'excavator' && !this.switchMachine('excavator', true)) return;
    this.digLoad.stop();
    if (this.grade.target) {
      this.grade.clear();
      this.gradeMarks.clear();
    }
    if (this.input.driving) this.input.stop();
    this.input.override = null;
    const d = this.digger;
    this.face.start(this.ground, this.world);
    const st = slopeStand(this.face.slope!);
    const back = 4;
    d.place(st.x + Math.sin(st.yaw) * back, st.z + Math.cos(st.yaw) * back, st.yaw, this.world);
    d.swing = 0;
    d.boom = 0.3;
    d.stick = 0.4;
    d.bucket = 0.6;
    d.empty(this.ex30);
    d.pose(this.ex30);
    d.hyd.ambient = AIR;
    d.hyd.oilT = Math.max(d.hyd.oilT, 35);
    d.travel = false;
    d.hyd.range = 'lo';
    if (d.engine !== 'running') d.runEngine();
    d.hyd.locked = false;
    d.scale.clear(FACE.target);
    this.digPourTo = '';
    this.digPourFleet = '';
    this.shiftMark.visible = false;
    this.trenchPipe.visible = false;
    // In the seat, belted (the start-up, where it is fastened, is the shift's, not the drill's).
    this.belt = true;
    this.shiftPlan = 'batter';
    this.shift.start(this.t, ['slope', 'shutdown'] as ShiftStageId[]);
  }

  /** Dev and tests: the bank's batter as a grade checker reads it now (null away from the face). */
  slopeSurvey(): SlopeSurvey | null {
    return this.face.active && this.face.slope ? surveySlope(this.face.slope, this.trenchGround) : null;
  }

  /** The loading's counts afresh: the scale cleared and not zeroed (the shift's machine has not been weighed with yet), nothing in a pass, the floor measured at once. */
  private resetLoad(): void {
    const sc = this.digger.scale;
    sc.clear(FACE.target);
    sc.tare = 0;
    sc.emptyRead = NaN;
    const lp = this.loadPass;
    lp.fleet = '';
    lp.mass = lp.vol = 0;
    this.shiftFr.load.passes.length = 0;
    this.shiftFr.load.sent.length = 0;
    this.loadFloorAt = -10;
  }

  /** The shift stopped (another drill, free driving, the console): the morning's air back to the usual. */
  private endShift(): void {
    if (this.shift.active) {
      this.shift.stop();
      // Its walk-around too, if it was still on it: back off foot.
      const w = this.walks.excavator.run;
      if (w.active) {
        w.stop();
        if (this.view.walking) this.view.set({ mode: 'chase' });
      }
    }
    this.shiftMark.visible = false;
    this.trenchPipe.visible = false;
    this.digger.hyd.ambient = AIR;
  }

  /** The work face's trucks and the bucket among them, for the shift's loading (block E11). */
  private loadFrame(t: number): void {
    const L = this.shiftFr.load;
    const d = this.digger;
    const sc = d.scale;
    L.knocks = d.bumps;
    L.spilled = this.loadSpill;
    L.overCab = this.overCab();
    L.bays = this.face.trucks.filter((q) => q.bay !== 0 && (q.state === 'spotting' || q.state === 'backing' || q.state === 'loading')).length;
    L.waiting = !!this.face.waiting;
    L.total = sc.total;
    L.target = sc.target;
    L.scalePasses = sc.passes;
    L.pending = sc.pending;
    L.tared = sc.tare !== 0;
    // The bays' floor: the soil on it (loose, and pressed by the tracks), twice a second.
    if (this.face.active && t - this.loadFloorAt >= 0.5) {
      this.loadFloorAt = t;
      let v = 0;
      for (const b of [-1, 1] as const) {
        const x = FaceSite.bayX(b);
        const a = this.ground.account(x - BAY_FLOOR.hx, FACE.stand.z + BAY_FLOOR.z0, x + BAY_FLOOR.hx, FACE.stand.z + BAY_FLOOR.z1);
        v += a.loose + a.compacted;
      }
      L.floor = v;
    }
  }

  /** The work face truck whose cab (its front unit, and a little round it) the bucket is over, or ''. */
  private overCab(): string {
    if (!this.face.active) return '';
    const m = this.ex30.mouth(this.gv3);
    const F = ADT.frontBox;
    for (const q of this.face.trucks) {
      if (q.state === 'away') continue;
      const k = q.ai.k;
      const s = Math.sin(k.yawF);
      const c = Math.cos(k.yawF);
      const dx = m.x - (k.x + s * F.cz);
      const dz = m.z - (k.z + c * F.cz);
      if (Math.abs(dx * c - dz * s) < F.hx + CAB_MARGIN && Math.abs(dx * s + dz * c) < F.hz + CAB_MARGIN && m.y > k.y + 1) return q.fleet;
    }
    return '';
  }

  /** Each frame of the shift: the machine read for its stages; the stand's marker while it is wanted. */
  private updateShift(t: number, dt: number): void {
    if (this.machine !== 'excavator') {
      this.endShift();
      this.onToast('Shift ended: the excavator was left');
      return;
    }
    const d = this.digger;
    const f = this.shiftFr;
    const w = this.walks.excavator.run;
    const sc = w.finished ? w.score() : null;
    f.t = t;
    f.dt = dt;
    Object.assign(f.walk, { active: w.active, finished: w.finished, count: w.count, of: w.proc.steps.length, score: sc?.score ?? 0, found: sc?.found ?? 0, faults: sc?.faults ?? 0, falseAlarms: sc?.falseAlarms ?? 0 });
    f.onFoot = !!this.view.walking;
    f.belt = this.belt;
    f.engine = d.engine;
    f.locked = d.hyd.locked;
    f.oilT = d.hyd.oilT;
    Object.assign(f.lever, d.controls);
    Object.assign(f.joints, { swing: d.swing, boom: d.boom, stick: d.stick, bucket: d.bucket });
    f.x = d.x;
    f.z = d.z;
    f.yaw = d.yaw;
    f.pitch = d.pitch;
    f.roll = d.roll;
    f.v = d.v;
    f.track = (Math.abs(d.vL) + Math.abs(d.vR)) / 2;
    f.hi = d.hyd.range === 'hi';
    f.cabForward = !d.reversedTravel;
    const T = this.ex30.toothTip(this.gv3);
    f.teethUp = T.y - this.ground.height(T.x, T.z);
    f.hit = d.blocked === 'machine';
    f.horn = this.shiftHorn;
    f.pad = this.input.source === 'pad';
    f.teeth[0] = T.x;
    f.teeth[1] = T.y;
    f.teeth[2] = T.z;
    const D = this.face.active ? this.face.design : null;
    const B = this.face.active ? this.face.slope : null;
    const G = this.grade.target;
    f.grade.hub = !!G && !!D && G.kind === 'trench' && Math.hypot(G.bm[0] - D.bm[0], G.bm[2] - D.bm[2]) < 0.01;
    f.grade.slope = !!G && !!B && G.kind === 'slope' && Math.hypot(G.bm[0] - B.bm[0], G.bm[2] - B.bm[2]) < 0.01;
    f.grade.moved = this.grade.moved;
    f.fell = this.wallFell;
    f.design = D;
    f.slope = B;
    f.ground = D ? this.trenchGround : null;
    f.engine = this.digger.engine;
    Object.assign(f.tape, { y: d.y, rpm: d.rpm, headYaw: this.obs.headYaw, headPitch: this.obs.headPitch, fill: d.fill, soil: d.fillSoil });
    // The safety rules' readings (exrules.ts): the nearest person to the teeth and to the machine, the swing,
    // the load chart and the balance as the monitor warns of them.
    const S = f.safety!;
    let pT = Infinity;
    let pM = Infinity;
    for (const w of this.workers.list) {
      if (w.state === 'down' || w.state === 'gone') continue;
      pT = Math.min(pT, Math.hypot(w.x - T.x, w.z - T.z));
      pM = Math.min(pM, Math.hypot(w.x - d.x, w.z - d.z));
    }
    S.personTeeth = pT;
    S.personMachine = pM;
    S.reach = Math.hypot(T.x - d.x, T.z - d.z);
    let ds = Number.isNaN(this.swingWas) ? 0 : d.swing - this.swingWas;
    ds = Math.atan2(Math.sin(ds), Math.cos(ds));
    this.swingWas = d.swing;
    S.swingRate = dt > 0 ? ds / dt : 0;
    const sb = d.statics.stab;
    S.over = d.engine === 'running' && sb.load > 0.2 && sb.load > sb.rated;
    S.tip = d.engine === 'running' && sb.margin < TIP_MARGIN;
    S.load = sb.load;
    S.rated = Number.isFinite(sb.rated) ? sb.rated : 0;
    S.radius = sb.radius;
    this.loadFrame(t);
    this.shift.update(f);
    f.pours.length = 0;
    f.load.passes.length = 0;
    f.load.sent.length = 0;
    if (!this.shift.active) this.shiftShown = t;
    // The stand marked at the face for the travel and the set-up, and at the trench until the machine is set up
    // there; green once the machine is on it, square.
    const id = this.shift.stage?.id;
    const st = this.shift.stage;
    const M = this.shiftMark;
    const atTrench = id === 'trench' && !!D && !st!.checks[0].done;
    const atBank = id === 'slope' && !!B && !st!.checks[0].done;
    const atPark = id === 'shutdown' && !st!.checks[0].done;
    M.visible = id === 'travel' || id === 'setup' || atTrench || atBank || atPark;
    if (M.visible) {
      const p = atTrench ? trenchStand(D!) : atBank ? slopeStand(B!) : atPark ? SHIFT.park : FACE.stand;
      M.position.set(p.x, this.ground.height(p.x, p.z), p.z);
      M.rotation.y = p.yaw;
      const on = id === 'setup' && st!.checks.slice(0, 3).every((c) => c.done);
      ((M.children[0] as Mesh).material as MeshBasicMaterial).color.set(on ? '#41f08a' : '#41f0ff');
    }
    // The pipe, laid on the trench's bottom for the backfill (and left there once the shift is done).
    if (id === 'backfill' && D && !this.trenchPipe.visible) {
      const P = this.trenchPipe;
      const [ax, az] = [D.bm[0] + D.dir[0] * TRENCH.from, D.bm[2] + D.dir[1] * TRENCH.from];
      P.position.set(ax, D.bm[1] - D.depth + (D.slope / 100) * TRENCH.from, az);
      P.rotation.set(0, Math.atan2(-D.dir[0], -D.dir[1]), 0);
      P.visible = true;
      this.onToast(`The pipe is laid: ${TRENCH.pipe * 1000} mm, ${TRENCH.to - TRENCH.from} m of it on the trench's bottom · backfill over it, the first of it placed low`);
    }
  }

  private digLoadDone(r: LoadResult): void {
    this.digLoadShown = this.t;
    this.onToast(`Truck loaded: ${r.payload.toFixed(1)} t in ${r.passes} passes · score ${r.score}/100 · T: the training menu`);
  }

  private tourCtx(): TourCtx {
    const truck = this.machine === 'truck';
    const k = this.truck;
    const v = this.vehicle;
    return {
      t: this.t,
      driving: this.input.driving,
      running: (truck ? k.engine : this.machine === 'excavator' ? this.digger.engine : v.engine) === 'running',
      machine: this.machine,
      x: truck ? k.x : v.x,
      z: truck ? k.z : v.z,
      lift: v.lift,
      gear: truck ? String(k.dir) : String(v.gear),
      menuOpen: this.menu.open,
      training: this.training.current >= 0 || this.haul.active,
    };
  }

  /** The guided tour, once a frame: it starts the first time the mine is shown, then follows what you do. */
  private tourStep(): void {
    if (!this.tourChecked) {
      this.tourChecked = true;
      if (Tour.firstTime && !this.terrain.site) this.tour.start(this.tourCtx());
    }
    if (!this.replay) this.tour.update(this.tourCtx());
  }

  /** What the training menu and the tour's card show (main.ts draws them, ahead of the view). */
  // ---- training management ---------------------------------------------------------

  /** The course of the machine in use. */
  private get course(): Course {
    return this.machine === 'truck' ? 'truck' : this.machine === 'excavator' ? 'excavator' : 'dozer';
  }

  private saveTrainees(): void {
    try {
      mineHost.store.set(TRAINEES_KEY, this.trainees.toJSON());
    } catch {
      /* storage unavailable */
    }
  }

  /** With a trainee in the seat: may a drill / an assessed run start? If not, says why. */
  private gateOk(course: Course, what: 'drill' | 'assessment'): boolean {
    const t = this.trainees.current;
    if (!t) return true;
    const g = gate(t, this.courseDefs[course], what);
    this.gateMsg = g.why;
    if (!g.ok) this.onToast(g.why);
    return g.ok;
  }

  /** A drill done: in the trainee's log, and how the course stands now. */
  private logDrill(course: Course, name: string, score: number, secs: number): void {
    const t = this.trainees.current;
    if (!t || this.replay) return;
    const c = this.courseDefs[course];
    this.trainees.log({ course, kind: 'drill', name, score, passed: score >= c.drillPass - 1e-6, secs });
    this.saveTrainees();
    const p = progress(t, c);
    this.onToast(`${t.name}: ${name} logged · practice ${p.stages[1].detail}${p.next === 'assessment' ? ' · ready for the assessed run (G)' : ''}`);
  }

  /** The excavator's shift or a drill of it done: in the trainee's log, its course's assessment or a drill. */
  private logShift(r: ShiftReport): void {
    const t = this.trainees.current;
    if (!t || this.replay) return;
    const plan = this.shiftPlan;
    const name = plan === 'shift' ? EX_ASSESSMENT : EX_DRILLS[plan === 'load' ? 0 : plan === 'trench' ? 1 : 2];
    this.trainees.log({ course: 'excavator', kind: plan === 'shift' ? 'assessment' : 'drill', name, score: r.score, passed: r.passed, secs: r.secs });
    this.saveTrainees();
    const p = progress(t, this.courseDefs.excavator);
    const what = plan === 'shift' ? `assessment ${r.passed ? 'passed' : 'not passed'}${r.critical ? ' (a critical rule)' : ''}` : `practice ${p.stages[1].detail}${p.next === 'assessment' ? ' · ready for the assessed shift (G)' : ''}`;
    this.onToast(`${t.name}: ${name.toLowerCase()} logged, ${r.score}/100 · ${what} · the report on the console`);
  }

  /** The excavator's boom brought down (stick and bucket as they are) to carry the bucket's teeth `up` metres off the ground. */
  carryPose(up = 0.6): void {
    const d = this.digger;
    let lo = -1.05;
    let hi = 0.8;
    for (let i = 0; i < 30; i++) {
      d.boom = (lo + hi) / 2;
      d.pose(this.ex30);
      this.ex30.group.updateMatrixWorld(true);
      const T = this.ex30.toothTip(this.gv3);
      if (T.y - this.ground.height(T.x, T.z) > up) hi = d.boom;
      else lo = d.boom;
    }
  }

  /** G in the excavator: its assessment is the whole shift (started gated, ended unfinished). */
  private exAssess(on = !(this.shift.active && this.shiftPlan === 'shift')): void {
    if (!on) {
      if (this.shift.active && this.shiftPlan === 'shift') {
        this.endShift();
        this.onToast('Assessed shift ended unfinished (not logged) · G: start it again');
      }
      return;
    }
    if (this.shift.active) {
      this.onToast(`The ${this.shift.name.toLowerCase()} is on: end it first (T, the menu), then G for the assessed shift`);
      return;
    }
    this.startShift();
  }

  /** The trainee in the seat, short (for the menu and the console); '' with none. */
  traineeLine(): string {
    const t = this.trainees.current;
    if (!t) return '';
    const c = this.courseDefs[this.course];
    const p = progress(t, c);
    if (!p.next) return `${t.name} · ${c.title} course complete`;
    const st = p.stages.find((x) => x.stage === p.next)!;
    return `${t.name} · next: ${STAGE_LABEL[p.next]} (${st.detail})`;
  }

  private traineeCmd(c: TraineeCommand): void {
    const b = this.trainees;
    const seat = (name: string) => this.onToast(`Trainee in the seat: ${name} · ${this.traineeLine().replace(`${name} · `, '')}`);
    switch (c.op) {
      case 'add': {
        const t = b.add(c.name, c.employee);
        if (t) seat(t.name);
        break;
      }
      case 'select': {
        const t = b.select(c.id);
        this.gateMsg = '';
        if (t) seat(t.name);
        else this.onToast('No trainee in the seat: free practice (nothing logged, no gates)');
        break;
      }
      case 'remove':
        b.remove(c.id);
        break;
      case 'rename':
        b.rename(c.id, c.name, c.employee);
        break;
      case 'sign': {
        b.signOff(c.id, c.course, c.stage, c.on);
        const t = b.find(c.id);
        this.gateMsg = '';
        if (t && t === b.current) {
          const what = c.stage === 'theory' ? `${this.courseDefs[c.course].title} theory ${c.on ? 'signed off' : 'sign-off taken back'}` : `${STAGE_LABEL[c.stage]} ${c.on ? 'released by the instructor' : 'release taken back'}`;
          this.onToast(`${t.name}: ${what}`);
        }
        break;
      }
      case 'settings':
        b.setSettings(c.settings);
        break;
      case 'import': {
        const r = typeof c.json === 'string' ? b.merge(c.json) : null;
        const from = c.file ? ` from ${c.file}` : '';
        const text = !r
          ? `Not imported${from}: not a trainees backup`
          : `Imported${from}: ${r.total} trainee${r.total === 1 ? '' : 's'} (${r.added} new, ${r.updated} with something new, ${r.total - r.added - r.updated} already up to date) · ${r.sessions} session${r.sessions === 1 ? '' : 's'} brought in`;
        this.onConsole({ kind: 'imported', ok: !!r, text });
        this.onToast(text);
        break;
      }
    }
    this.saveTrainees();
  }

  /** The theory quiz for a course: on the card, the machine parked. */
  startQuiz(course: Course): void {
    if (this.replay) {
      this.onToast('A replay is playing: ⇧G stops it, then T → Theory quiz');
      return;
    }
    if (this.assessment.active) {
      this.onToast('End the assessed run first (G), then T → Theory quiz');
      return;
    }
    if (Math.abs(this.machine === 'truck' ? this.truck.v : this.machine === 'excavator' ? this.digger.v : this.vehicle.speed) > 0.5) {
      this.onToast('Stop first, then take the quiz');
      return;
    }
    if (this.input.driving) this.input.stop();
    this.menu.close();
    this.quiz = new Quiz(course, this.courseDefs[course].title, this.t);
    this.onToast(`Theory quiz · ${this.courseDefs[course].title.toLowerCase()}: five questions, ${QUIZ_PASS} right to pass · ↑ ↓ choose · Enter answer · Esc leave`);
  }

  private quizEvent(e: DriveEvent): void {
    const q = this.quiz!;
    if (e === 'menuUp') q.move(-1);
    else if (e === 'menuDown') q.move(1);
    else if (e === 'menuClose') {
      this.quiz = null;
      this.onToast(q.done ? 'Quiz closed' : 'Quiz left unfinished (not logged) · T → Theory quiz to take it again');
    } else if (e === 'menuPick') {
      const r = q.pick();
      if (r === 'close') this.quiz = null;
      else if (r === 'done') this.quizDone(q);
    }
  }

  /** The quiz over: logged for the trainee in the seat; a pass opens the course's drills. */
  private quizDone(q: Quiz): void {
    const t = this.trainees.current;
    const c = this.courseDefs[q.course];
    if (t) {
      this.trainees.log({ course: q.course, kind: 'quiz', name: 'Theory quiz', score: q.score, passed: q.passed, secs: this.t - q.startT });
      this.saveTrainees();
      this.gateMsg = '';
    }
    this.onToast(
      q.passed
        ? `Theory quiz passed: ${q.correct} / ${q.questions.length}${t ? ` · ${t.name}: the ${c.title.toLowerCase()} drills are open (T)` : ''}`
        : `Theory quiz: ${q.correct} / ${q.questions.length}, ${QUIZ_PASS} needed · T → Theory quiz to take it again`,
    );
  }

  trainingView(): TrainingPanelState {
    const pad = this.input.source === 'pad' || (this.input.padConnected && this.input.source !== 'keys');
    return {
      menu: this.menu.open ? { items: this.menu.items, sel: this.menu.sel, pad, machine: this.machine, who: this.traineeLine() } : null,
      quiz: this.quiz ? this.quiz.view(pad) : null,
      tour: this.tour.active ? { text: this.tour.text(pad), n: this.tour.step + 1, of: this.tour.count, pad } : null,
    };
  }

  /** The haul drill (in the truck): to the loader, loaded, to the dump bay; three loads. */
  private startHaul(): void {
    if (this.terrain.site) {
      this.onToast(`The haul drill is in the built-in pit: ${BACK_TO_PIT}`);
      return;
    }
    if (!this.gateOk('truck', 'drill')) return;
    if (this.machine !== 'truck' && !this.switchMachine('truck', true)) return;
    if (this.training.current >= 0) this.training.stop();
    this.face.stop();
    this.endShift();
    this.tipped = false;
    this.tipT = 0;
    this.haul.start(this.truck, this.world);
    this.truckLeft = this.t;
  }

  /**
   * Climb across to the other machine (M): only at a standstill. The one left
   * is shut down where it stands; the view is put back in the new cab.
   */
  switchMachine(to?: Machine, force = false): boolean {
    const next = to ?? (this.machine === 'dozer' ? 'truck' : 'dozer');
    if (next === this.machine) return true;
    if (this.replay) {
      this.onToast('Stop the replay first (⇧G)');
      return false;
    }
    if (next === 'truck' && this.terrain.site) {
      this.onToast(`The truck is in the built-in pit: ${BACK_TO_PIT}`);
      return false;
    }
    if (next === 'excavator' && this.terrain.site) {
      this.onToast(`The excavator is in the built-in pit: ${BACK_TO_PIT}`);
      return false;
    }
    if (next === 'excavator' && this.assessment.active) {
      this.onToast('The assessed run is for the dozer and the truck: finish it (G) before the excavator');
      return false;
    }
    const moving = this.machine === 'truck' ? this.truck.speed : this.machine === 'excavator' ? this.digger.speed : Math.abs(this.vehicle.speed);
    if (!force && moving > 0.3) {
      this.onToast('Stop before you climb out (M)');
      return false;
    }
    if (!force && this.tipped) {
      this.onToast('Recover the machine first (Backspace)');
      return false;
    }
    this.input.stop();
    this.dozerMount.reset();
    this.truckMount.reset();
    if (this.machine === 'truck') {
      const k = this.truck;
      k.stopEngine();
      k.v = 0;
      k.dir = 0;
      this.truckLeft = this.t;
      if (this.haul.active) this.haul.stop();
    } else if (this.machine === 'excavator') {
      const d = this.digger;
      d.stopEngine();
      d.hyd.locked = true;
      this.digLoad.stop();
      d.travel = false;
      this.digLeft = this.t;
    } else {
      const v = this.vehicle;
      v.engine = 'off';
      v.v = v.w = 0;
      this.dozerLeft = this.t;
    }
    this.machine = next;
    this.tipped = false;
    this.tipT = 0;
    this.surround.seeThrough = false;
    this.view.set({});
    if (this.assessment.active) this.assessment.note(this.obs, next === 'truck' ? 'Climbed into the articulated truck' : 'Climbed into the dozer');
    this.onToast(
      next === 'truck'
        ? 'In the articulated truck ADT-12 · Enter: start · E: forward · W gas, S brake · ↑↓ body · T: training menu (the haul drill) · M: back to the dozer · ⇧M: the excavator'
        : next === 'excavator'
          ? 'In the excavator EX-30 · Enter: start · ISO sticks: A/D swing, W/S stick, ↑↓ boom, ←→ bucket · R: travel · M: back to the dozer'
          : 'In the dozer DZ-07 · Enter: start · M: the truck · ⇧M: the excavator',
    );
    return true;
  }

  /** Lay a drill out (or again) and put the dozer at its start, blade carried. */
  private startDrill(i: number): void {
    if (!this.gateOk('dozer', 'drill')) return;
    if (this.machine !== 'dozer' && !this.switchMachine('dozer', true)) return;
    if (this.haul.active) this.haul.stop();
    this.face.stop();
    this.endShift();
    const p = this.training.start(i);
    this.teleport(p.x, p.z, p.yaw);
    const v = this.vehicle;
    v.lift = CARRY_LIFT;
    v.tilt = 0;
    v.load = 0;
    this.soilBusy = true;
    this.onToast(`${this.training.how(i)} · the 360 display shows the blade against the design · Y: see under the machine`);
  }

  /** Soil against the blade (skipped while nothing moves or settles). */
  private soilStep(): void {
    const v = this.vehicle;
    const b = v.blade;
    const key = `${b.cx.toFixed(3)},${b.cz.toFixed(3)},${b.yL.toFixed(3)},${b.yR.toFixed(3)},${b.ux.toFixed(4)}`;
    if (key === this.lastBlade && !this.soilBusy) return;
    this.lastBlade = key;
    const res = this.ground.push(b);
    this.soilBusy = res.area !== null;
    v.load += (res.load - v.load) * Math.min(1, SOIL_DT * 8);
    if (res.load > 0.3) v.loadDensity += (res.density - v.loadDensity) * Math.min(1, SOIL_DT * 4);
    this.loadSoil = res.loadSoil;
    if (res.area) this.marks.erase(res.area[0], res.area[1], res.area[2], res.area[3], (x, z) => this.ground.height(x, z));
  }

  /** The ripper's shank, down and moving forward, breaks up rock and road base where it goes. */
  private rip(dt: number): void {
    const v = this.vehicle;
    let whole = 0;
    if (v.ripper > 0.25 && v.speed > 0.02) {
      const p = this.tmp.set(0, 0, RIPPER_Z).applyMatrix4(v.matrix);
      whole = this.ground.rip(p.x, p.z, v.ripper * RIPPER_DEPTH);
    } else if (v.ripper > 0.25) whole = v.ripLoad;
    v.ripLoad += (whole - v.ripLoad) * Math.min(1, dt * 3);
  }

  /** Time stands still (the holo room, to explain something): all is drawn and answers, nothing moves. */
  hold = false;

  /** Once per frame, before rendering. */
  update(head: Camera, frame: number): void {
    // (Held, a step too short to see rather than none: speeds are worked out over it.)
    const dt = this.hold ? 1e-6 : frame;
    this.t += dt;
    const t = this.t;
    const v = this.vehicle;
    const k = this.truck;
    // The quiz answers with the menu's keys.
    this.input.menuOpen = this.menu.open || !!this.quiz;
    this.input.twoPedals = this.machine === 'truck';
    this.input.replaying = !!this.replay;
    // The trainee's time in the simulator (live, on screen).
    if (this.trainees.current && !this.replay && this.input.enabled && this.trainees.seat(this.course, dt)) this.saveTrainees();
    this.input.flying = !!this.replay && this.view.mode === 'free';
    const c = this.input.poll(dt);
    Object.assign(this.view.fly, this.input.fly);
    // Gone over: nothing answers the controls until it is recovered (Backspace).
    if (this.tipped) c.throttle = c.steer = c.lift = c.tilt = 0;
    for (const e of this.input.take()) this.onEvent(e);
    this.tourStep();
    this.view.adjust(this.input.look, dt, t);
    const truck = this.machine === 'truck';
    const engaged = (this.input.driving || !!this.input.override) && !this.tipped && !this.replay;
    const digging = this.machine === 'excavator';
    v.engaged = this.machine === 'dozer' && engaged;
    k.engaged = truck && engaged;
    this.digger.engaged = digging && engaged;
    this.locate();

    // What the machine driven can run into: near obstacles, the trucks where they are now, the other machine.
    this.obstacles.length = 0;
    const pit = !this.terrain.site;
    const a = this.act;
    if (pit) {
      for (const o of this.props.obstacles) if (Math.abs(o.x - a.x) < 45 && Math.abs(o.z - a.z) < 45) this.obstacles.push(o);
      this.traffic.obstacles(this.obstacles);
      this.haul.obstacles(this.obstacles);
      this.face.obstacles(this.obstacles);
      if (this.machine !== 'dozer') {
        const fp = v.footprint(0);
        fp.name = 'dozer';
        this.obstacles.push(fp);
      }
      if (!truck) k.boxes(this.obstacles);
      if (!digging) this.obstacles.push(this.digger.footprint(0));
    }
    this.workers.obstacles(this.obstacles);
    this.lightVehicles.obstacles(this.obstacles);

    if (this.replay) {
      // Replay: the machine where it was; nothing is driven, the soil stays as it is now.
      this.playBack(dt);
    } else if (truck) {
      // The accelerator in N does nothing: say why (now and then), so the truck never seems stuck.
      const loading = this.haul.active && this.haul.phase === 'loading';
      if (k.engaged && k.engine === 'running' && k.dir === 0 && c.throttle > 0.5 && k.speed < 0.3 && !loading && t - this.gasHintAt > 5) {
        this.gasHintAt = t;
        const pad = this.input.source === 'pad';
        this.onToast(`Selector in N: ${pad ? 'RB' : 'E'} for forward, ${pad ? 'LB' : 'Q'} for reverse, then the accelerator`);
      }
      const n = Math.max(1, Math.ceil(dt * 60 - 1e-6));
      // What slid out of the body over the whole frame (each step reports its own).
      let spilled = 0;
      for (let i = 0; i < n; i++) {
        k.step(dt / n, c, this.world);
        spilled += k.spilled;
      }
      k.spilled = spilled;
    } else if (digging) {
      const d = this.digger;
      Digger.map(c, d.travel, this.digCmd);
      d.analog = this.input.source === 'pad' && !this.input.override;
      const n = Math.max(1, Math.ceil(dt * 60 - 1e-6));
      d.endHit = 0;
      for (let i = 0; i < n; i++) d.step(dt / n, this.digCmd, this.world, this.ex30, this.digSoil);
      const done = this.digLoad.update(t, d.fill, d.bumps, k.payload);
      if (done) this.digLoadDone(done);
      if (d.blocked === 'machine' && t - this.digHitAt > 4) {
        this.digHitAt = t;
        this.onToast('Something in the way of the tracks: back off, or swing round it');
      }
      // The load chart and the balance (block E2): over the rated load where the bucket is, or the centre of
      // gravity close to an edge of the tracks. Said once as it starts (again after 6 s of it), and beeped.
      const st = d.statics.stab;
      const over = d.engine === 'running' && st.load > 0.2 && st.load > st.rated;
      const tip = d.engine === 'running' && st.margin < TIP_MARGIN;
      if ((over && !this.digOver) || (tip && !this.digTip) || ((over || tip) && t - this.digChartAt > 6)) {
        this.digChartAt = t;
        this.onToast(tip ? `Near tipping: the balance ${Math.max(0, st.margin).toFixed(2)} m from the ${st.edge} of the tracks · bring the load in and down` : `Over the load chart: ${st.load.toFixed(1)} t at ${st.radius.toFixed(1)} m, rated ${st.rated.toFixed(1)} t here · bring it in, or put it down`);
      }
      this.digOver = over;
      this.digTip = tip;
      // The payload scale (block E3): what it weighed, and each bucket tipped into the truck added to its total.
      for (const ev of d.scaleEvents.splice(0)) {
        if (ev === 'void')
          this.onToast(`Weighing void: ${d.scale.why === 'jerk' ? 'the boom jerked' : 'the lift stopped short'} · lift steadily through a metre or so to weigh the bucket`);
      }
      // Emptied: what is left in it under a sixth of the most it held since it last emptied (a little sticks);
      // then it waits for the last of it to go before it counts what goes in next.
      if (this.digPeak < 0) {
        if (d.fill < 0.05) this.digPeak = 0;
      } else this.digPeak = Math.max(this.digPeak, d.fill);
      if (this.digPeak > 0.15 && d.fill < Math.max(0.05, this.digPeak / 6)) {
        this.digPeak = -1;
        const sc = d.scale;
        const res = sc.emptied(this.digPourTo === 'truck');
        // A bucket into a work face truck, for the shift's loading (block E11): how much went in, weighed or not, how full it was.
        const lp = this.loadPass;
        if (lp.fleet && this.digPourTo === 'truck' && this.shift.active) this.shiftFr.load.passes.push({ fleet: lp.fleet, mass: lp.mass, weighed: res === 'added', share: lp.vol / (EX30_BUCKET_M3 * bucketMaterial(lp.soil).fill) });
        lp.fleet = '';
        lp.mass = lp.vol = 0;
        if (res === 'added' && sc.remaining <= 0.05) this.onToast(`Scale: the truck is at its target · ${sc.total.toFixed(1)} t in ${sc.passes} passes · . for the next truck`);
        else if (res === 'unweighed') this.onToast('Scale: that bucket went in unweighed (lift steadily to weigh it): the total is short of the load');
      }
      if (d.lockedTry && t - this.digLockAt > 5) {
        this.digLockAt = t;
        this.onToast(`The safety lock lever is up: nothing moves · ${this.input.source === 'pad' ? 'LB' : 'Q'} lowers it`);
      }
      // The cab monitor (block E4): drawn a few times a second while the cab looks at it; its lamps said as they light.
      this.digMonitor(t);
      // The load (block E5): spilling off the way, said once a carry; wet clay left stuck, once a dump.
      if (d.spilled - this.digSpillSaid > 0.08 && t - this.digSpillAt > 8) {
        const why = d.spillOver === 'lip' ? "the bucket isn't curled in: curl it before lifting and swinging" : d.spillOver === 'side' ? 'the swing started or stopped too hard: ease it on and off' : 'swinging fast with the bucket out: tuck the stick in, swing slower';
        this.onToast(`Spilling: ${(d.spilled - this.digSpillSaid).toFixed(2)} m³ off the heap over the ${d.spillOver || 'lip'} · ${why}`);
        this.digSpillSaid = d.spilled;
        this.digSpillAt = t;
        // (Counted from where it began to run off: a spill builds up over a carry.)
      } else if (t - this.digSpillAt > 8 && d.spillRate < 0.01) this.digSpillSaid = d.spilled;
      if (d.stuck > 0.05 && d.fill <= d.stuck + 0.01 && !this.digStuckSaid) {
        this.digStuckSaid = true;
        this.onToast(`Wet clay stuck in the bucket: ${d.stuck.toFixed(2)} m³ · knock it out (tip it right open on its stop) or shake it (${this.input.source === 'pad' ? 'right stick' : '← →'} quickly)`);
      } else if (d.stuck < 0.02) this.digStuckSaid = false;
    } else {
      // Drive in steps of at most 1/60 s; the soil moves at a steady 30 Hz whatever the frame rate,
      // so it slumps and spills the same on every headset.
      const n = Math.max(1, Math.ceil(dt * 60 - 1e-6));
      for (let i = 0; i < n; i++) {
        v.step(dt / n, c, this.world);
        this.rip(dt / n);
        this.soilAcc += dt / n;
        if (this.soilAcc >= SOIL_DT) {
          this.soilAcc = Math.min(this.soilAcc - SOIL_DT, SOIL_DT);
          this.soilStep();
        }
      }
    }
    const truckNow = this.machine === 'truck';
    const dozerNow = this.machine === 'dozer';
    this.locate();
    const b = v.blade;
    // The haul drill: the loader, the spot, the payload, the dump.
    if (pit) {
      this.haul.update({ t, dt, truck: k, world: this.world, looking: truckNow && this.gaugesInView(head), guidance: this.guidance.enabled && this.view.mode !== 'table' });
      if (this.face.active) {
        // Which side the bucket is on: one blast calls the next truck to that side's bay, if it is free.
        const T = this.ex30.toothTip(this.gv3);
        this.face.lastSide = T.x >= FACE.stand.x ? 1 : -1;
        this.face.update(t, dt, this.world, (x, z) => this.ground.height(x, z), this.digger.footprint(0), this.adt.group.visible ? k : null);
      }
      if (this.shift.active) this.updateShift(t, dt);
      this.shiftHorn = false;
      if (this.bucketWatch) this.watchBucket(this.bucketWatch);
      if (this.haul.active) for (const [kk, vv] of Object.entries(this.haul.summary())) this.assessment.extra[kk] = vv;
    }
    this.people(t, dt);
    this.lightVehicles.update(dt, this.pose(), (x, z) => this.ground.height(x, z));
    // Rain soaks the ground (less grip, longer to stop); dry weather dries it slowly.
    this.wet = this.weather.rain ? Math.min(1, this.wet + dt / 40) : Math.max(0, this.wet - dt / 180);
    v.wet = k.wet = this.digger.wet = this.wet;
    if (this.scenario && !this.replay) for (const e of this.scenario.tick(dt)) this.scenarioDo(e.act, e.at);
    this.tipping(dt);
    if (pit && dozerNow) this.props.update(dt, this.tmp.set(v.x, v.y, v.z), v.yaw, v.y, b);

    // Track prints under each track's middle.
    if (dozerNow) {
      const fx = -Math.sin(v.yaw);
      const fz = -Math.cos(v.yaw);
      const h = (x: number, z: number) => this.ground.height(x, z);
      for (const side of [0, 1] as const) {
        const lx = side === 0 ? -1.275 : 1.275;
        this.marks.lay(side, v.x + lx * Math.cos(v.yaw) - 0.2 * Math.sin(v.yaw), v.z - lx * Math.sin(v.yaw) - 0.2 * Math.cos(v.yaw), fx, fz, h);
      }
    }
    this.marks.flush();
    // Where the patch may jump next (the other machines, each drill's start): their ground made ahead.
    if (t >= this.warmT) {
      this.warmT = t + 1;
      const drills = (this.drillStarts ??= Array.from({ length: DRILL_COUNT }, (_, i) => this.training.startPose(i)));
      this.ground.warmPlaces = pit ? [{ x: v.x, z: v.z }, { x: this.truck.x, z: this.truck.z }, { x: this.digger.x, z: this.digger.z }, ...drills] : [];
    }
    this.settleGround(dt);
    this.gradeStep(dt, t);
    this.ground.update(a.x, a.z);
    // (On the holo table the ground's detail goes by how large it is seen: tableGround().)
    if (!this.view.external) {
      this.terrain.updateLod(a.x, a.z);
      this.terrain.showBeyond(true);
    }
    if (pit) this.traffic.update(dt, this.machineBoxes());

    // The dozer: pose, blade, sticks, belts, monitor (settled, then left alone while it stands shut down).
    const dz = this.dozer;
    dz.group.matrix.copy(v.matrix);
    if (dozerNow || t - this.dozerLeft < 0.6) {
      const at = this.attitude;
      at.pitch = v.pitch;
      at.roll = v.roll;
      at.heading = (((-v.yaw * 180) / Math.PI) % 360 + 360) % 360;
      at.elevation = v.y;
      at.speed = v.speed;
      at.bladeGap = v.bladeGap;
      at.noseLift = v.noseLift;
      at.blocked = v.blocked;
      at.overload = v.overload;
      at.gear = v.gear;
      dz.update(t, dt, {
        lift: v.lift,
        tilt: v.tilt,
        stickL: [v.controls.steer, v.controls.throttle],
        stickR: [v.controls.tilt, -v.controls.lift],
        beltL: v.beltL,
        beltR: v.beltR,
        rpm: v.rpm,
        gear: v.gearLabel,
        speed: Math.abs(v.speed),
        load: v.load,
        loadSlow: v.pushStart,
        loadStall: v.pushStall,
        ripper: v.ripper,
        ground: v.under.short,
        cutting: v.load > 0.5 ? `${v.cutting.short} · LOAD ${SOILS[this.loadSoil].short}` : v.cutting.short,
        faults: this.faultList(),
        mode: v.engine === 'off' ? 'OFF' : v.engine === 'cranking' ? 'START' : !v.engaged ? 'PARK' : this.input.source === 'pad' ? 'PAD' : 'KEYS',
        attitude: this.attitude,
      });
    }
    this.updateTruck(t, dt);

    // The 360 cameras (they take their pictures after the view is drawn) and the drill's numbers: the dozer's.
    this.training.update(t);
    const sv = this.surround;
    sv.info = this.training.info(b, t);
    if (dozerNow) {
      const ss = this.surroundState;
      ss.x = v.x;
      ss.y = v.y;
      ss.z = v.z;
      ss.yaw = v.yaw;
      ss.reversing = v.v < -0.1;
      sv.update(ss, t);
      // The cameras run flat out while their pictures are looked at (the display in view, or
      // see-through), else at a quarter of the rate, just keeping the memory of the ground fresh.
      // On a phone-class GPU (lite) at half the rate, watched or not.
      sv.everyN = (sv.seeThrough || this.surroundWatched || this.displayInView(head) ? 1 : 4) * quality().surroundEvery;
      // (Not for the holo table: nobody sits in the cab.)
      sv.active = this.surroundDue = !this.view.external;
    } else {
      sv.active = false;
      this.surroundDue = false;
    }

    if (truckNow) this.truckEffects(dt);
    else if (dozerNow) this.effects(dt);
    this.updateDigger(t, dt);
    // The load's rocks off the tail (and lying on the pile after, whichever machine is driven).
    this.spill.update(dt, truckNow && !this.replay ? this.truck.spilled : 0, this.truck.rear, this.truck.tip, this.world);
    this.lumps.update(dt, this.world, dozerNow ? this.vehicle.blade : null);
    this.placeCamera(head.position, dt);
    this.edges.update(t, a.x, a.y, a.z);
    this.observe(head, dt);
    if (!this.replay) this.assessment.update(this.obs);
    this.assist(t, sv.info);
    this.workLights();
    this.publish(t, frame);
    this.sky.position.copy(this.camPos);
    this.stars.position.copy(this.camPos);
    // On the sand table the mine floats in the room: no sky round it.
    this.sky.visible = this.view.mode !== 'table' && !this.murky && !this.weather.night;
    this.stars.visible = this.view.mode !== 'table' && !this.murky && this.weather.night;
    this.sky.material.uniforms.time.value = t;
    this.dust.update(dt, this.camPos);
    this.rain.update(dt, this.camPos, this.weather.rain && this.view.mode !== 'table');
    this.followSun();
    head.updateMatrixWorld();
    this.updateWalk(head, t, dt);
    if (this.live.pointing) this.live.update(t, this.camPos, this.heightAt(this.live.marker.position.x, this.live.marker.position.z));
    this.hear(head, dt);
    if (this.view.shadowDue) this.renderer.shadowMap.needsUpdate = true;
    this.mirrorsDue = truckNow && this.view.mode === 'cab' && !this.replay;
    this.digCamsDue = this.machine === 'excavator' && this.view.mode === 'cab' && !this.replay;
    const dark = this.ghostsOn && (this.weather.night || this.weather.dusk) && this.view.mode === 'cab' && !this.eyeOverride;
    this.ghosts.dozer.update(dark && dozerNow);
    this.ghosts.truck.update(dark && truckNow);
  }

  /** Where the machine driven is this frame (the truck: halfway along it, its worse roll). */
  private locate(): void {
    const a = this.act;
    if (this.machine === 'truck') {
      const k = this.truck;
      a.x = (k.x + k.rx) / 2;
      a.z = (k.z + k.rz) / 2;
      a.y = (k.y + k.yR) / 2;
      a.yaw = k.yawR + k.phi / 2;
      a.speed = k.v;
      a.pitch = k.pitch;
      a.roll = Math.abs(k.rollF) > Math.abs(k.rollR) ? k.rollF : k.rollR;
    } else if (this.machine === 'excavator') {
      const d = this.digger;
      a.x = d.x;
      a.z = d.z;
      a.y = d.y;
      a.yaw = d.yaw;
      a.speed = d.v;
      a.pitch = d.pitch;
      a.roll = d.roll;
    } else {
      const v = this.vehicle;
      a.x = v.x;
      a.z = v.z;
      a.y = v.y;
      a.yaw = v.yaw;
      a.speed = v.speed;
      a.pitch = v.pitch;
      a.roll = v.roll;
    }
  }

  /** Both machines' footprints, for the haul trucks and the excavator to keep clear of. */
  private machineBoxes(): RoadBox[] {
    const out = this.machineBoxes_;
    out.length = 0;
    const v = this.vehicle;
    const fp = v.footprint(0);
    out.push({ x: fp.x, y: v.y, z: fp.z, yaw: v.yaw, hx: fp.hx ?? 0, hz: fp.hz ?? 0, moving: Math.abs(v.speed) > 0.3 || Math.abs(v.w) > 0.05 });
    const tmp = this.boxTmp;
    tmp.length = 0;
    this.truck.boxes(tmp);
    const moving = this.truck.speed > 0.3;
    for (const o of tmp) out.push({ x: o.x, y: o.y0 + 1, z: o.z, yaw: o.yaw ?? 0, hx: o.hx ?? 0, hz: o.hz ?? 0, moving });
    const d = this.digger;
    const df = d.footprint(0);
    out.push({ x: d.x, y: d.y, z: d.z, yaw: d.yaw, hx: df.hx ?? 0, hz: df.hz ?? 0, moving: d.speed > 0.2 || Math.abs(d.w) > 0.05 });
    return out;
  }

  /** The truck's model and its cab screens (settled, then left alone while it stands shut down). */
  private updateTruck(t: number, dt: number): void {
    const k = this.truck;
    if (this.machine !== 'truck' && t - this.truckLeft > 0.6 && !this.haul.active) return;
    const s = this.ts;
    const c = k.controls;
    s.phi = k.phi;
    s.spinF = k.spinF;
    s.spinR = k.spinR;
    s.tip = k.tip;
    s.payload = k.payload;
    s.steer = c.steer;
    s.lift = c.lift;
    s.dir = k.dir;
    s.rpm = k.rpm;
    s.gear = k.gearLabel;
    s.speed = Math.abs(k.v) * 3.6;
    s.brake = k.brake;
    s.limit = this.machine === 'truck' ? this.obs.limit : this.haul.limit;
    s.retarder = k.retarder;
    s.retarding = k.retarding;
    s.wheels = k.wheels;
    s.leanF = k.leanF;
    s.leanR = k.leanR;
    s.pitch = k.pitch;
    s.roll = k.rollR;
    s.heading = (((-k.yawF * 180) / Math.PI) % 360 + 360) % 360;
    s.engine = k.engine;
    s.mode = k.engine === 'off' ? 'OFF' : k.engine === 'cranking' ? 'START' : !k.engaged ? 'PARK' : this.input.source === 'pad' ? 'PAD' : 'KEYS';
    const h = this.haul;
    s.passes = h.active ? h.passes : 0;
    s.lastPass = h.active ? h.lastPass : 0;
    s.band = BAND;
    s.status = h.active ? h.status : k.payload > 0.5 ? 'LOADED' : 'EMPTY';
    const f = s.faults;
    f.length = 0;
    if (k.hydraulicFault) f.push('HYD FAULT');
    if (k.overheat) f.push('OVERHEAT');
    if (k.brakeFade) f.push('BRAKE FADE');
    if (k.tip > BODY_UP && k.speed > 0.3) f.push('BODY UP');
    this.adt.update(t, dt, s, k.front, k.rear);
  }

  /** Dust off the tyres, the load pouring out of the tail, exhaust from the stack. */
  private truckEffects(dt: number): void {
    const k = this.truck;
    const p = this.tmp;
    const vel = this.tmp2;
    const sp = Math.abs(k.v);
    if (sp > 2) {
      this.dustAcc[0] += dt * (sp * 1.2);
      while (this.dustAcc[0] >= 1) {
        this.dustAcc[0] -= 1;
        const side = Math.random() < 0.5 ? -1 : 1;
        // Behind the bogie going forward, ahead of the front axle reversing.
        const m = k.v > 0 ? k.rear : k.front;
        p.set(side * ADT.track + (Math.random() - 0.5) * 0.5, 0.3, k.v > 0 ? ADT.bogie + 0.9 : -1.0).applyMatrix4(m);
        vel.set((Math.random() - 0.5) * 0.8, 0.4 + Math.random() * 0.5, (Math.random() - 0.5) * 0.8);
        this.dust.emit(p, vel, 4 + Math.random() * 3, 0.6, 2.8 + Math.random() * 1.6, 0.05 + Math.min(0.05, sp * 0.004), DUST_COLOUR, 0.1);
      }
    }
    // Rock sliding out of the tail: a cloud where it lands.
    if (k.spilled > 0) {
      this.dustAcc[1] += dt * 8 + k.spilled * 3;
      while (this.dustAcc[1] >= 1) {
        this.dustAcc[1] -= 1;
        p.copy(k.landing).add(vel.set((Math.random() - 0.5) * 3, 0.4 + Math.random() * 1.2, (Math.random() - 0.5) * 3));
        vel.set((Math.random() - 0.5) * 1.4, 0.5 + Math.random() * 0.8, (Math.random() - 0.5) * 1.4);
        this.dust.emit(p, vel, 5 + Math.random() * 4, 0.8, 4 + Math.random() * 3, 0.13, DUST_COLOUR, 0.16);
      }
    }
    if (k.engine === 'off' && k.rpm < 60) {
      this.turbo.truck.reset();
      return;
    }
    let power = Math.max(0, Math.min(1, (k.rpm - 800) / 1100)) * (0.5 + 0.5 * Math.min(1, Math.max(0, k.controls.throttle) + k.payload / ADT.rated));
    const soot = this.turbo.truck.update(dt, power, k.rpm);
    power = Math.max(power, k.puff * 0.95);
    this.dust.emitExhaust(p.copy(this.adt.exhaust).applyMatrix4(k.front), k.engine === 'cranking' ? dt * 0.3 : dt, power, soot);
  }

  private readonly faults: string[] = [];
  private faultList(): string[] {
    const f = this.faults;
    f.length = 0;
    const m = this.machine === 'truck' ? this.truck : this.vehicle;
    if (m.hydraulicFault) f.push('HYD FAULT');
    if (m.overheat) f.push('OVERHEAT');
    if (m.brakeFade) f.push('BRAKE FADE');
    return f;
  }

  // ---- people, guidance, the assessed run, the instructor ---------------------------

  private readonly poseOut: DozerPose = { x: 0, z: 0, yaw: 0, speed: 0 };
  private readonly truckGap = (px: number, pz: number) => this.truck.gap(px, pz);
  /** The machine driven as the workers see it. */
  private pose(): DozerPose {
    const a = this.act;
    const p = this.poseOut;
    p.x = a.x;
    p.z = a.z;
    p.yaw = a.yaw;
    p.speed = a.speed;
    p.gap = this.machine === 'truck' ? this.truckGap : undefined;
    p.length = this.machine === 'truck' ? 1.45 : 1;
    return p;
  }

  /** Stop the machine driven dead (a person struck, a rollover). */
  private halt(knock: number): void {
    if (this.machine === 'truck') {
      const k = this.truck;
      k.v = 0;
      k.shake = Math.min(1.5, k.shake + knock);
    } else if (this.machine === 'excavator') {
      const d = this.digger;
      d.vL = d.vR = 0;
      d.shake = Math.min(1.5, d.shake + knock);
    } else {
      const v = this.vehicle;
      v.v = 0;
      v.w = 0;
      v.shake = Math.min(1.5, v.shake + knock);
    }
  }

  /** Move the people; a person struck stops the machine dead and is recorded. */
  private people(t: number, dt: number): void {
    const ev = this.workerEvents;
    ev.length = 0;
    const d = this.pose();
    this.workers.update(t, dt, d, (x, z) => this.ground.height(x, z), ev);
    const gap = (px: number, pz: number) => (d.gap ? d.gap(px, pz) : footprintDistance(d.x, d.z, d.yaw, px, pz));
    for (const e of ev) {
      const side = sideOf(d.x, d.z, d.yaw, e.worker.x, e.worker.z);
      if (e.kind === 'struck') {
        // Knocked clear of the tracks (so the machine is stopped by them, not over them).
        const w = e.worker;
        let dx = w.x - d.x;
        let dz = w.z - d.z;
        const l = Math.hypot(dx, dz) || 1;
        dx /= l;
        dz /= l;
        for (let k = 0; k < 40 && gap(w.x, w.z) < 0.9; k++) {
          w.x += dx * 0.1;
          w.z += dz * 0.1;
        }
        this.halt(0.6);
        this.sound.hit(0.5);
        this.input.stop();
        this.onToast(`⚠ PERSON STRUCK (${side}) · machine stopped and parked · call it in: the run fails`);
        this.assessment.struck(this.obs, `${e.worker.name} (${side})`);
      } else if (e.kind === 'near') {
        this.assessment.near(this.obs, e.gap, side);
      }
    }
  }

  /** Held past its tipping angle (on a pile's flank, across a batter) the machine goes over. */
  private tipped = false;
  private tipT = 0;
  private tipping(dt: number): void {
    if (this.replay || this.tipped) return;
    const truck = this.machine === 'truck';
    // The truck goes over sooner with its body up: the load high and to one side.
    const limit = truck ? (this.truck.tip > 0.35 ? TRUCK_TIP_BODY : TRUCK_TIP) : TIP_ROLL;
    this.tipT = Math.abs(this.act.roll) > limit ? this.tipT + dt : 0;
    if (this.tipT < (truck ? 1.0 : 1.5)) return;
    this.tipped = true;
    this.halt(1.5);
    this.input.stop();
    this.sound.hit(1);
    this.onToast(
      truck && this.truck.tip > 0.35
        ? '⚠ ROLLOVER: the truck went over tipping on a side slope · stay in the seat, belted · Backspace: recover it'
        : '⚠ ROLLOVER: the machine has gone over · stay in the seat, belted, hands on · Backspace: recover it',
    );
    this.assessment.rolled(this.obs);
  }

  /** What the run watches: the machine, the operator's head, the conditions. */
  private observe(head: Camera, dt: number): void {
    const v = this.vehicle;
    const k = this.truck;
    const a = this.act;
    const truck = this.machine === 'truck';
    const o = this.obs;
    o.t = this.t;
    o.dt = dt;
    o.machine = this.machine;
    if (truck) {
      // Placed by the front axle (as a replay puts it back); lift is the body, tilt the hitch.
      o.x = k.x;
      o.y = k.y;
      o.z = k.z;
      o.yaw = k.yawF;
      o.pitch = k.pitch;
      o.roll = a.roll;
      o.speed = k.v;
      o.v = k.v;
      o.gear = k.gear;
      o.lift = k.tip;
      o.tilt = k.phi;
      o.ripper = 0;
      o.load = k.payload;
      o.rpm = k.rpm;
      o.engine = k.engine;
      o.blocked = k.blocked === 'slope' ? 'steep' : k.blocked;
      o.bladeGap = 1;
      o.body = k.tip;
      const c = k.controls;
      o.gas = Math.max(0, c.throttle);
      o.brakePedal = Math.max(0, -c.throttle, c.brake ?? 0);
      o.dir = k.dir;
      o.retarder = k.retarder;
      o.loaded = k.payload > 0.5 * ADT.rated;
      const loadedDown = o.loaded && Math.abs(k.v) > 1 && Math.sin(k.pitch) * Math.sign(k.v) < -RAMP_GRADE;
      speedLimit('truck', k.x, k.z, !!this.terrain.site, loadedDown, this.lim);
      o.faults.hydraulic = k.hydraulicFault;
      o.faults.overheat = k.overheat;
    } else if (this.machine === 'excavator') {
      // The excavator: lift is the boom, tilt the swing (no assessed run in it yet: what the zones and people need).
      const d = this.digger;
      o.x = d.x;
      o.y = d.y;
      o.z = d.z;
      o.yaw = d.yaw;
      o.pitch = d.pitch;
      o.roll = d.roll;
      o.speed = d.v;
      o.v = d.v;
      o.gear = 1;
      o.lift = d.boom;
      o.tilt = d.swing;
      o.ripper = 0;
      o.load = 0;
      o.rpm = d.rpm;
      o.engine = d.engine;
      o.blocked = d.blocked === 'machine' ? 'hit' : d.blocked === 'steep' ? 'slope' : d.blocked === 'edge' ? 'edge' : 'none';
      o.bladeGap = 1;
      o.body = 0;
      o.gas = o.brakePedal = 0;
      o.dir = d.v < -0.05 ? -1 : 1;
      o.retarder = o.loaded = false;
      speedLimit('dozer', d.x, d.z, !!this.terrain.site, false, this.lim);
      o.faults.hydraulic = d.hydraulicFault;
      o.faults.overheat = d.overheat;
    } else {
      o.x = v.x;
      o.y = v.y;
      o.z = v.z;
      o.yaw = v.yaw;
      o.pitch = v.pitch;
      o.roll = v.roll;
      o.speed = v.speed;
      o.v = v.v;
      o.gear = v.gear;
      o.lift = v.lift;
      o.tilt = v.tilt;
      o.ripper = v.ripper;
      o.load = v.load;
      o.rpm = v.rpm;
      o.engine = v.engine;
      o.blocked = v.blocked;
      o.bladeGap = v.bladeGap;
      o.body = 0;
      o.gas = o.brakePedal = 0;
      o.dir = 1;
      o.retarder = o.loaded = false;
      speedLimit('dozer', v.x, v.z, !!this.terrain.site, false, this.lim);
      o.faults.hydraulic = v.hydraulicFault;
      o.faults.overheat = v.overheat;
    }
    o.limit = this.lim.limit;
    o.zone = this.lim.zone;
    o.driving = this.input.driving || !!this.input.override;
    this.zoneNotice(o);
    // The head relative to the cab: yaw + left, pitch + up.
    const f = this.tmp.setFromMatrixColumn(head.matrixWorld, 2).negate();
    o.headYaw = Math.atan2(-f.x, -f.z);
    o.headPitch = Math.asin(Math.max(-1, Math.min(1, f.y)));
    o.view = this.view.mode;
    o.orbit = null;
    o.walked = this.walk.finished ? this.walk.endT : null;
    if (this.view.mode === 'chase') {
      const dx = this.camPos.x - a.x;
      const dz = this.camPos.z - a.z;
      if (Math.hypot(dx, dz) < 35) {
        // 0 from behind, + round to the right.
        const back = dx * Math.sin(a.yaw) + dz * Math.cos(a.yaw);
        const right = dx * Math.cos(a.yaw) - dz * Math.sin(a.yaw);
        o.orbit = Math.atan2(right, back);
      }
    }
    // The 360 view looked at squarely (not just somewhere in sight): a check behind; the gauges or it: the pre-start look.
    const camera = !truck && (this.surroundLooked || this.lookingAt(head, this.surround.display.getWorldPosition(this.lisPos), 22));
    o.cameraWatched = camera;
    o.displayWatched = camera || this.gaugesInView(head);
    o.belt = this.belt;
    o.horn = this.hornHeld;
    o.lights = this.lights;
    o.dark = this.dim;
    o.edge = this.edges.nearest;
    let person = Infinity;
    for (const w of this.workers.list) if (w.state !== 'down') person = Math.min(person, Math.hypot(w.x - a.x, w.z - a.z));
    o.person = person;
    // A knock this frame (the shake jumps) against something named.
    const shake = truck ? k.shake : v.shake;
    o.hit = null;
    if ((truck ? k.blocked : v.blocked) === 'hit' && shake > this.lastHitShake + 0.2) {
      let best: Obstacle | null = null;
      let bd = Infinity;
      for (const ob of this.obstacles) {
        const dd = truck ? k.gap(ob.x, ob.z) : Math.hypot(ob.x - v.x, ob.z - v.z);
        if (dd < bd) {
          bd = dd;
          best = ob;
        }
      }
      o.hit = best?.name ?? 'an obstacle';
    }
    this.lastHitShake = shake;
    o.drill = truck ? (this.haul.active ? { name: this.haul.name, score: this.haul.score } : null) : this.training.current >= 0 ? { name: this.training.name, score: this.training.score } : null;
  }

  /** Is the cab's own monitor (the gauges on the right pillar) in front of the eyes? */
  private gaugesInView(head: Camera): boolean {
    if (this.machine === 'truck') return this.lookingAt(head, this.lisPos.copy(ADT_DISPLAY).applyMatrix4(this.truck.front), 25);
    return this.lookingAt(head, this.lisPos.set(0.56, CAB_FLOOR + 0.93, -0.56).applyMatrix4(this.vehicle.matrix), 25);
  }

  /** From the seat, is the head pointed within deg of a point (mine frame)? Only in the cab view. */
  private lookingAt(head: Camera, p: Vector3, deg: number): boolean {
    if (this.view.mode !== 'cab' || this.eyeOverride) return false;
    const L = this.listener.multiplyMatrices(this.view.cab, head.matrixWorld);
    const eye = this.tmp.setFromMatrixPosition(L);
    const fwd = this.tmp2.setFromMatrixColumn(L, 2).normalize().negate();
    const at = p.sub(eye).normalize();
    return fwd.dot(at) > Math.cos((deg * Math.PI) / 180);
  }

  /** The AR guidance and its task card. */
  private assist(t: number, info: ReturnType<Training['info']>): void {
    const v = this.vehicle;
    const b = v.blade;
    const g = this.guidance;
    const st = this.gs;
    const truck = this.machine === 'truck';
    const a = this.act;
    st.blade = b;
    st.machine = this.machine;
    st.focus[0] = a.x;
    st.focus[1] = a.z;
    st.route = truck && this.haul.active ? this.haul.route : null;
    st.routeColour = this.haul.routeColour;
    if (truck) st.matrix = this.cardMatrix.multiplyMatrices(this.truck.front, this.cardShift);
    else if (this.machine === 'excavator') st.matrix = this.cardMatrix.multiplyMatrices(this.ex30.upper.matrixWorld, this.digCardShift);
    else st.matrix = v.matrix;
    if (this.machine !== 'dozer') {
      st.endL = st.endR = null;
    } else if (info && (info.bladeL !== null || info.bladeR !== null)) {
      st.endL = info.bladeL;
      st.endR = info.bladeR;
      st.tolerance = info.tolerance;
      st.against = 'design';
    } else if (g.grade === null && g.design) {
      const u = b.halfW * 0.92;
      const dl = g.design(b.cx - b.ux * u, b.cz - b.uz * u);
      const dr = g.design(b.cx + b.ux * u, b.cz + b.uz * u);
      st.endL = dl === null ? null : b.yL - dl;
      st.endR = dr === null ? null : b.yR - dr;
      st.tolerance = 0.05;
      st.against = 'design';
    } else if (g.grade !== null) {
      st.endL = b.yL - g.grade;
      st.endR = b.yR - g.grade;
      st.tolerance = 0.05;
      st.against = 'design';
    } else {
      const u = b.halfW * 0.92;
      st.endL = b.yL - this.ground.height(b.cx - b.ux * u + b.vx * 0.3, b.cz - b.uz * u + b.vz * 0.3);
      st.endR = b.yR - this.ground.height(b.cx + b.ux * u + b.vx * 0.3, b.cz + b.uz * u + b.vz * 0.3);
      st.tolerance = 0.03;
      st.against = 'ground';
    }
    const drill = this.machine === 'dozer' && this.training.current >= 0;
    st.cut = drill ? this.training.cutAt : null;
    st.fill = drill ? this.training.fillAt : null;
    const hz = this.hazardList;
    hz.length = 0;
    for (const h of this.workers.hazards(this.pose())) hz.push(h);
    if (this.workers.detection) for (const h of this.lightVehicles.hazards(this.pose())) hz.push(h);
    // Machines close by: the trucks, the excavator, the loader, the other machine (once each).
    const seen = this.seenNames;
    seen.clear();
    for (const o of this.obstacles) {
      if (!o.name || !MACHINES.test(o.name) || hz.length >= 8 || seen.has(o.name)) continue;
      const d = truck ? this.truck.gap(o.x, o.z) : Math.hypot(o.x - a.x, o.z - a.z);
      if (d > 40) continue;
      if (/articulated|loader|dozer/i.test(o.name)) seen.add(o.name);
      hz.push({ x: o.x, y: o.y0, z: o.z, r: Math.max(o.hx ?? 2, o.hz ?? 2, o.r ?? 2) + 1.5, level: d < (truck ? 6 : 15) ? 1 : 0, label: `${o.name.toUpperCase()} ${d.toFixed(0)} m` });
    }
    st.hazards = hz;
    st.edges = this.edges.points;
    st.edgeCount = this.edges.nearest < 18 ? this.edges.count : 0;
    st.card = this.card(t);
    g.suspended = this.view.mode === 'table';
    g.update(t, st);
  }

  private readonly hazardList: Hazard[] = [];
  private readonly seenNames = new Set<string>();
  private readonly gs: GuidanceState = {
    blade: this.vehicle.blade,
    matrix: this.vehicle.matrix,
    endL: null,
    endR: null,
    tolerance: 0.05,
    against: 'ground',
    cut: null,
    fill: null,
    hazards: [],
    edges: new Float32Array(0),
    edgeCount: 0,
    card: { title: '', lines: [] },
    machine: 'dozer',
    focus: [0, 0],
    route: null,
    routeColour: '#41f0ff',
  };

  /** The task card: the job in hand and what matters now, most urgent first. */
  private card(t: number): Card {
    const v = this.vehicle;
    const k = this.truck;
    const truck = this.machine === 'truck';
    const ac = this.act;
    const a = this.assessment;
    const lines: CardLine[] = [];
    const dig = this.machine === 'excavator';
    const d = this.digger;
    let title = truck ? 'ARTICULATED TRUCK ADT-12' : dig ? 'EXCAVATOR EX-30' : 'DOZER DZ-07';
    let alert: string | undefined;
    // Alarms.
    const down = this.workers.list.find((w) => w.state === 'down');
    const close = this.workers.detection ? this.workers.list.filter((w) => w.state !== 'down' && w.level >= 2) : [];
    const hyd = truck ? k.hydraulicFault : dig ? d.hydraulicFault : v.hydraulicFault;
    const hot = truck ? k.overheat : dig ? d.overheat : v.overheat;
    const roll = Math.abs(ac.roll) * 57.3;
    if (this.tipped) alert = 'ROLLED OVER · STAY BELTED IN · CALL FOR HELP';
    else if (down) alert = 'PERSON STRUCK · STOP · PARK · CALL IT IN';
    else if (hyd) alert = truck ? 'HYDRAULIC FAILURE · STOP · BODY DOWN · PARK' : dig ? 'HYDRAULIC FAILURE · STOP · BUCKET DOWN · PARK' : 'HYDRAULIC FAILURE · STOP · BLADE DOWN · PARK';
    else if (hot) alert = 'ENGINE OVERHEATING · STOP · IDLE · PARK';
    else if (close.length) alert = `PERSON ${sideOf(ac.x, ac.z, ac.yaw, close[0].x, close[0].z).toUpperCase()} · STOP`;
    else if (truck && k.tip > BODY_UP && roll > 6) alert = `BODY UP ON A ${Math.round(roll)}° SIDE SLOPE · LOWER IT`;
    else if (truck && k.tip > BODY_UP && k.speed > 0.6) alert = 'BODY UP · STOP · LOWER IT BEFORE MOVING';
    else if (roll > (truck ? 15 : 18)) alert = `SIDE SLOPE ${Math.round(roll)}° · ROLLOVER RISK`;
    // At the edge dump the truck backs up to the berm on purpose: the drill's berm distance stands in for this.
    else if (this.edges.nearest < (truck ? 8 : 6.5) && !(truck && this.haul.atEdgeDump)) alert = `CREST ${this.edges.nearest.toFixed(1)} m · KEEP BACK`;
    if (this.replay) {
      const r = this.replay;
      title = `REPLAY · ${clock(r.t)} / ${clock(r.duration)} · ${r.rate}×`;
      const rec = r.record;
      lines.push({ text: `${rec.operator} · score ${rec.score} · ${rec.passed ? 'PASS' : 'FAIL'}`, colour: rec.passed ? '#41f08a' : '#ff6a5a' });
      for (const e of this.replayEvents.slice(-4)) lines.push({ text: `${clock(e.t)} ${e.text}`, colour: e.severity === 'info' ? '#9fb8c4' : e.severity === 'critical' || e.severity === 'major' ? '#ff6a5a' : '#ffb21a' });
      lines.push({ text: `${r.playing ? 'Space pause' : 'PAUSED · Space play'} · ↑ ↓ marks · U free camera · ⇧G stop`, colour: '#9fb8c4' });
      return { title, lines, alert: undefined };
    }
    const W = this.walk;
    if (W.active || (W.finished && this.t - this.walkShown < 30 && !this.shift.active)) {
      const steps = W.proc.steps;
      const name = (k: number) => steps[k].label.split(':')[0];
      title = `WALK-AROUND · ${W.count} OF ${steps.length}`;
      if (W.active) {
        if (W.pending >= 0) lines.push({ text: `${steps[W.pending].label} · 1 OK · 2 fault`, colour: '#41f0ff' });
        else if (W.next >= 0) lines.push({ text: `Next: ${steps[W.next].label}`, colour: '#41f0ff' });
        const rep = W.reports.map((r, k) => (r === 'fault' ? name(k) : '')).filter(Boolean);
        if (rep.length) lines.push({ text: `Faults reported: ${rep.join(', ')}`, colour: '#ffb21a' });
        lines.push({ text: 'On foot · J / L walk round · Z / ⇧Z further / nearer · I / K stand / crouch · U: into the cab', colour: '#9fb8c4' });
      } else {
        const sc = W.score();
        lines.push({ text: `Done in ${Math.round(W.endT - W.startT)} s · faults found ${sc.found} of ${sc.faults} · score ${sc.score}/100`, colour: sc.score >= 70 ? '#41f08a' : '#ffb21a' });
        W.faulty.forEach((f, k) => {
          const r = W.reports[k];
          if (f && r === 'ok') lines.push({ text: `Missed: ${steps[k].fault}`, colour: '#ff6a5a' });
          else if (!f && r === 'fault') lines.push({ text: `False alarm: ${name(k)} was OK`, colour: '#ffb21a' });
          else if (f) lines.push({ text: `Found: ${steps[k].fault}`, colour: '#41f08a' });
        });
      }
    } else if (dig && (this.shift.active || (this.shift.finished && this.t - this.shiftShown < 30))) {
      const sc = this.shift.card();
      title = sc.title;
      lines.push(...sc.lines);
    } else if (a.active && a.phase === 'prestart') {
      title = 'PRE-START CHECKS';
      for (const k of a.checks) if (!k.optional || this.dim) lines.push({ text: k.label, done: k.done });
    } else if (truck && this.haul.active) {
      const hc = this.haul.card(k);
      title = hc.title;
      lines.push(...hc.lines);
      if (hc.alert && !alert) alert = hc.alert;
    } else if (truck) {
      lines.push({ text: `Payload ${k.payload.toFixed(1)} t of ${ADT.rated} t · body ${Math.round((k.tip * 180) / Math.PI)}° · ${k.gearLabel}` });
      lines.push({ text: 'T: training menu, the haul drill (load at the loader, dump in the bay) · M: back to the dozer', colour: '#9fb8c4' });
    } else if (dig) {
      const deg = (r: number) => Math.round((r * 180) / Math.PI);
      const sw = ((deg(d.swing) % 360) + 540) % 360 - 180;
      lines.push({ text: `${d.travel ? 'TRAVEL' : 'DIG'} · swing ${sw > 0 ? '+' : ''}${sw}° · boom ${deg(d.boom)}° · stick ${deg(d.stick)}° · bucket ${deg(d.bucket)}°` });
      const h = d.hyd;
      if (d.engine === 'running') {
        lines.push({
          text: `Mode ${h.mode} · ${Math.round(d.rpm)} rpm${h.idling ? ' (auto-idle)' : ''} · pumps ${Math.round(h.pump.a + h.pump.b)} L/min at ${Math.round(Math.max(h.pump.pa, h.pump.pb))} bar · oil ${Math.round(h.oilT)} °C${d.travel ? ` · travel ${d.travelHi ? 'high' : h.range === 'hi' ? 'high→low' : 'low'}` : ''}`,
          colour: h.relieving.size ? '#ffb21a' : '#9fb8c4',
        });
        if (h.locked) lines.push({ text: `Safety lock lever UP: nothing moves · ${this.input.source === 'pad' ? 'LB' : 'Q'} lowers it`, colour: '#ffb21a' });
        else if (h.relieving.size) lines.push({ text: `Over relief (${HYD.relief} bar): ${[...h.relieving].join(', ')} held against something`, colour: '#ffb21a' });
        // The load chart, once there is something to weigh against it (or the balance is getting close).
        const st = d.statics.stab;
        if (this.digTip) lines.push({ text: `NEAR TIPPING: balance ${Math.max(0, st.margin).toFixed(2)} m from the ${st.edge} of the tracks`, colour: '#ff6a5a' });
        else if (st.load > 0.2 && (this.digOver || st.load > 0.6 * st.rated))
          lines.push({
            text: `Load chart: ${st.load.toFixed(1)} t at ${st.radius.toFixed(1)} m · rated ${st.rated.toFixed(1)} t here (${st.limit === 'tipping' ? 'stability' : 'hydraulics'})${this.digOver ? ' · OVER' : ''}`,
            colour: this.digOver ? '#ff6a5a' : '#ffb21a',
          });
        if (h.overheated) lines.push({ text: `Hydraulic oil ${Math.round(h.oilT)} °C: ease off, idle to cool it`, colour: '#ff6a5a' });
        else if (h.coldFactor < 0.97) lines.push({ text: `Hydraulic oil cold (${Math.round(h.oilT)} °C): slow until it warms`, colour: '#41f0ff' });
      }
      if (d.travel && d.reversedTravel) lines.push({ text: 'Drive end in front: the travel levers work backwards', colour: '#ffb21a' });
      // The grade guidance (block E7), while a target is set.
      const GG = this.grade;
      if (GG.target) {
        const e = GG.err;
        const sl = GG.target.kind === 'flat' ? '' : ` · ${GG.slope >= 0 ? '+' : ''}${GG.slope.toFixed(1)} %`;
        lines.push(
          e === null
            ? { text: GG.moved ? 'Grade: moved since the bench · rest the teeth on the benchmark hub, X' : `Grade ${GRADE_NAME[GG.target.kind]}: —`, colour: '#ffb21a' }
            : {
                text: `Grade ${GRADE_NAME[GG.target.kind]}: ${Math.abs(e) <= GRADE.tol ? 'on grade' : e > 0 ? `cut ${e.toFixed(2)} m` : `${(-e).toFixed(2)} m too deep`} · ${GG.depth.toFixed(2)} m below the benchmark${sl}`,
                colour: Math.abs(e) <= GRADE.tol ? '#41f08a' : e > 0 ? '#ffd36a' : '#ff6a5a',
              },
        );
      }
      if (!d.travel) {
        // Against the rated heaped volume (ISO 7451); full is what this material comes up to (its fill factor).
        const cap = d.capacity;
        const full = d.fill >= cap - 0.05;
        const pct = Math.round((100 * d.fill) / EX30_BUCKET_M3);
        lines.push({
          text: d.fill > 0.02 ? `Bucket ${d.fill.toFixed(2)} m³ (${pct}% of ${EX30_BUCKET_M3.toFixed(2)} heaped) · ${d.fillMass.toFixed(1)} t ${SOILS[d.fillSoil].name.toLowerCase()}` : 'Bucket empty',
          colour: full ? '#41f08a' : undefined,
        });
        if (d.stuck > 0.04 && d.fill <= d.stuck + 0.01) lines.push({ text: `${d.stuck.toFixed(2)} m³ of wet clay stuck in it: knock it out on the stop, or shake it`, colour: '#ffb21a' });
        else if (d.spillRate > 0.05) lines.push({ text: `Spilling over the ${d.spillOver === 'side' ? 'side' : d.spillOver === 'back' ? 'back' : 'lip'}: ${d.spillOver === 'lip' ? 'curl the bucket in' : d.spillOver === 'side' ? 'ease the swing on and off' : 'tuck in, swing slower'}`, colour: '#ffb21a' });
        if (d.blocked === 'truck') lines.push({ text: "Bucket on the truck's side: lift it clear, then swing over the body", colour: '#ffb21a' });
        else if (d.blocked === 'ground') lines.push({ text: full ? 'Bucket full: curl it in, lift, swing to the truck or the pile' : 'Too hard for the bucket here: dig elsewhere, or rip it first', colour: '#ffb21a' });
        else if (this.digPourTo === 'truck' && d.fill < 0.05) {
          const ft = this.digPourFleet ? this.face.trucks.find((q) => q.fleet === this.digPourFleet) : null;
          lines.push({ text: `Into ${ft ? `truck ${ft.fleet}` : 'the truck'}: payload ${(ft ? ft.ai.k.payload : this.truck.payload).toFixed(1)} t`, colour: '#41f0ff' });
        }
        // The payload scale: the bucket weighed on the lift, the truck's total, what is still to go, the last pass.
        const sc = d.scale;
        if (sc.status !== 'idle' || sc.total > 0 || sc.unweighed > 0) {
          const now = sc.status === 'weighing' ? `weighing… ${Math.max(0, sc.live).toFixed(2)} t` : sc.status === 'void' ? 'bucket not weighed' : sc.pending ? `bucket ${sc.bucket.toFixed(2)} t` : 'bucket —';
          const go = sc.remaining > 0.05 ? `${sc.remaining.toFixed(1)} t to go` : sc.remaining < -0.05 ? `${(-sc.remaining).toFixed(1)} t over` : 'at target';
          lines.push({
            text: `Scale: ${now} · truck ${sc.total.toFixed(1)} of ${sc.target} t, ${sc.passes} pass${sc.passes === 1 ? '' : 'es'}${sc.unweighed ? ` (+${sc.unweighed} unweighed)` : ''} · ${go}`,
            colour: sc.status === 'void' ? '#ffb21a' : '#9fe8ff',
          });
          const lp = sc.lastPass;
          if (lp !== null) lines.push({ text: `Last pass: ${lp.toFixed(1)} t (${Math.round((100 * lp) / Math.max(0.1, sc.mean))}% of a bucket)`, colour: '#41f0ff' });
        }
      }
      if (this.face.active) lines.push({ text: this.face.line(), colour: '#41f0ff' });
      const L = this.digLoad;
      if (L.active) {
        const last = L.passes[L.passes.length - 1];
        lines.push({
          text: `Loading drill: ${L.payload.toFixed(1)} of ${L.target} t · pass ${L.passes.length}${last ? ` · last ${Math.round(last.share * 100)}% full` : ''}${L.bumps ? ` · ${L.bumps} knock${L.bumps > 1 ? 's' : ''}` : ''}${L.spilled > 0.05 ? ` · ${L.spilled.toFixed(1)} m³ spilled` : ''}`,
          colour: '#41f0ff',
        });
      } else if (L.result && this.t - this.digLoadShown < 30) {
        const r = L.result;
        lines.push({ text: `Truck loaded: ${r.payload.toFixed(1)} t, ${r.passes} passes · score ${r.score}/100`, colour: r.score >= 70 ? '#41f08a' : '#ffb21a' });
        lines.push({
          text: `Full ${Math.round(r.fill * 100)}% (${r.parts.full}) · cycle ${r.cycle.toFixed(0)} s (${r.parts.time}) · knocks ${r.bumps}, spilled ${r.spilled.toFixed(1)} m³ (${r.parts.clean}) · even (${r.parts.even})`,
          colour: '#9fb8c4',
        });
      }
      lines.push({ text: d.travel ? 'R: back to digging · W/S, A/D: the tracks · E: travel speed' : 'ISO: A/D swing · W/S stick · ↑↓ boom · ←→ bucket · R: travel · Q: lock lever · ⇧E: mode', colour: '#9fb8c4' });
      lines.push({ text: 'M: back to the dozer · T: training menu', colour: '#9fb8c4' });
    } else if (this.training.current >= 0) {
      const tr = this.training;
      title = `DRILL ${tr.current + 1} · ${tr.name.toUpperCase()} · ${Math.round(tr.score * 100)}% ON GRADE`;
      for (const step of tr.steps().slice(0, 3)) lines.push({ text: step });
    } else if (this.terrain.site) {
      const s = this.terrain.site;
      title = `SITE · ${s.name.toUpperCase()}`;
      lines.push({ text: `${s.format} · ${s.crs} · ${v.under.name}` });
      if (s.hasDesign && this.guidance.grade === null) {
        const u = v.blade;
        const d = s.designAt(u.cx, u.cz);
        lines.push({ text: d === null ? 'Design surface: off the design here' : `Design: blade ${((u.yL + u.yR) / 2 - d >= 0 ? '+' : '') + ((u.yL + u.yR) / 2 - d).toFixed(2)} m · halo: cut red, fill blue`, colour: '#7fd4ff' });
      } else lines.push({ text: this.guidance.grade !== null ? `Reference grade ${this.guidance.grade.toFixed(2)} m · ⇧X clear` : 'X: set a reference grade at the blade', colour: '#9fb8c4' });
    } else {
      lines.push({ text: `${v.under.name}: ${v.under.note}` });
      lines.push({ text: this.guidance.grade !== null ? `Reference grade ${this.guidance.grade.toFixed(2)} m · ⇧X clear` : 'X: set a reference grade at the blade', colour: '#9fb8c4' });
    }
    if (a.active && a.phase === 'operating') {
      lines.unshift({ text: `ASSESSED RUN · score ${Math.round(a.score)} · ${clock(a.elapsed)} · G: end`, colour: a.score >= 75 ? '#41f08a' : '#ff6a5a' });
    }
    const le = this.lastEvent;
    if (le && t < le.until) lines.push({ text: le.text, colour: le.severity === 'critical' || le.severity === 'major' ? '#ff6a5a' : '#ffb21a' });
    if (this.message && t < this.message.until) lines.push({ text: `INSTRUCTOR: ${this.message.text}`, colour: '#7fd4ff' });
    if (!a.active && !dig && this.training.current < 0 && !(truck && this.haul.active) && lines.length < 4) lines.push({ text: 'G: start an assessed run · O: hide this', colour: '#9fb8c4' });
    return { title, lines: lines.slice(0, 6), alert };
  }

  /** Something in the run happened: tell the operator if it costs. */
  private runEvent(e: RunEvent): void {
    if (e.severity === 'info') return;
    this.lastEvent = { text: `−${{ minor: 2, moderate: 5, major: 10, critical: 40 }[e.severity]} ${e.text}`, until: this.t + 6, severity: e.severity };
    this.onToast(`Assessment: ${e.text}`);
  }

  private toggleAssessment(): void {
    const a = this.assessment;
    if (a.active) {
      const r = a.end(this.obs);
      this.lastRecord = r;
      this.onToast(`Assessed run over: ${r.score}/100 · ${r.passed ? 'PASS' : 'FAIL'} · ${r.events.filter((e) => e.severity !== 'info').length} deductions · saved · ⇧G: replay it`);
      this.onRecord(r, Assessment.csv(r));
      if (this.trainees.current) {
        this.trainees.log({ course: this.runCourse, kind: 'assessment', name: 'Assessed run', score: r.score, passed: r.passed, secs: r.duration });
        this.saveTrainees();
      }
    } else {
      if (!this.gateOk(this.course, 'assessment')) return;
      if (this.replay) this.toggleReplay();
      const tr = this.trainees.current;
      if (tr) a.operator = tr.name;
      this.runCourse = this.course;
      a.start(this.t, this.obs, this.dim);
      if (this.scenario) a.note(this.obs, `Scenario: ${this.scenario.scenario.name} (${mmss(this.scenario.time)} in)`);
      this.onToast('Assessed run: do the pre-start checks (card ahead), then work safely · G: end');
    }
  }

  /** Replay the last run (or one loaded), or stop. */
  toggleReplay(record?: RunRecord): void {
    if (this.replay && !record) {
      this.replay = null;
      this.gaze.visible = false;
      const v = this.vehicle;
      const lp = this.livePose;
      this.vehicle.place(lp.x, lp.z, lp.yaw, this.world);
      v.lift = lp.lift;
      const k = this.truck;
      k.place(lp.truck.x, lp.truck.z, lp.truck.yawF, this.world, lp.truck.yawR);
      k.tip = lp.truck.tip;
      if (this.machine === 'excavator') {
        // The excavator as it was, what is in its bucket drawn again.
        const d = this.digger;
        const g = lp.dig;
        d.setPose(g.x, g.y, g.z, g.yaw, g.pitch, g.roll, g.swing, g.boom, g.stick, g.bucket, g.rpm);
        d.pose(this.ex30);
        this.ex30.setLoad(d.fill, SOILS[d.fillSoil].loose, bucketMaterial(d.fillSoil).lumps, d.loadSeed);
      } else this.setMachine(lp.machine === 'truck' ? 'truck' : 'dozer');
      this.view.endFree();
      this.onToast('Replay stopped: back to the machine as you left it');
      return;
    }
    // In the excavator, its last shift or drill (block E12); else the last assessed run.
    const rec = record ?? (this.machine === 'excavator' ? this.shiftRecord : this.lastRecord);
    if (!rec || !rec.track.length) {
      this.onToast(
        this.machine === 'excavator'
          ? this.shift.active
            ? `The ${this.shift.name.toLowerCase()} is still on: its replay once it is done`
            : 'No shift to replay yet: T → the shift or a drill; done, ⇧G replays it'
          : 'No run to replay yet: G starts an assessed run, G again ends it',
      );
      return;
    }
    const dig = rec.track[0][14] === EXCAVATOR_SAMPLE;
    if (dig && this.shift.active) {
      this.onToast(`The ${this.shift.name.toLowerCase()} is still on: end it first (T, the menu) to replay one`);
      return;
    }
    if (this.assessment.active) this.toggleAssessment();
    // (A scenario on the holo room's table is over first, and the pit as it was before it.)
    if (this.before) this.rehearse(null);
    // A run is the dozer's and the truck's, a shift the excavator's: into the machine it was done in.
    const was = this.replay;
    this.replay = null;
    if (dig && this.machine !== 'excavator') this.switchMachine('excavator', true);
    else if (!dig && this.machine === 'excavator') this.switchMachine('dozer', true);
    const v = this.vehicle;
    const k = this.truck;
    const d = this.digger;
    if (!was)
      this.livePose = {
        x: v.x, z: v.z, yaw: v.yaw, lift: v.lift, machine: this.machine,
        truck: { x: k.x, z: k.z, yawF: k.yawF, yawR: k.yawR, tip: k.tip },
        dig: { x: d.x, y: d.y, z: d.z, yaw: d.yaw, pitch: d.pitch, roll: d.roll, swing: d.swing, boom: d.boom, stick: d.stick, bucket: d.bucket, rpm: d.rpm },
      };
    this.input.stop();
    this.menu.close();
    this.replay = new Replay(rec);
    this.replay.playing = true;
    this.replayEvents.length = 0;
    this.replayShown = 0;
    this.marksCache = null;
    this.view.freeOk = true;
    if (this.view.mode === 'cab') this.view.set({ mode: 'chase' });
    const what = rec.kind === 'shift' ? `excavator ${String(rec.summary.drill ?? 'shift').replace(/^Excavator /i, '').toLowerCase()}` : 'run';
    this.onToast(`Replaying ${rec.operator}'s ${what} (${clock(rec.duration)}) at 2× · Space pause · ← → 5 s · ↑ ↓ marks${dig ? ' (the stages too)' : ''} · R speed${this.view.external ? '' : ' · U free camera'} · ⇧G stop`);
  }

  /** The run being played back, for the holo room's table (null: none). */
  get played(): Replay | null {
    return this.replay;
  }
  private livePose = {
    x: 0, z: 0, yaw: 0, lift: 0, machine: 'dozer' as Machine,
    truck: { x: 0, z: 0, yawF: 0, yawR: 0, tip: 0 },
    dig: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, swing: 0, boom: 0, stick: 0, bucket: 0, rpm: 0 },
  };

  /** The weather as a record lists it (the shift's, block E12). */
  private weatherNow(): string[] {
    return (['night', 'dusk', 'fog', 'rain', 'dust'] as const).filter((k) => this.weather[k]);
  }

  /** Show this machine as driven (a replay moves between them as the record did). */
  private setMachine(m: 'dozer' | 'truck'): void {
    if (m === this.machine) return;
    if (m === 'truck') this.dozerLeft = this.t;
    else this.truckLeft = this.t;
    this.machine = m;
  }

  /** A replay key (or the pad's): play / pause, 5 s back / on, the previous / next mark, the speed. */
  private replayKey(e: DriveEvent): void {
    switch (e) {
      case 'replayPlay':
        this.replayCtl({ play: !this.replay?.playing });
        break;
      case 'replayBack':
        this.replayCtl({ step: -5 });
        break;
      case 'replayFwd':
        this.replayCtl({ step: 5 });
        break;
      case 'replayPrev':
        this.replayCtl({ jump: -1 });
        break;
      case 'replayNext':
        this.replayCtl({ jump: 1 });
        break;
      case 'replayRate':
        this.replayCtl({ rate: 0 });
        break;
    }
  }

  /** Drive the replay (the keys, the pad or the console). rate 0: the next speed. */
  replayCtl(c: { play?: boolean; seek?: number; step?: number; jump?: 1 | -1; rate?: number }): void {
    const r = this.replay;
    if (!r) return;
    if (c.seek !== undefined && Number.isFinite(c.seek)) this.seekReplay(c.seek);
    if (c.step) {
      this.seekReplay(r.t + c.step);
      this.onToast(`${c.step < 0 ? '⏪' : '⏩'} ${clock(r.t)} / ${clock(r.duration)}`);
    }
    if (c.jump) {
      const m = r.jump(c.jump);
      if (m) {
        this.syncReplay();
        this.onToast(`${c.jump > 0 ? 'Next' : 'Previous'}: ${clock(m.t)} ${m.kind === 'note' ? '✎ ' : `${m.kind} · `}${m.text}`);
      } else this.onToast(c.jump > 0 ? 'No more marks after this (↑: the previous one)' : 'No marks before this (↓: the next one)');
    }
    if (c.rate !== undefined) {
      const v = c.rate > 0 ? (r.rate = Math.max(0.25, Math.min(8, c.rate))) : r.nextRate();
      this.onToast(`Replay at ${v}×`);
    }
    if (c.play !== undefined) {
      if (c.play && r.t >= r.duration - 0.05) this.seekReplay(0);
      r.playing = c.play;
      this.onToast(c.play ? `Playing at ${r.rate}× · Space: pause` : `Paused at ${clock(r.t)} · Space: play · ← → 5 s · ↑ ↓ marks`);
    }
  }

  private seekReplay(t: number): void {
    this.replay!.seek(t);
    this.syncReplay();
  }

  /** After a jump: the card's events as of the new time, the machines where they were. */
  private syncReplay(): void {
    const r = this.replay!;
    const list = this.replayEvents;
    list.length = 0;
    for (const e of r.record.events) if (e.t <= r.t) list.push(e);
    for (const n of r.notes) if (n.t <= r.t) list.push({ t: n.t, rule: 'note', severity: 'info', text: `✎ ${n.text}`, x: n.x, z: n.z });
    list.sort((a, b) => a.t - b.t);
    this.replayShown = list.length;
    this.playBack(0);
  }

  /** The instructor's note: on the replay at its moment, else on the run in progress. */
  private annotate(text: string): void {
    const clean = text.trim().slice(0, 200);
    if (!clean) return;
    if (this.replay) {
      const n = this.replay.annotate(clean);
      this.marksCache = null;
      this.onToast(`Instructor's note at ${clock(n.t)}: ${clean}`);
    } else if (this.assessment.active) this.assessment.annotate(this.obs, clean);
  }

  /** The replay for the timeline panel (null: none playing). */
  replayView(): ReplayView | null {
    const r = this.replay;
    if (!r) return null;
    const rec = r.record;
    return {
      t: r.t,
      duration: r.duration,
      rate: r.rate,
      playing: r.playing,
      operator: rec.operator,
      score: rec.score,
      passed: rec.passed,
      marks: this.replayMarks(),
      last: this.replayEvents.length ? this.replayEvents[this.replayEvents.length - 1].text : '',
      free: this.view.mode === 'free',
      pad: this.input.padConnected,
    };
  }

  /** The replay's marks, kept until a note is added or taken out. */
  private replayMarks(): Mark[] {
    const r = this.replay!;
    if (!this.marksCache || this.marksCache.n !== r.notes.length) this.marksCache = { n: r.notes.length, marks: r.marks() };
    return this.marksCache.marks;
  }
  private marksCache: { n: number; marks: Mark[] } | null = null;

  private playBack(dt: number): void {
    const r = this.replay!;
    const s = r.step(dt, this.replayEvents);
    if (!s) return;
    const truck = s[14] === 1;
    const dig = s[14] === EXCAVATOR_SAMPLE;
    if (!dig) this.setMachine(truck ? 'truck' : 'dozer');
    let yaw: number;
    let eye: Vector3;
    if (dig) {
      // The excavator's shift: where it was, its joints, what was in the bucket; the gaze from its seat in the upper.
      const d = this.digger;
      const swing = s[15] ?? 0;
      d.setPose(s[1], s[2], s[3], s[4], s[5], s[6], swing, s[7], s[8], s[9], s[11]);
      d.pose(this.ex30);
      const soil = s[17] ?? 0;
      this.ex30.setLoad(s[16] ?? 0, SOILS[soil].loose, bucketMaterial(soil).lumps, d.loadSeed);
      this.ex30.group.updateMatrixWorld(true);
      yaw = d.yaw + swing;
      eye = this.tmp.copy(DIG_EYE).applyMatrix4(this.ex30.upper.matrixWorld);
    } else if (truck) {
      const k = this.truck;
      k.setPose(s[1], s[2], s[3], s[4], s[5], s[6], s[7], s[8], s[10], s[11]);
      yaw = k.yawF;
      eye = this.tmp.copy(ADT_EYE).applyMatrix4(k.front);
    } else {
      const v = this.vehicle;
      v.setPose(s[1], s[2], s[3], s[4], s[5], s[6], s[7], s[8], s[9], s[10], s[11]);
      yaw = v.yaw;
      eye = this.tmp.copy(EYE).applyMatrix4(v.matrix);
    }
    // The operator's gaze from the seat.
    const g = this.gaze;
    g.visible = true;
    g.position.copy(eye);
    g.rotation.set(s[13], yaw + s[12], 0, 'YXZ');
    for (const e of this.replayEvents.splice(this.replayShown)) this.replayEventsShown.push(e);
    this.replayShown = this.replayEvents.length;
    if (!r.playing && r.t >= r.duration) {
      r.playing = false;
    }
  }
  private replayShown = 0;
  private readonly replayEventsShown: RunEvent[] = [];

  /** The work lights follow the machine; at full power only when switched on. */
  private workLights(): void {
    const truck = this.machine === 'truck';
    const m = truck ? this.truck.front : this.vehicle.matrix;
    const on = this.lights && (truck ? this.truck.engine : this.vehicle.engine) !== 'off';
    const dark = this.weather.night ? 1 : this.weather.fog || this.weather.dust ? 0.5 : this.weather.dusk ? 0.55 : this.weather.rain ? 0.4 : 0.25;
    // Reflective tape shines back in the lights, the darker the more.
    const night = this.weather.night;
    RETRO.value = on ? (night ? 1 : this.dim ? 0.35 : 0) : 0;
    // The lamps of the machine you drive light with its work lights; the other one's are off.
    const lit = night ? 2.4 : this.dim ? 1.4 : 0.9;
    const unlit = night ? 0 : 0.15;
    this.kit.dozerLamp.emissiveIntensity = on && !truck ? lit : unlit;
    this.kit.truckLamp.emissiveIntensity = on && truck ? lit : unlit;
    // Dials backlit while the engine runs (brighter in the dark); screens dimmed at night so they don't dazzle.
    for (const b of this.backlit) {
      const running = (b.truck ? this.truck.engine : this.vehicle.engine) === 'running';
      b.mat.emissiveIntensity = b.kind === 'dial' ? (running ? (night ? 0.8 : this.dim ? 0.55 : 0.35) : 0.02) : night ? 0.45 : this.dim ? 0.75 : 1.1;
    }
    for (const l of this.spots) {
      l.visible = on;
      if (!on) continue;
      const local = (truck ? l.userData.truckLocal : l.userData.local) as Vector3;
      const aim = (truck ? l.userData.truckAim : l.userData.aim) as Vector3;
      l.intensity = (l.userData.power as number) * dark;
      l.position.copy(local).applyMatrix4(m);
      l.target.position.copy(aim).add(local).applyMatrix4(m);
      l.target.updateMatrixWorld();
    }
  }

  /**
   * Import a site survey (GeoTIFF DEM, point cloud, LandXML TIN): it replaces
   * the pit, the dozer starts on its flattest spot near the middle, and a
   * design surface (LandXML) drives the AR lightbars and halo.
   */
  async loadSite(name: string, data: ArrayBuffer): Promise<void> {
    this.onToast(`Reading ${name}…`);
    const { parseSite } = await import('./site');
    const site = await parseSite(name, data);
    this.useSite(site);
    this.onToast(`Site imported: ${site.summary()}${site.notes.length ? ` · ${site.notes.slice(0, 2).join(' · ')}` : ''}`);
  }

  /** The built-in pit again. */
  usePit(): void {
    if (!this.terrain.site) return;
    this.useSite(null);
    this.onToast('Back in the built-in open pit · ⇧P: import a site survey');
  }

  private useSite(site: SiteSurface | null): void {
    this.menu.close();
    if (this.replay) this.toggleReplay();
    if (this.training.current >= 0) this.training.stop();
    if (this.haul.active) this.haul.stop();
    if (site && this.machine === 'truck') this.switchMachine('dozer', true);
    this.workers.clear();
    this.lightVehicles.clear();
    this.input.stop();
    this.terrain.setSite(site);
    this.ground.reset();
    this.spill.clear();
    this.lumps.clear();
    if (!site) {
      this.props.heap();
      this.haul.heap();
    }
    this.marks.clear();
    this.props.group.visible = !site;
    this.traffic.group.visible = !site;
    this.haul.group.visible = !site;
    this.adt.group.visible = !site;
    if (!site) {
      this.truck.place(TRUCK_PARK.x, TRUCK_PARK.z, TRUCK_PARK.yaw, this.world);
      this.truck.tip = 0;
      this.truckLeft = this.t;
    }
    this.guidance.grade = null;
    this.guidance.design = site?.hasDesign ? (x, z) => site.designAt(x, z) : null;
    const v = this.vehicle;
    v.v = 0;
    v.lift = 0;
    v.tilt = 0;
    v.ripperDown = false;
    v.place(0, 0, site?.startYaw ?? 0, this.world);
    this.marks.lift();
    this.siteName = site ? `${site.name} (${site.format})` : 'Built-in open pit';
    if (site) {
      const b = site.box;
      this.siteExtent = { cx: Math.round((b.x0 + b.x1) / 2), cz: Math.round((b.z0 + b.z1) / 2), half: Math.ceil(Math.max(b.x1 - b.x0, b.z1 - b.z0) / 2 + 30) };
    } else this.siteExtent = { cx: 0, cz: 0, half: 330 };
    this.mapWanted = true;
    if (this.assessment.active) this.assessment.note(this.obs, `Site: ${this.siteName}`);
  }

  /** Fog, rain or dust in the air (the sky hidden, the view shortened). */
  private get murky(): boolean {
    const w = this.weather;
    return w.fog || w.rain || w.dust;
  }

  /** Fog, rain, dust and night: what the operator can see, and the light there is. */
  setWeather(w: { fog?: boolean; night?: boolean; dusk?: boolean; rain?: boolean; dust?: boolean }): void {
    if (w.fog !== undefined) this.weather.fog = w.fog;
    if (w.night !== undefined) this.weather.night = w.night;
    if (w.dusk !== undefined) this.weather.dusk = w.dusk;
    // One time of day: night falling ends dusk, dusk ends the night.
    if (w.night) this.weather.dusk = false;
    else if (w.dusk) this.weather.night = false;
    if (w.rain !== undefined) this.weather.rain = w.rain;
    if (w.dust !== undefined) this.weather.dust = w.dust;
    const { fog, night, dusk, rain, dust } = this.weather;
    const murk = this.murky;
    this.placeSun(dusk);
    const f = this.scene.fog as FogExp2;
    f.density = fog ? 0.016 : dust ? 0.0095 : rain ? 0.004 : night ? 0.0012 : dusk ? 0.0007 : 0.00042;
    f.color.set(
      night && murk ? (dust ? '#16120d' : '#101317') : fog ? (dusk ? '#8d8078' : '#bdbbb6') : dust ? (dusk ? '#9a7556' : '#b59b78') : rain ? (dusk ? '#6c6a6c' : '#8f949a') : night ? '#06080c' : dusk ? '#c79a7c' : '#bfb6a8',
    );
    this.sky.visible = !murk && !night;
    this.scene.background = murk || night ? f.color.clone() : null;
    // At dusk the sun is weaker and redder through more air. The sky's own light is cut hard: the
    // low sun makes its horizon glow, and as reflected light that washes the paint out pale.
    const k = dusk ? 0.45 : 1;
    this.sun.intensity = (night ? 0.06 : fog ? 1.3 : rain ? 1.6 : dust ? 2.6 : 4.3) * k;
    this.sun.color.set(night ? '#9fb4ff' : dusk ? (murk ? '#ffb27a' : '#ff8f4a') : dust ? '#ffd2a0' : '#ffe4c2');
    // Lamps lit after dark: light towers, the trucks' lights, the machines' lamps.
    this.kit.lens.emissiveIntensity = night ? 2.4 : dusk || murk ? 0.6 : 0.15;
    this.scene.environmentIntensity = (night ? 0.025 : fog ? 0.75 : rain ? 0.6 : dust ? 0.65 : 0.5) * (dusk ? 1.1 : 1);
  }

  /** Light low enough that headlights and the dark-only checks count: night, dusk, fog, rain, dust. */
  private get dim(): boolean {
    return this.murky || this.weather.night || this.weather.dusk;
  }

  /** The conditions in a few words ('' for clear daylight). */
  private conditions(): string {
    const w = this.weather;
    return [w.night ? 'night' : w.dusk ? 'dusk' : '', w.fog ? 'fog' : '', w.rain ? 'rain' : '', w.dust ? 'dust' : ''].filter(Boolean).join(' and ');
  }

  /** Run a scenario: its conditions now, its events on its own clock. */
  private startScenario(input: unknown): void {
    const { scenario: sc, problems } = parseScenario(input);
    if (!sc) {
      this.onToast(`Scenario not started: ${problems[0] ?? 'unreadable'}`);
      return;
    }
    if (this.replay) {
      this.onToast('A replay is playing: ⇧G stops it, then start the scenario');
      return;
    }
    if (sc.machine && sc.machine !== this.machine) this.command({ type: 'machine', to: sc.machine });
    this.workers.clear();
    this.lightVehicles.clear();
    for (const m of [this.vehicle, this.truck]) m.hydraulicFault = m.overheat = m.brakeFade = false;
    this.workers.detection = sc.detection;
    this.setWeather({ fog: sc.weather === 'fog', rain: sc.weather === 'rain', dust: sc.weather === 'dust', night: sc.night, dusk: sc.dusk && !sc.night });
    // Raining from the start: the ground is wet already.
    this.wet = sc.weather === 'rain' ? 1 : 0;
    this.scenario = new ScenarioRun(sc);
    this.scenarioLog = [];
    const c = this.conditions();
    this.onToast(`Scenario: ${sc.name}${c ? ` · ${c}` : ''}`);
    if (this.assessment.active) this.assessment.note(this.obs, `Scenario started: ${sc.name}`);
  }

  /** A scenario the instructor's console wants laid out on the holo room's table (null: none). */
  brief: Scenario | null = null;
  /** What a rehearsal on the table found, to put back after it. */
  private before: { weather: { fog: boolean; night: boolean; dusk: boolean; rain: boolean; dust: boolean }; detection: boolean; machine: Machine; wet: number; faults: boolean[][] } | null = null;

  /** A scenario begun on the holo room's table is on (not one of the cab's). */
  get rehearsing(): boolean {
    return !!this.before;
  }

  /**
   * Run a scenario on the holo room's table, nobody driving; null ends it, and the weather, the
   * machine in use and the rest are as they were before it.
   */
  rehearse(sc: Scenario | null): void {
    if (sc) {
      if (this.assessment.active) {
        this.onToast('An assessed run is on in the Dozer Cab: end it there first (G)');
        return;
      }
      const found = this.before ?? { weather: { ...this.weather }, detection: this.workers.detection, machine: this.machine, wet: this.wet, faults: [this.vehicle, this.truck].map((m) => [m.hydraulicFault, m.overheat, m.brakeFade]) };
      this.startScenario(sc);
      if (this.scenario) this.before = found;
      return;
    }
    const b = this.before;
    if (!b) return this.stopScenario();
    this.before = null;
    if (this.scenario) this.onToast(`Scenario ended: ${this.scenario.scenario.name} · the pit is as it was before it`);
    this.scenario = null;
    this.workers.clear();
    this.lightVehicles.clear();
    for (const [i, m] of [this.vehicle, this.truck].entries()) [m.hydraulicFault, m.overheat, m.brakeFade] = b.faults[i];
    this.workers.detection = b.detection;
    this.setWeather(b.weather);
    this.wet = b.wet;
    this.message = null;
    if (b.machine !== this.machine) this.switchMachine(b.machine, true);
  }

  /** Where one of the machines stands, as the people and pickups of a scenario find it. */
  poseOf(m: Machine): DozerPose {
    if (m === this.machine) return { ...this.pose() };
    const k = this.truck;
    if (m === 'truck') return { x: (k.x + k.rx) / 2, z: (k.z + k.rz) / 2, yaw: k.yawR + k.phi / 2, speed: 0, gap: this.truckGap, length: 1.45 };
    const v = m === 'dozer' ? this.vehicle : this.digger;
    return { x: v.x, z: v.z, yaw: v.yaw, speed: 0 };
  }

  /** The way a person or a pickup would take round a machine where it stands now (null: the event sends nobody). */
  scriptPath(a: ScenarioAction, m: Machine): ScriptPath | null {
    if (a.do === 'person') return workerPath(a.script, this.poseOf(m));
    return a.do === 'vehicle' ? vehiclePath(a.script, this.poseOf(m), (x, z) => this.ground.height(x, z)) : null;
  }

  private stopScenario(): void {
    if (!this.scenario) return;
    const name = this.scenario.scenario.name;
    this.scenario = null;
    this.onToast(`Scenario ended: ${name} (the conditions stay as they are)`);
    if (this.assessment.active) this.assessment.note(this.obs, `Scenario ended: ${name}`);
  }

  /** One of the scenario's events, now. */
  private scenarioDo(a: ScenarioAction, at: number): void {
    switch (a.do) {
      case 'person':
        this.command({ type: 'worker', script: a.script });
        break;
      case 'vehicle':
        this.command({ type: 'vehicle', script: a.script });
        break;
      case 'clear':
        this.command({ type: 'clearWorkers' });
        break;
      case 'fault':
        this.command({ type: 'fault', what: a.what, on: a.on });
        break;
      case 'weather':
        this.command({ type: 'weather', fog: a.weather === 'fog', rain: a.weather === 'rain', dust: a.weather === 'dust' });
        break;
      case 'night':
        this.command({ type: 'weather', night: a.on });
        break;
      case 'dusk':
        this.command({ type: 'weather', dusk: a.on });
        break;
      case 'message':
        this.command({ type: 'message', text: a.text });
        break;
    }
    this.scenarioLog.push(`${mmss(at)} ${describe(a)}`);
    if (this.scenarioLog.length > 12) this.scenarioLog.shift();
  }

  /** The instructor's console (or a test) acting on the run. */
  command(c: InstructorCommand): void {
    const v = this.machine === 'truck' ? this.truck : this.vehicle;
    const o = this.obs;
    switch (c.type) {
      case 'rule':
        this.setRule(c.id, c.on);
        break;
      case 'replayCtl':
        this.replayCtl(c);
        break;
      case 'note':
        this.annotate(String(c.text ?? ''));
        break;
      case 'trainee':
        this.traineeCmd(c);
        break;
      case 'trainees':
        this.traineesSent = -1;
        break;
      case 'quiz':
        if (c.on) this.startQuiz(c.course ?? this.course);
        else this.quiz = null;
        break;
      case 'shift':
        if (c.on) this.startShift();
        else if (this.shift.active) {
          this.endShift();
          this.onToast('The instructor ended the shift');
        }
        break;
      case 'unnote': {
        const list = this.replay ? this.replay.notes : this.assessment.active ? this.assessment.notes : null;
        if (list && c.i >= 0 && c.i < list.length) {
          list.splice(c.i, 1);
          this.marksCache = null;
          if (this.replay) this.seekReplay(this.replay.t);
        }
        break;
      }
      case 'assess':
        if (this.machine === 'excavator' && !this.assessment.active) {
          if (c.on !== (this.shift.active && this.shiftPlan === 'shift')) this.exAssess(c.on);
          break;
        }
        if (c.operator) this.assessment.operator = c.operator;
        if (c.on !== this.assessment.active) this.toggleAssessment();
        break;
      case 'worker': {
        this.workers.spawn(c.script, this.pose(), (x, z) => this.ground.height(x, z));
        if (this.assessment.active) this.assessment.note(o, `Person sent in: ${c.script}`);
        break;
      }
      case 'clearWorkers':
        this.workers.clear();
        this.lightVehicles.clear();
        break;
      case 'vehicle':
        this.lightVehicles.spawn(c.script, this.pose(), (x, z) => this.ground.height(x, z));
        if (this.assessment.active) this.assessment.note(o, `Light vehicle sent in: ${c.script}`);
        break;
      case 'scenario':
        if (c.show !== undefined) this.brief = c.show ? parseScenario(c.scenario).scenario : null;
        else if (c.skip) this.scenario?.skip();
        // (One begun on the holo room's table ends as it does there.)
        else if (c.stop && this.before) this.rehearse(null);
        else if (c.stop) this.stopScenario();
        else {
          const sc = this.view.external ? parseScenario(c.scenario).scenario : null;
          if (sc) this.rehearse(sc);
          else this.startScenario(c.scenario);
        }
        break;
      case 'fault':
        if (c.what === 'hydraulic') v.hydraulicFault = c.on;
        else if (c.what === 'brakes') v.brakeFade = c.on;
        else v.overheat = c.on;
        if (c.on) {
          this.onToast(
            c.what === 'hydraulic'
              ? this.machine === 'truck'
                ? '⚠ Hydraulic pressure lost: the body will not lift · stop, lower it, park'
                : '⚠ Hydraulic pressure lost: the blade will not lift · stop, lower it, park'
              : c.what === 'brakes'
                ? this.machine === 'truck'
                  ? '⚠ Brakes fading: they barely bite · retarder on (R), slow down, stop somewhere level, park'
                  : '⚠ Brakes fading: the machine runs on · slow down early, stop somewhere level, park'
                : '⚠ Engine overheating: power cut · stop, let it idle, park',
          );
          if (this.assessment.active) {
            this.assessment.note(o, `Fault: ${c.what}`);
            this.assessment.fault(o);
          }
        } else this.onToast(c.what === 'hydraulic' ? 'Hydraulics restored' : c.what === 'brakes' ? 'Brakes back to normal' : 'Engine temperature back to normal');
        break;
      case 'weather':
        this.setWeather(c);
        {
          const w = this.conditions();
          this.onToast(w ? `${w[0].toUpperCase()}${w.slice(1)}: lights on (F), slow down${this.weather.rain ? ' · the ground is slippery' : ''}` : 'Clear daylight');
          if (this.assessment.active) this.assessment.note(o, `Conditions: ${w || 'clear'}`);
        }
        break;
      case 'detection':
        this.workers.detection = c.on;
        this.onToast(c.on ? 'Proximity detection on' : 'Proximity detection off: keep your own lookout');
        break;
      case 'drill':
        if (c.i < 0) {
          this.training.stop();
          this.haul.stop();
        } else if (c.i >= DRILL_COUNT) this.startHaul();
        else this.startDrill(c.i);
        break;
      case 'machine':
        this.switchMachine(c.to, true);
        break;
      case 'reset':
        this.onEvent('reset');
        break;
      case 'live':
        this.live.want(this.t, !!c.on);
        break;
      case 'point':
        this.instructorPoint(Number(c.id), Number(c.u), Number(c.v));
        break;
      case 'message':
        this.message = { text: c.text, until: this.t + 20 };
        this.onToast(`Instructor: ${c.text}`);
        break;
      case 'replay':
        if (c.on && c.shift && this.shiftRecord) this.toggleReplay(this.shiftRecord);
        else if (c.on !== !!this.replay) this.toggleReplay();
        break;
      case 'save':
        if (this.assessment.active) {
          const r = this.assessment.record();
          this.onRecord(r, Assessment.csv(r));
        } else if (this.replay) {
          // The record being reviewed, with the notes added to it.
          const r = this.replay.record;
          this.onRecord(r, Assessment.csv(r));
          this.onToast('Record saved with the instructor\'s notes');
        } else if (this.lastRecord) this.onRecord(this.lastRecord, Assessment.csv(this.lastRecord));
        break;
      case 'map':
        this.mapWanted = true;
        break;
      case 'pit':
        this.usePit();
        break;
      case 'replayRecord':
        if (c.record && Array.isArray(c.record.track) && c.record.track.length) this.toggleReplay(c.record);
        break;
    }
  }

  /**
   * Right after the frame is drawn (`src` the canvas, side by side in `stereo`): a picture of it to the
   * console, if it wants them and one is due.
   */
  captureLive(src: HTMLCanvasElement, stereo: boolean): void {
    if (!this.live.on) return;
    const o = this.obs;
    const deg = (r: number) => Math.round((r * 180) / Math.PI);
    const f = this.live.capture(this.t, src, stereo, this.cam, { look: lookWords(o.headYaw, o.headPitch, this.view.mode), yaw: deg(o.headYaw), pitch: deg(o.headPitch), view: this.view.mode, machine: this.machine });
    if (f) this.onConsole(f);
  }

  /**
   * The instructor pointed at (u, v) on live picture `id`: a marker there in the mine for a while, and
   * the operator told which way to look for it.
   */
  instructorPoint(id: number, u: number, v: number): void {
    if (![id, u, v].every(Number.isFinite) || u < 0 || u > 1 || v < 0 || v > 1) return;
    const hit = this.live.locate(id, u, v, [this.dozer.group, this.adt.group, this.ex30.group, this.props.group], (x, z) => this.heightAt(x, z), this.view.mode === 'cab' ? 2.6 : 0.3);
    if (!hit) {
      this.onToast('Instructor pointed at the sky: nothing marked');
      return;
    }
    this.live.show(this.t, hit.at, hit.what);
    // Which way from where the operator faces now.
    const f = this.tmp.set(0, 0, -1).transformDirection(this.cam.matrixWorld);
    const to = hit.at.clone().sub(this.camPos);
    const a = Math.atan2(f.x * to.z - f.z * to.x, f.x * to.x + f.z * to.z);
    const where = Math.abs(a) < 0.5 ? 'ahead' : Math.abs(a) > 2.4 ? 'behind you' : a > 0 ? 'to your right' : 'to your left';
    const dist = Math.round(to.length());
    this.message = { text: `look at the marker: ${hit.what}, ${where}, ${dist} m`, until: this.t + POINT_FOR };
    this.onToast(`Instructor: look here · ${hit.what}, ${where} (${dist} m)`);
  }

  private mapWanted = true;
  private consoleT = 0;
  private patchT = 0;
  /** Site name shown on the console (the built-in pit, or an imported survey). */
  siteName = 'Built-in open pit';
  /** How far the whole-site map reaches either side of its centre. */
  siteExtent = { cx: 0, cz: 0, half: 330 };

  /** The run to the console a few times a second; the ground when asked, and round the dozer now and then. */
  private publish(t: number, dt: number): void {
    this.consoleT += dt;
    if (this.consoleT >= 0.2) {
      this.consoleT = 0;
      this.onConsole({ kind: 'snapshot', snap: this.snapshot() });
      if (this.trainees.version !== this.traineesSent) {
        this.traineesSent = this.trainees.version;
        this.onConsole({ kind: 'trainees', version: this.trainees.version, book: this.trainees.data, courses: this.courseDefs });
      }
    }
    if (this.mapWanted) {
      this.mapWanted = false;
      const e = this.siteExtent;
      this.sendMap(true, e.cx, e.cz, e.half, 170);
      this.patchT = t;
    } else if (t - this.patchT > 3) {
      // Pushed soil: a finer map round the machine.
      this.patchT = t;
      this.sendMap(false, Math.round(this.act.x), Math.round(this.act.z), 32, 64);
    }
  }

  private sendMap(whole: boolean, cx: number, cz: number, half: number, n: number): void {
    const h = this.heightMap(cx, cz, half, n);
    let lo = Infinity;
    let hi = -Infinity;
    for (const y of h) {
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
    this.onConsole({ kind: 'map', whole, cx, cz, half, n, heights: Array.from(h, (y) => Math.round(y * 100) / 100), lo, hi, site: this.siteName });
  }

  /** Switch a rule group (assessment RULES) on or off for assessed runs; kept for next time. */
  setRule(id: string, on: boolean): void {
    const g = RULES.find((r) => r.id === id);
    if (!g) return;
    const off = this.assessment.off;
    if (on === !off.has(id)) return;
    if (on) off.delete(id);
    else off.add(id);
    try {
      mineHost.store.set(RULES_KEY, JSON.stringify([...off]));
    } catch {
      // Storage full or blocked: it holds until the app closes.
    }
    if (this.assessment.active) this.assessment.note(this.obs, `Rule ${on ? 'on' : 'off'}: ${g.label}`);
  }

  /** Driving into a speed zone says its limit; loaded down a ramp without the retarder, a reminder. */
  private zoneNotice(o: Observed): void {
    const zone = o.zone;
    if (zone !== this.zoneSeen) {
      // Placed in it (a drill's start, a reset) it says nothing: only driven in.
      if (ZONE_NAMES.has(zone) && o.driving && Math.abs(o.speed) > 0.5) this.onToast(`${zone[0].toUpperCase()}${zone.slice(1)} · ${o.limit} km/h`);
      this.zoneSeen = zone;
    }
    if (o.machine === 'truck' && o.loaded && !o.retarder && o.driving && Math.abs(o.speed) > 2 && Math.sin(o.pitch) * Math.sign(o.speed) < -RAMP_GRADE && this.t - this.retarderHintAt > 30) {
      this.retarderHintAt = this.t;
      this.onToast('Loaded and going downhill: R puts the retarder on (it holds the truck back; spare the service brakes)');
    }
  }

  /** The run for the instructor's console. */
  snapshot(): MineSnapshot {
    const v = this.vehicle;
    const k = this.truck;
    const truck = this.machine === 'truck';
    const a = this.assessment;
    const o = this.obs;
    const edges: number[] = [];
    for (let i = 0; i < this.edges.count; i++) edges.push(Math.round(this.edges.points[i * 3] * 10) / 10, Math.round(this.edges.points[i * 3 + 2] * 10) / 10);
    return {
      t: this.t,
      dozer: this.machine === 'excavator'
        ? { x: this.digger.x, z: this.digger.z, y: this.digger.y, yaw: this.digger.yaw, speed: this.digger.v, gear: this.digger.hyd.range, load: this.digger.fill, stall: 0, lift: 0, ripper: 0, rpm: this.digger.rpm, engine: this.digger.engine, ground: this.world.surface(this.digger.x, this.digger.z).name, cutting: '', pitch: this.digger.pitch, roll: this.digger.roll, driving: o.driving }
        : truck
        ? { x: this.act.x, z: this.act.z, y: this.act.y, yaw: this.act.yaw, speed: k.v, gear: k.gearLabel, load: k.payload, stall: ADT.rated, lift: k.tip, ripper: 0, rpm: k.rpm, engine: k.engine, ground: this.world.surface(k.x, k.z).name, cutting: this.haul.active ? this.haul.status : '', pitch: k.pitch, roll: this.act.roll, driving: o.driving }
        : { x: v.x, z: v.z, y: v.y, yaw: v.yaw, speed: v.speed, gear: v.gearLabel, load: v.load, stall: v.pushStall, lift: v.lift, ripper: v.ripper, rpm: v.rpm, engine: v.engine, ground: v.under.name, cutting: v.cutting.name, pitch: v.pitch, roll: v.roll, driving: o.driving },
      head: { yaw: o.headYaw, pitch: o.headPitch },
      view: this.view.mode,
      room: !!this.view.external,
      table: this.brief?.name ?? null,
      belt: this.belt,
      lights: this.lights,
      weather: { ...this.weather },
      faults: { hydraulic: o.faults.hydraulic, overheat: o.faults.overheat, brakes: (truck ? k : v).brakeFade },
      detection: this.workers.detection,
      workers: this.workers.list.map((w) => ({ x: w.x, z: w.z, state: w.state, level: w.level, name: w.name })),
      vehicles: this.lightVehicles.list.map((l) => ({ x: l.x, z: l.z, yaw: l.yaw, state: l.state, name: l.name })),
      scenario: this.scenario
        ? {
            name: this.scenario.scenario.name,
            notes: this.scenario.scenario.notes,
            t: this.scenario.time,
            fired: this.scenario.fired,
            of: this.scenario.scenario.events.length,
            next: this.scenario.next ? describe(this.scenario.next.act) : null,
            nextAt: this.scenario.next?.at ?? null,
            log: this.scenarioLog.slice(-6),
          }
        : null,
      machines: this.machineList(),
      edges,
      edge: this.edges.nearest,
      drill: o.drill,
      drills: [...this.training.names(), 'Haul cycle (truck)'],
      assessment: a.active || a.phase === 'done' ? { active: a.active, phase: a.phase, score: Math.round(a.score), passed: a.passed, elapsed: a.elapsed, checks: a.checks.map((k) => ({ label: k.label, done: k.done, optional: k.optional })), events: a.events.slice(-40), notes: a.notes.slice() } : null,
      replay: this.replay
        ? { t: this.replay.t, duration: this.replay.duration, rate: this.replay.rate, playing: this.replay.playing, operator: this.replay.record.operator, score: this.replay.record.score, passed: this.replay.record.passed, marks: this.replayMarks(), notes: this.replay.notes.slice() }
        : null,
      hasRecord: !!(this.machine === 'excavator' ? this.shiftRecord : this.lastRecord),
      machine: this.machine,
      truck: { payload: k.payload, rated: ADT.rated, body: k.tip, dir: k.gearLabel, limit: o.limit, zone: o.zone, retarder: k.retarder },
      rules: RULES.map((g) => ({ id: g.id, label: g.label, on: !a.off.has(g.id) })),
      trainee: this.trainees.current ? { id: this.trainees.current.id, name: this.trainees.current.name, course: this.course, line: this.traineeLine(), blocked: this.gateMsg } : null,
      book: this.trainees.version,
      quiz: this.quiz ? { course: this.quiz.course, n: this.quiz.i + 1, of: this.quiz.questions.length, correct: this.quiz.correct, done: this.quiz.done, passed: this.quiz.passed } : null,
      shift: this.shift.stages.length ? { ...this.shift.snapshot(this.t), replay: !!this.shiftRecord } : null,
      excavator: this.machine === 'excavator' ? this.excavatorLive() : null,
    };
  }

  /** What the console shows of the excavator (block E13). */
  private excavatorLive(): ExcavatorLive {
    const d = this.digger;
    const st = d.statics.stab;
    const T = this.ex30.toothTip(this.gv3);
    let person = Infinity;
    for (const w of this.workers.list) if (w.state !== 'down' && w.state !== 'gone') person = Math.min(person, Math.hypot(w.x - d.x, w.z - d.z));
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const sh = this.shift;
    return {
      engine: d.engine,
      rpm: Math.round(d.rpm),
      locked: d.hyd.locked,
      range: d.hyd.range,
      track: r2((Math.abs(d.vL) + Math.abs(d.vR)) / 2),
      swing: r2(d.swing),
      teethUp: r2(T.y - this.ground.height(T.x, T.z)),
      fill: r2(d.fill),
      bucketT: r2(st.load),
      truckT: r2(d.scale.total),
      target: d.scale.target,
      load: r2(st.load),
      rated: Number.isFinite(st.rated) ? r2(st.rated) : -1,
      radius: r2(st.radius),
      margin: r2(st.margin),
      edge: st.edge,
      oilT: Math.round(d.hyd.oilT),
      coolant: Math.round(d.coolant),
      fuel: r2(d.fuel),
      lamps: this.ex30.monitor.lamps.map((l) => l.label),
      person: Number.isFinite(person) ? r2(person) : null,
      rules: sh.rules.events
        .slice(-8)
        .reverse()
        .map((e) => ({ t: Math.round(e.t - sh.startT), severity: e.severity, text: e.text })),
    };
  }

  /** Every machine at work, for the holo table's labels: written into `out`, their number returned. */
  fleet(out: FleetUnit[]): number {
    if (this.terrain.site) return 0;
    let n = this.traffic.fleet(out, 0);
    const add = (id: string, name: string, kind: FleetUnit['kind'], x: number, y: number, z: number, h: number, speed: number, load: number, state: string, boxes: Obstacle[], alert = false) => {
      const u = (out[n++] ??= newUnit());
      Object.assign(u, { id, name, kind, x, y, z, h, speed, load, state, boxes, alert });
    };
    const v = this.vehicle;
    const k = this.truck;
    const d = this.digger;
    const does = (on: boolean, speed: number) => (Math.abs(speed) > 0.1 ? 'moving' : on ? 'idling' : 'parked');
    const played = (m: Machine) => (this.replay && this.machine === m ? 'played back' : null);
    add('dozer', 'DOZER', 'dozer', v.x, v.y, v.z, 4.5, Math.abs(v.speed), Math.min(1, v.load / CAPACITY), played('dozer') ?? does(v.engine === 'running', v.speed), [v.footprint(0)]);
    const adt: Obstacle[] = [];
    k.boxes(adt);
    add('adt', 'ARTIC TRUCK', 'truck', k.x, k.y, k.z, 5, Math.abs(k.v), Math.min(1, k.payload / ADT.rated), played('truck') ?? does(k.engine === 'running', k.v), adt);
    add('excavator30', 'EXCAVATOR 30', 'excavator', d.x, d.y, d.z, 5, Math.abs(d.v), 0, does(d.engine === 'running', d.v), [d.footprint(0.8)]);
    const l = this.loaderSnd;
    this.haul.sound(l);
    const lb: Obstacle[] = [];
    this.haul.loaderBoxes(lb);
    add('loader', 'LOADER', 'loader', l.x, l.y - 2, l.z, 5, l.speed, 0, this.haul.active ? 'loading' : 'standing by', lb);
    // People on foot and pickups, with how far they are from the machine in use.
    const d0 = this.pose();
    const off = (x: number, z: number) => Math.max(0, Math.round(d0.gap ? d0.gap(x, z) : footprintDistance(d0.x, d0.z, d0.yaw, x, z)));
    for (const w of this.workers.list) {
      if (w.state === 'gone') continue;
      const gap = off(w.x, w.z);
      const does_ = w.state === 'down' ? 'struck' : `${{ walk: 'walking', stand: 'standing', flee: 'walking clear' }[w.state]} · ${gap} m off`;
      add(`person-${w.id}`, w.name.toUpperCase(), 'person', w.x, w.y, w.z, 1.8, 0, 0, does_, [{ x: w.x, z: w.z, hx: 0.1, hz: 0.1, yaw: w.yaw, y0: w.y, y1: w.y + 1.9 }], w.state === 'down' || gap < PROX.danger);
    }
    for (const c of this.lightVehicles.list) {
      if (c.state === 'gone') continue;
      add(`pickup-${c.id}`, `PICKUP ${c.id}`, 'pickup', c.x, c.y, c.z, 1.9, c.speed, 0, { drive: 'driving', wait: 'waiting', yield: 'giving way' }[c.state], [c.obstacle()]);
    }
    return n;
  }

  /** The haul road's work as it stands, for the holo room's board (null: a site with no road). */
  ops(): PitOps | null {
    return this.terrain.site ? null : this.traffic.ops();
  }

  /** Where one of the fleet is going, and the road before it (points x, y, z written into `out`; how many). */
  trip(id: string): Trip | null {
    return this.terrain.site ? null : this.traffic.trip(id);
  }
  way(id: string, out: Float32Array): number {
    return this.terrain.site ? 0 : this.traffic.way(id, out);
  }

  /** The ground's height as drawn (mine frame), for the holo table's rim. */
  groundAt(x: number, z: number): number {
    return Math.abs(x - this.act.x) < 60 && Math.abs(z - this.act.z) < 60 ? this.ground.drawnHeight(x, z) : this.terrain.coarseHeight(x, z);
  }

  /** Machines for the console's map: the trucks, the excavator, the loader, the other machine (one dot each). */
  private machineList(): Array<{ x: number; z: number; name: string }> {
    const out: Array<{ x: number; z: number; name: string }> = [];
    const seen = new Set<string>();
    for (const ob of this.obstacles) {
      if (!ob.name || !MACHINES.test(ob.name)) continue;
      if (/articulated|loader|dozer/i.test(ob.name)) {
        if (seen.has(ob.name)) continue;
        seen.add(ob.name);
      }
      out.push({ x: ob.x, z: ob.z, name: ob.name });
    }
    return out;
  }

  /** Ground heights on an n x n grid over a square (for the console's map). */
  heightMap(cx: number, cz: number, half: number, n: number): Float32Array {
    const out = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = cx - half + ((i + 0.5) * 2 * half) / n;
        const z = cz - half + ((j + 0.5) * 2 * half) / n;
        out[j * n + i] = Math.abs(x - this.act.x) < 60 && Math.abs(z - this.act.z) < 60 ? this.ground.height(x, z) : this.terrain.coarseHeight(x, z);
      }
    }
    return out;
  }

  /** Is the 360 display in front of the eyes (cab view, within 55 degrees of where the head points)? */
  private displayInView(head: Camera): boolean {
    if (this.view.mode !== 'cab' || this.eyeOverride || this.machine !== 'dozer') return false;
    const L = this.listener.multiplyMatrices(this.view.cab, head.matrixWorld);
    const eye = this.tmp.setFromMatrixPosition(L);
    const fwd = this.tmp2.setFromMatrixColumn(L, 2).normalize().negate();
    const at = this.surround.display.getWorldPosition(this.lisPos).sub(eye).normalize();
    return fwd.dot(at) > Math.cos((55 * Math.PI) / 180);
  }

  /** Dust off the tracks and the blade, exhaust from the stack. */
  private effects(dt: number): void {
    const v = this.vehicle;
    const m = v.matrix;
    const p = this.tmp;
    const vel = this.tmp2;
    const belts = [v.v - (v.w * 2.55) / 2, v.v + (v.w * 2.55) / 2];
    for (let side = 0; side < 2; side++) {
      const speed = Math.abs(belts[side]);
      if (speed < 0.25) continue;
      this.dustAcc[side] += dt * (2.5 * speed + 8 * v.slip);
      while (this.dustAcc[side] >= 1) {
        this.dustAcc[side] -= 1;
        const back = belts[side] > 0 ? 1.9 : -2.3;
        p.set((side ? 1 : -1) * 1.275 + (Math.random() - 0.5) * 0.6, 0.25, back).applyMatrix4(m);
        vel.set((Math.random() - 0.5) * 0.8, 0.4 + Math.random() * 0.5, Math.sign(back) * (0.4 + Math.random() * 0.6)).transformDirection(m).multiplyScalar(1 + speed * 0.4);
        this.dust.emit(p, vel, 4 + Math.random() * 3, 0.5, 2.6 + Math.random() * 1.5, 0.06 + 0.05 * v.slip + Math.min(0.05, speed * 0.015), DUST_COLOUR, 0.1);
      }
    }
    // Soil rolling over in front of the blade.
    const b = v.blade;
    // …and lumps of it spilling round the blade's ends.
    if (!this.replay) this.lumps.bladeShed(dt, b, v.load, CAPACITY, v.speed, SOILS[this.loadSoil]);
    if (v.load > 0.6 && (Math.abs(v.speed) > 0.2 || v.slip > 0.3)) {
      this.dustAcc[2] += dt * (2 + v.load * 0.4);
      while (this.dustAcc[2] >= 1) {
        this.dustAcc[2] -= 1;
        const u = (Math.random() - 0.5) * 2 * b.halfW;
        const ahead = 0.8 + Math.min(2.5, v.load * 0.15);
        p.set(b.cx + b.ux * u + b.vx * ahead, (b.yL + b.yR) / 2 + 0.6 + Math.random() * 0.6, b.cz + b.uz * u + b.vz * ahead);
        vel.set(b.vx * 0.6 + (Math.random() - 0.5) * 0.6, 0.5 + Math.random() * 0.5, b.vz * 0.6 + (Math.random() - 0.5) * 0.6);
        this.dust.emit(p, vel, 4 + Math.random() * 3, 0.6, 3 + Math.random() * 2, 0.1, DUST_COLOUR, 0.12);
      }
    }
    // Exhaust: none while off, a wisp on the starter, a black puff as it catches.
    if (v.engine === 'off' && v.rpm < 60) {
      this.turbo.dozer.reset();
      return;
    }
    let power = Math.max(0, Math.min(1, (v.rpm - 800) / 1100)) * (0.5 + 0.5 * Math.min(1, v.load / CAPACITY + v.slip));
    const soot = this.turbo.dozer.update(dt, power, v.rpm);
    power = Math.max(power, v.puff * 0.95);
    this.dust.emitExhaust(p.copy(this.dozer.exhaust).applyMatrix4(m), v.engine === 'cranking' ? dt * 0.3 : dt, power, soot);
  }

  /**
   * Place the camera rig. In the cab: the dozer's pose, the seat, and the cab
   * shaking (engine, tracks, knocks); else the chase or table rig.
   */
  private placeCamera(headPos: Vector3, dt: number): void {
    if (this.machine === 'truck') {
      this.placeTruckCamera(headPos, dt);
      return;
    }
    if (this.machine === 'excavator') {
      this.placeDigCamera(headPos, dt);
      return;
    }
    const v = this.vehicle;
    const t = this.t;
    // Engine shake: a hum while it runs, a slow shudder on the starter, a shrug as it catches.
    const on = v.engine === 'running' ? Math.min(1, v.rpm / 600) : 0;
    const idle = on * (0.00035 + 0.0007 * Math.max(0, (v.rpm - 750) / 1150)) + (v.engine === 'cranking' ? 0.0006 * (1 + Math.sin(t * 2 * Math.PI * 9)) : 0) + 0.002 * v.puff * v.puff;
    const run = Math.min(1, Math.abs(v.speed) / 2 + v.slip * 0.5);
    const shoe = (t * Math.abs(v.v) * Math.PI * 2) / 0.26;
    const knock = 0.03 * v.shake;
    // The blade cutting firm ground judders through the frame; carried clear, it doesn't.
    const cut = Math.min(1, Math.max(0, -v.bladeGap) / 0.08) * Math.min(1, Math.abs(v.speed) / 0.6 + v.slip);
    const jud = 0.0035 * cut;
    const e = this.eyeOverride ?? this.view.seatEye(this.eye);
    // The cab on its mounts: back as it speeds up, forward as it brakes or shuttles, down and up on a jolt.
    const mount = this.dozerMount;
    mount.update(dt, v.speed, v.y);
    this.tmp.set(
      e.x + idle * Math.sin(t * 151) * Math.sin(t * 2.1) + 0.0006 * run * Math.sin(shoe * 0.5 + 1) + jud * Math.sin(t * 57 + Math.sin(t * 13)) + knock * (Math.random() - 0.5),
      e.y + idle * 1.4 * Math.sin(t * 173 + 1) + 0.0008 * Math.sin(t * 1.7) + 0.0016 * run * Math.abs(Math.sin(shoe)) + jud * 1.3 * Math.sin(t * 71 + 2 * Math.sin(t * 9)) + knock * (Math.random() - 0.5) + mount.heave,
      e.z + idle * Math.sin(t * 137 + 2) + jud * 0.6 * Math.sin(t * 43 + 1) + knock * (Math.random() - 0.5) + mount.surge(EYE.y - CAB_FLOOR),
    );
    const s = this.subject;
    s.x = v.x;
    s.y = v.y;
    s.z = v.z;
    s.yaw = v.yaw;
    s.matrix = v.matrix;
    this.view.update(s, this.tmp, headPos, dt);
    VIEW_SCALE.value = this.view.scale;
    this.camPos.copy(headPos).applyMatrix4(this.view.cab);
  }

  /** The excavator's levers in the cab follow the commands (settled, then left alone while it stands shut down). */
  private updateDigger(t: number, dt: number): void {
    if (this.machine !== 'excavator' && t - this.digLeft > 0.6) return;
    const d = this.digger;
    const c = d.controls;
    const e = this.ex30;
    // The joysticks lean as pushed (up to 20 degrees): forward is -x rotation, right is -z.
    const lean = 0.35;
    const k = 1 - Math.exp(-dt * 14);
    const ease = (o: { rotation: { x: number; z: number } }, fx: number, sx: number) => {
      o.rotation.x += (-fx * lean - o.rotation.x) * k;
      o.rotation.z += (-sx * lean - o.rotation.z) * k;
    };
    const travel = d.travel;
    // Left: y the stick (forward out), x the swing (left is +swing); right: y forward lowers the boom, x right dumps.
    ease(e.sticks[0], travel ? 0 : c.stick, travel ? 0 : -c.swing);
    ease(e.sticks[1], -c.boom, -c.bucket);
    ease(e.travel[0], c.left, 0);
    ease(e.travel[1], c.right, 0);
    e.group.updateMatrixWorld(true);
  }

  /** In the excavator's cab: the upper's pose (it swings with you), the seat; the engine's hum, the tracks, the bucket's knocks. */
  private placeDigCamera(headPos: Vector3, dt: number): void {
    const d = this.digger;
    const t = this.t;
    const on = d.engine === 'running' ? Math.min(1, d.rpm / 600) : 0;
    const idle = on * (0.0003 + 0.0006 * Math.max(0, (d.rpm - 750) / 1150)) + (d.engine === 'cranking' ? 0.0006 * (1 + Math.sin(t * 2 * Math.PI * 9)) : 0) + 0.002 * d.puff * d.puff;
    const run = Math.min(1, d.speed / TRAVEL_TOP + Math.abs(d.w));
    const shoe = (t * Math.max(Math.abs(d.vL), Math.abs(d.vR)) * Math.PI * 2) / 0.19;
    const knock = 0.03 * d.shake;
    // The upper swinging: the cab rocks a little on the slew ring as it starts and stops.
    const sway = 0.004 * (d.rate.swing / DIG_RATE.swing);
    // Digging: the teeth's judder up the arm, 9 to 21 Hz and uneven, a millimetre or two (block E14).
    const jit = 0.0016 * this.digGrind;
    const jx = jit ? jit * (0.5 * Math.sin(t * 58.4) + 0.3 * Math.sin(t * 86.1 + 1.3) + 0.4 * (Math.random() - 0.5)) : 0;
    const jy = jit ? jit * 1.3 * (0.5 * Math.sin(t * 71.3 + 0.4) + 0.3 * Math.sin(t * 132.7) + 0.4 * (Math.random() - 0.5)) : 0;
    const jz = jit ? jit * 0.8 * (0.5 * Math.sin(t * 64.9 + 2.1) + 0.3 * Math.sin(t * 103.3 + 0.7) + 0.4 * (Math.random() - 0.5)) : 0;
    const e = this.eyeOverride ?? this.view.seatEye(this.eye, DIG_EYE);
    this.tmp.set(
      e.x + idle * Math.sin(t * 151) * Math.sin(t * 2.1) + sway + knock * (Math.random() - 0.5) + jx,
      e.y + idle * 1.4 * Math.sin(t * 173 + 1) + 0.0008 * Math.sin(t * 1.7) + 0.002 * run * Math.abs(Math.sin(shoe)) + knock * (Math.random() - 0.5) + jy,
      e.z + idle * Math.sin(t * 137 + 2) + knock * (Math.random() - 0.5) + jz,
    );
    const a = this.act;
    const s = this.subject;
    s.x = a.x;
    s.y = a.y;
    s.z = a.z;
    s.yaw = a.yaw + d.swing;
    s.matrix = this.ex30.upper.matrixWorld;
    this.view.update(s, this.tmp, headPos, dt);
    VIEW_SCALE.value = this.view.scale;
    this.camPos.copy(headPos).applyMatrix4(this.view.cab);
  }

  /** In the truck's cab: its front unit's pose, the seat; the engine's hum, the tyres on the haul road, knocks. */
  private placeTruckCamera(headPos: Vector3, dt: number): void {
    const k = this.truck;
    const t = this.t;
    const on = k.engine === 'running' ? Math.min(1, k.rpm / 600) : 0;
    const idle = on * (0.0003 + 0.0006 * Math.max(0, (k.rpm - 750) / 1150)) + (k.engine === 'cranking' ? 0.0006 * (1 + Math.sin(t * 2 * Math.PI * 9)) : 0) + 0.002 * k.puff * k.puff;
    // Big tyres on a rough floor: a slow, soft roll more than a buzz.
    const run = Math.min(1, Math.abs(k.v) / 8);
    const rough = 0.0035 * run * (Math.sin(t * 7.3 + Math.sin(t * 2.1) * 2) * 0.6 + Math.sin(t * 13.7 + 1) * 0.4);
    const knock = 0.03 * k.shake;
    const e = this.eyeOverride ?? this.view.seatEye(this.eye, ADT_EYE);
    const mount = this.truckMount;
    mount.update(dt, k.v, k.y);
    this.tmp.set(
      e.x + idle * Math.sin(t * 151) * Math.sin(t * 2.1) + rough * 0.5 + knock * (Math.random() - 0.5),
      e.y + idle * 1.4 * Math.sin(t * 173 + 1) + 0.0008 * Math.sin(t * 1.7) + rough + knock * (Math.random() - 0.5) + mount.heave,
      e.z + idle * Math.sin(t * 137 + 2) + rough * 0.3 + knock * (Math.random() - 0.5) + mount.surge(1.2),
    );
    const a = this.act;
    const s = this.subject;
    s.x = a.x;
    s.y = a.y;
    s.z = a.z;
    s.yaw = a.yaw;
    s.matrix = k.front;
    this.view.update(s, this.tmp, headPos, dt);
    VIEW_SCALE.value = this.view.scale;
    this.camPos.copy(headPos).applyMatrix4(this.view.cab);
  }

  /**
   * The sound: what the machine is doing, and where each part of it (and the
   * nearest truck, the excavator) is heard from: panned by where the head
   * faces, muffled by the cab's walls inside, open and fading with distance outside.
   */
  private hear(head: Camera, dt: number): void {
    // The excavator's own valves and swing motor are quiet unless it is the one driven.
    if (this.machine !== 'excavator') this.sp.valveBoom = this.sp.valveStick = this.sp.valveBucket = this.sp.swing = this.sp.swingPush = 0;
    if (this.machine === 'truck') {
      this.hearTruck(dt);
      this.hearAround(head, this.truck.front);
      return;
    }
    if (this.machine === 'excavator') {
      this.hearDig();
      this.hearAround(head, this.ex30.upper.matrixWorld);
      return;
    }
    const v = this.vehicle;
    const sp = this.sp;
    const c = v.controls;
    const running = v.engine === 'running';
    const k = 1 / Math.max(dt, 1e-3);
    const liftRate = Math.abs(v.lift - this.lastLift) * k;
    const tiltRate = Math.abs(v.tilt - this.lastTilt) * k;
    this.lastLift = v.lift;
    this.lastTilt = v.tilt;
    const hyd = Math.min(1, liftRate / 0.5 + tiltRate / 0.25);
    // A valve over relief: the stick held but the blade going nowhere (at its stop, or pressed into the ground).
    const relief = running ? Math.max(Math.abs(c.lift) > 0.3 && liftRate < 0.03 ? Math.abs(c.lift) : 0, Math.abs(c.tilt) > 0.3 && tiltRate < 0.02 ? Math.abs(c.tilt) : 0) : 0;
    const climb = Math.max(0, Math.sin(v.pitch) * Math.sign(v.v)) * 3;
    const cut = Math.min(1, Math.max(0, -v.bladeGap) / 0.05) * Math.min(1, Math.abs(v.speed) / 0.5 + v.slip);
    const carry = Math.min(1, v.load / 6) * Math.min(1, Math.abs(v.speed) / 0.6 + v.slip);
    sp.rpm = v.rpm;
    sp.fire = running ? 1 : 0;
    sp.crank = v.engine === 'cranking' ? 1 : 0;
    sp.load = running ? Math.min(1, 0.08 + 0.3 * Math.abs(c.throttle) + 0.4 * Math.min(1, v.load / CAPACITY) + 0.6 * v.slip + 0.2 * hyd + 0.3 * relief + 0.3 * climb) : 0;
    sp.hyd = running ? hyd : 0;
    sp.relief = relief;
    sp.drive = Math.min(1, Math.abs(v.v) / 2.5 + Math.abs(v.w) * 0.8);
    sp.beltL = v.v - (v.w * 2.55) / 2;
    sp.beltR = v.v + (v.w * 2.55) / 2;
    sp.scrape = Math.min(1, cut * 0.8 + carry * 0.6);
    sp.backup = running && v.engaged && v.v < -0.15 ? 1 : 0;
    this.hornHeld = !this.replay && this.input.horn && v.engine !== 'off';
    sp.horn = this.hornHeld ? 1 : 0;
    // The cab's beeper: the proximity system (a person close), a fault, the crest close while moving.
    const prox = this.workers.detection ? this.workers.level : -1;
    const near = this.edges.nearest < 6.5 && Math.abs(v.speed) > 0.1;
    sp.beep = v.engine === 'off' || this.replay ? 0 : prox >= 2 ? 2 : prox >= 1 || v.hydraulicFault || v.overheat || near ? 1 : 0;
    sp.gradeTone = 0;
    if (v.shake > this.lastShake + 0.15) this.sound.hit(v.shake - this.lastShake);
    this.lastShake = v.shake;
    this.hearAround(head, v.matrix);
  }

  /** The truck: engine and drive line under the cab, the hoist, the load pouring in and sliding out. */
  private hearTruck(dt: number): void {
    const k = this.truck;
    const sp = this.sp;
    const c = k.controls;
    const running = k.engine === 'running';
    const inv = 1 / Math.max(dt, 1e-3);
    const tipRate = Math.abs(k.tip - this.lastTip) * inv;
    this.lastTip = k.tip;
    const hyd = Math.min(1, tipRate / 0.09);
    // The hoist lever held against an end stop: the valve over relief.
    const atEnd = (c.lift > 0.3 && k.tip >= ADT.tipMax - 1e-3) || (c.lift < -0.3 && k.tip <= 1e-3);
    const relief = running && k.engaged && atEnd ? Math.abs(c.lift) * 0.8 : 0;
    const climb = Math.max(0, Math.sin(k.pitch) * Math.sign(k.v)) * 3;
    const gas = Math.max(0, c.throttle);
    sp.rpm = k.rpm;
    sp.fire = running ? 1 : 0;
    sp.crank = k.engine === 'cranking' ? 1 : 0;
    sp.load = running ? Math.min(1, 0.08 + 0.45 * gas * (0.6 + 0.4 * k.payload / ADT.rated) + 0.25 * climb + 0.25 * hyd + 0.3 * relief) : 0;
    sp.hyd = running ? hyd : 0;
    sp.relief = relief;
    sp.drive = Math.min(1, Math.abs(k.v) / 9);
    sp.beltL = sp.beltR = 0;
    // Rock: the loader's bucket pouring in, the load sliding out of the tail; the tyres' crunch.
    sp.scrape = Math.min(1, this.haul.pour * 1.2 + k.spilled * 0.8 + 0.1 * Math.min(1, Math.abs(k.v) / 6));
    if (this.haul.pour > 0 && !this.pourHeard) this.sound.hit(0.35);
    this.pourHeard = this.haul.pour > 0;
    sp.backup = running && k.engaged && k.dir < 0 ? 1 : 0;
    this.hornHeld = !this.replay && this.input.horn && k.engine !== 'off';
    sp.horn = this.hornHeld || this.haul.tooting(this.t) ? 1 : 0;
    const prox = this.workers.detection ? this.workers.level : -1;
    const near = this.edges.nearest < 8 && Math.abs(k.v) > 0.1;
    const bodyUp = k.tip > BODY_UP && k.speed > 0.3;
    sp.beep = k.engine === 'off' || this.replay ? 0 : prox >= 2 || bodyUp ? 2 : prox >= 1 || k.hydraulicFault || k.overheat || near ? 1 : 0;
    sp.gradeTone = 0;
    if (k.shake > this.lastShake + 0.15) this.sound.hit(k.shake - this.lastShake);
    this.lastShake = k.shake;
  }

  private pourHeard = false;
  /** The excavator's teeth through the ground (0..1): the judder felt in the cab (block E14). */
  digGrind = 0;

  /** The excavator: the engine behind the cab, the pumps and valves under the levers, the tracks, the teeth on the ground. */
  private hearDig(): void {
    const d = this.digger;
    const sp = this.sp;
    const c = d.controls;
    const running = d.engine === 'running';
    const r = d.rate;
    const hyd = Math.min(1, Math.abs(r.boom) / DIG_RATE.boom + Math.abs(r.stick) / DIG_RATE.stick + Math.abs(r.bucket) / DIG_RATE.bucket + 0.6 * Math.abs(r.swing) / DIG_RATE.swing);
    // A lever held with its joint at the end of its travel, or the teeth against the ground: the valve over relief.
    const held = Math.max(Math.abs(c.boom) > 0.3 && Math.abs(r.boom) < 0.02 ? Math.abs(c.boom) : 0, Math.abs(c.stick) > 0.3 && Math.abs(r.stick) < 0.02 ? Math.abs(c.stick) : 0, Math.abs(c.bucket) > 0.3 && Math.abs(r.bucket) < 0.02 ? Math.abs(c.bucket) : 0);
    // Or the bucket in the ground with more in its way than it can cut: the arm slowed to a crawl.
    const crawl = d.blocked === 'ground' || d.blocked === 'truck' ? 0.8 * Math.max(Math.abs(c.boom), Math.abs(c.stick), Math.abs(c.bucket)) : 0;
    const relief = running && d.engaged ? Math.max(held, crawl) : 0;
    // Felt in the seat: the cut coming up the arm, the teeth scraping, the arm held against the relief.
    this.digGrind = running && !this.replay ? Math.min(1, 0.9 * Math.min(1, d.cutRate) + (d.grounded && hyd > 0.05 ? 0.25 * hyd : 0) + 0.5 * relief) : 0;
    sp.rpm = d.rpm;
    sp.fire = running ? 1 : 0;
    sp.crank = d.engine === 'cranking' ? 1 : 0;
    sp.load = running ? Math.min(1, 0.08 + 0.5 * hyd + 0.35 * relief + 0.3 * Math.min(1, d.speed / TRAVEL_TOP + Math.abs(d.w))) : 0;
    sp.hyd = running ? hyd : 0;
    sp.relief = relief;
    // Each function heard through its own valve; the swing motor and its brake valve.
    sp.valveBoom = running ? Math.min(1, Math.abs(r.boom) / DIG_RATE.boom) : 0;
    sp.valveStick = running ? Math.min(1, Math.abs(r.stick) / DIG_RATE.stick) : 0;
    sp.valveBucket = running ? Math.min(1, Math.abs(r.bucket) / DIG_RATE.bucket) : 0;
    sp.swing = Math.min(1, Math.abs(r.swing) / DIG_RATE.swing);
    sp.swingPush = running && Math.abs(r.swing) > 0.005 ? d.swingPush : 0;
    sp.drive = Math.min(1, d.speed / TRAVEL_TOP + Math.abs(d.w) * 0.8);
    sp.beltL = d.vL;
    sp.beltR = d.vR;
    // The teeth through the ground, and soil sliding out of the bucket.
    const pour = Math.min(1, (d.poured - this.digPoured) * 8);
    this.digPoured = d.poured;
    sp.scrape = Math.min(1, (d.grounded && hyd > 0.05 ? 0.3 * hyd : 0) + 0.7 * Math.min(1, d.cutRate) + pour);
    // The travel alarm: on whenever the tracks are driven, either way (with the upper swung round, which way is
    // forward is the operator's guess as much as anyone's).
    sp.backup = running && d.engaged && (Math.abs(d.vL) > 0.1 || Math.abs(d.vR) > 0.1) ? 1 : 0;
    this.hornHeld = !this.replay && this.input.horn && d.engine !== 'off';
    sp.horn = this.hornHeld ? 1 : 0;
    const prox = this.workers.detection ? this.workers.level : -1;
    sp.beep = d.engine === 'off' || this.replay ? 0 : prox >= 2 || this.digTip ? 2 : prox >= 1 || d.hydraulicFault || d.overheat || d.coolant >= LAMP_AT.coolant || this.digOver ? 1 : 0;
    // The grade guidance's tone (block E7).
    sp.gradeTone = d.engine === 'running' && !this.replay ? this.grade.tone : 0;
    sp.gradeRate = this.grade.rate;
    if (d.shake > this.lastShake + 0.15) this.sound.hit(d.shake - this.lastShake);
    // A cylinder reaching the end of its stroke: the cushion takes most of it, a soft knock is left.
    else if (d.endHit > 0.05 && !this.replay) this.sound.hit(0.35 * d.endHit);
    this.lastShake = d.shake;
  }

  /**
   * Where each part of the machine driven (its frame: m) and the machines round
   * it are heard from: panned by where the head faces, muffled by the cab's
   * walls inside, open and fading with distance outside.
   */
  private hearAround(head: Camera, m: Matrix4): void {
    const sp = this.sp;
    const truck = this.machine === 'truck';
    const a = this.act;
    // The listener: the mine camera's pose (the rig times the head).
    const L = this.listener.multiplyMatrices(this.view.cab, head.matrixWorld);
    const pos = this.lisPos.setFromMatrixPosition(L);
    const right = this.lisRight.setFromMatrixColumn(L, 0).normalize();
    const inCab = this.view.mode === 'cab' && !this.eyeOverride;
    const p = this.tmp;
    const place = (send: Send, x: number, y: number, z: number, local: boolean, cabGain: number, cabCut: number, frame: Matrix4 = m) => {
      if (local) p.set(x, y, z).applyMatrix4(frame);
      else p.set(x, y, z);
      p.sub(pos);
      const d = Math.max(1e-3, p.length());
      const pan = p.dot(right) / d;
      if (inCab && local) {
        // Through the cab: mostly the frame and the floor carry it, so it hardly pans.
        send.gain = cabGain;
        send.pan = pan * 0.4;
        send.cut = cabCut;
        return;
      }
      const air = Math.min(16000, Math.max(450, 16000 * Math.exp(-d / 260)));
      send.gain = Math.min(1, 6 / Math.max(6, d)) * (inCab ? 0.45 : 1);
      send.pan = pan * (inCab ? 0.6 : 1);
      send.cut = inCab ? Math.min(air, 850) : air;
    };
    if (truck) {
      // Engine under the hood ahead of the cab; the load (pouring in, sliding out) and the hoist on the rear unit.
      const r = this.truck.rear;
      place(sp.engine, 0, 1.8, -0.4, true, 0.75, 950);
      place(sp.trackL, -ADT.track, 0.6, 0, true, 0, 1300);
      place(sp.trackR, ADT.track, 0.6, 0, true, 0, 1300);
      sp.trackL.gain = sp.trackR.gain = 0;
      place(sp.blade, 0, 2.6, this.truck.spilled > 0 ? 3.6 : -1.0, true, 0.55, 1200, r);
      place(sp.rear, 0, 1.2, -2.0, true, 0.35, 1400, r);
    } else {
      place(sp.engine, 0, 2.4, -2.6, true, 0.8, 1000);
      place(sp.trackL, -1.275, 0.5, -0.2, true, 0.6, 1300);
      place(sp.trackR, 1.275, 0.5, -0.2, true, 0.6, 1300);
      place(sp.blade, 0, 0.8, -5.3, true, 0.6, 1100);
      place(sp.rear, 0, 1.6, 3.0, true, 0.3, 1500);
    }
    const tr = this.truckSnd;
    const ex = this.excSnd;
    if (this.terrain.site) tr.on = ex.on = false;
    else {
      this.traffic.sounds(a.x, a.z, tr, ex);
      // The loader, when it is nearer than the excavator: it takes the excavator's voice.
      const ls = this.loaderSnd;
      this.haul.sound(ls);
      if (Math.hypot(ls.x - a.x, ls.z - a.z) < (ex.on ? Math.hypot(ex.x - a.x, ex.z - a.z) : Infinity)) Object.assign(ex, ls);
      // Truck 21 at the haul drill, when it is nearer than the nearest haul truck: it takes the truck's voice.
      const as = this.aiSnd;
      if (this.haul.aiSound(as) && Math.hypot(as.x - a.x, as.z - a.z) < (tr.on ? Math.hypot(tr.x - a.x, tr.z - a.z) : Infinity)) Object.assign(tr, as);
      // The work face's trucks likewise (block E8).
      if (this.face.sound(as, a.x, a.z) && Math.hypot(as.x - a.x, as.z - a.z) < (tr.on ? Math.hypot(tr.x - a.x, tr.z - a.z) : Infinity)) Object.assign(tr, as);
    }
    place(sp.truck, tr.x, tr.y, tr.z, false, 0, 0);
    sp.truck.gain = tr.on ? sp.truck.gain * 0.9 : 0;
    sp.truck.rpm = tr.rpm;
    sp.truck.load = tr.load;
    sp.truck.speed = tr.speed;
    place(sp.exc, ex.x, ex.y, ex.z, false, 0, 0);
    sp.exc.gain *= 0.7;
    sp.exc.rpm = ex.rpm;
    sp.exc.load = ex.load;
    sp.wind = inCab ? 0.012 : this.view.mode === 'table' ? 0.02 : 0.05;
    // The cab's fan runs with the ignition.
    sp.fan = inCab && (truck ? this.truck.engine : this.vehicle.engine) !== 'off' ? 0.02 : 0;
    sp.master = 0.32;
    this.sound.update(sp, true, this.t);
  }

  /**
   * Keep the sun's shadow box on what's being looked at (the dozer, or the whole
   * sand table), moved in whole shadow-map texels so edges don't crawl.
   */
  private followSun(): void {
    const d = this.sunDir;
    const half = this.view.shadowHalf;
    const size = Math.min(quality().shadowMap, this.view.shadowSize);
    const sh = this.sun.shadow;
    if (sh.mapSize.x !== size) {
      sh.mapSize.set(size, size);
      sh.map?.dispose();
      sh.map = null;
      // (The new one is needed for the very next picture, also where they are drawn every few frames only.)
      this.renderer.shadowMap.needsUpdate = true;
    }
    const back = Math.max(120, 2 * half + 60);
    if (half !== this.shadowHalf) {
      this.shadowHalf = half;
      const sc = this.sun.shadow.camera;
      sc.left = sc.bottom = -half;
      sc.right = sc.top = half;
      sc.near = back - Math.max(60, 1.5 * half);
      sc.far = back + Math.max(70, 1.5 * half);
      sc.updateProjectionMatrix();
    }
    const right = this.tmp.set(d.z, 0, -d.x).normalize();
    const up = this.tmp2.crossVectors(d, right);
    const texel = (2 * half) / size;
    const { x: px, y: py, z: pz } = this.view.shadowCentre;
    const a = Math.round((px * right.x + py * right.y + pz * right.z) / texel) * texel;
    const b = Math.round((px * up.x + py * up.y + pz * up.z) / texel) * texel;
    const c = px * d.x + py * d.y + pz * d.z;
    const target = this.sun.target.position;
    target.set(right.x * a + up.x * b + d.x * c, right.y * a + up.y * b + d.y * c, right.z * a + up.z * b + d.z * c);
    this.sun.position.copy(target).addScaledVector(d, back);
    this.sun.target.updateMatrixWorld();
  }

  /** Draw the mine for one eye (or the mono camera). */
  /** Programs precompile() made, once they are all ready (null: not yet). */
  compiled: number | null = null;

  /**
   * Compile every material's shaders for the scene as it is lit now, a few a frame and in the background
   * where the GPU allows it (parallel shader compile), so the first look at a machine, its cab or a drill
   * doesn't stall a frame compiling them. Things made later (a drill's design, AR marks) still compile
   * when first drawn. Resolves when the GPU has them all.
   */
  async precompile(slices: Slices): Promise<number> {
    const r = this.renderer;
    const before = r.info.programs?.length ?? 0;
    const rt = new WebGLRenderTarget(1, 1);
    for (const [spots, toTexture] of [
      [false, false], // by day: the work lights off
      [false, true],
      [true, false], // the work lights on (L, or at night)
    ]) {
      await compileSlowly(r, this.scene, this.cam, drawables(this.scene), slices, (fn) => this.asLit(spots, toTexture ? rt : null, [], fn));
    }
    rt.dispose();
    return (this.compiled = (r.info.programs?.length ?? 0) - before);
  }

  /** With the state a picture of the mine is drawn in (programs are made for each such state). */
  private asLit(spots: boolean, target: WebGLRenderTarget | null, planes: Plane[], fn: () => void): void {
    const r = this.renderer;
    const c = this.cam;
    const were = { target: r.getRenderTarget(), tm: r.toneMapping, planes: r.clippingPlanes, spots: this.spots.map((l) => l.visible), layers: c.layers.mask };
    // The lights as render() sees them (its layers); a program is made for each count of lights.
    c.layers.set(0);
    c.layers.enable(LAYER_OVERLAY);
    c.layers.enable(LAYER_MACHINE);
    for (const l of this.spots) l.visible = spots;
    r.setRenderTarget(target);
    // As the mine is drawn on screen (ACES); drawn into a texture (the mirrors, the cab cameras): linear, none.
    r.toneMapping = ACESFilmicToneMapping;
    r.clippingPlanes = planes;
    fn();
    r.clippingPlanes = were.planes;
    r.setRenderTarget(were.target);
    r.toneMapping = were.tm;
    this.spots.forEach((l, i) => (l.visible = were.spots[i]));
    c.layers.mask = were.layers;
  }

  /**
   * Make ready to be drawn on the holo table, a little a frame: its shaders with the table's clip
   * planes, then each thing drawn once, unseen. `place` puts the rig where the table has it.
   */
  async warmForTable(place: (rig: ViewRig) => void, samples: number, slices: Slices): Promise<void> {
    const r = this.renderer;
    const rt = tinyTarget(samples);
    const things = drawables(this.scene).filter((o) => !this.isSky(o));
    const asTable = (fn: () => void) => {
      const rig = this.view;
      const { external, shadowSize, shadowDue } = rig;
      rig.external = place;
      place(rig);
      fn();
      Object.assign(rig, { external, shadowSize, shadowDue });
      rig.planes.length = 0;
    };
    await compileSlowly(r, this.scene, this.cam, things, slices, (fn) => asTable(() => this.asLit(false, rt, this.view.planes, fn)));
    const eye = new PerspectiveCamera(50, 1, 0.1, 100);
    const draw = () =>
      asTable(() => {
        const was = r.getRenderTarget();
        r.setRenderTarget(rt);
        this.followSun();
        r.shadowMap.needsUpdate = true;
        // (The work lights off, as they are till someone sits in a cab: update() hasn't seen to them yet.)
        const lit = this.spots.map((l) => l.visible);
        for (const l of this.spots) l.visible = false;
        this.render(r, eye);
        this.spots.forEach((l, i) => (l.visible = lit[i]));
        r.setRenderTarget(was);
      });
    await drawSlowly(things, draw, slices);
    rt.dispose();
  }

  private isSky(o: Object3D): boolean {
    return o === this.sky || o === this.stars || o === this.rain.lines;
  }

  /** On the holo table (scene/room/TableLod.ts): the pit's ground at so many pixels a metre, no column wider than `widest` of them. */
  tableGround(perMetre: number, widest: number): number {
    return this.terrain.forTable(perMetre, widest);
  }

  /** ... and the fine ground round the machine driven, or the pit's own there. */
  tablePatch(on: boolean): void {
    this.ground.mesh.visible = on;
    this.terrain.closeHole(!on);
  }

  render(renderer: WebGLRenderer, eye: PerspectiveCamera | Camera): void {
    eye.updateMatrixWorld();
    const c = this.cam;
    c.matrixAutoUpdate = false;
    c.matrixWorldAutoUpdate = false;
    const view = this.view;
    c.matrixWorld.multiplyMatrices(view.cab, eye.matrixWorld);
    c.matrixWorldInverse.copy(c.matrixWorld).invert();
    c.projectionMatrix.copy(eye.projectionMatrix);
    const e = c.projectionMatrix.elements;
    // A wider field of view than the display's (seen from further back): scale the image about
    // its centre, but keep each eye's offset, so far things stay where the eyes expect them.
    e[0] /= view.zoom;
    e[5] /= view.zoom;
    const near = view.near;
    const far = view.far;
    e[10] = -(far + near) / (far - near);
    e[14] = (-2 * far * near) / (far - near);
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    c.near = near;
    c.far = far;
    const tm = renderer.toneMapping;
    const ex = renderer.toneMappingExposure;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = EXPOSURE * this.brightness;
    const table = view.mode === 'table';
    const planes = renderer.clippingPlanes;
    if (table) renderer.clippingPlanes = view.planes;
    const sv = this.surround;
    // The world and the operator's overlays; the machine too, unless it is seen through.
    c.layers.set(0);
    c.layers.enable(LAYER_OVERLAY);
    if (!sv.seeThrough) c.layers.enable(LAYER_MACHINE);
    // (While the debug panel counts the whole picture, three's counts run on.)
    const { autoReset, render } = renderer.info;
    const before = autoReset ? { calls: 0, triangles: 0 } : { calls: render.calls, triangles: render.triangles };
    renderer.render(this.scene, c);
    this.passCost.calls = render.calls - before.calls;
    this.passCost.triangles = render.triangles - before.triangles;
    if (sv.seeThrough) {
      // The machine as glass over the remembered ground.
      const ac = renderer.autoClear;
      renderer.autoClear = false;
      c.layers.set(LAYER_MACHINE);
      this.scene.overrideMaterial = sv.ghost;
      renderer.render(this.scene, c);
      this.scene.overrideMaterial = null;
      renderer.autoClear = ac;
    }
    if (this.mirrorsDue) {
      // Once a frame, after the first eye: the truck's mirrors in view, from that eye.
      this.mirrorsDue = false;
      this.adt.mirrors?.render(renderer, this.scene, c, this.mirrorEye.setFromMatrixPosition(c.matrixWorld), this.truck.front, MIRROR_LAYERS, far);
    }
    if (this.digCamsDue) {
      // Once a frame, after the first eye: the excavator's monitor, if it is in view and on a page with the
      // cameras (one camera a frame).
      this.digCamsDue = false;
      if (CAM_REGION[this.ex30.monitor.page]) {
        this.ex30.upper.updateWorldMatrix(true, false);
        this.ex30.cams.render(renderer, this.scene, c, this.ex30.upper.matrixWorld, MIRROR_LAYERS, far);
      }
    }
    if (this.surroundDue) {
      // Once a frame, after the first eye (its shadows are reused): the 360 cameras.
      this.surroundDue = false;
      const vs = VIEW_SCALE.value;
      VIEW_SCALE.value = 1;
      this.terrain.coarsest();
      sv.render(renderer, this.scene);
      this.terrain.updateLod(this.act.x, this.act.z);
      VIEW_SCALE.value = vs;
    }
    if (table) renderer.clippingPlanes = planes;
    if (table && !view.external) {
      // The table's earth sides and board, not cut by its own sides.
      const ac = renderer.autoClear;
      renderer.autoClear = false;
      renderer.render(view.tableScene, c);
      renderer.autoClear = ac;
    }
    renderer.toneMapping = tm;
    renderer.toneMappingExposure = ex;
  }
}

/** What the truck's mirrors show: the world and the machines (not the screens and overlays). */
const MIRROR_LAYERS = (1 << 0) | (1 << LAYER_MACHINE);

/** Obstacles named as machines (hazard rings, the console's map). */
const MACHINES = /truck|excavator|loader|dozer/i;

let fogPatched = false;
/**
 * three's FogExp2 is exp(-(d*z)^2): clear up close, then a wall. Dusty air reads
 * better as plain exponential haze, capped so distant ridges stay as silhouettes.
 * Only scenes with FogExp2 use this chunk (the VOW scene has no fog).
 */
function clock(seconds: number): string {
  const s = Math.max(0, seconds);
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

function patchFog(): void {
  if (fogPatched) return;
  fogPatched = true;
  ShaderChunk.fog_fragment = ShaderChunk.fog_fragment.replace(
    'float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );',
    'float fogFactor = min( 0.9, 1.0 - exp( - fogDensity * vFogDepth ) );',
  );
}
