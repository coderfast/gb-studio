# NES_HARDWARE.md — Nintendo Entertainment System: technical hardware reference

> Hardware reference for the **Nintendo Entertainment System (NES, NES-001)** and its
> Japanese sibling, the **Family Computer (Famicom)**, covering the 2A03/2A07 CPU,
> 2C02/2C07 PPU, APU, cartridge/mapper hardware and input devices.
> Sources: nesdev.org wiki (`nesdev.org/wiki`) — primarily *NES reference guide*,
> *Programming guide*, *CPU*, *CPU memory map*, *PPU*, *PPU registers*, *PPU rendering*,
> *PPU scrolling*, *NMI*, *APU*, *APU Frame Counter*, *APU Noise*, *APU DMC*,
> *APU Mixer*, *iNES*, *MMC1*, *MMC3*, *UxROM*, *CNROM*, *AxROM*, *NROM*, *MMC5*,
> *VRC6*, *Standard controller*, *Four Score*, *Zapper*, *PPU OAM*,
> *PPU sprite evaluation*, *Nametables*, *PPU palettes*, *PPU pattern tables*.
> All facts below were verified against those pages; anything not verifiable is omitted.
> Sibling documents: `GB_HARDWARE.md`, `GBC_HARDWARE.md`, `SNES_HARDWARE.md`.

---

## 1. Overview and system specifications

| Item | NTSC NES / Famicom | PAL NES | Dendy (PAL famiclone) |
|---|---|---|---|
| CPU chip | **RP2A03** (6502 core, BCD disabled) | **RP2A07** | 2A03-compatible |
| CPU clock | **1.789773 MHz** (~559 ns/cycle) | **1.662607 MHz** (~601 ns) | **1.773448 MHz** (~564 ns) |
| Master clock | 21.477272 MHz (6×fsc), ÷12 | 26.601712 MHz, ÷16 | 26.601712 MHz, ÷15 |
| PPU chip | **2C02** (composite NTSC) | **2C07** | 2C02-compatible |
| PPU clock | master ÷4 → **3 PPU dots per CPU cycle** | ÷5 → **3.2 dots per CPU cycle** | 3.2 dots per CPU cycle |
| Picture | 256×240 pixels (240p), border 16 px left / 11 px right / 2 px down | same + PAL border (black: 1 px into top, 2 px into left/right) | as PAL |
| Scanlines / frame | **262** (0–239 visible, 240 post, 241–260 vblank, 261 pre-render) | **312** (70 vblank lines) | 51 post-render lines |
| Dots per scanline | **341** | 341 | 341 |
| CPU cycles per frame | 29780⅔ (even frames); odd frames skip one dot → 29780⅓ (average 29780.5) | 33247.5 | 35464 |
| Frame rate | ≈60.10 Hz (nominal 60) | ≈50.0 Hz | ≈50 Hz |
| VBlank length | 20 lines = 6820 PPU dots ≈ **2273 CPU cycles** | 70 lines (longer) | long |

- **RAM:** 2 KiB CPU-internal RAM (WRAM) at `$0000–$07FF`; 2 KiB **CIRAM** (PPU VRAM) for
  nametables; usually 8 KiB battery/work RAM (PRG-RAM, "WRAM") at `$6000–$7FFF` on the cartridge.
- **CHR:** up to 1 MiB pattern-table ROM (MMC5) or 8 KiB CHR-RAM on the cartridge
  (8 KiB window at a time, banked by the mapper).
- **PPU palette:** 64 entries of 6 bits (`VV HHHH` = value + hue); emphasis bits in `$2001`
  add modifiers. Practical notes: **do not use color `$0D`** ("infra-black", may break TVs),
  `$0F` is the canonical black, and the wiki notes hues `$E`/`$F` are mirrors of `$1D`
  (black). The wiki does not publish a canonical "usable color count", so none is claimed.
- **Sprites:** 64 sprites × 4 bytes (OAM), **8 per scanline**, 8×8 or 8×16 px, hardware
  priority by OAM order, sprite-0 hit detection.
- **Pattern tables:** 2 × 4 KiB (`$0000–$0FFF`, `$1000–$1FFF`), 2 bpp planar, 16 bytes/tile.
- **Nametables:** 2 × 1 KiB CIRAM presented as 4 logical screens (`$2000/$2400/$2800/$2C00`),
  mirrored by solder pads or mapper; 4-screen boards add 2 KiB VRAM on the cartridge.
- **APU:** 5 channels — 2 pulse, triangle, noise, DMC (1-bit delta PCM).
- **Cartridge:** PRG-ROM + optional CHR + mapper ASIC (bank switching, IRQ, expansion audio).

---

## 2. CPU (Ricoh 2A03 / 2A07, 6502 core)

### 2.1 Registers

| Register | Width | Role |
|---|---|---|
| `A` | 8-bit | Accumulator (ALU) |
| `X`, `Y` | 8-bit | Index registers (loops, indexed addressing) |
| `S` (SP) | 8-bit | Stack pointer; stack page at `$0100–$01FF`, grows downward from `$01FF` |
| `P` (status) | 8-bit | `NV1B DIZC` |
| `PC` | 16-bit | Program counter |

Status flags (bit 7→0): **N**egative, **V** overflow, bit5 always reads 1, **B** (only a
pushed-copy distinction, no physical register), **D** decimal, **I** IRQ disable,
**Z**ero, **C**arry.

- **Decimal mode is disabled** in the 2A03: `D` can be set/cleared (`SED`/`CLD`) and is
  pushed/pulled, but `ADC`/`SBC` ignore it and always operate in binary.
- `B` flag: pushed as **0** by NMI/IRQ, as **1** by `BRK`/`PHP`. It is the only way for an
  IRQ handler to distinguish IRQ from `BRK` (they share the `$FFFE` vector).
- Endianness: 16-bit values are **little-endian**.

### 2.2 Instruction set highlights

- 151 official opcodes / 56 instructions; standard 6502 addressing modes:
  implied, accumulator, immediate, zero page (±X/±Y), absolute (±X/±Y), indirect,
  indexed-indirect `(zp,X)`, indirect-indexed `(zp),Y`, relative (branches).
- **Page-crossing penalty:** indexed absolute reads (`LDA abs,X` etc.) take **+1 cycle**
  when the effective address crosses a 256-byte page; branches cost +1 when taken and
  +1 more when the target crosses a page (2/3/4 cycles total).
- Read-modify-write instructions (`INC`, `ASL`, `ROR`, …) perform **two writes** to the
  target address (old value, then new value) — relevant to mapper write-quirks (MMC1
  ignores consecutive-cycle writes; see §6.3).
- **Unofficial opcodes** exist and work on the 2A03 identically to NTSC/PAL (e.g. `LAX`,
  `SAX`, `DCP`, `ISC`, `SLO`, `RLA`, `SRE`, `RRA`, `SBC $EB`, multi-byte `NOP`s); several
  are unstable/revision-dependent. Emulators and assemblers (asm6, ca65 `.setcpu`)
  support them; commercial games rarely rely on the unstable ones.
- Every CPU cycle is either a read or a write cycle (basis for bus-conflict and DMA analysis).

### 2.3 Interrupts

| Interrupt | Vector | Trigger on NES |
|---|---|---|
| **NMI** | `$FFFA–$FFFB` | PPU: `/NMI` low while **vblank flag set AND NMI enable (`$2000.7`) set**; vblank flag set at scanline 241, dot 1; edge-sensitive |
| **RESET** | `$FFFC–$FFFD` | Power-on/reset; suppresses stack writes, decrements `S` 3×, forces `I=1` |
| **IRQ / BRK** | `$FFFE–$FFFF` | Level-sensitive; sources: APU frame counter (`$4017`), DMC end-of-sample IRQ, mapper IRQs (MMC3, VRC6, FDS, MMC5), expansion audio chips |

- NMI is edge-triggered: toggling `$2000.7` 0→1 while the vblank flag is 1 fires an NMI
  immediately — read `$2002` first to clear the flag before enabling NMI.
- `CLI`/`SEI`/`PLP` change `I` **after** interrupt polling → the effect is delayed one
  instruction; `RTI` takes effect immediately.
- Interrupt hijacking: an NMI arriving during the first 4 ticks of `BRK` redirects the
  vector to NMI while still pushing `B=1` (used as a diagnostic trick).
- **OAM DMA (`$4014` write):** suspends the CPU and copies 256 bytes from page
  `$NN00` to OAM via 256 read/write pairs — **513 cycles (514 if the write ends on an
  odd CPU cycle)**, plus the cycle of the write itself. Must run in vblank or forced blank.
- **DMC DMA:** each sample-byte fetch halts the CPU **1–4 cycles** (stalls), affecting
  cycle-timed code and OAM DMA alignment (see §8 of `NES_PROGRAMMING.md`).

---

## 3. Memory map (CPU address space)

| Range | Size | Device |
|---|---|---|
| `$0000–$07FF` | 2 KiB | Internal RAM (WRAM). `$0000–$00FF` zero page, `$0100–$01FF` stack; `$0200–$02FF` conventionally the OAM shadow buffer |
| `$0800–$1FFF` | 3× 2 KiB | Mirrors of `$0000–$07FF` (incomplete decoding) |
| `$2000–$2007` | 8 B | PPU registers (see §4.1) |
| `$2008–$3FFF` | 8 KiB−8 B | Mirrors of `$2000–$2007` (every 8 bytes; e.g. write `$3456` = write `$2006`) |
| `$4000–$4013` | 20 B | APU registers (see §5) |
| `$4014` | 1 B | OAM DMA (write) |
| `$4015` | 1 B | APU status/control (read/write) |
| `$4016` | 1 B | Controller 1 strobe (write) / status (read) |
| `$4017` | 1 B | APU frame counter (write) / Controller 2 status (read) |
| `$4018–$401F` | 8 B | APU/I-O test mode (normally disabled) |
| `$4020–$FFFF` | ~48 KiB | Cartridge space: PRG-ROM, PRG-RAM (`$6000–$7FFF` typical), mapper registers |
| `$FFFA–$FFFF` | 6 B | Vectors: NMI, RESET, IRQ/BRK — **supplied by the cartridge** |

Notes:

- Unmapped reads return **open bus** (last value on the data bus, usually `$40` for
  controller-port reads — some games depend on this).
- Cartridges must place vectors (and usually a reset stub) in **every bank** unless a
  mapper fixes `$C000–$FFFF` (or `$E000–$FFFF`) to a constant bank.
- `$4015` is the only register internal to the CPU (its read does not appear on the
  external bus, so it does not affect open bus).
- DPCM samples practically live in `$C000–$FFF0` (start = `$C000 + A×64`; playback wraps
  `$FFFF→$8000`), overlapping PRG-ROM — see §5.1 (DMC).

---

## 4. PPU (2C02 / 2C07)

### 4.1 Programmer-visible registers (`$2000–$2007`)

| Name | Addr | Bits | Type | Function |
|---|---|---|---|---|
| PPUCTRL | `$2000` | `VPHB SINN` | W | **V**blank NMI enable; ma**P**er/slave (bit6, never set on stock consoles — may damage PPU); **H** sprite height (0=8×8, 1=8×16); **B** background pattern table (`0=$0000`, `1=$1000`); **S** sprite pattern table (8×8 only); **I** VRAM increment (0=+1 across, 1=+32 down); **NN** base nametable (0=`$2000`,1=`$2400`,2=`$2800`,3=`$2C00` = scroll bits 8) |
| PPUMASK | `$2001` | `BGRs bMmG` | W | emphasis **B**lue/**G**reen/**R**ed (R/G swapped on PAL/Dendy); **s**prite enable; **b** background enable; **M** show sprites in leftmost 8 px; **m** show BG in leftmost 8 px; **G** greyscale (color AND `$30`) |
| PPUSTATUS | `$2002` | `VSOx xxxx` | R | **V** vblank (set line 241 dot 1, cleared on read or line 261 dot 1); **S** sprite-0 hit; **O** sprite overflow (buggy); read **resets the `$2005/$2006` write latch `w`**; low bits = open bus / 2C05 ID |
| OAMADDR | `$2003` | `AAAA AAAA` | W | OAM address; normally write `$00` before DMA. Writes can corrupt OAM on 2C02G (sprites 8/9 copied over target row) |
| OAMDATA | `$2004` | `DDDD DDDD` | RW | OAM data; write increments OAMADDR, read does not; too slow for full updates — use `$4014` |
| PPUSCROLL | `$2005` | `XXXX XXXX` / `YYYY YYYY` | W×2 | X then Y scroll (low 8 bits; bit 8 in PPUCTRL bits 1-0) |
| PPUADDR | `$2006` | `..AA AAAA AAAA AAAA` | W×2 | VRAM address, high byte first; 14 bits used (bits 14-15 ignored); second write copies `t`→`v` |
| PPUDATA | `$2007` | `DDDD DDDD` | RW | VRAM data; address auto-increments by 1 or 32 after access |
| OAMDMA | `$4014` | `AAAA AAAA` | W | Source page high byte for 256-byte OAM copy (§2.3) |

**Internal I/O latch:** any PPU port access (including write-only ones) fills an 8-bit
dynamic latch; reading a write-only register returns that latch. At least one bit **decays
after ~3–30 ms** (faster when warm) — never poll write-only registers.

**PPUDATA read buffer:** reads return the *previous* buffered byte (one-read delay);
prime with a dummy read after setting `$2006`. Palette reads (`$3F00–$3FFF`) on later PPUs
(2C02G/H, PAL) return immediately instead — but are unreliable across console/CPU-PPU
alignments; don't depend on them. A DMC DMA coinciding with a `$2007` read can cause an
extra increment (skipped byte).

### 4.2 Scrolling internals: the `v`, `t`, `x`, `w` registers

```
15 14 13 12 11 10  9  8  7  6  5  4  3  2  1  0
  y  y  y  N  N  Y  Y  Y  Y  Y  X  X  X  X  X  X
  |--fine Y--| |-NT-| |---coarse Y---| |--coarse X--|
```

- **`v`** (15-bit): current VRAM address / rendering position. **`t`** (15-bit): temporary
  address = top-left tile of the screen. **`x`** (3-bit): fine X (pixel within tile).
  **`w`** (1-bit): shared `$2005/$2006` write toggle; reading `$2002` resets it to 0.
- Write mappings (verified on nesdev):

| Access | Effect |
|---|---|
| `$2000` write | `t` bits 10-11 ← data bits 0-1 (nametable select) |
| `$2002` read | `w` ← 0 |
| `$2005` 1st write | `t` coarse X ← bits 7-3; `x` ← bits 2-0; `w` ← 1 |
| `$2005` 2nd write | `t` fine Y + coarse Y ← data; `w` ← 0 |
| `$2006` 1st write | `t` bits 13-8 ← data bits 5-0; **bit 14 of `t` forced to 0**; `w` ← 1 |
| `$2006` 2nd write | `t` bits 7-0 ← data; `w` ← 0; after 1–1.5 dots **`v` ← `t`** |
| `$2007` R/W (not rendering) | `v` += 1 or 32 (PPUCTRL bit 2) |
| dot 256 of each line | coarse Y increment (with fine Y rollover, attribute-skip wrap) |
| dot 257 | horizontal bits of `t` copied into `v` |
| dots 280-304, pre-render | vertical bits of `t` copied into `v` (full scroll reload) |

- Coarse X wrap: at 31 → 0 and `v ^= $0400` (horizontal nametable switch). Coarse Y wrap:
  29 → 0 + `v ^= $0800`; 31 → 0 **without** nametable switch (rows 30-31 are attribute space).
- Because `$2006` second write immediately loads `v`, **scroll must be re-written after any
  `$2006` use** — set `$2000`/`$2005` last in vblank.

### 4.3 Frame timing and rendering pipeline

Per scanline (NTSC, 341 dots):

| Dots | Activity |
|---|---|
| 0 | idle (address bus shows next BG low-tile fetch) |
| 1–64 | **secondary OAM clear** (32 bytes → `$FF`) |
| 65–256 | **sprite evaluation** (odd cycles read primary OAM, even cycles write secondary OAM); BG fetches: 4 fetches per 8 dots (nametable byte, attribute byte, pattern low, pattern high+8) |
| 257–320 | **sprite tile fetches**: 8 sprites × 8 dots (Y/tile/attr/X from secondary OAM, then 2 pattern fetches per sprite); OAMADDR forced to 0 |
| 321–336 | BG prefetch of first two tiles of next scanline (+ a 34th fetch pair used by some mappers for IRQ timing) |
| 337–340 | two unused NT fetches |

- Shift registers: two 16-bit pattern shift registers (2 bits/pixel) + attribute latches;
  `fine_x` selects the output bit. Reloaded at dots 9, 17, …, 257.
- Sprite/BG priority mux: both transparent → backdrop (`$3F00`); sprite pixel wins if its
  priority bit = 0 (in front) or BG pixel is transparent; among sprites, **lower OAM index
  wins** (hence the "sprite priority quirk": a background-priority sprite can occlude a
  foreground sprite behind it).
- Pre-render line 261: refills shift registers, copies `t`→`v` (H at 257, V at 280–304),
  and **clears vblank/sprite-0/overflow flags at dot 1**. On **odd frames** with rendering
  enabled, dot 339→0 jump skips one dot (89341-dot frame) — cause of NTSC "dot crawl".
- **Sprite evaluation** (per visible line): scans OAM for sprites whose Y range covers the
  next scanline (an 8×8 sprite at Y is drawn on lines Y+1 … Y+8); the first 8 are copied to
  secondary OAM. After 8 are found the search for a 9th continues with a
  **hardware bug**: it increments the byte index diagonally (`m` increments), causing both
  false positives and false negatives on the **sprite overflow flag** (`$2002.5`). Games
  that exploit this exist (*Sprite overflow games* on the wiki).
- **OAM is DRAM**: refreshed every scanline while rendering is on; decays ~within a few ms
  when off (NTSC vblank ~1.3 ms is safe; PAL forces a refresh 24 scanlines after NMI, so
  PAL OAM DMA must happen at the **start** of vblank).

### 4.4 Sprite 0 hit (`$2002.6`)

Set immediately when an opaque (pattern bits ≠ `%00`) pixel of **sprite 0** overlaps an
opaque background pixel. One detection per frame (cleared on pre-render dot 1).

Does **not** trigger when:

- BG or sprite rendering disabled in `$2001` (including x=0–7 if the corresponding left
  column is hidden);
- x = 255 (pipeline quirk);
- either pixel is transparent (`%00` — color index 0; palette contents are irrelevant);
- the hit already occurred this frame.

Independent of: sprite priority (works from behind), actual colors used. Primary use is
**mid-screen timing** (status-bar scroll split); see `NES_PROGRAMMING.md` §3.

### 4.5 VRAM layout: nametables, attributes, pattern tables, palettes

**Nametable** = 1024 bytes: 32×30 tile indices (`$000–$3BF`) + 64 attribute bytes
(`$3C0–$3FF`). Base addresses: `$2000`, `$2400`, `$2800`, `$2C00`.

**Mirroring** (CIRAM A10 wired to PPU A10/A11, or mapper-controlled):

| Mode | Mapping | Example |
|---|---|---|
| Horizontal arrangement ("vertical mirroring"; iNES flags6 bit0 = 1; CIRAM A10 = PPU A10) | `$2000`=`$2800`, `$2400`=`$2C00` | side-by-side screens → horizontal scroll (Super Mario Bros.) |
| Vertical arrangement ("horizontal mirroring"; bit0 = 0; CIRAM A10 = PPU A11) | `$2000`=`$2400`, `$2800`=`$2C00` | stacked screens → vertical scroll (Kid Icarus) |
| Single-screen (1-screen A/B) | all four point to one 1 KiB page | AxROM / MMC1 mode |
| 4-screen | extra 2 KiB VRAM on cartridge | Gauntlet, Rad Racer 2 |

**Attribute table:** each byte covers 32×32 px (4×4 tiles); 2 bits per 16×16 px quadrant
(top-left = bits 1-0, top-right 3-2, bottom-left 5-4, bottom-right 7-6). Address =
nametable base + `$3C0` + `(row/4)*8 + (col/4)`.

**Pattern tables:** 2 bpp planar; each tile = 8 bytes plane 0 (bit0 of color) + 8 bytes
plane 1 (bit1). Address decode: `0HNNNN NNNNPyyy` (H = table half, N = tile #,
P = plane, y = row). Selected by PPUCTRL bits 4 (BG) and 3 (8×8 sprites); 8×16 sprites
take the half from OAM tile bit 0.

**Palette RAM** `$3F00–$3F1F` (mirrored through `$3F00–$3FFF`):

| Range | Contents |
|---|---|
| `$3F00` | **backdrop / universal background** (shown wherever BG+sprite transparent) |
| `$3F01–$3F0F` | 4 background subpalettes × 3 usable colors (entry 0 of each = transparent index) |
| `$3F10/$3F14/$3F18/$3F1C` | mirror `$3F00/$3F04/$3F08/$3F0C` (shared storage) |
| `$3F11–$3F1F` | 4 sprite subpalettes (indices 4–7) |

Final pixel index = `SAAPP` (S=BG/sprite, AA=2-bit attribute, PP=2-bit pattern) → 6-bit
color. **Greyscale** (`$2001.0`) ANDs output with `$30` (grey column only). **Emphasis**
bits darken the other two channels; bit order R/G is swapped on PAL/Dendy, and RGB PPUs
(2C03/2C04/2C05) behave differently.

When rendering is disabled and `v` points at `$3F00–$3FFF`, the PPU continuously displays
that palette entry (backdrop override trick).

### 4.6 PAL / hardware differences

- 312 scanlines, 70 vblank lines, 3.2 PPU dots per CPU cycle, ~50 Hz.
- OAM forced refresh 24 scanlines after NMI → OAM DMA window is narrower.
- Emphasis R/G bits swapped; different border behavior (black, cropped edges).
- Palette/emphasis games and `$0D` games are catalogued on the wiki (*Errata*, *Colour
  emphasis games*).

---

## 5. APU (audio, inside the 2A03/2A07)

### 5.1 Register map (`$4000–$4017`)

| Channel | Registers | Units |
|---|---|---|
| Pulse 1 | `$4000–$4003` | timer, length counter, envelope, sweep |
| Pulse 2 | `$4004–$4007` | same |
| Triangle | `$4008–$400B` | timer, length counter, **linear counter** |
| Noise | `$400C–$400F` | timer, length counter, envelope, 15-bit LFSR |
| DMC | `$4010–$4013` | timer, memory reader, sample buffer, 7-bit output |
| Status | `$4015` | enable/status (read clears **frame** IRQ, not DMC IRQ) |
| Frame counter | `$4017` | sequencer mode + IRQ inhibit |

**Pulse (`$4000/$4004` = `DDLC VVVV`):** duty (0=12.5%, 1=25%, 2=50%, 3=75%), length
halt/envelope loop, constant volume, volume/envelope divider.
**`$4001/$4005` = `EPPP NSSS`:** sweep enabled, period, negate, shift — pitch slides; the
channel is silenced when the sweep target leaves the 11-bit range or the period < 8.
**`$4002/$4006`** timer low; **`$4003/$4007` = `LLLL LTTT`:** length index + timer high;
writing also restarts the envelope and **resets the pulse phase** (write only the low byte
for vibrato to avoid clicks).

Frequency: `f = fCPU / (16 × (t + 1))`, `t = fCPU/(16f) − 1`; `t < 8` silences the channel.
`fCPU` = 1.789773 MHz (NTSC) / 1.662607 MHz (PAL).

**Triangle (`$4008` = `CRRR RRRR`):** linear counter reload value (7-bit); `C` also acts as
length halt. `$400B` = `LLLL LTTT` (sets linear-reload flag). 32-step wave, **no volume
control**; pitch = pulse formula ÷ 2 (one octave lower for same `t`). Silencing just halts
it (last value persists).

**Noise (`$400C` = `--LC VVVV`, `$400E` = `M--- PPPP`, `$400F` = `LLLL L---`):**
15-bit LFSR; feedback = bit0 XOR (bit6 if mode M else bit1); power-up value 1; 32767-step
pseudo-random sequence (or 31/93-step periodic buzz when M=1).

| P | NTSC CPU cycles | PAL |
|---|---|---|
| `$0–$7` | 4, 8, 16, 32, 64, 96, 128, 160 | 4, 8, 14, 30, 60, 88, 118, 148 |
| `$8–$F` | 202, 254, 380, 508, 762, 1016, 2034, 4068 (2046 on earliest 2A03) | 188, 236, 354, 472, 708, 944, 1890, 3778 |

**DMC (`$4010` = `IL-- RRRR`):** IRQ enable, loop, rate index. `$4011` = direct 7-bit
output (raw PCM / crude volume control — SMB uses it to duck triangle/noise).
`$4012` sample start = **`$C000 + A×64`**; `$4013` length = **`L×16 + 1`** bytes; playback
via `$4015.4`. Deltas read LSB-first; counter clamps at 0/127. Each byte fetch = DMC DMA
stall of 1–4 CPU cycles. End-of-sample sets IRQ if `I=1` (cleared by any `$4015` write or
`$4010.7=0`); loop flag prevents IRQ.

| Rate | NTSC periods (CPU cycles) | PAL |
|---|---|---|
| `$0–$7` | 428, 380, 340, 320, 286, 254, 226, 214 | 398, 354, 316, 298, 276, 236, 210, 198 |
| `$8–$F` | 190, 160, 142, 128, 106, 84, 72, 54 | 176, 148, 132, 118, 98, 78, 66, 50 |

**`$4015` write = `---D NT21`:** enables each channel (writing 0 forces its length counter
to 0 = silence; DMC bit 0 aborts the sample, 1 restarts only if bytes-remaining = 0) and
clears the DMC IRQ flag. **Read = `IF-D NT21`:** DMC IRQ, frame IRQ, DMC active, length
counter > 0 per channel; read clears the **frame** IRQ flag only.

**Length counter table** (index = bits 7-3 of `$4003/$4007/$400B/$400F`; ticks at ≈120 Hz
NTSC / ≈100 Hz PAL):

| Idx | Ticks | Idx | Ticks | Idx | Ticks | Idx | Ticks |
|---|---|---|---|---|---|---|---|
| `$00` | 10 | `$08` | 160 | `$10` | 12 | `$18` | 192 |
| `$01` | 254 | `$09` | 8 | `$11` | 16 | `$19` | 24 |
| `$02` | 20 | `$0A` | 60 | `$12` | 24 | `$1A` | 72 |
| `$03` | 2 | `$0B` | 10 | `$13` | 18 | `$1B` | 26 |
| `$04` | 40 | `$0C` | 14 | `$14` | 48 | `$1C` | 16 |
| `$05` | 4 | `$0D` | 12 | `$15` | 20 | `$1D` | 28 |
| `$06` | 80 | `$0E` | 26 | `$16` | 96 | `$1E` | 32 |
| `$07` | 6 | `$0F` | 14 | `$17` | 22 | `$1F` | 30 |

### 5.2 Frame counter (`$4017`, bits `MI.. ....`)

Sequencer clocked every 2 CPU cycles; quarter-frame (envelopes + triangle linear counter)
and half-frame (length counters + sweep) clocks:

| Step | NTSC APU cycles | PAL | Q | H | IRQ (4-step only) |
|---|---|---|---|---|---|
| 1 | 3728 | 4156 | ✓ | | |
| 2 | 7456 | 8313 | ✓ | ✓ | |
| 3 | 11185 | 12469 | ✓ | | |
| 4 | 14914 | 16626 | ✓ | ✓ | set if `I`=0 |
| 5 (5-step) | 18640 | 20782 | ✓ | ✓ | never |

- 4-step (M=0) free-runs; IRQ flag every **29830 CPU cycles NTSC** (33254 PAL) ≈ 60.0 Hz —
  0.166% slower than the PPU frame (29780.5 CPU cycles). Cleared by `$4015` read or
  `$4017` write with `I=1`.
- 5-step (M=1): no IRQ; writing M=1 also immediately generates Q+H clocks. Writing
  `$4017` resets the sequencer (effects 3–4 CPU cycles later) — writing M=1 in NMI is the
  standard way to sync APU envelopes to the video frame (gives ~7454 cycles of slack).
- Power-on/reset acts like writing `$00` to `$4015` (all silenced); the frame IRQ is
  **enabled at power-up** → init code must write `$40` to `$4017`.

### 5.3 Mixer

Non-linear (each channel has its own DAC):

```
output = pulse_out + tnd_out
pulse_out = 95.88 / (8128 / (pulse1 + pulse2) + 100)
tnd_out   = 159.79 / (1 / (triangle/8227 + noise/12241 + dmc/22638) + 100)
```

(pulse1/2, triangle, noise are 0–15; dmc 0–127; group of all-zero → 0.) Consequence: a
high `$4011` DMC level **reduces** triangle/noise volume (used as a volume control in SMB).
Hardware filters: 90 Hz first-order HP + 14 kHz first-order LP (Famicom: 37 Hz HP only).

### 5.4 NSF (NES Sound Format) — brief

Header (offsets verified): magic `'N','E','S','M',$1A`, version, total songs, starting song
(1-based), load/init/play addresses (`$8000–$FFFF`), 32-byte name/artist/copyright,
NTSC play speed in µs (`$06E`), 8 bank-init bytes (`$070`, → `$5FF8–$5FFF` if any nonzero),
PAL speed (`$078`), PAL/NTSC bits (`$07A`), expansion-chip bits (`$07B`: VRC6/VRC7/FDS/
MMC5/N163/Sunsoft 5B/VT02+), then the program image.
**INIT** is called with `A` = song number (0-based) and `X` = 0 (NTSC) / 1 (PAL); player
must first zero `$0000–$07FF`/`$6000–$7FFF`, write `$00` to `$4000–$4013`, `$00` then `$0F`
to `$4015`, `$40` to `$4017`, set banks, then `JSR init` (must end `RTS`). **PLAY** is
called at `1000000 / speed` Hz (60.002 Hz = 16666 µs; 60.099 Hz = 16639 µs; 50 Hz PAL).
Players: **NSFPlay**, the built-in NSF players of Mesen/FCEUX/Nestopia; NSFs are also
produced by tracker exports (FamiTracker / 0CC-Famitracker). Extensions: NSFe
(playlist/metadata), NSF2 (IRQ, metadata).

---

## 6. Cartridge and mappers

### 6.1 iNES header (16 bytes)

| Bytes | Field |
|---|---|
| 0–3 | `$4E $45 $53 $1A` (`"NES"`, MS-DOS EOF) |
| 4 | PRG-ROM size in **16 KiB** units |
| 5 | CHR-ROM size in **8 KiB** units (**0 = CHR-RAM**, usually 8 KiB) |
| 6 | Flags 6: bit0 nametable arrangement (0 = vertical arrangement / "horizontal mirrored", CIRAM A10 = PPU A11; 1 = horizontal arrangement / "vertically mirrored", CIRAM A10 = PPU A10), bit1 battery PRG-RAM at `$6000`, bit2 512-byte trainer (at `$7000`, stored before PRG), bit3 4-screen, bits 7-4 mapper low nibble |
| 7 | Flags 7: bit0 Vs. UniSystem, bit1 PlayChoice-10, bits 3-2 = `%10` → NES 2.0, bits 7-4 mapper high nibble |
| 8 | PRG-RAM size in 8 KiB units (0 ⇒ 8 KiB for compatibility; rarely used) |
| 9 | TV system (0 NTSC, 1 PAL; rarely honored) |
| 10 | unofficial: TV system (0 NTSC, 2 PAL, 1/3 dual), bit 4 = PRG-RAM absent, bit 5 = bus conflicts |
| 11–15 | padding (old tools wrote "DiskDude!" here → corrupts mapper high nibble; if bytes 12–15 are nonzero and not NES 2.0, mask the high nibble) |

File layout: 16-byte header → optional 512-byte trainer → PRG (`16384×x`) → CHR
(`8192×y`) → optional PlayChoice data. **NES 2.0** (byte 7 `%00001000`) extends to 12-bit
mappers (0–4095), submappers, exponent-multiplier ROM sizes, precise PRG/CHR-RAM sizes and
TV system byte — recommended for new dumps.

### 6.2 CHR ROM vs CHR RAM, PRG RAM, bus conflicts

- **CHR-ROM:** read-only pattern tables on the cartridge; swapped in 1–8 KiB windows by
  the mapper. **CHR-RAM:** 8 KiB (rarely 32 KiB) of VRAM written through `$2006/$2007`
  (header byte 5 = 0).
- **PRG-RAM:** typically 8 KiB at `$6000–$7FFF`, battery-backed for saves (flag 6 bit 1).
- **Bus conflicts:** on some boards the write to a mapper register is ANDed with the ROM
  byte at that address (CPU drives the bus while ROM also drives it). UxROM (original),
  CNROM, AMROM/AOROM are subject to it; MMC1/MMC3 are not. Workaround: write to an address
  whose ROM content contains the needed bits (or `AND` intentionally). NES 2.0 submappers
  specify the behavior.

### 6.3 Main mappers

| # | Name | PRG | CHR | Mirroring | IRQ | Typical games |
|---|---|---|---|---|---|---|
| **0** | **NROM** | 16 KiB×2 fixed (`$8000` first, `$C000` last; NROM-128 mirrors) | 8 KiB fixed | hardwired H/V | no | Super Mario Bros., Tetris, Balloon Fight |
| **1** | **MMC1 (SxROM)** | 2×16 KiB switchable, or 32 KiB; last-bank fix mode | 4+4 KiB or 8 KiB (128 KiB max) | **H/V/1-screen via register** | no | The Legend of Zelda, Metroid, Mega Man 2, Final Fantasy |
| **2** | **UxROM** | 16 KiB switchable at `$8000`, **last bank fixed at `$C000`** | 8 KiB CHR-**RAM** (usually) | hardwired H/V | no | Mega Man, Castlevania, Contra, DuckTales, Metal Gear |
| **3** | **CNROM** | 32 KiB fixed | 8 KiB window into up to 32 KiB CHR-ROM (4 banks) | hardwired H/V | no | many early titles (CHR banking only) |
| **4** | **MMC3 (TxROM)** | 8+8+16 KiB (R6/R7, last two banks fixed by default) | 2×2 KiB + 4×1 KiB (CHR A12 inversion) | register (H/V) or 4-screen | **scanline (A12)** | Super Mario Bros. 3, Mega Man 3–6, Kirby's Adventure |
| **5** | **MMC5 (ExROM)** | up to 1 MiB, 8/16/32 KiB modes | up to 1 MiB, 1/2/4/8 KiB | arbitrary + fill mode + vertical split | scanline | Castlevania III (US), Just Breed, Uncharted Waters |
| **7** | **AxROM** | 32 KiB switchable at `$8000–$FFFF` | 8 KiB CHR-RAM | **single-screen, register bit** | no | Battletoads, Willow |

**MMC1 (mapper 1) — serial interface:** all writes to `$8000–$FFFF` go to one 5-bit shift
register, LSB first. **Bit 7 set** in a write resets the shift register *and* sets
control bits 3-2 (`control |= $0C`, fixing the last PRG bank at `$C000`). After five
writes, the value latches into the register selected by address bits 14-13
(`$8000` control, `$A000` CHR0, `$C000` CHR1, `$E000` PRG). Control `CPPMM`:
nametable (0=1-screen A, 1=1-screen B, 2=horizontal, 3=vertical), PRG mode (0/1 = 32 KiB
at `$8000`, 2 = fix first at `$8000` + switch `$C000`, 3 = switch `$8000` + fix last),
CHR mode (0 = 8 KiB, 1 = two 4 KiB banks). Consecutive-cycle writes after the first are
ignored (so `RMW` instructions can be used deliberately, e.g. `INC` as a reset trick).

**MMC3 (mapper 4) — registers (all write-only, even/odd pairs):**

| Address | Register |
|---|---|
| `$8000/$8001` | Bank select `CPMx xRRR` (R0-R5 CHR 2/1 KiB, R6/R7 PRG 8 KiB) / bank data |
| `$A000/$A001` | nametable arrangement (0=horizontal, 1=vertical) / PRG-RAM enable+protect |
| `$C000/$C001` | IRQ latch / IRQ reload (clears counter; reloads at next PPU cycle ~260) |
| `$E000/$E001` | IRQ disable + acknowledge / IRQ enable |

Bank-select bit 7 = CHR A12 inversion, bit 6 = PRG mode (swaps `$8000`/`$C000` windows).
R6/R7 ignore the top 2 bits (512 KiB max PRG); R0/R1 ignore bit 0 (2 KiB granularity).
**Scanline IRQ:** counter clocks on filtered **PPU A12 rising edges** — reliable when BG
uses pattern table `$0000` and sprites `$1000` (one rise per scanline, at dot ~260);
8×16 sprite mode makes A12 timing sprite-dependent and must be analyzed carefully.
Reset vector must be in `$E000–$FFFF` (fixed last bank).

**AxROM (7):** write `xxxM xPPP` to `$8000–$FFFF`: PPP = 32 KiB PRG bank, M = which
1 KiB VRAM page backs **all four** nametables.

**MMC5 (5) brief:** 4 PRG modes / 4 CHR modes, 128 KiB WRAM mappable into `$8000–$DFFF`,
8×8→16 hardware multiplier (`$5205/$5206`), scanline IRQ (`$5203/$5204`), monitors PPU
registers, vertical-split mode (`$5200`), extended attributes via internal RAM
(`$5C00–$5FFF`), and **expansion audio** at `$5000–$5015`.

**VRC6 (24/26) brief:** Konami ASIC — 16 KiB + 8 KiB + fixed 8 KiB PRG, eight 1 KiB CHR
banks, switchable mirroring, scanline IRQ, and expansion audio registers at
`$900x/$A00x/$B000-$B002` (2 pulse channels + sawtooth). Mapper 24 (VRC6a) vs 26 (VRC6b)
swap address lines A0/A1. Games: Akumajō Densetsu (Castlevania III JP), Madara, Esper Dream 2.

Other families (brief): VRC4/7, FDS (disk system, its own audio + IRQ), MMC6 (SMB3 dump
variant), Namco 163, Sunsoft 5B, UNROM 512, MMC3 clones — see the wiki *Mappers* index.

---

## 7. Controllers and input devices

### 7.1 Standard controller (port 1 → `$4016`, port 2 → `$4017`)

- **Strobe:** write bit 0 of `$4016`. While strobe = 1 the controller's 4021 shift register
  continuously reloads from the buttons (reads always return A). Strobe 1→0 latches; each
  subsequent **read of `$4016`/`$4017` shifts out one bit on D0**.
- **Bit order:** `A, B, Select, Start, Up, Down, Left, Right` — the first read after the
  strobe returns A (conventionally stored with A in bit 7 of the buttons byte).
  After 8 bits, official controllers return 1s; third-party pads may return 0s.
- Upper bits (D7-D5) are undriven → open bus (usually `$40`/`$41`); games like Paperboy
  depend on that.
- A read of D0 = 1 means pressed (the pad inverts the 4021 output).

```asm
; Minimal controller-1 read (132 cycles; ca65-ish syntax)
readjoy:
    lda #$01
    sta $4016        ; strobe on (also loads ring counter into buttons)
    sta buttons
    lsr a            ; A = 0
    sta $4016        ; strobe off
@loop:
    lda $4016        ; D0 = next button
    lsr a            ; bit → carry
    rol buttons      ; shift into buttons, bit 7 → carry
    bcc @loop        ; exits after 8 bits (0 shifted out)
    rts
```

- **DPCM conflict (NTSC only):** a DMC DMA during the read sequence can clock the joypad
  and **delete one bit**, shifting the report → phantom **Right** presses. Fixes: read the
  pad twice quickly and re-read until two consecutive reads match (gap must be < fastest
  DMC period − 4 = 424 cycles), or the OAM-DMA-based method (see
  `NES_PROGRAMMING.md` §7). PAL 2A07 does not have this bug.
- **Turbo controllers** (NES Max/Advantage): internal 15–30 Hz oscillator toggles selected
  buttons; they must **not** toggle per strobe (games that poll until two identical reads
  would hang).
- **Famicom:** hardwired pad 2 lacks Start/Select (reads 0) and has a microphone on
  `$4016` D2; expansion port reports on D1 (many games OR D0+D1).

### 7.2 Zapper

- Works in either port (usually port 2). NES: **trigger = bit 4, light sense = bit 3** of
  `$4016`/`$4017`; light bit = **0 when light detected**, 1 otherwise; trigger = 1 at
  half-pull. Famicom: always `$4017`. Vs. System: serial protocol on D0 with inverted
  light sense.
- The photodiode stays "on" ~26 scanlines for pure white, ~19 for dark gray; games blank
  the screen (except the target) and check the light bit during the target's scanlines.

### 7.3 NES Four Score

Plugs into both ports; reads 24 bits per port instead of 8:

| Port | Bits 0-7 | Bits 8-15 | Bits 16-23 (signature) |
|---|---|---|---|
| `$4016` | pad 1 | pad 3 | `000 1 0000` (bit 19 = 1) |
| `$4017` | pad 2 | pad 4 | `00 1 00000` (bit 18 = 1) |

Bits 24+ = 1s. The signature "1" sits at bit 19 on `$4016` and bit 18 on `$4017`
(the Hori adapter has the signature in the opposite position; standard pads return 1s
everywhere after the report). Two turbo switches (~2-frame period) force
A/B bits to 0. NES Satellite = wireless variant with a Zapper mode switch.

---

## 8. Power-on, reset, and initialization behavior

1. **RESET:** `I=1`, `S` decremented 3× without writes, PC ← `($FFFC)`. APU acts as if
   `$4015 ← 0` (channels silenced) but the **frame IRQ is enabled**; mapper state is
   largely undefined (MMC3 R6/R7/$8000 unspecified → vectors must live in the fixed bank).
2. **PPU warm-up:** PPU starts rendering immediately but **ignores writes to `$2000`,
   `$2001`, `$2005`, `$2006` until the first pre-render scanline** ≈ **29658 NTSC CPU
   cycles / 33132 PAL cycles** after reset (front-loader power-on). Hence: wait for **two
   vblank flags** via `$2002` bit 7 before touching those registers.
3. **Canonical init** (from nesdev *Init code*):

```asm
reset:
    sei             ; IRQs off
    cld             ; decimal off (2A03 has none; keeps debuggers happy)
    ldx #$40
    stx $4017       ; disable APU frame IRQ
    ldx #$ff
    txs             ; SP = $01FF
    inx             ; X = 0
    stx $2000       ; NMI off
    stx $2001       ; rendering off
    stx $4010       ; DMC IRQ off
    bit $2002       ; clear stale vblank flag + reset w latch
@vblankwait1:       ; wait 1st vblank (PPU stabilizing)
    bit $2002
    bpl @vblankwait1
    txa             ; A = 0
@clrmem:            ; clear $0000-$07FF while waiting
    sta $00,x
    sta $100,x
    sta $200,x
    sta $300,x
    sta $400,x
    sta $500,x
    sta $600,x
    sta $700,x
    inx
    bne @clrmem
@vblankwait2:       ; wait 2nd vblank → PPU now stable
    bit $2002
    bpl @vblankwait2
    ; now: upload CHR (if CHR-RAM), nametables, palettes ($3F00..),
    ; then set $2005/$2000 scroll, and enable NMI ($2000 bit 7) LAST
```

4. **Ordering rules:** clear palettes through `$3F00` and leave the address there (avoids
   the palette-corruption quirk: final `$2006` should point at `$3F00`-mirrors before
   pointing elsewhere); disable rendering while bulk-writing VRAM; enable NMI last so the
   first NMI can't fire mid-upload; initialize mapper registers before leaving the fixed bank.
5. **PAL/NTSC detection:** count CPU cycles between NMIs — NTSC ≈ **29780**, PAL ≈
   **33247**, Dendy ≈ **35464** (11-cycle loop iterations `$A93/$BCE/$C98`; see nesdev
   *Detecting video standard*). Games then swap note-period tables (pitch), frame counts
   (tempo), scroll deltas (speed), and vblank wait points (OAM DMA / raster timing).
6. **Title-screen race:** after init, games typically sync to the first NMI (or a
   sprite-0/vblank poll) before starting gameplay logic; polling `$2002.7` to wait for
   vblank can miss frames (flag race) — NMI is the only reliable frame sync.

---

## 9. Maximum limits summary

| Resource | Limit |
|---|---|
| Resolution | 256×240 px (NTSC; PAL crops edges) |
| Colors on screen | backdrop + 4 BG subpalettes × 3 + 4 sprite subpalettes × 3; 6-bit palette (64 entries) |
| Tiles on screen | 32×30 = 960 BG tiles (+ attribute per 4×4) |
| Sprites | 64 total, **8 per scanline**, 8×8 or 8×16 px |
| Pattern tables | 2 × 4 KiB (256 tiles each), 16 bytes/tile |
| Nametable VRAM | 2 KiB CIRAM (+2 KiB extra for 4-screen) |
| CPU RAM | 2 KiB (`$0000–$07FF`) + 8 KiB typical PRG-RAM at `$6000` |
| APU channels | 5 (2 pulse, triangle, noise, DMC) |
| VBlank budget (NTSC) | ≈2273 CPU cycles (20 lines), ~64 nametable bytes typical per NMI |
| OAM DMA | 513/514 cycles per 256-byte transfer |
| Scanline IRQs | MMC3/MMC5/VRC6: one per rendered scanline (with A12 caveats) |
| PRG-ROM | 32 KiB fixed (NROM) … 1 MiB (MMC5), 512 KiB MMC3, 2 MiB UxROM (NES 2.0) |
| CHR | 8 KiB fixed … 1 MiB (MMC5) |

---

## References

- nesdev.org wiki — *Programming guide*: `https://www.nesdev.org/wiki/Programming_guide`
- nesdev.org wiki — *NES reference guide*: `https://www.nesdev.org/wiki/NES_reference_guide`
- nesdev.org wiki — CPU, CPU memory map, CPU registers, CPU interrupts, CPU status flag behavior
- nesdev.org wiki — PPU, PPU registers, PPU rendering, PPU scrolling, PPU frame timing, NMI
- nesdev.org wiki — PPU OAM, PPU sprite evaluation, PPU nametables, PPU palettes, PPU pattern tables
- nesdev.org wiki — APU, APU Frame Counter, APU Noise, APU DMC, APU Mixer
- nesdev.org wiki — iNES, MMC1, MMC3, UxROM, CNROM, AxROM, NROM, MMC5, VRC6
- nesdev.org wiki — Standard controller, Controller reading code, Four Score, Zapper
- nesdev.org wiki — Init code, Detecting video standard, NSF
- 2A03 technical reference (Brad Taylor) and 2C02 technical reference (Brad Taylor), linked from the wiki — historical but consistent with the above
