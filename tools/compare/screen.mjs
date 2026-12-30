// Lets our Game Boy and mGBA, a well-tested emulator, run the same made-up
// programs, and compares the pictures dot by dot. Each program fills the memory
// of the screen with random tiles, maps and sprites, sets the registers at random
// and changes some of them on random lines, in the break after the line.
//
// Left out, because mGBA 0.10 does it differently and the hardware descriptions
// named in PROGRESS.md agree with ours: overlapping sprites whose order in the
// memory is not the one from left to right, overlapping sprites behind the
// background, a window that is hidden when the line WY comes but shown later,
// changes of WY after that line, and WX 0. The tests in tests/ cover these places.
//
// Needs Linux with gcc and the package libmgba-dev:
//   gcc -O2 -o /tmp/mgba-screen tools/compare/mgba-screen.c -lmgba
//   node tools/compare/screen.mjs /tmp/mgba-screen
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GameBoy } from '../../src/gameboy/gameboy.js';
import { loadCartridge } from '../../src/gameboy/cartridge/load.js';
import { makeRom } from '../../tests/helpers-cartridge.js';

const reference = process.argv[2];
const PROGRAMS = Number(process.argv[3] ?? 400), FIRST = Number(process.argv[4] ?? 1);
const PICTURES = 4; // that ours shows of each program, all the same; the last one is compared
const THEIR_PICTURES = 14; // mGBA also counts some while the screen is off
if (!reference) throw new Error('usage: node tools/compare/screen.mjs /tmp/mgba-screen [programs] [first]');

let x;
const random = (below) => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) % below; };
const seed = (number) => { x = 2463534242 ^ (number * 0x9e3779b1); for (let i = 0; i < 8; i++) random(2); };
const chance = (one) => random(one) === 0;

const LCDC = 0x40, SCY = 0x42, SCX = 0x43, BGP = 0x47, OBP0 = 0x48, OBP1 = 0x49, WY = 0x4a, WX = 0x4b;
const NAMES = { [LCDC]: 'LCDC', [SCY]: 'SCY', [SCX]: 'SCX', [BGP]: 'BGP', [OBP0]: 'OBP0', [OBP1]: 'OBP1', [WY]: 'WY', [WX]: 'WX' };

const makeValue = {
  [LCDC]: () => 0x80 | random(128) | (chance(6) ? 0 : 1) | (chance(4) ? 0 : 2),
  [SCY]: () => random(256),
  [SCX]: () => random(256),
  [BGP]: () => (chance(2) ? 0xe4 : random(256)),
  [OBP0]: () => random(256),
  [OBP1]: () => random(256),
  [WY]: () => random(chance(3) ? 256 : 100),
  [WX]: () => (chance(6) ? 1 + random(6) : 7 + random(chance(3) ? 249 : 159)),
};

/** Values for all registers at the start, and changes after some lines. */
function makeRegisters() {
  const start = Object.keys(makeValue).map((register) => [Number(register), makeValue[register]()]);
  const changes = [];
  if (!chance(3)) {
    for (let line = random(20); line < 143; line += 1 + random(chance(2) ? 6 : 40)) {
      const register = Number(Object.keys(makeValue)[random(8)]);
      changes.push([line, register, makeValue[register]()]);
    }
  }
  return { start, changes };
}

/** Whether mGBA treats the window as the hardware does, see above. */
function isWindowSimple({ start, changes }) {
  const now = Object.fromEntries(start);
  let reached = false, hidden = false;
  for (let line = 0; line < 144; line++) {
    const isShown = (now[LCDC] & 0x21) === 0x21 && now[WX] <= 166;
    if (now[WY] === line && !reached) [reached, hidden] = [true, !isShown];
    if (hidden && isShown) return false;
    for (const [, register, value] of changes.filter(([after]) => after === line)) {
      if (register === WY && reached) return false;
      now[register] = value;
    }
  }
  return true;
}

/** A program and what it does, in words. */
function makeProgram() {
  let registers;
  do registers = makeRegisters(); while (!isWindowSimple(registers));
  const { start, changes } = registers;
  const tiles = Array.from({ length: 0x1800 }, () => random(256));
  if (chance(2)) for (let i = 0; i < 0x1800; i += 16) if (chance(2)) tiles.fill(0, i, i + 16);
  const maps = Array.from({ length: 0x800 }, () => random(256));
  const crowded = chance(2) ? 40 : 160;
  const behind = chance(2); // some sprites are behind the background, and none overlap
  const sprites = Array.from({ length: 40 }, (_, i) => (behind
    ? [Math.floor(i / 10) * 40 + random(20), (i % 10) * 17 + random(9), random(256), random(256) & 0xf0]
    : [random(crowded), random(chance(4) ? 256 : 168), random(256), random(256) & 0x70]));
  if (!behind) sprites.sort((a, b) => a[1] - b[1]);
  const objects = sprites.flat();

  const table = [...changes.flat(), 0xff];
  const setup = start.filter(([register]) => register !== LCDC).flatMap(([register, value]) => [0x3e, value, 0xe0, register]);
  const lcdc = start.find(([register]) => register === LCDC)[1];
  const code = [
    0xf0, 0x44, 0xfe, 0x90, 0x20, 0xfa, //              wait for line 144
    0xaf, 0xe0, 0x40, //                                screen off
    0x21, 0x00, 0x40, 0x11, 0x00, 0x80, 0x01, 0x00, 0x20, // ld hl,4000; ld de,8000; ld bc,2000
    0x2a, 0x12, 0x13, 0x0b, 0x78, 0xb1, 0x20, 0xf8, //  copy tiles and maps
    0x21, 0x00, 0x03, 0x0e, 0x80, 0x06, 0x0a, //        ld hl,0300; ld c,80; ld b,10
    0x2a, 0xe2, 0x0c, 0x05, 0x20, 0xfa, //              copy the routine to ff80
    0xcd, 0x80, 0xff, //                                it copies the sprites
    ...setup, 0x3e, lcdc, 0xe0, 0x40, //                the registers, then the screen on
  ];
  const frame = 0x0150 + code.length;
  code.push(
    0xf0, 0x44, 0xfe, 0x90, 0x20, 0xfa, //              wait for line 144, then set everything again
    ...setup, 0x3e, lcdc, 0xe0, 0x40,
    0x21, 0x00, 0x10, //                                ld hl,1000: the table
  );
  const next = 0x0150 + code.length;
  code.push(
    0x2a, 0xfe, 0xff, 0xca, frame & 0xff, frame >> 8, // the line, or ff at the end
    0x47, 0x2a, 0x4f, //                                 ld b,a; ld a,(hl+); ld c,a: the register
    0xf0, 0x44, 0xb8, 0x20, 0xfb, //                     wait for the line
    0xf0, 0x41, 0xe6, 0x03, 0xfe, 0x03, 0x20, 0xf8, //   wait until it is drawn
    0xf0, 0x41, 0xe6, 0x03, 0x20, 0xfa, //               and until the break after it
    0x2a, 0xe2, 0xc3, next & 0xff, next >> 8, //         write the value
  );
  const rom = makeRom({ type: 0x00, banks: 2, ramCode: 0, bytes: {
    0x0100: [0x00, 0xc3, 0x50, 0x01],
    0x0150: code,
    0x0300: [0x3e, 0x04, 0xe0, 0x46, 0x3e, 0x28, 0x3d, 0x20, 0xfd, 0xc9],
    0x0400: objects,
    0x1000: table,
    0x4000: [...tiles, ...maps],
  } });
  const say = ([register, value]) => `${NAMES[register]}=${value.toString(16).padStart(2, '0')}`;
  return { rom, objects, words: [start.map(say).join(' '), ...changes.map(([line, ...rest]) => `after ${line}: ${say(rest)}`)] };
}

const folder = mkdtempSync(join(tmpdir(), 'made-up-games-'));
const different = [];
try {
  for (let number = FIRST; number < FIRST + PROGRAMS; number++) {
    seed(number);
    const { rom, objects, words } = makeProgram(), path = join(folder, 'game.gb');
    writeFileSync(path, rom);
    const result = spawnSync(reference, [path, THEIR_PICTURES], { maxBuffer: 2 ** 28 });
    if (result.status !== 0) throw new Error(`the reference ended with ${result.status ?? result.signal}: ${result.stderr}`);
    const theirs = result.stdout.subarray((THEIR_PICTURES - 1) * 160 * 144);
    const gameboy = new GameBoy(loadCartridge(rom)), { ppu } = gameboy.bus;
    while (ppu.frames < PICTURES) gameboy.step();
    const wrong = [];
    for (let i = 0; i < 160 * 144; i++) if ((ppu.screen[i] & 3) !== theirs[i]) wrong.push(i);
    if (wrong.length) different.push({ number, wrong, ours: ppu.screen, theirs, words, objects });
  }
} finally {
  rmSync(folder, { recursive: true });
}

console.log(`${PROGRAMS} programs, ${PROGRAMS * 160 * 144} dots`);
console.log(`Programs with a difference: ${different.length}`);
for (const { number, wrong, ours, theirs, words, objects } of different.slice(0, 8)) {
  const y = Math.floor(wrong[0] / 160), line = (screen) => Array.from(screen.subarray(y * 160, y * 160 + 160)).join('');
  const rows = [...new Set(wrong.map((i) => Math.floor(i / 160)))];
  console.log(`  program ${number}: ${wrong.length} dots on ${rows.length} lines from line ${y}\n    ours ${line(ours)}\n    mGBA ${line(theirs)}\n    ${words.join('; ')}`);
  if (process.argv[5]) for (let i = 0; i < 160; i += 4) if (y + 16 >= objects[i] && y < objects[i]) console.log(`    sprite ${i / 4}: ${objects.slice(i, i + 4).map((n) => n.toString(16)).join(' ')}`);
}
process.exitCode = different.length ? 1 : 0;
