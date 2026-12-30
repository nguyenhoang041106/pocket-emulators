// Lets our Game Boy and mGBA, a well-tested emulator, run the same made-up
// programs, and compares what they write down: random settings of the timer and
// the interrupts, HALT, EI, DI, all ways back from a routine, and reads of the
// timer and the buttons in between. Every interrupt writes down which one it is,
// where it came from and where the timer stood.
//
// Left out, because mGBA 0.10 does it differently and the hardware descriptions
// named in PROGRESS.md agree with ours, or because mGBA cannot be asked:
// - Changes of TAC while the timer counts: mGBA then shifts the divider a little.
//   So each program sets TAC before the divider.
// - The time that HALT takes when it goes wrong and the next byte counts twice.
//   What happens is compared, but only with the timer off.
// - One button that becomes visible while another one is: mGBA asks for an interrupt
//   again. So each program chooses neither half before it chooses the next one.
// - The timer asking while an interrupt already begins: mGBA decides a little
//   earlier which one it takes.
// - Clearing the divider in the moment when that makes the timer overflow: mGBA's
//   interrupt comes a cycle later than after an ordinary overflow.
// - Writing to the timer in the one cycle between its overflow and its new start,
//   which calls off both the start and the interrupt: mGBA lets them happen.
// - HALT straight after EI while an interrupt waits: mGBA's comes back behind HALT.
// - The divider at the start, STOP and the link cable.
// The tests in tests/ cover these places.
//
// Needs Linux with gcc and the package libmgba-dev:
//   gcc -O2 -o /tmp/mgba-interrupts tools/compare/mgba-interrupts.c -lmgba
//   node tools/compare/interrupts.mjs /tmp/mgba-interrupts
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GameBoy } from '../../src/gameboy/gameboy.js';
import { loadCartridge } from '../../src/gameboy/cartridge/load.js';
import { makeRom } from '../../tests/helpers-cartridge.js';

const reference = process.argv[2];
const PROGRAMS = Number(process.argv[3] ?? 5000), FIRST = Number(process.argv[4] ?? 1);
if (!reference) throw new Error('usage: node tools/compare/interrupts.mjs /tmp/mgba-interrupts [programs] [first]');

let x;
const random = (below) => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) % below; };
const seed = (number) => { x = 2463534242 ^ (number * 0x9e3779b1); for (let i = 0; i < 8; i++) random(2); };
const chance = (one) => random(one) === 0;
const pick = (list) => list[random(list.length)];

const BUTTONS = ['a', 'b', 'select', 'start', 'right', 'left', 'up', 'down']; // in the order of mGBA's bits
const P1 = 0x00, DIV = 0x04, TIMA = 0x05, TMA = 0x06, TAC = 0x07, IF = 0x0f, LCDC = 0x40, IE = 0xff;
const EI = 0xfb, DI = 0xf3, HALT = 0x76, RET = 0xc9, RETI = 0xd9;

const set = (register, value) => [0x3e, value, 0xe0, register];
const note = (register) => [0xf0, register, 0x22]; // HL is the place to write down the next value
const CODE = 0x0150, ROUTINES = 0x1000, SUBROUTINE = 0x0800;
const END_OF_NOTES = 0xdf00;

/** The five routines of the interrupts, and the bytes that lead to them. */
function makeRoutines() {
  const bytes = {};
  for (let i = 0; i < 5; i++) {
    const place = ROUTINES + i * 0x100;
    bytes[0x40 + 8 * i] = [0xc3, place & 0xff, place >> 8];
    const back = pick([[RETI], [RETI], [RET], [EI, RET], [EI, 0x00, RET]]);
    bytes[place] = [
      0xf5, 0x3e, i, 0x22, ...note(TIMA), ...(chance(3) ? note(IF) : []), //       push af; which one; the timer
      0xd1, 0xd1, 0xd5, 0x7b, 0x22, 0x7a, 0x22, 0x3b, 0x3b, //                     the address it goes back to
      ...Array(random(4)).fill(0x00), 0xf1, ...back, //                            pop af
    ];
  }
  return bytes;
}

function makeStep(isTimed) {
  const value = () => pick([0, 1, 2, 4, 5, 8, 0x10, 0x14, 0x1f, random(256)]);
  const steps = [
    () => Array(1 + random(8)).fill(0x00),
    () => pick([[0x3c], [0x13], [0x18, 0x00], [0xd5, 0xd1], [0xcd, SUBROUTINE & 0xff, SUBROUTINE >> 8], [0xf0, 0x80]]),
    () => [EI], () => [EI], () => [DI],
    () => [HALT, 0x3c, 0x77, 0x23], //                         inc a; ld (hl),a; inc hl
    () => [EI, HALT], () => [EI, DI],
    () => set(IF, value()),
    () => set(IE, value()),
    () => note(IF),
    () => [...set(P1, 0x30), ...set(P1, random(256)), ...note(P1), ...note(IF)],
  ];
  if (isTimed) {
    steps.push(() => note(TIMA), () => note(TIMA), () => note(DIV), () => set(DIV, 0));
    steps.push(() => set(TIMA, pick([0xff, 0xfe, 0xf0, random(256)])), () => set(TMA, pick([0xff, 0xf0, random(256)])));
  }
  return pick(steps)();
}

function makeProgram() {
  const isTimed = !chance(4);
  const stack = pick([0xfffe, 0xfffe, 0xdfe0, 0x0000]); // from 0000 the first byte that is stored lands in IE
  const code = [
    DI, ...set(LCDC, 0), //                                      the screen off, so that it asks for nothing
    0x21, 0x00, 0xc0, 0x31, stack & 0xff, stack >> 8, //         ld hl,c000; ld sp
    ...set(TAC, isTimed ? 4 + pick([1, 1, 2, 3, 0]) : random(4)), ...set(TMA, random(256)), ...set(DIV, 0),
    ...set(TIMA, 0xc0 + random(64)), ...set(P1, 0x30),
    ...set(IE, pick([4, 5, 0x1f, 0x1f, random(256)])), ...set(IF, 0),
  ];
  for (let count = 10 + random(60); count > 0; count--) code.push(...makeStep(isTimed));
  code.push(DI, 0x7d, 0xea, 0xfd, 0xdf, 0x7c, 0xea, 0xfe, 0xdf); // how far the notes go
  code.push(0x3e, 0xa5, 0xea, 0xff, 0xdf, 0x18, 0xfe); //            the end
  const rom = makeRom({ type: 0x00, banks: 2, ramCode: 0, bytes: {
    0x0000: [0xf5, 0x3e, 0x09, 0x22, 0xf1, RET], //  an interrupt that is lost while it begins ends up here
    0x0100: [0x00, 0xc3, CODE & 0xff, CODE >> 8], [CODE]: code, [SUBROUTINE]: [RET], ...makeRoutines(),
  } });
  return { rom, code, isTimed, keys: random(256) };
}

/** Runs it on ours. Hands back nothing if it never ends, fills the memory or is not for this comparison. */
function runOurs({ rom, isTimed, keys }) {
  const gameboy = new GameBoy(loadCartridge(rom)), { cpu, bus } = gameboy;
  BUTTONS.forEach((name, i) => { if (keys & (1 << i)) gameboy.press(name); });
  const seen = { interrupts: 0, waits: 0, faults: 0, none: 0 };
  const { timer } = bus;
  let asked = 0; // the interrupts that waited before a step, and those of the timer that came during it
  const tick = timer.tick;
  timer.tick = () => { if (timer.overflowed) asked++; tick.call(timer); };
  const written = timer.written;
  let isSaved = false; // the game has written to the timer in the cycle in which it stands at 0 after an overflow
  timer.written = (offset, old) => { if (offset === TIMA && timer.overflowed) isSaved = true; written.call(timer, offset, old); };
  for (let i = 0; i < 6000; i++) {
    const wasHalted = cpu.halted, wasOn = cpu.ime, from = cpu.r.pc;
    asked = bus.interrupts() ? 1 : 0;
    gameboy.step();
    if (cpu.repeats) seen.faults++;
    if (cpu.halted && !wasHalted) seen.waits++;
    if (wasOn && !cpu.ime && ((cpu.r.pc & 0xffc7) === 0x40 || cpu.r.pc === 0)) {
      if (asked > 1) return undefined; // the timer asks while an interrupt begins
      if (cpu.r.pc === 0) seen.none++; else seen.interrupts++;
    }
    if (isTimed && seen.faults) return undefined;
    if (cpu.r.pc === from && bus.peek(from) === HALT) return undefined; // the interrupt comes back to HALT
    if (isSaved) return undefined;
    if (timer.overflowed && timer.counter === 0) return undefined; // cleared the divider and so filled the timer
    if (bus.wram[0x1fff] === 0xa5) {
      const end = bus.wram[0x1ffd] | (bus.wram[0x1ffe] << 8);
      if (end < 0xc000 || end >= END_OF_NOTES) return undefined;
      return { notes: bus.wram.slice(0, end - 0xc000), end, seen };
    }
  }
  return undefined;
}

const folder = mkdtempSync(join(tmpdir(), 'made-up-games-'));
const programs = [], total = { interrupts: 0, waits: 0, faults: 0, none: 0 };
let result;
try {
  for (let number = FIRST * 100000; programs.length < PROGRAMS; number++) {
    seed(number);
    const program = makeProgram(), ours = runOurs(program);
    if (!ours) continue;
    for (const name in total) total[name] += ours.seen[name];
    const path = join(folder, `${programs.length}.gb`);
    writeFileSync(path, program.rom);
    programs.push({ number, path, ours, code: program.code, isTimed: program.isTimed, keys: program.keys });
  }
  const list = programs.map(({ path, keys }) => `${path} ${keys}\n`).join('');
  result = spawnSync(reference, { input: list, maxBuffer: 2 ** 30 });
} finally {
  rmSync(folder, { recursive: true });
}
if (result.status !== 0) throw new Error(`the reference ended with ${result.status ?? result.signal}: ${result.stderr}`);

const hex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(' ');
let bytes = 0;
const different = [];
programs.forEach((program, i) => {
  const { notes, end } = program.ours, memory = result.stdout.subarray(i * 0x2000, (i + 1) * 0x2000);
  const theirs = memory.subarray(0, notes.length), theirEnd = memory[0x1ffd] | (memory[0x1ffe] << 8);
  bytes += notes.length;
  if (theirEnd !== end || !theirs.equals(notes)) different.push({ ...program, theirs, theirEnd });
});

console.log(`${PROGRAMS} programs, ${bytes} values written down`);
console.log(`${total.interrupts} interrupts, ${total.waits} waits in HALT, ${total.faults} times the fault of HALT, ${total.none} interrupts lost while they began`);
console.log(`Programs with a difference: ${different.length}`);
for (const { number, ours, theirs, theirEnd, code, isTimed, keys } of different.slice(0, 5)) {
  const at = ours.notes.findIndex((value, i) => value !== theirs[i]);
  console.log(`  program ${number}${isTimed ? '' : ', timer off'}, buttons ${keys}: value ${at}, end ${ours.end.toString(16)} and ${theirEnd.toString(16)}`);
  console.log(`    ours ${hex(ours.notes.subarray(Math.max(0, at - 8), at + 12))}\n    mGBA ${hex(theirs.subarray(Math.max(0, at - 8), at + 12))}\n    ${hex(code)}`);
}
process.exitCode = different.length ? 1 : 0;
