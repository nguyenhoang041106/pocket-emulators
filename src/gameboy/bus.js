import { Buttons } from './buttons.js';
import { IoRegisters } from './io.js';
import { Link } from './link.js';
import { Ppu } from './ppu.js';
import { Sound } from './sound.js';
import { Timer } from './timer.js';

const P1 = 0x00, SC = 0x02, DIV = 0x04, TAC = 0x07, REQUESTS = 0x0f, NR10 = 0x10, NR52 = 0x26, DMA = 0x46; // registers, from ff00 on
const DMA_LENGTH = 160;

/**
 * Everything the processor can reach, at its place in the 64 KB of addresses.
 *
 * The processor calls exactly one of `read`, `write`, `idle` and `sleep` in every
 * machine cycle, and each of them first lets that cycle pass for the rest of the machine.
 */
export class Bus {
  vram = new Uint8Array(0x2000); // what the picture is made of
  wram = new Uint8Array(0x2000); // memory for the game
  oam = new Uint8Array(0xa0); // where the sprites are
  hram = new Uint8Array(0x7f); // a little more memory for the game
  io = new IoRegisters();
  interruptsOn = 0; // ffff: which interrupts the game wants

  ppu = new Ppu(this.vram, this.oam, this.io.values);
  timer = new Timer(this.io.values);
  buttons = new Buttons(this.io.values);
  link = new Link(this.io.values);
  sound = new Sound(this.io.values);

  // The machine can copy 160 bytes to the sprites by itself (its name is OAM DMA).
  dmaPlace = DMA_LENGTH; // the next byte to copy
  dmaSource = 0;
  dmaWait = 0; // cycles until a new copy begins
  dmaBusy = false; // a byte is copied in this very cycle
  dmaByte = 0;

  constructor(cartridge) { this.cartridge = cartridge; }

  read(address) {
    this.idle();
    if (this.dmaBusy || (address >= 0x8000 && address < 0xff00)) {
      if (this.isLocked(address)) return 0xff;
      if (this.dmaBusy && this.sharesBusWithDma(address)) return this.dmaByte;
    }
    return this.peek(address);
  }

  write(address, value) {
    this.idle();
    if (this.isLocked(address) || (this.dmaBusy && this.sharesBusWithDma(address))) return;
    this.poke(address, value);
  }

  /** One machine cycle passes. */
  idle() {
    this.cartridge.clock?.tick();
    this.timer.tick();
    this.link.tick(this.timer.counter);
    this.sound.tick(this.timer.counter);
    if (this.dmaPlace < DMA_LENGTH || this.dmaWait > 0 || this.dmaBusy) this.copySprites();
    this.ppu.tick(this.dmaBusy);
  }

  /** One machine cycle passes after STOP, when only the clock of the cartridge goes on. */
  sleep() { this.cartridge.clock?.tick(); }

  // What the processor has to know besides the memory

  /** The interrupts that are both requested and wanted, one bit for each. */
  interrupts() { return this.io.values[REQUESTS] & this.interruptsOn & 0x1f; }

  acknowledge(bit) { this.io.values[REQUESTS] &= ~bit; }

  buttonHeld() { return this.buttons.isAnyVisible(); }

  resetDivider() { this.timer.written(DIV); }

  // The picture and the copy keep the processor off some places

  /** Whether the processor cannot reach a place now because the picture is made from it. */
  isLocked(address) {
    if (address < 0x8000 || address >= 0xff00) return false;
    if (address < 0xa000) return this.ppu.mode === 3;
    return address >= 0xfe00 && (this.ppu.mode >= 2 || this.dmaBusy);
  }

  /** The memory of the screen has a bus of its own; the ROM, the cartridge and the memory for the game share one. */
  sharesBusWithDma(address) {
    const isVram = (place) => (place & 0xe000) === 0x8000;
    return address < 0xfe00 && isVram(address) === isVram(this.dmaSource);
  }

  /** One cycle of the copy. A new one begins two cycles after the write; until then an older one goes on. */
  copySprites() {
    if (this.dmaWait > 0 && --this.dmaWait === 0) {
      const page = this.io.values[DMA];
      this.dmaSource = (page < 0xe0 ? page : page - 0x20) << 8;
      this.dmaPlace = 0;
    }
    this.dmaBusy = this.dmaPlace < DMA_LENGTH;
    if (!this.dmaBusy) return;
    this.dmaByte = this.peek(this.dmaSource + this.dmaPlace);
    this.oam[this.dmaPlace++] = this.dmaByte;
  }

  // Without any time passing, and whether or not the processor could reach the place

  peek(address) {
    if (address < 0x8000) return this.cartridge.read(address);
    if (address < 0xa000) return this.vram[address & 0x1fff];
    if (address < 0xc000) return this.cartridge.read(address);
    if (address < 0xfe00) return this.wram[address & 0x1fff]; // from e000 on it shows again
    if (address < 0xfea0) return this.oam[address & 0xff];
    if (address < 0xff00) return 0x00; // nothing is here
    if (address < 0xff80) return this.io.read(address & 0x7f);
    return address < 0xffff ? this.hram[address & 0x7f] : this.interruptsOn;
  }

  poke(address, value) {
    if (address < 0x8000) this.cartridge.write(address, value);
    else if (address < 0xa000) this.vram[address & 0x1fff] = value;
    else if (address < 0xc000) this.cartridge.write(address, value);
    else if (address < 0xfe00) this.wram[address & 0x1fff] = value;
    else if (address < 0xfea0) this.oam[address & 0xff] = value;
    else if (address < 0xff00) return;
    else if (address < 0xff80) this.writeRegister(address & 0x7f, value);
    else if (address < 0xffff) this.hram[address & 0x7f] = value;
    else this.interruptsOn = value;
  }

  writeRegister(offset, value) {
    const old = this.io.values[offset];
    this.io.write(offset, value);
    if (offset === P1) this.buttons.update();
    else if (offset === SC) this.link.started();
    else if (offset >= DIV && offset <= TAC) this.timer.written(offset, old);
    else if (offset >= NR10 && offset <= NR52) this.sound.written(offset, old);
    else if (offset === DMA) this.dmaWait = 2;
    else if (offset >= 0x40 && offset < 0x46) this.ppu.written(offset, old);
  }
}
