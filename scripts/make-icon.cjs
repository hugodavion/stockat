const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const SIZE = 256;
const BG = [36, 28, 22];
const INK = [196, 165, 116];
const PAPER = [251, 246, 238];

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

function chunk(type, data) {
  const typeBuf = Buffer.from(type);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function inRoundRect(x, y, left, top, right, bottom, radius) {
  if (x >= left + radius && x < right - radius && y >= top && y < bottom) return true;
  if (y >= top + radius && y < bottom - radius && x >= left && x < right) return true;
  const corners = [
    [left + radius, top + radius],
    [right - radius - 1, top + radius],
    [left + radius, bottom - radius - 1],
    [right - radius - 1, bottom - radius - 1],
  ];
  return corners.some(([cx, cy]) => (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2);
}

function inEllipse(x, y, cx, cy, rx, ry) {
  return ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
}

function inPolygon(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    const crosses = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

const CAT = [
  [57, 50],
  [101, 77],
  [128, 69],
  [155, 77],
  [199, 50],
  [194, 124],
  [179, 151],
  [153, 166],
  [103, 166],
  [77, 151],
  [62, 124],
];

const pixels = Buffer.alloc(SIZE * SIZE * 3);
for (let y = 0; y < SIZE; y += 1) {
  for (let x = 0; x < SIZE; x += 1) {
    let color = BG;
    if (inPolygon(x, y, CAT)) color = INK;
    if (inEllipse(x, y, 128, 120, 61, 48)) color = PAPER;
    if (inEllipse(x, y, 105, 119, 5, 6) || inEllipse(x, y, 151, 119, 5, 6)) color = INK;
    if (inEllipse(x, y, 128, 139, 5, 4)) color = INK;
    if (inRoundRect(x, y, 79, 163, 177, 215, 8)) color = PAPER;
    const onBox =
      (x >= 79 && x < 177 && ((y >= 163 && y < 169) || (y >= 209 && y < 215))) ||
      (y >= 163 && y < 215 && ((x >= 79 && x < 85) || (x >= 171 && x < 177)));
    if (onBox || (x >= 85 && x < 171 && y >= 183 && y < 189)) color = INK;
    if (
      (x >= 62 && x < 108 && Math.abs(y - (139 - (x - 62) * 0.08)) < 2) ||
      (x >= 148 && x < 194 && Math.abs(y - (139 + (x - 194) * 0.08)) < 2)
    ) {
      color = INK;
    }
    const i = (y * SIZE + x) * 3;
    pixels[i] = color[0];
    pixels[i + 1] = color[1];
    pixels[i + 2] = color[2];
  }
}

const raw = Buffer.alloc((SIZE * 3 + 1) * SIZE);
for (let y = 0; y < SIZE; y += 1) {
  raw[y * (SIZE * 3 + 1)] = 0;
  pixels.copy(raw, y * (SIZE * 3 + 1) + 1, y * SIZE * 3, (y + 1) * SIZE * 3);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8;
ihdr[9] = 2;
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", zlib.deflateSync(raw)),
  chunk("IEND", Buffer.alloc(0)),
]);

const dir = path.join(__dirname, "..", "build");
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "icon.png"), png);
console.log("icon.png");

/** Writes an uncompressed 24-bit Windows BMP (bottom-up BGR, 4-byte padded rows) for NSIS MUI. */
function writeBmp(filePath, width, height, colorAt) {
  const rowStride = Math.ceil((width * 3) / 4) * 4;
  const pixelBytes = rowStride * height;
  const fileSize = 54 + pixelBytes;
  const buf = Buffer.alloc(fileSize);
  // BITMAPFILEHEADER (14 bytes)
  buf.write("BM", 0, "ascii");
  buf.writeUInt32LE(fileSize, 2);
  buf.writeUInt32LE(54, 10);
  // BITMAPINFOHEADER (40 bytes)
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

/** Samples the 256x256 icon pixel buffer scaled cleanly inside a target box. */
function sampleIcon(x, y, boxLeft, boxTop, boxSize) {
  const sx = Math.floor(((x - boxLeft) / boxSize) * SIZE);
  const sy = Math.floor(((y - boxTop) / boxSize) * SIZE);
  if (sx < 0 || sx >= SIZE || sy < 0 || sy >= SIZE) return null;
  const i = (sy * SIZE + sx) * 3;
  return [pixels[i], pixels[i + 1], pixels[i + 2]];
}

const BURGUNDY = [108, 36, 46];
const LINEN = [248, 243, 235];

// NSIS MUI_HEADERIMAGE (150 x 57): warm linen bar with a burgundy accent rule and the Stockat emblem on the right.
writeBmp(path.join(dir, "installerHeader.bmp"), 150, 57, (x, y) => {
  if (y >= 54) return BURGUNDY;
  const icon = sampleIcon(x, y, 100, 6, 44);
  if (icon && inRoundRect(x, y, 100, 6, 144, 50, 8)) return icon;
  return LINEN;
});
console.log("installerHeader.bmp");

// NSIS MUI_WELCOMEFINISHPAGE_BITMAP (164 x 314): deep espresso/burgundy panel with gold trim and centered emblem.
writeBmp(path.join(dir, "installerSidebar.bmp"), 164, 314, (x, y) => {
  if (x >= 160) return INK;
  const icon = sampleIcon(x, y, 30, 52, 104);
  if (icon && inRoundRect(x, y, 30, 52, 134, 156, 18)) return icon;
  // Subtle warm burgundy band along the bottom of the sidebar.
  if (y >= 224 && y < 228) return INK;
  if (y >= 228) return BURGUNDY;
  return BG;
});
console.log("installerSidebar.bmp");
