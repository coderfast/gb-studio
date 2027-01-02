# PLAN_DEVELOPMENT.md — Pending tasks

> **Project development plan** (what remains to be done). Date: **2026-12-29**.
> Related: `PLANS/PLAN_DEVS.md` (detailed status, evidence and history of fronts),
> `AGENTS_PROJECT.md` (root — MCP scope in Part II, §7–§15), `DEVELOPMENT_CHRONOLOGY_LOG.md` (what was done
> and when). Paths relative to `<GBS_ROOT>` (repo root).

## Current state (starting point of this plan)

- **Phase 1 (link) completed:** native **AI-MCP** menu (`mcp-server on/off`), module
  `src/lib/mcp/mcpLink.ts` that launches `AI/gbs-mcp` as a child process over HTTP
  (port 9334), HTTP transport in `server.mjs` (stdio intact), registration in
  `.mimocode/mimocode.json` (`mimo mcp list` → `gbs ✓ connected`).
- **W1 (multiplatform port) completed:** no absolute paths, PID kill with platform
  guards, toolchain by `platform-arch`, defaults `<GBS_ROOT>/NotAHeroGB`.
- **2026-12-29 fixes closed:** F1 (scene prefix), F2 (eslint), F3 (6 Jest suites), F4
  (prettier), the `0xC0000409` protocoltest crash, the posix path bug on save, installed
  plugins on Windows, watchProject.
- **Suite green (Windows):** `yarn tsc` / `yarn lint` / `yarn test` (324 suites,
  4157 tests) + `selftest TODO OK` + `protocoltest ×3 exit 0` + `validate_sm83 500/500`.
- Code pushed to GitHub: `origin/master_mcp` (`9d81b0819` + `28eb5a458`).

---

## P1 — Short term (next tasks)

### 1. Headless CLI: `--mcp-server-on` / `--mcp-server-off` *(scope already documented)*
- **What:** command-line arguments to launch the app **without a GUI**:
  `--mcp-server-on` starts headless with the AI-MCP server active;
  `--mcp-server-off` (or absence) = normal behavior. Future goal: the app as a command
  line controlled by the MCP.
- **Where:** scope in `AGENTS_PROJECT.md` §7 (Part II, the «CLI mode without GUI» block);
  implementation in `src/apps/gb-studio/main.ts` (skip windows + start the link
  according to `process.argv`) reusing `mcpLink.ts`.
- **On finish:** update the scope paragraph + entries in the chronology.

### 2. `build_rom` points at a nonexistent CLI
- **What:** `AI/gbs-mcp/src/build.mjs` (`DEFAULT_CLI`, messages of
  `cliStatus`/`buildRom`) points at `AI/tools/gb-studio/out/cli/gb-studio-cli.js` —
  **the fork no longer exists**. Point it at this repo's CLI
  (`yarn make:cli` → `out/cli/gb-studio-cli.js`, not generated yet) and update
  hints/messages.
- **Steps:** `corepack yarn make:cli` → change `DEFAULT_CLI` to
  `path.join(__dirname, "..", "..", "..", "out", "cli", "gb-studio-cli.js")` (with env
  `GBS_CLI` in front) → verify `build_status` +1 end-to-end build.
- **Note:** the ROM toolchain is already at `<GBS_ROOT>/buildTools/<platform>-<arch>`
  (W1 uses that mapping).

### 3. Run `uitest` (missing from W1)
- **What:** validate `uicontrol.mjs` (resolveExe + PID kill + spawn + CDP) with the GUI.
- **Blocker:** a legal `gb-studio.exe` is needed (variable `GBS_EXE`); there is none
  today in an allowed location. Options: `corepack yarn make:win` (generates an
  installer under `out/make/`) or the user indicates a location.
- **On finish:** add `node src/uitest.mjs` to the usual verification.

---

## P2 — Phase 2: full MCP integration into the app

### 4. Port the `AI/gbs-mcp` server to `src/` (in-process)
- **What:** move/port the server logic (tool registry + transport) into the app code so
  the menu manages it **without a child process** (the `mcpLink.ts` link becomes
  unnecessary); retire spawn/`ELECTRON_RUN_AS_NODE`.
- **Rules:** do not rewrite from scratch nor duplicate tools (directive: inherit the
  26); keep `selftest`/`protocoltest`/`validate_sm83` and the new tests green
  (`mcpLink.test.ts` will be adapted or replaced); `src/` conventions = repo style.
- **Detail:** `AGENTS_PROJECT.md` §7 (Part II, phase 2).

---

## P3 — «100% functionality» fronts (`PLANS/PLAN_DEVS.md` §6.3)

> W1 **done**. Remaining, in order:

### 5. W2 — Repair and harden the UI layer *(M-HIGH)*
- [ ] Reliable `ui_screenshot`: automatic fallback to `Page.startScreencast` when
      `Page.captureScreenshot` exceeds timeout; test on the 3 OSes.
- [ ] Scene navigation: diagnose why neither synthetic click nor
      `Input.dispatchMouseEvent` changes scene; solution (accelerators, `ui_eval`
      over the store, or `Input.dispatchKeyEvent`) + test.
- [ ] UI smoke tests in `uitest.mjs`: open scene, select actor, read state, capture.
- [ ] Canvas editors (sprite/image/palette): minimal read+verify+close flow.

### 6. W3 — Native menus and accelerators *(M)*
- [ ] Accelerator→action catalog from `menu.ts` (Ctrl+S, Ctrl+Shift+S, Ctrl+1..8,
      Ctrl+0, Ctrl+=/-, Ctrl+Alt+B…).
- [ ] `ui_key` tool / extend `ui_press_key` for chords with modifiers via CDP.
- [ ] Test ≥8 accelerators with observable effect.

### 7. W4 — Exports and game *(M)*
- [ ] Inventory the CLI subcommands (`--help`): `make:web`, `make:pocket`, `--debug`
      → tools `export_web`, `export_pocket`, `build_rom(debug:true)`; otherwise UI flow.
- [ ] `eject` tool (engine/build/data from `app.asar`) per platform.

### 8. W5 — Data and asset coverage *(M-HIGH, long queue)*
- [ ] «New project» flow: `create_project` or UI flow + `validate_project`.
- [ ] Asset import: placement PNG + resource JSON for fonts/emotes/music sfx.
- [ ] **Music:** phase A `.uge` registration/placement; phase B note editing (hUGE
      reader/writer — estimate separately before committing to it).
- [ ] Preferences/theme/language: locate persistence and edit via layer A or UI.
- [ ] Plugins: placement in `plugins/` + validation.

### 9. W6 — Preferences, dialogue review and final audit *(S-M)*
- [ ] Dialogue review tool (inventory of every `EVENT_TEXT` in the project).
- [ ] Re-audit of the ~70 menu entries → update the coverage matrix.
- [ ] Update `AI/gbs-mcp/README.md` + `AGENTS_PROJECT.md` §8 with the final number
      of tools.

### 10. Backlog needing user decision/verification *(blocked)*
- [ ] **tiles>192** (514/335 in platform_path/parallax): requires a **design decision**
      (redesign art / change `colorMode` mixed→color / accept the warning).
- [ ] **Floor mottling and sprite legibility:** visual polish → **user QA** with
      screenshots.

---

## P4 — Multiplatform verification

### 11. Three-OS gate (AGENTS_PROJECT §4)
- [ ] Run the full suite on **Linux** and **macOS** (only verified on Windows so far):
      `yarn tsc && yarn lint && yarn test` + `selftest` + `protocoltest` +
      `validate_sm83` + 1 end-to-end `build_rom` and 1 `playtest_screenshot` per OS.
- [ ] Confirm the Windows-only inventory is still empty after W1.

---

## Actions that depend on the user

| Action | Why |
|---|---|
| Open a **new session** with the app on `mcp-server on` | The MCP registration exists, but the `gbs_*` tools load at session start (they do not appear in the current session) |
| Decide **location/GBS_EXE** for a `gb-studio.exe` (or generate one with `yarn make:win`) | Unblocks `uitest` (task 3) |
| **Design** decision on tiles>192 and visual QA of the mottling | Task 10 |
| Confirm whether the **headless CLI** (task 1) is a priority or waits for phase 2 | P1 vs P2 order |

## Quick verification (before closing any task)

```bash
corepack yarn tsc && corepack yarn lint && corepack yarn test
cd AI/gbs-mcp
node src/selftest.mjs out\game.gb     # TODO OK
node src/protocoltest.mjs             # PROTOCOL OK, exit 0
node src/validate_sm83.mjs            # SM83 VALIDATION OK 500/500
```
