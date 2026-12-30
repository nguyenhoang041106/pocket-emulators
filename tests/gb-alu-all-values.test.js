// Every possible input, checked against a second way of working things out:
// sums bit by bit like on paper, shifts as strings of binary digits.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as alu from '../src/gameboy/cpu/alu.js';
import { Registers, Z, N, H, C } from '../src/gameboy/cpu/registers.js';

/** Adds bit by bit and also hands back the carry out of every bit. */
function onPaper(a, b, carry, bits) {
  let result = 0;
  const carries = [];
  for (let i = 0; i < bits; i++) {
    const ones = ((a >> i) & 1) + ((b >> i) & 1) + carry;
    result |= (ones & 1) << i;
    carry = ones >> 1;
    carries.push(carry);
  }
  return { result, carries };
}

const r = new Registers();
const check = (name, a, b, f, want) => {
  if (r.a !== want[0] || r.f !== want[1]) assert.fail(`${name} ${a}, ${b} with F = ${f}: got ${r.a} and F = ${r.f}, not ${want}`);
};
const everyPair = (use) => { for (const f of [0, C, Z | N | H]) for (let a = 0; a < 256; a++) for (let b = 0; b < 256; b++) use(a, b, f); };

test('ADD and ADC are right for all numbers', () => {
  everyPair((a, b, f) => {
    for (const name of ['add', 'adc']) {
      const { result, carries } = onPaper(a, b, name === 'adc' && f & C ? 1 : 0, 8);
      Object.assign(r, { a, f });
      alu[name](r, b);
      check(name, a, b, f, [result, (result ? 0 : Z) + (carries[3] ? H : 0) + (carries[7] ? C : 0)]);
    }
  });
});

test('SUB, SBC and CP are right for all numbers', () => {
  everyPair((a, b, f) => {
    for (const name of ['sub', 'sbc', 'cp']) {
      // Taking b off is adding its opposite and one; a missing carry is a borrow.
      const { result, carries } = onPaper(a, 255 - b, name === 'sbc' && f & C ? 0 : 1, 8);
      Object.assign(r, { a, f });
      alu[name](r, b);
      check(name, a, b, f, [name === 'cp' ? a : result, (result ? 0 : Z) + N + (carries[3] ? 0 : H) + (carries[7] ? 0 : C)]);
    }
  });
});

test('INC and DEC are right for all numbers', () => {
  for (const f of [0, C, 0xf0]) for (let v = 0; v < 256; v++) {
    r.f = f;
    const up = onPaper(v, 1, 0, 8);
    assert.deepEqual([alu.inc(r, v), r.f], [up.result, (up.result ? 0 : Z) + (up.carries[3] ? H : 0) + (f & C)], `INC ${v}`);
    r.f = f;
    const down = onPaper(v, 255, 0, 8);
    assert.deepEqual([alu.dec(r, v), r.f], [down.result, (down.result ? 0 : Z) + N + (down.carries[3] ? 0 : H) + (f & C)], `DEC ${v}`);
  }
});

test('shifts and rotations are right for all numbers', () => {
  // Digits of the number, the carry before: digits of the result, the carry after.
  const RULES = {
    rlc: (d) => [d.slice(1) + d[0], d[0]],
    rrc: (d) => [d[7] + d.slice(0, 7), d[7]],
    rl: (d, carry) => [d.slice(1) + carry, d[0]],
    rr: (d, carry) => [carry + d.slice(0, 7), d[7]],
    sla: (d) => [`${d.slice(1)}0`, d[0]],
    sra: (d) => [d[0] + d.slice(0, 7), d[7]],
    swap: (d) => [d.slice(4) + d.slice(0, 4), '0'],
    srl: (d) => [`0${d.slice(0, 7)}`, d[7]],
  };
  for (const [name, rule] of Object.entries(RULES)) for (const f of [0, C, 0xe0, 0xf0]) for (let v = 0; v < 256; v++) {
    r.f = f;
    const [digits, out] = rule(v.toString(2).padStart(8, '0'), f & C ? '1' : '0');
    const want = parseInt(digits, 2);
    assert.deepEqual([alu[name](r, v), r.f], [want, (want ? 0 : Z) + (out === '1' ? C : 0)], `${name} ${v} with F = ${f}`);
  }
});

test('DAA is right for every A it can meet after a decimal sum or difference', () => {
  const digits = (n) => parseInt(String(n), 16);
  for (let x = 0; x < 100; x++) for (let y = 0; y < 100; y++) {
    r.a = digits(x);
    alu.add(r, digits(y));
    alu.daa(r);
    assert.deepEqual([r.a, r.f], [digits((x + y) % 100), ((x + y) % 100 ? 0 : Z) + (x + y > 99 ? C : 0)], `${x} + ${y}`);
    r.a = digits(x);
    alu.sub(r, digits(y));
    alu.daa(r);
    assert.deepEqual([r.a, r.f], [digits((x - y + 100) % 100), (x === y ? Z : 0) + N + (x < y ? C : 0)], `${x} - ${y}`);
  }
});

test('ADD HL is right at every place a carry can begin or end', () => {
  const values = new Set([0, 0xffff]);
  for (let i = 0; i < 16; i++) for (const near of [-1, 0, 1]) { values.add((1 << i) + near); values.add((0xffff ^ (1 << i)) + near & 0xffff); }
  for (const a of values) for (const b of values) {
    const { result, carries } = onPaper(a, b, 0, 16);
    r.hl = a;
    r.f = Z | N;
    alu.addHL(r, b);
    assert.deepEqual([r.hl, r.f], [result, Z + (carries[11] ? H : 0) + (carries[15] ? C : 0)], `${a} + ${b}`);
  }
});

test('SP plus a signed byte is right for all bytes', () => {
  for (const sp of [0x0000, 0x00ff, 0x0100, 0x7ff8, 0xc0f7, 0xfffe, 0xffff]) for (let v = 0; v < 256; v++) {
    const { result } = onPaper(sp, v < 128 ? v : v + 0xff00, 0, 16);
    const { carries } = onPaper(sp & 0xff, v, 0, 8);
    Object.assign(r, { sp, f: 0xf0 });
    assert.deepEqual([alu.offsetSP(r, v), r.f], [result, (carries[3] ? H : 0) + (carries[7] ? C : 0)], `${sp} + ${v}`);
  }
});
