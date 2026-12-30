// Types shared by the main process, preload, and renderer.

/**
 * One head-pose sample. Identical shape for the real helper and mock mode.
 * Coordinates are OpenGL / three.js: x right, y up, z backward.
 */
export interface PoseSample {
  /** Wall-clock time (epoch ms) when the pose was read; compare with performance.timeOrigin + performance.now(). */
  t: number;
  /** Orientation quaternion [x, y, z, w]. */
  q: [number, number, number, number];
  /** Position in metres; present only when 6DoF tracking is active. */
  p?: [number, number, number];
}

export type HelperState =
  | 'mock' // no helper; renderer generates poses from the mouse
  | 'starting'
  | 'searching' // helper running, no glasses on the USB bus
  | 'tracking'
  | 'lost' // glasses unplugged mid-session
  | 'error' // helper reported an SDK error (it retries on its own)
  | 'crashed' // helper process exited unexpectedly; main will restart it
  | 'stopped';

export interface HelperStatus {
  state: HelperState;
  mode: 'real' | 'mock';
  detail?: string;
  device?: string;
  dof?: number;
  stable?: boolean;
  restarts: number;
  /** Epoch ms of the next restart attempt when state === 'crashed'. */
  retryAt?: number;
  /** Glasses display mode as reported by the helper (null mode = could not be read). */
  display?: { mode: number | null; is3d: boolean; error?: string };
}

export interface AppConfig {
  mock: boolean;
  /** Head-tracking mode the helper was started with. */
  dof: 3 | 6;
  /** Vertical FOV (degrees) while the window is on the VITURE display. */
  fovGlasses: number;
  /** Vertical FOV (degrees) on any other display (laptop / monitor). */
  fovDesktop: number;
}

export interface PanoramaPayload {
  name: string;
  mime: string;
  data: ArrayBuffer;
}

/** One file of a 3D model: the model itself or a texture / .mtl / .bin it uses. */
export interface ModelFile {
  /** Path relative to the model's folder, with "/" separators (the model file first). */
  name: string;
  data: ArrayBuffer;
}

export interface ModelPayload {
  /** The model file first, then the files next to it that it may refer to. */
  files: ModelFile[];
  /** Who made it and under which license (from a Sketchfab-style license.txt next to it). */
  credit?: ModelCredit;
}

/** Attribution for a model, as Creative Commons licenses require. */
export interface ModelCredit {
  title?: string;
  author?: string;
  /** e.g. "CC-BY-4.0" */
  license?: string;
  source?: string;
}

/** A model in the library folder (app/assets/models/). */
export interface LibraryModel {
  /** "lib:<folder or file name>" */
  id: string;
  /** Name to show: the credit's title, else the folder name. */
  label: string;
  credit?: ModelCredit;
}

/** Where the 3D model floats and how it is turned (workspace space, like a screen). */
export interface ModelLayout {
  /** Heading / elevation (degrees) and distance (m) of the model's centre, like a screen. */
  yaw: number;
  pitch: number;
  distance: number;
  /** Diameter of the model's bounding sphere (m). */
  size: number;
  /** Turntable rotation and tilt toward you (degrees). */
  turn: number;
  tilt: number;
  /** Exploded view: 0 = assembled, 1 = fully apart. */
  explode: number;
  /** Turns slowly on its own. */
  spin: boolean;
}

/** A display mirrored into the 3D space: one of our virtual displays or a physical one. */
export interface MirrorDisplay {
  /** CGDirectDisplayID. */
  id: number;
  /** Stable key for the saved layout ("vd1", "vd2", "display-<id>"). */
  key: string;
  name: string;
  kind: 'virtual' | 'physical';
  /** Capture size in pixels (aspect = display aspect). */
  width: number;
  height: number;
  /** desktopCapturer source id for getUserMedia, or null if not (yet) visible to capture. */
  sourceId: string | null;
  /** Currently the macOS main display (menu bar, Dock, new windows). */
  isMain: boolean;
}

export interface DisplaysState {
  /** Status of the virtual displays (physical displays are mirrored regardless). */
  status: 'off' | 'unavailable' | 'starting' | 'ready' | 'error';
  detail?: string;
  /** Every display except the one the app window is on, virtual ones first. */
  displays: MirrorDisplay[];
  /** macOS Screen Recording permission for this app. */
  permission: 'granted' | 'denied' | 'not-determined' | 'restricted' | 'unknown';
  /** Accessibility permission (needed to move windows off the glasses); null = not needed yet. */
  accessibility: boolean | null;
  /** True while the app is on the glasses: main display switched, glasses kept clear of windows. */
  immersive: boolean;
}

/** Permission / onboarding state for the setup screen. */
export interface SetupState {
  /** process.platform of the main process ('darwin', 'win32', ...). */
  platform: string;
  screen: DisplaysState['permission'];
  accessibility: boolean;
  /** The VITURE display is connected. */
  glassesConnected: boolean;
  /** The app window is currently fullscreen on the glasses. */
  immersive: boolean;
}

/** Renderer preferences persisted in <userData>/prefs.json. */
export interface Prefs {
  anchor: 'spatial' | 'smooth' | 'head';
  ambient: boolean;
  /** Side-by-side stereo preview when no glasses are in 3D mode. */
  stereoPreview: boolean;
  smoothing: number;
  ipd: number;
  /** Go fullscreen on the glasses at launch without showing the setup card. */
  autoEnter: boolean;
  /** Hand-tracking pointer from the Mac's camera (ray + pinch). */
  hands: boolean;
  /** Camera for Hands: the Mac's (default, more reliable) or the glasses' front camera. */
  handsCamera: 'mac' | 'glasses';
  /**
   * How the hand aims: 'gaze' (a reticle at the centre of the view, aimed with
   * the head; pinch or tap anywhere to click, as on Vision Pro) or 'finger'
   * (the dot follows the index fingertip). Missing: fingertip.
   */
  handAim?: 'gaze' | 'finger';
  /**
   * Background: the panorama image, the Dozer Cab scene (you sit in a dozer
   * on a bench of an open-pit mine), the Holo Room (a hall with a hologram
   * table: the live mine or 3D models on it), or none (black, so the grid and
   * screens stand alone).
   */
  skybox: 'panorama' | 'dozer' | 'room' | 'off';
  /** Glowing wireframe floor to the horizon (depth cue). */
  grid: boolean;
  /** See-through: the glasses' camera image replaces the sky, scenery and grid. */
  seeThrough: boolean;
  /** How see-through looks: the camera picture, or only the outlines of things. */
  seeThroughStyle: 'camera' | 'outline';
  /** 3D models are shown. */
  model: boolean;
  /**
   * Which models are out: "demo", "file" (the file last opened with Open
   * Model), "lib:<name>" (app/assets/models/<name>). Unset = every model in
   * the library, or the demo if the library is empty.
   */
  modelSet?: string[];
  /** Where each model is and how it is turned, by the id above. */
  modelLayouts?: Record<string, ModelLayout>;
  /** Lower the resolution while the frame rate can't keep up (missing: on). */
  autoRes?: boolean;
  /** The version whose setup card (first run) or "what's new" (after an update) was last seen. */
  seenVersion?: string;
  /** The curved display in the Lake environment (missing: never used). */
  spatial?: SpatialPrefs;
}

/** The curved display's shapes, after visionOS's Mac Virtual Display: 16:9, 21:9 and 32:9. */
export type CurvedMode = 'standard' | 'wide' | 'ultrawide';

/**
 * The desktop behind each shape, in points (Apple's figures: 2560, 3360 and 5120 × 1440). The virtual
 * display is made this size, so an ultrawide is a real 32:9 display, not a stretched 16:9 one.
 */
export const CURVED_SIZE: Record<CurvedMode, { width: number; height: number }> = {
  standard: { width: 2560, height: 1440 },
  wide: { width: 3360, height: 1440 },
  ultrawide: { width: 5120, height: 1440 },
};

/** The curved display scene, as last left. */
export interface SpatialPrefs {
  on: boolean;
  mode: CurvedMode;
  light: 'day' | 'dusk';
  /** How much of the surroundings the environment replaces, 0..1 (Vision Pro: the Digital Crown). */
  immersion: number;
  /** Where the display is: heading and elevation (deg), distance (m), and its height as a share of the distance. */
  yaw: number;
  pitch: number;
  distance: number;
  size: number;
}

/** What the virtual displays are made as; null: the settings' own (two of 1920 × 1080). */
export interface VirtualMode {
  width: number;
  height: number;
  count: number;
}

/** About this install: shown on the setup card and the instructor's console. */
export interface AppInfo {
  version: string;
  /** process.platform, or 'browser'. */
  platform: string;
  /** Where the trainees, layouts and settings are kept; null in a browser (its own storage). */
  dataDir: string | null;
  /** The crash log (errors.log) and the main log; null in a browser. */
  logsDir: string | null;
  /** Running from an installer's copy (not the repository). */
  packaged: boolean;
}

/** The folders the setup card can open. */
export type AppFolder = 'data' | 'logs' | 'backups';

/** API exposed on window.vow by the preload script. */
export interface VowApi {
  getConfig(): Promise<AppConfig>;
  getStatus(): Promise<HelperStatus>;
  /** Whether the app window is currently on the glasses' display. */
  onWindowOnGlasses(cb: (onGlasses: boolean) => void): () => void;
  getPanorama(): Promise<PanoramaPayload | null>;
  loadLayout(): Promise<unknown | null>;
  saveLayout(layout: unknown): Promise<void>;
  onPose(cb: (pose: PoseSample) => void): () => void;
  onStatus(cb: (status: HelperStatus) => void): () => void;
  toggleFullscreen(): void;
  moveToNextDisplay(): void;
  getDisplays(): Promise<DisplaysState>;
  onDisplays(cb: (state: DisplaysState) => void): () => void;
  /** Move the real cursor onto a mirrored display at normalised (u, v); v = 0 is the bottom edge. */
  enterDisplay(displayId: number, u: number, v: number): void;
  /** Fired when the cursor moves onto (id) or off (null) a virtual display. */
  onCursorDisplay(cb: (displayId: number | null) => void): () => void;
  openScreenRecordingSettings(): void;
  openAccessibilitySettings(): void;
  /** Ask the glasses to switch to SBS 3D (true) or 2D. */
  setGlasses3d(on: boolean): void;
  /** macOS: make the virtual displays another size (the curved display's 21:9, 32:9), or their usual one again (null). */
  setVirtualMode(mode: VirtualMode | null): void;
  /** Restart head tracking in 3DoF or 6DoF (persisted). */
  setDof(dof: 3 | 6): void;
  getSetup(): Promise<SetupState>;
  /** Trigger the macOS Screen Recording prompt and open its settings page. */
  requestScreenRecording(): void;
  /** Trigger the macOS Accessibility prompt and open its settings page. */
  requestAccessibility(): void;
  /** Quit and reopen (permissions take effect after a relaunch). */
  relaunch(): void;
  /** Go fullscreen on the glasses (immersive mode). */
  enterImmersive(): void;
  /** Main tells the renderer to show the setup screen (e.g. after ⌃⌥Q). */
  onShowSetup(cb: () => void): () => void;
  /** The Mode menu (macOS, ⌘1–⌘4): go into mode 1–4 (renderer/src/modes.ts). */
  onMode(cb: (n: number) => void): () => void;
  loadPrefs(): Promise<Partial<Prefs> | null>;
  savePrefs(prefs: Prefs): Promise<void>;
  /** Pick a 3D model file (open dialog); null if cancelled. Remembered for lastModel(). */
  openModel(): Promise<ModelPayload | null>;
  /** The model file last picked with openModel(), read again; null if there is none or it is gone. */
  lastModel(): Promise<ModelPayload | null>;
  /** Models in the library folder (app/assets/models/). */
  modelLibrary(): Promise<LibraryModel[]>;
  /** Read one library model by id; null if it is gone. */
  readLibraryModel(id: string): Promise<ModelPayload | null>;
  /** Dozer Cab: save an assessed run (JSON + CSV) under <userData>/runs/; the JSON's path, or null. */
  saveRun(record: unknown, csv: string): Promise<string | null>;
  /** Pick a saved run (open dialog) for replay; null if cancelled. */
  openRun(): Promise<unknown | null>;
  /** Show the folder the runs are saved in. */
  showRuns(): void;
  /** Training management: save a trainee's training record (printable HTML + CSV) under <userData>/training/; the HTML's path, or null. */
  saveTraining(base: string, html: string, csv: string): Promise<string | null>;
  /** Scenario editor: save a scenario (JSON) under <userData>/scenarios/; its path, or null. */
  saveScenario(file: string, json: string): Promise<string | null>;
  /** A clip the instructor recorded of the operator's view (WebM): <userData>/clips/ in the app, a download in a browser. Where it went. */
  saveClip(file: string, data: ArrayBuffer): Promise<string | null>;
  /** Pick a site survey (GeoTIFF DEM, point cloud, LandXML); null if cancelled. */
  openSite(): Promise<SiteFile | null>;
  /** One of the sample surveys shipped with the app, by file name; null if there is no such sample. */
  readSiteSample(name: string): Promise<SiteFile | null>;
  /** Open (or bring up) the instructor's console window. */
  openInstructor(): void;
  /** The cab: the run's state for the console. */
  sendInstructorState(state: unknown): void;
  /** The console: the run's state from the cab. */
  onInstructorState(cb: (state: unknown) => void): () => void;
  /** The console: a command for the cab. */
  sendInstructorCommand(cmd: unknown): void;
  /** The cab: a command from the console. */
  onInstructorCommand(cb: (cmd: unknown) => void): () => void;
  /** Version, platform, the data and log folders. */
  getAppInfo(): Promise<AppInfo>;
  /** Opens one of the app's folders in the file manager (nothing in a browser). */
  showFolder(which: AppFolder): void;
  /**
   * A small store kept between sessions (electron/store.ts: files in the data folder; a browser:
   * its local storage). Read synchronously: the mine reads its stores while it is built.
   */
  storeGet(key: string): string | null;
  storeSet(key: string, value: string): void;
  /** Writes the trainees' book as a backup file (backups/, shown in the file manager); a browser downloads it. Where it went, or null. */
  saveBackup(file: string, json: string): Promise<string | null>;
  /** A page's error, for the local crash log (electron/log.ts); a browser only prints it. */
  logError(message: string): void;
}

/** A site survey file as read from disk. */
export interface SiteFile {
  name: string;
  data: ArrayBuffer;
}
