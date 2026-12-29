#!/usr/bin/env node
// Extrae la paleta REAL de una ROM ejecutándola en el emulador headless y leyendo la
// RAM de paletas del core CGB (gbcBGRawPalette / gbcOBJRawPalette: 8x4x2 bytes, 15-bit LE).
// DMG (S1.gb): lee los registros BGP/OBP0/OBP1 (FF47-FF49) y documenta la rampa fija.
// Salidas junto a la ROM: <base>_palette.txt / .json / _palette.png (swatch)
// Uso: node src/rompalette.mjs <rom.gbc|gb> [frames]   (frames por defecto 300)
import fs from "node:fs";
import path from "node:path";
import { GbSession } from "./emulator.mjs";
import { encodePng } from "./png.mjs";

function rgb5to8(v) { return Math.round((v * 255) / 31); }
function decodeRaw15(bytes) {
  // 15-bit LE: R=bits0-4, G=5-9, B=10-14
  const out = [];
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const w = bytes[i] | (bytes[i + 1] << 8);
    out.push({ r: rgb5to8(w & 31), g: rgb5to8((w >> 5) & 31), b: rgb5to8((w >> 10) & 31), raw: "0x" + w.toString(16).padStart(4, "0") });
  }
  return out;
}
const hex = (c) => "#" + [c.r, c.g, c.b].map(v => v.toString(16).padStart(2, "0")).join("").toUpperCase();

// fuente3x5 ampliada (etiquetas)
const FONT = {
  "0":["111","101","101","101","111"],"1":["010","110","010","010","111"],"2":["111","001","111","100","111"],
  "3":["111","001","111","001","111"],"4":["101","101","111","001","001"],"5":["111","100","111","001","111"],
  "6":["111","100","111","101","111"],"7":["111","001","001","010","010"],"8":["111","101","111","101","111"],
  "9":["111","101","111","001","111"],"A":["010","101","111","101","101"],"B":["110","101","110","101","110"],
  "C":["111","100","100","100","111"],"F":["111","100","110","100","100"],"G":["111","100","101","101","111"],
  "I":["111","010","010","010","111"],"J":["011","001","001","101","011"],"K":["101","101","110","101","101"],
  "L":["100","100","100","100","111"],"O":["111","101","101","101","111"],"P":["110","101","110","100","100"],
  "S":["111","100","111","001","111"],"T":["111","010","010","010","010"],"+":["000","010","111","010","000"],
  " ":["000","000","000","000","000"]
};
function label(rgba, W, text, scale = 3) {
  const strip = 5 * scale;
  for (let y = 0; y < strip; y++) for (let x = 0; x < W; x++) { const d = (y*W+x)*4; rgba[d]=224; rgba[d+1]=248; rgba[d+2]=207; rgba[d+3]=255; }
  let cx = 4;
  for (const raw of text.toUpperCase()) {
    const g = FONT[raw] || FONT[" "];
    for (let gy=0; gy<5; gy++) for (let gx=0; gx<3; gx++) if (g[gy][gx]==="1") {
      for (let sy=0; sy<scale; sy++) for (let sx=0; sx<scale; sx++) {
        const px=cx+gx*scale+sx, py=gy*scale+sy;
        if (px>=W||py>=strip) continue;
        const d=(py*W+px)*4; rgba[d]=7; rgba[d+1]=24; rgba[d+2]=33; rgba[d+3]=255;
      }
    }
    cx += 4*scale;
  }
  return strip;
}
function writeRetry(p, data) {
  for (let i = 0; i < 8; i++) {
    try { fs.writeFileSync(p, data); return; }
    catch (e) { if (i === 7) throw new Error(`no writable: ${p} (${e.code})`); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,400); }
  }
}

function swatchPNG(bg, obj, title) {
  const cell = 32, cols = 4, rows = bg.length + obj.length;
  const stripH = 16, W = cols * cell, H = stripH + rows * cell;
  const rgba = Buffer.alloc(W * H * 4, 255);
  label(rgba, W, title);
  const all = [...bg.map(c=>({...c,kind:"BG"})), ...obj.map(c=>({...c,kind:"OBJ"}))];
  all.forEach((c, i) => {
    const tx = (i % cols) * cell, ty = stripH + Math.floor(i / cols) * cell;
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      const d = ((ty+y)*W + (tx+x))*4;
      rgba[d]=c.r; rgba[d+1]=c.g; rgba[d+2]=c.b; rgba[d+3]=255;
    }
  });
  return encodePng(W, H, rgba);
}

async function extract(romPath, frames) {
  const s = new GbSession();
  s.load(romPath);
  s.run(frames);
  const gb = s.gb;
  const dir = path.dirname(romPath);
  const base = path.basename(romPath).replace(/\.(gb|gbc)$/i, "");
  const out = { rom: path.basename(romPath), frames, cGBC: gb.cGBC === true };

  if (gb.cGBC && gb.gbcBGRawPalette && gb.gbcBGRawPalette.length === 64) {
    const bgRaw = decodeRaw15(gb.gbcBGRawPalette);
    const objRaw = gb.gbcOBJRawPalette && gb.gbcOBJRawPalette.length === 64 ? decodeRaw15(gb.gbcOBJRawPalette) : [];
    const bg = [], obj = [];
    for (let p = 0; p < 8; p++) bg.push(bgRaw.slice(p*4, p*4+4));
    for (let p = 0; p < 8; p++) obj.push(objRaw.slice(p*4, p*4+4));
    out.kind = "cgb-vram";
    out.source = "gbcBGRawPalette/gbcOBJRawPalette (RAM de paletas del core,8x4x2B,15-bit LE)";
    out.bgPalettes = bg.map((pal, i) => ({ index: i, colors: pal.map(hex), raw: pal.map(c=>c.raw) }));
    out.objPalettes = obj.map((pal, i) => ({ index: i, colors: pal.map(hex), raw: pal.map(c=>c.raw) }));
    // PNG swatch: BG 8 paletas + OBJ 8 paletas
    const png = swatchPNG(bgRaw, objRaw, "PAL BG+OBJ");
    writeRetry(path.join(dir, `${base}_palette.png`), png);
  } else {
    // DMG: BGP/OBP0/OBP1 en FF47-FF49 (matrices de sombra, no colores)
    const mem = gb.memory;
    const regs = { BGP: mem[0xFF47], OBP0: mem[0xFF48], OBP1: mem[0xFF49] };
    const dmgramp = ["#9BBC0F", "#8BAC0F", "#306230", "#0F380F"]; // rampa hardware verde clásica (referencia)
    out.kind = "dmg-registers";
    out.note = "DMG no tiene color:4 tonos fijos por hardware; el ROM solo elige el MAPEO de sombras via BGP/OBP.";
    out.registers = Object.fromEntries(Object.entries(regs).map(([k,v]) => [k, v==null?null:"0x"+v.toString(16).padStart(2,"0")]));
    out.dmgReferenceRamp = dmgramp;
    out.dmgShadeMap = Object.fromEntries(Object.entries(regs).map(([k,v]) => [
      k, v==null?null:[0,1,2,3].map(sh => dmgramp[(v >> (sh*2)) & 3])
    ]));
    // swatch de la rampa
    const cols = 4, cell = 32, W = cols*cell, H = 16+cell;
    const rgba = Buffer.alloc(W*H*4, 255);
    label(rgba, W, "DMG RAMP");
    dmgramp.forEach((h, i) => {
      const r = parseInt(h.slice(1,3),16), g = parseInt(h.slice(3,5),16), b = parseInt(h.slice(5,7),16);
      for (let y=0;y<cell;y++) for (let x=0;x<cell;x++) { const d=(((16+y)*W)+(i*cell+x))*4; rgba[d]=r; rgba[d+1]=g; rgba[d+2]=b; rgba[d+3]=255; }
    });
    writeRetry(path.join(dir, `${base}_palette.png`), encodePng(W,H,rgba));
  }

  const jsonPath = path.join(dir, `${base}_palette.json`);
  writeRetry(jsonPath, JSON.stringify(out, null, 1));
  const lines = [`# ${out.rom} — paleta extraída (rompalette.mjs, ${frames} frames, cGBC=${out.cGBC})`, `# kind: ${out.kind}`];
  if (out.note) lines.push(`# ${out.note}`);
  if (out.bgPalettes) {
    lines.push("", "## BG (paletas 0-7)");
    out.bgPalettes.forEach(p => lines.push(`BG${p.index}: ${p.colors.join(" ")}   raw: ${p.raw.join(" ")}`));
    lines.push("", "## OBJ (paletas 0-7)");
    out.objPalettes.forEach(p => lines.push(`OBJ${p.index}: ${p.colors.join(" ")}   raw: ${p.raw.join(" ")}`));
  } else {
    lines.push(`BGP=${out.registers.BGP} OBP0=${out.registers.OBP0} OBP1=${out.registers.OBP1}`);
    lines.push(`rampa: ${out.dmgReferenceRamp.join(" ")}`);
    for (const [k,v] of Object.entries(out.dmgShadeMap)) lines.push(`${k} map: ${v ? v.join(" ") : "n/a"}`);
  }
  writeRetry(path.join(dir, `${base}_palette.txt`), lines.join("\r\n"));
  return { rom: out.rom, kind: out.kind, json: `${base}_palette.json`, txt: `${base}_palette.txt`, png: `${base}_palette.png` };
}

const frames = process.argv[3] ? parseInt(process.argv[3], 10) : 300;
for (const rom of process.argv.slice(2).filter(a => /^\d/.test(a) ? false : true)) {
  console.log(JSON.stringify(await extract(rom, frames), null, 1));
}
