// The line under the picture that says what has just happened, with a way back.
import { $, tell } from './page.js';

const STAYS = 20000; // milliseconds

export function createNote() {
  let back = null, until = 0;
  function clear() {
    back = null;
    tell('note-text', '');
    $('note').hidden = $('undo').hidden = true;
  }
  $('undo').addEventListener('click', () => {
    const undo = back;
    clear();
    undo();
  });
  return {
    clear,
    /** `undo` takes back what the text tells. */
    say(text, undo = null) {
      back = undo;
      until = performance.now() + STAYS;
      tell('note-text', text);
      $('note').hidden = false;
      $('undo').hidden = !undo;
    },
    look(now) { if (!$('note').hidden && now > until) clear(); },
  };
}
