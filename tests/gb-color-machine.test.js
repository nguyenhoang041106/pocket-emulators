import test from 'node:test';
import assert from 'node:assert/strict';
import { GameBoy } from '../src/gameboy/gameboy.js';
import { Bus } from '../src/gameboy/bus.js';
import { loadCartridge } from '../src/gameboy/cartridge/load.js';
import { makeCartridge, makeRom } from './helpers-cartridge.js';
import { hex } from './helpers-cpu.js';
import { darkBus, darkColorBus, pass, toLine, DMA, IF, KEY1, LCDC, STAT, SVBK, VBK, FRAME } from './helpers-screen.js';

const COLOR = { 0x0143: 0x80 }, COLOR_ONLY = { 0x0143: 0xc0 };
const start = (bytes, options) => new GameBoy(loadCartridge(makeRom({ bytes })), options);
const pairs = ({ cpu: { r } }) => ['af', 'bc', 'de', 'hl', 'sp', 'pc'].map((pair) => hex(r[pair], 4)).join(' ');
const read = (bus, ...places) => places.map((place) => hex(bus.peek(place))).join(' ');

test('a game for the Color starts on one, as its start-up program leaves it', () => {
  for (const bytes of [COLOR, COLOR_ONLY]) {
    const gameboy = start(bytes);
    assert.equal(gameboy.isColor, true);
    assert.equal(pairs(gameboy), '1180 0000 ff56 000d fffe 0100');
  }
});

test('an older game starts on the first Game Boy', () => {
  const gameboy = start({});
  assert.equal(gameboy.isColor, false);
  assert.equal(pairs(gameboy), '01b0 0013 00d8 014d fffe 0100');
});

test('a game that knows both can be started on the first Game Boy', () => {
  const gameboy = start(COLOR, { color: false });
  assert.equal(gameboy.isColor, false);
  assert.equal(pairs(gameboy).slice(0, 2), '01');
  assert.equal(read(gameboy.bus, KEY1, VBK, SVBK), 'ff ff ff');
});

test('the header tells which machine a game is made for', () => {
  assert.deepEqual([{}, COLOR, COLOR_ONLY].map((bytes) => makeCartridge({ bytes }).header).map(({ color, colorOnly }) => [color, colorOnly]),
    [[false, false], [true, false], [true, true]]);
});

test('a game for the Color only needs no warning', () => {
  assert.deepEqual(makeCartridge({ bytes: COLOR_ONLY }).warnings, []);
});

// Registers

test('the registers of the Color read as its start-up program leaves them', () => {
  const bus = new Bus(makeCartridge(), true);
  assert.equal(read(bus, KEY1, VBK, SVBK, 0xff56, 0xff6c, 0xff72, 0xff73, 0xff74, 0xff75), '7e fe f8 3e fe 00 00 00 8f');
  assert.equal(read(bus, 0xff51, 0xff52, 0xff53, 0xff54, 0xff55), 'ff ff ff ff ff');
  assert.equal(read(bus, 0xff02, DMA), '7f 00');
});

test('on the first Game Boy nothing is there', () => {
  const bus = darkBus();
  for (let address = 0xff4c; address < 0xff80; address++) {
    bus.poke(address, 0);
    assert.equal(bus.peek(address), 0xff, hex(address));
  }
});

test('the registers without a known use keep what is written', () => {
  const bus = darkColorBus();
  for (const [address, kept] of [[0xff72, 0xff], [0xff73, 0xff], [0xff74, 0xff], [0xff75, 0xff], [0xff56, 0xff]]) {
    bus.poke(address, 0xff);
    assert.equal(bus.peek(address), kept, hex(address));
    bus.poke(address, 0);
    assert.equal(bus.peek(address), { 0xff75: 0x8f, 0xff56: 0x3e }[address] ?? 0, hex(address));
  }
});

// Memory

test('there are two banks of memory for the screen', () => {
  const bus = darkColorBus();
  bus.poke(0x8000, 0x11); bus.poke(0x9fff, 0x12);
  bus.poke(VBK, 1);
  assert.equal(bus.peek(VBK), 0xff);
  assert.equal(read(bus, 0x8000, 0x9fff), '00 00');
  bus.poke(0x8000, 0x21); bus.poke(0x9fff, 0x22);
  assert.equal(read(bus, 0x8000, 0x9fff), '21 22');
  bus.poke(VBK, 0xfe); // only the lowest bit counts
  assert.equal(bus.peek(VBK), 0xfe);
  assert.equal(read(bus, 0x8000, 0x9fff), '11 12');
});

test('d000 shows one of seven banks of memory, and c000 always the same', () => {
  const bus = darkColorBus();
  bus.poke(0xc000, 0xaa);
  for (let bank = 7; bank > 0; bank--) { bus.poke(SVBK, bank); bus.poke(0xd000, bank); bus.poke(0xdfff, bank + 0x10); }
  for (let bank = 0; bank < 8; bank++) {
    bus.poke(SVBK, bank);
    const shown = bank || 1;
    assert.equal(bus.peek(SVBK), 0xf8 | bank);
    assert.equal(read(bus, 0xc000, 0xd000, 0xdfff, 0xe000, 0xf000), `aa ${hex(shown)} ${hex(shown + 0x10)} aa ${hex(shown)}`);
  }
});

test('the first Game Boy has no banks', () => {
  const bus = darkBus();
  bus.poke(0x8000, 1); bus.poke(0xd000, 2);
  bus.poke(VBK, 1); bus.poke(SVBK, 3);
  assert.equal(read(bus, 0x8000, 0xd000), '01 02');
});

// Speed

const SWITCH = [0x3e, 0x01, 0xe0, 0x4d, 0x10, 0x00]; // ld a,1; ldh (4d),a; stop
/** A game that switches the speed and then runs `code`. */
function fast(code, before = SWITCH) {
  const gameboy = start({ ...COLOR, 0x0100: [0xc3, 0x50, 0x01], 0x0150: [...before, ...code] });
  gameboy.bus.poke(IF, 0);
  while (gameboy.cpu.r.pc !== 0x0150 + before.length) gameboy.step();
  return gameboy;
}
const untilAwake = (gameboy) => { let cycles = 0; while (gameboy.cpu.halted) cycles += gameboy.step(); return cycles; };

test('STOP switches the speed if the game has asked for it', () => {
  const gameboy = fast([0x00, ...SWITCH, 0x00]), { bus, cpu } = gameboy;
  assert.equal(bus.doubleSpeed, true);
  assert.equal(bus.peek(KEY1), 0xfe, 'the request is gone');
  assert.equal(cpu.stopped, false);
  untilAwake(gameboy);
  while (cpu.r.pc !== 0x0150 + 13) gameboy.step();
  assert.equal(bus.doubleSpeed, false);
  assert.equal(bus.peek(KEY1), 0x7e);
});

test('without a request STOP stops, and the speed stays', () => {
  const gameboy = fast([], [0x10, 0x00]);
  assert.equal(gameboy.cpu.stopped, true);
  assert.equal(gameboy.bus.doubleSpeed, false);
});

test('the switch clears the divider and takes 32768 cycles', () => {
  const gameboy = fast([]), { bus } = gameboy;
  assert.equal(bus.timer.counter, 0);
  assert.equal(untilAwake(gameboy), 0x8000);
});

test('an interrupt ends the wait for the switch', () => {
  const gameboy = fast([]), { bus } = gameboy;
  bus.interruptsOn = 4;
  for (let i = 0; i < 100; i++) gameboy.step();
  bus.poke(IF, 4);
  gameboy.step();
  assert.equal(gameboy.cpu.halted, false);
  bus.poke(IF, 0);
  gameboy.cpu.halt();
  assert.equal(untilAwakeOr(gameboy, 0x9000), 0x9000, 'what is left of the wait does not end a later HALT');
});
const untilAwakeOr = (gameboy, most) => { let cycles = 0; while (gameboy.cpu.halted && cycles < most) cycles += gameboy.step(); return cycles; };

test('with an interrupt waiting the switch takes no time, and the byte after STOP is run', () => {
  const gameboy = start({ ...COLOR, 0x0100: [0xc3, 0x50, 0x01], 0x0150: [0x3e, 0x01, 0xe0, 0x4d, 0x10, 0x3c] }), { cpu, bus } = gameboy;
  bus.interruptsOn = 4;
  bus.poke(IF, 4);
  for (let i = 0; i < 4; i++) gameboy.step();
  assert.deepEqual([bus.doubleSpeed, cpu.halted, cpu.r.pc], [true, false, 0x0155]);
  gameboy.step();
  assert.equal(cpu.r.a, 2);
});

test('at double speed the divider keeps up with the processor, and the picture does not', () => {
  const measure = (bus) => {
    const { counter } = bus.timer;
    toLine(bus, 10);
    let cycles = 0;
    do { bus.idle(); cycles++; } while (bus.ppu.line !== 10 || bus.ppu.dot !== 0);
    return [cycles, (bus.timer.counter - counter) & 3];
  };
  const bus = darkColorBus();
  bus.poke(LCDC, 0x80);
  assert.deepEqual(measure(bus), [FRAME, 0]);
  bus.doubleSpeed = true;
  assert.deepEqual(measure(bus), [2 * FRAME, 0]);
  const before = bus.timer.counter;
  pass(bus, 10);
  assert.equal(bus.timer.counter - before, 40);
});

test('at double speed the clock of a cartridge takes twice as many cycles for a second', () => {
  const bus = new Bus(makeCartridge({ type: 0x10, ramCode: 3 }), true), { clock } = bus.cartridge;
  bus.poke(LCDC, 0);
  bus.doubleSpeed = true;
  pass(bus, 2 * 1024 * 1024 - 1);
  assert.equal(clock.seconds, 0);
  pass(bus, 1);
  assert.equal(clock.seconds, 1);
});

test('at double speed the copy to the sprites takes 160 of the shorter cycles', () => {
  const bus = darkColorBus();
  bus.doubleSpeed = true;
  bus.write(DMA, 0xc0);
  pass(bus, 1);
  let cycles = 0;
  do { bus.idle(); cycles++; } while (bus.dmaBusy);
  assert.equal(cycles, 161);
});

test('the link cable has a faster pace, and each pace doubles with the speed', () => {
  const time = (control, double) => {
    const bus = darkColorBus();
    bus.doubleSpeed = double;
    bus.timer.written(4);
    bus.poke(0xff02, control);
    let cycles = 0;
    while (bus.peek(0xff02) & 0x80) { bus.idle(); cycles++; }
    return cycles;
  };
  assert.deepEqual([time(0x81, false), time(0x81, true), time(0x83, false), time(0x83, true)], [1024, 1024, 32, 32]);
  assert.equal(darkBus().peek(0xff02) & 2, 2, 'which the first Game Boy lacks');
});

// The copy to the sprites

test('on the Color the memory for the game has a bus of its own during the copy', () => {
  const bus = darkColorBus({ bytes: { 0x0200: 0x77 } });
  bus.poke(0xc123, 0x55);
  bus.write(DMA, 0x02); // from the ROM
  pass(bus, 3);
  assert.equal(bus.read(0xc123), 0x55);
  assert.notEqual(bus.read(0x0200), 0x77);
  bus.write(0xc123, 0x56);
  assert.equal(bus.peek(0xc123), 0x56);
  pass(bus, 200);
  bus.poke(0xc005, 0x99);
  bus.write(DMA, 0xc0); // from the memory for the game
  pass(bus, 3);
  assert.equal(bus.read(0x0200), 0x77);
  assert.notEqual(bus.read(0xc123), 0x56);
});

test('on the Color the pages from e0 on give ff', () => {
  const bus = darkColorBus();
  bus.poke(0xc000, 0x12);
  bus.write(DMA, 0xe0);
  pass(bus, 170);
  assert.equal(bus.oam[0], 0xff);
});

test('the fault of STAT is gone', () => {
  const asks = (bus) => {
    bus.poke(LCDC, 0x80);
    toLine(bus, 145);
    bus.poke(IF, 0);
    bus.poke(STAT, 0);
    return bus.peek(IF) & 2;
  };
  assert.deepEqual([asks(darkBus()), asks(darkColorBus())], [2, 0]);
});
