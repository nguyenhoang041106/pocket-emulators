/** The buttons of the Game Boy, where they are on a keyboard, and what the key is called. */
export const BUTTONS = [
  ['up', 'ArrowUp', '↑'], ['left', 'ArrowLeft', '←'], ['right', 'ArrowRight', '→'], ['down', 'ArrowDown', '↓'],
  ['b', 'KeyZ', 'Z'], ['a', 'KeyX', 'X'], ['select', 'Space', 'Space'], ['start', 'Enter', 'Enter'],
].map(([button, code, label]) => ({ button, code, label }));

const BY_CODE = new Map(BUTTONS.map(({ button, code }) => [code, button]));
/** The button for a place on the keyboard. */
export const buttonFor = (code) => BY_CODE.get(code);

const OPPOSITE = { up: 'down', down: 'up', left: 'right', right: 'left' };

/**
 * What the machine is told, out of all that is held, in the order in which it was
 * pressed. The control cross cannot go two opposite ways at once, and some games
 * go wrong if it does, so the later way counts.
 */
export const pressed = (held) => new Set(held.filter((button) => held.lastIndexOf(OPPOSITE[button]) <= held.lastIndexOf(button)));
