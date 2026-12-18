/**
 * The theory quiz: a course's first stage (trainees.ts). Five questions on the machine's safety
 * rules, the ones the assessed run marks (assessment.ts, zones.ts), each with why. Four right
 * passes. Answered on a card in the cab (TrainingPanel) with the menu's keys or the gamepad.
 *
 * The horn signals and speed limits are this simulator's site rules (common practice, see
 * docs/ROADMAP.md): a real site's own rules come first, and the explanations say so.
 */
import type { Course } from './trainees';

export interface Question {
  q: string;
  options: string[];
  /** The right option's index. */
  answer: number;
  /** Shown once answered. */
  why: string;
}

/** Right answers needed (of five). */
export const QUIZ_PASS = 4;

export const QUIZZES: Record<Course, Question[]> = {
  dozer: [
    {
      q: 'Before you start the engine, what horn signal do you give?',
      options: ['One blast', 'Two blasts', 'Three blasts'],
      answer: 0,
      why: 'On this site: one blast before starting, two before moving forward, three before reversing. Your own site may differ: its rules come first.',
    },
    {
      q: 'You are about to reverse. What do you do first?',
      options: ['Give one blast and go', 'Look behind (mirrors, camera), then give three blasts', 'Nothing: the reversing alarm warns people'],
      answer: 1,
      why: 'The dozer is blind behind the ripper. Look, then three blasts, then reverse slowly. An alarm does not tell you who is there.',
    },
    {
      q: 'When must the seat belt be on?',
      options: ['Only on ramps and haul roads', 'Only above 10 km/h', 'Before the machine moves, every time'],
      answer: 2,
      why: 'A belt keeps you in the cab\'s protective structure if the machine rolls. Moving without it is marked every time.',
    },
    {
      q: 'Travelling between jobs, how do you carry the blade?',
      options: ['Low, just clear of the ground', 'Raised high, out of the way', 'Pushing on the ground'],
      answer: 0,
      why: 'Carried high, the blade blocks your view ahead and raises the centre of gravity; carried low it is ready to stop the machine on a slope.',
    },
    {
      q: 'Working near a crest edge, you…',
      options: ['Push right up to the edge to finish the bench', 'Slow right down and keep well back from the edge', 'Work along it quickly before the ground settles'],
      answer: 1,
      why: 'Crest edges can give way under the tracks. Too fast near a crest, or within about 6 m of it, is marked; driving to the brink is a major.',
    },
  ],
  truck: [
    {
      q: 'Before you move forward, what horn signal do you give?',
      options: ['One blast', 'Two blasts', 'Three blasts'],
      answer: 1,
      why: 'On this site: one blast before starting, two before moving forward, three before reversing. Your own site may differ: its rules come first.',
    },
    {
      q: 'Loaded and going down a ramp, you…',
      options: ['Shift to neutral and coast', 'Hold the service brake all the way down', 'Switch the retarder on and keep under 20 km/h'],
      answer: 2,
      why: 'The retarder holds the truck back without heating the service brakes. Coasting in neutral and riding the brakes are both marked.',
    },
    {
      q: 'The truck is still rolling forward. Can you put the selector in R?',
      options: ['No: stop first, then select R', 'Yes, below 5 km/h', 'Yes: the transmission protects itself'],
      answer: 0,
      why: 'Shifting direction while rolling shock-loads the driveline and can lurch the truck. The selector refuses it, and it is marked.',
    },
    {
      q: 'What is the speed limit at the loader and at the dump bay?',
      options: ['30 km/h', '10 km/h', '20 km/h'],
      answer: 1,
      why: 'People, the loader and other trucks work there: 10 km/h. The haul road is 30, and loaded down a ramp 20.',
    },
    {
      q: 'You have tipped the load. When can you drive off?',
      options: ['As soon as the load has slid out', 'While the body comes down, to save time', 'Once the body is fully down'],
      answer: 2,
      why: 'Driving with the body up can tip the truck or catch overhead lines and structures. It is marked.',
    },
  ],
};

/** What the quiz card shows. */
export interface QuizView {
  course: Course;
  title: string;
  /** Question n of `of` (1-based); on the result, n > of. */
  n: number;
  of: number;
  correct: number;
  q: string;
  options: string[];
  sel: number;
  /** The option chosen (null: not answered yet). */
  answered: number | null;
  answer: number;
  why: string;
  done: boolean;
  passed: boolean;
  pass: number;
  pad: boolean;
}

/** One go at a course's quiz. */
export class Quiz {
  i = 0;
  sel = 0;
  answered: number | null = null;
  correct = 0;
  done = false;
  readonly questions: Question[];

  constructor(
    readonly course: Course,
    readonly title: string,
    /** When it started (the mine's clock). */
    readonly startT: number,
  ) {
    this.questions = QUIZZES[course];
  }

  get question(): Question {
    return this.questions[Math.min(this.i, this.questions.length - 1)];
  }

  get passed(): boolean {
    return this.correct >= QUIZ_PASS;
  }

  /** The share right, 0..100. */
  get score(): number {
    return Math.round((this.correct / this.questions.length) * 100);
  }

  /** Up / down the options (until answered). */
  move(d: number): void {
    if (this.done || this.answered !== null) return;
    const n = this.question.options.length;
    this.sel = (this.sel + d + n) % n;
  }

  /**
   * Enter / A: answer the question; again, the next one; after the last, the result ('done'); on
   * the result, close it ('close').
   */
  pick(): 'answered' | 'next' | 'done' | 'close' {
    if (this.done) return 'close';
    if (this.answered === null) {
      this.answered = this.sel;
      if (this.sel === this.question.answer) this.correct++;
      return 'answered';
    }
    this.i++;
    this.sel = 0;
    this.answered = null;
    if (this.i >= this.questions.length) {
      this.done = true;
      return 'done';
    }
    return 'next';
  }

  view(pad: boolean): QuizView {
    const q = this.question;
    return {
      course: this.course,
      title: this.title,
      n: this.i + 1,
      of: this.questions.length,
      correct: this.correct,
      q: q.q,
      options: q.options,
      sel: this.sel,
      answered: this.answered,
      answer: q.answer,
      why: q.why,
      done: this.done,
      passed: this.passed,
      pass: QUIZ_PASS,
      pad,
    };
  }
}
