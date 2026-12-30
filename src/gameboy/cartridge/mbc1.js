import { Cartridge, ROM_BANK } from './cartridge.js';

/** Up to 2 MB of ROM and 32 KB of RAM. */
export class Mbc1 extends Cartridge {
  ramOn = false;
  low = 1; // the lower bits of the bank at 4000
  high = 0; // two more bits, for the ROM or the RAM
  mode = 0; // in mode 1 the two bits count at 0000 and a000 as well

  constructor(rom, header) {
    super(rom, header);
    // How many of the lower bits are wired to the ROM. Collections of games use
    // one less, so that every game has 16 banks to itself.
    this.lowBits = isCollection(rom) ? 4 : 5;
  }

  command(address, value) {
    if (address < 0x2000) this.ramOn = (value & 0x0f) === 0x0a;
    else if (address < 0x4000) this.low = (value & 0x1f) || 1;
    else if (address < 0x6000) this.high = value & 0x03;
    else this.mode = value & 0x01;

    const group = this.high << this.lowBits;
    this.showRom(this.mode ? group : 0, group | (this.low & ((1 << this.lowBits) - 1)));
    this.showRam(this.mode ? this.high : 0);
  }
}

/**
 * Whether a ROM holds a collection of games. Nothing in the header says so, but
 * every game in it has a header, and so its own copy of the logo.
 */
function isCollection(rom) {
  if (rom.length !== 64 * ROM_BANK) return false;
  const logo = (bank) => rom.subarray(bank * ROM_BANK + 0x0104, bank * ROM_BANK + 0x0134);
  const own = logo(0);
  if (own.every((byte) => byte === own[0])) return false; // empty
  const copies = [0x10, 0x20, 0x30].filter((bank) => logo(bank).every((byte, i) => byte === own[i]));
  return copies.length >= 2;
}
