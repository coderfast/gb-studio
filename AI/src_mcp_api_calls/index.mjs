// Capa 2 del invariante de tres partes (AGENTS_PROJECT.md §6):
//   parte 1 — call sites finos en GB Studio src/ (src/lib/mcp/mcpLink.ts);
//   parte 2 — ESTA capa: implementación de las llamadas al API del MCP;
//   parte 3 — núcleo MCP intacto en AI/gbs-mcp (server.mjs + tools).
// La app la carga en proceso (Fase 2): sin hijo, sin ELECTRON_RUN_AS_NODE, sin banner —
// startServer() resuelve al escuchar el HTTP en 127.0.0.1.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CORE = path.join(__dirname, "..", "gbs-mcp", "src", "server.mjs");

let state = { running: false, port: null, stop: null, corePath: null };

export function resolveCorePath() {
  const env = process.env.GBS_MCP_SERVER;
  if (env) {
    if (!fs.existsSync(env)) {
      throw new Error(`AI-MCP: GBS_MCP_SERVER no existe: ${env}`);
    }
    return path.resolve(env);
  }
  if (!fs.existsSync(DEFAULT_CORE)) {
    throw new Error(
      `AI-MCP: no se encontró AI/gbs-mcp/src/server.mjs (probado: ${DEFAULT_CORE}). Ejecuta desde la fuente o define GBS_MCP_SERVER.`,
    );
  }
  return DEFAULT_CORE;
}

/** Import dinámico real fuera del grafo de webpack (la app empaqueta el call site). */
const runtimeImport = new Function("u", "return import(u);");

export async function startServer({ port = 9334 } = {}) {
  if (state.running) {
    throw new Error("AI-MCP: el servidor ya está en marcha.");
  }
  const p = Number(port);
  if (!Number.isInteger(p) || p < 0 || p > 65535) {
    throw new Error(`AI-MCP: puerto HTTP inválido "${port}" (0-65535)`);
  }
  const corePath = resolveCorePath();
  const core = await runtimeImport(pathToFileURL(corePath).href);
  if (typeof core.startHttpServer !== "function") {
    throw new Error(`AI-MCP: ${corePath} no exporta startHttpServer (versión incompatible del núcleo)`);
  }
  const started = await core.startHttpServer(p);
  state = { running: true, port: started.port, stop: started.close, corePath };
  return { port: started.port, inProcess: true, corePath };
}

export async function stopServer() {
  if (!state.running) return { ok: true, stopped: false };
  const close = state.stop;
  state = { running: false, port: null, stop: null, corePath: null };
  try {
    if (close) await close();
  } catch {
    // idempotente: ya cerrado
  }
  return { ok: true, stopped: true };
}

export function isRunning() {
  return state.running;
}

export function status() {
  return { running: state.running, port: state.port, corePath: state.corePath, inProcess: true };
}
