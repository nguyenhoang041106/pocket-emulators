import { HEIGHT, WIDTH } from '../chip8/chip8.js';

/** Sets of four colours: nothing, the first plane, the second, and both. */
export const COLOURS = {
  Night: ['#0e1726', '#7cc6ff', '#ff9a3c', '#fff0c2'],
  Paper: ['#f3ead7', '#3b3a4a', '#c2553a', '#1a1822'],
  Amber: ['#1c1206', '#ffb000', '#b36a00', '#ffe2a0'],
  Meadow: ['#c4cfa1', '#4d533c', '#8b956d', '#1f1f1f'],
  Plain: ['#000000', '#ffffff', '#aaaaaa', '#555555'],
};
export const parts = (colour) => [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16));

/**
 * Mixes the picture that is shown with the new one. A dot goes on at once. When
 * it goes off, `rest` of its light stays for the next frame. Many programs take
 * things away and draw them again to move them, and this hides the flicker.
 */
export function fade(shown, dots, colours, rest) {
  for (let dot = 0, at = 0; dot < dots.length; dot++, at += 3) {
    const value = dots[dot], colour = colours[value];
    const keep = value === 0 ? rest : 0;
    for (let i = 0; i < 3; i++) shown[at + i] = colour[i] + (shown[at + i] - colour[i]) * keep;
  }
}

/**
 * The size of the picture on the page: the largest one whose dots are all
 * equally large. `sharpness` is how many pixels of the display one pixel of the page has.
 */
export function fitScreen(width, height, sharpness, [columns, rows] = [WIDTH, HEIGHT]) {
  const room = Math.min(width / columns, height / rows);
  const pixels = Math.floor(room * sharpness); // of the display, for each dot
  if (pixels === 0) return { width: columns * room, height: rows * room };
  return { width: columns * pixels / sharpness, height: rows * pixels / sharpness };
}

/** Draws dots without any fading. */
export function drawDots(canvas, dots, colours) {
  const context = canvas.getContext('2d'), image = context.createImageData(WIDTH, HEIGHT);
  for (let dot = 0; dot < dots.length; dot++) image.data.set([...colours[dots[dot]], 255], dot * 4);
  context.putImageData(image, 0, 0);
}

/** The picture of the running program. */
export class Screen {
  constructor(canvas) {
    this.canvas = canvas;
    this.image = canvas.getContext('2d').createImageData(WIDTH, HEIGHT);
    this.image.data.fill(255);
    this.shown = new Float32Array(WIDTH * HEIGHT * 3);
  }
  /** `rest` is how much of the light stays, see `fade`. */
  show(dots, colours, rest) {
    const { shown, image: { data } } = this;
    fade(shown, dots, colours, rest);
    for (let from = 0, at = 0; from < shown.length; from += 3, at += 4) {
      data[at] = shown[from];
      data[at + 1] = shown[from + 1];
      data[at + 2] = shown[from + 2];
    }
    this.canvas.getContext('2d').putImageData(this.image, 0, 0);
  }
}
