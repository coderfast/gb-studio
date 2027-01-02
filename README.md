# GB Studio
<p align="center">
  <img src="DOCS/project_image_rounded.png" alt="GB Studio with MCP — the GitHub project connected to AI agents through the Model Context Protocol" width="600">
</p>

Copyright (c) 2019-2026 Chris Maltby, released under the [MIT license](https://opensource.org/licenses/MIT). AI MCP Copyright (c) 2027 Coderfast, released under the [MIT license](https://opensource.org/licenses/MIT).

Patreon: [gbstudiodev](https://www.patreon.com/gbstudiodev)  
Twitter: [@maltby](https://www.twitter.com/maltby)  
Reddit: [/r/gbstudio](https://www.reddit.com/r/gbstudio)  
Discord: [Join Chat](https://discord.gg/bxerKnc)

**GB Studio** is a quick, easy-to-use, drag-and-drop **retro game creator for Nintendo Game Boy** — free, open source (MIT licensed) and available for **Windows, macOS and Linux**. Build your game visually and export it as a Game Boy ROM (`.gb`), an Analogue Pocket file or a web build.

For more information, see the official [GB Studio](https://www.gbstudio.dev) site.

<p align="center">
  <img src="gbstudio.gif" alt="GB Studio — drag-and-drop retro game maker for Game Boy in action">
</p>

GB Studio consists of an [Electron](https://electronjs.org/) game builder application and [GBVM](https://github.com/chrismaltby/gbvm), a C-based game engine using [GBDK](https://gbdk.org/). This repository also ships an **AI-MCP integration** (see [AI-MCP: controlling GB Studio from an AI](#ai-mcp-controlling-gb-studio-from-an-ai)) that lets AI agents operate the full editor.

## Contents

- [Installation](#installation)
- [GB Studio CLI](#gb-studio-cli)
- [AI-MCP: controlling GB Studio from an AI](#ai-mcp-controlling-gb-studio-from-an-ai)
- [GBS Music](#gbs-music)
- [Documentation](#documentation)
- [Note For Translators](#note-for-translators)

## Installation

Download a release for your operating system from the [GB Studio Downloads](https://www.gbstudio.dev/download) page.

Or to build from source: clone this repository, then

- Install [NodeJS](https://nodejs.org/) (the required version is given in [.nvmrc](.nvmrc))

```bash
> cd gb-studio
> corepack enable
> yarn
> npm run fetch-deps
> npm start
```

After checking out a new version you may also need to fetch dependencies again, to make sure you have the latest version of GBVM + GBDK etc.

```bash
> cd gb-studio
> npm run fetch-deps
```

GB Studio currently uses Node 24 LTS. If you have [NVM](https://github.com/nvm-sh/nvm) installed you can use the included `.nvmrc` to switch to the supported Node version.

```bash
> cd gb-studio
> nvm use
```

## GB Studio CLI

Install GB Studio from source as above, then:

```bash
> npm run make:cli
> yarn link
# From any folder you can now run gb-studio-cli
> $(yarn bin gb-studio-cli) -V
> $(yarn bin gb-studio-cli) --help
```

### Update the CLI

Pull the latest code and run `make:cli` again (`yarn link` is only needed the first time).

```bash
> npm run make:cli
```

### CLI Examples

- **Export Project**

  ```bash
  > $(yarn bin gb-studio-cli) export path/to/project.gbsproj out/
  ```

  Export GBDK project from gbsproj to out directory

- **Export Data**

  ```bash
  > $(yarn bin gb-studio-cli) export -d path/to/project.gbsproj out/
  ```
  Export only src/data and include/data from gbsproj to out directory

- **Make ROM**

  ```bash
  > $(yarn bin gb-studio-cli) make:rom path/to/project.gbsproj out/game.gb
  ```

  Make a ROM file from gbsproj

- **Make Pocket**

  ```bash
  > $(yarn bin gb-studio-cli) make:pocket path/to/project.gbsproj out/game.pocket
  ```

  Make a Pocket file from gbsproj

- **Make Web**
  ```bash
  > $(yarn bin gb-studio-cli) make:web path/to/project.gbsproj out/
  ```
  Make a Web build from gbsproj

- **Make ROM with Usage Report**

  ```bash
  > $(yarn bin gb-studio-cli) make:rom path/to/project.gbsproj out/game.gb --usage
  ```

  Make a ROM file from gbsproj and print a ROM usage report to stdout

## AI-MCP: controlling GB Studio from an AI

This repository includes a **Model Context Protocol (MCP) server built directly into GB Studio**, so an **AI agent** (any MCP-capable client, such as MiMo-V2.6-Flash) can drive 100% of the app: project creation, validation and editing, ROM / web / Pocket builds, headless playtest emulation, UI automation over the Chrome DevTools Protocol (CDP), and ROM analysis.

- **Toggle from the app:** use the native **AI-MCP** menu → `mcp-server on` / `mcp-server off`. While the server is on, an HTTP MCP endpoint listens at `http://127.0.0.1:9334/mcp` (change the port with `GBS_MCP_PORT`). The server runs **in-process** with the application — no child process.
- **Headless launch (no GUI):**

  ```bash
  > gb-studio --mcp-server-on    # no windows; AI-MCP server active and ready for an AI session
  > gb-studio --mcp-server-off   # normal launch without the server
  ```

- **35 MCP tools** for agents, covering project validation/editing/creation (`validate_project`, `edit_resource`, `create_project`, `import_asset`, `install_plugin`, …), builds and exports (`build_rom`, `export_web`, `export_pocket`, `eject`), headless playtest, GB Studio UI control over CDP (`ui_eval`, `ui_click_at`, `ui_key` for native accelerators…), ROM analysis, and `dialogue_review` (a full `EVENT_TEXT` inventory). The authoritative list and usage guide — including the test scripts (`selftest`, `protocoltest`, `uitest`) — is [`AI/gbs-mcp/README.md`](AI/gbs-mcp/README.md).
- **Registering with an AI client** (example for `.mimocode/mimocode.json`):

  ```jsonc
  { "mcp": { "gbs": { "type": "remote", "url": "http://127.0.0.1:9334/mcp", "oauth": false, "timeout": 300000 } } }
  ```

  The endpoint only answers while the app is open and the server is **on**. Full setup, verification and troubleshooting: [`AGENTS_PROJECT_AI_TOOLS_INSTALL.md`](AGENTS_PROJECT_AI_TOOLS_INSTALL.md). Project rules and both work scopes (building the app + the MCP): [`AGENTS_PROJECT.md`](AGENTS_PROJECT.md).

### Third-party tools in `AI/tools`

Convenient reference copies of third-party GitHub projects live under `AI/tools/` (shallow clones used for **reference and documentation only** — the app never executes them from there, and they never replace the active `buildTools/` toolchain).

**Already vendored:** [`rgbds`](https://github.com/gbdev/rgbds) (assembler + opcode manuals), [`gbdk-2020`](https://github.com/gbdk-2020/gbdk-2020) (source/SDCC docs), [`pandocs`](https://github.com/gbdev/pandocs) (offline GB specification), [`mgba`](https://github.com/mgba-emu/mgba) (emulator), [`rea`](https://github.com/morluto/rea → mirror `coderfast/rea`) (source of the `rea` MCP package).

**Recommended additions:**

| Project | Why it's convenient here |
|---|---|
| [`pinobatch/hUGETracker`](https://github.com/pinobatch/hUGETracker) | Authoring/reference for the `.uge` music format GB Studio uses (music tooling, future note-level editing) |
| [`rizinorg/rizin`](https://github.com/rizinorg/rizin) (+ [`Cutter`](https://github.com/rizinorg/cutter)) | Reverse-engineering provider integrated by the `rea` MCP (see `PLANS/PLAN_REA_FUNCTIONALITY.md`) |
| [`NationalSecurityAgency/ghidra`](https://github.com/NationalSecurityAgency/ghidra) (+ JDK 25) | Decompiler provider for `rea` (Ghidra ≥ 12.2 required — same doc; free, no account) |
| [`LIJI32/SameBoy`](https://github.com/LIJI32/SameBoy) | Reference Game Boy emulator with rich debugging — handy to cross-check playtest behaviour |

```bash
> git clone --depth 1 https://github.com/pinobatch/hUGETracker AI/tools/hUGETracker
# same pattern for the others you need:
# git clone --depth 1 https://github.com/rizinorg/rizin           AI/tools/rizin
# git clone --depth 1 https://github.com/NationalSecurityAgency/ghidra AI/tools/ghidra
# git clone --depth 1 https://github.com/LIJI32/SameBoy           AI/tools/SameBoy
```

Clone the upstream project or your own mirror/fork (the existing vendored tools were cloned from `github.com/coderfast/*` mirrors). Keep everything AI-related inside `AI/` — that separation is an invariant of this repository (see [`AGENTS_PROJECT.md`](AGENTS_PROJECT.md)).

## GBS Music

A standalone web version of the music editor is available at https://music.gbstudio.dev/

To run this application locally:

```bash
> npm run start:music-web
```

or to generate the assets for self-hosting:

```bash
> npm run build:music-web
```

Build files are written to `out/music-web`.

## Documentation

[GB Studio Documentation](https://www.gbstudio.dev/docs) — guides for building games, working with events and scripts, GBVM and the rest of the editor.

## Note For Translators

If you'd like to help contribute new language localisations to GB Studio, do so by submitting pull requests that add or update the JSON files found here: https://github.com/chrismaltby/gb-studio/tree/develop/src/lang

If you're updating an existing translation and need to find content that is missing, there is a handy script that lists keys found in the English localisation but not in yours, and copies them into your localisation:

```bash
npm run missing-translations lang
# e.g. npm run missing-translations de
# e.g. npm run missing-translations en-GB
```
