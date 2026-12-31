const FADING = ['volume', 'fadeWait', 'fades']; // of three of the channels

/**
 * What has to be kept of a machine to put it back into the same moment: for each
 * of its parts the single values and the memories. A field that not every
 * cartridge has is left out where it is missing.
 */
function partsOf({ cpu, bus, cartridge }) {
  const { io, ppu, palettes, timer, link, sound, blocks } = bus;
  return {
    cpu: [cpu, ['cycles', 'ime', 'imeSoon', 'halted', 'stopped', 'pause', 'repeats', 'locked']],
    registers: [cpu.r, ['a', 'f', 'b', 'c', 'd', 'e', 'h', 'l', 'sp', 'pc']],
    bus: [bus, ['cycles', 'interruptsOn', 'dmaPlace', 'dmaSource', 'dmaWait', 'dmaBusy', 'dmaByte', 'screenBank', 'gameBank', 'doubleSpeed', 'isHalf'],
      ['vram', 'wram', 'oam', 'hram']],
    io: [io, [], ['values']],
    ppu: [ppu, ['frames', 'mode', 'line', 'dot', 'hidden', 'starting', 'reason', 'drawn', 'x', 'wait', 'shift', 'column', 'place', 'low', 'high',
      'attributes', 'windowReached', 'inWindow', 'windowLine', 'objectCount', 'scanned', 'objectsDone', 'objectTile'],
      ['screen', 'next', 'objects', 'objectColor', 'objectFlags', 'objectNumber']],
    palettes: [palettes, [], ['background', 'objects']],
    blocks: [blocks, ['from', 'to', 'left', 'inBreaks', 'due']],
    timer: [timer, ['counter', 'overflowed', 'restarted']],
    link: [link, ['bitsLeft', 'wasHigh']],
    sound: [sound, ['step', 'wasHigh', 'leavesOut', 'slides', 'pitch', 'wait', 'wentDown'], ['left']],
    square1: [sound.square1, [...FADING, 'wait', 'place', 'isUp']],
    square2: [sound.square2, [...FADING, 'wait', 'place', 'isUp']],
    wave: [sound.wave, ['wait', 'place', 'step', 'isFresh']],
    noise: [sound.noise, [...FADING, 'wait', 'bits']],
    cartridge: [cartridge, ['romLow', 'romHigh', 'ramStart', 'ramOn', 'low', 'high', 'mode', 'shown', 'latchReady', 'bank'], ['ram']],
    ...(cartridge.clock && { clock: [cartridge.clock, ['seconds', 'minutes', 'hours', 'days', 'halted', 'overflowed', 'cycles'], ['latched']] }),
  };
}

function isSame(memory, other) {
  for (let at = 0; at < memory.length; at++) if (memory[at] !== other[at]) return false;
  return true;
}

/**
 * Every value and a copy of every memory, under the name of its part and its own,
 * like `cpu.halted`. A memory that is the same as in the moment `before`, if one
 * is given, is shared with it instead, and so is a picture that is there twice.
 */
export function momentOf(gameboy, before = null) {
  const moment = {};
  for (const [name, [part, values, memories = []]] of Object.entries(partsOf(gameboy))) {
    for (const key of values) if (key in part) moment[`${name}.${key}`] = part[key];
    for (const key of memories) {
      const place = `${name}.${key}`, others = before ? [before[place], place === 'ppu.next' && moment['ppu.screen']] : [];
      moment[place] = others.find((other) => other && isSame(part[key], other)) ?? part[key].slice();
    }
  }
  return moment;
}

/** Puts a machine with the same game into that moment. The buttons stay as they are held now. */
export function setMoment(gameboy, moment) {
  for (const [name, [part, values, memories = []]] of Object.entries(partsOf(gameboy))) {
    for (const key of values) if (key in part) part[key] = moment[`${name}.${key}`];
    for (const key of memories) part[key].set(moment[`${name}.${key}`]);
  }
  gameboy.bus.buttons.update();
  gameboy.bus.sound.mix();
  gameboy.cartridge.unsaved = true;
}
