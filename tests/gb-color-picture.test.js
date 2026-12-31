import test from 'node:test';
import assert from 'node:assert/strict';
import { darkBus, darkColorBus, dots, mode, pass, picture, setMap, setObject, setTile, solid, toLine, BCPD, BCPS, LCDC, OCPD, OCPS, VBK, WX, WY, FRAME } from './helpers-screen.js';
import { hex } from './helpers-cpu.js';

const SPRITE = 32; // the colours of the sprites begin here
const row = (line, from, length) => line.slice(from, from + length);
const inBank = (bus, bank, action) => { bus.poke(VBK, bank); action(); bus.poke(VBK, 0); };
const SLOPE = ['01230123', ...Array(7).fill('00000000')];

// Palettes

test('the colours are written and read through an index', () => {
  const bus = darkColorBus();
  for (const [index, data, from] of [[BCPS, BCPD, 0], [OCPS, OCPD, SPRITE]]) {
    bus.poke(index, 0x0a); // the second palette, second colour
    assert.equal(hex(bus.peek(data)), hex(from + 5));
    bus.poke(data, 0x34);
    assert.equal(hex(bus.peek(data)), '34');
    assert.equal(hex(bus.peek(index)), '4a', 'the index stays');
    bus.poke(index, 0x8a);
    bus.poke(data, 0x35);
    assert.equal(hex(bus.peek(index)), 'cb', 'the index goes on by itself after a write');
    bus.poke(data, 0xff);
    bus.poke(index, 0x0b);
    assert.equal(hex(bus.peek(data)), 'ff');
    bus.poke(index, 0xbf);
    bus.poke(data, 0);
    assert.equal(hex(bus.peek(index)), 'c0', 'and starts again after the last one');
  }
});

test('a colour has 15 bits', () => {
  const bus = darkColorBus();
  bus.poke(BCPS, 0x80);
  bus.poke(BCPD, 0xff); bus.poke(BCPD, 0xff);
  assert.equal(dots(bus)[0][0], 0x7fff);
});

test('while a line is drawn the colours cannot be reached, but the index still goes on', () => {
  const bus = darkColorBus();
  bus.poke(LCDC, 0x80);
  toLine(bus, 10);
  while (mode(bus) !== 3) bus.idle();
  bus.poke(BCPS, 0x82);
  bus.write(BCPD, 0x7f);
  assert.equal(bus.read(BCPD), 0xff);
  assert.equal(hex(bus.peek(BCPS)), 'c3');
  while (mode(bus) !== 0) bus.idle();
  bus.poke(BCPS, 0x02);
  assert.equal(bus.read(BCPD), 1);
});

test('a change of a colour shows from there on', () => {
  const bus = darkColorBus();
  setTile(bus, 0, solid(1));
  bus.poke(LCDC, 0x91);
  toLine(bus, 50);
  bus.poke(BCPS, 0x82);
  bus.poke(BCPD, 0x99);
  toLine(bus, 144); toLine(bus, 0); toLine(bus, 50);
  bus.poke(BCPS, 0x82);
  bus.poke(BCPD, 0x44);
  toLine(bus, 144);
  assert.deepEqual([bus.ppu.screen[49 * 160], bus.ppu.screen[50 * 160]], [0x99, 0x44]);
});

// The background

test('each place of the map chooses one of eight palettes', () => {
  const bus = darkColorBus();
  setTile(bus, 1, SLOPE);
  for (let i = 0; i < 8; i++) setMap(bus, 0x9800 + i, 1, i);
  const [first] = dots(bus);
  for (let i = 0; i < 8; i++) assert.deepEqual(row(first, i * 8, 8), [0, 1, 2, 3, 0, 1, 2, 3].map((color) => i * 4 + color));
});

test('each place of the map chooses the bank of its tile', () => {
  const bus = darkColorBus();
  setTile(bus, 1, solid(1));
  inBank(bus, 1, () => setTile(bus, 1, solid(2)));
  setMap(bus, 0x9800, 1, 0x00);
  setMap(bus, 0x9801, 1, 0x08);
  assert.deepEqual([dots(bus)[0][0], dots(bus)[0][8]], [1, 2]);
});

test('each place of the map can mirror its tile', () => {
  const bus = darkColorBus();
  setTile(bus, 1, ['01230000', '11111111', ...Array(5).fill('00000000'), '30000002']);
  [0x00, 0x20, 0x40, 0x60].forEach((flags, i) => setMap(bus, 0x9800 + i, 1, flags));
  const lines = dots(bus);
  assert.deepEqual([0, 1, 2, 3].map((i) => row(lines[0], i * 8, 8).join('')), ['01230000', '00003210', '30000002', '20000003']);
  assert.deepEqual([0, 1, 2, 3].map((i) => row(lines[1], i * 8, 8).join('')), ['11111111', '11111111', '00000000', '00000000']);
});

test('the window has these choices as well', () => {
  const bus = darkColorBus();
  setTile(bus, 1, solid(1));
  inBank(bus, 1, () => setTile(bus, 1, SLOPE));
  setMap(bus, 0x9c01, 1, 0x2b);
  bus.poke(WX, 7 + 80);
  const [first] = dots(bus, 0xf1);
  assert.deepEqual(row(first, 88, 8), [3, 2, 1, 0, 3, 2, 1, 0].map((color) => 12 + color));
});

test('the old palette registers change nothing', () => {
  const bus = darkColorBus();
  setTile(bus, 0, solid(1));
  bus.poke(0xff47, 0x00);
  assert.equal(dots(bus)[0][0], 1);
});

// The sprites

test('a sprite chooses one of eight palettes and the bank of its tile', () => {
  const bus = darkColorBus();
  setTile(bus, 2, solid(1));
  inBank(bus, 1, () => setTile(bus, 2, solid(3)));
  for (let i = 0; i < 8; i++) setObject(bus, i, 16, 8 + i * 8, 2, i | (i & 1 ? 0x08 : 0));
  const [first] = dots(bus, 0x93);
  for (let i = 0; i < 8; i++) assert.equal(first[i * 8], SPRITE + i * 4 + (i & 1 ? 3 : 1));
});

test('of two sprites the first in the memory is in front, wherever they are', () => {
  const bus = darkColorBus();
  setTile(bus, 2, solid(1));
  setTile(bus, 3, ['00001111', ...Array(7).fill('00000000')]);
  setObject(bus, 0, 16, 24, 2, 1); // further right, but first
  setObject(bus, 1, 16, 20, 2, 2);
  setObject(bus, 2, 16, 40, 3, 3); // see-through on its left half
  setObject(bus, 3, 16, 40, 2, 4);
  const [first] = dots(bus, 0x93);
  assert.deepEqual([first[12], first[15], first[16], first[23]], [8, 8, 4, 4].map((n) => SPRITE + n + 1));
  assert.deepEqual([first[32], first[36]], [SPRITE + 17, SPRITE + 13]);
});

test('a sprite can hide behind the background, by its own flag or that of the map', () => {
  const show = (flags, attributes, lcdc = 0x93) => {
    const bus = darkColorBus();
    setTile(bus, 1, SLOPE);
    setTile(bus, 2, solid(1));
    setMap(bus, 0x9800, 1, attributes);
    setObject(bus, 0, 16, 8, 2, flags);
    return row(dots(bus, lcdc)[0], 0, 4).map((dot) => (dot >= SPRITE ? 'S' : dot)).join('');
  };
  assert.equal(show(0x00, 0x00), 'SSSS');
  assert.equal(show(0x80, 0x00), 'S123', 'colour 0 never hides it');
  assert.equal(show(0x00, 0x80), 'S123');
  assert.equal(show(0x80, 0x80), 'S123');
  assert.equal(show(0x80, 0x80, 0x92), 'SSSS', 'the lowest bit of LCDC puts all sprites in front');
});

test('without the lowest bit of LCDC the background and the window stay', () => {
  const bus = darkColorBus();
  setTile(bus, 0, solid(1));
  setTile(bus, 1, solid(2));
  for (let i = 0; i < 32; i++) setMap(bus, 0x9c00 + i, 1, 0);
  bus.poke(WX, 87);
  const [first] = dots(bus, 0xf0);
  assert.deepEqual([first[0], first[100]], [1, 2]);
});

test('switched off sprites still take their time', () => {
  const time = (bus, lcdc) => {
    for (let i = 0; i < 10; i++) setObject(bus, i, 26, 8 + 8 * i, 0);
    bus.poke(LCDC, lcdc);
    toLine(bus, 10);
    const { drawn } = bus.ppu;
    toLine(bus, 11);
    return bus.ppu.drawn - drawn;
  };
  assert.equal(time(darkColorBus(), 0x91), time(darkColorBus(), 0x93));
  assert.ok(time(darkBus(), 0x91) < time(darkBus(), 0x93));
});

test('they are not seen', () => {
  const bus = darkColorBus();
  setTile(bus, 2, solid(1));
  setObject(bus, 0, 16, 8, 2, 0);
  assert.equal(dots(bus, 0x91)[0][0], 0);
});

test('the screen is white while it is off', () => {
  const bus = darkColorBus();
  setTile(bus, 0, solid(1));
  picture(bus);
  bus.poke(LCDC, 0);
  assert.equal(bus.ppu.screen[0], 0x7fff);
  assert.equal(bus.ppu.screen.at(-1), 0x7fff);
});

test('the picture is the same at double speed', () => {
  const draw = (double) => {
    const bus = darkColorBus();
    for (let i = 0; i < 64; i++) setTile(bus, i, Array.from({ length: 8 }, (_, y) => Array.from({ length: 8 }, (_, x) => (x * i + y) & 3).join('')));
    for (let i = 0; i < 0x400; i++) setMap(bus, 0x9800 + i, i & 63, (i * 13) & 0xff);
    for (let i = 0; i < 40; i++) setObject(bus, i, 16 + i * 3, 8 + i * 3, i, i * 11);
    bus.poke(WX, 90); bus.poke(WY, 70);
    bus.doubleSpeed = double;
    return dots(bus, 0xb3);
  };
  assert.deepEqual(draw(true), draw(false));
});

// The first Game Boy

test('on the first Game Boy a dot also tells which palette it comes from', () => {
  const bus = darkBus();
  setTile(bus, 1, solid(1));
  setTile(bus, 2, solid(2));
  bus.poke(0x9800, 1); bus.poke(0x9801, 1); bus.poke(0x9802, 1);
  setObject(bus, 0, 16, 16, 2, 0x00);
  setObject(bus, 1, 16, 24, 2, 0x10);
  const [first] = dots(bus, 0x93);
  assert.deepEqual([first[0], first[8], first[16]], [1, 4 + 2, 8 + 2]);
});

test('a frame passes with every flag of the map set, and without a pause', () => {
  const bus = darkColorBus();
  for (let i = 0; i < 0x800; i++) setMap(bus, 0x9800 + i, 0, 0xff);
  bus.poke(LCDC, 0x91);
  toLine(bus, 0);
  pass(bus, FRAME);
  assert.equal(bus.ppu.screen[0], 28);
});

test('the bit of the map without a meaning changes nothing', () => {
  const pictures = [0x00, 0x10].map((attributes) => {
    const bus = darkColorBus();
    setTile(bus, 1, SLOPE);
    setMap(bus, 0x9800, 1, attributes);
    return dots(bus).slice(0, 8);
  });
  assert.deepEqual(pictures[0], pictures[1]);
  assert.deepEqual(row(pictures[0][0], 0, 4), [0, 1, 2, 3]);
});
