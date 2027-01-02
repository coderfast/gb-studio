# PLAN_DEVELOPMENT.md — Development plan: status, discoveries and pending work

> Control document for continuity across sessions/agents. Paths relative to `<GBS_ROOT>`
> (the folder containing `gb-studio.exe`). Last updated: **2027-01-02** — this document
> **merges the former `PLAN_DEVS.md` (Part B) with the former roadmap
> `PLAN_DEVELOPMENT.md` (Part A)**; `PLAN_DEVS.md` no longer exists. W2 closed the same
> day. Earlier milestones: §6 plan 2026-12-26, audio work 2026-12-24.
> Related: `AGENTS_PROJECT.md` (root, Parts I/II), `AGENTS_PROJECT_AI_TOOLS_INSTALL.md`,
> `DEVELOPMENT_CHRONOLOGY_LOG.md` (history). `PLANS/PLAN_REA_FUNCTIONALITY.md` is a
> separate document (not part of this merge).

---

## Part A — Roadmap (pending work)

> Roadmap content absorbed from the former standalone roadmap file (this merged
> `PLAN_DEVELOPMENT.md` supersedes it); do not duplicate checkboxes — they live in
> **§6.3 below**.

### Current state (2027-01-02)

- **Phase 1 (link) completed:** native **AI-MCP** menu (`mcp-server on/off`),
  `src/lib/mcp/mcpLink.ts` launches `AI/gbs-mcp` as a child process over HTTP (port
  9334), registration in `.mimocode/mimocode.json` (`mimo mcp list` → `gbs ✓ connected`).
- **W1 done (2026-12-29)** and **W2 done (2027-01-02)** — checklists in §6.3.
- **Roadmap P1 all DONE (2027-01-02):** headless `--mcp-server-on/off` flags, `build_rom`
  repointed to the repo CLI (`out/cli/gb-studio-cli.js`), `uitest` unblocked (packaged
  exe, **UI OK 11/11 ×2**).
- **4.3.3 app migration incident closed (2027-01-02):** resource records moved to
  `assets/<tipo>/<png>.gbsres`; `validate.mjs` dual-root scan — §2.4.
- **Suites green (Windows):** `yarn tsc`/`lint`/`test` (324 suites / 4157 tests) +
  `selftest TODO OK` (4.1.3-era ROM) + `protocoltest` **27 tools** + `validate_sm83
  500/500` + `uitest UI OK`.
- Pushed to `origin/master_mcp` up to `fd0721d3f`; **work after that commit is still
  local** (W2 + migration fixes + these docs) — push when the user asks.

### P1 — Short term — ALL DONE (2027-01-02)

1. **Headless CLI `--mcp-server-on` / `--mcp-server-off` — DONE** (flags in
   `src/apps/gb-studio/main.ts` + `src/lib/mcp/mcpFlags.ts` with unit tests; e2e:
   port 9334 + HTTP 200, no windows). See `AGENTS_PROJECT.md` §7.
2. **`build_rom` repo CLI — DONE** (`DEFAULT_CLI`/`cliStatus`/`ensureBuildTools`
   repointed to `out/cli/gb-studio-cli.js` from `corepack yarn make:cli`; e2e build
   57 s / 131072 B; `vgmcompile`/`wavcompile` repointed; known playtest limitation
   documented in the install guide §3.2/§7 — repo 4.3.3 ROMs vs vendored 4.1.3 emulator).
3. **`uitest` unblocked — DONE** (legal exe built from source:
   `corepack yarn package` → `out/GB Studio-win32-x64/gb-studio.exe`; `GBS_EXE=<exe>`
   → UI OK; the fixed 3 s sleep became a 20 s load-poll).

### P2 — Phase 2: MCP integrated in-process (NEXT big item)

4. **Integrate the server without a child process** — menu manages the server
   in-process; `mcpLink.ts` spawn retires. Rules: no rewrite from scratch, inherit the
   tool catalog, keep `selftest`/`protocoltest`/`validate_sm83` + app Jest green,
   `src/` style for repo code. **Scope = the §6 three-part path (user decision
   2027-01-02, recorded in `AGENTS_PROJECT.md` §7):** core stays in `\AI`, layer
   `\AI\src_mcp_api_calls`, `src/` keeps only thin call sites.

### P3 — «100% functionality» fronts → **§6.3 below**

> W1 and W2 are done there (checkboxes live only in §6.3 — this roadmap does not
> duplicate them). Order after W2: **W3 → W4/W5 (parallel) → W6**. User-blocked
> backlog (tiles>192 design decision, floor-mottling QA): §3.7 last item.

### P4 — Three-OS gate (AGENTS_PROJECT §10)

- [ ] Run the full suite on **Linux** and **macOS** (only verified on Windows):
      `yarn tsc && yarn lint && yarn test` + `selftest` + `protocoltest` +
      `validate_sm83` + 1 end-to-end `build_rom` + 1 `playtest_screenshot` per OS.
- [ ] Confirm the Windows-only inventory (§10) stays empty.

### Actions that depend on the user

| Action | Why |
|---|---|
| Open a **new session** with the app on `mcp-server on` | The `gbs_*` MCP tools load at session start (not present in a session started before registration) |
| **Design** decision on tiles>192 + visual QA of the floor mottling (screenshots) | §3.7 backlog — art cannot be retouched without direction |

### Quick verification (all layers, before closing any task)

```bash
corepack yarn tsc && corepack yarn lint && corepack yarn test    # app (TS)
cd AI/gbs-mcp
node src/selftest.mjs out\game.gb     # TODO OK (use a 4.1.3-era ROM: install guide §3.2)
node src/protocoltest.mjs             # PROTOCOL OK, exit 0
node src/validate_sm83.mjs            # SM83 VALIDATION OK 500/500
set GBS_EXE=<GBS_ROOT>\out\GB Studio-win32-x64\gb-studio.exe   # from corepack yarn package
node src\uitest.mjs                   # UI OK 11/11 (needs GBS_EXE)
```
Audio-tool checks (`romaudio`/`vgmcompile`/`wavcompile`): see §5.

---

## 1. DONE in this session (with evidence)

### 1.1 SM83 opcode validation vs rgbds manual — CLOSED ✅
- **`AI\gbs-mcp\src\validate_sm83.mjs`**: parses `AI\tools\rgbds\man\gbz80.7` (107
  syntactic forms `.Ss form` + `Bytes: N`), expands them to concrete opcodes and
  cross-checks them against the table in `sm83.mjs`. Result:
  **`SM83 VALIDATION OK — 500/500 forms + 500/500 sizes`** (12 expected invalid = CB
  prefix + 11 `NONI`).
- **3 real bugs found and fixed** in `sm83.mjs`:
  1. **RST $20/$28/$30/$38** (`E7/EF/F7/FF`) — loop `k<4` → `k<8` (they used to fall
     through to `DB $XX`).
  2. **`LD (a16),A`** (`0xEA`) missing from the table.
  3. **`DI`** (`0xF3`) missing.
- Additional fix: the CB rule of the validator's canonicalizer (phantom space `, ` vs `,`).
- **`selftest` → TODO OK** (it already includes `00:0102: ff RST $38` as a visible
  assertion) and **`protocoltest` → PASS, 26 tools**.
- Documented in: `README.md` (scripts lines), `AGENTS_AI_TOOLS_INSTALL.md` §3.5 and
  (after the docs merge) `GB_PROGRAMMING.md` §11-§12 (checklist + ✅ IMPLEMENTED block).

### 1.2 GB and GBC hardware docs — CLOSED ✅
- **`AI\GB_HARDWARE.md`** — full DMG: SM83 CPU (4.19 MHz), memory map with banks, MBC
  table (MBC1..MBC5/HuC with sizes), PPU (timing 70224 T/frame, 3 composition layers,
  LCDC), sprites/OAM (40/10, X priority), BGP/OBP palettes, sound (4 channels +
  formulas), timer/serial/joypad, 256 B boot ROM, maximum-limits table.
- **`AI\GBC_HARDWARE.md`** — full CGB: double speed `SPD/KEY1` (what doubles and what
  does not — sound does NOT change pitch), VRAM 2 banks `VBK`, WRAM 8 banks `WBK`,
  CRAM 2×64 B, **the 56 simultaneous colors** (32 BG + 24 OBJ, `OBJ color#0` always
  transparent — confirmed in Pan Docs Specifications/Palettes), tile attributes,
  HDMA/VDMA, IR port, `OPRI` (OAM vs X priority), DMG compatibility mode + boot ROM
  automatic palettes, 2048 B boot ROM, limits and DMG vs GBC comparison.
- Sources: Pan Docs commit `728441a` (chapters Specifications, Palettes,
  CGB_Registers, OAM, Power_Up_Sequence — verified by webfetch, not from memory).

### 1.3 Audio extraction — `romaudio.mjs` (WORKING, extensible)
- **`AI\gbs-mcp\src\romaudio.mjs`**: `node src/romaudio.mjs <rom> [seconds=5] [key]`
  - Boots the core with **REAL audio**: the `window.location.href="…?audio=true"` trick
    (because `GameBoyIO.js` redefines `var settings` on load) + an **`XAudioServer`
    stub** in the sandbox that captures `writeAudioNoCallback` (interleaved stereo
    float32).
  - **Duration clock = audio samples** (NOT the frame counter per hash — that
    underestimates ~5× on static screens; verified: 630 runs ≈ 5 real seconds with 31
    hashes).
  - Output: `<base>_audio.wav` (44150 Hz stereo 16-bit) + stats (peak/rms/%active).
  - `emulator.mjs` extended: `load(rom,{audio:true})` + `drainAudio()` +
    `status().audio`.
- **Verified with real audio:**
  - `S1C.gbc` (MARIO DELUX): 10 s → **peak 0.67 rms 0.10 active 26%** (title music)
    without pressing anything (its engine does not gate the sound).
  - `S1.gb` (SUPER MARIOLAND): **12 s with `start` → peak 0.62 rms 0.16 active 75%** ✅
    (before: silent — root cause below in §2.1).

### 1.4 GB Studio audio format research — CLOSED (spec in §2.3)
Read from the fork (`AI\tools\gb-studio`, branch `v4.1.3-pinned`):
- `src/lib/project/loadSoundData.ts` → `assets/sounds/**` accepts
  **`.wav .vgm .vgz .sav`** (`.sav` = FXHammer); `assets/music/**` accepts
  **`.mod .uge`**.
- `src/lib/compiler/sounds/compileWav.ts` → accepts **any standard PCM WAV**: auto
  resample to **8000 Hz**, conversion to **8-bit**, stereo→mono merge; truncates to a
  multiple of 32 samples; packs nibbles for the engine.
- `src/lib/compiler/sounds/compileVGM.ts` → exact requirements documented in §2.3.
- `ts-node` available in the fork's `node_modules\.bin` → a real `.vgm` can be
  validated by running the original compiler.

### 1.5 Process docs — PARTIALLY DONE
- `GB_ROM_EXTRACT_STEPS.md`: steps 0-6 + checklist (Step 7 currently = verifications).
  *(Note 2026-12-24: this doc and `GB_ROM_FORMAT.md` were merged into
  `KNOWLEDGEBASE_VIDEOCONSOLES\GB_PROGRAMMING.md` §11-§12; they no longer exist as
  standalone files.)*
- `AGENTS_AI_TOOLS_INSTALL.md`: +clones `gbdk-2020`, `pandocs`, `rgbds` (HEADs verified
  with `ls-remote`, not with a fallacious probe), +`validate_sm83` in §3.5.
- gbs-mcp `README.md`: lines for
  `romstudy/romsheets/romfilter2/rompalette/validate_sm83`.

### 1.6 Audio → GB Studio: VGM + gs.wav + loop + multi-key — CLOSED ✅ (2026-12-24)

Plan §3.1-§3.5 completed; detailed record in `DEVELOPMENT_CHRONOLOGY_LOG.md` (entries
T1-T5). Summary with evidence:

- **§3.1 VGM**: `romaudio.mjs` emits `<base>_audio.vgm` — `installApuTrace(gb)` hook
  over `memoryWriter[0xFF10-26|30-3F]` + `memoryHighWriter[0x10-26|30-3F]` (0x27-2F
  excluded: the parser rejects them), timestamp `st.abs + audioTicks` with `audioJIT`
  wrapped accumulating (`st.abs += audioTicks` before delegating), re-wrap every 400
  runs. Encoder: samples = `round(clocks × 44100 / 4194304)` (VGM standard 44100, NOT
  the core's 44150.568 — documented), waits `0x61` split ≤11650, writes
  `0xB3 (reg&0xFF)-0x10 data`, final flush before `0x66`, header `Vgm `/EOF@0x04/
  `0x00000171`@0x08/`0xCC`@0x34 (data@0x100). **Validation with the REAL compiler**:
  `src/vgmcompile.cjs` (CJS) → fork's ts-node programmatic +
  `tsconfig-paths.register({baseUrl, paths:{}})` (**`paths:{}` mandatory**; a `.ts`
  harness with `lib/...` aliases fails due to gbs-mcp's `type:module`). Result: game.gb
  5s → 1238 writes → `VGM OK 13339 B`; S1C 10s → `VGM OK 8617 B`; S1 12s+start →
  `VGM OK 7070 B`; all with `channelMuteMask=11`.
- **§3.2 Optimal WAV**: `<base>_gs.wav` = 8000 Hz mono 8-bit (`encodeGsWav`: L/R
  average + linear resample + `v*127+128`) — the happy path of `compileWav`
  (rate ∈ [8000,8192] + 8 bits ⇒ it touches nothing). Validated with `src/wavcompile.cjs`
  (real compileWav): `WAV OK 121362 B` (identical to feeding it the 44150 stereo
  `_audio.wav`, which compileWav resamples by itself).
- **§3.3 Loop detection** (user request): `detectLoop(pcm, rate)` — 100 Hz envelope,
  Pearson correlation per lag (0.5 s..dur/2, step 30 ms) with O(N)/lag prefix sums,
  keeps ≥20 t0 (anti-overfit), threshold 0.78 and **the longest lag wins** (the global
  maximum is always the 0.5 s beat: measured S1 25s → best global 0.50 s score 0.998 vs
  real loop 8.0 s score 0.872). Console output + sidecar `<base>_audio.txt`. Results:
  **S1 25s+start → `LOOP detected: from 00:03.2 to 00:11.2 (period 8.0 s, confidence 0.86)`**;
  S1C 25s → period 4.8 s conf 0.86; S1 12s → only the beat (an 8 s loop needs a ≥16 s
  window — documented: capture ≥ 2× the expected period).
- **§3.4 Multiple keys + effects**: `tecla` accepts commas (`start,b`) → presses at
  1 s, 2.5 s, 4 s… (single-key compatibility intact). Verification: game.gb `start,b`
  vs `start,a` vs `start` → identical WAV, but pixel-diff at t=3s = **1170 px** → the
  key DOES fire; **NotAHeroGB has no shoot SFX** (grep: `EVENT_SOUND_PLAY_EFFECT` only
  in enemy scripts, never in `EVENT_LAUNCH_PROJECTILE`) — real game behavior, not a bug.
  S1 `start` vs `start,a` → different WAV SHA256 (2C5AD3… vs 056DDDC…) → jump SFX
  verified. Short 3s capture with both keys OK.
- **§3.5 Documentation**:
  - `GB_ROM_EXTRACT_STEPS.md`/`GB_ROM_FORMAT.md` **no longer exist**: they were merged
    into `KNOWLEDGEBASE_VIDEOCONSOLES\GB_PROGRAMMING.md` §11-§12. The «Sound Step» was
    added there as **Step 8 «Dynamic capture — romaudio.mjs»** (outputs, durations/keys,
    the S1 `start` gate §2.1, LOOP format, use in GB Studio, VGM/NR30-34 limitations) +
    static grep figures verified after regenerating the TXTs.
  - gbs-mcp `README.md`: +lines `romaudio.mjs`, `vgmcompile.cjs`, `wavcompile.cjs`.
  - **TXTs regenerated** with `romstudy`: S1.txt 49905 lines / 1.39 MB, S1C.txt 875745
    lines / 23.0 MB; **0 residual `DB $EA`**; APU greps verified: S1 21 APU + 3 wave
    (same as before), S1C **553 + 281** (the old figures 546+230 were pre-fix,
    misaligned).
  - `AGENTS_PROJECT.md` §1/§4 updated: requirement is now **Windows + Linux + macOS**
    (user directive 2026-12-24).

---

## 2. KEY DISCOVERIES (bug roots / non-obvious facts)

### 2.1 S1 (Super Mario Land) came out silent — ROOT CAUSE RESOLVED
Full chain (experimentally verified):
1. SML's **sound driver tick** lives in the **TIMER ISR**:
   vector `0x50: PUSH AF; LD A,$03; LD ($2000),A (bank3); CALL $7FF0 → JP $6B26`
   (region `03:6814-03:6D61` contains all the driver's LDH APU writes).
2. The game boots with **`IE=3`** (VBlank+STAT only — written at boot `018A: LDH ($FF),A`
   with A=3) → **timer masked**; `IF=4` stays pending unserved.
   Without the timer ISR → the driver never runs → APU intact → silence.
3. The **real sound-on routine is at `0x053D`** (`IE=7` + state `$B3=$11`) and is only
   reachable from the title screen: `04C6: BIT 3,B / JR NZ,$0450` → `04A2 → JP $053D`.
   Bit3 of `$81` (press edges) **is not set by Down or A** under the core's row mapping,
   **but IS set by START (key 7)**.
4. **Operational solution:** `node src/romaudio.mjs out\S1.gb 12 start` → music OK
   (75% active). Forcing `IE|=4` at runtime also starts the sound (experiment: 1101 APU
   writes in 1500 runs) — confirms the chain.
- Note: the attraction/demo mode advances on its own to World 1-1 without input (that is
  why it looked like «gameplay without pressing»); the demo does **not** go through
  sound-on.

### 2.2 Disassemblies `S1.txt`/`S1C.txt` — REGENERATED ✅ (2026-12-24)
Regenerated with `romstudy` after the opcode fixes: **0 residual `DB $EA`** (before, the
linear sweep misaligned after the first `EA`, e.g. `1B7E: DB $EA`), `LD ($2000),A`
decodes fine. New figures: S1.txt 49905 lines / 1.39 MB, S1C.txt 875745 lines / 23.0 MB.
APU greps verified: S1 21 APU + 3 wave, S1C **553 + 281** (the 546+230 figures from
previous sessions were pre-fix, misaligned).

### 2.3 GB Studio audio format matrix (read from the code, not from memory)
| Target | Format | Verified requirements |
|---|---|---|
| `assets/sounds/` (effects) | **`.wav`** | Any standard PCM; compileWav resamples to 8 kHz/8-bit/mono by itself |
| `assets/sounds/` | **`.vgm`/`.vgz`** | Magic `Vgm `, version ≥ **0x161** at 0x08; data offset at **0x34** (absolute = 0x34 + value); commands **only** `0xB3 aa dd` (GB APU writes), waits `0x61`/`0x62`/`0x70-0x7F`, end `0x66`. **aa = low byte of the register − 0x10** (FF10→00). **Parser quirks (its own bugs):** the ch3 branch `[0x1A,0x1F)` is dead (subset of ch2 `[0x16,0x20)`) → **NR30-34 (FF1A-1E) are lost**; `0x62` adds delay 0 (avoid); `0x61` with n>11650 overflows the delay nibble (split into waits ≤11650≈16 frames). Works fine for square/noise SFX; wave channel control is lost. |
| `assets/music/` | **`.mod`, `.uge`** | Only these; there is **NO automatic conversion** from extracted audio (music as .uge requires note transcription — out of scope) |
| `assets/sounds/` | `.sav` | FXHammer (effect cartridge format, not extracted from a ROM) |

### 2.4 Other lasting facts
- **The per-hash frame counter of `emulator.mjs` underestimated ~5-20×** on static
  screens (samples 1/37 of bytes) — **RESOLVED 2026-12-24 (§3.6)**: it now counts
  `prepareFrame()` (a real VBlank). Duration in `romaudio` is still measured by
  **audio samples** (direct clock, independent of the LCD).
- The `GameBoyCore` core composes P1/JOYP with the rows according to `JoyPad` (bits
  0-3=dpads, 4-7=buttons) and routine `47F2` (bank3) merges with SWAP → **the row order
  the game sees differs from the hardware** for S1's BIT3 check (START lands on the bit
  the game reads as «its» button). Empirical: START=7 activates S1's sound-on; A=4 and
  Down=3 do not.
- **`JoyPad` power-on = 0xFF** (no phantom inputs) — S1's input-free advance is the demo.
- The core **does not update `memory[0xFF1x]`** with the real sound register state (the
  handlers keep internal state) — to probe the APU use internal fields
  (`channelXcanPlay`, `mixerOutputCache`) or hook the `memoryWriter[0xFF1x]` +
  `memoryHighWriter[0x1x]` tables (**BOTH**: LDH uses the second; EA uses the first —
  hooking only one loses half the writes).
- Hooks on `memoryWriter` **survive** between runs but periodic re-wraps if the core
  remaps (MBC) are cheap — do it every N runs.
- **Project migration by the packaged app (2027-01-02):** opening NotAHeroGB with the
  4.3.3 app built via `yarn package` and saving (incl. force-kill runs) MIGRATED every
  asset resource record from `project/<tipo>/<name>.gbsres` to
  `assets/<tipo>/<asset>.png.gbsres` (next to the PNG; ids/fields preserved — proven
  against the %TEMP% zips `NotAHeroGB_*_20261220*.zip`). Layer-A `validate.mjs` now
  scans **both** roots (dual-root) so it works before and after the migration;
  `edit.mjs` is path-explicit and needed no change. Symptom if this regresses:
  `backgroundId/spriteSheetId inexistente` + stats `sprites:0 backgrounds:0`.

---

## 3. PENDING (development plan, in order)

### 3.1-3.5 Audio → GB Studio — CLOSED ✅ (2026-12-24)
VGM (`_audio.vgm` + `vgmcompile.cjs`), optimal WAV (`_gs.wav` + `wavcompile.cjs`), loop
detection (`detectLoop` + `_audio.txt`), multiple keys + effect verification, and
documentation (dynamic Step 8 in `GB_PROGRAMMING.md`, README, regenerated TXTs). Detail
and evidence in §1.6.

### 3.6 Frame counter fix — CLOSED ✅ (2026-12-24)
- **`emulator.mjs`**: the framebuffer hash detector (`_bufHash`/`_waitForFrameChange`,
  1/37 sampling) was replaced by a real counter — `load()` wraps `gb.prepareFrame()`
  (runs once per VBlank with LCD on, whether or not pixels changed) and
  `_advanceFrames(n, maxCalls)` advances up to `n` frames with a call cap (LCD off does
  not hang: returns the frames advanced). Orphaned code removed (`_bufHash`,
  `_waitForFrameChange`, `_runSlice` — the latter was unused).
- **Corrected semantics**: `framesObserved` is now exact (`run(30)` → 30/30, before
  18/30); `holdFrames` of `press()` now = real frames (before ~10-20× fewer due to the
  undercount).
- **Re-validation**: selftest → TODO OK (assertion raised to
  `framesObserved === requested`); protocoltest → PROTOCOL OK; playdemo pixel-diffs →
  title→mission **207360** (identical to baseline), mission→walk **132525** (baseline
  132561, Δ36 px), walk→shoot **288** (baseline 846 — the projectile appears at a
  slightly different position due to the new timing; the three diffs confirm the
  title→mission→walk→shoot flow).

### 3.7 Minor backlog — PARTIALLY DONE (2026-12-24; detail inline)
- [x] `protocoltest`: tools threshold 9→26 (PASS 26 tools).
- [x] `ui_click 'button[title="Ejecutar"]'` **tested end-to-end**: click → build in the
      editor («Cancelar Construcción» → «¡Éxito! Iniciando emulador… 1m 41s») → play
      window opened in CDP (`_gbsbuild/build/web/index.html`) with the title rendering
      (`out/ui_play_window.png`). Note: `Page.captureScreenshot` of the main window
      hangs in this environment → use `Page.startScreencast` (frames per event).
- [x] NotAHeroGB **orphan refs**: `init_menu.gbsres` deleted (script with deleted scene
      `fd223a5f…`, unreferenced anywhere) + `variables.gbsres` from 30→6 entries (16
      unused globals + 8 locals with deleted owner; Quest2/Turnip Counter/Defeated×4 of
      live turnips kept). validate → **0 warnings** (was 1).
- [x] NotAHeroGB **mission2 without actors**: +2 turnips
      (`scenes/mission2/actors/turnip_m2_{1,2}.gbsres` copied from the turnip_1 pattern:
      identical prefabId/sprite/scripts, `actorId:"0"`=self, x=25/55 y=13 on floor row
      14) + their `__L0` locals in variables.gbsres. validate → actors 4→6; build → new
      ROM OK; **verified in-game** with a temporary startScene in mission2 (captures
      `out/playtest_mission2*.png`: correct purple scene, player at x=3, walking changes
      51% of pixels and the turnip ahead is visible; initial scene reverted and the
      canonical ROM rebuilt).
- [x] (optional) kept-tile→offset map in `romfilter2.mjs`: `<base>_tiles_p2_map.json`
      (`sheetTile → origTiles/origByteOffsets`); verified on S1 (655 entries = sheet, 12
      multi-originals with byte-for-byte identical patterns checked).
- [ ] **tiles>192 (514/335) + floor mottling + sprite legibility** — ANALYZED, requires
      a design decision (do not retouch reviewed art without direction):
  - Cause of the warning: `colorMode=mixed` (not `"color"`) → `cgbOnly=false` → **DMG
    limit 192** (`MAX_BACKGROUND_TILES`); in `color` mode it would be 384
    (`MAX_BACKGROUND_TILES_CGB`) and `parallax.png` (335) would pass;
    `platform_path.png` (514) would not pass even then.
  - Analysis (temp script): near-dupes = **0** (no tile pairs at distance ≤96/192), so
    there is no free automatic dedup. Per-row contribution: platform_path — graffiti
    walls rows 2-3 (70+75) and **floor rows 11-13 (63+72+71)** dominate; parallax —
    sky rows 2-3 (33+37) and floor 11-13 (34+33+35).
  - Rendering verified correct in playtests (mission1 walk + mission2) despite the
    warning — the warning is conservative («possible»).
  - Options: (1) art redesign to <192 (affects user-reviewed art — needs direction:
    what to reduce?); (2) study changing `colorMode` mixed→color (global project
    semantics); (3) accept the warning with the evidence of OK rendering.
  - mottling/legibility = subjective visual polish pending user QA (history: the user
    already rejected previous art and asks for screenshots to review).

---

## 4. Inventory of touched/created files (rounds 2026-12-20 + 2026-12-24)

| Filter | What |
|---|---|
| `AI\GB_HARDWARE.md` / `AI\GBC_HARDWARE.md` | DMG/CGB specs (now in `KNOWLEDGEBASE_VIDEOCONSOLES\`) |
| `PLANS\PLAN_DEVELOPMENT.md` | this document |
| `AI\gbs-mcp\src\romaudio.mjs` | audio → WAV + **VGM** + **gs.wav** + **detectLoop** + **multi-key** + `_audio.txt` (2026-12-24) |
| `AI\gbs-mcp\src\vgmcompile.cjs` | **NEW 2026-12-24** — validates VGM with the real compileVGM (fork's ts-node) |
| `AI\gbs-mcp\src\wavcompile.cjs` | **NEW 2026-12-24** — validates WAV with the real compileWav |
| `AI\gbs-mcp\src\emulator.mjs` | +`{audio:true}` option (XAudioServer stub + href audio=true), `drainAudio()`, status with audio |
| `AI\gbs-mcp\src\validate_sm83.mjs` | validator vs gbz80.7 |
| `AI\gbs-mcp\src\sm83.mjs` | FIX: RST k<8, `LD (a16),A`, `DI`, hex mask |
| `AI\gbs-mcp\README.md` | +romaudio/vgmcompile/wavcompile lines (2026-12-24) |
| `AI\AGENTS_PROJECT.md` | §1/§4 → Windows + Linux + **macOS** (2026-12-24) |
| `AI\AGENTS_AI_TOOLS_INSTALL.md` | +§3.5 validate_sm83, +gbdk-2020/pandocs/rgbds clones |
| `AI\KNOWLEDGEBASE_VIDEOCONSOLES\GB_PROGRAMMING.md` | §12 Step 8 + **Dynamic capture (romaudio)** + grep figures after regenerating TXTs (2026-12-24); absorbed the old `GB_ROM_EXTRACT_STEPS.md`/`GB_ROM_FORMAT.md` (they no longer exist) |
| `AI\gbs-mcp\out\S1.txt`, `S1C.txt` | **REGENERATED 2026-12-24** with romstudy (0 `DB $EA`) |
| `AI\tools\{pandocs,rgbds,gbdk-2020}` | cloned depth1 (HEADs: pandocs `728441a`, rgbds, gbdk `1525ace`) |
| `AI\gbs-mcp\out\` | `S1_audio.{wav,vgm,txt}` + `S1_gs.wav`, `S1C_audio.*`, `game_audio.*`, `game_gs.wav` (2026-12-24) |

## 5. How to verify everything is still green
```cmd
cd <GBS_ROOT>\AI\gbs-mcp
node src\selftest.mjs out\game.gb     :: TODO OK
node src\protocoltest.mjs             :: PASS 26 tools
node src\validate_sm83.mjs            :: SM83 VALIDATION OK 500/500
node src\romaudio.mjs out\S1C.gbc 10  :: peak>0.1 (música) + VGM + gs.wav + txt
node src\romaudio.mjs out\S1.gb 25 start :: peak>0.1 + LOOP detectado periodo ~8 s
node src\vgmcompile.cjs out\S1C_audio.vgm :: VGM OK
node src\wavcompile.cjs out\S1C_gs.wav    :: WAV OK
```

---

## 6. PLAN — 100% GB STUDIO FUNCTIONALITY (Windows + Linux + macOS)

> User directive 2026-12-26: «un plan completo para cubrir el 100 % de la funcionalidad
> del programa GB Studio» (a complete plan to cover 100% of the GB Studio program's
> functionality). Base inventory: the **fork menu** (`AI/tools/gb-studio/src/menu.ts`,
> 70 entries) + the current **26 tools** of gbs-mcp. Paths relative to `<GBS_ROOT>`.

### 6.1 Definition of «done» (acceptance criteria)

«100%» means, in a **verifiable** way:

1. **Complete functional matrix**: every functional area of §6.2 has execution evidence —
   an MCP tool or a UI flow tested (log/screenshot) — and is documented in `README.md`.
2. **Three OSes**: the full suite (§6.5) green on **Windows, Linux and macOS**;
   Windows-only inventory of `AGENTS_PROJECT.md` §10 **empty**.
3. **Reliable UI layer**: `ui_screenshot`, scene navigation and editor clicks work on
   the three OSes without manual workarounds.
4. **No known gaps**: every `[ ]` item of §6.3 closed with evidence in the chronology.

**Justified out of scope** (do not count against the 100%, with reason): «About»
dialog, «Check for updates», «Minimize window», «Documentation/Learn more» (they open
the OS browser), and the text editor's spell-checking (an editor function, not a game
one — it is covered only if the editor itself is automated via UI).

### 6.2 Coverage matrix (state 2026-12-26)

Legend: ✅ covered and verified · ⚠️ partial/unverified · ❌ not covered.

| Area (fork menu) | Status | Current tool(s) / gap |
|---|---|---|
| **GAME** Run (Ctrl+B) | ✅ | UI `ui_click` (e2e verified 2026-12-24) |
| **GAME** Export ROM | ✅ | `build_rom` (headless CLI) |
| **GAME** Run with debugger | ❌ | no tool; requires the CLI/UI `--debug` flag |
| **GAME** Export Web / Pocket | ❌ | try CLI subcommands (`make:web`/`make:pocket` if they exist) → tools; UI fallback |
| **GAME** Eject engine/build/data (Eject ×3) | ❌ | extract `app.asar` via tool (recipe already in the install guide) |
| **FILE** New/Open/Switch project | ⚠️ | `ui_connect(projectPath)` opens; «New» and «Save as» have no tool |
| **FILE** Save / Reload assets | ⚠️ | direct on-disk editing (layer A) does not go through the editor's undo; `Reload` = UI |
| **EDIT** Undo/Redo/Cut/Copy/Paste/Select all | ❌ | only via UI with accelerators (Ctrl+Z…) — untested |
| **VIEWS** Game World/Sprites/Images/Music/SFX/Palettes/Settings (Ctrl+1..8) | ⚠️ | accelerators via CDP `Input.dispatchKeyEvent`; **click navigation failed** (2026-12-26) — W2 |
| **VIEWS** Dialogue Review, Connections, Navigator, Collisions, Zoom | ⚠️ | reachable with `ui_eval`/keys; no test |
| **SETTINGS** Theme, Language, Preferences (Ctrl+,) | ❌ | theme/language possibly in `settings.gbsres`; Preferences = native dialog → UI |
| **PLUGINS** | ❌ | `plugins/` folder = placement + resource JSON (layer A reaches it); no tested flow |
| **Help** Docs/Learn more/About/Updates | ➖ | justified out of scope (§6.1) |
| **Assets** sprites/backgrounds/palettes | ✅ | `sprite_info`/`background_info`/`create_resource`/`edit_resource` |
| **Assets** music (.uge) / sfx (.wav/.vgm) / fonts / emotes | ⚠️ | placement+registration via layer A; **.uge note editing unsupported** (hUGE format documented above); `romaudio` already generates sounds |
| **Data** scenes/actors/triggers/scripts/variables/flags | ✅ | `validate`/`scene_info`/`edit`/`create` + 0-warning validation |
| **Project settings** | ⚠️ | `settings.gbsres` editable with `edit_resource` (tested with startScene); Settings UI untested |
| **Playtest** load/run/keys/screenshots/reset | ✅ | 6 tools; exact frame counter (§3.6) |
| **ROM analysis** header/symbols/disassembly | ✅ | `gbs_rom_*` + `romstudy/rompalette/...` scripts |
| **Model vision** (screenshots) | ⚠️ | **`ui_screenshot` hangs** (`Page.captureScreenshot`) — workaround `Page.startScreencast`; W2 |
| **Audio** extraction/validation | ✅ | `romaudio`+`vgmcompile`+`wavcompile` (§3.1-§3.4) |
| **Multiplatform** | ⚠️ | code ported (W1 done 2026-12-29; Windows-only inventory of `AGENTS_PROJECT.md` §10 cleared); **not yet verified on Linux/macOS** → §6.5 gate |

### 6.3 Work fronts (in execution order)

#### W1 — Multiplatform port (PREREQUISITE for everything else) — effort M

> **Status: DONE 2026-12-29** (chronology start `20261229051212790` +
> completion `20261229054657522`: portable exe resolution, PID kill, platform-arch
> toolchain, `os.tmpdir()`, relative defaults, acceptance greps clean). The 3-OS suite
> runs of the acceptance line are tracked by the §6.5 gate (P4 in Part A of this file).

- [x] `uicontrol.mjs`: `gb-studio` binary by `process.platform` (`.exe` on win32 only) +
      kill by PID (`taskkill` win32 / `kill` POSIX) + resolve exe via `GBS_EXE` or PATH.
- [x] `build.mjs`: platform → `win32-x64`/`linux-x64` mapping (+ `darwin` if the bundle
      publishes it; otherwise explicit error «toolchain not published for darwin»);
      `os.tmpdir()` in messages; no `%TEMP%`.
- [x] `GBS_PROJECT` defaults in `server/selftest/uitest`: relative to `<GBS_ROOT>`
      resolved from `__dirname` (or env-only with a clear error if missing).
- [x] CDP port 9333 and the rest: unchanged (already portable).
- **Acceptance**: grep with no matches for `G:\`, `taskkill`, hardcoded
  `lcc.exe`/`win32-x64`, `%TEMP%` ✅ (verified 2026-12-29); suite green on the 3 OSes
  (§6.5) ⏳ pending — see the gate note above.

#### W2 — Repair and harden the UI layer — effort M-HIGH
- [x] **Reliable `ui_screenshot`**: automatic fallback to `Page.startScreencast`
      (first frame + ack) when `captureScreenshot` exceeds the timeout
      (`GBS_UI_SHOT_TIMEOUT_MS`, default 8000 ms; independent screencast wait
      `GBS_UI_SHOTCAST_TIMEOUT_MS`). Verified on Windows 2027-01-02 with two uitest
      runs: normal → `method=capture` 60 KB; forced `=1 ms` → `method=screencast`
      83 KB, UI OK. Linux/macOS capture runs pending the §6.5 gate.
- [x] **Scene navigation**: diagnosed 2027-01-02 — hashed styled-components classes make
      class selectors useless and synthetic `el.click()` is ignored (isTrusted=false);
      the working path is **trusted clicks at real element coordinates**
      (`ui_click_at` tool = CDP `Input.dispatchMouseEvent`), located by exact scene-name
      text. Covered by 2 uitest checks (entry found + topbar scene tab appears after
      click; UI OK 6/6).
- [x] UI smoke tests in `uitest.mjs`: open scene, select actor, read state, capture —
      verified on Windows 2027-01-02 (uitest 11/11 ×2 consecutive): scene-tree caret
      expansion, actor entry «Sign Post», inspector input with the actor name + its
      world coords (40/13), screenshot. Linux/macOS runs pending the §6.5 gate.
- [x] Canvas editors (sprite/image/palette): minimal read+verify+close flow — via the
      view switcher: Montaje → **Sprites** (label = «Sprites», scene tools gone) → back
      to **Montaje** (label restored); covered by 2 uitest checks. Deep per-editor pixel
      reading stays for W5.
- **Acceptance**: `uitest` green on 3 OSes; mission2 scene capture visible in CI/manual.

#### W3 — Native menus and accelerators — effort M
- [ ] Accelerator→action catalog from `menu.ts` (Ctrl+S, Ctrl+Shift+S, Ctrl+1..8,
      Ctrl+0, Ctrl+=/-, Ctrl+Alt+B export…).
- [ ] `ui_key` tool / extend `ui_press_key` for chords with modifiers via
      `Input.dispatchKeyEvent` (CDP events = trusted, unlike synthetic JS ones).
- [ ] Test: Save (Ctrl+S), switch views (Ctrl+2 Sprites…), Preferences (Ctrl+,),
      Export (Ctrl+Alt+B). Native dialogs (Save as, Preferences) → read with
      `rea_observe_native_ui`/UIA or accept their documented limitation.
- **Acceptance**: ≥8 accelerators tested with observable effect (view changes / file
  written / dialog detected).

#### W4 — Exports and game — effort M
- [ ] Inventory the fork CLI subcommands (`gb-studio-cli.js --help`): `make:web`,
      `make:pocket`, `--debug` → expose as `export_web`, `export_pocket`,
      `build_rom(debug:true)` if they exist; otherwise UI flow (Export menu → dialog).
- [ ] Eject ×3: `eject` tool that extracts engine/build/data from `app.asar` to an
      output (recipe already in the install guide) — win32/linux/darwin according to the
      bundle.
- **Acceptance**: Web export produces a playable `index.html`; eject produces verifiable
  folders.

#### W5 — Data and asset coverage — effort M-HIGH (long queue)
- [ ] «New project» flow: `create_project` tool (minimal template) or document UI
      opening + verification via `validate_project`.
- [ ] Asset import: PNG placement + resource JSON (sprites/backgrounds/palettes already;
      fonts/emotes/music sfx same pattern) → tests with a fixture.
- [ ] **Music**: (phase A) `.uge` registration/placement in `assets/music`; (phase B) note
      editing requires implementing a hUGE format reader/writer (documented upstream) —
      estimate separately before committing to it.
- [ ] Preferences/theme/language: locate where they persist (settings vs editor
      localStorage) and edit via layer A or UI.
- [ ] Plugins: placement in `plugins/` + validation.
- **Acceptance**: each flow with a round-trip test (create→validate→build).

#### W6 — Preferences, dialogue review and final audit — effort S-M
- [ ] Dialogue review (text review): tool that extracts all `EVENT_TEXT` from the
      project (text inventory) — highly useful, feasible in layer A.
- [ ] Re-audit: walk the 70 menu entries again and update §6.2.
- [ ] Update `README.md` + `AGENTS_PROJECT.md` §8 with the final tool count.
- **Acceptance**: §6.2 without ❌ (except out-of-scope §6.1); signed off in the
  chronology.

### 6.4 Order and dependencies

```
W1 (multiplatform)  ── gates 3-OS verification of everything else
W2 (UI layer)        ── gates W3 (accelerators on a healthy UI) and visual evidence
W3 (menus) ─┐
W4 (exports)├── parallelizable after W1; W4 uses the CLI (layer C) without depending on W2
W5 (data)   ─┘
W6 (audit)  ── closure, at the end
```

Estimates (1 agent, with tests): **W1 M (≈2-4 sessions) · W2 M-HIGH (≈4-6) ·
W3 M (≈2-3) · W4 M (≈2-3) · W5 M-HIGH (≈4-8, long queue) · W6 S (≈1-2)**.

### 6.5 Per-OS test matrix (gate for each W)

```cmd
:: on each OS, after each front
cd <GBS_ROOT>/AI/gbs-mcp
node src/selftest.mjs out/game.gb        :: TODO OK
node src/protocoltest.mjs                :: PASS (nº de tools actual)
node src/validate_sm83.mjs               :: SM83 VALIDATION OK 500/500
node src/uitest.mjs                      :: humo UI (W2+) en verde
node src/romaudio.mjs out/S1C.gbc 10     :: peak>0.1 + VGM/gs/txt
node src/vgmcompile.cjs out/S1C_audio.vgm :: VGM OK
node src/wavcompile.cjs out/S1C_gs.wav    :: WAV OK
:: + 1 build_rom end-to-end y 1 playtest_screenshot por SO
```
