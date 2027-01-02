// Call site FINO de GB Studio (parte 1 del invariante de tres partes,
// AGENTS_PROJECT.md §6): toda la implementación vive en la parte 2
// (\AI\src_mcp_api_calls) y el núcleo MCP (parte 3) sigue intacto en
// \AI\gbs-mcp. Ver DOCS/DOC_SRC_MCP_CALLS.md.
// Fase 2 (2027-01-02): SIN proceso hijo — se importa la capa en proceso y el
// servidor HTTP corre dentro de la app (spawn/ELECTRON_RUN_AS_NODE/banner retirados;
// en proceso no hay evento «hijo muerto», por eso el antiguo onExit desapareció).
import { existsSync } from "fs";
import Path from "path";
import { pathToFileURL } from "url";

const DEFAULT_MCP_HTTP_PORT = 9334;

type McpApiLayer = {
  startServer: (opts: { port: number }) => Promise<{
    port: number;
    inProcess: boolean;
    corePath: string;
  }>;
  stopServer: () => Promise<{ ok: boolean; stopped: boolean }>;
  isRunning?: () => boolean;
  status?: () => {
    running: boolean;
    port: number | null;
    corePath: string | null;
    inProcess: boolean;
  };
};

let layer: McpApiLayer | null = null;
let running = false;

const resolveLayerPath = (): string => {
  const candidates: string[] = [];
  if (__dirname.indexOf(".webpack") > -1) {
    const rootDir = __dirname.substring(0, __dirname.lastIndexOf(".webpack"));
    candidates.push(Path.join(rootDir, "AI", "src_mcp_api_calls", "index.mjs"));
  }
  candidates.push(
    Path.join(process.cwd(), "AI", "src_mcp_api_calls", "index.mjs"),
  );
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    `AI-MCP: no se encontró AI/src_mcp_api_calls/index.mjs (probado: ${candidates.join(", ")}). Ejecuta desde la fuente.`,
  );
};

const validateCoreEnv = (): void => {
  const env = process.env.GBS_MCP_SERVER;
  if (env && !existsSync(env)) {
    throw new Error(`AI-MCP: GBS_MCP_SERVER no existe: ${env}`);
  }
};

/**
 * import() real, oculto al empaquetador: el bundle de webpack no analiza el cuerpo de
 * new Function, así que la capa y el núcleo (ficheros .mjs de AI/) se cargan en
 * tiempo de ejecución en vez de empaquetarse en el main.
 */
// eslint-disable-next-line no-new-func
const runtimeImport = new Function("u", "return import(u);") as (
  u: string,
) => Promise<McpApiLayer>;

const defaultLoadLayer = (): Promise<McpApiLayer> =>
  runtimeImport(pathToFileURL(resolveLayerPath()).href);

// Indirectación sólo para tests: el runtime de jest no permite import() de ESM sin
// --experimental-vm-modules; los tests inyectan un layer doble y la cobertura HTTP
// real vive en protocoltest (stdio+HTTP) y en el e2e headless in-process.
let loadLayerImpl: () => Promise<McpApiLayer> = defaultLoadLayer;
export const _setLayerLoaderForTests = (
  loader: (() => Promise<McpApiLayer>) | null,
): void => {
  loadLayerImpl = loader ?? defaultLoadLayer;
};

const resolveMcpServerPort = (): number => {
  const raw = process.env.GBS_MCP_PORT ?? String(DEFAULT_MCP_HTTP_PORT);
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`AI-MCP: GBS_MCP_PORT inválida "${raw}" (entero 1-65535).`);
  }
  return port;
};

export const isMcpLinkRunning = (): boolean => running;

export const startMcpLink = async (): Promise<{ port: number }> => {
  if (running) {
    throw new Error("AI-MCP: el servidor ya está en marcha.");
  }
  const port = resolveMcpServerPort();
  validateCoreEnv();
  const mod = await loadLayerImpl();
  const started = await mod.startServer({ port });
  layer = mod;
  running = true;
  return { port: started.port };
};

export const stopMcpLink = async (): Promise<void> => {
  if (!running || !layer) {
    running = false;
    layer = null;
    return;
  }
  const mod = layer;
  layer = null;
  running = false;
  await mod.stopServer();
};
