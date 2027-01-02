// Compilación headless con el CLI de este repo (out/cli/gb-studio-cli.js).
// El CLI se genera con `corepack yarn make:cli` en la raíz del repo.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Raíz del repo: AI/gbs-mcp/src -> AI/gbs-mcp -> AI -> raíz.
const REPO_ROOT = path.join(__dirname, "..", "..", "..");
export const DEFAULT_CLI = process.env.GBS_CLI ||
  path.join(REPO_ROOT, "out", "cli", "gb-studio-cli.js");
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
  return {
    cli, cliExists: fs.existsSync(cli),
    sourceRepo: REPO_ROOT, sourceExists: fs.existsSync(REPO_ROOT),
    sourceReady: fs.existsSync(path.join(REPO_ROOT, "node_modules")),
    hint: fs.existsSync(cli) ? "listo" : "falta: corepack yarn make:cli en la raíz del repo"
  };
}

// Build real. Si el CLI no existe tira error con instrucciones (nunca lanza installs solo).
// CLI: node gb-studio-cli.js make:rom <project.gbsproj> <destino.gb> -v
export async function buildRom({ projectDir, outputDir, timeoutMs = 300000 } = {}) {
  ensureCliWindowsPatch();
  ensureBuildTools();
  const st = cliStatus();
  if (!st.cliExists) {
    throw new Error(`CLI no encontrado en ${st.cli}. Ejecuta en la raíz del repo: corepack yarn make:cli`);
  }
  if (!projectDir) throw new Error("projectDir requerido");
  // Ruta absoluta: el CLI se ejecuta con cwd=out/cli, una relativa resuelve mal.
  const projectFile = path.resolve(projectDir, "project.gbsproj");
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

// --- W4: exportaciones sobre el CLI del repo (make:web / make:pocket / export) ---
// Inventario de `gb-studio-cli --help` (2027-01-02): make:web y make:pocket EXISTEN;
// NO existe flag --debug → «run with debugging» sólo por UI (Ctrl+Alt+B / menú).

function projectFileOf(projectDir) {
  if (!projectDir) throw new Error("projectDir requerido");
  const f = path.resolve(projectDir, "project.gbsproj");
  if (!fs.existsSync(f)) throw new Error(`no es un proyecto GB Studio: ${projectDir}`);
  return f;
}

async function runCli(args, timeoutMs) {
  ensureCliWindowsPatch();
  const st = cliStatus();
  if (!st.cliExists) {
    throw new Error(`CLI no encontrado en ${st.cli}. Ejecuta en la raíz del repo: corepack yarn make:cli`);
  }
  fs.mkdirSync(MCP_OUT, { recursive: true });
  const env = { ...process.env, ELECTRON_OVERRIDE_DIST_PATH: path.join(MCP_OUT, "_electron_stub") };
  const t0 = Date.now();
  const r = await run(st.cli, args, { cwd: path.dirname(st.cli), timeoutMs, env });
  const lines = ((r.out || "") + "\n" + (r.err || "")).trim().split(/\r?\n/).filter(Boolean);
  return { code: r.code, durationMs: Date.now() - t0, lines };
}

function countFiles(dir) {
  let n = 0, bytes = 0;
  const walk = (d) => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else { n++; bytes += fs.statSync(p).size; }
    }
  };
  walk(dir);
  return { files: n, bytes };
}

// Destino: por defecto siempre dentro de MCP_OUT (carpeta propia → auto-regenera);
// un outputDir EXTERNO exige overwrite:true (nunca rm -rf arbitrario en silencio).
function resolveDest(outputDir, fallback, { overwrite = false, expectDir = true } = {}) {
  if (!outputDir) {
    fs.rmSync(fallback, { recursive: true, force: true });
    if (expectDir) fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
  const dest = path.resolve(outputDir);
  if (fs.existsSync(dest)) {
    if (!overwrite) throw new Error(`el destino ya existe: ${dest} (pasa overwrite:true para regenerarlo)`);
    fs.rmSync(dest, { recursive: true, force: true });
  }
  if (expectDir) fs.mkdirSync(dest, { recursive: true });
  return dest;
}

// make:web → carpeta de salida con index.html jugable (aceptación de W4).
export async function exportWeb({ projectDir, outputDir, timeoutMs = 300000, overwrite = false } = {}) {
  const pf = projectFileOf(projectDir);
  const dest = resolveDest(outputDir, path.join(MCP_OUT, "web"), { overwrite });
  const { code, durationMs, lines } = await runCli(["make:web", pf, dest, "-v"], timeoutMs);
  const index = path.join(dest, "index.html");
  const ok = code === 0 && fs.existsSync(index) && fs.statSync(index).size > 0;
  const stats = countFiles(dest);
  return {
    ok, code, durationMs, dest, index: ok ? index : undefined,
    files: stats.files, bytes: stats.bytes,
    error: ok ? undefined : code !== 0 ? `CLI exit code ${code}` : "no se generó index.html",
    warnings: lines.filter(l => /warn|error|fail/i.test(l)).slice(0, 15),
    tail: lines.slice(-20),
  };
}

// make:pocket → destino = FICHERO (el CLI hace copy(romTmp, destination)).
export async function exportPocket({ projectDir, outputDir, timeoutMs = 300000, overwrite = false } = {}) {
  const pf = projectFileOf(projectDir);
  const dest = resolveDest(outputDir, path.join(MCP_OUT, "export.pocket"), { overwrite, expectDir: false });
  const { code, durationMs, lines } = await runCli(["make:pocket", pf, dest, "-v"], timeoutMs);
  const ok = code === 0 && fs.existsSync(dest) && fs.statSync(dest).size > 0;
  return {
    ok, code, durationMs, dest,
    bytes: ok ? fs.statSync(dest).size : 0,
    error: ok ? undefined : code !== 0 ? `CLI exit code ${code}` : "no se generó el .pocket",
    warnings: lines.filter(l => /warn|error|fail/i.test(l)).slice(0, 15),
    tail: lines.slice(-20),
  };
}

// export (full = GBDK project con engine+data; onlyData = sólo src/data + include/data)
export async function exportGbdk({ projectDir, outputDir, onlyData = false, timeoutMs = 300000, overwrite = false } = {}) {
  const pf = projectFileOf(projectDir);
  const dest = resolveDest(outputDir, path.join(MCP_OUT, onlyData ? "data" : "gbdk_project"), { overwrite });
  const args = ["export", pf, dest, ...(onlyData ? ["-d"] : []), "-v"];
  const { code, durationMs, lines } = await runCli(args, timeoutMs);
  const stats = countFiles(dest);
  const marker = onlyData ? path.join(dest, "src", "data") : path.join(dest, "src");
  const ok = code === 0 && fs.existsSync(marker) && stats.files > 0;
  return {
    ok, code, durationMs, dest, onlyData,
    files: stats.files, bytes: stats.bytes,
    error: ok ? undefined : code !== 0 ? `CLI exit code ${code}` : `no se generó ${path.relative(dest, marker)}`,
    warnings: lines.filter(l => /warn|error|fail/i.test(l)).slice(0, 15),
    tail: lines.slice(-20),
  };
}
