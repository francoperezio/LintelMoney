// A QR code encoder: byte mode, error correction level M, versions 1 to 10 (up to 213 bytes, a Cardano address fits).
// Pure and dependency-free; follows ISO/IEC 18004 as Nayuki's reference encoder does.
// ponytail: versions 1–10 and level M only; extend the block table when longer text needs encoding.

/** [ec codewords per block, blocks in group 1, data per block in group 1, blocks in group 2] (group 2 holds one more data codeword). Index: version − 1. */
const BLOCKS: [number, number, number, number][] = [
  [10, 1, 16, 0], [16, 1, 28, 0], [26, 1, 44, 0], [18, 2, 32, 0], [24, 2, 43, 0],
  [16, 4, 27, 0], [18, 4, 31, 0], [22, 2, 38, 2], [22, 3, 36, 2], [26, 4, 43, 1],
];
const ALIGN: number[][] = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const M_BITS = 0; // level M in the format info

const dataCapacity = (v: number) => { const [, b1, d1, b2] = BLOCKS[v - 1]; return b1 * d1 + b2 * (d1 + 1); };

// GF(256) with the QR polynomial 0x11D.
function mul(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; }
  return z & 0xff;
}
export function divisor(degree: number): number[] {
  const r = new Array<number>(degree).fill(0); r[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) { r[j] = mul(r[j], root); if (j + 1 < degree) r[j] ^= r[j + 1]; }
    root = mul(root, 2);
  }
  return r;
}
export function remainder(data: number[], div: number[]): number[] {
  const r = new Array<number>(div.length).fill(0);
  for (const b of data) {
    const f = b ^ r.shift()!; r.push(0);
    div.forEach((d, i) => { r[i] ^= mul(d, f); });
  }
  return r;
}

/** The codewords for `bytes` at `version`: data with padding, split in blocks, error correction added, interleaved. */
function codewords(bytes: Uint8Array, version: number): number[] {
  const bits: number[] = [];
  const put = (val: number, len: number) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(4, 4); put(bytes.length, version < 10 ? 8 : 16);
  bytes.forEach((b) => put(b, 8));
  const cap = dataCapacity(version) * 8;
  put(0, Math.min(4, cap - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  const [ec, b1, d1, b2] = BLOCKS[version - 1], div = divisor(ec);
  const blocks: number[][] = [], ecs: number[][] = [];
  for (let i = 0, k = 0; i < b1 + b2; i++) {
    const len = d1 + (i < b1 ? 0 : 1), block = data.slice(k, k + len); k += len;
    blocks.push(block); ecs.push(remainder(block, div));
  }
  const out: number[] = [];
  for (let i = 0; i <= d1; i++) blocks.forEach((b) => { if (i < b.length) out.push(b[i]); });
  for (let i = 0; i < ec; i++) ecs.forEach((e) => out.push(e[i]));
  return out;
}

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0, (_, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

const bch = (data: number, poly: number, polyBits: number) => {
  let r = data << (polyBits - 1);
  for (let i = 31; i >= polyBits - 1; i--) if ((r >>> i) & 1) r ^= poly << (i - polyBits + 1);
  return (data << (polyBits - 1)) | r;
};
/** The 15 format bits for level M and `mask`. */
export const formatBits = (mask: number) => bch((M_BITS << 3) | mask, 0x537, 11) ^ 0x5412;

function draw(version: number, cw: number[], mask: number): boolean[][] {
  const n = version * 4 + 17;
  const dark: boolean[][] = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
  const fixed: boolean[][] = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
  const set = (x: number, y: number, on: boolean) => { dark[y][x] = on; fixed[y][x] = true; };
  for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
      if (x >= 0 && x < n && y >= 0 && y < n) set(x, y, d !== 2 && d !== 4);
    }
  }
  const al = ALIGN[version - 1], last = al.length - 1;
  al.forEach((ay, i) => al.forEach((ax, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  // Format info (reserved now, written last), the dark module, and version info from version 7.
  const format = (bits: number) => {
    const b = (i: number) => ((bits >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, b(i));
    set(8, 7, b(6)); set(8, 8, b(7)); set(7, 8, b(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, b(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, b(i));
    for (let i = 8; i < 15; i++) set(8, n - 15 + i, b(i));
    set(8, n - 8, true);
  };
  format(0);
  if (version >= 7) {
    const bits = bch(version, 0x1f25, 13);
    for (let i = 0; i < 18; i++) {
      const on = ((bits >>> i) & 1) === 1, a = n - 11 + (i % 3), b = Math.floor(i / 3);
      set(a, b, on); set(b, a, on);
    }
  }
  // Data in the zigzag, two columns at a time from the bottom right, skipping the timing column.
  let i = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < n; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j, up = ((right + 1) & 2) === 0, y = up ? n - 1 - vert : vert;
      if (fixed[y][x]) continue;
      const bit = i < cw.length * 8 && ((cw[i >>> 3] >>> (7 - (i & 7))) & 1) === 1; i++;
      dark[y][x] = bit !== MASKS[mask](x, y);
    }
  }
  format(formatBits(mask));
  return dark;
}

/** The ISO penalty: runs, 2×2 boxes, finder-like patterns and dark balance. Lower reads better. */
export function penalty(m: boolean[][]): number {
  const n = m.length;
  let score = 0, darkCount = 0;
  const lines = [...m, ...m.map((_, x) => m.map((row) => row[x]))];
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= n; i++) {
      if (i < n && line[i] === line[i - 1]) run++;
      else { if (run >= 5) score += run - 2; run = 1; }
    }
    const s = line.map((d) => (d ? "1" : "0")).join("");
    for (const p of ["10111010000", "00001011101"]) for (let k = s.indexOf(p); k >= 0; k = s.indexOf(p, k + 1)) score += 40;
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (m[y][x]) darkCount++;
    if (x < n - 1 && y < n - 1 && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) score += 3;
  }
  const total = n * n;
  return score + (Math.ceil(Math.abs(darkCount * 20 - total * 10) / total) - 1) * 10;
}

/** The QR of `text` as rows of dark modules (true), no quiet zone. Throws past 213 bytes. */
export function qr(text: string, mask?: number): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  let version = 1;
  while (version <= 10 && 4 + (version < 10 ? 8 : 16) + bytes.length * 8 > dataCapacity(version) * 8) version++;
  if (version > 10) throw new Error("Too long for a QR code here");
  const cw = codewords(bytes, version);
  if (mask !== undefined) return draw(version, cw, mask);
  let best: boolean[][] = [], score = Infinity;
  for (let k = 0; k < 8; k++) { const m = draw(version, cw, k), p = penalty(m); if (p < score) { best = m; score = p; } }
  return best;
}
