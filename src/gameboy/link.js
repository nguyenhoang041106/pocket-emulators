const SB = 0x01, SC = 0x02;
const REQUESTS = 0x0f; // the interrupts that wait, among the registers
const LINK_REQUEST = 0x08;

const CLOCK = 1 << 8; // the bit of the divider that sets the pace: it falls every 128 machine cycles

/**
 * The link cable with nobody at the other end. A game that sends a byte gets ff
 * back; one that waits for the other Game Boy to begin waits for ever.
 */
export class Link {
  bitsLeft = 0; // of the byte that is being sent
  wasHigh = false; // the bit of the divider in the last cycle

  constructor(registers) {
    this.r = registers; // the bytes from ff00 on
  }

  /** One machine cycle passes, after which the divider stands at `counter`. */
  tick(counter) {
    const isHigh = (counter & CLOCK) !== 0, falls = this.wasHigh && !isHigh;
    this.wasHigh = isHigh;
    if (!falls || this.bitsLeft === 0) return;
    this.r[SB] = (this.r[SB] << 1) | 1;
    if (--this.bitsLeft > 0) return;
    this.r[SC] &= 0x7f;
    this.r[REQUESTS] |= LINK_REQUEST;
  }

  /** The processor has written to SC. */
  started() { this.bitsLeft = (this.r[SC] & 0x81) === 0x81 ? 8 : 0; }
}
