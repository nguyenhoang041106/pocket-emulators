export const ROM_BANK = 0x4000, RAM_BANK = 0x2000;

/**
 * A cartridge without a chip: 32 KB of ROM and perhaps some RAM, always there.
 *
 * The processor sees the ROM in two windows of 16 KB, at 0000 and 4000, and the
 * RAM in one of 8 KB at a000. The chips in the other files move these windows
 * when the game writes to the ROM.
 */
export class Cartridge {
  romLow = 0; // where the window at 0000 begins in the ROM
  romHigh = ROM_BANK; // where the window at 4000 begins
  ramStart = 0; // where the window at a000 begins in the RAM
  ramOn = true;
  unsaved = false; // whether the RAM or the clock was written to since that was kept in a file
  clock = null; // only some cartridges with an MBC3 have one
  id = 0; // a number that tells this game from others
  warnings = [];

  /** `rom` holds a power of two of banks, at least two. */
  constructor(rom, header) {
    this.rom = rom;
    this.header = header;
    this.ram = new Uint8Array(header.ramSize);
  }

  /** Reads at 0000-7fff or a000-bfff. */
  read(address) {
    if (address < 0x4000) return this.rom[this.romLow | address];
    if (address < 0x8000) return this.rom[this.romHigh | (address & 0x3fff)];
    return this.readRam(address & 0x1fff);
  }

  /** Writes at 0000-7fff, which reach the chip and not the ROM, or a000-bfff. */
  write(address, value) {
    if (address < 0x8000) this.command(address, value);
    else this.writeRam(address & 0x1fff, value);
  }

  command() {}

  readRam(offset) {
    return this.ramOn && this.ram.length ? this.ram[this.ramPlace(offset)] : 0xff;
  }

  writeRam(offset, value) {
    if (!this.ramOn || !this.ram.length) return;
    this.ram[this.ramPlace(offset)] = value;
    this.unsaved = true;
  }

  /** Banks that do not exist show the ones that do again. */
  ramPlace(offset) { return (this.ramStart | offset) & (this.ram.length - 1); }

  showRom(low, high) {
    this.romLow = (low * ROM_BANK) & (this.rom.length - 1);
    this.romHigh = (high * ROM_BANK) & (this.rom.length - 1);
  }

  showRam(bank) { this.ramStart = bank * RAM_BANK; }
}
