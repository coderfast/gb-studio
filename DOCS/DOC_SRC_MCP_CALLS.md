# DOC_SRC_MCP_CALLS.md — MCP call sites inside GB Studio

> Required by the **MCP/GB Studio separation invariant** (`AGENTS_PROJECT.md` §6, part 1):
> inside GB Studio's `src/` there must be **nothing but thin calls to the MCP**, and
> every one of them must be documented here. Part 2 (the API-call implementation layer)
> lives in `\AI\src_mcp_api_calls`; part 3 (the MCP core) lives unchanged in `\AI`.
> **Phase 2 (in-process) implemented 2027-01-02 — no child process since then.**
>
> Paths relative to the repo root. Update this file whenever a call site is added,
> removed or changed.

## Current call sites (as of 2027-01-02, Phase 2)

### 1. `src/lib/mcp/mcpLink.ts` — the thin call site (only MCP-facing module in `src/`)

Loads the **part-2 layer** by runtime `import()` of `\AI\src_mcp_api_calls\index.mjs`
(hidden from webpack's bundler via a `new Function` import so `AI/` stays out of the
main bundle) and delegates lifecycle to it. **No spawn, no `ELECTRON_RUN_AS_NODE`, no
banner wait, no child process** — the HTTP server (127.0.0.1, port `GBS_MCP_PORT` or
9334) runs inside the app process.

| Export | What it does |
|---|---|
| `startMcpLink()` | Validates `GBS_MCP_PORT` (1–65535) and `GBS_MCP_SERVER` (if set, must exist), loads the layer (`.webpack` rootDir → `<root>/AI/src_mcp_api_calls/index.mjs`, then `cwd` fallback; explicit error listing candidates), calls `layer.startServer({port})`, tracks `running`. Returns `{ port }`. |
| `stopMcpLink()` | `layer.stopServer()` (closes the HTTP listener); idempotent. |
| `isMcpLinkRunning()` | In-process running flag. |

Note: the old `onExit` option (child-death callback) is gone — in-process there is no
child that can die independently (documented in the `startMcpLink` signature history).

### 2. `src/apps/gb-studio/main.ts` — callers of the thin call site

| Call site | Trigger | Call |
|---|---|---|
| `startMcpServerInApp()` (shared helper) | menu `mcpServerOn` handler; headless ready-branch (`--mcp-server-on`) | `startMcpLink()` (error → dialog in menu mode; console + exit 1 in headless) |
| `menu.on("mcpServerOff")` | menu item click | `stopMcpLink()` |
| `app.on("will-quit")` | app shutdown | `stopMcpLink()` |
| `app.on("ready")` headless branch | `--mcp-server-on` / `--mcp-server-off` CLI flags (parser: `src/lib/mcp/mcpFlags.ts`) | starts via the helper; flag args stripped from the project-path argv |

Menu checkbox state (`mcpServerOn`/`mcpServerOff`) is updated around these calls via
`setMenuItemChecked` — presentation only, not an MCP call.

## Part 2 — the implementation layer (not in `src/`)

- `\AI\src_mcp_api_calls\index.mjs` — `startServer/stopServer/isRunning/status`:
  resolves the core (`GBS_MCP_SERVER` override → default `\AI\gbs-mcp\src\server.mjs`),
  runtime-imports it and drives its exported `startHttpServer(port)` (Promise that
  resolves on listen; no `process.exit` on listen errors — the app must survive an
  EADDRINUSE).

## Part 3 — the MCP core (unchanged location)

- `\AI\gbs-mcp\` (server + tools + tests). `server.mjs` keeps its **direct-run** entry
  (stdio JSON-RPC + `--http`) guarded by `isDirectRun`, which is what `protocoltest`
  still spawns; when imported in-process it attaches no stdin and auto-starts nothing.

## Verification pointers

- Orchestration unit tests: `src/lib/mcp/mcpLink.test.ts` (injected layer double — jest
  cannot `import()` ESM without `--experimental-vm-modules`).
- Real HTTP/stdio protocol: `AI/gbs-mcp/src/protocoltest.mjs` (spawns the direct-run
  entry).
- In-process proof: headless e2e (`electron . --mcp-server-on`) — port 9334 answers
  `initialize` and **zero** child processes match `server.mjs`/`ELECTRON_RUN_AS_NODE`.
