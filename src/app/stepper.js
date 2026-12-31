import { History } from '../shared/history.js';

/**
 * What the players of all machines have in common: a program can be stopped,
 * stepped, turned back, and stopped at breakpoints. A player says what its
 * `course` is, the object that the history works with (see there), what is
 * `wish`ed now, when it `isAtBreakpoint`, and when it `isOver` for good.
 */
export class Stepper {
  history = null;
  breakpoints = new Set();
  playing = false;
  rewinding = false;
  fast = false;
  looked = 0; // frames in which the last breakpoint was looked for

  /** `memory` is for the history, and `patience` says how many frames a subroutine may take when it is stepped over. */
  constructor({ memory, patience }) { Object.assign(this, { memory, patience }); }

  /** Begins a new history. Needed when the past could not be repeated any more. */
  changed() { this.history = new History(this.course, this.memory); }
  get canGoBack() { return this.history.frames > 0; }

  play() { this.playing = true; }
  pause() { this.playing = false; }

  /** One frame, or less when a breakpoint or a problem comes. Tells whether one came. */
  run() {
    return this.history.runFrame(this.wish, this.breakpoints.size ? () => this.isAtBreakpoint() : null) || this.isOver;
  }

  step() { this.pause(); this.history.step(this.wish); }
  frame() { this.pause(); this.run(); }
  stepBack() { this.pause(); return this.history.stepBack(); }
  frameBack() { this.pause(); return this.history.back(this.course.atFrameStart ? 1 : 0); }
  /** Tells whether there was one. `goesOn` is asked now and then whether to look further back. */
  backToBreakpoint(goesOn = () => true) {
    const now = this.course.frame;
    this.pause();
    return this.history.findBack(() => this.isAtBreakpoint(), (from) => { this.looked = now - from; return goesOn(); });
  }

  /** Goes on until the question is answered with yes, or something else stops the program. */
  until(question) {
    const { course } = this, end = course.frame + this.patience;
    while (course.frame < end && !this.isOver) {
      if (this.history.runFrame(this.wish, () => question() || this.isAtBreakpoint())) return;
    }
  }
}
