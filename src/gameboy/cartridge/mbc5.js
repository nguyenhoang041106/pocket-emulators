import { Cartridge } from './cartridge.js';

/** Up to 8 MB of ROM and 128 KB of RAM. Some cartridges with this chip have a motor that shakes the console. */
export class Mbc5 extends Cartridge {
  ramOn = false;
  bank = 1; // at 4000; bank 0 is allowed here

  command(address, value) {
    if (address < 0x2000) this.ramOn = value === 0x0a;
    else if (address < 0x3000) this.bank = (this.bank & 0x100) | value;
    else if (address < 0x4000) this.bank = ((value & 0x01) << 8) | (this.bank & 0xff);
    else if (address < 0x6000) this.showRam(value & (this.header.rumble ? 0x07 : 0x0f)); // bit 3 runs the motor
    this.showRom(0, this.bank);
  }
}
