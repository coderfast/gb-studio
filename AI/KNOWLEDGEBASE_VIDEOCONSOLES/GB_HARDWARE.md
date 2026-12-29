# GB_HARDWARE.md — Game Boy (DMG): technical reference

> Technical reference for the **original Game Boy (DMG)** and the monochrome variants (MGB, MGL, SGB/SGB2).
> Primary sources: Pan Docs (`gbdev.io/pandocs`), GBCTR (*Game Boy: Complete Technical Reference*,
> Gekkio), and the official **GAME BOY PROGRAMMING MANUAL Ver 1.1** (DMG-06-4216-001-B, released
> 12/03/1999), extracted text `DEV_TEMP/ocr/GB_Programming_Manual_v1.1.txt`. Specs were
> cross-checked against the ROM-analysis pipeline documented in GB_PROGRAMMING.md §10–§12.
> Sibling documents: GBC_HARDWARE.md (Color version), GB_PROGRAMMING.md (how to program/debug the
> platform), SGB_HARDWARE.md / SGB_PROGRAMMING.md (Super Game Boy layer). Provenance paths are
> relative to `<GBS_ROOT>`.

---

## 1. Identification and models

| Model | Code | Introduced | Notes |
|---|---|---|---|
| Game Boy (original) | **DMG** | 1989-04-21 | The base console; everything documented here applies to it |
| Game Boy Pocket | MGB | 1996-07-21 | Same CPU/PPU; 256 B boot ROM differing from DMG by one byte (the value written to `$FF50`) |
| Game Boy Light | MGL | 1998-04-14 | Backlit MGB variant; same core hardware |
| Super Game Boy | SGB / SGB2 | 1994-06-14 / 1998-01-30 | Cartridge plugged into an SNES; the boot ROM performs no checks (the SNES BIOS does), commands are sent through the joypad register — see [SGB_HARDWARE.md](SGB_HARDWARE.md) and [SGB_PROGRAMMING.md](SGB_PROGRAMMING.md) |
| Game Boy Color | CGB | 1998-10-21 | See GBC_HARDWARE.md |

- **CPU:** Sharp **LR35902** (the core is commonly called **SM83**), 8-bit, an 8080-style architecture
  with extensions (no Z80 IX/IY, no undocumented Z80 instructions).
- **Clock:** **4.194304 MHz** (4.194 MHz). 1 M-cycle = 4 T-cycles ≈ **0.954 µs**; the manual quotes
  "instruction cycles 0.954 µs (source oscillation 4.1943 MHz)".
- **Resolution:** 160 × 144 px (20 × 18 tiles of 8×8), i.e. a 256 × 256 px background with scrolling.
- **Refresh:** **59.73 Hz** (70224 dots/frame ≈ 16.74 ms; real DMG units run about 50–70 PPM slow,
  per Pan Docs).
- **Colors:** 4 shades per pixel on DMG (green/grey/black depending on the LCD type).
- **Memory on the CPU die:** 8 KB LCD VRAM (CGB: 2 × 8 KB), 8 KB WRAM (CGB: 32 KB), 127 B HRAM,
  160 B OAM, plus the timer, divider, DMA controller, 4+1 interrupt sources and the APU.
- **Model detection at runtime:** the boot ROM leaves a code in `A` at hand-off —
  `$01` = DMG/SGB, `$FF` = MGB/MGL/SGB2, `$11` = CGB (Programming Manual §6.2; Pan Docs agrees).

---

## 2. CPU (SM83)

### 2.1 Registers

- 8-bit: `A F B C D E H L`; pairs: `AF BC DE HL`.
- 16-bit: `SP` (stack pointer), `PC` (program counter).
- Flags live in the low nibble of `F` (the high nibble always reads 0):
  **Z** (bit 7, zero), **N** (bit 6, subtract), **H** (bit 5, half-carry), **C** (bit 4, carry).
- 16-bit words are **little-endian** in memory.

### 2.2 Instruction set characteristics

- 245 valid base opcodes + 256 valid `CB`-prefixed opcodes = **501 valid opcode forms** — verified against the
  rgbds manual `man/gbz80.7` by `AI\gbs-mcp\src\validate_sm83.mjs` (500/500 forms and 500/500 sizes,
  run in the gbs-mcp pipeline; see GB_PROGRAMMING.md §11.3).
- No protected mode, no FPU, **no hardware multiply/divide** (multiply = shifts + adds or a loop).
- `LD (a16),A` / `LD A,(a16)` are 16-bit-address loads; `LDH (a8),A` (`$FF00+a8`) and `LD (C),A` are
  the fast I/O forms — rgbds syntax: `ldh [rLCDC], a`.
- VRAM and OAM are only accessible by the CPU when the PPU is not using them (§5, §6); otherwise
  writes are dropped and reads return garbage (usually `$FF`).

### 2.3 Interrupts (5 sources; IE at `$FFFF`, IF at `$FF0F`)

| Bit | Source | Vector | Triggered by |
|---|---|---|---|
| 0 | VBlank | `$0040` | PPU entering VBlank (LY = 144, start of mode 1) |
| 1 | LCD STAT | `$0048` | Any enabled STAT condition (modes 0/1/2 or LYC = LY — see §5.4) |
| 2 | Timer | `$0050` | TIMA overflow (`$FF` → TMA) |
| 3 | Serial | `$0058` | Byte transfer completed on the link port |
| 4 | Joypad | `$0060` | Negative edge on any of P10–P13 (a LOW of ≥ 24 source clocks) |

- `IME` (Interrupt Master Enable) is a CPU-internal flag: `EI` sets it, `DI` clears it, `RETI` sets it
  and returns, and the CPU clears it before dispatching a handler. `IME` starts cleared at boot.
  **`EI` takes effect one instruction late** (`EI` immediately followed by `DI` never allows an interrupt).
- An interrupt is serviced only when `IME = 1` **and** the corresponding `IE` bit is set; `IF` bits are
  *requests* (readable/writable — you can manually request or discard one).
- Dispatch costs **5 M-cycles** (2 wait states + 2 to push PC + 1 to load the vector); the CPU clears
  the `IF` bit in hardware. Priority when several are pending: bit 0 (VBlank) highest → bit 4 (Joypad) lowest.
- Return with `RETI` (re-enables IME) or `DI` + `RET`. Handlers must save registers themselves.
- **Always clear `IF` before setting `IE`** (Programming Manual §2.4.1): otherwise a stale request can
  fire the instant interrupts are enabled.

### 2.4 HALT and STOP

- **`HALT`**: stops the CPU clock until `IE & IF != 0`. With `IME = 1` the handler runs normally; with
  `IME = 0` the CPU resumes at the instruction after `HALT` without dispatching. DIV, timer, serial, PPU
  and APU keep running — this is the standard power-saving idle (see the manual's main-loop example in
  GB_PROGRAMMING.md §3).
- **`HALT` bug**: if `IME = 0` and `IE & IF != 0` when `HALT` executes, PC fails to increment and the
  byte after `HALT` is executed twice. The official manual's rule: **always put a `NOP` right after
  `HALT`** (Appendix 1 §2.4.6).
- **`STOP`**: halts the oscillator (CPU, PPU, APU, timer all stop; only the SIO external clock survives).
  Exits on `/RESET` (restarts at `$0000`) or a LOW on P10–P13 (resumes after the `STOP` instruction).
  Clear `IE` before executing `STOP` (manual §2.4.4). On CGB, `STOP` with `KEY1` bit 0 = 1 performs the
  speed switch (§12 of GB_PROGRAMMING.md). `DIV` is reset when `STOP` is executed.

### 2.5 Timing model

- Everything is counted in **T-cycles** (dots); an M-cycle = 4 T-cycles. Instruction costs are
  1–6 M-cycles (e.g. `NOP` = 1, `LD r,n` = 2, `LD (HL),r` = 2, `JP nn` = 4, `CALL` = 6, `PUSH` = 4).
- The PPU and CPU run in lockstep on the same 4.194304 MHz clock (dots never change with CGB
  double-speed; the CPU just gets 2 dots per M-cycle instead of 4).

---

## 3. Memory map

| Range | Size | Content |
|---|---|---|
| `0000-3FFF` | 16 KiB | **ROM bank 0** (fixed; contains the header at `0100-014F`) |
| `4000-7FFF` | 16 KiB | **Switchable ROM bank** (selected by the MBC — §4) |
| `8000-9FFF` | 8 KiB | **VRAM** (tile data + tile maps); no banking on DMG (CGB: 2 banks via `VBK`) |
| `A000-BFFF` | 8 KiB | Cartridge SRAM (if the MBC has RAM; may be disabled by the MBC) |
| `C000-CFFF` | 4 KiB | WRAM bank 0 |
| `D000-DFFF` | 4 KiB | WRAM (continuous with bank 0 on DMG; **switchable bank 1-7 on CGB** via `SVBK`) |
| `E000-FDFF` | 7.5 KiB | **ECHO RAM** — mirror of `C000-DDFF`; the manual marks it "use prohibited" (writes go through to WRAM) |
| `FE00-FE9F` | 160 B | **OAM** (40 sprites × 4 bytes) |
| `FEA0-FEFF` | 96 B | Unusable (do not access; part of the OAM-corruption range on DMG, §6) |
| `FF00-FF7F` | 128 B | **I/O registers** (see below) |
| `FF80-FFFE` | 127 B | **HRAM** (fast RAM; the OAM DMA routine lives here) |
| `FFFF` | 1 B | **IE** (interrupt enable) |

### 3.1 Key I/O registers (for debugging)

| Address | Register | Address | Register |
|---|---|---|---|
| `FF00` | JOYP (joypad matrix) | `FF40` | LCDC |
| `FF01`/`FF02` | SB / SC (serial) | `FF41` | STAT |
| `FF04-FF07` | DIV / TIMA / TMA / TAC | `FF42`/`FF43` | SCY / SCX |
| `FF0F` | IF (interrupt flag) | `FF44`/`FF45` | LY / LYC |
| `FF10-FF26` | APU channel + control regs | `FF47-FF49` | BGP / OBP0 / OBP1 |
| `FF30-FF3F` | Wave RAM (CH3) | `FF46` | DMA (OAM transfer) |
| `FF4D` | KEY1 (CGB speed) | `FF4F` | VBK (CGB VRAM bank) |
| `FF50` | Boot ROM unmap (write) | `FF51-FF55` | HDMA1-5 (CGB) |
| `FF56` | RP (CGB infrared) | `FF68-FF6B` | BCPS/BCPD/OCPS/OCPD (CGB palettes) |
| `FF70` | SVBK (CGB WRAM bank) | `FFFF` | IE |

### 3.2 VRAM layout ($8000-$9FFF)

| Range | Content |
|---|---|
| `8000-87FF` | Tiles 0–127 (block 0) |
| `8800-8FFF` | Tiles 128–255 (block 1) |
| `9000-97FF` | Tiles 256–383 (block 2) |
| `9800-9BFF` | Tile map A (32 × 32 entries = 1024 B) |
| `9C00-9FFF` | Tile map B (32 × 32 entries = 1024 B) |

- **384 tiles total** (6 KiB of tile data). Each tile is **16 bytes = 8×8 px at 2 bpp**:
  every row is two bytes — byte 1 = bitplane 0 (low bit of each pixel, leftmost pixel = bit 7),
  byte 2 = bitplane 1; pixel color index = `(bitplane1 << 1) | bitplane0` → 0–3.
- **Addressing modes (LCDC bit 4):**
  - `1` → unsigned: BG/Window tile index byte `n` → tile at `$8000 + 16·n` (indices 0–255).
  - `0` → signed: index byte interpreted as a signed byte → `$8800-$97FF`; equivalently indices
    `$80-$FF` map to tiles 128–255 and `$00-$7F` map to tiles 256–383.
  - Sprites **always** use unsigned `$8000-$8FFF` (§6).
- Tile map entries are 1 byte each: tile index (and, on CGB, a second attribute byte in VRAM bank 1).

### 3.3 WRAM / HRAM

- 8 KiB WRAM at `$C000-$DFFF` (plus its ECHO mirror); 127 B HRAM at `$FF80-$FFFE` — use HRAM for
  latency-critical code (OAM DMA routine, tight polling loops).

---

## 4. Cartridge and MBC banking

The console only ever sees 32 KiB of cartridge space; a **Memory Bank Controller** on the cartridge
maps larger ROM/RAM. Header details (type/size codes, checksums) are in GB_PROGRAMMING.md §10.2–§10.5.

### 4.1 MBC summary

| MBC | Header code(s) | Max ROM | Max RAM | Notes |
|---|---|---|---|---|
| ROM ONLY | `00` | 32 KiB | — | No banking |
| **MBC1** | `01`-`03` | 2 MiB (128 banks) | 32 KiB (4 × 8 KiB) | 2-bit upper ROM/RAM bank + mode flag; banks `$20/$40/$60` unreachable (low 5 bits forced to 1); with ≥ 8 Mbit ROM the RAM is restricted to **8 KiB** (manual Ch. 8 §1.1); `S1.gb` (Super Mario Land) uses it |
| MBC2 | `05`/`06` | 256 KiB | 512 × 4 bit | Built into the mapper; only `$A000-$A1FF` used, upper nibble of each byte undefined |
| **MBC3** | `0F`-`13` | 2 MiB | 32 KiB | + RTC (real-time clock, codes `0F`/`10`); RTC registers are banked into `$A000-BFFF` as `$08-$0C` |
| MBC30 | (MBC3 variant) | 2 MiB | 64 KiB | Japanese Pokémon Crystal only |
| **MBC5** | `19`-`1E` | **8 MiB** (512 banks) | 128 KiB (16 banks) | **9-bit** ROM bank number; bank 0 selectable; supports CGB double-speed; `S1C.gbc` and our `game.gb` use it (`1E` = MBC5+RAM+BATTERY) |
| MBC5 + rumble | `1C`-`1E` | 8 MiB | 32 KiB (4 banks) | Motor = bit 3 of the RAM-bank register (`RAMB`); RAM banks 0-3 via bits 0-1 (§4.4) |
| MBC6 | `20` | 1 MiB | 128 KiB | Flash-cart specific |
| MBC7 | `22` | 2 MiB | 256 KiB | + accelerometer |
| MMM01 | `0B`-`0D` | 2 MiB | 32 KiB | Multicart mapper |
| HuC1 / HuC3 | `FF` / `FE` | 2 MiB | 32 KiB | HuC3 adds RTC + IR (Pokémon Crystal-era carts) |

### 4.2 MBC register maps (write-only, side effects)

| MBC | Registers |
|---|---|
| MBC1 | RAM enable `$0000-1FFF` = `$0A`; ROM bank low 5 bits `$2000-3FFF` (0 → 1); upper 2 bits (ROM high or RAM bank) `$4000-5FFF`; mode `$6000-7FFF` (0 = ROM banking, 1 = RAM banking) |
| MBC2 | RAM enable `$0000-0FFF` = `$0A`; ROM bank 4 bits `$2100-21FF` (address bit 8 = 1 selects the register; values `$01-$0F` per manual) |
| MBC3 | RAM/RTC enable `$0000-1FFF` = `$0A`; ROM bank 7 bits `$2000-3FFF` (`$01-$7F`); RAM bank / RTC select `$4000-5FFF` (`$00-$03` RAM, `$08-$0C` RTC); latch clock `$6000-7FFF` (write `0` then `1`) |
| MBC5 | RAM enable `$0000-1FFF` = `$0A`; ROM bank low 8 bits `$2000-2FFF`; ROM bank bit 8 `$3000-3FFF`; RAM bank 4 bits `$4000-5FFF` (bit 3 = rumble on rumble carts) |

MBC3 RTC registers (selected via `$4000-5FFF`, accessed at `$A000-BFFF`):
`RTC_S` (`$08`, seconds 0-59), `RTC_M` (`$09`, minutes), `RTC_H` (`$0A`, hours 0-23),
`RTC_DL` (`$0B`, days low), `RTC_DH` (`$0C`: bit 7 days high, bit 6 halt, bit 5 carry).
Consecutive accesses to RTC registers need **4 cycles of delay** between them (manual §3.5.1), and the
clock counters are undefined at factory state — always initialize them.

### 4.3 ROM/RAM size codes (header `$0148` / `$0149`)

- **ROM size** = `32 KiB << code`: `$00-$08` → 32 KiB … 8 MiB (2 … 512 banks of 16 KiB);
  `$52/$53/$54` = 72/80/96 banks (1.1/1.25/1.5 MiB).
- **RAM size**: `$00` none, `$01` unused (2 KiB claimed, never used in licensed carts),
  `$02` 8 KiB (1 bank), `$03` 32 KiB (4 banks), `$04` 128 KiB (16 banks), `$05` 64 KiB (8 banks).
  MBC2's internal RAM is not declared here (use `$00`).
- Disable SRAM when not in use (write `$00` to the RAM-enable register) to protect save data.

Example (MBC5, from the manual §4.6):

```rgbasm
    ld a, $FF
    ld [$2000], a        ; ROMB0 = $FF (low 8 bits of bank)
    ld a, $01
    ld [$3000], a        ; ROMB1 = 1 → bank $01FF at $4000-$7FFF
    ld a, $0F
    ld [$4000], a        ; RAMB = 15
    ld a, $0A
    ld [$0000], a        ; enable SRAM
    ; ... access $A000-$BFFF ...
    xor a
    ld [$0000], a        ; disable SRAM again
```

### 4.4 MBC5 + rumble (manual Ch. 8 §5)

Same registers as MBC5 (`RAMG` `$0000-1FFF`, `ROMB0` `$2000-2FFF`, `ROMB1` `$3000-3FFF`,
`RAMB` `$4000-5FFF`), but `RAMB` is shared with the motor:

| `RAMB` bit | Meaning |
|---|---|
| 0-1 | RAM bank (0-3; rumble carts carry at most 256 Kbit = 32 KiB SRAM) |
| 3 | **Rumble motor**: 1 = on, 0 = off |
| 2, 4-7 | must be written 0 |

- Motor vibration level is controlled by ON/OFF **pulse trains sampled per frame**
  (1/60 s): e.g. always-on = strong, 2-on/1-off = medium, 1-on/2-off = weak.
- **Startup pulse**: after a complete stop (or ≥ 3 consecutive OFF frames) the motor
  needs ≥ 2 consecutive ON frames to spin up again (manual §5.5).
- The motor runs on its own AAA battery (1.6 V → 1.1 V over its life); the same duty
  cycle feels weaker on a worn battery — test at both voltages (§5.6.8).

### 4.5 Memory limits and MBC programming cautions (manual Ch. 8 §3.5/§4.5/§5.6, App. 1 §3)

- **Memory images**: if the cartridge carries less than the controller's maximum
  (MBC1: 16 Mbit / 256 Kbit RAM; MBC5: 64 Mbit / 1 Mbit; rumble: 64 Mbit / 256 Kbit),
  the empty bank area produces a *memory image* (mirrors). Never let code or data rely
  on banks past the real ROM/RAM size (check the header, §4.3). MBC1 with 8/16 Mbit ROM
  additionally cannot use banks `$20h/$40h/$60h` (accessing them shows bank
  `$21h/$41h/$61h`).
- **RAM protection** (all MBCs): disable RAM access (write `$00` to the RAM-enable
  register) whenever RAM is not in use. MBC2's internal RAM is write-protected after a
  power-on reset — remove protection only for actual writes.
- **MBC1 → MBC5 migration** (manual §4.5.1): keep bank writes in `$2000-2FFF` (writes at
  `$3000-3FFF` select `ROMB1` on MBC5); MBC1's register 2 (high ROM vs RAM bank) has no
  MBC5 equivalent meaning; MBC1's register 3 (ROM/RAM mode) writes are ignored by MBC5;
  banks `$20h/$40h/$60h` **are** usable on MBC5.
- **MBC3 RTC** (manual §3.5): interpose a **4-cycle delay** between consecutive accesses
  to the latch register and the RTC registers; a condensation-stopped crystal resumes
  counting later — software must tolerate clock stoppage; the control registers 0-3 are
  **not** reset by a Super NES hard reset on SGB (software-reset them); RTC counters ship
  undefined — initialize them.
- **MBC5**: keep `NR50` bits 7 and 3 (VIN) at 0 (dev flash carts use the VIN terminal);
  CGB double-speed + VDMA from ROM require MBC5-class cartridges (manual §4.1).
- **Rumble cautions** (manual §5.6 / App. 1 §3.3): disable the motor on SGB/SGB2 and the
  N64 64GB Pak (detect with `MLT_REQ`, SGB_PROGRAMMING.md §1.2); stop vibration during
  resets/pauses and until the first controller input; offer an on/off (or strong/mild/off)
  user setting, changeable in-game and during pause; limit continuous vibration to
  **1 minute** (hard maximum **3 minutes**) with rest periods at least as long as the
  vibration; if the user feels numbness, shorten bursts — repeated short bursts can have
  the same effect as continuous vibration.

SGB/Pocket Printer peripherals that plug into this same link port:
[SGB_HARDWARE.md](SGB_HARDWARE.md) / [SGB_PROGRAMMING.md](SGB_PROGRAMMING.md) and the
printer protocol in [GB_PROGRAMMING.md §16](GB_PROGRAMMING.md).

---

## 5. PPU (graphics)

### 5.1 Frame and scanline timing

- **456 dots per scanline × 154 lines (144 visible + 10 VBlank) = 70224 dots/frame** → 59.73 Hz.
- Modes on each visible line:

| Mode | Name | Duration | VRAM | OAM | CGB CRAM |
|---|---|---|---|---|---|
| 2 | OAM scan | 80 dots | accessible | **locked** | accessible |
| 3 | Drawing | 172–289 dots | **locked** | **locked** | **locked** |
| 0 | HBlank | 87–204 dots (= 376 − mode 3) | accessible | accessible | accessible |
| 1 | VBlank | 4560 dots (lines 144–153) | accessible | accessible | accessible |

- **Mode 3 is not a fixed length.** Penalties lengthen it (and shrink mode 0 by the same amount —
  this is why the manual warns that "the length of H-blanking changes depending on OBJ use"):
  - `SCX % 8` dots at the start (fine scroll discards that many left pixels);
  - 6 dots when the fetcher switches from BG to Window;
  - **6–11 dots per sprite** on the line (X = 0 always costs 11).
- Line 153 quirk: `LY` reports `$00` a few dots into line 153, well before VBlank ends — a
  `LY >= 144` wait loop therefore still leaves ≥ 106 cycles of VBlank.
- Turning the LCD off (LCDC bit 7 = 0) forces `LY = 0` and stops the PPU; the first frame after
  re-enabling renders blank. **Only turn the LCD off during VBlank** — on early DMG units stopping it
  at any other time can burn a black horizontal line into the panel; if you cannot confirm VBlank,
  wait until `LY >= $91` (145) first (manual §2.1.1; the CGB has a liquid-crystal protection circuit
  and does not need this timing).

### 5.2 Layers and composition — maximum 3 logical layers

There is no more hardware. The final pixel comes from:

1. **BG (Background)** — one 32×32 tile map + `SCX`/`SCY` scroll; wraps seamlessly over 256 px.
2. **Window** — a second tile map overlaid at fixed screen position (`WX`/`WY`), no scroll of its own.
3. **OBJ (sprites)** — drawn above or below BG pixels depending on the sprite's priority flag (§6).

Each pixel is resolved to a single color index; sprites never stack on each other (priority is decided,
§6). On DMG, LCDC bit 0 turns BG+Window off entirely (only sprites remain).

### 5.3 LCDC ($FF40)

| Bit | Function |
|---|---|
| 7 | LCD & PPU enable |
| 6 | Window tile map: 0 = `$9800`, 1 = `$9C00` |
| 5 | Window enable |
| 4 | BG & Window tile data: 0 = signed `$8800-$97FF`, 1 = unsigned `$8000-$8FFF` |
| 3 | BG tile map: 0 = `$9800`, 1 = `$9C00` |
| 2 | **OBJ size: 0 = 8×8, 1 = 8×16** |
| 1 | OBJ enable |
| 0 | Non-CGB: BG & Window enable. CGB mode: BG/Window **master priority** (0 = OBJ always on top) |

Notes: the Programming Manual and Pan Docs both place OBJ size at **bit 2** (bit 5 is the *window*
enable). LCDC is never locked by the PPU, so its bits can be changed mid-frame (a common trick: clear
bit 1 over a status bar to hide sprites there).

### 5.4 STAT ($FF41)

| Bit | Function |
|---|---|
| 7 | Unused (reads 1) |
| 6 | **LYC = LY interrupt select** (R/W) |
| 5 | Mode 2 (OAM scan) interrupt select (R/W) |
| 4 | Mode 1 (VBlank) interrupt select (R/W) |
| 3 | Mode 0 (HBlank) interrupt select (R/W) |
| 2 | **LYC = LY flag** (read-only, continuously updated) |
| 1-0 | **PPU mode** (read-only; reports 0 while the LCD is off) |

- The four interrupt selects (bits 3-6) feed the single STAT interrupt (IF bit 1); the mode values are
  `00` = HBlank, `01` = VBlank, `10` = OAM scan, `11` = drawing (§5.1).
- **Spurious STAT interrupt quirk (DMG):** writing to STAT (even `$00`) during mode 2, HBlank,
  VBlank or a LYC=LY match behaves as if `$FF` were written for one M-cycle — it can raise a STAT
  request you did not ask for. Therefore: **write STAT first, then clear `IF` bit 1** (manual §2.4.11).
- `LYC` (`$FF45`) is compared against `LY` every line; a match sets bit 2 and (if bit 6 selected)
  fires the STAT interrupt — the standard way to sync code to a specific scanline.

### 5.5 Palettes (monochrome, `$FF47-$FF49`)

| Register | Use |
|---|---|
| `BGP` (`$FF47`) | BG/Window palette: 4 × 2 bits, `00` = lightest (white-ish) … `11` = darkest |
| `OBP0` (`$FF48`) | Sprite palette 0 (color index `00` is transparent for OBJ regardless) |
| `OBP1` (`$FF49`) | Sprite palette 1 (selected by OAM attribute bit 4) |

DMG has no color RAM — just 3 registers × 4 shades. These registers are **never locked** by the PPU
(mid-frame writes are legal and used for fade/contrast effects). The SGB adds TV borders and 4 SNES
palettes of 4 colors per screen via SNES-side commands (out of scope for the console itself).
On CGB, `BGP`/`OBP0`/`OBP1` are only a compatibility shim — real palettes are 8 + 8 × 4 colors of
15-bit RGB written through `$FF68-$FF6B` (see GBC_HARDWARE.md §5).

### 5.6 Scrolling (SCX/SCY `$FF43`/`$FF42`) and Window (WX/WY `$FF4B`/`$FF4A`)

- `SCX`/`SCY` are 8-bit and wrap over 256 px; they can be changed any time (per-line changes = raster
  effects). `SCX % 8` costs dots at the start of mode 3 and shifts the line's pixels left.
- Window position: `WX` = screen X + 7 (so `WX = 7`, `WY = 0` = top-left). Valid on-screen range per
  the manual: **`WX` 7–165, `WY` 0–143**; values 0–6 and 166 are prohibited (glitchy), `WX ≥ 167`
  hides the window; `WY ≥ 144` also hides it.
- **Window internal line counter:** the PPU latches "Y condition" when `LY == WY` (once per frame) and
  increments the window's tilemap row only on lines where the window actually starts rendering.
  If the window is hidden on a line (via `WX` or LCDC) and later re-enabled, its row does *not* advance
  for the hidden lines — producing vertical "stripe stretch" artifacts. For the least glitches, only
  write `WX`/`WY`/LCDC during VBlank; hide the window with `WX ≥ 167` instead of toggling LCDC bit 5.
- Quirks: `WX = 0` shifts the window left by `SCX % 8`; on monochrome hardware `WX = 166` makes the
  window span the whole screen shifted down one line (why the manual forbids it); clearing LCDC bit 5
  mid-frame on GBC resets the Y condition.

---

## 6. Sprites (OAM)

- **40 sprites** in OAM (`$FE00-$FE9F`), 4 bytes each:

| Byte | Field | Notes |
|---|---|---|
| 0 | Y | Screen Y **+ 16** (Y = 0 hides an 8×8 sprite; Y ≥ 160 hides all) |
| 1 | X | Screen X **+ 8** (X = 0 or X ≥ 168 hides it, **but it still counts for the 10/line limit**) |
| 2 | Tile index | Unsigned; tiles from `$8000-$8FFF` only. In 8×16 mode bit 0 is ignored (top = `n & $FE`, bottom = `n \| $01`) |
| 3 | Attributes | bit 7 BG-over-OBJ priority, bit 6 Y flip, bit 5 X flip, bit 4 DMG palette (OBP0/1), bit 3 VRAM bank (CGB), bits 2-0 CGB palette |

- **Size:** 8×8 or 8×16 for *all* sprites, selected by LCDC bit 2.
- **Hard limit: 10 sprites per scanline.** During mode 2 the PPU scans OAM in order and selects the
  first ≤ 10 sprites whose Y range covers the line — X is irrelevant for *selection*. To free a slot,
  a sprite must be moved out by **Y** (`Y = 0` or `Y ≥ 160`); hiding with X alone keeps it in the count
  and can push later sprites off the line.
- **Drawing priority (overlapping opaque pixels):**
  - DMG / CGB in DMG mode: **smaller X wins**; tie → **lower OAM index**.
  - CGB mode: OAM order only (earlier wins).
- **BG-over-OBJ:** if the sprite's priority bit is set, BG/Window color indices 1–3 are drawn over the
  sprite (index 0 = BG palette color 0 never hides a sprite). Internally the PPU first picks the
  winning sprite pixel, then applies this mask — a masked sprite can "hide" lower-priority sprites.
- **OAM DMA (`$FF46`):** writing `n` copies `$n00-$n9F` → `$FE00-$FE9F` in **160 M-cycles (640 dots ≈
  153 µs)**. On DMG the CPU can only access HRAM during the transfer, so the trigger + wait routine is
  copied to HRAM (full code in GB_PROGRAMMING.md §4). Source range `$00-$DF`; the official manual
  warns **not to start DMA from ROM (`$0000-$7FFF`) on DMG** — transfers may fail (CGB allows it).
  Starting DMA during mode 2 makes sprites vanish that line; during mode 3 it glitches.
- **OAM corruption bug (DMG/MGB only; CGB/AGB unaffected):** while the PPU is in mode 2, any access to
  `$FE00-$FEFF` corrupts OAM — including `inc rr` / `dec rr` when the register pair merely *points* into
  that range (the increment unit drives the address bus), and `ld a,[hli]`/`ld [hli],a` etc. Sprites 0
  and 1 are exempt. Rule: never touch `$FExx` outside HBlank/VBlank/LCD-off, and never point `BC/DE/HL`
  into OAM during mode 2 (manual §2.4.5).

---

## 7. Sound (APU) — 4 fixed channels

| Channel | Type | Registers | Detail |
|---|---|---|---|
| **CH1** | Pulse + sweep | `$FF10-$FF14` (NR10-NR14) | Square wave with frequency sweep (effects, arpeggios) |
| **CH2** | Pulse | `$FF16-$FF19` | Square wave, no sweep |
| **CH3** | Wave | `$FF1A-$FF1E` + `$FF30-$FF3F` | Arbitrary waveform: 32 samples × 4 bits in wave RAM |
| **CH4** | Noise | `$FF20-$FF23` | 15-bit LFSR (7-bit mode = "metallic" noise) |

### 7.1 Register map ($FF10-$FF3F)

| Addr | Name | Bits (7 → 0) |
|---|---|---|
| `FF10` | NR10 | CH1 sweep: pace (6-4), direction (3: 0 add / 1 subtract), shift (2-0) |
| `FF11` | NR11 | duty (7-6: 12.5/25/50/75 %), length load (5-0) |
| `FF12` | NR12 | initial volume (7-4), envelope direction (3), envelope period (2-0) |
| `FF13` | NR13 | frequency low 8 bits (write-only) |
| `FF14` | NR14 | trigger (7), length enable (6), frequency high (2-0) |
| `FF16`/`FF17`/`FF18`/`FF19` | NR21-NR24 | CH2 duty/length, envelope, freq low, trigger |
| `FF1A` | NR30 | CH3 DAC enable (7) |
| `FF1B` | NR31 | CH3 length load (7-0, write-only) |
| `FF1C` | NR32 | CH3 output level (6-5: 00 mute, 01 100 %, 10 50 %, 11 25 %) |
| `FF1D`/`FF1E` | NR33/NR34 | CH3 freq low / trigger + length enable + freq high |
| `FF20` | NR41 | CH4 length load (5-0) |
| `FF21` | NR42 | CH4 envelope (same layout as NR12) |
| `FF22` | NR43 | clock shift (7-4), LFSR width (3: 0 = 15-bit, 1 = 7-bit), divisor code (2-0) |
| `FF23` | NR44 | CH4 trigger (7), length enable (6) |
| `FF24` | NR50 | VIN left (7), left master volume (6-4), VIN right (3), right master volume (2-0) — value 0 is treated as 1 |
| `FF25` | NR51 | panning: bits 7-4 = CH4-CH1 to **left**, bits 3-0 = CH4-CH1 to **right** |
| `FF26` | NR52 | bit 7 = APU on/off; bits 3-0 = per-channel status (read-only) |
| `FF30-FF3F` | — | wave RAM: 32 × 4-bit samples (high nibble first) |

### 7.2 Formulas and timing

- **Pulse frequency (CH1/CH2):** `f = 4194304 / (4 × 2³ × (2048 − x)) = 131072 / (2048 − x)` Hz,
  `x` = 11-bit period (NRx3 | NRx4 bits 2-0) → **64 Hz … 131.07 kHz**.
- **Wave frequency (CH3):** `f = 65536 / (2048 − x)` Hz — exactly one octave below a pulse channel
  with the same period.
- **Length timers:** pulse/noise `(64 − tl) × (1/256) s`; wave `(256 − tl) × (1/256) s`. The length
  counter only runs when length-enable (NRx4 bit 6) is set.
- **Envelope:** period `N × (1/64) s` (`N = 0` disables); volume 0–15. DAC for CH1/2/4 is on iff
  `NRx2 & $F8 != 0` (CH3: NR30 bit 7). Writing `$08` silences a channel *without* turning its DAC off
  (avoids clicks).
- **Sweep (CH1):** every `pace × (1/128) s` (7.8 ms steps, pace 1-7; pace 0 = off) recompute
  `x ± (x >> shift)`. In add mode, a result > 2047 **turns the channel off — even if the pace is 0**
  (overflow check runs on trigger too). Manual's advice when unused: set direction = subtract, or shift = 0.
- **Noise (CH4):** LFSR clock = `262144 / (d × 2^s)` Hz, where `d` = divisor code with `0` meaning
  `0.5`, `s` = clock shift; **`s = 14` or `15` stops the clock entirely** (the manual marks them
  "prohibited"). 7-bit mode (bit 3) makes the output more regular; switching 15→7 bit with the low
  7 bits all set "locks" the LFSR (retrigger to recover).
- **Frame sequencer:** a DIV-APU counter ticks at **512 Hz** (falling edge of DIV bit 4; bit 5 in CGB
  double-speed) and clocks: length every 2 ticks (**256 Hz**), CH1 sweep every 4 (**128 Hz**),
  envelope every 8 (**64 Hz**). Writing `DIV` while bit 4 is set advances it faster (used deliberately
  to speed up envelopes/sweeps).
- **Mixing:** `NR51` routes each channel left/right/both; `NR50` sets master volume and the VIN mix;
  `NR52` bit 7 gates the whole APU — turning it off **clears all channel registers** (wave RAM and the
  DIV-APU counter survive) and makes them read-only until re-enabled; it also saves ~16 % power.
  There is no PCM/direct sample channel — 4 fixed channels (the SGB gets SNES-side sound through
  SGB commands).
- **High-pass filter:** each output passes through an HPF that pulls DC toward 0 (charge factor
  `0.999958` per 4.194 MHz tick on DMG; `0.998943` on MGB/CGB). Enabling/disabling DACs or changing
  NR50/NR51 causes pops — keep DACs on and use the `$08` + retrigger trick.
- **Usage notes from the manual:** write the envelope register, then immediately set the trigger;
  never retrigger CH3 while it may be reading wave RAM on DMG (corrupts the first 4 bytes — the classic
  *Duck Tales* music bug); stop CH3 with `NR30 = $00` before rewriting wave RAM.

---

## 8. Peripherals

### 8.1 Timer (`$FF04-$FF07`)

| Register | Behavior |
|---|---|
| `DIV` (`$FF04`) | Free-running divider at **16384 Hz** (4194304 ÷ 256; one tick every 256 T-cycles). **Any write resets it to 0** — and may tick TIMA once (falling-edge glitch). Doubles to 32768 Hz in CGB double-speed |
| `TIMA` (`$FF05`) | Timer counter; increments at the TAC-selected rate |
| `TMA` (`$FF06`) | Modulo: reloaded into TIMA on overflow |
| `TAC` (`$FF07`) | bit 2 = enable; bits 1-0 = clock select |

| TAC select | Increment every | Frequency |
|---|---|---|
| `00` | 256 M-cycles | 4096 Hz |
| `01` | 4 M-cycles | 262144 Hz |
| `10` | 16 M-cycles | 65536 Hz |
| `11` | 64 M-cycles | 16384 Hz |

- Overflow: TIMA ← TMA and IF bit 2 is set.
- Manual's rule: **select the clock (TAC value with enable = 0) before setting the enable bit** —
  enabling at the same time as selecting can grant an extra count.
- TMA = `$FF` → interrupt every tick; TMA = `$FE` → every other tick (handy frequency divider).

### 8.2 Serial / link cable (`$FF01` SB, `$FF02` SC)

- Procedure: load `SB`, then set `SC` bit 7 to start; the byte shifts out MSB-first while the peer's
  byte shifts in simultaneously; after 8 clocks SC bit 7 clears itself and (if enabled) the serial
  interrupt fires. Do not read/write `SB` while SC bit 7 = 1.
- SC bit 0: 0 = external clock (peer), 1 = internal clock. Internal rate: **8192 bit/s** on DMG/CGB
  normal speed (≈ 1 ms per byte); CGB bit 1 selects the fast clock: 262144 bit/s normal / 524288
  double-speed (8/16 KHz vs 256/512 KHz as written in the manual).
- Maximum external clock: **500 kHz** (DMG/SGB2), **512 kHz** CGB↔CGB, **256 kHz** CGB↔DMG (manual
  Appendix 1 §2.2.1). Cable peers: GB ↔ GB, GB ↔ Game Boy Printer, GBC ↔ GBC. The Pocket Printer
  protocol (packets, compression, timing) is documented in [GB_PROGRAMMING.md §16](GB_PROGRAMMING.md);
  SGB multiplayer/serial use of the same port: [SGB_PROGRAMMING.md](SGB_PROGRAMMING.md).

### 8.3 Joypad (`$FF00` JOYP)

- 2 × 4 matrix, active low:

| | Bit 3 | Bit 2 | Bit 1 | Bit 0 |
|---|---|---|---|---|
| P15 = 0 (buttons) | Start | Select | B | A |
| P14 = 0 (d-pad) | Down | Up | Left | Right |

- Write bit 5 = 0 to select buttons, bit 4 = 0 to select d-pad (write `$30` to deselect both → low
  nibble reads `$F`); then read bits 3-0 (**0 = pressed**).
- Allow a settling delay between selecting and reading — the manual suggests ~18 cycles, and most
  programs read the port 2-4 times in a row, using the last value.
- A negative edge (LOW for ≥ 24 source clocks) on P10–P13 sets IF bit 4 (joypad interrupt) — mainly
  useful to wake the CPU from STOP/HALT; normal polling is done once per frame (debounce).

---

## 9. Boot ROM and power-up sequence

- The CPU starts at `$0000` with the **boot ROM** mapped over cartridge ROM:
  - DMG/MGB/SGB: **256 bytes**; DMG and MGB differ by exactly one byte (the value written to `$FF50`:
    `$01` vs `$FF`).
  - CGB: 2048 bytes, split into `$0000-$00FF` and `$0200-$08FF` (the header sits in the gap).
- **DMG sequence:** unpack the Nintendo logo from the header into VRAM → scroll it down while playing
  the "ba-ding!" sound → **re-read and compare the logo** → compute and compare the **header
  checksum** (`$014D`) → on failure the boot ROM **locks up** (DMG0 blinks the screen) → write the
  value in `A` to `$FF50` (`ldh [$FF50],a` at `$00FE`) to unmap itself → first cartridge instruction
  executes at **`$0100`**.
- The SGB boot ROMs perform **no checks** (they forward the header to the SNES BIOS, which verifies it) —
  see [SGB_HARDWARE.md](SGB_HARDWARE.md).
- The logo requirement is trademark-based anti-piracy; *Sega v. Accolade* established that including the
  logo because the hardware demands it is legitimate use. CGB boot ROMs only compare the logo's first
  half — a bypass that later AGB revisions did not fix (their TOCTTOU loophole, by contrast, was).
- **Fixed header values** (manual Ch. 5 §2): `$0100 = $00`, `$0101 = $C3` (JP), `$014B = $33` (use new
  licensee code), `$0104-$0133` = Nintendo logo data; SGB support requires `$0146 = $03`; the CGB flag
  at `$0143` is `$00` (DMG-only), `$80` (CGB-compatible) or `$C0` (CGB-only). Full header spec:
  GB_PROGRAMMING.md §10.2.
- **State at hand-off (recorded at PC = $0100; timing-sensitive values vary):**

| Register | DMG | MGB | CGB |
|---|---|---|---|
| A | `$01` | `$FF` | `$11` |
| F | Z=1, N=0; H/C depend on the header checksum | same | same |
| BC / DE / HL | `$0013` / `$00D8` / `$014D` | same | varies (B = title checksum if licensee is Nintendo) |
| SP | `$FFFE` | `$FFFE` | `$FFFE` |
| PC | `$0100` | `$0100` | `$0100` |

| Hardware register | Value at `$0100` (DMG/MGB) |
|---|---|
| LCDC (`$FF40`) | `$91` (LCD on, BG on, unsigned tile data, OBJ **off**) |
| STAT (`$FF41`) | `$85` |
| SCY/SCX, LYC, WY/WX | `$00` |
| BGP (`$FF47`) | `$FC` (OBP0/OBP1 are **uninitialized** — set them before enabling sprites) |
| DIV / TIMA / TMA | `$AB` / `$00` / `$00` |
| TAC / IF / IE | `$F8` / `$E1` / `$00` |
| JOYP / SC | `$CF` / `$7E` |

- `IME` is off at hand-off. **Do not rely on more than `A`, `SP`, `PC` and the model-detection values** —
  flashcarts and multicarts run their own menu code first (Pan Docs' advice, and good practice).

---

## 10. Maximum limits (DMG summary)

| Concept | Limit |
|---|---|
| Colors on screen | **4 shades** (3 palette registers × 4 entries) |
| Composition layers | **3** (BG, Window, OBJ) |
| Tiles in VRAM | **384** (8×8, 2 bpp, 16 B each = 6 KiB) |
| Tile maps | **2** × 32×32 (one visible as BG, one as Window) |
| Sprites total / per scanline | **40 / 10** |
| Sprite size | 8×8 or 8×16 (all sprites, LCDC bit 2) |
| Resolution / refresh | 160 × 144 / 59.73 Hz (70224 dots per frame) |
| Scanline | 456 dots (mode 2: 80, mode 3: 172-289, mode 0: 87-204) |
| Cartridge ROM / SRAM | up to **8 MiB** (MBC5, 512 banks) / 128 KiB (16 banks) |
| System RAM | 8 KiB WRAM + 127 B HRAM (+ 7.5 KiB ECHO mirror) |
| Sound | 4 channels (2 pulse + wave + noise), 2 output terminals |
| Interrupts | 5 (VBlank, STAT, timer, serial, joypad) |
| CPU | SM83 @ 4.194304 MHz (1 M-cycle = 4 T-cycles ≈ 0.954 µs) |
| OAM DMA | 160 M-cycles, source `$00-$DF` |
| VBlank budget | 4560 dots = **1140 M-cycles** |

---

## References

- Pan Docs — `https://gbdev.io/pandocs/`: Specifications, Memory Map, LCD Control (LCDC), STAT,
  Rendering, OAM, OAM DMA, Window, Interrupts, HALT, Audio Registers / Audio Details, Timer and
  Divider Registers, Joypad Input, Serial Port, Power-Up Sequence, The Cartridge Header, MBCs,
  OAM Corruption Bug.
- GBCTR — *Game Boy: Complete Technical Reference*, Gekkio — `https://gekkio.fi/files/gb-docs/gbctr.pdf`.
- *GAME BOY PROGRAMMING MANUAL Ver 1.1*, DMG-06-4216-001-B (Nintendo, 1999) — extracted text
  `DEV_TEMP/ocr/GB_Programming_Manual_v1.1.txt`: Ch. 1 System (pp. 9-46), Ch. 2 Display
  (pp. 47-76), Ch. 3 Sound (pp. 77-92), Ch. 5 Misc. General Information (pp. 125-136),
  Ch. 6 Super Game Boy (pp. 137-186, see SGB_HARDWARE.md), Ch. 7 SGB Sound (pp. 187-214,
  see SGB_PROGRAMMING.md), Ch. 8 MBC (pp. 215-233, §4 above), Ch. 9 Pocket Printer
  (pp. 235-252, see GB_PROGRAMMING.md §16), Appendix 1 Programming Cautions (pp. 253-265),
  Appendix 2 Register Summaries (pp. 267-283).
- Local: GB_PROGRAMMING.md (programming reference, ROM header/format, disassembly workflow and
  sprite-sheet/palette extraction pipeline), GBC_HARDWARE.md (Color hardware),
  SGB_HARDWARE.md / SGB_PROGRAMMING.md (Super Game Boy).
