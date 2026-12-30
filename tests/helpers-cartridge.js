import { loadCartridge } from '../src/gameboy/cartridge/load.js';

const TITLE = 0x0134, CHECKSUM = 0x014d;

/** The checksum over a header, worked out in the way the Game Boy itself does it. */
export function headerChecksum(rom) {
  let sum = 0;
  for (let i = TITLE; i < CHECKSUM; i++) sum = (sum - rom[i] - 1) & 0xff;
  return sum;
}

/**
 * A made-up game: every bank of 16 KB begins and ends with its own number (two
 * bytes, low byte first), and the rest is zero. `bytes` fills in more places.
 */
export function makeRom({ type = 0x00, banks = 2, romCode = Math.log2(banks) - 1, ramCode = 0, title = 'TEST', bytes = {} } = {}) {
  const rom = new Uint8Array(banks * 0x4000);
  for (let bank = 0; bank < banks; bank++) {
    for (const place of [0, 0x3ffe]) rom.set([bank & 0xff, bank >> 8], bank * 0x4000 + place);
  }
  rom.set(new TextEncoder().encode(title), TITLE);
  rom[0x0147] = type;
  rom[0x0148] = romCode;
  rom[0x0149] = ramCode;
  for (const [address, values] of Object.entries(bytes)) rom.set([values].flat(), Number(address));
  if (!(CHECKSUM in bytes)) rom[CHECKSUM] = headerChecksum(rom);
  return rom;
}

export const makeCartridge = (options) => loadCartridge(makeRom(options));

/** The numbers of the two banks that the processor sees now, checked at both ends of each. */
export function visibleBanks(cartridge) {
  const at = (address) => cartridge.read(address) | (cartridge.read(address + 1) << 8);
  return [0x0000, 0x4000].map((start) => {
    const [first, last] = [at(start), at(start + 0x3ffe)];
    return first === last ? first : `${first} at the start and ${last} at the end`;
  });
}

/** Writes each pair [address, value] to the cartridge. */
export const send = (cartridge, ...writes) => { for (const [address, value] of writes) cartridge.write(address, value); };
