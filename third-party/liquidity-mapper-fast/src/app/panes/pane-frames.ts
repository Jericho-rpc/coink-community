/**
 * The map, the book and the panes under the map draw in turns (2026-12-04): the map first in its frame, then what still fits the frame, the rest
 * at the next.
 *
 * Every drawing of the map asks every pane under it to draw again (`heat.onFrame`, main.ts), and so does every move of the pointer; the levels
 * frames the map draws from redraw the book as well. With nine panes on the 8787 page the map (7 to 11 ms), the book (7 to 11 ms) and the panes
 * (21 ms in all) drew in one frame several times a second: 30 to 46 ms, two or three frames' time, so the frame rate fell below 60 every few
 * seconds (Karl, 2026-12-04; 54 of the 68 late frames of a 30 s trace were that). Now the map draws first in its frame, and the book and the
 * panes start only while what the frame has used since it began (the animation frame's time) and what their own last drawings took end within
 * `FRAME_BUDGET_MS`. A fresh frame always draws something, and nothing that waits is put off more than `MAX_WAIT` frames.
 *
 * Not every drawing waits its turn. The map draws in the frame it asked for; the book or pane the hand is on draws first (its card, row and
 * crosshair follow the hand); and a request marked urgent draws at the next frame whatever it costs: the map's window moved by a hand (a pan, a
 * zoom), which every pane must follow in the same frame, or a canvas just cleared by its new size.
 */

/** A drawing, as the turns know it. */
export interface PaneJob {
  /** Draw now. */
  run(): void;
  /** Whether it draws ahead of the others whatever the frame holds: the book or pane the hand is on. */
  first(): boolean;
  /** The map: drawn first in the frame it asked for, whatever the budget. */
  readonly lead?: boolean;
}

/**
 * By when, from the start of its frame, the drawings that can wait should have ended (ms). A frame has 16.7 ms at 60 Hz; the rest goes to the
 * page's other animations (the glass, the cues, the tape), style, layout, painting and handing the frame over.
 */
export const FRAME_BUDGET_MS = 10;
/** How far into a frame a drawing that waits may still start when nothing has drawn in that frame yet, whatever its last drawings took. */
export const FRESH_MS = 4;
/** The most frames a drawing that waits is put off; past that, one of them a frame draws whatever the frame holds. */
export const MAX_WAIT = 4;
/** How long after the hand last moved on the book or a pane its drawings go first (ms): a pointer resting on one does not keep it first. */
export const HAND_MS = 250;

export class PaneFrames {
  /** The drawings waiting, in the order they first asked, each with the turn it asked in: one left over keeps its place ahead of later ones. */
  readonly #waiting = new Map<PaneJob, number>();
  readonly #urgent = new Set<PaneJob>();
  /** What each drawing took, smoothed (ms): a drawing that waits starts only where it is expected to end within the budget. */
  readonly #cost = new WeakMap<PaneJob, number>();
  #frame = 0;
  #turn = 0;
  readonly #budget: number;
  readonly #now: () => number;
  readonly #schedule: (run: (time?: number) => void) => number;
  readonly #report: (error: unknown) => void;

  constructor(budget = FRAME_BUDGET_MS, now: () => number = () => performance.now(),
    schedule: (run: (time?: number) => void) => number = run => requestAnimationFrame(run),
    report: (error: unknown) => void = error => { setTimeout(() => { throw error; }); }) {
    this.#budget = budget; this.#now = now; this.#schedule = schedule; this.#report = report;
  }

  /** Ask for a drawing of `job` (at most one each, however often it asks); `urgent`: at the next frame, whatever the turns. */
  request(job: PaneJob, urgent = false): void {
    if (!this.#waiting.has(job)) this.#waiting.set(job, this.#turn);
    if (urgent) this.#urgent.add(job);
    if (!this.#frame) this.#frame = this.#schedule(time => this.#run(time));
  }

  /** Forget a drawing asked for and not yet made (a pane hidden, covered or taken away). */
  cancel(job: PaneJob): void { this.#waiting.delete(job); this.#urgent.delete(job); }

  /** Whether `job` waits for a frame. */
  waiting(job: PaneJob): boolean { return this.#waiting.has(job); }

  /** Whether any drawing waits for a frame. */
  busy(): boolean { return this.#waiting.size > 0; }

  #run(time?: number): void {
    this.#frame = 0;
    const turn = ++this.#turn, now = this.#now();
    // From the frame's start (the animation frame's time), so what the page drew in this frame before the turn counts too.
    const start = time !== undefined && time <= now && now - time < 1000 ? time : now;
    // The map, then the hand's book or pane, then the urgent ones, then the others in the order they first asked (a sort keeps the order of equals).
    const rank = (job: PaneJob): number => job.lead ? 0 : job.first() ? 1 : this.#urgent.has(job) ? 2 : 3;
    const order = [...this.#waiting.keys()].sort((a, b) => rank(a) - rank(b));
    let drawn = 0, overdue = false;
    for (const job of order) {
      const asked = this.#waiting.get(job);
      if (asked === undefined) continue;
      if (rank(job) === 3) {
        const used = this.#now() - start;
        const fits = used + (this.#cost.get(job) ?? 0) <= this.#budget || (drawn === 0 && used <= FRESH_MS);
        // The first that waits asked before every other that waits: when it does not fit, none after it has waited longer.
        if (!fits) { if (overdue || turn - asked <= MAX_WAIT) break; overdue = true; }
      }
      // Taken off before it draws: a drawing that asks again while it draws (an animation) is drawn again at the next frame.
      this.#waiting.delete(job); this.#urgent.delete(job);
      drawn++;
      const before = this.#now();
      // One that throws must not stop the others' turns: its error is reported as before (uncaught, in the console) and the turn goes on.
      try { job.run(); } catch (error) { this.#report(error); }
      const took = this.#now() - before, was = this.#cost.get(job);
      this.#cost.set(job, was === undefined ? took : was * 0.7 + took * 0.3);
    }
    if (this.#waiting.size && !this.#frame) this.#frame = this.#schedule(next => this.#run(next));
  }
}

/** The page's one set of turns for the map, the book and the panes under the map. */
export const paneFrames = new PaneFrames();
