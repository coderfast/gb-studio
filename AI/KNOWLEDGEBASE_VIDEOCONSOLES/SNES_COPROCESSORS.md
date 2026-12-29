# SNES_COPROCESSORS.md — Super Nintendo (SNES/SFC): SA-1, Super FX (GSU) and DSP-1 reference

> Programming and debugging reference for the three coprocessors documented in the official
> **Nintendo "SNES Development Manual Book II"** (1993-1995): the **SA-1** (Super Accelerator,
> Book II §1), the **Super FX / GSU** (Book II §2) and the **DSP-1** (Book II §3).
> Register maps, bit fields, command sets, cycle counts and programming procedures are given
> at the level needed to write, debug and disassemble coprocessor code. Hex values, register
> names and opcodes were checked against the manual text and cross-verified with
> fullsnes (nocash) and the ares/bsnes emulation sources where the manual scan was illegible.
> Sibling documents: `SNES_HARDWARE.md`, `SNES_PROGRAMMING.md`, `SNES_INSTRUCTION_SETS.md`.

---

## 1. SA-1 (Super Accelerator)

The SA-1 is a coprocessor LSI installed in the game pak. It contains a second **65C816**
("SA-1 CPU") running at **10.74 MHz** (4x the normal Super NES CPU speed), plus hardware for
arithmetic, bitmap-to-character conversion, variable-length bit decompression, DMA and an
H/V timer. Together with the Super NES CPU it forms the **Super Accelerator System (SAS)**:
both MPUs run in parallel and share game pak ROM, BW-RAM and SA-1 I-RAM with automatic
bus-collision control (Book II §1-1, §1-2).

### 1.1 Features (Book II §1-1)

| Feature | Detail |
|---|---|
| CPU core | 16-bit **65C816**, same instruction set as the Super NES CPU; runs at **10.74 MHz** |
| Combined performance | ~5x a stock Super NES (both MPUs in parallel) |
| Internal RAM (I-RAM) | **2 KiB (16 Kbit)**, no-wait access at 10.74 MHz; usable as page-zero/stack or battery-backed storage |
| Memory capacity | up to **64 Mbit ROM** + **2 Mbit BW-RAM** (SRAM, battery-protectable) |
| Common memory map | both CPUs use the same mapping; subroutines can be shared |
| Arithmetic hardware | 16x16 multiply, 16/16 divide, cumulative sum Σ(16x16) → 40-bit (matrix/3D math) |
| Bitmap operations | virtual bitmap VRAM in RAM, converted to PPU character format by DMA |
| Variable-length bits | ROM read as 1-16 bit fields (barrel shifter) for compressed data |
| Custom DMA | ROM ↔ BW-RAM ↔ I-RAM transfers, with character conversion; independent of S-CPU DMA |
| Timer | H/V timer synchronized to the PPU (or 18-bit linear timer), with IRQ |
| Security | SA-1 sits between the S-CPU and ROM/RAM; SA-1 ROM differs from standard game pak ROM |

### 1.2 System configuration and bus image (Book II §1-1-2, §1-1-3)

- SA-1, game pak ROM and BW-RAM are on the game pak. BW-RAM and I-RAM can be battery-backed.
  BW-RAM is optional (systems without external RAM are possible).
- **SA-1 CPU** can access: game pak ROM, BW-RAM, I-RAM.
- **Super NES CPU** can access: game pak ROM, BW-RAM, I-RAM **and** PPU, WRAM, APU.
- If both MPUs access the same memory in the same slot, one is automatically excluded
  (collision control in the SA-1 internal controller). When both access the same device,
  the Super NES CPU has priority and the SA-1 CPU is held (see §1.5).

**Access speeds (Book II §1-2-2):**

| Memory | SA-1 CPU | Super NES CPU | Notes |
|---|---|---|---|
| Game pak ROM (only SA-1 accesses) | 10.74 MHz | (runs from WRAM) | 2-phase access when both use ROM: SA-1 5.37 MHz, S-CPU 2.68 MHz |
| Game pak ROM (both) | 5.37 MHz | 2.68 MHz | S-CPU **cannot** use 3.58 MHz fast mode in a SAS cartridge |
| BW-RAM (only SA-1) | 5.37 MHz | — | 2-phase sharing at 5.37 / 2.68 MHz |
| I-RAM | 10.74 MHz | any time | both CPUs may access all of I-RAM simultaneously |

### 1.3 Memory map (Book II §1-3)

Both CPUs share one map (banks `00H-3FH` and `80H-BFH` mirror each other). SA-1 registers live
in `**2200H-**23FFH` (write regs `22**H`, read regs `23**H`).

**Super MMC / Map Mode 22** (ROM > 32 Mbit; SA-1 emulates the Super MMC):

- Mask ROM is divided into **8 Mbit blocks** selectable into `0000H-FFFFH` of banks `C0H-CFH`,
  `D0H-DFH`, `E0H-EFH`, `F0H-FFH` via CXB/DXB/EXB/FXB (§1.4.5). The same block can appear in
  several windows.
- ROM in `CXH/DXH/EXH/FXH` is **image-projected** to `8000H-FFFFH` of banks `00H-1FH`,
  `20H-3FH`, `80H-9FH`, `A0H-BFH` in successive 32 KiB order (unlike Map Mode 21):
  `C0:0000-7FFF → 00:8000-FFFF`, `C0:8000-FFFF → 01:8000-FFFF`, `C1:0000-7FFF → 02:8000-FFFF`, ...
- Fixed alternative: the first 8 Mbit of ROM can be projected linearly to banks `00H-1FH`,
  the second to `20H-3FH`, etc.
- **BW-RAM** is assigned at bank `40H:0000H` up (16K RAM: `40:0000-07FF`; 64K: `40:0000-1FFF`;
  256K: `40:0000-7FFF`; 1M: `40:0000-1FFFF`), and **image-projected** in 8 KiB (64 Kbit) blocks
  to `6000H-7FFFH` of banks `00H-3FH`/`80H-BFH` (BMAPS for the S-CPU, BMAP for the SA-1 CPU).
  The same image appears in both mirror halves.
- **Write protection** (BWPA) guards the BW-RAM area from `40:0000H` upward against writes
  even on CPU crash (§1.4.5, §1.11).
- **I-RAM pre-assignment**: `3000H-37FFH` in banks `00H-3FH`/`80H-BFH` for both CPUs;
  additionally `0000H-07FFH` in the same banks for the SA-1 CPU.
- **Vectors / ROM info**: put the Super NES CPU vectors and ROM-registered data at
  `00:7FB0H-00:7FFFH` (mapped to `FFB0-FFFF` in bank 00 at start-up).
- Super MMC control registers: `2200H-23FFH` of banks `00H-3FH`/`80H-BFH`.
- Super MMC caveats: no 3.58 MHz mode; max 64 Mbit ROM / 2 Mbit backup RAM; ROM windows
  `C0-FF` are identical for both CPUs (programs may run in different banks); backup-RAM
  projection to `6000-7FFF` is selectable per CPU.

### 1.4 Internal registers (Book II §1-4)

All addresses are `**xxxx` = banks `00H-3FH`/`80H-BFH`. 16-bit registers are low-byte first.

#### 1.4.1 Register summary

| Addr | Name | Write by | Size | Function |
|---|---|---|---|---|
| 2200H | CCNT | S-CPU | 8 | SA-1 CPU control (IRQ/NMI/RESB/RDYB + message SMEG) |
| 2201H | SIE | S-CPU | 8 | S-CPU interrupt enable (SA-1 IRQ, CHDMA IRQ) |
| 2202H | SIC | S-CPU | 8 | S-CPU interrupt clear (SA-1 IRQ, CHDMA IRQ) |
| 2203-04H | CRV | S-CPU | 16 | SA-1 CPU reset (start) vector |
| 2205-06H | CNV | S-CPU | 16 | SA-1 CPU NMI vector |
| 2207-08H | CIV | S-CPU | 16 | SA-1 CPU IRQ vector |
| 2209H | SCNT | SA-1 | 8 | Super NES CPU control (IRQ + vector switches + message CMEG) |
| 220AH | CIE | SA-1 | 8 | SA-1 CPU interrupt enable (S-CPU IRQ/NMI, timer IRQ, DMA IRQ) |
| 220BH | CIC | SA-1 | 8 | SA-1 CPU interrupt clear |
| 220C-0DH | SNV | SA-1 | 16 | Super NES CPU NMI vector |
| 220E-0FH | SIV | SA-1 | 16 | Super NES CPU IRQ vector |
| 2210H | TMC | SA-1 | 8 | H/V timer control (HV/linear select, H/V enable) |
| 2211H | CTR | SA-1 | 8 | Timer restart (any write resets the timer to 0) |
| 2212-13H | HCNT | SA-1 | 16 | H-count compare value / linear counter low 9 bits |
| 2214-15H | VCNT | SA-1 | 16 | V-count compare value / linear counter high 9 bits |
| 2220H | CXB | S-CPU | 8 | Super MMC bank C (8 Mbit ROM block select + image on/off) |
| 2221H | DXB | S-CPU | 8 | Super MMC bank D |
| 2222H | EXB | S-CPU | 8 | Super MMC bank E |
| 2223H | FXB | S-CPU | 8 | Super MMC bank F |
| 2224H | BMAPS | S-CPU | 8 | BW-RAM image for S-CPU at 6000-7FFF |
| 2225H | BMAP | SA-1 | 8 | BW-RAM image for SA-1 CPU at 6000-7FFF |
| 2226H | SBWE | S-CPU | 8 | S-CPU BW-RAM write enable (SWEN) |
| 2227H | CBWE | SA-1 | 8 | SA-1 CPU BW-RAM write enable (CWEN) |
| 2228H | BWPA | S-CPU | 8 | BW-RAM write-protected area size |
| 2229H | SIWP | S-CPU | 8 | I-RAM write enables (S-CPU view, 8x256-byte pages) |
| 222AH | CIWP | SA-1 | 8 | I-RAM write enables (SA-1 view, 8x256-byte pages) |
| 2230H | DCNT | SA-1 | 8 | DMA control (devices, mode, priority, enable) |
| 2231H | CDMA | Both | 8 | Character conversion DMA parameters |
| 2232-34H | SDA | Both | 24 | DMA source start address |
| 2235-37H | DDA | Both | 24 | DMA destination start address (write triggers DMA) |
| 2238-39H | DTC | SA-1 | 16 | DMA terminal counter (bytes, 1-65535) |
| 223FH | BBF | SA-1 | 8 | BW-RAM bitmap logical format (4/16 color) |
| 2240-4FH | BRF | SA-1* | 8x16 | Bitmap register file (pixel data for character conversion 2) |
| 2250H | MCNT | SA-1 | 8 | Arithmetic control (multiply/divide/cumulative) |
| 2251-52H | MA | SA-1 | 16 | Multiplicand / dividend (signed) |
| 2253-54H | MB | SA-1 | 16 | Multiplier / divisor (write 2254H starts the operation) |
| 2258H | VBD | SA-1 | 8 | Variable-length bit data length + read mode |
| 2259-5BH | VDA | SA-1 | 24 | Variable-length bit ROM start address (write 225BH starts) |
| 2300H | SFR | read by S-CPU | 8 | S-CPU flag read (IRQ/CHDMA flags, vector switches, CMEG) |
| 2301H | CFR | read by SA-1 | 8 | SA-1 CPU flag read (IRQ/NMI/timer/DMA flags, SMEG) |
| 2302-03H | HCR | read by SA-1 | 16 | H-count read (reading 2302H latches H+V) |
| 2304-05H | VCR | read by SA-1 | 16 | V-count read |
| 2306-0AH | MR | read by SA-1 | 40 | Arithmetic result (product / quotient+remainder / cumulative sum) |
| 230BH | OF | read by SA-1 | 8 | Arithmetic overflow flag (bit 7) |
| 230C-0DH | VDP | read by SA-1 | 16 | Variable-length data read port (barrel-shifted window) |
| 230EH | VC | read by S-CPU | 8 | SA-1 version code |

\* BRF may also be written by the S-CPU in character conversion 1 flows (Book II §1-6 sets
CDMA/SDA/DDA from the S-CPU).

#### 1.4.2 CPU control and interrupt registers

| Register | Bit 7 | 6 | 5 | 4 | 3 | 2 | 1 | 0 |
|---|---|---|---|---|---|---|---|---|
| CCNT (2200H, S-CPU→SA-1, init 20H) | SA-1 CPU IRQ | SA-1 CPU RDYB (0=ready, 1=wait) | SA-1 CPU RESB (0=cancel reset, 1=reset) | SA-1 CPU NMI | SMEG3 | SMEG2 | SMEG1 | SMEG0 |
| SIE (2201H, S-CPU, init 00H) | SA-1 CPU IRQEN | — | CHDMA IRQEN | — | — | — | — | — |
| SIC (2202H, S-CPU, init 00H) | SA-1 CPU IRQCL | — | CHDMA IRQCL | — | — | — | — | — |
| SCNT (2209H, SA-1→S-CPU, init 00H) | Super NES CPU IRQ | Super NES CPU IVSW (IRQ vector: 0=ROM, 1=SIV reg) | — | Super NES CPU NVSW (NMI vector: 0=ROM, 1=SNV reg) | CMEG3 | CMEG2 | CMEG1 | CMEG0 |
| CIE (220AH, SA-1, init 00H) | Super NES CPU IRQEN | Timer IRQEN | DMA IRQEN | Super NES CPU NMIEN | — | — | — | — |
| CIC (220BH, SA-1, init 00H) | Super NES CPU IRQCL | Timer IRQCL | DMA IRQCL | Super NES CPU NMICL | — | — | — | — |

Note: bit 7 of SCNT requests an IRQ to the Super NES CPU. SMEG0-3 / CMEG0-3 are the 4-bit message ports
(§1.5). Enable bits (xIEN) = 1 enable; clear bits (xICL) write 1 to clear the
corresponding pending flag.

#### 1.4.3 Vector registers (16-bit, low byte at the lower address)

| Register | Addresses | Purpose |
|---|---|---|
| CRV | 2203H/2204H | SA-1 CPU reset/start vector (always valid) |
| CNV | 2205H/2206H | SA-1 CPU NMI vector (always valid) |
| CIV | 2207H/2208H | SA-1 CPU IRQ vector (always valid) |
| SNV | 220CH/220DH | Super NES CPU NMI vector (valid when SCNT NVSW = 1) |
| SIV | 220EH/220FH | Super NES CPU IRQ vector (valid when SCNT IVSW = 1) |

Other vectors (ABORT, COP, etc.) come from M-ROM like on a normal Super NES CPU.

#### 1.4.4 Timer registers

| Register | Bit fields |
|---|---|
| TMC (2210H) | D7 **HVSELB** (0 = H/V timer, 1 = linear timer); D1 **VEN** (V compare enable); D0 **HEN** (H compare enable). VEN/HEN: 00 = both off, 01 = H only, 10 = V only, 11 = both (IRQ at H/V match) |
| CTR (2211H) | Any write restarts the timer at 0 |
| HCNT (2212-13H) | H/V mode: H compare value (**0-340** dots). Linear mode: low 9 bits of the compare value (0-511) |
| VCNT (2214-15H) | H/V mode: V compare value (**0-261** NTSC / **0-311** PAL). Linear mode: high 9 bits of the compare value (0-511) |
| HCR (2302-03H) | Read current H count (dots) / low 9 bits of linear counter. **Reading 2302H latches both H and V** |
| VCR (2304-05H) | Read latched V count (lines) / high 9 bits of linear counter |

Timer compare values are the timer "target values" (HCNT/VCNT). On match (with HEN/VEN set)
the timer raises **Timer IRQ** to the SA-1 CPU: CFR bit 6 is set, masked by CIE bit 6,
cleared by writing CIC bit 6 (§1.10).

#### 1.4.5 Memory-mapping registers

- **CXB/DXB/EXB/FXB (2220-2223H)**, init 00/01/02/03H: D7 = xBM image-projection enable;
  D2-D0 = CB2-CB0, the 8 Mbit ROM block number (0-7 of the 64 Mbit ROM) projected to
  `8000H-FFFFH` of banks `0X-1X` / `2X-3X` / `8X-9X` / `AX-BX` respectively. xBM = 0 falls
  back to the standard linear ROM image in those banks.
- **BMAPS (2224H)**: SBM4-SBM0 select which 8 KiB BW-RAM block is projected to
  `6000H-7FFFH` for the Super NES CPU (00H-1FH).
- **BMAP (2225H)**: D7 **SW46** selects the BW-RAM source window: 0 = banks `40H-43H`
  (32 blocks, CBM0-4); 1 = banks `60H-6FH` (128 blocks, CBM0-6). CBM0-6 select the 8 KiB
  block projected to `6000H-7FFFH` for the SA-1 CPU.
- **SBWE (2226H) / CBWE (2227H)**: SWEN / CWEN (bit 7). 0 = BW-RAM writes protected,
  1 = writes enabled for the respective CPU. BW-RAM is protected only when **both** are 0.
- **BWPA (2228H)**, init FFH: BWP3-BWP0 set the protected area size **from 40:0000H upward**:
  0000 = `400000-4000FF` (2 Kbit), 0001 = 4 Kbit (`...-4001FF`), 0010 = 8 Kbit, 0011 = 16 Kbit,
  0100 = 32 Kbit, 0101 = 64 Kbit, 0110 = 128 Kbit, 0111 = 256 Kbit, 1000 = 512 Kbit,
  1001 = 1 Mbit (`...-41FFFF`), 1010 = 2 Mbit (`...-43FFFF`). At start-up (FFH) **all**
  BW-RAM is write-protected.
- **SIWP (2229H) / CIWP (222AH)**: one write-enable bit per 256-byte page of I-RAM.
  SIWP0-7 enable `3000H-30FFH` … `3700H-37FFH` (S-CPU view). CIWP0-7 enable the same pages
  and, for the SA-1 CPU, the aliased pages `0000H-00FFH` … `0700H-07FFH`. 0 = write disable.

#### 1.4.6 DMA registers

| Register | Bit fields / semantics |
|---|---|
| DCNT (2230H) | D7 **DMAEN** (0=disable, 1=enable; set 1 before setting other parameters, clear after completion); D6 **DPrio** (0 = SA-1 CPU priority, instructions run during transfer; 1 = DMA priority, SA-1 CPU waits — valid only for Normal DMA BW-RAM↔I-RAM); D5 **CDEN** (0 = Normal DMA, 1 = character conversion DMA); D4 **CDSEL** (0 = SA-1 CPU→I-RAM writes = char. conv. 2; 1 = BW-RAM→I-RAM = char. conv. 1); D2 **DD** destination (0 = I-RAM, 1 = BW-RAM); D1-D0 **SD1/SD0** source (00 = ROM, 01 = BW-RAM, 10 = I-RAM) |
| CDMA (2231H) | D7 **CHDEND** (S-CPU sets to 1 when one character-conversion-1 cycle is done); D4-D2 **SIZE2-0** virtual-VRAM width in characters (000=1, 001=2, 010=4, 011=8, 100=16, 101=32 → 8..256 dots); D1-D0 **CB1/CB0** color mode (00 = 8 bit/dot 256 color, 01 = 4 bit/dot 16 color, 10 = 2 bit/dot 4 color) |
| SDA (2232-34H) | 24-bit source start address. ROM: 24 bits; BW-RAM: 18 bits; I-RAM: 11 bits (2232-33H). Write low→mid→high |
| DDA (2235-37H) | 24-bit destination start address. I-RAM: 11 bits, **write to 2236H triggers**; BW-RAM: **write to 2237H triggers** |
| DTC (2238-39H) | 16-bit byte count (1-65535); counts down to 0 inside the DMA circuit |

Same device cannot be source and destination. ROM source must start at an even address;
BW-RAM transfers use banks `40H-43H` only (never the bitmap-access window `6X`).

#### 1.4.7 Bitmap registers

- **BBF (223FH)**: SEL42 (bit 7) selects the bitmap logical space format for SA-1 CPU
  access: 0 = 16 color (4 bit/dot), 1 = 4 color (2 bit/dot).
- **BRF (2240-224FH)**: 16 bitmap register files (8-bit each) used as the pixel write port
  for character conversion 2. BRF0-7 = buffer 1, BRF8-F = buffer 2.

#### 1.4.8 Arithmetic registers

| Register | Semantics |
|---|---|
| MCNT (2250H) | D1 **ACM**, D0 **M/D**: 00 = multiply, 01 = divide, 10 = cumulative sum (Σ). Writing ACM=1 **clears the accumulator** (MR) |
| MA (2251-52H) | Multiplicand / dividend, signed 16-bit. Retained after multiply; **must be reloaded for each divide** |
| MB (2253-54H) | Multiplier (signed) / divisor (unsigned). **Write to 2254H starts the operation**; MB is always reset afterwards (MA too, for division) |
| MR (2306-0AH) | 40-bit result: multiply → 32-bit signed product (D0-D31); divide → 16-bit quotient (D0-D15) + 16-bit unsigned remainder (D16-D31); cumulative → 40-bit signed sum (D0-D39). W0=2306H (lowest) … W4=230AH |
| OF (230BH) | Bit 7: 1 = 40-bit cumulative sum overflowed |

#### 1.4.9 Variable-length bit registers

| Register | Semantics |
|---|---|
| VDA (2259-5BH) | 24-bit ROM start address of the bit stream. **Writing 225BH starts the read** and resets the bit position |
| VBD (2258H) | D3-D0 **VB3-0**: significant bit length (0 = 16 bits, 1-15 = 1-15 bits). D7 **HL**: 0 = Fixed mode, 1 = Auto-increment mode. Writing VBD performs the barrel shift in Fixed mode |
| VDP (230C-0DH) | 16-bit LSB-justified data window over the ROM bit stream. Reading 230CH = low byte; reading 230DH = high byte and, in Auto-increment mode, advances the stream by VB bits |

#### 1.4.10 Status/flag read registers

| Register | Bit fields |
|---|---|
| SFR (2300H, S-CPU) | D7 SA-1 CPU IRQ flag; D6 IVSW; D5 CHDMA IRQ flag (char. conv. 1 standby); D4 NVSW; D3-D0 CMEG message. **Reading does not clear** |
| CFR (2301H, SA-1) | D7 Super NES CPU IRQ flag; D6 Timer IRQ flag; D5 DMA IRQ flag (end of DMA); D4 Super NES CPU NMI flag; D3-D0 SMEG message. **Reading does not clear** |
| VC (230EH, S-CPU) | SA-1 device version code |

### 1.5 Multi-processor processing (Book II §1-5)

**Master/sub relation**: the Super NES CPU controls the SA-1 CPU (start/stop) in hardware;
software can invert the roles using flags/interrupts (the faster SA-1 CPU drives the S-CPU).

**Start / stop**
1. Start: S-CPU writes the program start address to **CRV (2203-04H)**, then sets CCNT RESB
   to 0 → SA-1 CPU runs from CRV.
2. Stop: S-CPU sets CCNT RESB to 1 → SA-1 CPU enters stop state. At power-on/reset the
   SA-1 CPU is stopped.

**Interrupts**

| Type | Direction | Set | Identify (flag) | Clear | Mask |
|---|---|---|---|---|---|
| IRQ | S-CPU → SA-1 | CCNT bit 7 = 1 | CFR bit 7 | CIC bit 7 = 1 | CIE bit 7 = 0 |
| NMI | S-CPU → SA-1 | CCNT bit 4 = 1 | CFR bit 4 | CIC bit 4 = 1 | CIE bit 4 = 0 |
| IRQ | SA-1 → S-CPU | SCNT bit 7 = 1 | SFR bit 7 | SIC bit 7 = 1 | SIE bit 7 = 0 |
| NMI | SA-1 → S-CPU | **not possible** | — | — | — |

A masked interrupt stays pending and fires when unmasked; to prevent that, read the flag
register, clear the interrupt, then unmask.

**Messages**: a 4-bit value travels with an interrupt — S-CPU→SA-1 writes SMEG0-3 (CCNT),
read by the SA-1 CPU as SMEG0-3 in CFR; SA-1→S-CPU writes CMEG0-3 (SCNT), read by the
S-CPU as CMEG0-3 in SFR. Table 1-5-4 lists message send/receive pairs.

**Shared memory**: use a window of **I-RAM** (fastest; usable even during character
conversion) or BW-RAM as a command mailbox instead of / alongside interrupts. Hardware
collision control makes simultaneous access safe (S-CPU has priority; SA-1 CPU is held).

**Vector switching** (situation-dependent handlers): SNV/SIV take effect when SCNT NVSW/IVSW
= 1; when 0 the ROM vectors are used. CRV/CNV/CIV are always active.

**SA-1 CPU core differences vs Super NES CPU**
- Vectors must be set separately (CRV/CNV/CIV); other vectors come from M-ROM.
- Wait cycles occur when: executing RTS/RTI/RTL/JMP(a)/JML(a)/JMP a/JMP al/JMP(a,x)/JSR(a,x)/
  JSR a/JSL al/BRA; when a branch target address is odd (BPL/BMI/BVC/BVS/BRA/BCC/BCS/BNE/BEQ/BRL);
  on ROM or BW-RAM data reads; when both CPUs/DMA hit the same device; when the BW-RAM write
  buffer is full; while SA-1 DMA reads from ROM.

**Operation modes (software architecture, not hardware modes)**

| Mode | SA-1 role | S-CPU role | SA-1 speed / memory |
|---|---|---|---|
| Accelerator | runs the hot subroutines only, then IRQs the S-CPU | waits in a loop | 10.74 MHz from ROM; S-CPU loop in WRAM |
| Parallel | runs its own task, synchronized by handshakes | runs its own task (e.g. general DMA) | 10.74 MHz ROM or I-RAM; 5.37 MHz when sharing ROM |
| Mixed | accelerates the S-CPU *during* parallel work | continues other work | as above |

Speed table (Book II Table 1-5-6): SA-1 runs at 10.74 MHz from ROM or I-RAM when the other
CPU uses different memory; 5.37 MHz from ROM when both use ROM.

### 1.6 Character conversion (Book II §1-6)

Converts **bitmap data** (one byte per pixel in virtual VRAM, packed 2/4/8 bits per pixel in
BW-RAM) into **PPU character (tile) data** for game pak RAM / VRAM. Bitmap format: one byte
per pixel, effective bits = 2 (4 color) / 4 (16 color) / 8 (256 color); remaining bits ignored.

- **Character conversion 1** (CDSEL = 1): BW-RAM bitmap → I-RAM buffer → (S-CPU general DMA)
  → PPU VRAM. Uses SA-1 DMA and S-CPU general DMA in parallel. Buffers (2 characters, in
  I-RAM at any address): 32 bytes (4 color), 64 bytes (16 color), 128 bytes (256 color).
  Packed BW-RAM data is expanded through the bitmap-access image (SEL42 in BBF chooses
  16/4 color expansion at `60:0000H+`).
- **Character conversion 2** (CDSEL = 0): the SA-1 CPU writes pixels to **BRF**; converted
  characters appear in I-RAM; the S-CPU DMAs them to VRAM. Unpacked pixels only (1 pixel/byte;
  high bits invalid per color mode). The two I-RAM buffers alternate. Required when there is
  no BW-RAM or bitmap data lives in I-RAM/ROM.

**Bitmap geometry**: virtual VRAM width *n* (dots) = CDMA SIZE0-2 (8/16/32/64/128/256 dots);
height *m* has no register — a program convention, multiple of 8 dots. Character address uses
bits X[7:3] and Y[7:0] as in Book II Fig. 1-6-6.

**Procedure, character conversion 1** (steps are Book II §1-6-5):
1. SA-1 CPU: DCNT = CDEN 1, CDSEL 1.
2. S-CPU: SDA = BW-RAM source; low bits of the address must be 0 (4/16/256 color: 4-9,
   5-10, 6-11 zero bits depending on horizontal character count, Table 1-6-2).
3. S-CPU: CDMA = color mode (CB1/CB0) + SIZE0-2.
4. S-CPU: DDA (2235-36H) = I-RAM buffer address (low 5/6/7 bits zero for 4/16/256 color).
5. S-CPU waits for the CHDMA IRQ and checks **SFR bit 5 = 1** (conversion standby).
6. S-CPU general DMA copies converted characters from I-RAM to VRAM.
7. S-CPU sets **CDMA CHDEND = 1** to finish the cycle; notify the SA-1 CPU via IRQ/I-RAM.

**Procedure, character conversion 2**:
1. SA-1 CPU: DCNT = DMAEN 1, CDEN 1, CDSEL 0.
2. SA-1 CPU: CDMA = color mode (SIZE unused).
3. SA-1 CPU: DDA (2235-36H) = I-RAM buffer (aligned as above).
4. SA-1 CPU writes 64 pixels (4x16 BRF bytes) per character in the order
   BRF0→…→F→0→…; conversion starts automatically every 8 pixels.
5. Notify the S-CPU when a character is complete; S-CPU DMAs it to VRAM/WRAM.
6. Repeat for more characters; end by clearing DCNT DMAEN.

During conversion 1 the S-CPU must not touch BW-RAM; I-RAM stays accessible (for flags).
Other SA-1 DMA functions are unavailable while conversion 2 is active.

### 1.7 Arithmetic function (Book II §1-7)

| Operation | MCNT (ACM, M/D) | Operands | Result (MR) | Cycles |
|---|---|---|---|---|
| Multiply | 0, 0 | MA 16 (S) x MB 16 (S) | 32-bit (S) in W0-W3 | 5 |
| Divide | 0, 1 | MA 16 (S) ÷ MB 16 (U) | quotient 16 (S) W0-W1, remainder 16 (U) W2-W3 | 5 |
| Cumulative sum | 1, - | Σ (MA 16 (S) x MB 16 (S)) | 40-bit (S) W0-W4 | 6 per term |

Cycles are 10.74 MHz clocks. Rules:
- Multiply: MA retained, MB cleared; reload MB each time. Result after 5 cycles.
- Divide: reload **both** MA and MB each time; no divide-by-zero detection (result and
  remainder read 0). Mind the remainder sign with negative dividends.
- Cumulative: writing ACM = 1 clears the 40-bit accumulator; reload MA/MB per term;
  OF (230BH bit 7) = 1 if the sum exceeds 40 bits.

### 1.8 Variable-length bit processing (Book II §1-8)

A barrel shifter reads game pak ROM as a continuous **bit string** in 1-16 bit units.
It does **not** decompress data — the program implements its own algorithm on top.

1. Set the stream start in **VDA (2259-5BH)** (write 225BH to start).
2. Read **VDP (230C-0DH)**: a 16-bit LSB-justified window from the current bit position.
3. Set **VBD (2258H)** VB3-0 = number of bits consumed **counting from the word boundary**
   (not "bits to discard"): e.g. for 2-bit fields write 2, 4, 6, 8… (0 = 16 bits).

Modes (VBD bit 7):
- **Fixed mode (HL=0)**: the same window is re-read until you write VBD; the write performs
  the shift and refills the MSBs from the stream. Use when the field length is known only
  after inspecting the data.
- **Auto-increment (HL=1)**: writing VBD sets the length; after each VDP high-byte read the
  stream advances automatically. Use when field lengths are known in advance.

Shifts proceed MSB→LSB, with fresh stream bits entering at the MSB (Book II Fig. 1-8-3).

### 1.9 DMA (Book II §1-9)

Normal DMA moves data ROM ↔ BW-RAM ↔ I-RAM (source ≠ destination). It runs independently of
S-CPU DMA/H-DMA; if both hit the same memory, **the S-CPU DMA wins** and SA-1 DMA waits.

Setup (from the SA-1 CPU): DCNT (devices + CDEN=0 + DPrio + DMAEN=1 first) → SDA (low→mid→high)
→ DTC (byte count) → DDA (writing the trigger address starts the transfer). End of transfer
(tcount reaches 0) raises **DMA IRQ** to the SA-1 CPU (CFR bit 5; enable CIE bit 5;
clear CIC bit 5). Clear DMAEN when done.

Address widths: source ROM 24 bits, BW-RAM 18 bits (banks 40-43), I-RAM 11 bits;
destination I-RAM 11 bits (trigger 2236H), BW-RAM (trigger 2237H).

Transfer speeds: ROM→I-RAM **10.74 MHz**; ROM→BW-RAM, BW-RAM→I-RAM, I-RAM→BW-RAM **5.37 MHz**.

### 1.10 Timer (Book II §1-10)

Two modes via **TMC** HVSELB:

- **H/V timer** (HVSELB=0): counts PPU dots (H: 0-340) and lines (V: 0-261 NTSC / 0-311 PAL).
  HCNT/VCNT hold the compare ("target") values; HEN/VEN choose which comparison may fire.
  Use it to reference the beam position from the SA-1 CPU or to generate per-scanline IRQs.
- **Linear timer** (HVSELB=1): 18-bit free-running counter; HCNT provides the low 9 bits and
  VCNT the high 9 bits of the compare value (0-511 each).

**CTR (2211H)** restarts the counter at 0. **HCR/VCR** read the current position (reading
2302H latches both counters coherently).

**Interrupt generation**: on compare match (with the corresponding enable in TMC), the timer
sets the **Timer IRQ** flag (CFR bit 6). The SA-1 CPU takes the interrupt if enabled in
CIE bit 6, and clears it by writing CIC bit 6 = 1.

### 1.11 SA-1 cautions and programming notes

- The SAS **cannot** use the S-CPU 3.58 MHz fast mode; the S-CPU is fixed at 2.68 MHz even
  when it alone uses ROM.
- ROM windows `C0-FF` are shared: both CPUs see the same data (they may execute different
  banks).
- BW-RAM writes need SWEN/CWEN = 1 (per CPU); BWPA protects `40:0000H`-up when both are 0.
  All BW-RAM is protected at power-on (BWPA = FFH).
- Character conversion 1: the S-CPU must not use BW-RAM during the operation; SDA low bits
  and the I-RAM buffer address must be aligned per color mode (Tables 1-6-1/1-6-2).
- Character conversion 2: write exactly 64 pixels per character in BRF order
  (0→…→F→0→…); packed bitmap data cannot be used (pixels are 1 byte each).
- Arithmetic: reload MA/MB as required (MB always; MA for division); write MB high byte
  last — it starts the operation. Divide-by-zero is undetected (returns 0).
- Variable-length bit: VBD counts bits **from the word boundary**; Fixed vs Auto-increment
  change *when* the shift happens (VBD write vs VDP high read).
- DMA: same device cannot be source and destination; ROM transfers start at even addresses;
  BW-RAM transfers must stay in banks 40-43H (no bitmap window).
- Interrupts left pending fire when unmasked — clear flags before unmasking.
- During DMA, DPrio only applies to BW-RAM↔I-RAM Normal DMA; ROM-source DMA stalls the
  SA-1 CPU.

---

## 2. Super FX (GSU)

Super FX is a Graphic Support Unit (GSU) — a RISC-like coprocessor on the game pak that
adds fast graphics (bitmap plotting with PPU-compatible tile output) and math to the Super
NES. The **current version runs at 10.74 MHz** (6x the Super NES CPU; GSU2 can run at
21.4 MHz). Book II §2 covers the MC1/GSU1 generation; CLSR selects 10.7/21.4 MHz where
supported (Book II §2-4-16).

### 2.1 Features and system (Book II §2-1)

- RISC-like instruction set: common instructions are 1 byte and run in 1 cycle from cache.
- **512-byte instruction cache**; pipeline processing; independent ROM and RAM buses with
  read/write buffers.
- 16 general 16-bit registers (R0-R15); all computation uses them.
- Shares game pak ROM and RAM with the Super NES CPU (bus ownership flag-controlled).
- Fast PLOT: writes pixels in PPU character format to game pak RAM (bitmap emulation).
- Typical usage: S-CPU copies its critical code to WRAM, gives the GSU the ROM/RAM buses,
  starts the GSU (write R15); the GSU computes and stops with `STOP`, which raises an IRQ
  and returns the buses to the S-CPU.
- Power: a Super FX pak must include software that checks accessory IDs before enabling the
  chip (e.g. MultiPlayer 5 must not be used — over-current).

### 2.2 Memory mapping (Book II §2-3)

**Super NES CPU view**: GSU interface registers at `3000H-32FFH` (banks `00-3F`/`80-BF`);
game pak ROM 2 MiB from `00:8000H` (image blocks of 32 KiB also at `40:0000H+`); game pak RAM
128 KiB from `70:0000H`. **Cache RAM** is visible to the S-CPU at `3100H-32FFH`
(S-CPU address = `3100H + (CBR AND 01FFH)` for the CBR-mapped block; see §2.4).

**GSU view**: instructions execute at `PBR:PC` (ROM or RAM); ROM data reads use
`ROMBR:R14` (banks `00H-5FH` only for ROMBR); RAM data reads/writes use `RAMBR:Rn`
(bank `70H`/`71H`); PBR may point at any mapped bank. RON/RAN (SCMR) must be 1 for the GSU
to own the ROM/RAM buses.

### 2.3 Internal registers (Book II §2-2, §2-4)

Super NES CPU addresses `**3000H+`; **16-bit registers: access low byte first**. Most
registers are S-CPU accessible only while the GSU is idle; SFR and VCR are readable during
GSU operation.

**General registers (R0-R13)** at `**3000H-301BH` (R0 = 3000/3001H, R1 = 3002/3003H, …):

| Register | S-CPU addr | Special function | Init |
|---|---|---|---|
| R0 | 3000H | default Sreg/Dreg | — |
| R1 | 3002H | PLOT X coordinate (auto-increment after PLOT) | 0000H |
| R2 | 3004H | PLOT Y coordinate | 0000H |
| R3 | 3006H | — | — |
| R4 | 3008H | LMULT: low 16 bits of the product | — |
| R5 | 300AH | — | — |
| R6 | 300CH | FMULT/LMULT: 16-bit multiplier | — |
| R7 | 300EH | MERGE: source 1 (high byte) | — |
| R8 | 3010H | MERGE: source 2 (high byte) | — |
| R9-R10 | 3012H/3014H | — | — |
| R11 | 3016H | LINK: return-address destination | — |
| R12 | 3018H | LOOP: counter | — |
| R13 | 301AH | LOOP: branch target | — |
| R14 | 301CH | game pak ROM data pointer (ROM buffer address) | — |
| R15 | 301EH | **program counter** (S-CPU write starts the GSU) | 0000H |

**Status/flag register SFR** (`**3030H-3031H`, 16-bit):

| Bit | Flag | Meaning |
|---|---|---|
| 0 | — | unused |
| 1 | Z | zero |
| 2 | CY | carry |
| 3 | S | sign |
| 4 | OV | overflow |
| 5 | G | GO: 1 while the GSU runs (S-CPU write 0 = forced stop) |
| 6 | R | 1 when a ROM read via R14 is in progress |
| 7 | — | unused |
| 8 | ALT1 | prefix flag |
| 9 | ALT2 | prefix flag |
| 10 | IL | immediate lower 8-bit flag |
| 11 | IH | immediate higher 8-bit flag |
| 12 | B | WITH prefix flag |
| 13-14 | — | unused |
| 15 | IRQ | interrupt flag (GSU→S-CPU, set by STOP; **cleared when bit 15 is read**, i.e. on read of 3031H) |

(Bit layout per Book II §2-4-4, §2-6-4 and verified against ares/bsnes.)

**Other registers**

| Register | S-CPU addr | Access | Meaning |
|---|---|---|---|
| PBR | 3034H | R/W | program bank (set before start; changed by LJMP) |
| ROMBR | 3036H | R | game pak ROM data bank (ROMB instruction; banks 00-5FH) |
| RAMBR | 303CH | R | game pak RAM bank bit (0 = 70H, 1 = 71H; RAMB instruction) |
| CBR | 303EH-303FH | R | cache base (low 12 bits used; low 4 bits always 0); set by CACHE/LJMP |
| SCBR | 3038H | W | screen base: character data start = `70:0000H + SCBR*400H` |
| SCMR | 303AH | W | screen mode (see below) |
| COLR | — | GSU only | plot color (COLOR/GETC) |
| POR | — | GSU only | plot options (CMODE); 5 bits |
| BRAMR | 3033H | W | bit 0: backup RAM enable (0 = protected) |
| VCR | 303BH | R | GSU version code |
| CFGR | 3037H | W | bit 7 IRQ mask (1 = GSU IRQ output disabled); bit 5 MS0 multiplier speed (0 = standard, 1 = high speed) |
| CLSR | 3039H | W | bit 0: 0 = 10.7 MHz, 1 = 21.4 MHz (MS0 must be 0 at 21 MHz) |

**SCMR (303AH) bits**: D5 **HT1**, D4 **RON** (1 = GSU owns ROM bus), D3 **RAN** (1 = GSU
owns RAM bus), D2 **HT0**, D1-D0 **MD1/MD0**. Screen height (HT1,HT0): 00 = 128 dots,
01 = 160, 10 = 192, 11 = OBJ mode. Color gradient (MD1,MD0): 00 = 4 color, 01 = 16 color,
10 = unused, 11 = 256 color.

**POR bits (via CMODE)**: D0 transparent (0 = color 0 not plotted), D1 dither (4/16 color),
D2 high nibble source (COLOR/GETC take bits 7-4), D3 freeze high nibble (256-color "palette"),
D4 OBJ mode override.

### 2.4 Program execution (Book II §2-5, §2-6)

**Start**: S-CPU sets PBR, SCBR, SCMR (RON and/or RAN = 1 as required), CFGR, CLSR — then
writes the entry address to R15 (`**301EH`). Programs may run from ROM (RON=1), from game
pak RAM (RAN=1) or from cache (written by the S-CPU).

**Stop**:
- `STOP` instruction: clears GO, sets SFR IRQ flag, raises the IRQ to the S-CPU (unless
  masked via CFGR bit 7), GSU goes idle. R15 after STOP depends on the preceding
  instruction (Book II §2-5-2, table: transfer-to-R15 → data+1; jump/branch → target+1;
  CACHE or other → STOP address+1).
- Forced stop: S-CPU writes GO = 0 (SFR low byte). This **clears the cache flags and resets
  CBR to 0000H**. (After a STOP the cache is preserved — clear GO before restarting to reset
  CBR/cache flags.)

**Bus access while the GSU runs**: clearing RON/RAN makes the GSU enter WAIT when it next
needs ROM/RAM, letting the S-CPU use the bus; set RON/RAN back to 1 to resume.

**Dummy vectors**: while GO and RON are 1, the S-CPU cannot fetch vectors from ROM. The GSU
outputs dummy vectors so interrupt handlers can be placed in WRAM:

| Real vector | Dummy vector |
|---|---|
| 00:FFE4 | 00:0104 |
| 00:FFE6 | 00:0100 |
| 00:FFE8 | 00:0100 |
| 00:FFEA | 00:0108 |
| 00:FFEE | 00:010C |

Place jump instructions at `00:0100/0104/0108/010C` in WRAM. Dummy data reads (S-CPU ROM
access while GO=RON=1) depend on the low 4 address bits: `0,2,6,8,C → 00H`, `4 → 04H`,
`A → 08H`, `E → 0CH`, other → 01H.

**Pipeline**: the next opcode is fetched while the current one executes; R15 points *after*
the executing instruction. After any jump/branch, **one prefetched byte executes** before
the target. Two-byte instructions placed after a jump therefore get corrupted — insert a
NOP, or deliberately place the first half of a useful instruction in the delay slot
(Book II Examples 1-10: splitting `ADC R0` into `ALT1` / `ADD R0`, or `MOVE R4,R5` into
`WITH R5` / `TO R4` across a LOOP).

**Flag/register prefixes**: `ALT1/ALT2/ALT3` (and `WITH` = B flag) modify the *next*
instruction's meaning (opcode matrix below). `FROM Rn` sets Sreg, `TO Rn` sets Dreg,
`WITH Rn` sets both and the B flag. Sreg/Dreg revert to R0 after any non-prefix,
non-branch instruction (NOP too). With B=1, `TO` becomes `MOVE Rn,Rn'` and `FROM` becomes
`MOVES Rn,Rn'`.

**Cache RAM**: 512 bytes = 32 blocks of 16 bytes, each with a valid flag. `CACHE` sets
CBR = (PC & FFF0) and clears all flags (no-op if CBR already matches). Blocks fill from
ROM/RAM while executing; once valid, execution is 6x faster and the ROM/RAM bus stays free.
`LJMP` flushes the cache like CACHE. S-CPU cache access: `3100H + (CBR AND 01FFH)` wraps
within `3100H-32FFH`; to set a cache flag by S-CPU writes, write a full 16-byte block
(finish at `XXXFH`). In STOP beware the pipeline prefetching beyond the cache.

### 2.5 Data access (Book II §2-7)

**ROM buffering**: writing R14 starts a fetch of `ROMBR:R14` into the ROM buffer. Updating
R14 restarts the fetch; `ROMB` waits for the pending fetch; `GETB/GETBH/GETBL/GETBS/GETC`
wait if the buffer is not ready. ROM read timing: 5 cycles @21.4 MHz, 3 cycles @10.7 MHz.
Interleave other instructions between setting R14 and consuming data. Do not execute CACHE
within 7 (21.4 MHz) / 4 (10.7 MHz) cycles after changing R14.

**RAM buffering**: `STB/STW/SM/SMS/SBK` latch address+data and write in the background.
`RAMB` or a second store waits for completion. While running from cache/ROM, schedule other
work between stores; while running from RAM, the store completes before the next instruction.

**SBK**: stores Sreg to the last game pak RAM address used by any load/store (bulk
processing — no operand, fastest store).

### 2.6 Special functions (Book II §2-8)

**Bitmap emulation** = PLOT pipeline. Setup: SCMR (height + color mode) and SCBR (character
area base) from the S-CPU; CMODE sets POR; COLOR/GETC load COLR; PLOT writes the pixel at
(R1, R2) and increments R1. Output lands in game pak RAM as PPU character data; the S-CPU
later copies it to VRAM.

- Two 8-pixel **pixel caches** (primary/secondary) with bit-pend flags buffer the writes;
  the secondary cache is converted and written to RAM in parallel with execution. When the
  block (character) changes, the primary cache is swapped out and missing pixels are
  read-modify-written from game pak RAM.
- **RPIX** flushes the caches and reads back a pixel — execute it after the last PLOT of a
  frame and before changing screen mode (CMODE bit 4 / SCMR).
- Character number and address calculation (Book II §2-8-5):
  `CN[9:0] = X[7:3]*10H + Y[7:3]` (128-dot), `*14H` (160-dot), `*18H` (192-dot);
  OBJ: `(Y7*200H)+(X7*100H)+(Y[6:3]*10H)+Y[6:3]`.
  `A[19:0] = CN*CHAR_SIZE + SCBR*4000H + Y[2:0]*2 + PL[2]*200H + PL[1]*100H + PL[0]`,
  with CHAR_SIZE = 16/32/64 bytes (4/16/256 color).
- **CMODE/POR semantics** (Book II Table 2-8-1): bit0 transparent (skip color 0, only X
  advances), bit1 dither (plot low/high nibble of COLR alternating by `(X^Y)&1`; 4/16 color
  modes; cannot mix with transparency), bit2 high nibble (COLOR/GETC take bits 7-4 of the
  source — two pixels per byte), bit3 freeze high nibble (256-color palette in COLR[7:4]),
  bit4 OBJ mode (overrides SCMR height mode).
- **Multiplication**: MULT/UMULT (8x8 → 16, low bytes of Sreg and Rn/#n), FMULT (16x16
  signed → high 16 bits in Dreg; bit 15 of the product → CY), LMULT (16x16 signed → high
  16 in Dreg, low 16 in R4; Dreg = R4 receives the high word). R4 must **not** be Dreg for
  FMULT (result is lost). Speed set by CFGR MS0 (high-speed mode only at 10.7 MHz).

### 2.7 Instruction reference (Book II §2-9)

Notation: `Rn` = register 0-15 (some restricted), `Rm` = R0-R11, `#n` = 4-bit immediate,
`#pp` = 8-bit immediate (sign-expanded), `#xx` = 16-bit immediate, `e` = signed 8-bit
branch offset (from the address after the operand). Sreg/Dreg are set by FROM/TO/WITH
(default R0). Cycles = ROM / RAM / cache. Flags column shows **O/V S CY Z**
(`*` = updated, `-` = forced 0, blank = unchanged); B, ALT1, ALT2 are reset unless noted.

#### Control / prefixes / register prefixes

| Instruction | Opcode | Cycles | Flags | Notes |
|---|---|---|---|---|
| STOP | 00 | 3/3/1 | | GO=0, SFR.IRQ=1, IRQ to S-CPU |
| NOP | 01 | 3/3/1 | | also clears prefix/reg state |
| CACHE | 02 | 3-4/3-4/1 | | CBR = R15 & FFF0; flush flags |
| LOOP | 3C | 3/3/1 | S Z | R12-1; if not zero → R15 = R13 |
| ALT1 | 3D | 3/3/1 | | sets ALT1 (SFR bit 8) |
| ALT2 | 3E | 3/3/1 | | sets ALT2 (bit 9) |
| ALT3 | 3F | 3/3/1 | | sets ALT1 + ALT2 |
| TO Rn | 1n | 3/3/1 | | Dreg = Rn (with B=1: MOVE Sreg→Rn) |
| FROM Rn | Bn | 3/3/1 | | Sreg = Rn (with B=1: MOVES) |
| WITH Rn | 2n | 3/3/1 | | Sreg = Dreg = Rn, sets B (bit 12) |
| LINK #n | 91-94 | 3/3/1 | | R11 = R15 + n (n=1-4) |
| JMP Rn | 98-9D | 3/3/1 | | R15 = Rn (n=8-13) |
| LJMP Rn | 3D 98-9D | 6/6/2 | | R15 = Rn, PBR = Sreg low byte, flush cache |

#### Load / store / move

| Instruction | Opcode | Cycles | Flags | Notes |
|---|---|---|---|---|
| MOVE Rd,Rs | 2s 1d | 6/6/2 | | (WITH + TO macro) |
| MOVES Rd,Rs | 2s Bd | 6/6/2 | O/V S Z | OV=source bit 7, S=bit 15 |
| IBT Rn,#pp | An pp | 6/6/2 | | sign-expand pp |
| IWT Rn,#xx | Fn lo hi | 9/9/3 | | LEA Rn,xx = IWT |
| LDB (Rm) | 3D 4m | 11/13/6 | | byte, high=00 |
| LDW (Rm) | 4m | 10/12/7 | | word (odd addr: byte swap) |
| LM Rn,(xx) | 3D Fn lo hi | 20/21/11 | | word from RAM address xx |
| LMS Rn,(yy) | 3D An kk | 17/17/10 | | short address yy = kk*2 (even) |
| STB (Rm) | 3D 3m | 6-9/8-14/2-5 | | stores Sreg low byte |
| STW (Rm) | 3m | 3-8/7-11/1-6 | | stores Sreg word |
| SM (xx),Rn | 3E Fn lo hi | 12-17/16-20/4-9 | | |
| SMS (yy),Rn | 3E An kk | 9-14/13-17/3-8 | | yy = kk*2 (even) |
| SBK | 90 | 3-8/7-11/1-6 | | store to last RAM address |
| GETB | EF | 3-8/3-9/1-6 | | ROM buffer byte → Dreg (hi=0) |
| GETBH | 3D EF | 6-10/6-9/2-6 | | ROM buffer → Dreg high byte |
| GETBL | 3E EF | 6-10/6-9/2-6 | | ROM buffer → Dreg low byte |
| GETBS | 3F EF | 6-10/6-9/2-6 | | sign-expanded byte → Dreg |
| GETC | DF | 3-10/3-9/1-6 | | ROM buffer → COLR (with CMODE rules) |

#### Arithmetic / logic

| Instruction | Opcode | Cycles | Flags (V S C Z) | Operation |
|---|---|---|---|---|
| ADD Rn | 5n | 3/3/1 | * * * * | Sreg + Rn → Dreg |
| ADD #n | 3E 5n | 6/6/2 | * * * * | Sreg + n |
| ADC Rn | 3D 5n | 6/6/2 | * * * * | Sreg + Rn + CY |
| ADC #n | 3F 5n | 6/6/2 | * * * * | Sreg + n + CY |
| SUB Rn | 6n | 3/3/1 | * * * * | Sreg - Rn |
| SUB #n | 3E 6n | 6/6/2 | * * * * | Sreg - n |
| SBC Rn | 3D 6n | 6/6/2 | * * * * | Sreg - Rn - CY |
| CMP Rn | 3F 6n | 6/6/2 | * * * * | Sreg - Rn (flags only) |
| AND Rn | 7n | 3/3/1 | - * - * | Sreg AND Rn (n=1-15) |
| AND #n | 3E 7n | 6/6/2 | - * - * | Sreg AND n |
| BIC Rn | 3D 7n | 6/6/2 | - * - * | Sreg AND NOT Rn |
| BIC #n | 3F 7n | 6/6/2 | - * - * | Sreg AND NOT n |
| OR Rn | Cn | 3/3/1 | - * - * | Sreg OR Rn (n=1-15) |
| OR #n | 3E Cn | 6/6/2 | - * - * | Sreg OR n |
| XOR Rn | 3D Cn | 6/6/2 | - * - * | Sreg XOR Rn |
| XOR #n | 3F Cn | 6/6/2 | - * - * | Sreg XOR n |
| NOT | 4F | 3/3/1 | - * - * | Sreg XOR FFFFH |
| MULT Rn | 8n | 3-5/3-5/1-2 | - * - * | signed 8x8 (low bytes) |
| MULT #n | 3E 8n | 6-8/6-8/2-3 | - * - * | signed 8x8 with immediate |
| UMULT Rn | 3D 8n | 6-8/6-8/2-3 | - * - * | unsigned 8x8 |
| UMULT #n | 3F 8n | 6-8/6-8/2-3 | - * - * | unsigned 8x8 with immediate |
| FMULT | 9F | 11 or 7 / 11 or 7 / 8 or 4 | - * * * | signed 16x16 (Sreg x R6) → high word (Dreg ≠ R4); CY = product bit 15 |
| LMULT | 3D 9F | 10 or 14 / 10 or 14 / 5 or 9 | - * * * | signed 16x16 → high word to Dreg, low word to R4 |

Multiply cycles depend on CFGR MS0 (high-speed multiplier uses fewer cycles).

#### Shift / rotate / byte / bit

| Instruction | Opcode | Cycles | Flags (V S C Z) | Operation |
|---|---|---|---|---|
| LSR | 03 | 3/3/1 | - - * * | Sreg >> 1, 0 into bit 15; CY = old bit 0 |
| ASR | 96 | 3/3/1 | - * * * | Sreg >> 1, bit 15 replicated; CY = old bit 0 |
| ROL | 04 | 3/3/1 | - * * * | rotate left through CY |
| ROR | 97 | 3/3/1 | - * * * | rotate right through CY |
| DIV2 | 3D 96 | 6/6/2 | - * * * | ASR, but FFFFH → 0000H |
| INC Rn | Dn | 3/3/1 | - * - * | Rn+1 (n=0-14) |
| DEC Rn | En | 3/3/1 | - * - * | Rn-1 (n=0-14) |
| SWAP | 4D | 3/3/1 | - * - * | exchange bytes |
| SEX | 95 | 3/3/1 | - * - * | sign-extend low byte |
| LOB | 9E | 3/3/1 | - * - * | low byte, high = 00 (S = bit 7) |
| HIB | C0 | 3/3/1 | - * - * | high byte → low, high = 00 |
| MERGE | 70 | 3/3/1 | * * * * | Dreg = R7[15:8],R8[15:8] (flags from bit groups) |

#### Branches (all 2 bytes, 6/6/2 cycles, no flags)

| Instruction | Opcode | Condition |
|---|---|---|
| BRA e | 05 | always |
| BLT e | 06 | S XOR OV = 1 |
| BGE e | 07 | S XOR OV = 0 |
| BNE e | 08 | Z = 0 |
| BEQ e | 09 | Z = 1 |
| BPL e | 0A | S = 0 |
| BMI e | 0B | S = 1 |
| BCC e | 0C | CY = 0 |
| BCS e | 0D | CY = 1 |
| BVC e | 0E | OV = 0 |
| BVS e | 0F | OV = 1 |

The byte after a taken branch executes before the target (pipeline).

#### Plot / bank

| Instruction | Opcode | Cycles | Flags | Notes |
|---|---|---|---|---|
| CMODE | 3D 4E | 6/6/2 | | Sreg low 5 bits → POR |
| COLOR | 4E | 3/3/1 | | Sreg low byte → COLR |
| PLOT | 4C | 3-48/3-51/1-48 | | plot COLR at (R1,R2); R1++ |
| RPIX | 3D 4C | 24-80/24-78/20-74 | - * - * | flush caches, read pixel → Dreg |
| ROMB | 3F DF | 6/6/2 | | Sreg low byte → ROMBR |
| RAMB | 3E DF | 6/6/2 | | Sreg low byte → RAMBR (bank 70/71H) |

#### Macro instructions (assembler pseudo-ops)

| Macro | Expands to | Condition |
|---|---|---|
| MOVE Rn,#xx | IBT Rn,#pp / IWT Rn,#xx | pp if -128..127, else IWT |
| MOVE Rn,(xx) | LM Rn,(xx) / LMS Rn,(yy) | LMS when xx < 512 and even |
| MOVE (xx),Rn | SM (xx),Rn / SMS (yy),Rn | SMS when xx < 512 and even |
| MOVEB Rn,(Rm) | [TO Rn +] LDB (Rm) | TO omitted when n=0 |
| MOVEB (Rm),Rn | [FROM Rn +] STB (Rm) | FROM omitted when n=0 |
| MOVEW Rn,(Rm) | [TO Rn +] LDW (Rm) | TO omitted when n=0 |
| MOVEW (Rm),Rn | [FROM Rn +] STW (Rm) | FROM omitted when n=0 |
| LEA Rn,xx | IWT Rn,#xx | |

### 2.8 GSU cautions and timing notes

- **Prefix mechanics**: opcode meanings change with ALT1/ALT2/B (see the ALT columns in
  Book II's "Super FX Opcode Matrix", §2-9 end). ALT flags persist across TO/FROM/WITH and
  branches, and clear after any other instruction (including NOP).
- **Branch delay slot**: one byte after a jump/branch is always executed; multi-byte
  instructions there are corrupted (Book II Examples 2-3).
- STOP followed by more code: R15 semantics depend on the previous instruction (§2.4);
  also an MC1/GSU1 hardware bug hangs STOP if it follows a RAM write too closely —
  insert ≥2 cycles (e.g. NOPs) after stores before STOP (fullsnes; not on GSU2).
- FMULT with Dreg = R4 loses the result. LMULT is the instruction that writes R4.
- PLOT: do not change SCMR/CMODE while pixels are pending; finish with RPIX. Consecutive
  RPIX instructions always re-read game pak RAM.
- ROM buffer timing (§2.5) and cache (§2.4): keep hot loops < 512 bytes; use CACHE before
  them; do not touch R14 followed immediately by CACHE.
- When the GSU owns the ROM bus (RON=1), S-CPU interrupt vectors are faked (§2.4) —
  handlers must live outside ROM.
- CFGR MS0 = 1 (fast multiply) is only allowed at 10.7 MHz (CLSR = 0).

---

## 3. DSP-1

The DSP-1 is a **16-bit fixed-point digital signal processor** (NEC uPD77C25 core with a
Nintendo command ROM, ~7.6 MHz) used for pseudo-3D graphics and fast math: trigonometry,
vector/matrix operations, attitude (rotation) matrices and perspective projection
(Book II §3). Examples below come from Pilotwings and Super Mario Kart style usage.

### 3.1 Interface and usage (Book II §3-1, §3-4)

- The DSP-1 appears on the S-CPU A-bus as a **DR (data register)** for commands/parameters
  and an **SR (status register)**. Book II §3-1-6 note: use **`6000H`/`7000H`** as the
  read/write ports in Mode 21 (banks `60H-6FH` window; DR in the `6000H` half, SR in the
  `7000H` half). Mode 20/DSP maps the chip differently (Book II Figs. 3-1-4/3-1-5); real
  PCBs also map DR/SR at `30-3F:8000-BFFF/C000-FFFF` (LoROM boards) — always follow the
  board's map.
- **Packet format**: 1 byte command (8-bit mode), then parameters/results in 16-bit mode,
  strictly in the order documented per command. All transfers are 16-bit regardless of the
  parameter's logical width.
- **Handshaking**: the Super NES CPU waits until the DSP-1 is ready instead of exchanging
  handshake signals. SR bit 15 = **RQM** (1 = ready for read/write, 0 = busy). DMA transfer
  is possible in the DSP-1 but not used in the Super NES configuration.

### 3.2 Parameter data types (Book II Table 3-3-1)

| Type | Description | Bits | Range | Unit |
|---|---|---|---|---|
| A | Angle | 16 | -π … +π (-180° … +180°) | 2π/2¹⁶ |
| T | Fixed-point decimal | 16 | -1.0 … +0.999969 | 2⁻¹⁵ |
| I | Integer with fraction (fixed point) | 16 | -128.0 … +127.996093 | 2⁻⁸ |
| 2I | Double integer | 17 | -65536 … +65534 | 2 |
| Cl | Cyclic integer | 16 | — | 1 |
| U | Unsigned integer | 16 | 0 … 65535 | 1 |
| D | Double-precision integer | 32 | -2³¹ … +2³¹-1 | 1 |
| L / H | Low / high 16 bits of D | 16 | — | — |
| D2 | Double-precision half-integer | 32 | -2³⁰ … +2³⁰-1 | 2⁻¹ |
| L2 / H2 | Low / high 16 bits of D2 | 16 | — | — |
| M | Floating-point coefficient (mantissa) | 16 | -1.0 … +0.999969 | 2⁻¹⁵ |
| C | Floating-point exponent | 16 | -32768 … +32767 (stored 8002H-7FFFH) | 1 |

All parameters are transferred as 16-bit words (D/D2 are sent as L then H). D2 always has
bit 0 = 0.

### 3.3 Command summary (Book II Table 3-2-1)

| Group | Command | Code(s) | Function | Cycles | ≈µs |
|---|---|---|---|---|---|
| General | Multiply | 00H (20H alias) | 16-bit multiplication K x I = M | 26 | 3.4 |
| General | Inverse | 10H | floating-point inverse 1/(a·2^b) | 98 | 12.9 |
| General | Triangle | 04H | r·cosθ, r·sinθ | 59 | 7.8 |
| Vector | Radius | 08H | x²+y²+z² = L | 34 | 4.5 |
| Vector | Range | 18H (38H alias) | x²+y²+z²-r² = D | 38 | 5.0 |
| Vector | Distance | 28H | √(x²+y²+z²) = R | 156 | 20.5 |
| Coordinate | Rotate | 0CH | 2-D coordinate rotation | 65 | 8.6 |
| Coordinate | Polar | 1CH | 3-D coordinate rotation | 147 | 19.3 |
| Projection | Parameter | 02H | set projection parameters | 892 | 117.4 |
| Projection | Raster | 0AH / 1AH | per-raster matrix A,B,C,D (0AH = DMA output) | 224+209(n-1) | 29.5+27.5(n-1) |
| Projection | Project | 06H | object → screen (H,V,M) | 627 | 82.5 |
| Projection | Target | 0EH | screen point → ground (X,Y) | 228 | 30.0 |
| Attitude | Attitude | 01H/11H/21H | set attitude matrix A/B/C | 164 | 21.6 |
| Attitude | Objective | 0DH/1DH/2DH | global → object coords (M⁻¹ of A/B/C) | 45 | 5.9 |
| Attitude | Subjective | 03H/13H/23H | object → global coords (M = A/B/C) | 44 | 5.8 |
| Attitude | Scalar | 0BH/1BH/2BH | inner product with forward attitude row | 36 | 4.7 |
| Attitude | Gyrate | 14H | 3-D angle rotation (new attitude angles) | 444 | 58.4 |

Notes: `n` = number of rasters computed (Raster). Commands with several codes differ only
in which attitude matrix (A/B/C) they use. Test commands exist on retail DSP-1 ROMs
(community-verified): `0FH` memory test, `1FH` DATA ROM transfer, `2FH` ROM version
(0100H = DSP1/1A, 0101H = DSP1B). Completed commands leave `80H` in DR as a sentinel.

### 3.4 Command descriptions (Book II §3-5)

All parameters go through DR in the listed order. "Cycles" = DSP-1 clocks until the next
parameter may be written / the result may be read.

**Multiply (00H)** — Input: `k[T/I]`, `l[T/I]` → Output: `M[T/H2]`. k·l = M
(decimal: rounded fraction < 15 bits; integer: result as double half-integer H2).
Cycles: cmd 6, k 12, l 4 → M 4.

**Inverse (10H)** — Input: `a[M]`, `b[C]` → Output: `A[M]`, `B[C]`. 1/(a·2^b) = A·2^B.
Cycles: cmd 6, a 13, b 73 → A 2, B 4.

**Triangle (04H)** — Input: `θ[A]`, `r[T/I]` → Output: `S[T/I]`, `C[T/I]`.
C = r·cosθ, S = r·sinθ (r=1 gives sin/cos). Cycles: cmd 6, θ 12, r 34 → S 3, C 4.

**Radius (08H)** — Input: `x[I]`, `y[I]`, `z[I]` → Output: `Ll[L2]`, `Lh[H2]`.
L = x²+y²+z² (squared size; use Distance for √). Cycles: cmd 6, x 14, y 4, z 4 → Ll 2, Lh 4.

**Range (18H)** — Input: `x[T/I]`, `y[T/I]`, `z[T/I]`, `r[T/I]` → Output: `D[T/H2]`.
D = x²+y²+z²-r² (sign compares size vs sphere radius; 3-D collision tests).
Cycles: cmd 6, x 12, y 4, z 4, r 8 → D 4.

**Distance (28H)** — Input: `x[I/T]`, `y`, `z` → Output: `R[I/T]`. R = √(x²+y²+z²).
Cycles: cmd 6, x 15, y 4, z 127 → R 4.

**Rotate (0CH)** — Input: `θ[A]` (about Z, counter-clockwise), `x1[I]`, `y1[I]` →
Output: `x2[I]`, `y2[I]`. 2-D rotation. Cycles: cmd 6, θ 12, x1 3, y1 37 → x2 2, y2 4.

**Polar (1CH)** — Input: `θ[A]` (about Z), `φ[A]` (about X), `θp[A]` (about Y), `x[I]`,
`y[I]`, `z[I]` → Output: `X[I]`, `Y[I]`, `Z[I]`. 3-D rotation; axis convention:
X = east(+), Y = north(+), Z = up(+). Cycles: cmd 6, θ 13, φ 3, θp 2, x 2, y 2, z 107
→ X 6, Y 2, Z 4.

**Parameter (02H)** — Input: `Fx[Cl]`, `Fy[Cl]`, `Fz[Cl]` (base/fixed point, global
coordinates, cyclic integer), `Lfe[U]` (fixed point → viewpoint distance; sets
screen/sprite ratio), `Les[U]` (viewpoint → screen distance; screen horizontal = 256),
`Aas[A]` (azimuth of view line, east = 0°, positive north), `Azs[A]` (zenith of view line,
0°…180°) → Output: `Vof[I]` (raster of imaginary center), `Vva[I]` (raster of the horizon
line), `Cx[Cl]`, `Cy[Cl]` (ground coordinates projected at screen center; feed to PPU
scroll).
Place the viewpoint behind a fixed point (Lfe=0 → first-person from the object).
Cycles: cmd 6, Fx 11, Fy 2, Fz 2, Lfe 3, Les 3, Aas 4, Azs 839 → Vof 2, Vva 10, Cx 5, Cy 5.

**Raster (0AH DMA / 1AH non-DMA)** — Input: `Vs[I]` (first raster) → Output per raster:
`An`, `Bn`, `Cn`, `Dn` (18-bit matrix elements read as successive words). Computes the
linear transformation matrix per scanline for perspective-correct BG scaling. In non-DMA
mode results stream A→B→C→D→A→…; write `8000H` to DR (instead of reading Dn) to stop.
Cycles: cmd 6, Vs 21 → An 3, Bn 3, Cn 3, Dn 200 each (Book II: 224+209(n-1) total).

**Project (06H)** — Input: `x[I]`, `y[I]`, `z[I]` (global) → Output: `H[I]`, `V[I]`
(screen coords, right/down positive, origin = screen center), `M[I]` (scale ratio).
Needs a prior Parameter call. Cycles: cmd 6, x 12, y 4, z 596 → H 3, V 2, M 4.

**Target (0EH)** — Input: `h[I]`, `v[I]` (screen point) → Output: `X[I]`, `Y[I]`
(ground/global, Z = 0). Inverse of Project for cursors/aiming.
Cycles: cmd 6, h 11, v 203 → X 4, Y 4.

**Attitude (01H/11H/21H)** — Input: `m[T]` (constant), `θ[A]` (about Z), `φ[A]` (about X),
`ψ[A]` (about Y) → computes attitude matrix A, B or C (M = R(ψ)R(φ)R(θ)·m as in
Eq. 5-9). Object coords (F,L,U) map to global (X,Y,Z) via Subjective; inverse via
Objective. Cycles: cmd 6, m 13, θ 4, φ 4, ψ 137.

**Objective (0DH/1DH/2DH)** — Input: `x[I]`, `y[I]`, `z[I]` (global) → Output: `F[2I]`,
`L[2I]`, `U[2I]` (object). (x,y,z)·M⁻¹ = (F,L,U). Cycles: cmd 6, x 14, y 4, z 7 → F 5, L 5, U 4.

**Subjective (03H/13H/23H)** — Input: `F[2I]`, `L[2I]`, `U[2I]` → Output: `X[I]`, `Y[I]`,
`Z[I]`. (F,L,U)·M = (X,Y,Z). Cycles: cmd 6, F 13, L 4, U 7 → X 5, Y 5, Z 4.

**Scalar (0BH/1BH/2BH)** — Input: `x[I]`, `y[I]`, `z[I]` → Output: `S[I]`.
S = x·Mfx + y·Mfy + z·Mfz — inner product with the first row (forward attitude) of the
selected matrix. Sign changes detect crossing the plane normal to the forward vector
(collision / pass-through tests). Cycles: cmd 6, x 15, y 4, z 7 → S 4.

**Gyrate (14H)** — Input: `θi[A]`, `φi[A]`, `ψi[A]` (current attitude), `dθ[A]`, `dφ[A]`,
`dψ[A]` (small displacements about U, F, L) → Output: `θo[A]`, `φo[A]`, `ψo[A]` (new
attitude). Order of rotation: Y, X, Z (Book II Eq. 5-13, §6.7).
Cycles: cmd 6, θi 14, φi 2, ψi 2, dθ 2, dφ 2, dψ 406 → θo 2, φo 4, ψo 4.

### 3.5 Math functions and equations (Book II §3-6)

| Command | Equation |
|---|---|
| Multiply | k x I = M |
| Inverse | 1/(a·2^b) = A·2^B |
| Triangle | r·cosθ = C, r·sinθ = S |
| Radius | x² + y² + z² = L |
| Range | x² + y² + z² - r² = D |
| Distance | √(x² + y² + z²) = R |
| Rotate | (X, Y)ᵀ = R(θ)·(x, y)ᵀ (cos/sin matrix, Eq. 5-7) |
| Polar | (X,Y,z)ᵀ = R(θ)·R(φ)·R(θp)·(x,y,z)ᵀ (axis order Y, X, Z) |
| Gyrate | θo = θi + secφi·(dθ·cosψi - dψ·sinψi); φo = φi + (dθ·sinψi + dψ·cosψi); ψo = ψi - tanφi·(dθ·cosψi + dψ·sinψi) + dφ |
| Attitude | M = R(ψ)·R(φ)·R(θ)·m (Eq. 5-9) |
| Objective | (x,y,z)·M⁻¹ = (F,L,U) (Eq. 5-10) |
| Subjective | (F,L,U)·M = (X,Y,Z) (Eq. 5-11) |
| Scalar | S = (X,Y,Z)·(Mfx,Mfy,Mfz)ᵀ (Eq. 5-12) |

### 3.6 DSP-1 cautions

- Send parameters strictly in the documented order and width (16-bit words, L before H for
  D/D2); the DSP-1 has no command buffering beyond the current packet.
- Wait for RQM (SR bit 15 = 1) between transfers; timing tables assume the documented
  order/latency.
- `Raster` (1AH) must be terminated by writing `8000H` to DR; otherwise the DSP keeps
  streaming matrix data.
- Projection commands (Raster/Project/Target) require a valid `Parameter` (02H) set-up
  first; attitude commands share the three matrices A/B/C — mixing codes without refreshing
  Attitude gives inconsistent results.
- **DSP-1 vs DSP-1B**: command `28H` (Distance) is bugged on DSP-1/DSP-1A (visible in
  Pilotwings' plane demo); DSP-1B fixes it. Detect via the `2FH` version command.
- The angle type A spans -π…+π; converting degrees requires the 2π/2¹⁶ unit scaling.

---

## Sources

- **Nintendo, "SNES Development Manual Book II"** (1993-1995), OCR text
  `DEV_TEMP/ocr/SNES_Development_Manual_Book_II.txt`:
  - §1 Super Accelerator (SA-1): system functions 1-1-1; configuration 1-2-1; memory map
    1-3-1; internal registers 1-4-1..1-4-34; multi-processor processing 1-5-1..1-5-9;
    character conversion 1-6-1..1-6-12; arithmetic 1-7-1..1-7-3; variable-length bits
    1-8-1..1-8-5; DMA 1-9-1..1-9-4; timer 1-10-1..1-10-2 (tables: modes/ranges,
    interrupts).
  - §2 Super FX: introduction 2-1-1..2-1-5; functional operation 2-2-1..2-2-8;
    memory mapping 2-3-1..2-3-4; registers 2-4-1..2-4-11; program execution
    2-5-1..2-5-5; instruction execution 2-6-1..2-6-12; data access 2-7-1..2-7-5;
    special functions 2-8-1..2-8-17; instruction descriptions 2-9-1..2-9-126
    (incl. Super FX opcode matrix).
  - §3 DSP/DSP1: introduction 3-1-1..3-1-5; command summary 3-2-1; parameter data types
    3-3-1; use of DSP-1 3-4-1..3-4-4; command descriptions 3-5-1..3-5-32;
    math functions and equations 3-6-1.
- Cross-checks where the scan was illegible (SA-1 VBD bit fields, GSU SFR bit positions,
  opcode aliases, DSP-1 test commands): **fullsnes** (nocash, problemkaputt.de/fullsnes.htm)
  and the **ares/bsnes** emulation sources (SA-1 MMIO, GSU instruction set, DSP-1 emulation).
ds): **fullsnes** (nocash, problemkaputt.de/fullsnes.htm)
  and the **ares/bsnes** emulation sources (SA-1 MMIO, GSU instruction set, DSP-1 emulation).
