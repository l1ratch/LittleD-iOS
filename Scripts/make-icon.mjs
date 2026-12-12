// Generates the 1024x1024 app icon without third-party tooling.
// Run with: node Scripts/make-icon.mjs
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outFile = path.join(root, "LittleD/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png");

const SIZE = 1024;
const SS = 2; // supersampling factor
const W = SIZE * SS;

const smoothstep = (a, b, t) => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
const mix = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.min(1, Math.max(0, v));

function roundedRectSDF(x, y, cx, cy, hw, hh, r) {
  const qx = Math.abs(x - cx) - (hw - r);
  const qy = Math.abs(y - cy) - (hh - r);
  const ax = Math.max(qx, 0);
  const ay = Math.max(qy, 0);
  return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - r;
}

function sample(x, y) {
  // Base gradient: deep indigo to near black, with a light source top-left.
  const t = clamp01((x / W) * 0.45 + (y / W) * 0.55);
  let r = mix(0x58, 0x0c, t);
  let g = mix(0x6b, 0x10, t);
  let b = mix(0xff, 0x2c, t);

  const glow = Math.exp(-((x - W * 0.24) ** 2 + (y - W * 0.16) ** 2) / (2 * (W * 0.42) ** 2));
  r = mix(r, 0x9d, glow * 0.32);
  g = mix(g, 0xae, glow * 0.32);
  b = mix(b, 0xff, glow * 0.32);

  // Glass "page".
  const pageCX = W / 2;
  const pageCY = W / 2 + W * 0.02;
  const sdf = roundedRectSDF(x, y, pageCX, pageCY, W * 0.245, W * 0.305, W * 0.052);
  const pageAlpha = 1 - smoothstep(-1.5, 1.5, sdf);
  if (pageAlpha > 0) {
    const edge = smoothstep(-W * 0.03, 0, sdf); // darker toward the edge
    const pr = mix(255, 214, edge);
    const pg = mix(255, 226, edge);
    const pb = mix(255, 252, edge);
    const a = 0.93 * pageAlpha;
    r = mix(r, pr, a);
    g = mix(g, pg, a);
    b = mix(b, pb, a);

    // Text lines on the page.
    for (let i = 0; i < 5; i += 1) {
      const lineY = pageCY - W * 0.155 + i * W * 0.082;
      const lineW = i === 4 ? W * 0.15 : W * 0.155;
      const lineSDF = roundedRectSDF(x, y, pageCX - W * 0.155 / 2 + lineW / 2, lineY, lineW / 2, W * 0.0125, W * 0.0125);
      const lineAlpha = (1 - smoothstep(-1, 1, lineSDF)) * 0.92;
      if (lineAlpha > 0) {
        r = mix(r, 0x4c, lineAlpha);
        g = mix(g, 0x5c, lineAlpha);
        b = mix(b, 0xe8, lineAlpha);
      }
    }

    // Bookmark ribbon.
    const ribbonSDF = roundedRectSDF(x, y, pageCX + W * 0.148, pageCY - W * 0.222, W * 0.026, W * 0.09, W * 0.014);
    const ribbonAlpha = (1 - smoothstep(-1, 1, ribbonSDF)) * 0.95;
    if (ribbonAlpha > 0) {
      r = mix(r, 0x7d, ribbonAlpha);
      g = mix(g, 0x8c, ribbonAlpha);
      b = mix(b, 0xff, ribbonAlpha);
    }
  }

  return [r, g, b, 255];
}

const pixels = Buffer.alloc(SIZE * SIZE * 4);
for (let y = 0; y < SIZE; y += 1) {
  for (let x = 0; x < SIZE; x += 1) {
    let r = 0;
    let g = 0;
    let b = 0;
    for (let sy = 0; sy < SS; sy += 1) {
      for (let sx = 0; sx < SS; sx += 1) {
        const [cr, cg, cb] = sample(x * SS + sx + 0.5, y * SS + sy + 0.5);
        r += cr;
        g += cg;
        b += cb;
      }
    }
    const n = SS * SS;
    const i = (y * SIZE + x) * 4;
    pixels[i] = Math.round(r / n);
    pixels[i + 1] = Math.round(g / n);
    pixels[i + 2] = Math.round(b / n);
    pixels[i + 3] = 255;
  }
}

// PNG encoding
const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
for (let y = 0; y < SIZE; y += 1) {
  raw[y * (SIZE * 4 + 1)] = 0;
  pixels.copy(raw, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
}

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

mkdirSync(path.dirname(outFile), { recursive: true });
writeFileSync(outFile, png);
console.log(`Wrote ${outFile} (${png.length} bytes)`);
