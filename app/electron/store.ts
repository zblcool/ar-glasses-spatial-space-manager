/**
 * The renderers' small stores (the trainees' book, the instructor's scenario library, the mine's
 * view and switches) kept as files in the app's data folder instead of the page's local storage,
 * so they survive a cleared browser cache and can be copied, backed up and moved to another
 * computer like any other file:
 *
 *   <userData>/trainees.json                 the trainees' book (key vow.mine.trainees)
 *   <userData>/store/<key>.json              every other key
 *   <userData>/backups/trainees-<day>.json   the book as it was when the day's first change came
 *                                            (the newest BACKUPS_KEPT days are kept), and the
 *                                            instructor's own backups (backup:save)
 *
 * Plain node:fs, no Electron, so the e2e tests import it directly. The renderer reads a key
 * synchronously (the mine reads its stores while it is built); writes are write-then-rename, so a
 * crash mid-write never leaves half a file.
 */
import { copyFileSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const TRAINEES_KEY = 'vow.mine.trainees';
/** Days of automatic book backups kept. */
export const BACKUPS_KEPT = 30;
/** The largest value stored (the book with many trainees is well under this). */
export const MAX_VALUE = 20 * 1024 * 1024;

const KEY_RE = /^vow\.[A-Za-z0-9._-]{1,80}$/;

export const validKey = (key: unknown): key is string => typeof key === 'string' && KEY_RE.test(key);

export function fileForKey(dir: string, key: string): string {
  return key === TRAINEES_KEY ? path.join(dir, 'trainees.json') : path.join(dir, 'store', `${key}.json`);
}

export function readKey(dir: string, key: string): string | null {
  if (!validKey(key)) return null;
  try {
    return readFileSync(fileForKey(dir, key), 'utf8');
  } catch {
    return null;
  }
}

/** Write then rename (atomic on the same disk), creating the folder. */
export function writeAtomic(file: string, data: string | Uint8Array): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, file);
}

/**
 * Stores a key. For the trainees' book, the file as it stood is first copied to the day's backup
 * (once a day), so a bad day (a wrong import, a slip) can be undone from yesterday's.
 * Returns false when the key or value is refused.
 */
export function writeKey(dir: string, key: string, value: string, now = new Date()): boolean {
  if (!validKey(key) || typeof value !== 'string' || value.length > MAX_VALUE) return false;
  const file = fileForKey(dir, key);
  if (key === TRAINEES_KEY) dailyBackup(dir, file, now);
  writeAtomic(file, value);
  return true;
}

export const backupsDir = (dir: string) => path.join(dir, 'backups');

function dailyBackup(dir: string, file: string, now: Date): void {
  const day = now.toISOString().slice(0, 10);
  const out = path.join(backupsDir(dir), `trainees-${day}.json`);
  try {
    statSync(out);
    return; // today's is made
  } catch {
    /* not yet */
  }
  try {
    statSync(file);
  } catch {
    return; // nothing to back up yet
  }
  try {
    mkdirSync(backupsDir(dir), { recursive: true });
    copyFileSync(file, out);
    pruneBackups(dir);
  } catch {
    /* a backup that fails must not stop the book being saved */
  }
}

/** Keeps the newest BACKUPS_KEPT automatic backups (the instructor's own are left alone). */
export function pruneBackups(dir: string, keep = BACKUPS_KEPT): string[] {
  let names: string[] = [];
  try {
    names = readdirSync(backupsDir(dir)).filter((n) => /^trainees-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort();
  } catch {
    return [];
  }
  const gone = names.slice(0, Math.max(0, names.length - keep));
  for (const n of gone) rmSync(path.join(backupsDir(dir), n), { force: true });
  return gone;
}

/** An instructor's backup (the console's Back up): a file name made safe, in backups/. */
export function saveBackup(dir: string, name: string, json: string): string | null {
  if (typeof name !== 'string' || typeof json !== 'string' || json.length > MAX_VALUE) return null;
  try {
    JSON.parse(json);
  } catch {
    return null;
  }
  const safe = name.replace(/\.json$/i, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^trainees-(?=\d{4}-\d{2}-\d{2}$)/, 'backup-trainees-').slice(0, 120) || 'backup';
  const out = path.join(backupsDir(dir), `${safe}.json`);
  writeAtomic(out, json);
  return out;
}
