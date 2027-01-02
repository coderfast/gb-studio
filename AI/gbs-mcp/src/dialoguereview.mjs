// Dialogue review (W6): inventario de TODOS los EVENT_TEXT del proyecto (capa A).
// Recorre cualquier .gbsres bajo <project>/project (scripts, escenas, actores, triggers,
// prefabs…) buscando objetos {command:"EVENT_TEXT"} a cualquier profundidad (los arrays
// anidados/children se visitan); las cadenas tipo favoriteEvents NO cuentan (no son
// objetos de evento).
import fs from "node:fs";
import path from "node:path";

function walkFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(p, out);
    else if (e.name.endsWith(".gbsres")) out.push(p);
  }
  return out;
}

function walkEvents(value, visit, trail = []) {
  if (Array.isArray(value)) {
    value.forEach((item, i) => walkEvents(item, visit, [...trail, i]));
    return;
  }
  if (!value || typeof value !== "object") return;
  if (value.command === "EVENT_TEXT") {
    const where = trail
      .map((t) => (typeof t === "number" ? `[${t}]` : `.${t}`))
      .join("")
      .replace(/^\./, "");
    visit(value, where || "$");
    // EVENT_TEXT no anida eventos: seguir igual por si acaso (children)
  }
  for (const [k, v] of Object.entries(value)) {
    if (k === "args" || k === "id") continue;
    if (v && typeof v === "object") walkEvents(v, visit, [...trail, k]);
  }
}

const textPreview = (text) => {
  if (Array.isArray(text)) {
    return text.map((t) => (typeof t === "string" ? t : `<${t && t.type ? t.type : "value"}>`)).join("");
  }
  return typeof text === "string" ? text : text == null ? "" : JSON.stringify(text);
};

export function dialogueReview({ projectDir, limit = 500 } = {}) {
  if (!projectDir) throw new Error("dialogue_review: projectDir requerido");
  const project = path.resolve(projectDir);
  if (!fs.existsSync(path.join(project, "project.gbsproj"))) {
    throw new Error(`dialogue_review: no es un proyecto GB Studio: ${project}`);
  }
  const entries = [];
  const files = walkFiles(path.join(project, "project"));
  let truncated = false;
  for (const f of files) {
    let json;
    try {
      json = JSON.parse(fs.readFileSync(f, "utf8"));
    } catch {
      continue; // ficheros ilegibles los ignora el validador también
    }
    walkEvents(json, (event, where) => {
      if (entries.length >= limit) {
        truncated = true;
        return;
      }
      const text = event.args ? event.args.text : undefined;
      entries.push({
        file: path.relative(project, f).split(path.sep).join("/"),
        path: where || "$",
        text: textPreview(text),
        raw: text,
      });
    });
  }
  return {
    ok: true,
    projectDir: project,
    filesScanned: files.length,
    count: entries.length,
    truncated,
    entries,
  };
}
