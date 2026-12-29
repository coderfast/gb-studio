#!/usr/bin/env node
// Vertebrado de estudio de ROMs: desensamblado por bancos -> <base>.txt
// y extracción de tiles 2bpp -> <base>_tiles.png (sprite sheet, rejilla 128 cols).
// Uso: node src/romstudy.mjs <rom.gb|rom.gbc> [more.rom ...]
import fs from "node:fs";
import path from "node:path";
import { parseHeader, parseSym } from "./gbrom.mjs";
import { disasm, formatLines } from "./sm83.mjs";
import { encodePng } from "./png.mjs";

const SHADES = [ // idx 0..3 -> luz a oscura (misma familia que el proyecto)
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

function writeRetry(p, data) {
  for (let i = 0; i < 8; i++) {
    try { fs.writeFileSync(p, data); return; }
    catch (e) {
      if (i === 7) throw new Error(`no se pudo escribir ${p} (${e.code}). ¿Está el fichero abierto en un visor? Ciérralo y repite.`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400);
    }
  }
}

function tilesSheet(buf, cols) {
  const nTiles = Math.ceil(buf.length / 16);
  const rows = Math.ceil(nTiles / cols);
  const W = cols * 8, H = rows * 8;
  const rgba = Buffer.alloc(W * H * 4, 255);
  for (let t = 0; t < nTiles; t++) {
    const tx = (t % cols) * 8, ty = Math.floor(t / cols) * 8;
    const base = t * 16;
    for (let y = 0; y < 8; y++) {
      const lo = buf[base + y * 2] ?? 0, hi = buf[base + y * 2 + 1] ?? 0;
      for (let x = 0; x < 8; x++) {
        const bit = 7 - x;
        const idx = ((lo >> bit) & 1) | (((hi >> bit) & 1) << 1);
        const [r, g, b] = SHADES[idx];
        const di = ((ty + y) * W + (tx + x)) * 4;
        rgba[di] = r; rgba[di + 1] = g; rgba[di + 2] = b; rgba[di + 3] = 255;
      }
    }
  }
  return { png: encodePng(W, H, rgba), nTiles, W, H, cols, rows };
}

function study(romPath) {
  const buf = fs.readFileSync(romPath);
  const dir = path.dirname(romPath);
  const base = path.basename(romPath).replace(/\.(gb|gbc)$/i, "");
  const symPath = path.join(dir, base + ".sym");
  const sym = fs.existsSync(symPath) ? parseSym(fs.readFileSync(symPath, "utf8")) : null;

  // --- desensamblado: banco 0 (0x0000..0x3FFF) + bancos 1..N (0x4000..0x7FFF) ---
  const bankSize = 0x4000;
  const nBanks = Math.max(1, Math.floor(buf.length / bankSize));
  const out = [];
  out.push(`; ${path.basename(romPath)} — SM83 disassembly (gbs-mcp / sm83.mjs)`);
  out.push(`; size=${buf.length} bytes, banks=${nBanks}, symbols=${sym ? sym.list.length : 0}`);
  out.push(`; layout: bank0 = 0x0000-0x3FFF (file 0x0000); bankN = 0x4000-0x7FFF (file N*0x4000)`);
  const h = parseHeader(buf);
  if (h.ok) {
    out.push(`; header: title="${h.title}" cgb=${h.cgb} mapper=${h.mapper} rom=${h.declaredRomBytes} logo=${h.nintendoLogo} hchk=${h.headerChecksum.status} gchk=${h.globalChecksum.status} entry=${h.entryHex} -> ${h.entryJumpTarget}`);
  } else {
    out.push(`; header: ${h.error}`);
  }
  out.push("; -----------------------------------------------------------");

  const jobs = [{ bank: 0, start: 0x0000, end: 0x3fff }];
  for (let b = 1; b < nBanks; b++) jobs.push({ bank: b, start: 0x4000, end: 0x7fff });
  let total = 0;
  for (const j of jobs) {
    out.push(`; ==== BANK ${j.bank}  0x${j.start.toString(16).toUpperCase()}-0x${j.end.toString(16).toUpperCase()} ====`);
    const rows = disasm(buf, { bank: j.bank, start: j.start, end: j.end, count: j.end - j.start + 1, maxRows: 0x4000, sym });
    total += rows.length;
    out.push(formatLines(rows));
  }
  const txtPath = path.join(dir, base + ".txt");
  writeRetry(txtPath, out.join("\r\n"));

  // --- tiles 2bpp -> sprite sheet ---
  const cols = 128;
  const sheet = tilesSheet(buf, cols);
  const pngPath = path.join(dir, base + "_tiles.png");
  writeRetry(pngPath, sheet.png);

  return {
    rom: romPath, txt: txtPath, txtBytes: fs.statSync(txtPath).size, lines: total,
    tiles: pngPath, sheet: `${sheet.W}x${sheet.H} (${sheet.cols}x${sheet.rows} tiles, ${sheet.nTiles} totales)`
  };
}

for (const rom of process.argv.slice(2)) {
  console.log(JSON.stringify(study(rom), null, 1));
}
