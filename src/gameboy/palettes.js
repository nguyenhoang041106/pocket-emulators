const DATA = 1; // each of the two kinds has an index at an even place and the byte there at the next one
const BCPS = 0x68, OCPS = 0x6a;

/**
 * The colours of a Game Boy Color: eight palettes of four for the background and
 * as many for the sprites. A game writes them byte by byte through an index that
 * can go on by itself. The highest bit of a colour is kept but means nothing.
 */
export class Palettes {
  background = new Uint16Array(32).fill(0x7fff);
  objects = new Uint16Array(32);

  constructor(registers) {
    this.r = registers; // the bytes from ff00 on
    this.show(BCPS);
    this.show(OCPS);
  }

  colorsOf(offset) { return offset < OCPS ? this.background : this.objects; }

  /** The processor has written to one of the four registers. */
  written(offset, value) {
    const isData = (offset & DATA) !== 0, index = offset & ~DATA, at = this.r[index] & 0x3f;
    if (isData) {
      const colors = this.colorsOf(index), color = colors[at >> 1];
      colors[at >> 1] = at & 1 ? (value << 8) | (color & 0xff) : (color & 0xff00) | value;
      this.next(offset);
    }
    this.show(index);
  }

  /** The index goes on after a write, even after one that came at the wrong moment. */
  next(offset) {
    const index = offset & ~DATA, value = this.r[index];
    if (value & 0x80) this.r[index] = 0x80 | ((value + 1) & 0x3f);
    this.show(index);
  }

  /** Puts the byte that the index points to where the game can read it. */
  show(index) {
    const at = this.r[index] & 0x3f, color = this.colorsOf(index)[at >> 1];
    this.r[index + DATA] = at & 1 ? color >> 8 : color & 0xff;
  }
}
