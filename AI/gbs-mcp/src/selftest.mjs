#!/usr/bin/env node
// Selftest de gbs-mcp contra el proyecto real. Uso:
//   node src/selftest.mjs [ruta ROM opcional]
import { compress8bitNumberArray, decompress8bitNumberString, checkRle } from "./rle.mjs";
import { decodePng, encodePng } from "./png.mjs";
import { validateProject, backgroundInfo, spriteInfo, sceneInfo } from "./validate.mjs";
import { editResource, writeRleField, createResource } from "./edit.mjs";
import { parseHeader, parseSym } from "./gbrom.mjs";
import { disasm, formatLines } from "./sm83.mjs";
import { GbSession } from "./emulator.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = process.env.GBS_PROJECT ||
  path.join(__dirname, "..", "..", "..", "NotAHeroGB");
let failures = 0;
function check(name, cond, detail = "") {
  if (cond) console.log(`PASS  ${name}${detail ? " — " + detail : ""}`);
  else { failures++; console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`); }
}

// 1) RLE
{
  const arr = [0,0,0,15,15,3,0,0,0,0,0];
  const c = compress8bitNumberArray(arr);
  const d = decompress8bitNumberString(c);
  check("rle roundtrip sintetico", d.length === arr.length && d.every((v,i)=>v===arr[i]), `enc="${c}"`);
}

// 2) PNG decode/encode con asset real
{
  const png = path.join(PROJECT, "assets", "backgrounds", "platform_path.png");
  const img = decodePng(fs.readFileSync(png));
  check("png decode platform_path", img.width === 1288 && img.height === 144, `${img.width}x${img.height}`);
  const enc = encodePng(img.width, img.height, img.data);
  const back = decodePng(enc);
  check("png encode->decode roundtrip", back.width === img.width && back.data.equals(img.data));
}

// 3) validate_project
{
  const r = validateProject(PROJECT);
  check("validate_project ok", r.ok, r.ok ? JSON.stringify(r.stats) : r.errors.slice(0,6).join(" | "));
  if (r.warnings.length) console.log(`      warnings(${r.warnings.length}): ${r.warnings.slice(0,4).join(" | ")}`);
}

// 4) background_info
{
  const r = backgroundInfo(path.join(PROJECT, "assets", "backgrounds", "platform_path.png"));
  check("background_info", r.ok, `tiles=${r.tiles} unicos=${r.uniqueTiles} colores=${r.distinctColors}`);
}

// 5) sprite preview
{
  const r = spriteInfo(path.join(PROJECT, "assets", "sprites", "player.png"));
  check("sprite_info player", r.ok && r.visibleColors <= 3, `colores visibles=${r.visibleColors}`);
  const outDir = path.join(__dirname, "..", "out");
  fs.mkdirSync(outDir, { recursive: true });
  // preview rapido via validate.spriteInfo+manual: usamos la tool del server indirectamente no; aqui solo dims
}

// 6) scene_info mission1
{
  const r = sceneInfo(PROJECT, "mission1");
  check("scene_info mission1", r.ok, r.ok ? `${r.type} ${r.size} solidos=${r.collisions.solid} actores=${r.actors.length} triggers=${r.triggers.length}` : r.error);
}

// 7) edit tools en mini-proyecto temporal (no toca el proyecto real)
{
  const tmp = path.join(__dirname, "..", "out", "edit_test");
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(path.join(tmp, "project", "scenes", "s1"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "project.gbsproj"),
    JSON.stringify({ _resourceType: "project", name: "edit_test", author: "t", notes: "", _version: "4.1.0", _release: "1" }, null, 2));
  const sceneFile = path.join(tmp, "project", "scenes", "s1", "scene.gbsres");
  const created = createResource(sceneFile, {
    _resourceType: "scene", id: "11111111-1111-4111-8111-111111111111", name: "s1",
    type: "TOPDOWN", width: 4, height: 2, backgroundId: "", paletteIds: [], spritePaletteIds: [],
    collisions: "", script: [], playerHit1Script: [], playerHit2Script: [], playerHit3Script: []
  });
  check("create_resource", created.id.includes("111111"), created.file);
  const edited = editResource(sceneFile, { name: "renombrada" });
  check("edit_resource", JSON.parse(fs.readFileSync(sceneFile, "utf8")).name === "renombrada", `changed=${edited.changed}`);
  const rle = writeRleField(sceneFile, "collisions", [0, 0, 15, 15, 0, 0, 0, 0]);
  check("write_rle_field", rle.encodedLength > 0 && rle.solid === 2, `enc=${rle.encodedLength} solid=${rle.solid}`);
  let threw = false;
  try { writeRleField(sceneFile, "collisions", [0, 0]); } catch { threw = true; }
  check("write_rle_field rechaza longitud mala", threw);
}

// 8) ROM: cabecera, símbolos, desensamblado
{
  const romPath = path.join(__dirname, "..", "out", "game.gb");
  if (fs.existsSync(romPath)) {
    const h = parseHeader(fs.readFileSync(romPath));
    check("rom_header ok", h.ok === true);
    check("rom_header title", h.title === "NOTAHEROGB", h.title);
    check("rom_header mapper mbc5", h.mapper === "mbc5" && h.features.includes("battery"), `${h.cartridgeType}`);
    check("rom_header tamano", h.declaredRomBytes === h.romBytes && h.romBytes === 131072, `${h.declaredRomBytes}/${h.romBytes}`);
    check("rom_header logo+checksums", h.nintendoLogo === "match" && h.headerChecksum.status === "match" && h.globalChecksum.status === "match");
    check("rom_header entry (JP o JR)", h.entryJumpTarget != null, `${h.entryHex} -> ${h.entryJumpTarget}`);

    const symPath = path.join(__dirname, "..", "out", "game.sym");
    let sym = null;
    if (fs.existsSync(symPath)) {
      sym = parseSym(fs.readFileSync(symPath, "utf8"));
      check("sym parse", sym.list.length > 500, `${sym.list.length} simbolos`);
      check("sym contiene _rRAMG", [...sym.byKey.values()].includes("_rRAMG"));
    } else {
      console.log("SKIP  sym (game.sym ausente — vuelve a compilar para regenerarlo)");
    }

    const rows = disasm(fs.readFileSync(romPath), { bank: 0, start: 0x100, count: 40, sym });
    check("disasm nº instrucciones", rows.length >= 30, `${rows.length}`);
    check("disasm arranca con control de flujo", /^(NOP|JP |JR )/.test(rows[0].text), rows[0].text);
    check("disasm sin errores ni textos vacios", rows.every(r => !r.error && r.text && r.text.indexOf("undefined") < 0));
    const txt = formatLines(rows);
    check("disasm formato", /^00:0100:\s+[0-9a-f]{2}/m.test(txt) && /(JR|JP) \$[0-9A-F]{4}/.test(txt), txt.split("\n")[1]);
  } else {
    console.log("SKIP  rom tests (sin out/game.gb; ejecuta gbs_build_rom)");
  }
}

// 9) playtest opcional con ROM
const rom = process.argv[2];
if (rom) {
  try {
    const s = new GbSession();
    const l = s.load(rom);
    check("playtest_load", l.ok, `${l.rom} ${l.size}b`);
    const run = s.run(30);
    check("playtest_run 30 frames", run.framesObserved === run.requested, JSON.stringify(run));
    const shot = s.screenshot(path.join(__dirname, "..", "out", "selftest.png"), { scale: 3 });
    check("playtest_screenshot", fs.existsSync(shot.path), shot.path);
  } catch (e) { check("playtest", false, e.message); }
} else {
  console.log("SKIP  playtest (sin ROM; pasa una ruta: node src/selftest.mjs <rom.gb>)");
}

console.log(failures ? `\n${failures} fallo(s)` : "\nTODO OK");
process.exit(failures ? 1 : 0);
