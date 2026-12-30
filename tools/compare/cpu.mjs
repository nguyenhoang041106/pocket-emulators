// Runs the same random instructions on our processor and on the one of mGBA,
// a well-tested emulator, and reports every difference.
//
// Needs Linux with gcc and the package libmgba-dev:
//   gcc -O2 -o /tmp/mgba-cpu tools/compare/mgba-cpu.c -lmgba
//   node tools/compare/cpu.mjs /tmp/mgba-cpu
import { spawnSync } from 'node:child_process';
import { Cpu } from '../../src/gameboy/cpu/cpu.js';

const reference = process.argv[2];
const STATES = 2000; // random states for each of the 512 instructions
const RUNS = 20000, STEPS = 300; // random programs, and instructions in each
if (!reference) throw new Error('usage: node tools/compare/cpu.mjs /tmp/mgba-cpu');

let x = 2463534242;
const random = () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return x >>> 0; };
const memory = Uint8Array.from({ length: 0x10000 }, () => random() >>> 24); // the same as in mgba-cpu.c
const word = () => (random() >>> 8) & 0xffff;
const h = (n, digits) => n.toString(16).padStart(digits, '0');

const cases = [];
const add = (bytes, trace, steps) => cases.push({
  bytes, trace, steps, pc: 0x0100 + (word() & 0x7fff), sp: word(), af: word() & 0xfff0, bc: word(), de: word(), hl: word(),
});
for (let code = 0; code < 512; code++) for (let i = 0; i < STATES; i++) {
  const bytes = code < 256 ? [code, word() & 0xff, word() & 0xff] : [0xcb, code & 0xff];
  if (code !== 0xcb) add(bytes, true, 1);
}
for (let i = 0; i < RUNS; i++) add([], false, STEPS);

const input = cases.map((c) => [c.trace ? 1 : 0, ...[c.pc, c.sp, c.af, c.bc, c.de, c.hl, c.steps, c.bytes.length, ...c.bytes].map((n) => n.toString(16))].join(' ')).join('\n');
const result = spawnSync(reference, { input: `${input}\n`, maxBuffer: 2 ** 30, encoding: 'latin1' });
if (result.status !== 0) throw new Error(`the reference ended with ${result.status ?? result.signal}: ${result.error ?? ''}`);
const lines = result.stdout.trimEnd().split('\n');
if (lines.length !== cases.length) throw new Error(`${lines.length} answers for ${cases.length} cases`);

const undo = [];
let trace = null;
const bus = {
  read(address) { trace?.push(`${cpu.cycles - 1}:r${h(address, 4)}`); return memory[address]; },
  write(address, value) {
    trace?.push(`${cpu.cycles - 1}:w${h(address, 4)}=${h(value, 2)}`);
    undo.push([address, memory[address]]);
    memory[address] = value;
  },
  idle() {},
  sleep() {},
  interrupts: () => 0,
  buttonHeld: () => false,
  resetDivider() {},
  switchSpeed() { return false; }
};
let cpu, instructions = 0;

const wrong = new Map(), order = new Map();
cases.forEach((c, index) => {
  cpu = new Cpu(bus);
  for (const pair of ['pc', 'sp', 'af', 'bc', 'de', 'hl']) cpu.r[pair] = c[pair];
  trace = null;
  c.bytes.forEach((byte, i) => { undo.push([c.pc + i, memory[c.pc + i]]); memory[c.pc + i] = byte; });
  trace = c.trace ? [] : null;
  let last = null;
  for (let i = 0; i < c.steps && !cpu.halted && !cpu.stopped && !cpu.locked; i++) { last = memory[cpu.r.pc]; cpu.step(); instructions++; }
  const end = cpu.halted ? 'h' : cpu.stopped ? 's' : cpu.locked ? 'x' : '';
  const got = `${['pc', 'sp', 'af', 'bc', 'de', 'hl'].map((pair) => h(cpu.r[pair], 4)).join(' ')} ${cpu.cycles} ${end}`;
  const [accesses, state] = c.trace ? lines[index].split('|').slice(1) : [null, lines[index].slice(1)];
  const want = state.replace(/[-ed]$/, '');
  const name = c.steps > 1 ? `random run, last ${h(last, 2)}` : c.bytes[0] === 0xcb ? `cb ${h(c.bytes[1], 2)}` : h(c.bytes[0], 2);
  if (got !== want && !wrong.has(name)) wrong.set(name, `ours ${got}, mGBA ${want}`);
  if (trace && trace.join(' ') !== accesses.trim() && !order.has(name)) order.set(name, `ours ${trace.join(' ')}, mGBA ${accesses.trim()}`);
  while (undo.length) { const [address, value] = undo.pop(); memory[address] = value; }
});

console.log(`${cases.length} cases, ${instructions} instructions`);
const show = (title, found) => { console.log(`${title}: ${found.size}`); for (const [name, text] of [...found].slice(0, 20)) console.log(`  ${name}: ${text}`); };
show('Different registers, flags or cycles', wrong);
show('Memory reached in another cycle or order', order);
process.exitCode = wrong.size ? 1 : 0;
