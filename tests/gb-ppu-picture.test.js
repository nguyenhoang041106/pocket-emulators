import test from 'node:test';
import assert from 'node:assert/strict';
import { Bus } from '../src/gameboy/bus.js';
import { makeCartridge } from './helpers-cartridge.js';
import { darkBus, picture, lines, pass, toLine, setTile, setObject, solid, LCDC, SCX, SCY, WX, WY, BGP, OBP0, OBP1, FRAME } from './helpers-screen.js';

const ARROW = ['00012333', '01233210', '33333333', '00000000', '11111111', '22222222', '10101010', '30000001'];
const cells = (bus, map, entries) => { for (const [column, row, tile] of entries) bus.poke(map + row * 32 + column, tile); };
/** The part of a picture that begins at x and y. */
const cut = (image, x, y, width = 8, height = 8) => image.slice(y, y + height).map((line) => line.slice(x, x + width));

test('an empty memory gives an empty picture', () => {
  assert.deepEqual(picture(darkBus()), Array(144).fill('0'.repeat(160)));
});

test('the background is made of the tiles that the map names', () => {
  const bus = darkBus();
  setTile(bus, 1, ARROW);
  cells(bus, 0x9800, [[0, 0, 1], [19, 17, 1], [3, 2, 1]]);
  const image = picture(bus);
  assert.deepEqual(cut(image, 0, 0), ARROW);
  assert.deepEqual(cut(image, 152, 136), ARROW);
  assert.deepEqual(cut(image, 24, 16), ARROW);
  assert.equal(image.join('').replace(/0/g, '').length, 3 * ARROW.join('').replace(/0/g, '').length, 'and nothing else');
});

test('there are two maps, and two ways to number the tiles', () => {
  const show = (lcdc) => {
    const bus = darkBus();
    for (const [tile, color] of [[5, 1], [128 + 5, 0], [256 + 5, 2], [0xc0, 3]]) setTile(bus, tile, solid(color));
    cells(bus, 0x9800, [[0, 0, 5], [1, 0, 0xc0]]);
    cells(bus, 0x9c00, [[0, 0, 0xc0], [1, 0, 5]]);
    return picture(bus, lcdc)[0].slice(0, 16);
  };
  assert.equal(show(0x91), '1'.repeat(8) + '3'.repeat(8));
  assert.equal(show(0x81), '2'.repeat(8) + '3'.repeat(8), 'numbers from 80 on mean the same tiles both ways');
  assert.equal(show(0x99), '3'.repeat(8) + '1'.repeat(8));
  assert.equal(show(0x89), '3'.repeat(8) + '2'.repeat(8));
});

test('the two ways to number the tiles part at 7f and 80', () => {
  const bus = darkBus();
  setTile(bus, 0x7f, solid(1));
  setTile(bus, 0x80, solid(2));
  setTile(bus, 0x17f, solid(3));
  cells(bus, 0x9800, [[0, 0, 0x7f], [1, 0, 0x80]]);
  assert.equal(picture(bus, 0x91)[0].slice(0, 16), '1111111122222222');
  bus.poke(LCDC, 0);
  assert.equal(picture(bus, 0x81)[0].slice(0, 16), '3333333322222222');
});

test('the background scrolls, and goes round at its edges', () => {
  const bus = darkBus();
  setTile(bus, 1, ARROW);
  cells(bus, 0x9800, [[0, 0, 1], [31, 31, 1]]);
  bus.poke(SCX, 0xf3);
  bus.poke(SCY, 0xfa);
  const image = picture(bus);
  assert.deepEqual(cut(image, 13, 6), ARROW);
  assert.deepEqual(cut(image, 5, 0, 8, 6), ARROW.slice(2));
  for (const [scx, scy] of [[3, 1], [7, 7], [8, 8], [250, 250]]) {
    const other = darkBus();
    setTile(other, 1, ARROW);
    cells(other, 0x9800, [[2, 2, 1]]);
    other.poke(SCX, scx);
    other.poke(SCY, scy);
    assert.deepEqual(cut(picture(other), (16 - scx) & 0xff, (16 - scy) & 0xff), ARROW);
  }
});

test('the palette turns colours into shades', () => {
  const bus = darkBus();
  setTile(bus, 1, ['01230123', ...solid(0).slice(1)]);
  cells(bus, 0x9800, [[0, 0, 1]]);
  bus.poke(BGP, 0b00011011);
  const image = picture(bus);
  assert.equal(image[0].slice(0, 9), '321032103');
});

test('the background can be switched off', () => {
  const bus = darkBus();
  setTile(bus, 0, solid(3));
  setTile(bus, 1, solid(1));
  setObject(bus, 0, 16, 8, 1, 0x80);
  bus.poke(WX, 7);
  assert.equal(picture(bus, 0xb2)[0], '1'.repeat(8) + '0'.repeat(152), 'the window goes with it, and sprites behind it can be seen');
});

test('the window covers the background from its corner on', () => {
  const bus = darkBus();
  setTile(bus, 1, ARROW);
  setTile(bus, 2, solid(1));
  for (let i = 0; i < 1024; i++) bus.poke(0x9800 + i, 2);
  cells(bus, 0x9c00, [[0, 0, 1], [2, 1, 1]]);
  bus.poke(SCX, 5); // the window does not scroll
  bus.poke(SCY, 9);
  bus.poke(WX, 27);
  bus.poke(WY, 30);
  const image = picture(bus, 0xf1);
  assert.equal(image[29], '1'.repeat(160));
  assert.deepEqual(cut(image, 20, 30), ARROW);
  assert.deepEqual(cut(image, 36, 38), ARROW);
  assert.ok(image.slice(30).every((line) => line.startsWith('1'.repeat(20))));
  assert.equal(picture(bus, 0xd1)[30], '1'.repeat(160), 'switched off');
});

test('the window has its own choice of map but shares the numbering of the tiles', () => {
  const show = (lcdc) => {
    const bus = darkBus();
    setTile(bus, 3, solid(1));
    setTile(bus, 256 + 3, solid(2));
    cells(bus, 0x9800, [[0, 0, 3]]);
    bus.poke(WX, 7);
    return picture(bus, lcdc)[0].slice(0, 9);
  };
  assert.equal(show(0xb1), '111111110');
  assert.equal(show(0xa1), '222222220');
  assert.equal(show(0xf1), '000000000');
});

test('the window at the left edge loses its first dots, and at the right edge one is left', () => {
  const show = (wx, scx = 0) => {
    const bus = darkBus();
    setTile(bus, 1, ARROW);
    cells(bus, 0x9c00, [[0, 0, 1], [-1, 0, 1]]);
    bus.poke(WX, wx);
    bus.poke(SCX, scx);
    bus.poke(BGP, 0xe4);
    return picture(bus, 0xf1)[7]; // 30000001
  };
  assert.equal(show(7).slice(0, 9), '300000010');
  assert.equal(show(8).slice(0, 10), '0300000010');
  assert.equal(show(6).slice(0, 8), '00000010');
  assert.equal(show(1).slice(0, 8), '01000000');
  assert.equal(show(0).slice(0, 8), '10000000');
  assert.equal(show(0, 3).slice(0, 8), '00000000', 'at 0 the scrolling of the background moves it as well');
  assert.equal(show(166), '0'.repeat(159) + '3');
  assert.equal(show(167), '0'.repeat(160));
});

test('the window counts only the lines on which it was shown', () => {
  const bus = darkBus();
  setTile(bus, 1, ARROW);
  for (let i = 0; i < 1024; i++) bus.poke(0x9c00 + i, 1);
  bus.poke(WX, 7);
  bus.poke(WY, 10);
  bus.poke(LCDC, 0xf1);
  toLine(bus, 144);
  toLine(bus, 13);
  bus.poke(WX, 200);
  toLine(bus, 50);
  bus.poke(WX, 7);
  toLine(bus, 144);
  const image = lines(bus);
  assert.deepEqual(cut(image, 0, 10, 8, 4), [...ARROW.slice(0, 3), '00000000']);
  assert.deepEqual(cut(image, 0, 50), [...ARROW.slice(3), ...ARROW.slice(0, 3)]);
});

test('switching the background off makes the window white, but it goes on counting', () => {
  const bus = darkBus();
  setTile(bus, 1, ARROW);
  for (let i = 0; i < 1024; i++) bus.poke(0x9c00 + i, 1);
  bus.poke(WX, 7);
  bus.poke(LCDC, 0xf1);
  toLine(bus, 144);
  toLine(bus, 13);
  bus.poke(LCDC, 0xf0);
  toLine(bus, 15);
  bus.poke(LCDC, 0xf1);
  toLine(bus, 144);
  assert.deepEqual(cut(lines(bus), 0, 12, 8, 5), [ARROW[4], '00000000', '00000000', ARROW[7], ARROW[0]]);
});

test('the window starts only if its line was reached exactly, and is then on for the rest of the picture', () => {
  const bus = darkBus();
  setTile(bus, 1, solid(1));
  for (let i = 0; i < 1024; i++) bus.poke(0x9c00 + i, 1);
  bus.poke(WX, 7);
  bus.poke(WY, 100);
  bus.poke(LCDC, 0xf1);
  toLine(bus, 144);
  toLine(bus, 50);
  bus.poke(WY, 20); // too late
  toLine(bus, 144);
  assert.ok(lines(bus).every((line) => line === '0'.repeat(160)));
  toLine(bus, 30);
  bus.poke(WY, 143); // it has begun already
  toLine(bus, 144);
  assert.equal(lines(bus).findIndex((line) => line[0] === '1'), 20);
  assert.equal(lines(bus)[142][0], '1');
});

test('the window must be switched on while its line is reached, at any moment of that line', () => {
  const firstLine = (steps, start = 0xd1) => {
    const bus = darkBus();
    setTile(bus, 1, solid(1));
    for (let i = 0; i < 1024; i++) bus.poke(0x9c00 + i, 1);
    bus.poke(WX, 7);
    bus.poke(WY, 60);
    bus.poke(LCDC, start);
    toLine(bus, 144);
    for (const [line, register, value] of steps) { toLine(bus, line); pass(bus, 100); bus.poke(register, value); } // when the line has been drawn
    toLine(bus, 144);
    return lines(bus).findIndex((line) => line[0] === '1');
  };
  assert.equal(firstLine([]), -1, 'off all the time');
  assert.equal(firstLine([[60, LCDC, 0xf1]]), 61, 'on late in its line');
  assert.equal(firstLine([[61, LCDC, 0xf1]]), -1, 'on after its line');
  assert.equal(firstLine([[30, LCDC, 0xf1], [59, LCDC, 0xd1], [80, LCDC, 0xf1]]), -1, 'off just then');
  assert.equal(firstLine([[70, WY, 70]], 0xf1), 60);
  assert.equal(firstLine([[20, WY, 200], [70, WY, 70]], 0xf1), 71, 'WY set to the line being drawn');
  assert.equal(firstLine([[20, WY, 200], [70, WY, 69]], 0xf1), -1);
});

// Sprites

test('a sprite stands where its bytes say, 16 lines and 8 dots off', () => {
  const bus = darkBus();
  setTile(bus, 1, ARROW);
  setObject(bus, 0, 16 + 50, 8 + 70, 1);
  setObject(bus, 39, 16 + 136, 8 + 152, 1);
  const image = picture(bus, 0x93);
  assert.deepEqual(cut(image, 70, 50), ARROW);
  assert.deepEqual(cut(image, 152, 136), ARROW);
  assert.equal(picture(bus, 0x91).join('').replace(/0/g, ''), '', 'switched off');
});

test('a sprite can stand partly outside the screen', () => {
  const bus = darkBus();
  setTile(bus, 1, ARROW);
  setObject(bus, 0, 13, 5, 1);
  setObject(bus, 1, 157, 163, 1);
  setObject(bus, 2, 8, 80, 1);
  setObject(bus, 3, 160, 80, 1);
  setObject(bus, 4, 80, 0, 1);
  setObject(bus, 5, 80, 168, 1);
  const image = picture(bus, 0x93);
  assert.deepEqual(cut(image, 0, 0, 5, 5), ARROW.slice(3).map((row) => row.slice(3)));
  assert.deepEqual(cut(image, 155, 141, 5, 3), ARROW.slice(0, 3).map((row) => row.slice(0, 5)));
  assert.ok(image.slice(5, 141).every((line) => line === '0'.repeat(160)));
});

test('a sprite can be turned over both ways', () => {
  const show = (flags, prepare = () => {}) => { const bus = darkBus(); setTile(bus, 1, ARROW); setObject(bus, 0, 16, 8, 1, flags); prepare(bus); return cut(picture(bus, 0x93), 0, 0); };
  const mirror = (rows) => rows.map((row) => [...row].reverse().join(''));
  assert.deepEqual(show(0x20), mirror(ARROW));
  assert.deepEqual(show(0x40), ARROW.toReversed());
  assert.deepEqual(show(0x60), mirror(ARROW).toReversed());
  const others = (bus) => { bus.poke(OBP1, 0x00); setTile(bus, 0, ['11111111', ...solid(0).slice(1)]); };
  assert.deepEqual(show(0x0f, others), ['11112333', ...ARROW.slice(1)], 'these bits are for the Game Boy Color');
});

test('tall sprites have two tiles, an even one on top', () => {
  const show = (tile, flags) => {
    const bus = darkBus();
    setTile(bus, 0x36, ARROW);
    setTile(bus, 0x37, solid(2));
    setObject(bus, 0, 16, 8, tile, flags);
    return cut(picture(bus, 0x97), 0, 0, 8, 17);
  };
  assert.deepEqual(show(0x36, 0), [...ARROW, ...solid(2), '00000000']);
  assert.deepEqual(show(0x37, 0), [...ARROW, ...solid(2), '00000000']);
  assert.deepEqual(show(0x36, 0x40), [...solid(2), ...ARROW.toReversed(), '00000000']);
});

test('tall sprites can hang over the edges further', () => {
  const bus = darkBus();
  setTile(bus, 1, solid(1));
  setObject(bus, 0, 2, 8, 0);
  setObject(bus, 1, 1, 16, 0);
  const image = picture(bus, 0x97);
  assert.equal(image[0].slice(0, 16), '1'.repeat(16));
  assert.equal(image[1].slice(0, 16), '1111111100000000');
});

test('sprites always use the lower tiles, and have two palettes in which colour 0 is clear', () => {
  const bus = darkBus();
  setTile(bus, 1, ['01230123', ...solid(0).slice(1)]);
  setTile(bus, 256, solid(1));
  setObject(bus, 0, 16, 8, 1, 0x00);
  setObject(bus, 1, 16, 24, 1, 0x10);
  bus.poke(OBP0, 0b00011011);
  bus.poke(OBP1, 0b11001001);
  assert.equal(picture(bus, 0x83)[0].slice(0, 24), '121012101111111112031203');
});

test('a sprite can stand behind the background, where that has colour 0 only', () => {
  const show = (flags) => {
    const bus = darkBus();
    setTile(bus, 1, ['01230123', ...solid(0).slice(1)]);
    setTile(bus, 2, solid(3));
    cells(bus, 0x9800, [[0, 0, 1]]);
    setObject(bus, 0, 16, 8, 2, flags);
    return picture(bus, 0x93)[0].slice(0, 8);
  };
  assert.equal(show(0x00), '33333333');
  assert.equal(show(0x80), '31233123');
});

test('of two sprites the one further left is in front, then the one that comes first', () => {
  const show = (...objects) => {
    const bus = darkBus();
    for (const color of [1, 2, 3]) setTile(bus, color, solid(color));
    setTile(bus, 4, Array(8).fill('30303030'));
    objects.forEach(([x, tile, flags], i) => setObject(bus, i, 16, 8 + x, tile, flags));
    return picture(bus, 0x93)[0].slice(0, 16);
  };
  assert.equal(show([4, 1], [0, 2]), '2222222211110000');
  assert.equal(show([0, 1], [4, 2]), '1111111122220000');
  assert.equal(show([0, 1], [0, 2]), '1111111100000000');
  assert.equal(show([0, 4], [0, 2]), '3232323200000000', 'through the clear dots the other can be seen');
});

test('the front sprite is chosen first, and only then it is put behind the background', () => {
  const bus = darkBus();
  setTile(bus, 1, solid(1));
  setTile(bus, 2, solid(2));
  setTile(bus, 3, solid(3));
  cells(bus, 0x9800, [[0, 0, 1]]);
  setObject(bus, 0, 16, 8, 2, 0x80);
  setObject(bus, 1, 16, 8, 3, 0x00);
  assert.equal(picture(bus, 0x93)[0].slice(0, 8), '11111111');
});

test('a line shows the first ten sprites on it, also counting those left and right of the screen', () => {
  const bus = darkBus();
  setTile(bus, 1, solid(1));
  setObject(bus, 0, 16, 0, 1);
  setObject(bus, 1, 16, 200, 1);
  setObject(bus, 2, 100, 8, 1); // on other lines
  for (let i = 3; i < 13; i++) setObject(bus, i, 16, 8 + 16 * (12 - i), 1);
  const image = picture(bus, 0x93);
  assert.equal(image[0], '0'.repeat(32) + '1111111100000000'.repeat(8));
  assert.equal(image[7], image[0]);
});

// Changes while the picture is drawn

test('a change counts from the dot that is being drawn on', () => {
  const bus = darkBus();
  bus.poke(LCDC, 0x91);
  toLine(bus, 144);
  toLine(bus, 60);
  while (bus.ppu.mode !== 3 || bus.ppu.x < 80) bus.idle();
  const x = bus.ppu.x;
  bus.poke(BGP, 0xff);
  toLine(bus, 61);
  bus.poke(BGP, 0xe4);
  toLine(bus, 144);
  const image = lines(bus);
  assert.equal(image[60], '0'.repeat(x) + '3'.repeat(160 - x));
  assert.equal(image[61], '0'.repeat(160));
});

/** Shows one line for which a register is written after a number of cycles. Hands back the line and the dot it had come to. */
function interrupted(bus, cycles, register, value) {
  bus.poke(LCDC, bus.lcdc);
  toLine(bus, 144);
  toLine(bus, 0);
  pass(bus, 20 + cycles);
  const { x } = bus.ppu;
  bus.poke(register, value);
  toLine(bus, 144);
  return [lines(bus)[0], x];
}

test('the window can be switched off within a line, and ends with the tile being drawn', () => {
  for (const scx of [0, 3, 9]) for (const cycles of [18, 19, 20, 21, 22]) {
    const bus = darkBus();
    setTile(bus, 1, solid(1));
    setTile(bus, 2, ['20302333', ...solid(0).slice(1)]);
    setTile(bus, 3, ['02220023', ...solid(0).slice(1)]);
    for (let i = 0; i < 32; i++) { bus.poke(0x9c00 + i, 1); bus.poke(0x9800 + i, 2 + (i & 1)); }
    bus.poke(SCX, scx);
    bus.poke(WX, 7 + 21);
    bus.lcdc = 0xf1;
    const [line, x] = interrupted(bus, cycles, LCDC, 0xd1);
    const end = 21 + Math.ceil((x - 21) / 8) * 8;
    const background = '2030233302220023'.repeat(12).slice(scx);
    assert.equal(line, background.slice(0, 21) + '1'.repeat(end - 21) + background.slice(end, 160), `SCX ${scx}, dot ${x}`);
  }
});

test('sprites can be switched off within a line, in the middle of one', () => {
  const bus = darkBus();
  setTile(bus, 1, solid(2));
  setObject(bus, 0, 16, 8 + 40, 1);
  bus.lcdc = 0x93;
  const [line, x] = interrupted(bus, 17, LCDC, 0x91);
  assert.ok(x > 40 && x < 48, `dot ${x}`);
  assert.equal(line, '0'.repeat(40) + '2'.repeat(x - 40) + '0'.repeat(160 - x));
});

test('scrolling can change from line to line', () => {
  const bus = darkBus();
  setTile(bus, 1, solid(1));
  cells(bus, 0x9800, Array.from({ length: 32 }, (_, row) => [10, row, 1]));
  bus.poke(LCDC, 0x91);
  toLine(bus, 144);
  for (let y = 0; y < 144; y++) { toLine(bus, y); bus.poke(SCX, y >> 1); }
  toLine(bus, 144);
  lines(bus).forEach((line, y) => assert.equal(line.indexOf('1'), 80 - (y >> 1)));
});

// The finished picture

test('the picture changes only when it is complete', () => {
  const bus = darkBus();
  picture(bus);
  bus.poke(BGP, 0xff);
  toLine(bus, 143);
  assert.ok(lines(bus).every((line) => line === '0'.repeat(160)));
  const before = bus.ppu.frames;
  toLine(bus, 144);
  assert.ok(lines(bus).slice(1).every((line) => line === '3'.repeat(160)));
  assert.equal(bus.ppu.frames, before + 1);
});

test('the very first picture is shown', () => {
  const bus = new Bus(makeCartridge());
  bus.poke(BGP, 0xe4);
  setTile(bus, 1, ARROW);
  cells(bus, 0x9800, [[0, 0, 1], [0, 31, 0]]);
  bus.poke(LCDC, 0xb1);
  bus.poke(WX, 7 + 80);
  toLine(bus, 144);
  assert.deepEqual(cut(lines(bus), 0, 0), ARROW);
  assert.deepEqual(cut(lines(bus), 80, 0), ARROW, 'and so is the window');
});

test('the screen is white while it is off and in the first picture after that', () => {
  const bus = darkBus();
  setTile(bus, 0, solid(3));
  assert.equal(picture(bus)[9], '3'.repeat(160));
  bus.poke(LCDC, 0x11);
  assert.equal(lines(bus)[9], '0'.repeat(160));
  bus.poke(LCDC, 0x91);
  pass(bus, 146 * 114);
  assert.equal(lines(bus)[9], '0'.repeat(160));
  pass(bus, FRAME);
  assert.equal(lines(bus)[9], '3'.repeat(160));
});
