import assert from 'node:assert/strict';
import test from 'node:test';
import { LARGE_AT } from '../src/chip8/font.js';
import { machineWith, ran } from './helpers.js';

const xochip = { machine: 'xochip' }, superchip = { machine: 'superchip' };

test('the large digits, and the registers that are kept', () => {
  assert.equal(ran([0x6107, 0xf130], superchip).i, LARGE_AT + 70);
  const m = ran([0x6011, 0x6122, 0x6233, 0xf275, 0x6000, 0x6100, 0x6200, 0xf185], superchip);
  assert.deepEqual([...m.flags.subarray(0, 4)], [0x11, 0x22, 0x33, 0]);
  assert.deepEqual([...m.v.subarray(0, 3)], [0x11, 0x22, 0]);
  assert.equal(m.flagsChanged, true);
  assert.equal(machineWith([0xf185], { ...superchip, flags: [9, 8] }).flags[1], 8);
});
test('the calculator keeps eight of them, the XO-CHIP sixteen', () => {
  assert.notEqual(ran([0xf875], superchip).problem, '');
  assert.notEqual(ran([0xf885], superchip).problem, '');
  assert.equal(ran([0x6f05, 0xff75], xochip).flags[15], 5);
});
test('leaving the interpreter ends the program without a problem', () => {
  const m = ran([0x00fd, 0x6001], superchip, 5);
  assert.equal(m.stopped, true);
  assert.equal(m.pc, 0x200);
  assert.equal(m.ended, true);
  assert.equal(m.problem, '');
  assert.equal(m.v[0], 0);
});
test('a long address fills all of I', () => {
  const m = ran([0xf000, 0xabcd], xochip, 1);
  assert.equal(m.i, 0xabcd);
  assert.equal(m.pc, 0x204);
});
test('every skip jumps over a whole long instruction, but only on the XO-CHIP', () => {
  for (const word of [0x3000, 0x4001, 0x5010, 0x9020, 0xe0a1]) {
    assert.equal(ran([0x6205, word, 0xf000, 0x1234], xochip, 2).pc, 0x208, word.toString(16));
    assert.equal(ran([0x6205, word, 0xf000, 0x1234], superchip, 2).pc, 0x206, word.toString(16));
  }
  assert.equal(ran([0x3000, 0xf100], xochip, 1).pc, 0x204);
});
test('a range of registers, in both directions, without moving I', () => {
  const up = ran([0x6111, 0x6222, 0x6333, 0xa300, 0x5132], xochip);
  assert.deepEqual([...up.memory.subarray(0x300, 0x310)], [0x11, 0x22, 0x33, ...new Array(13).fill(0)]);
  assert.equal(up.i, 0x300);
  const down = ran([0x6111, 0x6222, 0x6333, 0xa300, 0x5312], xochip);
  assert.deepEqual([...down.memory.subarray(0x300, 0x304)], [0x33, 0x22, 0x11, 0]);
  const back = ran([0xa206, 0x5133, 0x1204, 0x0708, 0x0900], xochip, 2);
  assert.deepEqual([...back.v.subarray(0, 5)], [0, 7, 8, 9, 0]);
  const reversed = ran([0xa206, 0x5313, 0x1204, 0x0708, 0x0900], xochip, 2);
  assert.deepEqual([...reversed.v.subarray(0, 5)], [0, 9, 8, 7, 0]);
  assert.equal(reversed.i, 0x206);
  assert.equal(ran([0x6444, 0xa300, 0x5442], xochip).memory[0x300], 0x44, 'one register alone');
});
test('the sound pattern is a copy, and the pitch a register', () => {
  const m = ran([0xa200, 0x6170, 0xf002, 0xf13a], xochip);
  assert.deepEqual([...m.pattern.subarray(0, 4)], [0xa2, 0x00, 0x61, 0x70]);
  assert.equal(m.pitch, 0x70);
  m.memory[0x200] = 0;
  assert.equal(m.pattern[0], 0xa2);
  assert.equal(machineWith([0x1200], xochip).pitch, 64);
});
test('I reaches all 64 KB, and starts again at the end', () => {
  const m = ran([0x6077, 0x6188, 0xf000, 0xffff, 0xf155], xochip, 4);
  assert.equal(m.memory[0xffff], 0x77);
  assert.equal(m.memory[0], 0x88);
  assert.equal(m.i, 1);
});
