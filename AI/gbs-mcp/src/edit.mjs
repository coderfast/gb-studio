// Edición validada de recursos GB Studio.
// Toda escritura revalida el proyecto (si el fichero pertenece a uno) y devuelve el resultado.
import fs from "node:fs";
import path from "node:path";
import { compress8bitNumberArray, decompress8bitNumberString } from "./rle.mjs";
import { validateProject } from "./validate.mjs";

export function projectRootOf(file) {
  let dir = path.dirname(path.resolve(file));
  for (let i = 0; i < 12; i++) {
    if (fs.existsSync(path.join(dir, "project.gbsproj"))) return dir;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

function readJson(file) {
  const abs = path.resolve(file);
  if (!fs.existsSync(abs)) throw new Error(`no existe: ${abs}`);
  try { return { abs, json: JSON.parse(fs.readFileSync(abs, "utf8")) }; }
  catch (e) { throw new Error(`JSON invalido en ${abs}: ${e.message}`); }
}
function writeJson(abs, json) {
  fs.writeFileSync(abs, JSON.stringify(json, null, 2) + "\n", "utf8");
}
function revalidate(abs) {
  const root = projectRootOf(abs);
  if (!root) return null;
  const v = validateProject(root);
  return { projectDir: root, ok: v.ok, errors: v.errors, warnings: v.warnings, stats: v.stats };
}

// Fusiona claves de nivel superior. `set: {clave: valor}`; valor null => borrar la clave.
export function editResource(file, set) {
  if (!set || typeof set !== "object" || Array.isArray(set)) throw new Error("set debe ser un objeto {clave: valor}");
  const { abs, json } = readJson(file);
  const before = {};
  const changed = [];
  for (const [k, v] of Object.entries(set)) {
    before[k] = json[k] in json ? JSON.parse(JSON.stringify(json[k])) : undefined;
    if (v === null) delete json[k];
    else json[k] = v;
    changed.push(k);
  }
  writeJson(abs, json);
  return {
    file: abs, changed,
    validation: revalidate(abs),
    note: before !== undefined ? "before guarda los valores previos de las claves tocadas" : undefined,
    before
  };
}

// Escribe un campo RLE (collisions o tileColors) comprobando la longitud esperada.
export function writeRleField(file, field, values) {
  if (field !== "collisions" && field !== "tileColors") throw new Error("field debe ser 'collisions' o 'tileColors'");
  if (!Array.isArray(values) || values.some(v => !Number.isInteger(v) || v < 0 || v > 255)) {
    throw new Error("values debe ser un array de enteros 0..255");
  }
  const { abs, json } = readJson(file);
  const w = json.width, h = json.height;
  if (!w || !h) throw new Error("el recurso no tiene width/height");
  const expected = w * h;
  if (values.length !== expected) throw new Error(`values.length=${values.length}, esperado ${w}x${h}=${expected}`);
  const before = json[field];
  json[field] = compress8bitNumberArray(values);
  writeJson(abs, json);
  const hist = {};
  if (field === "tileColors") for (const v of values) hist[v] = (hist[v] || 0) + 1;
  const solid = field === "collisions" ? values.filter(v => v !== 0).length : undefined;
  return {
    file: abs, field, expected, encodedLength: json[field].length,
    beforeLength: typeof before === "string" ? before.length : null,
    solid, slotHistogram: hist,
    validation: revalidate(abs)
  };
}

// Crea un recurso nuevo (fichero JSON con _resourceType e id).
export function createResource(file, json) {
  if (!json || typeof json !== "object") throw new Error("json requerido");
  if (!json._resourceType) throw new Error("falta _resourceType");
  const abs = path.resolve(file);
  if (fs.existsSync(abs)) throw new Error(`ya existe: ${abs} (usa edit_resource)`);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  if (!json.id) json.id = crypto.randomUUID();
  writeJson(abs, json);
  return { file: abs, id: json.id, _resourceType: json._resourceType, validation: revalidate(abs) };
}
import crypto from "node:crypto";
