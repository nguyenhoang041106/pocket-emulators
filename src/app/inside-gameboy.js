// What the debugger shows of a Game Boy, and its tiles and palettes.
import { PORTS } from '../gameboy/language.js';
import { listing } from '../gameboy/listing.js';
import { coloursFor, lightTable, paint } from './lcd.js';
import { $, press, tell } from './page.js';
import { parts } from './picture.js';

const hex = (value, digits) => value.toString(16).toUpperCase().padStart(digits, '0');
const LIGHTS = Uint32Array.from(['#2a3850', '#5f7ba6', '#a9c4e6', '#ffffff'].map(parts), ([red, green, blue]) => 0xff000000 | blue << 16 | green << 8 | red);
const TILES = 384, ACROSS = 16, FIRST = 0x8000, BANK = 0x2000;
const GROUPS = 8, WIDE = 5; // palettes in a row, and dots from one to the next

const pair = (key, more = () => {}) => ({ label: key.toUpperCase(), digits: 4, read: ({ cpu }) => cpu.r[key], write({ cpu }, value) { cpu.r[key] = value; more(cpu); } });
/** The number, from 0 to 3, of a dot in a row of a tile. */
const dotOf = (low, high, x) => (low >> 7 - x & 1) | (high >> 7 - x & 1) << 1;
function drawing(canvas, draw) {
  const context = canvas.getContext('2d'), image = context.createImageData(canvas.width, canvas.height);
  draw(image.data);
  context.putImageData(image, 0, 0);
}

let bank = 0; // of the tiles that are shown

function drawTiles({ bus: { vram } }) {
  const wide = ACROSS * 8, dots = new Uint8Array(TILES * 64);
  for (let tile = 0; tile < TILES; tile++) {
    const corner = Math.floor(tile / ACROSS) * 8 * wide + tile % ACROSS * 8;
    for (let y = 0; y < 8; y++) {
      const at = bank * BANK + tile * 16 + y * 2, low = vram[at], high = vram[at + 1];
      for (let x = 0; x < 8; x++) dots[corner + y * wide + x] = dotOf(low, high, x);
    }
  }
  drawing($('tiles'), (data) => paint(dots, LIGHTS, data));
}
/** The palettes in the colours of the page: those of the background above, and those of the sprites below. */
function drawPalettes({ bus: { isColor, palettes, io: { values } } }, { shades, tone }) {
  const table = lightTable(coloursFor({ isColor, shades, tone }));
  const shade = (port, i) => values[port & 0x7f] >> i * 2 & 3;
  const { BGP, OBP0, OBP1 } = Object.fromEntries(PORTS);
  const colourOf = (row, group, i) => {
    if (isColor) return table[(row ? palettes.objects : palettes.background)[group * 4 + i] & 0x7fff];
    if (row === 0) return group === 0 ? table[shade(BGP, i)] : null;
    return group < 2 && i > 0 ? table[4 + group * 4 + shade(group ? OBP1 : OBP0, i)] : null; // the first colour of a sprite is never seen
  };
  const canvas = $('palettes');
  drawing(canvas, (data) => {
    for (let row = 0; row < 2; row++) {
      for (let group = 0; group < GROUPS; group++) {
        for (let i = 0; i < 4; i++) {
          const colour = colourOf(row, group, i);
          if (!colour) continue;
          for (let y = 0; y < 2; y++) data.set([...colour, 255], ((row * 3 + y) * canvas.width + group * WIDE + i) * 4);
        }
      }
    }
  });
}

export const insideGameBoy = {
  registers: ['af', 'bc', 'de', 'hl'].map((key) => pair(key)),
  values: [pair('pc', (cpu) => { cpu.locked = false; }), pair('sp')],
  facts: {
    Flags: ({ machine: { cpu } }) => [...'ZNHC'].map((flag, at) => (cpu.r.f >> 7 - at & 1 ? flag : '-')).join(''),
    IME: ({ machine: { cpu } }) => ({ value: cpu.ime ? 'on' : 'off', about: 'Whether interrupts are allowed' }),
    Line: ({ machine: { bus } }) => ({ value: bus.ppu.line, about: 'The line of the picture that is being drawn' }),
    Mode: ({ machine: { bus } }) => ({ value: bus.ppu.mode, about: ['The break after a line', 'The pause between two pictures', 'The sprites of the line are looked up', 'The line is drawn'][bus.ppu.mode] }),
    Bank: ({ machine: { cartridge } }) => ({ value: cartridge.romHigh >> 14, about: 'The bank of the game at 4000' }),
    Speed: ({ machine: { bus } }) => ({ value: bus.doubleSpeed ? 2 : 1, about: '2 on a Color that runs twice as fast' }),
    Frame: ({ course }) => course.frame,
    Step: ({ course }) => course.time,
  },
  pc: ({ cpu }) => cpu.r.pc,
  list: ({ player, names }, at, before, after) => listing((address) => player.machine.bus.peek(address), at, before, after, names).map((row) => ({ ...row, place: player.placeOf(row.at) })),
  ports: PORTS,
  followed: 'HL',
  follow: ({ cpu }) => cpu.r.hl,
  size: () => 0x10000,
  read: ({ bus }, at) => bus.peek(at & 0xffff),
  /** Two tiles, one below the other: two bytes for each row of eight dots. */
  draw(data, byteAt) {
    paint(Array.from({ length: 128 }, (_, dot) => dotOf(byteAt((dot >> 3) * 2), byteAt((dot >> 3) * 2 + 1), dot & 7)), LIGHTS, data);
  },

  /** Once, for the parts that only this machine has. `goTo` shows a place in the memory. */
  begin({ goTo, again }) {
    $('tiles').addEventListener('click', (e) => {
      const { left, top, width, height } = $('tiles').getBoundingClientRect();
      const place = (at, size, count) => Math.min(count - 1, Math.max(0, Math.floor(at / size * count)));
      const tile = place(e.clientY - top, height, TILES / ACROSS) * ACROSS + place(e.clientX - left, width, ACROSS), at = FIRST + tile * 16;
      goTo(at);
      tell('tile-about', `Tile ${tile} at ${hex(at, 4)}${bank ? ', in bank 1' : ''}.`);
    });
    $('tile-bank').addEventListener('click', () => { bank = 1 - bank; tell('tile-about', ''); again(); });
  },
  reset() { bank = 0; tell('tile-about', ''); },
  more({ player: { machine }, settings }) {
    $('tile-bank').hidden = !machine.bus.isColor;
    press($('tile-bank'), bank === 1);
    drawTiles(machine);
    drawPalettes(machine, settings);
  },
};
