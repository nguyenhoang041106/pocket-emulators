const P1 = 0x00;
const REQUESTS = 0x0f; // the interrupts that wait, among the registers
const BUTTON_REQUEST = 0x10;

/** For each button the bit that chooses its half, and its own bit. A 0 means chosen, and pressed. */
const BUTTONS = new Map([
  ['right', [0x10, 0x01]], ['left', [0x10, 0x02]], ['up', [0x10, 0x04]], ['down', [0x10, 0x08]],
  ['a', [0x20, 0x01]], ['b', [0x20, 0x02]], ['select', [0x20, 0x04]], ['start', [0x20, 0x08]],
]);

/** The eight buttons. The game chooses one half of them or both and sees them in four bits. */
export class Buttons {
  held = { 0x10: 0, 0x20: 0 }; // the bits of the pressed buttons in each half

  constructor(registers) {
    this.r = registers; // the bytes from ff00 on
  }

  press(name) {
    const [half, bit] = find(name);
    this.held[half] |= bit;
    this.update();
  }

  release(name) {
    const [half, bit] = find(name);
    this.held[half] &= ~bit;
    this.update();
  }

  /** Holds these buttons from now on and no others. */
  hold(names) {
    this.held = { 0x10: 0, 0x20: 0 };
    for (const name of names) { const [half, bit] = find(name); this.held[half] |= bit; }
    this.update();
  }

  /** Whether the game would see a pressed button now. */
  isAnyVisible() { return (this.r[P1] & 0x0f) !== 0x0f; }

  /** Shows the buttons of the chosen halves, and asks for the interrupt if there is one now and there was none. */
  update() {
    const wasVisible = this.isAnyVisible();
    let visible = 0;
    for (const half of [0x10, 0x20]) if (!(this.r[P1] & half)) visible |= this.held[half];
    this.r[P1] = (this.r[P1] & 0xf0) | (visible ^ 0x0f);
    if (visible && !wasVisible) this.r[REQUESTS] |= BUTTON_REQUEST;
  }
}

function find(name) {
  if (!BUTTONS.has(name)) throw new Error(`There is no button "${name}".`);
  return BUTTONS.get(name);
}
