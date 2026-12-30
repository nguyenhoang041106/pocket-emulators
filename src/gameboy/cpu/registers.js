// The flags, as bits of register F.
export const Z = 0x80; // the result was zero
export const N = 0x40; // the last sum was a subtraction
export const H = 0x20; // carry out of bit 3
export const C = 0x10; // carry out of bit 7

/** Eight registers of 8 bits, which also work as four pairs, and two of 16 bits. */
export class Registers {
  a = 0; f = 0;
  b = 0; c = 0;
  d = 0; e = 0;
  h = 0; l = 0;
  sp = 0; pc = 0;

  get af() { return (this.a << 8) | this.f; }
  set af(value) { this.a = (value >> 8) & 0xff; this.f = value & 0xf0; } // F has no lower half
  get bc() { return (this.b << 8) | this.c; }
  set bc(value) { this.b = (value >> 8) & 0xff; this.c = value & 0xff; }
  get de() { return (this.d << 8) | this.e; }
  set de(value) { this.d = (value >> 8) & 0xff; this.e = value & 0xff; }
  get hl() { return (this.h << 8) | this.l; }
  set hl(value) { this.h = (value >> 8) & 0xff; this.l = value & 0xff; }
}
