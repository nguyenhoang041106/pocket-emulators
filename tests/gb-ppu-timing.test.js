import test from 'node:test';
import assert from 'node:assert/strict';
import { darkBus, pass, mode, toLine, setObject, setTile, solid, FRAME, LINE, LCDC, STAT, SCX, LY, LYC, WX, WY, IF } from './helpers-screen.js';
import { makeCartridge } from './helpers-cartridge.js';
import { Bus } from '../src/gameboy/bus.js';

const on = (lcdc = 0x91) => { const bus = darkBus(); bus.poke(LCDC, lcdc); return bus; };

/** The length of each mode in one line, in dots. */
function modes(bus) {
  const lengths = {};
  for (let i = 0; i < LINE; i++) {
    lengths[mode(bus)] = (lengths[mode(bus)] ?? 0) + 4;
    bus.idle();
  }
  return lengths;
}
/** The exact number of dots that drawing one line takes. */
function drawing(bus, line = 10) {
  toLine(bus, line);
  while (bus.ppu.mode !== 3) bus.idle();
  const before = bus.ppu.drawn;
  while (bus.ppu.mode === 3) bus.idle();
  return bus.ppu.drawn - before;
}

test('a frame has 154 lines of 456 dots, and the screen shows the first 144', () => {
  const bus = on();
  toLine(bus, 153);
  pass(bus, LINE);
  for (let line = 0; line < 153; line++) {
    assert.equal(bus.peek(LY), line);
    pass(bus, LINE - 1);
    assert.equal(bus.peek(LY), line);
    pass(bus, 1);
  }
  assert.equal(bus.ppu.line, 153);
  pass(bus, LINE);
  assert.deepEqual([bus.ppu.line, bus.ppu.dot, bus.peek(LY)], [0, 0, 0]);
});

test('LY goes back to 0 soon after line 153 has begun', () => {
  const bus = on();
  toLine(bus, 153);
  assert.equal(bus.peek(LY), 153);
  pass(bus, 1);
  assert.equal(bus.peek(LY), 0);
  assert.equal(mode(bus), 1, 'it is still the pause between two pictures');
});

test('a line goes through the modes 2, 3 and 0', () => {
  const bus = on();
  toLine(bus, 5);
  assert.deepEqual(modes(bus), { 2: 80, 3: 172, 0: 204 });
  toLine(bus, 144);
  for (let line = 144; line < 154; line++) assert.deepEqual(modes(bus), { 1: 456 });
  assert.equal(mode(bus), 2);
});

test('scrolling by a part of a tile makes drawing longer', () => {
  const bus = on();
  for (let scx = 0; scx < 16; scx++) {
    bus.poke(SCX, scx);
    assert.equal(drawing(bus), 172 + (scx & 7), `SCX ${scx}`);
  }
});

test('the window makes drawing 6 dots longer, only on lines that have it', () => {
  const bus = darkBus();
  bus.poke(WY, 20);
  bus.poke(WX, 50);
  bus.poke(LCDC, 0xb1);
  assert.equal(drawing(bus, 19), 172);
  assert.equal(drawing(bus, 20), 178);
  bus.poke(WX, 167);
  assert.equal(drawing(bus, 21), 172);
});

test('every sprite on a line takes 6 to 11 dots, by its place on the tile behind it', () => {
  const time = (scx, ...xs) => {
    const bus = darkBus();
    xs.forEach((x, i) => setObject(bus, i, 26, x, 0));
    bus.poke(SCX, scx);
    bus.poke(LCDC, 0x93);
    return drawing(bus) - 172 - (scx & 7);
  };
  const byPlace = [11, 10, 9, 8, 7, 6, 6, 6];
  for (let x = 1; x < 168; x++) assert.equal(time(0, x), byPlace[x & 7], `x ${x}`);
  for (let scx = 0; scx < 8; scx++) {
    assert.equal(time(scx, 0), 11, 'at the very left it is always 11');
    assert.equal(time(scx, 40), byPlace[scx], `SCX ${scx}`);
  }
  assert.equal(time(0, 168), 0, 'outside the screen');
  assert.equal(time(0, 40, 40), 17, 'the second one on the same tile');
  assert.equal(time(0, 44, 41), 16, 'from left to right, not in the order of the memory');
  assert.equal(time(0, 40, 48), 22, 'on two tiles');
  assert.equal(time(0, ...Array(12).fill(0).map((_, i) => 40 + 8 * i)), 110, 'no more than ten');
});

test('a sprite holds up only what is drawn after it', () => {
  const at = (cycles, ...xs) => {
    const bus = darkBus();
    xs.forEach((x, i) => setObject(bus, 5 + i, 26, x, 0));
    bus.poke(LCDC, 0x93);
    toLine(bus, 10);
    pass(bus, 20 + cycles);
    return bus.ppu.x;
  };
  assert.deepEqual([at(10), at(20)], [28, 68]);
  assert.deepEqual([at(10, 48), at(20, 48)], [28, 68 - 11]);
  assert.deepEqual([at(10, 48, 24), at(20, 48, 24)], [28 - 11, 68 - 22]);
});

test('with sprites switched off they take no time', () => {
  const bus = darkBus();
  setObject(bus, 0, 26, 40, 0);
  bus.poke(LCDC, 0x91);
  assert.equal(drawing(bus), 172);
});

test('with the screen off nothing moves, and it starts again at the top', () => {
  const bus = on();
  pass(bus, 50 * LINE + 30);
  bus.poke(LCDC, 0x11);
  assert.deepEqual([bus.peek(LY), mode(bus)], [0, 0]);
  pass(bus, 1000);
  assert.deepEqual([bus.peek(LY), mode(bus)], [0, 0]);
  bus.poke(LCDC, 0x91);
  assert.deepEqual([bus.peek(LY), mode(bus)], [0, 0]);
  pass(bus, LINE - 1);
  assert.equal(bus.peek(LY), 1);
  bus.poke(LCDC, 0x82);
  assert.equal(bus.peek(LY), 1, 'only the switch starts it again');
  pass(bus, LINE);
  assert.equal(bus.peek(LY), 2);
});

test('the first line after switching on is one cycle shorter, and nobody looks for its sprites', () => {
  const bus = on();
  for (let i = 0; i < 40; i++) setObject(bus, i, 16, 8, 1);
  setTile(bus, 1, solid(3));
  bus.poke(LCDC, 0x11);
  bus.poke(LCDC, 0x93);
  const modes = [];
  for (let i = 0; i < LINE + 21; i++, bus.idle()) if (mode(bus) !== modes.at(-1)?.[0]) modes.push([mode(bus), i]);
  assert.deepEqual(modes, [[0, 0], [3, 19], [0, 62], [2, LINE - 1], [3, LINE + 19]]);
});

test('the first line after switching on can have the window', () => {
  const first = (wy) => {
    const bus = darkBus();
    bus.poke(WY, wy);
    bus.poke(WX, 50);
    bus.poke(LCDC, 0xb1);
    while (bus.ppu.mode !== 3) bus.idle();
    const before = bus.ppu.drawn;
    while (bus.ppu.mode === 3) bus.idle();
    return bus.ppu.drawn - before;
  };
  assert.deepEqual([first(0), first(1)], [178, 172]);
});

test('the start-up program hands over shortly before the first line', () => {
  const bus = new Bus(makeCartridge());
  assert.equal(bus.peek(STAT), 0x85);
  let cycles = 0;
  while (mode(bus) === 1) { bus.idle(); cycles++; }
  assert.deepEqual([mode(bus), bus.peek(LY), cycles], [2, 0, 15]);
});

// Interrupts: this batch only asks for them

const asked = (bus) => { const bits = bus.peek(IF) & 0x1f; bus.poke(IF, 0); return bits; };

test('the end of the picture asks for interrupt 0', () => {
  const bus = on();
  toLine(bus, 143);
  pass(bus, LINE - 1);
  assert.equal(asked(bus), 0);
  pass(bus, 1);
  assert.equal(asked(bus), 1);
  pass(bus, FRAME - 1);
  assert.equal(asked(bus), 0);
  pass(bus, 1);
  assert.equal(asked(bus), 1);
});

/** The lines and dots at which interrupt 1 is asked for in one whole frame. */
function requests(stat, lyc = 200, prepare = () => {}) {
  const bus = on();
  prepare(bus);
  bus.poke(LYC, lyc);
  bus.poke(STAT, stat);
  toLine(bus, 0);
  bus.poke(IF, 0);
  const found = [];
  for (let i = 0; i < FRAME; i++) {
    bus.idle();
    if (asked(bus) & 2) found.push(`${bus.ppu.line}:${bus.ppu.dot}`);
  }
  return found;
}
const range = (from, to) => Array.from({ length: to - from }, (_, i) => from + i);

test('each mode can ask for interrupt 1 when it begins', () => {
  assert.deepEqual(requests(0x00), []);
  assert.deepEqual(requests(0x08), range(0, 144).map((line) => `${line}:252`));
  assert.deepEqual(requests(0x10), ['144:0']);
  assert.deepEqual(requests(0x10, 77), ['144:0'], 'the chosen line is another reason');
  assert.deepEqual(requests(0x20), [...range(1, 145).map((line) => `${line}:0`), '0:0'], 'line 144 counts too, though no sprites are looked up there');
  assert.deepEqual(requests(0x30), range(1, 145).map((line) => `${line}:0`), 'both reasons of line 144 make one request');
});

test('a chosen line can ask for interrupt 1', () => {
  assert.deepEqual(requests(0x40, 77), ['77:0']);
  assert.deepEqual(requests(0x40, 153), ['153:0']);
  assert.deepEqual(requests(0x40, 0), ['153:4'], 'LY is 0 early');
  assert.deepEqual(requests(0x00, 77), []);
});

test('no new request while another reason still holds', () => {
  assert.deepEqual(requests(0x18), range(0, 144).map((line) => `${line}:252`), 'the pause follows the end of a line at once');
  assert.deepEqual(requests(0x28), [...range(0, 144).map((line) => `${line}:252`), '0:0'], 'so does the next line');
  assert.ok(!requests(0x48, 77).includes('77:252'));
});

test('STAT shows whether LY is the chosen line', () => {
  const same = (bus) => (bus.peek(STAT) >> 2) & 1;
  const bus = on();
  bus.poke(LYC, 3);
  assert.equal(same(bus), 0);
  toLine(bus, 3);
  assert.equal(same(bus), 1);
  bus.poke(LYC, 4);
  assert.equal(same(bus), 0);
  bus.poke(LYC, 3);
  assert.equal(same(bus), 1);
  toLine(bus, 4);
  assert.equal(same(bus), 0);
});

test('choosing the line that is being drawn asks at once', () => {
  const bus = on();
  toLine(bus, 30);
  bus.poke(LYC, 0);
  bus.poke(STAT, 0x40);
  asked(bus);
  bus.poke(LYC, 30);
  assert.equal(asked(bus), 2);
  bus.poke(LYC, 30);
  assert.equal(asked(bus), 0);
});

test('with the screen off nothing is asked for, and with it on again line 0 can be', () => {
  const bus = on();
  bus.poke(STAT, 0x50);
  toLine(bus, 30);
  asked(bus);
  bus.poke(LYC, 30);
  assert.equal(asked(bus), 2);
  bus.poke(LCDC, 0x11);
  assert.equal(bus.peek(STAT) & 0x7b, 0x50);
  bus.poke(LYC, 9);
  bus.poke(LYC, 0);
  bus.poke(STAT, 0x57);
  assert.equal(asked(bus), 0);
  assert.equal(bus.peek(STAT) & 0x7b, 0x50, 'the choice stays, and the mode is 0');
  bus.poke(LCDC, 0x91);
  assert.equal(asked(bus), 2);
});

test('writing to STAT can ask by mistake, as on the original Game Boy', () => {
  const at = (prepare) => { const bus = on(); bus.poke(LYC, 200); toLine(bus, 30); prepare(bus); asked(bus); bus.poke(STAT, 0x00); return asked(bus); };
  assert.equal(at(() => {}), 2, 'mode 2');
  assert.equal(at((bus) => pass(bus, 30)), 0, 'not while drawing');
  assert.equal(at((bus) => { pass(bus, 30); bus.poke(LYC, 30); }), 2, 'but in the chosen line');
  assert.equal(at((bus) => pass(bus, 80)), 2, 'mode 0');
  assert.equal(at((bus) => toLine(bus, 150)), 2, 'mode 1');
  assert.equal(at((bus) => bus.poke(LCDC, 0)), 0, 'screen off');
});

test('the modes and the comparison in STAT cannot be written', () => {
  const bus = on();
  toLine(bus, 8);
  bus.poke(STAT, 0x05);
  assert.equal(bus.peek(STAT) & 7, 2);
  bus.poke(LY, 99);
  assert.equal(bus.peek(LY), 8);
});

// What the processor can reach

test('while the screen uses its memory, the processor reads ff and writes nothing', () => {
  const bus = darkBus();
  bus.poke(0x8000, 0x12);
  bus.poke(0xfe00, 0x34);
  bus.poke(LCDC, 0x91);
  const open = (address) => { const old = bus.peek(address); bus.write(address, 0x77); const written = bus.peek(address) === 0x77; bus.poke(address, old); const seen = bus.read(address) === old; assert.equal(written, seen); return seen; };
  const both = () => [open(0x8000), open(0xfe00)];
  toLine(bus, 40);
  assert.deepEqual(both(), [true, false], 'mode 2');
  pass(bus, 30);
  assert.equal(mode(bus), 3);
  assert.deepEqual(both(), [false, false], 'mode 3');
  assert.equal(bus.read(0x9fff), 0xff);
  assert.equal(bus.read(0xfe9f), 0xff);
  pass(bus, 40);
  assert.deepEqual(both(), [true, true], 'mode 0');
  toLine(bus, 146);
  assert.deepEqual(both(), [true, true], 'mode 1');
  toLine(bus, 40);
  bus.idle();
  assert.equal(bus.read(0xff00), 0xcf, 'the registers are never blocked');
  toLine(bus, 40);
  pass(bus, 30);
  bus.cartridge = makeCartridge({ type: 0x09, ramCode: 2 });
  bus.poke(0xa000, 0x12);
  assert.equal(bus.read(0xa000), 0x12, 'nor is the cartridge');
  bus.poke(LCDC, 0x00);
  assert.deepEqual(both(), [true, true], 'off');
});
