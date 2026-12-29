#!/usr/bin/env node
// Hojas de tiles: (1) filtradas (sin vacíos ni ruido de datos) y (2) por banco con etiqueta.
// Uso: node src/romsheets.mjs <rom.gb|gbc> [more...]
// Salida junto a la ROM: <base>_tiles_filtered.png, <base>_bankNN_tiles.png (NN=2 dígitos hex)
import fs from "node:fs";
import path from "node:path";

const SHADES = [
  [224, 248, 207], [134, 192, 108], [48, 104, 80], [7, 24, 33]
];
// Override de paleta (orden real de índices del juego): GBS_SHEET_PALETTE="#RRGGBB,#RRGGBB,#RRGGBB,#RRGGBB"
if (process.env.GBS_SHEET_PALETTE) {
  const p = process.env.GBS_SHEET_PALETTE.split(",").map(h => {
    const s = h.trim().replace(/^#/, "");
    return [parseInt(s.slice(0,2),16), parseInt(s.slice(2,4),16), parseInt(s.slice(4,6),16)];
  });
  if (p.length === 4) { SHADES.length = 0; for (const c of p) SHADES.push(c); }
}
const LABEL_BG = 0;   // tira de etiqueta en claro (idx0)
const LABEL_FG = 3;   // texto en oscuro (idx3)

// fuente 3x5 para etiquetas
const FONT = {
  "0":["111","101","101","101","111"], "1":["010","110","010","010","111"],
  "2":["111","001","111","100","111"], "3":["111","001","111","001","111"],
  "4":["101","101","111","001","001"], "5":["111","100","111","001","111"],
  "6":["111","100","111","101","111"], "7":["111","001","001","010","010"],
  "8":["111","101","111","101","111"], "9":["111","101","111","001","111"],
  "A":["010","101","111","101","101"], "B":["110","101","110","101","110"],
  "C":["111","100","100","100","111"], "D":["110","101","101","101","110"],
  "E":["111","100","110","100","111"], "F":["111","100","110","100","100"],
  "I":["111","010","010","010","111"], "K":["101","101","110","101","101"],
  "L":["100","100","100","100","111"], "N":["101","111","111","101","101"],
  "R":["110","101","110","101","101"], "S":["111","100","111","001","111"],
  "T":["111","010","010","010","010"], " ":["000","000","000","000","000"]
};

function writeRetry(p, data) {
  for (let i = 0; i < 8; i++) {
    try { fs.writeFileSync(p, data); return; }
    catch (e) {
      if (i === 7) throw new Error(`no writable: ${p} (${e.code}) — cierra el visor`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400);
    }
  }
}

function tileIndices(buf, t) {
  const base = t * 16; // 8 filas x 2 bytes (2bpp)
  const out = new Uint8Array(64);
  for (let y = 0; y < 8; y++) {
    const lo = buf[base + y * 2] ?? 0, hi = buf[base + y * 2 + 1] ?? 0;
    for (let x = 0; x < 8; x++) {
      const bit = 7 - x;
      out[y * 8 + x] = ((lo >> bit) & 1) | (((hi >> bit) & 1) << 1);
    }
  }
  return out;
}

// Filtro: descarta uniformes y tiles sin ninguna fila con run>=3 (ruido de datos comprimidos).
function isInteresting(px) {
  const first = px[0];
  let uniform = true;
  for (let i = 1; i < 64; i++) if (px[i] !== first) { uniform = false; break; }
  if (uniform) return false;
  for (let y = 0; y < 8; y++) {
    let run = 1;
    for (let x = 1; x < 8; x++) {
      if (px[y * 8 + x] === px[y * 8 + x - 1]) { run++; if (run >= 3) return true; }
      else run = 1;
    }
  }
  return false;
}

function drawLabel(rgba, W, text, scale = 3) {
  const stripH = 5 * scale; // 15px
  for (let y = 0; y < stripH; y++) for (let x = 0; x < W; x++) {
    const di = (y * W + x) * 4;
    const [r, g, b] = SHADES[LABEL_BG];
    rgba[di] = r; rgba[di + 1] = g; rgba[di + 2] = b; rgba[di + 3] = 255;
  }
  let cx = 4;
  for (const chRaw of text.toUpperCase()) {
    const glyph = FONT[chRaw] || FONT[" "];
    for (let gy = 0; gy < 5; gy++) for (let gx = 0; gx < 3; gx++) {
      if (glyph[gy][gx] !== "1") continue;
      for (let sy = 0; sy < scale; sy++) for (let sx = 0; sx < scale; sx++) {
        const px = cx + gx * scale + sx, py = gy * scale + sy;
        if (px >= W || py >= stripH) continue;
        const di = (py * W + px) * 4;
        const [r, g, b] = SHADES[LABEL_FG];
        rgba[di] = r; rgba[di + 1] = g; rgba[di + 2] = b; rgba[di + 3] = 255;
      }
    }
    cx += 4 * scale; // 3px + 1px
  }
  return stripH;
}

function sheetPNG(W, H, label, tilesList /* array de {px} o null para blanco */) {
  const rgba = Buffer.alloc(W * H * 4, 255);
  const strip = label ? drawLabel(rgba, W, label) : 0;
  const [lr, lg, lb] = SHADES[LABEL_BG];
  for (let y = 0; y < strip; y++) for (let x = 0; x < W; x++) {
    const di = (y * W + x) * 4;
    rgba[di] = lr; rgba[di + 1] = lg; rgba[di + 2] = lb; rgba[di + 3] = 255;
  }
  if (tilesList) {
    for (let i = 0; i < tilesList.length; i++) {
      const tx = (i % (W / 8)) * 8, ty = strip + Math.floor(i / (W / 8)) * 8;
      const px = tilesList[i];
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        const [r, g, b] = SHADES[px[y * 8 + x]];
        const di = ((ty + y) * W + (tx + x)) * 4;
        rgba[di] = r; rgba[di + 1] = g; rgba[di + 2] = b; rgba[di + 3] = 255;
      }
    }
  }
  const enc = globalThis.__gbsEncodePng;
  return enc(W, H, rgba);
}

// inyección del codec PNG del propio paquete (ESM circular-safe)
const pngmod = await import("./png.mjs");

function study(romPath) {
  const buf = fs.readFileSync(romPath);
  const dir = path.dirname(romPath);
  const base = path.basename(romPath).replace(/\.(gb|gbc)$/i, "");
  const nTiles = Math.ceil(buf.length / 16);
  const bankSize = 0x4000 / 16; // 1024 tiles por banco de 16KB
  const nBanks = Math.ceil(nTiles / bankSize);
  const files = [];

  // (1) filtrada completa — 128 columnas
  const kept = [];
  for (let t = 0; t < nTiles; t++) {
    const px = tileIndices(buf, t);
    if (isInteresting(px)) kept.push(px);
  }
  const COLS = 128;
  const fRows = Math.ceil(kept.length / COLS);
  const fW = COLS * 8;
  const fH = 16 + fRows * 8;
  const fPath = path.join(dir, `${base}_tiles_filtered.png`);
  writeRetry(fPath, buildFiltered(buf, kept, COLS, fH, `FILT ${base}`.slice(0, Math.floor(fW / 12) - 1)));
  files.push({ file: path.basename(fPath), kept: `${kept.length}/${nTiles} tiles (${((kept.length / nTiles) * 100).toFixed(1)}%)`, size: `${fW}x${fH}` });

  // (2) por banco, 64 columnas, con etiqueta BANK nn
  for (let b = 0; b < nBanks; b++) {
    const start = b * bankSize, count = Math.min(bankSize, nTiles - start);
    const list = [];
    for (let i = 0; i < count; i++) list.push(tileIndices(buf, start + i));
    const cols = 64;
    const rows = Math.ceil(count / cols);
    const W = cols * 8, H = 16 + rows * 8;
    const p = path.join(dir, `${base}_bank${b.toString(16).padStart(2, "0").toUpperCase()}_tiles.png`);
    writeRetry(p, buildBank(buf, start, count, cols, W, H));
    files.push({ file: path.basename(p), tiles: count, size: `${W}x${H}` });
  }
  return { rom: path.basename(romPath), nTiles, nBanks, kept: kept.length, files };
}

// helpers de render
function buildFiltered(buf, kept, cols, H, label) {
  const W = cols * 8;
  const rgba = Buffer.alloc(W * H * 4, 255);
  drawLabel(rgba, W, label);
  for (let i = 0; i < kept.length; i++) {
    const tx = (i % cols) * 8, ty = 16 + Math.floor(i / cols) * 8;
    const px = kept[i];
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const [r, g, b] = SHADES[px[y * 8 + x]];
      const di = ((ty + y) * W + (tx + x)) * 4;
      rgba[di] = r; rgba[di + 1] = g; rgba[di + 2] = b; rgba[di + 3] = 255;
    }
  }
  return pngmod.encodePng(W, H, rgba);
}

function buildBank(buf, start, count, cols, W, H) {
  const rgba = Buffer.alloc(W * H * 4, 255);
  const idx = start / 16;
  const bnum = Math.floor(start / 0x4000);
  drawLabel(rgba, W, `BANK ${bnum.toString(16).padStart(2, "0").toUpperCase()}`);
  for (let i = 0; i < count; i++) {
    const px = tileIndices(buf, idx + i);
    const tx = (i % cols) * 8, ty = 16 + Math.floor(i / cols) * 8;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const [r, g, b] = SHADES[px[y * 8 + x]];
      const di = ((ty + y) * W + (tx + x)) * 4;
      rgba[di] = r; rgba[di + 1] = g; rgba[di + 2] = b; rgba[di + 3] = 255;
    }
  }
  return pngmod.encodePng(W, H, rgba);
}

for (const rom of process.argv.slice(2)) {
  console.log(JSON.stringify(study(rom), null, 1));
}
