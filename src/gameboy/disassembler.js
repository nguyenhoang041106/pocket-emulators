import { EXTENDED, LENGTHS, PLAIN, PORTS } from './language.js';

const hex = (value, digits) => `0x${value.toString(16).toUpperCase().padStart(digits, '0')}`;
const portNames = new Map([...PORTS].map(([name, at]) => [at, name]));
const signed = (byte) => (byte << 24) >> 24;

/**
 * Writes the instruction at a place in the way the assembler reads it. `read`
 * gives the byte at an address, and `names` the names of places.
 */
export function describe(read, at, names = new Map()) {
  const code = read(at), next = read((at + 1) & 0xffff), word = next | read((at + 2) & 0xffff) << 8;
  const form = code === 0xcb ? EXTENDED[next] : PLAIN[code];
  if (!form) return { text: `DB ${hex(code, 2)}`, length: 1, known: false };
  const place = (address) => names.get(address) ?? portNames.get(address) ?? hex(address, 4);
  const [name, ...operands] = form;
  const write = (operand) => {
    switch (operand) {
      case 'n8': return hex(next, 2);
      case 'n16': return place(word);
      case '[n16]': return `[${place(word)}]`;
      case '[port]': return `[${place(0xff00 | next)}]`;
      case 'near': return place((at + 2 + signed(next)) & 0xffff);
      case 'step': return String(signed(next));
      case 'SP+step': return `SP ${signed(next) < 0 ? '-' : '+'} ${Math.abs(signed(next))}`;
      default: return typeof operand === 'number' ? (name === 'RST' ? hex(operand, 2) : String(operand)) : operand;
    }
  };
  const isLong = code === 0xcb || name === 'STOP'; // STOP has a byte after it that means nothing
  const length = 1 + (isLong ? 1 : 0) + operands.reduce((sum, operand) => sum + (LENGTHS[operand] ?? 0), 0);
  return { text: operands.length ? `${name} ${operands.map(write).join(', ')}` : name, length, known: true };
}
