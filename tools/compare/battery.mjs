// Exchanges save files with mGBA, a well-tested emulator. Made-up games start
// from a random save, write down what they find in the RAM and in the clock of
// their cartridge, and change some of it. The notes are compared, and then the RAM
// and the time that a game finds when it goes on later from the file of either.
//
// Left out, because mGBA 0.10 does it in its own way:
// - The two times in a file (the one that runs and the one that the game sees) are
//   always the same at the start: mGBA goes on from the second, though the first is
//   meant for that (bgb.bircd.org/rtcsave.html).
// - A clock that the game has stopped: mGBA lets it go on when it loads a file.
// - The short form of the clock with 44 bytes: mGBA reads a wrong moment from it.
// - More than 511 days: mGBA counts right but does not say so when it catches up.
// - Setting the clock of a cartridge without RAM: mGBA does not store it.
// - The MBC2: mGBA puts two half bytes into one, most other emulators do not
//   (github.com/mgba-emu/mgba/issues/2943).
//
// Needs Linux with gcc and the package libmgba-dev:
//   gcc -O2 -o /tmp/mgba-battery tools/compare/mgba-battery.c -lmgba
//   node tools/compare/battery.mjs /tmp/mgba-battery
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GameBoy } from '../../src/gameboy/gameboy.js';
import { loadCartridge } from '../../src/gameboy/cartridge/load.js';
import { loadBattery, saveBattery } from '../../src/gameboy/cartridge/battery.js';
import { makeRom } from '../../tests/helpers-cartridge.js';

const reference = process.argv[2], GAMES = Number(process.argv[3] ?? 400);
if (!reference) throw new Error('usage: node tools/compare/battery.mjs /tmp/mgba-battery [games]');

let x = 2463534242;
const random = (below) => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) % below; };
const pick = (list) => list[random(list.length)];

const KINDS = [ // type, code for the RAM, its size
  [0x03, 2, 0x2000], [0x03, 3, 0x8000], [0x13, 3, 0x8000], [0x1b, 3, 0x8000], [0x1b, 4, 0x20000],
  [0x0f, 0, 0], [0x10, 2, 0x2000], [0x10, 3, 0x8000], [0x10, 3, 0x8000], [0x10, 3, 0x8000], [0x10, 3, 0x8000],
];

const poke = (address, value) => [0x3e, value, 0xea, address & 0xff, address >> 8];
const note = (address) => [0xfa, address & 0xff, address >> 8, 0x22]; // HL is the place to write down the next value

function makeGame(type, ramCode, ramSize) {
  const code = [0xf3, 0x21, 0x00, 0xc0, ...poke(0x0000, 0x0a)];
  if (ramSize) for (let i = 0; i < 12; i++) code.push(...poke(0x4000, random(Math.max(1, ramSize / 0x2000))), ...note(0xa000 + random(Math.min(ramSize, 0x2000))));
  const clock = type === 0x0f || type === 0x10;
  const readClock = [0x08, 0x09, 0x0a, 0x0b, 0x0c].flatMap((register) => [...poke(0x4000, register), ...note(0xa000)]);
  const latch = [...poke(0x6000, 0), ...poke(0x6000, 1)];
  if (clock) code.push(...readClock, ...latch, ...readClock);
  if (ramSize && clock && random(2)) for (let i = 0; i < 3; i++) code.push(...poke(0x4000, 0x08 + random(5)), ...poke(0xa000, random(24)));
  if (clock && random(2)) code.push(...latch);
  if (ramSize) for (let i = 0; i < 4; i++) code.push(...poke(0x4000, random(Math.max(1, ramSize / 0x2000))), ...poke(0xa000 + random(Math.min(ramSize, 0x2000)), random(256)));
  code.push(...poke(0xc0ff, 0xa5), 0x18, 0xfe);
  return { rom: makeRom({ type, banks: 4, ramCode, bytes: { 0x0100: [0x00, 0xc3, 0x50, 0x01], 0x0150: code } }), clock };
}

function makeSave(size, clock, now) {
  const save = Uint8Array.from({ length: size + (clock ? 48 : 0) }, () => random(256));
  if (clock) {
    const view = new DataView(save.buffer, size);
    const time = [random(60), random(60), random(24), random(240), pick([0, 0, 0, 1, 1, 0x80, 0x81])];
    [...time, ...time].forEach((value, i) => view.setUint32(i * 4, value, true));
    const moment = now - pick([0, 1, random(100), random(10000), random(1e6), random(1e6)]);
    view.setBigUint64(40, BigInt(moment), true);
  }
  return save;
}

const folder = mkdtempSync(join(tmpdir(), 'made-up-saves-')), games = [];
let result;
try {
  for (let i = 0; i < GAMES; i++) {
    const [type, ramCode, ramSize] = pick(KINDS), now = 1700000000 + random(1e8);
    const { rom, clock } = makeGame(type, ramCode, ramSize), save = makeSave(ramSize, clock, now);
    const path = join(folder, `${i}.gb`), savePath = join(folder, `${i}.sav`);
    writeFileSync(path, rom);
    writeFileSync(savePath, save);
    const gameboy = new GameBoy(loadCartridge(rom));
    loadBattery(gameboy.cartridge, save, now);
    while (gameboy.bus.wram[0xff] !== 0xa5) gameboy.step();
    games.push({ type, rom, path, savePath, now, notes: gameboy.bus.wram.slice(0, 0x100), save: saveBattery(gameboy.cartridge, now) });
  }
  result = spawnSync(reference, { input: games.map(({ path, savePath, now }) => `${path} ${savePath} ${now}\n`).join(''), maxBuffer: 2 ** 30 });
  for (const game of games) game.theirSave = readFileSync(game.savePath);
} finally {
  rmSync(folder, { recursive: true });
}
if (result.status !== 0) throw new Error(`the reference ended with ${result.status ?? result.signal}: ${result.stderr}`);

const hex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(' ');
/** What a game finds at `now` if it goes on from a file. */
function later(rom, save, now) {
  const cartridge = loadCartridge(rom), { ram, clock } = cartridge;
  loadBattery(cartridge, save, now);
  return [...(clock ? clock.registers() : []), ...ram];
}
let wrongNotes = 0, wrongSaves = 0, shown = 0;
games.forEach(({ type, rom, now, notes, save, theirSave }, i) => {
  const theirNotes = result.stdout.subarray(i * 0x100, (i + 1) * 0x100);
  const [found, theirs] = [save, theirSave].map((file) => later(rom, file, now + 12345));
  for (const [what, a, b] of [['notes', notes, [...theirNotes]], ['what is found later', found, theirs]]) {
    const at = a.findIndex((value, place) => value !== b[place]);
    if (at < 0) continue;
    if (what === 'notes') wrongNotes++; else wrongSaves++;
    if (shown++ < 5) console.log(`  type ${type}, ${what}, from ${at}\n    ours ${hex(a.slice(at, at + 12))}\n    mGBA ${hex(b.slice(at, at + 12))}`);
  }
});
console.log(`${GAMES} games with a save\nDifferent notes: ${wrongNotes}\nDifferent finds later: ${wrongSaves}`);
process.exitCode = wrongNotes || wrongSaves ? 1 : 0;
