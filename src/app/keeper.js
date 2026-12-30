// Watches whether the game has written to its cartridge, and has that kept.

const QUIET = 1000; // milliseconds without writing, so that a save is not kept half written
const LONGEST = 5000; // for games that never stop writing

export function createKeeper(cartridge, keep) {
  let first = null, last = null; // when the game began to write what is not kept yet, and wrote last
  function done() {
    first = last = null;
    cartridge.unsaved = false;
    keep();
  }
  return {
    /** To be called now and then, with the time in milliseconds. */
    look(now) {
      if (cartridge.unsaved) {
        cartridge.unsaved = false;
        first ??= now;
        last = now;
      }
      if (first !== null && (now - last >= QUIET || now - first >= LONGEST)) done();
    },
    /** For the moment when the page or the game is left. */
    now() { if (cartridge.unsaved || first !== null) done(); },
  };
}
