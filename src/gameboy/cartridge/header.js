/**
 * What the bytes 0100 to 014f of a game say about its cartridge.
 * Sizes are in bytes; `romSize` is null where the header holds no known size.
 */
export function readHeader(rom) {
  const type = rom[0x0147];
  const { chip = null, battery = false, clock = false, rumble = false } = TYPES[type] ?? {};
  const color = rom[0x0143];
  return {
    title: readTitle(rom.subarray(0x0134, color & 0x80 ? 0x0143 : 0x0144)),
    type, chip, battery, clock, rumble,
    romSize: rom[0x0148] <= 8 ? (32 * 1024) << rom[0x0148] : null,
    ramSize: chip === 'MBC2' ? 512 : (RAM_SIZES[rom[0x0149]] ?? 0) * 1024,
    color: (color & 0x80) !== 0, // it knows the Game Boy Color
    colorOnly: (color & 0xc0) === 0xc0,
    checksumRight: checksum(rom) === rom[0x014d],
  };
}

const battery = true, clock = true, rumble = true;
const TYPES = {
  0x00: { chip: 'none' },
  0x01: { chip: 'MBC1' },
  0x02: { chip: 'MBC1' },
  0x03: { chip: 'MBC1', battery },
  0x05: { chip: 'MBC2' },
  0x06: { chip: 'MBC2', battery },
  0x08: { chip: 'none' },
  0x09: { chip: 'none', battery },
  0x0b: { chip: 'MMM01' },
  0x0c: { chip: 'MMM01' },
  0x0d: { chip: 'MMM01', battery },
  0x0f: { chip: 'MBC3', battery, clock },
  0x10: { chip: 'MBC3', battery, clock },
  0x11: { chip: 'MBC3' },
  0x12: { chip: 'MBC3' },
  0x13: { chip: 'MBC3', battery },
  0x19: { chip: 'MBC5' },
  0x1a: { chip: 'MBC5' },
  0x1b: { chip: 'MBC5', battery },
  0x1c: { chip: 'MBC5', rumble },
  0x1d: { chip: 'MBC5', rumble },
  0x1e: { chip: 'MBC5', battery, rumble },
  0x20: { chip: 'MBC6', battery },
  0x22: { chip: 'MBC7', battery, rumble },
  0xfc: { chip: 'Pocket Camera', battery },
  0xfd: { chip: 'TAMA5', battery, clock },
  0xfe: { chip: 'HuC3', battery, clock },
  0xff: { chip: 'HuC1', battery },
};

const RAM_SIZES = [0, 2, 8, 32, 128, 64]; // in KB, by the number in the header

function readTitle(bytes) {
  const end = bytes.indexOf(0);
  return String.fromCharCode(...bytes.subarray(0, end < 0 ? bytes.length : end)).replace(/[^ -~]/g, '').trim();
}

/** The Game Boy works this out before it starts a game, and stops if it is wrong. */
function checksum(rom) {
  let sum = 0;
  for (let address = 0x0134; address <= 0x014c; address++) sum -= rom[address] + 1;
  return sum & 0xff;
}
