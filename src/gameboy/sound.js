const NR10 = 0x10, NR13 = 0x13, NR14 = 0x14, NR52 = 0x26;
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

/**
 * The sound, without any sound. All that is left of it is what a game can see:
 * which of the four channels are still playing, in the lower bits of ff26. Some
 * games wait there for the end of a tone, and would wait for ever.
 */
export class Sound {
  left = new Uint16Array(4); // what is left of each length
  step = 0; // from 0 to 7; the lengths count at the even ones, the slide at 2 and 6
  wasHigh = false; // the bit of the divider in the last cycle
  leavesOut = false; // the next step, after the sound was switched on in the second half of one

  // The slide of the first channel
  slides = false;
  pitch = 0;
  wait = 0; // until the next slide
  wentDown = false; // since the start of the channel

  constructor(registers) {
    this.r = registers; // the bytes from ff00 on
  }

  /** One machine cycle passes, after which the divider stands at `counter`. */
  tick(counter) {
    const isHigh = (counter & PACE) !== 0, falls = this.wasHigh && !isHigh;
    this.wasHigh = isHigh;
    if (!falls || !(this.r[NR52] & POWER)) return;
    if (this.leavesOut) { this.leavesOut = false; return; }
    if (!(this.step & 1)) for (let i = 0; i < 4; i++) if (this.r[CHANNELS[i].go] & LENGTH_ON) this.countLength(i);
    if ((this.step & 3) === 2) this.countSlide();
    this.step = (this.step + 1) & 7;
  }

  /** The processor has written to one of the registers from ff10 to ff26, which held `old`. */
  written(offset, old) {
    const { r } = this;
    if (offset === NR52) {
      if ((old ^ r[NR52]) & POWER) this.switchPower();
      return;
    }
    const isOn = (r[NR52] & POWER) !== 0, value = r[offset];
    if (!isOn) r[offset] = 0;
    CHANNELS.forEach((channel, i) => {
      if (offset === channel.length) this.left[i] = channel.longest - (value & (channel.longest - 1)); // even while the sound is off
      else if (!isOn) return;
      else if (offset === channel.volume && !(value & channel.loud)) this.end(i);
      else if (offset === channel.go) this.go(i, value, old);
    });
    if (isOn && offset === NR10 && this.wentDown && !(value & 0x08)) this.end(0);
  }

  switchPower() {
    if (this.r[NR52] & POWER) { this.step = 0; this.leavesOut = this.wasHigh; }
    else this.r.fill(0, NR10, NR52 + 1);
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
    this.r[NR52] |= 1 << i;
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
    r[NR13] = pitch; // its lower half; the game sets the upper one whenever it starts the channel
    this.nextPitch();
  }

  /** Works out where the slide leads, and ends the channel if that is too high. */
  nextPitch() {
    const by = this.pitch >> (this.r[NR10] & 7);
    if (this.r[NR10] & 0x08) { this.wentDown = true; return this.pitch - by; }
    if (this.pitch + by > HIGHEST) this.end(0);
    return this.pitch + by;
  }
}
