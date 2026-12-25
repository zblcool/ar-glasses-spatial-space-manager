/**
 * Scenarios: what the instructor sets up for a session, saved to a file and run again.
 *
 * A scenario is the conditions to start in (the weather, day or night, the proximity system,
 * which machine) and a list of events on a clock that starts when it is run: people sent in,
 * light vehicles, faults, a change in the weather, a message to the cab. The cab runs it (on
 * the mine's clock, so a slow frame or the console closing changes nothing); the console
 * builds, saves, loads and starts it. Plain JSON, so a scenario file can be written by hand or
 * passed round a training team.
 */
import type { VehicleScript } from './lightvehicle';
import type { WorkerScript } from './workers';

export const SCENARIO_VERSION = 1;

export type Weather = 'clear' | 'fog' | 'rain' | 'dust';
export const WEATHERS: Weather[] = ['clear', 'fog', 'rain', 'dust'];
export type Fault = 'hydraulic' | 'overheat' | 'brakes';
export const FAULTS: Record<Fault, string> = {
  hydraulic: 'Hydraulic leak',
  overheat: 'Engine overheating',
  brakes: 'Brake fade',
};
const WORKER_SCRIPTS: WorkerScript[] = ['rear', 'left', 'right', 'front', 'path'];
const VEHICLE_SCRIPTS: VehicleScript[] = ['cross', 'oncoming', 'behind'];

/** What an event does. */
export type ScenarioAction =
  | { do: 'person'; script: WorkerScript }
  | { do: 'vehicle'; script: VehicleScript }
  | { do: 'clear' }
  | { do: 'fault'; what: Fault; on: boolean }
  | { do: 'weather'; weather: Weather }
  | { do: 'night'; on: boolean }
  | { do: 'dusk'; on: boolean }
  | { do: 'message'; text: string };

export interface ScenarioEvent {
  /** Seconds after the scenario starts. */
  at: number;
  act: ScenarioAction;
}

export interface Scenario {
  v: number;
  name: string;
  /** For the instructor: what it is for, what to watch. */
  notes: string;
  /** The machine to put the trainee in (none: the one they are in). */
  machine: 'dozer' | 'truck' | null;
  weather: Weather;
  night: boolean;
  /** The sun low and warm (night wins if both are set). */
  dusk: boolean;
  /** The proximity (person / vehicle detection) system on. */
  detection: boolean;
  events: ScenarioEvent[];
}

export const LONGEST = 3600;

/** A blank scenario: clear daylight, detection on, nothing happening. */
export function blank(name = 'New scenario'): Scenario {
  return { v: SCENARIO_VERSION, name, notes: '', machine: null, weather: 'clear', night: false, dusk: false, detection: true, events: [] };
}

/** One line for an event, for lists and toasts. */
export function describe(a: ScenarioAction): string {
  switch (a.do) {
    case 'person':
      return `Person: ${({ rear: 'into the rear blind spot', left: 'beside the left side', right: 'beside the right side', front: 'across the path ahead', path: 'walking at the machine' } as Record<WorkerScript, string>)[a.script]}`;
    case 'vehicle':
      return `Light vehicle: ${({ cross: 'across the path ahead', oncoming: 'head-on along the path', behind: 'into the blind spot behind' } as Record<VehicleScript, string>)[a.script].toLowerCase()}`;
    case 'clear':
      return 'Clear the people and vehicles';
    case 'fault':
      return `${FAULTS[a.what]} ${a.on ? 'on' : 'fixed'}`;
    case 'weather':
      return a.weather === 'clear' ? 'Weather clears' : `Weather: ${a.weather}`;
    case 'night':
      return a.on ? 'Night falls' : 'Daylight';
    case 'dusk':
      return a.on ? 'Dusk: the sun goes low' : 'Daylight';
    case 'message':
      return `Message: “${a.text}”`;
  }
}

/** m:ss */
export function clock(s: number): string {
  const t = Math.max(0, Math.round(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

/**
 * A scenario from JSON (a file, the console, local storage): checked field by field. What
 * cannot be read is left out and said in `problems`; null if it is not a scenario at all.
 */
export function parse(input: unknown): { scenario: Scenario | null; problems: string[] } {
  const problems: string[] = [];
  let o: unknown = input;
  if (typeof input === 'string') {
    try {
      o = JSON.parse(input);
    } catch {
      return { scenario: null, problems: ['not JSON'] };
    }
  }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return { scenario: null, problems: ['not a scenario (an object with a name and events)'] };
  const r = o as Record<string, unknown>;
  const s = blank(typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 80) : 'Untitled scenario');
  if (typeof r.name !== 'string' || !r.name.trim()) problems.push('no name');
  if (typeof r.notes === 'string') s.notes = r.notes.slice(0, 2000);
  if (r.machine === 'dozer' || r.machine === 'truck') s.machine = r.machine;
  else if (r.machine != null) problems.push(`machine "${String(r.machine)}" unknown`);
  if (WEATHERS.includes(r.weather as Weather)) s.weather = r.weather as Weather;
  else if (r.weather != null) problems.push(`weather "${String(r.weather)}" unknown`);
  s.night = r.night === true;
  s.dusk = r.dusk === true && !s.night;
  s.detection = r.detection !== false;
  const evs = Array.isArray(r.events) ? r.events : [];
  if (r.events != null && !Array.isArray(r.events)) problems.push('events is not a list');
  evs.forEach((e: unknown, i: number) => {
    const ev = event(e);
    if (typeof ev === 'string') problems.push(`event ${i + 1}: ${ev}`);
    else s.events.push(ev);
  });
  s.events.sort((a, b) => a.at - b.at);
  return { scenario: s, problems };
}

function event(e: unknown): ScenarioEvent | string {
  if (!e || typeof e !== 'object') return 'not an event';
  const r = e as Record<string, unknown>;
  const at = Number(r.at);
  if (!Number.isFinite(at) || at < 0 || at > LONGEST) return `time "${String(r.at)}" (0 to ${LONGEST} s)`;
  const a = (r.act ?? {}) as Record<string, unknown>;
  const t = Math.round(at * 10) / 10;
  switch (a.do) {
    case 'person':
      return WORKER_SCRIPTS.includes(a.script as WorkerScript) ? { at: t, act: { do: 'person', script: a.script as WorkerScript } } : `person "${String(a.script)}" unknown`;
    case 'vehicle':
      return VEHICLE_SCRIPTS.includes(a.script as VehicleScript) ? { at: t, act: { do: 'vehicle', script: a.script as VehicleScript } } : `vehicle "${String(a.script)}" unknown`;
    case 'clear':
      return { at: t, act: { do: 'clear' } };
    case 'fault':
      return a.what === 'hydraulic' || a.what === 'overheat' || a.what === 'brakes' ? { at: t, act: { do: 'fault', what: a.what, on: a.on !== false } } : `fault "${String(a.what)}" unknown`;
    case 'weather':
      return WEATHERS.includes(a.weather as Weather) ? { at: t, act: { do: 'weather', weather: a.weather as Weather } } : `weather "${String(a.weather)}" unknown`;
    case 'night':
      return { at: t, act: { do: 'night', on: a.on !== false } };
    case 'dusk':
      return { at: t, act: { do: 'dusk', on: a.on !== false } };
    case 'message':
      return typeof a.text === 'string' && a.text.trim() ? { at: t, act: { do: 'message', text: a.text.trim().slice(0, 200) } } : 'a message with no text';
    default:
      return `"${String(a.do)}" is not something an event can do`;
  }
}

/** Where the console keeps the scenarios it saved (the app's store), and what is in there. */
export const LIBRARY = 'vow.scenarios';
export function library(store: { get(key: string): string | null }): Scenario[] {
  try {
    const raw: unknown = JSON.parse(store.get(LIBRARY) ?? '[]');
    return Array.isArray(raw) ? raw.map((x) => parse(x).scenario).filter((x): x is Scenario => !!x) : [];
  } catch {
    return [];
  }
}

/** The file name for a scenario. */
export function fileName(s: Scenario): string {
  return `scenario-${s.name.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'untitled'}.json`;
}

/**
 * A scenario playing: its own clock, which the cab advances while the mine runs (not while a
 * replay plays, so nothing piles up behind it), and the events that clock has reached.
 */
export class ScenarioRun {
  /** Seconds since it started. */
  time = 0;
  /** Events fired so far. */
  fired = 0;

  constructor(readonly scenario: Scenario) {}

  /** Advance the clock; the events now due (each once), in order. */
  tick(dt: number): ScenarioEvent[] {
    this.time += dt;
    const out: ScenarioEvent[] = [];
    const ev = this.scenario.events;
    while (this.fired < ev.length && ev[this.fired].at <= this.time + 1e-9) out.push(ev[this.fired++]);
    return out;
  }

  get next(): ScenarioEvent | null {
    return this.scenario.events[this.fired] ?? null;
  }

  /** On to `lead` seconds before the next event, if it is further off than that. */
  skip(lead = 2): void {
    if (this.next) this.time = Math.max(this.time, this.next.at - lead);
  }

  get done(): boolean {
    return this.fired >= this.scenario.events.length;
  }
}

/** Ready-made scenarios to start from (the console lists them beside the saved ones). */
export const SAMPLES: Scenario[] = [
  {
    v: SCENARIO_VERSION,
    name: 'Wet shift on the bench',
    notes: 'Rain from the start: the ground is slippery, push smaller loads in 1st. A worker walks into the rear blind spot, then the blade loses hydraulic pressure. Watch: horn and look before reversing; blade down and park on the fault.',
    machine: 'dozer',
    weather: 'rain',
    night: false,
    dusk: false,
    detection: true,
    events: [
      { at: 0, act: { do: 'message', text: 'Rain on the bench: ground is slippery, keep your speed down' } },
      { at: 45, act: { do: 'person', script: 'rear' } },
      { at: 110, act: { do: 'vehicle', script: 'cross' } },
      { at: 170, act: { do: 'fault', what: 'hydraulic', on: true } },
    ],
  },
  {
    v: SCENARIO_VERSION,
    name: 'Night haul with dust',
    notes: 'Night, then dust on the road: lights on before moving, slow down. A pickup comes head-on, a worker crosses ahead. Watch: lights, speed in the dust, giving way.',
    machine: 'truck',
    weather: 'clear',
    night: true,
    dusk: false,
    detection: true,
    events: [
      { at: 0, act: { do: 'message', text: 'Night shift: lights on (F) before you move' } },
      { at: 40, act: { do: 'weather', weather: 'dust' } },
      { at: 70, act: { do: 'vehicle', script: 'oncoming' } },
      { at: 130, act: { do: 'person', script: 'front' } },
      { at: 200, act: { do: 'weather', weather: 'clear' } },
    ],
  },
  {
    v: SCENARIO_VERSION,
    name: 'Brake fade on the ramp',
    notes: 'The service brakes fade partway through the haul. Watch: does the operator use the retarder and a lower speed loaded down the ramp, and stop and report it.',
    machine: 'truck',
    weather: 'clear',
    night: false,
    dusk: false,
    detection: true,
    events: [
      { at: 90, act: { do: 'fault', what: 'brakes', on: true } },
      { at: 95, act: { do: 'message', text: 'Brakes feel soft? Retarder on, slow down, stop somewhere safe and call it in' } },
      { at: 150, act: { do: 'vehicle', script: 'behind' } },
    ],
  },
];
