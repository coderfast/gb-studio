// Compilación headless con el CLI oficial de GB Studio (fuente: AI/tools/gb-studio).
// El CLI se genera con `npm run make:cli` -> out/cli/gb-studio-cli.js
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_CLI = process.env.GBS_CLI ||
  path.join(__dirname, "..", "..", "tools", "gb-studio", "out", "cli", "gb-studio-cli.js");
const MCP_OUT = path.join(__dirname, "..", "out");

// Carpeta de buildTools de esta plataforma (p. ej. la de win32 x64 o linux x64):
// misma nomenclatura que los bundles de <GBS_ROOT>/buildTools.
const platformBuildToolsDir = () => `${process.platform}-${process.arch}`;
// El binario del compilador lleva .exe solo en Windows.
const lccBinaryName = () => (process.platform === "win32" ? "lcc.exe" : "lcc");

function run(cmd, args, { cwd, timeoutMs, env }) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [cmd, ...args], { cwd, windowsHide: true, env });
    let out = "", err = "";
    const kill = setTimeout(() => { child.kill(); }, timeoutMs);
    child.stdout.on("data", (d) => { out += d.toString(); });
    child.stderr.on("data", (d) => { err += d.toString(); });
    child.on("close", (code) => { clearTimeout(kill); resolve({ code, out, err }); });
    child.on("error", (e) => { clearTimeout(kill); resolve({ code: -1, out, err: err + "\n" + e.message }); });
  });
}

function findRoms(dir) {
  const out = [];
  const walk = (d) => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(gb|gbc)$/i.test(e.name)) out.push({ file: p, mtime: fs.statSync(p).mtimeMs, size: fs.statSync(p).size });
    }
  };
  walk(dir);
  return out.sort((a, b) => b.mtime - a.mtime);
}


// Parche Windows del CLI: detecta su rootDir con lastIndexOf("out/cli") (slash normal);
// en Windows __dirname lleva backslashes -> raiz vacia -> rootDir mal resuelto. Idempotente.
export function ensureCliWindowsPatch() {
  const st = cliStatus();
  if (!st.cliExists) return { patched: false, reason: "no cli" };
  const dir = path.dirname(st.cli);
  const files = [st.cli, path.join(dir, "buildWorker.js")];
  const results = {};
  // Dos contextos: codigo crudo (comillas normales) y codigo dentro de string escapado (\").
  // Tras resolver debe quedar __dirname.lastIndexOf("out\\cli") en el codigo evaluado.
  const pairs = [
    ['__dirname.lastIndexOf("out/cli")',
     'Math.max(__dirname.lastIndexOf("out\\\\cli"), __dirname.lastIndexOf("out/cli"))'],
    ['const isCli = __dirname.indexOf("out/cli") > -1;',
     'const isCli = __dirname.indexOf("out\\\\cli") > -1 || __dirname.indexOf("out/cli") > -1;'],
    ['__dirname.lastIndexOf(\\"out/cli\\")',
     'Math.max(__dirname.lastIndexOf(\\"out\\\\\\\\cli\\"), __dirname.lastIndexOf(\\"out/cli\\"))'],
    ['const isCli = __dirname.indexOf(\\"out/cli\\") > -1;',
     'const isCli = __dirname.indexOf(\\"out\\\\\\\\cli\\") > -1 || __dirname.indexOf(\\"out/cli\\") > -1;']
  ];
  for (const f of files) {
    if (!fs.existsSync(f)) { results[path.basename(f)] = "ausente"; continue; }
    let src = fs.readFileSync(f, "utf8");
    let n = 0;
    for (const [needle, repl] of pairs) {
      if (src.includes(needle)) { n += src.split(needle).length - 1; src = src.split(needle).join(repl); }
    }
    if (n) fs.writeFileSync(f, src, "utf8");
    results[path.basename(f)] = n || "sin cambios";
  }
  return { patched: true, replaced: results };
}

// Los binarios del toolchain (gbdk, mod2gbt) NO estan en el repo; viven dentro de app.asar.
// Los copia desde la extraccion temporal si hace falta (fuente permanente: resources/app.asar).
export function ensureBuildTools() {
  const st = cliStatus();
  const plat = platformBuildToolsDir();
  const platDir = path.join(st.sourceRepo, "buildTools", plat);
  const lcc = path.join(platDir, "gbdk", "bin", lccBinaryName());
  if (fs.existsSync(lcc)) return { ok: true, source: "repo" };
  const tmpRoot = path.join(os.tmpdir(), "gbstudio-app", "buildTools");
  const src = fs.existsSync(path.join(tmpRoot, plat, "gbdk", "bin", lccBinaryName())) ? tmpRoot : null;
  if (!src) {
    throw new Error(`No se encuentra el toolchain (gbdk) para ${plat}. Extrae resources/app.asar con: npx --yes @electron/asar extract "<GBStudio>/resources/app.asar" "${path.join(os.tmpdir(), "gbstudio-app")}" y vuelve a intentarlo.`);
  }
  fs.mkdirSync(platDir, { recursive: true });
  fs.cpSync(path.join(src, plat), platDir, { recursive: true });
  return { ok: true, source: src };
}
export function cliStatus() {
  const cli = DEFAULT_CLI;
  const repo = path.join(__dirname, "..", "..", "tools", "gb-studio");
  return {
    cli, cliExists: fs.existsSync(cli),
    sourceRepo: repo, sourceExists: fs.existsSync(repo),
    sourceReady: fs.existsSync(path.join(repo, "node_modules")),
    hint: fs.existsSync(cli) ? "listo" : "falta: npm install + npm run make:cli en tools/gb-studio"
  };
}

// Build real. Si el CLI no existe tira error con instrucciones (nunca lanza installs solo).
// CLI: node gb-studio-cli.js make:rom <project.gbsproj> <destino.gb> -v
export async function buildRom({ projectDir, outputDir, timeoutMs = 300000 } = {}) {
  ensureCliWindowsPatch();
  ensureBuildTools();
  const st = cliStatus();
  if (!st.cliExists) {
    throw new Error(`CLI no encontrado en ${st.cli}. ${st.sourceExists ? "Ejecuta en AI/tools/gb-studio: corepack yarn install && corepack yarn run make:cli" : "Falta clonar la fuente en AI/tools/gb-studio"}`);
  }
  if (!projectDir) throw new Error("projectDir requerido");
  const projectFile = path.join(projectDir, "project.gbsproj");
  if (!fs.existsSync(projectFile)) throw new Error(`no es un proyecto GB Studio: ${projectDir}`);

  fs.mkdirSync(MCP_OUT, { recursive: true });
  const dest = path.join(MCP_OUT, "game.gb");
  const t0 = Date.now();
  // EVITA la descarga de electron en runtime: el import { app } from "electron" del CLI
  // solo necesita que require() no se cuelgue (app queda undefined y el CLI lo tolera).
  const env = { ...process.env, ELECTRON_OVERRIDE_DIST_PATH: path.join(MCP_OUT, "_electron_stub") };
  const r = await run(st.cli, ["make:rom", projectFile, dest, "-v"], { cwd: path.dirname(st.cli), timeoutMs, env });
  const durationMs = Date.now() - t0;
  const log = (r.out + "\n" + r.err).trim();
  const lines = log.split(/\r?\n/).filter(Boolean);

  // sidecars del build (símbolos/mapa) desde <tmpdir>/_gbsbuild/build/rom (make:rom solo copia el .gb)
  try {
    const tmpRomDir = path.join(os.tmpdir(), "_gbsbuild", "build", "rom");
    if (fs.existsSync(tmpRomDir)) {
      for (const ext of [".sym", ".map"]) {
        const s = path.join(tmpRomDir, "game" + ext);
        if (fs.existsSync(s)) fs.copyFileSync(s, path.join(MCP_OUT, "game" + ext));
      }
    }
  } catch { /* no fatal: sin símbolos sigue funcionando */ }
  const fresh = fs.existsSync(dest) && fs.statSync(dest).mtimeMs >= t0 - 2000;
  if (r.code !== 0 || !fresh) {
    return {
      ok: false, code: r.code, durationMs,
      error: !fresh ? "no se generó la ROM en el destino" : `CLI exit code ${r.code}`,
      tail: lines.slice(-40)
    };
  }
  return {
    ok: true, code: r.code, durationMs,
    rom: dest, playtestRom: dest, bytes: fs.statSync(dest).size,
    warnings: lines.filter(l => /warn|error|fail/i.test(l)).slice(0, 20),
    tail: lines.slice(-15)
  };
}
