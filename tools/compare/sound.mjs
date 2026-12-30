// Lets our Game Boy and mGBA, a well-tested emulator, run the same made-up
// programs, and compares what they read at ff26: which of the four sound
// channels are still playing. The programs write random values to the registers
// of the sound with random waits in between.
//
// Left out: clearing the divider, which mGBA lets take effect at another moment,
// and anything that a program does in the cycles around a step of the sound (512
// in a second), because mGBA takes that step up to a few cycles late.
//
// Allowed: the pitch slide of mGBA switches channel 1 back on after it has
// ended, which a real one does only when it is started again (gbdev.io, "Audio
// registers"). So half of the programs leave the slide alone and must agree in
// everything, and the others may differ in that one way.
//
// Needs Linux with gcc and the package libmgba-dev:
//   gcc -O2 -o /tmp/mgba-interrupts tools/compare/mgba-interrupts.c -lmgba
//   node tools/compare/sound.mjs /tmp/mgba-interrupts
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GameBoy } from '../../src/gameboy/gameboy.js';
import { loadCartridge } from '../../src/gameboy/cartridge/load.js';
import { makeRom } from '../../tests/helpers-cartridge.js';

const reference = process.argv[2];
const PROGRAMS = Number(process.argv[3] ?? 2000), FIRST = Number(process.argv[4] ?? 1);
if (!reference) throw new Error('usage: node tools/compare/sound.mjs /tmp/mgba-interrupts [programs] [first]');

let x;
const random = (below) => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) % below; };
const seed = (number) => { x = 2463534242 ^ (number * 0x9e3779b1); for (let i = 0; i < 8; i++) random(2); };
const chance = (one) => random(one) === 0;
const pick = (list) => list[random(list.length)];

const set = (register, value) => [0x3e, value, 0xe0, register];
const NOTE = [0xf0, 0x26, 0x22]; // HL is the place to write down the next value
const CODE = 0x0150, WAIT = 0x0800;
const LENGTHS = [0x11, 0x16, 0x1b, 0x20], VOLUMES = [0x12, 0x17, 0x1a, 0x21], STARTS = [0x14, 0x19, 0x1e, 0x23];

function makeStep(slides) {
  return pick([
    () => set(pick(LENGTHS), pick([0xff, 0x3f, 0x3e, 0xfd, 0x38, random(256)])),
    () => set(pick(VOLUMES), pick([0xf0, 0x80, 0x08, 0x07, 0x00, random(256)])),
    ...Array(4).fill(() => set(pick(STARTS), pick([0x80, 0xc0, 0xc0, 0x40, 0x00, random(256)]))),
    () => set(0x10, !slides ? 0 : pick([0x11, 0x12, 0x21, 0x19, 0x10, 0x01, random(256)])),
    () => set(0x13, random(256)),
    () => (chance(3) ? set(0x26, pick([0x00, 0x80, 0x8f])) : []),
    ...Array(4).fill(() => [0x06, 1 + random(chance(3) ? 60 : 8), 0xcd, WAIT & 0xff, WAIT >> 8]), // ld b; call
  ])();
}

function makeProgram(slides) {
  const code = [0xf3, 0x21, 0x00, 0xc0, 0x31, 0xfe, 0xff, ...set(0xff, 0)];
  // How long the tones last at the start is not known, so every program sets that first.
  code.push(...set(0x26, 0), ...set(0x26, 0x80), ...set(0x11, random(256)), ...set(0x16, random(256)), ...set(0x1b, random(256)), ...set(0x20, random(256)));
  for (let i = 0; i < 4; i++) if (!chance(4)) code.push(...set(VOLUMES[i], 0xf0));
  for (let count = 20 + random(80); count > 0; count--) code.push(...makeStep(slides), ...NOTE);
  code.push(0x7d, 0xea, 0xfd, 0xdf, 0x7c, 0xea, 0xfe, 0xdf, 0x3e, 0xa5, 0xea, 0xff, 0xdf, 0x18, 0xfe);
  // The wait: b times 255 rounds, about half a step of the sound each, and one note after every one.
  const wait = [0x0e, 0xff, 0x0d, 0x20, 0xfd, ...NOTE, 0x05, 0x20, 0xf5, 0xc9];
  return makeRom({ bytes: { 0x0100: [0x00, 0xc3, CODE & 0xff, CODE >> 8], [CODE]: code, [WAIT]: wait } });
}

function runOurs(rom) {
  const gameboy = new GameBoy(loadCartridge(rom)), { wram, timer, sound } = gameboy.bus;
  const atStep = (since = 0) => ((timer.counter - since + 8) & 0x1fff) <= 40; // two cycles before, eight after
  const unsure = new Set(); // the notes that were read at a step
  let isUnsure = false;
  const written = sound.written.bind(sound);
  sound.written = (offset, old) => { isUnsure ||= atStep(); written(offset, old); };
  for (let i = 0, end = 0; i < 390000 && wram[0x1fff] !== 0xa5; i++) {
    gameboy.step();
    const next = gameboy.cpu.r.hl;
    // The value was read two cycles before it was written down.
    if (next !== end && atStep(8)) unsure.add(next - 0xc001);
    end = next;
  }
  const end = wram[0x1ffd] | (wram[0x1ffe] << 8);
  if (isUnsure || wram[0x1fff] !== 0xa5 || end >= 0xdf00) return undefined;
  return { notes: wram.slice(0, end - 0xc000), unsure };
}

const folder = mkdtempSync(join(tmpdir(), 'made-up-games-'));
const programs = [];
let result;
try {
  for (let number = FIRST * 100000; programs.length < PROGRAMS; number++) {
    seed(number);
    const rom = makeProgram(number % 2 === 0), ours = runOurs(rom);
    if (!ours) continue;
    const path = join(folder, `${programs.length}.gb`);
    writeFileSync(path, rom);
    programs.push({ number, path, ...ours });
  }
  result = spawnSync(reference, { input: programs.map(({ path }) => `${path} 0\n`).join(''), maxBuffer: 2 ** 30 });
} finally {
  rmSync(folder, { recursive: true });
}
if (result.status !== 0) throw new Error(`the reference ended with ${result.status ?? result.signal}: ${result.stderr}`);

let values = 0, changes = 0;
const different = [];
programs.forEach(({ number, notes, unsure }, i) => {
  const theirs = result.stdout.subarray(i * 0x2000, i * 0x2000 + notes.length);
  values += notes.length;
  notes.forEach((value, at) => { if (at && value !== notes[at - 1]) changes++; });
  const switchedBackOn = (at) => number % 2 === 0 && theirs[at] === (notes[at] | 1);
  const wrong = notes.findIndex((value, at) => value !== theirs[at] && !unsure.has(at) && !switchedBackOn(at));
  if (wrong >= 0) different.push({ number, notes, theirs, at: wrong });
});
console.log(`${PROGRAMS} programs, ${values} values read, which changed ${changes} times`);
console.log(`Programs with a difference: ${different.length}`);
const hex = (bytes) => Array.from(bytes, (byte) => byte.toString(16)).join(' ');
for (const { number, notes, theirs, at } of different.slice(0, 5)) {
  console.log(`  program ${number}: value ${at}\n    ours ${hex(notes.subarray(Math.max(0, at - 8), at + 12))}\n    mGBA ${hex(theirs.subarray(Math.max(0, at - 8), at + 12))}`);
}
process.exitCode = different.length ? 1 : 0;
