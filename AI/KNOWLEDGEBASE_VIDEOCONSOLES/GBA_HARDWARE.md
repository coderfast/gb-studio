# GBA_HARDWARE.md — Game Boy Advance (AGB): hardware reference

> Technical reference for the **Nintendo Game Boy Advance** (internal codename **AGB**):
> CPU, memory, video, sprites, sound, DMA/timers/interrupts, BIOS/system calls, and
> cartridges — with register-level detail sufficient to debug, program, and
> reverse-engineer GBA software and assets.
> Sources: Nintendo **AGB Programming Manual, Version 1.1** (April 2, 2001,
> D.C.N. AGB-06-0001-002B4), **GBATEK** (problemkaputt.de/gbatek.htm, extracted from
> no$gba 3.06), plus **gbadev.net** and **Tonc** (gbadev.net/tonc) as cross-checks.
> Where the manual and GBATEK disagree, the hardware-verified GBATEK value is used.
> Companion documents: `GBA_PROGRAMMING.md` (toolchain, patterns, RE workflow),
> `GB_HARDWARE.md` / `GBC_HARDWARE.md` (8-bit predecessors).

---

## 1. Overview & specifications

| Item | Value |
|---|---|
| CPU | **ARM7TDMI**, 32-bit RISC, **16.777216 MHz** (2^24 Hz); ARM (32-bit) and Thumb (16-bit) states; little-endian |
| Backwards compatibility | DMG/CGB (8-bit Z80-like core, 4.19 MHz) — separate core, cannot run simultaneously with ARM |
| Display | 240 × 160 reflective TFT, **32,768 colors** (15 bpp: 5-5-5), **~59.727 Hz** |
| Video modes | BG Modes 0-2 (tile/map), Modes 3-5 (bitmap); up to **4 BG layers** + **128 OBJ** (sprites) |
| Effects | Rotation/scaling (affine BG2/BG3 and OBJ), alpha blend, brightness fade, mosaic, 2 windows + OBJ window |
| Sound | **4 PSG channels** (CGB-compatible: 2 pulse, wave, noise) + **2 Direct Sound** PCM channels (DMA/FIFO) |
| Work RAM | **256 KiB EWRAM** ($02000000, 16-bit bus, 2 waits) + **32 KiB IWRAM** ($03000000, 32-bit, 1 wait) = 288 KiB |
| Video RAM | **96 KiB VRAM** ($06000000) |
| Palette RAM | **1 KiB** ($05000000): 512 B BG + 512 B OBJ |
| OAM | **1 KiB** ($07000000): 128 sprites × 8 B + 32 affine parameter groups |
| BIOS | **16 KiB** System ROM ($00000000), contains SWI ("system call") routines and IRQ dispatcher |
| DMA | **4 channels** (DMA0-DMA3); DMA1/2 can feed the sound FIFOs; DMA3 only channel that can access Game Pak |
| Timers | **4 × 16-bit** (TM0-TM3), prescaler 1/64/256/1024, cascade, IRQ; TM0/TM1 clock Direct Sound |
| Interrupts | 14 maskable sources via IE/IF + global IME |
| Input | 10 keys: A, B, L, R, Start, Select, D-pad (Up/Down/Left/Right) — active-low KEYINPUT |
| Serial | Normal 8/32-bit, 4-player multi-player (UART), UART, general-purpose I/O, JOY Bus (GameCube link); IR pins are prototype-only |
| Cartridge | Up to **32 MiB** ROM (mask ROM or flash); backup: SRAM/FRAM 32 KiB, Flash 64/128 KiB, EEPROM 512 B/8 KiB |
| Power | 2×AA ≈ 15 h; 3.3 V logic |

Timing constants used throughout this document:

| Constant | Value |
|---|---|
| System clock | 16,777,216 Hz; 1 cycle ≈ 59.595 ns |
| CPU cycles per LCD dot | 4 |
| Scanline (total) | 308 dots = **1232 cycles** = 73.433 µs (13.618 kHz) |
| Visible line | 240 dots = 960 cycles = 57.221 µs |
| HBlank | 68 dots = 272 cycles = 16.212 µs |
| Frame | 228 lines = **280,896 cycles** = 16.743 ms ≈ **59.727 Hz** |
| VBlank | 68 lines = 83,776 cycles = 4.994 ms |

---

## 2. CPU — ARM7TDMI

### 2.1 States, registers, pipeline

- **ARM state**: fixed 32-bit instructions, 16 registers `r0-r15` visible at once.
- **Thumb state**: 16-bit compressed instructions (ARMv4T — **no** 32-bit Thumb-2), smaller encoding, better code density; essential on GBA because the Game Pak ROM bus is 16 bits wide (a 32-bit ARM fetch costs two bus accesses).
- Register roles:

| Register | Role |
|---|---|
| `r0-r12` | General purpose (arguments/return values by convention: r0/r1 args, r0 return) |
| `r13` | **SP** (banked per mode) |
| `r14` | **LR** link register (banked per mode) |
| `r15` | **PC** |
| `r16`/CPSR | Current program status register |

- **CPSR bits**: `31-28` = **N Z C V** flags; `7` = **I** (IRQ disable), `6` = **F** (FIQ disable — on GBA FIQ is hardwired inactive, F is effectively always set), `5` = **T** (1 = Thumb), `4-0` = mode.
- **Pipeline**: 3-stage (fetch/decode/execute). When `r15` is read as an operand it reads **PC+8** in ARM state, **PC+4** in Thumb state (branches flush the pipeline).

### 2.2 Modes

| Mode | CPSR[4:0] | Banked registers | Used on GBA for |
|---|---|---|---|
| User | `10000` (0x10) | r13/r14 | normal program (via System in practice) |
| System | `11111` (0x1F) | none (shares user) | **where games normally run** (privileged, same regs as user) |
| IRQ | `10010` (0x12) | r13/r14, SPSR | hardware interrupts (BIOS entry) |
| Supervisor | `10011` (0x13) | r13/r14, SPSR | **SWI** calls |
| Abort | `10111` (0x17) | r13/r14, SPSR | prefetch/data aborts (unused by games) |
| Undefined | `11011` (0x1B) | r13/r14, SPSR | undefined instructions (unused) |
| FIQ | `10001` (0x11) | r8-r14, SPSR | **not usable** — FIQ pin tied high on GBA; using r8_fiq-r12_fiq can break hardware debuggers |

### 2.3 Interworking (ARM ↔ Thumb)

Only `BX` (and `BLX` on later cores — not on ARM7TDMI) switches state: the **bit 0 of the target address selects Thumb** (1 = Thumb, 0 = ARM); bit 0 is discarded for the jump target.

```asm
    ldr   r0, =thumb_func + 1   @ bit0 set
    bx    r0                     @ -> Thumb state at thumb_func
    ...
thumb_func:
    .thumb
    bx    lr                     @ return to ARM caller (lr bit0 = 0)
```

A function pointer is therefore ARM-address if bit0 = 0, Thumb-address if bit0 = 1. Code compiled by devkitARM mixes both; `libgcc` helper calls rely on this.

### 2.4 Exceptions & SWI

| Vector | Address | GBA usage |
|---|---|---|
| Reset | $00000000 | BIOS entry |
| Undefined | $00000004 | unused (locked) |
| **SWI** | $00000008 | BIOS system calls (enters Supervisor mode) |
| Prefetch abort | $0000000C | unused |
| Data abort | $00000010 | unused |
| Reserved | $00000014 | — |
| **IRQ** | $00000018 | `b $00000128` → BIOS IRQ dispatcher (see §10) |
| FIQ | $0000001C | not generated by hardware; debug/lockout related |

**SWI calling convention** (BIOS Function Summary, GBATEK): arguments in `r0-r3`, results in `r0/r1/r3`; `r2` and `r4-r14` preserved. In **Thumb** state: `swi 0xNN`. In **ARM** state the BIOS only decodes the upper 8 bits of the comment field, so you must write `swi 0xNN0000` (i.e. `NN*10000h`) — e.g. ARM `swi 0x0B0000` = Thumb `swi 0x0B` = CpuSet. See §13 for the SWI table.

### 2.5 Halt / Stop (power-down)

| Mechanism | Register | Effect |
|---|---|---|
| Halt (SWI 02h) | write 0x00 to **HALTCNT ($04000301)** | CPU pauses until **(IE & IF) ≠ 0**; LCD/timers/sound/keys keep running. **IME and CPSR.I are ignored** — Halt wakes on any *enabled-in-IE* request even if globally masked. |
| Stop (SWI 03h) | write 0x80 to HALTCNT | everything stops (LCD off, sound off, clock stopped); woken only by Key/Game Pak/General-purpose-SIO interrupts in IE |
| POSTFLG | $04000300 (byte) | BIOS sets bit0=1 after first boot; re-entering the reset vector with it set diverts to the debug vector |

### 2.6 Memory access timing & waitstates

Actual access time = **1 cycle + configured waits**. Game Pak ROM bus is 16-bit, so a 32-bit access = non-sequential half + sequential half.

| Region | Bus | CPU read | CPU write | Cycles (8/16/32-bit) |
|---|---|---|---|---|
| BIOS ROM | 32 | 8/16/32 | — | 1/1/1 |
| IWRAM (32K) | 32 | 8/16/32 | 8/16/32 | 1/1/1 |
| I/O registers | 32 | 8/16/32 | 8/16/32 | 1/1/1 |
| OAM | 32 | 8/16/32 | **16/32 only** | 1/1/1 (+1 if LCD accesses simultaneously) |
| EWRAM (256K) | 16 | 8/16/32 | 8/16/32 | **3/3/6** |
| Palette RAM | 16 | 8/16/32 | **16/32 only** | 1/1/2 (+1 on contention) |
| VRAM | 16 | 8/16/32 | **16/32 only** | 1/1/2 (+1 on contention) |
| Game Pak ROM | 16 | 8/16/32 | — | 5/5/8 default (WAITCNT=0); 4/4/6 with 0x4317 (WS0 = 3,1) |
| Game Pak Flash | 16 | 8/16/32 | 16/32 | 5/5/8 default |
| Game Pak SRAM/FRAM | **8** | 8 | 8 | 5 default (set WAITCNT[1:0]=3 → 8 waits) |

**WAITCNT ($04000204)** — Game Pak waitstate control (verified bit layout):

| Bits | Field | Values |
|---|---|---|
| 1-0 | SRAM wait | 0..3 = 4, 3, 2, 8 cycles |
| 3-2 | WS0 first access (N) | 0..3 = 4, 3, 2, 8 cycles |
| 4 | WS0 second access (S) | 0/1 = 2/1 cycles |
| 6-5 | WS1 first access | 0..3 = 4, 3, 2, 8 |
| 7 | WS1 second access | 0/1 = 4/1 (note: not 2/1) |
| 9-8 | WS2 first access | 0..3 = 4, 3, 2, 8 |
| 10 | WS2 second access | 0/1 = 8/1 |
| 12-11 | PHI pin output | 0..3 = off, 4.19, 8.38, 16.78 MHz — **keep 0** |
| 13 | unused | 0 |
| 14 | **Prefetch buffer enable** | 1 = enable (huge speedup for sequential code in ROM) |
| 15 | Game Pak type (RO) | 0 = GBA cart, 1 = CGB cart |

- Default after BIOS: **WAITCNT = 0x0000** (slow). Commercial carts need **0x4317** (WS0 = 3,1 clks; SRAM 8 clks; WS2 = 8,8 for EEPROM; prefetch on). Games set this early in crt0.
- The three ROM mirrors ($08/$0A/$0C000000) are the *same* physical ROM with independently configurable waits — used to run fast code from $08 region and EEPROM access through $0D region.
- Prefetch buffer: when the CPU is not using the Game Pak bus, the buffer streams ROM instructions; sequential hits complete in 0 waits. Every 128 KiB block boundary forces a non-sequential access.
- Manual recommendation (ch. 3.3): production mask ROM is specified 1st access 3 waits / 2nd access 1 wait (Wait Control Value `101`) — the BIOS leaves `000` at user-program start. Sequential reads pay only the 2nd-access wait (prefetch hits cost 0); random reads pay the 1st-access wait every time.

**Game Pak bus (32-pin edge connector, manual ch. 3.3.2)** — ROM vs SRAM/Flash pin multiplexing:

| Pin | Game Pak ROM access | Game Pak RAM access |
|---|---|---|
| 1 / 32 | VDD 3.3 V / GND | same |
| 2 | PHI output (keep off) | PHI |
| 3 / 4 | /WR / /RD | /WR / /RD |
| 5 | /CS (ROM select) | /CS |
| 6-21 | AD0-AD15 (address low, muxed with data) | A0-A15 |
| 22-29 | A16-A23 | D0-D7 |
| 30 | /CS2 | /CS2 (RAM select) |
| 31 | IREQ / DREQ | IREQ / DREQ |

**Endianness**: little-endian for all widths (GBATEK: no big-endian option exists on GBA).

---

## 3. Memory map

| Range | Size | Contents / notes |
|---|---|---|
| `$00000000-$00003FFF` | 16 KiB | **BIOS System ROM** — SWI routines, IRQ dispatcher, boot code. **Read-protected**: while PC is outside BIOS, reads return the most recently *fetched* BIOS opcode (e.g. `[0x00E4]` after boot, `[0x13C]` after IRQ, `[0x188]` after SWI) — a classic source of "mystery values" when debugging. |
| `$00004000-$01FFFFFF` | — | Unused → open bus (returns the CPU's next prefetched opcode, ARM: `[$+8]`) |
| `$02000000-$0203FFFF` | 256 KiB | **EWRAM** (on-board work RAM), 2 waits, 16-bit bus. Mirrored every 256 KiB across `$02xxxxxx`. |
| `$02040000-$02FFFFFF` | — | mirrors of EWRAM |
| `$03000000-$03007FFF` | 32 KiB | **IWRAM** (on-chip), 1 wait, 32-bit — fastest RAM; mirrored every 32 KiB across `$03xxxxxx` (e.g. `$03FFFFFC` mirrors `$03007FFC`, used by the BIOS IRQ jump). |
| `$03008000-$03FFFFFF` | — | mirrors of IWRAM |
| `$04000000-$040003FE` | ~1 KiB | **I/O registers** (see §4). Not mirrored, except undocumented `$04000800` repeated every 64 KiB. |
| `$05000000-$050001FF` | 512 B | **BG palette RAM** (256 colors × 16-bit) |
| `$05000200-$050003FF` | 512 B | **OBJ palette RAM** |
| `$06000000-$06017FFF` | 96 KiB | **VRAM** — layout depends on BG mode (§5). Mirrored in 128 KiB steps; inside each 128 KiB block the upper 32 KiB mirrors the OBJ 32 KiB block. |
| `$07000000-$070003FF` | 1 KiB | **OAM** (128 × 8 B + affine params), mirrored across `$07xxxxxx` |
| `$08000000-$09FFFFFF` | 32 MiB | **Game Pak ROM, Wait State 0** |
| `$0A000000-$0BFFFFFF` | 32 MiB | same ROM, **Wait State 1** |
| `$0C000000-$0DFFFFFF` | 32 MiB | same ROM, **Wait State 2** (EEPROM lives at `$0DFFFF00-$0DFFFFFF`) |
| `$0E000000-$0E00FFFF` | 64 KiB | **Game Pak SRAM/Flash** — **8-bit bus only**, LDRB/STRB only. Mirrored across the whole `$0E000000-$0FFFFFFF` window; 32 KiB chips mirror twice inside the 64 KiB window. |
| `$10000000-$FFFFFFFF` | — | Unused (upper 4 address bits unconnected) → open bus |

**Open bus / prefetch artifacts** (GBATEK "Unpredictable Things", essential for RE):

- Reads from unused regions return the CPU's prefetched instruction: ARM → word at `PC+8`; Thumb → two halfwords derived from `PC+4` (exact mixing depends on the region and previous opcode).
- Reads from write-only I/O (e.g. `DMA0SAD`) return the same artifact; readable-but-unused fragments return 0.
- BIOS reads return the last fetched BIOS opcode — you cannot dump the BIOS by reading `$00000000` from user code (known dump methods exploit SWI 1Fh/MidiKey2Freq side effects; see gbadev "Dumping the GBA BIOS").
- Reading Game Pak ROM with **no cartridge** returns `address/2 & 0xFFFF` incrementing halfwords — a quick hardware presence test.

**Default IWRAM allocation by BIOS** (top 256 bytes, `$03007F00-$03007FFF`, mirrored to `$03FFFFXX`):

| Address | Size | Purpose |
|---|---|---|
| `03007FFC` | 4 | **User IRQ handler pointer** (ARM address, bit0=0) |
| `$03007FFA` | 1 | **SoftReset re-entry flag**: 0 → reset jumps to `$08000000`, nonzero → `$02000000` (both ARM state) |
| `$03007FF8` | 2 | **BIOS interrupt check flag** (IntrWait/VBlankIntrWait) |
| `$03007FF4` | 4 | allocated |
| `$03007FF0` | 4 | pointer to sound buffer (BIOS sound driver) |
| `$03007FE0` | 16 | SVC stack area (SP_svc init = `$03007FE0`) |
| `$03007FA0` | 64 | IRQ stack area (SP_irq init = `$03007FA0`) |
| `$03007F00` | 160 | IRQ stack proper (6 words saved per IRQ); SP_usr init = `$03007F00` (user stack grows down below) |

---

## 4. I/O registers — display core

### 4.1 DISPCNT ($04000000, R/W)

| Bits | Name | Meaning |
|---|---|---|
| 2-0 | BG mode | 0-5 (6-7 prohibited) |
| 3 | CGB mode | set only by BIOS (GB vs GBA cart) |
| 4 | **Frame select** | Modes 4/5: 0 = page 0, 1 = page 1 (double buffering) |
| 5 | **H-Blank interval free** | 1 = allow OAM access during HBlank (reduces sprites per line!) |
| 6 | **OBJ mapping** | 0 = 2D, 1 = 1D (tile layout, §6) |
| 7 | **Forced blank** | 1 = video circuit halted, screen white, VRAM/palette/OAM fully accessible ("fast access") |
| 12-8 | Layer enables | BG0, BG1, BG2, BG3, OBJ (1 = on) |
| 15-13 | Window enables | WIN0, WIN1, OBJ window (1 = on) |

### 4.2 DISPSTAT ($04000004) & VCOUNT ($04000006)

| DISPSTAT bits | Meaning |
|---|---|
| 0 | VBlank flag (RO) — set during lines **160-226** (not 227) |
| 1 | HBlank flag (RO) — toggles on **all 228 lines** |
| 2 | VCounter match flag (RO) — VCOUNT == bits 15-8 |
| 3 | VBlank IRQ enable |
| 4 | HBlank IRQ enable (no HBlank IRQs are generated *inside* VBlank) |
| 5 | VCounter IRQ enable |
| 15-8 | **VCount setting (LYC)**, 0-227 |

`VCOUNT` (RO): current scanline 0-227; 0-159 = drawing, 160-227 = VBlank.

### 4.3 BGxCNT ($04000008/$0A/$0C/$0E)

| Bits | Name | Meaning |
|---|---|---|
| 1-0 | Priority | 0 = highest … 3 = lowest; ties broken by BG number (BG0 > BG1 > BG2 > BG3) |
| 3-2 | **Character base block** | 0-3 → tile data at `$06000000 + n·0x4000` (16 KiB units) |
| 6 | Mosaic enable | per-layer (sizes in MOSAIC) |
| 7 | **Color mode** | 0 = 16 colors × 16 palettes (4bpp), 1 = 256 colors × 1 (8bpp) |
| 12-8 | **Screen base block** | 0-31 → map data at `$06000000 + n·0x800` (2 KiB units) |
| 13 | Area overflow (BG2/BG3 affine only) | 0 = transparent outside map, 1 = wrap around |
| 15-14 | Screen size | see §5 tables |

BG0CNT/BG1CNT: text only. BG2CNT/BG3CNT: text *or* affine depending on mode. Bitmap modes use BG2CNT (only priority + mosaic bits matter).

### 4.4 Scrolling & affine registers

| Register | Address | Notes |
|---|---|---|
| BG0-3 HOFS/VOFS | `$0400010-$040001E` (even) | 9-bit offsets, **text layers only** (all layers in mode 0, BG0/BG1 in mode 1); ignored for affine/bitmap layers |
| BG2PA..PD / BG3PA..PD | `$0400020-$026`, `$030-$036` | affine matrix, **s16 fixed point 8.7** (1 sign + 7 int + 8 frac): PA = dx, PB = dmx, PC = dy, PD = dmy; identity = PA=PD=0x0100, PB=PC=0 |
| BG2X/Y, BG3X/Y | `$0400028-$02E`, `$038-$03E` (32-bit) | reference point for the top-left screen pixel, **s28 fixed point 19.8** (1 sign + 19 int + 8 frac); used for scroll *and* rotate/scale of affine/bitmap layers |

Affine math (GBATEK):

```
A = cos(α)/xMag,  B = sin(α)/xMag,  C = sin(α)/yMag,  D = cos(α)/yMag   (A..D = PA..PD)
x2 = A·(x1-x0) + B·(y1-y0) + x0
y2 = C·(x1-x0) + D·(y1-y0) + y0          (x0,y0 = reference point)
```

The reference point is latched to internal registers **at start of VBlank**; writing it mid-frame applies immediately to the *current* scanline (per-scanline effects). Rewriting X/Y during HBlank suppresses the internal Y accumulation for that line — the standard per-line split technique.

### 4.5 Windows

| Register | Address | Format |
|---|---|---|
| WIN0H / WIN1H | `$0400040` / `$042` | bits 15-8 = X1 (left), bits 7-0 = X2 (right edge **+1**); X2>240 or X1>X2 clamps to 240 |
| WIN0V / WIN1V | `$0400044` / `$046` | bits 15-8 = Y1 (top), bits 7-0 = Y2 (bottom **+1**); clamps to 160 |
| WININ | `$0400048` | inside WIN0 (bits 5-0) / WIN1 (bits 13-8): per-window BG0-3 + OBJ display enables (bits 3-0/11-8), color-effect enable (bit 5/13) |
| WINOUT | `$040004A` | outside windows (bits 5-0) and **inside OBJ window** (bits 13-8), same layout |

Priority: WIN0 > WIN1 > OBJ window > outside. DISPCNT layer enables remain master switches (a layer shows only if DISPCNT *and* the applicable window bit are set). Non-rectangular windows are made by rewriting WINxH/V during HBlank.

### 4.6 MOSAIC ($040004C, write-only)

| Bits | Field |
|---|---|
| 3-0 | BG mosaic H size − 1 |
| 7-4 | BG mosaic V size − 1 |
| 11-8 | OBJ mosaic H size − 1 |
| 15-12 | OBJ mosaic V size − 1 |

Value 0 = no visible mosaic (size 1). Enable per layer via BGxCNT bit 6 / OAM attr0 bit 12.

### 4.7 Color special effects

**BLDCNT ($0400050)**:

| Bits | Meaning |
|---|---|
| 5-0 | **1st target pixels**: BG0-BG3, OBJ, backdrop (BD) |
| 7-6 | Mode: 0 = none, 1 = **alpha blend**, 2 = brightness **increase**, 3 = brightness **decrease** |
| 13-8 | **2nd target pixels**: BG0-BG3, OBJ, BD |
| 15-14 | unused |

**BLDALPHA ($0400052)**: EVA = bits 4-0 (1st target coefficient), EVB = bits 12-8 (2nd); values 0-16 = n/16 (17-31 clamp to 16).
**BLDY ($0400054)**: EVY = bits 4-0 (brightness coefficient, same n/16 scale).

Formulas (per channel R/G/B, intensities 0-31):

```
Alpha:        I = min(31, (I1·EVA + I2·EVB) / 16)
Brightness+:  I = I1 + (31 − I1)·EVY/16
Brightness−:  I = I1 − I1·EVY/16
```

Rules: blending needs 1st target drawn above 2nd target (proper priority order); semi-transparent OBJs (OAM mode 1) are *always* 1st target in alpha mode regardless of BLDCNT; only the top-most OBJ pixel participates (no OBJ-to-OBJ blending); if BLDCNT mode = 0, semi-transparent OBJs still blend with whatever is behind them.

### 4.8 Video memory access rules (critical for debugging)

| Access moment | VRAM | Palette | OAM |
|---|---|---|---|
| VBlank (lines 160-227) | allowed | allowed | allowed |
| HBlank (visible lines) | allowed | allowed | allowed **only if DISPCNT.5 = 1** (costs sprite throughput) |
| Visible area | tolerated; contention inserts 1 cycle (data not lost on GBA, unlike DMG), but causes tearing / partial-frame updates | tolerated (same) | tolerated (same) |
| Forced blank (DISPCNT.7) | allowed, fastest | allowed, fastest | allowed, fastest |

Width rules: video memory accepts **16/32-bit writes only**. 8-bit (`STRB`) writes: to **OBJ VRAM/OAM are ignored**; to **BG VRAM/palette** the byte is written into *both* halves of the addressed halfword (`[addr & ~1] = data × 0x0101`). Reads of 8-bit are fine.

Practical contract: upload OAM/palette/VRAM during VBlank (or forced blank during init); use DISPCNT.5 + HBlank DMA only when deliberately streaming to OAM per line.

---

## 5. Display timing & video modes

### 5.1 Raster timing

```
Frame:  228 lines × 1232 cycles = 280,896 cycles @ 16.777216 MHz → 59.727 Hz
Line:   240 visible dots (960 cy) + 68 HBlank dots (272 cy) = 308 dots (1232 cy)
Frame:  160 visible lines (197,120 cy) + 68 VBlank lines (83,776 cy)
```

- VBlank IRQ fires at the start of line 160; VCOUNT match/LYC compare works on any line 0-227.
- HBlank IRQ fires every line 0-227 **except during VBlank** (GBATEK).
- Top 8 visible lines are physically shadowed by the bezel — avoid critical UI there (hardware quirk).

### 5.2 Modes 0-2 (tile/map layers)

| Mode | Layers | Rotation/scaling | Notes |
|---|---|---|---|
| 0 | BG0, BG1, BG2, BG3 (all text) | none | 4 scrollable tile layers |
| 1 | BG0, BG1 (text) + BG2 (affine) | BG2 | mixed |
| 2 | BG2, BG3 (affine) | BG2, BG3 | 2 affine layers |

Text layer character data: **4bpp = 32 B/tile**, **8bpp = 64 B/tile** (2 pixels/byte in 4bpp; **low nibble = left pixel**). Affine layers: 8bpp only, 1-byte map entries (256 tiles max), no per-entry flip/palette.

**Screen entry (text map, 16-bit)**:

| Bits | Field |
|---|---|
| 9-0 | **Character number** (1024 tiles) — relative to BGxCNT character base block |
| 10 | Horizontal flip |
| 11 | Vertical flip |
| 15-12 | **Palette number** 0-15 (ignored in 8bpp mode) |

**Map sizes** (BGxCNT bits 15-14):

| Value | Text map (dots / bytes) | Affine map (dots / bytes) |
|---|---|---|
| 0 | 256×256 / 2 KiB (32×32) | 128×128 / 256 B (16×16) |
| 1 | 512×256 / 4 KiB | 256×256 / 1 KiB |
| 2 | 256×512 / 4 KiB | 512×512 / 4 KiB |
| 3 | 512×512 / 8 KiB | 1024×1024 / 16 KiB |

Text maps larger than 32×32 are split into 256×256 quadrants (SC0..SC3 at map base +0/+2K/+4K/+6K); scrolling always wraps within the virtual screen.

**VRAM budget in modes 0-2**: `$06000000-$0600FFFF` shared BG area (char bases 0-3 at 16 KiB steps, screen bases 0-31 at 2 KiB steps) + `$06010000-$06017FFF` OBJ tiles (32 KiB). The shared 64 KiB is entirely flexible — overlap of map and tile areas is the classic GBA VRAM-packing puzzle.

### 5.3 Bitmap modes 3-5

| Mode | Resolution / format | Frame buffers | Colors | OBJ tiles |
|---|---|---|---|---|
| 3 | 240×160, 15 bpp direct | 1 × 76,800 B at `$06000000` (region extends to `$06013FFF`, 80 KiB) | 32,768 | 16 KiB at `$06014000` |
| 4 | 240×160, 8 bpp **paletted** (BG palette) | 2 × 38,400 B: page0 `$06000000`, page1 `$0600A000` (DISPCNT.4) | 256 of 32,768 | 16 KiB at `$06014000` |
| 5 | 160×128, 15 bpp direct | 2 × 40,960 B: page0 `$06000000`, page1 `$0600A000` (DISPCNT.4) | 32,768 | 16 KiB at `$06014000` |

Color word (15 bpp, both direct modes and palette entries): `0bbbbbgggggrrrrr` — bits 0-4 red, 5-9 green, 10-14 blue, bit 15 unused. Intensities 0-14 are practically black on the reflective LCD; visible range ≈ 15-31.

Bitmap layers are always "BG2" — enable BG2 in DISPCNT. Affine rotation/scaling via BG2PA-PD + BG2X/Y applies to modes 3-5 (outside-bitmap area is transparent). Mode 4/5 page flipping = double buffering: draw into the hidden page, flip DISPCNT.4 in VBlank.

### 5.4 Backdrop

Color 0 of BG palette 0 = backdrop: shown wherever no opaque BG/OBJ pixel exists; also participates in blending as "BD".

---

## 6. OBJ (sprites)

### 6.1 OAM layout

128 entries × 8 bytes = 1024 B at `$07000000`. Per sprite: **attr0 (2 B), attr1 (2 B), attr2 (2 B), pad (2 B)** — the 128 pads are *not* padding: they hold the 32 affine parameter groups:

```
Group 0: PA=$07000006  PB=$0700000E  PC=$07000016  PD=$0700001E
Group 1: PA=$07000026  PB=$0700002E  PC=$07000036  PD=$0700003E
... (32 groups total, each 4 × s16 with same 8.7 format as BG affine)
```

**attr0** (`$07000000 + n·8`):

| Bits | Field |
|---|---|
| 7-0 | Y coordinate (0-255; visible 0-159) |
| 8 | Rotation/scaling enable |
| 9 | rotation on: **double-size** flag · rotation off: **OBJ disable** flag (1 = hidden) |
| 11-10 | Mode: 0 normal, 1 semi-transparent, 2 OBJ window, 3 prohibited |
| 12 | Mosaic |
| 13 | Color mode: 0 = 16/16, 1 = 256/1 |
| 15-14 | Shape: 0 square, 1 horizontal, 2 vertical, 3 prohibited |

**attr1**:

| Bits | Field |
|---|---|
| 8-0 | X coordinate (0-511; visible 0-239) |
| 13-9 | rotation on: affine parameter index 0-31; rotation off: bits 11-9 unused, **12 = hflip, 13 = vflip** |
| 15-14 | Size index 0-3 (interpreted with shape) |

**attr2**:

| Bits | Field |
|---|---|
| 9-0 | **Tile number** (in 32-byte units, from OBJ VRAM base) |
| 11-10 | Priority vs BG: 0 = highest … 3 |
| 15-12 | Palette 0-15 (ignored in 8bpp) |

**Size table** (shape × size index):

| Shape \ Size | 0 | 1 | 2 | 3 |
|---|---|---|---|---|
| Square | 8×8 | 16×16 | 32×32 | 64×64 |
| Horizontal | 16×8 | 32×8 | 32×16 | 64×32 |
| Vertical | 8×16 | 8×32 | 16×32 | 32×64 |

Notes: `(double-size=1, rotation=0)` in attr0 = sprite hidden (documented trick to disable a sprite while keeping OAM order). Rotation center = center of the (possibly double-size) field. A 128-px-tall double-size sprite placed at Y>128 wraps to the top of the screen.

### 6.2 OBJ tile memory & mapping

| BG mode | OBJ tile area | 4bpp tiles | 8bpp tiles |
|---|---|---|---|
| 0-2 | `$06010000-$06017FFF` (32 KiB) | 1024 | 512 |
| 3-5 | `$06014000-$06017FFF` (16 KiB) | 512 | 256 — **tile numbers 0-511 are invalid here; use 512-1023** (they are ignored otherwise) |

Tile numbers always count **32-byte units**. In 8bpp, each 8×8 cell occupies 2 units, so valid tile numbers are even (in 2D mapping bit 0 is simply ignored).

**1D mapping (DISPCNT.6 = 1)** — cells stored consecutively:

```
4bpp: cell(c,r) = base + r·TW + c
8bpp: cell(c,r) = base + 2·(r·TW + c)         TW = sprite width in tiles
e.g. 16×16 4bpp base=4:  04 05 / 06 07
     16×16 8bpp base=4:  04 06 / 08 0A
```

**2D mapping (DISPCNT.6 = 0)** — tiles seen as a fixed 32-units-wide grid (16 cells wide in 8bpp):

```
4bpp: cell(c,r) = base + r·32 + c
8bpp: cell(c,r) = base + r·32 + 2·c          (bit0 of attr2 ignored)
e.g. 16×16 4bpp base=4:  04 05 / 24 25
     16×16 8bpp base=4:  04 06 / 24 26
```

### 6.3 Priority & per-line limits

- **OBJ vs BG**: attr2 priority p vs BG priority p — on a tie the **OBJ wins** (drawn on top).
- **OBJ vs OBJ**: lower OAM index wins (OBJ0 highest). Keep visible sprites at the start of OAM.
- Backdrop is always lowest.

**Per-scanline throughput** (GBATEK, hardware-verified):

```
Budget per line = 304×4 − 6 = 1210 cycles   (DISPCNT.5 = 0)
                = 240×4 − 6 =  954 cycles   (DISPCNT.5 = 1)
Cost per sprite = n cycles            normal OBJ, n = width in pixels (8..64)
                = 10 + 2·n cycles     rotation/scaling OBJ (n = double-size width if used)
Hard cap        = 128 sprites/line (and 128 sprites/screen)
```

| Sprite | Cycles | Max per line (1210 budget) |
|---|---|---|
| 8×8 normal | 8 | 128 (raw 151, capped) |
| 16×16 normal | 16 | 75 |
| 32×32 normal | 32 | 37 |
| 64×64 normal | 64 | 18 |
| 8×8 rotating | 26 | 46 |
| 16×16 rotating | 42 | 28 |
| 32×32 rotating | 74 | 16 |
| 64×64 rotating | 138 | 8 |

**Off-screen sprites still consume budget** if they precede visible ones in OAM — keep hidden sprites either after visible ones or at 8×8 non-rotated. There is no NES-style hardware drop that silently hides sprites; excess sprites are simply not rendered (they run out of cycles), which shows as sprites disappearing at the *end* of OAM order on busy lines.

---

## 7. Sound hardware

Two subsystems mixed at the end: **4 PSG channels** (identical to CGB, registers at `$04000060-$0400007D`) and **2 Direct Sound PCM channels** (A/B, FIFO + DMA), plus control/PWM registers.

### 7.1 PSG register map

| Address | Register | Contents |
|---|---|---|
| `$04000060` | SOUND1CNT_L (NR10) | sweep: d6-4 time (n/128 s, 0=off), d3 direction (0 add / 1 subtract), d2-0 shift count |
| `$04000062` | SOUND1CNT_H (NR11/12) | d15-12 envelope initial volume, d11 envelope direction (1 = increase), d10-8 envelope period (n/64 s, 0=off), d7-6 duty, d5-0 length |
| `$04000064` | SOUND1CNT_X (NR13/14) | d10-0 frequency, d14 length enable, d15 **trigger** (restart) |
| `$04000068` | SOUND2CNT_L (NR21/22) | duty/length/envelope as above |
| `$0400006C` | SOUND2CNT_H (NR23/24) | frequency / length-enable / trigger |
| `$04000070` | SOUND3CNT_L (NR30) | d7 wave output enable, d6 **bank select** (which of the 2 wave banks plays), d5 dimension (0 = 32 steps, 1 = play both banks = 64 steps) |
| `$04000072` | SOUND3CNT_H (NR31/32) | d15 force 3/4 volume, d14-13 output level (0 mute, 1 100%, 2 50%, 3 25%), d7-0 length |
| `$04000074` | SOUND3CNT_X (NR33/34) | frequency / length-enable / trigger |
| `$04000078` | SOUND4CNT_L (NR41/42) | length + envelope |
| `$0400007C` | SOUND4CNT_H (NR43/44) | d15 trigger, d14 length-enable, d7-4 **shift clock s**, d3 LFSR width (0 = 15-bit, 1 = 7-bit), d2-0 **divisor code r** |
| `$04000090-$09F` | WAVE_RAM | 16-byte window = 32 × 4-bit samples; **two internal banks of 16 B** — the window shows the bank *not* selected by SOUND3CNT_L.d6 (CGB had one bank of 16 B; GBA doubles it) |

**PSG formulas** (GBATEK; identical to GB/CGB where noted):

```
Pulse (ch1, ch2):   f = 131072 / (2048 − n) Hz          n = 11-bit freq, 64 Hz … 131.1 kHz
Wave (ch3):         pattern f = 65536 / (2048 − n) Hz    (per-sample rate = 32× = 2097152/(2048−n))
Noise (ch4):        f = 524288 / r / 2^(s+1) Hz          divisor code r = 0→0.5, 1..7 = 1..7
Sweep (ch1):        f' = f ± f / 2^shift   each sweep period (time = n/128 s, n = 1..7)
Duty (pulse):       00 = 12.5%, 01 = 25%, 10 = 50%, 11 = 75%
Length:             pulse/noise: (64 − st)/256 s ; wave: (256 − st)/256 s
Envelope step:      n/64 s (n = 0 disables envelope)
```

Usage notes (manual): set the trigger bit *immediately* after writing the envelope register; when sweep is unused set sweep time = 0 and direction = 1; for ch3 never set the trigger while changing frequency (corrupts wave RAM).

### 7.2 Control registers

| Address | Register | Bits |
|---|---|---|
| `$04000080` | SOUNDCNT_L (NR50/51) | d2-0 PSG master volume **right** 0-7, d6-4 PSG master volume **left** 0-7, d11-8 PSG ch1-4 enable **right**, d15-12 PSG ch1-4 enable **left** (no effect on Direct Sound) |
| `$04000082` | SOUNDCNT_H | d1-0 PSG output ratio (0 = 25%, 1 = 50%, 2 = 100%, 3 = prohibited), d2 A volume (0 = 50%, 1 = 100%), d3 B volume, d8/d9 A enable R/L, d10 A timer select (0 = TM0, 1 = TM1), **d11 A FIFO reset**, d12/d13 B enable R/L, d14 B timer select, **d15 B FIFO reset** |
| `$04000084` | SOUNDCNT_X (NR52) | d3-0 PSG channel-on flags (RO), **d7 master PSG+FIFO enable** — clearing it **zeros all PSG registers $60-$81** (re-init required); $82 stays writable, $88 works even when off |
| `$04000088` | SOUNDBIAS (BIOS-managed) | d9-1 bias level (default 0x100 → register reset value 0x0200), d15-14 PWM resolution/rate: 0 = 9 bit/32.768 kHz (default, best for PCM), 1 = 8 bit/65.536 kHz, 2 = 7 bit/131.072 kHz, 3 = 6 bit/262.144 kHz (best for PSG) — **do not casually write this register** (manual warns it belongs to BIOS) |
| `$040000A0` | FIFO_A | 32-bit write port (samples 0-3); internal buffer = **8 words / 32 bytes** |
| `$040000A4` | FIFO_B | same |

Final DAC: all six channels summed; each PSG spans ±0x80, each FIFO spans ±0x200 of the 10-bit range, plus BIAS; output PWM at 16.78 MHz, resampled to 32.768 kHz / 9-bit by default.

### 7.3 Direct Sound (PCM) operation

Samples: **8-bit signed two's complement** (`+127..−128`), bias 0 = silence. Clock chain:

1. Choose a timer (TM0/TM1) — its overflow pops **one sample per channel** from the FIFO.
2. `sample_rate = 16,777,216 / (65536 − reload)` (prescaler 1). Examples: reload `0xFC00` → 16,384 Hz; `0xFD00` → 32,768 Hz; `0xFC64` → ≈18,157 Hz.
3. When ≤ 4 words remain in a FIFO, it raises a request; the assigned DMA (DMA1 for A, DMA2 for B — timing mode 3 = "special") transfers **4 words (16 bytes = 16 samples)**, destination fixed at the FIFO, word count ignored, repeat on.
4. SOUNDCNT_H selects timer, L/R enables, volume (50/100%), and FIFO reset bits (write 1 to clear FIFO + sequencer).

Mixing model used by real games: **music on PSG channels (or one PCM channel), SFX on the other PCM channel / PSG** — both PSG and FIFO feed the same master mixer; SOUNDCNT_L pans only PSG, SOUNDCNT_H pans each FIFO channel. DMA priority hazard: higher-priority DMAs must not stall > FIFO headroom (at 16 kHz a 16-byte request arrives every 0.5 ms — keep DMA0/HBlank work under that).

---

## 8. DMA

4 channels, priority **DMA0 > DMA1 > DMA2 > DMA3** (a higher-priority start pauses a lower one mid-transfer; CPU is stalled during active transfers). Registers per channel `n` (base `$040000B0 + n·0x10`):

| Offset | Register | Width | Notes |
|---|---|---|---|
| +0 | DMAnSAD | 32 | source address; DMA0: 27-bit internal only; DMA1-3: 28-bit (any memory incl. Game Pak; **not SRAM**) |
| +4 | DMAnDAD | 32 | destination; DMA0-2: internal only; DMA3: any (incl. Game Pak ROM — used for EEPROM) |
| +8 | DMAnCNT_L | 16 (W) | **word count in units** (16- or 32-bit units): DMA0-2 = 14 bits, 0 means 4000h; DMA3 = 16 bits, 0 means 10000h. Max DMA0-2: 64 KiB (32-bit) / 32 KiB (16-bit); DMA3: 256 KiB / 128 KiB |
| +0xA | DMAnCNT_H | 16 (R/W) | control, below — absolute addresses `$040000BA` / `$040000C6` / `$040000D2` / `$040000DE` (DMA0-3) |

**DMAnCNT_H bits**:

| Bits | Field | Values |
|---|---|---|
| 6-5 | Dest addr control | 0 increment, 1 decrement, 2 fixed, 3 increment+reload (reload DAD from the register on each repeat) |
| 8-7 | Source addr control | 0 increment, 1 decrement, 2 fixed, 3 prohibited |
| 9 | **Repeat** | 1 = re-arm on each start condition (required for VBlank/HBlank/FIFO modes; must be 0 if bit 11 set) |
| 10 | Transfer type | 0 = 16-bit, 1 = 32-bit |
| 11 | Game Pak DRQ (DMA3 only) | 1 = cart-driven transfers (rare; can't combine with cart IRQ) |
| 13-12 | **Start timing** | 0 immediate, 1 VBlank, 2 HBlank, 3 special: **DMA0 = prohibited, DMA1/2 = sound FIFO, DMA3 = display sync (video capture)** |
| 14 | IRQ on completion | 1 = raise DMA interrupt |
| 15 | **Enable** | 0→1 latches SAD/DAD/CNT_L into internal pointers; **wait ≥2 clocks before touching DMA registers again** (manual: 2 waits, or DMA may malfunction) |

Channel roles:

- **DMA0** — highest priority; only channel suited to tight HBlank work (also: internal-memory only).
- **DMA1/DMA2** — sound FIFO sources (timing 3, dest = `$040000A0`/`$040000A4`, repeat, 32-bit, src increment).
- **DMA3** — general-purpose workhorse; only channel that can read Game Pak (asset copies, EEPROM bit-banging); timing 3 = **display sync**: starts at VCOUNT=2, transfers `CNT_L` units every line, auto-stops at VCOUNT=162 (mode-3 camera capture: word count 0x78 = 120 words = 240 pixels × 2 B / 4).

- **2-wait activation delay** (manual ch. 12): the transfer starts 2 waits after the enable bit is set — touching any DMA register in between can corrupt it (insert a dummy load or unrelated work).
- Non-repeat transfers **clear their own enable bit** when done — never clear it while such a transfer is in progress; wait until it reads 0 (manual ch. 12.4).
- When the Game Pak bus is the source, the source control must be **increment** (manual ch. 12).
- Display-sync DMA3 (timing 3, manual ch. 12.3): data is always written to the framebuffer address 2 lines ahead of the beam, so it never disturbs the displayed line; the enable flag auto-clears at VCOUNT=162 — re-arm it for every frame and never clear it manually mid-frame (wait for the auto-clear).

**Repeat-stop hazard** (manual ch. 12): clearing the enable bit at the same instant a start trigger fires can lock up the DMA. Safe stop: during VBlank, or force timing=0/repeat=0, wait ≥4 clocks (3 NOPs + STR), then clear enable. For FIFO DMAs: write CNT_L=4, timing=0, type=32-bit, dest=fixed first, wait ≥4 clocks, then disable.

**HBlank DMA to OAM/OBJ-VRAM requires DISPCNT.5 = 1** (manual + GBATEK) — otherwise the OBJ renderer still owns the bus during HBlank.

---

## 9. Timers

Four 16-bit timers, base `$04000100 + n·4`:

| Register | Address | Function |
|---|---|---|
| TMnCNT_L | `$04000100/04/08/0C` | **Write = reload value**; **Read = current counter** (frozen when stopped). Reload is copied into the counter on overflow and on enable 0→1. (A single 32-bit write of CNT_L+CNT_H sets both atomically.) |
| TMnCNT_H | `$04000102/06/0A/0E` | d1-0 prescaler (0 = F/1, 1 = F/64, 2 = F/256, 3 = F/1024; F = 16.777216 MHz), d2 count-up/cascade (0 = normal, 1 = tick on overflow of timer n−1; **not available on TM0**), d6 IRQ enable, d7 start/stop |

Facts:

- Overflow period = `(65536 − reload) × prescaler / 16.777216 MHz`; overflow frequency = `16777216 / ((65536 − reload) × prescaler)`.
- Cascade mode builds long timers: TM1 counts TM0 overflows, etc. (prescaler ignored in cascade).
- **TM0/TM1 are the Direct Sound sample clocks** (SOUNDCNT_H d10/d14); TM1 cascaded on TM0 is a common way to get slow IRQs while TM0 runs at audio rate.
- Typical uses: frame-adjacent timeouts, audio rate generation, random-seed entropy, baud-rate helpers.

---

## 10. Interrupts

### 10.1 Registers

| Register | Address | Notes |
|---|---|---|
| **IME** | `$04000208` | bit0 = global IRQ master enable (0 = all masked regardless of IE) |
| **IE** | `$04000200` | per-source enable (bits below) |
| **IF** | `$04000202` | request flags; **acknowledge by writing 1 to the bits** (write-1-to-clear) |

| IF/IE bit | Source |
|---|---|
| 0 | LCD VBlank |
| 1 | LCD HBlank |
| 2 | LCD VCounter match |
| 3-6 | Timer 0-3 overflow |
| 7 | Serial (SIO) |
| 8-11 | DMA0-DMA3 completion |
| 12 | Keypad |
| 13 | Game Pak (cart /IRQ) |
| 14-15 | unused |

Ordering caution (manual): clear IME *before* masking bits in IE; when enabling nested interrupts, save IME/SPSR_irq first (an IRQ landing while IME is being cleared is racy).

### 10.2 BIOS IRQ dispatcher (exact behavior)

IRQ vector in BIOS: `$00000018 → b $00000128`, then (GBATEK disassembly):

```asm
00000128  stmfd  r13!, {r0-r3, r12, r14}   ; save user context on SP_irq
0000012C  mov    r0, #0x04000000
00000130  add    r14, r15, #0               ; LR_irq = 0x138 (return trampoline)
00000134  ldr    r15, [r0, #-4]             ; jump to [0x03FFFFFC] = [0x03007FFC]
00000138  ldmfd  r13!, {r0-r3, r12, r14}   ; restore user context
0000013C  subs   r15, r14, #4               ; return from IRQ (CPSR = SPSR_irq)
```

Consequences for a user handler installed at **`$03007FFC`**:

- It is called **in ARM state** (a plain `LDR pc` does not interwork on ARM7TDMI) — the stored address must have **bit0 = 0**; switch to Thumb yourself with `BX` if desired.
- `r0-r3` and `r12` may be clobbered freely (BIOS saved the interrupted values); **`r4-r11` must be preserved by the handler**; end with **`BX LR`** (LR = 0x138, ARM).
- The handler must read IF, dispatch, and **acknowledge by writing the handled bits back to IF**.
- Runs on the **IRQ stack** (`$03007FA0` downward, 160 B default — BIOS pushes 6 words per entry). For heavy work switch to System mode and use the user stack (`SP_usr = $03007F00`).
- Nesting: save `SPSR_irq`, re-enable IRQs (and IME) only after saving; restore before `BX LR`.

Minimal handler:

```asm
    .section .iwram, "ax", %progbits
    .align 2
    .arm
irq_handler:
    push  {r4-r11, lr}              @ only if you use them
    ldr   r0, =0x04000200
    ldrh  r1, [r0, #2]              @ IF
    @ ... test bits, service (e.g. VBlank: increment frame counter) ...
    strh  r1, [r0, #2]              @ acknowledge: write 1-bits back to IF
    pop   {r4-r11, lr}
    bx    lr                        @ back to BIOS trampoline @0x138

    @ registration (once, during init):
    @ ldr r0, =irq_handler
    @ ldr r1, =0x03007FFC
    @ str r0, [r1]
```

### 10.3 IntrWait contract

`IntrWait` (SWI 04h) / `VBlankIntrWait` (SWI 05h) halt until one of the requested IF bits sets. Your handler must **OR the acknowledged bits into the BIOS flag at `$03007FF8`** in addition to writing IF — otherwise the wait never completes. These SWIs force IME=1 on entry.

---

## 11. Keypad

| Register | Address | Notes |
|---|---|---|
| KEYINPUT | `$04000130` (RO) | active **low**: bit = 0 pressed. bit0 A, 1 B, 2 Select, 3 Start, 4 Right, 5 Left, 6 Up, 7 Down, 8 R, 9 L (bits 10-15 read 1) |
| KEYCNT | `$04000132` (RW) | bits 9-0 select keys, bit 14 IRQ enable, bit 15 condition: **0 = OR** (any selected key), **1 = AND** (all selected keys) |

Keypad interrupt (IE bit 12) fires on the selected condition (edge-sensitive on press for OR/AND select — enable only when needed; polled edge detection is the norm, see `GBA_PROGRAMMING.md` §8).

---

## 12. Serial / link port

Mode selected by RCNT (`$04000134`, d15-14) + SIOCNT (`$04000128`, d13-12):

| RCNT[15:14] | SIOCNT[13:12] | Mode |
|---|---|---|
| 00/01 | 00 | 8-bit normal serial (shift register, SI/SO/SC) |
| 00/01 | 01 | 32-bit normal serial |
| 00/01 | 10 | **16-bit multi-player** (up to 4 GBAs, special cable) |
| 00/01 | 11 | **UART** (7/8 data bits, parity, optional 4-byte FIFOs) |
| 10 | xx | general-purpose I/O (RCNT d7-4 direction, d3-0 data per pin; SI edge IRQ) |
| 11 | xx | JOY Bus (GameCube link: JOYCNT `$04000140`, JOY_RECV/TRANS/STAT `$04000150-158`) |

**RCNT (`$04000134`)** — function select and GPIO pins (manual ch. 13.4):

| Bits | Field |
|---|---|
| 15-14 | Function select: 00/01 = serial modes (SIOCNT selects), 10 = general-purpose I/O, 11 = JOY Bus |
| 8 | SI falling-edge IRQ enable (GPIO mode only) |
| 7-4 | Pin direction (0 = input, 1 = output): d4 SC, d5 SD, d6 SI, d7 SO — **keep SI (d6) = 0 (input)** |
| 3-0 | Pin data: d0 SC, d1 SD, d2 SI (pin state), d3 SO (pin state / output latch) |

**SIOCNT (`$04000128`) — 8/32-bit normal serial** (manual ch. 13.1):

| Bits | Field |
|---|---|
| 13-12 | 00 = 8-bit, 01 = 32-bit (d12 = transfer length) |
| 14 | IRQ on completion |
| 7 | Start (write 1; auto-clears on completion) |
| 3 | SO transfer-enable out (0 = enabled) — valid only before start |
| 2 | SI transfer-enable in — peer's flag before start; receive bit during transfer |
| 1 | Speed: 0 = 256 kHz, 1 = 2 MHz (AGB Game Link cable: 256 kHz only) |
| 0 | Clock source: 0 = external (slave), 1 = internal (master) |

Data: `SIODATA8` (`$0400012A`; upper 8 bits unused in 8-bit mode) or `SIODATA32` (`$04000120/$04000122`).

**SIOCNT — 16-bit multi-player** (manual ch. 13.2):

| Bits | Field |
|---|---|
| 13-12 | 10 = multi-player mode |
| 14 | IRQ on completion |
| 7 | Start (master; auto-clears) / busy (slave) |
| 6 | Error flag — broken chain (missing slave) or framing error; transfer still completes with invalid data |
| 5-4 | Player ID after transfer: 00 master, 01-11 = first to third slave |
| 3 | SD level: HI = all connected units are in multi-player mode |
| 2 | SI level: LO = master, HI = slave |
| 1-0 | Baud: 9600 / 38400 / 57600 / 115200 bps |

Data: `SIOMLT_SEND` (`$0400012A`) = outgoing word; `SIOMULTI0-3` (`$04000120-0126`) = collected words (master → MULTI0, slave *n* → MULTIn).

**SIOCNT — UART** (manual ch. 13.3):

| Bits | Field |
|---|---|
| 13-12 | 11 = UART mode |
| 14 | IRQ enable (no FIFO: end/error; FIFO: error, TX empty, RX full) |
| 11 | Receive enable (drives SD: LO = ready to receive) |
| 10 | Send enable |
| 9 | Parity enable |
| 8 | FIFO enable (4 × 8-bit TX + RX; enter UART mode with FIFO disabled — disabling resets the sequencer) |
| 7 | Data length: 0 = 8 bits, 1 = 7 bits |
| 6 | Error flag (framing / parity / overrun; reading SIOCNT clears; errored byte not latched) |
| 5 | Receive-data flag (0 = data present, 1 = empty — manual convention) |
| 4 | Send-data flag (1 = full) |
| 3 | Parity: 0 = even, 1 = odd |
| 2 | CTS: 1 = send only while the SC input is LO |
| 1-0 | Baud: 9600 / 38400 / 57600 / 115200 bps |

Data: `SIODATA8` (lower 8 bits).

**JOY Bus registers** (manual ch. 13.5):

| Address | Register | Contents |
|---|---|---|
| `$04000140` | JOYCNT | d0 device-reset received, d1 receive complete, d2 send complete (write 1 to clear each); d5 IRQ enable (device reset) |
| `$04000150/$04000152` | JOY_RECV_L/H | 32-bit data written by the host (command `15h`) |
| `$04000154/$04000156` | JOY_TRANS_L/H | 32-bit data returned to the host (command `14h`) |
| `$04000158` | JOYSTAT | d3 send-status (set on host write signal, cleared by word read of JOY_RECV), d1 receive-status (set by word write of JOY_TRANS, cleared on host read signal), d5-4 user flags |

Protocol & wiring notes:

- Normal serial: master outputs the shift clock on SC; data shifts MSB-first (out on falling edge, in on rising edge); send and receive happen simultaneously. Select clock source/speed **before** setting start — extra shift operations otherwise. 8-bit mode is protocol-compatible with DMG/CGB but the port is 3.3 V: **DMG/MGB/CGB units, their cables and peripherals must not be connected** (voltage difference).
- Multi-player: master/slave auto-detected via SI level (the cable pulls it down); unconnected slots read `0xFFFF`; allow ≥ (minimum send interval + 600 clocks) between sends (interrupt timing varies per unit).
- UART: fixed 1-bit stop; optional CTS flow control; on error the byte is dropped and the flag persists until SIOCNT is read. Disable RX/TX before leaving UART mode.
- IR: register at `$04000136` exists but is prototype-only — no retail GBA IR (unlike GBC).
- Communication modes must not be switched mid-transfer; use `volatile` when setting SIOCNT/RCNT fields separately (compiler may merge them). Change only the mode bits first, and never start a transfer at the same instant as the mode change (manual).
- Practical protocol flows, cable types and robustness rules: `GBA_PROGRAMMING.md` §9.

---

## 13. BIOS & SWI

The 16 KiB BIOS at `$00000000` implements all SWIs, the IRQ trampoline, boot code, and (optionally used) sound driver routines. SWIs may be called from ARM or Thumb (see §2.4 encoding rule).

### 13.1 SWI table (GBA column of the BIOS Function Summary)

| SWI | Name | Args (r0-r3) / notes |
|---|---|---|
| 00h | SoftReset | clears `$03007E00-7FFF`, resets SP_svc/irq/sys, zeroes r0-r12 & SPSRs, jumps per flag `$03007FFA` (0 → `$08000000`, else `$02000000`), ARM state |
| 01h | RegisterRamReset | r0 flags: bit0 EWRAM clear, bit1 IWRAM clear (except top 200h), bit2 palette, bit3 VRAM, bit4 OAM, bit5 SIO reset, bit6 sound reset, bit7 other regs. **Always sets DISPCNT=0x0080 (forced blank)**; never clears `$03007E00-7FFF` |
| 02h | Halt | low-power until (IE & IF) ≠ 0 |
| 03h | Stop | deep sleep; wake on key/cart/general-SIO IE bits |
| 04h | IntrWait | r0 = 0 return if old flag set / 1 discard old flags; r1 = IF-bit mask; **handler must update `$03007FF8`** |
| 05h | VBlankIntrWait | IntrWait(1, VBlank) — the classic frame sync |
| 06h | Div | r0/r1 → r0 = quot, r1 = rem, r3 = \|quot\| (signed) |
| 07h | DivArm | r1/r0 (operand order swapped) |
| 08h | Sqrt | r0 → r0 = √r0 (integer) |
| 09h / 0Ah | ArcTan / ArcTan2 | fixed-point trig |
| 0Bh | CpuSet | r0 src, r1 dst, r2 = count(bits0-20) \| fill(bit24) \| 32-bit(bit26); units = halfwords/words |
| 0Ch | CpuFastSet | r0 src, r1 dst, r2 = word count (multiple of 8 on GBA, rounded up) \| fill(bit24); 32-byte blocks via LDM/STM |
| 0Dh | GetBiosChecksum | returns **0xBAAE187F** (GBA/GBA SP) — handy BIOS detection |
| 0Eh | BgAffineSet | r0 → src struct (x0,y0,x1,y1,sx,sy,θ), r1 → dst (PA..PD,X,Y), r2 num; computes the affine matrix |
| 0Fh | ObjAffineSet | r0 src (sx,sy,θ per item), r1 dst (PA..PD in OAM), r2 num, r3 stride (2 = 16-bit, 8 = full OAM group) |
| 10h | BitUnPack | expands 1/2/4/8-bit units to wider depth (fonts, 1bpp→4bpp tiles); unpack info struct in r2 |
| 11h | LZ77UnCompWram | LZ77 → byte writes (dest in RAM) |
| 12h | LZ77UnCompVram | LZ77 → 16-bit writes (dest in VRAM; **displacement 0 unsupported**) |
| 13h | HuffUnComp | Huffman, tree in header |
| 14h | RLUnCompWram | RLE → byte writes |
| 15h | RLUnCompVram | RLE → 16-bit writes |
| 16h / 17h | Diff8bitUnFilter (Wram/Vram) | delta filter, header type 8 |
| 18h | Diff16bitUnFilter | 16-bit delta filter |
| 19h | SoundBias | ramp SOUNDBIAS up/down without clicks |
| 1Ah-1Eh | SoundDriverInit/Mode/Main/VSync/ChannelClear | BIOS sound driver entry points |
| 1Fh | **MidiKey2Freq** | converts MIDI key → frequency (also the canonical **BIOS dump** vector) |
| 20h-24h | SoundWhatever0-4 | BIOS sound driver internals |
| 25h | MultiBoot | boot a slave GBA over the link cable |
| 26h | HardReset | full reboot (~2 s, replays intro) |
| 27h | CustomHalt | halt variant with parameter |
| 28h / 29h | SoundDriverVSyncOff / On | detach/attach sound driver from VBlank |
| 2Ah | SoundGetJumpList | returns sound driver jump table |
| 2Bh+ | — | **crash** (jump to garbage) |

Decompression data headers (first 32-bit word, little-endian): bits 4-7 = type, bits 8-31 = decompressed size:

| Type nibble | Format | ROM signature byte(s) |
|---|---|---|
| 1 | LZ77 | `0x10` (bits 0-3 = 0) |
| 2 | Huffman (bits 0-3 = data width 4/8) | `0x24` / `0x28` |
| 3 | RLE | `0x30` |
| 8 | Diff filter (bits 0-3 = unit size 1/2) | `0x81` / `0x82` |

Huffman adds: tree-size byte, tree table, then 32-bit-aligned bitstream. LZ77/RLE bodies start after the 4-byte header; pad compressed data to a multiple of 4 and align source to 4 bytes.

### 13.2 BIOS protection & behavior notes

- BIOS region is unreadable with PC outside it (returns last fetched opcode) — emulators must model this or dumps differ.
- SWI entry saves `SPSR_svc, r11, r12, LR_svc` on the SVC stack (4 words), switches to System mode for the rest — so SWIs use the **user stack**; keep `$03007F00` stack sane, and beware overflow when IRQs fire inside SWIs.
- `CpuSet`/`CpuFastSet` silently do nothing if the source range touches BIOS.
- Getting a real BIOS: the documented community methods are SWI 1Fh-based (see gbadev resources) — relevant when writing emulators, not for games.

---

### 13.3 System call (SWI) ABI operation (manual ch. 17)

The manual defines the call protocol the BIOS implements (the function list itself lives in the separate *AGB System Call Reference Manual* — practical table in §13.1):

1. Caller puts arguments in `r0-r3` and executes `SWI` (Thumb `swi 0xNN` / ARM `swi 0xNN0000` — §2.4); the CPU enters Supervisor mode.
2. The monitor saves `SPSR_svc`, `r11`, `r12`, `LR_svc` (4 words) on the SVC stack (initial `$03007FE0`).
3. It switches to System mode; the IRQ-disable state continues exactly as before the call (a SWI is not an interrupt mask).
4. It saves `r2` and `LR_usr` (2 words) on the **user stack**; the individual call preserves whatever else it uses.
5. Results (where provided) return in `r0`, `r1`, `r3` and execution resumes at the caller.

Consequences: every SWI costs 16 B of SVC stack plus 8 B of the caller's stack (the body runs on the **user stack**); SWIs nest — IRQs may land inside a SWI and SWIs may be called from IRQ handlers (manual ch. 17.1.2 "multiple calls", +4 words of SVC stack per level). Calling patterns, IntrWait semantics and caveats: `GBA_PROGRAMMING.md` §4.

---

## 14. Cartridge & backup memory

### 14.1 ROM header (first 192 bytes at `$08000000`)

| Offset | Size | Field |
|---|---|---|
| `0x000` | 4 | **Entry point**: one 32-bit ARM opcode, normally `B rom_start` (must be ARM — see §15) |
| `0x004` | 156 | **Nintendo logo** (Huffman-compressed bitmap, checked by BIOS — mandatory) |
| `0x0A0` | 12 | Game title (uppercase ASCII, NUL-padded) |
| `0x0AC` | 4 | Game code (AGB-**UTTD**: U = product class (A/B… special: F = FC/NES, K/P/R/U/V cart features), TT = title, D = destination J/E/P…) |
| `0x0B0` | 2 | Maker code |
| `0x0B2` | 1 | Fixed `0x96` (required) |
| `0x0B3` | 1 | Main unit code (`0x00`) |
| `0x0B4` | 1 | Device type (`0x00`; bit7 = debug/DACS flash) |
| `0x0B5` | 7 | reserved (0) |
| `0x0BC` | 1 | Software version |
| `0x0BD` | 1 | **Complement check** (required) |
| `0x0BE` | 2 | reserved (0) |
| `0x0C0` | 4 | Multiboot RAM entry point (`B`) |
| `0x0C4` | 1 | boot mode (BIOS overwrites) |
| `0x0C5` | 1 | slave ID (BIOS overwrites) |
| `0x0E0` | 4 | JOY Bus entry point (`B`) |

Complement formula (byte at `0x0BD`):

```
chk = 0
for (i = 0xA0; i <= 0xBC; ++i) chk -= rom[i]
chk -= 0x19                 // stored as uint8_t
```

Logo check details: the BIOS compares the 156 logo bytes with its internal copy — with two exceptions: `0x09C` bits 2/7 (normally `0x21`; both set unlocks the FIQ/undef debug forwarding) and `0x09E` bits 0/1 (normally `0xF8`; part of a 4-bit "key number" combined with a XOR-checksum of `0x09D-0x0B7` that selects one of 16 dummy-read unlock streams during boot). **There is no ROM-size field in the header** — ROM size is discovered by the memory bus (emulators/carts probe it).

Manual ch. 18 (*ROM registration data*) adds the field semantics: game title, game code and maker code are values **registered with Nintendo** (the codes are assigned, not invented); device type bit 7 = 1 only when a 1 Mbit flash DACS debug device is present; `0x0BC` is the mask ROM version; reserved bytes must be `00h`. Practical field-by-field usage and tooling: `GBA_PROGRAMMING.md` §2.4.

### 14.2 Save types & detection

Nintendo's tools embed word-aligned, 4-byte-padded **ID strings** in the ROM (place right after the header for fast scanning):

| String | Save type |
|---|---|
| `SRAM_Vnnn` | SRAM/FRAM 32 KiB |
| `FLASH_Vnnn` / `FLASH512_Vnnn` | Flash 64 KiB |
| `FLASH1M_Vnnn` | Flash 128 KiB |
| `EEPROM_Vnnn` | EEPROM 512 B or 8 KiB (size not in the string — probe/hardcode) |

**SRAM/FRAM** (`$0E000000`, 8-bit bus): read/write single bytes with `LDRB`/`STRB` only; reads must be executed from **IWRAM** (ROM-code reads are unreliable); set WAITCNT[1:0] = 3 (8 waits). FRAM is drop-in compatible (no erase cycle). No write protect — enable the Game Pak IRQ (IE bit 13) so hot-swapping hangs safely instead of corrupting saves.

**Flash** (`$0E000000`, 8-bit): command sequences (offsets within `$0E000000`):

```
unlock1:  [0x5555]=0xAA ; [0x2AAA]=0x55
ID mode:  unlock1 ; [0x5555]=0x90  → read [0x0000]=manufacturer, [0x0001]=device
          unlock1 ; [0x5555]=0xF0  → exit ID mode
Chip erase: unlock1 ; [0x5555]=0x80 ; unlock1 ; [0x5555]=0x10   (poll [0x0000] == 0xFF)
Sector erase (4 KiB): unlock1 ; [0x5555]=0x80 ; unlock1 ; [0xsector]=0x30
Byte program: unlock1 ; [0x5555]=0xA0 ; [addr]=byte             (must be erased first)
Bank switch (128 KiB): unlock1 ; [0x5555]=0xB0 ; [0x0000]=bank  (0/1)
```

| ID word (dev:mfr) | Chip | Size / sectors |
|---|---|---|
| `D4BF` | SST | 64 KiB, 16×4K |
| `1CC2` | Macronix | 64 KiB, 16×4K (F0h abort command supported) |
| `1B32` | Panasonic MN63F805MNP | 64 KiB, 16×4K |
| `3D1F` | Atmel | 64 KiB, 512×128 B (erase+write 128 B sectors; disable IME during the sequence) |
| `1362` | Sanyo LE26FV10N1TS | 128 KiB |
| `09C2` | Macronix | 128 KiB |

Disable IRQs/DMA during flash commands; verify with read-back and retry (Nintendo's library retries up to 3×).

**EEPROM** (serial, on the Game Pak data bus): addressed only via `$0DFFFF00-$0DFFFFFF` (or `$0D000000+` for ≤16 MiB ROMs); requires WAITCNT WS2 = 8,8 (`0x4317` does this) and **DMA3 16-bit transfers** (plain `LDRH/STRH` fail — /CS timing). One halfword per bit (bit0 only), buffer built on stack:

```
Read request:  "11" + address (6 bits @512 B / 14 bits @8 KiB, MSB first) + "0"
Read reply:    68 bits: 4 dummy bits + 64 data bits (MSB first)
Write request: "10" + address + 64 data bits + stop bit "0"
               then poll LDRH [$0DFFFF00] bit0 until 1 (ready); ~6.5 ms per write
```

No auto-detection — games hardcode the bus width (6 vs 14 address bits). ROM must leave the last 256 bytes of the 32 MiB window free for EEPROM on 32 MiB carts (ROM ≤ `$09FFFEFF`).

---

## 15. Boot sequence

1. Power-on/reset → BIOS runs from `$00000000` (POSTFLG = 0 first boot).
2. BIOS reads the cart header, decompresses the **Nintendo logo** (Huffman, format hardcoded in BIOS) and animates it on screen, plays the startup chime.
3. **Verification**: logo bytes vs BIOS copy (with the `0x9C`/`0x9E` exceptions), fixed `0x96` byte, **complement check** — failure = infinite lockup (white/frozen screen: the classic "bad header" symptom).
4. Dummy-read unlock streams (key number from `0x09E` + checksum of `0x09D-0x0B7`).
5. Set up: stacks `SP_svc=$03007FE0`, `SP_irq=$03007FA0`, `SP_usr=$03007F00`; **WAITCNT = 0x0000**; POSTFLG = 1; jump to the ROM entry point.

At cartridge entry:

- CPU is in **ARM state, System mode** (GBATEK: all entry points start in system mode), **PC = `$08000000`** executing the header's `B` opcode.
- The first instruction **must be ARM** (32-bit) — Thumb entry would decode garbage.
- `r0-r12` are *not* a documented ABI — initialize your own. Documented state: stacks as above, WAITCNT = 0 (set `0x4317` early!), IME/IE cleared, DISPCNT not guaranteed (games write it immediately; after any RegisterRamReset it is `0x0080` forced blank).
- Multiboot slaves (link-booted) enter at `$02000000` via a different header entry; normal ROMs ignore `0x0C0` unless booted that way.

---

## 16. Maximum limits summary

| Resource | Limit |
|---|---|
| Sprites per screen / per line | **128 / 128** (8×8 best case; cycle budget 1210 → e.g. 75 × 16×16, 18 × 64×64) |
| OAM | 128 × 8 B + **32 affine groups** |
| OBJ tiles | 1024 (4bpp) / 512 (8bpp) in modes 0-2; half that in modes 3-5 |
| BG layers | 4 (mode 0), 3 (mode 1), 2 (mode 2), 1 bitmap (modes 3-5) |
| Tiles per text map | 1024 (4bpp or 8bpp); affine maps: 256 tiles, 8bpp only |
| Simultaneous colors | 32,768 on screen (modes 3/5); 256 per paletted layer; 16 per 4bpp palette entry set |
| Palette RAM | 512 B BG (256 colors) + 512 B OBJ (256 colors); color 0 transparent |
| VRAM | 96 KiB (BG share 64 KiB + OBJ 32 KiB in modes 0-2; framebuffers in 3-5) |
| DMA channels | 4 (DMA0-3); FIFO-capable: DMA1/2; Game Pak-capable: DMA3 |
| Timers | 4 × 16-bit |
| Interrupt sources | 14 |
| Frame timing | 280,896 cycles, 228 lines, ~59.727 Hz; VBlank = 68 lines ≈ 4.99 ms (83,776 cycles) |
| HBlank per line | 272 cycles (16.2 µs) |
| CPU | ARM7TDMI @ 16.777216 MHz |
| ROM / save | 32 MiB ROM; SRAM/FRAM 32 KiB, Flash 64/128 KiB, EEPROM 512 B/8 KiB |

---

## References

- Nintendo — *AGB Programming Manual, Version 1.1* (April 2, 2001), D.C.N. AGB-06-0001-002B4. Local OCR extract: `DEV_TEMP/ocr/GBA_Programming_Manual_v1.1.txt` (171 pages; source PDF/EPUB in `Original eBooks`). Chapters used here: 2 system configuration (pp. 15-17), 3 AGB memory / wait control (pp. 18-24), 4-9 LCD, image, rendering, palettes, windows, color effects (pp. 25-83), 10 sound (pp. 84-105), 11 timer (pp. 106-107), 12 DMA transfer (pp. 108-124), 13 communication functions (pp. 125-154), 14 key input (pp. 155-156), 15 interrupt control (pp. 157-162), 16 power-down functions (pp. 163-164), 17 AGB system calls (pp. 165-169), 18 ROM registration data (pp. 170-171).
- GBATEK — *Gameboy Advance / NDS / DSi Technical Info* (no$gba 3.06), problemkaputt.de/gbatek.htm — sections: GBA Memory Map, I/O Map, LCD Video Controller, Sound Controller, Timers, DMA, Keypad, Interrupt Control, System Control, Cartridges, BIOS Functions, Unpredictable Things.
- gbadev — gbadev.net (resources, GBA Doc, Tonc mirror gbadev.net/tonc).
- Tonc — *TONC: The GBA tutorial*, coranac.com/tonc (original), gbadev.net/tonc (revamped).
- The Audio Advance — belogic.com/gba (sound hardware tests).
- Companion local docs: `GBA_PROGRAMMING.md`, `GB_HARDWARE.md`, `GBC_HARDWARE.md`.
