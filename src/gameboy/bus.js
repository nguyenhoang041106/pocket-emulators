import { BlockCopy } from './blockcopy.js';
import { Buttons } from './buttons.js';
import { IoRegisters } from './io.js';
import { Link } from './link.js';
import { Palettes } from './palettes.js';
import { Ppu } from './ppu.js';
import { Sound } from './sound.js';
import { Timer } from './timer.js';

const P1 = 0x00, SC = 0x02, DIV = 0x04, TAC = 0x07, REQUESTS = 0x0f, NR10 = 0x10, NR52 = 0x26, WAVE = 0x30, DMA = 0x46; // registers, from ff00 on
const LCDC = 0x40, WX = 0x4b, KEY1 = 0x4d, VBK = 0x4f, HDMA5 = 0x55, BCPS = 0x68, OCPD = 0x6b, SVBK = 0x70, PCM12 = 0x76, PCM34 = 0x77;
const DMA_LENGTH = 160;

/**
 * Everything the processor can reach, at its place in the 64 KB of addresses.
 *
 * The processor calls exactly one of `read`, `write`, `idle` and `sleep` in every
 * machine cycle, and each of them first lets that cycle pass for the rest of the machine.
 */
export class Bus {
  cycles = 0; // machine cycles since the start, with those in which the processor was held up
  oam = new Uint8Array(0xa0); // where the sprites are
  hram = new Uint8Array(0x7f); // a little more memory for the game
  interruptsOn = 0; // ffff: which interrupts the game wants
  processor = null; // to see whether it is in HALT

  // Only on a Game Boy Color
  screenBank = 0; // where the chosen bank begins in the memory of the screen
  gameBank = 0x1000; // the same for the memory at d000
  doubleSpeed = false; // the processor and its timers run twice as fast, the rest does not
  isHalf = false; // at double speed, whether the clock of the cartridge has had half a cycle

  // The machine can copy 160 bytes to the sprites by itself (its name is OAM DMA).
  dmaPlace = DMA_LENGTH; // the next byte to copy
  dmaSource = 0;
  dmaWait = 0; // cycles until a new copy begins
  dmaBusy = false; // a byte is copied in this very cycle
  dmaByte = 0;

  constructor(cartridge, isColor = false) {
    this.cartridge = cartridge;
    this.isColor = isColor;
    this.vram = new Uint8Array(isColor ? 0x4000 : 0x2000); // what the picture is made of
    this.wram = new Uint8Array(isColor ? 0x8000 : 0x2000); // memory for the game
    this.io = new IoRegisters(isColor);
    const { values } = this.io;
    this.palettes = new Palettes(values);
    this.ppu = new Ppu(this.vram, this.oam, values, isColor ? this.palettes : null);
    this.timer = new Timer(values, isColor);
    this.buttons = new Buttons(values);
    this.link = new Link(values, isColor);
    this.sound = new Sound(values, isColor);
    this.blocks = new BlockCopy(this);
  }

  read(address) {
    this.idle();
    if (this.dmaBusy || address >= 0x8000) {
      if (this.isLocked(address)) return 0xff;
      if (this.dmaBusy && this.sharesBusWithDma(address)) return this.dmaByte;
    }
    return this.peek(address);
  }

  write(address, value) {
    this.idle();
    if (this.dmaBusy && this.sharesBusWithDma(address)) return;
    if (!this.isLocked(address)) this.poke(address, value);
    else if (address >= 0xff00) this.palettes.next(address & 0x7f);
  }

  /** One machine cycle passes, and before it the time of a block copy, which holds the processor up. */
  idle() {
    if (this.blocks.due && !this.processor?.halted) this.blocks.run(1);
    this.pass();
  }

  /** One machine cycle passes for the rest of the machine. */
  pass() {
    const { ppu, timer, doubleSpeed } = this;
    this.cycles++;
    this.isHalf = doubleSpeed && !this.isHalf;
    if (!this.isHalf) this.cartridge.clock?.tick();
    timer.tick();
    this.link.tick(timer.counter);
    this.sound.tick(doubleSpeed ? timer.counter >> 1 : timer.counter, doubleSpeed ? 2 : 4);
    if (this.dmaPlace < DMA_LENGTH || this.dmaWait > 0 || this.dmaBusy) this.copySprites();
    const { mode } = ppu;
    ppu.tick(doubleSpeed ? 2 : 4, this.dmaBusy);
    if (mode !== ppu.mode && this.blocks.inBreaks) this.blocks.due = mode === 3 && ppu.mode === 0;
  }

  /** One machine cycle passes after STOP, when only the clock of the cartridge goes on. */
  sleep() { this.cycles++; this.cartridge.clock?.tick(); }

  // What the processor has to know besides the memory

  /** The interrupts that are both requested and wanted, one bit for each. */
  interrupts() { return this.io.values[REQUESTS] & this.interruptsOn & 0x1f; }

  acknowledge(bit) { this.io.values[REQUESTS] &= ~bit; }

  buttonHeld() { return this.buttons.isAnyVisible(); }

  resetDivider() { this.timer.written(DIV); }

  /** Changes the speed if the game has asked for it, and tells whether it has. */
  switchSpeed() {
    const { values } = this.io;
    if (!this.isColor || !(values[KEY1] & 0x01)) return false;
    this.doubleSpeed = !this.doubleSpeed;
    values[KEY1] = this.doubleSpeed ? 0x80 : 0x00;
    return true;
  }

  // The picture and the copy keep the processor off some places

  /** Whether the processor cannot reach a place now because the picture is made from it. */
  isLocked(address) {
    if (address < 0x8000) return false;
    if (address >= 0xff00) return this.isColor && this.ppu.mode === 3 && (address === 0xff69 || address === 0xff6b);
    if (address < 0xa000) return this.ppu.mode === 3;
    return address >= 0xfe00 && (this.ppu.mode >= 2 || this.dmaBusy);
  }

  /**
   * The memory of the screen has a bus of its own; the ROM, the cartridge and the
   * memory for the game share one. On the Color the last of these has its own as well.
   */
  sharesBusWithDma(address) {
    const busOf = (place) => ((place & 0xe000) === 0x8000 ? 1 : this.isColor && place >= 0xc000 ? 2 : 0);
    return address < 0xfe00 && busOf(address) === busOf(this.dmaSource);
  }

  /** One cycle of the copy. A new one begins two cycles after the write; until then an older one goes on. */
  copySprites() {
    if (this.dmaWait > 0 && --this.dmaWait === 0) {
      const page = this.io.values[DMA];
      this.dmaSource = (page < 0xe0 || this.isColor ? page : page - 0x20) << 8;
      this.dmaPlace = 0;
    }
    this.dmaBusy = this.dmaPlace < DMA_LENGTH;
    if (!this.dmaBusy) return;
    this.dmaByte = this.dmaSource < 0xe000 ? this.peek(this.dmaSource + this.dmaPlace) : 0xff;
    this.oam[this.dmaPlace++] = this.dmaByte;
  }

  // Without any time passing, and whether or not the processor could reach the place

  peek(address) {
    if (address < 0x8000) return this.cartridge.read(address);
    if (address < 0xa000) return this.vram[this.screenBank | (address & 0x1fff)];
    if (address < 0xc000) return this.cartridge.read(address);
    if (address < 0xfe00) return this.wram[this.gamePlace(address)];
    if (address < 0xfea0) return this.oam[address & 0xff];
    if (address < 0xff00) return 0x00; // nothing is here
    if (address < 0xff80) return this.readRegister(address & 0x7f);
    return address < 0xffff ? this.hram[address & 0x7f] : this.interruptsOn;
  }

  poke(address, value) {
    if (address < 0x8000) this.cartridge.write(address, value);
    else if (address < 0xa000) this.vram[this.screenBank | (address & 0x1fff)] = value;
    else if (address < 0xc000) this.cartridge.write(address, value);
    else if (address < 0xfe00) this.wram[this.gamePlace(address)] = value;
    else if (address < 0xfea0) this.oam[address & 0xff] = value;
    else if (address < 0xff00) return;
    else if (address < 0xff80) this.writeRegister(address & 0x7f, value);
    else if (address < 0xffff) this.hram[address & 0x7f] = value;
    else this.interruptsOn = value;
  }

  /** From e000 on the memory for the game shows again. Its upper half can be one of several banks. */
  gamePlace(address) { return address & 0x1000 ? this.gameBank | (address & 0x0fff) : address & 0x0fff; }

  readRegister(offset) {
    const { sound } = this;
    if (offset >= WAVE && offset < LCDC) offset = sound.wavePlace(offset);
    else if (this.isColor && offset === PCM12) return sound.level(0) | (sound.level(1) << 4);
    else if (this.isColor && offset === PCM34) return sound.level(2) | (sound.level(3) << 4);
    return offset < 0 ? 0xff : this.io.read(offset);
  }

  writeRegister(offset, value) {
    if (offset >= WAVE && offset < LCDC) offset = this.sound.wavePlace(offset);
    if (offset < 0) return;
    const old = this.io.values[offset];
    this.io.write(offset, value);
    if (offset === P1) this.buttons.update();
    else if (offset === SC) this.link.started();
    else if (offset >= DIV && offset <= TAC) this.timer.written(offset, old);
    else if (offset >= NR10 && offset <= NR52) this.sound.written(offset, old);
    else if (offset === DMA) this.dmaWait = 2;
    else if (offset >= LCDC && offset <= WX) this.writeScreenRegister(offset, old);
    else if (this.isColor && offset >= KEY1) this.writeColorRegister(offset, value);
  }

  writeScreenRegister(offset, old) {
    const wasDrawing = this.ppu.mode !== 0;
    this.ppu.written(offset, old);
    if (offset === LCDC && !(this.io.values[LCDC] & 0x80) && wasDrawing && this.blocks.inBreaks) this.blocks.due = true; // the break begins now
  }

  writeColorRegister(offset, value) {
    if (offset === VBK) this.screenBank = (value & 1) << 13;
    else if (offset === SVBK) this.gameBank = ((value & 7) || 1) << 12;
    else if (offset === HDMA5) this.blocks.start(value);
    else if (offset > VBK && offset < HDMA5) this.blocks.aim(offset, value);
    else if (offset >= BCPS && offset <= OCPD) this.palettes.written(offset, value);
  }
}
