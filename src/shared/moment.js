import { crc32 } from './crc32.js';

/**
 * A moment of a machine as bytes that fit in a file.
 *
 * The bytes are PEMU, a checksum of all that follows, the length of a text, the
 * text, and then the memories. The text is JSON and holds the version of this
 * format, the machine, the program, a note, every single value and the list of memories.
 */
const FORMAT = 1; // to be raised with every change of what is kept
const MAGIC = new TextEncoder().encode('PEMU');
const START = 12; // of the text

/** A moment that cannot be loaded. The message is meant for the person who picked it. */
export class MomentError extends Error {}
const damaged = () => new MomentError('This saved moment is damaged, so it cannot be loaded.');

const bytesOf = ({ buffer, byteOffset, byteLength }) => new Uint8Array(buffer, byteOffset, byteLength);
const memoriesOf = (moment) => Object.entries(moment).filter(([, value]) => ArrayBuffer.isView(value)).map(([key, value]) => [key, bytesOf(value)]);
const listOf = (memories) => JSON.stringify(memories.map(([key, bytes]) => [key, bytes.length]));

/** `note` is anything that can be JSON, and comes back from `about`. */
export function pack(machine, program, moment, note = null) {
  const memories = memoriesOf(moment);
  const values = Object.fromEntries(Object.entries(moment).filter(([, value]) => !ArrayBuffer.isView(value)));
  const text = new TextEncoder().encode(JSON.stringify({ format: FORMAT, machine, program, note, values, memories: listOf(memories) }));
  const out = new Uint8Array(START + text.length + memories.reduce((sum, [, bytes]) => sum + bytes.length, 0));
  const view = new DataView(out.buffer);
  out.set(MAGIC);
  view.setUint32(8, text.length, true);
  out.set(text, START);
  let at = START + text.length;
  for (const [, bytes] of memories) { out.set(bytes, at); at += bytes.length; }
  view.setUint32(4, crc32(out.subarray(8)), true);
  return out;
}

/** The text at the beginning, and where it ends. */
function read(bytes) {
  if (bytes.length < START || MAGIC.some((byte, i) => bytes[i] !== byte)) throw new MomentError('This file is not a saved moment of this page.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4, true) !== crc32(bytes.subarray(8))) throw damaged();
  const end = START + view.getUint32(8, true);
  const text = JSON.parse(new TextDecoder().decode(bytes.subarray(START, end)));
  if (text.format !== FORMAT) throw new MomentError('This moment was saved by another version of this page, so it cannot be loaded.');
  return { text, end };
}
export const isMoment = (bytes) => MAGIC.every((byte, i) => bytes[i] === byte);
/** What the moment belongs to. */
export function about(bytes) {
  const { machine, program, note } = read(bytes).text;
  return { machine, program, note };
}

/** The moment in the bytes. `now` is any moment of the machine that will load it, to compare the shape with. */
export function unpack(bytes, machine, program, now) {
  const { text, end } = read(bytes);
  if (text.machine !== machine || text.program !== program) throw new MomentError('This saved moment belongs to another program.');

  const wanted = memoriesOf(now);
  const values = Object.keys(now).filter((key) => !ArrayBuffer.isView(now[key]));
  if (text.memories !== listOf(wanted)) throw new MomentError('This moment was saved with other settings of the machine, so it cannot be loaded.');
  const whole = values.every((key) => typeof text.values[key] === typeof now[key] && (typeof now[key] !== 'number' || Number.isInteger(text.values[key])))
    && bytes.length === end + wanted.reduce((sum, [, part]) => sum + part.length, 0);
  if (!whole) throw damaged();

  const moment = {};
  for (const key of values) moment[key] = text.values[key];
  let at = end;
  for (const [key, part] of wanted) {
    moment[key] = new now[key].constructor(bytes.slice(at, at + part.length).buffer);
    at += part.length;
  }
  return moment;
}
