// A second CHIP-8, written from the descriptions alone and as plainly as
// possible, to compare the real one with. The rows of the picture are whole
// numbers of 128 bits, one row for each plane, and the opcodes are matched as text.

const ROW = (1n << 128n) - 1n;
const digits = (n, length = 4) => n.toString(16).padStart(length, '0');
const twice = (bits, length) => { let out = 0n; for (let i = length - 1; i >= 0; i--) out = out << 2n | (bits >> BigInt(i) & 1n ? 3n : 0n); return out; };

export class Reference {
  constructor(image, machine, planesLevel) {
    this.ram = Array.from(image);
    this.kind = machine;
    this.level = planesLevel; // 0, 1 or 2
    this.regs = Array(16).fill(0);
    this.rows = [Array(64).fill(0n), Array(64).fill(0n)];
    Object.assign(this, { pc: 0x200, index: 0, calls: [], dt: 0, st: 0, pitch: 64, planes: [0], big: false, keys: [], saved: Array(16).fill(0), tune: Array(16).fill(0xf0), bad: false });
  }
  at(a) { return this.ram[a % this.ram.length]; }
  put(a, value) { this.ram[a % this.ram.length] = value; }
  skip(yes) { if (yes) this.pc += this.kind === 'xochip' && this.at(this.pc) === 0xf0 && this.at(this.pc + 1) === 0 ? 4 : 2; }

  /** One instruction; `random` is what a random number would be. False if it is not one for this machine. */
  step(random) {
    const before = this.pc;
    const op = digits(this.at(before) * 256 + this.at(before + 1));
    const [x, y, n] = [1, 2, 3].map((i) => parseInt(op[i], 16));
    const nn = parseInt(op.slice(2), 16), nnn = parseInt(op.slice(1), 16);
    const R = this.regs, hp = this.kind === 'hp48', supers = hp || this.kind === 'superchip', vip = this.kind === 'chip8', xo = this.kind === 'xochip';
    this.pc += 2;
    const table = [
      ['00e0', 0, () => { for (const p of this.planes) this.rows[p] = Array(64).fill(0n); }],
      ['00ee', 0, () => { this.pc = this.calls.pop(); }],
      ['00c.', 1, () => this.move((rows) => { const by = n * (this.big || hp ? 1 : 2); return rows.map((_, i) => (i >= by ? rows[i - by] : 0n)); })],
      ['00d.', 2, () => this.move((rows) => { const by = n * (this.big ? 1 : 2); return rows.map((_, i) => rows[i + by] ?? 0n); })],
      ['00fb', 1, () => this.move((rows) => rows.map((r) => r >> (this.big || hp ? 4n : 8n)))],
      ['00fc', 1, () => this.move((rows) => rows.map((r) => r << (this.big || hp ? 4n : 8n) & ROW))],
      ['00f[ef]', 1, () => { this.big = op === '00ff'; if (!hp) this.rows = [Array(64).fill(0n), Array(64).fill(0n)]; }],
      ['1...', 0, () => { this.pc = nnn; }],
      ['2...', 0, () => { this.calls.push(this.pc); this.pc = nnn; }],
      ['3...', 0, () => this.skip(R[x] === nn)],
      ['4...', 0, () => this.skip(R[x] !== nn)],
      ['5..0', 0, () => this.skip(R[x] === R[y])],
      ['9..0', 0, () => this.skip(R[x] !== R[y])],
      ['5..2', 2, () => this.between(x, y).forEach((r, i) => this.put(this.index + i, R[r]))],
      ['5..3', 2, () => this.between(x, y).forEach((r, i) => { R[r] = this.at(this.index + i); })],
      ['6...', 0, () => { R[x] = nn; }],
      ['7...', 0, () => { R[x] = (R[x] + nn) % 256; }],
      ['8..0', 0, () => { R[x] = R[y]; }],
      ['8..1', 0, () => { R[x] |= R[y]; if (vip) R[15] = 0; }],
      ['8..2', 0, () => { R[x] &= R[y]; if (vip) R[15] = 0; }],
      ['8..3', 0, () => { R[x] ^= R[y]; if (vip) R[15] = 0; }],
      ['8..4', 0, () => { const sum = R[x] + R[y]; R[x] = sum % 256; R[15] = Number(sum >= 256); }],
      ['8..5', 0, () => { const d = R[x] - R[y]; R[x] = (d + 256) % 256; R[15] = Number(d >= 0); }],
      ['8..7', 0, () => { const d = R[y] - R[x]; R[x] = (d + 256) % 256; R[15] = Number(d >= 0); }],
      ['8..6', 0, () => { const from = R[supers ? x : y]; R[x] = Math.floor(from / 2); R[15] = from % 2; }],
      ['8..e', 0, () => { const from = R[supers ? x : y]; R[x] = from * 2 % 256; R[15] = Number(from >= 128); }],
      ['a...', 0, () => { this.index = nnn; }],
      ['b...', 0, () => { this.pc = nnn + R[supers ? x : 0]; }],
      ['c...', 0, () => { R[x] = random & nn; }],
      ['d...', 0, () => this.sprite(R[x], R[y], n)],
      ['e.9e', 0, () => this.skip(this.keys.includes(R[x] % 16))],
      ['e.a1', 0, () => this.skip(!this.keys.includes(R[x] % 16))],
      ['f000', 2, () => { this.index = this.at(this.pc) * 256 + this.at(this.pc + 1); this.pc += 2; }],
      ['f.01', 2, () => { this.planes = [0, 1].filter((p) => x >> p & 1); }],
      ['f002', 2, () => { this.tune = this.tune.map((_, i) => this.at(this.index + i)); }],
      ['f.3a', 2, () => { this.pitch = R[x]; }],
      ['f.07', 0, () => { R[x] = this.dt; }],
      ['f.15', 0, () => { this.dt = R[x]; }],
      ['f.18', 0, () => { this.st = R[x]; }],
      ['f.1e', 0, () => { this.index = (this.index + R[x]) % 65536; }],
      ['f.29', 0, () => { this.index = R[x] % 16 * 5; }],
      ['f.30', 1, () => { this.index = 80 + R[x] % 16 * 10; }],
      ['f.33', 0, () => [...String(R[x]).padStart(3, '0')].forEach((d, i) => this.put(this.index + i, Number(d)))],
      ['f.55', 0, () => { this.between(0, x).forEach((r, i) => this.put(this.index + i, R[r])); if (!supers) this.index = (this.index + x + 1) % 65536; }],
      ['f.65', 0, () => { this.between(0, x).forEach((r, i) => { R[r] = this.at(this.index + i); }); if (!supers) this.index = (this.index + x + 1) % 65536; }],
      [xo ? 'f.75' : 'f[0-7]75', 1, () => { for (let r = 0; r <= x; r++) this.saved[r] = R[r]; }],
      [xo ? 'f.85' : 'f[0-7]85', 1, () => { for (let r = 0; r <= x; r++) R[r] = this.saved[r]; }],
    ];
    const entry = table.find(([shape, level]) => level <= this.level && new RegExp(`^${shape}$`).test(op));
    if (!entry) { this.pc = before; return false; }
    entry[2]();
    return true;
  }
  between(a, b) { const list = []; for (let r = Math.min(a, b); r <= Math.max(a, b); r++) list.push(r); return a > b ? list.reverse() : list; }
  move(change) { for (const p of this.planes) this.rows[p] = change(this.rows[p]); }

  sprite(px, py, n) {
    const hp = this.kind === 'hp48', wide = this.big ? 128 : 64, high = wide / 2;
    const full = n === 0 && this.level > 0;
    const across = full && !(hp && !this.big) ? 16 : 8, tall = full ? 16 : n;
    px %= wide; py %= high;
    let place = this.index, rowsHit = 0, below = 0;
    for (const p of this.planes) for (let r = 0; r < tall; r++) {
      let bits = 0n;
      for (let b = 0; b < across / 8; b++) bits = bits << 8n | BigInt(this.at(place++));
      // The row stands at the left of a picture twice as wide, and moves right.
      let line = bits << BigInt(2 * wide - across - px);
      const over = line & (1n << BigInt(wide)) - 1n;
      line >>= BigInt(wide);
      if (this.kind === 'xochip') line |= over;
      let row = py + r;
      if (row >= high) { if (this.kind !== 'xochip') { below++; continue; } row -= high; }
      const dots = this.big ? line : twice(line, 64);
      const targets = this.big ? [row] : [row * 2, row * 2 + 1];
      if (this.rows[p][targets[0]] & dots) rowsHit++;
      for (const t of targets) this.rows[p][t] ^= dots;
    }
    this.regs[15] = hp && this.big ? rowsHit + below : Number(rowsHit > 0);
  }
}
