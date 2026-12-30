import assert from 'node:assert/strict';
import test from 'node:test';
import { Chip8 } from '../src/chip8/chip8.js';
import { Reference } from './reference.js';
import { ALL } from './helpers.js';

const LEVEL = { chip8: 0, superchip: 1, hp48: 1, xochip: 2 };
/** Small numbers that look random and are the same every time. */
function dice(seed) {
  let state = seed;
  return (below) => { state = Math.imul(state ^ state >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0; return ((state ^ state >>> 13) >>> 0) % below; };
}
/** An instruction that keeps the program going for a while: most kinds, few jumps. */
function instruction(roll, machine) {
  const x = roll(16), y = roll(16), any = roll(256);
  const kinds = [
    () => 0x3000 | roll(4) << 12 & 0x1000 | x << 8 | any, () => 0x5000 | x << 8 | y << 4, () => 0x9000 | x << 8 | y << 4,
    () => 0x6000 | x << 8 | any, () => 0x7000 | x << 8 | any, () => 0xc000 | x << 8 | any,
    ...new Array(4).fill(() => 0x8000 | x << 8 | y << 4 | [0, 1, 2, 3, 4, 5, 6, 7, 14][roll(9)]),
    () => 0xa000 | roll(4096), ...new Array(5).fill(() => 0xd000 | x << 8 | y << 4 | roll(16)),
    () => 0xe000 | x << 8 | [0x9e, 0xa1][roll(2)], ...new Array(3).fill(() => 0xf000 | x << 8 | [0x07, 0x15, 0x18, 0x1e, 0x29, 0x33, 0x55, 0x65][roll(8)]),
    () => (roll(8) ? 0x7101 : 0x00e0), () => 0x1000 | 0x200 + 2 * roll(700), () => 0x2000 | 0x200 + 2 * roll(700), () => 0x00ee, () => 0xb000 | 0x200 + 2 * roll(600),
  ];
  if (LEVEL[machine] > 0) kinds.push(() => 0x00c0 | roll(16), () => [0x00fb, 0x00fc, 0x00fe, 0x00ff][roll(4)], () => 0xd000 | x << 8 | y << 4, () => 0xf000 | x << 8 | [0x30, 0x75, 0x85][roll(3)]);
  if (LEVEL[machine] > 1) kinds.push(() => 0x00d0 | roll(16), () => 0x5002 | x << 8 | y << 4 | roll(2), () => 0xf000, () => 0xf001 | roll(4) << 8, () => 0xf002, () => 0xf03a | x << 8);
  return roll(400) ? kinds[roll(kinds.length)]() : roll(65536);
}
const rowsOf = (machine, plane) => Array.from({ length: 64 }, (_, y) => {
  let row = 0n;
  for (let x = 0; x < 128; x++) row = row << 1n | (machine.display[y * 128 + x] & plane ? 1n : 0n);
  return row;
});

for (const machine of ALL) {
  test(`random programs do the same on a second, plainer machine (${machine})`, () => {
    const met = new Set();
    let steps = 0;
    for (let program = 0; program < 400; program++) {
      const roll = dice(program * 4 + ALL.indexOf(machine) + 1);
      const rom = Uint8Array.from({ length: 1500 }, () => 0);
      for (let at = 0; at < rom.length; at += 2) { const word = instruction(roll, machine); rom[at] = word >> 8; rom[at + 1] = word; }
      const real = new Chip8(rom, { machine, speed: 1e9, quirks: { waits: 'never' } });
      const plain = new Reference(real.memory, machine, LEVEL[machine]);
      real.wish.keys = roll(65536);
      plain.keys = Array.from({ length: 16 }, (_, k) => k).filter((k) => real.wish.keys >> k & 1);
      let was = '';
      for (let count = 0; count < 600; count++) {
        const { pc } = real, op = real.word(pc).toString(16).padStart(4, '0');
        real.step();
        const fine = plain.step(real.random >>> 16 & 0xff);
        const about = `program ${program}, step ${count}, ${op} at ${pc.toString(16)} after ${was}`;
        was = op;
        // Where the plain machine goes on although the memory or the stack ends, the real one stops.
        if (real.stopped || !fine) {
          const limit = pc >= real.last || /Too many calls|Return without/.test(real.problem);
          assert.ok(limit || (real.stopped && !fine), `${about}: ${real.problem || 'no problem'} but ${fine}`);
          break;
        }
        assert.deepEqual([real.pc, real.i, real.delay, real.sound, real.pitch, real.hires, real.sp], [plain.pc, plain.index, plain.dt, plain.st, plain.pitch, plain.big, plain.calls.length], about);
        assert.equal(real.v.join(), plain.regs.join(), about);
        if (op[0] === 'd' || op[0] === '0') for (const plane of [0, 1]) assert.deepEqual(rowsOf(real, plane + 1), plain.rows[plane], about);
        met.add(op[0] === '0' ? op.slice(0, 3) : '8f5e'.includes(op[0]) ? op[0] + op.slice(op[0] === 'f' || op[0] === 'e' ? 2 : 3) : op[0]);
        steps++;
      }
      assert.equal(Buffer.compare(Buffer.from(real.memory), Buffer.from(plain.ram)), 0, `memory of program ${program}`);
      assert.equal(real.pattern.join(), plain.tune.join());
      assert.equal(real.flags.join(), plain.saved.join());
    }
    assert.ok(steps > 20000, `only ${steps} steps`);
    for (const kind of ['1', '2', '3', '4', '50', '6', '7', '80', '81', '82', '83', '84', '85', '86', '87', '8e', '9', 'a', 'b', 'c', 'd', 'e9e', 'ea1', 'f07', 'f15', 'f18', 'f1e', 'f29', 'f33', 'f55', 'f65']) assert.ok(met.has(kind), `${kind} was never run`);
  });
}
