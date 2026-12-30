const PATTERN_BITS = 128;
const FADE = 0.002; // seconds to reach full loudness, so that nothing clicks
const LOUD = 0.8;

/** Turns what a CHIP-8 machine plays into samples, one frame at a time. */
export class Voice {
  constructor(rate) {
    this.rate = rate;
    this.length = Math.round(rate / 60);
    this.place = 0; // in the pattern, in bits
    this.loudness = 0;
  }

  frame({ sounds, pattern, pitch }) {
    const out = new Float32Array(this.length);
    const speed = 4000 * 2 ** ((pitch - 64) / 48) / this.rate; // bits for each sample
    const fade = 1 / (FADE * this.rate);
    if (sounds && this.loudness === 0) this.place = 0;
    for (let at = 0; at < out.length; at++) {
      this.loudness = Math.min(1, Math.max(0, this.loudness + (sounds ? fade : -fade)));
      if (this.loudness === 0) break;
      out[at] = (this.average(pattern, speed) * 2 - 1) * this.loudness * LOUD;
    }
    return out;
  }

  /** How much of the next stretch of the pattern is 1. Averages keep high notes from sounding harsh. */
  average(pattern, stretch) {
    let sum = 0, rest = stretch;
    while (rest > 0) {
      const bit = Math.floor(this.place);
      const part = Math.min(rest, bit + 1 - this.place);
      if (pattern[bit >> 3] >> 7 - (bit & 7) & 1) sum += part;
      rest -= part;
      this.place = part === bit + 1 - this.place ? (bit + 1) % PATTERN_BITS : this.place + part;
    }
    return sum / stretch;
  }
}
