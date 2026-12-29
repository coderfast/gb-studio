# SNES_PROGRAMMING.md — Super Nintendo: programming, debugging and reverse engineering

> Practical programming reference for the SNES (65C816 + SPC700): ROM structure, init code,
> VBlank architecture, graphics/sound upload routines, asset extraction, debugging and
> disassembly workflows. Register-level detail with short assembly snippets (65C816 and SPC700).
> Sources: the official **Nintendo "SNES Development Manual"** (Book I — programming cautions,
> register clear, system flowchart, PPU/CPU registers, sound programming cautions, Appendix A-D;
> Book II — accessories and coprocessors), the **snes.nesdev.org** wiki (timing, DMA, controllers,
> tiles, palettes, ROM header, BRR, S-SMP), and the WDC **W65C816S datasheet** (vectors, cycles).
> Companion hardware reference: `SNES_HARDWARE.md`. NES equivalents: `NES_HARDWARE.md`,
> `NES_PROGRAMMING.md`. Coprocessor programming (SA-1/GSU/DSP-1): `SNES_COPROCESSORS.md`;
> full 65C816/SPC700/GSU command sets: `SNES_INSTRUCTION_SETS.md`.

---

## 1. Toolchain and debugging

### 1.1 Assemblers / builders

| Tool | Notes |
|---|---|
| **asar** | de-facto standard for homebrew & hacks; 65C816 + SA-1/GSU dialects, `arch`/`math` directives, auto-fix checksum (`--fix-checksum=all`), emits symbol data |
| **wla-dx** | cross-assembler with `.sym` symbol output, good for CI builds |
| **ca65/ld65** | cc65 suite (6502/65C816 assembler/linker); `.dbg`/`.map` outputs, structured segments |
| **bass** | byuu's assembler (used for bsnes test ROMs), minimalistic |
| SNES-era dev kits (I.S. assembler, etc.) | seen in the manual's listings (`MEM16/IDX8` directives) |

Build output: raw ROM image (`.sfc`/`.smc`). If the file has a 512-byte copier header (`.smc`),
strip it first — all tools/emulators expect headerless images (or consistent512-byte padding).

### 1.2 Emulators with real debuggers

| Emulator | Debug capabilities |
|---|---|
| **Mesen-S** (Mesen2 SNES core) | breakpoints on CPU/PPU address + conditions, PPU tile/palette/OAM viewers, event viewer (scanline timing), trace logger with call stack, debugger scripting |
| **bsnes-plus / higan debug builds** | full register-level debugger, VRAM/OAM/CG-RAM viewers, disassembly with symbol labels, tracing |
| **no$sns** | classic windows debugger: live register view, breakpoints, SPC700/APU debugger, memory viewer, trace logs — best-in-class for sound RE |
| **snes9x** (debug builds) | instruction trace to file, memory watch, symbol support (`.sym`) |

Symbol/debug data: asar and wla-dx can emit symbol files understood by their paired debuggers;
ld65 emits `.dbg` JSON; no$sns uses `.mlb` memory-label files. Load them so the disassembler shows
labels (`Reset`, `NMI`, `UploadTiles`, …).

### 1.3 Headless tracing

- Use the emulator's trace logger (Mesen-S: Trace Logger window; no$sns: log to file) to dump a
  disassembly of a region while stepping through boot or a sound-driver call.
- For scripted analysis, bsnes-plus/Mesen-S support scripting (Lua) to log writes to `$21xx`/`$43xx`
  — the standard way to find VRAM upload routines and HDMA tables in unknown ROMs (§9).

---

## 2. ROM structure and initialization

### 2.1 Header parsing from a `.sfc` (pseudo-code)

```text
mode = rom[map_mode_offset] & 0x0F        # 0=LoROM 1=HiROM 5=ExHiROM (see SNES_HARDWARE §4)
if mode == 0: base = 0x7FC0               # LoROM
elif mode == 1: base = 0xFFC0             # HiROM
elif mode == 5: base = 0x40FFC0           # ExHiROM
title      = rom[base : base+21]
map_mode   = rom[base+0x15]               # $FFD5: 001s mmmm (bit4 s = fast)
chipset    = rom[base+0x16]               # $FFD6
rom_size   = 1 << rom[base+0x17] KiB      # $FFD7
sram_size  = 1 << rom[base+0x18] KiB      # $FFD8
region     = rom[base+0x19]               # $FFD9 (00=JP, 01=NA, 02=EU)
checksum   = LE16 rom[base+0x1E]          # $FFDE
complement = LE16 rom[base+0x1C]          # $FFDC  (must be checksum ^ 0xFFFF)
reset_vec  = LE16 rom[base+0x3C]          # $FFFC (emulation RESET)
```

Checksum fix: pad ROM to the declared power-of-two size (duplicating a smaller trailing block if
the file is "power of two + half power of two"), zero the stored checksum/complement first, sum
all bytes into 16-bit, store sum at `$FFDE`, `sum ^ $FFFF` at `$FFDC` (algorithm:
`SNES_HARDWARE.md` §4.3).

### 2.2 Vectors and reset pattern

Vectors live at CPU `$FFE0-$FFFF` (file offset = header base + `$20`).
Minimum viable init (development manual cautions #14/#15 + register clear ch. 26):

```asm
; ---- assembler directives (header/vectors per §2.1) ----
arch snes65816
lorom
Reset:
    sei                 ; mask IRQ
    clc
    xce                 ; leave emulation mode -> native 65C816
    rep #$30            ; A/X/Y 16-bit
    ldx #$1FFF
    txs                 ; stack at $00:1FFF (WRAM mirror; SH forced $01 in emulation)
    lda #$0000
    tcd                 ; direct page = 0

    ; --- register clear (manual ch. 26, abbreviated) ---
    sep #$20            ; A 8-bit
    lda #$8F : sta $2100        ; forced blank, brightness $F
    stz $2101 : stz $2105 : stz $2106
    ; ... zero $2107-$2114 scroll/map regs, $2121-$2133 ...
    lda #$80 : sta $2115        ; VMAIN: increment after $2119, +1 word
    lda #$30 : sta $2130        ; CGWSEL: main always on, sub off
    lda #$E0 : sta $2132        ; fixed color = black (BGR all selected, value 0)
    stz $4200                  ; NMI/IRQ/joy off
    lda #$FF : sta $4201        ; I/O port default

    ; --- clear WRAM $7E0000-$7FFFFF (A is 8-bit, X 16-bit) ---
    rep #$10
    ldx #$0000
@clr7E:
    stz $7E0000,x               ; 1 byte per pass (M=0 would do 2)
    inx
    bne @clr7E                  ; 65536 passes = whole bank $7E
    ldx #$0000
@clr7F:
    stz $7F0000,x
    inx
    bne @clr7F                  ; bank $7F

    ; --- install vectors (16-bit A, long addressing: DBR not guaranteed) ---
    rep #$20
    lda #NMI : sta $00FFEA      ; native NMI vector
    lda #IRQ : sta $00FFEE      ; native IRQ vector
    sep #$20
    ; $FFFC (reset) already points at Reset

    jsl UploadInitialGfx        ; VRAM/CGRAM/OAM while forced blank is ON

    lda #$81 : sta $4200        ; NMI on + auto joypad read
MainLoop:
    ; game logic here, synchronized by NMI flag
    bra MainLoop

NMI:
    ; ack + upload pending data (see §3)
    lda $4210                  ; ack NMI
    rti
IRQ:
    lda $4211                  ; ack timer IRQ - MANDATORY
    rti
```

Key rules:

- **Power-on WRAM is garbage** (manual caution #9) — always clear what you use.
- Write all PPU uploads **while forced blank is on** (or inside VBlank); release blank only in
  VBlank (caution: clearing forced blank mid-frame glitches the next lines).
- `$2115 = $80` is the canonical VMAIN default (increment on `$2119`, +1 word).

### 2.3 Recommended register-clear values (manual ch. 26)

Register state at power-on is unstable, so clear before use. The manual's full initial-settings
table (verified against the OCR):

| Register(s) | Value | Why |
|---|---|---|
| `$2100` | `$8F` | forced blank + max brightness |
| `$2101-$210C`, `$211A`, `$2121`, `$2123-$212B` | `$00` | OBJ/BG/mode-7/window off |
| `$210D-$2114` | `$00 $00` each (write twice) | scroll/matrix latches |
| `$2115` | `$80` | VRAM increment on high byte |
| `$211B`/`$211E` | `$00 $01` each (= `$0100`) | mode-7 identity matrix |
| `$211C/$211D`, `$211F/$2120` | `$00 $00` | matrix/center zero |
| `$2122` | (write CG data) | init CGRAM port |
| `$212C-$212F` | `$00` | no layers on main/sub |
| `$2130` | `$30` | main always on, sub never |
| `$2131` | `$00` | color math off |
| `$2132` | `$E0` | fixed color = black (BGR selected, value 0) |
| `$2133` | `$00` | no interlace/overscan/EXTBG |
| `$4200-$420D` | `$00` | NMI/IRQ/DMA/HDMA/fast-ROM off |
| `$4201` | `$FF` | I/O port inputs |

Then clear WRAM (`$7E0000-$7FFFFF`), install vectors, and upload initial VRAM/CGRAM/OAM while
forced blank is on (§2.2).

### 2.4 Programming cautions (manual ch. 24/25 — practical view)

- **Write-twice latches** (`$210D-$2114`, `$211B-$2120`, caution #1): if you lose track of the
  low/high phase (e.g. after an interrupt), recover by re-setting the port address (OAM/CGRAM/
  VRAM) or by rewriting the low byte before the high byte. For H/V counter reads, read `$213F`
  first — it resets the low→high order. Never let NMI/IRQ/HDMA fire between the two writes.
- **Access windows** (caution #2): VRAM writes need forced blank or VBlank; OAM/CGRAM allow
  HBlank too; `$21xx`/`$40xx`/`$42xx` writes outside blanking may glitch the current picture.
- **VRAM reads** (caution #5): the first read after setting `$2116/$2117` is a dummy — read and
  discard it before the real data.
- **Critical inputs** (caution #12): for erase/reset commands validate all 16 bits including the
  signature; the standard soft-reset combo Start+Select+L+R must read exactly `$3030` (nothing
  else pressed, signature `0000`) — unplug noise can forge button data.
- **Overscan** (caution #13): keep vital sprites/HUD ≥ 2 characters (16 px) inside the screen
  edges; TV overscan eats margins.
- **Fast-ROM vectors** (caution #15): every vector handler should `JMP` into bank ≥ `$80`
  (dummy jump) so PBR matches fast ROM.
- **Stale pad data** (caution #16): after re-enabling auto-read, some licensed pads replay the
  last buttons for ~3 fields (50 ms) — use edge detection (§7) or ignore input for 3 fields.
- **Documented problems** (ch. 25): general DMA finishing in the first 2.24 µs of HBlank while
  HDMA runs can hang early CPUs (do DMA in VBlank / with HDMA off — §8); OBJ 0 of 16×16+ size at
  X 0-255 with off-screen-left OBJs can false-trigger the time-over flag on early PPUs.

---

## 3. Main loop and VBlank (NMI) architecture

### 3.1 The frame contract

```
visible frame (lines 1..224)          VBlank (225..261)
+---------------------------+  +----------------------------+
| game logic runs here      |  | NMI: upload shadow VRAM/   |
| (must finish before 225)  |-->| CGRAM/OAM via DMA, copy    |
|                           |  | joypad, flip frame flags    |
+---------------------------+  +----------------------------+
```

- Game logic must complete **before line 225**; if it overruns into VBlank the NMI still fires
  (it preempts), uploads late, and the frame tears — check `$4212` bit7 or a NMI-done flag.
- Everything the PPU reads (tilemaps, tiles, palettes, OAM, scroll) is prepared in **shadow
  buffers in WRAM** during the frame, then blasted in VBlank.

### 3.2 Shadow OAM → OAM DMA (the canonical sprite upload)

OAM (544 bytes) is written through `$2104` (2 writes per word, only in blanking) — far too slow
for the CPU. Instead: build 544 bytes in WRAM, DMA them with channel 0:

```asm
; shadow_oam = $7E0200 (544 bytes)
    lda #$00 : sta $4300        ; DMAP0: direction A->B, pattern 2 (2 bytes -> same B addr)
    lda #$04 : sta $4301        ; BBAD0 = $2104 (OAM data)
    lda #<shadow_oam : sta $4302
    lda #>shadow_oam : sta $4303
    lda #.bank(shadow_oam) : sta $4304
    lda #<544 : sta $4305
    lda #>544 : sta $4306
    lda #$01 : sta $420B        ; start channel 0 (CPU stalls ~544*8+setup master clocks)
```

OAM address (`$2102/$2103`) auto-resets each VBlank, so just DMA the whole table. The 32-byte
high table (X MSB + size) sits **after** the 512 bytes of entries (offset 512-543) — keep your
shadow struct identical to the hardware layout (§5.7 of the hardware doc) or pack it.

### 3.3 VRAM/CGRAM uploads in VBlank

Budget: ≈6.1 KiB of DMA per NTSC VBlank (224-line) without forced blank; more with forced blank
(then the whole frame is blank — used for screen transitions). CGRAM:

```asm
    stz $2121                  ; CGADD = color 0
    lda #$00 : sta $4300        ; pattern 2: 2 writes to same address ($2122 low,high)
    lda #$22 : sta $4301
    ; A1T = palette_data, DAS = byte count
    lda #$01 : sta $420B
```

VRAM: pattern 1 (`$4300 = $01`), `BBAD = $18` (writes `$2118/$2119` alternately), with
`$2115 = $80` set beforehand.

### 3.4 Why mid-frame writes need HDMA or IRQ

Scroll registers are write-twice latches; palette/brightness changes mid-frame are only visible
if done during HBlank (a few dots wide) — impossible to time reliably from the main loop. Use:

- **HDMA** (§7 of hardware doc): rewrites registers automatically at line starts — the standard
  raster-split tool (status bars, per-line scroll, fades).
- **H/V-timer IRQ** (`$4207-$420A`): for one-off mid-frame changes (mode switches, mode-7
  parameter updates).
- Never write `$210D-$2114`, `$211B-$2120` twice with an interrupt between the two bytes —
  the shared latch corrupts (manual caution #1).

### 3.5 Long-frame safety

If logic overruns: detect with `$4212` bit7 or NMI counter mismatch, skip uploads (or double the
VBlank by forcing blank for a frame). Copy `$4218-$421F` into RAM **at NMI start** so logic reads
a stable snapshot (manual sample code, §7).

---

## 4. Graphics programming

### 4.1 VRAM addressing setup

```asm
    lda #$80 : sta $2115       ; increment after $2119, step +1 word
    lda #<vram_dst : sta $2116
    lda #>vram_dst : sta $2117  ; word address
    ; then either CPU writes ($2118/$2119) or DMA pattern 1 to $2118
```

`$2115` bits: 7 = inc on high byte; 3-2 = address translation ("full graphic": 01 = 2bpp,
10 = 4bpp, 11 = 8bpp linearization — rotates low address bits so bitmap rows land linearly);
1-0 = step (00 = +1, 01 = +32, 1x = +128 words).

### 4.2 Uploading 4bpp tile data (SNES bitplane layout)

One 8×8 4bpp tile = **32 bytes = 16 words** (two 16-byte halves; each row is one word per half,
low byte = first plane of that half):

```
byte  0: p0 row0   byte  1: p1 row0   byte  2: p0 row1   byte  3: p1 row1  ... byte 15: p1 row7
byte 16: p2 row0   byte 17: p3 row0   byte 18: p2 row1   byte 19: p3 row1  ... byte 31: p3 row7

pixel color = b3<<3 | b2<<2 | b1<<1 | b0     (0 = transparent)
row y -> bytes 2y, 2y+1 (planes 0/1) and 16+2y, 17+2y (planes 2/3)
```

Because `$2118` = low byte and `$2119` = high byte of each VRAM word and VMAIN=`$80`
(increment after `$2119`), a linear 32-byte DMA (pattern 1) writes the tile exactly as stored —
no CPU-side swizzling needed. In a 16-tile-wide VRAM layout, a 16×16 sprite = tiles `n`, `n+1`,
`n+16`, `n+17`.

### 4.3 Tilemap entries

16-bit little-endian: bits `15 V-flip | 14 H-flip | 13 priority | 12-10 palette (0-7) |
9-0 tile (0-1023)`:

```asm
    ; word = (vflip<<15)|(hflip<<14)|(prio<<13)|(pal<<10)|tile
    ; example: tile $123, palette 2, priority 1, no flip -> $2000|$0800|$0123 = $2923
    lda #$2923 : sta (map_ptr),y
```

Base addresses: `BGnSC` (`$2107-$210A`) = word base `AAAAAA<<10` + size bits; CHR base
`$210B/$210C` nibbles `NNNN<<12` words.

### 4.4 CGRAM palette writes

```asm
    stz $2121
    lda color_lo : sta $2122   ; 0bbbbbggggggrrrrr low byte first
    lda color_hi : sta $2122   ; address auto-increments after high byte
```

Fades: either rewrite the whole palette each frame with precomputed ramps, or simply ramp
**`$2100` brightness 0-15** (cheap global fade; note the 1-chip gradual-brightness erratum —
re-enable with `$8F`, not `$80`, if you toggled blank mid-frame).

### 4.5 Sprite animation with shadow OAM

```asm
; per entity, in main loop:
    lda entity_x : sta shadow_oam+0,x      ; X low
    lda entity_y : sta shadow_oam+1,x      ; Y
    lda entity_tile : sta shadow_oam+2,x   ; tile low
    lda entity_attr : sta shadow_oam+3,x   ; VHPPCCct
    ; high table (X msb + size): packed 4 sprites/byte at shadow_oam+512 + i/4
```

Size bit comes from the high table (`$2101` selects the two sizes for the whole frame).

### 4.6 Color math / windows / mode 7 quick setups

- Fixed-color flash (add white over everything): `$2130 = $31` (main color-window always on,
  sub off, fixed-color source), `$2131 = $3F` (add mode, apply to backdrop + OBJ + all BGs;
  `$7F` = same with half intensity), then one COLDATA write `%111_11111` = `$FF` for white
  (or ramp `$2132` values for tinted flashes).
- Mode 7 setup:

```asm
    sep #$20                    ; A 8-bit
    lda #$07 : sta $2105        ; mode 7
    lda #$00 : sta $211A        ; M7SEL: wrap, no flip
    ; matrix = signed 16.8 fixed; each register is WRITE-TWICE (low, then high
    ; to the SAME address - never use a 16-bit store here, it would hit the
    ; next register!):
    lda #$00 : sta $211B : lda #$01 : sta $211B   ; M7A = $0100 = 1.0 (identity)
    stz $211C : stz $211C       ; M7B = 0
    stz $211D : stz $211D       ; M7C = 0
    lda #$00 : sta $211E : lda #$01 : sta $211E   ; M7D = 1.0
    ; center X0/Y0 -> $211F/$2120 (13-bit, same write-twice rule)
```

  During rendering, `$211B/$211C` double as the MPY multiplier — only run general multiplication
  outside VBlank/forced blank in mode 7 (manual ch. 10).

### 4.7 Concrete HDMA split example (status bar: BG1 scroll swap at line 192)

```asm
; channel 1: DMAP=0x02 (pattern 2, 2 bytes to same B addr), BBAD=$210D (BG1HOFS)
InstallHdma:
    lda #$02 : sta $4310
    lda #$0D : sta $4311
    lda #<hdma_table : sta $4312
    lda #>hdma_table : sta $4313
    lda #.bank(hdma_table) : sta $4314
    lda #$02 : sta $420C        ; enable channel 1 (re-init every frame at line 0)
    rts

hdma_table:
    db 191                   ; write once at line 0, wait 191 lines
    db $00, $00              ; BG1HOFS = 0 for the playfield
    db $80|32                ; repeat for 32 lines (the status bar)
    db $00, $01              ; BG1HOFS = $0100 (or whatever the bar needs)
    db $00                   ; stop
```

(Enable/disable `$420C` bits only during VBlank; HDMA initializes at line 0.)

---

## 5. Sprite sheet / asset extraction from ROMs

### 5.1 Locate data — mapping math

| Mapping | CPU address of ROM byte | File offset |
|---|---|---|
| LoROM | `$BB:8000+o` (banks `$00-$7D`/`$80-$FD` upper halves) | `(bank & $7F) * $8000 + o` |
| HiROM | `$BB:oooo` (banks `$C0-$FF` full; `$00-$3F`/`$80-$BF` upper half only) | banks `$C0-$FF`: `bank*$10000 + o - $C00000`; banks `$00-$3F`/`$80-$BF`: `bank*$10000 + o` (o ≥ `$8000`) |

Example: data read from `$8A:ABCD` in a LoROM game → file offset
`($8A & $7F) * $8000 + ($ABCD - $8000) = $50000 + $2BCD = $52BCD`.

### 5.2 Find the graphics

1. In the emulator's memory viewer, watch **VRAM** while a screen loads; note the tile pattern.
2. Set a **DMA watchpoint**: break on write to `$4311`/`$420B` with `BBAD = $18` — the A-bus
   source (`$4312-$4314`) is the ROM address of the tile data.
3. Or search the ROM for the raw 32-byte tile signature of a known sprite.

### 5.3 De-interleave 4bpp tiles to an image (Python)

```python
def tile4_to_pixels(t):            # t = 32 bytes, one 8x8 tile (SNES 4bpp layout)
    rows = []
    for y in range(8):
        row = []
        for x in range(8):
            b = 7 - x             # MSB = leftmost pixel
            c = (((t[17+2*y] >> b) & 1) << 3) | (((t[16+2*y] >> b) & 1) << 2) | \
                (((t[1+2*y]  >> b) & 1) << 1) |  ((t[2*y]     >> b) & 1)
            row.append(c)         # palette index 0-15 (0 = transparent)
        rows.append(row)
    return rows
```

Byte layout: row `y` = bytes `2y` (plane0), `2y+1` (plane1), `16+2y` (plane2), `17+2y` (plane3);
bit7 of each byte = leftmost pixel. Tiles are stored sequentially: tile `n` lives at word
`base + n*16` (4bpp) — VRAM viewers display them **16 per row**, so a 16×16 meta-tile is
tiles `n`, `n+1`, `n+16`, `n+17` (horizontal +1, vertical +16 in tile numbers).

### 5.4 Palettes

- From a **CGRAM dump** (emulator memory viewer / save state): 256 × 15-bit words, little-endian;
  OBJ colors at entries 128-255; decode `0bbbbbggggggrrrrr` → RGB888 (replicate top bits:
  `(c << 3) | (c >> 2)`).
- From a **save state** or emulator palette viewer: same data, already rendered.
- CGRAM writes can also be captured with a write breakpoint on `$2122`.

### 5.5 Tools

| Tool | Use |
|---|---|
| **YY-CHR** | browse/edit raw tile data (define SNES 2/4/8bpp bitplane formats) |
| **Tilemap Studio** | SNES tilemap + tileset decoding, export to PNG with palettes |
| **bsnes-plus memory editor** | hex/label views of ROM, VRAM, CG-RAM, OAM |
| **Mesen-S / bsnes-plus / no$sns** | live VRAM, CGRAM, OAM, tile viewers; memory watchpoints; dumps |
| **no$sns** APU tools | SPC RAM dump + `.spc` export (§6.5) |

Workflow summary: identify mapping → find tile data via DMA watchpoint → slice 32-byte tiles in
16-tile rows → decode bitplanes → attach a CGRAM dump as palette → export PNG sheet → (optionally)
re-pack with Tilemap Studio for editing.

---

## 6. Audio programming (SPC700 / S-DSP)

### 6.1 Booting the SPC (IPL handshake, manual Appendix D)

S-CPU side (ports `$2140-$2143` ↔ SPC `$F4-$F7`; **use 8-bit writes only**, and inhibit IRQs
during the final ack wait — manual cautions #9/#10):

```asm
; transfer blocks: sequence of (len16, addr16, bytes...) ended by (0, entry addr)
BootSpc:
    ; 1. wait for IPL: SPC sends $AA/$BB
@w1: lda $2140 : cmp #$AA : bne @w1
@w2: lda $2141 : cmp #$BB : bne @w2
    ; 2. send start address of block
    lda block_lo : sta $2142
    lda block_hi : sta $2143
    lda #$CC : sta $2140          ; kick
@w3: cmp $2140 : bne @w3          ; wait for $CC echo
    ; 3. byte loop: data -> port1, counter -> port0, wait echo
@blk:
    lda [ptr],y : sta $2141 : iny
    inc counter : lda counter : sta $2140
@w4: cmp $2140 : bne @w4
    ; ... repeat per block; final: entry address -> $2142/$2143, $00 -> $2141
    rts
```

SPC side (inside IPL ROM — you don't write it; you just satisfy it): blocks are
`dw length, address` headers; length 0 ends the transfer and the SPC jumps to the entry point
in `$2142/$2143`.

### 6.2 Minimal driver responsibilities

A sound driver resident in ARAM typically provides:

| Command (via port 0/1 protocol) | Action |
|---|---|
| play SFX (id) | allocates a voice, sets SRCN/pitch/ADSR, KON |
| play music (id) | resets sequencer state, loads pattern pointers |
| stop music / fade | KOF + volume ramp |
| set volume/pan | writes MVOL/EVOL or per-voice VOL |
| tempo/pitch bend | sequencer-side pitch table lookups |

Command flow: S-CPU writes command byte to port0 + argument to port1; SPC driver polls its
`$F4` each timer tick, executes, acks on port0 (same style as the IPL protocol — most drivers
copy it). Timing source: SPC timer T0/T1 (8 kHz) or a loop calibrated in cycles.

### 6.3 BRR encoding (PCM → 9-byte blocks)

For each 16-sample block:

1. Choose the **range/shift** `r` (0-12): the smallest shift such that every (residual) sample
   fits signed 4-bit after `>> r` (max ≤ +7, min ≥ -8). Decode reconstructs
   `sample = (nibble << r)` plus the filter prediction.
2. Try the four filters (0 = none; 1-3 predict from the previous 1-2 **decoded** samples with
   coefficients 15/16, 61/32 & -15/16, 115/64 & -13/16) and keep the (filter, range) pair with
   the smallest error — that is the "adaptive" part of ADPCM.
3. Pack header byte: `range<<4 | filter<<2 | loop<<1 | end`, then 16 nibbles (high nibble first).
4. First block of a sample: filter 0 (no prediction carry-over). Sample should start/end near 0
   to avoid clicks; loop point on a block boundary; last block sets **end** (+ **loop** if it
   repeats).

ADSR typical instrument (per-voice `$x5/$x6`, enable = `$x5` bit7): attack rate `$6`
(~260 ms per the manual's table), decay rate down to sustain level SL (SL7 = full level,
SL3 = ½), sustain rate `$0` = hold (or a slow rate to fade out); **key-off release is fixed**
(~8 ms full sweep — there is no release-rate field). Percussion: fast attack `$0`-`$2`;
pads: slow attack `$A`+.

### 6.4 Music data formats (typical driver layouts)

Common pattern (SNES-era drivers, e.g. the manual's KAN.ASM style):

```
tune_table:  .addr tune1, tune2, ...        ; id -> sequence
sequence:    per-part pointers, loop counts
part/track:  stream of events: [note|rest|tie][length][velocity+gate][commands: pan, vibrato,
             instrument change, echo, tempo]
instrument_table: per-voice SRCN, ADSR/GAIN, pitch base
sample_directory (DIR): srcn -> {start, loop}
BRR blobs:   packed samples
```

Event encoding varies per driver — when RE'ing a game, dump the SPC RAM (§6.5) and look for
pointer tables (16-bit addresses inside `$0200-$FFBF`), note lists (values `$40-$7F` = note
numbers), and the timer-driven update loop.

### 6.5 Analyzing `.spc` files and SPC RAM dumps

`.spc layout (blargg's format): `$00-$24` header ("SNES SPC700 Sound File Data…"), PC at
`$25-$26` (16-bit LE), A `$27`, X `$28`, Y `$29`, PSW `$2A`, SP `$2B`, ID666 text tag from
`$2C` (titles/dumper/date/artist), **64 KiB ARAM at `$100`**, **128-byte DSP register shadow
at `$10100`**, optional extra RAM after that.

Reliable tooling:

| Tool | Use |
|---|---|
| **blargg's `snes_spc` library** | C++ load/analyze/playback of `.spc`, DSP state inspection — the reference implementation |
| **SPC700 players** (snes_spc-based players, no$sns APU debug) | listen while stepping; isolate voices by muting KON bits |
| **BRR tools** (e.g. `brrtools`, AddmusicK's encoders, custom scripts) | decode BRR → WAV (apply range/filter/loop, Gaussian interpolation for exact output) and encode WAV → BRR |
| **AddmusicK** | full music-hacking toolchain for SMW-style drivers (driver + samples + sequences) |
| no$sns | live SPC700 disassembly, breakpoint on ports `$F4-$F7`, ARAM hex dump |

Extraction recipe: run game → trigger music → emulator "save APU state"/`.spc` export →
parse header → dump ARAM → find `DIR` (DSP `$5D` × `$100`) → walk directory (start/loop
pointers) → decode BRR blocks from start until end flag → WAV; find sequencer by locating the
timer-register writes (`$FA-$FC`) or port-poll loop in the SPC disassembly.

---

## 7. Input handling

Auto-read (enabled by `$4200` bit0) latches pads during the first ~3 scanlines of VBlank into
`$4218-$421F` (results valid once `$4212` bit0 clears; `$4016` D0 must be 0). Edge detection
(manual sample program, caution #16):

```asm
ReadPads:                       ; 8-bit A; assumes $4200 bit0 = 1 (auto-read on)
    lda $4212 : and #$01 : bne ReadPads   ; wait while auto-read is busy (bit0=1)
    ; do NOT call within a couple cycles of VBlank start: the read may not have
    ; begun yet (bit0 still 0) - a few handler instructions of delay are enough
    lda $4218 : sta joy1l                 ; A X L R + signature (bits 3-0)
    lda $4219 : sta joy1h                 ; B Y Sel Start Up Down Left Right
    ; trigger = (last ^ current) & current -> newly pressed bits only
    lda joy1l : eor joy1last : and joy1l : sta trig1l
    lda joy1l : sta joy1last
    ; repeat for joy1h/trig1h (or read both with 16-bit A)
    rts
```

- Read the pads in NMI (freshest data), copy to RAM; never read `$4218-$421F` while
  `$4212` bit0 is set (values are shifting in).
- Device signature = **`$4218` bits 3-0** (word bits 3-0; `$421A` for pad 2 — manual caution #8):
  `0000` pad, `0001` mouse, `1111` Super Scope — check before interpreting.
- Edge vs level: after re-enabling auto-read (e.g. after a menu that disabled it), ignore input
  for a frame or use edge detection — some licensed pads latch stale data (caution #16).

### 7.1 Accessories (Book II §4)

Auto-read only captures 16 bits per device; anything longer is clocked manually (write `$4016` D0
high/low, read `$4016`/`$4017` D0 or D1 per bit). `$421C-$421F` (JOY3/JOY4) mirror the D1 serial
streams of the two ports — MultiPlayer 5 rides on those.

| Device | ID (`$4218` bits 3-0) | Practical handling |
|---|---|---|
| Pad | `0000` | auto-read only; a 17th manual bit = 1 means "connected" |
| Mouse | `0001` | auto-read gets SD0-SD15 (buttons/speed/signature in `$4218`); clock SD16-SD31 for Y/X: direction bit + 7-bit delta (max `$3F`). Speed is rotary (slow→normal→fast) — one OUT0 high+read / low+read pulse advances one step; switch once after every (re)connect so the mouse and SD10-11 agree |
| Super Scope | `1111` | flags in `$421B` (trigger D7, cursor D6, shots D5, pause D4, null D1, noise D0); aim point comes from the H/V counter latch: wait for `$213F` bit6, read `$213C/$213D` (clear-by-read). No IRQ — poll. Never combine with MultiPlayer 5 |
| MultiPlayer 5 | pass-through | port 2 only, 5P mode: latch OUT0, read `$4017` D0/D1 = pads 2/3 (auto-read into JOY2/JOY4), then write `$4201 = $7F` (PP7 low) and clock 16 bits for pads 4/5, restore `$4201 = $FF`. Each pad = 12 buttons + `0000` signature + connection bit. Detect with the D1 probe (`M_CHECK` logic); 2P mode is undetectable |

### 7.2 Accessory BIOS usage

Use Nintendo's BIOS where possible: `MOUSE.X65` (`mouse_read` + `speed_change`) and
`MULTI5.X65` + `M_CHECK.X65`. Contract (Book II ch. 7/10):

- auto-joypad read must be **on** (`$4200` bit0) and the routine called **once per frame**,
  after the ~215 µs auto-read window (i.e. from NMI after the busy flag clears);
- 8-bit accumulator mode inside; `mouse_read` calls `speed_change` automatically on connect and
  maintains `mouse_con0/1`, `mouse_sp0/1`, `mouse_sw0/1`, `mouse_swt0/1`, `mouse_x0/1`, `mouse_y0/1`
  (displacement as sign bit D7 + magnitude D6-D0);
- with MP5 call `MULTI5` first, then `M_CHECK`; results: `con1-con5` (16-bit pad words) and
  `sgn1-sgn5` (connection bits);
- when skipping the BIOS, re-check the signature every frame and tolerate hot-swaps (Book II
  ch. 8 cautions #2/#3); pad-only games must ignore input unless the signature reads `0000`.

---

## 8. Timing pitfalls and debugging

### 8.1 Interlace, H-512 and overscan (manual ch. 18/19)

- **Interlace** (`$2133` bit0): fields alternate (`$213F` bit7 = current field, 0/1). In modes
  0-4/7 both fields show the same picture unless you swap tile/scroll data between fields; in
  modes 5/6 the PPU weaves fields automatically (448 effective lines). OBJ interlace (`$2133`
  bit1) halves sprite height (V range stays 0-255); in non-interlace mode bit1 alternates even/
  odd sprite lines per field. Toggle `$2133` only at frame boundaries — TVs lose sync for a
  moment on every change.
- **H-512** (modes 5/6): hi-res output alternates main/sub screen dots, so write the **same**
  layer enables to `$212D` as `$212C` and the same window masks to `$212F` as `$212E`; keep
  `$2130 = $30`. Don't use screen add/subtract; for a fixed-color tint set all of `$2131`
  D0-D5. OBJ stays 256 wide and the window acts every 2 dots.
- **H-Pseudo 512** (`$2133` bit3, other modes): fake horizontal gradation by averaging with a
  half-dot-shifted sub screen — same layers on main and sub, `$2130` bit1 = 1 (sub addend),
  add + halve in `$2131`; fixed-color math cannot run simultaneously.
- **Overscan** (239-line mode, `$2133` bit2): VBlank shrinks (22 lines) — recompute HDMA line
  counts and the VBlank upload budget before enabling.
- **Raster timer arithmetic**: line = 63.5 µs, H-count step = 0.186 µs; auto-read eats ~215 µs
  (≈3.4 lines, ≈580 DMA bytes) from VBlank; general DMA = 8 master clocks/byte.

### 8.2 Symptom → cause

| Pitfall | Symptom | Fix |
|---|---|---|
| Write-twice register interrupted between bytes (`$210D-$2114`, `$211B-$2120`) | corrupted scroll/matrix | disable IRQ/HDMA during the pair, or write both bytes from NMI/HDMA atomically |
| VRAM/OAM/CGRAM access outside blanking | dropped/corrupt data (reads return junk) | upload only in forced blank or VBlank/HBlank; reads have a dummy first value (VRAM) |
| DMA started near HBlank start with HDMA running | CPU hang on some revisions (manual problem 1) | do general DMA in VBlank, or with HDMA off, or sized/aligned away from HBlank |
| Not acking IRQ (`$4211` read) | IRQ storm right after `RTI` | read `$4211` in the handler |
| Not acking NMI (`$4210` read) | — (flag self-clears at VBlank end) but read it anyway for the version/flag semantics | |
| Sprite flicker/dropout | 32/34 per-line limits exceeded | cycle priority: rotate OAM order (`$2103` bit7 + index each frame), or split sprites across frames, or shrink to fit |
| Clearing forced blank mid-frame | garbage line(s), sprite glitches | only toggle `$2100` bit7 in VBlank; keep brightness bits stable (`$8F` vs `$80`) |
| Brightness ramp on 1-chip consoles | fade "snaps" or lags pixels | write `$8F` when re-enabling to avoid changing brightness mid-enable |
| Auto-read window | garbled pad data | wait for `$4212` bit0 clear; keep `$4016` D0 = 0 |
| DMA byte count | count auto-zeros after transfer | rewrite `$4305/$4306` every DMA |
| Forgetting forced blank during big uploads | visible tearing | force blank for whole-frame transitions, else chunk per VBlank |
| WRAM garbage after power-on | random crashes | clear RAM in reset (caution #9) |
| SRAM trust | corrupted saves | checksum copies of SRAM + hot/cold-start code (cautions #10/#11) |
| Interlace toggling | TV loses sync for seconds | change `$2133` bit0 only at safe points, ideally on user confirmation |
| HDMA line counter off-by-one | split one line late/early | first entry runs at end of line 0; next entry applies from the following line |
| Emulator vs hardware | works in emulator, glitches on console | trust Mesen-S/bsnes (accuracy cores) + the documented errata above; test on hardware when possible |

Sprite flicker mitigation snippet (manual ch. 20.3): each VBlank write `1` to `$2103` bit7 and
the desired top-priority index (0-127) to `$2102` bits 7-1 — hardware rotates the 128-sprite
priority order so overflowing lines alternate which sprites drop.

---

## 9. Disassembly / reverse-engineering workflow

1. **Identify header & mapping**: run the checksum/location heuristics (`SNES_HARDWARE.md` §4.3)
   → LoROM/HiROM/ExHiROM, region, chipset (tells you if SA-1/GSU/DSP code is present).
2. **Find the entry point**: read reset vector (`$FFFC` in the mapped header) → disassemble from
   there with a 65C816-aware disassembler (Mesen-S, bsnes-plus, or external: `da65`, custom capstone
   scripts). The first instructions are almost always `SEI/CLC/XCE` (§2.2).
3. **Track M/X flag state**: 65C816 instructions are 1-4 bytes and operands change size with the
   M/X flags — a disassembler must dataflow `REP/SEP #$xx` (and `PLP`, `RTI`) through branches.
   Wrong M/X state desynchronizes everything after the first missed update. Watch for:
   `REP #$30`/`SEP #$30` at function prologues (common convention), `XCE` at entry, and
   `PLP`/`RTI` restoring P. Opcode/operand-size tables for all three cores (65C816, SPC700, GSU):
   [`SNES_INSTRUCTION_SETS.md`](SNES_INSTRUCTION_SETS.md).
4. **Bank awareness**: `JSL`/`RTL` and long operands cross banks; `JSR`/`RTS` stay in PBR;
   LoROM vs HiROM changes file-offset math (§5.1). Label code per bank.
5. **Watch registers to find subsystems**:
   - writes to `$4300-$437F` + `$420B` → VRAM/CGRAM/OAM upload routines (source = graphics);
   - `$4310`-style HDMA setups (`$420C`) → raster effects tables;
   - stores to `$2140-$2143` → sound driver interface (command bytes + args);
   - `$4207-$420A` + `$4211` → IRQ-based effects;
   - reads of `$4218/$4219` → input handling.
6. **Sound RE**: break on `$2140` writes, dump the transfer target in ARAM, disassemble SPC700
   (appendix C of the manual gives the full opcode table with cycles/bytes), identify the port-poll
   loop and command dispatch, then follow sequencer pointers (§6.4-6.5).
7. **Graphics RE**: DMA-watchpoint sources (§5.2) + CGRAM watch on `$2122` → reconstruct tiles
   and palettes; tilemap bases from `$2107-$210A` writes.
8. **Symbols**: build a label file as you go (addresses of Reset/NMI/IRQ, driver entry points,
   asset tables) and load it into the debugger; re-annotate on each session.

---

## 10. Game-logic architecture notes (SNES-era patterns)

- **Fixed 60 Hz timestep**: all logic advances once per NMI (NTSC) / 50 Hz (PAL). Keep the main
  loop wait-free: compute → write shadow structures → NMI publishes. PAL games need either
  frame-skip logic or region-aware timing (`$213F` bit4 region read, or the header destination byte).
- **Entity systems**: typical structure = fixed arrays of entity structs in WRAM (position 16.16
  fixed point, state machine byte, sprite/tile pointers), updated linearly each frame; rendering
  converts entities → shadow OAM entries (with sorting by priority when needed).
- **RNG**: common tricks — use the hardware multiplier (`$4202/$4203` → `$4216`) with a
  seed×constant, or LFSR/`$4216` leftovers; seed from auto-read pad state at title screen.
- **Saving**: battery SRAM at the mapping-dependent address (`SNES_HARDWARE.md` §3.5); store
  version + checksum(s) of the payload; duplicate blocks and compare before trusting
  (manual cautions #10/#11 — power-off leaves decaying, partially-recovered data; a "hot start"
  code detects quick power cycles).
- **Coprocessor division of labor**: SA-1 runs game logic/character conversion in parallel
  (message registers `$2200`-style flags); GSU renders bitmaps into cart RAM then raises IRQ;
  DSP-1 does mode-7-like math for the S-CPU. Communication is register/mailbox based — never
  assume the other CPU sees your writes instantly (check the manual's multi-processor chapter
  for the message handshake). Register maps, handshakes and workflows:
  [`SNES_COPROCESSORS.md`](SNES_COPROCESSORS.md).

---

## References

- Nintendo — **SNES Development Manual**, Book I: ch. 13 (standard controller read timing:
  215 µs window, 18 µs start delay, 17th-bit connect detect), ch. 17 (DMA), ch. 18/19 (interlace,
  H-512 modes 5/6), ch. 20 (OBJ limits & priority rotation), ch. 21 (CPU clock & memory map),
  ch. 23 (system flowchart), ch. 24 (programming cautions #1-#16 incl. sample edge-detection
  code), ch. 25 (documented problems), ch. 26 (register clear), ch. 27/28 (PPU/CPU registers),
  §3 sound (BRR, IPL transfer, sound programming cautions #1-#10), Appendix A-D
  (register/OAM/BG/CG-RAM reference, DMA/HDMA formats, SPC700 opcodes, APU transfer procedure
  and boot loader listing).
- Nintendo — **SNES Development Manual**, Book II §4: accessories — Super Scope (receiver flags,
  H/V external latch), Super NES Mouse specifications (32-bit string, speed switching), standard
  BIOS `MOUSE.X65` (`mouse_read`/`speed_change`), accessory programming cautions, MultiPlayer 5
  specifications + supplied BIOS `MULTI5.X65`/`M_CHECK.X65` (PP7 group switching, call order).
- **snes.nesdev.org wiki**: `Timing`, `DMA registers`, `PPU_registers`, `Tiles`, `Palettes`,
  `Backgrounds`, `Sprites`, `Standard_controller`, `Controller_reading`, `ROM header`,
  `Memory map`, `S-SMP`, `S-DSP_registers`, `BRR_samples`.
- WDC — **W65C816S datasheet** (vectors, emulation-mode caveats, cycle tables).
- bsnes / Mesen-S / no$sns sources and documentation (debugger workflows, errata cross-checks).
- Related KB files: `SNES_HARDWARE.md`, `NES_HARDWARE.md`, `NES_PROGRAMMING.md`,
  [`SNES_COPROCESSORS.md`](SNES_COPROCESSORS.md), [`SNES_INSTRUCTION_SETS.md`](SNES_INSTRUCTION_SETS.md).

**Unverified / flagged**: emulator-specific CLI flags for headless tracing vary by build — use the
debugger UI docs of your chosen emulator; the `.spc` header field offsets beyond RAM (`$100`) and
DSP shadow (`$10100`) follow blargg's format — verify against your tool if parsing ID666 tags;
driver command-set layouts are driver-specific and must be re-derived per game (§6.4).
