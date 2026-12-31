const FRAME = 154 * 456; // dots from one picture to the next
const LINE = 456;

/**
 * A Game Boy in the form that the history needs (see history.js): with steps
 * that are counted, frames, and a wish, which is the set of the buttons that
 * are held. It is taken when a frame begins.
 *
 * A frame ends when a picture is finished. While the screen is off there are no
 * pictures, and it ends by itself after about the same time.
 */
export class Run {
  time = 0; // steps since the start; one is an instruction, or a cycle in HALT
  frame = 0;
  gone = 0; // dots since the frame began
  wish = new Set();
  waited = false; // whether the last step did nothing but go on waiting

  constructor(gameboy) { this.gameboy = gameboy; }

  get atFrameStart() { return this.gone === 0; }

  /** Goes on by one step, and hands back how many dots it took. */
  step() {
    const { gameboy } = this, { bus, cpu } = gameboy, { ppu } = bus, { frames } = ppu;
    if (this.gone === 0) bus.buttons.hold(this.wish);
    const slept = cpu.halted || cpu.stopped;
    const dots = gameboy.step() * (bus.doubleSpeed ? 2 : 4);
    this.waited = slept && (cpu.halted || cpu.stopped);
    this.time += 1;
    this.gone += dots;
    if (ppu.frames !== frames || this.gone >= FRAME + LINE) {
      this.gone = 0;
      this.frame += 1;
    }
    return dots;
  }

  /** `before` is an earlier moment. Memories that are still the same are taken from there. */
  save(before) {
    const { time, frame, gone, wish, waited, gameboy } = this;
    return { time, frame, gone, wish, waited, held: { ...gameboy.bus.buttons.held }, game: gameboy.save(before?.game) };
  }
  load({ held, game, ...rest }) {
    Object.assign(this, rest);
    this.gameboy.bus.buttons.held = { ...held }; // first, or the game would see them change
    this.gameboy.load(game);
  }
}
