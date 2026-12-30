const HDMA1 = 0x51, HDMA2 = 0x52, HDMA3 = 0x53, HDMA5 = 0x55; // registers, from ff00 on
const BLOCK = 16;

/**
 * The Game Boy Color can fill the memory of the screen by itself, in blocks of 16
 * bytes (its names are GDMA and HDMA): all at once, or one in the break after each
 * line. The processor is held up meanwhile.
 */
export class BlockCopy {
  from = 0;
  to = 0;
  left = 0; // blocks
  inBreaks = false; // a copy goes on after each line
  due = false; // one of its blocks is to be moved now

  constructor(bus) {
    this.bus = bus;
    this.r = bus.io.values; // the bytes from ff00 on
  }

  /** The processor has written to one of the registers from ff51 to ff54, which say where the copy comes from and goes to. */
  aim(offset, value) {
    if (offset === HDMA1) this.from = (value << 8) | (this.from & 0xff);
    else if (offset === HDMA2) this.from = (this.from & 0xff00) | (value & 0xf0);
    else if (offset === HDMA3) this.to = ((value & 0x1f) << 8) | (this.to & 0xff);
    else this.to = (this.to & 0x1f00) | (value & 0xf0);
  }

  /** The processor has written to ff55. */
  start(value) {
    const { r, bus } = this;
    if (this.inBreaks && !(value & 0x80)) { // stops it
      this.inBreaks = this.due = false;
      r[HDMA5] = 0x80 | (this.left - 1);
      return;
    }
    this.left = (value & 0x7f) + 1;
    this.inBreaks = (value & 0x80) !== 0;
    r[HDMA5] = this.left - 1;
    if (this.inBreaks) this.due = bus.ppu.mode === 0; // also while the screen is off
    else this.run(this.left);
  }

  /** Moves some blocks while the processor waits: two bytes in the time of four dots, and a cycle more at the end. */
  run(blocks) {
    const { bus } = this, atOnce = bus.doubleSpeed ? 1 : 2;
    this.due = false;
    for (let i = 0; i < blocks * BLOCK; i += atOnce) {
      for (let k = 0; k < atOnce; k++) this.move();
      bus.pass();
    }
    bus.pass();
    this.left -= blocks;
    if (this.left === 0) this.inBreaks = false;
    this.r[HDMA5] = (this.left - 1) & 0xff;
  }

  move() {
    const { bus, from, to } = this;
    const isOutOfReach = (from & 0xe000) === 0x8000 || from >= 0xfe00;
    // While a line is drawn the memory cannot be reached, and the byte is lost.
    if (bus.ppu.mode !== 3) bus.vram[bus.screenBank | to] = isOutOfReach ? 0xff : bus.peek(from);
    this.from = (from + 1) & 0xffff;
    this.to = (to + 1) & 0x1fff;
  }
}
