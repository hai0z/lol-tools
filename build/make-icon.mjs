// Generate a basic icon.png (256x256) with a colored background + "L" letter,
// then convert to icon.ico using a minimal PNG-embedded ICO format.
// No native deps — pure JS PNG generation via Node's zlib.

import fs from "node:fs";
import zlib from "node:zlib";

const W = 256;
const H = 256;

// Bitmap pixel data — RGBA, big-endian.
const pixels = Buffer.alloc(W * H * 4);

function setPixel(x, y, r, g, b, a = 255) {
  const o = (y * W + x) * 4;
  pixels[o] = r;
  pixels[o + 1] = g;
  pixels[o + 2] = b;
  pixels[o + 3] = a;
}

// Background: dark navy with subtle vignette
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const cx = x - W / 2;
    const cy = y - H / 2;
    const d = Math.sqrt(cx * cx + cy * cy) / (W / 2);
    const fade = Math.max(0, 1 - d * 0.5);
    const r = Math.round(14 + fade * 18);
    const g = Math.round(15 + fade * 22);
    const b = Math.round(21 + fade * 35);
    setPixel(x, y, r, g, b);
  }
}

// Gold border ring
function ring(rx, thickness, r, g, b) {
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const cx = x - W / 2;
      const cy = y - H / 2;
      const d = Math.sqrt(cx * cx + cy * cy);
      if (d >= rx - thickness && d <= rx) setPixel(x, y, r, g, b);
    }
  }
}
ring(122, 4, 200, 155, 60); // gold ring

// Draw "L" using pixel rectangles (gold)
const GOLD = [200, 155, 60];
function rect(x0, y0, w, h, [r, g, b]) {
  for (let y = y0; y < y0 + h && y < H; y++) {
    for (let x = x0; x < x0 + w && x < W; x++) {
      setPixel(x, y, r, g, b);
    }
  }
}
// "L" vertical bar
rect(85, 70, 30, 130, GOLD);
// "L" bottom bar
rect(85, 175, 90, 30, GOLD);

// --- Encode PNG ---
function crc32(buf) {
  let c;
  let crcTable = crc32.table;
  if (!crcTable) {
    crcTable = [];
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
    crc32.table = crcTable;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ buf[i]) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.writeUInt8(8, 8);   // bit depth
  ihdr.writeUInt8(6, 9);   // color type = RGBA
  ihdr.writeUInt8(0, 10);  // compression
  ihdr.writeUInt8(0, 11);  // filter
  ihdr.writeUInt8(0, 12);  // interlace

  // Filter type 0 byte per row, then row data
  const stride = width * 4;
  const filtered = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    filtered[y * (stride + 1)] = 0;
    rgba.copy(filtered, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(filtered);
  return Buffer.concat([
    sig,
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const png = encodePNG(W, H, pixels);
fs.writeFileSync("build/icon.png", png);
console.log(`icon.png ${png.length} bytes`);

// --- Encode ICO with embedded PNG ---
// ICO header: 6 bytes + 16 bytes per directory entry + image data.
const ICONDIR = Buffer.alloc(6);
ICONDIR.writeUInt16LE(0, 0);     // reserved
ICONDIR.writeUInt16LE(1, 2);     // type 1 = icon
ICONDIR.writeUInt16LE(1, 4);     // num images

const ICONDIRENTRY = Buffer.alloc(16);
ICONDIRENTRY.writeUInt8(0, 0);   // width (0 = 256)
ICONDIRENTRY.writeUInt8(0, 1);   // height (0 = 256)
ICONDIRENTRY.writeUInt8(0, 2);   // num colors
ICONDIRENTRY.writeUInt8(0, 3);   // reserved
ICONDIRENTRY.writeUInt16LE(1, 4); // color planes
ICONDIRENTRY.writeUInt16LE(32, 6); // bits per pixel
ICONDIRENTRY.writeUInt32LE(png.length, 8); // image size
ICONDIRENTRY.writeUInt32LE(6 + 16, 12);     // offset

const ico = Buffer.concat([ICONDIR, ICONDIRENTRY, png]);
fs.writeFileSync("build/icon.ico", ico);
console.log(`icon.ico ${ico.length} bytes`);

// Also copy PNG to assets/ for runtime tray icon
fs.mkdirSync("assets", { recursive: true });
fs.copyFileSync("build/icon.png", "assets/icon.png");
console.log("assets/icon.png written");
