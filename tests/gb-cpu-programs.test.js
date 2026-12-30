import test from 'node:test';
import assert from 'node:assert/strict';
import { machine } from './helpers-cpu.js';

/** Runs a program written for these tests until it reaches HALT. */
function untilHalt(program, registers = {}, memory = {}) {
  const m = machine(program, registers, memory);
  for (let steps = 0; !m.cpu.halted; steps++) {
    if (steps > 100000) throw new Error('the program does not end');
    m.cpu.step();
  }
  return m;
}

test('a loop multiplies two numbers by adding', () => {
  const program = [
    0x21, 0x00, 0x00, // LD HL,0
    0x16, 0x00, //       LD D,0
    0x19, //             again: ADD HL,DE
    0x3d, //             DEC A
    0x20, 0xfc, //       JR NZ,again
    0x76, //             HALT
  ];
  for (const [a, e] of [[1, 1], [7, 6], [255, 255], [200, 123]]) {
    const { r, cpu } = untilHalt(program, { a, e });
    assert.equal(r.hl, a * e);
    // 3 + 2 to begin, 2 + 1 + 3 a round but 2 for the last jump, 1 to halt
    assert.equal(cpu.cycles, 5 + 6 * a - 1 + 1);
  }
});

test('a subroutine that calls itself works out Fibonacci numbers', () => {
  const program = [
    0xcd, 0x04, 0x01, // CALL fib
    0x76, //             HALT
    0xfe, 0x02, //       fib: CP 2
    0xd8, //             RET C          fib(0) = 0, fib(1) = 1
    0x3d, //             DEC A
    0xf5, //             PUSH AF
    0xcd, 0x04, 0x01, // CALL fib       fib(n - 1)
    0x47, //             LD B,A
    0xf1, //             POP AF
    0x3d, //             DEC A
    0xc5, //             PUSH BC
    0xcd, 0x04, 0x01, // CALL fib       fib(n - 2)
    0xc1, //             POP BC
    0x80, //             ADD A,B
    0xc9, //             RET
  ];
  for (const [n, want] of [[0, 0], [1, 1], [2, 1], [7, 13], [13, 233]]) {
    const { r } = untilHalt(program, { a: n });
    assert.deepEqual([r.a, r.sp], [want, 0xfffe], `fib(${n})`);
  }
});

test('a loop copies a block of memory', () => {
  const text = [...Buffer.from('forty two bytes, copied one after the other')];
  const program = [
    0x2a, //       again: LD A,(HL+)
    0x12, //       LD (DE),A
    0x13, //       INC DE
    0x0b, //       DEC BC
    0x78, //       LD A,B
    0xb1, //       OR C
    0x20, 0xf8, // JR NZ,again
    0x76, //       HALT
  ];
  const { memory } = untilHalt(program, { hl: 0xc000, de: 0xd000, bc: text.length }, { 0xc000: text });
  assert.deepEqual([...memory.slice(0xd000, 0xd000 + text.length + 1)], [...text, 0]);
});

test('long decimal numbers are added digit pair by digit pair', () => {
  const program = [
    0xa7, //       AND A        no carry at the start
    0x1a, //       again: LD A,(DE)
    0x8e, //       ADC A,(HL)
    0x27, //       DAA
    0x22, //       LD (HL+),A
    0x13, //       INC DE
    0x05, //       DEC B        keeps the carry
    0x20, 0xf8, // JR NZ,again
    0x76, //       HALT
  ];
  // 98765432 + 12345678, lowest digits first
  const { r, memory } = untilHalt(program, { hl: 0xc000, de: 0xd000, b: 4 },
    { 0xc000: [0x32, 0x54, 0x76, 0x98], 0xd000: [0x78, 0x56, 0x34, 0x12] });
  assert.deepEqual([...memory.slice(0xc000, 0xc004)], [0x10, 0x11, 0x11, 0x11]);
  assert.equal(r.f & 0x10, 0x10); // the ninth digit: 111111110
});

test('shifts and rotations divide a 16-bit number by a power of two', () => {
  const program = [
    0xcb, 0x3c, // again: SRL H
    0xcb, 0x1d, // RR L
    0x05, //       DEC B
    0x20, 0xf9, // JR NZ,again
    0x76, //       HALT
  ];
  assert.equal(untilHalt(program, { hl: 0xbeef, b: 5 }).r.hl, 0xbeef >> 5);
});
