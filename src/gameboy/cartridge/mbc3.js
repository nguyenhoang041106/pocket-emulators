import { Cartridge, ROM_BANK } from './cartridge.js';
import { Clock } from './clock.js';

/** Up to 2 MB of ROM and 32 KB of RAM, sometimes with a clock. A larger kind, MBC30, has twice as much of both. */
export class Mbc3 extends Cartridge {
  ramOn = false;
  shown = 0; // what is at a000: a bank of RAM, or from 08 to 0c a register of the clock
  latchReady = false; // a 0 has come, and a 1 now copies the time

  constructor(rom, header) {
    super(rom, header);
    this.bankBits = rom.length > 128 * ROM_BANK ? 0xff : 0x7f;
    if (header.clock) this.clock = new Clock();
  }

  command(address, value) {
    if (address < 0x2000) this.ramOn = (value & 0x0f) === 0x0a;
    else if (address < 0x4000) this.showRom(0, (value & this.bankBits) || 1);
    else if (address < 0x6000) {
      this.shown = value & 0x0f;
      this.showRam(this.shown);
    } else {
      if (this.latchReady && value === 1) this.clock?.latch();
      this.latchReady = value === 0;
    }
  }

  readRam(offset) {
    if (this.shown < 0x08) return super.readRam(offset);
    return this.ramOn && this.clock && this.shown <= 0x0c ? this.clock.read(this.shown - 0x08) : 0xff;
  }

  writeRam(offset, value) {
    if (this.shown < 0x08) super.writeRam(offset, value);
    else if (this.ramOn && this.clock && this.shown <= 0x0c) {
      this.clock.write(this.shown - 0x08, value);
      this.unsaved = true;
    }
  }
}
