/**
 * The local crash log: <logs>/errors.log, one entry per problem, kept on this computer only
 * (nothing is uploaded). What goes in:
 *   - the main process: uncaught exceptions and unhandled promise rejections;
 *   - a renderer (the app's window, the instructor's console) that crashed or was killed, and the
 *     errors its pages report (window error / unhandledrejection, via log:error);
 *   - a GPU or utility process that went away;
 *   - the glasses' helper giving up after its restarts.
 * Native crashes also leave a minidump in Electron's crashDumps folder (crashReporter, no upload).
 *
 * The file is rotated at MAX_BYTES (one older file, errors.1.log, kept). Plain node:fs, no
 * Electron, so the e2e tests import it directly.
 */
import { appendFileSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';

export const MAX_BYTES = 2_000_000;
/** Most entries a renderer may add a minute (a page throwing every frame must not fill the disk). */
export const PAGE_LIMIT = 30;

export interface CrashLog {
  readonly file: string;
  /** Adds an entry; `where` says which part (main, renderer, console, gpu, helper). */
  add(where: string, message: string): void;
  /** Adds a page's report, at most PAGE_LIMIT a minute for each page; false when dropped. */
  page(page: string, message: string, now?: number): boolean;
}

export function createCrashLog(dir: string, version: string): CrashLog {
  const file = path.join(dir, 'errors.log');
  const counts = new Map<string, { minute: number; n: number }>();
  const add = (where: string, message: string) => {
    try {
      mkdirSync(dir, { recursive: true });
      try {
        if (statSync(file).size > MAX_BYTES) {
          rmSync(path.join(dir, 'errors.1.log'), { force: true });
          renameSync(file, path.join(dir, 'errors.1.log'));
        }
      } catch {
        /* no log yet */
      }
      const text = String(message ?? '').slice(0, 8000).replace(/\r/g, '');
      appendFileSync(file, `${new Date().toISOString()} [${where}] v${version} ${process.platform}\n  ${text.replace(/\n/g, '\n  ')}\n`);
    } catch {
      /* a log that can't be written must never take the app down */
    }
  };
  return {
    file,
    add,
    page(page, message, now = Date.now()) {
      const minute = Math.floor(now / 60_000);
      const c = counts.get(page);
      if (!c || c.minute !== minute) counts.set(page, { minute, n: 1 });
      else if (++c.n > PAGE_LIMIT) {
        if (c.n === PAGE_LIMIT + 1) add(page, `(more errors this minute not logged)`);
        return false;
      }
      add(page, message);
      return true;
    },
  };
}
