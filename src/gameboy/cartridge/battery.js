/**
 * What a battery keeps when the console is off, in the form of the .sav files
 * that other emulators use: the RAM of the cartridge and, if there is a clock,
 * its running registers, the ones that the game sees, and the moment of saving.
 * These are ten numbers of four bytes and one of eight, low byte first.
 */

const MOMENT = 40; // where the moment of saving is, behind the ten numbers
const CLOCK_SIZE = MOMENT + 8, SHORT_CLOCK_SIZE = MOMENT + 4; // some emulators give the moment four bytes only

/** A file that cannot be loaded. The message is meant for the person who picked it. */
export class BatteryError extends Error {}

const keepsSomething = ({ header, ram, clock }) => header.battery && (ram.length > 0 || clock !== null);

/** `now` is in seconds since 1970. A cartridge that keeps nothing gives null. */
export function saveBattery(cartridge, now) {
  if (!keepsSomething(cartridge)) return null;
  const { ram, clock } = cartridge;
  const file = new Uint8Array(ram.length + (clock ? CLOCK_SIZE : 0));
  file.set(ram);
  if (clock) {
    const view = new DataView(file.buffer, ram.length);
    [...clock.registers(), ...clock.latched].forEach((value, i) => view.setUint32(i * 4, value, true));
    view.setBigUint64(MOMENT, BigInt(Math.floor(now)), true);
  }
  return file;
}

/** Fills the cartridge from a file. Its clock then goes on by the time since the moment of saving. */
export function loadBattery(cartridge, file, now) {
  if (!keepsSomething(cartridge)) throw new BatteryError('This game does not save anything on its cartridge.');
  const { ram, clock } = cartridge;
  if (file.length < ram.length || file.length === 0) throw new BatteryError('This file is too small to be a save of this game.');
  ram.set(file.subarray(0, ram.length));
  if (clock) loadClock(clock, file, now);
  cartridge.unsaved = false;
}

/** The clock is at the end of the file, behind the RAM, whose size is a multiple of 512. */
function loadClock(clock, file, now) {
  const size = file.length % 512;
  if (size !== CLOCK_SIZE && size !== SHORT_CLOCK_SIZE) return;
  const view = new DataView(file.buffer, file.byteOffset + file.length - size, size);
  const values = Array.from({ length: 10 }, (_, i) => view.getUint32(i * 4, true));
  clock.set(values.slice(0, 5), values.slice(5));
  const moment = size === CLOCK_SIZE ? Number(view.getBigUint64(MOMENT, true)) : view.getUint32(MOMENT, true);
  if (moment > 0) clock.advance(Math.floor(now - moment));
}
