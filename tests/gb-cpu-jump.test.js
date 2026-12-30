import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from './helpers-cpu.js';

const Z = 0x80, C = 0x10;
// The four conditions: their number, flags for which they hold, flags for which they do not.
const CONDITIONS = [['NZ', 0, 0x70, Z], ['Z', 1, Z, 0x70], ['NC', 2, 0xe0, C], ['C', 3, C, 0xe0]];

test('JP nn jumps', () => {
  assert.equal(run([0xc3, 0x34, 0x12]).r.pc, 0x1234);
});

test('JP HL jumps to the address in HL, not to one stored there', () => {
  assert.equal(run([0xe9], { hl: 0xc000 }, { 0xc000: [0x34, 0x12] }).r.pc, 0xc000);
});

test('JR e counts from the instruction after it', () => {
  assert.equal(run([0x18, 0x05]).r.pc, 0x0107);
  assert.equal(run([0x18, 0xfe]).r.pc, 0x0100); // jumps to itself
  assert.equal(run([0x18, 0x80]).r.pc, 0x0082);
  assert.equal(run([0x18, 0x7f]).r.pc, 0x0181);
});

test('JR e wraps round at the ends of memory', () => {
  assert.equal(run([], { pc: 0x0000 }, { 0x0000: [0x18, 0xfa] }).r.pc, 0xfffc);
  assert.equal(run([], { pc: 0xfff0 }, { 0xfff0: [0x18, 0x20] }).r.pc, 0x0012);
});

test('CALL nn keeps the address after it on the stack', () => {
  const { r, memory } = run([0xcd, 0x34, 0x12]);
  assert.deepEqual([r.pc, r.sp, memory[0xfffd], memory[0xfffc]], [0x1234, 0xfffc, 0x01, 0x03]);
});

test('RET goes back to the address on the stack', () => {
  const { r } = run([0xc9], { sp: 0xc000 }, { 0xc000: [0x34, 0x12] });
  assert.deepEqual([r.pc, r.sp], [0x1234, 0xc002]);
});

test('RST calls one of eight fixed addresses', () => {
  for (let x = 0; x < 8; x++) {
    const { r, memory } = run([0xc7 | (x << 3)]);
    assert.deepEqual([r.pc, r.sp, memory[0xfffd], memory[0xfffc]], [x * 8, 0xfffc, 0x01, 0x01]);
  }
});

for (const [name, x, yes, no] of CONDITIONS) {
  test(`JR ${name} jumps only when it holds, and is a cycle shorter when not`, () => {
    const taken = run([0x20 | (x << 3), 0x10], { f: yes }), not = run([0x20 | (x << 3), 0x10], { f: no });
    assert.deepEqual([taken.r.pc, taken.took, not.r.pc, not.took], [0x0112, 3, 0x0102, 2]);
  });
  test(`JP ${name} jumps only when it holds, and is a cycle shorter when not`, () => {
    const program = [0xc2 | (x << 3), 0x34, 0x12];
    const taken = run(program, { f: yes }), not = run(program, { f: no });
    assert.deepEqual([taken.r.pc, taken.took, not.r.pc, not.took], [0x1234, 4, 0x0103, 3]);
  });
  test(`CALL ${name} calls only when it holds, and leaves the stack alone when not`, () => {
    const program = [0xc4 | (x << 3), 0x34, 0x12];
    const taken = run(program, { f: yes }), not = run(program, { f: no });
    assert.deepEqual([taken.r.pc, taken.r.sp, taken.took], [0x1234, 0xfffc, 6]);
    assert.deepEqual([not.r.pc, not.r.sp, not.took], [0x0103, 0xfffe, 3]);
  });
  test(`RET ${name} returns only when it holds`, () => {
    const at = (f) => run([0xc0 | (x << 3)], { sp: 0xc000, f }, { 0xc000: [0x34, 0x12] });
    const taken = at(yes), not = at(no);
    assert.deepEqual([taken.r.pc, taken.r.sp, taken.took], [0x1234, 0xc002, 5]);
    assert.deepEqual([not.r.pc, not.r.sp, not.took], [0x0101, 0xc000, 2]);
  });
}
