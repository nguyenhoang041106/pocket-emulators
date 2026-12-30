import test from 'node:test';
import assert from 'node:assert/strict';
import { GameBoy } from '../src/gameboy/gameboy.js';
import { loadCartridge } from '../src/gameboy/cartridge/load.js';
import { makeRom } from './helpers-cartridge.js';
import { hex } from './helpers-cpu.js';
import { darkColorBus, pass, toLine, mode, HDMA1, HDMA5, LCDC, VBK, SVBK } from './helpers-screen.js';

/** Sets where the copy comes from and goes to. */
const aim = (bus, from, to) => [from >> 8, from & 0xff, to >> 8, to & 0xff].forEach((byte, i) => bus.poke(HDMA1 + i, byte));
const fill = (bus, at, length) => { for (let i = 0; i < length; i++) bus.poke(at + i, (i * 7 + 1) & 0xff); };
const screenMemory = (bus, at, length) => [...bus.vram.subarray(at - 0x8000, at - 0x8000 + length)];
const pattern = (length, first = 0) => Array.from({ length }, (_, i) => ((i + first) * 7 + 1) & 0xff);
const cyclesOf = (bus, action) => { const before = bus.cycles; action(); return bus.cycles - before; };

test('a copy at once fills the memory of the screen while the processor waits', () => {
  const bus = darkColorBus();
  fill(bus, 0xc100, 0x40);
  aim(bus, 0xc100, 0x8800);
  assert.equal(cyclesOf(bus, () => bus.write(HDMA5, 0x02)), 1 + 1 + 3 * 8);
  assert.deepEqual(screenMemory(bus, 0x8800, 0x31), [...pattern(0x30), 0]);
  assert.equal(bus.peek(HDMA5), 0xff);
});

test('at double speed it takes as long, so twice as many cycles', () => {
  const bus = darkColorBus();
  bus.doubleSpeed = true;
  aim(bus, 0xc100, 0x8800);
  assert.equal(cyclesOf(bus, () => bus.write(HDMA5, 0x02)), 1 + 1 + 3 * 16);
});

test('the places count in steps of 16, and the goal is always in the memory of the screen', () => {
  const bus = darkColorBus();
  fill(bus, 0xc100, 0x10);
  aim(bus, 0xc10f, 0xe80f);
  bus.write(HDMA5, 0x00);
  assert.deepEqual(screenMemory(bus, 0x8800, 0x11), [...pattern(0x10), 0]);
});

test('it goes to the bank that is chosen, and comes from the bank that is chosen', () => {
  const bus = darkColorBus();
  bus.poke(SVBK, 3);
  fill(bus, 0xd000, 0x10);
  bus.poke(VBK, 1);
  aim(bus, 0xd000, 0x8000);
  bus.write(HDMA5, 0x00);
  assert.deepEqual([...bus.vram.subarray(0x2000, 0x2010)], pattern(0x10));
  assert.deepEqual([...bus.vram.subarray(0, 0x10)], Array(16).fill(0));
});

test('it can come from the ROM and the cartridge, and from the memory of the screen comes only ff', () => {
  const bus = darkColorBus({ type: 0x1b, ramCode: 2, bytes: { 0x3000: pattern(16) } });
  aim(bus, 0x3000, 0x8000);
  bus.write(HDMA5, 0x00);
  assert.deepEqual(screenMemory(bus, 0x8000, 16), pattern(16));
  bus.poke(0x0000, 0x0a);
  fill(bus, 0xa000, 16);
  aim(bus, 0xa000, 0x8010);
  bus.write(HDMA5, 0x00);
  assert.deepEqual(screenMemory(bus, 0x8010, 16), pattern(16));
  aim(bus, 0x8000, 0x8020);
  bus.write(HDMA5, 0x00);
  assert.deepEqual(screenMemory(bus, 0x8020, 16), Array(16).fill(0xff));
});

test('the next copy goes on where the last one ended, and starts again at the top after the end', () => {
  const bus = darkColorBus();
  fill(bus, 0xc000, 0x40);
  aim(bus, 0xc000, 0x9fe0);
  bus.write(HDMA5, 0x00);
  bus.write(HDMA5, 0x01);
  assert.deepEqual(screenMemory(bus, 0x9fe0, 0x20), pattern(0x20));
  assert.deepEqual(screenMemory(bus, 0x8000, 0x10), pattern(0x10, 0x20));
});

/** With the screen on, at the start of line 10, and a copy that waits for the breaks. */
function waiting(blocks) {
  const bus = darkColorBus();
  fill(bus, 0xc000, 0x100);
  aim(bus, 0xc000, 0x8000);
  bus.poke(LCDC, 0x80);
  toLine(bus, 10);
  bus.write(HDMA5, 0x80 | (blocks - 1));
  return bus;
}
const copied = (bus) => bus.vram.findLastIndex((byte) => byte !== 0) + 1;

test('what comes while a line is drawn is lost, and the copy goes on all the same', () => {
  const bus = darkColorBus();
  fill(bus, 0xc100, 0x100);
  aim(bus, 0xc100, 0x8800);
  bus.poke(LCDC, 0x91);
  toLine(bus, 3);
  while (mode(bus) !== 3) bus.idle();
  bus.write(HDMA5, 0x0f); // 128 cycles: the rest of the drawing, the break and some of the next line
  const bytes = screenMemory(bus, 0x8800, 0x100), first = bytes.findIndex((byte) => byte !== 0), last = bytes.findLastIndex((byte) => byte !== 0);
  assert.ok(first > 70 && first < 90, `the first is ${first}`);
  assert.ok(last > first + 130 && last < 0xff, `the last is ${last}`);
  assert.deepEqual(bytes.slice(first, last + 1), pattern(last + 1 - first, first));
  assert.equal(bus.peek(HDMA5), 0xff);
});

test('a copy in the breaks moves 16 bytes after each line', () => {
  const bus = waiting(3);
  assert.equal(hex(bus.peek(HDMA5)), '02');
  for (const [line, blocks, left] of [[11, 1, '01'], [12, 2, '00'], [13, 3, 'ff'], [14, 3, 'ff']]) {
    toLine(bus, line);
    assert.deepEqual([copied(bus), hex(bus.peek(HDMA5))], [blocks * 16, left], `line ${line}`);
  }
  assert.deepEqual(screenMemory(bus, 0x8000, 0x30), pattern(0x30));
});

test('it comes in the first cycle of the break and holds the processor for nine', () => {
  const bus = waiting(3);
  while (mode(bus) !== 0) bus.idle();
  assert.equal(copied(bus), 0);
  assert.equal(cyclesOf(bus, () => bus.idle()), 1 + 9);
  assert.equal(copied(bus), 16);
  assert.equal(cyclesOf(bus, () => bus.idle()), 1);
});

test('there is no copy in the long pause below the picture', () => {
  const bus = darkColorBus();
  bus.poke(LCDC, 0x80);
  toLine(bus, 140);
  bus.write(HDMA5, 0x89);
  toLine(bus, 144);
  assert.equal(bus.peek(HDMA5), 5, 'four blocks of ten');
  toLine(bus, 0);
  assert.equal(bus.peek(HDMA5), 5);
  toLine(bus, 1);
  assert.equal(bus.peek(HDMA5), 4);
});

test('writing without the highest bit stops it', () => {
  const bus = waiting(8);
  toLine(bus, 12);
  assert.equal(cyclesOf(bus, () => bus.write(HDMA5, 0x03)), 1);
  assert.equal(hex(bus.peek(HDMA5)), '85', 'five more than one are left');
  toLine(bus, 20);
  assert.equal(copied(bus), 32);
});

test('writing with the highest bit starts it anew', () => {
  const bus = waiting(8);
  toLine(bus, 12);
  bus.write(HDMA5, 0x80);
  toLine(bus, 20);
  assert.equal(copied(bus), 48);
  assert.equal(hex(bus.peek(HDMA5)), 'ff');
});

test('started in a break, or with the screen off, one block moves at once', () => {
  const bus = darkColorBus();
  fill(bus, 0xc000, 0x40);
  aim(bus, 0xc000, 0x8000);
  bus.write(HDMA5, 0x81);
  bus.idle();
  assert.deepEqual([copied(bus), bus.peek(HDMA5)], [16, 0]);
  pass(bus, 500);
  assert.equal(copied(bus), 16, 'and then none until the screen is on');

  const other = waiting(1);
  other.poke(HDMA5, 0);
  while (mode(other) !== 0) other.idle();
  other.write(HDMA5, 0x81);
  other.idle();
  assert.equal(copied(other), 16);
});

test('a processor in HALT holds the copy up', () => {
  const gameboy = new GameBoy(loadCartridge(makeRom({ bytes: { 0x0143: 0x80, 0x0100: [0x76, 0x00, 0x18, 0xfd] } }))), { bus, cpu } = gameboy;
  fill(bus, 0xc000, 0x40);
  aim(bus, 0xc000, 0x8000);
  toLine(bus, 10);
  bus.poke(0xff0f, 0);
  bus.interruptsOn = 0x04;
  bus.poke(HDMA5, 0x83);
  gameboy.step();
  assert.equal(cpu.halted, true);
  while (bus.ppu.line !== 12) gameboy.step();
  assert.equal(copied(bus), 0);
  bus.poke(0xff0f, 4);
  while (bus.ppu.line !== 13) gameboy.step();
  assert.equal(copied(bus), 16, 'one for line 12, and those before are not made up for');
});

test('one that wakes in a break gets the block of that break', () => {
  const gameboy = new GameBoy(loadCartridge(makeRom({ bytes: { 0x0143: 0x80, 0x0100: [0x76, 0x00, 0x18, 0xfd] } }))), { bus } = gameboy;
  fill(bus, 0xc000, 0x40);
  aim(bus, 0xc000, 0x8000);
  toLine(bus, 10);
  bus.poke(0xff0f, 0);
  bus.interruptsOn = 0x04;
  bus.poke(HDMA5, 0x83);
  while (mode(bus) !== 0) gameboy.step();
  gameboy.step();
  assert.equal(copied(bus), 0);
  bus.poke(0xff0f, 4);
  gameboy.step(); gameboy.step();
  assert.equal(copied(bus), 16);
});
