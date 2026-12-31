// Lets this emulator, mGBA and Gambatte play Firefly Meadow, and compares the
// pictures dot by dot and the memory byte by byte. Nobody can press a button
// there, so the game is changed to press them by itself, and to begin with the
// same chance number everywhere.
//
//   node tools/compare/firefly.mjs /tmp/mgba-run /tmp/gambatte-run
// after the two programs were made, see color-picture.mjs. Prints which moments
// differ, for both machines.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assemble } from '../../src/gameboy/assembler.js';
import { loadCartridge } from '../../src/gameboy/cartridge/load.js';
import { GameBoy } from '../../src/gameboy/gameboy.js';
import { CARTRIDGES } from '../../src/gameboy/programs/index.js';

const PICTURE = 160 * 144, FRAME = 70224;
const AT = [40, 200, 500, 1000, 1800, 2600, 3400, 4200]; // pictures after the start; a game takes 3600
const GAME = 0x200; // bytes that the game uses and clears; what is behind them is left as the machine finds it

const [mgba, gambatte] = process.argv.slice(2);
if (!gambatte) throw new Error('usage: node firefly.mjs /tmp/mgba-run /tmp/gambatte-run');
const change = (text, from, to) => { if (!from.test(text)) throw new Error(`${from} is not in the game`); return text.replace(from, to); };
let source = CARTRIDGES[0].source;
source = change(source, /ldh +a, \[DIV\]/, 'ld a, 0x5a');
source = change(source, /swap a\n +or +b\n +ld +b, a/, 'ld a, [count]\n swap a\n and 0x83\n ld b, a'); // START, and now and then left or right
const { rom, errors } = assemble(source);
if (errors.length) throw new Error(errors[0].message);

const folder = mkdtempSync(join(tmpdir(), 'firefly-')), file = join(folder, 'firefly.gb');
writeFileSync(file, rom);
let wrong = 0;
try {
  for (const [model, theirs] of [['color', ['CGB', 'GBC']], ['first', ['DMG', 'GB']]]) {
    const isColor = model === 'color', gameboy = new GameBoy(loadCartridge(rom), { color: isColor }), { bus } = gameboy, ours = new Map();
    for (let frame = 1, dots = 0; frame <= Math.max(...AT) + 2; frame++) {
      for (; dots < frame * FRAME;) dots += gameboy.step() * (bus.doubleSpeed ? 2 : 4);
      if (AT.some((at) => Math.abs(at - frame) <= 2)) ours.set(frame, { picture: isColor ? bus.ppu.screen.slice() : bus.ppu.screen.map((dot) => dot & 3), memory: bus.wram.slice(0, GAME) });
    }
    for (const [name, program, mode] of [['mGBA', mgba, theirs[0]], ['Gambatte', gambatte, theirs[1]]]) {
      const told = AT.map((at) => {
        const { stdout, status } = spawnSync(program, [mode, at, file], { maxBuffer: 2 ** 28 });
        if (status !== 0) throw new Error(`${name} ended with ${status}`);
        const bytes = new Uint8Array(stdout), words = new Uint16Array(bytes.buffer, 0, PICTURE);
        const picture = isColor ? words : words.map((color) => 3 - Math.round((color & 31) / 10.4)), memory = bytes.subarray(PICTURE * 2);
        // The others begin their first picture a little earlier or later, and stop before or after the game has
        // got the next one ready. So the neighbours are looked at as well, for the picture and for the memory.
        const nearest = (part, other) => [0, 1, -1, 2, -2].map((shift) => [ours.get(at + shift)[part].reduce((sum, one, i) => sum + (one !== other[i]), 0), shift]).sort((a, b) => a[0] - b[0])[0];
        const [dots, shift] = nearest('picture', picture), [differ] = nearest('memory', memory);
        if (dots || differ) wrong++;
        return `${at}${shift ? `(${shift})` : ''}: ${dots} dots, ${differ} bytes`;
      });
      console.log(`${model}, ${name}: ${told.join('; ')}`);
    }
  }
} finally { rmSync(folder, { recursive: true }); }
process.exitCode = wrong ? 1 : 0;
