import { AutoResolution } from './perf/AutoResolution';
import { GpuTimer } from './perf/GpuTimer';
import { Slices } from './perf/slices';
import { mineHost, QUALITY, setMineHost } from './scene/mine/host';
import { Euler, MathUtils, PMREMGenerator, Quaternion, PerspectiveCamera, Scene, SRGBColorSpace, StereoCamera, Texture, Vector2, Vector3, WebGLRenderer } from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { DisplaysState, HelperStatus, Prefs } from '../../shared/types';
import type { InstructorCommand, MineScene } from './scene/mine/MineScene';
import type { RoomMode } from './scene/room/RoomMode';
import { HandTracker, type HandCamera, type HandState } from './interaction/HandTracker';
import { Interaction } from './interaction/Interaction';
import { HeadTracker } from './pose/HeadTracker';
import { ModelGallery } from './models/ModelGallery';
import { MockHead } from './pose/MockHead';
import { Ambient } from './scene/Ambient';
import { FLOOR_Y, Grid } from './scene/Grid';
import { Panorama, PANORAMA_RADIUS } from './scene/Panorama';
import { Passthrough, type PassthroughState } from './scene/Passthrough';
import { DEFAULT_SPATIAL, MODE_NAMES, SpatialScene } from './scene/spatial/SpatialScene';
import { ScreenManager } from './screens/ScreenManager';
import { anglesFromDirection, LIMITS, type ScreenLayout, type VirtualScreen } from './screens/VirtualScreen';
import { SurroundPanel } from './ui/SurroundPanel';
import { KeyGuide } from './ui/KeyGuide';
import { TrainingPanel } from './ui/TrainingPanel';
import { ReplayPanel } from './ui/ReplayPanel';
import { ControlCenter, type ControlAction } from './ui/ControlCenter';
import { Cursor3D } from './ui/Cursor3D';
import { HandOutline } from './ui/HandOutline';
import { Hud } from './ui/Hud';
import { Overlay } from './ui/Overlay';
import { Setup } from './ui/Setup';
import { appStore, reportErrors, vow } from './vow';
import { type AppMode, MODE_KEYS, modeByNumber, modeInfo } from './modes';

const HANDS_GAZE_TOAST = 'Hands: look at something (the ring is your aim) and pinch or tap anywhere to click · keep pinching and move the hand (or the head) to drag · Hand Aim: fingertip instead';
const HANDS_FINGER_TOAST = 'Hands: the dot is your index fingertip · tap (a quick dip of the finger) to click, keep it down to drag · a pinch works too · holding a screen, push / pull to move it back / in';
const DEFAULT_PREFS: Prefs = { anchor: 'spatial', ambient: true, stereoPreview: false, smoothing: 0.2, ipd: 0.063, autoEnter: false, hands: false, handsCamera: 'mac', skybox: 'panorama', grid: true, seeThrough: false, seeThroughStyle: 'camera', model: false };
/** Stereo convergence distance (m): roughly where the glasses' optics put the virtual image. */
const CONVERGENCE = 4;
/** Smooth Follow: start following past this yaw offset (deg), stop within this one. */
const FOLLOW_START = 25;
const FOLLOW_STOP = 2;
const UP = new Vector3(0, 1, 0);
const HANDS_LINE: Record<HandState, string> = { off: 'Off', starting: 'Starting…', 'no-hand': 'Show a hand', tracking: 'Tracking', error: 'Error' };
/** Cinema: how far the screen goes (m), how much of the view it fills, how dim the scenery gets. */
const CINEMA_DISTANCE = 30;
const CINEMA_FILL_W = 0.85;
const CINEMA_FILL_H = 0.75;
const CINEMA_DIM = 0.15; // linear: about 40 % brightness on screen
const CINEMA_TWEEN_S = 1.4;

// Uncaught errors go to the local crash log (electron/log.ts).
reportErrors('renderer');
// The mine keeps its trainees, view and switches in the app's data folder (a browser: local storage).
setMineHost({ store: appStore });

async function boot() {
  const config = await vow.getConfig();
  const storedPrefs = await vow.loadPrefs();
  const prefs: Prefs = { ...DEFAULT_PREFS, ...(storedPrefs ?? {}) };
  let savePrefsTimer: number | null = null;
  const savePrefs = () => {
    if (savePrefsTimer !== null) clearTimeout(savePrefsTimer);
    savePrefsTimer = window.setTimeout(() => void vow.savePrefs(prefs), 300);
  };
  // Read by pushControlState(), which status events can call early in boot.
  let handState: HandState = 'off';
  let handCamera: HandCamera = 'mac';
  let seeState: PassthroughState = 'off';
  let cinema: { screen: VirtualScreen; saved: ScreenLayout } | null = null;
  let tween: { screen: VirtualScreen; from: ScreenLayout; to: ScreenLayout; t: number } | null = null;
  let dim = 1;
  /** Dozer Cab scene: built on first use (it takes a moment), then kept. */
  let mine: MineScene | null = null;
  let mineLoading = false;
  /** The Holo Room (scene/room): loaded on first use, then kept. */
  let holo: RoomMode | null = null;
  let holoLoading = false;

  const canvas = document.getElementById('scene') as HTMLCanvasElement;
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  // Drawn at a share of the display's pixels while the frame rate can't keep up (perf/AutoResolution).
  // Off in a scripted browser (tests): its frame times say nothing about the machine.
  const autoRes = new AutoResolution();
  autoRes.enabled = prefs.autoRes !== false && !navigator.webdriver;
  let autoResToasted = false;
  /** What each part of the picture takes, while the debug panel shows it. */
  const timer = new GpuTimer(renderer);
  /** The steps of detail given up, for the debug panel and the control center. */
  const detailLine = () => (autoRes.detail ? ` · detail −${autoRes.detail}` : '');
  const applyRatio = () => {
    // A phone-class GPU (the mine's lite quality, scene/mine/host.ts) isn't asked for more than 1.5 device pixels a pixel.
    const r = Math.min(window.devicePixelRatio, QUALITY[mineHost.quality].maxPixelRatio) * autoRes.scale;
    if (renderer.getPixelRatio() !== r) renderer.setPixelRatio(r);
  };
  applyRatio();
  renderer.outputColorSpace = SRGBColorSpace;

  const scene = new Scene();
  const camera = new PerspectiveCamera(config.fovDesktop, 1, 0.05, PANORAMA_RADIUS * 2);
  camera.focus = CONVERGENCE;
  scene.add(camera); // the HUD is parented to the camera
  const stereoCam = new StereoCamera();
  stereoCam.eyeSep = prefs.ipd;

  const panorama = new Panorama();
  scene.add(panorama.mesh);
  panorama.mesh.visible = prefs.skybox === 'panorama';
  const ambient = new Ambient();
  ambient.enabled = prefs.ambient;
  scene.add(ambient.group);
  const grid = new Grid();
  grid.enabled = prefs.grid;
  scene.add(grid.mesh, grid.footprints);
  const passthrough = new Passthrough((st, detail) => {
    seeState = st;
    if (st === 'error') {
      overlay.toast(`See-through: ${detail ?? 'failed to start'}`);
      prefs.seeThrough = false;
      savePrefs();
    } else if (st === 'on' && passthrough.camera === 'mac') overlay.toast('See-through: glasses camera not found — showing the Mac camera');
    applyBackground();
    pushControlState();
  });
  passthrough.setStyle(prefs.seeThroughStyle);
  scene.add(passthrough.mesh);
  /** See-through replaces the sky, scenery and grid while its image is up (their own settings stay). */
  let lastScene = '';
  /** The curved display and its lake, made once the screens are there. */
  let spatial: SpatialScene | null = null;
  let before: Prefs['skybox'] = 'panorama';
  /** The desktop's own sky (the panorama, or the dark), to come back to from the other modes. */
  let deskSky: 'panorama' | 'off' = prefs.skybox === 'off' ? 'off' : 'panorama';
  /** The mode now (modes.ts): one world at a time. */
  const modeNow = (): AppMode => (prefs.spatial?.on ? 'curved' : prefs.skybox === 'dozer' ? 'mine' : prefs.skybox === 'room' ? 'room' : 'desktop');
  function applyBackground() {
    const see = prefs.seeThrough && seeState === 'on';
    const lake = !!prefs.spatial?.on;
    const dozer = prefs.skybox === 'dozer';
    const inRoom = prefs.skybox === 'room';
    // Another scene, another load: full resolution again, and measure afresh.
    const sceneNow = lake ? 'lake' : see ? 'see' : prefs.skybox;
    if (sceneNow !== lastScene) {
      lastScene = sceneNow;
      autoRes.reset();
      applyRatio();
    }
    // While the room is still being fetched one stays under the sky (or in the dark, if that is what it was).
    const sky = !inRoom || holo ? prefs.skybox : before === 'off' ? 'off' : 'panorama';
    before = sky;
    panorama.mesh.visible = !see && !lake && sky === 'panorama';
    // The mine is a whole world of its own: no floating scenery or floor grid in it.
    ambient.enabled = !see && !dozer && !inRoom && !lake && prefs.ambient;
    grid.enabled = !see && !dozer && !inRoom && !lake && prefs.grid;
    if (dozer) ensureMine();
    if (inRoom) ensureRoom();
  }
  /** Is the mine drawn behind the workspace this frame? */
  const mineShown = () => !!mine && prefs.skybox === 'dozer' && !(prefs.seeThrough && seeState === 'on');
  /** Is the Holo Room the view this frame? */
  const roomShown = () => !!holo && prefs.skybox === 'room' && !(prefs.seeThrough && seeState === 'on');
  function ensureRoom() {
    if (holo) return ensureMine();
    if (holoLoading) return;
    holoLoading = true;
    overlay.toast('Holo Room: opening…');
    let told = 0;
    // The mine for its table is made meanwhile, a little a frame.
    ensureMine();
    import('./scene/room/RoomMode')
      .then(({ RoomMode }) =>
        RoomMode.load(renderer, {
          toast: (m) => overlay.toast(m),
          content: (c) => stageModels(c === 'models'),
          models: gallery,
          screens,
          changed: () => pushControlState(),
          progress: (k) => {
            const tenth = Math.floor(k * 10);
            if (tenth > told && prefs.skybox === 'room') overlay.toast(`Holo Room: opening… ${(told = tenth) * 10} %`);
          },
          // The cab's own shaders last, and slowly: nobody waits for them in the room.
          ready: () => compileCab(new Slices(4, 80)),
          openRun: () => vow.openRun(),
          console: () => {
            vow.openInstructor();
            overlay.toast("Instructor's console opened on the laptop: runs, notes and scenarios, shown on the table here");
          },
        }),
      )
      .then((r) => {
        holo = r;
        r.pass.timer = timer;
        r.pass.brightness = dim;
        applyBackground();
      })
      .catch((err) => {
        console.error(err);
        overlay.toast(`Holo Room failed to open: ${err}`);
        prefs.skybox = deskSky;
        applyBackground();
        savePrefs();
        pushControlState();
      })
      .finally(() => (holoLoading = false));
  }
  /** The 3D models out on the room's stage, drawn with the room; or back where they were (put away, if it was the room that fetched them). */
  let staged = false;
  let fetched = false;
  function stageModels(on: boolean) {
    if (on === staged) return;
    staged = on;
    gallery.setStage(on ? holo!.stage : null);
    if (on) {
      fetched = !gallery.shown;
      if (fetched) void gallery.setShown(true);
    } else if (fetched && gallery.shown) void gallery.setShown(false);
  }
  let cabCompiled = false;
  /** The mine's shaders as the cab shows it, once. */
  function compileCab(slices: Slices) {
    if (!mine || cabCompiled) return;
    cabCompiled = true;
    void mine.precompile(slices).catch(() => {});
  }
  function ensureMine() {
    // (Made for the Holo Room, and that left before it was ready.)
    if (mine && prefs.skybox === 'dozer') compileCab(new Slices(12));
    if (mine || mineLoading) return;
    mineLoading = true;
    const forCab = prefs.skybox === 'dozer';
    if (forCab) overlay.toast('Dozer Cab: building the mine…');
    import('./scene/mine/MineScene')
      // Made in pieces: larger ones while there is nothing else to look at.
      .then(({ MineScene }) => MineScene.build(renderer, new Slices(forCab ? 40 : 7)))
      .then((made) => {
        mine = made;
        mine.setBrightness(dim);
        mine.onToast = (msg) => overlay.toast(msg);
        wireMine(mine);
        // Its shaders compiled now, in the background, not on first sight of each machine or drill.
        // (In the Holo Room the table's come first: `ready` above.)
        if (prefs.skybox !== 'room') compileCab(new Slices(12));
        if (prefs.skybox === 'dozer') overlay.toast('Dozer Cab: look around · Enter (or a gamepad stick) to drive · T: training menu · M: the truck · ⇧1 (or B): back to the desktop');
      })
      .catch((err) => {
        console.error(err);
        overlay.toast(`The mine failed to build: ${err}`);
        prefs.skybox = deskSky;
        applyBackground();
        savePrefs();
        pushControlState();
      })
      .finally(() => (mineLoading = false));
  }

  /** The Dozer Cab's runs, the instructor's console and site surveys: through the app's IPC. */
  function wireMine(m: MineScene) {
    m.onRecord = (r, csv) =>
      void vow
        .saveRun(r, csv)
        .then((where) => where && overlay.toast(`Run saved: ${where}`))
        .catch((err) => overlay.toast(`Run not saved: ${err}`));
    m.onInstructor = () => {
      vow.openInstructor();
      overlay.toast("Instructor's console opened on the laptop: it watches the run and can send in people, faults and weather");
    };
    m.onSiteRequest = () =>
      void vow
        .openSite()
        .then((f) => f && m.loadSite(f.name, f.data))
        .catch((err) => overlay.toast(`Site not imported: ${err}`));
    m.onConsole = (msg) => vow.sendInstructorState(msg);
    vow.onInstructorCommand((cmd) => {
      if (!cmd || typeof cmd !== 'object' || typeof (cmd as { type?: unknown }).type !== 'string') return;
      const c = cmd as InstructorCommand;
      if (c.type === 'site') void m.loadSite(c.name, c.data).catch((err) => overlay.toast(`Site not imported: ${err}`));
      else m.command(c);
    });
  }

  const screens = new ScreenManager();
  await screens.init();
  scene.add(screens.workspace);
  prefs.spatial = { ...DEFAULT_SPATIAL, ...prefs.spatial };
  if (prefs.skybox === 'dozer' || prefs.skybox === 'room') prefs.spatial.on = false; // one world at a time
  spatial = new SpatialScene(scene, renderer, screens, prefs.spatial, {
    toast: (m) => overlay.toast(m),
    save: savePrefs,
    changed: () => {
      applyBackground();
      pushControlState();
    },
    setVirtualMode: (m) => vow.setVirtualMode(m),
  });
  const toggleSpatial = () => {
    if (!spatial) return;
    if (!spatial.on) {
      if (prefs.skybox === 'dozer' || prefs.skybox === 'room') {
        // Out of the cab or the hall first, now rather than next frame: the curve takes a screen from where it
        // is round the viewer, not from the hall's places or put away.
        prefs.skybox = deskSky;
        applyBackground();
        mine?.setShown(false);
        holo?.setShown(false, null);
        screens.setPlace(null);
        screens.setSuspended(false);
      }
      if (cinema) {
        cinema.screen.layout = cinema.saved;
        cinema = tween = null;
      }
    }
    spatial.toggle(screens.selected);
  };
  // Dozer Cab key guide, left of the windscreen (H folds it).
  const keyGuide = new KeyGuide(screens.workspace);
  // ... the training menu (T) and the guided tour's card, straight ahead.
  const trainingPanel = new TrainingPanel(screens.workspace);
  const replayPanel = new ReplayPanel(screens.workspace);
  // ... and the 360° view right of it (made with the mine: it shares the dash display's shader; ⇧H folds it).
  let surroundPanel: SurroundPanel | null = null;

  const controlCenter = new ControlCenter();
  scene.add(controlCenter.mesh);
  const cursor = new Cursor3D();
  scene.add(cursor.sprite);
  const hud = new Hud(camera);

  const tracker = new HeadTracker();
  tracker.smoothing = prefs.smoothing;
  const overlay = new Overlay(tracker, screens, camera, hud);
  overlay.more = () => [`resolution     ${Math.round(autoRes.scale * 100)} %${holo && roomShown() ? ` · detail step ${holo.detail}` : ''}`, ...timer.lines()];

  // ---- head pose: glasses, or mouse-look while the glasses aren't tracking ----
  let status: HelperStatus = await vow.getStatus();
  let dof = config.dof;
  const mock = new MockHead((pose) => tracker.push(pose));
  mock.enabled = config.mock;
  mock.start();
  if (!config.mock) vow.onPose((pose) => tracker.push(pose));

  // ---- stereo: on the glasses when they're in 3D mode, else an optional preview ----
  let stereo = false;
  const stereoOnGlasses = () => status.display?.is3d === true;
  const updateStereo = () => {
    const next = stereoOnGlasses() || prefs.stereoPreview;
    if (next !== stereo) {
      stereo = next;
      overlay.setStereo(stereo);
      resize();
    }
    pushControlState();
  };
  const toggleStereo = () => {
    if (status.state === 'tracking') {
      const on = !stereoOnGlasses();
      vow.setGlasses3d(on);
      prefs.stereoPreview = false;
      overlay.toast(on ? 'Switching glasses to 3D — virtual displays pause meanwhile…' : 'Switching glasses to 2D — virtual displays coming back…');
    } else {
      prefs.stereoPreview = !prefs.stereoPreview;
      overlay.toast(prefs.stereoPreview ? '3D preview (side-by-side) on' : '3D preview off');
    }
    savePrefs();
    updateStereo();
  };

  const onStatus = (s: HelperStatus) => {
    status = s;
    overlay.setStatus(s);
    mock.enabled = config.mock || s.state !== 'tracking';
    if (s.display?.error) overlay.toast(`Glasses display mode: ${s.display.error}`);
    updateStereo();
  };
  vow.onStatus(onStatus);

  // ---- mirrored displays ----
  const onDisplays = (st: DisplaysState) => {
    screens.sync(st);
    overlay.setDisplays(st);
    const aniso = renderer.capabilities.getMaxAnisotropy();
    for (const s of screens.screens) setAnisotropy(s.source.texture, aniso);
  };
  vow.onDisplays(onDisplays);
  onDisplays(await vow.getDisplays());
  vow.onCursorDisplay((id) => {
    screens.setCursorDisplay(id);
    if (id !== null) cursor.hide(); // the real cursor is on that display now
  });

  // ---- control center ----
  function pushControlState() {
    controlCenter.setState({
      anchor: prefs.anchor,
      stereo,
      stereoOnGlasses: stereoOnGlasses(),
      dof,
      ambient: prefs.ambient,
      debug: overlay.debugVisible,
      autoRes: autoRes.enabled,
      resScale: autoRes.scale,
      detailLine: detailLine(),
      hands: prefs.hands,
      handsLine: !prefs.hands ? 'Off' : handState === 'tracking' ? (handCamera === 'glasses' ? 'Glasses cam' : 'Mac cam') : HANDS_LINE[handState],
      handsCamera: prefs.handsCamera,
      handAim: prefs.handAim ?? 'finger',
      skybox: prefs.skybox,
      grid: prefs.grid,
      cinema: !!cinema,
      mode: modeNow(),
      deskSky,
      spatial: !!prefs.spatial?.on,
      spatialLine: prefs.spatial?.on ? MODE_NAMES[prefs.spatial.mode] : 'Off',
      roomScreens: !!holo?.hung.up,
      seeThrough: prefs.seeThrough,
      model: prefs.model,
      modelLine: gallery.line,
      explode: gallery.exploded,
      seeThroughLine: !prefs.seeThrough ? 'Off' : seeState === 'on' ? `${prefs.seeThroughStyle === 'outline' ? 'Outline' : 'Camera'}${passthrough.camera === 'mac' ? ' (Mac)' : ''}` : 'Starting…',
      deviceLine: overlay.deviceLine(),
    });
  }
  const toggleControlCenter = () => {
    if (controlCenter.open) controlCenter.hide();
    else {
      pushControlState();
      controlCenter.show(camera);
    }
  };
  let followYaw = 0;
  let following = false;
  const setAnchor = (a: Prefs['anchor']) => {
    prefs.anchor = a;
    followYaw = cameraYaw();
    following = false;
    savePrefs();
    overlay.toast(
      { spatial: 'Spatial Anchor: screens stay in place', smooth: 'Smooth Follow: screens catch up when you turn', head: 'Head-Locked: screens move with your head' }[a],
    );
  };
  const recenter = () => {
    tracker.recenterNow();
    followYaw = 0;
    overlay.toast('Recentered');
  };
  /**
   * Into a mode (modes.ts), out of the one before: the curved display gives its screen back, the cab and the hall
   * put their worlds away (the frame then hides and stops what each had running). The same from the control
   * center's top row, ⇧1–⇧4, the Mac's Mode menu, and the keys that have always toggled each (W, B, Y).
   */
  function setMode(m: AppMode) {
    const was = modeNow();
    if (m === was) {
      overlay.toast(`${modeInfo(m).name} already · ${MODE_KEYS}`);
      return;
    }
    if (was === 'curved') toggleSpatial(); // the screen back where it was, flat
    if (m === 'curved') toggleSpatial(); // (out of the cab or the hall first: toggleSpatial)
    else if (m === 'mine' || m === 'room') {
      leaveCinema();
      prefs.skybox = m === 'mine' ? 'dozer' : 'room';
    } else prefs.skybox = deskSky;
    applyBackground();
    savePrefs();
    // (The curved display, the hall and a mine still being built say their own.)
    if (m === 'desktop') overlay.toast(`Desktop: your screens · ${MODE_KEYS}`);
    else if (m === 'mine' && mine) overlay.toast('Dozer Cab · Tab: the control center · ⇧1 (or B): back to the desktop');
  }
  /** A mode's own key (W, B, Y): into it, or out of it to the desktop. */
  const toggleMode = (m: AppMode) => setMode(modeNow() === m ? 'desktop' : m);
  vow.onMode((n) => {
    const m = modeByNumber(n);
    if (m) {
      setMode(m);
      pushControlState();
    }
  });

  const controlAction = (a: ControlAction) => {
    switch (a.kind) {
      case 'mode':
        setMode(a.mode);
        break;
      case 'anchor':
        setAnchor(a.anchor);
        break;
      case 'recenter':
        recenter();
        break;
      case 'stereo':
        toggleStereo();
        break;
      case 'dof':
        if (config.mock) {
          overlay.toast('6DoF needs the glasses');
          break;
        }
        dof = dof === 6 ? 3 : 6;
        vow.setDof(dof);
        overlay.toast(dof === 6 ? 'Restarting tracking in 6DoF…' : 'Restarting tracking in 3DoF…');
        break;
      case 'ambient':
        prefs.ambient = !prefs.ambient;
        applyBackground();
        savePrefs();
        break;
      case 'debug':
        overlay.toggleDebug();
        break;
      case 'autoRes':
        prefs.autoRes = !autoRes.enabled;
        autoRes.enabled = prefs.autoRes;
        applyRatio();
        overlay.toast(prefs.autoRes ? 'Resolution: auto (lowered while the frame rate drops)' : 'Resolution: always full');
        savePrefs();
        break;
      case 'hands':
        setHands(!prefs.hands);
        break;
      case 'handAim': {
        prefs.handAim = (prefs.handAim ?? 'finger') === 'gaze' ? 'finger' : 'gaze';
        savePrefs();
        applyHandAim();
        overlay.toast(prefs.handAim === 'gaze' ? HANDS_GAZE_TOAST : HANDS_FINGER_TOAST);
        pushControlState();
        break;
      }
      case 'handsCamera':
        prefs.handsCamera = prefs.handsCamera === 'mac' ? 'glasses' : 'mac';
        savePrefs();
        if (prefs.hands) {
          hands.stop();
          startHands();
        }
        break;
      case 'spatial':
        toggleMode('curved');
        break;
      case 'skybox':
        // The desktop's sky: the panorama or the dark (from another mode: kept for when you are back).
        deskSky = deskSky === 'panorama' ? 'off' : 'panorama';
        if (modeNow() === 'desktop') {
          prefs.skybox = deskSky;
          applyBackground();
        } else overlay.toast(`The desktop's sky: ${deskSky === 'panorama' ? 'the panorama' : 'off (dark)'}, when you are back there · ⇧1`);
        savePrefs();
        break;
      case 'dozer':
        toggleMode('mine');
        break;
      case 'room':
        toggleMode('room');
        break;
      case 'grid':
        prefs.grid = !prefs.grid;
        applyBackground();
        savePrefs();
        break;
      case 'cinema':
        toggleCinema();
        break;
      case 'roomScreens':
        holo?.setScreens(!holo.hung.up);
        break;
      case 'seeThrough':
        cycleSeeThrough();
        break;
      case 'model':
        void gallery.setShown(!prefs.model);
        break;
      case 'explode':
        if (!prefs.model) void gallery.setShown(true).then(() => gallery.toggleExplodeAll());
        else gallery.toggleExplodeAll();
        break;
      case 'openModel':
        if (controlCenter.open) controlCenter.hide();
        void gallery.openFile();
        break;
      case 'close':
        controlCenter.hide();
        return;
    }
    pushControlState();
  };

  // ---- 3D models: the demo, files, and the library (app/assets/models/), side by side ----
  let studio: Texture | null = null;
  const gallery = new ModelGallery(screens.workspace, camera, prefs, {
    toast: (m) => overlay.toast(m),
    changed: () => pushControlState(),
    savePrefs,
    /** Image-based lighting for the models' PBR materials (screens and scenery are unlit, so unaffected). */
    ensureEnvironment: () => {
      if (studio) return;
      const pmrem = new PMREMGenerator(renderer);
      studio = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
    },
  });

  const interaction = new Interaction(canvas, camera, screens, mock, cursor, controlCenter, gallery, () => stereo, {
    recenter,
    toggleDebug: () => {
      overlay.toggleDebug();
      pushControlState();
    },
    toggleHelp: (shift) => (!mineShown() ? overlay.toggleHelp() : shift ? surroundPanel?.toggle() : keyGuide.toggle()),
    adjustSmoothing: (d: number) => {
      tracker.smoothing = MathUtils.clamp(Math.round((tracker.smoothing + d) * 100) / 100, 0, 0.95);
      prefs.smoothing = tracker.smoothing;
      savePrefs();
      overlay.toast(`Smoothing ${tracker.smoothing.toFixed(2)}`);
    },
    toggleFullscreen: () => vow.toggleFullscreen(),
    nextDisplay: () => vow.moveToNextDisplay(),
    toast: (m: string) => overlay.toast(m),
    enterDisplay: (id: number, u: number, v: number) => vow.enterDisplay(id, u, v),
    openScreenRecordingSettings: () => void setup.show(),
    toggleControlCenter,
    controlAction,
    toggleStereo,
    toggleCinema: () => toggleCinema(),
    setMode: (n) => {
      const m = modeByNumber(n);
      if (m) setMode(m);
      if (controlCenter.open) pushControlState();
    },
    toggleSpatial: () => toggleMode('curved'),
    cycleSpatial: () => (spatial?.on ? spatial.cycle() : setMode('curved')),
    toggleSpatialLight: () => spatial?.on && spatial.toggleLight(),
    pressSpatial: (part, uv) => spatial?.press(part, uv),
    closeSpatialMenu: () => spatial?.closeMenu() ?? false,
    turnCrown: (d) => {
      if (!spatial?.on) return false;
      spatial.turn(d);
      return true;
    },
    resetLayout: () => (spatial?.on ? spatial.reset() : screens.reset()),
    modelAction: (m, item) => gallery.action(m, item),
    openModel: (demo) => (demo ? gallery.addDemo() : void gallery.openFile()),
  });
  if (prefs.model) void gallery.setShown(true);

  // Drop model files (plus their textures / .mtl) onto the window to open them.
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    void gallery.dropFiles([...(e.dataTransfer?.files ?? [])]);
  });

  // ---- cinema: send a screen far away and make it huge (keeps the far-away feel) ----
  const animateTo = (screen: VirtualScreen, to: ScreenLayout) => {
    tween = { screen, from: { ...screen.layout }, to: { ...to }, t: 0 };
  };
  function toggleCinema() {
    if (cinema && screens.screens.includes(cinema.screen)) {
      animateTo(cinema.screen, cinema.saved);
      cinema = null;
      overlay.toast('Cinema off');
    } else {
      if (roomShown()) return overlay.toast(holo!.hung.up ? 'In the Holo Room a screen is made larger where it hangs: the wheel over it, or its corners' : 'The screens are drawn up in the Holo Room · ⇧Q: let them down · Y: back to the open workspace');
      if (screens.isSuspended) return overlay.toast('The screens are put away in the Dozer Cab · B: back to them');
      if (spatial?.on) return overlay.toast('The curved display has its own place · W: back to the screens');
      const s = screens.selected ?? interaction.pickCenter() ?? screens.screens[0];
      if (!s) return;
      cinema = { screen: s, saved: { ...s.layout } };
      // In front of where you look (workspace space), as big as fits the view, bottom just above the floor.
      const inv = screens.workspace.getWorldQuaternion(new Quaternion()).invert();
      const gaze = anglesFromDirection(camera.getWorldDirection(new Vector3()).applyQuaternion(inv));
      const ty = Math.tan(MathUtils.degToRad(camera.fov / 2));
      const halfW = Math.min(CINEMA_FILL_W * ty * camera.aspect, CINEMA_FILL_H * ty * s.aspect);
      const width = Math.min(LIMITS.maxSize, 2 * CINEMA_DISTANCE * halfW);
      const height = width / s.aspect;
      const centreY = FLOOR_Y + 0.3 + height / 2;
      const pitch = MathUtils.radToDeg(Math.asin(MathUtils.clamp(centreY / CINEMA_DISTANCE, -1, 1)));
      animateTo(s, { ...s.layout, yaw: gaze.yaw, pitch, distance: CINEMA_DISTANCE, width, height });
      screens.select(s);
      if (controlCenter.open) controlCenter.hide();
      overlay.toast(`Cinema: ${s.source.label} — T again to bring it back`);
    }
    pushControlState();
  }
  /** The screen in the cinema back in its place at once: the screens are going elsewhere. */
  function leaveCinema(): void {
    if (cinema) Object.assign(cinema.screen.layout, cinema.saved);
    else if (tween) Object.assign(tween.screen.layout, tween.to);
    else return;
    (cinema ?? tween)!.screen.apply();
    cinema = tween = null;
    pushControlState();
  }
  const updateCinema = (dt: number) => {
    if (cinema && !screens.screens.includes(cinema.screen)) cinema = null; // display went away
    const target = cinema ? CINEMA_DIM : 1;
    if (Math.abs(dim - target) > 0.001) {
      dim += (target - dim) * (1 - Math.exp(-dt * 2.5));
      panorama.mesh.material.color.setScalar(dim);
      passthrough.setBrightness(dim);
      mine?.setBrightness(dim);
      if (holo) holo.pass.brightness = dim;
    }
    if (!tween) return;
    tween.t = Math.min(1, tween.t + dt / CINEMA_TWEEN_S);
    const k = tween.t * tween.t * (3 - 2 * tween.t);
    const { from, to, screen } = tween;
    // Distance and size move geometrically, so the screen visibly recedes while it grows.
    const geo = (a: number, b: number) => a * Math.pow(b / a, k);
    const dYaw = ((((to.yaw - from.yaw + 180) % 360) + 360) % 360) - 180;
    Object.assign(screen.layout, {
      yaw: from.yaw + dYaw * k,
      pitch: from.pitch + (to.pitch - from.pitch) * k,
      distance: geo(from.distance, to.distance),
      width: geo(from.width, to.width),
      height: geo(from.height, to.height),
    });
    screen.apply();
    if (tween.t >= 1) {
      tween = null;
      screens.changed();
    }
  };

  // ---- hand pointer (camera): feeds the same press / move / release as the mouse ----
  const handOutline = new HandOutline(camera);
  camera.add(handOutline.mesh);
  const hands = new HandTracker({
    // With gaze aim and the Mac camera the outline would float away from the reticle: the reticle shows the hand instead.
    hand: (points, pressed, armed) => handOutline.update(aimGaze() && hands.camera === 'mac' ? null : points, pressed, armed),
    pointer: (ndc, pressed, reach, pinch) => interaction.handInput(ndc, pressed, reach, pinch),
    viewTan: () => {
      const ty = Math.tan(MathUtils.degToRad(camera.fov / 2));
      return { x: ty * camera.aspect, y: ty };
    },
    state: (st, detail) => {
      handState = st;
      handCamera = hands.camera;
      // Hand moves map to the pointer 1:1 with the glasses' camera; the Mac's magnifies the middle of its frame.
      interaction.gazeDragGain = hands.camera === 'glasses' ? 1 : 0.5;
      if (st === 'error') {
        overlay.toast(`Hands: ${detail ?? 'failed to start'}`);
        prefs.hands = false;
        savePrefs();
      }
      pushControlState();
    },
  });
  function setHands(on: boolean) {
    prefs.hands = on;
    savePrefs();
    if (on) {
      overlay.toast(aimGaze() ? HANDS_GAZE_TOAST : HANDS_FINGER_TOAST);
      startHands();
    } else {
      hands.stop();
      interaction.handsOff();
    }
    pushControlState();
  }
  function startHands() {
    void hands.start(prefs.handsCamera).then(() => {
      if (prefs.handsCamera === 'glasses' && hands.running && hands.camera === 'mac') overlay.toast('Hands: glasses camera not found — using the Mac camera');
    });
  }
  const aimGaze = () => (prefs.handAim ?? 'finger') === 'gaze';
  function applyHandAim() {
    interaction.setHandAim(aimGaze() ? 'gaze' : 'finger');
  }
  applyHandAim();
  if (prefs.hands) startHands();

  // ---- see-through: the glasses' camera as the background ----
  function setSeeThrough(on: boolean) {
    prefs.seeThrough = on;
    savePrefs();
    if (on) {
      overlay.toast('See-through on — set the lenses to their darkest tint for a clean view (V again: outlines only)');
      void passthrough.start();
    } else passthrough.stop();
    pushControlState();
  }
  /** Off → camera → outline → off. */
  function cycleSeeThrough() {
    if (!prefs.seeThrough) {
      prefs.seeThroughStyle = 'camera';
      passthrough.setStyle('camera');
      setSeeThrough(true);
    } else if (prefs.seeThroughStyle === 'camera') {
      prefs.seeThroughStyle = 'outline';
      passthrough.setStyle('outline');
      savePrefs();
      overlay.toast('See-through: outlines only (V again to turn off)');
    } else setSeeThrough(false);
  }
  if (prefs.seeThrough) void passthrough.start();

  // ---- panorama ----
  panorama
    .load(await vow.getPanorama())
    .catch((err) => overlay.toast(`Panorama failed to load: ${err}`))
    .finally(() => (overlay.panoramaName = panorama.name));
  overlay.panoramaName = panorama.name;

  // ---- sizing / FOV ----
  const size = new Vector2();
  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    applyRatio(); // the window may be on a display of another pixel ratio now
    renderer.setSize(w, h, false);
    camera.aspect = (stereo ? w / 2 : w) / h;
    camera.updateProjectionMatrix();
    hud.fit();
  }
  vow.onWindowOnGlasses((onGlasses) => {
    camera.fov = onGlasses ? config.fovGlasses : config.fovDesktop;
    resize();
  });
  window.addEventListener('resize', resize);
  resize();
  onStatus(status);

  // Permissions / onboarding before anything goes fullscreen on the glasses.
  const setup = new Setup({
    autoEnter: () => prefs.autoEnter,
    setAutoEnter: (on) => {
      prefs.autoEnter = on;
      savePrefs();
    },
    seenVersion: () => prefs.seenVersion,
    setSeenVersion: (v) => {
      prefs.seenVersion = v;
      savePrefs();
    },
    firstRun: storedPrefs === null,
  });
  void setup.showIfNeeded();

  // Debug overlay on by default during development.
  if (import.meta.env.DEV) overlay.toggleDebug();

  // ---- anchor modes: move the whole workspace relative to the head ----
  const euler = new Euler(0, 0, 0, 'YXZ');
  function cameraYaw(): number {
    return euler.setFromQuaternion(camera.quaternion, 'YXZ').y;
  }
  const updateWorkspace = (dt: number) => {
    const ws = screens.workspace;
    // In the Holo Room the workspace keeps its place in the hall as one walks and turns: the models stay over the table, the screens where they hang.
    if (roomShown()) {
      ws.quaternion.identity();
      ws.position.set(-holo!.stand.x, 0, -holo!.stand.z);
      return;
    }
    switch (prefs.anchor) {
      case 'spatial':
        ws.quaternion.identity();
        ws.position.set(0, 0, 0);
        break;
      case 'head':
        ws.quaternion.copy(camera.quaternion);
        ws.position.copy(camera.position);
        break;
      case 'smooth': {
        const yaw = cameraYaw();
        const diff = Math.atan2(Math.sin(yaw - followYaw), Math.cos(yaw - followYaw));
        if (Math.abs(diff) > MathUtils.degToRad(FOLLOW_START)) following = true;
        if (following) {
          followYaw += diff * (1 - Math.exp(-dt * 3));
          if (Math.abs(diff) < MathUtils.degToRad(FOLLOW_STOP)) following = false;
        }
        ws.quaternion.setFromAxisAngle(UP, followYaw);
        ws.position.lerp(camera.position, 1 - Math.exp(-dt * 3));
        break;
      }
    }
  };

  applyBackground(); // also starts building the mine if Dozer Cab was on last time

  let last = performance.now();
  renderer.setAnimationLoop((now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    const res = autoRes.frame(now - last);
    last = now;
    applyRatio(); // a no-op unless the share or the display changed
    if (res !== null) {
      if (res < 1 && !autoResToasted) {
        autoResToasted = true;
        overlay.toast(`Resolution lowered to ${Math.round(res * 100)} % to keep the frame rate up · control center: Resolution`);
      }
      if (controlCenter.open) pushControlState();
    }
    tracker.update(camera, dt);
    updateWorkspace(dt);
    panorama.mesh.position.copy(camera.position); // background stays at infinity in 6DoF
    passthrough.update(camera, now);
    ambient.update(now / 1000, dt);
    grid.update(now / 1000, screens.screens);
    updateCinema(dt);
    screens.update(Date.now());
    spatial?.update(now / 1000, dt);
    gallery.update(dt);
    controlCenter.update();
    if (prefs.hands) {
      camera.updateMatrixWorld(); // the reticle rides with this frame's head pose
      interaction.gazeFrame();
    }
    const withMine = mineShown();
    const withRoom = roomShown();
    // The hall gives up detail before pixels.
    autoRes.details = withRoom ? holo!.details : 0;
    holo?.setDetail(autoRes.detail);
    holo?.setShown(withRoom, withRoom ? mine : null);
    stageModels(withRoom && holo!.content === 'models');
    interaction.stage = withRoom ? holo : null;
    hud.setDistance(withRoom ? 2.6 : null);
    // (On the room's table the mine runs by itself: its keys and pedals are the cab's.)
    const mineOnTable = withRoom && !!mine && holo!.wantsMine;
    mine?.setShown(withMine || mineOnTable, withMine);
    // In the Dozer Cab the desktop screens are put away (captures stopped): the mine is the whole view. In the Holo Room
    // too, unless they are let down there: then they hang in the hall, in places of their own.
    const away = withMine || (withRoom && !holo!.hung.up);
    if (withRoom || away) leaveCinema();
    if (away) screens.setSuspended(true);
    screens.setPlace(withRoom ? holo!.hung : null);
    if (!away) screens.setSuspended(false);
    if (withRoom) {
      camera.updateMatrixWorld();
      holo!.update(dt, camera);
    }
    if (studio) {
      // In the Holo Room the models are lit by the hall they stand in.
      const hall = withRoom ? holo!.room.environment : null;
      scene.environment = hall ?? studio;
      scene.environmentIntensity = hall ? 1.9 : 0.8;
    }
    if (withMine || mineOnTable) mine!.update(camera, dt);
    keyGuide.update(withMine ? mine!.guideState() : null);
    trainingPanel.update(withMine ? mine!.trainingView() : null);
    replayPanel.update(withMine ? mine!.replayView() : null);
    if (withMine && !surroundPanel) surroundPanel = new SurroundPanel(screens.workspace, mine!.surround.display);
    // The floating 360° panel is the dozer's cameras: put away while in the truck.
    surroundPanel?.update(withMine && mine!.machine === 'dozer');
    if (withMine) {
      mine!.surroundWatched = surroundPanel!.watched(camera);
      // Looked at squarely (the assessment's check behind), not just somewhere in sight.
      mine!.surroundLooked = surroundPanel!.watched(camera, 20);
    }

    /** The mine (own clip planes, tone mapping, shadows) first, then the workspace over it. */
    const draw = (eye: PerspectiveCamera) => {
      if (!withMine && !withRoom) {
        timer.mark('workspace');
        return renderer.render(scene, eye);
      }
      if (withRoom) holo!.render(eye);
      else {
        timer.mark('mine');
        mine!.render(renderer, eye);
      }
      timer.mark('workspace');
      renderer.clearDepth(); // screens never hide behind the cab's pillars
      renderer.autoClear = false;
      renderer.render(scene, eye);
      renderer.autoClear = true;
    };
    renderer.getSize(size);
    timer.enabled = overlay.debugVisible;
    if (stereo) {
      camera.updateMatrixWorld();
      stereoCam.eyeSep = prefs.ipd;
      stereoCam.update(camera);
      const half = size.x / 2;
      renderer.setScissorTest(true);
      renderer.setScissor(0, 0, half, size.y);
      renderer.setViewport(0, 0, half, size.y);
      draw(stereoCam.cameraL);
      renderer.setScissor(half, 0, half, size.y);
      renderer.setViewport(half, 0, half, size.y);
      draw(stereoCam.cameraR);
      renderer.setScissorTest(false);
    } else {
      renderer.setViewport(0, 0, size.x, size.y);
      draw(camera);
    }
    // What the operator sees, for the instructor's console (only while it asks): taken while the frame is still there.
    if (withMine) mine!.captureLive(renderer.domElement, stereo);
    timer.frame();
    overlay.frame();
  });

  (window as unknown as { __vowReady?: boolean }).__vowReady = true;
  // Dev-only handle for scripted UI tests (project screens to pixels, etc.).
  if (import.meta.env.DEV) Object.assign(window, { __vow: { autoRes, timer, renderer, screens, camera, controlCenter, spatial, interaction, hands, passthrough, gallery, mock, replayPanel, trainingPanel, get mine() { return mine; }, get holo() { return holo; }, get mode() { return modeNow(); }, setMode, prefs } });
}

function setAnisotropy(tex: Texture, n: number) {
  if (tex.anisotropy === n) return;
  tex.anisotropy = n;
  tex.needsUpdate = true;
}

boot().catch((err) => {
  console.error(err);
  // In the crash log too: the window shows nothing else when the start fails (most often: no WebGL 2).
  vow.logError(`renderer: the app could not start: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
  const gl = /WebGL/i.test(String(err));
  const why = gl ? 'The 3D view could not start on this graphics card: update its driver, or start the app on the other card. ' : '';
  document.body.insertAdjacentHTML('beforeend', `<pre class="panel" style="top:40%;left:20%;white-space:pre-wrap;max-width:60%">${why}${String(err).replace(/</g, '&lt;')}\n\nThe crash log (errors.log, in the app's log folder) has the details.</pre>`);
});
