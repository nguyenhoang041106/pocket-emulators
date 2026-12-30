import { LEVELS } from './machines.js';
import { hex } from './chip8.js';
import { walk } from './walk.js';

const START = 0x200;
const v = (n) => `V${n.toString(16).toUpperCase()}`;
const number = (value) => (value < 10 ? String(value) : `0x${hex(value, 2)}`);

/**
 * One instruction in the words the assembler reads, and its length in bytes.
 * What the machine does not know is shown as data. `names` has the names of places.
 */
export function describe(memory, at, level, names = new Map()) {
  const word = (from) => memory[from % memory.length] << 8 | memory[(from + 1) % memory.length];
  const op = word(at);
  const x = v(op >> 8 & 15), y = v(op >> 4 & 15), n = op & 15, byte = op & 0xff;
  const place = (address) => names.get(address) ?? `0x${hex(address, 3)}`;
  const supers = level >= LEVELS.superchip, xo = level >= LEVELS.xochip;

  function text() {
    switch (op >> 12) {
      case 0x0:
        if (op === 0x00e0) return 'CLS';
        if (op === 0x00ee) return 'RET';
        if (op > 0xff) return `SYS ${place(op)}`;
        if (supers && op >> 4 === 0xc) return `SCD ${n}`;
        if (xo && op >> 4 === 0xd) return `SCU ${n}`;
        return supers ? { 0xfb: 'SCR', 0xfc: 'SCL', 0xfd: 'EXIT', 0xfe: 'LOW', 0xff: 'HIGH' }[op] : undefined;
      case 0x1: return `JP ${place(op & 0xfff)}`;
      case 0x2: return `CALL ${place(op & 0xfff)}`;
      case 0x3: return `SE ${x}, ${number(byte)}`;
      case 0x4: return `SNE ${x}, ${number(byte)}`;
      case 0x5: return { 0: `SE ${x}, ${y}`, ...(xo && { 2: `SAVE ${x} - ${y}`, 3: `LOAD ${x} - ${y}` }) }[n];
      case 0x6: return `LD ${x}, ${number(byte)}`;
      case 0x7: return `ADD ${x}, ${number(byte)}`;
      case 0x8: {
        const name = { 0: 'LD', 1: 'OR', 2: 'AND', 3: 'XOR', 4: 'ADD', 5: 'SUB', 6: 'SHR', 7: 'SUBN', 14: 'SHL' }[n];
        return name && `${name} ${x}, ${y}`;
      }
      case 0x9: return n === 0 ? `SNE ${x}, ${y}` : undefined;
      case 0xa: return `LD I, ${place(op & 0xfff)}`;
      case 0xb: return `JP V0, ${place(op & 0xfff)}`;
      case 0xc: return `RND ${x}, ${number(byte)}`;
      case 0xd: return `DRW ${x}, ${y}, ${n}`;
      case 0xe: return { 0x9e: `SKP ${x}`, 0xa1: `SKNP ${x}` }[byte];
      default:
    }
    if (xo && op === 0xf000) return `LD I, LONG ${names.get(word(at + 2)) ?? `0x${hex(word(at + 2))}`}`;
    if (xo && op === 0xf002) return 'AUDIO';
    const kept = supers && (xo || (op >> 8 & 15) < 8);
    return {
      0x07: `LD ${x}, DT`, 0x0a: `LD ${x}, K`, 0x15: `LD DT, ${x}`, 0x18: `LD ST, ${x}`, 0x1e: `ADD I, ${x}`, 0x29: `LD F, ${x}`,
      0x33: `LD B, ${x}`, 0x55: `LD [I], ${x}`, 0x65: `LD ${x}, [I]`,
      ...(supers && { 0x30: `LD HF, ${x}` }), ...(kept && { 0x75: `LD R, ${x}`, 0x85: `LD ${x}, R` }),
      ...(xo && { 0x01: op >> 8 < 0xf4 ? `PLANE ${op >> 8 & 15}` : undefined, 0x3a: `PITCH ${x}` }),
    }[byte];
  }
  const known = text();
  return { text: known ?? `DW 0x${hex(op)}`, length: known && xo && op === 0xf000 ? 4 : 2, known: known !== undefined };
}

/** Turns a finished program into a source text that makes exactly the same bytes. */
export function decompile(rom, level) {
  const { reached, jumps, calls, data } = walk(rom, level);
  const end = START + rom.length;
  // What stands where. Instructions that lie over each other can only be shown once.
  const items = [];
  for (let at = START; at < end;) {
    const length = reached.get(at) ?? 1;
    const isCode = reached.has(at) && at + length <= end;
    items.push({ at, isCode });
    at += isCode ? length : 1;
  }
  const names = new Map();
  const count = { call: 0, loop: 0, data: 0 };
  for (const { at } of items) {
    const kind = calls.has(at) ? 'call' : jumps.has(at) ? 'loop' : data.has(at) ? 'data' : null;
    if (kind) names.set(at, `${kind}_${++count[kind]}`);
  }

  const memory = new Uint8Array(end + 2);
  memory.set(rom, START);
  const lines = [];
  const add = (at, text) => lines.push(`${names.has(at) ? `${names.get(at)}:` : ''}`.padEnd(10) + text);
  for (let index = 0; index < items.length; index++) {
    const { at, isCode } = items[index];
    if (isCode) { add(at, describe(memory, at, level, names).text); continue; }
    let length = 1;
    while (items[index + length] && !items[index + length].isCode && !names.has(items[index + length].at)) length++;
    index += length - 1;
    const bytes = [...memory.subarray(at, at + length)];
    if (length <= 256) {
      bytes.forEach((byte, i) => add(i ? 0 : at, `DB %${byte.toString(2).padStart(8, '0').replaceAll('0', '.').replaceAll('1', '#')} ; 0x${hex(byte, 2)}`));
    } else {
      for (let i = 0; i < length; i += 16) add(i ? 0 : at, `DB ${bytes.slice(i, i + 16).map((byte) => `0x${hex(byte, 2)}`).join(', ')}`);
    }
  }
  const machine = ['chip8', 'superchip', 'xochip'][level];
  return `machine ${machine}\n\n${lines.join('\n')}\n`;
}
