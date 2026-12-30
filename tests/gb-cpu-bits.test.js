import test from 'node:test';
import assert from 'node:assert/strict';
import { run, OPERANDS, flags, hex } from './helpers-cpu.js';

/** Runs one CB instruction with 0x85 (or another value) in its operand. */
function onOperand(code, value, f = 0) {
  const operand = OPERANDS[code & 7];
  const start = { hl: 0xc000, f };
  if (operand !== '(hl)') start[operand] = value;
  // With H or L as the operand HL points elsewhere, but then nothing reads memory.
  const m = run([0xcb, code], start, { 0xc000: value });
  return { ...m, result: operand === '(hl)' ? m.memory[0xc000] : m.r[operand] };
}

// 85 with a carry before.
[['RLC', '0b ---C'], ['RRC', 'c2 ---C'], ['RL', '0b ---C'], ['RR', 'c2 ---C'],
  ['SLA', '0a ---C'], ['SRA', 'c2 ---C'], ['SWAP', '58 ----'], ['SRL', '42 ---C']].forEach(([name, want], x) => {
  test(`${name} works on any of the eight operands`, () => {
    OPERANDS.forEach((operand, y) => {
      const { result, r } = onOperand((x << 3) | y, 0x85, 0x10);
      assert.equal(`${hex(result)} ${flags(r.f)}`, want, `${name} ${operand}`);
    });
  });
});

test('RLC and RL, RRC and RR differ in the bit that comes in', () => {
  const twist = (x) => hex(onOperand((x << 3) | 0, 0x81, 0).result);
  assert.deepEqual([0, 1, 2, 3].map(twist), ['03', 'c0', '02', '40']);
});

test('unlike the short rotations of A, the long ones set Z', () => {
  const { r } = onOperand(0x17, 0x80); // RL A
  assert.deepEqual([r.a, flags(r.f)], [0, 'Z--C']);
});

test('BIT looks at one bit of any operand and changes nothing but flags', () => {
  for (let index = 0; index < 8; index++) {
    OPERANDS.forEach((operand, y) => {
      const code = 0x40 | (index << 3) | y;
      const set = onOperand(code, 1 << index, 0xd0), clear = onOperand(code, 0xff & ~(1 << index), 0x00);
      assert.deepEqual([flags(set.r.f), set.result], ['--HC', 1 << index], `BIT ${index},${operand}, set`);
      assert.deepEqual([flags(clear.r.f), clear.result], ['Z-H-', 0xff & ~(1 << index)], `BIT ${index},${operand}, clear`);
    });
  }
});

test('RES clears one bit of any operand and keeps the flags', () => {
  for (let index = 0; index < 8; index++) {
    OPERANDS.forEach((operand, y) => {
      const { result, r } = onOperand(0x80 | (index << 3) | y, 0xff, 0xf0);
      assert.deepEqual([result, r.f], [0xff & ~(1 << index), 0xf0], `RES ${index},${operand}`);
    });
  }
});

test('SET sets one bit of any operand and keeps the flags', () => {
  for (let index = 0; index < 8; index++) {
    OPERANDS.forEach((operand, y) => {
      const { result, r } = onOperand(0xc0 | (index << 3) | y, 0x00, 0x50);
      assert.deepEqual([result, r.f], [1 << index, 0x50], `SET ${index},${operand}`);
    });
  }
});
