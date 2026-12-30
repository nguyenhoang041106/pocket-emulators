import { Bus } from './bus.js';
import { Cpu } from './cpu/cpu.js';

/**
 * The whole machine with a cartridge in it, at the moment when its own start-up
 * program has ended and the game begins. That program is Nintendo's, so it is
 * not part of this project; only the state it leaves behind is.
 */
export class GameBoy {
  constructor(cartridge) {
    this.cartridge = cartridge;
    this.bus = new Bus(cartridge);
    this.cpu = new Cpu(this.bus);
    const af = cartridge.rom[0x014d] === 0 ? 0x0180 : 0x01b0; // left over from working out the checksum
    Object.assign(this.cpu.r, { af, bc: 0x0013, de: 0x00d8, hl: 0x014d, sp: 0xfffe, pc: 0x0100 });
  }

  /** Runs one instruction and hands back the machine cycles it took. */
  step() { return this.cpu.step(); }

  // The buttons: right, left, up, down, a, b, select, start
  press(button) { this.bus.buttons.press(button); }
  release(button) { this.bus.buttons.release(button); }
}
