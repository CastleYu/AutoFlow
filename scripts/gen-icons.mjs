import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tag = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([tag, data])), 0);
  return Buffer.concat([len, tag, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

function insideRoundedRect(x, y, w, h, r) {
  const cx = x < r ? r : x > w - r ? w - r : x;
  const cy = y < r ? r : y > h - r ? h - r : y;
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

function drawIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const pad = size * 0.06;
  const r = size * 0.24;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const nx = x + 0.5;
      const ny = y + 0.5;

      if (!insideRoundedRect(nx - pad, ny - pad, size - pad * 2, size - pad * 2, r)) {
        rgba[idx + 3] = 0;
        continue;
      }

      // Indigo-to-teal crisp gradient background
      const t = (nx + ny) / (size * 2);
      const bgR = Math.round(24 + t * 14);
      const bgG = Math.round(90 + t * 76);
      const bgB = Math.round(219 - t * 32);

      // Draw crisp lightning/play-bolt glyph in normalized coords [0..1]
      const u = nx / size;
      const v = ny / size;
      let isGlyph = false;
      // Upper triangle of bolt
      if (v >= 0.20 && v <= 0.54) {
        const left = 0.56 - (v - 0.20) * 0.85;
        const right = 0.62 - (v - 0.20) * 0.15;
        if (u >= left && u <= right) isGlyph = true;
      }
      // Middle bar
      if (v >= 0.45 && v <= 0.56 && u >= 0.28 && u <= 0.72) {
        isGlyph = true;
      }
      // Lower triangle of bolt
      if (v >= 0.46 && v <= 0.80) {
        const left = 0.48 - (v - 0.46) * 0.15;
        const right = 0.72 - (v - 0.46) * 0.85;
        if (u >= left && u <= right) isGlyph = true;
      }

      if (isGlyph) {
        rgba[idx] = 255;
        rgba[idx + 1] = 255;
        rgba[idx + 2] = 255;
        rgba[idx + 3] = 255;
      } else {
        rgba[idx] = bgR;
        rgba[idx + 1] = bgG;
        rgba[idx + 2] = bgB;
        rgba[idx + 3] = 255;
      }
    }
  }
  return encodePng(size, size, rgba);
}

const outDir = path.resolve('extension/icons');
fs.mkdirSync(outDir, { recursive: true });
for (const size of [16, 48, 128]) {
  const png = drawIcon(size);
  const file = path.join(outDir, `icon-${size}.png`);
  fs.writeFileSync(file, png);
  console.log(`Generated ${file} (${size}x${size}, ${png.length} bytes)`);
}
