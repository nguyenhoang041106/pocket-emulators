const HALF = 16; // samples on each side that count for a new one
const PLACES = 256; // between two samples, for which the shares are worked out

/**
 * Changes sound for two ears from one number of samples in a second to another.
 *
 * Every new sample is a mixture of the 32 old ones around its place. Their shares
 * follow the wave sin(x)/x, which fades out to both sides, and which keeps all
 * tones that the new rate can hold and drops the others.
 */
export class Resampler {
  constructor(from, to) {
    this.step = from / to; // old samples for each new one
    this.shares = makeShares(Math.min(1, to / from) * 0.92);
    this.waiting = new Float32Array(4 * HALF); // pairs that are still needed, at first silence
    this.at = HALF; // place of the next new sample among them
  }

  /** Takes pairs of old samples and hands out new ones, for the left and the right ear. With `pace` 1.01 it takes one more in a hundred for them. */
  push(pairs, pace = 1) {
    const all = new Float32Array(this.waiting.length + pairs.length);
    all.set(this.waiting);
    all.set(pairs, this.waiting.length);
    const end = all.length / 2 - HALF, step = this.step * pace, { shares } = this;
    const count = Math.max(0, Math.ceil((end - this.at) / step));
    const left = new Float32Array(count), right = new Float32Array(count);
    let { at } = this;
    for (let i = 0; i < count; i++, at += step) {
      const whole = Math.floor(at), place = (at - whole) * PLACES, row = Math.floor(place), part = place - row;
      let from = row * 2 * HALF, a = 0, b = 0;
      for (let pair = 2 * (whole - HALF + 1), stop = pair + 4 * HALF; pair < stop; pair += 2, from++) {
        const share = shares[from] + (shares[from + 2 * HALF] - shares[from]) * part;
        a += all[pair] * share;
        b += all[pair + 1] * share;
      }
      left[i] = a;
      right[i] = b;
    }
    const done = Math.floor(at) - HALF;
    this.waiting = all.slice(2 * done);
    this.at = at - done;
    return [left, right];
  }
}

/** The shares of 32 samples, for each place between the two in the middle. `width` is the part of all tones that stays. */
function makeShares(width) {
  const shares = new Float64Array((PLACES + 1) * 2 * HALF);
  for (let place = 0; place <= PLACES; place++) {
    const row = shares.subarray(place * 2 * HALF, (place + 1) * 2 * HALF);
    for (let i = 0; i < row.length; i++) {
      const x = i - HALF + 1 - place / PLACES, wave = Math.PI * x * width, fade = Math.PI * x / HALF;
      row[i] = (wave ? Math.sin(wave) / wave : 1) * (0.42 + 0.5 * Math.cos(fade) + 0.08 * Math.cos(2 * fade));
    }
    const sum = row.reduce((all, one) => all + one, 0);
    for (let i = 0; i < row.length; i++) row[i] /= sum;
  }
  return shares;
}
