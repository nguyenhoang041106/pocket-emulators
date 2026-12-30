// Arithmetic and logic. Operations on A change A and the flags; the others
// hand their result back and change only the flags.
import { Z, N, H, C } from './registers.js';

const zero = (value) => (value === 0 ? Z : 0);
const carryIn = (r) => (r.f & C ? 1 : 0);

function sum(r, value, carry) {
  const total = r.a + value + carry;
  const half = (r.a & 0xf) + (value & 0xf) + carry;
  r.a = total & 0xff;
  r.f = zero(r.a) | (half > 0xf ? H : 0) | (total > 0xff ? C : 0);
}

/** A minus the value, for the flags; A itself stays. */
function difference(r, value, carry) {
  const total = r.a - value - carry;
  const half = (r.a & 0xf) - (value & 0xf) - carry;
  r.f = zero(total & 0xff) | N | (half < 0 ? H : 0) | (total < 0 ? C : 0);
  return total & 0xff;
}

export function add(r, value) { sum(r, value, 0); }
export function adc(r, value) { sum(r, value, carryIn(r)); }
export function sub(r, value) { r.a = difference(r, value, 0); }
export function sbc(r, value) { r.a = difference(r, value, carryIn(r)); }
export function cp(r, value) { difference(r, value, 0); }
export function and(r, value) { r.a &= value; r.f = zero(r.a) | H; }
export function xor(r, value) { r.a ^= value; r.f = zero(r.a); }
export function or(r, value) { r.a |= value; r.f = zero(r.a); }

export function inc(r, value) {
  const result = (value + 1) & 0xff;
  r.f = (r.f & C) | zero(result) | ((value & 0xf) === 0xf ? H : 0);
  return result;
}

export function dec(r, value) {
  const result = (value - 1) & 0xff;
  r.f = (r.f & C) | zero(result) | N | ((value & 0xf) === 0 ? H : 0);
  return result;
}

/** Puts A right after adding or subtracting numbers written as two decimal digits. */
export function daa(r) {
  const subtracted = r.f & N;
  let fix = 0;
  let carry = r.f & C;
  if (r.f & H || (!subtracted && (r.a & 0xf) > 9)) fix = 0x06;
  if (carry || (!subtracted && r.a > 0x99)) { fix |= 0x60; carry = C; }
  r.a = (subtracted ? r.a - fix : r.a + fix) & 0xff;
  r.f = zero(r.a) | subtracted | carry;
}

/** Keeps the result of a shift; the bit that fell out becomes C. */
function shifted(r, result, out) {
  r.f = zero(result) | (out ? C : 0);
  return result;
}

export function rlc(r, v) { return shifted(r, ((v << 1) | (v >> 7)) & 0xff, v & 0x80); }
export function rrc(r, v) { return shifted(r, (v >> 1) | ((v & 1) << 7), v & 1); }
export function rl(r, v) { return shifted(r, ((v << 1) | carryIn(r)) & 0xff, v & 0x80); }
export function rr(r, v) { return shifted(r, (v >> 1) | (carryIn(r) << 7), v & 1); }
export function sla(r, v) { return shifted(r, (v << 1) & 0xff, v & 0x80); }
export function sra(r, v) { return shifted(r, (v >> 1) | (v & 0x80), v & 1); }
export function swap(r, v) { return shifted(r, ((v << 4) | (v >> 4)) & 0xff, 0); }
export function srl(r, v) { return shifted(r, v >> 1, v & 1); }

export function bit(r, index, value) {
  r.f = (r.f & C) | H | zero(value & (1 << index));
}

export function addHL(r, value) {
  const hl = r.hl;
  const total = hl + value;
  r.f = (r.f & Z) | ((hl & 0xfff) + (value & 0xfff) > 0xfff ? H : 0) | (total > 0xffff ? C : 0);
  r.hl = total;
}

/** SP plus a signed byte. The flags come from adding the byte to the low half of SP, both unsigned. */
export function offsetSP(r, offset) {
  const low = r.sp & 0xff;
  r.f = ((low & 0xf) + (offset & 0xf) > 0xf ? H : 0) | (low + offset > 0xff ? C : 0);
  return (r.sp + (offset << 24 >> 24)) & 0xffff;
}
