import type { ModelPayload, VowApi } from '../../shared/types';

declare global {
  interface Window {
    vow?: VowApi;
  }
}

const LAYOUT_KEY = 'vow.layout';

/**
 * Fallback used when the renderer is opened in a plain browser (e.g. the Vite
 * URL), so the scene can still be developed without Electron. Always mock.
 */
const browserFallback: VowApi = {
  getConfig: async () => ({ mock: true, dof: 3, fovGlasses: 29, fovDesktop: 50 }),
  onWindowOnGlasses: () => () => {},
  getStatus: async () => ({ state: 'mock', mode: 'mock', detail: 'browser preview', restarts: 0 }),
  getPanorama: async () => null,
  loadLayout: async () => {
    try {
      const raw = localStorage.getItem(LAYOUT_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },
  saveLayout: async (layout) => {
    try {
      localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
    } catch {
      /* storage unavailable */
    }
  },
  onPose: () => () => {},
  onStatus: () => () => {},
  toggleFullscreen: () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen();
  },
  moveToNextDisplay: () => {},
  getDisplays: async () => ({ status: 'off', detail: 'browser preview', displays: [], permission: 'unknown', accessibility: null, immersive: false }),
  onDisplays: () => () => {},
  enterDisplay: () => {},
  onCursorDisplay: () => () => {},
  openScreenRecordingSettings: () => {},
  openAccessibilitySettings: () => {},
  setGlasses3d: () => {},
  setDof: () => {},
  getSetup: async () => ({ platform: 'browser', screen: 'unknown', accessibility: false, glassesConnected: false, immersive: false }),
  requestScreenRecording: () => {},
  requestAccessibility: () => {},
  relaunch: () => location.reload(),
  enterImmersive: () => {},
  onShowSetup: () => () => {},
  loadPrefs: async () => {
    try {
      return JSON.parse(localStorage.getItem('vow.prefs') ?? 'null');
    } catch {
      return null;
    }
  },
  savePrefs: async (prefs) => {
    try {
      localStorage.setItem('vow.prefs', JSON.stringify(prefs));
    } catch {
      /* storage unavailable */
    }
  },
  openModel: () => pickModelInBrowser(),
  lastModel: async () => null,
  modelLibrary: async () => [],
  readLibraryModel: async () => null,
  // Dozer Cab, in a plain browser: downloads, file inputs, and a BroadcastChannel to the console tab.
  saveRun: async (record, csv) => {
    const r = record as { operator?: string; started?: string };
    const base = `run-${String(r.started ?? Date.now()).replace(/[:.]/g, '-')}-${String(r.operator ?? 'operator').replace(/[^A-Za-z0-9]+/g, '-')}`;
    download(`${base}.json`, JSON.stringify(record), 'application/json');
    download(`${base}.csv`, csv, 'text/csv');
    return `${base}.json (downloaded)`;
  },
  openRun: async () => {
    const f = await pickFile('.json');
    if (!f) return null;
    try {
      return JSON.parse(await f.text());
    } catch {
      return null;
    }
  },
  showRuns: () => {},
  saveTraining: async (base, html, csv) => {
    download(`${base}.html`, html, 'text/html');
    download(`${base}.csv`, csv, 'text/csv');
    return `${base}.html (downloaded)`;
  },
  saveClip: async (file, data) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type: 'video/webm' }));
    a.download = file;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return `${file} (downloaded)`;
  },
  saveScenario: async (file, json) => {
    download(file, json, 'application/json');
    return `${file} (downloaded)`;
  },
  openSite: async () => {
    const f = await pickFile('.tif,.tiff,.xyz,.csv,.txt,.pts,.ply,.xml,.landxml');
    return f ? { name: f.name, data: await f.arrayBuffer() } : null;
  },
  readSiteSample: async (name) => {
    const r = await fetch(new URL(`sites/${encodeURIComponent(name)}`, document.baseURI));
    return r.ok ? { name, data: await r.arrayBuffer() } : null;
  },
  openInstructor: () => void window.open('instructor.html', 'vow-instructor', 'width=1280,height=820'),
  sendInstructorState: (state) => channel().postMessage({ kind: 'state', state }),
  onInstructorState: (cb) => listen('state', cb),
  sendInstructorCommand: (cmd) => channel().postMessage({ kind: 'command', cmd }),
  onInstructorCommand: (cb) => listen('command', cb),
};

let bc: BroadcastChannel | null = null;
const channel = () => (bc ??= new BroadcastChannel('vow-instructor'));
function listen(kind: 'state' | 'command', cb: (v: unknown) => void): () => void {
  const on = (e: MessageEvent<{ kind: string; state?: unknown; cmd?: unknown }>) => {
    if (e.data?.kind === kind) cb(kind === 'state' ? e.data.state : e.data.cmd);
  };
  // A channel of its own: a BroadcastChannel never hears its own messages.
  const c = new BroadcastChannel('vow-instructor');
  c.addEventListener('message', on);
  return () => c.close();
}

function download(name: string, text: string, type: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

/** Browser preview: a plain file input (pick the model plus its textures / .mtl together). */
function pickModelInBrowser(): Promise<ModelPayload | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.onchange = async () => {
      const files = [...(input.files ?? [])];
      resolve(files.length ? { files: await Promise.all(files.map(async (f) => ({ name: f.name, data: await f.arrayBuffer() }))) } : null);
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export const vow: VowApi = window.vow ?? browserFallback;
export const inElectron = !!window.vow;

/** Wall-clock milliseconds on the same timebase as the helper's `t` field. */
export const epochNow = (): number => performance.timeOrigin + performance.now();
