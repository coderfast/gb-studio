import { ChildProcess, spawn } from "child_process";
import { existsSync } from "fs";
import Path from "path";

// Enlace con el servidor MCP que vive en AI/gbs-mcp (fase 1 de la estrategia de
// integración: enlazar primero, integrar plenamente después — ver AI/AGENTS_PROJECT.md).
const MCP_HTTP_BANNER = /gbs-mcp http listening on 127\.0\.0\.1:(\d+)/;
const START_TIMEOUT_MS = 5000;
const DEFAULT_MCP_HTTP_PORT = 9334;

let child: ChildProcess | null = null;
let exitCallback: (() => void) | null = null;

const resolveMcpServerScript = (): string => {
  const envScript = process.env.GBS_MCP_SERVER;
  if (envScript) {
    if (!existsSync(envScript)) {
      throw new Error(`AI-MCP: GBS_MCP_SERVER no existe: ${envScript}`);
    }
    return envScript;
  }
  const candidates: string[] = [];
  if (__dirname.indexOf(".webpack") > -1) {
    const rootDir = __dirname.substring(0, __dirname.lastIndexOf(".webpack"));
    candidates.push(Path.join(rootDir, "AI", "gbs-mcp", "src", "server.mjs"));
  }
  candidates.push(
    Path.join(process.cwd(), "AI", "gbs-mcp", "src", "server.mjs"),
  );
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    `AI-MCP: no se encontró AI/gbs-mcp/src/server.mjs (probado: ${candidates.join(", ")}). Ejecuta desde la fuente o define GBS_MCP_SERVER.`,
  );
};

const resolveMcpServerPort = (): number => {
  const raw = process.env.GBS_MCP_PORT ?? String(DEFAULT_MCP_HTTP_PORT);
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`AI-MCP: GBS_MCP_PORT inválida "${raw}" (entero 1-65535).`);
  }
  return port;
};

export interface McpLinkStartOptions {
  onExit?: () => void;
}

export const isMcpLinkRunning = (): boolean => child !== null;

export const startMcpLink = async (
  options: McpLinkStartOptions = {},
): Promise<{ port: number }> => {
  if (child) {
    throw new Error("AI-MCP: el servidor ya está en marcha.");
  }
  const script = resolveMcpServerScript();
  const port = resolveMcpServerPort();
  const proc = spawn(process.execPath, [script, "--http", String(port)], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child = proc;
  exitCallback = options.onExit ?? null;

  return new Promise((resolve, reject) => {
    let settled = false;
    let stderrTail = "";

    const tail = () => (stderrTail ? ` ${stderrTail}` : "");

    const failStart = (error: Error) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      if (child === proc) {
        child = null;
      }
      proc.kill();
      reject(error);
    };

    const timer = setTimeout(() => {
      failStart(
        new Error(
          `AI-MCP: el servidor no respondió en ${START_TIMEOUT_MS} ms.${tail()}`,
        ),
      );
    }, START_TIMEOUT_MS);

    proc.once("error", (error) => {
      failStart(
        new Error(`AI-MCP: no se pudo lanzar el servidor: ${error.message}`),
      );
    });

    proc.once("exit", (code) => {
      if (child === proc) {
        child = null;
      }
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(
          new Error(
            `AI-MCP: el servidor terminó antes de estar listo (código ${code}).${tail()}`,
          ),
        );
        return;
      }
      exitCallback?.();
    });

    proc.stdout?.on("data", (chunk) => {
      const match = String(chunk).match(MCP_HTTP_BANNER);
      if (!match || settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve({ port: Number(match[1]) });
    });

    proc.stderr?.on("data", (chunk) => {
      stderrTail = (stderrTail + String(chunk)).slice(-500).trim();
    });
  });
};

export const stopMcpLink = async (): Promise<void> => {
  const proc = child;
  if (!proc) {
    return;
  }
  await new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, 2000);
    proc.once("exit", done);
    proc.kill();
  });
};
