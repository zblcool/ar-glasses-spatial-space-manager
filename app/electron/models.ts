import { BrowserWindow, dialog, ipcMain } from 'electron';
import type { Dirent } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { ModelFile, ModelPayload } from '../shared/types';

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

/** Read a model file and, for formats that refer to other files, the textures / .mtl / .bin around it. */
async function readModel(file: string): Promise<ModelPayload> {
  const size = (await stat(file)).size;
  if (size > MODEL_MAX) throw new Error(`${path.basename(file)} is too big (${Math.round(size / 1e6)} MB)`);
  const files: ModelFile[] = [{ name: path.basename(file), data: toArrayBuffer(await readFile(file)) }];
  const ext = path.extname(file).slice(1).toLowerCase();
  if (!WITH_RESOURCES.has(ext)) return { files };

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
  return { files };
}

/**
 * IPC for the 3D model viewer: `model:open` shows an open dialog and returns
 * the model (remembering its path), `model:last` reads the remembered one
 * again. The renderer can't name a path itself, so it can only read files the
 * user picked.
 */
export function registerModelIpc(getWindow: () => BrowserWindow | null, stateFile: string, readJson: <T>(f: string) => Promise<T | null>, writeJson: (f: string, v: unknown) => Promise<void>): void {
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
