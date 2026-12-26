import { inflateSync } from "node:zlib";

export const LOGO_MIN = 64;
export const LOGO_MAX = 2048;
export const LOGO_MAX_BYTES = 2 * 1024 * 1024;

export type LogoCheck = { ok: true; width: number; height: number; format: "png" | "jpeg" } | { ok: false; error: string };

function fail(error: string): LogoCheck {
  return { ok: false, error };
}

function paeth(a: number, b: number, c: number) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function channels(colorType: number) {
  if (colorType === 0) return 1;
  if (colorType === 2) return 3;
  if (colorType === 3) return 1;
  if (colorType === 4) return 2;
  if (colorType === 6) return 4;
  return 0;
}

function decodePng(buffer: Buffer) {
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let trns: Buffer | null = null;
  const idat: Buffer[] = [];
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString("ascii");
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (data.length !== length) throw new Error("truncated");
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === "tRNS") trns = Buffer.from(data);
    else if (type === "IDAT") idat.push(Buffer.from(data));
    else if (type === "IEND") break;
    offset += 12 + length;
  }
  if (!width || !height || !idat.length) throw new Error("incomplete");
  const bpp = channels(colorType);
  if (!bpp) throw new Error("color");
  const inflated = inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  if (inflated.length < (stride + 1) * height) throw new Error("short");
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = inflated[y * (stride + 1)];
    const row = inflated.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride);
    const outStart = y * stride;
    for (let i = 0; i < stride; i += 1) {
      const raw = row[i];
      const a = i >= bpp ? pixels[outStart + i - bpp] : 0;
      const b = y > 0 ? pixels[outStart - stride + i] : 0;
      const c = y > 0 && i >= bpp ? pixels[outStart - stride + i - bpp] : 0;
      let value = raw;
      if (filter === 1) value = (raw + a) & 255;
      else if (filter === 2) value = (raw + b) & 255;
      else if (filter === 3) value = (raw + Math.floor((a + b) / 2)) & 255;
      else if (filter === 4) value = (raw + paeth(a, b, c)) & 255;
      else if (filter !== 0) throw new Error("filter");
      pixels[outStart + i] = value;
    }
  }
  return { width, height, bitDepth, colorType, interlace, pixels, bpp, trns };
}

function alphaAt(image: ReturnType<typeof decodePng>, x: number, y: number) {
  const index = y * image.width + x;
  if (image.colorType === 6) return image.pixels[index * 4 + 3];
  if (image.colorType === 4) return image.pixels[index * 2 + 1];
  if (image.colorType === 3) {
    const paletteIndex = image.pixels[index];
    if (!image.trns || paletteIndex >= image.trns.length) return 255;
    return image.trns[paletteIndex];
  }
  return 255;
}

function pngSize(buffer: Buffer) {
  if (buffer.length < 24 || buffer.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") return null;
  if (buffer.subarray(12, 16).toString("ascii") !== "IHDR") return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function jpegSize(buffer: Buffer) {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) return null;
    const marker = buffer[offset + 1];
    if (marker === 0xd8 || marker === 0xd9) {
      offset += 2;
      continue;
    }
    const length = buffer.readUInt16BE(offset + 2);
    if (length < 2) return null;
    if (marker >= 0xc0 && marker <= 0xc3) {
      return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
  }
  return null;
}

function sizeOk(width: number, height: number) {
  return width >= LOGO_MIN && height >= LOGO_MIN && width <= LOGO_MAX && height <= LOGO_MAX;
}

export function checkHospitalLogo(input: Buffer | Uint8Array): LogoCheck {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (buffer.length > LOGO_MAX_BYTES) return fail("The logo file must be under 2 MB.");
  const png = pngSize(buffer);
  const jpeg = png ? null : jpegSize(buffer);
  const size = png || jpeg;
  if (!size) return fail("Upload a PNG or JPEG logo.");
  if (!sizeOk(size.width, size.height)) {
    return fail(`The logo must be between ${LOGO_MIN} and ${LOGO_MAX} pixels on each side. This file is ${size.width} × ${size.height}.`);
  }
  return { ok: true, width: size.width, height: size.height, format: png ? "png" : "jpeg" };
}

export function pngToIco(png: Buffer) {
  const size = pngSize(png);
  if (!size || size.width > 255 || size.height > 255) return null;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  const entry = Buffer.alloc(16);
  entry[0] = size.width;
  entry[1] = size.height;
  entry[2] = 0;
  entry[3] = 0;
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(png.length, 8);
  entry.writeUInt32LE(22, 12);
  return Buffer.concat([header, entry, png]);
}
