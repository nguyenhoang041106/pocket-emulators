import { Bus } from '../src/gameboy/bus.js';
import { makeCartridge } from './helpers-cartridge.js';

export const LCDC = 0xff40, STAT = 0xff41, SCY = 0xff42, SCX = 0xff43, LY = 0xff44, LYC = 0xff45;
export const DMA = 0xff46, BGP = 0xff47, OBP0 = 0xff48, OBP1 = 0xff49, WY = 0xff4a, WX = 0xff4b;
export const IF = 0xff0f;
export const LINE = 114, FRAME = 154 * LINE; // machine cycles

/** A machine with the screen off, so that everything can be set up, and plain shades. */
export function darkBus() {
  const bus = new Bus(makeCartridge());
  bus.poke(LCDC, 0x00);
  for (const palette of [BGP, OBP0, OBP1]) bus.poke(palette, 0xe4); // every colour shows as its own number
  bus.poke(IF, 0);
  return bus;
}

export const pass = (bus, cycles) => { for (let i = 0; i < cycles; i++) bus.idle(); };
export const mode = (bus) => bus.peek(STAT) & 3;

/** Runs on until the given line begins. */
export function toLine(bus, line) {
  for (let i = 0; bus.ppu.line !== line || bus.ppu.dot !== 0; i++) {
    if (i > 2 * FRAME) throw new Error(`line ${line} never came`);
    bus.idle();
  }
}

/** Switches the screen on and hands back the first picture that is shown, a string of 160 digits for each line. */
export function picture(bus, lcdc = 0x91) {
  bus.poke(LCDC, lcdc);
  toLine(bus, 144);
  toLine(bus, 0);
  toLine(bus, 144);
  return lines(bus);
}
export const lines = (bus) => Array.from({ length: 144 }, (_, y) => bus.ppu.screen.subarray(y * 160, y * 160 + 160).join(''));

/** Stores a tile, given as eight rows of eight digits from 0 to 3, at its number from 0 to 383. */
export function setTile(bus, number, rows) {
  rows.forEach((row, y) => {
    let low = 0, high = 0;
    for (const digit of row) { low = (low << 1) | (digit & 1); high = (high << 1) | (digit >> 1); }
    bus.poke(0x8000 + number * 16 + y * 2, low);
    bus.poke(0x8001 + number * 16 + y * 2, high);
  });
}
export const solid = (color) => Array(8).fill(String(color).repeat(8));

/** Stores a sprite as the hardware sees it: y and x are 16 and 8 more than on the screen. */
export const setObject = (bus, index, y, x, tile, flags = 0) => [y, x, tile, flags].forEach((byte, i) => bus.poke(0xfe00 + index * 4 + i, byte));
