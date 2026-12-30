import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { DisplaysState, HelperStatus, PoseSample, VowApi } from '../shared/types';

function subscribe<T>(channel: string, cb: (value: T) => void): () => void {
  const listener = (_e: IpcRendererEvent, value: T) => cb(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api: VowApi = {
  getConfig: () => ipcRenderer.invoke('config:get'),
  getStatus: () => ipcRenderer.invoke('status:get'),
  onWindowOnGlasses: (cb) => subscribe<boolean>('window:on-glasses', cb),
  getPanorama: () => ipcRenderer.invoke('panorama:get'),
  loadLayout: () => ipcRenderer.invoke('layout:load'),
  saveLayout: (layout) => ipcRenderer.invoke('layout:save', layout),
  onPose: (cb) => subscribe<PoseSample>('pose', cb),
  onStatus: (cb) => subscribe<HelperStatus>('helper:status', cb),
  toggleFullscreen: () => ipcRenderer.send('window:toggle-fullscreen'),
  moveToNextDisplay: () => ipcRenderer.send('window:next-display'),
  getDisplays: () => ipcRenderer.invoke('displays:get'),
  onDisplays: (cb) => subscribe<DisplaysState>('displays:state', cb),
  enterDisplay: (displayId, u, v) => ipcRenderer.send('displays:enter', displayId, u, v),
  onCursorDisplay: (cb) => subscribe<number | null>('displays:cursor', cb),
  openScreenRecordingSettings: () => ipcRenderer.send('displays:open-settings'),
  openAccessibilitySettings: () => ipcRenderer.send('displays:open-accessibility'),
  setGlasses3d: (on) => ipcRenderer.send('glasses:3d', on),
  setVirtualMode: (mode) => ipcRenderer.send('displays:mode', mode),
  setDof: (dof) => ipcRenderer.send('glasses:dof', dof),
  getSetup: () => ipcRenderer.invoke('setup:get'),
  requestScreenRecording: () => ipcRenderer.send('setup:request-screen'),
  requestAccessibility: () => ipcRenderer.send('setup:request-ax'),
  relaunch: () => ipcRenderer.send('app:relaunch'),
  enterImmersive: () => ipcRenderer.send('window:enter-immersive'),
  onShowSetup: (cb) => subscribe<void>('setup:show', cb),
  onMode: (cb) => subscribe<number>('mode:set', cb),
  loadPrefs: () => ipcRenderer.invoke('prefs:load'),
  savePrefs: (prefs) => ipcRenderer.invoke('prefs:save', prefs),
  openModel: () => ipcRenderer.invoke('model:open'),
  lastModel: () => ipcRenderer.invoke('model:last'),
  modelLibrary: () => ipcRenderer.invoke('model:library'),
  readLibraryModel: (id) => ipcRenderer.invoke('model:read-library', id),
  saveRun: (record, csv) => ipcRenderer.invoke('run:save', record, csv),
  openRun: () => ipcRenderer.invoke('run:open'),
  showRuns: () => ipcRenderer.send('run:folder'),
  saveTraining: (base, html, csv) => ipcRenderer.invoke('training:save', base, html, csv),
  saveScenario: (file, json) => ipcRenderer.invoke('scenario:save', file, json),
  saveClip: (file, data) => ipcRenderer.invoke('clip:save', file, data),
  openSite: () => ipcRenderer.invoke('site:open'),
  readSiteSample: (name) => ipcRenderer.invoke('site:sample', name),
  openInstructor: () => ipcRenderer.send('instructor:open'),
  sendInstructorState: (state) => ipcRenderer.send('instructor:state', state),
  onInstructorState: (cb) => subscribe<unknown>('instructor:state', cb),
  sendInstructorCommand: (cmd) => ipcRenderer.send('instructor:command', cmd),
  onInstructorCommand: (cb) => subscribe<unknown>('instructor:command', cb),
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  showFolder: (which) => ipcRenderer.send('app:folder', which),
  storeGet: (key) => ipcRenderer.sendSync('store:get', key) as string | null,
  storeSet: (key, value) => ipcRenderer.send('store:set', key, value),
  saveBackup: (file, json) => ipcRenderer.invoke('backup:save', file, json),
  logError: (message) => ipcRenderer.send('log:error', String(message).slice(0, 8000)),
};

contextBridge.exposeInMainWorld('vow', api);
