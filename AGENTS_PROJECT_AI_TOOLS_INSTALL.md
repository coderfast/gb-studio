# AGENTS_AI_TOOLS_INSTALL.md

Installation and operation guide for the AI tools of the **GB Studio** workspace,
written so that **another AI (or a human) can reproduce it from scratch successfully**.
Related document: **`AI\KNOWLEDGEBASE_VIDEOCONSOLES\GB_PROGRAMMING.md`**
§10–§12 (`.gb` format, disassembly and the plan to decompile the full ROM: REA status,
paths and the design of the `disasm_gb` tool; these used to be the standalone files
`GB_ROM_FORMAT.md` and `GB_ROM_EXTRACT_STEPS.md`, now merged here).

**Path convention:** `<GBS_ROOT>` = the root folder of the GB Studio installation (the
one containing `gb-studio.exe`). Absolute machine paths are NOT used: replace
`<GBS_ROOT>` with your real path (e.g. `D:\GBStudio` or `C:\Users\...\GB Studio-win32-x64`).
Everything else is expressed relative to `<GBS_ROOT>`.

Updated: 2026-12-20 · Status: **T1–T9 closed; installation verified.**

---

## 1. Requirements and versions

| Component | Required / tested version | Notes |
|---|---|---|
| OS | Windows x64 (tested) | The guide assumes `cmd`/`git` on PATH |
| **Node.js (gbs-mcp)** | **>= 20** (tested: **24.14.1**) | The MCP uses native `WebSocket`/`fetch` → real minimum 22; declared >=20 in `package.json` |
| **Node.js (REA via npx)** | `rea-agents@5`: **^22.19.0 \|\| ^24.11.0 \|\| >=26.0.0** (OK with 24.14.1). `rea-agents@7`: **^22.23.4 \|\| ^24.22.1 \|\| >=26.12.1** → requires **Node ≥24.22.1** | **SOLVED with side-by-side:** portable zip from nodejs.org (tested **24.24.0**) in its own folder (e.g. `<NODE24_ROOT>` = `node-v24.24.0-win-x64`), **without touching the global PATH**, prepending it to the PATH of ONLY the MCP command (§3.4). Fallback without a new node: `rea-agents@5` |
| git | >= 2.41 (tested 2.41.0.windows.2) | clone, submodules, tags |
| Yarn | via **corepack**; the version is decided by the repo: **v4.1.3 → yarn 1.22.22**; fork main (4.3.3) → **yarn 4.17.1** | do not install yarn globally by hand |
| npm | the one bundled with Node (tested 11.17.0) | only for `npx` (asar, rea) |
| GB Studio | installation with `resources\app.asar` intact | source of the toolchain (gbdk) and templates |
| Network | access to `github.com`, `registry.npmjs.org`, `nodejs.org` | AVG or other MITM tools can intercept TLS (see §8) |

npm entries used (all via `npx -y`, nothing installed globally):
`rea-agents@7` (current pin; fallback `@5`), `@electron/asar` (one-off extraction; free version).

**Download of the side-by-side Node for REA@7:** `https://nodejs.org/dist/v24.24.0/node-v24.24.0-win-x64.zip`
→ unzip into its own folder (`<NODE24_ROOT>`, the one containing `node.exe`). It ships its
own npm/npx (`<NODE24_ROOT>\node_modules\npm\bin\npx-cli.js`). Do NOT modify the machine's
global PATH: it is only used inside the MCP command (§3.4).

---

## 2. Component tree (relative to `<GBS_ROOT>`)

```
<GBS_ROOT>\
├── gb-studio.exe, resources\app.asar      ← THE PROGRAM (do not modify)
├── .mimocode\mimocode.json                ← workspace MCP registry
├── AGENTS_PROJECT_AI_TOOLS_INSTALL.md     ← this file (canonical AI-tools install guide)
├── out\cli\gb-studio-cli.js               # headless CLI (corepack yarn make:cli; §3.2)
├── buildTools\<platform>-<arch>\          # ROM toolchain (copied by ensureBuildTools; §4.3)
└── AI\                                     ← EVERYTHING AI-related lives here (project rule)
    ├── gbs-mcp\                            ← own MCP (zero deps; does NOT need npm install)
    │   ├── package.json                    # engines: node >=20; scripts: start/test
    │   ├── README.md
    │   ├── src\  (server, validate, edit, rle, png, emulator, build, cdp,
    │   │         uicontrol, selftest, protocoltest, uitest, probe_header, playdemo)
    │   ├── vendor\gbemulator\              # GameBoyCore.js + GameBoyIO.js COPIED from the app
    │   └── out\                            # game.gb, playtest/UI screenshots, previews
    └── tools\
        ├── rea\                            ← CLONE of coderfast/rea (fork of morluto/rea)
        │                                   #   ONLY reference source; the MCP uses the npm package
        ├── gbdk-2020\                      ← CLONE of gbdk-2020/gbdk-2020 (depth 1, 18 MB,
        │                                   #   source+docs+examples; gbdk-lib and png2asset).
        │                                   #   SDCC/lcc docs REFERENCE; NEVER replaces the
        │                                   #   active toolchain buildTools\win32-x64\gbdk (§9).
        ├── pandocs\                        ← CLONE of gbdev/pandocs (depth 1, 11 MB).
        │                                   #   Canonical OFFLINE GB spec in markdown.
        │                                   #   HEAD 728441a = same commit cited online in
        │                                   #   GB_PROGRAMMING.md (§10, formerly GB_ROM_FORMAT.md).
        └── rgbds\                          ← CLONE of gbdev/rgbds (depth 1, 13 MB).
                                              SM83 REFERENCE: man/gbz80.7 (opcode manual →
                                              validate sm83.mjs), man/rgbasm.5, man/rgbgfx.1
                                              (PNG→tiles), sources in src/{asm,gfx,link,fix}.
                                              Current use = DOCS ONLY (binaries require building).
```

---

## 3. Step-by-step installation (for another AI)

Run in order. All commands assume `<GBS_ROOT>` substituted.

### 3.1 gbs-mcp (5 min, no downloads)
1. If it does not exist, create the `AI\gbs-mcp\` structure (src/, vendor/, out/) with the
   files from the original repository of this session (they are self-contained;
   `package.json` has no dependencies).
2. **Emulator vendor**: copy from the app:
   - Extract the asar once (if `%TEMP%\gbstudio-app` does not exist):
     `npx --yes @electron/asar extract "<GBS_ROOT>\resources\app.asar" "%TEMP%\gbstudio-app"`
   - Copy `%TEMP%\gbstudio-app\appData\js-emulator\js\GameBoyCore.js` and `GameBoyIO.js`
     → `AI\gbs-mcp\vendor\gbemulator\`
3. `npm install` is not needed.

### 3.2 Headless CLI (build) — from this repo
```cmd
cd "<GBS_ROOT>"
corepack yarn install --immutable
corepack yarn make:cli                :: generates out\cli\gb-studio-cli.js (+ buildWorker.js)
```
- The CLI is **this repo's own** (GB Studio 4.3.3): `AI\gbs-mcp` resolves it at
  `<GBS_ROOT>\out\cli\gb-studio-cli.js` (env `GBS_CLI` overrides; hint in
  `cliStatus` = «falta: corepack yarn make:cli en la raíz del repo»).
- The former `AI\tools\gb-studio` v4.1.3-pinned clone **no longer exists** (removed
  2026-12-29); do not re-clone it — everything now uses the repo CLI.
- **Known limitation — playtest:** ROMs built with this 4.3.3 CLI cannot be run by the
  vendored `vendor\gbemulator` (GameBoyCore.js copied from the packaged 4.1.3 app):
  `memoryReader[source] is not a function` (see §7). Playtest with a 4.1.3-era ROM
  (e.g. `NotAHeroGB\build\rom\game.gb`, GUI-exported 2026-12-20) or point `GBS_CLI`
  at a 4.1.3 CLI if one becomes available. Header/sym/disasm checks work with any ROM.
- The **gbdk/mod2gbt binaries are NOT in the repo**: `AI\gbs-mcp\src\build.mjs` copies
  them automatically (`ensureBuildTools`) from `%TEMP%\gbstudio-app\buildTools` into
  `<GBS_ROOT>\buildTools\<platform>-<arch>` on first build (§4.3). If the temp folder
  is deleted, re-extract the asar (§3.1). Manual check:
  `<GBS_ROOT>\buildTools\win32-x64\gbdk\bin\lcc.exe` must exist before the build.

### 3.3 REA (reverse engineering) — `AI\tools\rea`
```cmd
git clone --depth 1 https://github.com/coderfast/rea "<GBS_ROOT>\AI\tools\rea"
```
- The clone is **reference source** (docs, skills, architecture); it is NOT run from
  there (it has no `dist/`; building it requires the full turbo monorepo).
- The MCP launches the published package: `npx -y rea-agents@7 mcp` with the PATH
  preceded by `<NODE24_ROOT>` (exact command in §3.4; see §6).

### 3.4 Registration in MiMoCode — `<GBS_ROOT>\.mimocode\mimocode.json`
```jsonc
{
  "$schema": "https://mimo.xiaomi.com/mimocode/config.json",
  "mcp": {
    "gbs": {
      "type": "remote",
      "url": "http://127.0.0.1:9334/mcp",
      "oauth": false,
      "timeout": 300000
    },
    "rea": {
      "type": "local",
      "command": ["cmd.exe", "/c", "set PATH=<NODE24_ROOT>;%PATH% && npx -y rea-agents@7 mcp"],
      "timeout": 30000
    }
  }
}
```
- **`gbs` = the MCP server integrated into GB Studio** (link phase 1, see
  `AGENTS_PROJECT.md` §7 (Part II)): the app's **AI-MCP → `mcp-server on`** menu launches
  `AI/gbs-mcp/src/server.mjs` as a child process with HTTP transport on
  `127.0.0.1:9334` (`GBS_MCP_PORT` to change the port; endpoint `POST /mcp`).
  It only responds with the app open and the server **on**. Verified:
  `mimo mcp list` → `gbs ✓ connected`.
- High `timeout` (300000 ms) because `build_rom` takes ~80 s.
- Legacy: the external stdio registration (`type: local` +
  `node <GBS_ROOT>\AI\gbs-mcp\src\server.mjs`) only applies if the server is run outside
  the app; with the in-app link it is no longer needed.
- `rea` is registered as always (`type: local` with the command above).
- `chrome-devtools` may exist in the GLOBAL config; **it uses port 9222** — see §6.
- MCPs connect **at session start**: after editing the config, open a new session and
  verify: `mimo mcp list` → must show `gbs ✓ connected` and `rea ✓ connected`.

### 3.5 End-to-end verification (mandatory)
```cmd
cd "<GBS_ROOT>\AI\gbs-mcp"
node src\selftest.mjs                :: PASS: rle/png/validate/scene/create/edit/write_rle
node src\protocoltest.mjs            :: PASS: initialize + tools/list + tools/call
node src\uitest.mjs                  :: PASS: CDP (relaunches the app with --remote-debugging-port=9333)
                                       :: needs `GBS_EXE` = packaged exe, e.g.
                                       :: `out\GB Studio-win32-x64\gb-studio.exe` from `corepack yarn package`
                                       :: (verified 2027-01-02: UI OK 4/4)
node src\selftest.mjs out\game.gb    :: PASS: playtest_load/run/screenshot (after build)
node src\validate_sm83.mjs           :: PASS: SM83 VALIDATION OK — 500/500 forms + sizes
                                       vs man\gbz80.7 of AI\tools\rgbds (requires the rgbds clone)
```
Full build + playtest:
1. `gbs_build_rom` (or `node -e` over `src/build.mjs`, see README) → expected:
   `ok:true`, ~**50–80 s**, `out\game.gb` ≈ **131072 bytes**, no `EVENT_*` errors
   nor ENOENT; only tile warnings (§8).
2. `node src\selftest.mjs out\game.gb` → **TODO OK** and `out\selftest.png` shows the
   title **"NOT A HERO / PRESS START"**.

---

## 4. Critical build notes (`build_rom`)

Real CLI (there is NO `build` command):
```cmd
node out\cli\gb-studio-cli.js make:rom <path\project.gbsproj> <destiny.gb> -v
```
`build.mjs` automatically applies, before every build:

1. **`ensureCliWindowsPatch`** — the bundle detects its root with `lastIndexOf("out/cli")`;
   on Windows (`out\cli`) it fails → empty rootDir → `G:\appData\...` and
   `"No compiler for EVENT_MUSIC_PLAY..."`. It patches `gb-studio-cli.js` and
   `buildWorker.js` (both the raw and escaped `\"` variants, because webpack packages
   code inside eval strings).
2. **`ELECTRON_OVERRIDE_DIST_PATH`** in the env — the CLI does
   `import { app } from "electron"`; without an Electron binary, `require('electron')`
   would try to **download it** (hang at «Downloading Electron binary...»). With the
   variable it returns a fake path; the code tolerates `app === undefined`.
3. **`ensureBuildTools`** — copies `buildTools\win32-x64` (gbdk, mod2gbt, tools_version)
   from `%TEMP%\gbstudio-app\buildTools` into `<GBS_ROOT>\buildTools\<platform>-<arch>`
   (§3.2 / §3.1).
4. **gbvm submodule** — mandatory (§3.2).

GB Studio's **Play** mode does **not** write `.gb`; ROMs come from
`gbs_build_rom` or from the GUI *File → Export ROM*
(`<GBS_ROOT>\NotAHeroGB\build\rom\game.gb`).

---

## 5. MCP `gbs` — tool surface (23)

| Group | Tools |
|---|---|
| Validation | `gbs_validate_project` (JSON/ids/refs/RLE/triggers/PNGs), `gbs_scene_info` (decoded collisions, palette slots, actors/triggers), `gbs_background_info` (band-green indices, colors, **unique tiles**), `gbs_sprite_info` (Light/Mid/Dark + in-game palette preview) |
| Validated editing | `gbs_edit_resource` (merges keys and revalidates EVERYTHING), `gbs_write_rle_field` (`collisions`/`tileColors` with exact length w·h), `gbs_create_resource` (new resource with `_resourceType`) |
| Build | `gbs_build_rom`, `gbs_build_status` |
| Playtest (headless emulator) | `gbs_playtest_load`, `_run`, `_press` (keys `right,left,up,down,a,b,start,select`), `_screenshot`, `_status`, `_reset` → PNGs in `AI\gbs-mcp\out\` |
| GB Studio UI (CDP) | `gbs_ui_connect` (port **9333**), `_status`, `_screenshot`, `_eval`, `_click` (CSS selector), `_press_key`, `_find_controls` (filters by `title`/text), `_close` |

Operational details:
- **CDP port = 9333.** **9222 is taken by the Chrome of the `chrome-devtools` MCP**;
  never use it for GB Studio.
- `ui_connect` **kills and relaunches** the app if the port is absent (session policy:
  zip-backup the project first if there are unsaved changes); `forceRestart:true`
  switches project.
- GB Studio's menus are **native** (not DOM). Editor buttons are matched by their
  Spanish `title` attribute: `Ejecutar` (Play), `Exportar cómo...`,
  `Registro de compilación`.
- Emulator details: the ROM is passed as a **latin1 string** (`charCodeAt`); `settings`
  and `firstIteration/iterations` must be initialized; the framebuffer is `int32[23040]`
  (160×144) with channel order **rgb** (`bgr` parameter available).

---

## 6. REA — reverse engineering (applicability to ROMs)

**Registration:** the `rea` entry (§3.4) → `set PATH=<NODE24_ROOT>;%PATH% && npx -y rea-agents@7 mcp`
→ **288 tools** (verified with handshake: `initialize` → serverInfo `{name:"rea", version:"7.2.0"}`).

**Versions (must be respected):**
| Package | Node engines | Status here |
|---|---|---|
| `rea-agents@7` (latest, e.g. 7.2.0) | `^22.23.4 \|\| ^24.22.1 \|\| >=26.12.1` | ✅ **current pin** — requires side-by-side Node ≥24.22.1 (**tested 24.24.0**) **and** that the process uses that node (see §7: npx PATH trick on Windows) |
| `rea-agents@6` | mostly `^22.19.0 \|\| ^24.11.0`; some 6.x with `^24.22.1` | check engines before installing |
| `rea-agents@5` | `^22.19.0 \|\| ^24.11.0 \|\| >=26.0.0` | ✅ **fallback** for machines without a new Node (133 tools, handshake OK with 24.14.1) |

- **Why the PATH trick was needed:** on Windows, `npx` runs the package's bin through the
  `node` resolved from **PATH**, not the `node.exe` you started with — that is why REA
  kept saying «this process runs Node.js 24.14.1» even when launched with 24.24.0.
  Solution: `set PATH=<NODE24_ROOT>;%PATH% && npx ...` inside the MCP command (inherited
  by children) or, equivalently,
  `<NODE24_ROOT>\node.exe <NODE24_ROOT>\node_modules\npm\bin\npx-cli.js ...`
  **also accompanied by the PATH** (REA can spawn child processes).
- Cache: the first run of `@7` is slow (download); let it finish before the handshake
  (`npx -y rea-agents@7 --help` works as a pre-warm: it should print
  `rea@7.2.0 — Reverse engineer...`).
- **`deprecated prebuild-install@7.1.3` warning** (appears when installing REA): npm's
  official message = *«No longer maintained. Please contact the author of the relevant
  native addon; alternatives are available.»* — just a **warning**, it does not block.
  Real alternatives according to the package's own README and the ecosystem:
  1. **`prebuildify` + `node-gyp-build`** (official recommendation of its README),
  2. **`@mapbox/node-pre-gyp`** (published, v2.0.3 — maintained prebuilt binaries),
  3. fallback **`node-gyp rebuild`** (build from source; the package's own pattern
     `"install": "prebuild-install || node-gyp rebuild"`).
  CAREFUL: `node-gyp-downloads` does **NOT exist** on npm (404 verified) — do not cite it.
  The fix belongs to REA's upstream package; it is not patched here.

**Is it useful for studying ROMs (.gb)?**
- **Directly, with our `gbs_*` tools (recommended for ROMs):** header/ROM diffs, source
  project validation, reproducible build and **playtest with screenshots** — already used
  in this session (e.g. GUI vs CLI header diff, 0x143 C0/80, identical Nintendo logo).
- **With REA — verified in practice (2026-12-20):**
  - ✅ `rea capabilities` → providers working on Windows: **`native-ui`** (native UI
    capture with UI Automation/WIC) and **`rea-artifact-graph`** (artifact inventory,
    **ASAR expansion**, keyed archives, trace_dylib_resolution, extract/inspect).
  - ✅ `rea_audit_release_exposure AI\gbs-mcp\out\game.gb` → recognizes the ROM
    (**`format: game-boy-rom`**, sha256, evidence_id from the evidence system) and runs
    its checks. **Dedicated Game Boy ROM inventory** (documented limitation of the tool
    itself): reads the **cartridge header 0x100..0x150** — entry code, boot logo match,
    title, CGB/SGB flags, cartridge type, declared ROM/RAM, licensee, version and
    checksums (declared vs computed); exposes `header.bin`/`program.bin` ranges. It does
    not run or patch. **Real result on our ROM:**
    `native.debug_companions: exposed` (severity medium) — it detected the sibling
    `game.map`: do not package `.map`/`.sym`/`.ihx` next to the ROM when sharing;
    source maps `not_observed` ✓.
  - ✅ **Session smoke (after restart):** `mimo mcp list` = 3 servers ✓ and the `rea_*`
    tools (~288) exposed; a real call to `rea_inspect_analysis_settings` (no target)
    returned the 41 runtime settings (providers ghidra/hopper/jadx/yara/gdb/kuna/jeb…,
    ASAR budgets, Node heap ~4.5 GB) and `rea_audit_release_exposure` completed via MCP.
  - ❌ **Attempt to decompile `game.gb` (2026-12-20, real MCP):**
    1. `rea_open_binary` → **opens OK** (`kind: archive`, `format: game-boy-rom`,
       `architecture: null`).
    2. `rea_binary_overview` / analysis → **capability_unavailable**: all **4 providers
       reject the target** (`target_kind: archive`): ghidra (`not_configured` + *"imports
       executable targets, not archive targets"*), hopper (`unsupported_host` on win32 +
       *"cannot directly analyze archive targets"*), ida (`not_configured` +
       executables/DB only), kuna (Linux/macOS/WSL2 + *"executable images, not archives"*).
    3. The `architecture` enum of `rea_open_binary` =
       **`6502, 8051, x86, x86_64, arm, arm64, m68k`** — **it does not include SM83/Game
       Boy** (and `raw-binary` requires an enum architecture).
    **Conclusion: REA 7.2.0 does NOT disassemble GB ROMs — installing Ghidra does not
    unlock it either** (the rejection is of the target type, not only of availability).
  - ✅ **What it DOES extract from the ROM without a provider** (via MCP):
    `rea_inspect_file_strings` → **1305 strings** (1100 utf-8 + 205 utf-16le) with full
    file coverage, including the cartridge title **`NOTAHEROGB`** at offset 306; plus the
    audit's header inventory. The evidence budget was respected (112 KB > 32 KB → summary
    + paginated retained evidence via `inspect_analysis_view`).
  - Careful: every `audit`/`analyze` creates **evidence records** in the REA session
    (in memory; `maximum_representation_bytes` ~1 GB) — for long analysis sessions,
    clean/restart the server if it grows too much.

---

## 7. Known troubleshooting

| Symptom | Cause | Solution |
|---|---|---|
| `Downloading Electron binary...` and hung build | `require('electron')` without binary | already avoided by `ELECTRON_OVERRIDE_DIST_PATH` (§4.2); do not remove it |
| `G:\appData\...` / `G:\buildTools\...` ENOENT | Windows rootDir unpatched | already applied by `ensureCliWindowsPatch` (§4.1); if it reappears: check that it patches **both cli and buildWorker** |
| `No compiler for command EVENT_*` | same rootDir issue (event registry does not load) | same as §4.1 |
| ENOENT `_gbsbuild\Makefile` | gbvm submodule missing | `git submodule update --init --depth 1` |
| `lcc.exe` / «path not found» when compiling | gbdk not copied | `ensureBuildTools` or manual copy §3.2 |
| ROM fails in playtest: `memoryReader[source] is not a function` | ROM built with this repo's 4.3.3 CLI vs the vendored 4.1.3 GameBoyCore (upstream removed its js-emulator in 4.3.3, commit `15b282ed1`) | known limitation (§3.2): playtest with a 4.1.3-era ROM (e.g. `NotAHeroGB\build\rom\game.gb`) or point `GBS_CLI` at a 4.1.3 CLI if available; build/header/sym/disasm work with the repo CLI |
| Port 9222 responds but it is not GB Studio | Chrome of the chrome-devtools MCP | use **9333** |
| Editor «(Unsaved)» after editing on disk | stale in-memory state | close **without saving** and reopen (or `ui_connect` with backup) |
| `Background contains too many unique 8x8px tiles (N > 192)` | procedural art with noise | NON-fatal warning; reduce unique tiles (current: platform_path 514, parallax 335) |
| `EBADENGINE` installing REA@7 with Node 24.14.1 | engines of @7 | use side-by-side Node ≥24.22.1 + PATH prepend (§3.4/§6); or fallback `rea-agents@5` |
| REA says «this process runs Node.js 24.14.1» even when launched with another `node.exe` | on Windows, npx resolves `node` from **PATH**, not from the parent executable | `set PATH=<NODE24_ROOT>;%PATH% && npx -y rea-agents@7 mcp` (inherits the PATH to children) |
| TLS `ERR_CERT_*` on downloads | local TLS interceptor (AVG) | check the network headers before blaming the site |
| After the app opens+saves a project: validate reports `backgroundId/spriteSheetId inexistente`, stats `sprites:0 backgrounds:0` | the 4.3.3 app migrated records to `assets/<tipo>/<png>.gbsres` (next to the PNG) | already handled: `validate.mjs` scans `project/` **and** `assets/` (dual root, 2027-01-02); if it regresses, re-check that both walks are present |

---

## 8. Closed tasks (T1–T9) — history

| # | Task | Result |
|---|---|---|
| T1 | `AI/gbs-mcp` structure + vendor | ✅ zero-deps, README, out/ |
| T2 | Validation tools | ✅ selftest PASS (RLE/PNG/real validate: 151 files, 3 scenes) |
| T3 | Headless playtest | ✅ A=207k px, right=132k px, B=846 px of diff |
| T4 | End-to-end tests | ✅ selftest + protocoltest (23 tools) + uitest |
| T5 | Registration in MiMoCode | ✅ `.mimocode\mimocode.json`; `mimo mcp list` = 3 servers ✓ |
| T6 | Validated editing | ✅ create/edit/write_rle (+ length rejection) |
| T7 | Headless build | ✅ make:rom 50–80 s → out/game.gb; 4 patches (§4) |
| T8 | CDP UI control | ✅ port 9333; screenshot/eval/click/keys; buttons by `title` |
| T9 | CLI↔app 4.1.3 alignment | ✅ v4.1.3-pinned + rebuild + playtest PASS (title rendered) |

Extras: **REA** MCP (`rea-agents@5`, 133 tools) registered; its source clone in
`AI\tools\rea`.

## 9. Allowed maintenance / cleanup
- Deletable without effects: `AI\gbs-mcp\out\edit_test\` (test residue), demo PNGs in
  `out\`.
- Keep: `vendor\gbemulator`, `tools\gb-studio` (pinned branch), `tools\gbdk-2020`
  (reference), logs `AI\tools\*.log` (installation evidence), backups
  `%TEMP%\NotAHeroGB_*.zip`.
- **`tools\gbdk-2020` is ONLY documentation/source** (SDCC·lcc docs, `sym/map/ihx`
  formats, crt0/entry, examples, `png2asset`, `gbdk-lib`): **never** copy it over
  `buildTools\win32-x64\gbdk` (the ACTIVE toolchain used by GB Studio's engine, with its
  `tools_version`; SDCC/GBDK versions are not interchangeable — GBDK's own README
  documents convention breaks between versions).
- `%TEMP%\gbstudio-app` is **volatile**: if it disappears, re-extract (§3.1);
  `ensureBuildTools` warns with instructions if the toolchain is missing.
