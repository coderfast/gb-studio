// Importación de assets (W5): coloca el fichero en <project>/assets/<cat>/ y escribe su
// record .gbsres con el MISMO esquema que los records existentes y que load*Data genera
// (el loader globbea el FICHERO como fuente de verdad; el record aporta id/symbol estables).
// Música fase A = misma vía (category "music", .uge/.mod).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { decodePng } from "./png.mjs";
import { validateProject } from "./validate.mjs";

// Réplica exacta de shared/lib/helpers/symbols.ts (toValidSymbol + genSymbol).
const toValidSymbol = (inputSymbol) => {
  const symbol = String(inputSymbol || "symbol")
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "_")
    .replace(/[_]+/g, "_")
    .substring(0, 27);
  return symbol.match(/^\d/) ? `_${symbol}` : symbol;
};
const genSymbol = (inputSymbol, existingSymbols) => {
  const initial = toValidSymbol(inputSymbol);
  let symbol = initial;
  let count = 0;
  while (existingSymbols.has(symbol)) {
    symbol = `${initial.replace(/_[0-9]+/, "")}_${count++}`;
  }
  return symbol;
};

// category = carpeta real bajo assets/; type = _resourceType del record.
const CATEGORIES = {
  emotes: { type: "emote", image: true, prefix: "emote" },
  fonts: { type: "font", image: true, prefix: "font", sidecarJson: true },
  sprites: { type: "sprite", image: true, prefix: "sprite" },
  backgrounds: { type: "background", image: true, prefix: "background" },
  music: { type: "music", prefix: "song", extTypes: { uge: "uge", mod: "mod" } },
  sounds: { type: "sound", prefix: "sound", extTypes: { wav: "wav", vgm: "vgm", sav: "fxhammer" } },
};

export function importAsset({ category, sourceFile, projectDir, name, overwrite = false } = {}) {
  const cat = CATEGORIES[category];
  if (!cat) throw new Error(`import_asset: category inválida "${category}" (opciones: ${Object.keys(CATEGORIES).join(", ")})`);
  if (!sourceFile) throw new Error("import_asset: sourceFile requerido");
  const src = path.resolve(sourceFile);
  if (!fs.existsSync(src) || !fs.statSync(src).isFile()) throw new Error(`import_asset: no existe el fichero ${src}`);
  if (!projectDir) throw new Error("import_asset: projectDir requerido");
  const project = path.resolve(projectDir);
  if (!fs.existsSync(path.join(project, "project.gbsproj"))) throw new Error(`import_asset: no es un proyecto GB Studio: ${project}`);

  const assetsDir = path.join(project, "assets", category);
  fs.mkdirSync(assetsDir, { recursive: true });

  const file = path.basename(src);
  const destFile = path.join(assetsDir, file);
  const destRecord = `${destFile}.gbsres`;
  if ((fs.existsSync(destFile) || fs.existsSync(destRecord)) && !overwrite) {
    throw new Error(`import_asset: ${file} ya existe en assets/${category}/ (overwrite:true para reemplazar)`);
  }
  fs.copyFileSync(src, destFile);

  // Sidecar .json de las fuentes (fonts: gbs-mono.png → gbs-mono.json)
  let sidecar = null;
  if (cat.sidecarJson && file.toLowerCase().endsWith(".png")) {
    const side = `${src.slice(0, -4)}.json`;
    if (fs.existsSync(side)) {
      const sideDest = path.join(assetsDir, path.basename(side));
      fs.copyFileSync(side, sideDest);
      sidecar = path.basename(side);
    }
  }

  const ext = file.includes(".") ? file.split(".").pop().toLowerCase() : "";
  const baseName = file.replace(/\.[^.]+$/, "");
  const displayName = name || baseName;

  // Símbolo único dentro de la carpeta (colisiones .mod/.uge del mismo nombre → _0, _1…)
  const existing = new Set();
  for (const f of fs.readdirSync(assetsDir)) {
    if (!f.endsWith(".gbsres") || f === path.basename(destRecord)) continue;
    try {
      const j = JSON.parse(fs.readFileSync(path.join(assetsDir, f), "utf8"));
      if (j.symbol) existing.add(j.symbol);
    } catch { /* record ajeno ilegible: ignorar */ }
  }

  const record = {
    _resourceType: cat.type,
    id: crypto.randomUUID(),
    name: displayName,
    symbol: genSymbol(`${cat.prefix}_${displayName}`, existing),
  };
  if (cat.image) {
    const img = decodePng(fs.readFileSync(destFile));
    record.width = img.width;
    record.height = img.height;
  }
  if (cat.extTypes) {
    const t = cat.extTypes[ext];
    if (!t) throw new Error(`import_asset: extensión ".${ext}" no soportada en ${category} (acepta: ${Object.keys(cat.extTypes).join(", ")})`);
    record.type = t;
    if (category === "music") record.settings = {};
    if (category === "sounds" && t === "fxhammer") record.numEffects = 1;
  }
  record.filename = file;

  fs.writeFileSync(destRecord, `${JSON.stringify(record, null, 2)}\n`, "utf8");

  const validation = validateProject(project);
  return {
    ok: true,
    file: destFile,
    record: destRecord,
    sidecar,
    resource: record,
    validation: { ok: validation.ok, errors: validation.errors, warnings: validation.warnings, stats: validation.stats },
  };
}
