import test from 'node:test';
import assert from 'node:assert/strict';
import { GameBoy } from '../src/gameboy/gameboy.js';
import { loadCartridge } from '../src/gameboy/cartridge/load.js';
import { makeRom } from './helpers-cartridge.js';
import { hex } from './helpers-cpu.js';

const start = (options) => new GameBoy(loadCartridge(makeRom(options)));
const registers = ({ cpu: { r } }) => ['af', 'bc', 'de', 'hl', 'sp', 'pc'].map((pair) => hex(r[pair], 4)).join(' ');

/** Runs until the program stops itself with HALT, but not for ever. */
function runToHalt(gameboy, limit = 100000) {
  for (let i = 0; i < limit && !gameboy.cpu.halted; i++) gameboy.step();
  assert.ok(gameboy.cpu.halted, 'the program never came to its end');
  return gameboy;
}

test('it starts as the start-up program of the Game Boy leaves it', () => {
  const gameboy = start();
  assert.equal(registers(gameboy), '01b0 0013 00d8 014d fffe 0100');
  assert.equal(gameboy.cpu.ime, false);
  assert.equal(gameboy.cpu.cycles, 0);
});

test('two flags depend on the checksum in the header', () => {
  const rom = makeRom();
  rom[0x0134] += rom[0x014d]; // now the right checksum is 0
  rom[0x014d] = 0;
  assert.equal(registers(new GameBoy(loadCartridge(rom))), '0180 0013 00d8 014d fffe 0100');
});

test('a step hands back the machine cycles of one instruction', () => {
  const gameboy = start({ bytes: { 0x0100: [0x00, 0xc3, 0x50, 0x01] } });
  assert.deepEqual([gameboy.step(), gameboy.step()], [1, 4]);
  assert.equal(gameboy.cpu.r.pc, 0x0150);
});

test('a program collects the number of every bank of an MBC1 cartridge', () => {
  const gameboy = runToHalt(start({ type: 0x01, banks: 32, bytes: {
    0x0100: [0x00, 0xc3, 0x50, 0x01],
    0x0150: [
      0x21, 0x00, 0xc0, // ld hl,c000
      0x06, 0x00, //       ld b,0
      0x78, //       next: ld a,b
      0xea, 0x00, 0x20, // ld (2000),a
      0xfa, 0x00, 0x40, // ld a,(4000)
      0x22, //             ld (hl+),a
      0x04, //             inc b
      0x78, //             ld a,b
      0xfe, 0x20, //       cp 32
      0x20, 0xf2, //       jr nz,next
      0x76, //             halt
    ],
  } }));
  assert.deepEqual([...gameboy.bus.wram.subarray(0, 33)], [1, ...Array.from({ length: 31 }, (_, i) => i + 1), 0]);
});

test('a program calls a routine in another bank, which saves to the RAM of the cartridge', () => {
  const gameboy = runToHalt(start({ type: 0x1b, banks: 8, ramCode: 3, bytes: {
    0x0100: [0x00, 0xc3, 0x50, 0x01],
    0x0150: [
      0x3e, 0x0a, 0xea, 0x00, 0x00, // ld a,0a; ld (0000),a: RAM on
      0x3e, 0x02, 0xea, 0x00, 0x40, // bank 2 of the RAM
      0x3e, 0x06, 0xea, 0x00, 0x20, // bank 6 of the ROM
      0xcd, 0x10, 0x40, //             call 4010
      0x76,
    ],
    [6 * 0x4000 + 0x10]: [0x3e, 0x99, 0xea, 0x34, 0xa1, 0xc9], // ld a,99; ld (a134),a; ret
  } }));
  assert.equal(gameboy.cartridge.ram[2 * 0x2000 + 0x0134], 0x99);
  assert.equal(gameboy.cartridge.ram.filter((byte) => byte).length, 1);
  assert.equal(hex(gameboy.cpu.r.sp, 4), 'fffe');
});

test('a program copies itself to the memory at ff80 and runs there', () => {
  const gameboy = runToHalt(start({ bytes: {
    0x0100: [0x00, 0xc3, 0x50, 0x01],
    0x0150: [
      0x21, 0x00, 0x02, // ld hl,0200
      0x0e, 0x80, //       ld c,80
      0x06, 0x04, //       ld b,4
      0x2a, 0xe2, 0x0c, // ld a,(hl+); ld (ff00+c),a; inc c
      0x05, 0x20, 0xfa, // dec b; jr nz
      0xc3, 0x80, 0xff, // jp ff80
    ],
    0x0200: [0x3e, 0x42, 0x47, 0x76], // ld a,42; ld b,a; halt
  } }));
  assert.equal(hex(gameboy.cpu.r.b), '42');
  assert.equal(hex(gameboy.cpu.r.pc, 4), 'ff84');
});

/** A game that sets up its interrupts at 0150 and has a routine for some of them. */
const withInterrupts = (routines, program) => start({ bytes: { ...routines, 0x0100: [0x00, 0xc3, 0x50, 0x01], 0x0150: program } });
const runFor = (gameboy, cycles) => { while (gameboy.cpu.cycles < cycles) gameboy.step(); };

test('a game sleeps with HALT and counts the pictures in the interrupt', () => {
  const gameboy = withInterrupts({ 0x0040: [0x04, 0xd9] }, [ // inc b; reti
    0x06, 0x00, 0xaf, 0xe0, 0x0f, //    ld b,0; no old requests
    0x3e, 0x01, 0xe0, 0xff, 0xfb, //    only the end of the picture; ei
    0x76, 0x0c, 0x18, 0xfc, //          halt; inc c; and again
  ]);
  const { c } = gameboy.cpu.r;
  runFor(gameboy, 10 * 17556);
  assert.equal(gameboy.cpu.r.b, 10);
  assert.equal(gameboy.cpu.r.c - c, 10, 'it woke up as often');
  assert.equal(gameboy.bus.ppu.frames, 10);
});

test('the timer interrupts a game at a steady pace', () => {
  const gameboy = withInterrupts({ 0x0050: [0x04, 0xd9] }, [
    0x06, 0x00, 0xaf, 0xe0, 0x0f,
    0x3e, 0xc0, 0xe0, 0x06, 0xe0, 0x05, // 64 steps
    0x3e, 0x05, 0xe0, 0x07, //             of 4 cycles
    0x3e, 0x04, 0xe0, 0xff, 0xfb, 0x18, 0xfe,
  ]);
  runFor(gameboy, 256 * 100 + 60);
  assert.equal(gameboy.cpu.r.b, 100);
});

test('a game reads the buttons and is interrupted by them', () => {
  const gameboy = withInterrupts({ 0x0060: [0xf0, 0x00, 0x47, 0xd9] }, [ // ldh a,(00); ld b,a; reti
    0x3e, 0x10, 0xe0, 0x00, 0xaf, 0xe0, 0x0f,
    0x3e, 0x10, 0xe0, 0xff, 0xfb, 0x76, 0x18, 0xfd,
  ]);
  runFor(gameboy, 1000);
  assert.equal(gameboy.cpu.halted, true);
  gameboy.press('start');
  runFor(gameboy, 1100);
  assert.equal(hex(gameboy.cpu.r.b), 'd7');
  gameboy.release('start');
  assert.equal(hex(gameboy.bus.peek(0xff00)), 'df');
});

test('after STOP nothing moves on but the clock of the cartridge, until a button is pressed', () => {
  const gameboy = start({ type: 0x10, ramCode: 3, bytes: { 0x0100: [0x00, 0xc3, 0x50, 0x01], 0x0150: [0x10, 0x00, 0x3c, 0x18, 0xfd] } });
  runFor(gameboy, 20);
  const { ppu, timer } = gameboy.bus, before = [ppu.line, ppu.dot, timer.counter];
  const { cycles } = gameboy.cartridge.clock;
  runFor(gameboy, 20000);
  assert.deepEqual([ppu.line, ppu.dot, timer.counter], before);
  assert.equal(gameboy.bus.peek(0xff04), 0);
  assert.equal(gameboy.cartridge.clock.cycles - cycles, 20000 - 20);
  const { a } = gameboy.cpu.r;
  gameboy.press('a');
  gameboy.step();
  assert.equal(gameboy.cpu.r.a, a + 1);
});
