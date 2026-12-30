import { Cpu } from '../src/gameboy/cpu/cpu.js';
import { Z, N, H, C } from '../src/gameboy/cpu/registers.js';

/** 64 KB of plain memory that writes down what the processor did in every machine cycle. */
export class FlatBus {
  memory = new Uint8Array(0x10000);
  trace = [];
  read(address) { this.trace.push(`r${hex(address, 4)}`); return this.memory[address]; }
  write(address, value) { this.trace.push(`w${hex(address, 4)}=${hex(value)}`); this.memory[address] = value; }
  idle() { this.trace.push('-'); }
  sleep() { this.trace.push('z'); }

  // Interrupts, with their registers at the usual places, and one button
  button = false;
  interrupts() { return this.memory[0xff0f] & this.memory[0xffff] & 0x1f; }
  acknowledge(bit) { this.memory[0xff0f] &= ~bit; }
  buttonHeld() { return this.button; }
  resetDivider() { this.trace.push('div'); }
  switchSpeed() { return false; }
}

export const hex = (n, digits = 2) => n.toString(16).padStart(digits, '0');
/** The flags as text, for example "Z--C". The lower four bits of F must never be set. */
export const flags = (f) => (f & 0x0f ? `lower bits set: ${hex(f)}` : '') + [[Z, 'Z'], [N, 'N'], [H, 'H'], [C, 'C']].map(([bit, name]) => (f & bit ? name : '-')).join('');

const START = 0x0100;

/**
 * A processor with a program at 0100 and the stack at fffe. `memory` fills
 * further places: { 0xc000: 0x12 } or { 0xc000: [0x12, 0x34] }.
 */
export function machine(program, registers = {}, memory = {}) {
  const bus = new FlatBus();
  bus.memory.set(program, START);
  for (const [address, bytes] of Object.entries(memory)) bus.memory.set([bytes].flat(), Number(address));
  const cpu = new Cpu(bus);
  cpu.r.pc = START;
  cpu.r.sp = 0xfffe;
  Object.assign(cpu.r, registers);
  return { cpu, bus, r: cpu.r, memory: bus.memory };
}

/** Runs the first instruction of a program, or as many as asked for. */
export function run(program, registers, memory, steps = 1) {
  const m = machine(program, registers, memory);
  m.took = 0;
  for (let i = 0; i < steps; i++) m.took += m.cpu.step();
  return m;
}

/** The eight operands in the order of their numbers in an instruction. */
export const OPERANDS = ['b', 'c', 'd', 'e', 'h', 'l', '(hl)', 'a'];
