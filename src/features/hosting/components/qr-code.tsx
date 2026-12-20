import { useMemo } from "react";

/**
 * Minimal QR encoder (byte mode, error level M, versions 1-10) so the
 * publish-success panel can show a scannable code without a dependency
 * or an external QR service. Mask 0 is always used; format bits say so.
 */

// version -> [ec codewords per block, data codewords per block groups]
const EC_TABLE: Record<number, [number, Array<number>]> = {
  1: [10, [16]],
  2: [16, [28]],
  3: [26, [44]],
  4: [18, [32, 32]],
  5: [24, [43, 43]],
  6: [16, [27, 27, 27, 27]],
  7: [18, [31, 31, 31, 31]],
  8: [22, [38, 38, 39, 39]],
  9: [22, [36, 36, 36, 37, 37]],
  10: [26, [43, 43, 43, 43, 44]],
};
const ALIGN: Record<number, Array<number>> = {
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
};
const REMAINDER: Record<number, number> = {
  1: 0,
  2: 7,
  3: 7,
  4: 7,
  5: 7,
  6: 7,
  7: 0,
  8: 0,
  9: 0,
  10: 0,
};

// GF(256) tables for Reed-Solomon.
const EXP = new Array<number>(512);
const LOG = new Array<number>(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}
function gfMul(a: number, b: number): number {
  return a && b ? EXP[LOG[a] + LOG[b]] : 0;
}
function rsGenerator(degree: number): Array<number> {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array<number>(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= gfMul(poly[j], EXP[i]);
      next[j + 1] ^= poly[j];
    }
    poly = next;
  }
  return poly;
}
function rsRemainder(data: Array<number>, degree: number): Array<number> {
  const gen = rsGenerator(degree);
  const result = new Array<number>(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ (result.shift() ?? 0);
    result.push(0);
    for (let i = 0; i < degree; i++) {
      result[i] ^= gfMul(gen[degree - 1 - i] ?? 0, factor);
    }
  }
  return result;
}

function encodeData(bytes: Uint8Array, version: number): Array<number> {
  const [, groups] = EC_TABLE[version];
  const capacity = groups.reduce((a, b) => a + b, 0);
  const bits: Array<number> = [];
  const push = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >> i) & 1);
  };
  push(0b0100, 4); // byte mode
  push(bytes.length, version >= 10 ? 16 : 8);
  for (const b of bytes) push(b, 8);
  const capacityBits = capacity * 8;
  push(0, Math.min(4, capacityBits - bits.length));
  while (bits.length % 8) bits.push(0);
  const pads = [0xec, 0x11];
  for (let i = 0; bits.length < capacityBits; i++) push(pads[i % 2], 8);
  const codewords: Array<number> = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | (bits[i + j] ?? 0);
    codewords.push(byte);
  }
  return codewords;
}

function interleave(data: Array<number>, version: number): Array<number> {
  const [ecLen, groups] = EC_TABLE[version];
  const blocks: Array<Array<number>> = [];
  const ecs: Array<Array<number>> = [];
  let offset = 0;
  for (const size of groups) {
    const block = data.slice(offset, offset + size);
    offset += size;
    blocks.push(block);
    ecs.push(rsRemainder(block, ecLen));
  }
  const out: Array<number> = [];
  const maxData = Math.max(...groups);
  for (let i = 0; i < maxData; i++) {
    for (const block of blocks) if (i < block.length) out.push(block[i]);
  }
  for (let i = 0; i < ecLen; i++) {
    for (const ec of ecs) out.push(ec[i]);
  }
  return out;
}

function buildMatrix(value: string): Array<Array<boolean>> | null {
  const bytes = new TextEncoder().encode(value);
  let version = 0;
  for (let v = 1; v <= 10; v++) {
    const [, groups] = EC_TABLE[v];
    const capacity = groups.reduce((a, b) => a + b, 0);
    const header = v >= 10 ? 3 : 2;
    if (bytes.length <= capacity - header) {
      version = v;
      break;
    }
  }
  if (!version) return null;
  const size = version * 4 + 17;
  const modules: Array<Array<boolean | null>> = Array.from(
    { length: size },
    () => new Array<boolean | null>(size).fill(null),
  );
  const set = (x: number, y: number, dark: boolean) => {
    if (x >= 0 && x < size && y >= 0 && y < size) modules[y][x] = dark;
  };
  const finder = (cx: number, cy: number) => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, dist !== 2 && dist !== 4);
      }
    }
  };
  finder(3, 3);
  finder(size - 4, 3);
  finder(3, size - 4);
  // Timing patterns.
  for (let i = 8; i < size - 8; i++) {
    set(i, 6, i % 2 === 0);
    set(6, i, i % 2 === 0);
  }
  // Alignment patterns.
  const centers = ALIGN[version] ?? [];
  for (const cy of centers) {
    for (const cx of centers) {
      const nearFinder =
        (cx === centers[0] && cy === centers[0]) ||
        (cx === centers[0] && cy === centers[centers.length - 1]) ||
        (cx === centers[centers.length - 1] && cy === centers[0]);
      if (nearFinder) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    }
  }
  // Reserve format info areas + dark module.
  for (let i = 0; i < 9; i++) {
    if (modules[8][i] === null) set(i, 8, false);
    if (modules[i][8] === null) set(8, i, false);
  }
  for (let i = 0; i < 8; i++) {
    set(size - 1 - i, 8, false);
    set(8, size - 1 - i, false);
  }
  set(8, size - 8, true);
  // Version info for V7+.
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) {
      rem = (rem << 1) ^ ((rem >> 11) * 0x1f25);
    }
    const bits = (version << 12) | (rem & 0xfff);
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >> i) & 1) === 1;
      set(Math.floor(i / 3), size - 11 + (i % 3), dark);
      set(size - 11 + (i % 3), Math.floor(i / 3), dark);
    }
  }
  // Data placement (mask 0: flip when (x+y) even).
  const codewords = interleave(encodeData(bytes, version), version);
  const bits: Array<number> = [];
  for (const cw of codewords) {
    for (let i = 7; i >= 0; i--) bits.push((cw >> i) & 1);
  }
  for (let i = 0; i < (REMAINDER[version] ?? 0); i++) bits.push(0);
  let bitIndex = 0;
  let upward = true;
  for (let x = size - 1; x > 0; x -= 2) {
    if (x === 6) x = 5;
    for (let i = 0; i < size; i++) {
      const y = upward ? size - 1 - i : i;
      for (const dx of [0, -1]) {
        const px = x + dx;
        if (modules[y][px] === null) {
          let dark = (bits[bitIndex++] ?? 0) === 1;
          if ((px + y) % 2 === 0) dark = !dark;
          modules[y][px] = dark;
        }
      }
    }
    upward = !upward;
  }
  // Format info: level M (00) + mask 0 (000), BCH + mask 0x5412.
  const data5 = 0b00000;
  let rem = data5;
  for (let i = 0; i < 10; i++) {
    rem = (rem << 1) ^ ((rem >> 9) * 0x537);
  }
  const format = ((data5 << 10) | (rem & 0x3ff)) ^ 0x5412;
  const formatBit = (i: number) => ((format >> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) set(8, i, formatBit(i));
  set(8, 7, formatBit(6));
  set(8, 8, formatBit(7));
  set(7, 8, formatBit(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, formatBit(i));
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, formatBit(i));
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, formatBit(i));
  set(8, size - 8, true);
  return modules.map((row) => row.map((cell) => cell === true));
}

export function QrCode({
  value,
  size = 104,
}: {
  value: string;
  size?: number;
}) {
  const matrix = useMemo(() => buildMatrix(value), [value]);
  if (!matrix) return null;
  const count = matrix.length;
  const quiet = 2;
  const total = count + quiet * 2;
  const rects: Array<string> = [];
  matrix.forEach((row, y) => {
    row.forEach((dark, x) => {
      if (dark) rects.push(`M${x + quiet} ${y + quiet}h1v1h-1z`);
    });
  });
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${total} ${total}`}
      role="img"
      aria-label={value}
      className="hosting-qr"
    >
      <rect width={total} height={total} fill="#fff" />
      <path d={rects.join("")} fill="#1c1917" />
    </svg>
  );
}
