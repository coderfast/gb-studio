# SGB_HARDWARE.md — Super Game Boy (SGB/SGB2): technical reference

> Technical reference for the **Super Game Boy** (SGB, 1994) and **Super Game Boy 2**
> (SGB2, 1998): the Game Boy hardware that lives inside a Super NES cartridge. Primary
> source: the official **GAME BOY PROGRAMMING MANUAL Ver 1.1** (DMG-06-4216-001-B),
> Ch. 6 "The Super Game Boy System" and Ch. 7 "Super Game Boy Sound"
> (extracted text: `DEV_TEMP/ocr/GB_Programming_Manual_v1.1.txt`), cross-checked with
> Pan Docs and nocash fullsnes. Programming side (commands, detection, sound drivers):
> [SGB_PROGRAMMING.md](SGB_PROGRAMMING.md). The Game Boy side of the hardware is
> identical to the DMG — see [GB_HARDWARE.md](GB_HARDWARE.md); the docs assume that
> material.

---

## 1. Models and system architecture

| Model | Year | Difference |
|---|---|---|
| **SGB** | 1994-06 | No communication connector; GB CPU clock derived from the SNES clock (slightly fast, differs NTSC/PAL) |
| **SGB2** | 1998-01 | Adds a link-port connector (communication play); GB clock from an internal oscillator (same speed as handhelds). Not released in the U.S. |

An SGB is a Super NES cartridge containing essentially a whole Game Boy: DMG-class CPU
(SM83), PPU, APU, plus an **Intercommunication Device (ICD2)** with built-in SGB RAM, the
**SGB system program** (an SNES-side BIOS), and the CIC lockout chip. The Game Pak is
plugged into the SGB cartridge (32P card connector), the SGB into the SNES (62P edge).

**Video path** (manual Ch. 6 §1.1, p. 138): the GB PPU emits 2-bit grayscale image
signals (LD0/LD1); the ICD converts them into SNES character data and stores them in SGB
RAM; the system program DMAs them to SNES W-RAM and then to V-RAM, repeatedly. The
160×144 game window sits inside the 256×224 SNES screen; the surround is the **picture
frame (border)**.

**Sound path**: the GB APU output is fed unmodified into the SNES sound mixing circuit
(cartridge external-audio input), so plain GB audio reaches the TV without any software
support. SGB-enhanced software can additionally drive the SNES APU (Ch. 7).

**Input**: SNES controllers are forwarded to the GB joypad register; up to 4 pads with
MLT_REQ (§6). The SGB system program itself reads the first pad (menu, palette/border
selection, key remapping).

Because two consoles run at once, the GB frame rate and the SNES refresh (60/50 Hz) do
not lock — expect occasional duplicated/dropped frames (Pan Docs, `Specifications`).

---

## 2. What GB software can reach

| Resource | How it is reached | Size |
|---|---|---|
| **Register file** (command packets) | Serial bit-bang on `P14`/`P15` (`JOYP`, `$FF00`) | 128 bits = 1 packet |
| **SGB RAM** (data/program payloads) | Image-signal path: display the data as tiles, one `_TRN` command latches it | 4 KiB per transfer |
| SNES W-RAM / V-RAM | `DATA_SND`, `DATA_TRN`, `JUMP` | see [SGB_PROGRAMMING.md](SGB_PROGRAMMING.md) |
| SNES APU RAM | `SOU_TRN` (4 KiB per call) | up to ~58 KiB addressable (§5) |
| SGB color palettes | `PAL01/23/03/12`, `PAL_SET`, `PAL_TRN` | 4 palettes × 4 colors (+512 system palettes) |
| Screen attributes | `ATTR_BLK/LIN/DIV/CHR`, `ATTR_TRN`, `ATTR_SET` | 20×18 cells, 2 bits each |
| Border (picture frame) | `CHR_TRN` + `PCT_TRN` | 1024 SNES tiles + map + 3 palettes |
| Controllers | `MLT_REQ` | 1-4 pads |

Note: data transfers from the register file and SGB RAM to the SNES are performed by the
system program — the GB only produces the signals (manual Ch. 6 §2, p. 141).

---

## 3. Command transfer hardware (register file)

- **Serial protocol** on `P14`/`P15`: a *start* pulse (both lines LOW), then one pulse per
  bit — `0` = LOW pulse on `P14` (P15 HIGH), `1` = LOW pulse on `P15` (P14 HIGH).
  Bit order is **LSB of each byte first**; each packet is **128 bits + 1 stop bit (0)**
  which must always be transmitted (manual Ch. 6 §2.1, pp. 141-144).
- **Pulse timing** (manual timing figure, p. 142): low pulses ≥ **5 µs**, high intervals
  ≥ **15 µs**. Do not read the joypad register while sending (Ch. 6 §3.3).
- **Packet spacing**: ≥ **~60 ms (4 frames)** between packets.
- **Packet payload**: byte 0 = command code (bits 0-4, `0h-1Fh`) | packet count (bits 5-7,
  `1h-7h`, total including the first); bytes 1-15 = parameters. Multi-packet commands
  concatenate parameters across packets (byte 0 of follow-up packets continues the data);
  max **7 packets = 111 parameter bytes**. Unused bytes are `$00`.
- **Image-signal (VRAM) transfers**: commands ending in `_TRN` (`SOU_TRN`, `PAL_TRN`,
  `CHR_TRN`, `PCT_TRN`, `ATTR_TRN`, `DATA_TRN`) make the system program read the 4 KiB of
  SGB RAM that was displayed from GB VRAM (`$8000-$8FFF`): tile data is re-assembled from
  the video signal in original byte order. Requirements and timing: [SGB_PROGRAMMING.md
  §3](SGB_PROGRAMMING.md).

---

## 4. Display system: palettes, attributes, border

### 4.1 SGB color palettes

- **4 palettes × 4 colors** address the screen at once; each color is a **15-bit BGR**
  word (`0bbbbbgggggrrrrr`, stored low byte first, bit 15 unused).
- **Color 0 is shared**: SGB palettes 0-3 all take their color 00 from the *most recent*
  color-00 setting (the backdrop; manual Ch. 6 §3.2, p. 147).
- **512 system color palettes** (000-511, 4 colors each) live in SNES W-RAM
  (`$3000-$3FFF`); `PAL_TRN` fills them from a 4 KiB transfer, `PAL_SET` applies one per
  SGB palette. Built-in palettes plus the player's manual selection (system program
  screens) also feed these.
- **DMG grayscale → SGB color conversion**: the SGB maps screen colors through the *DMG
  palette registers*, not the tile bit pairs — a pixel with color index *i* is displayed
  in SGB color number *g*, where *g* is the 2-bit shade that BGP/OBP assigns to index *i*
  (manual Ch. 6 §3.2, p. 148). For faithful grayscale reproduction set SGB color 00 light
  and 11 dark. Gotcha: if two DMG indexes share one shade they share one SGB color —
  games that want all 4 SGB colors must keep a separate DMG palette for SGB and branch
  (detect SGB via [SGB_PROGRAMMING.md §1](SGB_PROGRAMMING.md)).

### 4.2 Attributes

The visible 20×18-character DMG window can be given per-region colors from the 4 SGB
palettes:

- Direct commands: `ATTR_BLK` (rectangles: inside / border line / outside), `ATTR_LIN`
  (lines), `ATTR_DIV` (split screen), `ATTR_CHR` (per-character, max 360 entries = whole
  screen). Direct attribute data survives `MASK_EN` freeze, but pair them with mask
  arguments `10h`/`11h` (manual p. 155).
- Indirect: **attribute files (ATF)** — 45 files (`ATF0-ATF44`) of **90 bytes each**
  (20×18 × 2 bits, written horizontally from the top-left) transferred with `ATTR_TRN`
  (4 KiB payload, 4050 B used) and applied by number with `ATTR_SET`/`PAL_SET`.
- Attributes are **non-scrolling** and don't affect SNES OBJs; animated regions must stay
  within one palette (Pan Docs).

### 4.3 Border (picture frame)

- 9 preloaded frames + user-drawn frame + a game-supplied frame (`CHR_TRN` tiles +
  `PCT_TRN` map/palettes; see [SGB_PROGRAMMING.md §5](SGB_PROGRAMMING.md)).
- The border is a 32×32 tile map (1024 SNES character names) using palettes 4-6; tile
  data is SNES 4bpp (16 colors), names `$00`/`$01` are reserved as null/blank tiles.
- The system program also implements an "attraction" (demo) mode on the frame —
  `ATRC_EN` (code `0Ch`) enables/disables it (default enabled).

### 4.4 Masking

`MASK_EN` (code `17h`) blanks or freezes the game window (0 = cancel, 1 = freeze current
picture, 2 = black, 3 = color-00 fill). Freezing requires a stored picture — wait a few
frames after the DMG picture appears (startup) before freezing; masking arguments
`01h`/`10h`/`11h` are for startup sequences, not for use during gameplay (manual Ch. 6
§3.2, p. 174).

---

## 5. SGB sound hardware (SNES APU)

The SGB system program embeds a **sound program** (driver + effects + instrument samples)
that is transferred to the SNES APU at startup. The GB talks to it with `SOUND` (code
`08h`, preloaded effects/BGM flags) and `SOU_TRN` (code `09h`, custom score/sample data).

- **SNES APU** (S-SMP CPU + S-DSP): 8 sample voices, BRR-compressed samples, 64 KiB APU
  RAM. SGB reserves the map below (manual Ch. 6 §3.2 p. 162, Ch. 7 §2 p. 189):

| APU RAM | Size | Content |
|---|---|---|
| `0000h-03FFh` | 1 KiB | system driver work area |
| `0400h-2AFFh` | 9.75 KiB | sound program (driver code; entry `0400h`) |
| `2B00h-4AFFh` | 8 KiB | **score data area** (user BGM; tunes 1-15) |
| `4B00h-4C2Fh` | — | sample directory (4 B per sound: start L/H, loop-end L/H) |
| `4C30h-4DAFh` | — | `sod` data (6 B per sound: so No., adsr×2, gain, block No.) |
| `4DB0h-EEFFh` | 40.25 KiB | sampling data (BRR instruments) |

- **Preloaded content** (Ch. 7 §1, p. 188): **73 sound effects** (A = formant/action
  sounds on voices 6-7 with decay, B = looping/ambient sounds on voices 0,1,4,5 with
  sustain), each with 4 pitch ("interval") levels and 3 volume levels + mute; plus
  **57 instrument sounds** for BGM scores (full source list: manual Ch. 7 §4,
  pp. 209-211).
- **GB audio passthrough**: DMG audio always reaches the TV; BGM/effects play from the
  SNES APU. Echo parameters of BGM apply to the A/B effects too (echo covers all 8
  channels; manual Ch. 7 §3.7).
- Score data format, transfer format, and effect tables: [SGB_PROGRAMMING.md
  §7](SGB_PROGRAMMING.md).

---

## 6. Input hardware

- SNES pads are forwarded to `JOYP` (`$FF00`) like a GB joypad. After `MLT_REQ`
  (code `11h`; byte 1 = `0` 1 player, `1` 2 players, `3` 4 players — 4-player needs the
  **Multiplayer 5** adapter), the GB reads pads in rotation through the same register
  (manual Ch. 6 §4.1, p. 181; protocol in [SGB_PROGRAMMING.md §6](SGB_PROGRAMMING.md)).
- Multiplayer 5 and the SNES Mouse must not be connected simultaneously.
- The **SGB Commander** (Hori) adds CPU-speed buttons (sends button sequences); normal
  pads suffice for everything else (fullsnes).

---

## 7. SGB registers (SNES side, reachable by transferred SNES code)

Manual Ch. 6 §4.3 (p. 184):

| Register | Address | Direction | Function |
|---|---|---|---|
| RFS (Register File Status) | `6002h` | RD | 1 = register file ready, 0 = mid-transfer/read done (cleared by reading `7000h`) |
| DRR (DMG Reset Register) | `6003h` | WR | bit 3: 0 = reset the SGB CPU, 1 = cancel |
| CR1 (Controller Register 1) | `6004h` | WR | pad-1 data (ST SE B A D U L R; read at P15/P14) |
| RF0-RFf | `7000h-700Fh` | RD | the 16-byte command packet register file |

Extra ICD2 ports (fullsnes, for SNES-side code): `6000h`/`6001h` character-buffer row
select, `600Fh` chip version (`21h`/`61h` = ICD2-R, ICD2-N in SGB2), `7800h` character
buffer data (320 B per row, DMA source for the screen image). `JUMP`-transferred SNES
programs use these to cooperate with the DMG program.

---

## 8. Maximum limits (SGB summary)

| Concept | Limit |
|---|---|
| Screen | 160×144 game window inside 256×224 (border) |
| Simultaneous colors | 4 palettes × 4 colors (color 0 shared) + 512 system palettes |
| Attribute grid | 20×18 cells, 2 bits (palette 0-3); 45 attribute files × 90 B |
| Border tiles | 1024 SNES tiles (4bpp, 16 colors) + 3 palettes |
| Command packet | 128 bits + stop bit; ≤ 7 packets (111 data bytes); ≥ 60 ms apart |
| VRAM transfer | 4 KiB per `_TRN` command (from GB `$8000-$8FFF`) |
| SNES APU to GB | score 8 KiB, program 9.75 KiB, samples 40.25 KiB |
| Controllers | 1-4 (MLT_REQ; Multiplayer 5 for 4) |
| BGM tunes / effects | 15 tunes / 73 effects (A+B) |

---

## Sources

- *GAME BOY PROGRAMMING MANUAL Ver 1.1*, DMG-06-4216-001-B (Nintendo, 1999) —
  Ch. 6 "The Super Game Boy System" (pp. 137-186): overview, block diagram, command
  transfer, command details, sound flags, multiplayer input, SGB recognition, SGB
  register summary, programming cautions; Ch. 7 "Super Game Boy Sound" (pp. 187-214):
  sound program overview, APU memory map, score data format, source list, transfer
  format. Extracted text: `DEV_TEMP/ocr/GB_Programming_Manual_v1.1.txt`.
- Pan Docs (`https://gbdev.io/pandocs`): `Specifications` (SGB columns, clocks, frame
  mismatch).
- nocash *fullsnes* (`https://problemkaputt.de/fullsnes.htm`) and the nocash Pan Docs
  revision (`https://problemkaputt.de/pandocs.txt`): ICD2 ports, SGB command packet
  details, effect tables (cross-check).
- Local: [SGB_PROGRAMMING.md](SGB_PROGRAMMING.md) (command protocol, sound programming,
  cautions), [GB_HARDWARE.md](GB_HARDWARE.md) (the Game Boy core), GB_PROGRAMMING.md
  (DMG programming), GBC_HARDWARE.md (Color hardware).
