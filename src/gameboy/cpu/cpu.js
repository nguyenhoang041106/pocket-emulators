import { Registers } from './registers.js';
import { INSTRUCTIONS } from './instructions.js';

const SWITCH_PAUSE = 0x8000; // machine cycles that a change of the speed takes

/**
 * The processor of the Game Boy, a Sharp SM83.
 *
 * It sees the rest of the machine only through `bus`, and calls it exactly
 * once in every machine cycle: `read(address)`, `write(address, value)`, or
 * `idle()` when the processor works on its own. So the bus is also the clock.
 * After STOP it calls `sleep()` instead. Besides, it asks the bus for
 * `interrupts()` and for `buttonHeld()`, and tells it to `acknowledge(bit)` an
 * interrupt, to `resetDivider()` and to `switchSpeed()` if the game has asked for
 * that; none of these takes any time.
 */
export class Cpu {
  r = new Registers();
  cycles = 0; // machine cycles since the start
  ime = false; // whether interrupts are allowed ("interrupt master enable")
  imeSoon = false; // EI has run, and allows them only after the next instruction
  halted = false; // waiting after HALT
  stopped = false; // waiting after STOP
  pause = 0; // cycles until HALT ends by itself, after a change of the speed
  repeats = false; // the next byte is read twice, a fault of the original after HALT
  locked = false; // hung up on a byte that is no instruction

  constructor(bus) { this.bus = bus; }

  /** Runs one instruction or goes to an interrupt, and hands back the machine cycles it took. */
  step() {
    const before = this.cycles;
    if (this.stopped && this.bus.buttonHeld()) this.stopped = false;
    if (this.stopped) this.sleep();
    else if (this.locked) this.idle();
    else this.run();
    return this.cycles - before;
  }

  /**
   * Fetches the next instruction and runs it. An interrupt that waits by the
   * end of the fetch comes first, and the fetched byte is then thrown away.
   * HALT fetches the same byte again and again until an interrupt waits.
   */
  run() {
    const code = this.read(this.r.pc);
    const waiting = this.bus.interrupts() !== 0;
    if (waiting) { this.halted = false; this.pause = 0; }
    if (this.pause > 0 && --this.pause === 0) { this.halted = false; return; }
    if (this.halted) return;
    if (waiting && this.ime) { this.interrupt(); return; }
    this.advance();
    if (this.imeSoon) { this.imeSoon = false; this.ime = true; }
    INSTRUCTIONS[code](this);
  }

  /** Calls the routine of the first waiting interrupt. */
  interrupt() {
    this.ime = false;
    this.imeSoon = false;
    this.idle();
    this.idle();
    const { pc } = this.r;
    this.pushByte(pc >> 8);
    const waiting = this.bus.interrupts(); // the byte just stored may have changed it, even to none
    this.pushByte(pc & 0xff);
    const bit = waiting & -waiting;
    this.bus.acknowledge(bit);
    this.r.pc = bit ? 0x40 + 8 * Math.log2(bit) : 0x0000;
  }

  halt() {
    if (!this.bus.interrupts()) this.halted = true;
    else if (this.ime) this.r.pc = (this.r.pc - 1) & 0xffff; // only straight after EI: the interrupt comes first and returns to HALT
    else this.repeats = true;
  }

  stop() {
    const waiting = this.bus.interrupts() !== 0;
    if (!waiting) this.next(); // a second byte that means nothing
    if (this.bus.buttonHeld()) { this.halted = !waiting; return; }
    this.bus.resetDivider();
    if (!this.bus.switchSpeed()) { this.stopped = true; return; }
    if (waiting) return;
    this.halted = true;
    this.pause = SWITCH_PAUSE;
  }

  read(address) { this.cycles++; return this.bus.read(address); }
  write(address, value) { this.cycles++; this.bus.write(address, value); }
  idle() { this.cycles++; this.bus.idle(); }
  sleep() { this.cycles++; this.bus.sleep(); }

  /** The next byte of the program. */
  next() {
    const value = this.read(this.r.pc);
    this.advance();
    return value;
  }

  advance() {
    if (this.repeats) this.repeats = false;
    else this.r.pc = (this.r.pc + 1) & 0xffff;
  }

  /** The next two bytes of the program, low byte first. */
  nextWord() {
    const low = this.next();
    return low | (this.next() << 8);
  }

  push(value) {
    this.pushByte(value >> 8);
    this.pushByte(value & 0xff);
  }

  pushByte(value) {
    this.r.sp = (this.r.sp - 1) & 0xffff;
    this.write(this.r.sp, value);
  }

  pop() {
    const low = this.read(this.r.sp);
    this.r.sp = (this.r.sp + 1) & 0xffff;
    const high = this.read(this.r.sp);
    this.r.sp = (this.r.sp + 1) & 0xffff;
    return low | (high << 8);
  }
}
