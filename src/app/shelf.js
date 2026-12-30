import { Chip8 } from '../chip8/chip8.js';
import { $, make } from './page.js';
import { drawDots } from './picture.js';

const STILL = 200; // frames until the picture on a card

/**
 * Fills a shelf with cards. A card is { name, about, rom, settings }. The picture
 * on it is the program itself after a few seconds, and it runs while the mouse or
 * the focus is there.
 */
export function fillShelf(shelf, cards, { colours, open, forget = null }) {
  shelf.replaceChildren(...cards.map((card) => {
    const canvas = make('canvas', { width: 128, height: 64 });
    let machine;
    const begin = () => {
      machine = new Chip8(card.rom, card.settings);
      for (let frame = 0; frame < STILL && !machine.stopped; frame++) machine.runFrame();
      drawDots(canvas, machine.display, colours());
    };
    begin();
    const button = make('button', { type: 'button', onclick: () => open(card) }, canvas, make('b', {}, card.name), make('span', {}, card.about));
    let moving = 0;
    const move = () => {
      machine.runFrame();
      drawDots(canvas, machine.display, colours());
      moving = requestAnimationFrame(move);
    };
    const start = () => { if (!moving && !stays()) moving = requestAnimationFrame(move); };
    const stop = () => { if (moving) { cancelAnimationFrame(moving); moving = 0; begin(); } };
    button.addEventListener('pointerenter', start);
    button.addEventListener('focus', start);
    button.addEventListener('pointerleave', stop);
    button.addEventListener('blur', stop);
    const box = make('div', { className: 'card' }, button);
    if (forget) box.append(make('button', { type: 'button', className: 'plain forget', 'aria-label': `Forget ${card.name}`, title: 'Forget this program', onclick: () => forget(card) }, '✕'));
    return box;
  }));
}
const stays = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || $('home').hidden;
