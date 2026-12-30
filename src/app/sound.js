import { Voice } from '../chip8/voice.js';
import { Resampler } from './resampler.js';

const AHEAD = 0.05; // seconds between now and the first sound, so that a late picture makes no gap
const MOST = 0.25; // seconds of sound that may wait
const GAME_RATE = 65536; // pairs of samples that a Game Boy makes in a second
const BEND = 0.005; // how much faster or slower its sound may be played to keep the distance; nobody hears it
const SOFT = 128; // samples in which a sound from the middle of a wave comes or goes

/** Hands the sound of the machine to the browser, one frame after the other. */
export class Sound {
  /** `create` makes the AudioContext. That works only after a click or a key. */
  constructor(create) {
    this.create = create;
    this.context = null;
    this.next = 0; // when the sound that waits ends
    this.volume = 0.5;
    this.level = null; // where the sound of a Game Boy is now, for each ear, while there is one
  }

  /** To be called when the person does something. */
  wake() {
    if (!this.context) {
      try { this.context = this.create(); } catch { return; } // then there is no sound
      this.gain = this.context.createGain();
      this.gain.connect(this.context.destination);
      this.voice = new Voice(this.context.sampleRate);
      this.setVolume(this.volume);
    }
    if (this.context.state === 'suspended') this.context.resume();
  }
  setVolume(volume) {
    this.volume = volume;
    if (this.context) this.gain.gain.value = volume ** 2; // which the ear finds more even
  }
  get isOn() { return this.context?.state === 'running'; }

  /** The frame that a CHIP-8 machine has just finished. */
  hear(machine) {
    if (!this.isOn) return;
    const { voice } = this, wasSilent = voice.loudness === 0, samples = voice.frame(machine);
    if (!wasSilent || voice.loudness > 0) this.play([samples]);
  }

  /** The sound that a Game Boy has just made, a sample for the left and one for the right ear in turn. */
  stream(pairs) {
    if (!this.isOn) return;
    const isNew = this.level === null, late = this.next - this.context.currentTime - AHEAD;
    if (isNew) this.resampler = new Resampler(GAME_RATE, this.context.sampleRate);
    const ears = this.resampler.push(pairs, isNew ? 1 : 1 + Math.max(-BEND, Math.min(BEND, late / 4)));
    const [{ length }] = ears;
    if (!length) return;
    if (isNew) for (const ear of ears) for (let i = 0; i < Math.min(SOFT, length); i++) ear[i] *= i / SOFT;
    this.level = ears.map((ear) => ear[length - 1]);
    this.play(ears);
  }

  /** Lets a sound end that would otherwise be cut off. */
  rest() {
    if (!this.isOn) return;
    if (this.level) this.play(this.level.map((level) => Float32Array.from({ length: SOFT }, (_, i) => level * (1 - (i + 1) / SOFT))));
    this.level = null;
    this.hear({ sounds: false, pattern: new Uint8Array(16), pitch: 64 });
  }

  /** Puts samples behind those that wait, for both ears together or for each of them. */
  play(ears) {
    const { context } = this, { currentTime: now, sampleRate } = context;
    if (this.next < now) this.next = Math.ceil((now + AHEAD) * sampleRate) / sampleRate;
    if (this.next > now + MOST) return; // the picture runs faster than the sound
    const buffer = context.createBuffer(ears.length, ears[0].length, sampleRate);
    ears.forEach((samples, ear) => buffer.copyToChannel(samples, ear));
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.gain);
    source.start(this.next);
    this.next += buffer.duration;
  }
}
