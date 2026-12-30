/**
 * The machines that CHIP-8 programs were written for. They share most of their
 * instructions but disagree about details, and many programs depend on one side
 * or the other. Each of these disagreements is a field here.
 *
 * Sources: the CHIP-8 research at chip-8.github.io and chip8kb.gulrak.net, the
 * XO-CHIP specification, and the notes on the HP48 by the chip8-test-suite.
 */
export const LEVELS = { chip8: 0, superchip: 1, xochip: 2 };

export const MACHINES = {
  chip8: {
    name: 'CHIP-8',
    about: 'The original of 1977, on the COSMAC VIP',
    level: LEVELS.chip8, memory: 0x1000, stack: 12, speed: 12, flags: 0,
    quirks: { logicClearsFlag: true, shiftsInPlace: false, keepsIndex: false, jumpsByVx: false, wraps: false, waits: 'always' },
  },
  superchip: {
    name: 'SUPER-CHIP',
    about: 'Larger picture and scrolling, as most emulators and newer programs have it',
    level: LEVELS.superchip, memory: 0x1000, stack: 16, speed: 30, flags: 8,
    quirks: { logicClearsFlag: false, shiftsInPlace: true, keepsIndex: true, jumpsByVx: true, wraps: false, waits: 'never' },
  },
  hp48: {
    name: 'SUPER-CHIP on the HP48',
    about: 'Version 1.1 of 1991, with the oddities of the calculator',
    level: LEVELS.superchip, memory: 0x1000, stack: 16, speed: 30, flags: 8, calculator: true,
    quirks: { logicClearsFlag: false, shiftsInPlace: true, keepsIndex: true, jumpsByVx: true, wraps: false, waits: 'small' },
  },
  xochip: {
    name: 'XO-CHIP',
    about: 'Four colours, 64 KB of memory and sampled sound',
    level: LEVELS.xochip, memory: 0x10000, stack: 16, speed: 200, flags: 16,
    quirks: { logicClearsFlag: false, shiftsInPlace: false, keepsIndex: false, jumpsByVx: false, wraps: true, waits: 'never' },
  },
};

/** What each quirk means, for the page. */
export const QUIRKS = {
  logicClearsFlag: 'OR, AND and XOR set VF to 0',
  shiftsInPlace: 'SHR and SHL work on Vx and ignore Vy',
  keepsIndex: 'Saving and loading registers leaves I alone',
  jumpsByVx: 'JP V0 adds the register named in the address',
  wraps: 'Sprites come back in on the other side',
};
export const WAITS = { always: 'Every sprite waits for the next frame', small: 'Only in the small picture', never: 'Sprites are drawn at once' };
