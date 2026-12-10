import { BrowserWindow, dialog, ipcMain } from 'electron';
import type { Dirent } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { LibraryModel, ModelCredit, ModelFile, ModelPayload } from '../shared/types';

/** Model files the open dialog offers (same list as the renderer's loader). */
const MODEL_EXTENSIONS = ['glb', 'gltf', 'obj', 'usdz', 'usd', 'usda', 'usdc', 'stl', 'ply', 'fbx', '3mf', 'dae'];
/** Formats that refer to other files (textures, .mtl, .bin) next to them. */
const WITH_RESOURCES = new Set(['gltf', 'obj', 'fbx', 'dae']);
const RESOURCE_EXTENSIONS = new Set(['mtl', 'bin', 'png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'tga', 'tif', 'tiff', 'ktx2', 'dds']);
/** Look this many folders deep for resources (e.g. glTF's textures/ folder). */
const RESOURCE_DEPTH = 2;
/** Give up on resources past this total (the model itself is always sent). */
const RESOURCE_BUDGET = 768 * 1024 * 1024;
const MODEL_MAX = 1024 * 1024 * 1024;

const toArrayBuffer = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

/**
 * Attribution from the license.txt Sketchfab puts in every download
 * ("* title: …", "* author: Name (url)", "* license type: CC-BY-4.0 (url)"),
 * looked for next to the model and one folder up.
 */
async function readCredit(dir: string, stopAt?: string): Promise<ModelCredit | undefined> {
  for (let d = dir, i = 0; i < 2; i++, d = path.dirname(d)) {
    for (const name of ['license.txt', 'LICENSE.txt', 'License.txt']) {
      let text: string;
      try {
        text = await readFile(path.join(d, name), 'utf8');
      } catch {
        continue;
      }
      return parseCredit(text);
    }
    if (stopAt && path.resolve(d) === path.resolve(stopAt)) break;
  }
  return undefined;
}

export function parseCredit(text: string): ModelCredit {
  const field = (key: string) => new RegExp(`^[\\s*-]*${key}\\s*:\\s*(.+?)\\s*$`, 'mi').exec(text)?.[1];
  const noUrl = (v?: string) => v?.replace(/\s*\(https?:[^)]*\)\s*$/, '').trim() || undefined;
  return {
    title: noUrl(field('title')),
    author: noUrl(field('author')),
    license: noUrl(field('licen[cs]e(?:\\s+type)?')),
    source: field('source')?.trim(),
  };
}

/** Read a model file and, for formats that refer to other files, the textures / .mtl / .bin around it. */
async function readModel(file: string, stopAt?: string): Promise<ModelPayload> {
  const size = (await stat(file)).size;
  if (size > MODEL_MAX) throw new Error(`${path.basename(file)} is too big (${Math.round(size / 1e6)} MB)`);
  const files: ModelFile[] = [{ name: path.basename(file), data: toArrayBuffer(await readFile(file)) }];
  const credit = await readCredit(path.dirname(file), stopAt);
  const ext = path.extname(file).slice(1).toLowerCase();
  if (!WITH_RESOURCES.has(ext)) return { files, credit };

  const dir = path.dirname(file);
  let budget = RESOURCE_BUDGET;
  const walk = async (rel: string, depth: number): Promise<void> => {
    let entries: Dirent[];
    try {
      entries = await readdir(path.join(dir, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const relPath = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (depth < RESOURCE_DEPTH && e.name !== 'node_modules') await walk(relPath, depth + 1);
      } else if (e.isFile() && RESOURCE_EXTENSIONS.has(path.extname(e.name).slice(1).toLowerCase())) {
        const full = path.join(dir, relPath);
        const s = await stat(full);
        if (s.size > budget) continue;
        budget -= s.size;
        files.push({ name: relPath, data: toArrayBuffer(await readFile(full)) });
      }
    }
  };
  await walk('', 0);
  return { files, credit };
}

/** Which file in a folder is the model: a .glb, then scene.gltf (Sketchfab), then any supported file, up to two folders deep. */
async function findModelFile(dir: string, depth = 0): Promise<string | null> {
  let entries: Dirent[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  const files = entries.filter((e) => e.isFile() && !e.name.startsWith('.') && MODEL_EXTENSIONS.includes(path.extname(e.name).slice(1).toLowerCase())).map((e) => e.name);
  const rank = (n: string) => (n.toLowerCase().endsWith('.glb') ? 0 : n.toLowerCase() === 'scene.gltf' ? 1 : n.toLowerCase().endsWith('.gltf') ? 2 : 3);
  files.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  if (files[0]) return path.join(dir, files[0]);
  if (depth >= 1) return null;
  for (const e of entries) {
    if (e.isDirectory() && !e.name.startsWith('.')) {
      const f = await findModelFile(path.join(dir, e.name), depth + 1);
      if (f) return f;
    }
  }
  return null;
}

interface LibraryEntry extends LibraryModel {
  file: string;
  root: string;
}

/** Every model in the library folder: one per sub-folder (e.g. an unzipped Sketchfab download), or a loose model file. */
async function scanLibrary(dir: string): Promise<LibraryEntry[]> {
  let entries: Dirent[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: LibraryEntry[] = [];
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name);
    let file: string | null = null;
    if (e.isDirectory()) file = await findModelFile(full);
    else if (e.isFile() && MODEL_EXTENSIONS.includes(path.extname(e.name).slice(1).toLowerCase())) file = full;
    if (!file) continue;
    const root = e.isDirectory() ? full : dir;
    const credit = e.isDirectory() ? await readCredit(path.dirname(file), root) : undefined;
    const fallback = e.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
    out.push({ id: `lib:${e.name}`, label: credit?.title || fallback, credit, file, root });
  }
  return out;
}

/**
 * IPC for the 3D model viewer: `model:open` shows an open dialog and returns
 * the model (remembering its path), `model:last` reads the remembered one
 * again. The renderer can't name a path itself, so it can only read files the
 * user picked.
 */
export function registerModelIpc(
  getWindow: () => BrowserWindow | null,
  stateFile: string,
  libraryDir: string,
  readJson: <T>(f: string) => Promise<T | null>,
  writeJson: (f: string, v: unknown) => Promise<void>,
): void {
  ipcMain.handle('model:library', async (): Promise<LibraryModel[]> => (await scanLibrary(libraryDir)).map(({ id, label, credit }) => ({ id, label, credit })));
  ipcMain.handle('model:read-library', async (_e, id: string): Promise<ModelPayload | null> => {
    // Only ids the scan itself produced: the renderer can't name a path.
    const entry = (await scanLibrary(libraryDir)).find((x) => x.id === id);
    if (!entry) return null;
    const payload = await readModel(entry.file, entry.root);
    payload.credit ??= entry.credit;
    return payload;
  });
  ipcMain.handle('model:open', async (): Promise<ModelPayload | null> => {
    const win = getWindow();
    const opts: Electron.OpenDialogOptions = {
      title: 'Open a 3D model',
      properties: ['openFile'],
      filters: [{ name: '3D models', extensions: MODEL_EXTENSIONS }],
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    const file = res.filePaths[0];
    if (res.canceled || !file) return null;
    const payload = await readModel(file);
    await writeJson(stateFile, { path: file });
    return payload;
  });
  ipcMain.handle('model:last', async (): Promise<ModelPayload | null> => {
    const saved = await readJson<{ path?: string }>(stateFile);
    if (!saved?.path) return null;
    try {
      return await readModel(saved.path);
    } catch (err) {
      console.warn(`[main] last model unavailable: ${err}`);
      return null;
    }
  });
}
