import { Bus } from './bus.js';
import { Cpu } from './cpu/cpu.js';
import { momentOf, setMoment } from './state.js';

/**
 * The whole machine with a cartridge in it, at the moment when its own start-up
 * program has ended and the game begins. That program is Nintendo's, so it is
 * not part of this project; only the state it leaves behind is.
 */
export class GameBoy {
  /** `color` chooses between the Game Boy Color and the first Game Boy. Usually the game does. */
  constructor(cartridge, { color = cartridge.header.color } = {}) {
    this.cartridge = cartridge;
    this.isColor = color;
    this.bus = new Bus(cartridge, color);
    this.cpu = new Cpu(this.bus);
    this.bus.processor = this.cpu;
    const af = cartridge.rom[0x014d] === 0 ? 0x0180 : 0x01b0; // left over from working out the checksum
    Object.assign(this.cpu.r, color
      ? { af: 0x1180, bc: 0x0000, de: 0xff56, hl: 0x000d, sp: 0xfffe, pc: 0x0100 }
      : { af, bc: 0x0013, de: 0x00d8, hl: 0x014d, sp: 0xfffe, pc: 0x0100 });
  }

  /** Runs one instruction and hands back the machine cycles it took, with those of a copy that held it up. */
  step() {
    const before = this.bus.cycles;
    this.cpu.step();
    return this.bus.cycles - before;
  }

  /** This moment, to be put back with `load`. See state.js for `before`. */
  save(before) { return momentOf(this, before); }
  load(moment) { setMoment(this, moment); }

  // The buttons: right, left, up, down, a, b, select, start
  press(button) { this.bus.buttons.press(button); }
  release(button) { this.bus.buttons.release(button); }
}
