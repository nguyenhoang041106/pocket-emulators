const CYCLES_PER_SECOND = 1024 * 1024;
const BITS = [0x3f, 0x3f, 0x1f, 0xff, 0xc1]; // the bits that each of the five registers has

/**
 * The clock in some cartridges with an MBC3: seconds, minutes, hours and 511
 * days. It counts the time of the emulated machine, so it runs faster or slower
 * together with the game.
 */
export class Clock {
  seconds = 0;
  minutes = 0;
  hours = 0;
  days = 0;
  halted = false;
  overflowed = false; // more than 511 days have passed
  cycles = 0; // machine cycles since the last full second
  latched = new Uint8Array(5); // the registers as the game sees them

  /** One machine cycle passes. */
  tick() {
    if (this.halted || ++this.cycles < CYCLES_PER_SECOND) return;
    this.cycles = 0;
    this.nextSecond();
  }

  /** Each part carries over at its exact limit only; a value beyond it runs on to the end of its bits. */
  nextSecond() {
    this.seconds = (this.seconds + 1) & 0x3f;
    if (this.seconds !== 60) return;
    this.seconds = 0;
    this.minutes = (this.minutes + 1) & 0x3f;
    if (this.minutes !== 60) return;
    this.minutes = 0;
    this.hours = (this.hours + 1) & 0x1f;
    if (this.hours !== 24) return;
    this.hours = 0;
    this.days = (this.days + 1) & 0x1ff;
    if (this.days === 0) this.overflowed = true;
  }

  /** Lets seconds pass at once, for the time in which nobody played. */
  advance(seconds) {
    if (this.halted) return;
    for (; seconds > 0 && (this.seconds > 59 || this.minutes > 59 || this.hours > 23); seconds--) this.nextSecond();
    if (seconds <= 0) return;
    const time = ((this.days * 24 + this.hours) * 60 + this.minutes) * 60 + this.seconds + seconds;
    const days = Math.floor(time / 86400);
    this.seconds = time % 60;
    this.minutes = Math.floor(time / 60) % 60;
    this.hours = Math.floor(time / 3600) % 24;
    this.days = days % 512;
    if (days > 511) this.overflowed = true;
  }

  /** The time that runs, in the form of the five registers. */
  registers() {
    const control = (this.days >> 8) | (this.halted ? 0x40 : 0) | (this.overflowed ? 0x80 : 0);
    return [this.seconds, this.minutes, this.hours, this.days & 0xff, control];
  }

  /** Sets the time that runs and the copy that the game sees, both in the form of the five registers. */
  set(running, latched) {
    running.forEach((value, register) => this.write(register, value));
    this.latched.set(latched.map((value, register) => value & BITS[register]));
  }

  /** Copies the time to where the game can read it. */
  latch() { this.latched.set(this.registers()); }

  read(register) { return this.latched[register]; }

  /** Sets the running time and the copy together. */
  write(register, value) {
    value &= BITS[register];
    this.latched[register] = value;
    if (register === 0) { this.seconds = value; this.cycles = 0; }
    else if (register === 1) this.minutes = value;
    else if (register === 2) this.hours = value;
    else if (register === 3) this.days = (this.days & 0x100) | value;
    else {
      this.days = ((value & 0x01) << 8) | (this.days & 0xff);
      this.halted = (value & 0x40) !== 0;
      this.overflowed = (value & 0x80) !== 0;
    }
  }
}
