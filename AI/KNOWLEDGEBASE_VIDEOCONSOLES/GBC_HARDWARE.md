# GBC_HARDWARE.md — Game Boy Color (CGB): technical reference

> Technical reference for the **Game Boy Color**. Sources: the official
> *Game Boy Programming Manual* Ver 1.1 (DMG-06-421), Pan Docs
> (`gbdev.io/pandocs`, commit `728441a`; chapters `Specifications`, `Palettes`,
> `CGB_Registers`, `VDMA`, `OAM`, `Tile_Maps`, `LCDC`, `Power_Up_Sequence`,
> `The_Cartridge_Header`), and GBCTR (Gekkio). Live verification with our headless
> emulator (`gbs-mcp` under `<GBS_ROOT>` — real S1C palette extraction documented
> in `GB_PROGRAMMING.md` §12, Step 5). Sibling documents: `GB_HARDWARE.md` (DMG),
> `GB_PROGRAMMING.md`, `SGB_HARDWARE.md` / `SGB_PROGRAMMING.md` (Super Game Boy).
> Paths are relative to `<GBS_ROOT>`.

---

## 1. Summary — what the GBC adds over the DMG

| Area | DMG | **GBC** |
|---|---|---|
| CPU | SM83 @ 4.194304 MHz | SM83 @ 4.194304 MHz · **up to 8.388608 MHz (double speed)** |
| Color | 4 shades | **32,768 colors (RGB555) · 56 on screen at once** |
| Palettes | 3 registers (BGP/OBP0/OBP1) | **8 BG + 8 OBJ** in CRAM (color RAM) |
| VRAM | 8 KiB | **16 KiB in 2 banks** (`VBK`) |
| RAM | 8 KiB | **32 KiB in 8 banks** (`WBK`/SVBK) |
| Transfers | OAM DMA | + **HDMA/VDMA** to VRAM (general-purpose + per-HBlank) |
| BG attributes | tile index only | + **palette, VRAM bank, flip, priority** per cell |
| Sprites | priority by X | priority **by OAM order** (`OPRI`) |
| Extras | — | **Infrared port** (`RP`), DMG-compatibility mode |
| Sound | 4 channels | **Identical** (no extra channels) |
| Boot ROM | 256 B | **2048 B** (256 + 1792, split in two) |

Official detection: at boot **`A = $11`** (DMG = `$01`, MGB/SGB2 = `$FF`).
Header: CGB flag at `$0143` (`$80` = CGB-enhanced but DMG-compatible,
`$C0` = CGB-only) — see `GB_PROGRAMMING.md` §10.2.

Per the manual (Ch. 5 §2), a CGB-enhanced game may show **up to 56 colors per
screen**; a monochrome (non-CGB) game running in compatibility mode shows at most
**10** (1 BG palette × 4 + 2 OBJ palettes × 3).

---

## 2. CPU and speed modes

- Same **SM83** CPU as the DMG (identical opcode table — validated in
  `gbs-mcp/src/validate_sm83.mjs` against `man/gbz80.7`: 500/500).
- Manual clock figures: **1.05 MHz** system clock normal, **2.10 MHz** double
  (these are M-cycle rates; the master clock is 4.194304 / 8.388608 MHz).
  1 M-cycle ≈ 0.95 µs normal, ≈ 0.5 µs double.

### Double speed (`SPD`/`KEY1`, `$FF4D`)

| Bit | Name | Access | Meaning |
|---|---|---|---|
| 0 | Switch armed | R/W | `1` = arm; consumed by the next `STOP` (auto-cleared after the switch) |
| 7 | Current speed | RO | `0` = normal, `1` = double |

- The CPU boots in **normal mode**. Switching: arm bit 0, then execute `STOP`.
- Recommended sequence (manual Ch. 1 §2.6.2 / Pan Docs):

```asm
; Switch to double speed only if not already there
EnterDoubleSpeed::
    ldh a, [KEY1]        ; $FF4D
    bit 7, a             ; current speed
    jr nz, .done         ; already double speed
    xor a
    ldh [IF], a          ; $FF0F — clear pending interrupts
    ldh [IE], a          ; $FFFF — all interrupts disabled (required)
    ld a, $30
    ldh [JOYP], a        ; $FF00 — P14/P15 high (required before STOP)
    ld a, $01
    ldh [KEY1], a        ; arm the switch
    stop                 ; performs the switch; bit 0 clears itself
.done:
    ret
```

- **Doubles:** CPU, timer/DIV (`$FF04`, `TIMA`), serial port (link cable),
  OAM DMA (`$FF46`) transfer rate.
- **Does NOT double:** LCD/PPU (still 59.73 Hz), **HDMA to VRAM** (fixed 8 µs
  per 16 bytes), and **all sound timings/frequencies** — music never changes pitch.
- **STOP side effects:** the CPU halts for **2050 M-cycles (8200 T-cycles)** in a
  strange state; `DIV` does not tick (so some audio events are not processed);
  PPU/OAM/VRAM locking is frozen, so the picture depends on the PPU mode entered:
  mode 0/1 → black pixels, mode 2 → BG rendered but no sprites, mode 3 →
  unaffected (Pan Docs). While KEY1 bit 0 is armed the **standby (STOP) function
  cannot be used**; after the switch, leaving STOP is automatic, but P14/P15 must
  hold `1` until the system clock returns.
- The manual states the whole switch takes **≈16 ms** (normal→double) and
  **≈32 ms** (double→normal) (Ch. 1 §2.6.2, pp. 34-36).
- **Battery life is shorter in double-speed mode** — use it only when needed.
  The manual also notes that using double speed "requires the corresponding mask
  ROM and MBC" (officially, VDMA from ROM was sanctioned only for MBC5).
- **GBA detection:** in the GBA's GBC-compatibility mode, `B` bit 0 is set
  (`$01`); clear (`$00`) on real CGB. Check `B` at entry, alongside `A = $11`.

---

## 3. Memory map (CGB differences)

Same map as the DMG, with these differences:

| Range / register | CGB change |
|---|---|
| `8000-9FFF` **VRAM** | **2 banks of 8 KiB** — `VBK` (`$FF4F`, bit 0). Bank 0 = tiles + maps; **bank 1 = `$8000-$97FF` extra tiles** (same layout as bank 0, selectable per cell) **+ `$9800-$9FFF` attributes of the tile maps** (`1:9800` ↔ `0:9800`) |
| `C000-CFFF` | WRAM bank 0 (fixed) |
| `D000-DFFF` | WRAM **switchable banks 1-7** — `WBK`/SVBK (`$FF70`; writing 0 maps bank 1). Total **32 KiB = 8 × 4 KiB** |
| `E000-FDFF` | ECHO RAM (same) |
| CRAM (not memory-mapped) | **2 × 64 bytes** of color RAM: BG bank (`$FF68`/`$FF69`) and OBJ bank (`$FF6A`/`$FF6B`), accessed through index/data registers with auto-increment; **inaccessible during PPU mode 3** (writes ignored, reads return `$FF`) |
| `$FF4C` `SYS`/KEY0 | Written only by the CGB boot ROM; records DMG-compatibility mode / PGB hints; **locked** once the boot ROM unmaps itself via `$FF50` (undocumented otherwise — do not rely on it) |
| `$FF4D` `SPD` | Prepare speed switch (§2) |
| `$FF4F` `VBK` | VRAM bank (bit 0 only; reads back current bank in bit 0 with the other bits set; **always reads `$FE` in Non-CGB mode**; bank 0 selected right after reset; bit 0 forcibly 0 in DMG mode) |
| `$FF51-$FF55` | **HDMA/VDMA** (§7) |
| `$FF56` `RP` | **Infrared port** (IR LED + receiver) |
| `$FF68-$FF6B` | BG/OBJ palettes (§5) |
| `$FF6C` `OPRI` | Sprite priority mode (§6) |
| `$FF70` `WBK` | WRAM bank (low 3 bits; 0 → bank 1) |
| `$FF72-$FF75` | Undocumented CGB scratch registers (`$FF72`/`$FF73` read/write even in Non-CGB mode; `$FF74` CGB-mode only; `$FF75` bits 4-6). Handy to spot emulators; not for production code |

### Non-CGB read behavior (detection-relevant)

- CGB-only registers read **`$FF`** in Non-CGB mode (`SPD`, `RP`, `OPRI`, `WBK`,
  `HDMA1-5`, the palette index ports); **`VBK` reads `$FE`** — the exception.
- The manual states the palette data ports cannot be written in DMG mode;
  Pan Docs reports `BGPD`/`OBPD` still behave (auto-increment disabled). For
  detection, rely on the unambiguous cases (`VBK`, `SPD`, `WBK`, `OPRI`).
- Robust detection = **write-probe** a bit, not just reading `A` once (see §10).

### Infrared port (`RP`, `$FF56`)

| Bits | Name | Meaning |
|---|---|---|
| 7-6 | Read enable | `11` = enable receiver reads; `00` = disable (bit 1 reads `1`) |
| 1 | Receiving (RO) | `0` = IR detected, `1` = none |
| 0 | Emitting | `1` = LED on, `0` = off |

- Set bits 6-7 and wait **≥50 ms** before first use; reset the register to `$00`
  when idle (battery). The receiver auto-adapts to ambient IR, so use pulses
  (≤150 µs, duty ≈ 1/2), not a permanent LED-on.
- Packet format: connector + header (command `$5A`, byte count) + data (≤255 B)
  + 16-bit checksum; status `$8B` = OK, `$04` = checksum error, `$10` = pulse
  width, `$20` = communication error.
- Speed: ≈7.5 Kbps normal, ≈9.5 Kbps double; range ≈10-15 cm; **both units must
  run at the same speed** or no status is returned.

---

## 4. Cartridge and banking

- Same MBCs as the DMG (§4 of `GB_HARDWARE.md`): **MBC5 is standard for CGB
  games** (our `game.gb` = `$1E` = MBC5+RAM+BATTERY+RUMBLE; S1C = MBC5;
  1 MiB = 64 banks).
- MBC5 codes: `$19` MBC5, `$1A` +RAM, `$1B` +RAM+BATTERY, `$1C-$1E` +RUMBLE
  variants. Up to **512 ROM banks (8 MiB)**, **16 RAM banks (128 KiB)**;
  rumble = RAM bank register bit 3.
- **CGB flag `$0143`**: `bit 7 set` → CGB mode. Typical values: `$80` = CGB
  enhancements + backwards compatible with monochrome; `$C0` = CGB-only
  (hardware ignores bit 6, so it behaves like `$80`). Any value with bit 7 clear
  (e.g. `$00`) → **Non-CGB mode: all CGB registers/features unavailable**.
  The boot ROM writes this byte to `SYS`, which is how the mode gets locked.
- **The DMG boot ROM does not reject CGB-only cartridges** — monochrome consoles
  perform logo/header-checksum validation but do not check the CGB flag. Per the
  manual (Ch. 5 §4), CGB-only games must
  detect the hardware themselves and display a message
  ("This software is intended only for use with Game Boy Color.").
- **SGB coexistence**: `$0146` (SGB flag) = `$03` and `$014B` (old licensee) =
  `$33` enable SGB command packets; these combine with the CGB flag at `$0143`
  without conflict (SGB support lives on top of any of the three CGB modes —
  see `SGB_PROGRAMMING.md`).
- **Console-side vs cartridge-side banking**: the MBC banks *cartridge* ROM
  (`$0000-$7FFF`) and SRAM (`$A000-$BFFF`). VRAM banks (`VBK`) and WRAM banks
  (`WBK`) belong to the *console* — never confuse them with MBC ROM banks.
  HDMA reads through the currently active ROM/WRAM banks and writes to the
  active VRAM bank (banking hazards, §7).

---

## 5. Color palettes — the 56 simultaneous colors

### Specification

- **RGB555**: 5 bits per channel (R, G, B) = 15 bits → **32,768 colors**
  (bit 15 ignored by hardware; canonical white `$7FFF`). Layout:
  bits 0-4 = red, 5-9 = green, 10-14 = blue → value = `(B << 10) | (G << 5) | R`.
- **CRAM = 64 bytes per bank** = 2 B × 4 colors × 8 palettes:
  - **8 BG/Window palettes** (`BGPI`/`BGPD`, `$FF68`/`$FF69`, a.k.a. BCPS/BCPD)
  - **8 OBJ palettes** (`OBPI`/`OBPD`, `$FF6A`/`$FF6B`, a.k.a. OCPS/OCPD)
- Colors are **little-endian** (low byte first). Index register layout:
  bits 0-5 = CRAM address (0-63), bit 7 = **auto-increment** (bit 6 unused).
  Auto-increment wraps 63→0 after each **write** to the data port — even if the
  write is dropped because CRAM is locked. **Reads never auto-increment** (manual
  Ch. 2 §2.3, p. 73).
- CRAM data ports are **inaccessible during PPU mode 3** (rendering): writes are
  ignored, reads return `$FF`. Mode 0/1/2 (HBlank, VBlank, OAM scan) are safe.
  The index ports themselves can be written at any time.
- Layout: address = `palette * 8 + color * 2` (low byte, high byte) in each bank.

### Colors on screen: 56

| Layer | Calculation | Total |
|---|---|---|
| BG + Window | 8 palettes × 4 colors | **32** |
| OBJ | 8 palettes × 3 visible (**color index 0 always transparent**) | **24** |
| **Simultaneous** | | **56** |

> The 8 slots for `OBJ color #0` exist in CRAM but are **never drawn** — writing
> garbage there is fine (the boot ROM leaves OBJ colors uninitialized in CGB mode,
> except the first byte of OBJ0 color 0 = `$00`). The Window shares the 8 BG
> palettes (no extra colors). 56 counts *slots*, not distinct RGB values —
> repeated palettes reduce the real total. All BG colors are initialized to white
> by the boot ROM.

### Per-cell usage

- Every BG/Window tile-map cell carries an attribute byte (VRAM bank 1, same
  offset as the tile index in bank 0):

| Bit | Name | Meaning |
|---|---|---|
| 7 | Priority | `1` = BG color 1-3 drawn over OBJ (regardless of OBJ priority) |
| 6 | Y flip | mirror vertically |
| 5 | X flip | mirror horizontally |
| 4 | — | ignored by hardware (readable/writable) |
| 3 | Bank | tile fetched from VRAM bank `0`/`1` |
| 2-0 | Palette | BG palette 0-7 |

- Every sprite carries: OBJ **palette 0-7** (bits 2-0) + **VRAM bank of its tile**
  (bit 3) in its OAM attribute byte (§6).
- The attribute belongs to the **cell**, not the tile id: changing a cell's
  attribute does not affect other cells showing the same tile.

### DMG-compatibility auto-palette mode

- The CGB boot ROM **automatically colorizes monochrome games**: it picks a
  palette set from an internal table using an ID computed from the **licensee
  check** (old licensee `$01`, or `$33` + new licensee `"01"` = Nintendo) plus a
  **checksum of the 16 title bytes** (with a fourth-letter tie-breaker), and the
  user can override the choice with buttons during the logo animation (each new
  choice delays the checks by 30 frames). Non-Nintendo or unknown titles get
  palette ID `$00`.
- In this mode rendering still uses **CGB palettes**: BG → BG palette 0 (the
  attribute map is all zeros), OBJ → OBJ palette 0 or 1 depending on OAM
  attribute bit 4. **`BGP`/`OBP0`/`OBP1` stop being shade selectors and instead
  index the CGB palettes** — that is how a DMG game's four shades become colors.
- Result: max **10 colors** on screen (4 BG + 3 + 3 OBJ) — manual Ch. 5 §2 (p. 127)
  and Ch. 2 §2.5 (p. 76), which also notes the auto-palette table **cannot be changed
  by a program** and that the player picks among **12 registered color combinations**
  at power-on (DMG-compatibility mode only).
- If palette ID is `$43` or `$58`, the boot ROM also writes the Nintendo-logo
  tile map to VRAM (for games that animate the logo).
- Our engine: GB Studio uses this model (up to 8 BG palettes via `tileColors` +
  8 sprite palettes active per scene — see `NotAHeroGB` and
  `GB_PROGRAMMING.md` §12, Step 5).
- **GBA quirk**: original GBA screens make intensities `$00-$07` nearly black;
  games that detect GBA (§2, `B` bit 0) should brighten palettes. Measured
  approximation: `GBA = GBC × 3/4 + $08` per component.

---

## 6. Sprites (OAM) on the CGB

**Same hard limits as the DMG:**

- **40 sprites** in OAM (`$FE00-$FE9F`, 160 B), **10 per scanline** (the first
  10, in OAM order, whose Y covers the line). Off-screen X (0 or ≥168) hides a
  sprite **but still counts** toward the 10 — hide by setting Y off-screen
  (0 or ≥160) instead.
- 8×8 or 8×16 (`LCDC` bit 2); tiles always from `$8000-$8FFF` unsigned; in 8×16
  mode the tile index LSB is forced (`NN & $FE` top, `NN | $01` bottom).
- Coordinates: screen Y + 16, screen X + 8.
- **Attribute bit 3 selects the VRAM bank** → up to **512 sprite tiles**
  (256 per bank × 2 banks).

**Byte 3 — attributes:**

| Bit | Name | Meaning |
|---|---|---|
| 7 | Priority | `1` = BG/Window color 1-3 drawn over this sprite |
| 6 | Y flip | mirror vertically |
| 5 | X flip | mirror horizontally |
| 4 | DMG palette (Non-CGB only) | OBP0 / OBP1; in DMG-compat mode on CGB it selects OBJ palette 0 vs 1 |
| 3 | Bank (CGB only) | tile from VRAM bank 0 / 1 |
| 2-0 | CGB palette (CGB only) | OBJ palette 0-7 |

**Priority (`OPRI`, `$FF6C`):**

- **CGB mode (default for CGB carts, `OPRI = 0`)**: the sprite with the **lower
  OAM index wins**; X is irrelevant.
- **DMG mode (`OPRI = 1`, written by the boot ROM for DMG-only carts)**: the
  sprite with the **smallest X wins**, ties broken by OAM index — identical to
  the original DMG.
- Manual Ch. 2 §1.9: with equal X, lower OBJ number wins on both; with different
  X, DMG/DMG-mode uses smallest X, CGB mode uses OAM order.
- **"BG over OBJ" shadow trick**: the PPU first resolves sprite-vs-sprite
  priority to pick a single "object pixel" (the BG-over-OBJ bit is *not* consulted
  during this step); only afterwards is that pixel's BG-over-OBJ bit checked.
  A high-priority sprite with bit 7 set therefore **masks** lower-priority
  sprites behind the BG even if they have bit 7 clear — usable to hide only part
  of a sprite (documented in Pan Docs `OAM`).
- BG-vs-OBJ priority in CGB mode depends on **three** flags (BG attr bit 7,
  OAM attr bit 7, `LCDC` bit 0) — full rules in §8.

---

## 7. HDMA/VDMA (transfers to VRAM)

Registers `$FF51-$FF55` (historically HDMA1-5; Pan Docs names them
`VDMA_SRC_HIGH/LOW`, `VDMA_DEST_HIGH/LOW`, `VDMA_LEN`):

| Register | Address | Content |
|---|---|---|
| `VDMA_SRC_HIGH` | `$FF51` | source bits 15-8 (`$00-$7F` ROM or `$A0-$DF` SRAM/WRAM) |
| `VDMA_SRC_LOW` | `$FF52` | source bits 7-0; **low nibble forced to 0** |
| `VDMA_DEST_HIGH` | `$FF53` | dest bits 15-8 (`$80-$9F`) |
| `VDMA_DEST_LOW` | `$FF54` | dest bits 7-0; low nibble forced to 0 (dest range `$8000-$9FF0`) |
| `VDMA_LEN` | `$FF55` | write: bit 7 = mode, bits 6-0 = `n`; read: active flag + remaining length |

- **Length**: bytes = `16 × (n + 1)`, `n = 0..127` → **16 to 2048 bytes**
  (128 blocks) per request. Length must be a multiple of 16 (manual Ch. 2 §1.8.2, p. 68).
- Writing `$FF55` **starts** the transfer (manual Ch. 2 §1.8.4, p. 69): bit 7 = 1 arms
  HBlank DMA (first copy in the next HBlank; writing bit 7 = 0 later stops it from the
  following HBlank on), bit 7 = 0 starts a general-purpose DMA at once — but the manual
  notes this applies **only when bit 7 is already 0** (a fresh write of 0 right after an
  HDMA was cancelled restarts GDMA).

### Modes

| Mode | Bit 7 | Behavior |
|---|---|---|
| **General-purpose DMA (GDMA)** | 0 | Copies everything at once; **CPU is stalled for the whole transfer**. Only valid with LCD off or during VBlank (manual: ensure the transfer does not overlap STAT modes 10/11). After completion, reading `$FF55` returns `$FF`. Only a reset can abort a GDMA in progress. |
| **HBlank DMA (HDMA)** | 1 | Copies **16 bytes at the start of every HBlank**, scanlines 0-143, none during VBlank, until done; CPU is paused only during each 16-byte copy. Writing bit 7 = 0 **cancels** it; `$FF55` then reports the remaining blocks with bit 7 set. While running, reads return remaining blocks with bit 7 = 0; when done → `$FF`. |

- **Rate is fixed**: 8 µs per 16-byte block regardless of CPU speed
  (8 M-cycles normal / 16 M-cycles double). Up to ≈2280 bytes fit in one VBlank
  (a single GDMA request still caps at 2048 — chain requests for more).
- **Start conditions (manual, required)**: start HDMA with `LCDC` on and STAT
  mode ≠ 00 (starting in mode 00 can corrupt VRAM); start GDMA with LCD off or
  in VBlank. **Do not execute `HALT` while HDMA is running** (it can wedge both).
- **Banking hazards**: source reads from the *currently active* ROM/WRAM bank;
  destination writes to the *currently active* VRAM bank (`VBK`) — never change
  `VBK`/`WBK` (or ROM bank) mid-transfer.
- Triggers/quirks: starting HDMA during HBlank performs the first copy at once;
  with LCD off, exactly one copy happens until the LCD is re-enabled; more than
  128 blocks can be streamed by rewriting `$FF55` after each completion without
  re-setting the address registers.
- **vs OAM DMA (`$FF46`)**: OAM DMA copies **160 bytes** (40 × 4 B) from
  `$XX00-$XX9F` (source in `$0000-$DF00`, `$100` steps) to OAM in **160 µs**;
  during it the CPU can only touch HRAM, so the trigger lives in an HRAM
  routine. In **CGB mode the source may be ROM** (not allowed on DMG), and the
  rate **doubles** in double-speed mode; when the source is VRAM/WRAM, the
  active `VBK`/`WBK` bank is the one copied. HDMA never touches OAM; OAM DMA
  never touches VRAM.

Classic HRAM OAM-DMA routine (manual Ch. 2 §1.8.1):

```asm
; Copy to HRAM first, then: call $FF80
oam_dma::
    di
    ld a, HIGH(wOAMShadow)  ; e.g. $C0 → copies $C000-$C09F
    ldh [rDMA], a           ; $FF46 — starts immediately
    ld a, 40                ; wait ≥ 160 M-cycles (4 M per loop iteration)
.wait:
    dec a
    jr nz, .wait
    ei
    ret
```

---

## 8. PPU and layers on the CGB

- **Same timing as the DMG**: 160 × 144, **59.73 Hz**, 456 T-cycles/scanline,
  154 lines (LY 144-153 = VBlank), **70,224 T-cycles/frame**, 9.198 kHz line rate.
- **Still 3 layers** (BG, Window, OBJ) — the CGB adds no layer, it adds
  **per-cell attributes**: BG/Window priority can flip per tile (attribute bit 7),
  and `LCDC` bit 0 changes meaning:

| `LCDC` bit 0 | Mode | Meaning |
|---|---|---|
| `0` | Non-CGB | BG & Window blank (window-enable bit ignored) |
| `1` | Non-CGB | BG & Window enabled |
| `0` | **CGB** | **Master priority**: OBJ always on top; BG/Window still *display* (they cannot be blanked this way — manual Ch. 5 §5) |
| `1` | **CGB** | Per-pixel priority resolved from the three flags below |

**BG vs OBJ priority in CGB mode** (Pan Docs `Tile_Maps`; BG color index 0 is
transparent so OBJ always wins there):

| LCDC.0 | OAM attr.7 | BG attr.7 | Winner |
|---|---|---|---|
| 0 | 0 | 0 | OBJ |
| 0 | 0 | 1 | OBJ |
| 0 | 1 | 0 | OBJ |
| 0 | 1 | 1 | OBJ |
| 1 | 0 | 0 | OBJ |
| 1 | 0 | 1 | BG (color 1-3), else OBJ |
| 1 | 1 | 0 | BG (color 1-3), else OBJ |
| 1 | 1 | 1 | BG (color 1-3), else OBJ |

  (OAM bit 7 grants OBJ priority when **clear**; sprite-vs-sprite priority is
  resolved *before* any BG comparison — §6.)

- BG maps render as before (32×32 with wrap); the Window likewise, but the
  **CGB-only multi-window trick**: set `WX` ≥ 167 during HBlank to split the
  screen into stacked windows with different tile maps (manual App. 1 §2.1.3).
  `WX` must otherwise be 7-165 (0-6 and 166 are prohibited; 166 partially
  displays the window, ≥167 hides it).
- Turning the LCD off outside VBlank is a burn-in risk on early DMGs — but the
  manual notes **this restriction does not apply to CGB** (CGB-only software need
  not time `LCDC` bit 7).
- **No-CGB fallback rendering**: color attributes are ignored, everything is
  drawn with palette 0/1 via BGP/OBP0/OBP1 → a badly-detected CGB game looks
  "monochrome with the auto palette" (and Non-CGB mode still differs from a real
  DMG in STAT behavior — see Pan Docs `STAT`).

---

## 9. Sound — identical to the DMG

**Same 4 channels, same registers `$FF10-$FF3F`:**

| Channel | Registers | Synthesis |
|---|---|---|
| CH1 | `$FF10-$FF14` | Pulse + sweep |
| CH2 | `$FF16-$FF19` | Pulse |
| CH3 | `$FF1A-$FF1E` + wave RAM `$FF30-$FF3F` | Wave (32 × 4-bit samples) |
| CH4 | `$FF20-$FF23` | Noise (LFSR 15/7 bits) |
| Control | `$FF24-$FF26` | Master volume/pan, channel status |

- No extra channels, no PCM/wave-banking, no extra wave RAM bank.
- **Double speed does NOT change frequencies, envelopes, or any sound timing**
  (the APU keeps its base clock) — same tune, same pitch, same envelope speeds.
  Only CPU-domain delays shrink (§12).
- Boot differences: the rare **CGB0 boot ROM does not initialize wave RAM**,
  which changes the title-screen music of *R-Type*; otherwise the APU powers up
  with the same values as the DMG (`$FF10=$80`, `$FF11=$BF`, `$FF12=$F3`,
  `$FF26=$F1`, …).
- VIN (headphone-in mixing) terminals work **only on CGB** (manual Ch. 3 §3).
- Manual caution (App. 1 §2.3.2): initialize wave RAM `$FF30-$FF3F` *before*
  enabling CH3 — setting the trigger flag while CH3 runs destroys the samples.

---

## 10. Boot ROM and startup (CGB)

- **2048 bytes total = 256 + 1792**, **split in two**: `$0000-$00FF` and
  `$0200-$08FF`. The gap leaves the cartridge header (`$0100-$014F`) visible in
  between. (Monochrome consoles: 256 B; SGB boot ROMs perform no checks — the
  SNES BIOS does.)
- **Sequence**:
  1. Unpack the Nintendo logo to VRAM and copy it to a buffer in HRAM.
  2. Decompress the small logo, set up compatibility palettes (§5), play the
     animation with the "ba-ding!" sound (for monochrome games the user may pick
     a palette with buttons during the logo).
  3. **Logo check — from the HRAM buffer, and only the first half (first `$18`
     bytes) is compared** (known bug; a ROM with a correct top half and broken
     bottom half passes — still unfixed in the later CGB-AGB boot ROM).
  4. **Header checksum**: `checksum = checksum - byte - 1` over `$0134-$014C`
     must equal `$014D`, else the boot ROM locks up.
  5. Fade all BG palettes to white; enter the mode implied by `$0143`
     (CGB flag → written to `SYS`; otherwise `$04` → `SYS`, `$01` → `OPRI`,
     plus the compatibility palettes).
  6. Write `$FF50` (BANK) with **`A = $11`**, unmap the boot ROM → first
     cartridge instruction at `$0100`.
- **Manual's hand-off conditions**: starting address `$0150` by default (jump
  placed at `$0102`/`$0103`), `LCDC = $91`, stack = `$FFFE`.
- **CPU state at hand-off (CGB, at PC = $0100)** — Pan Docs, from boot ROM
  disassembly + Mooneye tests (volatile; rely on as little as possible):

| Register | Value | Register | Value |
|---|---|---|---|
| A | `$11` | F | Z=1 N=0 H=0 C=0 |
| B | `$00` | C | `$00` |
| D | `$FF` | E | `$56` |
| H | `$00` | L | `$0D` (HL = `$000D`) |
| PC | `$0100` | SP | `$FFFE` |

  Key hardware registers at that moment (CGB/AGB column): `LCDC=$91`, `BGP=$FC`,
  `IF=$E1`, `IE=$00`, `DMA=$00`, `SC=$7F`, `SPD=$7E`, `VBK=$FE`, `WBK=$F8`,
  `RP=$3E`, `HDMA1-5=$FF`; WRAM/HRAM are **random**; OBP0/OBP1 are uninitialized.
  (For GBA identification, `B=$01` instead of `$00`.)

### Practical detection

- **Boot value of A** (manual Ch. 5 §6.2): `$01` → DMG/SGB, `$FF` → MGB/SGB2,
  `$11` → CGB **or GBA in GBC mode** (disambiguate with `B` bit 0). A is clobbered
  almost immediately — capture it in the entry point:

```asm
EntryPoint::
    ld [wMachine], a      ; A is $11 on CGB/AGB — save it FIRST
    jp Start
```

- **Write-probe** (works even after boot, and proves enhancements are actually
  enabled rather than just the console identity):

```asm
; Returns carry set = CGB mode enabled
DetectCGBMode::
    ld a, 1
    ldh [VBK], a          ; $FF4F — Non-CGB mode forces bit 0 back to 0
    ldh a, [VBK]
    and 1                 ; 1 = CGB mode, 0 = Non-CGB (reads $FE)
    scf
    ret nz
    or a                  ; clear carry
    ret
```

  Equivalent probes: arm `SPD` bit 0 and read it back; write a WRAM bank number
  to `$FF70` and check the low 3 bits (`$FF` on Non-CGB); check `OPRI`.

---

## 11. Maximum limits (summary)

| Concept | Limit |
|---|---|
| Color space | **32,768** (RGB555) |
| **Simultaneous colors** | **56** (32 BG + 24 OBJ) |
| Palettes | **8 BG + 8 OBJ** × 4 colors (CRAM 2 × 64 B) |
| Composition layers | **3** (BG, Window, OBJ) |
| Tiles in VRAM | **384 × 2 banks = 768 slots** (8×8, 2 bpp; `$8000-$97FF` per bank) |
| Sprite tiles | `$8000-$8FFF` in **bank 0 or 1** → **512** slots |
| Tile maps + attributes | 2 × 32×32 (attributes in VRAM bank 1) |
| Sprites total / per line | **40 / 10** (hard limit, Y-based selection) |
| Resolution / refresh | 160 × 144 / 59.73 Hz (456 T/line, 154 lines, 70,224 T/frame) |
| CPU | 4.194304 MHz · **8.388608 MHz double speed** (1 M-cycle ≈ 0.5 µs) |
| System RAM | **32 KiB** (8 × 4 KiB) + **127 B HRAM** (`$FF80-$FFFE`) |
| VRAM | **16 KiB** (2 × 8 KiB) |
| Cartridge ROM / RAM | up to **8 MiB** (512 banks) / **128 KiB** (16 banks) with MBC5 |
| OAM DMA | 160 B, 160 µs (rate doubles in double-speed mode) |
| HDMA/GDMA | 16-2048 B per request (16 B granularity), 8 µs per block; ≈2280 B fit in one VBlank |
| Serial (external clock) | max 512 kHz CGB↔CGB, 500 kHz others, 256 kHz CGB↔DMG |
| Sound | 4 channels (unchanged vs DMG) |
| Boot ROM | 2048 B (256 + 1792, split) |
| Extras | HDMA, IR, OPRI, per-cell palettes/attributes |

---

## 12. CGB programming notes

### 12.1 Safe CRAM (palette) writes

CRAM is locked during PPU mode 3 — write only in **VBlank (mode 1) or HBlank
(mode 0)**; a dropped write still advances the auto-incrementer, which desyncs
the rest of the upload (classic palette-glitch bug). 64 bytes of BG CRAM cost a
few hundred M-cycles — trivially inside VBlank (1140 M-cycles).

```asm
; Upload BG palette 0 (4 colors × 2 bytes) — call in VBlank/HBlank
LoadBGPalette0::
    ld a, $80              ; bit7 = auto-increment ON, bits6-0 = address 0
    ldh [BGPI], a          ; $FF68
    ld hl, wBGPal0
    ld b, 8
.loop:
    ld a, [hl+]
    ldh [BGPD], a          ; $FF69 — address advances after each write
    dec b
    jr nz, .loop
    ret

; RGB555 word: (B << 10) | (G << 5) | R   — define `rgb` accordingly
;   rgb r,g,b  ==>  dw (b << 10) | (g << 5) | r
wBGPal0::
    rgb 31, 31, 31         ; $7FFF white
    rgb  0,  0,  0         ; $0000 black
    rgb 31,  0,  0         ; $001F red
    rgb  0, 31,  0         ; $03E0 green
```

Reading CRAM back: writes auto-increment, **reads do not** — reset the index
before each read burst.

```asm
ReadBGPal0::
    xor a                  ; address 0
    ldh [BGPI], a          ; $FF68
    ld hl, wBuffer
    ld b, 8
.loop:
    ldh a, [BGPD]          ; $FF69 — index does NOT advance on reads
    ld [hl+], a
    dec b
    jr nz, .loop
    ret
```

### 12.2 VRAM bank discipline before tile uploads

Always select the target bank before writing tiles/attributes and **restore bank
0** afterwards — leftover `VBK = 1` silently redirects every later VRAM write.

```asm
UploadTilesBank1::
    ld a, 1
    ldh [VBK], a           ; $FF4F — now writing VRAM bank 1
    ld hl, $8000
    ld de, wTileData
    ld bc, wTileDataEnd - wTileData
.copy:
    ld a, [de]
    ld [hl+], a
    inc de
    dec bc
    ld a, b
    or c
    jr nz, .copy
    xor a
    ldh [VBK], a           ; back to bank 0 (safe default)
    ret
```

Manual rule (Ch. 5 §6.3): **transfer BG attributes before the BG tile map
codes**; even when only attributes change, re-transfer the tile code from the
same address — this keeps map and attribute map coherent for the renderer.

### 12.3 HDMA usage patterns

- **Bulk load (LCD off or VBlank)** — GDMA, CPU stalls until done:

```asm
; Copy 256 bytes from WRAM to VRAM $8000 (LCD off or inside VBlank)
StartGDMA::
    ld a, HIGH(wSrc)
    ldh [VDMA_SRC_HIGH], a ; $FF51
    ld a, LOW(wSrc)
    ldh [VDMA_SRC_LOW], a  ; $FF52 — low nibble ignored
    ld a, HIGH($8000)
    ldh [VDMA_DEST_HIGH], a; $FF53
    ld a, LOW($8000)
    ldh [VDMA_DEST_LOW], a ; $FF54
    ld a, (256 / 16) - 1   ; $0F: 16 blocks, bit7 = 0 → GDMA (max $7F = 2048 B)
    ldh [VDMA_LEN], a      ; $FF55 — writing starts it; CPU is stalled until done
    ret
```

- **Streaming during gameplay** — HDMA, 16 bytes per HBlank (LCD on, STAT ≠ 00,
  **no `HALT` while active**):

```asm
; Stream 64 B (4 blocks) at 16 bytes per HBlank until done or cancelled
StartHDMA::
    ; ...same $FF51-$FF54 setup as above...
    ld a, $80 | ((64 / 16) - 1)  ; bit7 = 1 → HBlank DMA, n = 3 → 4 blocks
    ldh [VDMA_LEN], a      ; $FF55
    ret
; Cancel:  ld a, $00 / ldh [VDMA_LEN], a → reports remaining blocks (bit7 set)
; Chain:   after $FF55 reads $FF, write it again to continue (addresses persist)
```

- Never change `VBK`, `WBK`, or the MBC ROM bank while a transfer reads/writes
  that region; source `$0000-$7FF0` / `$A000-$DFF0`, dest `$8000-$9FF0`.

### 12.4 Double-speed tradeoffs

- **Doubles CPU-domain work only**: loops, game logic, DIV/TIMA, serial, OAM DMA.
  PPU frame rate, HDMA throughput per frame, and **all audio** stay fixed — so a
  double-speed engine gets 2× logic per frame but the *same* VRAM/CRAM bandwidth
  per frame and the same music.
- Convert delays: a busy-loop or `DIV`-based wait measured in M-cycles must be
  **halved** after switching (TIMA rates double too); LY/STAT-based waits need
  no change.
- Cost: roughly 2× battery drain; IR links require both units at the same speed;
  officially only MBC5-class cartridges were sanctioned for double-speed + VDMA.
- Use it when logic or software rendering is the bottleneck (e.g. per-frame
  attribute/tile recomposition), not when you merely want "more colors".

### 12.5 Palette-during-VBlank recipes

```asm
; Wait for the start of VBlank
WaitVBlank::
    ldh a, [LY]            ; $FF44
    cp 144
    jr c, WaitVBlank
    ret

; Full BG palette set (64 B) inside one VBlank
UploadAllBGPalettes::
    call WaitVBlank
    ld a, $80
    ldh [BGPI], a          ; $FF68, auto-increment from 0
    ld hl, wAllBGPalettes  ; 64 bytes
    ld b, 64
.loop:
    ld a, [hl+]
    ldh [BGPD], a          ; $FF69
    dec b
    jr nz, .loop
    ret                     ; done well within the 1140 M-cycles of VBlank
```

- Partial updates (fade, flash): compute deltas into a buffer during the frame,
  upload only those bytes in VBlank.
- For mid-frame palette swaps (raster effects), do it from a STAT/HBlank
  interrupt — never while `LY` is in mode 3.
- OBJ palettes: same recipe with `$FF6A`/`$FF6B`; remember OBJ color 0 slots are
  never displayed (initialize them anyway if you reuse the buffers for BG).

### 12.6 Sprite setup checklist (CGB)

- Set attribute bit 3 (tile VRAM bank) and bits 2-0 (OBJ palette) for every
  sprite; leave bit 4 = 0 unless you rely on DMG-compat palette selection.
- Choose `OPRI` semantics: CGB mode = OAM order (reorder OAM to change
  precedence); DMG mode = X order (sort by X as on DMG).
- Hide idle sprites via Y (0 / ≥160), not X, to protect the 10-per-line budget.
- Upload the OAM shadow via `$FF46` from HRAM during VBlank (§7).

---

## References

- Pan Docs (`https://gbdev.io/pandocs`, commit `728441a`): `Specifications`,
  `Palettes`, `CGB_Registers`, `VDMA`, `OAM`, `Tile_Maps`, `LCDC`,
  `Power_Up_Sequence`, `The_Cartridge_Header`, `STAT`, `Rendering`.
- *Game Boy Programming Manual* Ver 1.1 (DMG-06-421), extracted text
  `DEV_TEMP/ocr/GB_Programming_Manual_v1.1.txt`: Ch. 1 §2.6 (CGB CPU
  functions, speed switch, infrared; pp. 34-46), Ch. 2 §1.2-1.9 (VRAM banks, DMA,
  OAM priority; pp. 59-71), Ch. 2 §2 (CGB color display; pp. 72-76), Ch. 3 (sound,
  pp. 77-92), Ch. 5 (monitor ROM, recognition data, CGB detection; pp. 125-136),
  App. 1 §2.4 (programming cautions; pp. 257-259), App. 2 (register summaries,
  pp. 267-283).
- GBCTR — *Game Boy: Complete Technical Reference* (Gekkio), CGB sections.
- Local sibling documents: `GB_HARDWARE.md`, `GB_PROGRAMMING.md` (§12 documents the
  real CGB palette extraction by running ROMs on our `gbs-mcp` core under `<GBS_ROOT>`),
  `SGB_HARDWARE.md` / `SGB_PROGRAMMING.md`.
