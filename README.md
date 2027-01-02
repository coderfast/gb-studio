# GB Studio

[![Github Actions Status](https://github.com/chrismaltby/gb-studio/actions/workflows/main.yml/badge.svg?branch=develop)](https://github.com/chrismaltby/gb-studio/actions?query=branch%3Adevelop) [![Storybook](https://img.shields.io/badge/Storybook-FF4785?logo=storybook&logoColor=white)](https://chrismaltby.github.io/gb-studio/storybook) [![Code Coverage](https://img.shields.io/badge/Coverage-blue?logo=jest&logoColor=white)](https://chrismaltby.github.io/gb-studio/coverage)

<p align="center">
  <img src="DOCS/project_image.jpeg" alt="GB Studio with MCP — the GitHub project connected to AI agents through the Model Context Protocol" width="600">
</p>

Copyright (c) 2019-2026 Chris Maltby, released under the [MIT license](https://opensource.org/licenses/MIT).

AI MCP Copyright (c) 2027 Coderfast, released under the MIT License

Patreon: [gbstudiodev](https://www.patreon.com/gbstudiodev)  
Twitter: [@maltby](https://www.twitter.com/maltby)  
Reddit: [/r/gbstudio](https://www.reddit.com/r/gbstudio)  
Discord: [Join Chat](https://discord.gg/bxerKnc)

GB Studio is a quick and easy to use retro game creator for Game Boy available for Mac, Linux and Windows.
For more information see the [GB Studio](https://www.gbstudio.dev) site

![GB Studio](gbstudio.gif)

GB Studio consists of an [Electron](https://electronjs.org/) game builder application and [GBVM](https://github.com/chrismaltby/gbvm), a C-based game engine using [GBDK](https://gbdk.org/).

## Installation

Download a release for your operating system from the [GB Studio Downloads](https://www.gbstudio.dev/download) page.

Or to run from source, clone this repo then:

- Install [NodeJS](https://nodejs.org/) (required version is given in [.nvmrc](.nvmrc))

```bash
> cd gb-studio
> corepack enable
> yarn
> npm run fetch-deps
> npm start
```

After checking out a new version you may also need to fetch dependencies again to ensure you have the latest version of GBVM + GBDK etc.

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

Install GB Studio from source as above then

```bash
> npm run make:cli
> yarn link
# From any folder you can now run gb-studio-cli
> $(yarn bin gb-studio-cli) -V
> $(yarn bin gb-studio-cli) --help
```

### Update the CLI

Pull the latest code and run make:cli again, yarn link is only needed for the first run.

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

This fork integrates an **MCP (Model Context Protocol) server directly into GB Studio** so an AI agent (e.g. MiMo-V2.6-Flash) can drive 100% of the app's functionality.

- **Toggle from the app:** the native **AI-MCP** menu → `mcp-server on` / `mcp-server off`. When on, an HTTP MCP endpoint listens on `http://127.0.0.1:9334/mcp` (override the port with `GBS_MCP_PORT`); the server runs **in-process** with the app (no child process).
- **Headless launch (no GUI):**

  ```bash
  > gb-studio --mcp-server-on    # no windows; AI-MCP server active and ready for an AI session
  > gb-studio --mcp-server-off   # normal launch without the server
  ```

- **35 MCP tools** for agents: project validation/editing/creation (`validate_project`, `edit_resource`, `create_project`, `import_asset`, `install_plugin`, …), builds and exports (`build_rom`, `export_web`, `export_pocket`, `eject`), headless playtest, GB Studio UI control over CDP (`ui_eval`, `ui_click_at`, `ui_key` for native accelerators…), ROM analysis and `dialogue_review` (full `EVENT_TEXT` inventory). Authoritative list and usage: [`AI/gbs-mcp/README.md`](AI/gbs-mcp/README.md) — including the test scripts (`selftest`, `protocoltest`, `uitest`).
- **Registering with an AI client** (example for `.mimocode/mimocode.json`):

  ```jsonc
  { "mcp": { "gbs": { "type": "remote", "url": "http://127.0.0.1:9334/mcp", "oauth": false, "timeout": 300000 } } }
  ```

  The endpoint only responds while the app is open and the server is **on**. Full setup, verification and troubleshooting: [`AGENTS_PROJECT_AI_TOOLS_INSTALL.md`](AGENTS_PROJECT_AI_TOOLS_INSTALL.md). Project rules and both work scopes (building the app + the MCP): [`AGENTS_PROJECT.md`](AGENTS_PROJECT.md).

### Third-party tools in `AI/tools`

Convenient reference copies of third-party GitHub projects live under `AI/tools/` (shallow clones; **reference/docs only** — the app never executes them from there, and they never replace the active `buildTools/` toolchain).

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

Clone the upstream project or your own mirror/fork (the existing vendored tools were cloned from `github.com/coderfast/*` mirrors). Keep everything AI-related inside `AI/` — that separation is an invariant of this repo (see [`AGENTS_PROJECT.md`](AGENTS_PROJECT.md)).

## GBS Music

A standalone web application of the music editor is available at https://music.gbstudio.dev/

To run this application locally

```bash
> npm run start:music-web
```

or to generate the assets for self hosting

```bash
> npm run build:music-web
```

which will output build files to `out/music-web`.

## Documentation

[GB Studio Documentation](https://www.gbstudio.dev/docs)

## Note For Translators

If you'd like to help contribute new language localisations to GB Studio you can do so by submitting pull requests adding or updating the JSON files found here https://github.com/chrismaltby/gb-studio/tree/develop/src/lang

If you're looking to update an existing translation with content that is missing, there is a handy script that lists keys found in the English localisation that are not found and copies them to your localisation

```bash
npm run missing-translations lang
# e.g. npm run missing-translations de
# e.g. npm run missing-translations en-GB
```
