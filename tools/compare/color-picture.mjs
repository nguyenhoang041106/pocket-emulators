// Lets our Game Boy Color, mGBA and Gambatte run the same made-up programs, and
// compares the pictures dot by dot. Each program fills both banks of the memory
// of the screen with random tiles, maps and attributes, chooses random colours
// and sprites, sets the registers at random and changes some of them, or a
// colour, on random lines, in the break after the line.
//
// Needs Linux with gcc and the packages libmgba-dev and libretro-gambatte:
//   gcc -O2 -o /tmp/mgba-run tools/compare/mgba-run.c -lmgba
//   gcc -O2 -o /tmp/gambatte-run tools/compare/gambatte-run.c -ldl
//   node tools/compare/color-picture.mjs /tmp/mgba-run /tmp/gambatte-run [programs] [first]
// With MODEL=first before the last line, all three are the first Game Boy, which
// has no second bank and other registers for the colours.
import { chance, compare, random, say } from './shared.mjs';

const isColor = process.env.MODEL !== 'first';
const LCDC = 0x40, SCY = 0x42, SCX = 0x43, BGP = 0x47, OBP0 = 0x48, OBP1 = 0x49, WY = 0x4a, WX = 0x4b, BCPD = 0x69, OCPD = 0x6b;
const NAMES = { [BGP]: 'BGP', [OBP0]: 'OBP0', [OBP1]: 'OBP1', [LCDC]: 'LCDC', [SCY]: 'SCY', [SCX]: 'SCX', [WY]: 'WY', [WX]: 'WX', [BCPD]: 'BCPD', [OCPD]: 'OCPD' };
const makeValue = {
  [LCDC]: () => 0x80 | random(128) | (chance(3) ? 0 : 1) | (chance(4) ? 0 : 2),
  [SCY]: () => random(256),
  [SCX]: () => random(256),
  [WY]: () => random(chance(3) ? 256 : 100),
  [WX]: () => 7 + random(chance(3) ? 249 : 159),
  ...Object.fromEntries((isColor ? [BCPD, OCPD] : [BGP, OBP0, OBP1]).map((register) => [register, () => random(256)])),
};
const REGISTERS = Object.keys(makeValue).map(Number);
const FIRST = [LCDC, SCY, SCX, WY, WX, ...(isColor ? [] : [BGP, OBP0, OBP1])];

function makeRegisters() {
  const start = FIRST.map((register) => [register, makeValue[register]()]), changes = [];
  if (!chance(3)) {
    for (let line = random(20); line < 143; line += 1 + random(chance(2) ? 6 : 40)) {
      const register = REGISTERS[random(REGISTERS.length)];
      changes.push([line, register, makeValue[register]()]);
    }
  }
  return { start, changes };
}
/** mGBA draws the window differently when it is hidden at first, or when WY changes late. */
function isWindowSimple({ start, changes }) {
  const now = Object.fromEntries(start);
  let reached = false, hidden = false;
  for (let line = 0; line < 144; line++) {
    const isShown = (now[LCDC] & 0x20) !== 0 && now[WX] <= 166;
    if (now[WY] === line && !reached) [reached, hidden] = [true, !isShown];
    if (hidden && isShown) return false;
    for (const [, register, value] of changes.filter(([after]) => after === line)) {
      if (register === WY && reached) return false;
      now[register] = value;
    }
  }
  return true;
}

const COPY = [0x2a, 0x12, 0x13, 0x0b, 0x78, 0xb1, 0x20, 0xf8]; // bc bytes from hl to de
function makeProgram() {
  let registers;
  do registers = makeRegisters(); while (process.argv[2] !== '-' && !isWindowSimple(registers)); // without mGBA: everything
  const { start, changes } = registers;
  const memory = () => {
    const tiles = Array.from({ length: 0x1800 }, () => random(256));
    if (chance(2)) for (let i = 0; i < 0x1800; i += 16) if (chance(2)) tiles.fill(0, i, i + 16);
    return [...tiles, ...Array.from({ length: 0x800 }, () => random(256))];
  };
  const colors = Array.from({ length: 128 }, () => random(256)), crowded = chance(2) ? 40 : 160;
  const objects = Array.from({ length: 40 }, () => [random(crowded), random(chance(4) ? 256 : 168), random(256), random(256)]).flat();
  const table = [...changes.flat(), 0xff];
  const lcdc = start[0][1];
  const setup = [
    ...start.slice(1).flatMap(([register, value]) => [0x3e, value, 0xe0, register]),
    0xcd, 0x00, 0x20, // the colours
    0x3e, lcdc, 0xe0, 0x40,
  ];
  const setColors = [
    0x3e, 0x80, 0xe0, 0x68, 0xe0, 0x6a, 0x21, 0x00, 0x05, // both indexes to 0; ld hl,0500
    ...[0x69, 0x6b].flatMap((data) => Array(64).fill([0x2a, 0xe0, data]).flat()), 0xc9, // without a loop, or it would take longer than the pause
  ];
  const code = [
    0xf0, 0x44, 0xfe, 0x90, 0x20, 0xfa, 0xaf, 0xe0, 0x40, // screen off in line 144
    0xe0, 0x4f, 0x21, 0x00, 0x40, 0x11, 0x00, 0x80, 0x01, 0x00, 0x20, ...COPY,
    0x3e, 0x01, 0xe0, 0x4f, 0x21, 0x00, 0x60, 0x11, 0x00, 0x80, 0x01, 0x00, 0x20, ...COPY,
    0x21, 0x00, 0x03, 0x0e, 0x80, 0x06, 0x0a, 0x2a, 0xe2, 0x0c, 0x05, 0x20, 0xfa, 0xcd, 0x80, 0xff, // the sprites
    ...setup,
  ];
  const frame = 0x0150 + code.length;
  code.push(0xf0, 0x44, 0xfe, 0x90, 0x20, 0xfa, ...setup, 0x21, 0x00, 0x10);
  const next = 0x0150 + code.length;
  code.push(
    0x2a, 0xfe, 0xff, 0xca, frame & 0xff, frame >> 8, 0x47, 0x2a, 0x4f, // the line and the register, or ff at the end
    0xf0, 0x44, 0xb8, 0x20, 0xfb, 0xf0, 0x41, 0xe6, 0x03, 0xfe, 0x03, 0x20, 0xf8, 0xf0, 0x41, 0xe6, 0x03, 0x20, 0xfa, // the break after that line
    0x2a, 0xe2, 0xc3, next & 0xff, next >> 8,
  );
  const bytes = {
    0x0150: code, 0x0300: [0x3e, 0x04, 0xe0, 0x46, 0x3e, 0x28, 0x3d, 0x20, 0xfd, 0xc9], 0x0400: objects, 0x0500: colors, 0x1000: table, 0x2000: setColors, 0x4000: memory(), 0x6000: memory(),
  };
  const words = [start, ...changes.map(([line, ...change]) => [change, line])];
  return { bytes, words: `${start.map((one) => say(NAMES, one)).join(' ')}; ${words.slice(1).map(([change, line]) => `after ${line}: ${say(NAMES, change)}`).join('; ')}` };
}

compare({ makeProgram, frames: 22, what: 'picture', isColor });
