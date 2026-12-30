import { WEAVE } from './weave.js';
import { KEYPAD } from './keypad.js';
import { WORM } from './worm.js';
import { WALL } from './wall.js';
import { METEORS } from './meteors.js';
import { LANTERNS } from './lanterns.js';

/** The programs that come with the page. All of them were written for it. */
export const PROGRAMS = [
  { id: 'worm', name: 'Worm', about: 'Eat, grow, and keep away from the wall and from yourself.', keys: { 5: 'Up', 8: 'Down', 7: 'Left', 9: 'Right' }, source: WORM },
  { id: 'wall', name: 'Wall', about: 'Bat and ball: take the wall apart, brick by brick.', keys: { 7: 'Left', 9: 'Right' }, source: WALL },
  { id: 'meteors', name: 'Meteors', about: 'Fly between the meteors and collect crystals. It gets faster.', keys: { 7: 'Left', 9: 'Right' }, source: METEORS },
  { id: 'lanterns', name: 'Lanterns', about: 'A lake in the evening, in four colours and with music.', keys: { 6: 'Let one go' }, source: LANTERNS },
  { id: 'weave', name: 'Weave', about: 'Random threads from two small tiles. A good first program to change.', keys: {}, source: WEAVE },
  { id: 'keypad', name: 'Keypad', about: 'Shows which of the sixteen keys are held.', keys: {}, source: KEYPAD },
];
