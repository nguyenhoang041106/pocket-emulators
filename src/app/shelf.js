import { $, make } from './page.js';

/**
 * Fills a shelf with cards. A card is { name, about, shape, preview }. `shape` is
 * the size of its picture in dots, and `preview` draws the picture and may hand
 * back a function that lets it go on. It goes on while the mouse or the focus is there.
 */
export function fillShelf(shelf, cards, { open, forget = null }) {
  shelf.replaceChildren(...cards.map((card) => {
    const [width, height] = card.shape, canvas = make('canvas', { width, height });
    let goOn = null;
    const begin = () => { goOn = card.preview(canvas); };
    begin();
    const button = make('button', { type: 'button', onclick: () => open(card) }, canvas, make('b', {}, card.name), make('span', {}, card.about));
    let moving = 0;
    const move = () => {
      goOn();
      moving = requestAnimationFrame(move);
    };
    const start = () => { if (goOn && !moving && !stays()) moving = requestAnimationFrame(move); };
    const stop = () => { if (moving) { cancelAnimationFrame(moving); moving = 0; begin(); } };
    button.addEventListener('pointerenter', start);
    button.addEventListener('focus', start);
    button.addEventListener('pointerleave', stop);
    button.addEventListener('blur', stop);
    const box = make('div', { className: 'card' }, button);
    if (forget) box.append(make('button', { type: 'button', className: 'plain forget', 'aria-label': `Forget ${card.name}`, title: 'Take it from this list', onclick: () => forget(card) }, '✕'));
    return box;
  }));
}
const stays = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || $('home').hidden;
