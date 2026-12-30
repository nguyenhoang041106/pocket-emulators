// The colours of the Game Boy and its picture on the page.

export const WIDTH = 160;
export const HEIGHT = 144;

/**
 * Colours for games that know only four shades, from light to dark. Where there
 * are three rows, they are for the background and for the two kinds of sprites.
 */
export const SHADES = {
  Grass: [['#e0e8b0', '#98ae62', '#4c7042', '#182e26']],
  Grey: [['#ffffff', '#aaaaaa', '#555555', '#000000']],
  Lagoon: [['#f1fbff', '#8fd0e6', '#2f7fae', '#0d2b4b'], ['#fff6e6', '#ffb860', '#c8552b', '#47160f'], ['#f4fff0', '#96e08a', '#2f8f57', '#0c3b33']],
  Orchard: [['#fffbe8', '#b9d77a', '#5b8f3e', '#213a1f'], ['#fff3ee', '#ff9d8c', '#c83a45', '#4a1024'], ['#eef7ff', '#94c3f2', '#3f6fc0', '#182a5c']],
  Dusk: [['#ffeede', '#e8a08c', '#8a4a78', '#2a1a42'], ['#fffbe0', '#ffd55e', '#d08a1e', '#55300e'], ['#effffb', '#7fdcc8', '#2c8d90', '#0f3a4a']],
  Candle: [['#fff0cc', '#f0b85a', '#9a5a20', '#2e1808']],
};

const SHARES = { // of red, green and blue in each of the three colours of the page
  Bright: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  Soft: [[0.78, 0.14, 0.04], [0.06, 0.8, 0.1], [0.08, 0.14, 0.74]], // every dot of the original's screen shines a little into the others
};
/** How the 32768 colours of the Color are shown. */
export const TONES = { Bright: 'Bright, as the game asks for them', Soft: 'Soft, like the screen of the original' };

const word = ([red, green, blue]) => (0xff000000 | blue << 16 | green << 8 | red) >>> 0; // as it lies in the memory of a picture
const parse = (colour) => [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16));

const tables = new Map(); // they are always the same
/** A table with a colour for every value in the picture of the machine. */
export function coloursFor({ isColor, shades, tone }) {
  const name = isColor ? `tone ${tone}` : `shades ${shades}`;
  if (!tables.has(name)) tables.set(name, isColor ? makeTone(SHARES[tone]) : makeShades(SHADES[shades]));
  return tables.get(name);
}
const makeShades = (layers) => Uint32Array.from({ length: 12 }, (_, at) => word(parse((layers[at >> 2] ?? layers[0])[at & 3])));
function makeTone(shares) {
  const full = Array.from({ length: 32 }, (_, part) => part * 255 / 31);
  return Uint32Array.from({ length: 0x8000 }, (_, colour) => {
    const parts = [colour & 31, (colour >> 5) & 31, colour >> 10].map((part) => full[part]);
    return word(shares.map((share) => Math.round(share.reduce((sum, one, i) => sum + one * parts[i], 0))));
  });
}
/** The colours of a table as red, green and blue. */
export const lightTable = (table) => Array.from(table, (one) => [one & 255, (one >> 8) & 255, (one >> 16) & 255]);

/** Turns the values into the bytes red, green, blue and opacity. */
export function paint(values, table, pixels) {
  const words = new Uint32Array(pixels.buffer, pixels.byteOffset, values.length);
  for (let i = 0; i < values.length; i++) words[i] = table[values[i]];
}
export function drawGame(canvas, values, table) {
  const context = canvas.getContext('2d'), image = context.createImageData(WIDTH, HEIGHT);
  paint(values, table, image.data);
  context.putImageData(image, 0, 0);
}

/** The machines that a game for both can run on. */
export const MODELS = { color: 'Game Boy Color', first: 'First Game Boy' };

const known = (list, value, usual) => (typeof value === 'string' && Object.hasOwn(list, value) ? value : usual);
/** Settings that fit the game, out of what a file or the browser gave. */
export function cleanGameSettings(given, { color, colorOnly }) {
  return {
    model: !color ? 'first' : colorOnly ? 'color' : known(MODELS, given?.model, 'color'),
    shades: known(SHADES, given?.shades, 'Grass'),
    tone: known(TONES, given?.tone, 'Bright'),
  };
}
