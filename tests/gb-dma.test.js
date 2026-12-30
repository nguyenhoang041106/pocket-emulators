import test from 'node:test';
import assert from 'node:assert/strict';
import { darkBus, pass, picture, lines, toLine, setTile, setObject, solid, DMA, LCDC } from './helpers-screen.js';
import { makeRom } from './helpers-cartridge.js';
import { GameBoy } from '../src/gameboy/gameboy.js';
import { loadCartridge } from '../src/gameboy/cartridge/load.js';

const value = (i) => (i * 7 + 3) & 0xff;
/** A machine with 160 known bytes at c100 and at 8100. */
function prepared() {
  const bus = darkBus();
  for (let i = 0; i < 160; i++) { bus.poke(0xc100 + i, value(i)); bus.poke(0x8100 + i, value(i) ^ 0xff); }
  return bus;
}

test('writing a page to ff46 copies its first 160 bytes to the sprites', () => {
  const bus = prepared();
  bus.poke(0xc1a0, 0x99);
  bus.write(DMA, 0xc1);
  pass(bus, 170);
  for (let i = 0; i < 160; i++) assert.equal(bus.peek(0xfe00 + i), value(i));
  assert.equal(bus.peek(DMA), 0xc1);
});

test('it can copy from the ROM, the screen memory and, instead of the last two pages, from c000 to dfff', () => {
  const rom = prepared();
  rom.write(DMA, 0x40);
  pass(rom, 170);
  assert.equal(rom.peek(0xfe00), 1);
  const vram = prepared();
  vram.write(DMA, 0x81);
  pass(vram, 170);
  assert.equal(vram.peek(0xfe05), value(5) ^ 0xff);
  for (const [page, place] of [[0xe1, 0xc105], [0xfe, 0xde05], [0xff, 0xdf05]]) {
    const bus = prepared();
    bus.poke(place, 0x5a);
    bus.write(DMA, page);
    pass(bus, 170);
    assert.equal(bus.peek(0xfe05), 0x5a);
  }
});

test('it begins one cycle after the write and copies a byte in each of 160 cycles', () => {
  const bus = prepared();
  bus.write(DMA, 0xc1);
  assert.equal(bus.read(0xfe00), 0, 'the sprites can still be read');
  for (let i = 0; i < 160; i++) {
    assert.equal(bus.read(0xfe00 + i), 0xff);
    assert.equal(bus.peek(0xfe00 + i), value(i));
    if (i < 159) assert.equal(bus.peek(0xfe01 + i), 0);
  }
  assert.equal(bus.read(0xfe00), value(0));
});

test('meanwhile the processor finds the copied byte on the bus, and its writes are lost', () => {
  const bus = prepared();
  bus.poke(0xff90, 0x12);
  bus.poke(0x9000, 0x34);
  bus.write(DMA, 0xc1);
  bus.idle();
  let i = 0;
  for (const address of [0x0000, 0x7fff, 0xa000, 0xc000, 0xdfff, 0xe000]) {
    assert.equal(bus.read(address), value(i++), address.toString(16));
    bus.write(address, 0x77);
    i++;
  }
  assert.equal(bus.peek(0xc000), 0);
  assert.equal(bus.read(0xff90), 0x12);
  assert.equal(bus.read(0x9000), 0x34, 'the memory of the screen has its own bus');
  assert.equal(bus.read(0x8110), value(0x10) ^ 0xff);
  assert.equal(bus.read(0xff00), 0xcf);
  bus.write(0x9001, 0x56);
  assert.equal(bus.peek(0x9001), 0x56);
  bus.write(0xfe50, 0x78);
  pass(bus, 170);
  assert.equal(bus.peek(0xfe50), value(0x50));
});

test('a copy from the memory of the screen blocks that instead', () => {
  const bus = prepared();
  bus.poke(0xc000, 0x12);
  bus.write(DMA, 0x81);
  bus.idle();
  assert.equal(bus.read(0x9000), value(0) ^ 0xff);
  bus.write(0x9000, 0x77);
  assert.equal(bus.peek(0x9000), 0);
  assert.equal(bus.read(0xc000), 0x12);
});

test('a second write starts again, and the first copy goes on until then', () => {
  const bus = prepared();
  for (let i = 0; i < 160; i++) bus.poke(0xc200 + i, 0xee);
  bus.write(DMA, 0xc1);
  pass(bus, 11); // 10 bytes
  bus.write(DMA, 0xc2);
  bus.idle();
  assert.equal(bus.read(0xfe00), 0xff);
  assert.deepEqual([bus.peek(0xfe00), bus.peek(0xfe0b), bus.peek(0xfe0c)], [0xee, value(11), 0]);
  pass(bus, 158);
  assert.equal(bus.read(0xfe00), 0xff);
  assert.equal(bus.read(0xfe00), 0xee);
  assert.equal(bus.peek(0xfe9f), 0xee);
});

test('lines that begin during a copy show no sprites', () => {
  const bus = darkBus();
  setTile(bus, 1, solid(1));
  setTile(bus, 0, solid(0));
  for (let i = 0; i < 4; i++) setObject(bus, i, 16 + 40 + 8 * i, 8, 1);
  for (let i = 0; i < 160; i++) bus.poke(0xc100 + i, bus.peek(0xfe00 + i));
  picture(bus, 0x93);
  toLine(bus, 50);
  pass(bus, 100);
  bus.write(DMA, 0xc1);
  toLine(bus, 144);
  assert.deepEqual(lines(bus).slice(49, 55).map((line) => line[0]), ['1', '1', '0', '0', '1', '1']);
});

test('a program copies its sprites from the memory at ff80, as games do', () => {
  const gameboy = new GameBoy(loadCartridge(makeRom({ bytes: {
    0x0100: [0x00, 0xc3, 0x50, 0x01],
    0x0150: [
      0xf0, 0x44, 0xfe, 0x90, 0x20, 0xfa, // wait for line 144
      0xaf, 0xe0, 0x40, //       screen off
      0x21, 0x00, 0x02, 0x0e, 0x80, 0x06, 0x0a, // ld hl,0200; ld c,80; ld b,10
      0x2a, 0xe2, 0x0c, 0x05, 0x20, 0xfa, //       copy
      0xcd, 0x80, 0xff, 0x76, // call ff80; halt
    ],
    0x0200: [0x3e, 0x03, 0xe0, 0x46, 0x3e, 0x28, 0x3d, 0x20, 0xfd, 0xc9], // ld a,03; ldh (46),a; ld a,28; dec a; jr nz; ret
    0x0300: Array.from({ length: 160 }, (_, i) => value(i)),
  } })));
  for (let i = 0; i < 100000 && !gameboy.cpu.halted; i++) gameboy.step();
  assert.ok(gameboy.cpu.halted);
  assert.deepEqual([...gameboy.bus.oam], Array.from({ length: 160 }, (_, i) => value(i)));
  assert.equal(gameboy.bus.peek(LCDC), 0);
});
