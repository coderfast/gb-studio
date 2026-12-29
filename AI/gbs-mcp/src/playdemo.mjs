#!/usr/bin/env node
// Demo de playtest: título -> misión -> caminar -> disparar, con screenshots y medición de píxeles cambiantes.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GbSession } from "./emulator.mjs";
import { decodePng } from "./png.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, "..", "out");
const ROM = process.argv[2] || path.join(OUT, "game.gb");

function diffPng(a, b) {
  const A = decodePng(fs.readFileSync(a)), B = decodePng(fs.readFileSync(b));
  let n = 0;
  for (let i = 0; i < A.data.length; i += 4) {
    if (A.data[i] !== B.data[i] || A.data[i+1] !== B.data[i+1] || A.data[i+2] !== B.data[i+2]) n++;
  }
  return n;
}
const s = new GbSession();
console.log("load:", s.load(ROM));
s.run(120);
const t = s.screenshot(path.join(OUT, "demo_0_title.png")); console.log("title:", t.path);

s.press("a", { holdFrames: 4, frames: 120 });
const m = s.screenshot(path.join(OUT, "demo_1_mission.png")); console.log("mission:", m.path);

s.press("right", { holdFrames: 120, frames: 10 });
const w = s.screenshot(path.join(OUT, "demo_2_walk.png")); console.log("walk:", w.path);

s.press("b", { holdFrames: 4, frames: 30 });
const f = s.screenshot(path.join(OUT, "demo_3_shoot.png")); console.log("shoot:", f.path);

console.log("pixeles cambiados title->mission:", diffPng(t.path, m.path));
console.log("pixeles cambiados mission->walk:", diffPng(m.path, w.path));
console.log("pixeles cambiados walk->shoot:", diffPng(w.path, f.path));
console.log("status:", s.status());
