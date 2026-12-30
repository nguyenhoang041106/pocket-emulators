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
