import { guessMachine } from '../chip8/detect.js';
import { MACHINES, WAITS } from '../chip8/machines.js';

export const FASTEST = 20000; // instructions in a frame

export const usual = (machine) => ({ machine, quirks: { ...MACHINES[machine].quirks }, speed: MACHINES[machine].speed });

/** Settings that can be used, out of what a file or the browser gave. Null if there is no machine in them. */
export function cleanSettings(given) {
  if (!Object.hasOwn(MACHINES, given?.machine ?? '')) return null;
  const settings = usual(given.machine);
  if (Number.isFinite(given.speed)) settings.speed = Math.min(FASTEST, Math.max(1, Math.round(given.speed)));
  for (const [quirk, value] of Object.entries(settings.quirks)) {
    const mine = given.quirks?.[quirk];
    if (typeof mine === typeof value && (quirk !== 'waits' || Object.hasOwn(WAITS, mine))) settings.quirks[quirk] = mine;
  }
  return settings;
}
/** The settings for a program: those chosen before, or else the best guess. */
export const settingsFor = (rom, name, chosen = null) => cleanSettings(chosen) ?? usual(guessMachine(rom, name));
