import { Run } from '../gameboy/run.js';
import { Stepper } from './stepper.js';

const DOTS = 4194304 / 1000; // of the picture, in a millisecond
const MOST = 100; // milliseconds to catch up at once
const FAST = 8;
const BUSY = 12; // milliseconds of work for one picture of the page, so that the browser stays quick
const LATER = 50; // milliseconds of the game that are left for the next picture then; as much sound waits, see AHEAD in sound.js
const AT_ONCE = 8000; // dots between two looks at the clock

const EVERY = 6; // frames between two moments that are kept
const KEEP = 3 * 60 * 60; // frames that the game can go back, three minutes
const BACK = 50; // milliseconds in which it goes back from one kept moment to the one before, so twice as fast as it came
const SEARCH = 1500; // milliseconds to look for the last breakpoint
const PATIENCE = 300; // frames

const RETURNS = new Set([0xc0, 0xc8, 0xc9, 0xd0, 0xd8, 0xd9]);
const RAM = 0x1000000; // beyond the largest game

const hex = (value, digits) => value.toString(16).toUpperCase().padStart(digits, '0');

/** Runs a Game Boy as fast as the clock on the wall, or faster, and lets it be stopped, stepped and turned back. */
export class GamePlayer extends Stepper {
  /** `heard` is called after each piece of the game, with the machine and whether it went fast. */
  constructor(gameboy, { heard = () => {}, clock = () => performance.now() } = {}) {
    super({ memory: { every: EVERY, keep: KEEP }, patience: PATIENCE });
    this.machine = gameboy;
    this.course = new Run(gameboy);
    this.heard = heard;
    this.clock = clock;
    this.wish = new Set(); // the buttons that are pressed now
    this.owed = 0; // dots; less than none if the last instruction ran over the end
    this.owedBack = 0; // milliseconds
    this.changed();
    this.play();
  }

  hold(buttons) { this.wish = buttons; }
  load(moment) { this.machine.load(moment); this.changed(); }

  /** Lets some milliseconds go by. */
  tick(ms) {
    if (this.rewinding) this.goBack(ms); else if (this.playing) this.goOn(ms);
  }
  goOn(ms) {
    const { machine } = this, start = this.clock();
    this.owed += Math.min(ms, MOST) * DOTS * (this.fast ? FAST : 1);
    while (this.owed > 0) {
      this.runFor(Math.min(this.owed, AT_ONCE));
      if (!this.playing) this.owed = 0;
      if (this.clock() - start >= BUSY) break;
    }
    this.owed = Math.min(this.owed, this.fast ? 0 : LATER * DOTS);
    this.heard(machine, this.fast);
  }
  runFor(dots) {
    const { history, breakpoints, wish } = this;
    while (dots > 0 && this.playing) {
      const passed = history.step(wish);
      dots -= passed;
      this.owed -= passed;
      if (this.isOver || (breakpoints.size && this.isAtBreakpoint())) this.pause();
    }
  }
  goBack(ms) {
    this.owedBack += Math.min(ms, MOST);
    for (; this.owedBack >= BACK; this.owedBack -= BACK) this.history.back(EVERY);
    this.beQuiet();
  }
  /** Throws the sound away of what was played again to go back. */
  beQuiet() { this.machine.bus.sound.take(); }

  get isOver() { return this.machine.cpu.locked; }
  /** What has stopped the machine for good, or nothing. */
  get problem() {
    if (!this.isOver) return '';
    const { cpu, bus } = this.machine, at = (cpu.r.pc - 1) & 0xffff;
    return `The game has run into ${hex(bus.peek(at), 2)} at ${hex(at, 4)}, which is no instruction, so it has stopped.`;
  }

  // Breakpoints and steps

  /** A number for the place that an address leads to now. In the game it is where the byte is in the file, as its banks change. */
  placeOf(address) {
    const { romLow, romHigh } = this.machine.cartridge;
    return address < 0x4000 ? romLow | address : address < 0x8000 ? romHigh | (address & 0x3fff) : RAM + address;
  }
  /** While the game waits in HALT it stays at the same place, and only the first time counts. */
  isAtBreakpoint() { return !this.course.waited && this.breakpoints.has(this.placeOf(this.machine.cpu.r.pc)); }

  /** Waiting in HALT is one step, up to the end of the frame at most. */
  step() {
    const { cpu } = this.machine, isWaiting = () => cpu.halted || cpu.stopped, wasWaiting = isWaiting();
    super.step();
    while (wasWaiting && isWaiting() && !this.course.atFrameStart) super.step();
    this.beQuiet();
  }
  /** Also back it is one step. */
  stepBack() {
    this.pause();
    const isDone = this.history.findBack(() => !this.course.waited);
    this.beQuiet();
    return isDone;
  }
  frame() { super.frame(); this.beQuiet(); }
  frameBack() { const isDone = super.frameBack(); this.beQuiet(); return isDone; }
  backToBreakpoint() {
    const start = this.clock(), isFound = super.backToBreakpoint(() => this.clock() - start < SEARCH);
    this.beQuiet();
    return isFound;
  }

  /** A step, but a subroutine counts as one, and so does an interrupt. */
  stepOver() {
    const { r } = this.machine.cpu, { sp, pc } = r;
    this.step();
    if (r.sp === ((sp - 2) & 0xffff) && r.pc !== ((pc + 1) & 0xffff)) this.until(() => r.sp >= sp); // else it was a PUSH
    this.beQuiet();
  }
  /** To the end of the subroutine: to a return that takes away more than there is on the stack now. */
  stepOut() {
    const { cpu: { r }, bus } = this.machine, { sp } = r;
    this.pause();
    let code = bus.peek(r.pc);
    this.until(() => {
      const returned = RETURNS.has(code) && r.sp > sp;
      code = bus.peek(r.pc);
      return returned;
    });
    this.beQuiet();
  }
}
