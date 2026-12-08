const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const ROOT = path.join(__dirname, "..");
const SOURCE_PNG = path.join(ROOT, "public", "logo.png");
const BUILD_DIR = path.join(ROOT, "build");
const FAVICON_SVG = path.join(ROOT, "public", "favicon.svg");
const FAVICON_ICO = path.join(ROOT, "src", "app", "favicon.ico");

const BG = [36, 28, 22];
const INK = [196, 165, 116];
const BURGUNDY = [108, 36, 46];
const LINEN = [248, 243, 235];

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/** Decodes an 8-bit RGB or RGBA PNG buffer into raw RGBA pixels. */
function decodePng(buf) {
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const colorType = buf[25];
  const bpp = colorType === 6 ? 4 : 3;
  const idats = [];
  let off = 8;
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.subarray(off + 4, off + 8).toString("ascii");
    if (type === "IDAT") idats.push(buf.subarray(off + 8, off + 8 + len));
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idats));
  const stride = width * bpp;
  const decoded = Buffer.alloc(height * stride);
  const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const rowIn = y * (stride + 1) + 1;
    const rowOut = y * stride;
    for (let i = 0; i < stride; i += 1) {
      const x = raw[rowIn + i];
      const a = i >= bpp ? decoded[rowOut + i - bpp] : 0;
      const b = y > 0 ? decoded[rowOut - stride + i] : 0;
      const c = y > 0 && i >= bpp ? decoded[rowOut - stride + i - bpp] : 0;
      let v = x;
      if (filter === 1) v = (x + a) & 255;
      else if (filter === 2) v = (x + b) & 255;
      else if (filter === 3) v = (x + ((a + b) >> 1)) & 255;
      else if (filter === 4) v = (x + paeth(a, b, c)) & 255;
      decoded[rowOut + i] = v;
    }
  }
  if (bpp === 4) return { width, height, data: decoded };
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0, j = 0; i < decoded.length; i += 3, j += 4) {
    rgba[j] = decoded[i];
    rgba[j + 1] = decoded[i + 1];
    rgba[j + 2] = decoded[i + 2];
    rgba[j + 3] = 255;
  }
  return { width, height, data: rgba };
}

/** Encodes an RGBA buffer into a PNG file buffer. */
function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Finds the tight non-transparent bounding box so the logo centers cleanly in icons. */
function contentBounds(img) {
  let minX = img.width;
  let minY = img.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < img.height; y += 1) {
    for (let x = 0; x < img.width; x += 1) {
      if (img.data[(y * img.width + x) * 4 + 3] > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return {
    x: minX,
    y: minY,
    w: Math.max(1, maxX - minX + 1),
    h: Math.max(1, maxY - minY + 1),
  };
}

/** Nearest-neighbor square RGBA render centered on transparent background (keeps pixel art crisp). */
function renderSquareRgba(img, bounds, size) {
  const out = Buffer.alloc(size * size * 4);
  const scale = size / Math.max(bounds.w, bounds.h);
  const drawW = Math.round(bounds.w * scale);
  const drawH = Math.round(bounds.h * scale);
  const offX = Math.floor((size - drawW) / 2);
  const offY = Math.floor((size - drawH) / 2);
  for (let y = 0; y < drawH; y += 1) {
    const sy = bounds.y + Math.min(bounds.h - 1, Math.floor((y / drawH) * bounds.h));
    for (let x = 0; x < drawW; x += 1) {
      const sx = bounds.x + Math.min(bounds.w - 1, Math.floor((x / drawW) * bounds.w));
      const src = (sy * img.width + sx) * 4;
      const dst = ((offY + y) * size + (offX + x)) * 4;
      out[dst] = img.data[src];
      out[dst + 1] = img.data[src + 1];
      out[dst + 2] = img.data[src + 2];
      out[dst + 3] = img.data[src + 3];
    }
  }
  return out;
}

/** Builds a multi-resolution PNG-encoded Windows .ico file (16, 32, 48, 256). */
function buildIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // ICO
  header.writeUInt16LE(entries.length, 4);
  const dir = Buffer.alloc(entries.length * 16);
  let offset = 6 + dir.length;
  entries.forEach(({ size, png }, index) => {
    const base = index * 16;
    dir[base] = size >= 256 ? 0 : size;
    dir[base + 1] = size >= 256 ? 0 : size;
    dir[base + 2] = 0;
    dir[base + 3] = 0;
    dir.writeUInt16LE(1, base + 4);
    dir.writeUInt16LE(32, base + 6);
    dir.writeUInt32LE(png.length, base + 8);
    dir.writeUInt32LE(offset, base + 12);
    offset += png.length;
  });
  return Buffer.concat([header, dir, ...entries.map((entry) => entry.png)]);
}

/** Builds a pixel-exact 32x32 SVG (merged horizontal runs, centered vertically). */
function buildPixelSvg(img) {
  const grid = 32;
  const cellW = img.width / grid;
  const cellH = img.height / grid;
  const hex = (r, g, b) => `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
  const rows = [];
  let minY = grid;
  let maxY = -1;
  for (let y = 0; y < grid; y += 1) {
    const sy = Math.floor((y + 0.5) * cellH);
    const row = [];
    for (let x = 0; x < grid; x += 1) {
      const sx = Math.floor((x + 0.5) * cellW);
      const i = (sy * img.width + sx) * 4;
      const a = img.data[i + 3];
      const fill = a > 127 ? hex(img.data[i], img.data[i + 1], img.data[i + 2]) : null;
      if (fill) {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      row.push(fill);
    }
    rows.push(row);
  }
  const shiftY = Math.floor((grid - (maxY - minY + 1)) / 2) - minY;
  const rects = [];
  for (let y = 0; y < grid; y += 1) {
    let x = 0;
    while (x < grid) {
      const fill = rows[y][x];
      if (!fill) {
        x += 1;
        continue;
      }
      let end = x + 1;
      while (end < grid && rows[y][end] === fill) end += 1;
      rects.push(`  <rect x="${x}" y="${y + shiftY}" width="${end - x}" height="1" fill="${fill}"/>`);
      x = end;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${grid} ${grid}" shape-rendering="crispEdges">\n${rects.join("\n")}\n</svg>\n`;
}

/** Alpha-blends a pixel-art logo over an RGB background inside a target rectangle. */
function blendLogo(bg, img, bounds, x, y, boxLeft, boxTop, boxWidth, boxHeight) {
  const scale = Math.min(boxWidth / bounds.w, boxHeight / bounds.h);
  const drawW = Math.round(bounds.w * scale);
  const drawH = Math.round(bounds.h * scale);
  const left = boxLeft + Math.floor((boxWidth - drawW) / 2);
  const top = boxTop + Math.floor((boxHeight - drawH) / 2);
  if (x < left || x >= left + drawW || y < top || y >= top + drawH) return bg;
  const sx = bounds.x + Math.min(bounds.w - 1, Math.floor(((x - left) / drawW) * bounds.w));
  const sy = bounds.y + Math.min(bounds.h - 1, Math.floor(((y - top) / drawH) * bounds.h));
  const i = (sy * img.width + sx) * 4;
  const a = img.data[i + 3] / 255;
  if (a <= 0) return bg;
  return [
    Math.round(img.data[i] * a + bg[0] * (1 - a)),
    Math.round(img.data[i + 1] * a + bg[1] * (1 - a)),
    Math.round(img.data[i + 2] * a + bg[2] * (1 - a)),
  ];
}

/** Writes an uncompressed 24-bit Windows BMP (bottom-up BGR, 4-byte padded rows) for NSIS MUI. */
function writeBmp(filePath, width, height, colorAt) {
  const rowStride = Math.ceil((width * 3) / 4) * 4;
  const pixelBytes = rowStride * height;
  const fileSize = 54 + pixelBytes;
  const buf = Buffer.alloc(fileSize);
  buf.write("BM", 0, "ascii");
  buf.writeUInt32LE(fileSize, 2);
  buf.writeUInt32LE(54, 10);
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(width, 18);
  buf.writeInt32LE(height, 22);
  buf.writeUInt16LE(1, 26);
  buf.writeUInt16LE(24, 28);
  buf.writeUInt32LE(pixelBytes, 34);
  for (let y = 0; y < height; y += 1) {
    const rowOffset = 54 + (height - 1 - y) * rowStride;
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = colorAt(x, y);
      const i = rowOffset + x * 3;
      buf[i] = b;
      buf[i + 1] = g;
      buf[i + 2] = r;
    }
  }
  fs.writeFileSync(filePath, buf);
}

const logo = decodePng(fs.readFileSync(SOURCE_PNG));
const bounds = contentBounds(logo);

fs.mkdirSync(BUILD_DIR, { recursive: true });

// 1. Desktop / electron-builder icon (256x256 RGBA PNG)
const icon256 = encodePng(256, 256, renderSquareRgba(logo, bounds, 256));
fs.writeFileSync(path.join(BUILD_DIR, "icon.png"), icon256);
console.log("icon.png");

// 2. Web favicon.svg and favicon.ico when --sync-web is passed (keeps predist from dirtying tracked files in CI)
if (process.argv.includes("--sync-web")) {
  fs.writeFileSync(FAVICON_SVG, buildPixelSvg(logo), "utf8");
  const icoEntries = [16, 32, 48, 256].map((size) => ({
    size,
    png: encodePng(size, size, renderSquareRgba(logo, bounds, size)),
  }));
  fs.writeFileSync(FAVICON_ICO, buildIco(icoEntries));
  console.log("favicon.svg + favicon.ico");
}

// 3. NSIS MUI_HEADERIMAGE (150 x 57)
writeBmp(path.join(BUILD_DIR, "installerHeader.bmp"), 150, 57, (x, y) => {
  if (y >= 54) return BURGUNDY;
  return blendLogo(LINEN, logo, bounds, x, y, 96, 6, 48, 44);
});
console.log("installerHeader.bmp");

// 4. NSIS MUI_WELCOMEFINISHPAGE_BITMAP (164 x 314)
writeBmp(path.join(BUILD_DIR, "installerSidebar.bmp"), 164, 314, (x, y) => {
  if (x >= 160) return INK;
  let base = BG;
  if (y >= 224 && y < 228) base = INK;
  else if (y >= 228) base = BURGUNDY;
  return blendLogo(base, logo, bounds, x, y, 18, 48, 124, 124);
});
console.log("installerSidebar.bmp");
