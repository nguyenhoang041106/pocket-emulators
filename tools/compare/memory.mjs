// Does the same random reads and writes on our memory and cartridges and on
// those of mGBA, a well-tested emulator, and reports every difference. The
// "games" are random numbers with a header, made here and deleted again.
//
// Left out, because mGBA 0.10 simplifies them and the hardware descriptions named
// in PROGRESS.md say otherwise: fea0-feff, RAM without a chip, values other than
// 00 and 0a for the RAM switch, bank 80 on an MBC3 with 128 banks, numbers without
// RAM or a clock register on an MBC3, and a clock that is switched off or set to
// an impossible time. The tests in tests/ cover these places.
//
// Needs Linux with gcc and the package libmgba-dev:
//   gcc -O2 -o /tmp/mgba-memory tools/compare/mgba-memory.c -lmgba
//   node tools/compare/memory.mjs /tmp/mgba-memory
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Bus } from '../../src/gameboy/bus.js';
import { loadCartridge } from '../../src/gameboy/cartridge/load.js';
import { makeRom } from '../../tests/helpers-cartridge.js';

const reference = process.argv[2];
const STEPS = 60000; // for each cartridge
if (!reference) throw new Error('usage: node tools/compare/memory.mjs /tmp/mgba-memory');

let x = 2463534242;
const random = (below) => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) % below; };
const pick = (list) => list[random(list.length)];
const h = (n, digits = 2) => n.toString(16).padStart(digits, '0');

const cartridges = [
  { type: 0x00, banks: 2, ramCode: 0 },
  { type: 0x09, banks: 2, ramCode: 2 },
  ...[2, 4, 8, 16, 32, 64, 128].flatMap((banks) => [0, 2, 3].map((ramCode) => ({ type: ramCode ? 0x03 : 0x01, banks, ramCode }))),
  { type: 0x01, banks: 64, ramCode: 0, collection: true },
  ...[2, 4, 8, 16].map((banks) => ({ type: 0x06, banks, ramCode: 0 })),
  ...[2, 4, 8, 16, 32, 64, 128].flatMap((banks) => [0, 2, 3].map((ramCode) => ({ type: ramCode ? 0x13 : 0x11, banks, ramCode }))),
  ...[64, 128].map((banks) => ({ type: 0x10, banks, ramCode: 3 })),
  { type: 0x10, banks: 256, ramCode: 5 },
  ...[2, 4, 8, 16, 32, 64, 128, 256, 512].flatMap((banks) => [0, 2, 3, 4].map((ramCode) => ({ type: ramCode ? 0x1b : 0x19, banks, ramCode }))),
  ...[2, 3].map((ramCode) => ({ type: 0x1e, banks: 64, ramCode })),
];

function makeGame({ type, banks, ramCode, collection }) {
  const rom = makeRom({ type, banks, ramCode });
  const header = rom.slice(0x0100, 0x0150);
  for (let i = 0; i < rom.length; i++) rom[i] = random(256);
  rom.set(header, 0x0100);
  if (collection) for (const bank of [0, 0x10, 0x20, 0x30]) rom.fill(0x5a, bank * 0x4000 + 0x0104, bank * 0x4000 + 0x0134).fill(0xa5, bank * 0x4000 + 0x0110, bank * 0x4000 + 0x0111);
  return rom;
}

/** Addresses that are written before they are read, because fresh memory holds nothing in particular. */
const memory = [];
for (const [first, last] of [[0x8000, 0x9fff], [0xc000, 0xdfff], [0xfe00, 0xfe9f], [0xff80, 0xfffe]]) {
  memory.push(first, last);
  for (let i = 0; i < 30; i++) memory.push(first + random(last - first + 1));
}
const echoes = memory.filter((address) => address >= 0xc000 && address < 0xde00).map((address) => address + 0x2000);
const saved = [0xa000, 0xa1ff, 0xa200, 0xbfff, ...Array.from({ length: 12 }, () => 0xa000 + random(0x2000))];

function makeSteps({ type, banks, ramCode }) {
  const isMbc3 = type >= 0x0f && type <= 0x13, isMbc2 = type === 0x06;
  /** A value to send to the chip, without the ones that are left out. */
  const command = (address) => {
    const value = random(3) ? random(32) : random(256);
    if (address < 0x2000 || (isMbc2 && address < 0x4000 && !(address & 0x100))) return random(3) ? 0x0a : 0x00;
    if (isMbc3 && address >= 0x4000 && address < 0x6000) return random(type === 0x10 ? 0x0d : ramCode === 5 ? 8 : 4);
    if (isMbc3 && address < 0x4000 && banks === 128 && value === 0x80) return 0;
    return value;
  };
  let shown = 0, on = false; // what the window of an MBC3 shows, and whether it is open
  const clockValue = () => [random(60), random(60), random(24), random(256), random(256) & 0xc1][shown - 8];
  const steps = memory.map((address) => ['w', address, random(256)]);
  steps.push(['w', 0x6000, 0]); // both clocks agree on what came before
  while (steps.length < STEPS) {
    const kind = random(16);
    if (kind < 5) {
      const address = kind < 1 ? random(0x2000) : 0x2000 + random(0x6000);
      const value = command(address);
      if (isMbc3 && address < 0x2000) on = value === 0x0a;
      if (isMbc3 && address >= 0x4000 && address < 0x6000) shown = value;
      steps.push(['w', address, value]);
    }
    else if (kind < 10 && (type === 0x09 || (shown >= 8 && !on))) continue;
    else if (kind < 7) steps.push(['w', pick(saved), shown < 8 ? random(256) : clockValue()]);
    else if (kind < 10) steps.push(['r', pick(saved)]);
    else if (kind < 13) steps.push(['r', random(0x8000)]);
    else if (kind < 14) steps.push(['w', pick(random(3) ? memory : echoes), random(256)]);
    else steps.push(['r', pick(random(3) ? memory : echoes)]);
  }
  return steps;
}

const folder = mkdtempSync(join(tmpdir(), 'made-up-games-'));
const different = new Map();
let reads = 0;
try {
  for (const options of cartridges) {
    const name = `type ${h(options.type)}, ${options.banks} banks, RAM ${options.ramCode}${options.collection ? ', collection' : ''}`;
    const rom = makeGame(options), steps = makeSteps(options), path = join(folder, 'game.gb');
    writeFileSync(path, rom);
    const input = steps.map(([kind, address, value]) => `${kind} ${h(address)}${kind === 'w' ? ` ${h(value)}` : ''}`).join('\n');
    const result = spawnSync(reference, options.collection ? [path, 'collection'] : [path], { input: `${input}\n`, maxBuffer: 2 ** 28, encoding: 'latin1' });
    if (result.status !== 0) throw new Error(`the reference ended with ${result.status ?? result.signal} for ${name}: ${result.stderr}`);
    const answers = result.stdout.trimEnd().split('\n');
    const bus = new Bus(loadCartridge(rom));
    bus.cartridge.ram.fill(0xff); // as in mGBA
    let next = 0;
    steps.forEach(([kind, address, value], index) => {
      if (kind === 'w') return bus.poke(address, value);
      const [ours, theirs] = [h(bus.peek(address)), answers[next++]];
      reads++;
      if (ours === theirs) return;
      if (!different.has(name)) different.set(name, { count: 0, examples: [] });
      const found = different.get(name);
      if (++found.count > 3) return;
      const before = steps.slice(0, index).filter(([k, a]) => k === 'w' && (a < 0x8000 || a === address)).slice(-6);
      found.examples.push(`${h(address, 4)}: ours ${ours}, mGBA ${theirs}, after ${before.map(([, a, v]) => `${h(a, 4)}=${h(v)}`).join(' ')}`);
    });
    if (next !== answers.length) throw new Error(`${answers.length} answers for ${next} reads`);
  }
} finally {
  rmSync(folder, { recursive: true });
}

console.log(`${cartridges.length} cartridges, ${reads} reads`);
console.log(`Cartridges with a difference: ${different.size}`);
for (const [name, { count, examples }] of different) console.log(`  ${name}: ${count} reads\n    ${examples.join('\n    ')}`);
process.exitCode = different.size ? 1 : 0;
