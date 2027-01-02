// Validacion de proyecto GB Studio + analisis de assets.
import fs from "node:fs";
import path from "node:path";
import { decompress8bitNumberString, checkRle } from "./rle.mjs";
import { decodePng } from "./png.mjs";

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
function readJson(p) {
  try { return { ok: true, json: JSON.parse(fs.readFileSync(p, "utf8")) }; }
  catch (e) { return { ok: false, error: e.message }; }
}
const isUuidLike = (s) => typeof s === "string" && /^[0-9a-f-]{36}$/i.test(s);

// Colores -> indice GBS (tileDataIndexFn / spriteDataIndexFn)
export function bgIndexOf(r, g) { return g < 65 ? 3 : g < 130 ? 2 : g < 205 ? 1 : 0; }
export function spriteIndexOf(r, g, b, a) {
  if ((g > 249 && r < 180 && b < 20) || (b >= 200 && g < 20) || a < 200) return 0; // transparente
  return g >= 205 ? 1 : g >= 130 ? 2 : 3;
}

export function validateProject(projectDir) {
  const errors = [], warnings = [];
  const projFile = path.join(projectDir, "project.gbsproj");
  if (!fs.existsSync(projFile)) return { ok: false, errors: [`${projFile} not found`], warnings: [], stats: {} };

  const projectDirAbs = path.join(projectDir, "project");
  // Layout 4.3.3: los recursos de assets viven JUNTO al PNG como `<png>.gbsres`
  // (la app empaquetada migra desde la ubicación clásica project/<tipo>/ al abrir+guardar).
  // Se escanean ambas raíces para seguir soportando también el layout clásico.
  const files = [
    ...walk(projectDirAbs),
    ...walk(path.join(projectDir, "assets")),
  ].filter(f => /\.(gbsres|gbsproj)$/.test(f));
  const parsed = new Map();
  for (const f of files) {
    const r = readJson(f);
    if (!r.ok) errors.push(`JSON invalid: ${path.relative(projectDir, f)} -> ${r.error}`);
    else parsed.set(f, r.json);
  }

  // registro de ids
  const ids = new Map(); // id -> file
  const dup = [];
  for (const [f, j] of parsed) {
    if (j && typeof j.id === "string" && j.id) {
      if (ids.has(j.id)) dup.push(`${j.id}: ${path.relative(projectDir, f)} y ${path.relative(projectDir, ids.get(j.id))}`);
      else ids.set(j.id, f);
    }
  }
  if (dup.length) errors.push(`ids duplicados: ${dup.join("; ")}`);

  const scenes = [...parsed.entries()].filter(([, j]) => j._resourceType === "scene");
  const sprites = [...parsed.entries()].filter(([, j]) => j._resourceType === "sprite");
  const backgrounds = [...parsed.entries()].filter(([, j]) => j._resourceType === "background");
  const palettes = [...parsed.entries()].filter(([, j]) => j._resourceType === "palette");
  const settings = [...parsed.entries()].find(([, j]) => j._resourceType === "settings");

  // settings.startSceneId
  if (settings) {
    const sid = settings[1].startSceneId;
    if (sid && !ids.has(sid)) errors.push(`settings.startSceneId -> escena inexistente ${sid}`);
    if (!sid) warnings.push("settings.startSceneId vacio");
  } else errors.push("falta project/settings.gbsres");

  // por escena
  let nActors = 0, nTriggers = 0;
  for (const [f, s] of scenes) {
    const rel = path.relative(projectDir, f);
    if (!s.backgroundId || !ids.has(s.backgroundId)) errors.push(`${rel}: backgroundId inexistente (${s.backgroundId})`);
    for (const p of (s.paletteIds || [])) {
      if (p && !ids.has(p)) errors.push(`${rel}: paletteId inexistente (${p})`);
    }
    for (const p of (s.spritePaletteIds || [])) {
      if (p && !ids.has(p)) errors.push(`${rel}: spritePaletteId inexistente (${p})`);
    }
    const w = s.width || 0, h = s.height || 0;
    if (typeof s.collisions === "string" && s.collisions.length) {
      const r = checkRle(s.collisions, w * h);
      if (!r.ok) errors.push(`${rel}: collisions -> ${r.errors.join(", ")}`);
    }
    // actores y triggers en carpetas de la escena
    const sceneDir = path.dirname(f);
    for (const af of walk(sceneDir)) {
      const a = readJson(af);
      if (!a.ok) { errors.push(`JSON invalid: ${path.relative(projectDir, af)}`); continue; }
      const j = a.json;
      const arel = path.relative(projectDir, af);
      if (j._resourceType === "actor") {
        nActors++;
        if (!j.prefabId && (!j.spriteSheetId || !ids.has(j.spriteSheetId))) {
          errors.push(`${arel}: spriteSheetId inexistente (${j.spriteSheetId})`);
        }
        if (j.x != null && (j.x < 0 || j.x >= w || j.y < 0 || j.y >= h)) {
          warnings.push(`${arel}: fuera de limites (${j.x},${j.y}) en escena ${w}x${h}`);
        }
      } else if (j._resourceType === "trigger") {
        nTriggers++;
        if (j.x != null && (j.x < 0 || j.y < 0 || j.x + (j.width||1) > w || j.y + (j.height||1) > h)) {
          warnings.push(`${arel}: rect fuera de limites`);
        }
      }
    }
    // scene.script: SWITCH_SCENE refs dentro de escenas
    const raw = fs.readFileSync(f, "utf8");
    for (const m of raw.matchAll(/"sceneId":\s*"([^"]+)"/g)) {
      if (!ids.has(m[1])) errors.push(`${rel}: EVENT_SWITCH_SCENE -> escena inexistente ${m[1]}`);
    }
    if (scenes.length > 1 && (!s.script || s.script.length === 0)) {
      warnings.push(`${rel}: script de escena vacio`);
    }
  }

  // referencias colgantes fuera de scenes/ (avisos: p.ej. init_menu -> menu borrado)
  for (const [f, j] of parsed) {
    if (path.dirname(f).includes(`${path.sep}scenes${path.sep}`)) continue;
    const raw = fs.readFileSync(f, "utf8");
    for (const m of raw.matchAll(/"sceneId":\s*"([^"]+)"/g)) {
      if (!ids.has(m[1])) warnings.push(`${path.relative(projectDir, f)}: referencia a escena borrada ${m[1]}`);
    }
    if (j && j._resourceType === "sprite" && j.filename) {
      const png = path.join(projectDir, "assets", "sprites", j.filename);
      if (!fs.existsSync(png)) errors.push(`sprite ${j.name}: falta PNG assets/sprites/${j.filename}`);
    }
    if (j && j._resourceType === "background" && j.filename) {
      const png = path.join(projectDir, "assets", "backgrounds", j.filename);
      if (!fs.existsSync(png)) errors.push(`background ${j.name}: falta PNG assets/backgrounds/${j.filename}`);
    }
  }

  return {
    ok: errors.length === 0,
    errors, warnings,
    stats: {
      scenes: scenes.length, actors: nActors, triggers: nTriggers,
      sprites: sprites.length, backgrounds: backgrounds.length,
      palettes: palettes.length, files: files.length
    }
  };
}

// ---- assets ----
export function backgroundInfo(pngPath) {
  const img = decodePng(fs.readFileSync(pngPath));
  if (img.width % 8 || img.height % 8) {
    return { ok: false, error: `dimensiones ${img.width}x${img.height} no multiplos de 8` };
  }
  const idxHist = [0, 0, 0, 0];
  const colors = new Set();
  for (let i = 0; i < img.data.length; i += 4) {
    const r = img.data[i], g = img.data[i+1], b = img.data[i+2];
    colors.add(`${r},${g},${b}`);
    idxHist[bgIndexOf(r, g)]++;
  }
  // tiles unicos
  const seen = new Set();
  const tw = img.width / 8, th = img.height / 8;
  for (let ty = 0; ty < th; ty++) for (let tx = 0; tx < tw; tx++) {
    let key = "";
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const p = ((ty*8+y)*img.width + tx*8+x)*4;
      key += `${img.data[p]},${img.data[p+1]},${img.data[p+2]},${img.data[p+3]};`;
    }
    seen.add(key);
  }
  const total = img.width * img.height;
  return {
    ok: true, width: img.width, height: img.height,
    tiles: tw * th, uniqueTiles: seen.size,
    distinctColors: colors.size,
    indexHistogram: { l0: idxHist[0], l1: idxHist[1], l2: idxHist[2], l3: idxHist[3] },
    warnings: [
      ...(colors.size > 6 ? [`${colors.size} colores distintos: el motor los aplasta a 4 bandas (posterizacion)`] : []),
      ...(seen.size > 560 ? [`${seen.size} tiles unicos: riesgo alto en VRAM (original sample: 523)`] : [])
    ]
  };
}

export function spriteInfo(pngPath) {
  const img = decodePng(fs.readFileSync(pngPath));
  const counts = { transparent: 0, light: 0, mid: 0, dark: 0 };
  const colors = new Set();
  for (let i = 0; i < img.data.length; i += 4) {
    const r = img.data[i], g = img.data[i+1], b = img.data[i+2], a = img.data[i+3];
    const idx = spriteIndexOf(r, g, b, a);
    if (idx === 0) counts.transparent++;
    else if (idx === 1) counts.light++;
    else if (idx === 2) counts.mid++;
    else counts.dark++;
    if (a >= 200 && !((g > 249 && r < 180 && b < 20) || (b >= 200 && g < 20))) colors.add(`${r},${g},${b}`);
  }
  return {
    ok: true, width: img.width, height: img.height,
    visibleColors: colors.size, counts,
    warnings: [
      ...(colors.size > 3 ? [`${colors.size} colores visibles (max recomendado 3 + transparente)`] : []),
      ...(img.width % 16 ? [`ancho ${img.width} no multiple de 16`] : [])
    ],
    image: img
  };
}

export function sceneInfo(projectDir, nameOrId) {
  const scenesDir = path.join(projectDir, "project", "scenes");
  const files = walk(scenesDir).filter(f => f.endsWith("scene.gbsres"));
  for (const f of files) {
    const r = readJson(f); if (!r.ok) continue;
    const s = r.json;
    if (s.id === nameOrId || path.basename(path.dirname(f)) === nameOrId || s.name === nameOrId || (s.name||"").endsWith("/" + nameOrId) || (s.name||"").startsWith(nameOrId + "/")) {
      const w = s.width, h = s.height;
      const col = (typeof s.collisions === "string" && s.collisions.length) ? checkRle(s.collisions, w*h) : null;
      // resolucion de paletas
      const palFiles = walk(path.join(projectDir, "project", "palettes")).map(readJson).filter(r => r.ok);
      const palName = (id) => {
        if (!id) return "(default)";
        const hit = palFiles.find(p => p.json.id === id);
        return hit ? `${hit.json.name} [${(hit.json.colors||[]).join(",")}]` : `MISSING:${id}`;
      };
      const sceneDir = path.dirname(f);
      const actors = walk(sceneDir).filter(a => a.endsWith(".gbsres")).map(readJson).filter(r => r.ok && r.json._resourceType === "actor");
      const triggers = walk(sceneDir).filter(a => a.endsWith(".gbsres")).map(readJson).filter(r => r.ok && r.json._resourceType === "trigger");
      let slots = null;
      const bgFile = backgroundsIndex(projectDir).get(s.backgroundId);
      if (bgFile) {
        const bg = readJson(bgFile);
        if (bg.ok && typeof bg.json.tileColors === "string") {
          const tc = decompress8bitNumberString(bg.json.tileColors);
          if (tc.length === w*h) {
            slots = {};
            for (const v of tc) slots[v] = (slots[v] || 0) + 1;
          }
        }
      }
      return {
        ok: true, id: s.id, name: s.name, type: s.type, file: path.relative(projectDir, f),
        size: `${w}x${h}`,
        collisions: col ? { count: col.count, ok: col.ok, solid: col.values.filter(v => v !== 0).length, errors: col.errors } : { count: 0 },
        paletteSlotsUsed: slots,
        paletteIds: (s.paletteIds || []).map(palName),
        actors: actors.map(a => ({ name: a.name, x: a.x, y: a.y, spriteSheetId: a.spriteSheetId, prefabId: a.prefabId })),
        triggers: triggers.map(t => ({ file: path.basename(path.dirname(f)), id: t.id, x: t.x, y: t.y, w: t.width, h: t.height }))
      };
    }
  }
  return { ok: false, error: `escena no encontrada: ${nameOrId}` };
}

function backgroundsIndex(projectDir) {
  const m = new Map();
  const roots = [
    path.join(projectDir, "project", "backgrounds"), // layout clásico
    path.join(projectDir, "assets", "backgrounds"),  // layout 4.3.3 (<png>.gbsres junto al PNG)
  ];
  for (const root of roots) {
    for (const f of walk(root)) {
      const r = readJson(f);
      if (r.ok && r.json.id) m.set(r.json.id, f);
    }
  }
  return m;
}
