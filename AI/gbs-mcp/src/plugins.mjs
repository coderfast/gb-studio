// Colocación de plugins del proyecto (W5): <project>/plugins/<nombre>/plugin.json.
// Regla de validez = la del loader REAL (lib/pluginManager/project.ts): JSON que parsea
// y contiene "version" como string (getPluginsInProject lo globbea como **/plugin.json
// desde la raíz del proyecto y sólo acepta esos).
import fs from "node:fs";
import path from "node:path";
import { validateProject } from "./validate.mjs";

function findPluginManifests(projectRoot) {
  const found = [];
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name === "node_modules") continue;
        walk(p);
      } else if (e.name === "plugin.json") found.push(p);
    }
  };
  walk(projectRoot);
  return found;
}

export function installPlugin({ sourceDir, projectDir, name, overwrite = false } = {}) {
  if (!sourceDir) throw new Error("install_plugin: sourceDir requerido");
  const src = path.resolve(sourceDir);
  if (!fs.existsSync(src) || !fs.statSync(src).isDirectory()) {
    throw new Error(`install_plugin: no es una carpeta: ${src}`);
  }
  const srcManifest = path.join(src, "plugin.json");
  if (!fs.existsSync(srcManifest)) throw new Error(`install_plugin: falta ${srcManifest}`);
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(srcManifest, "utf8"));
  } catch (e) {
    throw new Error(`install_plugin: plugin.json inválido: ${e.message}`);
  }
  // Misma regla que getPluginsInProject (lib/pluginManager/project.ts L17)
  if (!("version" in manifest) || typeof manifest.version !== "string") {
    throw new Error('install_plugin: manifest inválido — el loader real exige "version" como string');
  }
  if (!projectDir) throw new Error("install_plugin: projectDir requerido");
  const project = path.resolve(projectDir);
  if (!fs.existsSync(path.join(project, "project.gbsproj"))) {
    throw new Error(`install_plugin: no es un proyecto GB Studio: ${project}`);
  }

  const pluginName = name || path.basename(src);
  if (!/^[A-Za-z0-9._-]+$/.test(pluginName)) {
    throw new Error(`install_plugin: nombre de plugin inválido "${pluginName}" (usa letras/dígitos/. _ -)`);
  }
  const dest = path.join(project, "plugins", pluginName);
  if (fs.existsSync(dest)) {
    if (!overwrite) throw new Error(`install_plugin: ${dest} ya existe (overwrite:true para reinstalar)`);
    fs.rmSync(dest, { recursive: true, force: true });
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true });

  // Re-descubrimiento con la MISMA regla del loader (todas las carpetas del proyecto)
  const installed = findPluginManifests(project).map((p) => {
    const rel = path.relative(path.join(project, "plugins"), p).split(path.sep).join("/");
    const m = JSON.parse(fs.readFileSync(p, "utf8"));
    return { manifest: path.relative(project, p).split(path.sep).join("/"), version: m.version, name: m.name ?? null, id: rel };
  });
  const validation = validateProject(project);
  return {
    ok: true,
    dest,
    manifest,
    installed,
    validation: { ok: validation.ok, errors: validation.errors, warnings: validation.warnings, stats: validation.stats },
  };
}
