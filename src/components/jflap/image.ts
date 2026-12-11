"use client";

import { canvasSvg, saveBytes } from "@/lib/platform";

export type ImageFormat = "jpg" | "png" | "gif" | "bmp";

/** "Save Graph as …": rasterizes the drawing on screen. */
export async function saveImage(format: ImageFormat, name: string) {
  const svg = canvasSvg();
  if (!svg) return;
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg.content], { type: "image/svg+xml" }));
  try {
    img.src = url;
    await img.decode();
  } finally {
    URL.revokeObjectURL(url);
  }
  const scale = format === "png" || format === "jpg" ? 2 : 1;
  const c = document.createElement("canvas");
  c.width = svg.width * scale;
  c.height = svg.height * scale;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  let bytes: Uint8Array;
  if (format === "png" || format === "jpg") {
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, format === "png" ? "image/png" : "image/jpeg", 0.95));
    bytes = new Uint8Array(await blob!.arrayBuffer());
  } else {
    const { data } = g.getImageData(0, 0, c.width, c.height);
    bytes = (format === "bmp" ? bmp : gif)(data, c.width, c.height);
  }
  await saveBytes(name, format, bytes, `image/${format === "jpg" ? "jpeg" : format}`);
}

/** 24-bit BMP */
export function bmp(px: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const row = Math.ceil((w * 3) / 4) * 4;
  const out = new Uint8Array(54 + row * h);
  const v = new DataView(out.buffer);
  out.set([0x42, 0x4d]);
  v.setUint32(2, out.length, true);
  v.setUint32(10, 54, true);
  v.setUint32(14, 40, true);
  v.setInt32(18, w, true);
  v.setInt32(22, h, true);
  v.setUint16(26, 1, true);
  v.setUint16(28, 24, true);
  v.setUint32(34, row * h, true);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      out.set([px[i + 2], px[i + 1], px[i]], 54 + (h - 1 - y) * row + x * 3);
    }
  return out;
}

/** GIF with a fixed 6×6×6 colour cube */
export function gif(px: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const out: number[] = [...new TextEncoder().encode("GIF89a"), w & 255, w >> 8, h & 255, h >> 8, 0xf7, 0, 0];
  for (let i = 0; i < 256; i++) {
    const c = i < 216 ? [Math.floor(i / 36), Math.floor(i / 6) % 6, i % 6].map((x) => x * 51) : [0, 0, 0];
    out.push(...c);
  }
  out.push(0x2c, 0, 0, 0, 0, w & 255, w >> 8, h & 255, h >> 8, 0, 8);

  // LZW
  const data: number[] = [];
  let acc = 0;
  let bits = 0;
  let size = 9;
  const emit = (code: number) => {
    acc |= code << bits;
    bits += size;
    while (bits >= 8) {
      data.push(acc & 255);
      acc >>>= 8;
      bits -= 8;
    }
  };
  let dict = new Map<number, number>();
  let next = 258;
  emit(256);
  let cur = -1;
  for (let i = 0; i < w * h; i++) {
    const q = (v: number) => Math.round(px[i * 4 + v] / 51);
    const c = q(0) * 36 + q(1) * 6 + q(2);
    if (cur < 0) {
      cur = c;
      continue;
    }
    const key = cur * 256 + c;
    const known = dict.get(key);
    if (known !== undefined) {
      cur = known;
      continue;
    }
    emit(cur);
    if (next < 4096) {
      dict.set(key, next);
      if (next++ === 1 << size && size < 12) size++;
    } else {
      emit(256);
      dict = new Map();
      next = 258;
      size = 9;
    }
    cur = c;
  }
  emit(cur);
  emit(257);
  if (bits) data.push(acc & 255);
  for (let i = 0; i < data.length; i += 255) {
    const block = data.slice(i, i + 255);
    out.push(block.length, ...block);
  }
  out.push(0, 0x3b);
  return Uint8Array.from(out);
}
