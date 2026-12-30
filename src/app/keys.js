/** The sixteen keys as they lie on the keypad, and where they are on a keyboard. */
export const KEYS = [
  [0x1, 'Digit1', '1'], [0x2, 'Digit2', '2'], [0x3, 'Digit3', '3'], [0xc, 'Digit4', '4'],
  [0x4, 'KeyQ', 'Q'], [0x5, 'KeyW', 'W'], [0x6, 'KeyE', 'E'], [0xd, 'KeyR', 'R'],
  [0x7, 'KeyA', 'A'], [0x8, 'KeyS', 'S'], [0x9, 'KeyD', 'D'], [0xe, 'KeyF', 'F'],
  [0xa, 'KeyZ', 'Z'], [0x0, 'KeyX', 'X'], [0xb, 'KeyC', 'C'], [0xf, 'KeyV', 'V'],
].map(([key, code, label]) => ({ key, code, label }));

/** Most programs steer with these. */
export const ARROWS = { ArrowUp: 0x5, ArrowDown: 0x8, ArrowLeft: 0x7, ArrowRight: 0x9, Space: 0x6 };

const BY_CODE = new Map([...KEYS.map(({ key, code }) => [code, key]), ...Object.entries(ARROWS)]);
/** The key for a place on the keyboard, whatever letter it has there. */
export const keyFor = (code) => BY_CODE.get(code);
