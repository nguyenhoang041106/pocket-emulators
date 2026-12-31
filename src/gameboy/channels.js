const NR30 = 0x1a, NR32 = 0x1c, NR43 = 0x22, WAVE = 0x30; // registers, from ff00 on
const DOWN = 0x08; // in a volume register, when this bit is off
const SHAPES = [0b10000000, 0b10000001, 0b11100001, 0b01111110]; // one wave each, from the lowest bit on

/** A volume from 0 to 15 that can go up or down by itself, at its own pace. */
class Fading {
  volume = 0;
  fadeWait = 0; // until the next change
  fades = false; // it has not come to an end yet

  startVolume(how) {
    this.volume = how >> 4;
    this.fadeWait = (how & 7) || 8;
    this.fades = true;
  }

  /** Comes 64 times in a second. */
  fade(how) {
    if (--this.fadeWait > 0) return;
    this.fadeWait = (how & 7) || 8;
    if (!this.fades || !(how & 7)) return;
    const next = this.volume + (how & DOWN ? 1 : -1);
    if (next < 0 || next > 15) this.fades = false;
    else this.volume = next;
  }

  /** The game has written to the volume register of a channel that plays, which the original does not take well. */
  disturb(old, how) {
    if (!(old & 7) && this.fades) this.volume++;
    else if (!(old & DOWN)) this.volume += 2;
    if ((old ^ how) & DOWN) this.volume = 16 - this.volume;
    this.volume &= 15;
  }
}

/** A square wave. `first` is its first register: shape, volume, and two for the pitch follow. */
export class Square extends Fading {
  wait = 0; // dots until the next eighth of the wave
  place = 0; // which eighth it is
  isUp = false; // what it plays until the next eighth, whatever is written meanwhile

  constructor(registers, first) {
    super();
    this.r = registers;
    this.first = first;
  }

  /** The sound was switched off, which is the only thing that begins the wave anew. */
  reset() {
    this.place = 0;
    this.isUp = false;
  }

  period() { return (2048 - (this.r[this.first + 2] | ((this.r[this.first + 3] & 7) << 8))) * 4; }

  /** The first eighth begins a little late, less so when the channel was playing already. */
  start(wasOn) {
    this.startVolume(this.r[this.first + 1]);
    this.wait = this.period() + (wasOn ? 8 : 12);
  }

  /** Some dots pass. Hands back whether it plays something else now. */
  run(dots) {
    this.wait -= dots;
    if (this.wait > 0) return false;
    this.wait += this.period();
    this.place = (this.place + 1) & 7;
    const wasUp = this.isUp;
    this.isUp = ((SHAPES[this.r[this.first] >> 6] >> this.place) & 1) !== 0;
    return this.isUp !== wasUp;
  }

  get level() { return this.isUp ? this.volume : 0; }
}

/** A wave of 32 steps that the game has written to the memory from ff30 on. */
export class Wave {
  wait = 0; // dots until the next step
  place = 0; // which step it is
  step = 0; // the step itself, from 0 to 15
  isFresh = false; // it was read in this very cycle

  constructor(registers) { this.r = registers; }

  period() { return (2048 - (this.r[NR30 + 3] | ((this.r[NR30 + 4] & 7) << 8))) * 2; }

  /** The memory is only read for the next step, so the first one is whatever was played before. */
  start() {
    this.wait = this.period() + 6;
    this.place = 0;
  }

  run(dots) {
    this.isFresh = false;
    this.wait -= dots;
    if (this.wait > 0) return false;
    while (this.wait <= 0) {
      this.wait += this.period();
      this.place = (this.place + 1) & 31;
    }
    const byte = this.r[WAVE + (this.place >> 1)], { step } = this;
    this.step = this.place & 1 ? byte & 15 : byte >> 4;
    this.isFresh = true;
    return this.step !== step;
  }

  get level() {
    const loudness = (this.r[NR32] >> 5) & 3;
    return loudness ? this.step >> (loudness - 1) : 0;
  }
}

/** Noise: bits that look like chance, each made from two that came before. */
export class Noise extends Fading {
  wait = 0; // dots until the next bit
  bits = 0;

  constructor(registers) {
    super();
    this.r = registers;
  }

  period() {
    const how = this.r[NR43];
    return ((how & 7) * 16 || 8) << (how >> 4);
  }

  start() {
    this.startVolume(this.r[NR43 - 1]);
    this.wait = this.period() + 4;
    this.bits = 0;
  }

  run(dots) {
    this.wait -= dots;
    if (this.wait > 0) return false;
    this.wait += this.period();
    const how = this.r[NR43];
    if (how >> 4 >= 14) return false;
    const next = ~(this.bits ^ (this.bits >> 1)) & 1, last = this.bits & 1;
    this.bits = (this.bits >> 1) | (next << 14);
    if (how & 0x08) this.bits = (this.bits & ~0x40) | (next << 6);
    return (this.bits & 1) !== last;
  }

  get level() { return this.bits & 1 ? this.volume : 0; }
}
