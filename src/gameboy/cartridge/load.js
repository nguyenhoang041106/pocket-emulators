import { crc32 } from '../../shared/crc32.js';
import { readHeader } from './header.js';
import { Cartridge } from './cartridge.js';
import { Mbc1 } from './mbc1.js';
import { Mbc2 } from './mbc2.js';
import { Mbc3 } from './mbc3.js';
import { Mbc5 } from './mbc5.js';

const CHIPS = { none: Cartridge, MBC1: Mbc1, MBC2: Mbc2, MBC3: Mbc3, MBC5: Mbc5 };
const LARGEST = 8 * 1024 * 1024;

/** A file that cannot be played. The message is meant for the person who picked it. */
export class CartridgeError extends Error {}

/** Makes a cartridge out of the bytes of a .gb file. */
export function loadCartridge(file) {
  if (file.length < 0x0150) throw new CartridgeError('This file is too small to be a Game Boy game.');
  if (file[0] === 0x50 && file[1] === 0x4b && file[2] === 0x03 && file[3] === 0x04) {
    throw new CartridgeError('This is a ZIP archive. Unpack it first, then open the .gb file inside.');
  }
  if (file.length > LARGEST) throw new CartridgeError('This file is too large to be a Game Boy game.');
  const header = readHeader(file);
  if (!header.chip) throw new CartridgeError(`This is no Game Boy game, or a very unusual one: its cartridge type is unknown (${hex(header.type)}).`);
  const Chip = CHIPS[header.chip];
  if (!Chip) throw new CartridgeError(`This game needs a cartridge with the chip ${header.chip}, which this emulator does not have.`);

  let size = 32 * 1024;
  while (size < Math.max(file.length, header.romSize ?? 0)) size *= 2;
  const rom = new Uint8Array(size).fill(0xff);
  rom.set(file);
  const cartridge = new Chip(rom, header);
  cartridge.id = crc32(rom);
  cartridge.warnings = findWarnings(file, header);
  return cartridge;
}

function findWarnings(file, header) {
  const warnings = [];
  if (!header.checksumRight) warnings.push('The checksum in the header is wrong, so a real Game Boy would not start this game. The file may be damaged.');
  if (file.length < header.romSize) warnings.push(`The file holds ${Math.floor(file.length / 1024)} KB, but the game should have ${header.romSize / 1024} KB. Part of it may be missing.`);
  if (header.colorOnly) warnings.push('This game was made for the Game Boy Color only, so it may not run here.');
  return warnings;
}

const hex = (n) => n.toString(16).padStart(2, '0');
