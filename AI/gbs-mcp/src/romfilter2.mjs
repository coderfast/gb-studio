#!/usr/bin/env node
// Fase 2 del filtro de tiles: (1) fase 1 (no uniforme + run>=3), (2) coherencia entre
// vecinos en orden de fichero (rejilla de 128 columnas: borde D vs borde I del siguiente,
// borde inferior vs borde superior del de abajo), (3) deduplicación (primer occurrence).
// Uso: node src/romfilter2.mjs <rom> [tau]   (tau por defecto 0.5)
import fs from "node:fs";
import path from "node:path";
import { encodePng } from "./png.mjs";

const SHADES = [[224,248,207],[134,192,108],[48,104,80],[7,24,33]];
// Override de paleta (orden real de índices del juego): GBS_SHEET_PALETTE="#RRGGBB,#RRGGBB,#RRGGBB,#RRGGBB"
if (process.env.GBS_SHEET_PALETTE) {
  const p = process.env.GBS_SHEET_PALETTE.split(",").map(h => {
    const s = h.trim().replace(/^#/, "");
    return [parseInt(s.slice(0,2),16), parseInt(s.slice(2,4),16), parseInt(s.slice(4,6),16)];
  });
  if (p.length === 4) { SHADES.length = 0; for (const c of p) SHADES.push(c); }
}
const COLS = 128;

function writeRetry(p, data) {
  for (let i = 0; i < 8; i++) {
    try { fs.writeFileSync(p, data); return; }
    catch (e) {
      if (i === 7) throw new Error(`no writable: ${p} (${e.code})`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400);
    }
  }
}
function tilePx(buf, t) {
  const base = t * 16, out = new Uint8Array(64);
  for (let y = 0; y < 8; y++) {
    const lo = buf[base + y*2] ?? 0, hi = buf[base + y*2 + 1] ?? 0;
    for (let x = 0; x < 8; x++) { const b = 7 - x; out[y*8+x] = ((lo >> b) & 1) | (((hi >> b) & 1) << 1); }
  }
  return out;
}
function phase1(px) {
  const f = px[0]; let uniform = true;
  for (let i = 1; i < 64; i++) if (px[i] !== f) { uniform = false; break; }
  if (uniform) return false;
  for (let y = 0; y < 8; y++) {
    let run = 1;
    for (let x = 1; x < 8; x++) {
      if (px[y*8+x] === px[y*8+x-1]) { run++; if (run >= 3) return true; } else run = 1;
    }
  }
  return false;
}
function coherence(px, right, down) {
  // fracción de píxeles iguales en los bordes disponibles
  let match = 0, edges = 0;
  if (right) { for (let y = 0; y < 8; y++) { edges++; if (px[y*8+7] === right[y*8+0]) match++; } }
  if (down)  { for (let x = 0; x < 8; x++) { edges++; if (px[56+x] === down[0+x]) match++; } }
  return edges ? match / edges : 1;
}
const FONT = { // 3x5 (etiquetas)
  "0":["111","101","101","101","111"],"1":["010","110","010","010","111"],"2":["111","001","111","100","111"],
  "3":["111","001","111","001","111"],"4":["101","101","111","001","001"],"5":["111","100","111","001","111"],
  "6":["111","100","111","101","111"],"7":["111","001","001","010","010"],"8":["111","101","111","101","111"],
  "9":["111","101","111","001","111"],"A":["010","101","111","101","101"],"B":["110","101","110","101","110"],
  "C":["111","100","100","100","111"],"F":["111","100","110","100","100"],"I":["111","010","010","010","111"],
  "L":["100","100","100","100","111"],"P":["110","101","110","100","100"],"S":["111","100","111","001","111"],"T":["111","010","010","010","010"],
  " ":["000","000","000","000","000"]
};
function drawLabel(rgba, W, text, scale = 3) {
  const strip = 5 * scale;
  for (let y = 0; y < strip; y++) for (let x = 0; x < W; x++) {
    const d = (y*W+x)*4, c = SHADES[0];
    rgba[d]=c[0]; rgba[d+1]=c[1]; rgba[d+2]=c[2]; rgba[d+3]=255;
  }
  let cx = 4;
  for (const raw of text.toUpperCase()) {
    const g = FONT[raw] || FONT[" "];
    for (let gy=0; gy<5; gy++) for (let gx=0; gx<3; gx++) if (g[gy][gx]==="1") {
      for (let sy=0; sy<scale; sy++) for (let sx=0; sx<scale; sx++) {
        const px=cx+gx*scale+sx, py=gy*scale+sy;
        if (px>=W||py>=strip) continue;
        const d=(py*W+px)*4, c=SHADES[3];
        rgba[d]=c[0]; rgba[d+1]=c[1]; rgba[d+2]=c[2]; rgba[d+3]=255;
      }
    }
    cx += 4*scale;
  }
  return strip;
}

function study(romPath, tau) {
  const buf = fs.readFileSync(romPath);
  const dir = path.dirname(romPath);
  const base = path.basename(romPath).replace(/\.(gb|gbc)$/i, "");
  const n = Math.ceil(buf.length / 16);
  const pxs = new Array(n);
  for (let i = 0; i < n; i++) pxs[i] = tilePx(buf, i);

  const p1 = [];
  for (let i = 0; i < n; i++) if (phase1(pxs[i])) p1.push(i);

  // coherencia en orden de fichero con rejilla COLS
  const scores = new Map();
  for (const i of p1) {
    const right = ((i + 1) % COLS === 0) ? null : (pxs[i + 1] || null);
    const down = (i + COLS < n) ? pxs[i + COLS] : null;
    scores.set(i, coherence(pxs[i], right, down));
  }
  const stats = {};
  for (const t of [0.3, 0.4, 0.5, 0.6, 0.7]) stats[t] = [...scores.values()].filter(s => s >= t).length;

  // dedup (primer tile único) + mapa kept->offsets originales (para localizar tiles)
  const seen = new Map(); // key -> indice en kept
  const kept = [];
  const keptOrig = []; // keptOrig[j] = [tileNos originales que producen la hoja j]
  for (const i of p1) {
    if (scores.get(i) < tau) continue;
    const key = pxs[i].join("");
    if (seen.has(key)) { keptOrig[seen.get(key)].push(i); continue; }
    seen.set(key, kept.length);
    kept.push(pxs[i]);
    keptOrig.push([i]);
  }

  const rows = Math.ceil(kept.length / COLS);
  const W = COLS * 8, H = 16 + rows * 8;
  const rgba = Buffer.alloc(W * H * 4, 255);
  drawLabel(rgba, W, `P2 ${base}`.slice(0, Math.floor(W / 12) - 1));
  for (let i = 0; i < kept.length; i++) {
    const tx = (i % COLS) * 8, ty = 16 + Math.floor(i / COLS) * 8;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const c = SHADES[kept[i][y*8+x]], d = ((ty+y)*W + (tx+x))*4;
      rgba[d]=c[0]; rgba[d+1]=c[1]; rgba[d+2]=c[2]; rgba[d+3]=255;
    }
  }
  const suffix = process.env.GBS_SHEET_SUFFIX || "";
  const outPath = path.join(dir, `${base}_tiles_p2${suffix}.png`);
  writeRetry(outPath, encodePng(W, H, rgba));
  // Mapa kept->originales: posición en la hoja P2 -> tileNos del sheet crudo (offset = tileNo*16)
  const mapPath = path.join(dir, `${base}_tiles_p2${suffix}_map.json`);
  writeRetry(mapPath, JSON.stringify({
    rom: path.basename(romPath),
    tau,
    cols: COLS,
    sheet: path.basename(outPath),
    kept: keptOrig.map((origs, j) => ({ sheetTile: j, origTiles: origs, origByteOffsets: origs.map((t) => t * 16) })),
  }, null, 1));
  return {
    rom: path.basename(romPath), total: n,
    fase1: `${p1.length} (${((p1.length/n)*100).toFixed(1)}%)`,
    coherencia_por_tau: Object.fromEntries(Object.entries(stats).map(([k,v])=>[k, `${v} (${((v/p1.length)*100).toFixed(1)}% de fase1)`])),
    tau_elegida: tau,
    dedup_y_tau: `${kept.length} tiles (${((kept.length/n)*100).toFixed(1)}% del total)`,
    salida: `${path.basename(outPath)} ${W}x${H}`,
    mapa: path.basename(mapPath)
  };
}

const args = process.argv.slice(2);
const last = args[args.length - 1] || "";
const hasTau = /^\d/.test(last);
const tau = hasTau ? parseFloat(last) : 0.5;
const roms = hasTau ? args.slice(0, -1) : args;
if (!roms.length) { console.error("uso: node romfilter2.mjs <rom> [more...] [tau]"); process.exit(1); }
for (const rom of roms) {
  console.log(JSON.stringify(study(rom, tau), null, 1));
}
