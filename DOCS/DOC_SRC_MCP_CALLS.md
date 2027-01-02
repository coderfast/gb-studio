# DOC_SRC_MCP_CALLS.md — MCP call sites inside GB Studio

> Required by the **MCP/GB Studio separation invariant** (`AGENTS_PROJECT.md` §6, part 1):
> inside GB Studio's `src/` there must be **nothing but thin calls to the MCP**, and
> every one of them must be documented here. Part 2 (the API-call implementation,
> `\AI\src_mcp_api_calls`) arrives with Phase 2 integration; part 3 (the MCP core) lives
> unchanged in `\AI`.
>
> Paths relative to the repo root. Update this file whenever a call site is added,
> removed or changed.

## Current call sites (as of 2027-01-02)

### 1. `src/lib/mcp/mcpLink.ts` — the link module (only MCP-facing module in `src/`)

Thin wrapper that starts/stops the MCP server (`AI/gbs-mcp/src/server.mjs`, Phase 1 —
link, not in-process) as a child process over HTTP. **No tool calls, no MCP protocol
logic** — lifecycle only.

| Export | What it does |
|---|---|
| `startMcpLink({ onExit? })` | Resolves the server script, spawns `process.execPath` (= Electron via `ELECTRON_RUN_AS_NODE=1`) with `--http <port>`, waits for the stdout banner `gbs-mcp http listening on 127.0.0.1:<port>` (5 s timeout, stderr tail on failure), resolves `{ port }`. Calls `onExit` on unexpected child exit. |
| `stopMcpLink()` | Kills the child and waits for exit (2 s guard). |
| `isMcpLinkRunning()` | Whether the child is alive. |

Environment: `GBS_MCP_SERVER` (script path override), `GBS_MCP_PORT` (HTTP port,
default **9334**). Script resolution: `.webpack` rootDir → `<root>/AI/gbs-mcp/src/server.mjs`,
then `cwd` fallback.

### 2. `src/apps/gb-studio/main.ts` — callers of the link

| Call site | Trigger | Call |
|---|---|---|
| `startMcpServerInApp()` (shared helper) | menu `mcpServerOn` handler; headless ready-branch (`--mcp-server-on`) | `startMcpLink(...)` (error → dialog in menu mode; console + exit 1 in headless) |
| `menu.on("mcpServerOff")` | menu item click | `stopMcpLink()` |
| `app.on("will-quit")` | app shutdown | `stopMcpLink()` |
| `app.on("ready")` headless branch + `onExit` | `--mcp-server-on` / `--mcp-server-off` CLI flags (parser: `src/lib/mcp/mcpFlags.ts`) | start/keep-alive; unexpected server exit → exit code 1 |

Menu checkbox state (`mcpServerOn`/`mcpServerOff`) is updated around these calls via
`setMenuItemChecked` — presentation only, not an MCP call.

## Not yet present (Phase 2)

- `\AI\src_mcp_api_calls` — API-call implementation layer (part 2 of the invariant).
- In-process server management (replaces the spawn link) — see `AGENTS_PROJECT.md` §7
  two-phase strategy.

When either lands, add its call sites here in the same table style.
