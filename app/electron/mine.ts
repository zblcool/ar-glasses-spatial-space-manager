import { BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { SiteFile } from '../shared/types';

/** Survey files the site import reads (see renderer/src/scene/mine/site/). */
export const SITE_EXTENSIONS = ['tif', 'tiff', 'xyz', 'csv', 'txt', 'pts', 'ply', 'xml', 'landxml'];

/** A file name from an operator name and a time: letters, digits and dashes only. */
function runName(operator: string, started: string): string {
  const who = operator.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'operator';
  const when = started.replace(/[:.]/g, '-').replace(/[^0-9TZ-]/g, '');
  return `${when}-${who}`;
}

/**
 * IPC for the Dozer Cab:
 * - `run:save` writes an assessed run (JSON for replay, CSV for a spreadsheet) to <userData>/runs/;
 * - `run:open` reads one back (open dialog) for replay; `run:folder` shows the folder;
 * - `training:save` writes a trainee's training record (HTML to print and sign, CSV) to <userData>/training/;
 * - `scenario:save` writes a scenario from the console's editor (JSON) to <userData>/scenarios/;
 * - `clip:save` writes a clip of the operator's view the instructor recorded (WebM) to <userData>/clips/;
 * - `site:open` reads a survey file the user picks (the renderer can't name a path),
 *   `site:sample` one of the samples shipped with the app;
 * - `instructor:*` opens the instructor's console (a second window, for the laptop's
 *   screen) and relays the run's state to it and its commands back to the cab.
 */
export function registerMineIpc(opts: {
  getWindow: () => BrowserWindow | null;
  runsDir: string;
  preload: string;
  devUrl: string | undefined;
  distDir: string;
  /** The sample surveys (assets/public/sites/). */
  samplesDir: string;
}): void {
  const { getWindow, runsDir } = opts;
  let console_: BrowserWindow | null = null;

  ipcMain.handle('run:save', async (_e, record: { operator?: string; started?: string }, csv: string): Promise<string | null> => {
    if (!record || typeof record !== 'object' || typeof csv !== 'string') return null;
    await mkdir(runsDir, { recursive: true });
    const base = path.join(runsDir, runName(String(record.operator ?? ''), String(record.started ?? new Date().toISOString())));
    await writeFile(`${base}.json`, JSON.stringify(record));
    await writeFile(`${base}.csv`, csv);
    return `${base}.json`;
  });
  ipcMain.handle('run:open', async (): Promise<unknown | null> => {
    const win = getWindow();
    await mkdir(runsDir, { recursive: true });
    const o: Electron.OpenDialogOptions = { title: 'Open an assessed run', defaultPath: runsDir, properties: ['openFile'], filters: [{ name: 'Assessed runs', extensions: ['json'] }] };
    const res = win ? await dialog.showOpenDialog(win, o) : await dialog.showOpenDialog(o);
    const file = res.filePaths[0];
    if (res.canceled || !file) return null;
    try {
      return JSON.parse(await readFile(file, 'utf8'));
    } catch (err) {
      console.warn(`[main] run unreadable: ${err}`);
      return null;
    }
  });
  // A trainee's training record: the printable page and the CSV, next to the runs; the page opens to print.
  ipcMain.handle('training:save', async (_e, base: string, html: string, csv: string): Promise<string | null> => {
    if (typeof base !== 'string' || typeof html !== 'string' || typeof csv !== 'string') return null;
    const dir = path.join(path.dirname(runsDir), 'training');
    await mkdir(dir, { recursive: true });
    const file = path.join(dir, base.replace(/[^A-Za-z0-9-]+/g, '-').slice(0, 120) || 'training');
    await writeFile(`${file}.html`, html);
    await writeFile(`${file}.csv`, csv);
    void shell.openPath(`${file}.html`);
    return `${file}.html`;
  });
  ipcMain.handle('scenario:save', async (_e, file: string, json: string): Promise<string | null> => {
    if (typeof file !== 'string' || typeof json !== 'string' || json.length > 1_000_000) return null;
    try {
      JSON.parse(json);
    } catch {
      return null;
    }
    const dir = path.join(path.dirname(runsDir), 'scenarios');
    await mkdir(dir, { recursive: true });
    const name = file.replace(/\.json$/i, '').replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 120) || 'scenario';
    const out = path.join(dir, `${name}.json`);
    await writeFile(out, json);
    return out;
  });
  // A clip of the operator's view the instructor recorded (WebM, at most 200 MB), next to the runs; the folder shows it.
  ipcMain.handle('clip:save', async (_e, file: string, data: unknown): Promise<string | null> => {
    // (an ArrayBuffer, or a view of one, as the IPC hands it over)
    const buf = data instanceof ArrayBuffer ? Buffer.from(data) : ArrayBuffer.isView(data) ? Buffer.from(data.buffer, data.byteOffset, data.byteLength) : null;
    if (typeof file !== 'string' || !buf || buf.byteLength > 200 * 1024 * 1024) return null;
    const dir = path.join(path.dirname(runsDir), 'clips');
    await mkdir(dir, { recursive: true });
    const name = file.replace(/\.webm$/i, '').replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 120) || 'clip';
    const out = path.join(dir, `${name}.webm`);
    await writeFile(out, buf);
    shell.showItemInFolder(out);
    return out;
  });
  ipcMain.on('run:folder', () => {
    void mkdir(runsDir, { recursive: true }).then(() => shell.openPath(runsDir));
  });
  ipcMain.handle('site:open', async (): Promise<SiteFile | null> => {
    const win = BrowserWindow.getFocusedWindow() ?? getWindow();
    const o: Electron.OpenDialogOptions = {
      title: 'Import a site survey',
      properties: ['openFile'],
      filters: [
        { name: 'Site surveys (GeoTIFF DEM, point cloud, LandXML)', extensions: SITE_EXTENSIONS },
        { name: 'All files', extensions: ['*'] },
      ],
    };
    const res = win ? await dialog.showOpenDialog(win, o) : await dialog.showOpenDialog(o);
    const file = res.filePaths[0];
    if (res.canceled || !file) return null;
    const buf = await readFile(file);
    return { name: path.basename(file), data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer };
  });

  // A sample survey by its file name (no paths: only what is in the samples folder).
  ipcMain.handle('site:sample', async (_e, name: string): Promise<SiteFile | null> => {
    if (typeof name !== 'string' || !/^[\w.-]+$/.test(name) || name.startsWith('.')) return null;
    try {
      const buf = await readFile(path.join(opts.samplesDir, name));
      return { name, data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer };
    } catch {
      return null;
    }
  });

  // The instructor's console: a plain window on the laptop's screen.
  ipcMain.on('instructor:open', () => {
    if (console_ && !console_.isDestroyed()) {
      console_.show();
      console_.focus();
      return;
    }
    console_ = new BrowserWindow({
      width: 1280,
      height: 820,
      title: 'VOW · Instructor console',
      backgroundColor: '#0d1114',
      webPreferences: { preload: opts.preload, contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    console_.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    console_.webContents.on('will-navigate', (e) => e.preventDefault());
    console_.on('closed', () => (console_ = null));
    if (opts.devUrl) void console_.loadURL(new URL('instructor.html', opts.devUrl).href);
    else void console_.loadFile(path.join(opts.distDir, 'instructor.html'));
  });
  // The cab's state to the console, the console's commands to the cab. Only between our two windows.
  ipcMain.on('instructor:state', (e, state: unknown) => {
    if (e.sender !== getWindow()?.webContents) return;
    if (console_ && !console_.isDestroyed()) console_.webContents.send('instructor:state', state);
  });
  ipcMain.on('instructor:command', (e, cmd: unknown) => {
    if (!console_ || e.sender !== console_.webContents) return;
    getWindow()?.webContents.send('instructor:command', cmd);
  });
}
