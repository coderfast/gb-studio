# GBA_PROGRAMMING.md — Game Boy Advance: programming, debugging & RE

> Practical companion to `GBA_HARDWARE.md`: toolchain, startup/interrupt architecture,
> graphics/sound/input techniques, asset (sprite sheet / music) extraction, debugging
> pitfalls, and a reverse-engineering workflow deep enough to disassemble and modify
> commercial GBA ROMs.
> Sources: Nintendo **AGB Programming Manual v1.1**, **GBATEK** (problemkaputt.de/gbatek.htm),
> **gbadev.net** (resources, tools), **Tonc** (gbadev.net/tonc), plus tool documentation
> (devkitPro, mGBA). Register addresses/bitfields referenced here are documented in
> `GBA_HARDWARE.md` — consult it first.

---

## 1. Toolchain & debugging environment

### 1.1 Build toolchain

| Component | Purpose |
|---|---|
| **devkitPro / devkitARM** | `arm-none-eabi-gcc` cross compiler + standard devkitPro environment (`$DEVKITARM`), `gba_rules` make include, `gba_template` |
| **libgba** | C register definitions (`REG_DISPCNT`, `REG_KEYINPUT`, …), crt0, `CpuSet`/`CpuFastSet` wrappers, IRQ helpers |
| **libtonc** | Tonc's alternative library (mem loaders, AFFINE helpers, `obj_mem` OAM access) |
| **gba-tools** | `gbafix` (header/logo/checksum fixer), `gbagfx` (PNG ⇄ tiles/map/palette converter) |
| **maxmod + mmutil** | MOD/XM/S3M/IT music library and converter (devkitPro) |
| **binutils** | `arm-none-eabi-objdump`, `nm`, `readelf` for disassembly/symbol work |

Typical make flow (devkitPro `gba_rules`):

```
main.c  ─gcc -mthumb -mthumb-interwork →  .o ─ld → game.elf ─objcopy -O binary→ game.raw ─gbafix→ game.gba
```

- Compile with `-mthumb -mthumb-interwork`; keep hot loops / IRQ code placement explicit (`__attribute__((section(".iwram")))` + copy-down in crt0, since IWRAM is 1-cycle vs ROM waits).
- `gbafix game.gba` writes the Nintendo logo, validates/fixes the **complement check** at `0x0BD`, and fills title/maker fields — without it the BIOS locks up at boot (see `GBA_HARDWARE.md` §14-15).
- Linker script: place `.text` at `0x08000000`, `.data` load address in ROM with runtime copy, `.bss` zeroed; keep IRQ handler reachable if you run it from ROM (ROM is fine — IRQ handler just must be *installed* at `$03007FFC`).

### 1.2 Emulators with debuggers

| Emulator | Debug capabilities |
|---|---|
| **mGBA** (mgba.io) | Qt debugger: breakpoints (exec/read/write), memory & I/O viewers, disassembly, OAM/palette/BG viewers, **GDB stub** (`mgba -g` → `localhost:3333`), log categories/levels, Lua scripting, save states (dump VRAM/OAM/CGRAM from a paused state) |
| **no$gba** (problemkaputt.de/gba) | Strong Windows debugger: code/data breakpoints, full memory map viewer, IO register decoder, BG/OAM viewers, built-in symbol support |
| **VBA-M** | Debugger builds with memory viewer/breakpoints |
| **SkyEmu** | Built-in debuggers + REST API for scripting |
| **NanoBoyAdvance** | High timing accuracy (no debugger) — good for timing-sensitive verification |

GDB session:

```sh
mgba -g game.gba                 # terminal A: GDB stub on :3333
arm-none-eabi-gdb game.elf       # terminal B
(gdb) target remote localhost:3333
(gdb) break main                 # needs symbols (-g in CFLAGS)
(gdb) continue
```

Useful mGBA CLI: `--log-level <bits>` / `-l` to enable categories (CPU, memory, BIOS calls, DMA) — the fastest way to see **SWI usage, DMA bursts, and BIOS reads** while running a ROM.

### 1.3 Hardware testing

- Flash cartridges (EverDrive GBA, EZ-Flash series, CloneDrive-class) to run `.gba` on real hardware — mandatory for final validation: emulators tolerate violations (bad waitstates, mid-frame VRAM writes, BIOS read attempts) that fail silently or crash on silicon.
- No standard in-circuit debugger exists for retail units; production debug used the JOY Bus/serial ports (rare). Practical approach: keep code observable via a serial/general-purpose-SIO debug channel or on-screen overlay, and match behavior between mGBA (strict BIOS protection) and hardware.
- Test ROM suites: `mgba-emu/suite`, `jsmolka/gba-suite`, `pinobatch/240p-test-mini` (video timing verification).

---

## 2. ROM structure & initialization

### 2.1 What crt0 does (and what you must do)

devkitARM/libgba `crt0.s` (conceptually):

1. Set CPU to a known state: switch modes, initialize `SP_irq = $03007FA0`, `SP_svc = $03007FE0`, `SP_usr = $03007F00` (values the BIOS already set — crt0 re-establishes them defensively).
2. Copy `.data` from ROM (load address) to its RAM run address; zero `.bss`.
3. (libgba) install a default IRQ dispatcher stub.
4. Call `__libc_init_array` → `main()` (Thumb, via interworking `bx`).

### 2.2 Minimal safe init sequence inside `main()`

```c
#include <gba.h>

int main(void) {
    /* 1. Fast ROM: WS0 = 3,1 clks; SRAM 8 clks; WS2 8,8 (EEPROM-safe); prefetch on */
    REG_WAITCNT = 0x4317;

    /* 2. Forced blank while loading assets (white screen, free VRAM/OAM/palette access) */
    REG_DISPCNT = MODE_0 | FORCED_BLANK;          /* DISPCNT = 0x0080 initially */

    /* 3. Clean video memory — garbage tiles/colors/OAM otherwise */
    static const u32 zero = 0;
    CpuFastSet(&zero, (void*)0x06000000, 0x01000000 | 24576);  /* fill 96 KiB VRAM with 0 (24576 words) */
    /* ... clear 512 B BG pal, 512 B OBJ pal (16-bit fill), 1 KiB OAM ... */

    /* 4. IRQ plumbing — all four steps are mandatory */
    REG_IME = 0;
    REG_IE  = IRQ_VBLANK;
    REG_IF  = 0xFFFF;                             /* ack any stale flags (write 1s) */
    irq_init();                                   /* installs handler address at $03007FFC */
    REG_DISPSTAT = IRQ_VBLANK_ON;                 /* per-source enables in DISPSTAT/KEYCNT/... */
    REG_IME = 1;

    /* 5. Leave forced blank only after VRAM/OAM/palette are valid */
    REG_DISPCNT = MODE_0 | BG0_ENABLE | OBJ_ENABLE | OBJ_1D_MAPPING;

    while (1) { /* §3 */ }
}
```

Checklist of *why* each step exists:

| Step | Failure symptom if skipped |
|---|---|
| WAITCNT = 0x4317 | ROM runs ~2× slower; EEPROM saves break; some carts unstable |
| Forced blank during uploads | Tearing: half-updated tiles/maps visible for a frame |
| Clear VRAM/palette/OAM | Random tiles/colors; **zeroed OAM = 128 visible 8×8 sprites at (0,0)** relying on tile 0 being transparent |
| Install `$03007FFC` before IME=1 | IRQ fires → BIOS jumps to 0 → instant crash |
| Acknowledge IF + set per-source enables | IRQ storms or IRQs that never fire |
| Clear `.bss` + copy `.data` | "Uninitialized" globals keep ROM garbage |

### 2.3 ARM/Thumb mixed code

- Every function pointer consumed by C must carry bit0=1 for Thumb functions (compiler handles this automatically with `-mthumb-interwork`).
- Hand-written asm interworking: end Thumb functions with `bx lr`, ARM functions with `bx lr` too (not `mov pc, lr` — that never switches state on ARM7TDMI).
- `SWI` encoding differs by state (§2.4 of the hardware doc): Thumb `swi 0x0B` vs ARM `swi 0x0B0000`.

---

### 2.4 ROM registration data (manual ch. 18)

The 192-byte header is the **ROM registration data** that must be registered with Nintendo for every title; the BIOS verifies parts of it at boot and the rest identifies the ROM to tools, flashcarts and RE work. Field meanings per the manual (offsets and mechanics in `GBA_HARDWARE.md` §14.1):

| Field | Offset | What the manual requires |
|---|---|---|
| Start address | `0x000` | 32-bit ARM `B` opcode to the program start (must be ARM state) |
| Nintendo logo character data | `0x004` | The exact logo data provided by Nintendo — the Monitor ROM checks it at startup, so never edit it |
| Game title | `0x0A0` | Game title string (12 bytes) |
| Game code | `0x0AC` | 4-character code provided by Nintendo |
| Maker code | `0x0B0` | 2-character code agreed between the software maker and Nintendo |
| Fixed value | `0x0B2` | Always `96h` |
| Main unit code | `0x0B3` | Hardware the software targets (`00h`) |
| Device type | `0x0B4` | `00h`; bit 7 = 1 when a 1 Mbit flash DACS debug device is fitted, otherwise 0; other bits reserved |
| Mask ROM version | `0x0BC` | ROM version number |
| Complement check | `0x0BD` | 2's complement of (sum of bytes `0x0A0`-`0x0BC` plus `19h`) |
| Reserved | rest | System-allocated — must be `00h` |

Practical notes:

- `gbafix game.gba` writes/validates all of this in one step (§1.1); a hand-built image that fails the check produces the infinite white-screen lockup (§11.1).
- Complement check in code:

```c
u8 chk = 0;
for (int i = 0xA0; i <= 0xBC; i++) chk -= rom[i];
chk -= 0x19;                        /* store as uint8_t at 0x0BD */
```

- The Multiboot entry (`0x0C0`) and JOY Bus entry (`0x0E0`) are additional ARM `B` opcodes; normal carts point both at the same init path (`GBA_HARDWARE.md` §14.1).
- For RE: title/game code/maker code identify a dump instantly, and the save-type ID strings (`SRAM_V*`, `FLASH*_V*`, `EEPROM_V*`) sit right after the header (`GBA_HARDWARE.md` §14.2).

---

## 3. Main loop & interrupt architecture

### 3.1 VBlank as the heartbeat

Two canonical styles:

```c
/* Style A: BIOS-assisted (handler MUST OR ack bits into $03007FF8 — see hardware doc §10.3) */
while (1) { VBlankIntrWait(); update(); draw(); }

/* Style B: own counter in the IRQ handler */
volatile u16 g_frame;
void on_vblank(void) { g_frame++; /* ack IF */ }
while (1) { u16 f = g_frame; update(); draw(); while (g_frame == f) {} }
```

The IRQ handler stays tiny: acknowledge IF, bump counters, flag "vblank work pending"; heavy work runs in the main loop **between** VBlank IRQs (or in a System-mode tail of the handler).

### 3.2 What fits where

| Window | Budget | Typical work |
|---|---|---|
| **VBlank** | 68 lines × 1232 cy = **83,776 cycles** (~4.99 ms) | OAM shadow → OAM (DMA3: 512 halfwords), palette DMA, tile/map uploads, page flip |
| **HBlank** (per visible line) | 272 cycles minus IRQ entry/exit overhead (BIOS push/pop ≈ tens of cycles + your handler) — realistically **~200 cycles** | scroll split (write `BGnHOFS/VOFS`), per-line affine registers, palette row swaps |
| Main loop | rest of frame (≈197k cycles of visible lines, plus spare VBlank time) | game logic, physics, pathfinding, audio bookkeeping |

### 3.3 Double buffering

- **Bitmap modes 4/5**: draw into hidden page (`$0600A000` when DISPCNT.4=0), flip bit 4 in VBlank. Never write the visible page.
- **OAM**: keep a 1024-byte shadow buffer in EWRAM; during VBlank copy it with one DMA3 (`CNT_L = 512`, 16-bit, src inc, dst inc, timing 0, enable) — never assemble OAM entry-by-entry on hardware OAM (slow, causes mid-frame glitches).
- **Tile maps**: update only changed screen entries; a full 8 KiB map upload per frame wastes half the VBlank budget.

### 3.4 HBlank effects without HDMA

The GBA has **no SNES-style HDMA**; per-scanline updates use:

1. **HBlank IRQ** (DISPSTAT bit 4 + IE bit 1): handler writes one/few registers per line (`VCOUNT` tells you which line). Must be strictly < 272 cycles.
2. **HBlank-timed DMA** (DMAxCNT_H timing=2): transfers `CNT_L` units each line (e.g. palette row per line); requires repeat=1; for OAM/OBJ-VRAM also DISPCNT.5=1.
3. **DMA3 display-sync** (timing=3): starts VCOUNT=2, runs `CNT_L` units per line until VCOUNT=162 (mode-3 camera/frame streaming).

### 3.5 IRQ handler skeleton (full)

```asm
    .section .iwram, "ax", %progbits
    .align 2
    .arm
    .global irq_handler
irq_handler:
    push  {r4-r11, lr}
    ldr   r4, =0x04000000
    ldrh  r5, [r4, #4]            @ DISPSTAT
    tst   r5, #1                  @ VBlank?
    beq   1f
    ldr   r6, =g_frame
    ldrh  r0, [r6]
    add   r0, r0, #1
    strh  r0, [r6]
1:  ldrh  r1, [r4, #2]            @ IF (all pending)
    strh  r1, [r4, #2]            @ acknowledge
    @ optional: OR r1 into [0x03007FF8] if using IntrWait/VBlankIntrWait
    pop   {r4-r11, lr}
    bx    lr
```

Install once: `*(vu32*)0x03007FFC = (u32)irq_handler;` (ARM address, bit0 = 0). If the body is Thumb, enter ARM stub → `bx` into Thumb; on exit `bx lr` (LR still 0x138, ARM).

---

### 3.6 Nested (multiple) IRQs & system-allocated work RAM (manual ch. 15)

**System-allocated area** at the top of IWRAM (mirrored at `$03FFFFXX`; full layout in `GBA_HARDWARE.md` §3):

| Address | Content |
|---|---|
| `$03007FFC` | User IRQ handler pointer (ARM address) — write here to install your handler |
| `$03007FF8` | BIOS interrupt-check flag (IntrWait bookkeeping, §4.2) |
| `$03007FF0` | Sound buffer pointer (BIOS sound driver) |
| `$03007FE0` / `$03007FA0` / `$03007F00` | Initial `SP_svc` / `SP_irq` / `SP_usr` (SVC stack = 4 words per SWI, IRQ stack = 6 words per IRQ) |

The BIOS dispatcher calls the handler at `$03007FFC` **in ARM state** and returns through `BX LR`; the stack initials may be relocated by changing each CPU mode's `SP` (manual ch. 15.1).

**Normal servicing** (manual ch. 15.2.1): each entry pushes 6 words (`r0-r3`, `r12`, `LR_irq`) on the IRQ stack, calls your handler, and restores them on `BX LR`. Only the IRQ stack is used — with the default 160 B this overflows easily, so heavy work must move to the user stack (below).

**Multiple (nested) interrupts** (manual ch. 15.2.2) — the required order:

1. Save `SPSR_irq` first: a nested IRQ entry overwrites it.
2. Save `IME`, then switch to **System mode** (stays privileged) so the work uses the **user stack**; save `LR_usr` too if you call subroutines from this context.
3. Acknowledge IF early (write 1s) so the same source cannot immediately re-enter.
4. Only after those saves, enable nesting: set `IME = 1` and clear CPSR.I. The manual warns that an IRQ accepted at the same instant `IME` is cleared is lost — enable *after* saving.
5. On exit: mask IRQs again, restore `IME`, restore `SPSR_irq`, `BX LR`. Each nested entry adds 6 words to the IRQ stack — budget for the worst nesting depth.

Also (manual ch. 15, IME/IE cautions): when masking sources, clear **IME before clearing IE bits**; otherwise an interrupt slipping between the two writes causes an interrupt-check mismatch (lost or spurious IntrWait wake).

Nesting skeleton (extension of §3.5 — order matters):

```asm
    .section .iwram, "ax", %progbits
    .align 2
    .arm
    .global irq_handler
irq_handler:                     @ ARM state; BIOS stacked r0-r3,r12,lr_irq
    push  {r4-r11, lr}           @ keep lr (0x138) + callee-saved regs
    mrs   r4, spsr               @ (1) save SPSR_irq before nesting is possible
    mrs   r5, cpsr               @     IRQ mode, I=1 here
    orr   r6, r5, #0x1F          @ System mode, still IRQ-masked
    msr   cpsr_c, r6             @ (2) SP is now SP_usr
    ldr   r0, =0x04000200
    ldrh  r1, [r0, #2]           @ IF
    strh  r1, [r0, #2]           @ (3) ack; also OR into [0x03007FF8] if using IntrWait
    bic   r6, r6, #0x80          @ (4) clear I: nested IRQs accepted (IME is 1)
    msr   cpsr_c, r6
    @ ... service the interrupt(s) on the user stack (BL allowed) ...
    orr   r6, r6, #0x80          @ (5) mask IRQs before teardown
    msr   cpsr_c, r6
    msr   cpsr_c, r5             @ back to IRQ mode
    msr   spsr_cxsf, r4          @ restore SPSR_irq
    pop   {r4-r11, lr}
    bx    lr                     @ back to BIOS trampoline @0x138
```

---

## 4. BIOS system calls & ABI usage

The 16 KiB BIOS implements every `SWI` ("system call"); the manual (ch. 17) documents the **call operation** and defers the function list to the *AGB System Call Reference Manual* — the practical SWI table lives in `GBA_HARDWARE.md` §13.1. Register addresses and bitfields referenced below are documented there.

### 4.1 Calling convention (manual ch. 17.1)

| Item | Contract |
|---|---|
| Instruction | Thumb `swi 0xNN`; ARM `swi 0xNN0000` (the BIOS decodes only the comment's top 8 bits — `GBA_HARDWARE.md` §2.4) |
| Arguments | `r0-r3` (meaning per call, see SWI table) |
| Results | returned in `r0`, `r1`, `r3` where the call provides values |
| Preserved | `r2` (the monitor itself saves it) and `r4-r14` (each call preserves what it uses — treat `r0-r3` as clobbered) |
| Mode | `SWI` traps to Supervisor; the monitor then switches to **System mode** and executes the body on the **user stack** |
| IRQ state | CPSR.I / IME continue as before the call — a SWI is *not* an interrupt mask |

What the BIOS does around your call (manual ch. 17.1.1):

1. Saves `SPSR_svc`, `r11`, `r12`, `LR_svc` (4 words) on the SVC stack.
2. Switches to System mode (IRQ-disable state carried over).
3. Saves `r2` and `LR_usr` (2 words) on the **user stack**.
4. Runs the call, returns values in `r0`/`r1`/`r3`, restores the two stack frames.

Consequences worth budgeting for:

- Every SWI costs **16 B of SVC stack + 8 B of user stack** — SWIs use the same stack your C code runs on, so keep `SP_usr` sane (`$03007F00` initial).
- SWIs nest ("multiple calls", manual ch. 17.1.2): you may execute SWIs inside an IRQ handler, and IRQs may land inside a SWI. Each nesting level adds 4 words of SVC stack and pushes the `r2`/`LR_usr` saves on the user stack.
- Because an IRQ can interrupt a SWI, use IME (not SWIs) when you need real atomicity.

### 4.2 IntrWait / VBlankIntrWait semantics

The BIOS tracks handled interrupts in the **interrupt check flag** at `$03007FF8`:

- The IRQ handler must **acknowledge IF *and* OR the acknowledged bits into `$03007FF8`** — otherwise IntrWait never returns (the classic hang).
- `IntrWait` (SWI 04h): `r0` = flag handling, `r1` = IF bit mask to wait for (bit numbers of IF).
  - `r0 = 1`: discard previously flagged bits, then wait for a **new** matching interrupt. `VBlankIntrWait` (SWI 05h) is `IntrWait(1, VBlank)` — it synchronizes to the *next* VBlank.
  - `r0 = 0`: if the requested bits are already flagged, return immediately without halting — use it when the event may already have happened and must not be missed.
- Both SWIs force `IME = 1` and halt the CPU until the flag matches. The wake propagates only if the corresponding **IE** bits are enabled — mask the source and the wait hangs forever.
- IntrWait returns no status; when waiting on a peripheral that may never answer (link/serial, §9), add your own timeout in a timer IRQ.

```c
/* handler fragment (see §3.5/§3.6) */
u16 f = REG_IF;
REG_IF = f;                     /* ack */
*(vu16*)0x03007FF8 |= f;        /* feed the BIOS flag - REQUIRED */

/* main loop style A (§3.1) */
while (1) { VBlankIntrWait(); update(); draw(); }
```

| Pitfall | Result |
|---|---|
| Handler acks IF but never touches `$03007FF8` | IntrWait/VBlankIntrWait hang forever |
| IE bit of the awaited source masked | same hang (halt wakes, the flag never updates) |
| `r0` = 0 vs 1 confusion | 0 may return without waiting; 1 always waits for a fresh event |
| SWI number ≥ `2Bh` | crash (jumps to garbage) |
| Heavy IRQ work on the 160 B IRQ stack | stack overflow / random corruption (§3.6) |
| `CpuSet`/`CpuFastSet` source touching BIOS | silently does nothing |

### 4.3 Return & error caveats (manual-backed)

- **`SoftReset` (00h)**: clears `$03007E00-$03007FFF`, re-initializes the three stacks, then jumps per the flag at `$03007FFA` — `0` → `$08000000` (cart), non-zero → `$02000000` (multiboot), both ARM state.
- **`RegisterRamReset` (01h)**: leaves `DISPCNT = 0x0080` (forced blank) and never clears `$03007E00-$03007FFF` — re-enable the display yourself.
- **`GetBiosChecksum` (0Dh)** returns `0xBAAE187F` on retail GBA/SP BIOS — the cheap BIOS-presence check for emulators/flashcarts.
- Decompression SWIs: VRAM variants (`12h`, `15h`, `17h`) write 16-bit and require 4-byte-aligned sources; `LZ77UnCompVram` rejects displacement-0 streams; `CpuSet`'s r2 count is in **units**, `CpuFastSet`'s in words (rounded up to multiples of 8).
- Fixed-point conventions: `Div`/`Sqrt` are integer; `ArcTan`/`ArcTan2`/`BgAffineSet`/`ObjAffineSet` use the formats in the SWI table (`GBA_HARDWARE.md` §13.1).

---

## 5. Graphics programming

### 5.1 Safe write rules (recap)

| Target | When | How |
|---|---|---|
| Palette (`$05000000`) | VBlank / HBlank / forced blank | 16-bit stores (`STRH`) or `CpuSet` 16-bit; **never 8-bit** (duplicates byte into both halves) |
| OAM (`$07000000`) | VBlank (or HBlank with DISPCNT.5) | 16/32-bit; prefer DMA3 from shadow buffer |
| VRAM (`$06000000`) | VBlank / HBlank / forced blank | 16/32-bit; to VRAM use `CpuSet` 16-bit or `SWI 12h` LZ77 (byte-writes SWI 11h are for RAM) |
| I/O regs | any time | 16-bit; some are write-only (`MOSAIC`, `BGxHOFS`, DMA addresses) |

Mid-frame writes "succeed" on hardware (contention adds a cycle) but produce tearing — treat blanking periods as the contract.

### 5.2 Uploads with CpuSet / CpuFastSet

```c
/* Copy 1024 bytes (256 halfwords) of tile data to char block 1.
   CpuSet r2 = count | fill(bit24) | size32(bit26) — count in units, not bytes. */
CpuSet(src_tiles, (void*)0x06004000, 256);              /* 16-bit copy, 256 halfwords */

/* Fill 4 KiB of a screen block with one map entry (fill = bit24) */
CpuSet(&entry, (void*)0x0600E000, 0x01000000 | 2048);   /* 16-bit fill, 2048 halfwords */
```

- `CpuSet` (SWI 0Bh): r2 = `count | fill(bit24) | size32(bit26)`; count is in **units** (halfwords/words), not bytes.
- `CpuFastSet` (SWI 0Ch): 32-byte blocks (count = words, multiple of 8; GBA rounds up), always 32-bit — fastest for large copies **but writes 32-bit units → fine for VRAM** (VRAM accepts 32-bit).
- Decompress straight into place: `SWI 11h` (RAM dest, byte writes), `SWI 12h` (VRAM dest, 16-bit writes — displacement-0 LZ77 streams unsupported), `SWI 14h/15h` RLE, `SWI 13h` Huffman (formats: `GBA_HARDWARE.md` §13.1).

### 5.3 Sprite (OBJ) construction

OAM entry layout per sprite (`u16 attr0, attr1, attr2, fill`):

```c
#define ATTR0(y, shape, mode, bpp4, disable) \
    ((y) | ((disable) << 9) | ((mode) << 10) | ((bpp4) << 13) | ((shape) << 14))
#define ATTR1(x, size, affine, flip_h, flip_v) \
    ((x) | ((affine) ? ((affine) << 9) : (((flip_h) << 12) | ((flip_v) << 13))) | ((size) << 14))
#define ATTR2(tile, prio, pal)  ((tile) | ((prio) << 10) | ((pal) << 12))

/* 16x16 sprite, tile base 8, palette 3, priority 1 */
oam_shadow[0].attr0 = ATTR0(40, SHAPE_SQUARE, MODE_NORMAL, 0, 0);
oam_shadow[0].attr1 = ATTR1(60, SIZE_16, 0, 0, 0);
oam_shadow[0].attr2 = ATTR2(8, 1, 3);
/* hide a slot without reordering: set disable (attr0 bit9, rotation off) */
oam_shadow[1].attr0 = ATTR0(0, 0, 0, 0, 1);
```

**1D mapping math** (DISPCNT.6=1, the usual choice — see hardware doc §6.2):

```
tile_index = base + row * (width/8) + col                 (4bpp)
tile_index = base + 2 * (row * (width/8) + col)           (8bpp, cells are 2 units)
```

2D mapping instead uses `base + row*32 + col` (×2 step for 8bpp) — pick one and convert your sheets accordingly (extraction tools default to 1D).

**Affine sprites**: select a group index (attr1 bits 13-9) and fill PA..PD at `0x07000006 + group*32 + {0,8,16,24}` — or use `SWI 0Fh ObjAffineSet` (r0 = array of `sx, sy, angle`, r1 = &PA, r2 = count, r3 = 2 for packed / 8 for OAM stride). Set attr0 bit 8; double-size (bit 9) if rotation may exceed the field.

**Priority pitfall**: OBJ priority is compared *per sprite* against BG priority; a lower-index sprite with a "better" (numerically lower) BG priority than a later sprite produces layering bugs — keep sprite priorities monotonic with OAM order.

### 5.4 Affine BG setup (SWI 0Eh BgAffineSet)

```c
struct BgAffineSrc { s32 x0, y0; s16 x1, y1; s16 sx, sy; u16 theta; }; /* source  */
struct BgAffineDst { s16 pa, pb, pc, pd; s32 x, y; };                   /* registers */
/* x0,y0 = center of rotation in bitmap space; x1,y1 = screen focus (120,80);
   sx,sy = scale (0x100 = 1.0); theta = angle in 8.8 fixed-point (0x10000 = 360°) */
BgAffineSet(&src, &dst, 1);
REG_BG2PA = dst.pa; /* ... PB, PC, PD ... */
REG_BG2X = dst.x;   /* 28-bit reference point */
```

Text-layer scrolling remains `REG_BGxHOFS/VOFS` (9-bit, wraps). Affine/bitmap layers scroll/rotate **only** via the reference point registers.

### 5.5 Page flipping (mode 4)

```c
/* draw into hidden page (mode 4 = 8-bit palette indices) */
u8* back = (u8*)((REG_DISPCNT & 0x10) ? 0x06000000 : 0x0600A000);
back[y*240 + x] = palette_index;                /* value = BG palette entry 0-255 */
/* in VBlank: */
REG_DISPCNT ^= 0x10;                            /* flip bit 4 */
```

Mode 4 stores **8-bit palette indices** (page = 38,400 B); color comes from BG palette RAM at `$05000000`. Mode 3/5 store 15-bit pixels directly.

### 5.6 Effects cheat-sheet

| Effect | Registers |
|---|---|
| Fade to white/black | `BLDCNT` = target layers + mode 2 (or 3) in bits 7-6, ramp `BLDY` 0→16 over N frames |
| Alpha blend (water, glass) | `BLDCNT` mode 1 + 1st/2nd target bits, `BLDALPHA` EVA/EVB; semi-transparent OBJs (attr0 mode 1) blend automatically |
| Window split (HUD fixed, world scrolls) | `WIN0H/V` + `WININ/WINOUT` layer bits, DISPCNT bits 13-15 |
| Mosaic (hit flash, transitions) | `MOSAIC` sizes + per-layer/attr enable |
| Per-line split | HBlank IRQ writing `BGxHOFS` or affine regs (§3.4) |

---

## 6. Sprite sheet & asset extraction from ROMs

### 6.1 Where assets live at runtime

| Data | Location |
|---|---|
| Text BG tiles | `$06000000 + charbase(0-3)·0x4000` (16 KiB char blocks); 4bpp 32 B/tile, 8bpp 64 B/tile |
| Text BG maps | `$06000000 + screenbase(0-31)·0x800` (2 KiB screen blocks) |
| Affine BG tiles/maps | same shared 64 KiB; maps 1 byte/entry, tiles always 8bpp |
| OBJ tiles (modes 0-2) | `$06010000-$06017FFF` (32 KiB → 1024 4bpp / 512 8bpp tiles) |
| OBJ tiles (modes 3-5) | `$06014000-$06017FFF` (16 KiB; valid tile numbers 512-1023) |
| BG palette | `$05000000-$050001FF` (16×16 or 1×256 colors) |
| OBJ palette | `$05000200-$050003FF` |
| Sprite placement/animation | OAM (shadow in RAM): attr0/1/2 per frame; animation = script varying attr2 tile numbers + attr1 X/Y |
| Framebuffers (modes 3-5) | `$06000000` (+`$0600A000` page 1) |

### 6.2 Pixel formats

**4bpp tile (32 B = 8 rows × 4 B)** — two pixels per byte, **low nibble = left pixel**:

```
row0: [px1|px0][px3|px2][px5|px4][px7|px6]   ← byte0: bits3-0 = px0
...
row7: same layout, bytes 28-31
pixel value 0 = transparent (per palette)
```

**8bpp tile (64 B)** — one byte per pixel, row-major, value = palette index (0 transparent).

**15-bit color** (`0bbbbbgggggrrrrr`): convert to RGB888 with `c*255/31` (or the hardware-friendlier `c*8 + c/4` scaling used by many tools).

### 6.3 Extraction workflows

**A. From a running ROM (most reliable — reflects actual VRAM packing):**

1. Pause in mGBA at a point where the sheet is loaded (title screen / level start).
2. Dump memory: VRAM (96 KiB), palette RAM (1 KiB), OAM (1 KiB) — mGBA memory viewer / save-state tools / `mgba` scripting can script this.
3. Decode: slice VRAM into 32-byte (4bpp) or 64-byte (8bpp) tiles using the mode's layout (char blocks for BGs; 1D/2D grid for OBJ per DISPCNT.6).
4. Recolor with the dumped palette; reassemble tiles in OAM order (or map order) into a PNG. Tools: **gbagfx** (devkitPro) for tile/map ⇄ PNG, **TILEMAP Studio** (map editing), **Usenti** (paletted bitmap editor aimed at GBA), or a short Python script with Pillow.
5. Frame data: dump OAM across animation frames → per-frame (tile, x, y, size) tuples = sprite sheet metadata.

**B. From the ROM file (no emulator):**

1. **Find compressed blobs**: scan for 4-byte-aligned words whose bits 4-7 ∈ {1,2,3,8} (signatures `0x10`, `0x24/0x28`, `0x30`, `0x81/0x82`) with a plausible decompressed size in bits 8-31 (e.g. multiples of 32 for tile data, 76,800 for mode-3 bitmaps). Validate by actually decompressing (implement the BIOS algorithms — GBATEK gives the exact formats; or use community `gbalzss`-style tools).
2. **Find copy sites**: scan ARM/Thumb code for `SWI 0x0B/0x0C/0x11/0x12/0x14` and their literal arguments — the source pointers and counts tell you asset addresses and sizes. DMA3 setups (literals `0x040000D4`, counts) reveal bulk copies.
3. **Find pointer tables**: arrays of aligned words inside ROM pointing back into ROM (often `&tiles, &map, &pal` triplets per level/sheet) — the standard asset directory idiom.
4. Convert with gbagfx / custom decoders; cross-check tile indices against nametables (map entries reference the same char block base).

**C. Decompression signatures quick table** (also in `GBA_HARDWARE.md` §13.1):

| First byte | Format | Notes |
|---|---|---|
| `0x10` | LZ77 | 3-byte size follows; flag byte + 8 blocks (literal / 12-bit disp + len+3) |
| `0x24` / `0x28` | Huffman (4/8-bit units) | tree size byte + tree + 32-bit-aligned bitstream |
| `0x30` | RLE | flag byte: bit7 compressed, bits6-0 length (N or N-3) |
| `0x81` / `0x82` | Diff filter (8/16-bit) | delta-encoded, often pre-compressed with the above |

### 6.4 Music & sound-effect assets

- **PSG music** = register write streams (driver data: duty/envelope/frequency tables for `$04000060-$0400007D`). Extracting *notes* requires understanding the driver (§7.4).
- **PCM samples** = raw **8-bit signed** blocks (0x00 = silence) referenced by (pointer, length[, loop point]) tables — find them by locating FIFO DMA source setup (DMA1/2 SAD literals) and the pointer tables feeding it.
- Wave RAM data (ch3 instruments) = 16-byte 4-bit patterns, sometimes stored filtered via SWI 16h/18h (Diff filters).

---

## 7. Audio programming

### 7.1 PSG bring-up (beep)

```c
REG_SOUNDCNT_X = 0x80;                     /* master enable FIRST (else regs ignore writes) */
REG_SOUNDCNT_L = 0xFF77;                   /* all PSG ch → L+R, master vol 7/7 */
REG_SOUNDCNT_H = 0x0002;                   /* PSG output ratio 100% */
/* channel 1: 440 Hz → n = 2048 - 131072/440 ≈ 1750 */
REG_SOUND1CNT_H = 0xF000 | (2 << 6) | 0x00;      /* vol 15, envelope off (steps=0), duty 50% */
REG_SOUND1CNT_X = 0x8000 | 1750;                 /* trigger + frequency */
```

Channel recipes (envelopes, sweep for ch1 pitch bends, ch3 custom waveforms via `WAVE_RAM` + `SOUND3CNT_L` bank/dimension bits, ch4 noise via `SOUND4CNT_H` shift/divisor) follow the CGB register semantics documented in `GBA_HARDWARE.md` §7.1.

### 7.2 Direct Sound (PCM) recipe

```c
/* 1. sample clock reload (prescaler 1) — do NOT start the timer yet */
REG_TM0CNT_L = 65536 - (16777216 / sample_rate);   /* e.g. 16384 Hz → 0xFC00 */

/* 2. mixer: channel A, both sides, full volume, timer 0, reset FIFOs */
REG_SOUNDCNT_H = 0x330E | 0x8800;   /* enables+ratio+timer0, pulse FIFO reset bits */
REG_SOUNDCNT_H = 0x330E;            /* drop resets */

/* 3. prime FIFO_A with silence (8 words) */
volatile u32* fifo = (u32*)0x040000A0;
for (int i = 0; i < 8; i++) *fifo = 0;           /* 0x00 = silence (signed) */

/* 4. DMA1 → FIFO_A: repeat, 32-bit, special timing (FIFO request), src inc, dst fixed */
REG_DMA1SAD = (u32)sample_data;
REG_DMA1DAD = 0x040000A0;
REG_DMA1CNT_L = 0;                                 /* ignored in FIFO mode */
REG_DMA1CNT_H = DMA_ENABLE | DMA_REPEAT | DMA_32 | DMA_AT_SPECIAL | DMA_DST_FIX | DMA_SRC_INC;
/*  = 0xB640 */

/* 5. start the sample clock LAST */
REG_TM0CNT_H = 0x0080;                             /* enable, no IRQ, prescaler /1 */
```

Execution model (hardware doc §7.3): each TM0 overflow pops one sample from FIFO_A; when ≤ 4 words remain the FIFO requests DMA1, which streams 16 bytes (16 samples) with the word count ignored. Repeat this for B on DMA2 (SOUNDCNT_H d14 = timer select for B). Start the timer **last**.

Mixing: PSG music + one PCM channel for SFX (or PSG SFX + PCM music); SOUNDCNT_L volume/pan for PSG, SOUNDCNT_H 50%/100% FIFO levels for balance. Keep higher-priority DMAs (HBlank/OAM) shorter than the FIFO headroom (0.5 ms at 16 kHz).

### 7.3 Sound driver landscape (music engines)

| Engine | Type | Notes |
|---|---|---|
| **BIOS sound driver** (SWI 1Ah-1Eh, 28h-2Ah) | PSG + (limited) PCM | Provided by BIOS (`SoundDriverInit/Main/VSync`, `MidiKey2Freq`); used by some early/low-budget titles; `SoundDriverVSyncOff/On` detach it from VBlank |
| **m4a / "Sappy"** (Nintendo's engine) | PSG sequences + PCM samples | The dominant commercial engine (Advance Wars, Fire Emblem, Harvest Moon and many more); ROM-resident driver + song/voice tables; rippable with community tools; driver identified by its characteristic sound-driver object and calls into `$04000060+` |
| **Maxmod** (devkitPro) | MOD/XM/S3M/IT → PSG+PCM | `mmutil` converts tracker modules; well documented for homebrew |
| **GBT Player** | DMG PSG only | Tracker format on the 4 PSG channels ≈ 0% CPU |
| **Apex Audio, Krawall, Pimpmobile** | tracker → PCM/PSG | See gbadev.net/resources → Libraries |

### 7.4 Reverse-engineering a game's audio

1. **Locate the driver**: watch writes to `$04000060-$040000A7` (mGBA I/O breakpoint). The code doing bulk stores/`STRH` sequences is the driver; it usually sits in IWRAM (hot) with tables in ROM.
2. **Find the scheduler**: look for timer setup (TM0/TM1 reloads near sound init) and IRQ usage (driver tick on VBlank/timer IRQ).
3. **Song data**: pointer tables of streams referencing sound registers or an internal "voice" abstraction; note sequences are compact event lists (note on/off, instrument, tempo) — confirm by correlating ROM bytes with register writes in the debugger.
4. **Samples**: DMA1/2 SAD sources → sample regions; lengths/loop points live in voice headers (pointer + length + loop-start pairs are greppable). Samples are raw **signed 8-bit PCM**; some drivers pre-filter with SWI 16h/18h (Diff) or pack their own ADPCM — verify by comparing a dumped voice with the DAC output.
5. **SFX vs music priority**: typically the driver has channel/pool allocation — SFX steal PSG channels or FIFO time; identify by which events trigger during gameplay sounds.

---

## 8. Input handling

### 8.1 Key status & edge detection

`KEYINPUT` (`$04000130`) is **active-low** — 0 = pressed, unused bits 10-15 read 1 (manual ch. 14.1):

| Bit | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 |
|---|---|---|---|---|---|---|---|---|---|---|
| Key | A | B | Select | Start | Right | Left | Up | Down | R | L |

```c
static u16 keys_prev;
u16 keys = ~REG_KEYINPUT;            /* active-low → active-high */
u16 pressed  =  keys & ~keys_prev;   /* edges (newly pressed) */
u16 released = ~keys &  keys_prev;
keys_prev = keys;
if (pressed & KEY_A)  { /* jump */ }
if (keys & KEY_RIGHT) { /* hold-to-move */ }
```

- Read once per frame (in VBlank/main loop), not in IRQ — keeps edge semantics deterministic.

### 8.2 Keypad interrupts (KEYCNT, manual ch. 14.2)

| Register | Address | Bits |
|---|---|---|
| KEYCNT | `$04000132` | 9-0: key select (same bit positions as KEYINPUT); 14: IRQ enable; 15: condition |

Condition flag (bit 15, manual ch. 14.2.1):

- **0 = logical addition (OR)**: interrupt request when *any* of the selected keys is pressed.
- **1 = logical multiplication (AND)**: interrupt request only when *all* selected keys are pressed simultaneously.

Usage notes:

- Wire IE bit 12 (+ IME) and acknowledge IF; the request fires when the selected condition becomes true (press edge). Enable it only while needed and re-arm after handling.
- Primary use is wake-from-idle (Halt, and key wake from Stop — §10, e.g. "START to resume"); gameplay input stays polled (cheaper and edge-clean).
- KEYCNT reuses the KEYINPUT bit positions, so select masks can be built from the same `KEY_*` constants (e.g. `KEY_START | KEY_SELECT` + AND condition = chord detection).

---

## 9. Communication functions (manual ch. 13)

Five functions share the 6-pin expansion port; register bitfields are in `GBA_HARDWARE.md` §12. Practical usage per mode (manual ch. 13):

### 9.1 Mode selection & shared rules

| RCNT d15-14 | SIOCNT d13-12 | Mode | Typical use |
|---|---|---|---|
| 00/01 | 00 | 8-bit normal serial | simple 2-unit exchange |
| 00/01 | 01 | 32-bit normal serial | 2-unit exchange |
| 00/01 | 10 | 16-bit multi-player | up to 4 GBAs, special cable |
| 00/01 | 11 | UART | high-speed link, optional FIFOs |
| 10 | — | general-purpose I/O | bit-banged protocols, wake lines |
| 11 | — | JOY Bus | GameCube (DOL) host link |

Rules the manual insists on:

- Change **only the mode bits first**; never start a transfer at the same instant the mode changes.
- Setting separate bit fields of one register from C can be merged by the compiler — use `volatile` accesses (the manual shows this exact hazard).
- If a transfer never completes (no SIO IRQ) or errors persist after retries, switch to another communication mode and back — this resets the communication circuit.
- Always design for **unexpected data** (unsupported peripheral, mismatched software, wrong mode, wrong cable): validate every packet and allow cancellation by key — bad input must never lock up the game or corrupt saves.

### 9.2 8/32-bit normal serial

- Wiring: master (internal clock) outputs the shift clock on SC; slave takes the external clock. Data leaves SO MSB-first on falling clock edges and enters SI on rising edges; transfers send and receive simultaneously.
- Data in `SIODATA8` (`$0400012A`; upper 8 bits unused in 8-bit mode) or `SIODATA32` (`$04000120/$04000122`). Write the data, set `SIOCNT` d7 (start); on completion d7 auto-clears and the received word replaces the data register (optional IRQ: d14).
- Select master/slave (d0) and speed (d1: 256 kHz / 2 MHz) **before** setting start. With the AGB Game Link cable **only 256 kHz works** — 2 MHz is for cableless peripherals only.
- d3/d2 are the transfer-enable handshake pins (SO output / SI input) and are valid only **before** the transfer starts (during transfer d2 reflects the received data bit).
- 8-bit mode is protocol-compatible with DMG/CGB but the port is 3.3 V: **DMG/MGB/CGB units, their link cables and their peripherals (pocket printer etc.) must not be connected** (voltage difference — no communication, risk of damage).

Flow: select mode → clock source/speed → write data register → set start → wait SIO IRQ (IE bit 7) or poll d7 → read data register.

### 9.3 16-bit multi-player (up to 4 units)

- Requires the special multi-player cable. Every unit's SI is pulled down through the cable: the unit reading **SI = LO becomes master**; SD reads HI once all connected units are in multi-player mode — check this "all ready" state before starting.
- Master sets `SIOCNT` d7 (start); `SIOMULTI0-3` (`$04000120-0126`) initialize to `0xFFFF`. The master's `SIOMLT_SEND` (`$0400012A`) word lands in **SIOMULTI0 of every unit**; each slave's reply lands in SIOMULTI1-3 in connection order. Unconnected slots stay `0xFFFF`.
- SIOCNT: d1-0 baud (9600/38400/57600/115200 bps), d2 SI level (LO = master), d3 SD level (all-units-ready), d5-4 own ID after the transfer (00 master, 01-11 = first to third slave), d6 error flag, d7 start (master) / busy (slave), d14 IRQ on completion.
- The error flag (d6) sets when the chain is broken (previous slave missing — SI not LO during the master's SYNC) or the stop bit is wrong. The transfer still completes and stores **invalid data** — always check d6 and the ID codes before trusting SIOMULTI0-3.
- Timing caution (manual): interrupt timing varies per unit — leave at least the minimum send interval **+ 600 clocks** between sends, paced by a timer, not loop counts.

### 9.4 UART

- 7/8-bit words (`SIOCNT` d7), optional even/odd parity (d9/d3), optional CTS flow control (d2: send only while the SC input is LO), fixed 1-bit stop; data in `SIODATA8` (lower 8 bits).
- Optional 4-byte TX and RX FIFOs (d8). Enter UART mode with FIFO **disabled** first; disabling the FIFO resets the FIFO sequencer (the manual's re-init trick). The first byte written goes straight to the shift register; with FIFOs the IRQ conditions become "send FIFO empty" / "receive FIFO full".
- Status/flags: d4 send-data flag (1 = full), d5 receive-data flag (**0 = data present, 1 = empty** — manual convention), d6 error flag. Errors: **framing** (stop bit wrong), **parity**, **overrun** (next reception completed while the old byte was unread / RX FIFO full). Reading SIOCNT clears the error flag, and an errored byte is *not* latched into the data register.
- IRQs (d14): without FIFO on transfer end or error; with FIFO on error, send FIFO empty, or receive FIFO full. Clear d11/d10 (RX/TX enable) before leaving UART mode.

### 9.5 General-purpose I/O & JOY Bus

**GPIO** (RCNT d15-14 = 10): SI/SO/SC/SD become pull-up GPIO — d7-4 direction (0 = input, 1 = output), d3-0 pin data, d8 = IRQ on falling edge of SI. The manual requires **SI to stay an input** (driving it can damage connected equipment). The right tool for custom bit-banged protocols and external wake lines.

**JOY Bus** (RCNT = 11): the host (GameCube/DOL) drives the link — SI in, SO out, SD/SC driven LO. Byte-wise, MSB first, four commands:

| Command | Meaning | Reply / effect |
|---|---|---|
| `FFh` | Device reset | JOYCNT d0 set; reply = type `0400h` + status byte |
| `00h` | Type/status request | 2-byte type `0400h` + 1-byte JOYSTAT |
| `15h` | AGB data write | 4 bytes → `JOY_RECV` (`$04000150/$04000152`), JOYCNT d1 set, status byte returned |
| `14h` | AGB data read | 4 bytes from `JOY_TRANS` (`$04000154/$04000156`) + status, JOYCNT d2 set |

- `JOYCNT` (`$04000140`): d0 device-reset received / d1 receive complete / d2 send complete (write 1 to clear each), d5 IRQ enable (fires on device reset).
- `JOYSTAT` (`$04000158`): d3 send-status (set on AGB write-data signal, cleared by a word read of JOY_RECV), d1 receive-status (set by a word write of JOY_TRANS, cleared on AGB read-data signal), d5-4 free for user flags.
- JOY Bus is also the debug/boot channel: the header carries a JOY Bus entry point at `0x0E0` (`GBA_HARDWARE.md` §14.1).

### 9.6 Cables & compatibility

- **AGB Game Link cable** for AGB-to-AGB normal serial (two connector sizes exist, keyed by the Game Pak shell).
- **DMG/MGB/CGB cables and peripherals are prohibited** in normal serial mode (different voltages) — no communication with 8-bit units at all.
- The multi-play cable wired for multi-player gives only **one-way** communication when used for normal serial (manual warning).
- Multi-player needs its dedicated cable; JOY Bus uses the GameCube connection; general-purpose mode is raw pins.

---

## 10. Power-down: stop & halt (manual ch. 16)

Two power-saving modes (register mechanics in `GBA_HARDWARE.md` §2.5):

| | Halt (SWI 02h) | Stop (SWI 03h) |
|---|---|---|
| CPU | paused (wait state) | paused |
| LCD / sound / timers / serial / keys | keep running normally | all stopped (system clock stopped) |
| RAM contents | maintained | maintained |
| Wake sources | **any** interrupt whose IE bit is set (IME not required) | Key, Cartridge and SIO **general-purpose** interrupts only (IE bits) |
| After wake | resumes immediately | brief wait until the system clock stabilizes |

Manual notes (ch. 16):

- **Turn the LCD display off before Stop** — the LCD controller stops with the screen state undefined otherwise. The sound circuit also stops and may pop: silence the channels first.
- Halt is the everyday idle tool — `IntrWait`/`VBlankIntrWait` halt internally; a bare `Halt()` between frames saves power while timers and audio keep running.
- Stop is for deep idle (attract mode, "press any key" sleep): program the wake source (KEYCNT §8.2 or Game Pak IRQ), turn the display off, then `SWI 03h`.

```c
/* deep idle: wake on any key press */
REG_IME = 0;
REG_IE  = IRQ_KEYPAD;
REG_KEYCNT = 0x43FF;        /* all 10 keys, IRQ enable, OR condition */
REG_IF  = 0xFFFF;
REG_IME = 1;
REG_DISPCNT = FORCED_BLANK; /* LCD off before Stop */
Stop();                     /* SWI 03h; Halt() = SWI 02h for light idle */
```

---

## 11. Timing pitfalls & debugging

### 11.1 Symptom → cause table

| Symptom | Likely cause |
|---|---|
| Frozen white screen at boot | BIOS lockup: bad logo bytes / complement check (run `gbafix`), or first instruction not ARM |
| Frozen/black screen, no boot animation | WAITCNT wrong for the cart, or ROM entry branch target wrong |
| Random garbage tiles/colors | VRAM/palette not cleared; wrong char base (BGxCNT bits 2-3) or screen base (bits 12-8); 8-bit writes to palette/VRAM (byte duplicated across halfword) |
| Sprites invisible | OBJ disabled in DISPCNT; OAM shadow never DMA'd (or DMA'd outside VBlank); attr0 bit 9 set (disable); wrong tile base in bitmap modes (must be 512-1023); 2D/1D mapping mismatch (tiles read from wrong rows) |
| Sprites vanish on busy lines | Per-line cycle budget exceeded (hardware doc §6.3) — reorder OAM, shrink sprites, or avoid rotating off-screen sprites |
| Crash on first IRQ | `$03007FFC` never set (BIOS jumps to 0), or Thumb address stored (bit0=1 → ARM decode garbage) |
| IRQ runs but game freezes in `VBlankIntrWait` | Handler didn't OR ack bits into `$03007FF8` |
| Stack corruption / random crashes later | IRQ stack (160 B) overflow — move heavy work to System mode + user stack |
| Torn frames / flickering updates | VRAM/OAM/palette written during visible area; move to VBlank or use page flip |
| DMA seems to do nothing / lockup | Enable bit set <2 clocks before register access; or enable cleared exactly at a repeat trigger (see safe-stop procedure, hardware doc §8) |
| Sound works in emulator, silent on hardware | SOUNDCNT_X (0x80) not set before PSG writes; FIFO DMA timing not "special"; timer not started |
| EEPROM saves fail only on hardware | WS2 not 8,8 (`WAITCNT`), or transfers done with `LDRH/STRH` instead of DMA3 |
| Values read from `$00000000` look like instructions | BIOS read-protection returning the prefetched opcode — expected |
| Works in emulator, glitches on hardware | Emulator tolerates mid-frame VRAM writes / wrong waitstates — enforce the access rules of §5.1 |

### 11.2 VBlank budget management

- Count cycles: OAM DMA3 (512 halfwords from EWRAM ≈ 3 cy/halfword + setup ≈ ~2k cy), palette DMA (512 halfwords ≈ ~1.5k cy), tile uploads via CpuFastSet (32 B/block ≈ ~10 cy/block → 32 KiB ≈ 10k cy) — comfortable within 83,776, but a *full* mode-4 framebuffer copy (38,400 B) plus map uploads can approach it; measure with timer snapshots (`TM2` free-running) if unsure.
- Never do decompression of large assets inside VBlank — decompress to EWRAM earlier, DMA the result during VBlank.

### 11.3 Emulator vs hardware notes

- mGBA models BIOS read protection and stricter IO behavior; no$gba is closer to odd hardware quirks (open bus, prefetch artifacts).
- Timing-sensitive games (audio pitch, HBlank splits) should be checked on hardware or with NanoBoyAdvance's accurate timing.
- `POSTFLG`/`HALTCNT` behavior differs slightly among emulators — power-save code paths are a common divergence point.

---

## 12. Disassembly & reverse-engineering workflow

### 12.1 Disassemblers

```sh
# Raw binary, GBA base, Thumb forced (most GBA code is Thumb):
arm-none-eabi-objdump -D -b binary -m armv4t --adjust-vma=0x08000000 \
    --disassembler-options=force-thumb game.gba > disasm_thumb.txt

# ARM view (crt0/header/IRQ stubs are ARM):
arm-none-eabi-objdump -D -b binary -m armv4t --adjust-vma=0x08000000 game.gba
```

- **Ghidra** (free): import as raw binary, language `ARM:LE:32:v4t`, base `0x08000000`; manually mark Thumb functions (set Thumb mode on the address). Excellent for renaming IO registers (define `0x04000000` etc. as peripherals) and script-based batch analysis.
- **radare2 / Cutter** (`-a arm -b 16` or arm-thumb mode), **IDA Free** (ARM/Thumb capable), **Capstone** (Python `CS_ARCH_ARM, CS_MODE_THUMB`) for scripted decoding.
- Keep the `.elf` (built with `-g`) around: `arm-none-eabi-objdump -d game.elf` gives symbols; `gdb add-symbol-file` / Ghidra "ELF with symbols" recovers names for your own builds. For commercial ROMs, community disassemblies exist (e.g. **pret/pokeruby** — full commented source of Pokémon Ruby/Sapphire — an exemplary GBA RE project).

### 12.2 ARM vs Thumb state — the central RE problem

- ARM: fixed 32-bit instructions on 4-byte alignment. Thumb: mostly 16-bit, but **32-bit instructions exist** with bit patterns `11101`, `11110`, `11111` (BL/BLX prefixes, STMIA/LDMIA with PC) — decoding a Thumb stream as ARM (or vice versa) yields plausible-looking garbage, so state must be tracked:
  - **`BX`/`BLX` targets**: bit0 = 1 → Thumb.
  - **Pointer tables**: odd addresses = Thumb functions, even = ARM.
  - **Function prologues**: Thumb `push {…}` encodings (`0xB5..`) vs ARM `stmfd sp!,{…}` (`0xE92D…`).
  - **Header entry** and BIOS-called code are ARM; almost everything else compiled by devkitARM is Thumb.
- Mode switches mid-function are rare; treat each `BX` as a boundary when splitting functions.

### 12.3 Finding key control points in a commercial ROM

| Target | How to find |
|---|---|
| Entry / crt0 | Header word at `0x000` = `B <addr>`; follow it; look for `WAITCNT` literal `0x4317` and stack setup (`0x03007F00/FA0/FE0` literals) |
| IRQ handler | **Watchpoint on write to `0x03007FFC`** (mGBA/no$gba) during boot → the storing code is init; the *stored address* is the dispatcher. Alternatively scan IWRAM after boot for a ROM pointer (bit0=0) |
| IntrWait users | References to `0x03007FF8` or `SWI 0x04/0x05` sites |
| BIOS usage | mGBA log of SWI numbers; `SWI 0x0D` returns `0xBAAE187F` (BIOS present) |
| Graphics driver | Writes to `0x04000000`/`0x04000050` (DISPCNT/BLDCNT) + OAM DMA patterns (`0x040000D4` + count `512`) |
| Sound driver | Writes into `0x04000060-0x040000A7` (§7.4) |
| Save code | Accesses to `0x0E000000` with the flash unlock literals (`0xAA`/`0x55` to `0x5555`/`0x2AAA`); ID strings `SRAM_V`/`FLASH`/`EEPROM_V` near `0xA0` |
| Asset blobs | Compression signatures (§6.3B), CpuSet/SWI argument literals, pointer-table mining |

### 12.4 Watchpoints & dumps — practical loop

1. mGBA: set write-watch on `0x03007FFC`, `0x04000000`, `0x04000060`… → map subsystems.
2. Break at interesting call sites; inspect `r0-r3` (BIOS args/results).
3. Dump VRAM/OAM/CGRAM at a paused frame → reconstruct sheets (§6.3).
4. Cross-reference register writes with GBATEK bit tables (`GBA_HARDWARE.md` §4-§9) to decode driver behavior.
5. Annotate in Ghidra; re-derive struct layouts from repeated offset patterns (`[r0,#0x14]` = voice X, etc.).

---

## 13. Game-logic architecture notes

- **Fixed timestep**: advance logic once per VBlank (59.727 Hz) — never per-loop-iteration. Keep a `u16` frame counter (wraps at 65,536 ≈ 18 min — fine for timings; use 32-bit for session clocks).
- **Entity pools**: fixed-size struct arrays with generation/alive flags (GBA has no heap worth the fragmentation); iterate linearly — 128 sprites maps naturally to 128 OAM slots; decouple logical entities from sprite slots with an allocation pass each frame (sort by priority, respect the 128/line budget).
- **State machines**: explicit `enum state` + `switch` per entity/screen; GBA games conventionally run: boot → title → mode select → gameplay → results, with VBlank-driven transitions.
- **RNG**: small LCGs are standard, e.g. `seed = seed * 0x41C64E6D + 0x3039` (16/32-bit) or `seed = seed*1103515245 + 12345`; seed from `REG_TM0CNT_L` free-running timer or serial noise. Keep it in IWRAM for speed.
- **Save abstraction**: detect type once (ID strings §6.3/`GBA_HARDWARE.md` §14.2 → SRAM/Flash64/Flash128/EEPROM512/EEPROM8K), then expose `save_read(offset, buf, len)` / `save_write(...)`. Internals: SRAM = byte copy; Flash = unlock + sector erase + byte program + verify/retry, bank switch for 128 KiB; EEPROM = DMA3 bitstreams (6/14-bit addresses). Cache save data in RAM and flush on menu/quit to limit write cycles (flash ≈ 10k-30k erase cycles/sector).
- **Asset streaming**: decompress during loading screens (forced blank or static screen); stage data in EWRAM; VBlank only moves finished blocks into VRAM/OAM/palette.
- **Hot code**: copy time-critical routines (IRQ handler, audio mixer, decompression inner loops) to IWRAM (1-cycle) — the classic GBA optimization; mind the 32 KiB IWRAM budget (stacks + BIOS area take ~0x100).

---

## References

- Nintendo — *AGB Programming Manual, Version 1.1* (April 2, 2001), D.C.N. AGB-06-0001-002B4 — local OCR extract `DEV_TEMP/ocr/GBA_Programming_Manual_v1.1.txt` (171 pages; source PDF/EPUB in `Original eBooks`). Chapters used here: 3.3 Game Pak memory wait control (pp. 21-24), 5-6 image/rendering (pp. 29-72), 10 sound (pp. 84-105), 12 DMA transfer (pp. 108-124), 13 communication functions (pp. 125-154), 14 key input (pp. 155-156), 15 interrupt control (pp. 157-162), 16 power-down functions (pp. 163-164), 17 AGB system calls (pp. 165-169), 18 ROM registration data (pp. 170-171).
- GBATEK — problemkaputt.de/gbatek.htm: exact register bitfields, BIOS SWI reference, DMA/EEPROM/flash protocols, boot details (used throughout).
- gbadev — gbadev.net/resources: toolchain (devkitARM, gba-toolchain), libraries (libtonc, maxmod, agbabi, GBT Player), emulators (mGBA, no$gba), RE links (pret/pokeruby, gba_bios disassembly), asset tools (Usenti, gbagfx).
- Tonc — gbadev.net/tonc (original: coranac.com/tonc): idiomatic GBA programming patterns (IRQ, OAM, affine, waitstates).
- mGBA documentation/source — debugger, GDB stub, savedata behavior (mgba.io, github.com/mgba-emu/mgba).
- The Audio Advance — belogic.com/gba: sound hardware test ROMs and register behavior.
- Companion local docs: `GBA_HARDWARE.md` (register-level reference), `GB_HARDWARE.md`, `GBC_HARDWARE.md`.
