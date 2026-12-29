# GB_PROGRAMMING.md — Game Boy programming, ROM format & data extraction (DMG + shared CGB practice)

> How to actually program, debug, and reverse-engineer the Game Boy: toolchain, boot/init,
> interrupts, VRAM-safe access, OAM DMA, graphics/sprite/sound workflows, pitfalls, the
> `.gb` ROM format (header, checksums, MBC banking), the full-ROM disassembly workflow, and
> the reproducible data-extraction pipeline (tiles, palettes, music/SFX, maps).
> Sources: Pan Docs (`gbdev.io/pandocs`), GBCTR (Gekkio), the official **GAME BOY PROGRAMMING
> MANUAL Ver 1.1** (DMG-06-4216-001-B) — especially Ch. 5 §3 (power-saving loop) and
> Appendix 1 (Programming Cautions) — plus the verified `gbs-mcp` pipeline sessions described
> in §11–§12 (formerly the separate documents `GB_ROM_FORMAT.md` and `GB_ROM_EXTRACT_STEPS.md`,
> merged here per the folder's naming convention).
> Companion hardware reference: GB_HARDWARE.md; Color-only topics: GBC_HARDWARE.md.
> Paths are relative to `<GBS_ROOT>`; asm examples use **rgbds** syntax (`rXXX` constants come
> from `hardware.inc`).

---

## 1. Toolchain overview and project layout

### 1.1 rgbds (native assembly toolchain)

| Tool | Role |
|---|---|
| `rgbasm` | Assembler (SM83/GBZ80 syntax, sections, macros, includes) |
| `rgblink` | Linker — produces the ROM plus a **symbol file** (`.sym`) and a map (`.map`) |
| `rgbfix` | Patches/validates the header (logo, checksums, MBC type, RAM size, title) |

```sh
rgbasm -Wall -o build/main.o src/main.asm
rgblink -n build/game.sym -m build/game.map -o build/game.gb build/main.o build/isr.o
rgbfix -v -p 0xFF -m 0x1B -r 0x03 build/game.gb   # MBC5+RAM+BATTERY, 32 KiB SRAM
```

- `-n` on `rgblink` writes the **no$gmb-format symbol file** (see §10.8) — always build it; it
  is what every GB debugger consumes.
- `hardware.inc` (rgbds-community) defines every register: `rLCDC`, `rSTAT`, `rJOYP`, `rDMA`,
  `LCDCF_ON`, `STATF_BUSY`, `IEF_VBLANK`, etc.

### 1.2 C toolchains

- **GBDK-2020** (maintained fork of the original GBDK): C + a CRT/library
  (`<gb/gb.h>`: `wait_vbl_done()`, `joypad()`, `move_sprite()`, `set_bkg_data()`, `set_bkg_tiles()`,
  `add_VBL()`, `SHOW_BKG`/`DISPLAY_ON`, …). It emits a `.sym` alongside the ROM.
- **GB Studio**: its own editor + GBVM bytecode engine (our `game.gb` builds with it); the engine
  source lives under `<GBS_ROOT>\AI\tools\gb-studio\appData\engine\gbvm` and is the ground truth used
  to validate disassembly (§11). Local GBDK toolchain:
  `<GBS_ROOT>\AI\tools\gb-studio\buildTools\win32-x64\gbdk`.

### 1.3 Typical project layout (rgbds)

```
project/
  src/            main.asm, isr.asm, dma.asm, player.asm ...
  include/        hardware.inc, macros.inc
  gfx/            tiles.2bpp (assembled with INCBIN), map.bin
  snd/            music.asm, sfx.asm
  build/          *.o, game.gb, game.sym, game.map   (never ship .sym — see §10.8)
```

---

## 2. ROM entry point and initialization

### 2.1 Entry and header

- Boot ROM hands control to **`$0100`** (4 bytes: typically `nop` / `jp Main`, or GBDK's `jr`). The
  header `$0100-$014F` must contain a valid logo, title, CGB flag, MBC/size codes and checksums —
  full field spec in §10.2; `rgbfix -v` fills them in for you.
- `crt0` expectations (GBDK and hand-rolled CRTs alike): `di`; `ld sp, $FFFE`; clear WRAM (`$C000-$DFFF`),
  HRAM and BSS; then call `main`. Anything *not* cleared by your CRT is **random on real hardware**
  (WRAM/HRAM power up garbage; emulators differ) — initialize what you use, including `OBP0/OBP1`
  (left uninitialized by the boot ROM).

### 2.2 Safe init sequence (asm)

```rgbasm
SECTION "Entry", ROM0[$0100]
    nop
    jp Main

Main::
    di
    ld sp, $FFFE

    ; --- LCD off (only after LY >= 145 / in VBlank; manual §2.1.1) ---
.waitVBlank
    ldh a, [rLY]
    cp 144
    jr c, .waitVBlank
    xor a
    ldh [rLCDC], a          ; LCD off → CPU owns VRAM/OAM

    ; --- clear WRAM ---
    ld hl, $C000
    ld bc, $2000
.clearWram
    xor a
    ld [hl+], a
    dec bc
    ld a, b
    or c
    jr nz, .clearWram

    ; --- install OAM DMA routine in HRAM (§4), upload tiles, set palettes, maps, scroll ---
    call UploadTiles
    ld a, $E4
    ldh [rBGP], a           ; classic palette: index 0→0, 1→1, 2→2, 3→3
    ldh [rOBP0], a
    ldh [rOBP1], a

    ; --- start video ---
    ld a, %10010001         ; LCD on, unsigned tile data ($8000), BG map $9800, BG on, OBJ off
    ldh [rLCDC], a

    ; --- interrupts: clear IF BEFORE IE (manual §2.4.1) ---
    xor a
    ldh [rIF], a
    ld a, IEF_VBLANK
    ldh [rIE], a
    ei
    jr GameLoop
```

Rules worth internalizing:

- **Never write VRAM/OAM while the PPU is using them** (modes 2/3 for OAM, mode 3 for VRAM): the
  write is silently dropped. With the LCD off everything is accessible — but you pay a blank first
  frame after re-enabling, and VBlank/STAT interrupts stop firing (music tied to VBlank must be
  accounted for).
- Turn the LCD off **only in VBlank** (or once `LY >= $91`); on early DMG units, stopping it at any
  other time can burn a black line into the panel (manual §2.1.1).

---

## 3. Interrupts and main-loop architecture

### 3.1 Installing handlers

Handlers live at fixed vectors in ROM0 — place sections there (or `jp` to your code):

```rgbasm
SECTION "VBlank vector", ROM0[$0040]
    jp VBlankISR
SECTION "STAT vector", ROM0[$0048]
    jp StatISR
```

| Vector | Source | Typical use |
|---|---|---|
| `$0040` | VBlank | OAM DMA, input sampling, music tick, flip a "frame ready" flag |
| `$0048` | STAT/LYC | Raster splits (scroll/palette/HUD per scanline group) |
| `$0050` | Timer | Extra timing reference (music tempo, measuring HBlank length) |
| `$0058` | Serial | Link-cable protocol |
| `$0060` | Joypad | Wake from HALT/STOP on button press |

Remember: **`EI` is delayed one instruction**, dispatch clears `IME`, handlers must save/restore
registers and end with `RETI`, and stale `IF` bits should be cleared before enabling `IE`.

### 3.2 The standard frame loop (VBlank flag + HALT)

This is the manual's own power-saving pattern (Ch. 5 §3): the CPU idles in `HALT` until the VBlank
handler runs, then game logic executes exactly once per frame at a fixed 59.73 Hz timestep.

```rgbasm
GameLoop::
    call GameLogic            ; input edges, physics, AI, build shadow OAM ...
    ; wait for the next VBlank
.wait
    halt                      ; CPU sleeps; PPU/timer/APU keep running
    nop                       ; halt-bug guard (manual §2.4.6)
    ld a, [wVBlankFlag]
    and a
    jr z, .wait
    xor a
    ld [wVBlankFlag], a
    jr GameLoop

VBlankISR::
    push af
    push bc
    push de
    push hl
    call hram_dma             ; refresh OAM from shadow buffer (§4)
    call ReadJoypad           ; sample buttons once per frame (§7)
    call MusicTick            ; advance sound driver (§8)
    ld a, 1
    ld [wVBlankFlag], a
    pop hl
    pop de
    pop bc
    pop af
    reti
```

- **HALT vs polling:** `HALT` waits for `IE & IF != 0`, saves power and cannot drift out of sync;
  a busy-wait loop (`jr .wait`) burns CPU and can overrun the frame. If an interrupt is already
  pending with `IME = 0` when `HALT` runs, the halt bug fires — hence the `NOP` (§9).
- **STAT/LYC interrupts** fire on the line you program — use them for split-screen and per-line
  effects (§5.3), never for general pacing.
- Keep ISRs short: everything you do in the VBlank handler comes out of the 1140 M-cycle frame budget.

---

## 4. Safe VRAM/OAM access and OAM DMA

### 4.1 When is what accessible?

| Resource | Locked during | Free during |
|---|---|---|
| VRAM `$8000-9FFF` | mode 3 only | modes 0, 1, 2; LCD off |
| OAM `$FE00-FE9F` (incl. `$FEA0-FEFF`) | modes 2 **and** 3 | modes 0, 1; LCD off |
| CGB CRAM | mode 3 only | modes 0, 1, 2; LCD off |

Writes while locked are ignored; reads return garbage (usually `$FF`). Waiting loop (waits for
mode 0 *or* 1, i.e. STAT bit 1 clear — safe window of ≥ 16 M-cycles even in the worst case):

```rgbasm
.waitForBlank
    ldh a, [rSTAT]
    and %0000_0010          ; mode 0 or 1?
    jr nz, .waitForBlank
    ; ... up to 3 quick writes here, with NO interrupts in between ...
```

Alternatives: "nitrocopy" (`ld [hl], a` / `cp [hl]` / `jr nz` retry — works for idempotent VRAM
writes, never for OAM on DMG), or simply turn the LCD off (§2.2 trade-offs).

### 4.2 OAM DMA — the mandatory sprite path

Copying 160 bytes to OAM by CPU is slow and only legal in blanks; the hardware DMA does it in
**160 M-cycles**. On DMG the CPU can only touch HRAM while DMA runs, so the routine is copied to
HRAM once at init and called from the VBlank ISR:

```rgbasm
; --- source (in ROM), copied to $FF80 at init ---
hram_dma::
    ld a, HIGH(wShadowOAM)   ; source = $XX00, XX = $C0..$DF (WRAM)
    ldh [rDMA], a            ; $FF46: transfer starts right after this instruction
    ld a, 40                 ; wait 4 × 40 = 160 M-cycles
.wait
    dec a                    ; 1 M-cycle
    jr nz, .wait             ; 3 M-cycles
    ret
.end

; --- one-time install (run with LCD off or in VBlank) ---
    ld hl, hram_dma
    ld de, $FF80
    ld bc, hram_dma.end - hram_dma
.copy
    ld a, [hl+]
    ld [de], a
    inc de
    dec bc
    ld a, b
    or c
    jr nz, .copy
```

- Source must be `$XX00-$XX9F` with XX in `$00-$DF`; **do not start DMA from ROM on DMG** (the
  manual warns transfers may fail; CGB allows it).
- Run it inside the VBlank handler, or wrap it in `di`/`ei`. An interrupt during DMA writes to the
  stack and fetches code from ROM → corruption.
- Do not start DMA in mode 2 (sprites vanish for those lines) or mode 3 (glitches).

### 4.3 Shadow OAM double buffering

Sprites are 40 × 4 bytes at `$FE00`. Writing them directly is only safe in blanks and races the
PPU — so maintain a mirror in WRAM and DMA it every frame:

```rgbasm
SECTION "Shadow OAM", WRAM0
wShadowOAM:: ds 160          ; 40 entries × {Y, X, tile, attr} — MUST sit on a $XX00
                             ; boundary (e.g. allocate it first at $C000): the DMA
                             ; source register only carries the high byte

; in GameLogic: build all 40 entries (hide unused sprites with Y = 0)
BuildShadowOAM::
    ld hl, wShadowOAM
    ; ... fill entries: [Y+16, X+8, tile, attr] ...
    ret
```

Hidden sprites must be hidden **by Y** (`Y = 0` or `Y ≥ 160`) — X-hiding still consumes one of the
10 sprite slots per line (GB_HARDWARE.md §6).

---

## 5. Graphics programming

### 5.1 Uploading tiles and tile maps

- Tile data is 16 bytes/tile, 2 bpp (GB_HARDWARE.md §5). VRAM writes are legal only with the LCD
  off or during VBlank/HBlank.
- **Budgets:** VBlank = 4560 dots = **1140 M-cycles** total; a whole frame's HBlank gives roughly
  **5000+ M-cycles** spread over 144 lines (each line's mode 0 is only 21–51 M-cycles, minus sprite/
  SCX penalties). A full 20-tile row is 320 bytes ≈ 1900+ M-cycles — too much for one VBlank with
  anything else running. Practical strategies:
  - upload a few tiles/row per frame from a queue;
  - do row updates in a STAT/HBlank handler (one row's worth of `ld [hl+], a` fits a long mode 0);
  - with the LCD off, upload everything at once (init/title screens).
- Palette registers (`BGP/OBP0/OBP1`) are **never** locked — fades are just `BGP` writes each frame.

### 5.2 Scrolling

- `SCX`/`SCY` ($FF43/$FF42) are per-frame (or per-line) values; they wrap at 256 px. Write them in
  the VBlank ISR or at the top of `GameLogic` — mid-frame writes create raster effects, not bugs, as
  long as you *intend* them.
- `SCX % 8` adds dots at the start of mode 3 (fine-scroll penalty) — a line scrolled with `SCX = 3`
  has 3 fewer HBlank cycles than `SCX = 0`; budget for the worst line.

### 5.3 Split-screen (raster) via LYC/STAT

Classic status-bar split: world scrolls in the top region, HUD is fixed below (or vice versa).

```rgbasm
; init:
    ld a, %01000000          ; STAT: LYC=LY interrupt select only
    ldh [rSTAT], a
    ld a, 96
    ldh [rLYC], a            ; first split at line 96
    xor a
    ldh [rIF], a             ; discard spurious STAT request (manual §2.4.11)
    ld a, IEF_VBLANK | IEF_STAT
    ldh [rIE], a

StatISR::                    ; vector $0048
    push af
    ldh a, [rLYC]
    cp 144
    jr nz, .atSplit
    ld a, [wWorldSCX]        ; entering VBlank: restore world scroll for line 0 next frame
    ldh [rSCX], a
    ld a, 96
    ldh [rLYC], a
    jr .done
.atSplit
    ld a, [wHudSCX]          ; line 96: HUD scroll (write lands during mode 2, before pixels)
    ldh [rSCX], a
    ld a, 144
    ldh [rLYC], a
.done
    pop af
    reti
```

Notes: `LYC` matches once per line; the handler runs at the start of that line (mode 2), so the
`SCX` write affects the line about to be drawn. Keep the handler tiny — it steals dots from mode 0.

### 5.4 Window as a HUD

- Bottom HUD: `WY = <first HUD line>`, `WX = 7`; top HUD: `WY = 0`, `WX = 7`. The window draws over
  the BG using its own tile map (LCDC bit 6 selects `$9800`/`$9C00`) and does not scroll with `SCX`.
- Hide it by setting `WX ≥ 167` (or `WY ≥ 144`), **not** by toggling LCDC bit 5 mid-frame — the
  window's internal line counter does not advance while hidden, causing vertical stretch artifacts
  when it reappears (GB_HARDWARE.md §5). Never program `WX` 0–6 or 166 (manual Appendix 1 §2.1.2).
- Toggle LCDC bit 1 (OBJ enable) over the HUD instead, if sprites must not cross it.

### 5.5 Sprite animation and palettes

- A sprite's animation = changing byte 2 of its OAM entry over time: keep a frame counter per entity,
  index a `db` table of tile numbers, write it into the shadow OAM. In 8×16 mode animate in pairs
  (even tile = top half).
- `BGP` changes are visible immediately — use for damage flashes (swap to `$E4` → `$FF`) or fades.

---

## 6. Sprite-sheet workflow (ROM → tiles → OAM)

### 6.1 How tile data maps to what you see

- Every 8×8 tile in a sheet = **16 bytes**: 8 rows × 2 bytes (low bitplane, then high bitplane;
  pixel 0 = bit 7 of each byte). Color index = `(high << 1) | low` → 0–3; the *actual* colors come
  from `BGP`/`OBP0`/`OBP1` at runtime (DMG) or CRAM (CGB) — **the file contains no colors**.
- Sprite tiles are always read unsigned from `$8000-$8FFF`: OAM tile index `n` → VRAM
  `$8000 + 16·n`. In 8×16 mode index `n` shows tiles `n & $FE` (top) and `n | $01` (bottom).
- To use a sheet: pick the tiles you need, renumber them into a compact upload order, `INCBIN` the
  `.2bpp` blob, copy it to VRAM during init/VBlank, then drive OAM indices from animation tables.

### 6.2 Extracting sheets/palettes from an existing ROM

The reproducible pipeline is documented in §12 (gbs-mcp tools under `AI\gbs-mcp`); the steps
relevant to programming/RE:

1. **Header first** — `gbs_rom_header` / §10.2: title, MBC, declared size,
   logo/checksums; stop if anything mismatches (truncated/rare ROM).
2. **Raw sheet + bank disassembly** — `romstudy.mjs` dumps every 2 bpp tile in file order
   (`*_tiles.png`) plus a bank-separated SM83 listing (`; ==== BANK nn ====` separators).
3. **Per-bank sheets and filtering** — `romsheets.mjs` labels each 16 KiB bank
   (`*_bankNN_tiles.png`); phase-1 drops uniform/noise tiles, phase 2 (`romfilter2.mjs`) keeps only
   tiles that are coherent with their file-order neighbors (real art is contiguous; code/data is not).
4. **Runtime palette** — `rompalette.mjs` reads the live CRAM (CGB: 8+8 palettes × 4 × 15-bit RGB)
   or `BGP/OBP0/OBP1` (DMG) out of a headless emulator, because tile bytes alone cannot tell you
   the colors. Repaint sheets with `GBS_SHEET_PALETTE` (§12, Step 6, has the exact loop).
5. Bank 0 is usually code (noisy tiles); art lives in later banks — use the filtered sheets to find
   fonts, HUD, sprites and backgrounds.

---

## 7. Input handling

```rgbasm
ReadJoypad::                 ; call once per frame (VBlank ISR or top of GameLogic)
    ld a, $20                ; bit5=1 deselect buttons, bit4=0 select d-pad
    ldh [rJOYP], a
    ldh a, [rJOYP]           ; 2-4 reads: let the matrix settle, keep the last
    ldh a, [rJOYP]
    cpl                      ; pressed bits were 0 → invert
    and $0F
    ld b, a                  ; B = d-pad (low nibble)
    ld a, $10                ; select buttons row
    ldh [rJOYP], a
    ldh a, [rJOYP]
    ldh a, [rJOYP]
    cpl
    and $0F
    swap a                   ; buttons → high nibble (Start/Sel/B/A)
    or b
    ld [wJoy], a
    ld a, $30
    ldh [rJOYP], a           ; deselect both rows (low nibble reads $F)
    ; edge detection: pressed = held & ~prev
    ld a, [wJoy]
    ld b, a
    ld a, [wJoyPrev]
    cpl
    and b
    ld [wJoyPressed], a      ; 1 = newly pressed this frame
    ld a, b
    ld [wJoyPrev], a
    ret
```

- Semantics: `wJoy` = held, `wJoyPressed` = edge (fire once), release = `wJoyPrev & ~wJoy`.
- Read **once per frame** — the manual's debounce advice (Appendix 1 §2.4.12); reading in a tight
  loop double-triggers menu items.
- The joypad interrupt (IF bit 4) fires on any negative edge; it is mostly useful to wake the CPU
  from `HALT`/`STOP`, not for gameplay input.

---

## 8. Sound programming

### 8.1 Bring-up and direct register writes

```rgbasm
SoundInit::
    ld a, $80
    ldh [rNR52], a           ; APU on (must be first: registers are read-only while off)
    ld a, $77
    ldh [rNR50], a           ; master volume (VIN bits stay 0)
    ld a, $FF
    ldh [rNR51], a           ; all channels → left + right
    ; silence all channels: NRx2 = $08 (DAC stays on — no pop), then retrigger
    ret

; play a note on CH1: NR11/NR12 (duty, envelope) already set; DE = 11-bit period
PlayNote::
    ld a, e
    ldh [rNR13], a           ; period low
    ld a, d
    and %0000_0111
    or  %1000_0000           ; trigger (bit7), length disable (bit6=0)
    ldh [rNR14], a           ; period high + trigger — always write freq BEFORE trigger
    ret
```

Ordering rules that actually bite: envelope/length/duty → frequency → **trigger last**; changing
envelope while a channel runs requires retriggering; keep DACs on (`$08` trick) to avoid pops;
never retrigger CH3 while it might be reading wave RAM on DMG (corrupts `$FF30-$FF33`).

### 8.2 Frame-sequencer timing

Hardware handles length (256 Hz), envelope (64 Hz) and sweep (128 Hz) from a 512 Hz counter derived
from `DIV` — your driver does **not** tick them manually. It only needs to (a) run once per frame
from the VBlank ISR, (b) decrement a row/length countdown in frames, and (c) write new register
values when a countdown expires. Writing `DIV` mid-note speeds the whole sequencer up (used for
deliberate vibrato/tremolo tricks — and it also disturbs `TIMA`, so do it knowingly).

### 8.3 Minimal driver architecture

| Piece | Design |
|---|---|
| Data | Per-song pattern tables in ROM: rows of `db note, length, duty, envelope, flags` (note = 11-bit period or a note-table index; a `0` byte = rest/row-skip) |
| State | Per-channel struct in WRAM: current row, frame counter, current period/duty/envelope shadow, loop point |
| Tick | `MusicTick` (VBlank ISR): for each channel, `--frames`; at 0, fetch the next row and write the registers (freq → trigger) |
| SFX | Reserve channels (typical split: music = CH1 + CH3, SFX = CH2 + CH4) or steal with priority: an SFX writes its registers and sets a `sfxFrames` counter; when it expires, the music channel's shadow state is re-written (retrigger) |
| Length | Optionally use hardware length timers (`NRx4` bit 6) so notes cut themselves; otherwise count frames yourself |

### 8.4 Note frequencies

`period x = 2048 − round(131072 / f)` for pulse channels (CH3: `x = 2048 − round(65536 / f)`, i.e.
one octave lower for the same `x`). Common values:

| Note | f (Hz) | x |
|---|---|---|
| C2 | 65.41 | 44 |
| C3 | 130.81 | 1046 |
| C4 | 261.63 | 1547 |
| E4 | 329.63 | 1650 |
| G4 | 392.00 | 1714 |
| A4 | 440.00 | 1750 |
| C5 | 523.25 | 1797 |

Store a `dw` period table indexed by note number in ROM; that is what every GB sound driver does.
Finding an existing game's driver and its song/SFX tables in a ROM is covered in §12, Step 8.

---

## 9. Timing pitfalls and debugging

1. **VRAM writes while locked** are *silently dropped* (mode 3) — the classic "half my tile map is
   garbage" bug. Gate all bulk uploads behind LCD-off / VBlank / the STAT wait loop of §4.1, with no
   interrupts allowed between wait and write.
2. **OAM corruption (DMG/MGB):** any access to `$FE00-$FEFF` during mode 2 corrupts OAM — including
   `inc/dec` on a register pair merely pointing there and `ld a,[hli]`-family ops (GB_HARDWARE.md §6).
   Never let `HL`/`BC`/`DE` wander into `$FExx` outside blanks.
3. **10-sprites-per-line limit:** sprites later in OAM get dropped on crowded lines. Hide with **Y**,
   not X. Reduce flicker by round-robin: each frame, rotate the OAM order of competing sprites so
   the dropped one changes (or swap tile indices between an on-screen and an off-screen slot).
4. **STAT races:** a DMG write to STAT can spuriously raise IF bit 1 — configure STAT, then clear
   `IF`. Also clear `IF` before `IE` when enabling interrupts for the first time (manual §2.4.1/§2.4.11).
5. **HALT bug** (`IME = 0` with `IE & IF != 0`): put `nop` after every `halt`; **`EI` is delayed one
   instruction** — `ei`/`di` back-to-back never allows an interrupt.
6. **`DIV` side effects:** writing it resets the counter and can tick `TIMA` once; it also drives the
   APU frame sequencer. Don't write `DIV` casually in timing-sensitive code.
7. **LCD-off rules:** turn off only in VBlank (or `LY ≥ $91`) or you can burn a line into early DMG
   panels; while off, VBlank/STAT interrupts don't fire (music must cope) and the first frame after
   re-enable is blank.
8. **Window glitches:** `WX` 0–6/166 are prohibited; hiding via LCDC bit 5 stretches the window's
   rows; mid-frame `WX/WY/LCDC` writes belong in VBlank or HBlank.
9. **MBC discipline:** SRAM needs `$0A` enable and should be disabled again; MBC3 RTC needs 4-cycle
   gaps between consecutive RTC accesses and a `0→1` latch; RTC contents are undefined from factory.
10. **Emulator vs hardware:** RAM power-up differs (some emulators fill `$00/$FF`, some randomize);
    APU "zombie mode" (envelope writes while playing), wave-RAM corruption on DMG retrigger, and
    GBC-02 length-counter bugs are model-specific. Validate on hardware-accurate cores —
    **SameBoy**, **BGB**, **Emulicious**, **Mesen** (GB/GBC support), and run the test suites:
    `mooneye-gb` (acceptance + `boot_regs-*`) and blargg's `tests/` ROMs.
11. **Debuggers:** no$gmb loads a no$gmb-format `.sym` next to the ROM and gives register/memory
    breakpoints, VRAM/OAM viewers and trace; Emulicious/BGB/Mesen offer symbol loading from rgbds
    output as well. Build with `rgblink -n` so the `.sym` exists (§10.8: don't ship it).

---

## 10. ROM format: structure, header, banking

The `.gb` file format as implemented and verified by the `gbs-mcp` header parser and the REA
firmware guide; checksums and MBC tables re-verified against Pan Docs (*The Cartridge Header*,
*MBC1/2/3/5/6/7*, *MMM01*, *HuC1*, *HuC-3*).

### 10.1 General structure

- Size = **multiples of 32 KiB**; the header size code (`$0148`) declares
  `32 KiB << code` (codes `$00..$08`; `$52/53/54` = 72/80/96 banks of 16 KiB — see §10.4).
  Example: code `$02` → `32 KiB << 2 = 128 KiB` = **131072 bytes** (matches our reference build).
- **Memory banks**: bank 0 fixed at `0x0000..0x3FFF`; switchable bank at `0x4000..0x7FFF`;
  **the mapper decides which file range is visible** at any moment (mapping math in §10.7).
- **Mapper** = byte `$0147` + flags (full byte table in §10.3).
- **Recognition**: boot logo at `0x104` — the **first 24 bytes** must match (the half the GBC boot
  ROM compares; the DMG compares all 48). Minimum readable length `0x11C` bytes (logo dump in §10.6).
- Nothing in the file is executed or patched by format parsers; discrepancies (logo/checksum/size)
  are reported.

### 10.2 Header `0x100..0x150`

| Offset | Field | Semantics |
|---|---|---|
| 0x100 | `entry` | 4 bytes; `entry_jump_target` = destination of the `JP a16` (after an optional NOP) where the boot ROM hands control — `NOP;JP` or GBDK's `JR` |
| 0x104 | `nintendo_logo` | 48 bytes; must match the dump in §10.6 (`match` / `top-half` (24 B) / `mismatch`) |
| 0x134 | `title` (16 B raw) | printable ASCII up to NUL; if CGB flag set and `0x13F..0x143` = 4 uppercase/digits → `manufacturer_code` and the title truncates earlier |
| 0x143 | `cgb_flag` | `0x80`=compatible, `0xC0`=required, bit7=0 → none |
| 0x144-0x145 | `new_licensee` | 2-char ASCII licensee code, used when `0x14B` = `$33` |
| 0x146 | `sgb_flag` | `$03` = SGB-supported (combine with old licensee `$33` at `0x14B`) |
| 0x147 | `cartridge_type` | mapper + features — full byte table in §10.3 |
| 0x148 | `rom_size_code` | `declared_rom_bytes` = 32 KiB << code (full table in §10.4) |
| 0x149 | `ram_size_code` | `$01` = unused (unofficial docs say 2 KiB; never used on real carts); MBC2 internal RAM not declared (set 0). Full table in §10.4 |
| 0x14A | `destination_code` | `japan` / `overseas` |
| 0x14B | `old_licensee` | `$33` → new licensee code at `$0144-$0145` is used instead |
| 0x14C | `version` | mask ROM version byte |
| 0x14D | `header_checksum` | `x = x - rom[i] - 1` over `0x134..0x14C` — see §10.5 |
| 0x14E-0x14F | `global_checksum` | big-endian word — see §10.5 |

### 10.3 Cartridge type byte (`$0147`) — complete table

Verified against Pan Docs *The Cartridge Header*. This byte selects the mapper plus the cartridge
features.

| Code | Type | Mapper / features |
|---|---|---|
| `$00` | ROM ONLY | none |
| `$01` | MBC1 | mbc1 |
| `$02` | MBC1+RAM | mbc1 + ram |
| `$03` | MBC1+RAM+BATTERY | mbc1 + ram + battery |
| `$05` | MBC2 | mbc2 (512×4-bit RAM inside the mapper; header RAM code must be `$00`) |
| `$06` | MBC2+BATTERY | mbc2 + battery |
| `$08` | ROM+RAM\* | ram (no licensed cart uses this; behavior unknown) |
| `$09` | ROM+RAM+BATTERY\* | ram + battery |
| `$0B` | MMM01 | mmm01 (multicart) |
| `$0C` | MMM01+RAM | mmm01 + ram |
| `$0D` | MMM01+RAM+BATTERY | mmm01 + ram + battery |
| `$0F` | MBC3+TIMER+BATTERY | mbc3 + timer + battery |
| `$10` | MBC3+TIMER+RAM+BATTERY | mbc3 + timer + ram + battery |
| `$11` | MBC3 | mbc3 |
| `$12` | MBC3+RAM | mbc3 + ram |
| `$13` | MBC3+RAM+BATTERY | mbc3 + ram + battery |
| `$19` | MBC5 | mbc5 |
| `$1A` | MBC5+RAM | mbc5 + ram |
| `$1B` | MBC5+RAM+BATTERY | mbc5 + ram + battery |
| `$1C` | MBC5+RUMBLE | mbc5 + rumble |
| `$1D` | MBC5+RUMBLE+RAM | mbc5 + rumble + ram |
| `$1E` | MBC5+RUMBLE+RAM+BATTERY | mbc5 + rumble + ram + battery |
| `$20` | MBC6 | mbc6 (flash; one retail game) |
| `$22` | MBC7+SENSOR+RUMBLE+RAM+BATTERY | mbc7 + sensor + rumble + ram + battery |
| `$FC` | POCKET CAMERA | pocket-camera |
| `$FD` | BANDAI TAMA5 | tama5 |
| `$FE` | HuC3 | huc3 (+ timer/IR/speaker) |
| `$FF` | HuC1+RAM+BATTERY | huc1 + ram + battery (+ IR) |

Notes: MBC4 was never used in any cartridge. `$08/$09` are listed by Pan Docs but no licensed
cartridge uses them. MBC3 codes `$12/$13` with 64 KiB SRAM = "MBC30" (only the Japanese
*Pocket Monsters Crystal*).

### 10.4 ROM size (`$0148`) and RAM size (`$0149`) — complete tables

Verified against Pan Docs *The Cartridge Header*.

#### ROM size (`$0148`) — `32 KiB × (1 << value)`

| Value | ROM size | Number of 16 KiB banks |
|---|---|---|
| `$00` | 32 KiB | 2 (no banking) |
| `$01` | 64 KiB | 4 |
| `$02` | 128 KiB | 8 |
| `$03` | 256 KiB | 16 |
| `$04` | 512 KiB | 32 |
| `$05` | 1 MiB | 64 |
| `$06` | 2 MiB | 128 |
| `$07` | 4 MiB | 256 |
| `$08` | 8 MiB | 512 |
| `$52` | 1.1 MiB | 72 |
| `$53` | 1.2 MiB | 80 |
| `$54` | 1.5 MiB | 96 |

`$52/$53/$54` appear only in unofficial docs; no known cartridge/ROM uses them (all real sizes are
powers of 2). `declared_rom_bytes` must equal the actual file size or a header parser reports a
size mismatch (our `gbs_rom_header` checks `declaredRomBytes == romBytes`).

#### RAM size (`$0149`)

| Code | SRAM size | Comment |
|---|---|---|
| `$00` | 0 | no RAM (also correct for MBC2: its 512×4 bits are inside the mapper) |
| `$01` | — | unused (unofficial docs say 2 KiB; a 2 KiB SRAM chip was never used; early homebrew tools wrote it by mistake) |
| `$02` | 8 KiB | 1 bank |
| `$03` | 32 KiB | 4 banks of 8 KiB |
| `$04` | 128 KiB | 16 banks of 8 KiB |
| `$05` | 64 KiB | 8 banks of 8 KiB |

If the cartridge type (`$0147`) does not include "RAM", `$0149` must be `$00`.

### 10.5 Checksums: header (`$014D`) and global (`$014E-$014F`)

#### Header checksum (`$014D`) — verified by the boot ROM

```c
uint8_t checksum = 0;
for (uint16_t address = 0x0134; address <= 0x014C; address++) {
    checksum = checksum - rom[address] - 1;
}
```

Equivalent closed form: `header_checksum = (-(sum(rom[0x134..0x14C]) + 25)) mod 256`
(25 bytes are summed, hence the `+25`). If `rom[0x14D]` differs, the boot ROM **locks up** and the
game never runs — a dump with a bad header checksum is corrupt (or a homebrew image built with a
broken tool). Both REA and gbs-mcp's `parseHeader` / `gbs_rom_header` report
`headerChecksum=match|mismatch`.

#### Global checksum (`$014E-$014F`) — informational

- 16-bit **big-endian** word: `global = sum(all ROM bytes except 0x14E and 0x14F)`, stored high
  byte at `0x14E`, low byte at `0x14F` (mod 65536).
- The **boot ROM does not verify it**. The only known checker is Pokémon Stadium's "GB Tower"
  emulator (presumably to detect Transfer Pak errors).
- Useful for dump comparison/dedup: two dumps of the same cart should match on both checksums.

### 10.6 Nintendo logo (`0x104-0x133`) — bytes and role

The 48-byte bitmap shown at power-on; it **must** match this dump or the boot ROM refuses to boot
(lockup):

```
CE ED 66 66 CC 0D 00 0B 03 73 00 83 00 0C 00 0D
00 08 11 1F 88 89 00 0E DC CC 6E E6 DD DD D9 99
BB BB 67 63 6E 0E EC CC DD DC 99 9F BB B9 33 3E
```

- Encoding: bytes `$0104`–`$011B` = top half, `$011C`–`$0133` = bottom half; each nibble encodes
  4 pixels (MSB leftmost), a pixel is lit if the bit is set; 4-pixel groups are laid out top→bottom,
  left→right; monochrome models upscale ×2.
- DMG boot ROM compares **all 48 bytes**; CGB and later compare only the **first 24**
  (`$0104`–`$011B`) — hence format classifiers offer `match` / `top-half` (24 B) / `mismatch`, and
  why `0x11C` bytes is the minimum readable length.
- Practical RE use: `0x104..0x133` is pure data — never disassemble it as code (§11.4);
  a `top-half`/`mismatch` result means a hacked/trimmed/bad dump or a boot-ROM bypass.

### 10.7 MBC banking: registers → file offsets

The mapper (§10.3) decides which slice of the **file** is visible in each CPU window. Common rule
for MBC1/2/3/5 in their typical modes:

- CPU `0x0000–0x3FFF` → file offset `0x0000–0x3FFF` (ROM bank 0, fixed — exceptions below).
- CPU `0x4000–0x7FFF` → **bank N lives at file offset `N × 0x4000`**; concrete address:
  `file = N × 0x4000 + (addr − 0x4000)`.
- CPU `0xA000–0xBFFF` → cartridge SRAM (not in the file), gated by RAM enable.

| Mapper | Bank-select register(s) | Effective bank | File offset |
|---|---|---|---|
| ROM ONLY (`$00`) | — | banks 0..(size/0x4000 − 1) fixed | `N × 0x4000` |
| MBC1 ≤512 KiB, mode 0 | `$2000–$3FFF` = 5 bits (`$00` behaves as `$01`) | `max(1, lo5)` | `N × 0x4000` |
| MBC1 ≥1 MiB (large-ROM wiring) | `lo5` at `$2000–$3FFF` + `hi2` at `$4000–$5FFF` | `(hi2 << 5) \| lo5` | `N × 0x4000` |
| MBC1 mode 1 | same as above; `$6000–$7FFF` = mode bit | additionally switches `0x0000–0x3FFF` to banks `$00/$20/$40/$60` **and** the RAM bank at `$A000–$BFFF` | same |
| MBC3 | `$2000–$3FFF` = 7 bits (`$00` behaves as `$01`; banks `$20/$40/$60` reachable) | `max(1, val)` | `N × 0x4000` |
| MBC5 | `$2000–$2FFF` = 8 LSBs (**bank 0 allowed**) + `$3000–$3FFF` = bit 8 (the 9th bit) | `val9` (0..511 → up to 8 MiB) | `N × 0x4000` |
| MBC7 | `$2000–$3FFF` (like MBC5) | bank | `N × 0x4000` |
| HuC1 | `$2000–$3FFF` (≥6 bits) | bank | `N × 0x4000` |
| HuC3 | `$2000–$3FFF` (7 bits) | bank | `N × 0x4000` |

MBC1 mode nuance (the important one for RE):

- **Mode 0 (default)**: `0000–3FFF` is locked to ROM bank 0 and `A000–BFFF` to RAM bank 0; only the
  16 KiB window at `4000–7FFF` bank-switches. Banks `$20/$40/$60` are **not reachable** in
  `4000–7FFF` (the `00→01` translation maps them to `$21/$41/$61`).
- **Mode 1 ("advanced")**: the 2-bit register at `4000–5FFF` also switches the bank visible at
  `0000–3FFF` (banks `$00/$20/$40/$60` on 1 MiB+ carts) and selects the RAM bank (`00–03`) at
  `A000–BFFF` — this is how the remaining banks are reached.
- On ≥1 MiB MBC1 carts the 2-bit register is wired to ROM address bits 5-6 instead of RAM
  ("large ROM" wiring): 8 KiB of fixed SRAM, up to 2 MiB ROM.
- RAM enable for all these MBCs: write a value whose low nibble is `$A` to `0000–1FFF`
  (MBC2: only addresses with address bit 8 clear, e.g. `$0000`); disable with `$00`.

Other registers that matter when reading dumps:

- **MBC3**: `4000–5FFF` = RAM bank `$00–$07` **or** RTC register select `$08–$0C`;
  `6000–7FFF` = RTC latch (write `$00` then `$01`).
- **MBC5**: `4000–5FFF` = RAM bank `$00–$0F`; on rumble carts **bit 3 of that register drives the
  rumble motor instead of a RAM-bank bit** (so only 8 RAM banks).
- **MBC2**: bank register shares `0000–3FFF` — address bit 8 = 0 → RAM enable, bit 8 = 1 → 4-bit
  ROM bank (use `$2100`); internal 512×4-bit RAM at `$A000–$A1FF` (mirrored through `$BFFF`);
  only 16 banks.
- **MBC6**: two independent ROM windows (`4000–5FFF` bank A, `6000–7FFF` bank B, each 8 KiB — so
  file offset math uses 8 KiB units) + flash chip; one retail game.
- **MBC7**: RAM-enable in two stages (`0000–1FFF` = `$0A`, `4000–5FFF` = `$40`), then registers at
  `$A000–$BFFF` for a 256-byte EEPROM + accelerometer.
- **MMM01** (multicart): boots in "unmapped" mode showing the **last** 32 KiB of the file — the
  real header is at `(file_size − 0x8000) + 0x100`, not `0x100`.
- **HuC1**: `0000–1FFF` is not RAM enable — write `$0E` to select IR mode at `$A000–$BFFF`,
  anything else = RAM mode.
- **HuC3**: `0000–1FFF` selects what `$A000–$BFFF` shows: `$0` RAM read-only, `$A` RAM r/w,
  `$B/$C/$D` RTC command/response/semaphore, `$E` IR.

### 10.8 Symbol files and build notes

GBDK/sdcc builds emit `game.ihx` (Intel HEX), `game.map`, `game.noi`, `game.sym`. They are direct
input for disassembly:

| File | Format | Content | RE use |
|---|---|---|---|
| `.sym` | no$gmb, one symbol per line `BB:AAAA Name` (hex `bank:address`; verified against a real build — 1376 symbols) | named symbols per bank | annotate disassembly: `gbs_rom_symbols` / `gbs_disasm` resolve `CALL`/`JP` targets to names |
| `.map` | human-readable linker map (sdld) | sections/areas with start/end/size + symbol addresses | see which bank/object owns each range; find section boundaries |
| `.noi` | machine-readable segment/symbol listing emitted by the same GBDK link, next to `.map` | the link's areas/symbols in parseable form | tooling/debugger import of address ↔ name |

Notes:

- `.sym` bank prefix is essential: the same CPU address exists in every ROM bank, so symbols are
  only unambiguous as `bank:address`.
- Do **not** ship `.sym`/`.map`/`.noi` together with a distributable ROM (REA finding
  `native.debug_companions: exposed` — they leak build internals).
- rgbds builds emit the same `.sym` format, so the parser works for rgbds ROMs too.
- `game.sym` is generated by the build (`make:rom`). Local GBDK toolchain:
  `<GBS_ROOT>\AI\tools\gb-studio\buildTools\win32-x64\gbdk` (copied from `app.asar`;
  `ensureBuildTools` keeps it in place). `game.ihx` is the linker's raw output; `makebin` turns it
  into the `.gb`; the companion `.map`/`.noi`/`.sym` describe the same link.

### 10.9 MBC programming cautions (manual Ch. 8 §3.5/§4.5/§5.6, App. 1 §3)

Hardware detail and register maps: GB_HARDWARE.md §4. Rules that affect game code:

- **RAM gating**: enable (`$0A` to `$0000`) only around SRAM access, disable (`$00`) after —
  protects saves (all MBCs). MBC2's 512×4-bit RAM is write-protected after power-on reset.
- **Bank hygiene**: never assume banks beyond the header-declared size exist (memory-image
  mirrors); never leave `$4000-$7FFF` on bank 0 when calling banked code (MBC3/MBC5 map
  writes of 0 to bank 0 — MBC1/2 translate 0 → 1); restore the RAM-enable and bank state
  after use. On MBC1 keep bank selects in `$2000-$2FFF` (MBC5 uses `$3000-$3FFF` for ROMB1 —
  stray writes there break on MBC5; MBC1's mode register is ignored by MBC5).
- **MBC3 RTC**: latch (`$6000-7FFF`: write 0 then 1) before reading; keep a **4-cycle gap**
  between consecutive RTC register accesses (reads and writes); write the RTC registers in
  order `RTC_S → RTC_M → RTC_H → RTC_DL → RTC_DH` with the same gaps; initialize the
  counters (undefined at factory) and the control registers at every boot (a Super NES hard
  reset on SGB does **not** reset them); tolerate the clock stopping (condensation).
- **Rumble (MBC5)**: motor = bit 3 of the RAM bank register (banks 0-3 on bits 0-1). Drive it
  with per-frame pulses at 1/60 s; after a stop (or ≥ 3 OFF frames) send a startup pulse of
  ≥ 2 ON frames. Turn the motor off on SGB/SGB2/64GB Pak (detect via MLT_REQ,
  [SGB_PROGRAMMING.md §1.2](SGB_PROGRAMMING.md)) and during resets/pauses; provide a user
  setting; cap continuous vibration at 1 minute (3 minutes hard max).
- **VIN**: never set `NR50` bits 7/3 (VIN on) — dev flash carts use that input.

---

## 11. Disassembly and RE workflow

### 11.1 State of disassembly tooling (verified)

- **REA** (binary-analysis tool): `rea_open_binary game.gb` opens (`kind: archive`,
  `format: game-boy-rom`); `inspect-artifact` / `extract-artifact` / `audit-release-exposure`
  inventory members + full header; `rea_inspect_file_strings` finds strings. **Code analysis is
  impossible in v7.2.0**: all providers (ghidra, hopper, ida, kuna) reject `target_kind: archive`
  and the `architecture` enum of `rea_open_binary` is
  **`6502, 8051, x86, x86_64, arm, arm64, m68k` — no SM83**. Verbatim from the REA guide
  (§"Opening the program image"):
  > *«REA does not disassemble SM83 code. `raw-binary` does not admit SM83, and routing a
  > console image through an installed Ghidra language is the open design in #5657.»*
- **gbs-mcp** (our local MCP): `gbs_rom_header`, `gbs_rom_symbols`, `gbs_disasm` are implemented
  and tested (see §11.3).

### 11.2 Three paths to full-ROM disassembly

| Path | What it implies | Effort | Recommendation |
|---|---|---|---|
| **A. Upstream (morluto/rea #5657)** | The design is already declared open by REA: console-image admission + installed Ghidra language. Follow/comment there and use it when it lands | Ours: 0; wait | When it lands → re-evaluate (the `rea-agents@7` pin is already ready) |
| **B. Local fork `AI\tools\rea`** | Add `sm83` to the architecture enum + a disassembly provider (SM83/CB opcode tables ~×2, MBC5 bank tracking via writes to `0x2000-0x2FFF`, CFG) fitted into REA's *archive→raw* model | **High** (REA quality bar: evidence, limits, tests) | Only if it must be "inside REA" exactly |
| **C. `disasm_gb` tool in `gbs-mcp` (recommended)** | Full symbolic disassembly in our own MCP using **already-verified** pieces: header parser (§10.2), **no$gmb `.sym`** (`BB:AAAA symbol`, verified), `game.map` (GBDK sections), known MBC5 banking (`$0147=$1E`) and **the source engine `AI\tools\gb-studio\appData\engine\gbvm` as ground truth** | **Medium** — all local, no external dependencies | ✅ **Start here** |

What "whole ROM" means in each case:

- REA today: **structure** (header + `header.bin/program.bin` extraction).
- `disasm_gb` (path C): **per-bank disassembly annotated with symbols** (asm + map level) —
  decompilation to C (Hex-Rays-style pseudocode) is NOT realistic without a full SSA provider; with
  symbols + the source engine, annotated asm is exactly the study output we need.

### 11.3 Concrete plan (path C) and implemented status

1. **Header parser** in `src/gbrom.mjs`: implement §10.2 exactly (fields, checksum formulas,
   tabulated mapper) → tool `gbs_rom_header`. Test: must report title/mbc5/128K/logo=match/
   checksums=match.
2. **Symbol parser**: `game.sym` no$gmb → index `bank:addr → name` (+ `l__*`/`__*`).
3. **SM83 disassembler**: complete opcode tables (main + CB prefix; references: Pan Docs /
   GBCTR §sm83). Mode: linear sweep from `entry` (0x100) + follow jumps/calls; **bank switching**
   on detected MBC5 writes (`0x2000-0x2FFF` = low 8 bits of the bank selector, `0x3000-0x3FFF` =
   bit 8 / 9th bit — confirmed against the MBC5 spec, §10.7).
4. **Ground-truth validation**: the engine is in source (gbvm) — compile a known function and
   compare against its disassembly; the existing playtest doubles as a smoke test.
5. **MCP tool**: `gbs_disasm {romPath, symbol?, bank?, start?}` → `.asm` output with symbol
   annotations in `out\`; paginated line budget (avoid context blow-ups).
6. (Optional) export `header.bin`/`program.bin` like REA does, to diff between builds.

> **✅ IMPLEMENTED (2026-12-20): phases 1-3 in `gbs-mcp`.** Tools `gbs_rom_header`,
> `gbs_rom_symbols`, `gbs_disasm` (+ tests in `selftest`: title/mbc5/128K/logo/checksums,
> 1376 symbols, disasm `JR $0157 ; .code_start` → crt0 with `.STACK`/`.display_off`).
> **Opcode table validated** against the rgbds manual `man/gbz80.7` with
> `src/validate_sm83.mjs` → `SM83 VALIDATION OK` (500/500 forms + 500/500 sizes; the validation
> exposed and fixed RST $20-$38, `LD (a16),A` and `DI`). Extensions vs the REA spec: GBDK `JR`
> entry at 0x100 supported, and per-bank disassembly (`bank` MBC5). Known limitation: linear
> sweep — after a jump it may keep decoding padding/logo as instructions (label them `DB`; real
> flow jumps via symbols). Still pending (phases 4/5): cross-validation against the `gbvm` source
> engine and paginated output mode.

### 11.4 Practical disassembly considerations

#### Regions that are not code

Seed the analysis with these marked as data/entry only:

- `0x100–0x103` entry (`NOP;JP a16` or GBDK's `JR`); `0x104–0x133` logo (§10.6);
  `0x134–0x14F` header fields (§10.2–§10.5).
- Interrupt vectors at `0x40` (VBlank), `0x48` (STAT), `0x50` (Timer), `0x58` (Serial),
  `0x60` (Joypad), each a `JP` target — real code seeds.
- RST targets `$00/$08/$10/$18/$20/$28/$30/$38` are code (handlers or trampolines).

#### Linear sweep vs control-flow traversal

| | Linear sweep | Control-flow (CFG) traversal |
|---|---|---|
| How | decode sequentially from the entry / bank start | follow `JP`/`JR`/`CALL`/`RST` targets + fall-through + vectors |
| Pros | simple, total byte coverage, easy to implement | never decodes embedded data as code |
| Cons | mis-decodes data/padding after jumps (emit as `DB`) | misses computed jumps (jump tables) and needs bank bookkeeping |
| Used by | `gbs_disasm` (§11.3, known limitation) | ideal future improvement |

#### Bank-switch tracking

While disassembling bank N, watch for stores into mapper registers (§10.7) — the next `CALL`/`JP`
into `$4000–$7FFF` runs in the newly selected bank, so its file offset is
`bank × 0x4000 + (addr − 0x4000)`:

- `LD (a16),A` = `EA lo hi` — e.g. `EA 00 20` writes `$2000` (MBC1/3 ROM bank),
  `EA 00 30` writes `$3000` (MBC5 bank bit 8), `EA 00 40` writes `$4000`
  (RAM bank / rumble bit on MBC5).
- `LD (HL),A` = `77` with `HL` preloaded with the register address; also
  `LD (BC),A`/`LD (DE),A` (`02`/`12`).
- `LDH (a8),A` = `E0 nn` **cannot** reach mapper registers (it targets `$FF00–$FFFF` only).

#### Data vs code identification

- **Code signals**: reached from a known code seed; `.sym` hit at that address;
  instruction-shaped bytes; cross-references from elsewhere in code.
- **Data signals**: tables of little-endian 16-bit pointers into known regions (add the current bank
  to resolve `0x4000–0x7FFF` targets); tile-like byte runs — the tile-sheet heuristics of §12
  Steps 3–4 (uniform tiles, runs ≥ 3 px, neighbor coherence) mark banks that hold graphics;
  APU-register-write-shaped blobs (music/SFX, §12 Step 8); map-like index blobs (§12 Step 9);
  strings.
- **Practical loop**: mark header/logo as data → seed CFG at `0x100` + vectors + RST → expand per
  bank, tracking MBC writes (§10.7) → classify the leftovers with the signals above → annotate
  everything from `.sym` (§10.8).

### 11.5 Recommended workflow

1. **Parse the header first** (§10.2): entry jump target, logo status, title, CGB flag, MBC type,
   declared ROM/RAM size, header/global checksums. In our pipeline this is `gbs_rom_header`
   (implemented and tested: title/MBC5/128 K/logo/checksums).
2. **Load symbols.** rgbds/GBDK emit a no$gmb `.sym`: lines of `BB:AAAA SymbolName` (bank +
   address). `gbs_rom_symbols` parses it into a `bank:addr → name` index. Without a `.sym`,
   annotate what you can from the map file and string references.
3. **Bank-aware disassembly.** Bank 0 is fixed at `$0000-$3FFF`; `$4000-$7FFF` shows the currently
   selected bank. Track bank switches by watching writes to the MBC registers (MBC5: `$2000-$2FFF`
   = ROM bank low 8 bits, `$3000-$3FFF` = bit 8). `gbs_disasm` and `romstudy.mjs` (§12, Step 2)
   emit listings with `; ==== BANK nn ====` separators; `validate_sm83.mjs` proved the opcode table
   against `man/gbz80.7` (500/500 forms + sizes).
4. **Mind the scan limits.** A linear sweep decodes data (tile blobs, maps, music) as garbage code —
   label data as `DB` and follow real control flow via symbols/`jp`/`call` targets (documented
   limitation in §11.3).
5. **Validate against ground truth.** When the engine source is available (GB Studio's GBVM under
   `<GBS_ROOT>\AI\tools\gb-studio\appData\engine\gbvm`), compile a known function and diff its
   disassembly — that anchors the RE. REA cannot disassemble SM83 today (§11.1), so the local
   `gbs-mcp` tools are the practical route.

---

## 12. Data extraction pipeline (tiles, palettes, music, maps)

A reproducible operational guide (another AI can follow it end to end). Path convention:
`<GBS_ROOT>` = the folder containing `gb-studio.exe`. Everything else is relative.
Requires the MCP `gbs-mcp` (state and installation in `AGENTS_AI_TOOLS_INSTALL.md`; format theory
in §10). Example ROMs: `<GBS_ROOT>\AI\gbs-mcp\out\S1.gb` (64 KB, DMG) and `S1C.gbc` (1 MB, GBC).

> **Toolchain:** every `node src/...` command below belongs to the `gbs-mcp` project at
> `<GBS_ROOT>\AI\gbs-mcp` (installed per `AGENTS_AI_TOOLS_INSTALL.md`) — **Steps 1–7 all require
> that toolchain**. Step 0 only needs file placement. Steps 8–9 (music/SFX and map data) reuse the
> artifacts of Step 2 plus standalone snippets; they need no new gbs-mcp script.

```
cd <GBS_ROOT>\AI\gbs-mcp
```

### Step 0 — Place the ROMs

In `out\` (or any path): `.gb`/`.gbc` are accepted (the file name does not matter for the analysis).

### Step 1 — Identification / header (always first)

**Command:** `node --input-type=module -e "import{parseHeader}from'./src/gbrom.mjs';import fs from'node:fs';console.log(JSON.stringify(parseHeader(fs.readFileSync('out/S1C.gbc')),null,1))"`
(or the MCP tool `gbs_rom_header` if the session exposes it).

**What to obtain (expected and verified):** `title`, `mapper`+`features` (e.g. `mbc5`+ram,battery),
`declaredRomBytes == romBytes` (S1: 65536 · S1C: 1048576), `nintendoLogo=match`,
`headerChecksum=match`, `globalChecksum=match` (formulas in §10.5; global read **big-endian**),
`entryJumpTarget` (S1→`0x0150`, S1C→`0x1211`; the entry may be `NOP;JP` or `JR` — GBDK uses
`JR`, supported).
**If anything fails here (logo/checksum/size), the ROM is odd or truncated: stop and investigate.**

### Step 2 — Per-bank disassembly + raw tiles

**Command:** `node src/romstudy.mjs out\S1.gb out\S1C.gbc`

**What it does:** for each ROM it writes:
- `<base>.txt` — SM83 disassembly with a commented header (size/banks/symbols/header),
  layout `bank0 = 0000-3FFF (file 0000) · bankN = 4000-7FFF (file N*4000)` and separators
  `; ==== BANK nn ====`.
- `<base>_tiles.png` — raw sheet of ALL 2bpp tiles in file order (128 columns).

**Real outputs:** S1.txt 1.4 MB / 50,358 lines · S1_tiles.png 1024×256 (4096 tiles).
S1C.txt 23.1 MB / 881,098 lines · S1C_tiles.png 1024×4096 (65536 tiles).

**Caveat:** linear sweep — data regions come out as `DB $xx`/`NONI` (expected; without `.sym` there
is no annotation; if a sibling `.sym` exists it is annotated automatically).

### Step 3 — Per-bank sheets (labeled) + phase-1 filter

**Command:** `node src/romsheets.mjs out\S1.gb out\S1C.gbc`

**Outputs per ROM:**
- `<base>_bankNN_tiles.png` — 1024 tiles/bank (16 KB), 64 columns, **label `BANK nn` drawn** with
  the bitmap3×5 font (NN in hex). S1: 4 files · S1C: **64** files (512×144).
- `<base>_tiles_filtered.png` — **phase 1**: drops uniform tiles and tiles with no run ≥ 3 of equal
  pixels in a row (compressed-data noise). Results: S1 3880/4096 (94.7%) · S1C 47821/65536 (73%).

**How to read it:** `bank00` is almost always CODE (noisy look = normal); graphics live in later
banks (visible in the filtered sheets: fonts, HUD, kana, sprites, backgrounds).

### Step 4 — Phase 2: neighbor coherence + deduplication

**Command:** `node src/romfilter2.mjs out\S1.gb out\S1C.gbc`  (τ optional at the end; **default 0.5**)

**What it does**, on top of phase 1:
1. **Coherence** in file order with a 128-column grid: equal pixels across the right↔left edge of
   the next tile in the row and bottom↔top edge of the tile below; a tile survives if the ratio ≥ τ
   (artwork continues between tiles; code/data does not).
2. **Deduplication**: only the first occurrence of each unique tile is kept.
3. Prints a `coherencia_por_tau` table (0.3–0.7) to pick the threshold.

**Outputs:** `<base>_tiles_p2.png` — S1 **655/4096 (16%)** 1024×64 · S1C **15051/65536 (23%)**
1024×960. Label `P2 <base>`.

### Step 5 — The game's REAL palette

**Command:** `node src/rompalette.mjs out\S1C.gbc` (and `out\S1.gb`)

**GBC method (the good one):** runs the ROM in the headless emulator (`cGBC=true`) for ~300 frames
and reads the **core's palette RAM**: `gbcBGRawPalette`/`gbcOBJRawPalette` = 8 BG + 8 OBJ × 4 colors
× 2 bytes (**15-bit LE**: R=bits 0-4, G=5-9, B=10-14 → RGB8 = v*255/31).
**DMG method:** no color; reads registers `BGP/OBP0/OBP1` (FF47-FF49) = shade mapping + the
hardware reference ramp.

**Outputs:** `<base>_palette.txt` + `.json` + `<base>_palette.png` (4×16 swatch with label).
**S1C result (300 frames):** BG0 `#313142 #639CFF #9CADAD #EFFFFF` · BG1 `… #009400 #005A00 …`
· BG2 oranges · BG3 reds · BG4 blues · BG5 yellows · BG6 sky · BG7 gold-HUD;
OBJ0/1 black+gold+white, OBJ2-4/7 green `#7BE619`, OBJ6 reds. (raw 0x… included in the JSON.)
**S1 result:** BGP=0xE4 OBP0=0xE4 OBP1=0x54 (OBP1 collapses shades → 2-tone sprites).

### Step 6 — Repaint the tile sheets with the real palette

Tiles are **only indices 0-3** (no color); the scripts use `SHADES` (green ramp by default). An
override is available (wired into `romstudy`/`romsheets`/`romfilter2`):

```powershell
$env:GBS_SHEET_PALETTE = "#313142,#009400,#005A00,#EFFFFF"   # e.g. real BG1 of S1C (the game's index order)
node src/romstudy.mjs  out\S1C.gbc      # regenerates txt (same) + colored S1C_tiles.png
node src/romsheets.mjs out\S1C.gbc      # filtered + bank00..bank3f
node src/romfilter2.mjs out\S1C.gbc     # p2
Remove-Item Env:\GBS_SHEET_PALETTE
```

**Choosing a palette:** no palette is "the" palette of a tile (the tile→palette attribute map is not
in the dump); **BG1** (navy/greens/white) is used as representative and can be swapped for BG0..BG7
by pasting their 4 hex values from Step 5 (⚠ index order: idx0 = the FIRST color the game declares,
which is DARK in these ROMs — do not invert it!). Note: the labeled PNGs are regenerated with the
same text (`BANK nn`, `P2 …`) using the palette itself (label background = index 0, text = index 3
→ navy/white with BG1).

**Per-palette variants (reds included):** `romfilter2.mjs` also accepts `GBS_SHEET_SUFFIX` → writes
`<base>_tiles_p2<suffix>.png` without overwriting the others. Tested loop (11 S1C variants, ONE
PALETTE PER PROCESS because the override is applied at module load):

```powershell
$list = ConvertFrom-Json -InputObject (<json of p2: suffixes _bg0.._bg7, _obj0, _obj1, _obj6 with their 4 hex>)
foreach ($item in $list) {
  $env:GBS_SHEET_PALETTE = [string]$item.pal; $env:GBS_SHEET_SUFFIX = [string]$item.suf
  node src/romfilter2.mjs out\S1C.gbc
}
```

Outputs: `S1C_tiles_p2_bg0.._bg7.png` (BG0-7) + `_obj0/_obj1/_obj6` (object palettes with reds
`#C51000`/`#DE213A`). **Verified:** `_bg3` contains `#C51000 #8C0000`; `_obj6` contains
`#DE213A #EFA53A #FF2142`. Note: each variant is a separate node PROCESS (the override is read when
the module is imported) and use `ConvertFrom-Json -InputObject` (no pipeline, or PowerShell 5.1
mangles the arrays and you get one file name containing all suffixes).

### Step 7 — Final verifications (checklist)

1. `node src/selftest.mjs out\game.gb` → ALL OK (if there is a build of the project).
2. `node src/validate_sm83.mjs` → `SM83 VALIDATION OK` (500/500 forms + sizes against
   `AI\tools\rgbds\man\gbz80.7`; needs the rgbds clone — validates the table the Step 2
   disassembler uses; on 2026-12-20 it exposed and fixed RST $20-$38, `LD (a16),A` and `DI`).
3. PNGs: check the expected colors (e.g. `#009400` present after Step 6) — quick helper:
   `node --input-type=module -e "import{decodePng}from'./src/png.mjs';import fs from'node:fs';const i=decodePng(fs.readFileSync('out/S1C_tiles_p2.png'));const s=new Set();for(let p=0;p<i.data.length;p+=4)s.add(i.data[p]+','+i.data[p+1]+','+i.data[p+2]);console.log([...s].slice(0,8))"`
4. Expected sizes/dimensions above (same as in Steps 2-4 except colors).

This checklist covers the **core graphics pipeline** (Steps 1–6). Steps 8–9 below extend the
pipeline to sound and map/game-logic data; they are validated by inspection of the scan output
against the disassembly, not by this checklist.

### Step 8 — Music / SFX data pointers (extension)

Goal: locate the sound driver and its song/SFX pointer tables so music and sound-effect data can be
read out of the ROM.

**Where the driver writes (verified register map, Pan Docs *Audio Registers*):**
APU registers `NR10–NR52` live at **`$FF10–$FF26`** (CH1 `$FF10-$FF14`, CH2 `$FF16-$FF19`,
CH3 `$FF1A-$FF1E` + wave RAM `$FF30-$FF3F`, CH4 `$FF20-$FF23`, master `NR50/NR51/NR52` =
`$FF24/$FF25/$FF26`). (Older docs sometimes write "NR10-NR52" as one range — the correct top of the
APU block is `$FF26`; `$FF51-$FF55` are CGB HDMA registers, not sound.)

**Byte patterns that find the driver** (SM83 opcodes; scan the raw file or the Step 2 `.txt`):

| Pattern | Opcode | Meaning |
|---|---|---|
| `E0 nn` with `nn ∈ $10..$26` | `LDH (a8),A` | write A to APU register `$FFnn` — the classic driver store |
| `E0 nn` with `nn ∈ $30..$3F` | `LDH (a8),A` | write wave RAM (CH3 samples) |
| `EA lo hi` with `hi=$FF` | `LD (a16),A` | direct write to `$FFnn` (rare; same effect) |
| `77` after `LD HL,$FFxx` | `LD (HL),A` | write APU register via HL |

Scan recipe (prints candidates; no assumed output — inspect it yourself):

```powershell
$rom=[IO.File]::ReadAllBytes('out\S1C.gbc')
for($i=0;$i -lt $rom.Length-1;$i++){
  if($rom[$i] -eq 0xE0 -and $rom[$i+1] -ge 0x10 -and $rom[$i+1] -le 0x26){
    $bank=[int]($i/0x4000); $off=$i%0x4000
    '{0:X6}  bank {1:X2} cpu {2:X4}: E0 {3:X2}  (LDH -> FF{3:X2})' -f $i,$bank,(0x4000+$off),$rom[$i+1]
  }
}
```

**How to confirm it is a driver (not a false positive):** `E0 nn` bytes also occur inside data. A
real driver cluster sits in a code region (Step 3: `bank00` is code; graphics banks are mostly
data), is reached from the VBlank vector (`0x48`) or the main loop, and contains the master-control
sequence `NR52=$80` (`E0 26`), `NR51` panning (`E0 25`), `NR50` volume (`E0 24`), plus a timer/loop
that rewrites `NR13/NR14` (period/trigger) every frame.

**Typical driver layout** (hedge: drivers vary; these are the recurring shapes):

- A tick routine called from VBlank/main loop advances a frame counter, then walks the current
  song's event stream.
- **Pointer tables**: arrays of **little-endian 16-bit** addresses; in banked ROMs each entry is
  often prefixed/followed by a **bank byte** — scan for a run of `u16` values that all resolve into
  the same bank or region (`bank×0x4000 + (ptr−0x4000)`, see §10.7). Song tables are indexed by ID
  (the value the game passes to `PlayMusic`/`PlaySFX`-style calls).
- **Song header**: tempo/frame divider, pointers to instrument/envelope tables and to pattern/event
  streams. **Event streams**: packed note/duration/instrument bytes.
- **SFX**: usually short streams of register,value pairs (or triples with a wait count) — they show
  up as dense `FF10-FF26`-shaped data blobs, often stored next to the driver.
- Recognizable engines (if the ROM uses one, decode with that engine's documented format instead of
  guessing): **Famitone2** (Shiru; widely ported, format documented by its author),
  **hUGETracker**'s engine (format documented upstream), **GBDK** sound examples (the engine source
  under `AI\tools\gb-studio\appData\engine\gbvm` is ground truth for our own builds — see §11.3).
  Commercial games are mostly custom drivers: identify them by their constants (frame counts,
  envelope tables) and decode from the register-write code outward.
- Cross-check with symbols: if `out/<base>.sym` exists (Step 2 note), driver and table names may
  already be present (`gbs_rom_symbols`, §11.3).

### Step 9 — Map / level data (extension)

Goal: find tile-map blobs (levels, HUD layouts, text screens) so game-logic data can be studied
alongside graphics.

**Signals** (all heuristics — confirm visually against the Step 3–6 sheets):

- **Tile-index range**: map bytes are tile indices `<` the number of real tiles (raw slot counts
  from Step 2: S1 = 4096, S1C = 65536 — but real maps usually reference a small subset; start with
  `< $40` and raise it if the candidate looks truncated). Code has high entropy; compressed data has
  runs of `$00/$FF`; maps sit in between: mostly in-range bytes with a believable histogram.
- **Width coherence**: a map is a rectangle of width 16/20/32 (or 10 for status bars). Score a
  window at candidate width `w`: for row-major data, byte `[i]` and `[i−w]` (same column, previous
  row) should both be in-range and usually close in value (neighboring tiles in terrain/text).
- **Vertical/runs**: long stretches of the same index (empty floor/sky) and small local deltas are
  typical; code never looks like that for 100+ bytes.
- **CGB attribute maps**: on GBC ROMs a map is often stored as **index/attribute pairs** (low byte =
  tile index, high byte = attributes: bits 0-2 palette, bit 3 VRAM bank, bits 5-6 flips, bit 7
  priority). If plain-index scanning fails, scan only even offsets or stride 2 (see GBC_HARDWARE.md
  for the attribute layout).

Scan recipe (candidate windows; output is for you to inspect — no claimed results):

```powershell
$rom=[IO.File]::ReadAllBytes('out\S1C.gbc'); $N=0x40
foreach($w in 16,20,32){
  for($o=0x4000;$o -lt $rom.Length-256;$o+=0x40){
    $ok=0; $tot=0
    for($i=$w;$i -lt 256;$i++){
      $a=$rom[$o+$i]; $b=$rom[$o+$i-$w]; $tot++
      if($a -lt $N -and $b -lt $N -and [Math]::Abs([int]$a-[int]$b) -le 8){$ok++}
    }
    if($tot -and ($ok/$tot) -ge 0.9){ '{0:X6} w={1} score={2:P0}' -f $o,$w,($ok/$tot) }
  }
}
```

**Validation loop for a candidate:** compute its bank/CPU address (`bank = off/0x4000`), check the
referenced tile indices exist and correspond to visible artwork in the repainted sheets (Step 6),
then look for the map's base address in the disassembly as a little-endian pointer (or in a `.sym`
label). Text screens additionally show printable ASCII/custom-charset runs — S1C's kana tiles
(Step 3 reading) are a good marker for where text data lives.

**Game-logic data in general**: once one pointer table is found, its neighbors usually hold the
other tables (level pointers, enemy stats, text pointers) — they share the same little-endian `u16`
(+ optional bank byte) shape described in Step 8. See §13 for how games structure these at the
source level.

### Known pitfalls (already hit — do not repeat)

- **Write blocked** (viewer/AV holding the PNG): all scripts use `writeRetry` (8 attempts × 400 ms)
  — if it fails, close the viewer and retry.
- **UTF-8 without BOM**: the TXTs read wrong in a PowerShell ANSI console (`â”€`); use
  `Get-Content -Encoding UTF8` or an editor.
- **Rows parameter**: `romstudy` limits by bank range (`end`); do not confuse bytes with rows.
- **REA does NOT disassemble SM83** (providers reject `archive`; enum has no sm83) → see §11.1.
- **The palette is NOT in the tiles**: extracting it from the runtime (Step 5) is the only reliable
  way; heuristics on in-file tables are a fallback, not the rule.
- **Phase 1/2 filter is heuristic**: `tau` documented; rerun with another threshold if needed.
- **APU byte scans (Step 8) produce false positives**: `E0 nn` occurs in data too — always confirm
  candidates against code regions, the VBlank path and the `NR52/NR51/NR50` master sequence before
  treating a cluster as the sound driver.

### Artifact summary (out\)

| Artifact | Command |
|---|---|
| `S1.txt`, `S1C.txt` (per-bank disassembly) | Step 2 |
| `S1_tiles.png`, `S1C_tiles.png` (raw) | Step 2 |
| `*_bankNN_tiles.png` (68, with `BANK nn`) | Step 3 |
| `*_tiles_filtered.png` | Step 3 |
| `*_tiles_p2.png` | Step 4 |
| `*_palette.txt/.json/.png` | Step 5 |
| sheets repainted with the real palette | Step 6 (env) |

Steps 8–9 print their candidates to the console (redirect with `>` if you want to keep them); they
add no files of their own.

---

## 13. Game-logic architecture notes

- **Fixed timestep:** one logic step per VBlank (59.73 Hz, 16.74 ms). Everything — input edges,
  physics, animation counters, sound row advance — runs off the same flag; never run logic twice per
  frame or let it depend on how long it took (use `HALT` pacing from §3.2, not wall-clock time).
- **State machine:** `wGameState` selects title / gameplay / pause / cutscene blocks inside
  `GameLogic`; each state has its own update function and draws into the shadow OAM/tile queues.
- **Entities:** struct-of-arrays pools fit the hardware — `wEntityX:: ds 32`, `wEntityY:: ds 32`,
  `wEntityTile:: ds 32`, `wEntityState:: ds 32`, plus a free-list/alive bitmask; iterate 32 slots per
  frame (cheap on SM83, cache-free by design).
- **Movement:** 8.8 fixed point (or 4.4) — `wEntityX` = integer px, `wEntityXFrac` = subpixel; add a
  signed velocity each frame and carry into the integer byte. No FPU, no multiply: shifts and adds.
- **RNG from `DIV`:** the divider free-runs at 16384 Hz, so reading `rDIV` at the point where frame
  logic happens yields a different byte every frame:

  ```rgbasm
  ; seed once at boot: ldh a,[rDIV] / ld [wRand],a  (mix in rLY for extra entropy)
  CollectEntropy::            ; call once per frame
      ldh a, [rDIV]
      ld b, a
      ld a, [wRand]
      add b                   ; fold the free-running divider into the state
      ld [wRand], a
      ret                     ; feed [wRand] to your PRNG of choice (LCG / xorshift / …)
  ```

- **Frame budget:** 70224 dots ≈ 16.74 ms per frame; VBlank itself gives only 1140 M-cycles. Profile
  with a timer ISR or by reading `rDIV` at the start/end of `GameLogic` and assert it stays below the
  line — otherwise you silently eat the next frame's VBlank.

---

## 14. CGB-specific programming pointers

(Deep detail in GBC_HARDWARE.md; the DMG-shared parts above still apply.)

- **Detect hardware:** `A = $11` at entry ⇒ CGB; header `$0143` bit 7 set ⇒ CGB features allowed.
  CGB-only software should show a "requires Game Boy Color" screen when run on DMG (manual Ch. 5 §4).
- **Double speed:** `KEY1` (`$FF4D`) — check bit 7 (current speed), set bit 0, then execute `STOP`
  with `P1 = $30` and interrupts disabled; the switch takes ~16 ms (→ double) / ~32 ms (→ normal).
  DIV and TIMA double their rates in double-speed; the PPU/APU dot rate does not. Never `STOP` for
  standby while `KEY1` bit 0 is set (the manual forbids it — the switch and standby would collide).

  ```rgbasm
  ; switch speed (manual Ch. 1 §2.6.2 example)
      ld hl, rKEY1           ; $FF4D
      bit 7, [hl]            ; already at the requested speed?
      jr nz, .done
      set 0, [hl]            ; request the switch
      xor a
      ldh [rIF], a           ; no interrupts may fire across the STOP
      ldh [rIE], a
      ld a, $30
      ldh [rJOYP], a         ; P1 = $30 (both rows deselected), required during STOP
      stop                   ; switch happens here; execution resumes automatically
  .done
  ```
- **Banking:** `VBK` (`$FF4F`) selects VRAM bank 0/1 (attributes live in bank 1); `SVBK` (`$FF70`)
  selects WRAM bank 1-7 for `$D000-$DFFF` (0 written = bank 1). Switch banks only while you hold the
  right VRAM/WRAM context, and switch back.
- **HDMA (`$FF51-$FF55`):** 16-byte units from ROM/WRAM to VRAM. *HBlank DMA* (bit 7 = 1): start with
  LCD on and STAT mode ≠ 00, 1–128 lines, 16 bytes per HBlank; **do not `HALT` while it runs**.
  *General-purpose DMA* (bit 7 = 0): 16–2048 bytes at once, with LCD off or during VBlank, must not
  overlap modes 2/3; the CPU is halted for the duration. The manual's rules are Appendix 1 §2.4.8/§2.4.9.
- **CRAM palettes:** write index (`BCPS`/`OCPS`, `$FF68`/`$FF6A`, bit 7 = auto-increment) then data
  (`BCPD`/`OCPD`); CRAM is locked only during mode 3, so VBlank (or HBlank) writes are the safe path.
  8 BG + 8 OBJ palettes × 4 colors × 15-bit BGR (`0bbbbbgggggrrrrr`).
- **Attribute map:** CGB tile maps have a second byte per cell (VRAM bank 1): palette 0-7, bank,
  X/Y flip, BG priority. The manual insists: **transfer attributes before/with the tile indices**
  (and re-send the tile data from the same address even if only attributes change).
- **DMG-compat mode:** with `$0143 = $80`, the CGB colorizes via `BGP/OBP0/OBP1` into palette 0/1 —
  a dual-mode game keeps using those three registers plus the attribute palette bits (manual Ch. 5 §6).
- **SGB layer:** Super Game Boy enhancements (color attributes, borders, multiplayer, SNES sound) are
  a separate, additive protocol on the same ROM — see [SGB_PROGRAMMING.md](SGB_PROGRAMMING.md)
  (detection, commands) and [SGB_HARDWARE.md](SGB_HARDWARE.md).

---

## 15. SM83 instruction set reference (manual Ch. 4 / App. 2)

Compact opcode-level reference for disassembly: **501 valid forms** = 245 base + 256 `CB`
(GB_HARDWARE.md §2.2). Counts in **M-cycles** (manual `CYCL` column). Stack and immediate
words are little-endian.

### 15.1 Operand fields

| Field | Encoding |
|---|---|
| `r` / `s` (8-bit) | `000`=B `001`=C `010`=D `011`=E `100`=H `101`=L `110`=(HL) `111`=A |
| `rp` (16-bit) | `00`=BC `01`=DE `10`=HL `11`=SP (`PUSH`/`POP`: `11`=AF) |
| `cc` (condition) | `00`=NZ `01`=Z `10`=NC `11`=C |
| `b` | bit number 0-7 (CB prefix) |
| `n` / `nn` / `e` | imm8 / imm16 / signed imm8 (−128…+127) |

Assembler notes (manual Ch. 4 §2.1): the LDH mnemonics are written with a 16-bit address
(`LD A,(FF34)` / `LD (FF34),A`) but only the low byte is encoded (`F0 n` / `E0 n`); rgbds
uses `ldh a,[$ff34]`. `(HL+)`/`(HL-)` = `(HLI)`/`(HLD)`. `LDHL SP,e` (`F8`) = `ld hl,sp+e`.

### 15.2 Base opcode map (245 valid; `—` = illegal)

Regular blocks:

- `40-BF`: `LD r,r'` = `01 ddd sss` (**`76h` = HALT**, not `LD (HL),(HL)`).
- `80-BF`: `ALU A,s` = `10 fff sss` — `fff`: `000` ADD, `001` ADC, `010` SUB, `011` SBC,
  `100` AND, `101` XOR, `110` OR, `111` CP.
- `00 rrr 100` = `INC r`, `00 rrr 101` = `DEC r`, `00 rrr 110` = `LD r,n`;
  `11 fff 110` = `ALU A,n`, `11 fff 111` = `RST n×8`.

| | +0 | +1 | +2 | +3 | +4 | +5 | +6 | +7 | +8 | +9 | +A | +B | +C | +D | +E | +F |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **00** | NOP | LD BC,nn | LD (BC),A | INC BC | INC B | DEC B | LD B,n | RLCA | LD (nn),SP | ADD HL,BC | LD A,(BC) | DEC BC | INC C | DEC C | LD C,n | RRCA |
| **10** | STOP | LD DE,nn | LD (DE),A | INC DE | INC D | DEC D | LD D,n | RLA | JR e | ADD HL,DE | LD A,(DE) | DEC DE | INC E | DEC E | LD E,n | RRA |
| **20** | JR NZ,e | LD HL,nn | LD (HL+),A | INC HL | INC H | DEC H | LD H,n | DAA | JR Z,e | ADD HL,HL | LD A,(HL+) | DEC HL | INC L | DEC L | LD L,n | CPL |
| **30** | JR NC,e | LD SP,nn | LD (HL-),A | INC SP | INC (HL) | DEC (HL) | LD (HL),n | SCF | JR C,e | ADD HL,SP | LD A,(HL-) | DEC SP | INC A | DEC A | LD A,n | CCF |
| **40** | LD B,B | LD B,C | LD B,D | LD B,E | LD B,H | LD B,L | LD B,(HL) | LD B,A | LD C,B | LD C,C | LD C,D | LD C,E | LD C,H | LD C,L | LD C,(HL) | LD C,A |
| **50** | LD D,B | LD D,C | LD D,D | LD D,E | LD D,H | LD D,L | LD D,(HL) | LD D,A | LD E,B | LD E,C | LD E,D | LD E,E | LD E,H | LD E,L | LD E,(HL) | LD E,A |
| **60** | LD H,B | LD H,C | LD H,D | LD H,E | LD H,H | LD H,L | LD H,(HL) | LD H,A | LD L,B | LD L,C | LD L,D | LD L,E | LD L,H | LD L,L | LD L,(HL) | LD L,A |
| **70** | LD (HL),B | LD (HL),C | LD (HL),D | LD (HL),E | LD (HL),H | LD (HL),L | **HALT** | LD (HL),A | LD A,B | LD A,C | LD A,D | LD A,E | LD A,H | LD A,L | LD A,(HL) | LD A,A |
| **80** | ADD A,B | ADD A,C | ADD A,D | ADD A,E | ADD A,H | ADD A,L | ADD A,(HL) | ADD A,A | ADC A,B | ADC A,C | ADC A,D | ADC A,E | ADC A,H | ADC A,L | ADC A,(HL) | ADC A,A |
| **90** | SUB B | SUB C | SUB D | SUB E | SUB H | SUB L | SUB (HL) | SUB A | SBC A,B | SBC A,C | SBC A,D | SBC A,E | SBC A,H | SBC A,L | SBC A,(HL) | SBC A,A |
| **A0** | AND B | AND C | AND D | AND E | AND H | AND L | AND (HL) | AND A | XOR B | XOR C | XOR D | XOR E | XOR H | XOR L | XOR (HL) | XOR A |
| **B0** | OR B | OR C | OR D | OR E | OR H | OR L | OR (HL) | OR A | CP B | CP C | CP D | CP E | CP H | CP L | CP (HL) | CP A |
| **C0** | RET NZ | POP BC | JP NZ,nn | JP nn | CALL NZ,nn | PUSH BC | ADD A,n | RST 00h | RET Z | RET | JP Z,nn | *CB prefix* | CALL Z,nn | CALL nn | ADC A,n | RST 08h |
| **D0** | RET NC | POP DE | JP NC,nn | — | CALL NC,nn | PUSH DE | SUB n | RST 10h | RET C | RETI | JP C,nn | — | CALL C,nn | — | SBC A,n | RST 18h |
| **E0** | LDH (n),A | POP HL | LD (C),A | — | — | PUSH HL | AND n | RST 20h | ADD SP,e | JP HL | LD (nn),A | — | — | — | XOR n | RST 28h |
| **F0** | LDH A,(n) | POP AF | LD A,(C) | DI | — | PUSH AF | OR n | RST 30h | LD HL,SP+e | LD SP,HL | LD A,(nn) | EI | — | — | CP n | RST 38h |

Illegal base opcodes (`D3 DB DD E3 E4 EB EC ED F4 FC FD`) lock the CPU on hardware —
never emit them; a disassembler should flag them.

### 15.3 CB-prefix opcodes (all 256 valid)

| Pattern | Instruction | Pattern | Instruction |
|---|---|---|---|
| `00 000 sss` | RLC s | `01 bbb sss` | BIT b,s |
| `00 001 sss` | RRC s | `10 bbb sss` | RES b,s |
| `00 010 sss` | RL s | `11 bbb sss` | SET b,s |
| `00 011 sss` | RR s | | |
| `00 100 sss` | SLA s | | |
| `00 101 sss` | SRA s | | |
| `00 110 sss` | SWAP s | | |
| `00 111 sss` | SRL s | | |

`sss` = the `r` encoding of §15.1 (including `110` = (HL)).

### 15.4 Flags (manual App. 2)

| Instruction group | Z | N | H | C |
|---|---|---|---|---|
| ADD/ADC A,s | Z | 0 | \* | \* |
| SUB/SBC/CP s | Z | 1 | \* | \* |
| AND s | Z | 0 | 1 | 0 |
| XOR/OR s | Z | 0 | 0 | 0 |
| INC r/(HL) | Z | 0 | \* | — |
| DEC r/(HL) | Z | 1 | \* | — |
| ADD HL,rp | — | 0 | \* | \* |
| ADD SP,e / LD HL,SP+e | 0 | 0 | \* | \* |
| RLCA/RLA/RRCA/RRA | 0 | 0 | 0 | \* |
| CB rotates/shifts (incl. SWAP result) | Z | 0 | 0 | \* |
| SWAP s | Z | 0 | 0 | 0 |
| BIT b,s | Z | 0 | 1 | — |
| RES/SET, all LD/INC/DEC rp, jumps/calls/stack | — | — | — | — |
| DAA | Z | — | — | \* |
| CPL | — | 1 | 1 | — |
| SCF | 0 | 0 | 0 | 1 |
| CCF | 0 | 0 | 0 | ~C |

`\*` = affected by the result; `—` = unchanged.

### 15.5 Cycle counts (M-cycles)

| Instruction | Cycles | Instruction | Cycles |
|---|---|---|---|
| NOP, LD r,r', HALT, DI/EI, rotates (A), DAA/CPL/SCF/CCF | 1 | LD r,n / LD (HL),n | 2 / 3 |
| ALU A,(HL) / ALU A,n | 2 / 2 | INC/DEC r / INC/DEC (HL) | 1 / 3 |
| LD r,(HL), LD (HL),r, LD A,(BC/DE/HL±), LD (C),A, LD A,(C) | 2 | LD (nn),A, LD A,(nn) | 4 |
| LD rp,nn, INC/DEC rp, ADD HL,rp, LD SP,HL | 2 | LD (nn),SP | 5 |
| LD HL,SP+e | 3 | ADD SP,e | 4 |
| CB op on register | 2 | CB op on (HL) (BIT (HL): 3) | 4 |
| JP nn | 4 | JP cc (taken/not) | 4 / 3 |
| JR e | 3 | JR cc (taken/not) | 3 / 2 |
| JP HL | 1 | RST, PUSH | 4 |
| CALL nn | 6 | CALL cc (taken/not) | 6 / 4 |
| RET / RETI | 4 | RET cc (taken/not) | 5 / 2 |
| POP | 3 | STOP (2-byte) | 2 |

Interrupt dispatch (push PC + jump) costs 5 M-cycles (GB_HARDWARE.md §2.3); the `EI`
delay and `HALT` behavior are in GB_HARDWARE.md §2.4.

---

## 16. Pocket Printer protocol (manual Ch. 9)

Serial protocol between the Game Boy and the **Pocket Printer** (DMG-01) on the link
port: GB is master (internal clock, ~8192 bit/s), both sides send **MSB first**
(Ch. 9 §2.1 — note: the *SGB* packet protocol is LSB-first, §2 above). The GB sends
commands/data in packets; the printer answers with a 2-byte status in every packet's
dummy bytes.

### 16.1 Timing (Ch. 9 §2, App. 1 §5)

| Interval | Value |
|---|---|
| Between bytes | 270 µs … 5 ms |
| Between packets | 270 µs … 117 ms |
| Keep-alive `NUL` while connected | every 100 ms |
| Print instruction after motor stop | ≥ 100 ms (else wrong print start position) |

Transfer intervals differ between printer manufacturers — always use these (App. 1 §5.1).

### 16.2 Packet format (GB → printer)

`PA` (preamble `88h 33h`) + 4-byte header + data + 2-byte checksum + 2 dummy bytes:

| Offset | Content |
|---|---|
| 0-1 | Preamble: `88h 33h` |
| 2 | Packet type (`01h` init, `02h` print instruction, `04h` data, `08h` break, `0Fh` NUL) |
| 3 | Compression flag (data packets only: `0` raw, `1` compressed; else `00h`) |
| 4-5 | Data length (little-endian) |
| 6… | Data |
| … | Checksum (LE16 = sum of header + data bytes) |
| … | 2 dummy bytes — the printer returns its **status** in these |

Example (initialization, no data): `88 33 01 00 00 00 01 00 00 00`.

### 16.3 Packet types (Ch. 9 §4)

| Type | Data | Meaning |
|---|---|---|
| `01h` Init/connection | — | Must be sent first; resets/inits the printer (normal answer `81h`,`00h`; `FFh`,`FFh` = not connected) |
| `02h` Print instruction | 4 bytes: b1 = sheets (1-255; 0 = feed only), b2 = feeds (high nibble = before printing `0h-Fh`, low = after; e.g. `13h`), b3 = palette (2 bits per shade, like BGP), b4 = density (`00h-7Fh`, default `40h`; `00` = −25 %, `7F` = +25 %) | Print (or copy mode with sheet count) |
| `04h` Data | up to `0x280` bytes | Print data (9 packets = one 160×144 screen) |
| `04h` Data-end | empty (length 0) | Ends the print data — always required |
| `08h` Break | — | Abort print (stops after the current line) |
| `0Fh` NUL | — | Status poll / keep-alive; check status before printing |

Continuous printing: send 9 data packets + data-end with feeds `00h` in the print
instruction — printing continues seamlessly (feeds = sheets × post-feeds). Fewer than 9
data packets prints only the received lines.

### 16.4 Status (printer → GB, 2 bytes)

Byte 1: `81h` = Pocket Printer (MSB always 1; any other value = different device —
report an error). Byte 2 flags:

| Bit | Name | Meaning |
|---|---|---|
| 7 | LowBat | 1 = battery low (error 01h) |
| 6 | ER2 | 1 = other error (error 04h) |
| 5 | ER1 | 1 = paper jam / abnormal motor (error 03h) |
| 4 | ERO | 1 = packet error (likely a program bug) |
| 3 | Untran | 1 = unprocessed data present |
| 2 | Full | 1 = image buffer full |
| 1 | Busy | 1 = busy, 0 = ready |
| 0 | Sum | 1 = checksum error |

`FF FF` means disconnected/unpowered. On any error: stop communication and tell the user
(manual §3.3). If the feed button is pressed during transfer, the data packet is ignored —
resend it.

### 16.5 Print data and compression (Ch. 9 §8-9)

- Data is **GB character data**: 1 tile = 16 bytes (2 bytes × 8 rows). One packet =
  `0x280` bytes = two tile-rows of 20 tiles (Y band 0 then band 1, tiles X00…X13 each);
  9 packets = the 20×18-tile screen (160×144 dots).
- Compression is per line (20 tiles × 2 rows) and optional (header byte 3 = 1). Control
  codes prefix runs:

| Code | Meaning |
|---|---|
| `00h-7Eh` | next **N+1** bytes are raw (1-127) |
| `7Fh` | next **128** bytes are raw |
| `80h-FFh` | repeat the following byte **code − 7Eh** times (2-129) |

  Example: `FFh 55h` → 129 × `55h`; `83h AAh` → 5 × `AAh`. If compressed data would
  exceed `0x280`, send the packet uncompressed (mixed packets are legal); a truncated
  line at packet level returns a packet error. To stop a print job mid-transfer, send an
  init packet instead of the next data packet.

### 16.6 Print sequence and connection checks

1. `NUL` → check status (`81h`,`00h` = ready) / evaluate connection (`FF FF` = none).
2. `Init` packet.
3. `Print instruction`, then 9 × `Data`, then `Data-end`. Poll `NUL` between sheets.
4. `Break` to abort.

Allowed packets per printer state (Ch. 9 §5): init — just connected/buffer full: OK,
printing/feeding: ignored; print instruction — buffer full: OK, just connected: error;
data/data-end — just connected: OK, buffer full: error; break — only while printing; `NUL`
— always OK. Connection evaluation: after the connection-check packet the GB waits ~100 ms;
120 ms without data = disconnected (print data cleared). If the printer loses the
preamble mid-transfer it resets itself after ~80 ms.

### 16.7 Hardware facts and cautions (Ch. 9 §10-11, App. 1 §5)

- Thermal serial dot printing, left-to-right; 16×160 dots per line; dot pitch
  0.165×0.167 mm; paper feed pitch 2.64 mm (= 1 feed); ≈ 1.1 lines/s; 72.2×139.5×56.0 mm,
  ≈ 190 g without battery.
- Two manufacturers exist — **Seiko** (serial `PS…`) and **Hosiden** (serial `PH…`); debug
  the final game on at least one of each (timings differ).
- Give the user a way to stop long jobs (2-255 sheets); back up the density setting;
  feeds before ≥ 1 and after ≥ 3 (`00h` only for continuous multi-screen images);
  if you modify Nintendo's sample subroutines, keep their timing parameters.

---

## References

- Pan Docs — `https://gbdev.io/pandocs/`: Interrupts, HALT, Accessing VRAM and OAM, OAM DMA Transfer,
  Rendering, STAT, Window, LCDC, Audio Registers / Audio Details, Timer and Divider Registers,
  Joypad Input, Power-Up Sequence, The Cartridge Header, MBC1/2/3/5/6/7, MMM01, HuC1, HuC-3,
  CGB Registers, VDMA.
- GBCTR — *Game Boy: Complete Technical Reference*, Gekkio — `https://gekkio.fi/files/gb-docs/gbctr.pdf`.
- *GAME BOY PROGRAMMING MANUAL Ver 1.1*, DMG-06-4216-001-B (Nintendo, 1999) — extracted text
  `DEV_TEMP/ocr/GB_Programming_Manual_v1.1.txt`: Ch. 4 CPU Instruction Set (pp. 93-124, §15),
  Ch. 5 §3 (power-saving loop), Ch. 8 MBC (pp. 215-233, §10.9), Ch. 9 Pocket Printer
  (pp. 235-252, §16), Ch. 6/7 + App. 1 §4 SGB (see SGB_PROGRAMMING.md), Appendix 1
  Programming Cautions (pp. 253-265), Appendix 2 Register Summaries (pp. 267-283).
- rgbds documentation — `https://rgbds.gbdev.io/` (`rgbasm`/`rgblink`/`rgbfix`, `hardware.inc`).
- GBDK-2020 — `https://github.com/gbdk-2020/gbdk-2020`.
- Test suites: mooneye-gb (`https://github.com/Gekkio/mooneye-gb`), blargg's Game Boy tests.
- REA firmware guide (local): `AI\tools\rea\docs\guides\firmware\game-boy-roms.md` — header
  specification as implemented; upstream issue morluto/rea#5657 (console-image disassembly).
- Verified pipeline session (2026-12-20): all commands and outputs of §12 on `out\S1.gb` /
  `out\S1C.gbc` with the `gbs-mcp` toolchain (per `AGENTS_AI_TOOLS_INSTALL.md`).
- Local: GB_HARDWARE.md (hardware reference), GBC_HARDWARE.md (Color hardware),
  SGB_HARDWARE.md / SGB_PROGRAMMING.md (Super Game Boy layer).
