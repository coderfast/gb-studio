# SNES_HARDWARE.md — Super Nintendo (SNES/SFC): technical reference

> Hardware reference for the **Super Nintendo Entertainment System** (SNES / Super Famicom / Super NES),
> deep enough to debug, program and disassemble games: register-level detail, concrete addresses,
> timing numbers and memory maps.
> Primary sources: the official **Nintendo "SNES Development Manual"** (Book I: software features,
> PPU/CPU/APU registers, sound, 65C816/SPC700 data, Appendices A-D; Book II: SA-1, Super FX, DSP-1,
> accessories) and the community-canonical **snes.nesdev.org** wiki (timing, DMA, sprites, BRR,
> ROM header, memory map pages), used to verify every concrete value.
> Sibling documents: `NES_HARDWARE.md`, `NES_PROGRAMMING.md`, `SNES_PROGRAMMING.md`;
> `SNES_COPROCESSORS.md` (SA-1 / Super FX / DSP-1 deep dives) and `SNES_INSTRUCTION_SETS.md`
> (65C816 / SPC700 / GSU command sets).
> Values that could not be verified are omitted or explicitly flagged.

---

## 1. Overview and core specifications

| Item | Specification |
|---|---|
| CPU | **Ricoh 5A22** = WDC **65C816** core + I/O logic; 3.58 MHz (fast) / 2.68 MHz (slow) / 1.79 MHz (other) — dynamic per memory region |
| Master clock | NTSC **21.4773 MHz** (945/44 MHz); PAL **21.281370 MHz** |
| Coprocessors (optional carts) | SA-1 (2nd 65C816), Super FX/GSU, DSP-1/2/3/4, Cx4, S-DD1, SPC7110, OBC1, S-RTC (see §10) |
| Video | **256×224** pixels (239-line overscan mode), 512×224 hi-res (modes 5/6 + pseudo-512), interlace 224→448 / 239→478 effective lines |
| Colors | 65,536 (15-bit: 32 levels × 32 × 32 + transparent); 256 CGRAM entries, up to 256 on screen |
| Backgrounds | **8 BG modes** (0-7), 1–4 tile layers, 2/4/8 bpp, tile sizes 8×8 / 16×16 (16×8 in hi-res) |
| Sprites (OBJ) | **128 sprites**, sizes 8×8…64×64, 8 palettes × 16 colors; **32 sprites and 34 tile-columns per scanline** |
| Layers/composition | main screen + sub screen, color math (add/sub/half), 2 windows, mosaic, priority per tile |
| Audio (APU) | Sony **SPC700** CPU @ 1.024 MHz + **S-DSP** (8 PCM voices, BRR samples, ADSR/GAIN, echo, noise), 64 KiB ARAM |
| RAM | 128 KiB work RAM (WRAM), 64 KiB VRAM, 544 B OAM, 512 B CGRAM |
| Timing (NTSC) | 341 dots × **262 scanlines**, 1364 master clocks/line, ≈**60.0988 Hz** |
| Timing (PAL) | 341 dots × **312 scanlines** ≈ **50.01 Hz** |
| VBlank | starts at line **225** (224-line mode) or **240** (239-line mode); last line 261 (NTSC) / 311 (PAL) |
| Cartridge ROM | up to 4 MiB (LoROM/HiROM), 8 MiB (ExHiROM), + battery SRAM |

Notes:
- The SNES has **no boot ROM**: after the CIC handshake the CPU starts directly at the cartridge
  reset vector (see §4.6 and §11).
- PAL consoles use the same PPU; the frame simply has 312 lines and the CPU clock is master/6 = 3.547 MHz
  (fast), master/8 = 2.66 MHz, master/12 = 1.77 MHz.

---

## 2. CPU — 65C816 (Ricoh 5A22)

> Full 65C816 and SPC700 command sets (opcodes, addressing matrix, cycle/byte tables) are in
> [`SNES_INSTRUCTION_SETS.md`](SNES_INSTRUCTION_SETS.md); this section covers only what SNES
> hardware adds around the core.

### 2.1 Registers

| Register | Size | Notes |
|---|---|---|
| **A** (C) | 8 or 16 bit | Accumulator; low byte of the 16-bit C when M=0 |
| **B** | 8 bit | High byte of C (always exists; `XBA` swaps A↔B) |
| **X**, **Y** | 8 or 16 bit | Index registers, width controlled by X flag |
| **S** | 16 bit | Stack pointer; high byte forced to `$01` while in emulation mode |
| **D** | 16 bit | Direct page register (`CLC/PLD`… set with `TCD`) |
| **PBR** | 8 bit | Program bank; forced `$00` in emulation mode |
| **DBR** | 8 bit | Data bank for absolute addressing (`PHB`/`PLB`) |
| **P** | 8 bit | Status: `N V M X D I Z C` |

P flag bits: 7=N, 6=V, 5=**M** (0 = 16-bit A; reads as 1 in emulation mode), 4=**X**
(0 = 16-bit X/Y), 3=D (decimal), 2=I (IRQ disable), 1=Z, 0=C. The **E** flag (emulation) is not
part of P: it is exchanged with C via `XCE`. When an interrupt pushes P in emulation mode,
bit 4 of the pushed copy is the B flag (6502-compatible).

### 2.2 Emulation vs native mode

| Behavior | Emulation (E=1, after reset) | Native (E=0) |
|---|---|---|
| A / X / Y width | always 8-bit (M=X=1; `REP`/`SEP` cannot clear them) | controlled by M/X flags |
| Stack | fixed page `$0100-$01FF` (SH forced `$01`) | any address in bank `$00` (`$0000-$FFFF`) |
| PBR | forced `$00` | full 8-bit bank |
| Interrupt push | 3 bytes: PCH, PCL, P (B flag written as bit 4) | 4 bytes: PB, PCH, PCL, P |
| Branch page-cross penalty | +1 cycle when crossing a page | none |
| `MVP`/`MVN` | banks limited to `$00` | full 24-bit |
| Direct page | D register still applies (if DL=0 in emulation, addressing stays in `$xx00-$xxFF`) | full D + offset |

Reset state: **E=1**, P=`$34` (I=1, M=X=1), S=`$01FF`, PC = (`$FFFC`), PBR=`$00`.
Entry to native mode (required before any 16-bit work — Development Manual caution #14):

```asm
RESET:  sei                 ; disable IRQ
        clc                 ; C=0
        xce                 ; E=0 -> native mode (now 16-bit A/X/Y)
        rep #$30            ; A/X/Y 16-bit (optional)
```

### 2.3 Interrupt vectors (verified: WDC datasheet + fullsnes + bsnes)

| Vector | Native (bank `$00`) | Emulation (bank `$00`) | SNES use |
|---|---|---|---|
| COP | `$FFE4` | `$FFF4` | unused |
| BRK | `$FFE6` | `$FFFE` (with IRQ) | software break (debug) |
| ABORT | `$FFE8` | `$FFF8` | unused (no pin on SNES) |
| NMI | `$FFEA` | `$FFFA` | **V-Blank NMI** (native is used in practice) |
| RESET | `$FFEC` (reserved) | **`$FFFC`** | **boot/reset vector** |
| IRQ | **`$FFEE`** | `$FFFE` | H/V-timer IRQ, expansion IRQ (SA-1, GSU…) |

### 2.4 Interrupts on the SNES

- **NMI**: fired at the start of VBlank when `$4200` bit7=1; edge-triggered and not maskable
  once enabled — acknowledge by **reading `$4210`** (clears the flag).
- **IRQ**: sources = H-count timer, V-count timer (`$4207-$420A`), cartridge/expansion
  (SA-1 `$2200`, GSU, …). Enable per source in `$4200` bits 5-4 (V/H) ; acknowledge by
  **reading `$4211`** — if you do not ack before `RTI`, the IRQ re-fires immediately.
- The CPU must be in native mode (I-clear + `CLI`, or `WAI`) for IRQs to reach the handler at `$FFEE`.

### 2.5 Addressing modes (65C816)

| Mode | Syntax example | Notes |
|---|---|---|
| Immediate | `LDA #$1234` | +1 byte & +1 cycle when M/X=0 |
| Absolute | `LDA $1234` | uses DBR |
| Absolute long | `LDA $7E1234` | 24-bit, ignores DBR |
| Direct page | `LDA $12` | D + offset; +1 cycle if DL≠0 |
| DP indexed | `LDA $12,X` / `LDA $12,Y` | |
| DP indirect | `LDA ($12)` / `LDA ($12),Y` / `LDA [$12]` | `[dp]` = 24-bit pointer |
| Absolute indexed | `LDA $1234,X` | +1 cycle if page crossed (read) |
| Stack relative | `LDA $12,S` / `LDA ($12,S),Y` | fast struct access |
| Block move | `MVN #$7E,$7E` | copies DBR-agnostic, 7 cycles/byte |
| Relative / long | `BRA` / `BRL` | branch = 2 cycles (+1 taken, +1 page cross in emulation only) |
| JML/JSL | `JML $7E1234` / `JSL $808000` | long jump/call (RTL returns 24-bit) |

Selected cycle counts (WDC datasheet, M=X=1, branches not taken): `LDA #` 2, `LDA abs` 4,
`LDA long` 5, `LDA (dp),Y` 5, `STA abs` 4, `JSR abs` 6, `JSL` 8, `PHA` 3, `REP/SEP` +1 extra,
read-modify-write `INC abs` 4 (+2 M=1 / +3 M=0). Full matrix: datasheet Table 5-4.

### 2.6 Bus speeds (per region, master clocks per CPU cycle)

| Region | Cycles | Effective clock |
|---|---|---|
| Fast ROM: banks `$80-$FF` upper half (`$8000-$FFFF`) + banks `$C0-$FF`, when `$420D`=1 | 6 | 3.58 MHz |
| Slow ROM, WRAM, most PPU/DMA registers | 8 | 2.68 MHz |
| `JOYSER0/1` (`$4016/$4017`), "internal" cycles | 12 | 1.79 MHz |

`$420D` (MEMSEL) bit0 selects fast mode for ROM at `$800000+` (default 0 = slow at power-on).
DMA always runs at the 2.68 MHz rate (8 master clocks/byte).

Cartridge ROM speed (manual ch. 21): ROM with access time < 200 ns maps into the 2.68 MHz area,
< 120 ns into the 3.58 MHz area; fast mode must be declared in the submission form. The CPU core
always runs internally at 3.58 MHz and inserts wait states per region.

---

## 3. Memory map

### 3.1 Global structure

| Address range | Content |
|---|---|
| `$0000-$1FFF` | WRAM first 8 KiB — **mirrored in banks `$00-$3F`, `$80-$BF`, `$7E`** |
| `$2000-$5FFF` (banks `$00-$3F`/`$80-$BF`) | PPU / APU / DMA / CPU I/O registers (only `$2100-$21FF`, `$4000-$41FF`, `$4200-$421F`, `$4300-$437F` respond) |
| `$6000-$7FFF` | cartridge area (SRAM and/or coprocessor registers, mapping dependent) |
| `$8000-$FFFF` | cartridge ROM (LoROM) or RAM/ROM (HiROM), per map mode |
| `$7E0000-$7FFFFF` | **WRAM** full 128 KiB, one continuous bank pair |
| `$4000-$41FF` | CPU I/O: `$4016/$4017` joypad serial (JOYSER0/1) |
| `$4200-$421F` | CPU internal I/O (NMI/IRQ/timers/DMA triggers/joypad data) |
| `$4300-$437F` | DMA/HDMA channel registers (8 × 16 bytes) |
| `$2100-$21FF` | S-PPU + APU + WRAM-port registers (B-bus) |

The first 8 KiB of WRAM being mirrored into every low bank is what lets reset code and
interrupt handlers run with bank `$00` without care. The rest of WRAM (120 KiB) lives at
`$7E:2000-$7E:FFFF` + `$7F:0000-$7F:FFFF`; the whole 128 KiB is one continuous block also
reachable from the B-bus through the WRAM port: `$2180` (WMDATA, auto-incrementing data) +
`$2181-$2183` (WMADDL/M/H, 17-bit address within `$7E0000-$7FFFFF`) — the standard way for
DMA to fill WRAM (pattern 0 to `$2180`).

### 3.2 LoROM (map mode `$20`/`$30`)

- 32 KiB banks; ROM A15 of the cartridge is not connected → each 32 KiB block appears at
  `$8000-$FFFF` of a bank; ROM address = (bank & `$7F`) × `$8000` + (addr & `$7FFF`).
- ROM at `$00:8000` mirrors `$80:8000` and `$C0:8000`.
- **Max 4 MiB**, but RAM/I/O mirrors exist only in banks `$00-$3F`/`$80-$BF` (first 2 MiB) —
  put code low, big data high.
- Banks `$40-$7D`/`$C0-$FF` lower half: normally a mirror of the upper half (`$0000-$7FFF = $8000-$FFFF`)
  when no SRAM is present.
- Header lives at file offset `$7FC0` (CPU `$00FFC0`).

### 3.3 HiROM (map mode `$21`/`$31`)

- 64 KiB banks, linear: CPU `$C00000-$FFFFFF` maps ROM linearly (`bank × $10000 + addr`).
- Banks `$00-$3F`/`$80-$BF` expose only `$8000-$FFFF` (upper 32 KiB = same data as `$C0-$FF` LoROM-style).
- **Max 4 MiB**; header at file offset `$FFC0`.
- Banks `$40-$7D` normally mirror `$C0-$FD`.

### 3.4 ExHiROM (map mode `$25`)

- Banks `$80-$FF` = first 4 MiB as HiROM; banks `$00-$7D` address up to 4 MiB more
  (A23 inverted, minus the RAM banks).
- Header at file offset `$40FFC0` (still CPU `$00FFC0`).

### 3.5 SRAM

| Mapping | Typical location | Notes |
|---|---|---|
| LoROM carts | banks `$70-$7D:$0000-$7FFF` (e.g. `$70:0000-$70:7FFF`) | often mirrored into unused LoROM regions (`$F0-$FF`, …) |
| HiROM carts | `$20-$3F:$6000-$7FFF` and `$A0-$BF:$6000-$7FFF` | |

Size code in the header (`$FFD8`): `1<<N` KiB (e.g. `$05` = 32 KiB). Always checksum/validate
SRAM contents before trusting them (Development Manual cautions #10/#11).

---

## 4. Cartridge and ROM format

### 4.1 Header locations

The internal header always sits at **CPU `$00FFC0-$00FFDF`** (plus optional expanded header at
`$00FFB0-$00FFBF`), immediately before the vectors. Inside the ROM file:

| Mapping | File offset of `$FFC0` header |
|---|---|
| LoROM | `$7FC0` |
| HiROM | `$FFC0` |
| ExHiROM | `$40FFC0` |

### 4.2 Header fields (CPU addresses)

| Address | Len | Contents |
|---|---|---|
| `$FFC0` | 21 | Title, ASCII `$20-$7E` (unused = spaces) |
| `$FFD5` | 1 | Speed + map mode: `001s mmmm` — s = fast(1)/slow(0); m = `$0` LoROM, `$1` HiROM, `$2` S-DD1, `$3` SA-1, `$5` ExHiROM, `$A` SPC7110 (commonly `$20/$21` slow, `$30/$31` fast) |
| `$FFD6` | 1 | Cartridge/chipset type (see §4.4) |
| `$FFD7` | 1 | ROM size: `1<<N` KiB (e.g. `$0A` = 1 MiB, `$0C` = 4 MiB), rounded up |
| `$FFD8` | 1 | SRAM size: `1<<N` KiB (`$00` = none) |
| `$FFD9` | 1 | Destination/region: `$00` Japan, `$01` North America (NTSC), `$02` Europe (PAL) … |
| `$FFDA` | 1 | Developer ID (`$33` = expanded header present) |
| `$FFDB` | 1 | ROM version |
| `$FFDC` | 2 | Checksum **complement** = checksum `EOR $FFFF` |
| `$FFDE` | 2 | Checksum (little-endian) |
| `$FFE0` | 32 | Interrupt vectors (§2.3) |

Expanded header (`$FFB0`): maker code (2), game code (4), reserved, expansion flash/RAM size
(`$FFBD`: `1<<N` kbit), special version, chipset subtype (`$FFBF`: `$00` SPC7110, `$01` ST010/011,
`$02` ST018, `$10` Cx4).

### 4.3 Checksum

1. Pad ROM to the power-of-two size declared in `$FFD7` (non-power-of-2 dumps: larger power-of-two
   block first, smaller block repeated until combined size reaches the next power of two).
2. Set `$FFDC-$FFDD = $FFFF`, `$FFDE-$FFDF = $0000`.
3. Sum every byte into a 16-bit accumulator (discard carry).
4. Store sum at `$FFDE`, `sum EOR $FFFF` at `$FFDC`.

Validation heuristics (emulators use these): checksum matches; checksum+complement = `$FFFF`;
map mode matches header location; reset vector ≥ `$8000`; first instructions at reset look like
`sei/clc/sec/stz/jmp`; title is printable ASCII.

### 4.4 Chipset byte `$FFD6`

| High nibble | Meaning | Low nibble | Meaning |
|---|---|---|---|
| `x0` | ROM only | `x3` | + coprocessor |
| `x1` | + RAM | `x4` | + coprocessor + RAM |
| `x2` | + RAM + battery | `x5`/`x6` | + coprocessor + RAM/battery |
| `$0x` | **DSP**-1/2/3/4 | `$1x` | **GSU** (Super FX) |
| `$2x` | OBC1 | `$3x` | **SA-1** |
| `$4x` | S-DD1 | `$5x` | S-RTC |
| `$Ex` | Super Game Boy / Satellaview | `$Fx` | custom (see `$FFBF`) |

### 4.5 Coprocessor chips (summary)

| Chip | Type | Key addresses | Notes |
|---|---|---|---|
| **SA-1** | 2nd 65C816 @ 10.74 MHz | I/O `$2200-$23FF` (banks `$00-$3F`/`$80-$BF`); I-RAM `$3000-$37FF`; BW-RAM banks `$40-$7D` | Super MMC map mode 22; character conversion; see §10.1 |
| **Super FX (GSU)** | RISC GPU @ 10.74/21.4 MHz | registers `$3000-$32FF`; ROM `00:8000`; RAM `$70:0000`; backup `$78:0000` | see §10.2 |
| **DSP-1** | 16-bit fixed-point math | LoROM: banks `$30-$3F`/`$B0-$BF` `$8000-$FFFF`; HiROM: banks `$00-$0F`/`$80-$8F` `$6000-$7FFF` | command/param + status (RQM bit0), see §10.3 |
| Cx4 | math (Mega Man X2/3) | `$3000-$31FF` (LoROM style) | |
| S-DD1 | decompression (Star Ocean) | `$4800-$49FF` | |
| SPC7110 | banking + decompression | `$5000-$5FFF` | |
| OBC1 | sprite RAM helper (Metal Combat) | `$6000-$7FFF` | |

### 4.6 CIC (security)

The console contains a CIC lockout chip that handshakes with the CIC on the cartridge at power-on;
mismatch → the console holds the CPU in reset (blank screen). Clones/copies need a CIC clone or
the "overload" boot behaviour of later revisions. The CIC does **not** contain game code; all
execution starts at the cartridge reset vector (see §11).

---

## 5. PPU graphics

### 5.1 Video timing

| Parameter | NTSC | PAL |
|---|---|---|
| Master clock | 21.4773 MHz | 21.28137 MHz |
| Dot (PPU pixel clock) | master/4 = 5.3693 MHz | 5.3203 MHz |
| Dots per scanline | 341 (H counter 0-340) | 341 |
| Master clocks per line | 1364 (CPU paused 40 clocks mid-line for DRAM refresh → 1324 usable) | same |
| Scanlines per frame | **262** (0-261) | **312** (0-311) |
| Frame rate | 60.0988 Hz | ≈50.01 Hz |
| Visible lines | 1-224 (or 1-239 with `$2133` bit2=1) | same |
| Hidden line | line 0 (end of VBlank) | line 0 |
| VBlank start | line **225** (224 mode) / **240** (239 mode) | same |
| VBlank length | 37 lines (224 mode) / 22 lines (239 mode) | 87 / 72 lines |
| Last line | 261 | 311 |

- Interlace (`$2133` bit0): every second field is shifted down half a line; field rate stays
  ~60.1 Hz, a full picture takes 2 fields (30.05 Hz) and doubles vertical resolution in modes 5/6
  (auto) or manually in other modes (`STAT78` bit7 = field, 0 = 1st field / 1 = 2nd).
  In modes 0-4 and 7 the same picture shows on both fields unless the game swaps picture data
  between fields; modes 5/6 weave the two fields automatically. OBJ interlace (`$2133` bit1)
  halves OBJ height (2-line slivers) with the V range staying 0-255; in non-interlace mode bit1
  makes even/odd OBJ lines alternate every field.
- H counter latched by reading `$2137`; read `$213C/$213D` (low then high); reading `$213F`
  resets the latch. H values 0-339 (visible dots 22-277), V values 0-261 NTSC / 0-311 PAL.
- Timing numbers used by software (manual ch. 13/25): one scanline = **63.5 µs**, one H-count
  step = **0.186 µs** (one dot ≈ 186 ns), so IRQ targets in `$4207` are in dot units.

### 5.2 Forced blank and brightness — `$2100` (INIDISP)

| Bits | Function |
|---|---|
| 7 | **Forced blank**: 1 = screen black, PPU registers/VRAM/OAM/CGRAM become freely accessible (outside VBlank too); 0 = normal display |
| 3-0 | Brightness 0-15 (linear DAC scale) |

Rules: VRAM/OAM/CGRAM are writable **only during forced blank, VBlank or HBlank**; clearing
forced blank outside VBlank produces sprite/background glitches; brightness changes are not
instant on 1-chip consoles (write `$8F` to re-enable at full brightness instead of `$80`).

### 5.3 Background modes — `$2105` (BGMODE)

| Bits | Function |
|---|---|
| 7-4 | Tile size per BG (BG4…BG1): 0 = 8×8, 1 = 16×16 (modes 5/6: 16×8 or 16×16; mode 7: fixed 8×8) |
| 3 | BG3 priority in mode 1 (0 = normal, 1 = high) |
| 2-0 | BG mode 0-7 |

| Mode | BG1 | BG2 | BG3 | BG4 | Extras |
|---|---|---|---|---|---|
| 0 | 2bpp | 2bpp | 2bpp | 2bpp | 4 independent layers |
| 1 | 4bpp | 4bpp | 2bpp | — | most common (SMW-style) |
| 2 | 4bpp | 4bpp | offset-per-tile | — | per-tile scroll for BG1/2 |
| 3 | 8bpp (bitmap) | 4bpp | — | — | 256-color photo layer |
| 4 | 8bpp (bitmap) | 2bpp | offset-per-tile | — | |
| 5 | 4bpp hi-res | 2bpp hi-res | — | — | 512×224, tiles 16×8 |
| 6 | 4bpp hi-res | — | offset-per-tile | — | 512×224 |
| 7 | 8bpp affine | (EXTBG) | — | — | rotation/scaling, 128×128 map, 256 tiles |

Priority order (front → back), from the manual Appendix A:
mode 1: `S3 1H 2H S2 1L 2L S1 3H S0 3L` (BG3-high position selectable);
modes 2-6: `S3 1H S2 2H S1 1L S0 2L`; mode 0: `S3 1H 2H S2 1L 2L S1 3H 4H S0 3L 4L`;
mode 7: `S3 S2 2H S1 1L S0 2L` (EXTBG BG2 splits around sprites).
Within OBJ, lower OAM index wins; sprite priority bit only orders sprite-vs-BG.

Modes 5/6 (H-512): the output alternates dots from the main and sub screens, so **the same
layers must be enabled on both** — write the same values to `$212D` (TS) as `$212C` (TM) and to
`$212F` as `$212E` (see §5.11).

### 5.4 Tile data formats (VRAM)

Tiles are 8×8; within VRAM they are laid out in rows of **16 tiles** (so a 16×16 meta-tile =
tile+1 horizontally, tile+16 vertically).

| Format | Bytes/tile | Layout |
|---|---|---|
| 2bpp | 16 (8 words) | per row (top→bottom): one word = plane1 in the high byte (`$2119`) plus plane0 in the low byte (`$2118`) |
| 4bpp | **32** (16 words) | first 16 bytes = planes 0+1 (as a 2bpp tile), next 16 bytes = planes 2+3 |
| 8bpp | 64 | four 16-byte blocks: planes 0/1, 2/3, 4/5, 6/7 |
| Mode 7 | 64 | chunky: 1 byte/pixel stored **only in the high byte of each VRAM word** |

4bpp pixel value = `p3 p2 p1 p0` (bitplane 0 = LSB). Byte order of one 4bpp tile
(first 16 bytes = a complete 2bpp "tile" of planes 0/1, next 16 bytes = planes 2/3;
within each half, every row is one word: low byte = first plane, high byte = second):

```
byte  0: p0 row0    byte  1: p1 row0    byte  2: p0 row1    byte  3: p1 row1
 ...
 byte 14: p0 row7    byte 15: p1 row7
byte 16: p2 row0    byte 17: p3 row0    byte 18: p2 row1    byte 19: p3 row1
 ...
byte 30: p2 row7    byte 31: p3 row7
```

So row `y` of a 4bpp tile lives at bytes `2y`, `2y+1` (planes 0/1) and `16+2y`, `17+2y`
(planes 2/3). A 2bpp tile is just the first pattern (8 words); an 8bpp tile is four such
16-byte halves (planes 0/1, 2/3, 4/5, 6/7).

Direct color (8bpp, modes 3/4/7 with `$2130` bit0=1): pixel byte `BBGGGRRR` →
5-bit R = `RRRr0`, G = `GGGg0`, B = `BBb00`, where `r/g/b` come from the tilemap palette bits
(pixel 0 is always transparent, so pure black cannot be produced directly).

### 5.5 Tilemaps and VRAM ports

| Register | Name | Function |
|---|---|---|
| `$2115` | VMAIN | bit7: increment after `$2119` (1) / `$2118` (0) access; bits 3-2: address translation / "full graphic" (0 none, 1 = 8-bit/2bpp, 2 = 9-bit/4bpp, 3 = 10-bit/8bpp — rotate low address bits for bitmap writes); bits 1-0: increment step (0 = +1 word, 1 = +32, 2/3 = +128) |
| `$2116/$2117` | VMADDL/H | VRAM **word** address (0-32767) |
| `$2118/$2119` | VMDATAL/H | write data (byte lanes; increment per VMAIN) |
| `$2139/$213A` | VMDATAL/H read | first read after setting address returns a **dummy** value; readable in H/V blank or forced blank |
| `$2138` | OAMDATA read | low then high byte, address auto-increments (blanking only) |
| `$213B` | CGDATA read | low 8 bits then high 7, address increments after the high byte (blanking only) |

Tilemap registers `$2107-$210A` (BG1SC…BG4SC): bits 7-2 = tilemap base (word address = `AAAAAA << 10`,
1 KiW pages), bit1 = vertical size (0 = 32, 1 = 64 tiles), bit0 = horizontal size.
CHR base `$210B/$210C` (BG12NBA/BG34NBA): nibble per BG, word address = `NNNN << 12` (4 KiW steps).

Tilemap entry (16-bit, modes 0-6):

| Bits | Field |
|---|---|
| 15 | V flip |
| 14 | H flip |
| 13 | priority (vs other BGs / OBJ) |
| 12-10 | palette number (0-7) |
| 9-0 | tile number (0-1023) |

Mode 7 map: 128×128 entries, 1 byte (tile number 0-255) in the **low byte** of words
`$0000-$3FFF`; tile pixels live in the **high byte** of words `$4000-$7FFF` (VRAM is otherwise unused).
`$211A` (M7SEL): bits 7-6 = out-of-area fill (00 wrap, 10 backdrop, 11 tile 0), bit1 = flip V,
bit0 = flip H.

### 5.6 CGRAM (palettes)

- Port `$2121` (CGADD) = **word/color index** (0-255); `$2122` (CGDATA) = data, low byte first,
  then high byte; address auto-increments after the high byte.
- Color word: `0bbbbbggggggrrrrr` (bit15 unused/0, B bits 14-10, G 9-5, R 4-0).
- Color 0 of every palette is transparent (backdrop = CGRAM color used behind everything).
- OBJ palettes always occupy entries **128-255** (bytes `$100-$1FF`), 8 × 16 colors.

CGRAM allocation by mode (verified against manual Appendix A, wiki and bsnes):

| Mode | Layout (CGRAM entries) |
|---|---|
| 0 | BG1: 0-31, BG2: 32-63, BG3: 64-95, BG4: 96-127 — each BG: 8 groups of 4; OBJ: 128-255 |
| 1, 2 | BG1 **and** BG2 (4bpp) both index the 8 groups of 16 in **0-127** — palette N of BG1 is the same 16 colors as palette N of BG2, so games must assign disjoint palette numbers (e.g. BG1 uses 0-3, BG2 uses 4-7); mode 1 BG3 (2bpp) uses groups of 4 within 0-31; OBJ: 128-255 |
| 3 | BG1 8bpp: entries 0-255 (shares OBJ's half — coordinate colors); BG2 4bpp: groups of 16 in 0-127; OBJ: 128-255 |
| 4 | BG1 8bpp: 0-255; BG2 2bpp: groups of 4 in 0-31; OBJ: 128-255 |
| 5, 6 | BG1 4bpp: groups of 16 in 0-127; BG2 (mode 5, 2bpp): 0-31; OBJ: 128-255 |
| 7 | BG1 8bpp: 0-255 (or direct color); OBJ: 128-255 |

Rules: 2bpp layers take groups of 4, 4bpp layers groups of 16 (base entry 0 except mode 0, where
each layer is offset by 32 entries), 8bpp layers use all 256 entries; **OBJ is always
128 + palette×16**. Entry 0 is the backdrop color.

### 5.7 OBJ (sprites)

OAM = **544 bytes**: 512 bytes (128 × 4) + 32-byte high table (X MSB + size, 4 sprites/byte).
Write via `$2102/$2103` (address, word granularity) + `$2104` (data, low then high byte);
read via `$2138`. Address auto-reloads at each VBlank start (unless forced blank).

Sprite entry `i` (4 bytes):

| Byte | Bits | Field |
|---|---|---|
| i*4+0 | 7-0 | X low 8 bits |
| i*4+1 | 7-0 | Y (sprite draws **1 line lower** than Y; Y wraps) |
| i*4+2 | 7-0 | tile low 8 bits |
| i*4+3 | 7 | V flip |
| | 6 | H flip |
| | 5-4 | priority (3 = highest…0 = lowest vs BG) |
| | 3-1 | palette 0-7 |
| | 0 | tile bit 8 (second name page) |
| high table | 2 bits/sprite (4 sprites/byte) | X bit 8 (MSB), size select (bit1), for sprites i..i+3 |

`$2101` (OBJSEL): bits 7-5 = size pair (0: 8/16, 1: 8/32, 2: 8/64, 3: 16/32, 4: 16/64, 5: 32/64,
6: 16/32+32/64 rects, 7: 16/32+32/32), bits 4-3 = name select (second 8 KiB page offset `(NN+1)<<12`
words), bits 2-0 = name base (`bBB << 13` words; bit2 reserved, normally 0).
OBJ tiles are always **4bpp**, drawn from a 16-tile-wide grid (tile+1 = right, tile+16 = down).

Per-scanline limits (verified: manual ch. 20 + wiki Sprites):

| Limit | Value | Overflow flag (`$213E`) |
|---|---|---|
| Sprites evaluated per line | **32** (lowest OAM index kept) | `$213E` bit6 "range over": set when **33+** sprites overlap the line |
| 8-px slivers (tile columns) per line | **34** (evaluated highest-index-first) | `$213E` bit7 "time over": set when **35+** 8x8-equivalent columns |
| X = -256 (`$100`) bug | such sprites still count toward both limits even off-screen (PPU bug; manual caution #7 forbids writing `$100` to OAM X) | |

Flags clear at end of VBlank. Priority rotation: write 1 to `$2103` bit7, then set the
highest-priority index in `$2102` bits 7-1 during VBlank (manual ch. 20.3).

### 5.8 Scrolling, mosaic, windows, color math

- Scroll registers `$210D-$2114` (BG1H/V … BG4H/V): **write twice** (low then high); 10-bit values
  (0-1023; mode 7: 13-bit signed), internal latch shared with M7A/M7B — an HDMA or IRQ between the
  two writes corrupts the value (see manual caution: mode 7 registers share latches with `$210D/$210E`).
  BG V scroll is offset by one line vs OBJ Y.
- **Offset change** (manual ch. 12, "offset-per-tile" in modes 2/4/6): the offset data comes from
  the **BG3 tilemap** — one 15-bit H+V offset per 8-dot character column, 32 entries per line.
  Modes 2/6 can change both H and V per character; mode 4 only one of the two. The offset source
  can target BG1, BG2 or both (`$2105` mode bits). To switch offset tables mid-frame, change
  BG3SC (`$2109`) from an HDMA table at the desired line.
- Mosaic `$2106`: bits 7-4 = size (**value+1 pixels**: 0 → 1×1 … 15 → 16×16), bits 3-0 = enable BG1-4.
  (The development manual's table showing 2×2…32×2 contradicts hardware tests/wiki/bsnes; the
  verified behavior is value+1.)
- Windows: `$2123-$2125` (W12SEL/W34SEL/WOBJSEL: per layer, W1/W2 enable + inside/outside),
  `$2126-$2129` (WH0-WH3: window 1 left/right, window 2 left/right, 0-255),
  `$212A/$212B` (WBGLOG/WOBJLOG: 2-bit logic per layer: OR/AND/XOR/XNOR),
  `$212E/$212F` (TMW/TSW: which main/sub layers the window masks). Rewriting the window
  positions per line with HDMA produces arbitrary shapes (round, heart, star — manual ch. 6).
- Main/sub screens: `$212C` (TM: BG1-4 + OBJ enable on **main**), `$212D` (TS: same for **sub**).
  Default per manual ch. 7: main SW on, sub SW off (`$2130 = $30`) — only the main screen shows
  unless color math is used.
- Color math: `$2130` (CGWSEL): bits 7-6 = main-screen color-window mode (00 always, 01 inside,
  10 outside, 11 never), bits 5-4 = same for sub-screen (default `$30` = main always on, sub off),
  bit1 = addend: **0 = fixed color (COLDATA), 1 = sub screen** (verified: manual ch. 7/27 + wiki),
  bit0 = direct color select (modes 3/4/7).
  `$2131` (CGADSUB): bit7 = subtract (0 add), bit6 = halve result, bit5 = apply to backdrop,
  bit4 = OBJ, bits 3-0 = BG4…BG1 (OBJ math only affects palettes 4-7 on the main screen).
  `$2132` (COLDATA): bit7 = write to B, bit6 = G, bit5 = R, bits 4-0 = value (one write per channel;
  `%111_11111` = white, `%111_00000` = black = register-clear value `$E0`).
  Manual cautions: do **not** use screen add/subtract in modes 5/6 (ch. 7/19); halving does not
  apply where the sub screen shows only the fixed color (ch. 27).
- `$2133` (SETINI): bit7 external sync, bit6 EXTBG, bit3 pseudo-512 (§5.11), bit2 = 239-line
  overscan, bit1 = OBJ interlace half-height, bit0 = interlace.
- `$2134-$2136` (MPYL/M/H): signed 24-bit result of 16-bit `$211B` (M7A) × 8-bit `$211C` (M7B),
  available immediately (also usable as general multiplier outside mode 7 — during rendering in
  mode 7 the PPU overwrites it). Manual ch. 10: run it outside mode-7 rendering (VBlank or forced
  blank), writing multiplicand low/high bytes both to `$211B` then multiplier to `$211C`.

### 5.9 Mode 7

- Matrix `$211B-$211E` (M7A-M7D, write twice, signed 16.8 fixed: integer part in high byte,
  fraction in low; MSB of high byte = sign), center `$211F/$2120` (M7X/M7Y, 13-bit signed),
  scroll `$210D/$210E` (shared with BG1H/V).
- Transform (manual Appendix A):
  `A = cosγ / α`, `B = sinγ / α`, `C = -sinγ / β`, `D = cosγ / β`
  (γ = angle, α = horizontal scale, β = vertical scale);
  `X2 = A·(X1-X0) + C·(Y1-Y0) + X0`, `Y2 = B·(X1-X0) + D·(Y1-Y0) + Y0`.
- Out-of-area behavior (`$211A`): wrap / backdrop / tile 0; no H/V flip in mode 7.
- EXTBG (`$2133` bit6): BG2 shows the same map with pixel bit7 as priority split (7bpp-like).

### 5.10 H/V counters and latch

- `$2137` read = latch H/V into `$213C/$213D` (read data itself is meaningless).
- `$213C` (OPHCT) low then high byte; `$213D` (OPVCT) low then high; reading `$213F` resets
  the latch flag and both read flip-flops (manual ch. 11/24: read `$213F` **first** when unsure
  which byte comes next, then read low/high). `$213F` (STAT78) bits: 7 = interlace field (0/1),
  6 = H/V latch flag (external latch, set by the Super Scope/light-pen pulse; clear by read),
  5 = open bus, 4 = region (0 NTSC / 1 PAL), 3-0 = PPU2 version.
- H counter runs 0-339 (dots 22-277 are the visible 256); V counter 0-261 NTSC / 0-311 PAL
  (262 possible on alternate frames with interlace).
- `$213E` (STAT77): bit7 time-over, bit6 range-over, bit5 master/slave, bits 3-0 PPU1 version.
  Both overflow flags reset at the end of VBlank.
- External latch input is shared with controller-port 2 bit 7 (`$4201` D7).

### 5.11 Hi-res (H-512) and pseudo-512

**Modes 5/6, H-512** (manual ch. 19) — the sub screen supplies every other horizontal dot:

- Write the **same** layer enables to `$212C`/`$212D` and the same window masks to `$212E`/`$212F`;
  keep the sub screen masked otherwise (`$2130` = `$30`, bits 5-4 = 11).
- Screen add/subtract must not be used (it consumes main/sub); for **fixed-color** math write
  `$2131` with **all six** enable bits (D0-D5) set, since per-layer main/sub selection is
  unavailable. The window acts every 2 dots (window positions are 256-wide).
- BG is 512 dots wide, but **OBJ stays 256 dots** regardless of mode.

**H-Pseudo 512** (`$2133` bit3, manual ch. 9) — fake 512-dot gradation in modes other than 5/6 by
averaging the main screen with a sub screen shifted half a dot left (alternating per field).
Recipe: enable the same layers on main and sub, set `$2130` bit1 = 1 (sub-screen addend), use
add + halve (`$2131` bits 7=0, 6=1). Fixed-color add/subtract cannot run at the same time.

---

## 6. APU sound

### 6.1 Architecture

| Block | Detail |
|---|---|
| S-SMP | Sony SPC700 CPU @ **1.024 MHz** (independent ceramic resonator; real rate drifts ~+0.25%) |
| S-DSP | 8 voices, BRR decode + 4-point Gaussian interpolation, echo FIR, noise; internal 3.072 MHz; 1 sample/stereo frame per 768 resonator cycles → nominal **32000 Hz** (actual 32000-32160 Hz) |
| ARAM | 64 KiB, time-shared: 1 S-SMP access per 2 S-DSP accesses |
| Ports | S-CPU `$2140-$2143` ↔ SPC700 `$F4-$F7` (separate read/write latches per direction) |
| IPL ROM | 64 bytes at SPC `$FFC0-$FFFF`, mapped when CONTROL `$F1` bit7=1 (power-on default) |

### 6.2 S-SMP memory map and registers (SPC700 side)

| Range | Contents |
|---|---|
| `$0000-$00EF` | zero page RAM |
| `$00F0-$00FF` | S-SMP registers (below) |
| `$0100-$01FF` | stack page |
| `$0200-$FFBF` | general RAM (sound driver, samples, echo buffer) |
| `$FFC0-$FFFF` | IPL ROM (or RAM if bit7 of `$F1` cleared) |

| Addr | Reg | Notes |
|---|---|---|
| `$F0` | TEST | write-only; **do not write** (wait-state bits can crash the SPC) |
| `$F1` | CONTROL | bit7 IPL ROM enable; bit4 clears read ports 0/1, bit5 clears read ports 2/3; bits 0-2 = enable T0/T1/T2 (0→1 edge resets that counter). Reset value `--00-000`. Port clear takes effect the **next** machine cycle — if it collides with a write from the SNES bus the port content becomes indeterminate (manual ch. 3-4) |
| `$F2/$F3` | DSPADDR/DSPDATA | index + data port to the S-DSP registers |
| `$F4-$F7` | CPUIO0-3 | read = from S-CPU write (`$2140-…`), write = to S-CPU read. Separate input (`Port n r`) and output (`Port n w`) latches per port: `n r` is written only by the S-CPU, `n w` only by the SPC. Both read `00` after reset |
| `$F8/$F9` | — | unused |
| `$FA-$FC` | T0/T1/T2 target | T0/T1 clocked at 8 kHz, T2 at 64 kHz |
| `$FD-$FF` | T0/T1/T2 counter | 4-bit, read clears |

Timer structure (manual ch. 3-5): each timer = 8-bit programmable interval timer + 4-bit up
counter; to clear both, set the ST bit to 0 then back to 1. The target register is written while
stopped and cannot be read; reading `$FD-$FF` clears only the 4-bit counter.

| Timer | Clock | 8-bit timer max | with 4-bit counter max |
|---|---|---|---|
| T0, T1 | 8 kHz (125 µs) | 32 ms | 512 ms |
| T2 | 64 kHz (15.6 µs) | 4 ms | 64 ms |

### 6.3 DSP registers (via `$F2/$F3`)

Per-voice `X` = 0-7, registers `X*16 + 0..9`:

| Off | Name | Notes |
|---|---|---|
| `$x0/$x1` | VOL L/R | signed 8-bit |
| `$x2/$x3` | PITCH L/H | 14-bit pitch (H bits 5-0); `$1000` = sample base rate, `$0400` = -2 oct, `$3FFF` ≈ +2 oct |
| `$x4` | SRCN | source index (directory entry 0-255) |
| `$x5/$x6` | ADSR1/2 | bit7 of ADSR1 = 1 → ADSR mode; else GAIN mode |
| `$x7` | GAIN | envelope when ADSR off |
| `$x8/$x9` | ENVX/OUTX | read-only envelope/height (CPU writes ignored) |

Global registers:

| Addr | Name | Notes |
|---|---|---|
| `$0C/$1C` | MVOL L/R | main volume (signed) |
| `$2C/$3C` | EVOL L/R | echo volume |
| `$4C/$5C` | KON/KOF | key on/off per voice (leave ≥2 sample periods between KON and KOF writes) |
| `$6C` | FLG | bit7 soft reset (set at power-on), bit6 mute (set at power-on), bit5 echo write disable (1 = protect; 0 = echo writes allowed), bits 4-0 noise clock |
| `$7C` | ENDX | read: per-voice flags, set when the voice's current BRR block carries the end flag; keyed-on voices have their bit cleared. **Reading does not clear it** (writes clear all bits but are not intended — manual ch. 3-7, wiki) |
| `$0D` | EFB | echo feedback (signed) |
| `$1D/$2D/$3D/$4D` | unused / PMON / NON / EON | pitch mod / noise / echo per voice |
| `$5D` | DIR | sample directory page = `DIR * $100` |
| `$6D` | ESA | echo start = `ESA * $100` |
| `$7D` | EDL | echo delay: buffer = `EDL * 2048` bytes, length = `EDL * 512` samples (16 ms steps, max 240 ms); EDL=0 still overwrites 4 bytes at ESA (set FLG bit5 when echo unused) |
| `$0F-$7F` | FIR0-7 | 8-tap echo filter (signed; example low-pass: `FF 08 17 24 24 17 08 FF`) |

Sample directory (at `DIR * $100`): per source `SRCN`: word 0 = start address, word 1 = loop address.
A voice plays BRR blocks from start until a block with **end** flag; with **loop** flag set it
restarts at the loop address.

### 6.4 BRR sample format

Each block = **9 bytes**: 1 header + 16 nibble samples (high nibble first).

| Byte | Bits | Field |
|---|---|---|
| 0 | 7-4 | range/shift S (0-12; 13-15 unsafe) |
| 0 | 3-2 | filter F (0-3) |
| 0 | 1 | **loop** |
| 0 | 0 | **end** |
| 1-8 | — | 16 signed 4-bit samples (-8..+7) |

Decode per sample: `R = nibble << range` (signed), then `s = R + a·s₁ + b·s₂`:

| Filter | a | b |
|---|---|---|
| 0 | 0 | 0 |
| 1 | 15/16 (0.9375) | 0 |
| 2 | 61/32 (1.90625) | -15/16 (-0.9375) |
| 3 | 115/64 (1.796875) | -13/16 (-0.8125) |

Samples should start with a filter-0 block (first header usually `$00`: range 0, filter 0, no
flags); avoid three consecutive `$8` nibbles (gaussian interpolator overflow → loud pop).
Set **end** (bit0) on the last block; if that end block also has **loop** (bit1), playback
restarts at the directory's loop address (loop has no effect on non-end blocks). Loop points
must fall on 16-sample block boundaries.

### 6.5 Envelopes

- **ADSR** (`$x5` bit7=1): `ADSR1 = E DDD AAAA` — bit7 enable, bits 6-4 decay rate (3),
  bits 3-0 attack rate (4). `ADSR2 = LLL RRRRR` — bits 7-5 sustain **level** (0-7),
  bits 4-0 sustain **rate** (5). Attack: rate 0 ≈ 4.1 s … `$F` ≈ 0 ms (rate 15 with AAAA=15 is
  the fast path +1024/sample); decay: exponential down until the envelope's top 3 bits match SL;
  sustain: exponential decrease at SR (0 = hold forever). **Release (key-off) has no rate field**:
  fixed linear −8/sample → full sweep in ~8 ms.
- **GAIN** (`$x5` bit7=0): bit7=0 → fixed level (bits 6-0, scaled `<<4`); bit7=1 → mode in
  bits 6-5 with rate in bits 4-0: `100` linear decrease (−32/rate), `101` exponential decrease,
  `110` linear increase (+32/rate), `111` bent increase (+32 until 75 %, then +8);
  rates per manual Table 3-7-3.
- **Erratum**: write ADSR2/GAIN **before** ADSR1 when switching envelope mode mid-note
  (race in the DSP), or only switch while the voice is in release.
- Noise: `NON` + FLG NCK bits select clock 0-32 kHz; noise replaces the waveform of that voice.
- Pitch modulation: `PMON` bit n uses voice n-1 OUTX as modulator: `P' = P·(1 + y₀)`.

### 6.6 Boot: S-CPU ↔ APU transfer (manual Appendix D)

Handshake (ports: S-CPU `$2140-$2143` = SPC `$F4-$F7`):

1. SPC (IPL ROM) writes `$AA` to port0, `$BB` to port1; S-CPU waits until it reads `$AA`/`$BB`.
2. S-CPU writes start address low/high to port2/port3, then a non-zero value (e.g. `$CC`) to port0;
   SPC echoes `$CC` to port0.
3. For each byte: S-CPU writes data to port1, then writes an incrementing counter to port0;
   SPC reads port1 and echoes the counter to port0. S-CPU waits for the echo before the next byte.
4. Blocks: each block is preceded by its 16-bit length and 16-bit address (`dw length, address`);
   length 0 terminates. After the last block: write start (entry) address to port2/3, `$00` to port1.
5. SPC jumps to the entry point.

Cautions (manual ch. 9): inhibit interrupts between sending the termination code and reading the
ack (the SPC's status code auto-clears after 300-400 µs → hang), and use **8-bit** writes to
`$2140/$2141` (16-bit writes can glitch `$2143` on multi-ROM boards).

### 6.7 SPC700 organization (manual Book I §3-8)

8-bit CPU (Sony SPC700 series), 64 KiB address space; `$0000-$00FF` = direct page 0,
`$0100-$01FF` = page 1 (stack). Registers: **A** (accumulator), **X**, **Y**, **PSW**, **PC**, **SP**;
for 16-bit ops A pairs with Y as (Y,A). Direct-page and bit operations are cheap: boolean bit
commands work over `$0000-$1FFF`; 16-bit add/sub/cmp/mov/inc/dec work between direct-page pairs
and (Y,A). `MUL` = Y×A → (Y,A) unsigned; `DIV` = (Y,A)/X → quotient A, remainder Y.
Full command set with cycles: manual Book I Appendix C → `SNES_INSTRUCTION_SETS.md`.

### 6.8 Sound programming cautions (manual Book I §3-9)

| # | Caution |
|---|---|
| 1 | Layering tracks (SFX over BGM) can overflow the DAC sum → distortion noise; check headroom |
| 2 | Echo init: after setting EDL/ESA, wait **240 ms** (or old EDL × 16 ms) before enabling echo writes (FLG ECEN=0); raise EVOL only after that. When echo is unused, keep ECEN=1 and EVOL=0 |
| 3 | Rewriting EDL: wait **old EDL × 16 ms** so the echo counter (15-bit, write addr = ESA×`$100` + counter) stays inside the buffer; ESA changes do not take effect immediately |
| 4 | Bad echo parameters (EFB too high, buffer overlapping driver/samples) corrupt RAM or ring |
| 5 | Follow the echo init order of caution #3 strictly — the echo buffer shares ARAM with program and BRR data |
| 6 | Do not over-compress BRR (too large range/shift) — audible distortion |
| 7 | Check mixes in **mono** too (mono = L+R in hardware; negative VOL phases cancel) |
| 8 | Sample data must be continuous — start/end near zero and no mid-sample jumps (clicks) |
| 9 | IPL transfer: inhibit IRQs from the termination code until the ack (status auto-clears in 300-400 µs) |
| 10 | Write `$2140/$2141` as 8-bit only — 16-bit writes can corrupt `$2143` (bus noise on multi-ROM carts) |

---

## 7. DMA and HDMA

### 7.1 Registers

| Register | Name | Function |
|---|---|---|
| `$420B` | MDMAEN | write: start general DMA on selected channels (bits 0-7); CPU stalls until done |
| `$420C` | HDMAEN | write: enable HDMA channels (bits 0-7); re-init every frame at line 0 |
| `$43x0` | DMAPx | bit7 direction (0 = A→B, 1 = B→A), bit6 unused, bit5 = indirect (HDMA), bit4 = address adjust (0 inc, 1 fixed, 2 dec), bits 2-0 = transfer pattern |
| `$43x1` | BBADx | B-bus address (`$21xx` target) |
| `$43x2/$43x3/$43x4` | A1TxL/H/B | A-bus 24-bit source (DMA) / HDMA table start |
| `$43x5/$43x6` | DASxL/H | byte count (DMA; 0 = 65536) / HDMA indirect address |
| `$43x7` | DASBx | HDMA indirect bank |
| `$43x8/$43x9` | A2AxL/H | HDMA current table address |
| `$43xA` | NTLRx | HDMA line counter: bit7 = repeat mode, bits 6-0 = count |

Channels are **shared** between DMA and HDMA (a channel enabled in `$420C` cannot be used in
`$420B`). DMA cannot cross banks and cannot access `$2100-$21FF`/`$4000-$41FF`/`$4200-$421F`/
`$4300-$437F` as A-bus addresses. After completion, DASx = 0 (rewrite the count each time).

### 7.2 Transfer patterns (bits 2-0 of DMAPx)

| Pattern | Bytes | B-bus sequence | Typical use |
|---|---|---|---|
| 0 | 1 | `+0` | WRAM (`$2180`), mode 7 single-byte |
| 1 | 2 | `+0, +1` | **VRAM** (`$2118/$2119`) |
| 2 | 2 | `+0, +0` | **OAM / CGRAM** (`$2104` / `$2122`) |
| 3 | 4 | `+0, +0, +1, +1` | scroll regs, mode 7 matrix (write-twice pairs) |
| 4 | 4 | `+0, +1, +2, +3` | window positions, 4 distinct registers |
| 5 | 4 | `+0, +1, +0, +1` | undocumented (same as 3) |
| 6 | 2 | `+0, +0` | undocumented (same as 2) |
| 7 | 4 | `+0, +0, +1, +1` | undocumented (same as 3) |

### 7.3 General DMA behavior

- Cost: **8 master clocks per byte** (plus a small fixed setup overhead) at 2.68 MHz → ~1 byte/µs;
  VBlank budget (NTSC 224-line): ≈49 k master clocks ≈ **6123 bytes** (37 lines), without
  forced blank; PAL ≈ 14.4 kB.
- All selected channels run lowest-index first; the CPU is frozen until all complete.
- HDMA pauses an in-progress DMA at HBlank (priority: HDMA > DMA; channel 0 > 1 > … > 7).
- **Erratum**: on some revisions a DMA that finishes in the first ~2.24 µs of HBlank while HDMA
  starts can hang the CPU (manual problem 1) — do general DMA only in VBlank, or with HDMA off,
  or aligned away from HBlank start.

### 7.4 HDMA tables

Initialized at scanline 0 each frame; first entry executes at end of scanline 0 (hidden line).

Direct entry: `[line count][data…]` — data size = pattern bytes.
Indirect entry (`DMAPx` bit5=1): `[line count][pointer low][pointer high]` (bank = DASBx).

Line-count byte:

| Value | Meaning |
|---|---|
| `$00` | stop channel for rest of frame |
| `$01-$80` | write once, then wait X scanlines (one-shot) |
| `$81-$FF` | write every scanline for X-$80 scanlines (repeat; data re-read each line) |

Example (split BG1 H-scroll at line ~101; channel setup: `DMAPx = $02` pattern 2
(2 bytes, both to `BBADx`), `BBADx = $210D`, `A1Tx` = table address):

```asm
hdma_table:
    db 100          ; one-shot entry: written at end of line 0, next entry after 100 lines
    db $00, $00     ; BG1HOFS = $0000 (low byte then high byte, both to $210D)
    db $80|124      ; repeat mode ($80|count): re-write every line for 124 lines
    db $40, $00     ; BG1HOFS = $0040 on each of those lines
    db $00          ; line count 0 = stop channel for the rest of the frame
```

---

## 8. Timers, counters and CPU I/O (`$4200-$421F`)

| Addr | Name | Type | Function |
|---|---|---|---|
| `$4200` | NMITIMEN | W | bit7 VBlank NMI enable; bits 5-4 = H/V IRQ enable (00 off, 01 = H at H-target, 10 = V at V-target, 11 = both; writing 00 also acks IRQ); bit0 auto-joypad read enable (bits 6, 3-1 unused) |
| `$4201` | WRIO | W | programmable I/O port; bits written as 1 become inputs (read `$4213`); only D6/D7 wired to controller ports (D7 = external latch in) |
| `$4202/$4203` | WRMPYA/B | W | 8×8 unsigned multiply: set A then B; result in `$4216/$4217` after 8 cycles |
| `$4204-$4206` | WRDIVL/H/B | W | 16÷8 unsigned: set dividend then divisor; quotient `$4214/$4215`, remainder `$4216/$4217` after 16 cycles; div by 0 → quotient `$FFFF` |
| `$4207/$4208` | HTIMEL/H | W | H-count IRQ target (0-339); resets every line |
| `$4209/$420A` | VTIMEL/H | W | V-count IRQ target (0-261 NTSC / 0-311 PAL); resets every frame |
| `$420B` | MDMAEN | W | start general DMA (§7) |
| `$420C` | HDMAEN | W | HDMA enable (§7) |
| `$420D` | MEMSEL | W | bit0: fast-ROM (3.58 MHz) for `$800000+` (power-on 0) |
| `$4210` | RDNMI | R | bit7 = NMI flag (set at VBlank start, cleared at end **or by reading**); bits 3-0 = S-CPU version |
| `$4211` | TIMEUP | R | bit7 = H/V-timer IRQ flag (**read clears**; also cleared if both timer enables are 0) |
| `$4212` | HVBJOY | R | **bit7 = VBlank flag, bit6 = HBlank flag**, bit0 = auto-joypad read busy (bits 5-1 unused) |
| `$4213` | RDIO | R | I/O port input |
| `$4214/$4215` | RDDIVL/H | R | division quotient |
| `$4216/$4217` | RDMPYL/H | R | multiply product **or** division remainder |
| `$4218-$421F` | JOY1L-H … JOY4L-H | R | controller data (§9) |

H/V-timer IRQ: set target(s), set enables in `$4200`, `CLI`; on match the flag in `$4211` sets and
the IRQ fires (ack by reading `$4211` before `RTI`). This is how games do raster splits in modes
without offset-per-tile/HDMA. The H counter resets every line (IRQ at the same dot each line),
the V counter every frame; V compare values are 0-261 internal numbering (manual ch. 28).

Multiplier/divider (manual ch. 15/28): operands in `$4202-$4206` are **not destroyed** by the
operation; multiply takes 8 CPU cycles, divide 16; division by 0 gives quotient `$FFFF` and
**remainder = dividend**. Programmable I/O: only D6 (controller connector 1) and D7 (connector 2
+ external latch input) reach the controller ports; bits written 1 are inputs read via `$4213`
(manual ch. 14/28).

WRAM access note: the CPU is paused **40 master clocks every scanline** for DRAM refresh; there is
no status bit for it — budget it into timing instead.

---

## 9. Controllers

### 9.1 Auto-joypad read

- Enabled by `$4200` bit0; starts ≈18 µs (48 slow cycles) after VBlank begin and runs ≈**215 µs**
  (≈3.4 scanlines ≈ 580 DMA bytes; manual ch. 13). `$4212` bit0 = busy during it.
- Results in `$4218-$421F` — **four** serial streams are captured (manual ch. 28):
  `$4016` D0 → JOY1 (`$4218/19`), `$4017` D0 → JOY2 (`$421A/1B`),
  `$4016` D1 → JOY3 (`$421C/1D`), `$4017` D1 → JOY4 (`$421E/1F`) (the D1 streams are what
  MultiPlayer 5 uses for controllers 3/5).
- **`$4016` D0 (OUT0) must stay 0** or the read stalls. Beyond 16 bits, extra device data is
  clocked manually NES-style (write `$4016` D0, then read D0/D1 per bit).
- Copy the results to RAM at VBlank start for stable edge detection (manual sample code). Read
  them only after `$4212` bit0 clears.

### 9.2 Standard pad — 16-bit word at `$4218/$4219`

```
$4219 (bits 15-8):  B   Y   Sel  St   Up   Dn   Lt   Rt
$4218 (bits 7-0) :  A   X   L    R    0    0    0    0   (bits 3-0 = signature, 0000)
```

Manual reading: `$4016` (JOYSER0) D0 = controller 1, `$4017` D0 = controller 2; write 1 then 0 to
`$4016` D0 to latch, then clock out 16 bits MSB-first (B first). The last 4 of those 16 bits (word bits 3-0) = signature / device ID:
`0000` pad, `0001` mouse, `1111` Super Scope. A **17th bit** read afterwards = 1 when a device is
connected, 0 when not (manual ch. 28). If the game expects a pad, ignore input whenever the
signature is not `0000` (caution #8).

### 9.3 Accessories (Book II §4)

#### Super Scope (light gun, signature `1111`)

Wireless IR "detects where it is aimed" (light-pen principle): the receiver plugged into
**port 2** drives the external-latch pin (`$4201` D7) with raster pulses which latch the H/V
counters; read `$213C/$213D` once `$213F` bit6 (external latch flag, clear-by-read) is set.
Auto-read words: `$421A` always `$FF` (bits 3-0 = ID `1111`); `$421B`:

| Bit | Flag |
|---|---|
| 7 | trigger (pulled) |
| 6 | cursor mode (switch held) |
| 5 | multiple-shot mode (switch) |
| 4 | pause |
| 3-2 | ID (`11`) |
| 1 | null — no valid raster found (not aimed at screen); self-clears |
| 0 | noise — interference detected |

Keys: priority trigger > cursor > pause; recognized on ≥1 ms, off ≥20 ms; only trigger+cursor
may be pressed together. Cursor mode re-sends raster pulses for 5 frames (85 ms); single-shot
trigger blocks a new code for ~102 ms. Operation is not synchronized with the PPU (poll the
latch flag; no IRQ). Graphics limits: the sensor is **insensitive to red** (long phosphor decay)
and needs minimum brightness; dark screens shift the detected position right. Not usable with
MultiPlayer 5 (display error and halt).

#### Super NES Mouse (signature `0001`)

32-bit serial string (negative logic on the wire, inverted inside the console; only 24 bits
carried). Auto-read captures SD0-SD15; SD8-SD15 land in `$4218`, SD0-SD7 in `$4219`:

| Bits | Content |
|---|---|
| SD0-SD7 | unused/ID pattern |
| SD8 / SD9 | right / left button (1 = pressed) |
| SD10-SD11 | speed: `00` slow, `01` normal, `10` fast |
| SD12-SD15 | signature `0001` |
| SD16 | Y direction (0 = down, 1 = up); SD17-SD23 = Y magnitude (max `$3F`) |
| SD24 | X direction (0 = right, 1 = left); SD25-SD31 = X magnitude (max `$3F`) |

Read methods: (1) hardware reads 16 bits, software clocks the remaining 16; (2) software clocks
all 32. Speed switching is rotary (slow → normal → fast → slow): write 1 to `$4016` D0 and read,
then write 0 and read again = one step (OUT0 + CUP0 clock pulses also work). After connect or
reconnect, always switch once so the internal speed matches SD10-SD11.

#### Accessory BIOS (Book II §4-7 / §4-10)

Nintendo's diskettes ship **`MOUSE.X65`** (`mouse_read` + `speed_change`) and **`MULTI5.X65`** +
**`M_CHECK.X65`** (MultiPlayer 5). Rules (manual ch. 7/10): auto-read must be ON (`$4200` bit0),
call the routines **once per frame** after the ~215 µs auto-read window, 8-bit mode only;
`mouse_read` runs `speed_change` automatically on connect and keeps `mouse_con0/1`, `mouse_sp0/1`,
`mouse_sw0/1`, `mouse_x0/1`, `mouse_y0/1`, `mouse_swt0/1` updated; with MP5 call `MULTI5` **before**
`M_CHECK`. Without the BIOS, poll the signature every frame and tolerate device swaps mid-game
(caution #2/#3).

#### MultiPlayer 5 (3-5 player adapter)

Connects to **port 2 only**; 2P mode passes console port 2 through (and cannot be detected);
5P mode serves pads 2-5 on the adapter plus pad 1 on the console. Reading (manual ch. 9):

| PP7 (`$4201` D7) | `$4017` D0 | `$4017` D1 |
|---|---|---|
| 1 (normal) | controller 2 (→ JOY2) | controller 3 (→ JOY4, auto-read) |
| 0 | controller 4 | controller 5 (17 software clocks) |

Sequence: pulse OUT0 (`$4016` D0 = 1→0), read group 2/3, write `$4201` = `$7F` (PP7=0), clock 16
bits from `$4017` reading D0/D1 in parallel (controllers 4/5), restore `$4201` = `$FF`. PP7 rises
slowly — always read 2/3 before 4/5. Each pad shifts 17 bits: 12 buttons MSB-first
(B,Y,Select,Start,Up,Down,Left,Right,A,X,L,R) + signature `0000` + trailing connection bit
(1 = connected). MP5 has no own signature — detect in 5P mode: with PP7=1 read `$4017` D1 eight
times = `$FF`, then PP7=0 and eight more reads ≠ `$FF` (D1-based, like `M_CHECK`).
Incompatible on MP5: Super Scope (uses `$4201`), mouse (≥17 mA draw), other adapters; dissimilar
pads mix fine. Games must error-and-halt for 5P mode on port 1 and for Scope/Mouse on MP5.

---

## 10. Coprocessors (Book II, verified subset)

> Deep dives (full register maps, message handshakes, GSU instruction list, DSP-1 command table)
> live in [`SNES_COPROCESSORS.md`](SNES_COPROCESSORS.md); the GSU command set itself is in
> [`SNES_INSTRUCTION_SETS.md`](SNES_INSTRUCTION_SETS.md). This section stays at summary level.

### 10.1 SA-1

- Second **65C816 @ 10.74 MHz** (4× S-CPU), 2 KiB I-RAM (`$3000-$37FF` visible to both CPUs;
  SA-1 also sees it at `$0000-$07FF`), BW-RAM up to 2 MiB (banks `$40-$7D`), ROM ≤ 64 Mbit via
  **Super MMC** (map mode 22).
- Registers: **writes `$2200-$22FF`, reads `$2300-$23FF`** (banks `$00-$3F`/`$80-$BF`):
  `$2200` CCNT (SA-1 IRQ/NMI/reset control, messages SMEG0-3), `$2201/$2202` SIE/SIC (SNES-side
  IRQ enable/clear), `$2203-$2208` CRV/CNV/CIV (SA-1 reset/NMI/IRQ vectors), `$2209` SCNT
  (SA-1→SNES IRQ/NMI + vector select), `$220A/$220B` CIE/CIC, `$220C-$220F` SNV/SIV (SNES vectors
  seen by SA-1), `$2210-$2215` HV/linear timer (TMC, CTR, HCNT 0-340, VCNT 0-261/311),
  `$2220-$2223` CXB/DXB/EXB/FXB Super MMC bank registers, `$2224/$2225` BW-RAM image mapping,
  `$2226-$2229` write enables/protection, `$2230` DCNT (DMA control), `$2231` CDMA params,
  `$2232-$2234` SDA (DMA source), `$2235-$2237` DDA (dest), `$2238/$2239` DTC (count),
  `$223A` BBD (bitmap dest), `$223B` CBP (character conversion ptr), `$2240-$2247` banner/CCNT….
- SNES CPU sees SA-1 vectors at `00:7FB0-00:7FFF` (mapped to `FFB0-FFFF` at boot).
- Features: hardware 16×16 multiply/divide, variable-length bit unpacking (1-16 bit),
  bitmap→character (4/8 bpp) conversion DMA, HV timer IRQs.
- SA-1 carts force the S-CPU to 2.68 MHz (no 3.58 MHz fast mode).

### 10.2 Super FX (GSU)

- RISC-like GPU @ **10.74 MHz** (CLSR `$3039` bit0=1 → 21.4 MHz), 16 × 16-bit registers
  (R0-R13 general, R14 ROM pointer, R15 PC), 512-byte instruction cache, pipeline;
  **98 instructions** (MOVE/ADD/SUB/MULT/PLOT/RPIX/LDB/STB…).
- S-CPU access: registers at banks `$00-$3F`/`$80-$BF` `$3000-$32FF`:
  R0-R13 `$3000-$301B`, R14 (ROM pointer) `$301C`, R15 (PC — **write starts the GSU**) `$301E`,
  SFR `$3030` (bit0 = GO, bit1 = IRQ, Z/C/N/V flags), BRAMR `$3033`, PBR `$3034`, CFGR `$3037`
  (bit7 IRQ mask, bit0 multiplier speed), ROMBR `$3036`, SCBR `$3038` (screen base), CLSR `$3039`,
  SCMR `$303A` (bits: RON/RAN bus ownership, HT bits = screen height 128/160/192, color mode
  4/16/256), VCR `$303B`, RAMBR `$303C`, CBR `$303E`, COLR/POR (plot color/options).
- Memory: game-pak ROM at `00:8000` (2 MiB image), game-pak RAM at `$70:0000` (128 KiB), backup
  RAM `$78:0000`; S-CPU keeps ROM/RAM until SCMR RON/RAN bits hand the buses to the GSU.
- Typical flow: S-CPU writes program/config, sets RON=1, writes R15 → GSU runs → `STOP` →
  GSU raises IRQ to S-CPU, releases buses.

### 10.3 DSP-1

- 16-bit fixed-point co-processor with internal ROM command set for Mode-7-style math
  (multiply, sin/cos, vector radius/distance, 2D/3D rotate, projection, raster, attitude…).
- Communication: **command/parameter port** (write) and **status port** (read):
  - Mode 20 (LoROM): `$308000-$3FBFFF` / `$B08000-$BFBFFF` (command), `$30C000-$3FFFFF` /
    `$B0C000-$BFFFFF` (status)
  - Mode 21 (HiROM): `$006000-$0F6FFF` / `$806000-$8F6FFF` (command), `$007000-$0F7FFF` /
    `$807000-$8F7FFF` (status)
- Protocol: write command byte → write 16-bit parameters (8-bit mode until the command byte is
  taken, then 16-bit) → poll status bit0 (RQM: 1 = ready) → read 16-bit results.
  No hardware handshake — the CPU must wait between writes.
- Verified command codes: `$00` multiply (16×16), `$04` triangle (sin/cos), `$08` radius,
  `$0C` 2D rotate, `$10` float inverse, `$18` range, `$1C` polar (3D rotate), `$28` distance
  (full list: manual Table 3-2-1).

---

## 11. Boot, initialization and programming cautions

1. Power-on/reset → CIC handshake; CPU starts in **emulation mode**, PC = (`$00:FFFC`), P=`$34`,
   S=`$01FF`, PBR=`$00`.
2. Reset routine must (manual cautions #14/#15 and standard practice):
   - `SEI` (mask IRQ), `CLC` + `XCE` (enter native mode), optionally `JMP` to a bank ≥ `$80`
     so that fast-ROM and high banks are usable;
   - set up a stack (`LDA #$1FFF : TCS`), clear D (`LDA #$0000 : TCD`);
   - write the recommended **register clear** (manual ch. 26, full table in §11.1): `$2100 = $8F`
     (forced blank, full brightness), zero `$2101-$2133` (except `$2115 = $80`, `$211B/$211E = $0100`
     identity matrix, `$2130 = $30`, `$2132 = $E0`), `$4200-$420D = 0`, `$4201 = $FF`;
   - clear WRAM (`$7E0000-$7FFFFF`, at least the used portion) — **power-on RAM contents are
     indeterminate** (caution #9);
   - install vectors (`$FFEA` NMI, `$FFEE` IRQ, `$FFFC` reset already read), clear PPU ports
     (CGRAM address, OAM address), upload initial VRAM/CGRAM/OAM **while forced blank is on**;
   - release forced blank only inside VBlank, then enable NMI (`$4200 = $81` = NMI + auto-joy).
3. There is no OS: everything (sound driver boot, tile uploads) is game code — see
   `SNES_PROGRAMMING.md` §2-§6.

### 11.1 Register clear (manual ch. 26, initial settings)

Register state at power-on is unstable, so a clear is mandatory (the manual calls this a
recommendation for beginners, but every game does it). Values verified against the OCR table:

| Address | Value | Address | Value |
|---|---|---|---|
| `$2100` | `$8F` (forced blank) | `$2121` | `$00` |
| `$2101-$210C` | `$00` each | `$2122` | CGRAM data (port) |
| `$2102/$2103` | `$00` (OAM address) | `$2123-$212B` | `$00` each |
| `$2104` | OAM data (port) | `$212C-$212E` | `$00` each (`$212F` likewise) |
| `$210D-$2114` | `$00 $00` (write twice) | `$2130` | `$30` |
| `$2115` | `$80` | `$2131` | `$00` |
| `$2116/$2117` | `$00` (VRAM address) | `$2132` | `$E0` (fixed color = black) |
| `$2118/$2119` | VRAM data (port) | `$2133` | `$00` |
| `$211A` | `$00` (M7SEL) | `$4200-$420D` | `$00` each |
| `$211B/$211E` | `$00 $01` (= `$0100`, identity) | `$4201` | `$FF` |
| `$211C/$211D`, `$211F/$2120` | `$00 $00` | | |

### 11.2 Programming cautions (manual ch. 24, condensed)

| # | Caution |
|---|---|
| 1 | `$210D-$2114`, `$211B-$2120` are write/read-twice latches. If low/high state is unknown: re-set the address (OAM/CGRAM/VRAM), rewrite the low byte once before the high byte (other write-twice regs), or read `$213F` before reading H/V counters (restores low→high order) |
| 2 | Access windows: VRAM writes in forced blank or VBlank; OAM/CGRAM in forced blank, VBlank or HBlank; other registers any time, but writes outside blanking can glitch the picture and reads may return changing data |
| 3 | VRAM is 64K words addressable, 32K words installed |
| 4-5 | VRAM address auto-increments per `$2115`; the first continuous **read** after setting the address returns dummy data (read it and discard) |
| 6 | Color 0 of every CGRAM palette is transparent (any value); CGRAM color 0 (`$00`) is the backdrop (normally black) |
| 7 | Never write `$100` to OAM X (9-bit) — prohibited value (see §5.7 bug) |
| 8 | Identify the device via `$4218/$421A` bits 3-0 before interpreting pad data; pad-only games must ignore input when the ID ≠ `0000` |
| 9 | Power-on WRAM is **indeterminate** — initialize everything you use |
| 10 | SRAM: store redundant copies with checksums and compare before trusting (cart connector shocks/power loss corrupt data) |
| 11 | Hot/cold start: WRAM decays gradually after power-off — a magic value alone is not proof; checksum the payload too |
| 12 | Critical commands (erase, reset): verify the **whole 16-bit word incl. signature**; the soft-reset combo Start+Select+L+R must read exactly `$3030` (no other buttons, signature `0000`) |
| 13 | Keep critical sprites/HUD at least 2 characters (16 px) away from the screen edge (TV overscan varies) |
| 14 | Clear emulation (`CLC`+`XCE`) before any 65C816-only instruction |
| 15 | For fast-ROM, `JMP` into bank ≥ `$80` at the start of every vector handler (changes PBR) |
| 16 | After re-enabling controller reads, licensed pads may replay stale buttons for ~3 fields (50 ms) — use edge detection or ignore input for 3 fields |

### 11.3 Documented problems (manual ch. 25)

| # | Symptom | Solution |
|---|---|---|
| 1 | If general DMA finishes within the first **2.24 µs** of HBlank while HDMA runs (S-CPU ver. 1: lines 0-224/239, incl. line 0), the CPU can hang or HDMA misbeaves | General DMA only in VBlank, or start it so HDMA interrupts mid-transfer, or don't use HDMA, or time the start with the H/V timers (line = 63.5 µs, H step = 0.186 µs) |
| 2 | OBJ 0 of size 16×16/32×32/64×64 at X 0-255 plus other OBJs at negative X sets the time-over flag anyway (S-PPU1 ver. 1) | none (under investigation at time of writing) — avoid relying on the flag in that configuration |

---

## 12. Maximum limits (summary)

| Resource | Limit |
|---|---|
| Resolution | 256×224 (239 overscan); 512×224 hi-res; interlaced 448/478 effective lines |
| Colors | 65,536 total; 256 in CGRAM; on screen: up to 256 (8bpp/direct), per-palette 4/16 |
| BG layers | 4 (mode 0); 2-3 typical; 1 in mode 7 |
| Tiles in VRAM | 64 KiB (32768 words); 2bpp tile = 16 B, 4bpp = 32 B, 8bpp = 64 B |
| Tilemap | 32×32 up to 64×64 per BG (4 maps); mode 7: 128×128 |
| Sprites | 128 total; **32/scanline**, **34 tile-columns/scanline**; sizes 8×8…64×64 (16×32, 32×64) |
| Sprite palettes | 8 × 16 colors (CGRAM 128-255) |
| Windows | 2, per-layer logic OR/AND/XOR/XNOR |
| DMA | 8 channels; VBlank budget ≈ 6.1 KiB (NTSC 224) per frame |
| HDMA | 8 channels (shared with DMA); per-line register writes |
| Audio | 8 voices; BRR samples; 32 kHz; echo up to 240 ms (30 KiB buffer); 64 KiB ARAM |
| APU communication | 4 × 8-bit ports (`$2140-$2143`) |
| Work RAM | 128 KiB (`$7E0000-$7FFFFF`, first 8 KiB mirrored everywhere) |
| IRQ sources | H-timer, V-timer, cart (SA-1/GSU/Cx4…) |
| CPU | 65C816, 3.58/2.68/1.79 MHz, 16 MiB address space |
| Cartridge | ROM ≤ 4 MiB (8 MiB ExHiROM), SRAM battery-backed |

---

## References

- Nintendo — **SNES Development Manual**, Book I, §2 "Super NES Software" (ch. 2-1…2-28:
  intro/interlace, OBJ incl. X=`$100` prohibition, BG modes, mosaic, mode-7 rotation, windows,
  main/sub + color math, CG direct select, H-pseudo 512, signed multiply, H/V counter latch,
  offset change, standard controller timing, programmable I/O, absolute mult/div, H/V timer,
  DMA/HDMA, interlace, H-512, OBJ 33/35 over + priority rotation, CPU clock & memory map,
  functional block diagram, system flowchart, programming cautions #1-#16, documented problems,
  register clear, PPU registers ch. 27, CPU registers ch. 28), §3 "Super NES Sound" (ch. 3-1…3-9:
  sound source outline, BRR, I/O ports, control register, timers, DSP interface, DSP register map
  incl. ADSR/GAIN tables, SPC700 CPU organization, sound programming cautions #1-#10),
  §4 (65C816 data — not present in the OCR extract; supplemented from the WDC datasheet),
  Appendices A (PPU registers/OAM/BG/CG-RAM), B (DMA/HDMA/register summary), C (SPC700 commands),
  D (APU data-transfer procedure + boot loader).
- Nintendo — **SNES Development Manual**, Book II: §1 SA-1, §2 Super FX, §3 DSP-1, §4 accessories
  (ch. 4-1…4-10: Super Scope system/principles/receiver/graphics, mouse specifications incl.
  32-bit data string and speed switching, standard BIOS `MOUSE.X65`, accessory programming
  cautions, MultiPlayer 5 specifications + supplied BIOS `MULTI5.X65`/`M_CHECK.X65`, parts list).
  The Book II "Super NES Video Timing Information" supplement is not part of the OCR extract;
  the timing numbers used above come from Book I ch. 13/21/25.
- **snes.nesdev.org wiki**: `Timing`, `DMA registers`, `Memory map`, `ROM header`, `Backgrounds`,
  `Tiles`, `Sprites`, `Standard_controller`, `Controller_reading`, `PPU_registers`, `S-SMP`,
  `S-DSP_registers`, `BRR_samples`, `DSP-1` (used to verify CGWSEL bit 1, ENDX semantics and the
  OBJ X=-256 limit bug).
- WDC — **W65C816S datasheet** (vector tables 5-2/5-3, cycle notes, emulation-mode caveats).
- fullsnes (byuu) — SNES hardware register documentation (VMAIN translation, SETINI/HVBJOY bits,
  exception vectors).
- bsnes source (`bsnes/sfc/…`) — used to cross-check mosaic size, interrupt vectors, IRQ/NMI ack.
- Related KB files: `NES_HARDWARE.md`, `NES_PROGRAMMING.md`, `SNES_PROGRAMMING.md`,
  [`SNES_COPROCESSORS.md`](SNES_COPROCESSORS.md), [`SNES_INSTRUCTION_SETS.md`](SNES_INSTRUCTION_SETS.md).

**Unverified / flagged**: the development manual's MOSAIC size table (2×2…32×2) conflicts with
hardware tests, fullsnes and bsnes (value+1 → 1×1…16×16) — the latter is used above; manual
Book I §4 (65C816 chapter) was missing from the OCR text, so CPU details come from the WDC
datasheet and established references; mode-1 CGRAM sharing (BG1/BG2 both index entries 0-127)
was reconstructed from the garbled Appendix A note plus bsnes' palette-offset logic; the manual's
"Documented Problems" (DMA/HDMA hang, OBJ-0 time-over bug) apply to early PPU/CPU revisions.
