import test from 'node:test';
import assert from 'node:assert/strict';
import { Bus } from '../src/gameboy/bus.js';
import { makeCartridge } from './helpers-cartridge.js';
import { hex } from './helpers-cpu.js';

const makeBus = (options = { type: 0x1b, banks: 4, ramCode: 3 }) => new Bus(makeCartridge(options));

test('every place belongs to the right part of the machine', () => {
  const bus = makeBus();
  bus.write(0xff40, 0x00); // with the screen on, its memory cannot always be reached
  bus.write(0x0000, 0x0a);
  const writable = [[0x8000, 0x9fff], [0xa000, 0xbfff], [0xc000, 0xdfff], [0xfe00, 0xfe9f], [0xff80, 0xffff]];
  const pattern = (address) => (address * 7 + (address >> 8) * 13 + 5) & 0xff;
  for (const [first, last] of writable) for (let a = first; a <= last; a++) bus.write(a, pattern(a));
  for (const [first, last] of writable) for (let a = first; a <= last; a++) {
    if (bus.read(a) !== pattern(a)) assert.fail(`${hex(a, 4)} holds ${bus.read(a)}`);
  }
  assert.equal(bus.vram[0x1fff], pattern(0x9fff));
  assert.equal(bus.cartridge.ram[0x1fff], pattern(0xbfff));
  assert.equal(bus.wram[0x1fff], pattern(0xdfff));
  assert.equal(bus.oam[0x9f], pattern(0xfe9f));
  assert.equal(bus.hram[0x7e], pattern(0xfffe));
});

test('the ROM is read through the cartridge, and writes there switch its banks', () => {
  const bus = makeBus();
  assert.equal(bus.read(0x4000), 1);
  bus.write(0x2000, 3);
  assert.equal(bus.read(0x4000), 3);
  assert.equal(bus.read(0x7ffe), 3);
  assert.equal(bus.read(0x0000), 0);
});

test('the memory at c000 shows again from e000 to fdff, both ways', () => {
  const bus = makeBus();
  for (const address of [0xc000, 0xc123, 0xd000, 0xddff]) {
    bus.write(address, 0x5a);
    assert.equal(bus.read(address + 0x2000), 0x5a);
    bus.write(address + 0x2000, 0xa5);
    assert.equal(bus.read(address), 0xa5);
  }
  bus.write(0xde00, 0x11);
  bus.write(0xfe00, 0x22);
  assert.equal(bus.read(0xde00), 0x11, 'the copy ends before the sprites');
});

test('fea0 to feff reads as 0 and keeps nothing', () => {
  const bus = makeBus();
  bus.write(0xff40, 0x00);
  for (let address = 0xfea0; address < 0xff00; address++) {
    bus.write(address, 0x77);
    assert.equal(bus.read(address), 0);
  }
  assert.ok(bus.oam.every((byte) => byte === 0));
});

test('the registers hold what the start-up program of the Game Boy leaves in them', () => {
  const bus = makeBus();
  const expected = `
    ff00 cf  ff01 00  ff02 7e  ff04 ab  ff05 00  ff06 00  ff07 f8  ff0f e1
    ff10 80  ff11 bf  ff12 f3  ff13 ff  ff14 bf  ff16 3f  ff17 00  ff18 ff  ff19 bf
    ff1a 7f  ff1b ff  ff1c 9f  ff1d ff  ff1e bf  ff20 ff  ff21 00  ff22 00  ff23 bf
    ff24 77  ff25 f3  ff26 f1  ff40 91  ff41 85  ff42 00  ff43 00  ff44 00  ff45 00
    ff46 ff  ff47 fc  ff4a 00  ff4b 00  ffff 00`.trim().split(/\s+/);
  for (let i = 0; i < expected.length; i += 2) {
    assert.equal(hex(bus.peek(parseInt(expected[i], 16))), expected[i + 1], expected[i]);
  }
});

test('places without a register read as ff and keep nothing', () => {
  const bus = makeBus();
  const none = [0xff03, 0xff15, 0xff1f, 0xff50, 0xff7f];
  for (let a = 0xff08; a < 0xff0f; a++) none.push(a);
  for (let a = 0xff27; a < 0xff30; a++) none.push(a);
  for (let a = 0xff4c; a < 0xff80; a++) none.push(a); // only the Game Boy Color has some here
  for (const address of none) {
    bus.write(address, 0x00);
    assert.equal(bus.read(address), 0xff, hex(address, 4));
  }
});

test('a register keeps the bits it has, and the others read as 1', () => {
  const after = (address, value) => { const bus = makeBus(); bus.write(address, value); return hex(bus.read(address)); };
  const plain = [0xff01, 0xff05, 0xff06, 0xff12, 0xff17, 0xff21, 0xff22, 0xff24, 0xff25, 0xff30, 0xff3f, 0xff40, 0xff42, 0xff43, 0xff45, 0xff46, 0xff47, 0xff48, 0xff49, 0xff4a, 0xff4b, 0xffff];
  for (const address of plain) assert.deepEqual([after(address, 0x00), after(address, 0x5a), after(address, 0xff)], ['00', '5a', 'ff'], hex(address, 4));
  const partly = { 0xff02: '7e', 0xff07: 'f8', 0xff0f: 'e0', 0xff10: '80', 0xff11: '3f', 0xff14: 'bf', 0xff16: '3f', 0xff19: 'bf', 0xff1a: '7f', 0xff1c: '9f', 0xff1e: 'bf', 0xff23: 'bf' };
  for (const [address, unused] of Object.entries(partly)) assert.deepEqual([after(Number(address), 0x00), after(Number(address), 0xff)], [unused, 'ff'], hex(Number(address), 4));
  for (const address of [0xff13, 0xff18, 0xff1b, 0xff1d, 0xff20]) assert.equal(after(address, 0x00), 'ff', `${hex(address, 4)} can only be written`);
});

test('bits that the machine itself sets cannot be written', () => {
  const after = (address, value) => { const bus = makeBus(); bus.write(address, value); return hex(bus.read(address)); };
  assert.deepEqual([after(0xff00, 0x00), after(0xff00, 0xff)], ['cf', 'ff'], 'the buttons');
  assert.deepEqual([after(0xff26, 0x00), after(0xff26, 0x8e)], ['70', 'f1'], 'the sound channels that play');
  assert.deepEqual([after(0xff41, 0x00), after(0xff41, 0xfa)], ['85', 'fd'], 'the state of the screen');
  assert.equal(after(0xff44, 0x55), '00', 'the line of the screen');
});

test('the clock of the cartridge gets every machine cycle, whatever the processor does in it', () => {
  const bus = makeBus({ type: 0x10, ramCode: 3 });
  bus.read(0x0100);
  bus.write(0xc000, 1);
  bus.idle();
  assert.equal(bus.cartridge.clock.cycles, 3);
});

test('peek and poke take no time', () => {
  const bus = makeBus({ type: 0x10, ramCode: 3 });
  bus.poke(0xc000, 0x12);
  assert.equal(bus.peek(0xc000), 0x12);
  assert.equal(bus.cartridge.clock.cycles, 0);
});
