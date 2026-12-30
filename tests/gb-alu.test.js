import test from 'node:test';
import assert from 'node:assert/strict';
import * as alu from '../src/gameboy/cpu/alu.js';
import { Registers, Z, N, H, C } from '../src/gameboy/cpu/registers.js';
import { hex, flags } from './helpers-cpu.js';

/** Runs one operation on A and says what A and the flags became, for example "10 --H-". */
function onA(operation, a, value, f = 0) {
  const r = Object.assign(new Registers(), { a, f });
  operation(r, value);
  return `${hex(r.a)} ${flags(r.f)}`;
}
/** Runs one operation that hands its result back. */
function onByte(operation, value, f = 0) {
  const r = Object.assign(new Registers(), { f });
  const result = operation(r, value);
  return `${hex(result)} ${flags(r.f)}`;
}
/** One test for each line: name, what was worked out, what it should be. */
const table = (name, rows) => rows.forEach(([what, got, want]) => test(`${name}: ${what}`, () => assert.equal(got(), want)));

table('ADD', [
  ['small numbers set no flag', () => onA(alu.add, 0x12, 0x34), '46 ----'],
  ['a carry out of bit 3 sets H', () => onA(alu.add, 0x0f, 0x01), '10 --H-'],
  ['a carry out of bit 7 sets C', () => onA(alu.add, 0xf0, 0x20), '10 ---C'],
  ['wrapping to zero sets Z, H and C', () => onA(alu.add, 0xff, 0x01), '00 Z-HC'],
  ['an old carry is not added', () => onA(alu.add, 0x01, 0x01, C), '02 ----'],
  ['an old N is cleared', () => onA(alu.add, 0x01, 0x01, N), '02 ----'],
]);

table('ADC', [
  ['without a carry it is a plain sum', () => onA(alu.adc, 0x12, 0x34), '46 ----'],
  ['the carry adds one', () => onA(alu.adc, 0x12, 0x34, C), '47 ----'],
  ['the carry alone can fill bit 3', () => onA(alu.adc, 0x0f, 0x00, C), '10 --H-'],
  ['the carry alone can wrap to zero', () => onA(alu.adc, 0xff, 0x00, C), '00 Z-HC'],
  ['adding 255 and a carry gives A back with C set', () => onA(alu.adc, 0x42, 0xff, C), '42 --HC'],
]);

table('SUB', [
  ['sets N', () => onA(alu.sub, 0x46, 0x34), '12 -N--'],
  ['a borrow from bit 4 sets H', () => onA(alu.sub, 0x10, 0x01), '0f -NH-'],
  ['a borrow out of bit 7 sets C', () => onA(alu.sub, 0x10, 0x20), 'f0 -N-C'],
  ['equal numbers give zero', () => onA(alu.sub, 0x3e, 0x3e), '00 ZN--'],
  ['an old carry is not taken off', () => onA(alu.sub, 0x05, 0x01, C), '04 -N--'],
]);

table('SBC', [
  ['without a carry it is a plain difference', () => onA(alu.sbc, 0x46, 0x34), '12 -N--'],
  ['the carry takes one more off', () => onA(alu.sbc, 0x46, 0x34, C), '11 -N--'],
  ['the carry alone can borrow', () => onA(alu.sbc, 0x00, 0x00, C), 'ff -NHC'],
  ['taking off 255 and a carry gives A back with C set', () => onA(alu.sbc, 0x42, 0xff, C), '42 -NHC'],
  ['reaching zero through the carry sets Z', () => onA(alu.sbc, 0x02, 0x01, C), '00 ZN--'],
]);

table('AND', [
  ['always sets H', () => onA(alu.and, 0xf5, 0x3c), '34 --H-'],
  ['no common bit gives zero, and C is cleared', () => onA(alu.and, 0xf0, 0x0f, C | N), '00 Z-H-'],
]);
table('XOR', [
  ['clears the other flags', () => onA(alu.xor, 0xf5, 0x3c, N | H | C), 'c9 ----'],
  ['a number with itself gives zero', () => onA(alu.xor, 0x5a, 0x5a), '00 Z---'],
]);
table('OR', [
  ['clears the other flags', () => onA(alu.or, 0x50, 0x0a, N | H | C), '5a ----'],
  ['zero with zero gives zero', () => onA(alu.or, 0, 0), '00 Z---'],
]);
table('CP', [
  ['leaves A alone and sets flags like SUB', () => onA(alu.cp, 0x3e, 0x3e), '3e ZN--'],
  ['a larger number sets C', () => onA(alu.cp, 0x10, 0x21), '10 -NHC'],
]);

table('INC', [
  ['adds one', () => onByte(alu.inc, 0x41), '42 ----'],
  ['sets H when the lower half overflows', () => onByte(alu.inc, 0x0f), '10 --H-'],
  ['wraps to zero without touching a clear C', () => onByte(alu.inc, 0xff), '00 Z-H-'],
  ['keeps a set C', () => onByte(alu.inc, 0x01, C | N), '02 ---C'],
]);
table('DEC', [
  ['takes one off', () => onByte(alu.dec, 0x42), '41 -N--'],
  ['sets H when the lower half borrows', () => onByte(alu.dec, 0x10), '0f -NH-'],
  ['reaches zero', () => onByte(alu.dec, 0x01), '00 ZN--'],
  ['wraps to 255 and keeps C', () => onByte(alu.dec, 0x00, C), 'ff -NHC'],
]);

table('DAA', [
  ['after 19 + 28 the sum reads 47', () => onA(alu.daa, 0x41, 0, H), '47 ----'],
  ['a digit above 9 is put right', () => onA(alu.daa, 0x0a), '10 ----'],
  ['after 90 + 20 the sum reads 10 with a carry', () => onA(alu.daa, 0xb0), '10 ---C'],
  ['after 99 + 01 the sum reads 00 with a carry', () => onA(alu.daa, 0x9a), '00 Z--C'],
  ['a carry from the sum itself stays', () => onA(alu.daa, 0x20, 0, C), '80 ---C'],
  ['after 42 - 15 the difference reads 27', () => onA(alu.daa, 0x2d, 0, N | H), '27 -N--'],
  ['after 10 - 20 the difference reads 90 with a borrow', () => onA(alu.daa, 0xf0, 0, N | C), '90 -N-C'],
  ['after a difference digits above 9 are left alone', () => onA(alu.daa, 0x9a, 0, N), '9a -N--'],
]);

test('ADC and DAA add every pair of two-digit decimal numbers', () => {
  const bcd = (n) => (Math.floor(n / 10) << 4) | (n % 10);
  const r = new Registers();
  for (let x = 0; x < 100; x++) for (let y = 0; y < 100; y++) for (const carry of [0, 1]) {
    r.a = bcd(x);
    r.f = carry ? C : 0;
    alu.adc(r, bcd(y));
    alu.daa(r);
    const sum = x + y + carry;
    assert.equal(r.a, bcd(sum % 100), `${x} + ${y} + ${carry}`);
    assert.equal(Boolean(r.f & C), sum > 99, `carry of ${x} + ${y} + ${carry}`);
  }
});

test('SBC and DAA subtract every pair of two-digit decimal numbers', () => {
  const bcd = (n) => (Math.floor(n / 10) << 4) | (n % 10);
  const r = new Registers();
  for (let x = 0; x < 100; x++) for (let y = 0; y < 100; y++) for (const borrow of [0, 1]) {
    r.a = bcd(x);
    r.f = borrow ? C : 0;
    alu.sbc(r, bcd(y));
    alu.daa(r);
    const difference = x - y - borrow;
    assert.equal(r.a, bcd((difference + 100) % 100), `${x} - ${y} - ${borrow}`);
    assert.equal(Boolean(r.f & C), difference < 0, `borrow of ${x} - ${y} - ${borrow}`);
  }
});

table('RLC', [
  ['bit 7 goes to bit 0 and to C', () => onByte(alu.rlc, 0x85), '0b ---C'],
  ['an old C does not come in', () => onByte(alu.rlc, 0x01, C), '02 ----'],
  ['zero sets Z', () => onByte(alu.rlc, 0x00), '00 Z---'],
]);
table('RRC', [
  ['bit 0 goes to bit 7 and to C', () => onByte(alu.rrc, 0x01), '80 ---C'],
  ['an old C does not come in', () => onByte(alu.rrc, 0x02, C), '01 ----'],
]);
table('RL', [
  ['C comes in at bit 0 and bit 7 goes to C', () => onByte(alu.rl, 0x80, C), '01 ---C'],
  ['with C clear the last bit leaves zero behind', () => onByte(alu.rl, 0x80), '00 Z--C'],
]);
table('RR', [
  ['C comes in at bit 7 and bit 0 goes to C', () => onByte(alu.rr, 0x01, C), '80 ---C'],
  ['with C clear the last bit leaves zero behind', () => onByte(alu.rr, 0x01), '00 Z--C'],
]);
table('SLA', [
  ['shifts a zero in at bit 0', () => onByte(alu.sla, 0xff, C), 'fe ---C'],
  ['bit 7 clear means no carry', () => onByte(alu.sla, 0x40, C), '80 ----'],
]);
table('SRA', [
  ['bit 7 stays', () => onByte(alu.sra, 0x8a), 'c5 ----'],
  ['bit 0 goes to C', () => onByte(alu.sra, 0x01), '00 Z--C'],
]);
table('SWAP', [
  ['the halves change places and C is cleared', () => onByte(alu.swap, 0xf1, C), '1f ----'],
  ['zero sets Z', () => onByte(alu.swap, 0x00), '00 Z---'],
]);
table('SRL', [
  ['shifts a zero in at bit 7', () => onByte(alu.srl, 0xff), '7f ---C'],
  ['the last bit leaves zero behind', () => onByte(alu.srl, 0x01), '00 Z--C'],
]);

const bitFlags = (index, value, f = 0) => {
  const r = Object.assign(new Registers(), { f });
  alu.bit(r, index, value);
  return flags(r.f);
};
table('BIT', [
  ['a clear bit sets Z', () => bitFlags(7, 0x7f), 'Z-H-'],
  ['a set bit clears Z', () => bitFlags(7, 0x80, Z | N), '--H-'],
  ['C stays as it was', () => bitFlags(0, 0x01, C), '--HC'],
]);

const addHL = (hl, value, f = 0) => {
  const r = new Registers();
  r.hl = hl;
  r.f = f;
  alu.addHL(r, value);
  return `${r.hl.toString(16).padStart(4, '0')} ${flags(r.f)}`;
};
table('ADD HL', [
  ['a carry out of bit 11 sets H', () => addHL(0x0fff, 0x0001), '1000 --H-'],
  ['a carry out of bit 7 sets nothing', () => addHL(0x00ff, 0x0001), '0100 ----'],
  ['a carry out of bit 15 sets C', () => addHL(0xf000, 0x2000), '1000 ---C'],
  ['the largest sums without a carry set nothing', () => addHL(0xf7ff, 0x0800), 'ffff ----'],
  ['wrapping to zero does not set Z', () => addHL(0x8000, 0x8000), '0000 ---C'],
  ['an old Z stays, an old N goes', () => addHL(0x0001, 0x0001, Z | N), '0002 Z---'],
]);

const plusOffset = (sp, offset, f = 0) => {
  const r = Object.assign(new Registers(), { sp, f });
  const result = alu.offsetSP(r, offset);
  return `${result.toString(16).padStart(4, '0')} ${flags(r.f)}`;
};
table('SP plus a signed byte', [
  ['adds', () => plusOffset(0xfff0, 0x05), 'fff5 ----'],
  ['a byte from 128 on counts as negative', () => plusOffset(0xd000, 0xff), 'cfff ----'],
  ['H and C come from the low byte, taken as unsigned', () => plusOffset(0x0001, 0xff), '0000 --HC'],
  ['carry out of bit 3 alone', () => plusOffset(0x000f, 0x01), '0010 --H-'],
  ['carry out of bit 7 alone', () => plusOffset(0x00f0, 0x10), '0100 ---C'],
  ['old Z and N go', () => plusOffset(0x0000, 0x00, Z | N), '0000 ----'],
  ['wraps at the bottom', () => plusOffset(0x0000, 0xfe), 'fffe ----'],
]);
