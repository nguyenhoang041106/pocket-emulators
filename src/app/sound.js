import { Voice } from '../chip8/voice.js';

const AHEAD = 0.05; // seconds between now and the first sound, so that a late picture makes no gap
const MOST = 0.15; // seconds of sound that may wait

/** Hands the sound of the machine to the browser, one frame after the other. */
export class Sound {
  /** `create` makes the AudioContext. That works only after a click or a key. */
  constructor(create) {
    this.create = create;
    this.context = null;
    this.next = 0; // when the sound that waits ends
    this.volume = 0.5;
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

  /** The frame that the machine has just finished. */
  hear(machine) {
    const { context, voice } = this;
    if (!context || context.state !== 'running') return;
    const wasSilent = voice.loudness === 0, samples = voice.frame(machine), now = context.currentTime;
    if (wasSilent && voice.loudness === 0) return;
    if (this.next < now) this.next = now + AHEAD;
    if (this.next > now + MOST) return; // the picture runs faster than the sound
    const buffer = context.createBuffer(1, samples.length, context.sampleRate);
    buffer.copyToChannel(samples, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.gain);
    source.start(this.next);
    this.next += buffer.duration;
  }
  /** Lets a note end that would otherwise be cut off. */
  rest() { this.hear({ sounds: false, pattern: new Uint8Array(16), pitch: 64 }); }
}
