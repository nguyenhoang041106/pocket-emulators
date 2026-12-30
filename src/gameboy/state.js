import { crc32 } from '../shared/crc32.js';

/**
 * Save states: the whole machine at one moment, as bytes that fit in a file.
 *
 * The bytes are GBST, a checksum of all that follows, the length of a text, the
 * text, and then the memory. The text is JSON and holds the version of this
 * format, the game, every single value and the list of the memory.
 */

const FORMAT = 1; // to be raised with every change of what is saved
const MAGIC = new TextEncoder().encode('GBST');
const START = 12; // of the text

/** A state that cannot be loaded. The message is meant for the person who picked it. */
export class StateError extends Error {}

/** The parts of the machine and what each has to keep. A field that not every cartridge has is left out where it is missing. */
function partsOf({ cpu, bus, cartridge }) {
  const { io, ppu, timer, link, sound } = bus;
  return {
    cpu: [cpu, ['cycles', 'ime', 'imeSoon', 'halted', 'stopped', 'repeats', 'locked']],
    registers: [cpu.r, ['a', 'f', 'b', 'c', 'd', 'e', 'h', 'l', 'sp', 'pc']],
    bus: [bus, ['interruptsOn', 'dmaPlace', 'dmaSource', 'dmaWait', 'dmaBusy', 'dmaByte'], ['vram', 'wram', 'oam', 'hram']],
    io: [io, [], ['values']],
    ppu: [ppu, ['frames', 'mode', 'line', 'dot', 'hidden', 'starting', 'reason', 'drawn', 'x', 'wait', 'shift', 'column', 'place', 'low', 'high',
      'windowReached', 'inWindow', 'windowLine', 'objects', 'scanned', 'objectsDone', 'objectTile'], ['screen', 'next', 'objectColor', 'objectFlags']],
    timer: [timer, ['counter', 'overflowed', 'restarted']],
    link: [link, ['bitsLeft', 'wasHigh']],
    sound: [sound, ['step', 'wasHigh', 'leavesOut', 'slides', 'pitch', 'wait', 'wentDown'], ['left']],
    cartridge: [cartridge, ['romLow', 'romHigh', 'ramStart', 'ramOn', 'low', 'high', 'mode', 'shown', 'latchReady', 'bank'], ['ram']],
    ...(cartridge.clock && { clock: [cartridge.clock, ['seconds', 'minutes', 'hours', 'days', 'halted', 'overflowed', 'cycles'], ['latched']] }),
  };
}

/** The place, the length and the bytes of every piece of memory. The bytes are the memory itself, not a copy. */
function memoryOf(parts) {
  return Object.entries(parts).flatMap(([name, [part, , arrays = []]]) => arrays.map((key) => {
    const { buffer, byteOffset, byteLength } = part[key];
    return { place: `${name}.${key}`, bytes: new Uint8Array(buffer, byteOffset, byteLength) };
  }));
}

const listOf = (memory) => memory.map(({ place, bytes }) => [place, bytes.length]);

export function saveState(gameboy) {
  const parts = partsOf(gameboy), memory = memoryOf(parts), values = {};
  for (const [name, [part, keys]] of Object.entries(parts)) {
    values[name] = Object.fromEntries(keys.filter((key) => key in part).map((key) => [key, part[key]]));
  }
  const text = new TextEncoder().encode(JSON.stringify({ format: FORMAT, game: gameboy.cartridge.id, parts: values, memory: listOf(memory) }));

  const state = new Uint8Array(START + text.length + memory.reduce((sum, { bytes }) => sum + bytes.length, 0));
  const view = new DataView(state.buffer);
  state.set(MAGIC);
  view.setUint32(8, text.length, true);
  state.set(text, START);
  let at = START + text.length;
  for (const { bytes } of memory) { state.set(bytes, at); at += bytes.length; }
  view.setUint32(4, crc32(state.subarray(8)), true);
  return state;
}

/**
 * Puts a machine with the same game into a saved state. Everything is checked
 * first, so a state that is refused changes nothing. The buttons stay as they are held now.
 */
export function loadState(gameboy, state) {
  const { text, rest } = open(state);
  if (text.format !== FORMAT) throw new StateError('This save state was made by another version of this emulator, so it cannot be loaded.');
  if (text.game !== gameboy.cartridge.id) throw new StateError('This save state belongs to another game.');

  const parts = partsOf(gameboy), memory = memoryOf(parts);
  const isWhole = JSON.stringify(text.memory) === JSON.stringify(listOf(memory))
    && rest.length === memory.reduce((sum, { bytes }) => sum + bytes.length, 0)
    && Object.entries(parts).every(([name, [part, keys]]) => keys.every((key) => !(key in part) || fits(key, text.parts?.[name]?.[key], part[key])));
  if (!isWhole) throw damaged();

  for (const [name, [part, keys]] of Object.entries(parts)) {
    for (const key of keys) if (key in part) part[key] = text.parts[name][key];
  }
  let at = 0;
  for (const { bytes } of memory) { bytes.set(rest.subarray(at, at + bytes.length)); at += bytes.length; }
  gameboy.bus.buttons.update();
  gameboy.cartridge.unsaved = true;
}

const damaged = () => new StateError('This save state is damaged, so it cannot be loaded.');

/** Checks the outside of a state and hands back its text and the memory behind it. */
function open(state) {
  if (state.length < START || MAGIC.some((byte, i) => state[i] !== byte)) throw new StateError('This file is not a save state of this emulator.');
  const view = new DataView(state.buffer, state.byteOffset, state.byteLength);
  if (view.getUint32(4, true) !== crc32(state.subarray(8))) throw damaged();
  const end = START + view.getUint32(8, true);
  return { text: JSON.parse(new TextDecoder().decode(state.subarray(START, end))), rest: state.subarray(end) };
}

/** Whether a saved value can take the place of the one that is there now. */
function fits(key, value, now) {
  if (key === 'objects') return Array.isArray(value) && value.every((index) => Number.isInteger(index) && index >= 0 && index < 40);
  if (key === 'objectTile' && value === null) return true;
  return typeof now === 'boolean' ? typeof value === 'boolean' : Number.isInteger(value);
}
