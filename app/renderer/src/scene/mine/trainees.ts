/**
 * Training management: the trainees, what each has done, and where each stands in a course.
 *
 * A course (one per machine) has three stages, each a gate for the next:
 * - theory: the course's quiz passed (quiz.ts), or signed off by the instructor;
 * - practice: every drill of the course done at its pass mark;
 * - assessment: an assessed run in that machine passed (the excavator's: its whole shift, shift.ts, block E13).
 * The instructor can release a stage (let the trainee past it unfinished); that is recorded.
 *
 * Every drill finished, every assessed run and the time in the simulator are logged per trainee.
 * The export lays a course out with the fields of a training record under MSHA 30 CFR 46.9(b)
 * (name, type of training, duration, dates, competent person, mine and location, the
 * false-certification statement, the responsible person's certification) plus the trainee's
 * acknowledgement, and the sessions behind it. It is a draft for the person named in the
 * training plan to check and sign: simulator time is one part of new-task training.
 *
 * Pure (no three.js): the cab keeps the book, the instructor's console shows and exports it.
 */

export type Course = 'dozer' | 'truck' | 'excavator';
export type Stage = 'theory' | 'practice' | 'assessment';
export const STAGES: Stage[] = ['theory', 'practice', 'assessment'];
export const COURSE_IDS: Course[] = ['dozer', 'truck', 'excavator'];

/** One thing a trainee did. */
export interface Session {
  /** When it ended (ISO). */
  at: string;
  course: Course;
  kind: 'drill' | 'assessment' | 'quiz' | 'seat';
  /** The drill's name, "Assessed run", "Theory quiz", or "Time in the simulator". */
  name: string;
  /** 0..100 (drills: on grade or the haul score; runs: the run's score; the quiz: the share right). */
  score?: number;
  passed?: boolean;
  /** How long it took (s). */
  secs: number;
  /** The competent person at the time (the console's instructor). */
  by?: string;
}

/** An instructor's sign-off of a stage (theory), or a release past one (practice, assessment). */
export interface SignOff {
  by: string;
  at: string;
  release: boolean;
}

export interface Trainee {
  id: string;
  name: string;
  /** Employee or contractor number (optional). */
  employee: string;
  created: string;
  sessions: Session[];
  /** `${course}:${stage}` → who signed it off or released it, and when. */
  signed: Record<string, SignOff>;
}

/** What the export needs to know about the training (set on the console). */
export interface Settings {
  /** The competent person running the sessions. */
  instructor: string;
  /** The person named in the training plan as responsible for health and safety training. */
  responsible: string;
  /** Mine or independent contractor. */
  mine: string;
  /** MSHA mine ID or independent contractor ID. */
  mineId: string;
  /** Where the training took place (an institution: its name and address). */
  location: string;
}

export interface BookData {
  version: 1;
  trainees: Trainee[];
  /** The trainee in the seat (null: free practice, nothing logged, no gates). */
  current: string | null;
  settings: Settings;
}

/** A course: its machine's task and drills, and the pass marks. */
export interface CourseDef {
  id: Course;
  title: string;
  /** The task, for the training record. */
  task: string;
  drills: string[];
  /** A drill counts at this score (0..100). */
  drillPass: number;
  /** What passes the assessment (the default: an assessed run's pass mark). */
  passText?: string;
  /** What the assessment is called ("Assessed run"). */
  assessment?: string;
}

/** The courses, given the dozer's drill names (training.ts) and the truck's haul drill. */
export function courses(dozerDrills: string[]): Record<Course, CourseDef> {
  return {
    dozer: { id: 'dozer', title: 'Dozer', task: 'Crawler dozer operation', drills: dozerDrills.slice(), drillPass: 90 },
    truck: { id: 'truck', title: 'Articulated truck', task: 'Articulated haul truck operation', drills: [HAUL_DRILL], drillPass: 70 },
    excavator: {
      id: 'excavator',
      title: 'Excavator',
      task: 'Hydraulic excavator operation',
      drills: EX_DRILLS.slice(),
      drillPass: 70,
      passText: 'every stage 70, nothing critical',
      assessment: EX_ASSESSMENT,
    },
  };
}
export const HAUL_DRILL = 'Haul drill';
/** The excavator's drills (the shift's stages on their own) and its assessment (the whole shift, block E13). */
export const EX_DRILLS = ['Load three trucks at the face', 'Trench to grade, then backfill', 'Trim a batter, then shut down'];
export const EX_ASSESSMENT = 'Excavator shift';
export const PASS_MARK = 75;
const MAX_SESSIONS = 600;

export interface StageState {
  stage: Stage;
  done: boolean;
  /** Let past by the instructor, unfinished. */
  released: boolean;
  /** Short: "signed off by …", "3 / 4 drills", "best 82". */
  detail: string;
}

export interface Progress {
  stages: StageState[];
  /** The first stage neither done nor released (null: the course is complete). */
  next: Stage | null;
  /** Drills of the course done at the pass mark. */
  drillsDone: string[];
}

export const STAGE_LABEL: Record<Stage, string> = { theory: 'Theory', practice: 'Practice', assessment: 'Assessment' };

/** Where a trainee stands in a course. */
export function progress(t: Trainee, c: CourseDef): Progress {
  const s = (st: Stage) => t.signed[`${c.id}:${st}`];
  const mine = t.sessions.filter((x) => x.course === c.id);
  const theory = s('theory');
  const quizzes = mine.filter((x) => x.kind === 'quiz');
  const quizPassed = quizzes.find((x) => x.passed);
  const quizBest = quizzes.reduce((m, x) => Math.max(m, x.score ?? 0), -1);
  const drillsDone = c.drills.filter((d) => mine.some((x) => x.kind === 'drill' && x.name === d && x.passed));
  const runs = mine.filter((x) => x.kind === 'assessment');
  const best = runs.reduce((m, x) => Math.max(m, x.score ?? 0), -1);
  const passedRun = runs.some((x) => x.passed);
  const stages: StageState[] = [
    {
      stage: 'theory',
      done: !!theory || !!quizPassed,
      released: false,
      detail: quizPassed
        ? `quiz passed (${quizPassed.score} %)`
        : theory
          ? `signed off by ${theory.by || 'the instructor'}`
          : quizzes.length
            ? `quiz best ${quizBest} % · pass 80 %`
            : 'the quiz to take (T)',
    },
    {
      stage: 'practice',
      done: drillsDone.length === c.drills.length,
      released: !!s('practice')?.release && drillsDone.length < c.drills.length,
      detail: `${drillsDone.length} / ${c.drills.length} drill${c.drills.length === 1 ? '' : 's'} at ${c.drillPass} %`,
    },
    {
      stage: 'assessment',
      done: passedRun,
      released: !!s('assessment')?.release && !passedRun,
      detail: runs.length ? `best ${best}${passedRun ? ' · passed' : ''} · ${runs.length} ${c.assessment ? (runs.length === 1 ? 'go' : 'goes') : runs.length === 1 ? 'run' : 'runs'}` : `not yet (pass ${c.passText ?? PASS_MARK})`,
    },
  ];
  const next = stages.find((x) => !x.done && !x.released)?.stage ?? null;
  return { stages, next, drillsDone };
}

/** Whether a trainee may start a drill or an assessed run in a course, and why not. */
export function gate(t: Trainee, c: CourseDef, what: 'drill' | 'assessment'): { ok: boolean; why: string } {
  const p = progress(t, c);
  const need: Stage[] = what === 'drill' ? ['theory'] : ['theory', 'practice'];
  for (const st of need) {
    const x = p.stages.find((y) => y.stage === st)!;
    if (!x.done && !x.released) {
      return {
        ok: false,
        why:
          st === 'theory'
            ? `${t.name}: theory first · T → Theory quiz (or the instructor signs it off)`
            : `${t.name}: practice first (${x.detail}) · or the instructor releases it on the console`,
      };
    }
  }
  return { ok: true, why: '' };
}

/** The trainees, kept as JSON (the cab stores it through the mine's host: a file in the app's data folder, a browser's local storage). */
export class TraineeBook {
  data: BookData;
  /** Bumped on every change: the console is sent the book again. */
  version = 0;

  constructor(json?: string | null) {
    this.data = parse(json);
  }

  get current(): Trainee | null {
    return this.data.trainees.find((t) => t.id === this.data.current) ?? null;
  }

  find(id: string): Trainee | null {
    return this.data.trainees.find((t) => t.id === id) ?? null;
  }

  add(name: string, employee = ''): Trainee | null {
    const n = clean(name, 60);
    if (!n) return null;
    const t: Trainee = { id: `t${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`, name: n, employee: clean(employee, 30), created: new Date().toISOString(), sessions: [], signed: {} };
    this.data.trainees.push(t);
    this.data.current = t.id;
    this.changed();
    return t;
  }

  select(id: string | null): Trainee | null {
    this.data.current = id && this.find(id) ? id : null;
    this.changed();
    return this.current;
  }

  remove(id: string): void {
    const i = this.data.trainees.findIndex((t) => t.id === id);
    if (i < 0) return;
    this.data.trainees.splice(i, 1);
    if (this.data.current === id) this.data.current = null;
    this.changed();
  }

  rename(id: string, name: string, employee?: string): void {
    const t = this.find(id);
    const n = clean(name, 60);
    if (!t || !n) return;
    t.name = n;
    if (employee !== undefined) t.employee = clean(employee, 30);
    this.changed();
  }

  setSettings(s: Partial<Settings>): void {
    const o = this.data.settings;
    for (const k of Object.keys(o) as Array<keyof Settings>) if (typeof s[k] === 'string') o[k] = clean(s[k]!, 120);
    this.changed();
  }

  /** The instructor signs a stage off (theory) or releases the trainee past it (practice, assessment); on false, takes it back. */
  signOff(id: string, course: Course, stage: Stage, on = true): void {
    const t = this.find(id);
    if (!t) return;
    const key = `${course}:${stage}`;
    if (on) t.signed[key] = { by: this.data.settings.instructor, at: new Date().toISOString(), release: stage !== 'theory' };
    else delete t.signed[key];
    this.changed();
  }

  /** Log a drill or an assessed run for the trainee in the seat (none: nothing). */
  log(s: Omit<Session, 'at' | 'by'> & { at?: string }): Session | null {
    const t = this.current;
    if (!t) return null;
    const x: Session = { ...s, at: s.at ?? new Date().toISOString(), by: this.data.settings.instructor || undefined, secs: Math.round(s.secs) };
    if (x.score !== undefined) x.score = Math.round(x.score);
    t.sessions.push(x);
    if (t.sessions.length > MAX_SESSIONS) t.sessions.splice(0, t.sessions.length - MAX_SESSIONS);
    this.changed();
    return x;
  }

  /**
   * Time in the simulator for the trainee in the seat, one entry a day per course. Returns
   * true when the stored book should be saved (each whole minute), so a frame's worth of
   * seconds doesn't write the storage every frame.
   */
  seat(course: Course, secs: number): boolean {
    const t = this.current;
    if (!t || !(secs > 0)) return false;
    const day = new Date().toISOString().slice(0, 10);
    let s = t.sessions.find((x) => x.kind === 'seat' && x.course === course && x.at.slice(0, 10) === day);
    if (!s) {
      s = { at: new Date().toISOString(), course, kind: 'seat', name: 'Time in the simulator', secs: 0, by: this.data.settings.instructor || undefined };
      t.sessions.push(s);
    }
    const before = Math.floor(s.secs / 60);
    this.seatFrac += secs;
    const whole = Math.floor(this.seatFrac);
    this.seatFrac -= whole;
    s.secs += whole;
    s.at = new Date().toISOString();
    if (this.data.settings.instructor) s.by = this.data.settings.instructor;
    if (Math.floor(s.secs / 60) !== before) {
      this.changed();
      return true;
    }
    return false;
  }
  private seatFrac = 0;

  toJSON(): string {
    return JSON.stringify(this.data);
  }

  /**
   * Brings a backup (or another computer's book) in, losing nothing on either side: a trainee
   * already here (the same id; else the same employee no.; else, with neither numbered, the same
   * name) gets the sessions and sign-offs they don't have, the rest are added. Record details
   * fill only the empty fields. The trainee in the seat stays. Null when the file isn't a book.
   */
  merge(text: string): MergeResult | null {
    const from = readBackup(text);
    if (!from) return null;
    const r = mergeInto(this.data, from);
    if (r.added || r.updated || r.settings) this.changed();
    return r;
  }

  private changed(): void {
    this.version++;
  }
}

export interface MergeResult {
  /** Trainees in the file. */
  total: number;
  added: number;
  /** Trainees already here who got something from the file. */
  updated: number;
  /** Sessions brought in (the added trainees' and the new ones of those here). */
  sessions: number;
  /** Record details filled in. */
  settings: number;
}

/** What the console's Back up writes: the book, with what wrote it and when. */
export interface BackupFile {
  kind: 'vow-trainees';
  app: string;
  exported: string;
  book: BookData;
}

export function backupFile(book: BookData, app: string, now = new Date()): { name: string; json: string } {
  const f: BackupFile = { kind: 'vow-trainees', app, exported: now.toISOString(), book };
  return { name: `trainees-backup-${now.toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`, json: JSON.stringify(f, null, 1) };
}

/** A backup file, or a book as stored (trainees.json, the daily backups); null if it is neither. */
export function readBackup(text: string): BookData | null {
  let d: unknown;
  try {
    d = JSON.parse(text);
  } catch {
    return null;
  }
  const o = d as Partial<BackupFile> & Partial<BookData>;
  const book = o && o.kind === 'vow-trainees' ? o.book : o;
  if (!book || typeof book !== 'object' || !Array.isArray((book as BookData).trainees)) return null;
  return parse(JSON.stringify(book));
}

const sessionKey = (x: Session) => (x.kind === 'seat' ? `seat|${x.course}|${x.at.slice(0, 10)}` : `${x.kind}|${x.course}|${x.name}|${x.at}`);

/** Merges `from` into `into` (see TraineeBook.merge). Pure apart from `into`. */
export function mergeInto(into: BookData, from: BookData): MergeResult {
  const r: MergeResult = { total: from.trainees.length, added: 0, updated: 0, sessions: 0, settings: 0 };
  const norm = (s: string) => s.trim().toLowerCase();
  for (const t of from.trainees) {
    const here =
      into.trainees.find((x) => x.id === t.id) ??
      (t.employee ? into.trainees.find((x) => x.employee && norm(x.employee) === norm(t.employee)) : !t.employee ? into.trainees.find((x) => !x.employee && norm(x.name) === norm(t.name)) : undefined);
    if (!here) {
      const copy: Trainee = JSON.parse(JSON.stringify(t));
      if (into.trainees.some((x) => x.id === copy.id)) copy.id = `${copy.id}-${Date.now().toString(36)}`;
      into.trainees.push(copy);
      r.added++;
      r.sessions += copy.sessions.length;
      continue;
    }
    let changed = false;
    const have = new Map(here.sessions.map((x) => [sessionKey(x), x]));
    for (const x of t.sessions) {
      const k = sessionKey(x);
      const mine = have.get(k);
      if (!mine) {
        const c = { ...x };
        here.sessions.push(c);
        have.set(k, c);
        r.sessions++;
        changed = true;
      } else if (x.kind === 'seat' && x.secs > mine.secs) {
        // The same day's time in the seat, on both: the longer one (it counted more of it).
        mine.secs = x.secs;
        mine.at = x.at > mine.at ? x.at : mine.at;
        changed = true;
      }
    }
    for (const [k, v] of Object.entries(t.signed ?? {})) {
      if (!here.signed[k]) {
        here.signed[k] = { ...v };
        changed = true;
      }
    }
    if (!here.employee && t.employee) {
      here.employee = t.employee;
      changed = true;
    }
    if (changed) {
      here.sessions.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
      if (here.sessions.length > MAX_SESSIONS) here.sessions.splice(0, here.sessions.length - MAX_SESSIONS);
      r.updated++;
    }
  }
  for (const k of Object.keys(into.settings) as Array<keyof Settings>) {
    if (!into.settings[k] && from.settings[k]) {
      into.settings[k] = from.settings[k];
      r.settings++;
    }
  }
  return r;
}

function parse(json?: string | null): BookData {
  const empty: BookData = { version: 1, trainees: [], current: null, settings: { instructor: '', responsible: '', mine: '', mineId: '', location: '' } };
  if (!json) return empty;
  try {
    const d = JSON.parse(json) as Partial<BookData>;
    if (!d || !Array.isArray(d.trainees)) return empty;
    return {
      version: 1,
      trainees: d.trainees.filter((t) => t && typeof t.id === 'string' && typeof t.name === 'string').map((t) => ({ ...t, employee: t.employee ?? '', sessions: Array.isArray(t.sessions) ? t.sessions : [], signed: t.signed ?? {} })),
      current: typeof d.current === 'string' ? d.current : null,
      settings: { ...empty.settings, ...(d.settings ?? {}) },
    };
  } catch {
    return empty;
  }
}

const clean = (s: string, n: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** h:mm (or m min). */
export function duration(secs: number): string {
  const m = Math.round(secs / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

/** A course's totals: time in the simulator, the days, the competent people. */
export function totals(t: Trainee, c: Course): { secs: number; days: string[]; by: string[] } {
  const mine = t.sessions.filter((x) => x.course === c);
  const seat = mine.filter((x) => x.kind === 'seat').reduce((a, x) => a + x.secs, 0);
  // Without seat time (an older book): the drills and runs themselves.
  const work = mine.filter((x) => x.kind !== 'seat').reduce((a, x) => a + x.secs, 0);
  const days = [...new Set(mine.map((x) => x.at.slice(0, 10)))].sort();
  const by = [...new Set([...mine.map((x) => x.by ?? ''), ...Object.entries(t.signed).filter(([k]) => k.startsWith(`${c}:`)).map(([, v]) => v.by)].filter(Boolean))];
  return { secs: Math.max(seat, work), days, by };
}

/** The scores over time (drills and assessed runs), oldest first: the console's trend chart. */
export function trend(t: Trainee): Array<{ at: string; course: Course; kind: 'drill' | 'assessment'; name: string; score: number; passed: boolean }> {
  return t.sessions
    .filter((x): x is Session & { kind: 'drill' | 'assessment' } => (x.kind === 'drill' || x.kind === 'assessment') && x.score !== undefined)
    .map((x) => ({ at: x.at, course: x.course, kind: x.kind, name: x.name, score: x.score!, passed: !!x.passed }))
    .sort((a, b) => a.at.localeCompare(b.at));
}

export const FALSE_CERTIFICATION = 'False certification is punishable under § 110(a) and (f) of the Federal Mine Safety and Health Act.';

const h = (s: string) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const q = (s: string) => `"${String(s).replace(/"/g, '""')}"`;

/** A course's training record (HTML to print and sign, CSV for a spreadsheet) and a file name for both. */
export function exportRecord(t: Trainee, c: CourseDef, s: Settings, now = new Date()): { base: string; html: string; csv: string } {
  const p = progress(t, c);
  const tot = totals(t, c.id);
  // (A day's time under a minute is left out of the list; it still counts in the total.)
  const sessions = t.sessions.filter((x) => x.course === c.id && (x.kind !== 'seat' || x.secs >= 60)).sort((a, b) => a.at.localeCompare(b.at));
  const dates = tot.days.length ? (tot.days.length === 1 ? tot.days[0] : `${tot.days[0]} – ${tot.days[tot.days.length - 1]} (${tot.days.length} days)`) : '—';
  const competent = tot.by.length ? tot.by.join(', ') : s.instructor || '';
  const type = `New task training (30 CFR 46.7): ${c.task}, simulator sessions`;
  const stageText = (x: StageState) => `${STAGE_LABEL[x.stage]}: ${x.done ? 'complete' : x.released ? 'released by the instructor' : 'not complete'} (${x.detail})`;
  const fields: Array<[string, string]> = [
    ['Printed full name of the person trained', t.name],
    ['Employee / contractor number', t.employee],
    ['Type of training', type],
    ['Duration of training', duration(tot.secs)],
    ['Date(s) training received', dates],
    ['Competent person(s) who provided the training', competent],
    ['Mine or independent contractor', s.mine],
    ['MSHA mine ID or independent contractor ID', s.mineId],
    ['Location of training', s.location],
    ['Course status', p.stages.map(stageText).join(' · ')],
  ];
  const day = now.toISOString().slice(0, 10);
  const who = t.name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'trainee';
  const base = `training-${day}-${who}-${c.id}`;
  const rows = sessions
    .map((x) => `<tr><td>${h(x.at.slice(0, 16).replace('T', ' '))}</td><td>${h(x.kind === 'seat' ? 'time' : x.kind)}</td><td>${h(x.name)}</td><td>${x.score ?? ''}</td><td>${x.passed === undefined ? '' : x.passed ? 'pass' : 'not yet'}</td><td>${h(duration(x.secs))}</td><td>${h(x.by ?? '')}</td></tr>`)
    .join('');
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Training record · ${h(t.name)} · ${h(c.task)}</title>
<style>
body{font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:#111;max-width:820px;margin:28px auto;padding:0 20px}
h1{font-size:20px;margin:0 0 2px}.sub{color:#555;margin:0 0 18px}
table{border-collapse:collapse;width:100%;margin:8px 0 18px}th,td{border:1px solid #bbb;padding:5px 8px;text-align:left;vertical-align:top}
th{background:#f1f1f1;width:38%}.log th{width:auto}.statement{font-weight:600;margin:18px 0}
.sign{display:grid;grid-template-columns:1fr 1fr;gap:28px;margin-top:26px}.sign div{border-top:1px solid #111;padding-top:4px;color:#333}
.note{color:#555;font-size:12px;margin-top:22px}@media print{body{margin:0 auto}}
</style></head><body>
<h1>Training record and certificate</h1>
<p class="sub">${h(c.task)} · fields of 30 CFR 46.9(b) · from the VOW Dozer Cab simulator, ${h(day)}</p>
<table>${fields.map(([k, v]) => `<tr><th>${h(k)}</th><td>${h(v) || '&nbsp;'}</td></tr>`).join('')}</table>
<p class="statement">${h(FALSE_CERTIFICATION)}</p>
<p>I certify that the above training was received by the person named.</p>
<div class="sign"><div>Signature of the person responsible for health and safety training${s.responsible ? ` (${h(s.responsible)})` : ''} · date</div><div>Trainee's acknowledgement: I received this training · signature · date</div></div>
<h2 style="font-size:15px;margin-top:30px">Sessions</h2>
<table class="log"><tr><th>When</th><th>Kind</th><th>What</th><th>Score</th><th>Result</th><th>Time</th><th>Competent person</th></tr>${rows || '<tr><td colspan="7">No sessions yet.</td></tr>'}</table>
<p class="note">Simulator sessions are one part of new task training. Check this record against your MSHA-approved training plan before certifying it; keep it as Part 46 requires.</p>
</body></html>`;
  const csv = [
    'field,value',
    ...fields.map(([k, v]) => `${q(k)},${q(v)}`),
    `${q('Statement')},${q(FALSE_CERTIFICATION)}`,
    `${q('Responsible person (to sign)')},${q(s.responsible)}`,
    '',
    'when,kind,what,score,result,seconds,competent_person',
    ...sessions.map((x) => [x.at, x.kind, q(x.name), x.score ?? '', x.passed === undefined ? '' : x.passed ? 'pass' : 'not yet', x.secs, q(x.by ?? '')].join(',')),
  ].join('\n');
  return { base, html, csv };
}
