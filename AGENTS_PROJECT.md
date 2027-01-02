# AGENTS_PROJECT.md — Project-specific instructions: compiling GB Studio

> **Scope of THIS file: compiling GB Studio** (app source at the repo root).
>
> **There are TWO `AGENTS_PROJECT.md` files and BOTH must always be read whenever work is
> done on this project:**
>
> | File | Scope |
> |---|---|
> | `AGENTS_PROJECT.md` (root, this file) | **Compiling GB Studio**: toolchain, build/packaging commands, tests and quality of the app |
> | `AI/AGENTS_PROJECT.md` | **Developing the «AI-MCP» MCP** with 100% of GB Studio's functionality controllable from an AI (e.g. MiMo-V2.6-Flash), integrated **inside** GB Studio as an **AI-MCP** menu option with `mcp-server on` / `mcp-server off` |
>
> Each file governs its own scope; if a task touches both, both apply. They are read
> after `AGENTS.md` and the applicable `AGENTS_<TECHNOLOGY>.md` files; on conflict, the
> most specific file for the scope in question wins.
>
> **Paths are always relative** to the repo root; writing absolute machine paths (e.g.
> `G:\...`) in documentation, code or tests is forbidden.
>
> Use the `.\DEV_TEMP` folder for temporary developments of test scripts or anything
> temporary — it is your temporary folder, use only this one.
> Use `.\PLANS` to write the plans you write: use markdown files and put their name in
> uppercase and the extension in lowercase.

## 1. Identity and purpose

This repository is the **GB Studio source code** («Visual retro game maker»,
`package.json` → `gb-studio` v**4.3.3**, Electron app). The scope of this file is
**compiling, running in development, packaging and testing** the app on Windows, Linux
and macOS. Development of the integrated MCP (the **AI-MCP** menu) touches this same
code but is documented in `AI/AGENTS_PROJECT.md` — read it before touching that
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
├── AGENTS.md / AGENTS_PROJECT.md      # generic + this file (compiling GB Studio)
├── package.json                        # build scripts (§3)
├── forge.config.js                     # Electron Forge (per-platform makers)
├── buildTools/                         # per-platform toolchain (win32-x64, win32-ia32,
│                                       # linux-x64/arm64, darwin-x64/arm64) that the app
│                                       # uses to compile ROMs
├── src/
│   ├── apps/gb-studio/                 # Electron main process: main.ts, menu.ts
│   │                                   # (native menu — the «AI-MCP» entry lives here,
│   │                                   #  see AI/AGENTS_PROJECT.md)
│   ├── apps/gb-studio-cli/             # headless CLI (make:cli)
│   ├── apps/gbs-music-web/             # music web app
│   ├── renderer/ components/ store/    # React/Redux editor UI
│   └── lib/ shared/ scripts/ ...       # compiler, libraries, repo scripts
├── test/                               # Jest tests
└── AI/                                 # AI material (MCP, tools, docs) — see
                                        # AI/AGENTS_PROJECT.md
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
  **AI-MCP** integration (menu with `mcp-server on/off` — see
  `AI/AGENTS_PROJECT.md`; it is the only exception).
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
