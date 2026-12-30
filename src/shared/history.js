/**
 * Lets a machine go back in time.
 *
 * A machine does the same again when it starts from the same moment with the
 * same wishes. So it is enough to keep a moment now and then and the wishes of
 * every frame. To go back, the machine is put into the last moment before the
 * goal and runs from there.
 *
 * The machine has: `time` in steps, `frame`, `atFrameStart`, `wish`, `step()`,
 * `save()` and `load(moment)`. Its wish is only looked at when a frame begins.
 */
export class History {
  constructor(machine, { every = 60, keep = 36000 } = {}) {
    Object.assign(this, { machine, every, keep });
    this.moments = []; // { time, frame, moment }, in order
    this.wishes = new Map(); // by frame
    this.mark();
  }

  /** How many frames it can go back. */
  get frames() { return this.machine.frame - this.moments[0].frame; }

  /** Goes on by one step. What had come after this moment before is forgotten. */
  step(wish) {
    const { machine } = this;
    if (machine.atFrameStart) {
      this.wishes.set(machine.frame, wish);
      if (machine.frame >= this.moments.at(-1).frame + this.every) this.mark();
      machine.wish = wish;
    }
    machine.step();
  }
  /** Goes on to the end of the frame, or until the question is answered with yes. Tells which. */
  runFrame(wish, question = null) {
    do {
      this.step(wish);
      if (question?.()) return true;
    } while (!this.machine.atFrameStart);
    return false;
  }

  /** Keeps this moment. Needed after every change to the machine that it did not make itself. */
  mark() {
    const { machine, moments } = this;
    moments.push({ time: machine.time, frame: machine.frame, moment: machine.save() });
    while (moments.length > 1 && moments[1].frame <= machine.frame - this.keep) moments.shift();
    for (const frame of this.wishes.keys()) if (frame < moments[0].frame) this.wishes.delete(frame); else break;
  }

  /** Goes back by some frames, or as far as it can. False if there is nothing before this moment. */
  back(frames) {
    const { machine } = this;
    const goal = Math.max(this.moments[0].frame, machine.frame - frames);
    const now = machine.time;
    this.replay((kept) => kept.frame <= goal && (kept.frame < goal || this.isFrameStart(kept)), () => machine.frame < goal || !machine.atFrameStart);
    this.forget();
    return machine.time < now;
  }
  stepBack() {
    if (this.machine.time <= this.moments[0].time) return false;
    this.goTo(this.machine.time - 1);
    return true;
  }
  goTo(time) {
    this.replay((kept) => kept.time <= time, () => this.machine.time < time);
    this.forget();
  }

  /** Goes to the last moment before this one for which the question is answered with yes. If there is none, nothing changes. */
  findBack(question) {
    const { machine, moments } = this;
    const now = machine.save();
    let end = machine.time;
    for (let at = moments.length - 1; at >= 0; at--) {
      if (moments[at].time >= end) continue;
      machine.load(moments[at].moment);
      let found = -1;
      while (machine.time < end) {
        if (question()) found = machine.time;
        this.again();
      }
      if (found >= 0) { this.goTo(found); return true; }
      end = moments[at].time;
    }
    machine.load(now);
    return false;
  }

  isFrameStart({ moment }) { return moment.left === undefined || moment.left === 0; }
  replay(fits, goesOn) {
    const start = this.moments.findLast(fits) ?? this.moments[0];
    this.machine.load(start.moment);
    while (goesOn()) this.again();
  }
  /** One step as it was done before. */
  again() {
    const { machine } = this;
    if (machine.atFrameStart) machine.wish = this.wishes.get(machine.frame);
    machine.step();
  }
  /** Drops all that lies after this moment. */
  forget() {
    const { moments, machine } = this;
    while (moments.length > 1 && moments.at(-1).time > machine.time) moments.pop();
    for (const frame of [...this.wishes.keys()].reverse()) if (frame > machine.frame) this.wishes.delete(frame); else break;
  }
}
