// What each of the 256 instruction bytes does, and each of the 256 that follow
// the byte CB. Most of them come in families that differ only in their operand,
// so the tables are filled family by family.
import * as alu from './alu.js';
import { Z, N, H, C } from './registers.js';

export const INSTRUCTIONS = Array(256).fill(null);
const CB_INSTRUCTIONS = Array(256).fill(null);
const define = (code, run) => { INSTRUCTIONS[code] = run; };

// The eight operands of 8 bits, in the order of their numbers. The seventh is
// the byte in memory that HL points to; reaching it takes a cycle.
const OPERANDS = [
  { get: (cpu) => cpu.r.b, set: (cpu, value) => { cpu.r.b = value; } },
  { get: (cpu) => cpu.r.c, set: (cpu, value) => { cpu.r.c = value; } },
  { get: (cpu) => cpu.r.d, set: (cpu, value) => { cpu.r.d = value; } },
  { get: (cpu) => cpu.r.e, set: (cpu, value) => { cpu.r.e = value; } },
  { get: (cpu) => cpu.r.h, set: (cpu, value) => { cpu.r.h = value; } },
  { get: (cpu) => cpu.r.l, set: (cpu, value) => { cpu.r.l = value; } },
  { get: (cpu) => cpu.read(cpu.r.hl), set: (cpu, value) => { cpu.write(cpu.r.hl, value); } },
  { get: (cpu) => cpu.r.a, set: (cpu, value) => { cpu.r.a = value; } },
];
const PAIRS = ['bc', 'de', 'hl', 'sp'];
const STACK_PAIRS = ['bc', 'de', 'hl', 'af'];

define(0x00, () => {}); // NOP

// Loads of 8 bits
OPERANDS.forEach((to, x) => {
  define(0x06 | (x << 3), (cpu) => to.set(cpu, cpu.next())); // LD r,n
  OPERANDS.forEach((from, y) => {
    define(0x40 | (x << 3) | y, (cpu) => to.set(cpu, from.get(cpu))); // LD r,r
  });
});
define(0x02, (cpu) => cpu.write(cpu.r.bc, cpu.r.a));
define(0x12, (cpu) => cpu.write(cpu.r.de, cpu.r.a));
define(0x22, (cpu) => cpu.write(cpu.r.hl++, cpu.r.a));
define(0x32, (cpu) => cpu.write(cpu.r.hl--, cpu.r.a));
define(0x0a, (cpu) => { cpu.r.a = cpu.read(cpu.r.bc); });
define(0x1a, (cpu) => { cpu.r.a = cpu.read(cpu.r.de); });
define(0x2a, (cpu) => { cpu.r.a = cpu.read(cpu.r.hl++); });
define(0x3a, (cpu) => { cpu.r.a = cpu.read(cpu.r.hl--); });
define(0xe0, (cpu) => cpu.write(0xff00 | cpu.next(), cpu.r.a)); // LDH (n),A
define(0xf0, (cpu) => { cpu.r.a = cpu.read(0xff00 | cpu.next()); });
define(0xe2, (cpu) => cpu.write(0xff00 | cpu.r.c, cpu.r.a)); // LD (C),A
define(0xf2, (cpu) => { cpu.r.a = cpu.read(0xff00 | cpu.r.c); });
define(0xea, (cpu) => cpu.write(cpu.nextWord(), cpu.r.a)); // LD (nn),A
define(0xfa, (cpu) => { cpu.r.a = cpu.read(cpu.nextWord()); });

// Loads of 16 bits
PAIRS.forEach((pair, x) => define(0x01 | (x << 4), (cpu) => { cpu.r[pair] = cpu.nextWord(); })); // LD rr,nn
define(0x08, (cpu) => { // LD (nn),SP
  const address = cpu.nextWord();
  cpu.write(address, cpu.r.sp & 0xff);
  cpu.write((address + 1) & 0xffff, cpu.r.sp >> 8);
});
define(0xf8, (cpu) => { // LD HL,SP+e
  cpu.r.hl = alu.offsetSP(cpu.r, cpu.next());
  cpu.idle();
});
define(0xf9, (cpu) => { cpu.r.sp = cpu.r.hl; cpu.idle(); }); // LD SP,HL
STACK_PAIRS.forEach((pair, x) => {
  define(0xc5 | (x << 4), (cpu) => { cpu.idle(); cpu.push(cpu.r[pair]); });
  define(0xc1 | (x << 4), (cpu) => { cpu.r[pair] = cpu.pop(); });
});

// Arithmetic of 8 bits
[alu.add, alu.adc, alu.sub, alu.sbc, alu.and, alu.xor, alu.or, alu.cp].forEach((operation, x) => {
  OPERANDS.forEach((from, y) => {
    define(0x80 | (x << 3) | y, (cpu) => operation(cpu.r, from.get(cpu)));
  });
  define(0xc6 | (x << 3), (cpu) => operation(cpu.r, cpu.next()));
});
OPERANDS.forEach((operand, x) => {
  define(0x04 | (x << 3), (cpu) => operand.set(cpu, alu.inc(cpu.r, operand.get(cpu))));
  define(0x05 | (x << 3), (cpu) => operand.set(cpu, alu.dec(cpu.r, operand.get(cpu))));
});
[alu.rlc, alu.rrc, alu.rl, alu.rr].forEach((rotate, x) => { // RLCA, RRCA, RLA, RRA
  define(0x07 | (x << 3), ({ r }) => { r.a = rotate(r, r.a); r.f &= ~Z; });
});
define(0x27, ({ r }) => alu.daa(r));
define(0x2f, ({ r }) => { r.a ^= 0xff; r.f |= N | H; }); // CPL
define(0x37, ({ r }) => { r.f = (r.f & Z) | C; }); // SCF
define(0x3f, ({ r }) => { r.f = (r.f & (Z | C)) ^ C; }); // CCF

// Arithmetic of 16 bits
PAIRS.forEach((pair, x) => {
  define(0x03 | (x << 4), (cpu) => { cpu.r[pair] = (cpu.r[pair] + 1) & 0xffff; cpu.idle(); });
  define(0x0b | (x << 4), (cpu) => { cpu.r[pair] = (cpu.r[pair] - 1) & 0xffff; cpu.idle(); });
  define(0x09 | (x << 4), (cpu) => { alu.addHL(cpu.r, cpu.r[pair]); cpu.idle(); });
});
define(0xe8, (cpu) => { // ADD SP,e
  cpu.r.sp = alu.offsetSP(cpu.r, cpu.next());
  cpu.idle();
  cpu.idle();
});

// Jumps
const jump = (cpu, address) => { cpu.r.pc = address; cpu.idle(); };
const jumpBy = (cpu, offset) => jump(cpu, (cpu.r.pc + (offset << 24 >> 24)) & 0xffff);
const call = (cpu, address) => { cpu.idle(); cpu.push(cpu.r.pc); cpu.r.pc = address; };
const CONDITIONS = [(f) => !(f & Z), (f) => f & Z, (f) => !(f & C), (f) => f & C]; // NZ, Z, NC, C

define(0xc3, (cpu) => jump(cpu, cpu.nextWord()));
define(0xe9, ({ r }) => { r.pc = r.hl; }); // JP HL
define(0x18, (cpu) => jumpBy(cpu, cpu.next()));
define(0xcd, (cpu) => call(cpu, cpu.nextWord()));
define(0xc9, (cpu) => jump(cpu, cpu.pop())); // RET
CONDITIONS.forEach((holds, x) => {
  define(0xc2 | (x << 3), (cpu) => { const to = cpu.nextWord(); if (holds(cpu.r.f)) jump(cpu, to); });
  define(0x20 | (x << 3), (cpu) => { const by = cpu.next(); if (holds(cpu.r.f)) jumpBy(cpu, by); });
  define(0xc4 | (x << 3), (cpu) => { const to = cpu.nextWord(); if (holds(cpu.r.f)) call(cpu, to); });
  define(0xc0 | (x << 3), (cpu) => { cpu.idle(); if (holds(cpu.r.f)) jump(cpu, cpu.pop()); });
});
for (let x = 0; x < 8; x++) define(0xc7 | (x << 3), (cpu) => call(cpu, x * 8)); // RST

// Shifts and single bits, after the byte CB
define(0xcb, (cpu) => CB_INSTRUCTIONS[cpu.next()](cpu));
OPERANDS.forEach((operand, y) => {
  [alu.rlc, alu.rrc, alu.rl, alu.rr, alu.sla, alu.sra, alu.swap, alu.srl].forEach((shift, x) => {
    CB_INSTRUCTIONS[(x << 3) | y] = (cpu) => operand.set(cpu, shift(cpu.r, operand.get(cpu)));
  });
  for (let index = 0; index < 8; index++) {
    const low = (index << 3) | y;
    CB_INSTRUCTIONS[0x40 | low] = (cpu) => alu.bit(cpu.r, index, operand.get(cpu));
    CB_INSTRUCTIONS[0x80 | low] = (cpu) => operand.set(cpu, operand.get(cpu) & ~(1 << index)); // RES
    CB_INSTRUCTIONS[0xc0 | low] = (cpu) => operand.set(cpu, operand.get(cpu) | (1 << index)); // SET
  }
});

// The processor itself
define(0xf3, (cpu) => { cpu.ime = false; }); // DI
define(0xfb, (cpu) => { cpu.imeSoon = true; }); // EI
define(0xd9, (cpu) => { jump(cpu, cpu.pop()); cpu.ime = true; }); // RETI
define(0x76, (cpu) => { cpu.halt(); });
define(0x10, (cpu) => { cpu.stop(); });
for (const code of [0xd3, 0xdb, 0xdd, 0xe3, 0xe4, 0xeb, 0xec, 0xed, 0xf4, 0xfc, 0xfd]) {
  define(code, (cpu) => { cpu.locked = true; });
}
