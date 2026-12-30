const DOTS = 4194304 / 1000; // of the picture, in a millisecond
const MOST = 100; // milliseconds to catch up at once
const FAST = 8;
const BUSY = 12; // milliseconds of work for one picture of the page, so that the browser stays quick
const AT_ONCE = 8000; // dots between two looks at the clock

const hex = (value, digits) => value.toString(16).toUpperCase().padStart(digits, '0');

/** Runs a Game Boy as fast as the clock on the wall, or faster, and lets it be stopped. */
export class GamePlayer {
  /** `heard` is called after each piece of the game, with the machine and whether it went fast. */
  constructor(gameboy, { heard = () => {}, clock = () => performance.now() } = {}) {
    this.machine = gameboy;
    this.heard = heard;
    this.clock = clock;
    this.playing = true;
    this.fast = false;
    this.owed = 0; // dots; less than none if the last instruction ran over the end
  }

  play() { this.playing = true; }
  pause() { this.playing = false; }

  /** Lets some milliseconds go by. */
  tick(ms) {
    if (!this.playing) return;
    const { machine } = this, start = this.clock();
    this.owed += Math.min(ms, MOST) * DOTS * (this.fast ? FAST : 1);
    while (this.owed > 0) {
      this.run(Math.min(this.owed, AT_ONCE));
      if (machine.cpu.locked) { this.pause(); this.owed = 0; }
      if (this.owed > 0 && this.clock() - start >= BUSY) this.owed = 0;
    }
    this.heard(machine, this.fast);
  }
  run(dots) {
    const { machine } = this, { bus, cpu } = machine;
    while (dots > 0 && !cpu.locked) {
      const passed = machine.step() * (bus.doubleSpeed ? 2 : 4);
      dots -= passed;
      this.owed -= passed;
    }
  }

  /** What has stopped the machine for good, or nothing. */
  get problem() {
    const { cpu, bus } = this.machine;
    if (!cpu.locked) return '';
    const at = (cpu.r.pc - 1) & 0xffff;
    return `The game has run into ${hex(bus.peek(at), 2)} at ${hex(at, 4)}, which is no instruction, so it has stopped.`;
  }

  /** The buttons that are pressed now. */
  hold(buttons) {
    for (const button of ['up', 'down', 'left', 'right', 'a', 'b', 'select', 'start']) {
      if (buttons.has(button)) this.machine.press(button); else this.machine.release(button);
    }
  }
}
