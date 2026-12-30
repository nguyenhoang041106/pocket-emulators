import test from 'node:test';
import assert from 'node:assert/strict';
import { run, OPERANDS, flags } from './helpers-cpu.js';

// A = 3c and a carry; every operand in turn holds 0f. The results tell all eight operations apart.
const OPERATIONS = [
  ['ADD', 0x3c + 0x0f, '--H-'],
  ['ADC', 0x3c + 0x0f + 1, '--H-'],
  ['SUB', 0x3c - 0x0f, '-NH-'],
  ['SBC', 0x3c - 0x0f - 1, '-NH-'],
  ['AND', 0x0c, '--H-'],
  ['XOR', 0x33, '----'],
  ['OR', 0x3f, '----'],
  ['CP', 0x3c, '-NH-'],
];

OPERATIONS.forEach(([name, result, f], x) => {
  test(`${name} takes any of the other seven operands`, () => {
    OPERANDS.forEach((operand, y) => {
      if (operand === 'a') return;
      const others = { b: 0xee, c: 0xee, d: 0xee, e: 0xee, h: 0xc0, l: 0x00 };
      if (operand !== '(hl)') others[operand] = 0x0f;
      const { r } = run([0x80 | (x << 3) | y], { a: 0x3c, f: 0x10, ...others }, { 0xc000: operand === '(hl)' ? 0x0f : 0xee });
      assert.deepEqual([r.a, flags(r.f)], [result, f], `${name} ${operand}`);
    });
  });

  test(`${name} takes the next byte of the program`, () => {
    const { r } = run([0xc6 | (x << 3), 0x0f], { a: 0x3c, f: 0x10 });
    assert.deepEqual([r.a, flags(r.f), r.pc], [result, f, 0x0102]);
  });
});

test('every operation also works on A with itself', () => {
  const results = OPERATIONS.map((_, x) => {
    const { r } = run([0x87 | (x << 3)], { a: 0x81, f: 0x10 });
    return `${r.a.toString(16)} ${flags(r.f)}`;
  });
  assert.deepEqual(results, ['2 ---C', '3 ---C', '0 ZN--', 'ff -NHC', '81 --H-', '0 Z---', '81 ----', '81 ZN--']);
});

test('INC r and DEC r change any of the eight operands', () => {
  OPERANDS.forEach((operand, x) => {
    const value = (m) => (operand === '(hl)' ? m.memory[0xc000] : m.r[operand]);
    const start = { hl: 0xc000 };
    if (operand !== '(hl)') start[operand] = 0x0f;
    const up = run([0x04 | (x << 3)], start, { 0xc000: 0x0f });
    assert.deepEqual([value(up), flags(up.r.f)], [0x10, '--H-'], `INC ${operand}`);
    const down = run([0x05 | (x << 3)], start, { 0xc000: 0x0f });
    assert.deepEqual([value(down), flags(down.r.f)], [0x0e, '-N--'], `DEC ${operand}`);
  });
});

for (const [inc, dec, add, pair] of [[0x03, 0x0b, 0x09, 'bc'], [0x13, 0x1b, 0x19, 'de'], [0x23, 0x2b, 0x29, 'hl'], [0x33, 0x3b, 0x39, 'sp']]) {
  test(`INC ${pair} wraps round and leaves the flags alone`, () => {
    const { r } = run([inc], { [pair]: 0xffff, f: 0x50 });
    assert.deepEqual([r[pair], r.f], [0x0000, 0x50]);
    assert.equal(run([inc], { [pair]: 0x12ff }).r[pair], 0x1300);
  });
  test(`DEC ${pair} wraps round and leaves the flags alone`, () => {
    const { r } = run([dec], { [pair]: 0x0000, f: 0xa0 });
    assert.deepEqual([r[pair], r.f], [0xffff, 0xa0]);
    assert.equal(run([dec], { [pair]: 0x1300 }).r[pair], 0x12ff);
  });
  test(`ADD HL,${pair}`, () => {
    const { r } = run([add], { hl: 0x0fff, [pair]: pair === 'hl' ? 0x0fff : 0x0002, f: 0xc0 });
    assert.deepEqual([r.hl, flags(r.f)], [pair === 'hl' ? 0x1ffe : 0x1001, 'Z-H-']);
  });
}

test('ADD SP,e adds a signed byte', () => {
  const { r } = run([0xe8, 0xf8], { sp: 0xfff8, f: 0xc0 });
  assert.deepEqual([r.sp, flags(r.f)], [0xfff0, '--HC']);
  assert.equal(run([0xe8, 0x02], { sp: 0xffff }).r.sp, 0x0001);
});

test('the four short rotations of A always clear Z', () => {
  const rotate = (code, a, f) => { const { r } = run([code], { a, f }); return `${r.a.toString(16)} ${flags(r.f)}`; };
  assert.deepEqual([
    rotate(0x07, 0x85, 0xe0), // RLCA
    rotate(0x0f, 0x01, 0xe0), // RRCA
    rotate(0x17, 0x80, 0xe0), // RLA, no carry comes in: the result is zero
    rotate(0x1f, 0x01, 0xe0), // RRA, the same
    rotate(0x17, 0x01, 0x10),
    rotate(0x1f, 0x80, 0x10),
  ], ['b ---C', '80 ---C', '0 ---C', '0 ---C', '3 ----', 'c0 ----']);
});

test('DAA puts a decimal sum right', () => {
  const { r } = run([0xc6, 0x28, 0x27], { a: 0x19 }, {}, 2); // 19 + 28
  assert.equal(r.a, 0x47);
});

test('CPL turns every bit of A over and sets N and H only', () => {
  const { r } = run([0x2f], { a: 0x35, f: 0x90 });
  assert.deepEqual([r.a, flags(r.f)], [0xca, 'ZNHC']);
  assert.equal(flags(run([0x2f], { a: 0xff }).r.f), '-NH-');
});

test('SCF sets C, CCF turns it over; both keep Z and clear N and H', () => {
  assert.equal(flags(run([0x37], { f: 0xe0 }).r.f), 'Z--C');
  assert.equal(flags(run([0x3f], { f: 0x70 }).r.f), '----');
  assert.equal(flags(run([0x3f], { f: 0xe0 }).r.f), 'Z--C');
});
