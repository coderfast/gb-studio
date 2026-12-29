# SGB_PROGRAMMING.md — Super Game Boy programming (SGB/SGB2)

> Programming guide for **Super Game Boy**-enhanced Game Boy software: detection, the
> command/packet protocol, palettes/attributes/borders, multiplayer input and SGB sound.
> Primary source: the official **GAME BOY PROGRAMMING MANUAL Ver 1.1**
> (DMG-06-4216-001-B), Ch. 6 (pp. 137-186), Ch. 7 (pp. 187-214) and Appendix 1 §4
> (p. 263) — extracted text `DEV_TEMP/ocr/GB_Programming_Manual_v1.1.txt`; byte layouts
> cross-checked against the nocash Pan Docs revision. Hardware background:
> [SGB_HARDWARE.md](SGB_HARDWARE.md). The game itself is still plain DMG code
> ([GB_PROGRAMMING.md](GB_PROGRAMMING.md)); SGB is an *additive* layer.

---

## 1. Detection and startup requirements

### 1.1 ROM registration data (required)

To use any SGB system command (manual Ch. 6 §5.1, App. 1 §4.1):

| Address | Value | Meaning |
|---|---|---|
| `$0146` | `$03` | SGB support flag (enables system commands) |
| `$014B` | `$33` | "new licensee" marker (use the new licensee code at `$0144-$0145`) |

Recompute the header checksum after changing these.

### 1.2 Recognizing the hardware (manual Ch. 6 §4.2)

Two tests identify all four machines:

1. **Boot accumulator** (captured at `$0100`): `$01` = DMG *or* SGB; `$FF` = MGB/MGL
   *or* SGB2; `$11` = CGB (see GB_PROGRAMMING.md §14).
2. **MLT_REQ test**: send `MLT_REQ` requesting multiplayer and check whether the
   joypad-ID readback starts rotating (§6). No rotation = handheld.

| A at entry | MLT_REQ rotates | Machine |
|---|---|---|
| `$01` | no | DMG |
| `$01` | yes | **SGB** |
| `$FF` | no | MGB/MGL |
| `$FF` | yes | **SGB2** |

Send `MLT_REQ` with byte 1 = `0` to return to single-player mode afterwards. (If a game
must detect SGB without using any SGB feature, the manual's U.S. note, App. 1 §6,
prescribes the MLT_REQ probe or Nintendo's `SGBCHK` library — and still sets `$0146`.)

### 1.3 Required initialization data

- **Default data (App. 1 §4.2 / Ch. 6 §5.2, required):** before using system commands,
  send these 8 register-file packets (`DATA_SND` commands that patch SNES W-RAM):

```rgbasm
; 16 bytes per packet, sent verbatim (manual Ch. 6 §5.2)
sgb_init_data:
    db $79,$5D,$08,$00,$0B,$8C,$D0,$F4,$60,$00,$00,$00,$00,$00,$00,$00
    db $79,$52,$08,$00,$0B,$A9,$E7,$9F,$01,$C0,$7E,$E8,$E8,$E8,$E8,$E0
    db $79,$47,$08,$00,$0B,$C4,$D0,$16,$A5,$CB,$C9,$05,$D0,$10,$A2,$28
    db $79,$3C,$08,$00,$0B,$F0,$12,$A5,$C9,$C9,$C8,$D0,$1C,$A5,$CA,$C9
    db $79,$31,$08,$00,$0B,$0C,$A5,$CA,$C9,$7E,$D0,$06,$A5,$CB,$C9,$7E
    db $79,$26,$08,$00,$0B,$39,$CD,$48,$0C,$D0,$34,$A5,$C9,$C9,$80,$D0
    db $79,$1B,$08,$00,$0B,$EA,$EA,$EA,$EA,$EA,$A9,$01,$CD,$4F,$0C,$D0
    db $79,$10,$08,$00,$0B,$4C,$20,$08,$EA,$EA,$EA,$EA,$EA,$60,$EA,$EA
```

- **SOU_TRN default data (App. 1 §4.3 / Ch. 6 §5.3, required before `SOU_TRN`):** the
  same 5 packets every time sound data is transferred (they restart the APU sound
  boot program):

```rgbasm
sgb_sound_init_data:                       ; each line = one 16-byte packet
    db $79,$00,$09,$00,$0B,$AD,$C2,$02,$C9,$09,$D0,$1A,$A9,$01,$8D,$00
    db $79,$0B,$09,$00,$0B,$42,$AF,$DB,$FF,$00,$F0,$05,$20,$73,$C5,$80
    db $79,$16,$09,$00,$0B,$03,$20,$76,$C5,$A9,$31,$8D,$00,$42,$68,$68
    db $79,$21,$09,$00,$01,$60,$00,$00,$00,$00,$00,$00,$00,$00,$00,$00
    db $79,$00,$08,$00,$03,$4C,$00,$09,$00,$00,$00,$00,$00,$00,$00,$00
```

---

## 2. Sending commands (the packet protocol)

Commands are sent serially through `JOYP` (`$FF00`) bits 4-5 (`P14`/`P15`) into the
128-bit register file (manual Ch. 6 §2.1):

- **Start pulse** (both lines low) begins every packet; then one pulse per bit:
  `0` = low pulse on `P14`, `1` = low pulse on `P15`; the other line stays high.
- **Bit order: LSB of each byte first.** A packet = **128 data bits + stop bit 0**
  (the stop bit must always be sent).
- **Pulse timing**: low pulse ≥ 5 µs, high interval ≥ 15 µs.
- **≥ 60 ms (4 frames) between packets.** Do not poll the joypad while sending
  (disable that part of the VBlank handler).
- Packet layout: byte 0 = **command code × 8 + packet count** (count = total packets
  of this command, 1-7); bytes 1-15 = parameters. Continuation packets carry **16
  parameter bytes each** (no command byte) — up to **15 + 6×16 = 111 parameter bytes**
  per command. Unused trailing bytes are `$00`.

Reference sender (rgbasm; calibrate delays for 4.194 MHz — double the loop counts in
CGB double speed, though SGB code normally runs at single speed):

```rgbasm
; SGB_SendPacket: send the 16 bytes at [hl] (interrupts must be off)
SGB_SendPacket::
    push bc
    ld   a, $00
    ldh  [rJOYP], a        ; start pulse: P14 + P15 low
    call SGB_Delay5us
    ld   a, $30
    ldh  [rJOYP], a        ; idle high
    call SGB_Delay15us
    ld   c, 16             ; 16 bytes
.byteLoop:
    ld   a, [hl+]
    ld   d, a
    ld   b, 8              ; 8 bits, LSB first
.bitLoop:
    srl  d                 ; next bit into carry
    ld   a, $20            ; P14 low pulse = 0
    jr   nc, .send
    ld   a, $10            ; P15 low pulse = 1
.send:
    ldh  [rJOYP], a
    call SGB_Delay5us      ; low phase
    ld   a, $30
    ldh  [rJOYP], a
    call SGB_Delay15us     ; high phase
    dec  b
    jr   nz, .bitLoop
    dec  c
    jr   nz, .byteLoop
    ld   a, $20            ; stop bit (0)
    ldh  [rJOYP], a
    call SGB_Delay5us
    ld   a, $30
    ldh  [rJOYP], a
    call SGB_Delay15us
    pop  bc
    ret
```

For multi-packet commands, call once per packet (with the 60 ms gap) and feed the
concatenated parameter bytes.

---

## 3. VRAM (image-signal) transfers

Commands ending in `_TRN` move **4 KiB** from GB VRAM (`$8000-$8FFF`, displayed as
tiles) into SGB RAM and on to the SNES (manual Ch. 6 §2.2, p. 144):

1. Load the 4 KiB payload into `$8000-$8FFF` and display it as the BG: tile map must
   show unsigned tile indices `$00-$FF` in order (first screen row = `$00-$13`, next =
   `$14-$27`, …), no scrolling, **OBJ and Window off**, `BGP = $E4` (so raw tile bits
   pass through), LCD on.
2. Mask the display with `MASK_EN` (`10h`/`11h`) so the player does not see the
   payload.
3. Send the `_TRN` command packet. The data must be in VRAM **before the frame
   preceding** the command; `SOU_TRN` completes **6 frames** after issue (not counting
   the issue frame).

---

## 4. Command reference

Byte 0 of every packet is `command × 8 + packet count`. Codes (manual Ch. 6 §3.1):

| Command | Code | Packets | Function |
|---|---|---|---|
| `PAL01` | `00h` | 1 | Set SGB palettes 0 (colors 0-3) and 1 (colors 1-3) |
| `PAL23` | `01h` | 1 | Set palettes 2 and 3 |
| `PAL03` | `02h` | 1 | Set palettes 0 and 3 |
| `PAL12` | `03h` | 1 | Set palettes 1 and 2 |
| `ATTR_BLK` | `04h` | 1-7 | Rectangular regions (≤ 18 data sets) |
| `ATTR_LIN` | `05h` | 1-7 | Character lines (≤ 110 data sets) |
| `ATTR_DIV` | `06h` | 1 | Split screen in two halves |
| `ATTR_CHR` | `07h` | 1-6 | Per-character attributes (≤ 360 entries) |
| `SOUND` | `08h` | 1 | Play/stop effects A/B, set BGM flag |
| `SOU_TRN` | `09h` | 1 | VRAM → APU RAM (score/samples) |
| `PALSET` | `0Ah` | 1 | Apply system palettes + optional attribute file |
| `PAL_TRN` | `0Bh` | 1 | VRAM → 512 system color palettes |
| `ATRC_EN` | `0Ch` | 1 | Border "attraction" (demo) mode on/off |
| — | `0Dh` | — | **Use prohibited** (test mode) |
| `ICON_EN` | `0Eh` | 1 | Disable built-in palette/icon functions |
| `DATA_SND` | `0Fh` | 1 | Write ≤ 11 bytes to SNES W-RAM |
| `DATA_TRN` | `10h` | 1 | VRAM → SNES W-RAM (4 KiB) |
| `MLT_REQ` | `11h` | 1 | Multiplayer request (detection) |
| `JUMP` | `12h` | 1 | Set SNES PC / NMI vector |
| `CHR_TRN` | `13h` | 1 | VRAM → SNES border/sprite tiles |
| `PCT_TRN` | `14h` | 1 | VRAM → border screen map + palettes |
| `ATTR_TRN` | `15h` | 1 | VRAM → 45 attribute files |
| `ATTR_SET` | `16h` | 1 | Apply attribute file to the window |
| `MASK_EN` | `17h` | 1 | Mask (blank/freeze) the game window |
| — | `18h` | — | **Use prohibited** |
| `PAL_PRI` | `19h` | 1 | App palette vs. player palette priority |

Selected payload layouts (bytes after the command byte; `-` = fill `$00`):

**`PAL01`/`PAL23`/`PAL03`/`PAL12`** — 7 colors × 2 bytes: colors 0-3 of the first
palette, then colors 1-3 of the second (color 0 is shared — §5.1). Color word:
`0bbbbbgggggrrrrr`, low byte first.

**`PALSET`** — b1-2, b3-4, b5-6, b7-8: system palette numbers (0-511, little-endian)
for SGB palettes 0-3; b9: bit 7 = apply attribute file, bit 6 = cancel mask,
bits 0-5 = ATF number (`00h-2Ch`).

**`ATTR_BLK`** — b1: number of sets (`01h-12h`); each set (6 bytes): control code
(bit 0 = change inside, bit 1 = change border line, bit 2 = change outside; 0 = none),
palette byte (bits 0-1 inside, 2-3 border line, 4-5 outside), x1, y1, x2, y2 of the
rectangle. Sets are packed continuously across packets.

**`ATTR_LIN`** — b1: number of sets (`01h-6Eh`); each set (1 byte): bits 0-4 line
number, bits 5-6 palette, bit 7 = 0 vertical line (H coord) / 1 horizontal line
(V coord). Later sets overwrite earlier ones on overlap.

**`ATTR_DIV`** — b1: bits 0-1 palette below/right, 2-3 above/left, 4-5 the division
line, bit 6 = 0 split left/right (H) / 1 split above/below (V); b2: coordinate.

**`ATTR_CHR`** — b1: start X, b2: start Y, b3-4: entry count (1-360, LSB first), b5:
writing style (0 = left→right, 1 = top→bottom), then 2-bit palette entries packed
4 per byte (first entry in the MSBs).

**`SOUND`** — see §7.1. **`SOU_TRN`** — see §7.3. **`MLT_REQ`** — b1: `0` = 1 player,
`1` = 2 players, `3` = 4 players (bit 0 = enable, bit 1 = four-player). **`MASK_EN`** —
b1: `0` cancel, `1` freeze current picture, `2` blank black, `3` blank color-00.

**`DATA_SND`** — b1-2: SNES address (little-endian), b3: bank, b4: byte count
(`01h-0Bh`), b5+: data. Free SNES areas: bank `00h` `$1800-$1FFF`, bank `7Eh`
`$B000-$BFFF`, bank `7Fh` `$0000-$FFFF`. **`DATA_TRN`** — b1-2: address, b3: bank
(4 KiB VRAM payload follows).

**`JUMP`** — b1-3: new SNES PC (address lo/hi, bank); b4-6: new NMI vector (all zero =
keep). NMI is disabled in the system program — enable it if used.

**`CHR_TRN`** — b1: `0` = tiles `$00-$7F`, `1` = tiles `$80-$FF` (border chars are
SNES 4bpp, 16 colors; names `$00` must be all-zero tiles, `$01` all-ones).
**`PCT_TRN`** — 4 KiB payload: 2048 B border map (1024 names, BG priority 0, palettes
4-6, 8×8 mode) + 3 palettes × 16 colors × 2 bytes.

**`PAL_PRI`** — b1: `0` = player-selected palette wins (app color commands ignored on
the window), `1` = application palette wins (commands `00h-07h`, `0Ah`, `16h` take
effect). Default `0`.

---

## 5. Palettes, attributes, borders

### 5.1 Color model

- 4 SGB palettes × 4 colors; **color 00 of all four palettes is one shared backdrop**
  (last write wins). Colors are BGR555 (§4).
- DMG pixels pick their SGB color through the **DMG palette registers**: SGB color
  number = the 2-bit shade that `BGP`/`OBPx` assigns to the pixel's color index
  (manual p. 148). For grayscale fidelity: shade `00` → light SGB color, `11` → dark.
  If two indexes share a shade, they share a color — dual-mode games that want all 4
  colors on SGB keep a separate DMG palette for SGB and branch on detection (§1.2).
- 512 **system palettes** (`PAL_TRN` payload = 512 × 4 colors × 2 B = 4 KiB at SNES
  `$3000-$3FFF`) are applied with `PALSET`. `PAL_TRN`/`ATTR_TRN` payloads must be
  prepared per §3.

### 5.2 Attribute files

`ATTR_TRN` payload = 45 files × **90 bytes** (`ATF0-ATF44`, 4050 bytes used): 20×18
cells × 2 bits (palette 0-3), written horizontally from the window's top-left.
`ATTR_SET` (b1 = file number `00h-2Ch`, b2 bit 0 = cancel mask after apply) or
`PALSET` (b9) selects the file. Direct `ATTR_*` commands (§4) are the alternative for
dynamic regions; they require `MASK_EN` arguments `10h`/`11h` (with freeze `01h`, use
the file commands instead — manual p. 155).

### 5.3 Border

`CHR_TRN` twice (tile halves `$00-$7F` / `$80-$FF`) + `PCT_TRN` (map + 3 palettes).
Custom tiles are SNES-format 4bpp; reserve names `$00`/`$01` for the blank/null tiles.
Mask with `MASK_EN` during the transfer and cancel afterwards. Border "attraction"
demo can be disabled with `ATRC_EN` b1 = `1`.

---

## 6. Multiplayer input

After `MLT_REQ` (b1 = `1` or `3`), controller data rotates through `JOYP`
(manual Ch. 6 §4.1):

1. Write `$30` to `rJOYP` (P14/P15 both high) and read the low nibble — it gives the
   **ID of the pad to read next**: `$F` = pad 1, `$E` = pad 2, `$D` = pad 3, `$C` = pad 4.
2. Read the pad normally (select button/d-pad rows, read bits 3-0 — see
   GB_HARDWARE.md §8.3).
3. Set P14/P15 high again — the ID **auto-advances** to the next pad (wrapping). Repeat
   until all pads are read. In 2-player mode the order is 1, 2, 1, 2, …; in 4-player
   mode 1, 2, 3, 4, 1, …

Notes: 4 players require the **Multiplayer 5** adapter; Multiplayer 5 and the SNES Mouse
cannot be used simultaneously; do not read keys while a command is being sent (§2).

---

## 7. SGB sound programming

### 7.1 `SOUND` (code `08h`)

| Byte | Content |
|---|---|
| 1 | Sound effect A code (Port 1, decay) |
| 2 | Sound effect B code (Port 2, sustain) |
| 3 | Attributes: bits 1-0 = A pitch, 3-2 = A volume, 5-4 = B pitch, 7-6 = B volume |
| 4 | BGM code (`00h` = no change) |
| 5-15 | `00` |

Pitch field: `00`-`11` = 4 levels (manual §3.4.3: scale `00<01<10<11`, low→high).
Volume field: `0` = high, `1` = medium, `2` = low, `3` = **mute (fade out)** — mute
engages only when **both bits of the volume field are set** and applies globally
(effects A/B *and* APU BGM, with fade-out/in); writing any volume value to either
effect turns mute off (there is no separate mute-off flag; when muting, still set
pitch and volume for both ports). Manual §3.4.1-3.4.3 give per-effect recommended
pitch values.

Effect A codes (formant/action sounds, voices 6-7; code `00h` = retrigger dummy,
`80h` = stop):

| Code | Sound | Code | Sound | Code | Sound | Code | Sound |
|---|---|---|---|---|---|---|---|
| `01h` | Nintendo | `0Dh` | Explosion (medium) | `19h` | Jet takeoff | `25h` | Blocking strike |
| `02h` | Game Over | `0Eh` | Explosion (large) | `1Ah` | Jet landing | `26h` | Picture floats in/out |
| `03h` | Drop | `0Fh` | Attacked A | `1Bh` | Cup breaking | `27h` | Fade in |
| `04h` | OK A | `10h` | Attacked B | `1Ch` | Glass breaking | `28h` | Fade out |
| `05h` | OK B | `11h` | Hit (punch) A | `1Dh` | Level up | `29h` | Window opens |
| `06h` | Select A | `12h` | Hit (punch) B | `1Eh` | Air injection | `2Ah` | Window closes |
| `07h` | Select B | `13h` | Breath in | `1Fh` | Sword swing | `2Bh` | Big laser |
| `08h` | Select C | `14h` | Rocket projectile A | `20h` | Falling in water | `2Ch` | Stone gate opens/closes |
| `09h` | Mistake/buzzer | `15h` | Rocket projectile B | `21h` | Fire | `2Dh` | Teleportation |
| `0Ah` | Catch item | `16h` | Escaping bubble | `22h` | Wall collapsing | `2Eh` | Thunder |
| `0Bh` | Gate squeaks | `17h` | Jump | `23h` | Cancel | `2Fh` | Earthquake |
| `0Ch` | Explosion (small) | `18h` | Fast jump | `24h` | Walking/stepping | `30h` | Small laser |

Effect B codes (looping/ambient, voices 0,1,4,5; `00h` = retrigger, `80h` = stop;
`81h`/`82h` prohibited):

| Code | Sound | Code | Sound | Code | Sound |
|---|---|---|---|---|---|
| `01h` | Applause (small crowd) | `0Ah` | Lava flow / avalanche | `13h` | UFO flying |
| `02h` | Applause (medium crowd) | `0Bh` | Wave | `14h` | Electromagnetic waves |
| `03h` | Applause (large crowd) | `0Ch` | River | `15h` | Score up |
| `04h` | Wind | `0Dh` | Waterfall | `16h` | Fire |
| `05h` | Rain | `0Eh` | Small character running | `17h` | Camera shutter (formant) |
| `06h` | Storm | `0Fh` | Horse galloping | `18h` | Writing (formant) |
| `07h` | Hurricane / storm+thunder | `10h` | Warning sound | `19h` | Erasing / title (formant) |
| `08h` | Thunder | `11h` | Futuristic car / approaching car | | |
| `09h` | Earthquake | `12h` | Jet flying | | |

### 7.2 BGM flags (`SOUND` byte 4)

| Code | Meaning |
|---|---|
| `00h` | Dummy (retrigger current) |
| `01h-0Fh` | Play tune 1-15 from the transferred score data |
| `80h` | BGM stop |
| `FEh`, `FFh` | Use prohibited (system) |

Writing `01h-0Fh` **without** having transferred score data plays the built-in system
BGM — forbidden (it is system-only and may crash the driver). Mute is active at system
init: cancel mute (§7.1) before enabling BGM.

### 7.3 Score data and `SOU_TRN`

Score data lives at **`$2B00-$4AFF`** (8 KiB) in APU RAM (manual Ch. 7 §3.6-3.8):

- `gft` at `$2B00`: tune table (≤ 15 tune labels). Each tune = ordered block list,
  then repetition (loop count `01h-7Fh`, or endless with `82h-FFh`) + loop address,
  end code `$0000`. Each block lists **8 part pointers** (unused = `$0000`); each part
  is performance data ending in `$00`.
- **Performance data order: length → velocity+gate → interval** (repeat last values as
  needed). Codes:
  - Length (step time): `06h` 16th, `09h` dotted 16th, `0Ch` 8th, `12h` dotted 8th,
    `18h` quarter, `24h` dotted quarter, `30h` half, `48h` dotted half, `60h` whole.
  - Velocity+gate byte: bits 3-0 = velocity (`V10`=0 … `V99`=0Fh, ~0-99%),
    bits 6-4 = gate time (`P20`=0 … `P99`=7, 20-99%) — e.g. `P99+V99` = `7Fh`.
  - Interval: `81h-C7h` = note `C01`…`B50` (6 octaves; `…1` = sharp), `C8h` = tie
    (not at block start), `C9h` = rest. `CAh-DFh` prohibited.
  - Special symbols `E0h-F9h`: `sno` (`E0`) sound number (0-127), `pan` (`E1`),
    `pam` (`E2`), `vib` (`E3`)/`vof` (`E4`), `mvl` (`E5`, 192 = default)/`mv2` (`E6`),
    `tpl` (`E7`, 1-82)/`tp2` (`E8`), transposition (`E9`/`EA`), `tre` (`EB`)/`tof`
    (`EC`), `pvl` (`ED`)/`pv2` (`EE`), `pat` (`EF`), `vch` (`F0`), `swk` (`F1`)/
    `sws` (`F2`)/`sof` (`F3`), `tun` (`F4`), `ecv` (`F5`)/`eof` (`F6`), `edl` (`F7`),
    `ev2` (`F8`). Arguments follow the symbol in the table's order.
- **Transfer file format** (the `_TRN` payload): repeating records
  `dw count, dest_addr` + `count` data bytes, terminated by `dw $0000` + program start
  address **`$0400`**. Score destination is always **`$2B00`**; split payloads > 4 KiB
  into two `_TRN` transfers. Send the SOU_TRN init data (§1.3) first.
- **Samples in the score area** are allowed only for sound numbers `002h-004h`,
  `00Ch-00Eh`, `02Ah-02Ch`, combined with score data to stay under 8 KiB; per-sound
  directory (4 B at `$4B00 + n×4`) and `sod` (6 B at `$4C30 + n×6`) records must be
  transferred too (manual Ch. 7 §5).
- Cautions (Ch. 7 §3.7): echo is global — use `eof` if unused, keep `edl` echo time ≤ 2
  (higher destroys samples); recommended echo setup `ecv 000, vol 40/40`,
  `edl 2, feedback 90, filter 02`; BGM parts use channels 2-3; all SGB tunings are
  50 cents sharp of A = 440 Hz (compensate with `tun`); never reorder the source list.

---

## 8. Timing and synchronization

- **Packet spacing ≥ 60 ms** (4 frames); joypad polling must be suspended while sending.
- `SOU_TRN`: data prepared **before the frame preceding** the command; transfer ends
  **6 frames** after issue.
- `MASK_EN` freeze at startup: wait several frames after the DMG picture appears so the
  SNES has stored a picture; masking with `01h`/`10h`/`11h` is for startup only — do not
  mask during gameplay (manual Ch. 6 §3.2).
- GB and SNES frame rates do not lock (§1 of SGB_HARDWARE.md): time nothing by
  "SNES frames"; keep using the GB's own VBlank for game logic.
- Rumble carts: disable the motor on SGB/SGB2 (detect with §1.2) — GB_HARDWARE.md §4.5.

---

## 9. Programming cautions (manual Ch. 6 §3.3, §5; App. 1 §4)

- Always send the stop bit after each packet; fill unused packet bytes with `$00`; for
  multi-packet commands byte 0 only exists in the first packet (continuation packets
  are pure data).
- Two transfer paths exist — register file (commands) and 4 KiB image-signal (`_TRN`);
  do not mix their preparation steps (§2 vs §3).
- Never read controller input while a command transfer is in progress.
- `$0146`/`$014B` (§1.1), the 8 default packets (§1.3) and the 5 SOU_TRN packets are
  **required**, not optional.
- Use-prohibited command codes: `0Dh`, `18h` (and `FEh`/`FFh` BGM flags).
- `JUMP` runs code on the SNES — a wrong address hangs the system; write `00h` to
  `$1700` of bank `00` when executing transferred code (manual note on `DATA_TRN`).

---

## Sources

- *GAME BOY PROGRAMMING MANUAL Ver 1.1*, DMG-06-4216-001-B (Nintendo, 1999) —
  Ch. 6 "The Super Game Boy System" (pp. 137-186): command protocol, system command
  details, sound flags, multiplayer input, SGB recognition, initial data;
  Ch. 7 "Super Game Boy Sound" (pp. 187-214): score format, source list, transfer
  format; App. 1 §4 (p. 263) and §6 (p. 265): SGB programming cautions. Extracted
  text: `DEV_TEMP/ocr/GB_Programming_Manual_v1.1.txt`.
- nocash Pan Docs revision (`https://problemkaputt.de/pandocs.txt`), SGB Functions
  chapter — packet format, command byte layouts, sound-effect code tables (cross-check
  of OCR-degraded manual tables); nocash *fullsnes* (`https://problemkaputt.de/fullsnes.htm`),
  SGB section.
- Local: [SGB_HARDWARE.md](SGB_HARDWARE.md) (hardware reference),
  [GB_HARDWARE.md](GB_HARDWARE.md) (DMG core, MBC/rumble), [GB_PROGRAMMING.md](GB_PROGRAMMING.md)
  (DMG programming, header), GBC_HARDWARE.md (Color hardware).
