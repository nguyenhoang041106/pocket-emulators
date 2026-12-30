import { LARGE, LARGE_AT, SMALL, SMALL_AT } from './font.js';
import { LEVELS, MACHINES } from './machines.js';

export const START = 0x200; // where programs are loaded and begin
export const WIDTH = 128;
export const HEIGHT = 64;
const ALL_KEYS = 0xffff;

/** What a moment consists of, besides the memories. */
const VALUES = ['pc', 'i', 'sp', 'delay', 'sound', 'pitch', 'planes', 'hires', 'held', 'waiting', 'awaited', 'asked',
  'drawReady', 'random', 'left', 'frame', 'time', 'problem', 'ended'];
const MEMORIES = ['memory', 'v', 'stack', 'flags', 'pattern', 'display'];

export const hex = (value, digits = 4) => value.toString(16).toUpperCase().padStart(digits, '0');

/**
 * One of the CHIP-8 machines with a program in it.
 *
 * Time goes by in steps of one instruction, and `speed` steps make a frame of a
 * 60th of a second. The keys and the speed are taken from `wish` when a frame
 * begins and never in between. So the same program with the same wishes always
 * does the same, down to the random numbers, which come from `seed`.
 *
 * The picture always has 128 by 64 dots. In the small size a program draws dots
 * of two by two. A dot is 0 to 3: one bit for each of the two planes.
 */
export class Chip8 {
  constructor(rom, { machine = 'chip8', quirks = {}, speed, seed = 1, flags = [] } = {}) {
    const kind = MACHINES[machine];
    if (!rom.length) throw new Error('This program is empty.');
    if (rom.length > kind.memory - START) {
      throw new Error(`This program is too large for the ${kind.name}: it has ${rom.length} bytes, and there is room for ${kind.memory - START}.`);
    }
    this.machine = machine;
    this.kind = kind;
    this.quirks = { ...kind.quirks, ...quirks };
    this.level = kind.level;
    this.wish = { keys: 0, speed: speed ?? kind.speed };

    this.memory = new Uint8Array(kind.memory);
    this.memory.set(SMALL, SMALL_AT);
    this.memory.set(LARGE, LARGE_AT);
    this.memory.set(rom, START);
    this.last = kind.memory - 1;
    this.v = new Uint8Array(16);
    this.stack = new Uint16Array(kind.stack);
    this.flags = Uint8Array.from({ length: 16 }, (_, at) => flags[at] ?? 0); // registers that outlive the program
    this.flagsChanged = false;
    this.pattern = new Uint8Array(16).fill(0xf0);
    this.display = new Uint8Array(WIDTH * HEIGHT);

    this.pc = START;
    this.i = 0;
    this.sp = 0;
    this.delay = 0;
    this.sound = 0;
    this.pitch = 64;
    this.planes = 1;
    this.hires = false;
    this.held = 0; // the keys, one bit for each
    this.waiting = false; // for a key
    this.awaited = -1; // the key that has to be let go
    this.asked = 0; // the keys the program has asked about so far
    this.drawReady = false; // whether the wait for the picture is over
    this.random = seed | 0 || 1;
    this.left = 0; // steps until the frame ends
    this.frame = 0;
    this.time = 0; // steps since the start
    this.problem = '';
    this.ended = false;
  }

  get atFrameStart() { return this.left === 0; }
  get stopped() { return this.ended || this.problem !== ''; }
  /** The original was too slow to make a sound of length 1. */
  get sounds() { return this.sound > (this.level === LEVELS.chip8 ? 1 : 0); }

  /** Goes on to the end of the frame. */
  runFrame() {
    do this.step(); while (this.left > 0);
  }

  step() {
    if (this.left === 0) this.beginFrame();
    this.time += 1;
    if (this.stopped || this.waiting) this.left = 1;
    else this.execute();
    this.left -= 1;
    if (this.left === 0) this.frame += 1;
  }

  beginFrame() {
    const { keys, speed } = this.wish;
    const pressed = keys & ~this.held;
    this.held = keys;
    this.left = Math.max(1, speed);
    if (this.delay > 0) this.delay -= 1;
    if (this.sound > 0) this.sound -= 1;
    if (!this.waiting) return;
    if (this.awaited < 0) {
      if (pressed) this.awaited = 31 - Math.clz32(pressed & -pressed);
    } else if (!(keys >> this.awaited & 1)) {
      this.v[this.memory[this.pc] & 15] = this.awaited;
      this.waiting = false;
      this.awaited = -1;
      this.pc += 2;
    }
  }

  stop(problem) {
    this.problem = problem;
    this.sound = 0;
  }
  word(at) { return this.memory[at & this.last] << 8 | this.memory[at + 1 & this.last]; }

  execute() {
    const { pc, v, quirks } = this;
    if (pc >= this.last) { this.stop('The program ran past the end of the memory.'); return; }
    const word = this.word(pc);
    const x = word >> 8 & 15, y = word >> 4 & 15, n = word & 15, byte = word & 0xff, address = word & 0xfff;
    this.pc = pc + 2;
    let known = true;
    switch (word >> 12) {
      case 0x0: known = this.system(word); break;
      case 0x1: this.pc = address; break;
      case 0x2:
        if (this.sp === this.stack.length) { this.pc = pc; this.stop(`Too many calls inside each other at ${hex(pc)}. The machine can remember ${this.stack.length}.`); return; }
        this.stack[this.sp++] = this.pc;
        this.pc = address;
        break;
      case 0x3: this.skipIf(v[x] === byte); break;
      case 0x4: this.skipIf(v[x] !== byte); break;
      case 0x5:
        if (n === 0) this.skipIf(v[x] === v[y]);
        else if (this.level === LEVELS.xochip && (n === 2 || n === 3)) this.range(x, y, n === 2);
        else known = false;
        break;
      case 0x6: v[x] = byte; break;
      case 0x7: v[x] += byte; break;
      case 0x8: known = this.calculate(x, y, n); break;
      case 0x9: if (n === 0) this.skipIf(v[x] !== v[y]); else known = false; break;
      case 0xa: this.i = address; break;
      case 0xb: this.pc = address + v[quirks.jumpsByVx ? x : 0]; break;
      case 0xc: v[x] = this.nextRandom() & byte; break;
      case 0xd: this.draw(v[x], v[y], n); break;
      case 0xe: {
        const key = v[x] & 15;
        if (byte === 0x9e) this.skipIf((this.held >> key & 1) === 1);
        else if (byte === 0xa1) this.skipIf((this.held >> key & 1) === 0);
        else { known = false; break; }
        this.asked |= 1 << key;
        break;
      }
      default: known = this.other(x, byte);
    }
    if (known) return;
    this.pc = pc;
    const machineCode = word < 0x1000 && word > 0xff;
    this.stop(machineCode ? `The program calls a routine in the machine code of the original computer: ${hex(word)} at ${hex(pc)}.`
      : `Unknown instruction ${hex(word)} at ${hex(pc)}.`);
  }

  /** The instructions that begin with 0. */
  system(word) {
    if (word === 0x00e0) { this.clear(this.planes); return true; }
    if (word === 0x00ee) {
      if (this.sp === 0) { this.pc -= 2; this.stop(`Return without a call at ${hex(this.pc)}.`); return true; }
      this.pc = this.stack[--this.sp];
      return true;
    }
    if (this.level < LEVELS.superchip || word > 0xff) return false;
    const size = this.hires || this.kind.calculator ? 1 : 2; // the calculator moves by half dots in the small picture
    if (word >> 4 === 0xc) { this.scroll(0, (word & 15) * size); return true; }
    if (word >> 4 === 0xd && this.level === LEVELS.xochip) { this.scroll(0, -(word & 15) * size); return true; }
    switch (word) {
      case 0xfb: this.scroll(4 * size, 0); return true;
      case 0xfc: this.scroll(-4 * size, 0); return true;
      case 0xfd: this.pc -= 2; this.ended = true; this.sound = 0; return true;
      case 0xfe: case 0xff:
        this.hires = word === 0xff;
        if (!this.kind.calculator) this.clear(3);
        return true;
      default: return false;
    }
  }

  calculate(x, y, n) {
    const { v, quirks } = this, a = v[x], b = v[y];
    const shifted = quirks.shiftsInPlace ? a : b;
    let flag = -1;
    switch (n) {
      case 0x0: v[x] = b; break;
      case 0x1: v[x] = a | b; break;
      case 0x2: v[x] = a & b; break;
      case 0x3: v[x] = a ^ b; break;
      case 0x4: v[x] = a + b; flag = a + b > 255 ? 1 : 0; break;
      case 0x5: v[x] = a - b; flag = a >= b ? 1 : 0; break;
      case 0x6: v[x] = shifted >> 1; flag = shifted & 1; break;
      case 0x7: v[x] = b - a; flag = b >= a ? 1 : 0; break;
      case 0xe: v[x] = shifted << 1; flag = shifted >> 7; break;
      default: return false;
    }
    if (n >= 1 && n <= 3 && quirks.logicClearsFlag) flag = 0;
    if (flag >= 0) v[15] = flag;
    return true;
  }

  /** The instructions that begin with F. */
  other(x, byte) {
    const { v } = this;
    if (this.level === LEVELS.xochip) {
      switch (byte) {
        case 0x00:
          if (x !== 0) return false;
          this.i = this.word(this.pc);
          this.pc += 2;
          return true;
        case 0x01: this.planes = x & 3; return true;
        case 0x02: if (x !== 0) return false; for (let at = 0; at < 16; at++) this.pattern[at] = this.memory[this.i + at & this.last]; return true;
        case 0x3a: this.pitch = v[x]; return true;
        default:
      }
    }
    if (this.level >= LEVELS.superchip) {
      switch (byte) {
        case 0x30: this.i = LARGE_AT + (v[x] & 15) * 10; return true;
        case 0x75: if (x >= this.kind.flags) return false; this.flags.set(v.subarray(0, x + 1)); this.flagsChanged = true; return true;
        case 0x85: if (x >= this.kind.flags) return false; v.set(this.flags.subarray(0, x + 1)); return true;
        default:
      }
    }
    switch (byte) {
      case 0x07: v[x] = this.delay; return true;
      case 0x0a:
        this.pc -= 2;
        this.waiting = true;
        this.awaited = -1;
        this.asked = ALL_KEYS;
        this.left = 1;
        return true;
      case 0x15: this.delay = v[x]; return true;
      case 0x18: this.sound = v[x]; return true;
      case 0x1e: this.i = this.i + v[x] & 0xffff; return true;
      case 0x29: this.i = SMALL_AT + (v[x] & 15) * 5; return true;
      case 0x33:
        this.memory[this.i & this.last] = v[x] / 100;
        this.memory[this.i + 1 & this.last] = v[x] / 10 % 10;
        this.memory[this.i + 2 & this.last] = v[x] % 10;
        return true;
      case 0x55: case 0x65:
        this.range(0, x, byte === 0x55);
        if (!this.quirks.keepsIndex) this.i = this.i + x + 1 & 0xffff;
        return true;
      default: return false;
    }
  }

  /** Saves or loads the registers from one to another, in that order. */
  range(from, to, saves) {
    const step = from <= to ? 1 : -1;
    for (let at = 0; at <= Math.abs(to - from); at++) {
      const place = this.i + at & this.last;
      if (saves) this.memory[place] = this.v[from + at * step];
      else this.v[from + at * step] = this.memory[place];
    }
  }

  skipIf(condition) {
    if (condition) this.pc += this.level === LEVELS.xochip && this.word(this.pc) === 0xf000 ? 4 : 2;
  }
  nextRandom() {
    let value = this.random;
    value ^= value << 13; value ^= value >>> 17; value ^= value << 5;
    this.random = value;
    return value >>> 16 & 0xff;
  }

  draw(x, y, n) {
    const { waits, wraps } = this.quirks;
    if (!this.drawReady && (waits === 'always' || (waits === 'small' && !this.hires))) {
      this.drawReady = true;
      this.pc -= 2;
      this.left = 1;
      return;
    }
    this.drawReady = false;
    const { display, memory } = this;
    const size = this.hires ? 1 : 2, width = WIDTH / size, height = HEIGHT / size;
    const large = n === 0 && this.level >= LEVELS.superchip;
    const rows = large ? 16 : n;
    const columns = large && (this.hires || !this.kind.calculator) ? 16 : 8;
    let from = this.i, touched = 0, cut = 0;
    x %= width;
    y %= height;
    for (let plane = 1; plane <= 2; plane++) {
      if (!(this.planes & plane)) continue;
      for (let row = 0; row < rows; row++) {
        let bits = memory[from++ & this.last] << 8;
        if (columns === 16) bits |= memory[from++ & this.last];
        let atY = y + row;
        if (atY >= height) { if (wraps) atY %= height; else { cut += 1; continue; } }
        let hit = false;
        for (let column = 0; column < columns; column++) {
          if (!(bits >> 15 - column & 1)) continue;
          let atX = x + column;
          if (atX >= width) { if (wraps) atX %= width; else break; }
          const at = (atY * WIDTH + atX) * size;
          if (display[at] & plane) hit = true;
          display[at] ^= plane;
          if (size === 2) { display[at + 1] ^= plane; display[at + WIDTH] ^= plane; display[at + WIDTH + 1] ^= plane; }
        }
        if (hit) touched += 1;
      }
    }
    this.v[15] = this.kind.calculator && this.hires ? touched + cut : touched ? 1 : 0;
  }

  clear(planes) {
    const { display } = this;
    for (let at = 0; at < display.length; at++) display[at] &= ~planes;
  }
  /** Moves the chosen planes by dots of the large picture. */
  scroll(right, down) {
    const { display, planes } = this, before = display.slice();
    for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
      const fromX = x - right, fromY = y - down;
      const dot = fromX < 0 || fromX >= WIDTH || fromY < 0 || fromY >= HEIGHT ? 0 : before[fromY * WIDTH + fromX];
      const at = y * WIDTH + x;
      display[at] = display[at] & ~planes | dot & planes;
    }
  }

  /** This moment, to be put back with `load`. */
  save() {
    const moment = {};
    for (const key of VALUES) moment[key] = this[key];
    for (const key of MEMORIES) moment[key] = this[key].slice();
    return moment;
  }
  load(moment) {
    for (const key of VALUES) this[key] = moment[key];
    for (const key of MEMORIES) this[key].set(moment[key]);
  }
}
