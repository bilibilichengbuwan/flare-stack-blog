/**
 * Minimal GIF89a encoder: median-cut quantization to a 256-color
 * palette per frame + LZW. Enough for the GIF maker and flash card;
 * no worker, no dependency. Frames are RGBA ImageData of equal size.
 */

interface Frame {
  data: Uint8ClampedArray;
  delayCs: number;
}

function medianCutPalette(
  pixels: Uint8ClampedArray,
  maxColors: number,
): Array<[number, number, number]> {
  // Sample at most ~60k pixels for speed.
  const total = pixels.length / 4;
  const step = Math.max(1, Math.floor(total / 60000));
  type Box = Array<[number, number, number]>;
  const all: Box = [];
  for (let i = 0; i < total; i += step) {
    const o = i * 4;
    all.push([pixels[o], pixels[o + 1], pixels[o + 2]]);
  }
  let boxes: Array<Box> = [all];
  while (boxes.length < maxColors) {
    // Split the box with the widest channel range.
    let splitIdx = -1;
    let splitChannel = 0;
    let widest = 0;
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      if (box.length < 2) continue;
      for (let c = 0; c < 3; c++) {
        let min = 255;
        let max = 0;
        for (const p of box) {
          if (p[c] < min) min = p[c];
          if (p[c] > max) max = p[c];
        }
        if (max - min > widest) {
          widest = max - min;
          splitIdx = i;
          splitChannel = c;
        }
      }
    }
    if (splitIdx < 0 || widest === 0) break;
    const box = boxes[splitIdx].sort(
      (a, b) => a[splitChannel] - b[splitChannel],
    );
    const mid = Math.floor(box.length / 2);
    boxes.splice(splitIdx, 1, box.slice(0, mid), box.slice(mid));
  }
  return boxes.map((box) => {
    let r = 0;
    let g = 0;
    let b = 0;
    for (const p of box) {
      r += p[0];
      g += p[1];
      b += p[2];
    }
    const n = Math.max(1, box.length);
    return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
  });
}

function mapToPalette(
  pixels: Uint8ClampedArray,
  palette: Array<[number, number, number]>,
): Uint8Array {
  const total = pixels.length / 4;
  const indices = new Uint8Array(total);
  const cache = new Map<number, number>();
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    const key = (pixels[o] << 16) | (pixels[o + 1] << 8) | pixels[o + 2];
    let idx = cache.get(key);
    if (idx === undefined) {
      let best = 0;
      let bestDist = Infinity;
      for (let j = 0; j < palette.length; j++) {
        const dr = pixels[o] - palette[j][0];
        const dg = pixels[o + 1] - palette[j][1];
        const db = pixels[o + 2] - palette[j][2];
        const dist = dr * dr + dg * dg + db * db;
        if (dist < bestDist) {
          bestDist = dist;
          best = j;
          if (dist === 0) break;
        }
      }
      idx = best;
      if (cache.size < 1 << 18) cache.set(key, idx);
    }
    indices[i] = idx;
  }
  return indices;
}

function lzwEncode(indices: Uint8Array, minCodeSize: number): Array<number> {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  let dict = new Map<string, number>();
  const out: Array<number> = [];
  let bitBuffer = 0;
  let bitCount = 0;
  const emit = (code: number) => {
    bitBuffer |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      out.push(bitBuffer & 0xff);
      bitBuffer >>= 8;
      bitCount -= 8;
    }
  };
  emit(clearCode);
  let prefix = String.fromCharCode(indices[0]);
  for (let i = 1; i < indices.length; i++) {
    const k = String.fromCharCode(indices[i]);
    const joined = prefix + k;
    if (dict.has(joined)) {
      prefix = joined;
      continue;
    }
    emit(
      prefix.length === 1 ? prefix.charCodeAt(0) : (dict.get(prefix) as number),
    );
    if (nextCode < 4096) {
      dict.set(joined, nextCode);
      nextCode++;
      if (nextCode > 1 << codeSize && codeSize < 12) codeSize++;
    } else {
      emit(clearCode);
      dict = new Map();
      codeSize = minCodeSize + 1;
      nextCode = eoiCode + 1;
    }
    prefix = k;
  }
  emit(
    prefix.length === 1 ? prefix.charCodeAt(0) : (dict.get(prefix) as number),
  );
  emit(eoiCode);
  if (bitCount > 0) out.push(bitBuffer & 0xff);
  return out;
}

export function encodeGif(
  width: number,
  height: number,
  frames: Array<Frame>,
): Blob {
  const bytes: Array<number> = [];
  const pushStr = (s: string) => {
    for (let i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i));
  };
  const push16 = (v: number) => {
    bytes.push(v & 0xff, (v >> 8) & 0xff);
  };
  pushStr("GIF89a");
  push16(width);
  push16(height);
  bytes.push(0x70, 0, 0); // no global palette
  // NETSCAPE2.0 loop forever
  bytes.push(0x21, 0xff, 11);
  pushStr("NETSCAPE2.0");
  bytes.push(3, 1, 0, 0, 0);
  for (const frame of frames) {
    const palette = medianCutPalette(frame.data, 256);
    while (palette.length < 256) palette.push([0, 0, 0]);
    // Graphic control extension
    bytes.push(0x21, 0xf9, 4, 0);
    push16(Math.max(2, frame.delayCs));
    bytes.push(0, 0);
    // Image descriptor with local palette
    bytes.push(0x2c);
    push16(0);
    push16(0);
    push16(width);
    push16(height);
    bytes.push(0x87); // local color table, 256 entries
    for (const [r, g, b] of palette) bytes.push(r, g, b);
    const indices = mapToPalette(frame.data, palette);
    const encoded = lzwEncode(indices, 8);
    bytes.push(8);
    for (let i = 0; i < encoded.length; i += 255) {
      const chunk = encoded.slice(i, i + 255);
      bytes.push(chunk.length, ...chunk);
    }
    bytes.push(0);
  }
  bytes.push(0x3b);
  return new Blob([new Uint8Array(bytes)], { type: "image/gif" });
}
