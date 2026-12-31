import { Stepper } from './stepper.js';

const FRAME = 1000 / 60;
const MOST = 4; // frames to catch up at once
const FAST = 8; // frames in place of one

/** Runs a CHIP-8 machine at its own pace, and lets it be stopped, stepped and turned back. */
export class Player extends Stepper {
  /** `heard` is called after every frame that has sound. */
  constructor({ heard = () => {} } = {}) {
    super({ patience: 600 });
    this.heard = heard;
    this.machine = null;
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
  load(moment) { this.machine.load(moment); this.changed(); }

  get course() { return this.machine; }
  get wish() { return { keys: this.keys, speed: this.speed }; }
  get isOver() { return this.machine.stopped; }
  /** While the program waits for a key or for the picture it is at the same place in every frame, and only the first time counts. */
  isAtBreakpoint() {
    const { machine } = this;
    return this.breakpoints.has(machine.pc) && !machine.waiting && !machine.drawReady;
  }

  play() { super.play(); this.owed = 0; }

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
}
