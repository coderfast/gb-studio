# AGENTS_PROJECT.md — Project-specific instructions: GB Studio build + integrated «AI-MCP» MCP

> **Scope of THIS file: both project scopes** (single merged document — on 2027-01-02
> `AI/AGENTS_PROJECT.md` was merged into this root file and deleted):
>
> | Part | Scope |
> |---|---|
> | **Part I (§1–§6)** | **Compiling GB Studio**: toolchain, build/packaging commands, tests and quality of the app |
> | **Part II (§7–§15)** | **The «AI-MCP» MCP**: 100% of GB Studio's functionality controllable from an AI (e.g. MiMo-V2.6-Flash), integrated into the app (**AI-MCP** menu → `mcp-server on` / `mcp-server off`) |
>
> Both parts apply when a task touches both scopes. This file is read after `AGENTS.md`
> and the applicable `AGENTS_<TECHNOLOGY>.md` files; on conflict, the most specific
> scope wins.
>
> **Paths are always relative** to the repo root (`<GBS_ROOT>` — the folder containing
> `package.json` and the packaged `gb-studio.exe`); writing absolute machine paths
> (e.g. `G:\...`) in documentation, code, tools or tests is forbidden — use
> `<GBS_ROOT>`, relative paths or environment variables (`GBS_PROJECT`, `GBS_CLI`).
>
> Use the `.\DEV_TEMP` folder for temporary developments of test scripts or anything
> temporary — it is your temporary folder, use only this one. **You may delete files
> inside `.\DEV_TEMP` freely whenever needed (and only there); for any other location,
> ask the user before deleting.**
> Use `.\PLANS` to write the plans you write: use markdown files and put their name in
> uppercase and the extension in lowercase.

---

# Part I — Compiling GB Studio

## 1. Identity and purpose

This repository is the **GB Studio source code** («Visual retro game maker»,
`package.json` → `gb-studio` v**4.3.3**, Electron app). The scope of Part I is
**compiling, running in development, packaging and testing** the app on Windows, Linux
and macOS. Development of the integrated MCP (the **AI-MCP** menu) touches this same
code but is documented in Part II of this file (§7) — read it before touching that
functionality.

## 2. Toolchain (verified in `package.json`)

| Component | Detail |
|---|---|
| Node.js | `>=24.16.0 <25` (`engines`) |
| Package manager | **Yarn** (`.yarnrc.yml`, `yarn.lock`) — not npm/pnpm |
| App | Electron + Electron Forge (`forge.config.js`, per-platform makers) |
| UI | React + TypeScript + Redux, webpack (`webpack.main.config.js`, `webpack.renderer.config.js`) |
| Tests | Jest (`jest.config.js`) |
| Quality | ESLint (`eslint.config.mjs`) + Prettier (`.prettierrc.json`) |

## 3. Build commands

```bash
yarn install          # dependencies (yarn fetch-deps: submodules + external dependencies)
yarn start            # development: electron-forge start
yarn tsc              # typecheck
yarn lint             # eslint over src and test
yarn prettier         # format
yarn test             # jest --maxWorkers=2
yarn package          # package (NODE_ENV=production)
yarn make:win         # win32-x64 installer
yarn make:win32       # win32-ia32 installer
yarn make:mac         # darwin arm64 (make:mac-intel = x64)
yarn make:linux       # linux x64 (make:linux-arm64 = arm64)
yarn make             # make for the current platform
yarn make:cli         # headless CLI (webpack gb-studio-cli)
yarn start:cli        # builds and runs the CLI
```

## 4. Relevant structure

```
<repo>/
├── AGENTS.md / AGENTS_PROJECT.md      # generic + this file (both scopes)
├── PLANS/                             # plans: uppercase name, lowercase extension
├── DEV_TEMP/                          # temporary work — deletable freely (only here)
├── package.json                        # build scripts (§3)
├── forge.config.js                     # Electron Forge (per-platform makers)
├── buildTools/                         # per-platform toolchain (win32-x64, win32-ia32,
│                                       # linux-x64/arm64, darwin-x64/arm64) that the app
│                                       # uses to compile ROMs
├── src/
│   ├── apps/gb-studio/                 # Electron main process: main.ts, menu.ts
│   │                                   # (native menu — the «AI-MCP» entry lives here,
│   │                                   #  see Part II, §7)
│   ├── apps/gb-studio-cli/             # headless CLI (make:cli)
│   ├── apps/gbs-music-web/             # music web app
│   ├── renderer/ components/ store/    # React/Redux editor UI
│   └── lib/ shared/ scripts/ ...       # compiler, libraries, repo scripts
├── test/                               # Jest tests
└── AI/                                 # AI material (MCP, tools, docs) — see Part II
```

## 5. Tests and quality (mandatory before declaring a task completed)

```bash
yarn tsc      # no errors
yarn lint     # no errors
yarn test     # green (Jest)
```

- Every behavior change requires updating/adding assertions in the existing tests (Jest
  setup; do not introduce new frameworks).
- Do not claim tests pass without having run them; if the environment does not allow it,
  say so explicitly.

## 6. Invariants (do not violate)

- **Relative paths**; absolute machine paths are forbidden in docs, code and tests.
- Do not mix app code with AI material in `AI/`, except for the expressly authorized
  **AI-MCP** integration (menu with `mcp-server on/off` — see Part II, §15; it is the
  only exception).
- Respect the Node `engines` (`>=24.16 <25`) and the Yarn package manager; do not
  migrate to npm/pnpm.
- **`NotAHeroGB/` must never be pushed to GitHub**: it is only a test project for
  running tests. Never stage it (beware `git add -A`).
- Format and lint with the existing configs (Prettier/ESLint); follow the style of the
  surrounding code.
- **MCP/GB Studio separation (user directive).** The MCP code and its integration must
  stay clearly separated from GB Studio's code, so that syncing the fork with future
  upstream versions stays easy. Inside GB Studio there must be **nothing but thin calls
  to the MCP**, and every one of those call sites must be documented in
  `\DOCS\DOC_SRC_MCP_CALLS.md`. To that end, the MCP-related code is split into exactly
  three parts:
  1. **Call sites** — the invocations of the MCP API embedded in GB Studio's `src/`.
     They only call; they contain no MCP logic. All of them must be documented in
     `\DOCS\DOC_SRC_MCP_CALLS.md`.
  2. **API-call implementation** — the code that actually implements those calls, kept
     on the AI side in `\AI\src_mcp_api_calls`.
  3. **MCP core** — the MCP itself (server, tools, tests), unchanged and structured as
     it is today, inside `\AI`.

---

# Part II — The «AI-MCP» MCP integrated into GB Studio

## 7. Identity and purpose

Project: **the «AI-MCP» MCP server integrated into GB Studio** that allows controlling
**100% of GB Studio's functionality** from an AI (user directive: the **MiMo-V2.6-Flash**
agent), through two complementary paths:

- **MCP protocol** — tools the agent calls directly (edit project, validate, build,
  emulate, inspect ROM, etc.).
- **AI model vision** — PNG screenshots (`ui_screenshot`, `playtest_screenshot`) that
  the model looks at to decide the next step; they are saved under `AI/gbs-mcp/out/`
  and read with the agent's image tool.

**Key difference from the previous approach (user directive):** instead of developing an
MCP **outside** GB Studio (the external stdio server `AI/gbs-mcp/`, today
**reference/legacy** code), the server is **integrated inside GB Studio** as an
**AI-MCP** menu option with two toggles:

- **`mcp-server on`** — starts the MCP server inside the app.
- **`mcp-server off`** — stops the server.

The menu entry is added in `src/apps/gb-studio/menu.ts` (Electron native menu; see §4)
and the server lifecycle lives in the app's main process. The
MCP protocol and the tool catalog are inherited from the legacy `AI/gbs-mcp/`; the
transport the AI uses to connect to the running server and its registration are defined
in the implementation and recorded in `PLANS/PLAN_DEVELOPMENT.md`.

**Two-phase integration strategy (user directive):** everything related to Artificial
Intelligence relative to the code lives in `AI/`, and the MCP `AI/gbs-mcp/` is already
underway (26 tools, suite green). So progress happens like this:

1. **Phase 1 — link (2026-12-29 → superseded 2027-01-02):** the **AI-MCP** menu
   (`mcp-server on`/`off`) originally **linked the existing server**
   `AI/gbs-mcp/src/server.mjs` as a child process (`node` via `ELECTRON_RUN_AS_NODE`)
   with the **HTTP** transport (`--http <port>`, default 9334, override `GBS_MCP_PORT`).
2. **Phase 2 — integrate ✅ IMPLEMENTED 2027-01-02:** the menu manages the server
   **in-process, without a child process** — `src/lib/mcp/mcpLink.ts` (thin call site)
   runtime-imports the new **part-2 layer `\AI\src_mcp_api_calls`**, which drives the
   exported `startHttpServer()` of the untouched MCP core (`\AI\gbs-mcp`). `spawn` /
   `ELECTRON_RUN_AS_NODE` / banner wait retired; the core's stdio `--http` direct-run
   entry remains for `protocoltest`. The server is not rewritten from scratch nor are
   its tools duplicated.
   **Interpretation (user decision, 2027-01-02):** Phase 2 follows the §6 three-part
   invariant — the MCP core **stays in `\AI`**, the API-call implementation layer lives
   in `\AI\src_mcp_api_calls`, and `src/` keeps **only thin call sites**; the menu
   manages the server without a child process. Do **not** move the server core into
   `src/` (the original wording does not override §6). Evidence: headless e2e answers
   `initialize` on 9334 with **zero** `server.mjs`/`ELECTRON_RUN_AS_NODE` child
   processes; see `DOCS/DOC_SRC_MCP_CALLS.md`.

**Added scope: CLI mode without GUI (user directive):** be able to launch the app
**without a graphical interface** through command-line arguments equivalent to the menu
toggles:

- **`--mcp-server-on`** (alias `mcp-server-on`) — starts GB Studio in **headless** mode
  (no windows) with the **AI-MCP** server active, ready for an AI to control it.
- **`--mcp-server-off`** (alias `mcp-server-off`) — starts without the MCP server
  (explicit off state; by default the app's normal behavior).

Future goal: the app works as a **command line controlled by the MCP** (full no-GUI
workflow, operated by the AI through the server). **The two flags are implemented
(2027-01-02):** `--mcp-server-on` launches GB Studio headless (no splash/project
windows) and starts the link from `src/apps/gb-studio/main.ts` (flag parsing in
`src/lib/mcp/mcpFlags.ts`, unit tests included); `--mcp-server-off`/absent keeps the
normal app behavior (flag args are stripped before the project-path argv handling).
The broader no-GUI workflow goal is still pending.

Hard requirements: **works on Windows, Linux and macOS** (user directive
2026-12-24). The app is already **Electron/Node** (repo root: Node `>=24.16 <25`), so
the server runs on the app's own Node runtime; the legacy `AI/gbs-mcp` is
**Node.js ≥ 20, ESM, zero dependencies** (`package.json` → `.mjs` code, no
`npm install`).

## 8. Scope: how the 100% functionality is covered

Four control layers; they are used in this order of preference (the transport change to
in-app **does not alter** the coverage strategy):

| Layer | Path | Covers |
|---|---|---|
| **A — File** | CLI tools over `.gbsproj`/`.gbsres`/PNG (`edit_resource`, `create_resource`, `write_rle_field`, `validate_project`) | The entire data model: scenes, actors, triggers, scripts, sprites, backgrounds, collisions, palettes, settings |
| **B — UI + vision** | CDP against the Electron app (`ui_connect`, `ui_eval`, `ui_click`, `ui_press_key`, `ui_find_controls`, `ui_screenshot`) | What A cannot reach: native menus, dialogs, graphical editors, Play/Export buttons, the editor's visual flow |
| **C — Build + playtest** | `build_rom` (headless CLI) → ROM → headless emulator (`playtest_*`) | Full-cycle verification: compile and play/test with screenshots |
| **D — ROM analysis** | `gbs_rom_header`, `gbs_rom_symbols`, `gbs_disasm` | Debugging of what was compiled (header, symbols, SM83 disassembly) |

Usage rules: always prefer layer A (deterministic and testable); use B for what A does
not cover; close every relevant change with C (build + verification screenshot).

## 9. Stack: Node (studied decision — not Rust)

**Node.js, ESM, zero external dependencies** for the MCP (no `npm install`). The
Node vs Rust decision was studied with measurements over the legacy code; conclusions
that still hold:

- The build bottleneck is the compilation CLI (Node) — Rust does not speed it up.
- The playtest emulator is **JS vendored from GB Studio** (`vendor/gbemulator/GameBoyCore.js`);
  a Rust port would rewrite already-verified behaviors.
- Everything else is file I/O, JSON or CDP: I/O-bound, not CPU-bound
  (`validate_project` ~1.1 s; playtest ~11 ms/frame; build ~80 s dominated by the CLI).
- With the MCP **inside the Electron app**, Node is also the natural runtime: there is
  no external process to maintain.

## 10. Multiplatform (Windows + Linux + macOS)

Inventory of Windows-only code in the legacy `AI/gbs-mcp/` that must be ported when
reusing it (verified):

| Location | Problem |
|---|---|
| `AI/gbs-mcp/src/server.mjs`, `selftest.mjs`, `uitest.mjs` | default `GBS_PROJECT` with absolute path `G:\...` |
| `AI/gbs-mcp/src/uicontrol.mjs` | absolute path to `gb-studio.exe`; `taskkill` (Windows only) |
| `AI/gbs-mcp/src/build.mjs` | `buildTools/win32-x64` + `lcc.exe`; `%TEMP%` |

Rules when writing code (legacy and new alike):

- Paths with `path.join`/`path.resolve`, relative to the module root or resolved via
  environment variable; **zero hardcoded absolute paths**.
- Temp files with `os.tmpdir()` (not raw `TEMP`).
- Killing processes: `taskkill` on `win32`; `pkill`/`kill` by PID on Linux and macOS
  (detect with `process.platform`).
- Build toolchain: map platform → `win32-x64` / `linux-x64` (and `.exe` only on
  Windows); if `darwin` has no published toolchain, say so explicitly instead of
  failing silently (the `buildTools/` bundles at the root cover win32/linux/darwin).
- Fixed CDP port **9333** (9222 is used by the other MCP's Chrome).
- Before calling a task done, check that the change does not break the other OS (or
  say explicitly which platform was left unverified).

## 11. Structure

```
<GBS_ROOT>/
├── AGENTS.md                            # generic instructions (root)
├── AGENTS_PROJECT.md                    # THIS file: Part I + Part II
├── AGENTS_PROJECT_AI_TOOLS_INSTALL.md   # canonical AI-tools install guide (§14; mandatory read)
├── package.json / forge.config.js       # app build (Part I)
├── DEVELOPMENT_CHRONOLOGY_LOG.md        # task log (moved to the root)
├── PLANS/                               # plans: PLAN_DEVELOPMENT.md (merged roadmap+status),
│                                        # PLAN_REA_FUNCTIONALITY.md
├── src/apps/gb-studio/
│   ├── menu.ts                          # native menu → «AI-MCP» entry (on/off)
│   └── main.ts                          # main process (link lifecycle)
├── src/lib/mcp/mcpLink.ts               # thin call site: lifecycle via \AI\src_mcp_api_calls
├── buildTools/                          # per-platform ROM toolchain
├── AI/                                  # EVERYTHING generated by AI lives here
│   ├── src_mcp_api_calls/               # Phase-2 layer (part 2 of the §6 invariant)
│   ├── AGENTS_NODE.md / AGENTS_RUST.md / AGENTS_PYTHON.md  # per-technology instructions
│   ├── KNOWLEDGEBASE_VIDEOCONSOLES/     # knowledge base — on demand only (see AGENTS.md)
│   ├── gbs-mcp/                         # EXTERNAL legacy MCP → REFERENCE (tools, tests,
│   │   ├── package.json / README.md     # emulator, cdp, build, sm83…; not the destination)
│   │   ├── src/                         # server.mjs (tool registry), validate, edit,
│   │   │                                # build, emulator, cdp/uicontrol, png, rle, gbrom,
│   │   │                                # sm83, selftest, protocoltest, ...
│   │   ├── vendor/gbemulator/           # GameBoyCore.js + GameBoyIO.js
│   │   └── out/                         # generated ROMs, screenshots and previews
│   └── tools/                           # third-party sources (rea, rgbds, gbdk-2020, mgba, pandocs)
```

## 12. Code conventions

- **Code integrated into `src/`** (AI-MCP menu, in-app server): follow the GB Studio
  repo style — TypeScript, Prettier/ESLint, existing conventions (see §5, Part I).
- **Code in `AI/gbs-mcp/`** (legacy/reference): ESM (`.mjs`), **zero external
  dependencies** (only `node:*`); comments, tool descriptions and messages in
  **Spanish**; identifiers in English.
- Explicit errors: return `{ok:false, error}` or throw with an actionable message;
  never silence failures or hide them behind fallbacks.
- No orphaned code: when changing a tool, remove dead logic/imports.
- Implement exactly what is requested; no extra features or abstractions.

## 13. Tests (mandatory before declaring a task completed)

```bash
# legacy AI/gbs-mcp suite (green while it is reused as reference)
cd AI/gbs-mcp
node src/selftest.mjs [out/game.gb]   # expected: TODO OK
node src/protocoltest.mjs             # expected: PASS + current number of tools
node src/validate_sm83.mjs            # expected: SM83 VALIDATION OK 500/500

# code integrated into the app (repo root)
yarn tsc && yarn lint && yarn test
```

- Every behavior change requires updating/adding assertions in `selftest.mjs` /
  `protocoltest.mjs` (legacy) or in the app's Jest tests (integration); do not
  introduce new frameworks.
- Do not claim tests pass without having run them; if the environment does not allow
  it, say so.

## 14. Installation and configuration

**`AGENTS_PROJECT_AI_TOOLS_INSTALL.md` (repo root) is the canonical installation guide** for the
third-party tools (CLI source, REA, side-by-side Node, registration in
`.mimocode/mimocode.json`, end-to-end verification, troubleshooting and the T1–T9
history).

- **Tool count:** the MCP currently exposes **35 tools** (authoritative list:
  `AI/gbs-mcp/README.md` §Exposed tools; asserted by `protocoltest` on every change).

- Read it **before** installing, reinstalling or updating any component; do not
  re-derive versions or steps on your own.
- **Registering the MCP with the AI** for the **in-app** server (`mcp-server on`)
  depends on the transport chosen in the implementation; as long as the external
  `AI/gbs-mcp` exists, its registration in `.mimocode/mimocode.json` remains documented
  there.
- If an installation step changes, the canonical guide is updated there first (and this
  file only if a rule of this document changes).

Other references: `PLANS/PLAN_DEVELOPMENT.md` (pending status/plan), `AI/gbs-mcp/README.md`
(tool and script usage), hardware/programming specs in
`AI/KNOWLEDGEBASE_VIDEOCONSOLES/` (knowledge base: read only if the task requires it,
never at startup — see «Knowledge Base Folders» in `AGENTS.md`).

## 15. Project invariants (do not violate)

- **Architectural direction (user directive):** the MCP goes **inside** GB Studio —
  **AI-MCP** menu with `mcp-server on` / `mcp-server off`. **Do not develop a new
  external MCP**; `AI/gbs-mcp/` is the reference/legacy code from which tools, tests
  and verified behavior are inherited.
- **AI isolation:** except for the authorized AI-MCP integration in
  `src/apps/gb-studio/`, all AI-generated code/MCP lives in `AI/`; never next to the
  packaged app nor inside the game projects.
- **Always relative paths** (root `<GBS_ROOT>`); absolute machine paths forbidden.
- **GBC = vivid color**, not green (the user rejected the monochrome green version).
- While layer A edits on disk with the app open, keep the agreed **force-kill** policy:
  backup zip → kill the app → relaunch (the unsaved session is lost; it is the agreed
  policy).
- CDP port **9333**; do not touch 9222 (another MCP's Chrome).

---

> **Mandatory reading for AI agents:** `AGENTS_PROJECT_AI_TOOLS_INSTALL.md` (repo root)
> must always be read before installing, reinstalling or updating any AI tool/component
> or performing REA/CLI/setup work (see §14).
