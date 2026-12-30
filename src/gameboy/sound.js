import { Mixer } from './mixer.js';
import { Noise, Square, Wave } from './channels.js';

const NR10 = 0x10, NR13 = 0x13, NR14 = 0x14, NR50 = 0x24, NR51 = 0x25, NR52 = 0x26, WAVE = 0x30;
const POWER = 0x80, TRIGGER = 0x80, LENGTH_ON = 0x40;
const HIGHEST = 2047;

const PACE = 1 << 12; // the bit of the divider that sets the pace: it falls 512 times in a second

// For each channel: where its length, its volume and its start are, the bits
// that must not all be 0 or it stays off, and its longest length.
const CHANNELS = [
  { length: 0x11, volume: 0x12, go: 0x14, loud: 0xf8, longest: 64 },
  { length: 0x16, volume: 0x17, go: 0x19, loud: 0xf8, longest: 64 },
  { length: 0x1b, volume: 0x1a, go: 0x1e, loud: 0x80, longest: 256 },
  { length: 0x20, volume: 0x21, go: 0x23, loud: 0xf8, longest: 64 },
];
const FADING = [0, 1, 3]; // those with a volume of their own

/**
 * The sound: what a game writes to its registers, the steps in which lengths,
 * slides and volumes go on, and which of the four channels are playing, in the
 * lower bits of ff26. What the channels play is in channels.js, and what comes
 * out for the ears in mixer.js.
 */
export class Sound {
  left = new Uint16Array(4); // what is left of each length
  step = 0; // from 0 to 7; the lengths count at the even ones, the slide at 2 and 6, the volumes at 7
  wasHigh = false; // the bit of the divider in the last cycle
  leavesOut = false; // the next step, after the sound was switched on in the second half of one

  // The slide of the first channel
  slides = false;
  pitch = 0;
  wait = 0; // until the next slide
  wentDown = false; // since the start of the channel

  constructor(registers, isColor = false) {
    this.isColor = isColor;
    this.r = registers; // the bytes from ff00 on
    this.square1 = new Square(registers, CHANNELS[0].length);
    this.square2 = new Square(registers, CHANNELS[1].length);
    this.wave = new Wave(registers);
    this.noise = new Noise(registers);
    this.channels = [this.square1, this.square2, this.wave, this.noise];
    this.mixer = new Mixer();
    this.mix();
  }

  /** One machine cycle passes, which is so many dots, and after it the divider stands at `counter`. */
  tick(counter, dots) {
    const on = this.r[NR52];
    let isNew = false;
    if (on & 1 && this.square1.run(dots)) isNew = true;
    if (on & 2 && this.square2.run(dots)) isNew = true;
    if (on & 4 && this.wave.run(dots)) isNew = true;
    if (on & 8 && this.noise.run(dots)) isNew = true;
    if (isNew) this.mix();
    this.mixer.run(dots);

    const isHigh = (counter & PACE) !== 0, falls = this.wasHigh && !isHigh;
    this.wasHigh = isHigh;
    if (!falls || !(this.r[NR52] & POWER)) return;
    if (this.leavesOut) { this.leavesOut = false; return; }
    if (!(this.step & 1)) for (let i = 0; i < 4; i++) if (this.r[CHANNELS[i].go] & LENGTH_ON) this.countLength(i);
    if ((this.step & 3) === 2) this.countSlide();
    if (this.step === 7) for (const i of FADING) if (this.isPlaying(i)) this.channels[i].fade(this.r[CHANNELS[i].volume]);
    this.step = (this.step + 1) & 7;
    this.mix();
  }

  /** The processor has written to one of the registers from ff10 to ff26, which held `old`. */
  written(offset, old) {
    this.obey(offset, old);
    this.mix();
  }

  obey(offset, old) {
    const { r } = this;
    if (offset === NR52) {
      if ((old ^ r[NR52]) & POWER) this.switchPower();
      return;
    }
    const isOn = (r[NR52] & POWER) !== 0, value = r[offset];
    if (!isOn) r[offset] = 0;
    CHANNELS.forEach((channel, i) => {
      if (offset === channel.length) { if (isOn || !this.isColor) this.left[i] = channel.longest - (value & (channel.longest - 1)); } // on the first Game Boy even while the sound is off
      else if (!isOn) return;
      else if (offset === channel.volume) this.setVolume(i, value, old);
      else if (offset === channel.go) this.go(i, value, old);
    });
    if (isOn && offset === NR10 && this.wentDown && !(value & 0x08)) this.end(0);
  }

  switchPower() {
    if (this.r[NR52] & POWER) { this.step = 0; this.leavesOut = this.wasHigh; }
    else {
      this.r.fill(0, NR10, NR52 + 1);
      this.square1.reset();
      this.square2.reset();
      this.wave.step = 0;
      if (this.isColor) this.left.fill(0);
    }
  }

  isPlaying(i) { return (this.r[NR52] & (1 << i)) !== 0; }

  setVolume(i, value, old) {
    if (!(value & CHANNELS[i].loud)) this.end(i);
    else if (this.isPlaying(i)) this.channels[i].disturb?.(old, value);
  }

  end(i) { this.r[NR52] &= ~(1 << i); }

  countLength(i) {
    if (this.left[i] > 0 && --this.left[i] === 0) this.end(i);
  }

  /** The game has written to the register that starts a channel and says whether its length counts. */
  go(i, value, old) {
    const counts = (value & LENGTH_ON) !== 0, isBetween = (this.step & 1) !== 0; // the next step does not count
    if (isBetween && counts && !(old & LENGTH_ON)) this.countLength(i);
    if (!(value & TRIGGER)) return;
    const { volume, loud, longest } = CHANNELS[i];
    if (this.left[i] === 0) this.left[i] = isBetween && counts ? longest - 1 : longest;
    const wasOn = this.isPlaying(i);
    this.r[NR52] |= 1 << i;
    this.channels[i].start(wasOn);
    if (i === 0) this.startSlide();
    if (!(this.r[volume] & loud)) this.end(i);
  }

  startSlide() {
    const { r } = this, pace = (r[NR10] >> 4) & 7, shift = r[NR10] & 7;
    this.pitch = r[NR13] | ((r[NR14] & 7) << 8);
    this.wait = pace || 8;
    this.slides = pace > 0 || shift > 0;
    this.wentDown = false;
    if (shift > 0) this.nextPitch();
  }

  countSlide() {
    const { r } = this, pace = (r[NR10] >> 4) & 7, shift = r[NR10] & 7;
    if (--this.wait > 0) return;
    this.wait = pace || 8;
    if (!this.slides || pace === 0) return;
    const pitch = this.nextPitch();
    if (pitch > HIGHEST || shift === 0) return;
    this.pitch = pitch;
    r[NR13] = pitch;
    r[NR14] = (r[NR14] & 0xf8) | (pitch >> 8);
    this.nextPitch();
  }

  /** Works out where the slide leads, and ends the channel if that is too high. */
  nextPitch() {
    const by = this.pitch >> (this.r[NR10] & 7);
    if (this.r[NR10] & 0x08) { this.wentDown = true; return this.pitch - by; }
    if (this.pitch + by > HIGHEST) this.end(0);
    return this.pitch + by;
  }

  // What can be heard

  /** What a channel is playing at this moment, from 0 to 15. */
  level(i) { return this.isPlaying(i) ? this.channels[i].level : 0; }

  /** Tells the mixer what the channels are playing now. A channel that is off still counts as long as its volume is not switched off. */
  mix() {
    const { r, mixer } = this, ears = r[NR51];
    let left = 0, right = 0;
    for (let i = 0; i < 4; i++) {
      const { volume, loud } = CHANNELS[i];
      if (!(r[volume] & loud)) continue;
      const level = 15 - 2 * this.level(i);
      if (ears & (0x10 << i)) left += level;
      if (ears & (0x01 << i)) right += level;
    }
    mixer.left = left * (((r[NR50] >> 4) & 7) + 1);
    mixer.right = right * ((r[NR50] & 7) + 1);
  }

  /** The sound since the last time, see the mixer. */
  take() { return this.mixer.take(); }

  // The memory of the wave while it plays, when nobody but the channel itself can choose a place in it

  /** The place that the processor reaches instead of the one it wanted, or -1 if it reaches none. */
  wavePlace(offset) {
    if (!this.isPlaying(2)) return offset;
    return this.isColor || this.wave.isFresh ? WAVE + (this.wave.place >> 1) : -1;
  }
}
