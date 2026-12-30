import { Cartridge } from './cartridge.js';

/** Up to 256 KB of ROM, and 512 half bytes of RAM in the chip itself. */
export class Mbc2 extends Cartridge {
  ramOn = false;

  command(address, value) {
    if (address >= 0x4000) return;
    if (address & 0x0100) this.showRom(0, (value & 0x0f) || 1);
    else this.ramOn = (value & 0x0f) === 0x0a;
  }

  readRam(offset) { return super.readRam(offset) | 0xf0; }
  writeRam(offset, value) { super.writeRam(offset, value & 0x0f); }
}
