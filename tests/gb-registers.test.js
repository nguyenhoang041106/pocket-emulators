import test from 'node:test';
import assert from 'node:assert/strict';
import { Registers, Z, N, H, C } from '../src/gameboy/cpu/registers.js';

test('the flags sit in the upper four bits of F, zero highest', () => {
  assert.deepEqual([Z, N, H, C], [0x80, 0x40, 0x20, 0x10]);
});

test('every register starts at zero', () => {
  const r = new Registers();
  assert.deepEqual([r.a, r.f, r.b, r.c, r.d, r.e, r.h, r.l, r.sp, r.pc], Array(10).fill(0));
});

for (const [pair, high, low] of [['bc', 'b', 'c'], ['de', 'd', 'e'], ['hl', 'h', 'l'], ['af', 'a', 'f']]) {
  test(`${pair.toUpperCase()} joins ${high.toUpperCase()} as its high half and ${low.toUpperCase()} as its low half`, () => {
    const r = new Registers();
    r[high] = 0x12;
    r[low] = 0x30;
    assert.equal(r[pair], 0x1230);
  });

  test(`writing ${pair.toUpperCase()} sets both halves`, () => {
    const r = new Registers();
    r[pair] = 0xabc0;
    assert.deepEqual([r[high], r[low]], [0xab, 0xc0]);
  });
}

test('the lower four bits of F do not exist, so writing AF drops them', () => {
  const r = new Registers();
  r.af = 0x12ff;
  assert.equal(r.af, 0x12f0);
});

test('the other pairs keep all sixteen bits', () => {
  const r = new Registers();
  r.bc = r.de = r.hl = 0xffff;
  assert.deepEqual([r.bc, r.de, r.hl], [0xffff, 0xffff, 0xffff]);
});

test('a pair wraps round at sixteen bits', () => {
  const r = new Registers();
  r.hl = 0x10000;
  assert.equal(r.hl, 0);
  r.hl = r.hl - 1;
  assert.equal(r.hl, 0xffff);
});
