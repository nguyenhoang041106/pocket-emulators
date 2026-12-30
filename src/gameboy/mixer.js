const DOTS = 64; // for each pair of samples, which makes 65536 pairs in a second
const MOST = 8192; // pairs that are kept until somebody takes them
const KEEPS = 0.999958 ** DOTS; // how much of an even level is left after that time, as on the original

const LOUDEST = 4 * 15 * 8; // four channels at their loudest, with the volume of the whole

/**
 * Makes samples for the left and the right ear out of what the channels play.
 *
 * Every sample is the average over its time, so that very high tones do not
 * sound harsh. An even level fades away, which a loudspeaker cannot play anyway.
 */
export class Mixer {
  left = 0; // what is played at this moment, up to LOUDEST in both directions
  right = 0;
  leftSum = 0; // since the last sample
  rightSum = 0;
  dots = 0;
  leftEven = 0; // the even level that is taken away
  rightEven = 0;
  samples = new Float32Array(2 * MOST);
  count = 0;

  run(dots) {
    this.leftSum += this.left * dots;
    this.rightSum += this.right * dots;
    this.dots += dots;
    if (this.dots === DOTS) this.finishSample();
  }

  finishSample() {
    const left = this.leftSum / (DOTS * LOUDEST), right = this.rightSum / (DOTS * LOUDEST);
    this.leftSum = this.rightSum = this.dots = 0;
    if (this.count < this.samples.length) {
      this.samples[this.count++] = left - this.leftEven;
      this.samples[this.count++] = right - this.rightEven;
    }
    this.leftEven = left - (left - this.leftEven) * KEEPS;
    this.rightEven = right - (right - this.rightEven) * KEEPS;
  }

  /** Hands out the samples since the last time, one for the left and one for the right ear in turn. */
  take() {
    const samples = this.samples.slice(0, this.count);
    this.count = 0;
    return samples;
  }
}
