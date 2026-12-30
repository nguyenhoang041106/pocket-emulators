import test from 'node:test';
import assert from 'node:assert/strict';
import { run, OPERANDS, flags } from './helpers-cpu.js';

test('NOP moves on by one byte and changes nothing else', () => {
  const { r, took } = run([0x00], { af: 0x12f0 });
  assert.deepEqual([r.pc, r.af, took], [0x0101, 0x12f0, 1]);
});

test('step hands back the machine cycles it took, and the processor adds them up', () => {
  const { cpu, took } = run([0x00, 0x3e, 0x12], {}, {}, 2);
  assert.deepEqual([took, cpu.cycles], [3, 3]);
});

test('LD r,r copies between any two of the eight operands', () => {
  // Every operand holds its own value; H and L also point to the one in memory.
  const start = { b: 0x01, c: 0x02, d: 0x03, e: 0x04, h: 0xc0, l: 0x05, a: 0x07, f: 0xf0 };
  OPERANDS.forEach((to, x) => OPERANDS.forEach((from, y) => {
    if (to === '(hl)' && from === '(hl)') return; // that place is HALT
    const { r, memory } = run([0x40 | (x << 3) | y], start, { 0xc005: 0x06 });
    const want = { ...start, '(hl)': 0x06 };
    want[to] = want[from];
    const got = { b: r.b, c: r.c, d: r.d, e: r.e, h: r.h, l: r.l, a: r.a, f: r.f, '(hl)': memory[0xc005] };
    assert.deepEqual(got, want, `LD ${to},${from}`);
  }));
});

test('LD r,n loads the next byte into any of the eight operands', () => {
  OPERANDS.forEach((to, x) => {
    const { r, memory } = run([0x06 | (x << 3), 0x5a], { hl: 0xc000 });
    assert.equal(to === '(hl)' ? memory[0xc000] : r[to], 0x5a, `LD ${to},n`);
    assert.equal(r.pc, 0x0102);
  });
});

for (const [code, pair] of [[0x01, 'bc'], [0x11, 'de'], [0x21, 'hl'], [0x31, 'sp']]) {
  test(`LD ${pair},nn takes the low byte first`, () => {
    const { r } = run([code, 0x34, 0x12]);
    assert.deepEqual([r[pair], r.pc], [0x1234, 0x0103]);
  });
}

for (const [store, load, pair] of [[0x02, 0x0a, 'bc'], [0x12, 0x1a, 'de']]) {
  test(`LD (${pair}),A stores A`, () => {
    assert.equal(run([store], { a: 0x77, [pair]: 0xc123 }).memory[0xc123], 0x77);
  });
  test(`LD A,(${pair}) loads A`, () => {
    assert.equal(run([load], { [pair]: 0xc123 }, { 0xc123: 0x77 }).r.a, 0x77);
  });
}

for (const [store, load, name, after] of [[0x22, 0x2a, 'HL+', 0xc124], [0x32, 0x3a, 'HL-', 0xc122]]) {
  test(`LD (${name}),A stores A, then moves HL`, () => {
    const { r, memory } = run([store], { a: 0x77, hl: 0xc123 });
    assert.deepEqual([memory[0xc123], r.hl], [0x77, after]);
  });
  test(`LD A,(${name}) loads A, then moves HL`, () => {
    const { r } = run([load], { hl: 0xc123 }, { 0xc123: 0x77 });
    assert.deepEqual([r.a, r.hl], [0x77, after]);
  });
}

test('HL+ and HL- wrap round at the ends of memory', () => {
  assert.equal(run([0x2a], { hl: 0xffff }).r.hl, 0x0000);
  assert.equal(run([0x3a], { hl: 0x0000 }).r.hl, 0xffff);
});

test('LDH (n),A and LDH A,(n) reach the page ff00', () => {
  assert.equal(run([0xe0, 0x80], { a: 0x77 }).memory[0xff80], 0x77);
  assert.equal(run([0xf0, 0x80], {}, { 0xff80: 0x77 }).r.a, 0x77);
});

test('LD (C),A and LD A,(C) reach the page ff00 through C', () => {
  assert.equal(run([0xe2], { a: 0x77, c: 0x82 }).memory[0xff82], 0x77);
  assert.equal(run([0xf2], { c: 0x82 }, { 0xff82: 0x77 }).r.a, 0x77);
});

test('LD (nn),A and LD A,(nn) reach any address', () => {
  assert.equal(run([0xea, 0x34, 0xc2], { a: 0x77 }).memory[0xc234], 0x77);
  assert.equal(run([0xfa, 0x34, 0xc2], {}, { 0xc234: 0x77 }).r.a, 0x77);
});

test('LD (nn),SP stores the low byte first', () => {
  const { memory } = run([0x08, 0x00, 0xc0], { sp: 0xfef9 });
  assert.deepEqual([memory[0xc000], memory[0xc001]], [0xf9, 0xfe]);
});

test('LD SP,HL copies HL', () => {
  assert.equal(run([0xf9], { hl: 0xd123 }).r.sp, 0xd123);
});

test('LD HL,SP+e adds a signed byte and sets the flags of the low byte', () => {
  const { r } = run([0xf8, 0xfe], { sp: 0xfff8, f: 0xc0 });
  assert.deepEqual([r.hl, r.sp, flags(r.f)], [0xfff6, 0xfff8, '--HC']);
});

for (const [push, pop, pair] of [[0xc5, 0xc1, 'bc'], [0xd5, 0xd1, 'de'], [0xe5, 0xe1, 'hl'], [0xf5, 0xf1, 'af']]) {
  test(`PUSH ${pair} puts the high byte above the low byte`, () => {
    const { r, memory } = run([push], { [pair]: 0x1230 });
    assert.deepEqual([memory[0xfffd], memory[0xfffc], r.sp], [0x12, 0x30, 0xfffc]);
  });
  test(`POP ${pair} takes them back`, () => {
    const { r } = run([pop], { sp: 0xc000 }, { 0xc000: [0x30, 0x12] });
    assert.deepEqual([r[pair], r.sp], [0x1230, 0xc002]);
  });
}

test('POP AF drops the lower four bits of F', () => {
  assert.equal(run([0xf1], { sp: 0xc000 }, { 0xc000: [0xff, 0x12] }).r.af, 0x12f0);
});

test('the stack also works from an odd address', () => {
  const { r, memory } = run([0xc5], { bc: 0x1234, sp: 0xd001 });
  assert.deepEqual([memory[0xd000], memory[0xcfff], r.sp], [0x12, 0x34, 0xcfff]);
});

test('the stack wraps round at the ends of memory', () => {
  const pushed = run([0xc5], { bc: 0x1234, sp: 0x0000 });
  assert.deepEqual([pushed.memory[0xffff], pushed.memory[0xfffe], pushed.r.sp], [0x12, 0x34, 0xfffe]);
  const popped = run([0xc1], { sp: 0xffff }, { 0xffff: 0x34, 0x0000: 0x12 });
  assert.deepEqual([popped.r.bc, popped.r.sp], [0x1234, 0x0001]);
});

test('the program counter wraps round at the end of memory', () => {
  const { r } = run([], { pc: 0xffff }, { 0xffff: 0x3e, 0x0000: 0x42 });
  assert.deepEqual([r.a, r.pc], [0x42, 0x0001]);
});
