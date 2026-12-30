// What the scripts for the Game Boy Color share: random programs, and three
// emulators that run them.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GameBoy } from '../../src/gameboy/gameboy.js';
import { loadCartridge } from '../../src/gameboy/cartridge/load.js';
import { makeRom } from '../../tests/helpers-cartridge.js';

let x;
export const random = (below) => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) % below; };
export const chance = (one) => random(one) === 0;
export const seed = (number) => { x = 2463534242 ^ (number * 0x9e3779b1); for (let i = 0; i < 8; i++) random(2); };
export const hex = (value, digits = 2) => value.toString(16).padStart(digits, '0');
export const say = (names, [register, value]) => `${names[register] ?? hex(register)}=${hex(value)}`;

const PICTURE = 160 * 144, MEMORY = 0x8000, SIZE = PICTURE * 2 + MEMORY;

/** The four greys of the first Game Boy as 0 to 3; the other two emulators have different ones. */
const greyOf = (color) => 3 - Math.round((color & 31) / 10.4);

/** The picture and the memory of ours, as the two others give them. */
function runOurs(rom, isColor, frames) {
  const gameboy = new GameBoy(loadCartridge(rom), { color: isColor }), { bus } = gameboy;
  for (let dots = 0; dots < frames * 70224;) dots += gameboy.step() * (bus.doubleSpeed ? 2 : 4);
  const memory = new Uint8Array(MEMORY);
  memory.set(bus.wram);
  return { picture: isColor ? bus.ppu.screen.slice() : bus.ppu.screen.map((dot) => dot & 3), memory };
}

/**
 * Runs made-up programs on all three and compares what `what` says: the picture,
 * or the memory from c000 on, of which `length` bytes count. A program is
 * `{ bytes, words }`: what is in the ROM where, and what that does.
 */
export function compare({ makeProgram, frames, what, length = 0x1000, isColor, show = null, programs = 200 }) {
  const [mgba, gambatte, count = programs, first = 1, wanted = 6] = process.argv.slice(2);
  if (!gambatte) throw new Error('usage: node this-file.mjs /tmp/mgba-run /tmp/gambatte-run [programs] [first]');
  const COUNT = Number(count), FIRST = Number(first);
  const made = Array.from({ length: COUNT }, (_, i) => {
    seed(FIRST + i);
    const { bytes, words } = makeProgram();
    return { number: FIRST + i, words, rom: makeRom({ type: 0x00, banks: 2, ramCode: 0, bytes: { 0x0143: isColor ? 0x80 : 0x00, 0x0100: [0x00, 0xc3, 0x50, 0x01], ...bytes } }) };
  });
  const folder = mkdtempSync(join(tmpdir(), 'made-up-games-'));
  const results = { mGBA: [], Gambatte: [] };
  try {
    const files = made.map(({ rom, number }) => { const file = join(folder, `${number}.gb`); writeFileSync(file, rom); return file; });
    for (const [name, program, model] of [['mGBA', mgba, isColor ? 'CGB' : 'DMG'], ['Gambatte', gambatte, isColor ? 'GBC' : 'GB']]) {
      if (program === '-') continue;
      const { status, signal, stdout, stderr } = spawnSync(program, [model, frames, ...files], { maxBuffer: 2 ** 31 - 1 });
      if (status !== 0 || stdout.length !== SIZE * COUNT) throw new Error(`${name} ended with ${status ?? signal}: ${stderr}`);
      for (let i = 0; i < COUNT; i++) {
        const own = new Uint8Array(stdout.subarray(i * SIZE, (i + 1) * SIZE));
        const picture = new Uint16Array(own.buffer, 0, PICTURE);
        results[name].push({ picture: isColor ? picture : picture.map(greyOf), memory: own.subarray(PICTURE * 2) });
      }
    }
  } finally {
    rmSync(folder, { recursive: true });
  }
  const ours = made.map(({ rom }) => runOurs(rom, isColor, frames));

  const partOf = (result) => (what === 'picture' ? result.picture : result.memory.subarray(0, length));
  const wrongPlaces = (a, b) => { const [one, two] = [partOf(a), partOf(b)], out = []; for (let i = 0; i < one.length; i++) if (one[i] !== two[i]) out.push(i); return out; };
  if (what === 'memory') console.log(`bytes that are not 0: ${ours.reduce((sum, one) => sum + partOf(one).filter(Boolean).length, 0)}`);
  console.log(`${COUNT} programs, ${COUNT * partOf(ours[0]).length} ${what === 'picture' ? 'dots' : 'bytes'}`);
  let all = 0;
  for (const [name, theirs] of Object.entries(results)) {
    if (!theirs.length) continue;
    const different = made.map((program, i) => ({ ...program, i, wrong: wrongPlaces(ours[i], theirs[i]) })).filter(({ wrong }) => wrong.length);
    all += different.length;
    console.log(`${name}: programs with a difference: ${different.length}`);
    for (const { number, i, words, wrong } of different.slice(0, Number(wanted))) {
      if (show) { console.log(`  program ${number}: ${show(partOf(ours[i]), partOf(theirs[i]), wrong, number)}${words && `\n    ${words}`}`); continue; }
      const width = what === 'picture' ? 160 : 16;
      console.log(`  program ${number}: ${wrong.length} differ, first ${wrong.slice(0, 6).map((at) => `${Math.floor(at / width)}:${at % width} ours ${hex(partOf(ours[i])[at])} theirs ${hex(partOf(theirs[i])[at])}`).join(', ')}\n    ${words}`);
    }
  }
  if (results.mGBA.length && results.Gambatte.length) console.log(`between mGBA and Gambatte: ${made.filter((_, i) => wrongPlaces(results.mGBA[i], results.Gambatte[i]).length).length}`);
  process.exitCode = all ? 1 : 0;
}
