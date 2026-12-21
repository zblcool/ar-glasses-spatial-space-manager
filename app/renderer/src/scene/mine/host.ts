/**
 * What the mine needs from the platform it runs on, and nothing else: a place to keep a few small
 * strings between sessions, and how much it may draw. Everything else the mine uses is plain web
 * (WebGL 2, Web Audio, the Gamepad API, keyboard events, canvas 2D), which an Android WebView has
 * as well as Electron and a desktop browser.
 *
 * The desktop app and the browser use the defaults (the page's local storage; the quality picked
 * from the user agent). A port (the neckband: Android, a WebView or a native shell) calls
 * setMineHost() before the mine is built, with its own store (say, files in the app's data folder)
 * and quality. The rest of the platform (head pose, the glasses' 3D mode, files, the instructor's
 * console) stays outside the mine, behind window.vow (shared/types.ts VowApi; renderer/src/vow.ts).
 */
export interface KeyStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

/**
 * How much the mine draws. `full`: a desktop GPU (an M-series Mac, a PC). `lite`: a phone-class
 * GPU (the neckband's): a smaller sun shadow map, the pixel ratio held to 1.5, the 360° cameras at
 * half the rate.
 */
export type MineQuality = 'full' | 'lite';

export interface QualitySettings {
  /** Sun shadow map, texels a side. */
  shadowMap: number;
  /** Most device pixels per CSS pixel drawn. */
  maxPixelRatio: number;
  /** The 360° cameras: one picture every n frames at least. */
  surroundEvery: number;
}

export const QUALITY: Record<MineQuality, QualitySettings> = {
  full: { shadowMap: 4096, maxPixelRatio: 3, surroundEvery: 1 },
  lite: { shadowMap: 2048, maxPixelRatio: 1.5, surroundEvery: 2 },
};

export interface MineHost {
  store: KeyStore;
  quality: MineQuality;
}

/** The page's local storage; nothing kept (and no error) where there is none. */
export const localStore: KeyStore = {
  get(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Not kept: fine.
    }
  },
};

/**
 * `lite` on Android and other mobile browsers, `full` elsewhere; `?quality=lite|full` in the page's
 * address, or the key vow.mine.quality, overrides it.
 */
export function pickQuality(ua = typeof navigator !== 'undefined' ? navigator.userAgent : '', search = typeof location !== 'undefined' ? location.search : '', stored: string | null = localStore.get('vow.mine.quality')): MineQuality {
  const asked = new URLSearchParams(search).get('quality') ?? stored;
  if (asked === 'lite' || asked === 'full') return asked;
  return /Android|Mobile|iPhone|iPad/.test(ua) ? 'lite' : 'full';
}

export const mineHost: MineHost = { store: localStore, quality: pickQuality() };

/** For a port: set before the mine is built. */
export function setMineHost(h: Partial<MineHost>): void {
  Object.assign(mineHost, h);
}

export const quality = (): QualitySettings => QUALITY[mineHost.quality];
