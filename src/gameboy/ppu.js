const LCDC = 0x40, STAT = 0x41, SCY = 0x42, SCX = 0x43, LY = 0x44, LYC = 0x45;
const BGP = 0x47, OBP0 = 0x48, OBP1 = 0x49, WY = 0x4a, WX = 0x4b;
const REQUESTS = 0x0f; // the interrupts that wait, among the registers

const LINE_DOTS = 456, LINES = 154, WIDTH = 160, HEIGHT = 144;
const SCAN = 2, DRAW = 3, REST = 0, PAUSE = 1; // the modes, by their numbers in STAT
const MOST_OBJECTS = 10; // on one line

/**
 * The part that draws the picture (its name on the chip is PPU).
 *
 * It draws one dot at a time and looks at the registers for each, so a game may
 * change them in the middle of a line. A line has 456 dots, four for every
 * machine cycle: first the sprites of the line are looked up, then the line is
 * drawn, and the rest is a break. How long the drawing takes depends on the
 * scrolling, the window and the sprites, as described in Pan Docs.
 */
export class Ppu {
  screen = new Uint8Array(WIDTH * HEIGHT); // the last finished picture: a shade from 0 (white) to 3 for each dot
  frames = 0; // finished pictures so far

  // The start-up program ends a little before the first line.
  mode = PAUSE;
  line = 153;
  dot = LINE_DOTS - 60;

  next = new Uint8Array(WIDTH * HEIGHT); // the picture being drawn
  hidden = false; // the first picture after switching on is not shown
  starting = false; // whether this is the beginning of its first line
  reason = false; // whether something asks for the STAT interrupt; only a change to true counts

  // The line being drawn
  drawn = 0; // dots spent on drawing since the beginning, for the tests
  x = 0;
  wait = 0; // dots until the next one can be drawn
  shift = 0; // the part of the horizontal scrolling that is less than a tile
  column = 0; // the tile being drawn, counted from the left
  place = 0; // the dot in it, from 0 to 7; 8 means that the next tile is needed
  low = 0; // its row, as two bytes
  high = 0;

  windowReached = false; // the line WY has come in this picture
  inWindow = false;
  windowLine = -1; // counts only the lines that show the window

  objects = []; // numbers of the sprites on this line, from left to right
  scanned = 0;
  objectsDone = 0;
  objectTile = null; // the background tile behind the last sprite
  objectColor = new Uint8Array(WIDTH);
  objectFlags = new Uint8Array(WIDTH);

  constructor(vram, oam, registers) {
    this.vram = vram;
    this.oam = oam;
    this.r = registers; // the bytes from ff00 on
  }

  /** One machine cycle passes. `oamBusy` says that a copy keeps the sprites from being read. */
  tick(oamBusy) {
    if (!(this.r[LCDC] & 0x80)) return;
    this.dot += 4;
    if (this.mode === SCAN) {
      this.scan(oamBusy);
      if (this.dot === 80) this.beginDrawing();
    } else if (this.mode === DRAW) {
      for (let i = 0; i < 4 && this.mode === DRAW; i++) this.drawDot();
    } else if (this.starting && this.dot === 80) {
      this.starting = false;
      this.beginDrawing();
    } else if (this.dot === LINE_DOTS) {
      this.beginLine(this.line + 1);
    } else if (this.line === LINES - 1 && this.dot === 4) {
      this.setLy(0);
    }
  }

  // The timing

  beginLine(line) {
    this.line = line % LINES;
    this.dot = 0;
    if (this.line === HEIGHT) this.finishPicture();
    this.mode = this.line < HEIGHT ? SCAN : PAUSE;
    this.setLy(this.line);
    if (this.mode === PAUSE) return;
    if (this.r[WY] === this.line) this.windowReached = true;
    this.objects = [];
    this.scanned = 0;
  }

  finishPicture() {
    if (!this.hidden) this.screen.set(this.next);
    this.hidden = false;
    this.frames++;
    this.windowReached = false;
    this.windowLine = -1;
    this.r[REQUESTS] |= 0x01;
  }

  setLy(line) {
    this.r[LY] = line;
    this.updateStat();
  }

  setMode(mode) {
    this.mode = mode;
    this.updateStat();
  }

  /** Brings the lower bits of STAT up to date and asks for the interrupt if one of the chosen reasons is new. */
  updateStat(chosen = this.r[STAT]) {
    const same = this.r[LY] === this.r[LYC];
    this.r[STAT] = (this.r[STAT] & 0xf8) | (same ? 0x04 : 0) | this.mode;
    const reason = (same && (chosen & 0x40) !== 0) || (this.mode !== DRAW && (chosen & (0x08 << this.mode)) !== 0)
      || (this.line === HEIGHT && this.dot === 0 && (chosen & 0x20) !== 0); // the pause begins as if it had sprites too
    if (reason && !this.reason) this.r[REQUESTS] |= 0x02;
    this.reason = reason;
  }

  /** The processor has written to one of the registers from ff40 to ff45, which held `old`. */
  written(offset, old) {
    if (offset === LCDC) {
      if ((old ^ this.r[LCDC]) & 0x80) this.restart();
    } else if (this.r[LCDC] & 0x80) {
      if (offset === STAT) this.updateStat(0xff); // a fault of the original Game Boy: all are chosen for a moment
      if (offset === STAT || offset === LYC) this.updateStat();
    }
  }

  /** The screen was switched on or off. */
  restart() {
    this.windowReached = false;
    this.windowLine = -1;
    this.reason = false;
    this.hidden = true;
    this.starting = (this.r[LCDC] & 0x80) !== 0;
    if (this.starting) {
      // The first line is a little shorter, and its sprites are not looked up.
      this.line = 0;
      this.dot = 4;
      this.windowReached = this.r[WY] === 0;
      this.objects = [];
      this.setMode(REST);
    } else {
      this.screen.fill(0);
      this.mode = this.line = this.dot = 0;
      this.r[LY] = 0;
      this.r[STAT] &= 0xfc;
    }
  }

  // The sprites of a line

  /** Looks at two of the 40 sprites. */
  scan(oamBusy) {
    const height = this.objectHeight();
    for (let i = 0; i < 2; i++, this.scanned++) {
      const row = this.line + 16 - this.oam[this.scanned * 4];
      if (!oamBusy && row >= 0 && row < height && this.objects.length < MOST_OBJECTS) this.objects.push(this.scanned);
    }
  }

  objectHeight() { return this.r[LCDC] & 0x04 ? 16 : 8; }

  /** Reads a sprite, keeps what is not covered by those further left, and hands back the dots that it takes. */
  fetchObject(index) {
    const { oam, vram } = this;
    const [y, x, number, flags] = [oam[index * 4], oam[index * 4 + 1], oam[index * 4 + 2], oam[index * 4 + 3]];
    const height = this.objectHeight();
    let row = (this.line + 16 - y) & (height - 1);
    if (flags & 0x40) row = height - 1 - row;
    const tile = height === 16 ? number & 0xfe : number;
    const low = vram[tile * 16 + row * 2], high = vram[tile * 16 + row * 2 + 1];
    for (let i = 0; i < 8; i++) {
      const at = x - 8 + i, bit = flags & 0x20 ? i : 7 - i;
      const color = ((low >> bit) & 1) | (((high >> bit) & 1) << 1);
      if (at < 0 || at >= WIDTH || !color || this.objectColor[at]) continue;
      this.objectColor[at] = color;
      this.objectFlags[at] = flags;
    }

    // The background has to be fetched up to the sprite first, which takes longer near the left of a tile.
    const behind = this.column * 8 + this.place + x - 8 - this.x + (this.inWindow ? 0x1000 : 0);
    const newTile = behind >> 3 !== this.objectTile;
    this.objectTile = behind >> 3;
    if (x === 0) return 11;
    return 6 + (newTile ? Math.max(0, 5 - (behind & 7)) : 0);
  }

  // Drawing a line

  beginDrawing() {
    this.setMode(DRAW);
    const { oam } = this;
    this.objects.sort((a, b) => oam[a * 4 + 1] - oam[b * 4 + 1]); // of two at the same place the first stays first
    this.objectsDone = 0;
    this.objectTile = null;
    this.objectColor.fill(0);
    this.x = 0;
    this.inWindow = false;
    this.shift = this.r[SCX] & 7;
    this.wait = 12 + this.shift;
    this.column = 0;
    this.place = this.shift;
    this.fetchTile();
  }

  drawDot() {
    this.drawn++;
    if (this.wait === 0) this.beforeDot();
    if (this.wait > 0) { this.wait--; return; }
    this.next[this.line * WIDTH + this.x] = this.shade();
    this.place++;
    this.x++;
    if (this.x === WIDTH) this.setMode(REST);
  }

  /** What has to happen before the dot at x can be drawn. */
  beforeDot() {
    const { r } = this;
    if (this.place === 8) {
      this.column++;
      this.place = 0;
      if (this.inWindow && !(r[LCDC] & 0x20)) this.leaveWindow();
      this.fetchTile();
    }
    if (this.windowReached && !this.inWindow && (r[LCDC] & 0x20) && this.windowBegins()) this.enterWindow();
    if (!(r[LCDC] & 0x02)) return;
    while (this.wait === 0 && this.objectsDone < this.objects.length) {
      const index = this.objects[this.objectsDone], x = this.oam[index * 4 + 1];
      if (x > this.x + 8) return;
      this.objectsDone++;
      this.wait += this.fetchObject(index);
    }
  }

  windowBegins() { return this.x === 0 ? this.r[WX] <= 7 : this.r[WX] === this.x + 7; }

  enterWindow() {
    this.inWindow = true;
    this.windowLine++;
    this.wait += 6;
    const skipped = this.x === 0 ? 7 - this.r[WX] + (this.r[WX] === 0 ? this.shift : 0) : 0;
    this.column = skipped >> 3;
    this.place = skipped & 7;
    this.fetchTile();
  }

  leaveWindow() {
    this.inWindow = false;
    this.column = (this.x + this.shift) >> 3;
    this.place = (this.x + this.shift) & 7;
  }

  fetchTile() {
    const { r, vram } = this, lcdc = r[LCDC];
    const line = this.inWindow ? this.windowLine : (this.line + r[SCY]) & 0xff;
    const column = this.inWindow ? this.column : (this.column + (r[SCX] >> 3)) & 31;
    const map = lcdc & (this.inWindow ? 0x40 : 0x08) ? 0x1c00 : 0x1800;
    const number = vram[map + (line >> 3) * 32 + column];
    const tile = lcdc & 0x10 || number >= 0x80 ? number : 0x100 + number;
    this.low = vram[tile * 16 + (line & 7) * 2];
    this.high = vram[tile * 16 + (line & 7) * 2 + 1];
  }

  /** The shade of the dot at x, from the background or a sprite. */
  shade() {
    const { r, x } = this, bit = 7 - this.place;
    const color = r[LCDC] & 0x01 ? ((this.low >> bit) & 1) | (((this.high >> bit) & 1) << 1) : 0;
    const object = r[LCDC] & 0x02 ? this.objectColor[x] : 0, flags = this.objectFlags[x];
    if (object && !(flags & 0x80 && color)) return (r[flags & 0x10 ? OBP1 : OBP0] >> (object * 2)) & 3;
    return (r[BGP] >> (color * 2)) & 3;
  }
}
