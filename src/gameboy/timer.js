const DIV = 0x04, TIMA = 0x05, TMA = 0x06, TAC = 0x07;
const REQUESTS = 0x0f; // the interrupts that wait, among the registers
const TIMER_REQUEST = 0x04;

const START = 0xabcc, COLOR_START = 0x1ea0; // where the start-up program leaves the divider; the second is only roughly right
const SPEEDS = [1 << 9, 1 << 3, 1 << 5, 1 << 7]; // the bit of the divider that each setting of TAC follows

/**
 * The divider, a counter that never stops, and the timer that follows one of its bits.
 *
 * The timer counts whenever that bit falls from 1 to 0 or is cut off while it
 * is 1. That is why writing to the divider or to TAC can count as well.
 */
export class Timer {
  counter; // four steps in a machine cycle; the game sees the upper eight bits
  overflowed = false; // the timer has just passed 255 and starts again in the next cycle
  restarted = false; // it has started again in this very cycle

  constructor(registers, isColor = false) {
    this.r = registers; // the bytes from ff00 on
    this.counter = isColor ? COLOR_START : START;
  }

  /** One machine cycle passes. */
  tick() {
    this.restarted = this.overflowed;
    if (this.overflowed) {
      this.overflowed = false;
      this.r[TIMA] = this.r[TMA];
      this.r[REQUESTS] |= TIMER_REQUEST;
    }
    this.set((this.counter + 4) & 0xffff);
  }

  set(counter) {
    const before = this.signal(this.r[TAC]);
    this.counter = counter;
    this.r[DIV] = counter >> 8;
    if (before && !this.signal(this.r[TAC])) this.count();
  }

  signal(control) { return (control & 0x04) !== 0 && (this.counter & SPEEDS[control & 0x03]) !== 0; }

  count() {
    this.r[TIMA]++;
    if (this.r[TIMA] === 0) this.overflowed = true;
  }

  /** The processor has written to one of the registers from ff04 to ff07, which held `old`. */
  written(offset, old) {
    if (offset === DIV) this.set(0);
    else if (offset === TIMA) this.overflowed = false;
    else if (offset === TAC && this.signal(old) && !this.signal(this.r[TAC])) this.count();
    if (this.restarted) this.r[TIMA] = this.r[TMA]; // it is still being filled from TMA
  }
}
