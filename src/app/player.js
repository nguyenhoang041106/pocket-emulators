import { History } from '../shared/history.js';

const FRAME = 1000 / 60;
const MOST = 4; // frames to catch up at once
const FAST = 8; // frames in place of one
const PATIENCE = 600; // frames that a subroutine may take when it is stepped over

/** Runs a machine at its own pace, and lets it be stopped, stepped and turned back. */
export class Player {
  /** `heard` is called after every frame that has sound. */
  constructor({ heard = () => {} } = {}) {
    this.heard = heard;
    this.machine = null;
    this.history = null;
    this.breakpoints = new Set();
    this.playing = false;
    this.rewinding = false;
    this.fast = false;
    this.keys = 0;
    this.speed = 0;
    this.owed = 0; // time that has gone by and has not been played
  }

  open(machine) {
    this.machine = machine;
    this.speed = machine.wish.speed;
    this.keys = 0;
    this.changed();
    this.play();
  }
  close() { this.machine = this.history = null; this.playing = false; }
  /** Begins a new history. Needed when the past could not be repeated any more. */
  changed() { this.history = new History(this.machine); }
  load(moment) { this.machine.load(moment); this.changed(); }

  play() { this.playing = true; this.owed = 0; }
  pause() { this.playing = false; }

  /** Lets some milliseconds go by. */
  tick(ms) {
    if (!this.machine || (!this.playing && !this.rewinding)) return;
    this.owed = Math.min(this.owed + ms, MOST * FRAME);
    while (this.owed >= FRAME - 0.01) {
      this.owed -= FRAME;
      if (this.rewinding) this.history.back(2);
      else if (this.playing) this.goOn();
    }
  }
  goOn() {
    for (let count = this.fast ? FAST : 1; count > 0; count--) {
      if (this.run()) { this.pause(); return; }
      if (!this.fast) this.heard(this.machine);
    }
  }

  get wish() { return { keys: this.keys, speed: this.speed }; }
  /** One frame, or less when a breakpoint or a problem comes. Tells whether one came. */
  run() {
    return this.history.runFrame(this.wish, this.breakpoints.size ? () => this.isAtBreakpoint() : null) || this.machine.stopped;
  }
  /** While the program waits for a key or for the picture it is at the same place in every frame, and only the first time counts. */
  isAtBreakpoint() {
    const { machine } = this;
    return this.breakpoints.has(machine.pc) && !machine.waiting && !machine.drawReady;
  }

  step() { this.pause(); this.history.step(this.wish); }
  frame() { this.pause(); this.run(); }
  stepBack() { this.pause(); return this.history.stepBack(); }
  frameBack() { this.pause(); return this.history.back(this.machine.atFrameStart ? 1 : 0); }
  backToBreakpoint() { this.pause(); return this.history.findBack(() => this.isAtBreakpoint()); }

  /** A step, but a subroutine counts as one. */
  stepOver() {
    const { machine } = this, { sp } = machine;
    this.step();
    if (machine.sp > sp) this.until(() => machine.sp <= sp);
  }
  stepOut() {
    const { machine } = this, { sp } = machine;
    this.pause();
    if (sp > 0) this.until(() => machine.sp < sp); else this.step();
  }
  until(question) {
    const end = this.machine.frame + PATIENCE;
    while (this.machine.frame < end && !this.machine.stopped) {
      if (this.history.runFrame(this.wish, () => question() || this.isAtBreakpoint())) return;
    }
  }
}
