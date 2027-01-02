// Eject (W4) — equivalente a los menús Advanced → Eject Engine / Eject Project Build /
// Eject Project Data. Fuentes: el MISMO `appData/` del repo (idéntico al contenido del
// resources/app.asar empaquetado — cero dependencias, sin parsear asar) para el motor;
// build/data = CLI `export` del repo (misma ruta que el programa).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { exportGbdk } from "./build.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, "..", "..", "..");

function countFiles(dir) {
  let n = 0;
  const walk = (d) => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else n++;
    }
  };
  walk(dir);
  return n;
}

export async function eject({ component, projectDir, outputDir, overwrite = false } = {}) {
  if (!["engine", "build", "data"].includes(component)) {
    throw new Error('eject: component debe ser "engine" | "build" | "data"');
  }
  const base = outputDir ? path.resolve(outputDir) : path.join(__dirname, "..", "out", "eject");
  const dest = path.join(base, component);

  // engine: copia src/include/engine.json desde <repo>/appData/engine (fuente del asar)
  if (component === "engine") {
    const engineRoot = path.join(REPO_ROOT, "appData", "engine");
    const gbvm = path.join(engineRoot, "gbvm");
    const meta = path.join(engineRoot, "engine.json");
    const sources = [path.join(gbvm, "src"), path.join(gbvm, "include"), meta];
    for (const s of sources) {
      if (!fs.existsSync(s)) throw new Error(`eject engine: falta ${s} (¿corepack yarn fetch-deps?)`);
    }
    if (fs.existsSync(dest)) {
      if (!overwrite && fs.readdirSync(dest).length > 0) {
        throw new Error(`eject engine: ${dest} ya existe y no está vacío (overwrite:true para regenerar)`);
      }
      fs.rmSync(dest, { recursive: true, force: true });
    }
    fs.mkdirSync(path.join(dest, "src"), { recursive: true });
    fs.mkdirSync(path.join(dest, "include"), { recursive: true });
    fs.cpSync(path.join(gbvm, "src"), path.join(dest, "src"), { recursive: true });
    fs.cpSync(path.join(gbvm, "include"), path.join(dest, "include"), { recursive: true });
    fs.copyFileSync(meta, path.join(dest, "engine.json"));
    return {
      ok: true, component, dest,
      files: countFiles(dest),
      hasEngineJson: fs.existsSync(path.join(dest, "engine.json")),
      srcFiles: countFiles(path.join(dest, "src")),
      includeFiles: countFiles(path.join(dest, "include")),
    };
  }

  // build / data: CLI export (full / -d). El dest lo crea/regenera exportGbdk.
  if (!projectDir) throw new Error(`eject ${component}: projectDir requerido (el CLI compila el proyecto)`);
  if (fs.existsSync(dest)) {
    if (!overwrite && fs.readdirSync(dest).length > 0) {
      throw new Error(`eject ${component}: ${dest} ya existe y no está vacío (overwrite:true para regenerar)`);
    }
    fs.rmSync(dest, { recursive: true, force: true });
  }
  const res = await exportGbdk({ projectDir, outputDir: dest, onlyData: component === "data", overwrite: true });
  return {
    ok: res.ok, component, dest: res.dest,
    files: res.files, bytes: res.bytes,
    error: res.error, tail: res.tail,
  };
}
