# AI/ — artificial intelligence tools of the workspace

This folder contains **everything related to AI/MCPs**. Do not mix it with the GB Studio
program (`gb-studio.exe`, `resources/`, `*GB/` projects), which lives at the root.

```
AI/
└── gbs-mcp/                # MCP server for working with GB Studio projects
    ├── package.json        # zero external dependencies (no npm install)
    ├── README.md
    ├── src/
    │   ├── server.mjs      # MCP entry (stdio JSON-RPC) + tool registry
    │   ├── validate.mjs    # project validation + PNG/scene analysis
    │   ├── rle.mjs         # GB Studio RLE codec (tileColors / collisions)
    │   ├── png.mjs         # own PNG codec (native zlib)
    │   ├── emulator.mjs    # headless playtest with embedded GameBoyCore.js
    │   ├── selftest.mjs    # tests against the real project
    │   └── protocoltest.mjs# MCP transport tests
    ├── vendor/
    │   └── gbemulator/     # GameBoyCore.js + GameBoyIO.js copied from GB Studio
    └── out/                # generated screenshots and previews
```

## Exposed tools

| Tool | What for |
|---|---|
| `validate_project` | JSON, broken ids/refs, RLE collisions, triggers, missing PNGs |
| `scene_info` | scene: decoded collisions, palette slots, actors, triggers |
| `background_info` | GBS indices, colors, unique tiles (VRAM risk), posterization |
| `sprite_info` | Light/Mid/Dark colors + scaled preview with in-game palette |
| `playtest_load/run/press/screenshot/status/reset` | headless emulator: load ROM, frames, keys, screenshots |

## Manual usage

```bash
node src/selftest.mjs               # logic tests
node src/selftest.mjs path/rom.gb   # + full playtest
node src/romstudy.mjs <rom> [more]   # per-bank disassembly -> <base>.txt + <base>_tiles.png
node src/romsheets.mjs <rom> [more]  # filtered sheets <base>_tiles_filtered.png + per-bank <base>_bankNN_tiles.png (BANK nn label drawn)
node src/romfilter2.mjs <rom> [more] [tau]  # PHASE 2 CLOSED (default tau=0.5): phase1 + neighbor coherence (left↔right and bottom↔top edges on a 128 grid) + unique-tile dedup -> <base>_tiles_p2.png + <base>_tiles_p2_map.json (sheetTile→origTiles/origByteOffsets map to locate a sheet tile in the raw ROM) | RESULTS: S1 655/4096 (16%) at 1024x64 · S1C 15051/65536 (23%) at 1024x960 | stats per tau 0.3-0.7 printable on every run
node src/rompalette.mjs <rom> [frames]  # REAL palette: GBC reads gbcBGRawPalette/gbcOBJRawPalette from the core (8x4 15-bit colors) -> <base>_palette.{txt,json} + _palette.png (swatch); DMG reads BGP/OBP0/OBP1 (FF47-49) + hardware ramp
node src/romaudio.mjs <rom> [seconds=5] [key]  # REAL audio + VGM + loop: runs the ROM with captured audio -> <base>_audio.wav (44150 Hz stereo 16-bit) + <base>_gs.wav (8000 Hz mono 8-bit, compileWav's happy path) + <base>_audio.vgm (APU writes, validate with node src/vgmcompile.cjs <file.vgm>) + <base>_audio.txt (stats + LOOP detected); key accepts several `start,b` pressed at 1 s, 2.5 s, 4 s… (music: 10-30 s; effects: 1-3 s with the key that triggers them; S1 needs `start` to enable sound)
node src/validate_sm83.mjs            # validates sm83.mjs's table against the rgbds manual man/gbz80.7 (default ../tools/rgbds/man/gbz80.7) -> SM83 VALIDATION OK: 500/500 forms + 500/500 sizes (12 expected invalid = CB + NONI)
node src/vgmcompile.cjs <file.vgm>     # validates a VGM with the fork's REAL compiler (compileVGM.ts via ts-node) -> VGM OK / VGM FAIL
node src/wavcompile.cjs <file.wav>     # validates a WAV with the fork's REAL compiler (compileWav.ts via ts-node) -> WAV OK / WAV FAIL
node src/protocoltest.mjs           # MCP transport tests
node src/server.mjs                 # MCP server over stdio (launched by MiMoCode)
```

Variables: `GBS_PROJECT` = default project folder
(`G:\descargas\GB Studio-win32-x64\NotAHeroGB` if not defined).

## Notes

- The playtest ROM is obtained with GB Studio → **Export ROM** (Play mode does not write
  a file). Pending: headless CLI from the `coderfast/gb-studio` fork.
- The emulator is the same JS GB Studio uses in its Play window (GameBoyCore.js), copied
  here to avoid depending on temp files.
