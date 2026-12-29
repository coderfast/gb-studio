# NES_PROGRAMMING.md — programming, debugging and reverse-engineering guide

> Programming reference for the NES: toolchain and debuggers, ROM structure and init,
> NMI/frame architecture, graphics (nametable/palette/sprite) programming, CHR/sprite-sheet
> extraction, APU/NSF audio programming, input handling, timing pitfalls, and
> disassembly/RE workflows.
> Sources: nesdev.org wiki — *Programming guide* (incl. *Init code*, *Controller reading
> code*, *PPU scrolling*, *Detecting video standard*, *NSF*, *Cycle counting*),
> *NES reference guide* (*CPU*, *PPU registers*, *PPU rendering*, *PPU scrolling*,
> *NMI*, *PPU frame timing*, *APU*, *APU Frame Counter*, *iNES*, mappers,
> *Standard controller*). Sibling documents: `NES_HARDWARE.md`, `GB_HARDWARE.md`,
> `SNES_HARDWARE.md`.

---

## 1. Toolchain and debugging

### 1.1 Assemblers

| Tool | Notes |
|---|---|
| **asm6 / asm6f** | Minimal 2-pass assembler, `.nes` output incl. iNES header in one file; de facto standard for small homebrew and tutorials |
| **ca65 / ld65 (cc65 suite)** | Multi-file projects, segments, `.segment "HEADER"/"CODE"/"RODATA"/"VECTORS"`, link config; best for larger games; produces `.dbg`/`.map` symbol files |
| **nesasm / NESasm** | Older, bank-oriented (`.bank`/`.org`), used by many tutorials (Nerdy Nights) |
| **xa** | Modern, fast, 6502 with `.byte/.word` and macros |
| (C) cc65 | C compiler targeting 6502; slower than asm but used for commercial-style homebrew |

Conventions: vectors emitted at `$FFFA–$FFFF`; PRG banks padded to 16 KiB multiples;
header generated per §6.1 of `NES_HARDWARE.md`.

### 1.2 Emulators with debuggers

| Emulator | Strengths |
|---|---|
| **Mesen** (Mesen2 / Mesen-S) | Strongest NES debugger: PPU viewer (pattern tables, nametables, palettes, OAM/sprite list), APU viewer (per-channel state, oscilloscope), **trace logger** (instruction log with register/PPU/CPU-cycle context), **code logger**, **watchpoints** on CPU/PPU/VRAM/OAM/register access, event viewer (sprite-0/IRQ/vblank markers), debugger scripting (Lua/C#), **reverse step**, memory tools (fill/find/compare), netplay, **headless/libretro cores for CI**, NSF playback |
| **FCEUX** | Long-standing debugger (hex, PPU, name/CHR viewers), **trace logger**, `.nl`/`.lbl` symbol support, Lua scripting; good for quick RE, less cycle-accurate |
| **Nestopia** (UE) | Highly accurate APU/PPU; basic debugger; good for verifying hardware behavior |
| **Nintendulator** | Accuracy-focused, good for hardware-accurate timing checks |
| Others | puNES, higan/ares |

### 1.3 Symbols and CI

- FCEUX exports/reads **`.lbl`** (CPU labels) and **`.nl`** (RAM/ROM name lists); Mesen
  imports these label formats — recover symbols during RE and keep them versioned.
- ca65/ld65 emit `.dbg` files (line↔address mapping) for source-level stepping.
- Headless runs: Mesen's scripting API or libretro core + test ROMs (blargg's
  `cpu_*`, `ppu_*`, `apu_*` suites) give pass/fail output for CI.
- Trace logger output is the primary artifact for documenting a reverse-engineered routine.

---

## 2. ROM structure and initialization

### 2.1 Structure

```
[16-byte iNES/NES 2.0 header] [optional 512-byte trainer] [PRG-ROM …] [CHR-ROM …]
PRG-ROM tail contains vectors: $FFFA NMI, $FFFC RESET, $FFFE IRQ/BRK (file offset
= 16 + trainer + PRG_size − 6)
```

For banked mappers, the vectors must exist in the fixed bank (MMC3: `$E000–$FFFF`;
UxROM: `$C000–$FFFF`; MMC1 mode 3: `$C000–$FFFF`), or be duplicated into every bank.

### 2.2 Reset routine — canonical pattern

The full, wiki-verified sequence is in `NES_HARDWARE.md` §8. Key points and *why*:

1. `SEI` + `CLD` — IRQ off (also protects against a pending mapper IRQ during init);
   decimal off for debugger/source compatibility.
2. `LDX #$40 / STX $4017` — **frame IRQ is enabled at power-up**; disable it here
   (bit 6 = IRQ inhibit). Also `STX $4010` with X=0 to disable DMC IRQ.
3. `LDX #$FF / TXS` — stack at `$01FF`.
4. `STX $2000`/`$2001` with X=0 — NMI and rendering off (Reset does **not** reset the
   PPU on top-loading NES/Famicom, so this is mandatory).
5. `BIT $2002` — clears a possibly-set vblank flag and **resets the `w` latch** so the
   first `$2005/$2006` writes land in the right half.
6. **Wait two vblank flags** (`BIT $2002 / BPL`) — first wait absorbs the PPU warm-up
   (~29658 CPU cycles on front-loaders); clear RAM in between; second wait confirms
   stability.
7. With rendering off: upload CHR-RAM (`$2006` addr, `$2007` data, increment bit per
   row/column), nametables, attributes, then **palettes ending at `$3F00`** (palette-corruption
   workaround: last palette address written must be a `$3F00`-mirror).
8. Set scroll (`BIT $2002` again → `$2005`×2 → `$2000` nametable bits) and **enable NMI
   last** — until then no NMI can interrupt half-written VRAM state.

```asm
; palette upload ending safely at $3F00
    lda #$3F
    sta $2006
    lda #$00
    sta $2006
    ldx #$00
@pal:
    lda palette,x
    sta $2007
    inx
    cpx #$20
    bne @pal
    lda #$3F
    sta $2006
    lda #$00
    sta $2006        ; leave address inside palette mirrors
    sta $2006        ; (common triple-write pattern from commercial games)
```

---

## 3. Main loop and NMI architecture

### 3.1 NMI = frame heartbeat

NMI fires at scanline 241, dot 1 (start of vblank) when `$2000.7` = 1. It is the **only
reliable vblank detection** (polling `$2002.7` can miss the flag due to the set/clear race
and can suppress NMI entirely when read on the exact dot).

Standard responsibilities of the NMI handler:

```asm
nmi:
    pha
    txa
    pha
    tya
    pha

    lda #$00
    sta $2003          ; OAMADDR = 0 (avoids OAM corruption)
    lda #$02
    sta $4014          ; DMA $0200-$02FF → OAM (513/514 cycles)

    ; palette updates (buffered writes) via $2006/$2007, ending at $3F00
    ; VRAM/nametable updates (buffered), max ~64 bytes typical
    lda cam_x
    sta $2005          ; scroll X
    lda cam_y
    sta $2005          ; scroll Y
    lda ppuctrl_val    ; nametable bits + NMI/sprite-size/pattern-table flags
    sta $2000          ; $2005/$2000 LAST — after all $2006 usage

    inc frame_counter  ; heartbeat for the main loop
    ; ... flag "vblank work done" for sprite-0 waiting logic

    pla
    tay
    pla
    tax
    pla
    rti
```

### 3.2 Work split

| In NMI (vblank, ~2273 cycles NTSC) | In main loop (whole frame) |
|---|---|
| OAM DMA | game logic, physics, AI |
| palette + nametable/attribute writes | entity updates, collision |
| scroll registers (last) | building VRAM/OAM *buffers* for next NMI |
| sprite-0 wait + mid-frame split (§3.4) | input read (or read in NMI), state machine |

Rule: **main loop prepares, NMI delivers.** Double-buffered OAM = shadow page at
`$0200` (4 bytes × 64 sprites: Y, tile, attr, X); main loop writes the shadow, NMI DMAs it.

### 3.3 Frame sync patterns

- `wait_nmi: lda frame / cmp frame / beq wait_nmi` (increment in NMI) — simple, but a
  slow frame misses NMIs unless you also latch them; games that must not drift use
  "NMI thread" designs (VRAM update queue drained every NMI).
- `sprite-0 hit` wait gives sub-frame position; `APU frame IRQ` gives a ~60 Hz CPU-side
  heartbeat (drifts 0.166% vs video).

### 3.4 Sprite-0 split (status bar / scroll split) — step by step

Goal: change horizontal scroll (and/or palette) mid-screen at a fixed scanline.

1. **Place sprite 0** at OAM byte 0: `Y = split_row × 8 − 1` (sprite Y is delayed one
   line), tile = any tile with an opaque pixel, X where the overlap must occur; make sure
   the **background under it is opaque** (both pattern bits ≠ 0) or no hit occurs.
2. **In NMI:** do all VRAM/palette updates first, then write the *main-area* scroll:
   `BIT $2002` (reset `w`) → `$2005` X → `$2005` Y → `$2000` nametable bits.
3. **Main loop:** first drain the previous frame's hit (loop on `BIT $2002` / `BVS` until
   bit 6 reads 0 — otherwise you may see last frame's hit), then spin until `$2002.6` = 1.
   Add a timeout (poll vblank flag or check the NMI frame counter) or a lag frame will
   hang the game.
4. **On hit:** immediately rewrite the *split-area* scroll — `BIT $2002` → `$2005`
   (new X) → `$2005` (keep/second Y) → `$2000` (nametable X bit). Horizontal changes
   (`t`→`v` copy at **dot 257** of each line) take effect on the next scanline; **vertical**
   scroll changes only apply at the start of the next frame — so splits are X/nametable-only.
   The writes must finish before dot 257 of the hit scanline: from an early-line hit that
   is ≈250 dots ≈ **84 CPU cycles** of slack (a full scanline is 341 dots ≈ 114 CPU
   cycles) — enough for `BIT` + 3 register writes, not much more.
5. Optional palette swap mid-frame: set `$2006` to `$3F00`, write colors, then restore
   address/scroll — risky (glitch row if late; see §8).

**Why `$2006` mid-frame at all:** `v` is the live scroll during rendering, so writing
`$2006`/`$2005` mid-frame is the only way to move the raster effect; the risks are the
shared `w` latch, palette corruption, and landing writes on the `$2002`/dot-257 races.

---

## 4. Graphics programming

### 4.1 Uploading CHR (CHR-RAM boards)

```asm
    lda #$00
    sta $2006
    sta $2006        ; VRAM address $0000 (pattern table 0)
    ; increment bit ($2000.2) = 0 → +1 across rows
    ldx #$00         ; 256 bytes = 16 tiles
@tile:
    lda chr_data,x
    sta $2007
    inx
    bne @tile
```

For column-wise (8×8 tile strips), set increment = 32 (`$2000` bit 2) and step down rows.
CHR-ROM games skip this entirely; animation is done by swapping banks (mapper) or pattern
tables (`$2000` bits 4-3 as "poor man's CNROM").

### 4.2 Nametable and attribute writes (during vblank)

Address math (base `$2000`, NT0):

```
tile addr   = $2000 + row*32 + col            ; row 0-29, col 0-31
attr addr   = $2000 + $3C0 + (row/4)*8 + (col/4)
attr shift  = ((row AND 3)/2)*4 + ((col AND 3)/2)*2   ; 0,2,4,6 into the byte
```

```asm
; write tile index A at (row=4, col=10) of nametable 0
    lda #$20
    sta $2006
    lda #($80 + 10)   ; 4*32 = $80 → $2080 + 10 = $208A
    sta $2006
    lda tile_index
    sta $2007
```

Attribute update: read-modify-write the byte — `AND #%11111100 / ORA palette` for the
top-left quadrant of the 4×4-tile group, shifting the mask by 2/4/6 for other quadrants.
After any `$2006` use, **re-write `$2005`/`$2000`** (scroll registers share `t`).

Column streaming for horizontal scroll: compute the seam column
`cam_x/8 + 32 (or 31)` mod 64 across the two mirrored nametables and write 1 tile column
(30 bytes) per NMI.

### 4.3 Palettes

- BG: `$3F00` (backdrop) + `$3F01-$3F0F`; sprites: `$3F10-$3F1F` (indices 4-7).
- `$3F10/$3F14/$3F18/$3F1C` are **the same storage** as `$3F00/$3F04/$3F08/$3F0C`.
- Double-buffer palette bytes in RAM; in NMI write only changed entries; end the write
  sequence at `$3F00` (corruption workaround).
- Mid-frame palette writes (palette-change effects) must complete in hblank; still end
  at a `$3F00` mirror and restore `$2006`/`$2005`.

### 4.4 Sprites (OAM)

Byte layout per sprite (4 bytes × 64 at OAM `$00-$FF`, shadow at `$0200`):

| Offset | Field | Notes |
|---|---|---|
| 0 | Y | **top of sprite − 1**; `$EF-$FF` hides off-screen; never shown on line 0 |
| 1 | tile | 8×8: index in pattern table chosen by `$2000.3`; **8×16: bit0 = table half**, tile = `tile & $FE`, bottom tile = +1 |
| 2 | attributes | `VHP 000NN`: bit7 = vertical flip, bit6 = horizontal flip, bit5 = priority (1 = behind BG), bits 4-2 unused (read 0; `AND $E3` masks them), bits1-0 = sprite palette 4-7 |
| 3 | X | `$F9-$FF` puts it off the right edge; left-edge partial visibility impossible (use `$2001` left-column clip) |

8×16 mode: `PPUCTRL.5=1`; the sprite's two tiles are always adjacent across the bank
boundary decided by tile bit 0 (e.g. `$00`→`$0000/$0010` pattern-table 0; `$01`→`$1000/$1010`).

**Flicker rotation** (more than 8 sprites per logical object): each frame, start the OAM
scan at a rotating offset (`(frame / 4) mod n`) so dropped sprites rotate instead of the
same one vanishing — standard commercial technique.

### 4.5 Frame budget reminders

- ≤ ~64 bytes of nametable writes per NMI is the common safe budget; more requires
  hblank writing (split/timed) techniques.
- OAM DMA must be in vblank (or forced blank); PAL: within the first 24 vblank lines.
- Toggle `$2001` only in vblank (mid-screen toggles corrupt a row of OAM / palette).

---

## 5. Sprite sheet / asset extraction from ROMs

### 5.1 CHR data format (2 bpp planar)

Each tile = 16 bytes: bytes 0-7 = plane 0 (color bit 0), bytes 8-15 = plane 1 (color bit 1);
byte `8 + y` sits directly below byte `y` conceptually — plane 1 row y is at offset `8 + y`.

```
pixel(x, y) = ((plane0[y] >> (7-x)) & 1) | (((plane1[y] >> (7-x)) & 1) << 1)
```

Worked example (tile encoding of "½" from the nesdev wiki):

```
plane0 (bytes 0-7):  41 C2 44 48 10 20 40 80
plane1 (bytes 8-15): 01 02 04 08 16 21 42 87

resulting 8x8 pixel indices ('.' = 0 = transparent):

  . 1 . . . . . 3     row0: p0=$41, p1=$01
  1 1 . . . . 3 .     row1: p0=$C2, p1=$02
  . 1 . . . 3 . .     row2: p0=$44, p1=$04
  . 1 . . 3 . . .     row3: p0=$48, p1=$08
  . . . 3 . 2 2 .     row4: p0=$10, p1=$16
  . . 3 . . . . 2     row5: p0=$20, p1=$21
  . 3 . . . . 2 .     row6: p0=$40, p1=$42
  3 . . . . 2 2 2     row7: p0=$80, p1=$87
```

### 5.2 Locating CHR inside a `.nes` file

```
trainer_offset = (flags6 & 0x04) ? 512 : 0
prg_offset     = 16 + trainer_offset
chr_offset     = prg_offset + 16384 * prg_banks      ; header byte 4
chr_size       = 8192 * chr_banks                    ; header byte 5 (0 → CHR-RAM: no data)
```

Dump `[chr_offset, chr_offset + chr_size)` as raw CHR; view as two 16×16-tile grids
(128×128 px each), tile `$00` top-left → `$FF` bottom-right.

### 5.3 Tools

- **Mesen** PPU viewer: live pattern tables + nametables + palettes + OAM list (best for
  "as used" state).
- **FCEUX** tile viewer / PPU debugger; **YY-CHR** (dedicated tile editor, reads raw CHR
  and `.nes`); **NES Screen Tool** (nametable + palette editor, exports for asm6/ca65);
  NEXXT, Tile Layer Pro. NSF/music side: NSFPlay, FamiTracker/0CC-Famitracker.

### 5.4 CHR-RAM games

Pattern data is written at runtime through `$2006/$2007`:

1. Set a watchpoint on **PPU register `$2007` writes** (Mesen: watchpoints support
   register access) and/or log `$2006` address writes.
2. Filter for target addresses in `$0000-$1FFF` and dump bytes as they stream; assemble
   them at their VRAM addresses to reconstruct the CHR image.
3. Alternative: read `$2007` back (with priming read) while forced-blank to dump the
   current pattern tables directly.

### 5.5 Reconstructing "sprites as used"

CHR alone is just tiles. To recover actual sprite sheets:

1. **OAM state** — DMA `$0200` shadow (or read `$2004` during forced blank) → list of
   (Y, tile, attr, X); filter visible ones.
2. **CHR** — decode tile numbers (8×16: pair `tile & $FE` from the bank in bit 0).
3. **Palettes** — read `$3F10-$3F1F` (sprite subpalettes) + `$3F00` backdrop; map color
   indices 1-3 through the sprite's 2-bit palette number.
4. Composite each sprite onto the backdrop → RGBA sprite sheet; the nametable +
   BG palettes give the background sheet the same way.
5. Automatable: Mesen scripting (Lua/C#) can dump OAM+palette+CHR per frame to files.

### 5.6 Palette ↔ graphics relationship

A pixel's final color = pattern index (0-3) → subpalette (BG `$3F00+4n` or sprite
`$3F10+4n`) → 6-bit color. Index 0 is transparent (except as backdrop at `$3F00`).
Recoloring art therefore means editing palette RAM, not CHR — extraction tools must keep
CHR indices and palette tables paired.

---

## 6. Audio programming (APU / NSF)

### 6.1 Minimal direct-register example (pulse 1, A4)

```asm
    lda #$40
    sta $4017        ; 4-step frame counter, IRQ inhibited
    lda #$01
    sta $4015        ; enable pulse 1
    lda #%10011111   ; $4000: duty 50%, length halt off, constant vol, vol=15
    sta $4000
    lda #$00
    sta $4001        ; sweep off
    lda #$FD         ; timer low (t = 253 → f = 1789773/(16*254) ≈ 440.0 Hz)
    sta $4002
    lda #%11000000   ; $4003: length index $18 (192 ticks), timer high 0
    sta $4003        ; also restarts envelope + phase
```

Formulas: pulse/triangle `t = fCPU/(16·f) − 1` (triangle sounds one octave lower);
`fCPU` = 1789773 Hz NTSC / 1662607 Hz PAL; pulse is silent for `t < 8`.

Pulse timer examples (NTSC, floor of the formula):

| Note | f (Hz) | t | Notes |
|---|---|---|---|
| A2 | 110.00 | 1015 (`$3F7`) | |
| A3 | 220.00 | 507 (`$1FB`) | |
| A4 | 440.00 | 253 (`$0FD`) | |
| A5 | 880.00 | 126 (`$07E`) | |
| A6 | 1760.00 | 62 (`$03E`) | |
| A7 | 3520.00 | 30 (`$01E`) | |

### 6.2 Driving the units

- **Length counter:** 5-bit index → table (see `NES_HARDWARE.md` §5.1); loaded by writing
  `$4003/$4007/$400B/$400F` bits 7-3; clocked at ~120 Hz by the frame counter; `$4015`
  read tells you which are still > 0.
- **Envelope:** `$4000/$4004/$400C` `L C VVVV` — constant volume (C=1) or decaying
  envelope (C=0, rate = V, start at 15); loop flag = L.
- **Sweep (`$4001/$4005`):** `EPPP NSSS` — negate mode (pulse 1 uses one's complement,
  pulse 2 two's complement); target period = `t ± (t >> S)`; muting when the target leaves
  11 bits or `t < 8`. Never write `$4003`
  during vibrato (phase reset click) — write only `$4002`.
- **Triangle linear counter (`$4008` `CRRR RRRR` + `$400B` flag):** precise note gating at
  quarter-frame resolution without touching the length counter (use for bass lines).
- **Noise percussion:** `$400C` (volume), `$400E` = period index (higher index = lower
  frequency, table in `NES_HARDWARE.md` §5.1), `$400F` = length load. Metallic/tonal hits
  use mode bit 7 (31/93-step periodic LFSR).
- **DMC samples:** place DPCM-encoded data (1-bit deltas, LSB-first) in PRG at
  `$C000+`; set `$4012 = (addr − $C000) / 64`, `$4013 = (len − 1) / 16`, `$4010` rate+loop,
  then `$4015 = $10`. Remember: each byte fetch steals 1-4 CPU cycles (breaks
  cycle-exact timing) and `$4011` can be written manually for raw PCM or ducking.
- **Sync:** write `$4017 = $80` (5-step) in NMI to resync envelopes to video, or use the
  4-step frame IRQ as the music tick (clear via `$4015` read or `$4017` write with bit 6).

### 6.3 Sound driver architecture

Typical commercial layout:

- **Channels:** pulse 1 = lead, pulse 2 = harmony, triangle = bass, noise = drums,
  DMC = samples. SFX subsystem "steals" a channel with priority rules (SFX > music on
  the pulse channels; restore music register state when SFX releases).
- **Data:** song = sequence of (note, duration) events per channel; instruments = duty,
  volume/envelope params, sweep presets; patterns tracked by row counters.
- **Tick:** NMI (60 Hz) or frame IRQ → driver decrements row timer → at row boundary,
  fetch next event → look up period → write `$4002/$4003` (and envelope/length regs).
- **Period tables:** stored per octave as 16-bit or packed 11-bit values (pulse table
  above; triangle = same ÷2; noise uses 4-bit index table; DMC uses rate index).
- **Tempo:** rows per second = f(NMI ticks); PAL needs different period tables *and*
  row rates (see *Detecting video standard*).
- Well-known drivers: **FamiTone** (Shiru, open source, asm), FamiTracker/0CC-Famitracker
  export engines, Nerdtracker, Gimmick's engine, Mega Man's "sound engine" patterns.

### 6.4 Creating an NSF

1. Rip the driver + song data from the PRG (or write your driver).
2. Emit the 128-byte header (§5.4 of `NES_HARDWARE.md`): load/init/play addresses, song
   counts, play speed (e.g. 16666 µs = 60.002 Hz), bank init bytes if banked.
3. INIT contract: `A` = song (0-based), `X` = 0 NTSC / 1 PAL; must end in `RTS`;
   PLAY called at `1000000/speed` Hz; don't clear `$4017.6` unless using the pseudo-IRQ
   technique.
4. Test in NSFPlay / Mesen / FCEUX; NSFe adds playlist metadata, NSF2 adds IRQ support.

### 6.5 Reverse-engineering existing sound code

- **Find register writes:** search PRG for `STA $4000`-style encodings —
  `8D 00 40`, `8D 01 40`, … `8D 13 40`, or zero-page/indirect writes (`85 xx` where `xx`
  holds `$40xx`); indexed stores into a table of `$4000-$4013` addresses are the classic
  driver idiom (`STA ($xx),Y` with a table of `.word $4000,$4001,…`).
- **Find period/note tables:** look for monotonic sequences of little-endian 16-bit values
  that match `t = f/(16·note) − 1` (e.g. `FD 00` ≈ A440 pulse); noise tables are 16 bytes
  matching the period table above.
- **Find the tick:** the NMI handler (from vector `$FFFA`) or frame-IRQ handler
  (`$FFFE`) will JSR into the driver; trace with Mesen's trace logger / watchpoints on
  `$4000-$4013` writes to see per-frame register traffic.
- **Bank context:** record which PRG bank was active (watch mapper register writes,
  §9.3) when each write pattern occurs.
- NSF rips of commercial games (widely distributed) already encapsulate this — but
  verify load/init/play behavior against the spec in §6.4 before trusting an emulator.

---

## 7. Input handling

Standard read routine: see the ring-counter snippet in `NES_HARDWARE.md` §7.1 (strobe
`$4016` 1→0, read 8 bits, order A, B, Select, Start, Up, Down, Left, Right).

**When:** once per frame — either in NMI (before/after VRAM work) or once in the main loop;
never twice without purpose (turbo pads and the ring counter make that ambiguous).

**Edge detection** (held vs newly pressed):

```asm
    jsr readjoy            ; → buttons = current state
    lda old_buttons
    eor #$FF               ; pressed_this_frame = ~old AND new
    and buttons
    sta new_presses
    lda buttons
    sta old_buttons
```

**DPCM conflict:** on NTSC, a DMC DMA during the pad read can delete a bit → phantom
Right. Solutions (both from nesdev):

1. **Repeated reads:** read, save, read again, compare; re-read until two consecutive
   reads match. Total span between reads must be < fastest DMC period − 4 = **424
   cycles** (so read one controller per attempt; the two-controller-in-one-loop variant
   is too slow — Gimmick! has that bug).
2. **OAM-DMA-based read:** read the pad during the OAM DMA window (DMA clocks the joypad
   identically), making corruption self-consistent; trickier to implement.

Caveats: NMI/IRQ during the sequence can break both methods; third-party pads shift 0s
instead of 1s after 8 bits; official pads return 1s (the `AND #%00000011` in dual-pad
reads is mandatory because upper bits are open bus).

**Four Score:** read 24 bits and match the signature (§7.3 of `NES_HARDWARE.md`);
**Zapper:** check bit 3 (light) / bit 4 (trigger) of `$4016/$4017` during the target's
scanlines.

---

## 8. Timing pitfalls and debugging

| Pitfall | Symptom | Fix |
|---|---|---|
| `$2007` writes while rendering on | VRAM corruption, scroll jumps (v gets clobbered) | Write only in vblank/forced blank; re-set `$2005`/`$2000` after |
| OAM DMA outside vblank/blank | sprite glitches; on 2C02G, `OAMADDR≠0` corrupts first 8 OAM bytes | `STA $2003` with 0 first, DMA in NMI; PAL: first 24 vblank lines |
| Reading `$2002` exactly at set/clear (±1 dot) | vblank flag lost **and NMI suppressed** for that frame | never poll for game sync; use NMI; read `$2002` to reset `w` well before vblank |
| Enabling NMI (`$2000.7`) while vblank flag = 1 | immediate/late NMI, double-handled frames | `BIT $2002` first, then write `$2000` |
| `$2005`/`$2006` share `w` | scroll lost, wrong VRAM address | read `$2002` before a scroll sequence; write scroll **after** all `$2006` traffic |
| `$2006` second write near specific dots | axis becomes `AND` of old/new value (bus conflict) | finish `$2006` sequences in blanking |
| `$2000` write starting on dot 257 (vertical mirroring) | one-line nametable glitch, breaks sprite-0 that line | avoid `$2000` writes at end of game logic; use a software NMI-enable flag instead |
| Sprite-0 conditions not met | split never happens → hang/crash | opaque BG + opaque sprite 0, both layers enabled, no left-clip on x<8, x≠255; poll with timeout |
| Sprite-0 hit from previous frame | split applied one frame early | wait for flag clear, then set |
| Lag frame (main loop > 1 frame) | HUD flicker, missed splits | handle sprite-0 in NMI at least on lag frames; keep main loop under one frame |
| DMC DMA stalls (1-4 cycles) | cycle-exact raster code drifts | account for sample fetches; disable DMC during critical timing; NTSC only |
| OAM DMA alignment | 513 vs 514 cycles | tolerate or align by reading `$2002`/NOP padding when cycle-exact |
| PAL vs NTSC | wrong pitch/tempo/scroll speed; OAM DMA window differs | detect region (cycle count between NMIs, §8 of `NES_HARDWARE.md`), swap tables |
| Emulator vs hardware | old emulators hold `$2002.7` for all of vblank (NESticle-era), don't model overflow/OAM decay | test on Mesen/hardware; don't rely on undefined behavior (overflow flag, palette reads) |

**Debug workflow for a timing bug:** trace logger with PPU event markers (vblank,
sprite-0, scanline) → confirm when the flag actually sets → check the exact instruction
stream in the window → measure cycles (Mesen shows cycle counts per instruction).

---

## 9. Disassembly / reverse-engineering workflow

### 9.1 Starting points

1. **Vectors:** bytes at file offset `PRG_end − 6` give NMI/RESET/IRQ handlers → the NMI
   handler is the frame heartbeat and usually the best first routine to map.
2. **Header:** PRG/CHR sizes, mapper number → banking model (§9.3).
3. Load into Mesen (or a disassembler: **da65**, **dis6502**, FCEUX's debugger,
   Mesen's "disassembly view") with iNES support.

### 9.2 Flow-based vs linear disassembly

- **Linear sweep** decodes everything sequentially — corrupts on embedded data (level
  tables, CHR-ish blobs, period tables) and in banked regions.
- **Flow-based (recursive traversal):** start from vectors, follow `JSR`/`RTS`,
  `JMP abs`, branches, and interrupt entries; mark reachable bytes as code. This is the
  correct primary method; use linear sweep only to audit leftovers.
- **Hard cases:**
  - `JMP ($xxxx)` **indirect jump tables**: locate the table (a run of `.word` addresses
    pointing into code), emit one label per entry; state-machine dispatchers (`LDA state /
    ASL / TAX / JMP table,X`) are the classic signature.
  - **Computed returns / RTS trick**: `PLA PLA RTS` or modified return addresses — track
    the pushed values.
  - `BRK` used as a syscall: the IRQ vector leads to a dispatcher reading the pushed PC.
  - Bank-switched code: disassemble each bank separately (see §9.3).

### 9.3 Bank tracking for mappers

| Mapper | Signature in code | Bank model for disassembly |
|---|---|---|
| UxROM (2) | `LDA #n / STA $8000` (watch bus conflicts) | n → `$8000-$BFFF`; `$C000-$FFFF` always last bank |
| MMC1 (1) | 5 successive `STA $8000-$FFFF` with `LSR` between (serial) | decode control register to know 32 KiB vs 16 KiB mode |
| MMC3 (4) | `LDA #reg / STA $8000` + `LDA #bank / STA $8001` pairs | R6/R7 → PRG 8 KiB windows; bit 6 of `$8000` value swaps `$8000/$C000`; track A12 IRQ setup (`$C000-$E001`) |
| AxROM (7) | single `STA $8000` with bank + screen bit | 32 KiB banks; **all** of `$8000-$FFFF` moves (vectors duplicated per bank) |
| MMC5 (5) | registers at `$51xx` | multiple PRG/CHR modes; track `$5100/$5101` |

Log mapper writes (watchpoint) while stepping to keep a bank timeline.

### 9.4 Identifying data vs code

- **Note/period tables:** monotonic 16-bit sequences matching the formulas (§6.1);
  noise/DMC rate tables match published constants exactly (good checksum anchors).
- **Level data:** long runs of small values, often column-based RLE (see §10), usually
  referenced by pointer tables (`LDA ptr-lo,X / STA $2006`-style address setup).
- **CHR blobs in PRG:** 16-byte structures whose decoded pixels look like tiles —
  compare against the CHR section of the file.
- Heuristics: bytes referenced by `LDA abs,X` after an address loaded into `$2006` are
  nametable data; code has balanced branches and plausible opcode density.

### 9.5 Dynamic RE (best tooling: Mesen)

1. **Watchpoints** on the address/register of interest (e.g. write to `$2000`,
   read of `$4016`) → breaks with full call context (the NMI/main-loop caller tells you
   the phase of the frame).
2. **Trace logger** filtered to the handler's address range → exact cycle timing per
   instruction, PPU dot/scanline annotations.
3. **Event viewer** → when sprite-0/IRQ/vblank occurred across frames.
4. **Code logger** → log every executed address to a file, then reconstruct CFGs and
   detect unreachable data.
5. **Reverse step** → inspect state before a bad write.
6. Export findings to `.lbl`/`.nl` labels so the next session (or a teammate's) starts
   with symbols; commit them next to the ROM hash.

### 9.6 Symbol recovery

- FCEUX `.lbl` (CPU addresses) and `.nl` (RAM names + ROM offsets) are the interchange
  formats; ca65 `.dbg` maps lines↔addresses for source builds; NSF labels come from the
  tracker project (FamiTracker `.ftm` → exported NSF keeps row/track metadata).
- Cross-check recovered constants against known tables (length counter, noise periods) —
  exact matches confirm the routine's identity quickly.

---

## 10. Game-logic architecture notes

- **Fixed 60 Hz timestep (NTSC):** NMI increments `frame_counter`; gameplay logic runs
  once per frame regardless of work done (lag = logic delayed, not sped up). PAL ports
  either run logic at 50 Hz (plays slower), keep 60 Hz logic (plays faster), or skip one
  logic update every 6th frame as a 50/60 hybrid.
- **2 KiB RAM budget** (typical allocation):

| Region | Use |
|---|---|
| `$0000-$00FF` | zero page: hot variables (joypad state, pointers, scroll cam) — accessed with shorter/faster opcodes |
| `$0100-$01FF` | stack (grows from `$01FF`) |
| `$0200-$02FF` | OAM shadow buffer (DMA source) |
| `$0300-$04FF` | entity pools: e.g. 32 objects × 16 bytes (pos, vel, state, timers, animation) |
| `$0500-$06FF` | level/RNG/collision scratch, double buffers |
| `$0700-$07FF` | driver/music state, frame flags |

- **State machines:** top-level `game_state` (title → menu → gameplay → pause →
  game-over) dispatched through a jump table (`JMP table,X`); entities have per-object
  `state` bytes with small handlers.
- **Level data:** column/row-based RLE is the norm (byte = run length + tile/attr),
  decompressed into the nametable seam as the camera moves; attribute tables stored
  separately as 64-byte blocks or 4-bit nibbles per 16×16 quadrant. Pointer tables index
  level headers → column pointers → RLE streams.
- **RNG:** cheap XOR of `frame_counter` (plus previous state) per read; better: 15/16-bit
  LFSR (same structure as the APU noise channel) seeded once; some games mix in controller
  bits or `$2002` open-bus bits at the title screen for entropy.
- **Pause:** stop main-loop logic but keep NMI running (VRAM/OAM maintenance), optionally
  silence APU via `$4015`/length counters, and disable sprite-0-dependent splits.

---

## References

- nesdev.org wiki — *Programming guide*: `https://www.nesdev.org/wiki/Programming_guide`
  (incl. *Init code*, *Controller reading code*, *PPU scrolling*, *Detecting video
  standard*, *Cycle counting*, *Tools*, *Nerdy Nights*)
- nesdev.org wiki — *NES reference guide*: `https://www.nesdev.org/wiki/NES_reference_guide`
- nesdev.org wiki — *CPU*, *CPU memory map*, *CPU interrupts*, *NMI*, *PPU registers*,
  *PPU rendering*, *PPU scrolling*, *PPU frame timing*, *PPU OAM*, *PPU sprite evaluation*,
  *PPU pattern tables*, *PPU palettes*, *Nametables*
- nesdev.org wiki — *APU*, *APU Frame Counter*, *APU Noise*, *APU DMC*, *APU Mixer*,
  *APU Length Counter*, *APU Sweep*
- nesdev.org wiki — *iNES*, *NES 2.0*, *NROM*, *MMC1*, *UxROM*, *CNROM*, *MMC3*,
  *MMC5*, *VRC6*, *Standard controller*, *Four Score*, *Zapper*, *NSF*
- Tools: Mesen (debugger/scripting docs), FCEUX, Nestopia, Nintendulator, asm6, cc65/ca65,
  nesasm, YY-CHR, NES Screen Tool, NSFPlay, FamiTracker / 0CC-Famitracker
