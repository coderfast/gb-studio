# SNES_INSTRUCTION_SETS.md — Super Nintendo (SNES/SFC): 65C816 and SPC700 instruction sets

> Complete programming and disassembly reference for the two CPUs of the Super Nintendo:
> the **65C816** main CPU (Ricoh 5A22 core, WDC W65C816S architecture) and the **SPC700**
> sound CPU (Sony SPC700 series inside the S-SMP). Every opcode of both 256-entry opcode
> spaces is listed with mnemonic, addressing mode, opcode, bytes, cycles and flag effects,
> followed by a compact 16x16 opcode matrix for each CPU.
>
> Sources: **Nintendo "SNES Development Manual Book I" Section 4 "Super NES CPU Data"**
> (65C816) and **Book I Appendix C "SPC700 Commands"** (plus Section 3-8 "CPU Organization");
> cross-checked against the **WDC W65C816S datasheet**, **fullsnes** (nocash) and the
> **ares/bsnes** emulation sources (see [Sources](#sources)). Sibling documents:
> `SNES_HARDWARE.md`, `SNES_PROGRAMMING.md`, `SNES_COPROCESSORS.md` (SA-1 / Super FX /
> DSP-1 command sets live in `SNES_COPROCESSORS.md`).

---

## 1. 65C816 (S-CPU) — main CPU instruction set

The Super NES main CPU is a 65C816 (in the 5A22) running at 2.68/3.58 MHz. It is an 8/16-bit
CPU with 24-bit addressing: 92 mnemonics using all 256 opcodes. Book I Section 4 ("Super NES
CPU Data") documents it in the same order used here: outline, CPU terminal functions,
functions, addressing modes, command set (alphabetical), command set (matrix), cycles and
bytes of addressing modes, differences among 65C816/65C02/6502, restrictions upon use.

### 1.1 Registers

| Register | Size | Function |
|---|---|---|
| **C** (A + B) | 8 or 16 bit | Accumulator. Low byte **A**, high byte **B** (`XBA` swaps A/B). 16 bits when **M=0** (native), 8 bits when M=1 or E=1 |
| **X** | 8 or 16 bit | Index register. 16 bits when **X=0** (native); when X=1 the high byte reads 0 |
| **Y** | 8 or 16 bit | Index register (same width rules as X) |
| **S** | 16 bit | Stack pointer. All stack accesses go to **bank $00**, effective address `S` (or `S+sr`). In emulation mode the high byte SH is forced to `$01` (stack = `$0100-$01FF`) |
| **D** | 16 bit | Direct page register; the 8-bit direct operand is added to D to form the effective address. Bank for direct addressing is always `$00` |
| **DBR** | 8 bit | Data bank — bank byte of absolute/long data accesses (with a 16-bit effective address). Reset: `$00` |
| **PBR** | 8 bit | Program bank — bank byte of instruction fetches and of `JMP (abs,X)`/`JSR (abs,X)` pointer tables. Reset: `$00`. `PHK` pushes it |
| **PC** | 16 bit | Program counter within PBR |
| **P** | 8 bit | Processor status (see 1.2). **E** (emulation) is not in P; it is exchanged with C by `XCE` |

### 1.2 Processor status (P) — flags and the M/X select bits

Bit order (7 to 0): **N V M X D I Z C**

| Flag | Name | Function |
|---|---|---|
| **N** | Negative | Set from the result MSB (bit 7 or 15) |
| **V** | Overflow | Signed overflow |
| **M** | Memory/Accumulator select | **M=0**: A is 16-bit, immediate/memory ALU operands are 16-bit. **M=1** (or E=1): 8-bit. Native mode only |
| **X** | Index select | **X=0**: X and Y are 16-bit. **X=1** (or E=1): 8-bit (high bytes forced to 0). Native mode only |
| **D** | Decimal | BCD mode for ADC/SBC. Cleared to 0 by any interrupt (binary mode, WDC section 7.12) |
| **I** | IRQ disable | IRQB masked when I=1. Set to 1 by interrupts |
| **Z** | Zero | Result was zero |
| **C** | Carry | Carry / not-borrow; also exchanged with E by `XCE` |

`REP #$20` clears M (16-bit A), `SEP #$20` sets M (8-bit A); `REP #$10`/`SEP #$10` control
X/Y width. `PLP` and `RTI` can also change M/X. M and X only exist in native mode (E=0):
in emulation mode they are permanently 1.

### 1.3 Native vs emulation mode (E)

`XCE` swaps C with the hidden **E** bit. Reset starts in **emulation mode (E=1)**, which
makes the CPU behave like a 6502 (8-bit A/X/Y, stack in page 1, B flag in pushed P).

| Aspect | Emulation (E=1) | Native (E=0) |
|---|---|---|
| A / X / Y width | 8 bit (M=X=1 forced) | set by M and X flags |
| Stack | `$0100-$01FF` (SH forced `$01`) | any address in bank `$00` (full 16-bit S) |
| Direct page | D used; indexed DP wraps in page 0 when DL=0 | full 16-bit D, no wrap |
| Interrupt pushes | P only (B=1 for BRK/COP, B=0 for IRQ/NMI) | PBR and P (B is not a real flag; pushed 0) |
| Vectors | Table 1.3b | Table 1.3a |

Switching native to emulation (WDC section 7.10) sets M=X=1, SH=`$01`, and forces the high
bytes of X and Y to `$00` — store them first if they matter. Low bytes of S/X/Y and A/B
survive.

**Table 1.3a — Native mode vectors (bank $00)**

| Vector | Address | Function |
|---|---|---|
| COP | `$00FFE4-5` | software (`COP`) |
| BRK | `$00FFE6-7` | software (`BRK`) |
| ABORT | `$00FFE8-9` | hardware ABORTB |
| NMI | `$00FFEA-B` | hardware NMIB |
| IRQ | `$00FFEE-F` | hardware IRQB |

**Table 1.3b — Emulation mode vectors (bank $00)**

| Vector | Address | Function |
|---|---|---|
| COP | `$00FFF4-5` | software |
| ABORT | `$00FFF8-9` | hardware |
| NMI | `$00FFFA-B` | hardware |
| RESET | `$00FFFC-D` | hardware |
| IRQ/BRK | `$00FFFE-F` | hardware IRQB + software `BRK` (B flag in stacked P separates them) |

On every interrupt/BRK/COP: D is cleared and I is set; PBR is cleared to `$00` (native mode
pushes the old PBR first; emulation mode does not). `RTI` must run in the same mode that was
active when the interrupt was taken (WDC section 7.11).

### 1.4 Addressing modes (Book I 4-4; WDC Tables 3-1 / 5-6)

| Symbol | Mode | Effective address | Bytes | Cycles |
|---|---|---|---|---|
| `#` | immediate | operand in instruction (width follows M/X) | 2 (3) | 2 (3) |
| `A` | accumulator | A itself (RMW on A) | 1 | 2 |
| `i` | implied | — | 1 | 2 |
| `d` | direct | `D + dp` (bank `$00`) | 2 | 3 |
| `d,x` / `d,y` | direct indexed | `D + dp + X/Y` | 2 | 4 |
| `(d)` | direct indirect | word at `D + dp` (bank `$00`) | 2 | 5 |
| `(d,x)` | direct indexed indirect | word at `D + dp + X` | 2 | 6 |
| `(d),y` | direct indirect indexed | word at `D + dp`, plus Y | 2 | 5 |
| `[d]` | direct indirect long | long at `D + dp` | 2 | 6 |
| `[d],y` | direct indirect long indexed | long at `D + dp`, plus Y | 2 | 6 |
| `d,s` | stack relative | `S + sr` | 2 | 4 |
| `(d,s),y` | stack relative indirect indexed | word at `S + sr`, plus Y (DBR) | 2 | 7 |
| `a` | absolute | `DBR:addr16` | 3 | 4 |
| `a,x` / `a,y` | absolute indexed | `DBR:addr16 + X/Y` | 3 | 4 |
| `al` | absolute long | `addr24` | 4 | 5 |
| `al,x` | absolute long indexed | `addr24 + X` | 4 | 5 |
| `(a)` | absolute indirect | vector word read at **bank $00** (see 3.3) | 3 | 5 |
| `(a,x)` | absolute indexed indirect | vector at **PBR**:`addr16 + X` (`JMP`/`JSR` only) | 3 | 6 |
| `r` | relative | `PC + disp8` (from next opcode) | 2 | 2 |
| `rl` | relative long | `PC + disp16` | 3 | 3 |
| `xyc` | block move | source/dest banks + X,Y,A count | 3 | 7 per byte |
| `s` | stack (push/pull/call) | `S`, bank `$00` | 1-3 | 3-8 |

**Cycle adjustments (WDC Table 3-1 notes):**

1. Page boundary: +1 cycle if the index crosses a page (in emulation mode; with a 16-bit
   index the extra cycle is always taken — silicon behavior confirmed in ares/bsnes).
2. Branch taken: +1 cycle (emulation mode: +1 more if the target page differs).
3. M=0 or X=0 (16-bit operation): +1 cycle; immediate operands grow 2 to 3 bytes (shown in
   parentheses throughout this document).
4. DL != 0: +1 cycle for all direct-page modes (`d`, `d,x`, `d,y`, `(d)`, `(d,x)`, `(d),y`,
   `[d]`, `[d],y`).
5. Read-modify-write with indexing: values already include the penalty in 1.5.

### 1.5 Complete instruction set

Bytes/cycles are the **M=X=1** baseline (WDC Table 5-4). Parentheses = value when the
operand is 16-bit (M=0 for accumulator/memory instructions, X=0 for index instructions).
Flags column is `N V M X D I Z C`; `.` = unchanged, `0`/`1` = forced, letter = set per
result (see 3.2).

#### 1.5.1 Loads — Flags: `N . . . . . Z .`

| Mnem | Mode | Op | Bytes | Cycles | Flags |
|---|---|---|---|---|---|
| LDA | `#` | `A9` | 2 (3) | 2 (3) | `N . . . . . Z .` |
| LDA | `d` | `A5` | 2 | 3 | `N . . . . . Z .` |
| LDA | `d,x` | `B5` | 2 | 4 | `N . . . . . Z .` |
| LDA | `a` | `AD` | 3 | 4 | `N . . . . . Z .` |
| LDA | `a,x` | `BD` | 3 | 4 | `N . . . . . Z .` |
| LDA | `a,y` | `B9` | 3 | 4 | `N . . . . . Z .` |
| LDA | `al` | `AF` | 4 | 5 | `N . . . . . Z .` |
| LDA | `al,x` | `BF` | 4 | 5 | `N . . . . . Z .` |
| LDA | `(d)` | `B2` | 2 | 5 | `N . . . . . Z .` |
| LDA | `(d,x)` | `A1` | 2 | 6 | `N . . . . . Z .` |
| LDA | `(d),y` | `B1` | 2 | 5 | `N . . . . . Z .` |
| LDA | `[d]` | `A7` | 2 | 6 | `N . . . . . Z .` |
| LDA | `[d],y` | `B7` | 2 | 6 | `N . . . . . Z .` |
| LDA | `d,s` | `A3` | 2 | 4 | `N . . . . . Z .` |
| LDA | `(d,s),y` | `B3` | 2 | 7 | `N . . . . . Z .` |
| LDX | `#` | `A2` | 2 (3) | 2 (3) | `N . . . . . Z .` |
| LDX | `d` | `A6` | 2 | 3 | `N . . . . . Z .` |
| LDX | `d,y` | `B6` | 2 | 4 | `N . . . . . Z .` |
| LDX | `a` | `AE` | 3 | 4 | `N . . . . . Z .` |
| LDX | `a,y` | `BE` | 3 | 4 | `N . . . . . Z .` |
| LDY | `#` | `A0` | 2 (3) | 2 (3) | `N . . . . . Z .` |
| LDY | `d` | `A4` | 2 | 3 | `N . . . . . Z .` |
| LDY | `d,x` | `B4` | 2 | 4 | `N . . . . . Z .` |
| LDY | `a` | `AC` | 3 | 4 | `N . . . . . Z .` |
| LDY | `a,x` | `BC` | 3 | 4 | `N . . . . . Z .` |

#### 1.5.2 Stores — Flags: `. . . . . . . .`

| Mnem | Mode | Op | Bytes | Cycles | Flags |
|---|---|---|---|---|---|
| STA | `d` | `85` | 2 | 3 | `. . . . . . . .` |
| STA | `d,x` | `95` | 2 | 4 | `. . . . . . . .` |
| STA | `a` | `8D` | 3 | 4 | `. . . . . . . .` |
| STA | `a,x` | `9D` | 3 | 5 | `. . . . . . . .` |
| STA | `a,y` | `99` | 3 | 5 | `. . . . . . . .` |
| STA | `al` | `8F` | 4 | 5 | `. . . . . . . .` |
| STA | `al,x` | `9F` | 4 | 5 | `. . . . . . . .` |
| STA | `(d)` | `92` | 2 | 5 | `. . . . . . . .` |
| STA | `(d,x)` | `81` | 2 | 6 | `. . . . . . . .` |
| STA | `(d),y` | `91` | 2 | 6 | `. . . . . . . .` |
| STA | `[d]` | `87` | 2 | 6 | `. . . . . . . .` |
| STA | `[d],y` | `97` | 2 | 6 | `. . . . . . . .` |
| STA | `d,s` | `83` | 2 | 4 | `. . . . . . . .` |
| STA | `(d,s),y` | `93` | 2 | 7 | `. . . . . . . .` |
| STX | `d` | `86` | 2 | 3 | `. . . . . . . .` |
| STX | `d,y` | `96` | 2 | 4 | `. . . . . . . .` |
| STX | `a` | `8E` | 3 | 4 | `. . . . . . . .` |
| STY | `d` | `84` | 2 | 3 | `. . . . . . . .` |
| STY | `d,x` | `94` | 2 | 4 | `. . . . . . . .` |
| STY | `a` | `8C` | 3 | 4 | `. . . . . . . .` |
| STZ | `d` | `64` | 2 | 3 | `. . . . . . . .` |
| STZ | `d,x` | `74` | 2 | 4 | `. . . . . . . .` |
| STZ | `a` | `9C` | 3 | 4 | `. . . . . . . .` |
| STZ | `a,x` | `9E` | 3 | 5 | `. . . . . . . .` |

#### 1.5.3 Register transfers

| Mnem | Mode | Op | Bytes | Cycles | Flags | Operation |
|---|---|---|---|---|---|---|
| TAX | `i` | `AA` | 1 | 2 | `N . . . . . Z .` | A to X |
| TAY | `i` | `A8` | 1 | 2 | `N . . . . . Z .` | A to Y |
| TXA | `i` | `8A` | 1 | 2 | `N . . . . . Z .` | X to A |
| TYA | `i` | `98` | 1 | 2 | `N . . . . . Z .` | Y to A |
| TSX | `i` | `BA` | 1 | 2 | `N . . . . . Z .` | S to X |
| TXS | `i` | `9A` | 1 | 2 | `. . . . . . . .` | X to S (no flags) |
| TXY | `i` | `9B` | 1 | 2 | `N . . . . . Z .` | X to Y |
| TYX | `i` | `BB` | 1 | 2 | `N . . . . . Z .` | Y to X |
| TCD | `i` | `5B` | 1 | 2 | `N . . . . . Z .` | C to D (always 16-bit) |
| TDC | `i` | `7B` | 1 | 2 | `N . . . . . Z .` | D to C (always 16-bit) |
| TCS | `i` | `1B` | 1 | 2 | `. . . . . . . .` | C to S (always 16-bit; SH forced `$01` if E=1) |
| TSC | `i` | `3B` | 1 | 2 | `N . . . . . Z .` | S to C (always 16-bit) |
| XBA | `i` | `EB` | 1 | 3 | `N . . . . . Z .` | A <-> B |
| XCE | `i` | `FB` | 1 | 2 | `. . . . . . C` | C <-> E (C becomes old E) |

#### 1.5.4 Stack — pushes: Flags `. . . . . . . .`; pulls of A/X/Y/D/B: `N . . . . . Z .`

| Mnem | Mode | Op | Bytes | Cycles | Flags | Operation |
|---|---|---|---|---|---|---|
| PHA | `s` | `48` | 1 | 3 | `. . . . . . . .` | push A |
| PHP | `s` | `08` | 1 | 3 | `. . . . . . . .` | push P |
| PHX | `s` | `DA` | 1 | 3 | `. . . . . . . .` | push X |
| PHY | `s` | `5A` | 1 | 3 | `. . . . . . . .` | push Y |
| PHB | `s` | `8B` | 1 | 3 | `. . . . . . . .` | push DBR |
| PHD | `s` | `0B` | 1 | 4 | `. . . . . . . .` | push D (2 bytes) |
| PHK | `s` | `4B` | 1 | 3 | `. . . . . . . .` | push PBR |
| PLA | `s` | `68` | 1 | 4 | `N . . . . . Z .` | pull A |
| PLP | `s` | `28` | 1 | 4 | `N V M X D I Z C` | pull P (may change M/X) |
| PLX | `s` | `FA` | 1 | 4 | `N . . . . . Z .` | pull X |
| PLY | `s` | `7A` | 1 | 4 | `N . . . . . Z .` | pull Y |
| PLB | `s` | `AB` | 1 | 4 | `N . . . . . Z .` | pull DBR |
| PLD | `s` | `2B` | 1 | 5 | `N . . . . . Z .` | pull D (2 bytes) |
| PEA | `s` | `F4` | 3 | 5 | `. . . . . . . .` | push 16-bit immediate |
| PEI | `(d)` | `D4` | 2 | 6 | `. . . . . . . .` | push word at `D+dp` |
| PER | `rl` | `62` | 3 | 6 | `. . . . . . . .` | push `PC + disp16` |

#### 1.5.5 Arithmetic

ADC/SBC flags: `N V . . . . Z C`. CMP/CPX/CPY: `N . . . . . Z C`.
INC/DEC/INX/DEX/INY/DEY: `N . . . . . Z .`. M=0: +1 cycle (+1 byte for `#`).

| Mnem | Mode | Op | Bytes | Cycles | Flags |
|---|---|---|---|---|---|
| ADC | `#` | `69` | 2 (3) | 2 (3) | `N V . . . . Z C` |
| ADC | `d` | `65` | 2 | 3 | `N V . . . . Z C` |
| ADC | `d,x` | `75` | 2 | 4 | `N V . . . . Z C` |
| ADC | `a` | `6D` | 3 | 4 | `N V . . . . Z C` |
| ADC | `a,x` | `7D` | 3 | 4 | `N V . . . . Z C` |
| ADC | `a,y` | `79` | 3 | 4 | `N V . . . . Z C` |
| ADC | `al` | `6F` | 4 | 5 | `N V . . . . Z C` |
| ADC | `al,x` | `7F` | 4 | 5 | `N V . . . . Z C` |
| ADC | `(d)` | `72` | 2 | 5 | `N V . . . . Z C` |
| ADC | `(d,x)` | `61` | 2 | 6 | `N V . . . . Z C` |
| ADC | `(d),y` | `71` | 2 | 5 | `N V . . . . Z C` |
| ADC | `[d]` | `67` | 2 | 6 | `N V . . . . Z C` |
| ADC | `[d],y` | `77` | 2 | 6 | `N V . . . . Z C` |
| ADC | `d,s` | `63` | 2 | 4 | `N V . . . . Z C` |
| ADC | `(d,s),y` | `73` | 2 | 7 | `N V . . . . Z C` |
| SBC | `#` | `E9` | 2 (3) | 2 (3) | `N V . . . . Z C` |
| SBC | `d` | `E5` | 2 | 3 | `N V . . . . Z C` |
| SBC | `d,x` | `F5` | 2 | 4 | `N V . . . . Z C` |
| SBC | `a` | `ED` | 3 | 4 | `N V . . . . Z C` |
| SBC | `a,x` | `FD` | 3 | 4 | `N V . . . . Z C` |
| SBC | `a,y` | `F9` | 3 | 4 | `N V . . . . Z C` |
| SBC | `al` | `EF` | 4 | 5 | `N V . . . . Z C` |
| SBC | `al,x` | `FF` | 4 | 5 | `N V . . . . Z C` |
| SBC | `(d)` | `F2` | 2 | 5 | `N V . . . . Z C` |
| SBC | `(d,x)` | `E1` | 2 | 6 | `N V . . . . Z C` |
| SBC | `(d),y` | `F1` | 2 | 5 | `N V . . . . Z C` |
| SBC | `[d]` | `E7` | 2 | 6 | `N V . . . . Z C` |
| SBC | `[d],y` | `F7` | 2 | 6 | `N V . . . . Z C` |
| SBC | `d,s` | `E3` | 2 | 4 | `N V . . . . Z C` |
| SBC | `(d,s),y` | `F3` | 2 | 7 | `N V . . . . Z C` |
| CMP | `#` | `C9` | 2 (3) | 2 (3) | `N . . . . . Z C` |
| CMP | `d` | `C5` | 2 | 3 | `N . . . . . Z C` |
| CMP | `d,x` | `D5` | 2 | 4 | `N . . . . . Z C` |
| CMP | `a` | `CD` | 3 | 4 | `N . . . . . Z C` |
| CMP | `a,x` | `DD` | 3 | 4 | `N . . . . . Z C` |
| CMP | `a,y` | `D9` | 3 | 4 | `N . . . . . Z C` |
| CMP | `al` | `CF` | 4 | 5 | `N . . . . . Z C` |
| CMP | `al,x` | `DF` | 4 | 5 | `N . . . . . Z C` |
| CMP | `(d)` | `D2` | 2 | 5 | `N . . . . . Z C` |
| CMP | `(d,x)` | `C1` | 2 | 6 | `N . . . . . Z C` |
| CMP | `(d),y` | `D1` | 2 | 5 | `N . . . . . Z C` |
| CMP | `[d]` | `C7` | 2 | 6 | `N . . . . . Z C` |
| CMP | `[d],y` | `D7` | 2 | 6 | `N . . . . . Z C` |
| CMP | `d,s` | `C3` | 2 | 4 | `N . . . . . Z C` |
| CMP | `(d,s),y` | `D3` | 2 | 7 | `N . . . . . Z C` |
| CPX | `#` | `E0` | 2 (3) | 2 (3) | `N . . . . . Z C` |
| CPX | `d` | `E4` | 2 | 3 | `N . . . . . Z C` |
| CPX | `a` | `EC` | 3 | 4 | `N . . . . . Z C` |
| CPY | `#` | `C0` | 2 (3) | 2 (3) | `N . . . . . Z C` |
| CPY | `d` | `C4` | 2 | 3 | `N . . . . . Z C` |
| CPY | `a` | `CC` | 3 | 4 | `N . . . . . Z C` |
| INC | `A` | `1A` | 1 | 2 | `N . . . . . Z .` |
| INC | `d` | `E6` | 2 | 5 | `N . . . . . Z .` |
| INC | `d,x` | `F6` | 2 | 6 | `N . . . . . Z .` |
| INC | `a` | `EE` | 3 | 6 | `N . . . . . Z .` |
| INC | `a,x` | `FE` | 3 | 7 | `N . . . . . Z .` |
| DEC | `A` | `3A` | 1 | 2 | `N . . . . . Z .` |
| DEC | `d` | `C6` | 2 | 5 | `N . . . . . Z .` |
| DEC | `d,x` | `D6` | 2 | 6 | `N . . . . . Z .` |
| DEC | `a` | `CE` | 3 | 6 | `N . . . . . Z .` |
| DEC | `a,x` | `DE` | 3 | 7 | `N . . . . . Z .` |
| INX | `i` | `E8` | 1 | 2 | `N . . . . . Z .` |
| INY | `i` | `C8` | 1 | 2 | `N . . . . . Z .` |
| DEX | `i` | `CA` | 1 | 2 | `N . . . . . Z .` |
| DEY | `i` | `88` | 1 | 2 | `N . . . . . Z .` |

#### 1.5.6 Logic

AND/ORA/EOR flags `N . . . . . Z .`. BIT (memory): `N V . . . . Z .` (N,V from memory
bits 7/6, Z from `A AND M`). BIT `#`: N and V come from the immediate operand (bits 7/6,
or 15/14 when M=0) — WDC Table 5-5 note 2.

| Mnem | Mode | Op | Bytes | Cycles | Flags |
|---|---|---|---|---|---|
| AND | `#` | `29` | 2 (3) | 2 (3) | `N . . . . . Z .` |
| AND | `d` | `25` | 2 | 3 | `N . . . . . Z .` |
| AND | `d,x` | `35` | 2 | 4 | `N . . . . . Z .` |
| AND | `a` | `2D` | 3 | 4 | `N . . . . . Z .` |
| AND | `a,x` | `3D` | 3 | 4 | `N . . . . . Z .` |
| AND | `a,y` | `39` | 3 | 4 | `N . . . . . Z .` |
| AND | `al` | `2F` | 4 | 5 | `N . . . . . Z .` |
| AND | `al,x` | `3F` | 4 | 5 | `N . . . . . Z .` |
| AND | `(d)` | `32` | 2 | 5 | `N . . . . . Z .` |
| AND | `(d,x)` | `21` | 2 | 6 | `N . . . . . Z .` |
| AND | `(d),y` | `31` | 2 | 5 | `N . . . . . Z .` |
| AND | `[d]` | `27` | 2 | 6 | `N . . . . . Z .` |
| AND | `[d],y` | `37` | 2 | 6 | `N . . . . . Z .` |
| AND | `d,s` | `23` | 2 | 4 | `N . . . . . Z .` |
| AND | `(d,s),y` | `33` | 2 | 7 | `N . . . . . Z .` |
| ORA | `#` | `09` | 2 (3) | 2 (3) | `N . . . . . Z .` |
| ORA | `d` | `05` | 2 | 3 | `N . . . . . Z .` |
| ORA | `d,x` | `15` | 2 | 4 | `N . . . . . Z .` |
| ORA | `a` | `0D` | 3 | 4 | `N . . . . . Z .` |
| ORA | `a,x` | `1D` | 3 | 4 | `N . . . . . Z .` |
| ORA | `a,y` | `19` | 3 | 4 | `N . . . . . Z .` |
| ORA | `al` | `0F` | 4 | 5 | `N . . . . . Z .` |
| ORA | `al,x` | `1F` | 4 | 5 | `N . . . . . Z .` |
| ORA | `(d)` | `12` | 2 | 5 | `N . . . . . Z .` |
| ORA | `(d,x)` | `01` | 2 | 6 | `N . . . . . Z .` |
| ORA | `(d),y` | `11` | 2 | 5 | `N . . . . . Z .` |
| ORA | `[d]` | `07` | 2 | 6 | `N . . . . . Z .` |
| ORA | `[d],y` | `17` | 2 | 6 | `N . . . . . Z .` |
| ORA | `d,s` | `03` | 2 | 4 | `N . . . . . Z .` |
| ORA | `(d,s),y` | `13` | 2 | 7 | `N . . . . . Z .` |
| EOR | `#` | `49` | 2 (3) | 2 (3) | `N . . . . . Z .` |
| EOR | `d` | `45` | 2 | 3 | `N . . . . . Z .` |
| EOR | `d,x` | `55` | 2 | 4 | `N . . . . . Z .` |
| EOR | `a` | `4D` | 3 | 4 | `N . . . . . Z .` |
| EOR | `a,x` | `5D` | 3 | 4 | `N . . . . . Z .` |
| EOR | `a,y` | `59` | 3 | 4 | `N . . . . . Z .` |
| EOR | `al` | `4F` | 4 | 5 | `N . . . . . Z .` |
| EOR | `al,x` | `5F` | 4 | 5 | `N . . . . . Z .` |
| EOR | `(d)` | `52` | 2 | 5 | `N . . . . . Z .` |
| EOR | `(d,x)` | `41` | 2 | 6 | `N . . . . . Z .` |
| EOR | `(d),y` | `51` | 2 | 5 | `N . . . . . Z .` |
| EOR | `[d]` | `47` | 2 | 6 | `N . . . . . Z .` |
| EOR | `[d],y` | `57` | 2 | 6 | `N . . . . . Z .` |
| EOR | `d,s` | `43` | 2 | 4 | `N . . . . . Z .` |
| EOR | `(d,s),y` | `53` | 2 | 7 | `N . . . . . Z .` |
| BIT | `#` | `89` | 2 (3) | 2 (3) | `N V . . . . Z .` |
| BIT | `d` | `24` | 2 | 3 | `N V . . . . Z .` |
| BIT | `d,x` | `34` | 2 | 4 | `N V . . . . Z .` |
| BIT | `a` | `2C` | 3 | 4 | `N V . . . . Z .` |
| BIT | `a,x` | `3C` | 3 | 4 | `N V . . . . Z .` |

#### 1.5.7 Shifts and rotates — Flags: `N . . . . . Z C` (LSR forces N=0)

| Mnem | Mode | Op | Bytes | Cycles | Flags | Operation |
|---|---|---|---|---|---|---|
| ASL | `A` | `0A` | 1 | 2 | `N . . . . . Z C` | C = bit7; shift left, 0 into bit0 |
| ASL | `d` | `06` | 2 | 5 | `N . . . . . Z C` | |
| ASL | `d,x` | `16` | 2 | 6 | `N . . . . . Z C` | |
| ASL | `a` | `0E` | 3 | 6 | `N . . . . . Z C` | |
| ASL | `a,x` | `1E` | 3 | 7 | `N . . . . . Z C` | |
| LSR | `A` | `4A` | 1 | 2 | `0 . . . . . Z C` | 0 into bit7; shift right, bit0 to C |
| LSR | `d` | `46` | 2 | 5 | `0 . . . . . Z C` | |
| LSR | `d,x` | `56` | 2 | 6 | `0 . . . . . Z C` | |
| LSR | `a` | `4E` | 3 | 6 | `0 . . . . . Z C` | |
| LSR | `a,x` | `5E` | 3 | 7 | `0 . . . . . Z C` | |
| ROL | `A` | `2A` | 1 | 2 | `N . . . . . Z C` | rotate left through C |
| ROL | `d` | `26` | 2 | 5 | `N . . . . . Z C` | |
| ROL | `d,x` | `36` | 2 | 6 | `N . . . . . Z C` | |
| ROL | `a` | `2E` | 3 | 6 | `N . . . . . Z C` | |
| ROL | `a,x` | `3E` | 3 | 7 | `N . . . . . Z C` | |
| ROR | `A` | `6A` | 1 | 2 | `N . . . . . Z C` | rotate right through C |
| ROR | `d` | `66` | 2 | 5 | `N . . . . . Z C` | |
| ROR | `d,x` | `76` | 2 | 6 | `N . . . . . Z C` | |
| ROR | `a` | `6E` | 3 | 6 | `N . . . . . Z C` | |
| ROR | `a,x` | `7E` | 3 | 7 | `N . . . . . Z C` | |

#### 1.5.8 Test and modify bits — Flags: `. . . . . . Z .` (Z from `A AND M` before modify)

| Mnem | Mode | Op | Bytes | Cycles | Flags | Operation |
|---|---|---|---|---|---|---|
| TSB | `d` | `04` | 2 | 5 | `. . . . . . Z .` | `M = M OR A` |
| TSB | `a` | `0C` | 3 | 6 | `. . . . . . Z .` | |
| TRB | `d` | `14` | 2 | 5 | `. . . . . . Z .` | `M = M AND NOT A` |
| TRB | `a` | `1C` | 3 | 6 | `. . . . . . Z .` | |

#### 1.5.9 Branches — Flags: `. . . . . . . .` (cycles shown not-taken; taken = +1)

| Mnem | Op | Bytes | Cycles | Condition |
|---|---|---|---|---|
| BPL | `10` | 2 | 2 (+1) | N=0 |
| BMI | `30` | 2 | 2 (+1) | N=1 |
| BVC | `50` | 2 | 2 (+1) | V=0 |
| BVS | `70` | 2 | 2 (+1) | V=1 |
| BCC | `90` | 2 | 2 (+1) | C=0 |
| BCS | `B0` | 2 | 2 (+1) | C=1 |
| BNE | `D0` | 2 | 2 (+1) | Z=0 |
| BEQ | `F0` | 2 | 2 (+1) | Z=1 |
| BRA | `80` | 2 | 3 | always |
| BRL | `82` | 3 | 4 | always (16-bit displacement) |

#### 1.5.10 Jumps and subroutines — Flags: `. . . . . . . .`

| Mnem | Mode | Op | Bytes | Cycles | Operation |
|---|---|---|---|---|---|
| JMP | `a` | `4C` | 3 | 3 | PC = addr16 (PBR unchanged) |
| JMP | `(a)` | `6C` | 3 | 5 | PC = word at **bank $00**:addr16 |
| JMP | `(a,x)` | `7C` | 3 | 6 | PC = word at **PBR**:(addr16+X) |
| JML | `al` | `5C` | 4 | 4 | PBR:PC = addr24 |
| JML | `(a)` | `DC` | 3 | 6 | PBR:PC = long at bank $00:addr16 (page-wrap bug, 3.3) |
| JSR | `a` | `20` | 3 | 6 | push return-1, PC = addr16 |
| JSR | `(a,x)` | `FC` | 3 | 8 | push return-1, PC = word at PBR:(addr16+X) |
| JSL | `al` | `22` | 4 | 8 | push PBR:return-1, PBR:PC = addr24 |
| RTS | `s` | `60` | 1 | 6 | pull PC (return +1) |
| RTL | `s` | `6B` | 1 | 6 | pull PC and PBR (return +1) |
| RTI | `s` | `40` | 1 | 7 | pull P (and PBR if E=0), pull PC |

#### 1.5.11 Block move (7 cycles per byte moved; A = number of bytes - 1)

| Mnem | Mode | Op | Bytes | Cycles | Operation |
|---|---|---|---|---|---|
| MVN | `xyc` | `54` | 3 | 7/byte | byte X to Y, X++ Y++ A-- until A wraps; DBR = dest bank |
| MVP | `xyc` | `44` | 3 | 7/byte | same, descending (X-- Y--) |

Machine encoding is `54/44 <dest bank> <src bank>` — **reversed** relative to the usual
assembler source order `MVN srcbk,destbk` (WDC section 7.18: DBR is loaded with the second
byte of the instruction = destination bank).

#### 1.5.12 Flag operations — Flags as listed (`N V M X D I Z C`)

| Mnem | Op | Bytes | Cycles | Flags | Operation |
|---|---|---|---|---|---|
| CLC | `18` | 1 | 2 | `. . . . . . . 0` | C=0 |
| SEC | `38` | 1 | 2 | `. . . . . . . 1` | C=1 |
| CLD | `D8` | 1 | 2 | `. . . . 0 . .` | D=0 |
| SED | `F8` | 1 | 2 | `. . . . 1 . .` | D=1 |
| CLI | `58` | 1 | 2 | `. . . . . 0 .` | I=0 |
| SEI | `78` | 1 | 2 | `. . . . . 1 .` | I=1 |
| CLV | `B8` | 1 | 2 | `. 0 . . . . .` | V=0 |
| REP | `C2` | 2 | 3 | `N V M X D I Z C` | P = P AND NOT imm |
| SEP | `E2` | 2 | 3 | `N V M X D I Z C` | P = P OR imm |

#### 1.5.13 System control

| Mnem | Mode | Op | Bytes | Cycles | Flags | Operation |
|---|---|---|---|---|---|---|
| BRK | `#` | `00` | 2 | 7 | `. . . . 0 1 . .` | software interrupt; second byte = signature |
| COP | `#` | `02` | 2 | 7 | `. . . . 0 1 . .` | coprocessor interrupt; second byte = signature |
| NOP | `i` | `EA` | 1 | 2 | `. . . . . . . .` | no operation |
| WAI | `i` | `CB` | 1 | 3 | `. . . . . . . .` | pull RDY low, wait for NMIB/IRQB/RESB |
| STP | `i` | `DB` | 1 | 3 | `. . . . . . . .` | stop clock; only RESB restarts |
| WDM | `#` | `42` | 2 | 2 | `. . . . . . . .` | reserved ("William D. Mensch"); 2-byte NOP |

### 1.6 Opcode matrix (16 x 16, all 256 opcodes)

Mode symbols per 1.4. Values assume M=X=1; see 1.5 for 16-bit variants.

| | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | A | B | C | D | E | F |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **0** | BRK # | ORA (d,x) | COP # | ORA d,s | TSB d | ORA d | ASL d | ORA [d] | PHP s | ORA # | ASL A | PHD s | TSB a | ORA a | ASL a | ORA al |
| **1** | BPL r | ORA (d),y | ORA (d) | ORA (d,s),y | TRB d | ORA d,x | ASL d,x | ORA [d],y | CLC i | ORA a,y | INC A | TCS i | TRB a | ORA a,x | ASL a,x | ORA al,x |
| **2** | JSR a | AND (d,x) | JSL al | AND d,s | BIT d | AND d | ROL d | AND [d] | PLP s | AND # | ROL A | PLD s | BIT a | AND a | ROL a | AND al |
| **3** | BMI r | AND (d),y | AND (d) | AND (d,s),y | BIT d,x | AND d,x | ROL d,x | AND [d],y | SEC i | AND a,y | DEC A | TSC i | BIT a,x | AND a,x | ROL a,x | AND al,x |
| **4** | RTI s | EOR (d,x) | WDM # | EOR d,s | MVP xyc | EOR d | LSR d | EOR [d] | PHA s | EOR # | LSR A | PHK s | JMP a | EOR a | LSR a | EOR al |
| **5** | BVC r | EOR (d),y | EOR (d) | EOR (d,s),y | MVN xyc | EOR d,x | LSR d,x | EOR [d],y | CLI i | EOR a,y | PHY s | TCD i | JML al | EOR a,x | LSR a,x | EOR al,x |
| **6** | RTS s | ADC (d,x) | PER rl | ADC d,s | STZ d | ADC d | ROR d | ADC [d] | PLA s | ADC # | ROR A | RTL s | JMP (a) | ADC a | ROR a | ADC al |
| **7** | BVS r | ADC (d),y | ADC (d) | ADC (d,s),y | STZ d,x | ADC d,x | ROR d,x | ADC [d],y | SEI i | ADC a,y | PLY s | TDC i | JMP (a,x) | ADC a,x | ROR a,x | ADC al,x |
| **8** | BRA r | STA (d,x) | BRL rl | STA d,s | STY d | STA d | STX d | STA [d] | DEY i | BIT # | TXA i | PHB s | STY a | STA a | STX a | STA al |
| **9** | BCC r | STA (d),y | STA (d) | STA (d,s),y | STY d,x | STA d,x | STX d,y | STA [d],y | TYA i | STA a,y | TXS i | TXY i | STZ a | STA a,x | STZ a,x | STA al,x |
| **A** | LDY # | LDA (d,x) | LDX # | LDA d,s | LDY d | LDA d | LDX d | LDA [d] | TAY i | LDA # | TAX i | PLB s | LDY a | LDA a | LDX a | LDA al |
| **B** | BCS r | LDA (d),y | LDA (d) | LDA (d,s),y | LDY d,x | LDA d,x | LDX d,y | LDA [d],y | CLV i | LDA a,y | TSX i | TYX i | LDY a,x | LDA a,x | LDX a,y | LDA al,x |
| **C** | CPY # | CMP (d,x) | REP # | CMP d,s | CPY d | CMP d | DEC d | CMP [d] | INY i | CMP # | DEX i | WAI i | CPY a | CMP a | DEC a | CMP al |
| **D** | BNE r | CMP (d),y | CMP (d) | CMP (d,s),y | PEI (d) | CMP d,x | DEC d,x | CMP [d],y | CLD i | CMP a,y | PHX s | STP i | JML (a) | CMP a,x | DEC a,x | CMP al,x |
| **E** | CPX # | SBC (d,x) | SEP # | SBC d,s | CPX d | SBC d | INC d | SBC [d] | INX i | SBC # | NOP i | XBA i | CPX a | SBC a | INC a | SBC al |
| **F** | BEQ r | SBC (d),y | SBC (d) | SBC (d,s),y | PEA s | SBC d,x | INC d,x | SBC [d],y | SED i | SBC a,y | PLX s | XCE i | JSR (a,x) | SBC a,x | INC a,x | SBC al,x |

### 1.7 Differences among 6502, 65C02 and 65C816 (Book I 4-8; WDC Table 7-1)

**6502 to 65C02 (what the 65C02 adds/fixes):**

- New instructions: `BRA`, `PHX`, `PHY`, `PLX`, `PLY`, `STZ`, `TRB`, `TSB`, `INC A`/`DEC A`,
  `BIT #`, `BIT d,x`, `BIT a,x`, `JMP (a,x)`, `WAI`, `STP`; new `(d)` indirect mode
  (`ORA (d)` etc.).
- Fixes: `JMP (abs)` no longer wraps the pointer fetch within a page; decimal-mode N/Z/V
  become valid; D is cleared on interrupts (NMOS 6502 leaves it unchanged); RMW
  instructions no longer double-write on the bus; RDY stops the CPU during writes.
- Rockwell/WDC **W65C02S** adds bit ops `RMB`/`SMB` (`dp.bit`) and `BBR`/`BBS`
  (`dp.bit,rel`).

**65C02 to 65C816 (WDC Table 5-5 marks these "new W65C816 instructions"):**

- New instructions: `BRL`, `COP`, `JML`, `JSL`, `MVN`, `MVP`, `PEA`, `PEI`, `PER`, `PHB`,
  `PHD`, `PHK`, `PLB`, `PLD`, `RTL`, `REP`, `SEP`, `TCD`, `TCS`, `TDC`, `TSC`, `TXY`, `TYX`,
  `WDM`, `XBA`, `XCE`.
- New addressing modes: `al`, `al,x` (24-bit), `d,s`, `(d,s),y` (stack relative), `[d]`,
  `[d],y` (indirect long), `rl` (relative long).
- 8/16-bit operation of A, X, Y controlled by M and X; 24-bit addressing via PBR/DBR; the
  `D` direct-page register replaces the fixed zero page; 16-bit stack pointer.
- **Opcode re-use gotcha:** the Rockwell bit-op opcodes (`RMB/SMB/BBR/BBS`) decode as
  long-indirect loads/stores on the 65C816 (`ORA [d]`, `STA [d]`, `ORA al`, `STA al`, ...).
  A disassembler must not mix the two encodings.
- Timing differences (WDC Table 7-1): the `ASL a,x` family takes 6 cycles on 6502/65C02
  without page cross but 7 on 65C816; `JMP (abs)` is 5 cycles with fixed paging on the
  65C02/65C816; a branch across a page costs an extra cycle only in emulation mode.

### 1.8 Restrictions and application information (Book I 4-9; WDC section 7)

- **Mode switch side effects (WDC 7.10):** native to emulation forces M=X=1, SH=`$01`, and
  clears the high bytes of X and Y. Save them first.
- **REP/SEP cannot modify M/X in emulation mode** (WDC 7.8.3): M and X stay 1 while E=1.
- **MVN/MVP in emulation mode** can only move data within `$0000-$00FF` (8-bit X/Y).
  MVN/MVP set **DBR to the destination bank** (WDC 7.18) and cost **7 cycles per byte**
  (A = byte count - 1; the instruction repeats internally).
- **Interrupts always clear D and set I** (WDC 7.12); native mode pushes PBR, emulation
  mode does not (WDC 7.11). Execute `RTI` in the same mode the interrupt occurred in.
- **BRK/COP are 2-byte instructions** — the second byte is a signature (WDC 7.22); `RTI`
  returns past it. COP signatures `$00-$7F` are user-defined, `$80-$FF` reserved (WDC 7.15).
- **WAI (WDC 7.13):** pulls RDY low until NMIB/IRQB/RESB; with I=1 an IRQB resumes execution
  at the next instruction without taking the IRQ vector. **STP (WDC 7.14)** stops PHI2 and
  only RESB restarts the CPU — on the SNES this means a dead machine; never use it.
- **Stack wrap in emulation mode (WDC 7.1):** `JSL`, `JSR (a,x)`, `PEA`, `PEI`, `PER`,
  `PHD`, `PLD`, `RTL` can increment/decrement S beyond `$01FF` when accessing 2-3 bytes
  (they wrap within bank 0, not page 1).
- **Direct addressing quirks in emulation mode (WDC 7.2):** with DL=0 the direct page is
  `$0000-$00FF` (except `[d]`, `[d],y`, `PEI` which can wrap into the next page); with
  DL!=0 the effective range is the full 16-bit D.
- **`(d,x)` wrap bug:** in emulation mode with DL!=0 the high byte of the sum wraps within
  the page (confirmed in the ares/bsnes cores).
- **Indirect jump banks (WDC 7.9):** `JMP (a)` and `JML (a)` read their vector from **bank
  $00**; `JMP (a,x)` and `JSR (a,x)` read from **PBR**.
- **Transfers are 16-bit** for `TCS`, `TSC`, `TCD`, `TDC` regardless of M; `PHP`/`PLP` are
  always 8-bit (WDC 7.20/7.21).
- **B register persistence (WDC 7.23):** switching 8-bit to 16-bit accumulator does not
  clear B — e.g. `LDA #$2345` ... `SEP #$20` `LDA #$01` then `REP #$20` gives A=$2301.
- **WDM** is reserved for future CPUs and is a 2-byte NOP (WDC 7.16); `NOP` (`EA`) is the
  only true 1-byte no-op.

## 2. SPC700 (S-SMP) — sound CPU instruction set

The SNES sound source is driven by a Sony SPC700-series CPU (the S-SMP) running at
1.024 MHz with 64 KiB of address space (Book I 3-8). All 256 opcodes are defined (the
standby/sleep modes are the only unusable functions, Book I Appendix C.1). Book I
Appendix C documents the whole command set in groups (Tables C-4 to C-20) — the same
grouping is used below.

### 2.1 Registers (Book I 3-8.1)

| Register | Size | Function |
|---|---|---|
| **A** | 8 bit | Accumulator. In 16-bit operations forms the low byte of (Y,A) |
| **X** | 8 bit | Index / general register; divisor for `DIV`; index for `(X)` modes |
| **Y** | 8 bit | Index / general register; high byte of (Y,A); multiplicand for `MUL` |
| **YA** | 16 bit | Pseudo-register: Y = high byte, A = low byte (16-bit ops, `MUL`, `DIV`) |
| **SP** | 8 bit | Stack pointer; stack lives at `$0100+SP` (page 1 only). Push: write then SP--. Pull: SP++ then read |
| **PC** | 16 bit | Program counter (64 KiB flat space). Reset vector `$FFFE/$FFFF` |
| **PSW** | 8 bit | Program status word (flags, see 2.2) |

### 2.2 Program status word (PSW)

Bit order (7 to 0): **N V P B H I Z C**

| Flag | Name | Function |
|---|---|---|
| **N** | Negative | Result MSB (bit 7, or bit 15 for 16-bit ops) |
| **V** | Overflow | Signed overflow (also set when H is set, per Book I 8.1.6) |
| **P** | Direct page | **P=0**: direct page = `$0000-$00FF`. **P=1**: `$0100-$01FF` |
| **B** | Break | Set by `BRK` (pushed PSW); distinguish software/hardware breaks |
| **H** | Half carry | Carry from bit 3 to 4 (BCD helpers `DAA`/`DAS`); cleared by `CLRV` |
| **I** | Interrupt enable | `EI`/`DI`. No interrupt sources exist on the SNES S-SMP, so it only affects PSW (2.9) |
| **Z** | Zero | Result was zero (checked on 16-bit results too) |
| **C** | Carry | Carry / not-borrow; also the bit accumulator for boolean bit operations |

Reset: PSW is cleared (Book I 8.1.6 prints the reset value as all-zero). `C` doubles as
the one-bit accumulator for the `AND1`/`OR1`/`EOR1`/`MOV1`/`NOT1` bit commands.

### 2.3 Memory space and addressing modes (Book I 3-8.2)

64 KiB flat space. `$0000-$00FF` = direct page 0, `$0100-$01FF` = direct page 1 / stack.
`$00F0-$00FF` are S-SMP hardware registers (TEST, control, DSP address/data, timers,
counter, communication ports) — writes there have side effects. `$FFC0-$FFFF` is the
64-byte IPL ROM (boot loader; reset vector `$FFFE/$FFFF`).

| Syntax (Book I) | Mode | Effective address | Bytes |
|---|---|---|---|
| `#imm` | immediate | operand byte | 2 |
| `dp` | direct page | `(P ? $0100 : $0000) + dp` | 2 |
| `dp+X`, `dp+Y` | direct page indexed | page base + dp + X/Y (8-bit wrap inside the page) | 2 |
| `(X)`, `(Y)` | indirect via index | page base + X/Y | 1 |
| `(X)+` | indirect auto-increment | page base + X, then X++ | 1 |
| `[dp+X]` | indexed indirect | word at page base + dp + X | 2 |
| `[dp]+Y` | indirect indexed | (word at page base + dp) + Y | 2 |
| `!abs` | absolute | `$0000-$FFFF` | 3 |
| `!abs+X`, `!abs+Y` | absolute indexed | abs + X/Y | 3 |
| `rel` | relative | PC + signed 8-bit (from next opcode) | 2 |
| `dp.bit` | direct page bit | bit 0-7 of a `$0000-$00FF` byte (bit number is opcode-encoded) | 2 |
| `dp.bit.rel` | bit and relative | test dp.bit then branch | 3 |
| `mem.bit` | absolute boolean bit | bit of `$0000-$1FFF` (addr 13-15 = bit number) | 3 |
| `upage` | page call | `PCALL $FF00+u` | 2 |
| `n` | vector call | `TCALL n`, vector at `$FFDE - 2*n` | 1 |
| stack | push/pop/call | `$0100+SP` | 1-3 |

All 8-bit addresses (dp, (X), (Y), [dp] pointers) are relocated by P and wrap within the
selected 256-byte page; 16-bit addresses (`!abs`) and word pointers are not affected.

### 2.4 Complete instruction set

Flags column is `N V P B H I Z C` (3.2). Cycles for conditional branches are
`not-taken/taken` (Book I Table C-2 note). Operand notation is Book I Appendix C style:
`!` marks a 16-bit absolute address, `dp` a direct-page offset, `mem.bit`/`dp.bit` a bit
address.

#### 2.4.1 8-bit data transmission (Book I Tables C-4 to C-6)

| Mnem | Operand | Op | Bytes | Cycles | Flags | Operation |
|---|---|---|---|---|---|---|
| MOV | `A,#imm` | `E8` | 2 | 2 | `N . . . . . Z .` | A = imm |
| MOV | `A,X` | `7D` | 1 | 2 | `N . . . . . Z .` | A = X |
| MOV | `X,A` | `5D` | 1 | 2 | `N . . . . . Z .` | X = A |
| MOV | `A,Y` | `DD` | 1 | 2 | `N . . . . . Z .` | A = Y |
| MOV | `Y,A` | `FD` | 1 | 2 | `N . . . . . Z .` | Y = A |
| MOV | `X,SP` | `9D` | 1 | 2 | `N . . . . . Z .` | X = SP |
| MOV | `SP,X` | `BD` | 1 | 2 | `. . . . . . . .` | SP = X |
| MOV | `X,#imm` | `CD` | 2 | 2 | `N . . . . . Z .` | X = imm |
| MOV | `Y,#imm` | `8D` | 2 | 2 | `N . . . . . Z .` | Y = imm |
| MOV | `A,dp` | `E4` | 2 | 3 | `N . . . . . Z .` | A = (dp) |
| MOV | `A,dp+X` | `F4` | 2 | 4 | `N . . . . . Z .` | A = (dp+X) |
| MOV | `A,!abs` | `E5` | 3 | 4 | `N . . . . . Z .` | A = (abs) |
| MOV | `A,!abs+X` | `F5` | 3 | 5 | `N . . . . . Z .` | A = (abs+X) |
| MOV | `A,!abs+Y` | `F6` | 3 | 5 | `N . . . . . Z .` | A = (abs+Y) |
| MOV | `A,(X)` | `E6` | 1 | 3 | `N . . . . . Z .` | A = (X) |
| MOV | `A,(X)+` | `BF` | 1 | 4 | `N . . . . . Z .` | A = (X), X++ |
| MOV | `A,[dp]+Y` | `F7` | 2 | 6 | `N . . . . . Z .` | A = ((dp))+Y |
| MOV | `A,[dp+X]` | `E7` | 2 | 6 | `N . . . . . Z .` | A = ((dp+X)) |
| MOV | `X,dp` | `F8` | 2 | 3 | `N . . . . . Z .` | X = (dp) |
| MOV | `X,dp+Y` | `F9` | 2 | 4 | `N . . . . . Z .` | X = (dp+Y) |
| MOV | `X,!abs` | `E9` | 3 | 4 | `N . . . . . Z .` | X = (abs) |
| MOV | `Y,dp` | `EB` | 2 | 3 | `N . . . . . Z .` | Y = (dp) |
| MOV | `Y,dp+X` | `FB` | 2 | 4 | `N . . . . . Z .` | Y = (dp+X) |
| MOV | `Y,!abs` | `EC` | 3 | 4 | `N . . . . . Z .` | Y = (abs) |
| MOV | `dp,#imm` | `8F` | 3 | 5 | `. . . . . . . .` | (dp) = imm |
| MOV | `dp,dp` | `FA` | 3 | 5 | `. . . . . . . .` | (dp1) = (dp2) |
| MOV | `dp,A` | `C4` | 2 | 4 | `. . . . . . . .` | (dp) = A |
| MOV | `dp,X` | `D8` | 2 | 4 | `. . . . . . . .` | (dp) = X |
| MOV | `dp,Y` | `CB` | 2 | 4 | `. . . . . . . .` | (dp) = Y |
| MOV | `dp+X,A` | `D4` | 2 | 5 | `. . . . . . . .` | (dp+X) = A |
| MOV | `dp+X,Y` | `DB` | 2 | 5 | `. . . . . . . .` | (dp+X) = Y |
| MOV | `dp+Y,X` | `D9` | 2 | 5 | `. . . . . . . .` | (dp+Y) = X |
| MOV | `!abs,A` | `C5` | 3 | 5 | `. . . . . . . .` | (abs) = A |
| MOV | `!abs,X` | `C9` | 3 | 5 | `. . . . . . . .` | (abs) = X |
| MOV | `!abs,Y` | `CC` | 3 | 5 | `. . . . . . . .` | (abs) = Y |
| MOV | `!abs+X,A` | `D5` | 3 | 6 | `. . . . . . . .` | (abs+X) = A |
| MOV | `!abs+Y,A` | `D6` | 3 | 6 | `. . . . . . . .` | (abs+Y) = A |
| MOV | `(X),A` | `C6` | 1 | 4 | `. . . . . . . .` | (X) = A |
| MOV | `(X)+,A` | `AF` | 1 | 4 | `. . . . . . . .` | (X) = A, X++ |
| MOV | `[dp]+Y,A` | `D7` | 2 | 7 | `. . . . . . . .` | ((dp))+Y = A |
| MOV | `[dp+X],A` | `C7` | 2 | 7 | `. . . . . . . .` | ((dp+X)) = A |

Store timing note (cross-checked in ares/bsnes): all stores behave as read-modify-write
with a dummy read of the destination (can trigger read-sensitive hardware, e.g. the S-SMP
timer output counters) — exceptions: `AF` and `FA` perform no dummy read; `DA` reads only
the low byte.

#### 2.4.2 8-bit arithmetic (Book I Table C-7)

ADC/SBC flags `N V . . H . Z C`; CMP flags `N . . . . . Z C` (compare = A - M style).

| Mnem | Operand | Op | Bytes | Cycles | Flags | Operation |
|---|---|---|---|---|---|---|
| ADC | `A,#imm` | `88` | 2 | 2 | `N V . . H . Z C` | A = A + imm + C |
| ADC | `A,dp` | `84` | 2 | 3 | `N V . . H . Z C` | A = A + (dp) + C |
| ADC | `A,dp+X` | `94` | 2 | 4 | `N V . . H . Z C` | A = A + (dp+X) + C |
| ADC | `A,!abs` | `85` | 3 | 4 | `N V . . H . Z C` | A = A + (abs) + C |
| ADC | `A,!abs+X` | `95` | 3 | 5 | `N V . . H . Z C` | A = A + (abs+X) + C |
| ADC | `A,!abs+Y` | `96` | 3 | 5 | `N V . . H . Z C` | A = A + (abs+Y) + C |
| ADC | `A,(X)` | `86` | 1 | 3 | `N V . . H . Z C` | A = A + (X) + C |
| ADC | `A,[dp]+Y` | `97` | 2 | 6 | `N V . . H . Z C` | A = A + ((dp))+Y + C |
| ADC | `A,[dp+X]` | `87` | 2 | 6 | `N V . . H . Z C` | A = A + ((dp+X)) + C |
| ADC | `dp,dp` | `89` | 3 | 6 | `N V . . H . Z C` | (dp1) = (dp1) + (dp2) + C |
| ADC | `dp,#imm` | `98` | 3 | 5 | `N V . . H . Z C` | (dp) = (dp) + imm + C |
| ADC | `(X),(Y)` | `99` | 1 | 5 | `N V . . H . Z C` | (X) = (X) + (Y) + C |
| SBC | `A,#imm` | `A8` | 2 | 2 | `N V . . H . Z C` | A = A - imm - NOT C |
| SBC | `A,dp` | `A4` | 2 | 3 | `N V . . H . Z C` | A = A - (dp) - NOT C |
| SBC | `A,dp+X` | `B4` | 2 | 4 | `N V . . H . Z C` | A = A - (dp+X) - NOT C |
| SBC | `A,!abs` | `A5` | 3 | 4 | `N V . . H . Z C` | A = A - (abs) - NOT C |
| SBC | `A,!abs+X` | `B5` | 3 | 5 | `N V . . H . Z C` | A = A - (abs+X) - NOT C |
| SBC | `A,!abs+Y` | `B6` | 3 | 5 | `N V . . H . Z C` | A = A - (abs+Y) - NOT C |
| SBC | `A,(X)` | `A6` | 1 | 3 | `N V . . H . Z C` | A = A - (X) - NOT C |
| SBC | `A,[dp]+Y` | `B7` | 2 | 6 | `N V . . H . Z C` | A = A - ((dp))+Y - NOT C |
| SBC | `A,[dp+X]` | `A7` | 2 | 6 | `N V . . H . Z C` | A = A - ((dp+X)) - NOT C |
| SBC | `dp,dp` | `A9` | 3 | 6 | `N V . . H . Z C` | (dp1) = (dp1) - (dp2) - NOT C |
| SBC | `dp,#imm` | `B8` | 3 | 5 | `N V . . H . Z C` | (dp) = (dp) - imm - NOT C |
| SBC | `(X),(Y)` | `B9` | 1 | 5 | `N V . . H . Z C` | (X) = (X) - (Y) - NOT C |
| CMP | `A,#imm` | `68` | 2 | 2 | `N . . . . . Z C` | A - imm |
| CMP | `A,dp` | `64` | 2 | 3 | `N . . . . . Z C` | A - (dp) |
| CMP | `A,dp+X` | `74` | 2 | 4 | `N . . . . . Z C` | A - (dp+X) |
| CMP | `A,!abs` | `65` | 3 | 4 | `N . . . . . Z C` | A - (abs) |
| CMP | `A,!abs+X` | `75` | 3 | 5 | `N . . . . . Z C` | A - (abs+X) |
| CMP | `A,!abs+Y` | `76` | 3 | 5 | `N . . . . . Z C` | A - (abs+Y) |
| CMP | `A,(X)` | `66` | 1 | 3 | `N . . . . . Z C` | A - (X) |
| CMP | `A,[dp]+Y` | `77` | 2 | 6 | `N . . . . . Z C` | A - ((dp))+Y |
| CMP | `A,[dp+X]` | `67` | 2 | 6 | `N . . . . . Z C` | A - ((dp+X)) |
| CMP | `dp,dp` | `69` | 3 | 6 | `N . . . . . Z C` | (dp1) - (dp2) |
| CMP | `dp,#imm` | `78` | 3 | 5 | `N . . . . . Z C` | (dp) - imm |
| CMP | `(X),(Y)` | `79` | 1 | 5 | `N . . . . . Z C` | (X) - (Y) |
| CMP | `X,#imm` | `C8` | 2 | 2 | `N . . . . . Z C` | X - imm |
| CMP | `X,dp` | `3E` | 2 | 3 | `N . . . . . Z C` | X - (dp) |
| CMP | `X,!abs` | `1E` | 3 | 4 | `N . . . . . Z C` | X - (abs) |
| CMP | `Y,#imm` | `AD` | 2 | 2 | `N . . . . . Z C` | Y - imm |
| CMP | `Y,dp` | `7E` | 2 | 3 | `N . . . . . Z C` | Y - (dp) |
| CMP | `Y,!abs` | `5E` | 3 | 4 | `N . . . . . Z C` | Y - (abs) |

#### 2.4.3 8-bit logic (Book I Table C-8) — Flags: `N . . . . . Z .`

| Mnem | Operand | Op | Bytes | Cycles | Flags | Operation |
|---|---|---|---|---|---|---|
| OR | `A,#imm` | `08` | 2 | 2 | `N . . . . . Z .` | A = A OR imm |
| OR | `A,dp` | `04` | 2 | 3 | `N . . . . . Z .` | A = A OR (dp) |
| OR | `A,dp+X` | `14` | 2 | 4 | `N . . . . . Z .` | A = A OR (dp+X) |
| OR | `A,!abs` | `05` | 3 | 4 | `N . . . . . Z .` | A = A OR (abs) |
| OR | `A,!abs+X` | `15` | 3 | 5 | `N . . . . . Z .` | A = A OR (abs+X) |
| OR | `A,!abs+Y` | `16` | 3 | 5 | `N . . . . . Z .` | A = A OR (abs+Y) |
| OR | `A,(X)` | `06` | 1 | 3 | `N . . . . . Z .` | A = A OR (X) |
| OR | `A,[dp]+Y` | `17` | 2 | 6 | `N . . . . . Z .` | A = A OR ((dp))+Y |
| OR | `A,[dp+X]` | `07` | 2 | 6 | `N . . . . . Z .` | A = A OR ((dp+X)) |
| OR | `dp,dp` | `09` | 3 | 6 | `N . . . . . Z .` | (dp1) = (dp1) OR (dp2) |
| OR | `dp,#imm` | `18` | 3 | 5 | `N . . . . . Z .` | (dp) = (dp) OR imm |
| OR | `(X),(Y)` | `19` | 1 | 5 | `N . . . . . Z .` | (X) = (X) OR (Y) |
| AND | `A,#imm` | `28` | 2 | 2 | `N . . . . . Z .` | A = A AND imm |
| AND | `A,dp` | `24` | 2 | 3 | `N . . . . . Z .` | A = A AND (dp) |
| AND | `A,dp+X` | `34` | 2 | 4 | `N . . . . . Z .` | A = A AND (dp+X) |
| AND | `A,!abs` | `25` | 3 | 4 | `N . . . . . Z .` | A = A AND (abs) |
| AND | `A,!abs+X` | `35` | 3 | 5 | `N . . . . . Z .` | A = A AND (abs+X) |
| AND | `A,!abs+Y` | `36` | 3 | 5 | `N . . . . . Z .` | A = A AND (abs+Y) |
| AND | `A,(X)` | `26` | 1 | 3 | `N . . . . . Z .` | A = A AND (X) |
| AND | `A,[dp]+Y` | `37` | 2 | 6 | `N . . . . . Z .` | A = A AND ((dp))+Y |
| AND | `A,[dp+X]` | `27` | 2 | 6 | `N . . . . . Z .` | A = A AND ((dp+X)) |
| AND | `dp,dp` | `29` | 3 | 6 | `N . . . . . Z .` | (dp1) = (dp1) AND (dp2) |
| AND | `dp,#imm` | `38` | 3 | 5 | `N . . . . . Z .` | (dp) = (dp) AND imm |
| AND | `(X),(Y)` | `39` | 1 | 5 | `N . . . . . Z .` | (X) = (X) AND (Y) |
| EOR | `A,#imm` | `48` | 2 | 2 | `N . . . . . Z .` | A = A EOR imm |
| EOR | `A,dp` | `44` | 2 | 3 | `N . . . . . Z .` | A = A EOR (dp) |
| EOR | `A,dp+X` | `54` | 2 | 4 | `N . . . . . Z .` | A = A EOR (dp+X) |
| EOR | `A,!abs` | `45` | 3 | 4 | `N . . . . . Z .` | A = A EOR (abs) |
| EOR | `A,!abs+X` | `55` | 3 | 5 | `N . . . . . Z .` | A = A EOR (abs+X) |
| EOR | `A,!abs+Y` | `56` | 3 | 5 | `N . . . . . Z .` | A = A EOR (abs+Y) |
| EOR | `A,(X)` | `46` | 1 | 3 | `N . . . . . Z .` | A = A EOR (X) |
| EOR | `A,[dp]+Y` | `57` | 2 | 6 | `N . . . . . Z .` | A = A EOR ((dp))+Y |
| EOR | `A,[dp+X]` | `47` | 2 | 6 | `N . . . . . Z .` | A = A EOR ((dp+X)) |
| EOR | `dp,dp` | `49` | 3 | 6 | `N . . . . . Z .` | (dp1) = (dp1) EOR (dp2) |
| EOR | `dp,#imm` | `58` | 3 | 5 | `N . . . . . Z .` | (dp) = (dp) EOR imm |
| EOR | `(X),(Y)` | `59` | 1 | 5 | `N . . . . . Z .` | (X) = (X) EOR (Y) |

#### 2.4.4 8-bit increment/decrement and shift/rotate (Book I Tables C-9, C-10)

INC/DEC: `N . . . . . Z .`. ASL/ROL/LSR/ROR: `N . . . . . Z C`. XCN: `N . . . . . Z .`.

| Mnem | Operand | Op | Bytes | Cycles | Flags | Operation |
|---|---|---|---|---|---|---|
| INC | `A` | `BC` | 1 | 2 | `N . . . . . Z .` | A++ |
| INC | `dp` | `AB` | 2 | 4 | `N . . . . . Z .` | (dp)++ |
| INC | `dp+X` | `BB` | 2 | 5 | `N . . . . . Z .` | (dp+X)++ |
| INC | `!abs` | `AC` | 3 | 5 | `N . . . . . Z .` | (abs)++ |
| INC | `X` | `3D` | 1 | 2 | `N . . . . . Z .` | X++ |
| INC | `Y` | `FC` | 1 | 2 | `N . . . . . Z .` | Y++ |
| DEC | `A` | `9C` | 1 | 2 | `N . . . . . Z .` | A-- |
| DEC | `dp` | `8B` | 2 | 4 | `N . . . . . Z .` | (dp)-- |
| DEC | `dp+X` | `9B` | 2 | 5 | `N . . . . . Z .` | (dp+X)-- |
| DEC | `!abs` | `8C` | 3 | 5 | `N . . . . . Z .` | (abs)-- |
| DEC | `X` | `1D` | 1 | 2 | `N . . . . . Z .` | X-- |
| DEC | `Y` | `DC` | 1 | 2 | `N . . . . . Z .` | Y-- |
| ASL | `A` | `1C` | 1 | 2 | `N . . . . . Z C` | shift left, 0 to bit0, bit7 to C |
| ASL | `dp` | `0B` | 2 | 4 | `N . . . . . Z C` | |
| ASL | `dp+X` | `1B` | 2 | 5 | `N . . . . . Z C` | |
| ASL | `!abs` | `0C` | 3 | 5 | `N . . . . . Z C` | |
| LSR | `A` | `5C` | 1 | 2 | `N . . . . . Z C` | shift right, 0 to bit7, bit0 to C |
| LSR | `dp` | `4B` | 2 | 4 | `N . . . . . Z C` | |
| LSR | `dp+X` | `5B` | 2 | 5 | `N . . . . . Z C` | |
| LSR | `!abs` | `4C` | 3 | 5 | `N . . . . . Z C` | |
| ROL | `A` | `3C` | 1 | 2 | `N . . . . . Z C` | rotate left through C |
| ROL | `dp` | `2B` | 2 | 4 | `N . . . . . Z C` | |
| ROL | `dp+X` | `3B` | 2 | 5 | `N . . . . . Z C` | |
| ROL | `!abs` | `2C` | 3 | 5 | `N . . . . . Z C` | |
| ROR | `A` | `7C` | 1 | 2 | `N . . . . . Z C` | rotate right through C |
| ROR | `dp` | `6B` | 2 | 4 | `N . . . . . Z C` | |
| ROR | `dp+X` | `7B` | 2 | 5 | `N . . . . . Z C` | |
| ROR | `!abs` | `6C` | 3 | 5 | `N . . . . . Z C` | |
| XCN | `A` | `9F` | 1 | 5 | `N . . . . . Z .` | swap nibbles of A |

#### 2.4.5 16-bit data operations (Book I Tables C-11 to C-14)

| Mnem | Operand | Op | Bytes | Cycles | Flags | Operation |
|---|---|---|---|---|---|---|
| MOVW | `YA,dp` | `BA` | 2 | 5 | `N . . . . . Z .` | YA = (dp+1)(dp) |
| MOVW | `dp,YA` | `DA` | 2 | 5 | `. . . . . . . .` | (dp+1)(dp) = YA |
| ADDW | `YA,dp` | `7A` | 2 | 5 | `N V . . H . Z C` | YA = YA + (dp+1)(dp) |
| SUBW | `YA,dp` | `9A` | 2 | 5 | `N V . . H . Z C` | YA = YA - (dp+1)(dp) |
| CMPW | `YA,dp` | `5A` | 2 | 4 | `N . . . . . Z C` | YA - (dp+1)(dp) |
| INCW | `dp` | `3A` | 2 | 6 | `N . . . . . Z .` | (dp+1)(dp)++ |
| DECW | `dp` | `1A` | 2 | 6 | `N . . . . . Z .` | (dp+1)(dp)-- |
| MUL | `YA` | `CF` | 1 | 9 | `N . . . . . Z .` | YA = Y * A (unsigned) |
| DIV | `YA,X` | `9E` | 1 | 12 | `N V . . H . Z .` | A = YA / X, Y = YA mod X |

Notes: for ADDW/SUBW, H is the carry from bit 11 to bit 12. `MUL` sets N and Z from **Y**
(high result byte) only. `DIV` is unsigned 16/8; V is set when Y >= X (quotient overflow)
and the hardware returns a wrapped result in that case (see 2.8). Book I's scan of Table
C-11 shows `DA` as 4 cycles; the S-SMP silicon (verified in the ares/bsnes cores) takes 5,
matching fullsnes.

#### 2.4.6 Bit operations (Book I Tables C-18, C-19)

`SET1`/`CLR1` operate on direct-page bits (bit number is encoded in the opcode). Boolean
operations use C as the bit accumulator and address `$0000-$1FFF` (see 2.6).

| Mnem | Operand | Op | Bytes | Cycles | Flags | Operation |
|---|---|---|---|---|---|---|
| SET1 | `dp.0` | `02` | 2 | 4 | `. . . . . . . .` | (dp).0 = 1 |
| SET1 | `dp.1` | `22` | 2 | 4 | `. . . . . . . .` | (dp).1 = 1 |
| SET1 | `dp.2` | `42` | 2 | 4 | `. . . . . . . .` | (dp).2 = 1 |
| SET1 | `dp.3` | `62` | 2 | 4 | `. . . . . . . .` | (dp).3 = 1 |
| SET1 | `dp.4` | `82` | 2 | 4 | `. . . . . . . .` | (dp).4 = 1 |
| SET1 | `dp.5` | `A2` | 2 | 4 | `. . . . . . . .` | (dp).5 = 1 |
| SET1 | `dp.6` | `C2` | 2 | 4 | `. . . . . . . .` | (dp).6 = 1 |
| SET1 | `dp.7` | `E2` | 2 | 4 | `. . . . . . . .` | (dp).7 = 1 |
| CLR1 | `dp.0` | `12` | 2 | 4 | `. . . . . . . .` | (dp).0 = 0 |
| CLR1 | `dp.1` | `32` | 2 | 4 | `. . . . . . . .` | (dp).1 = 0 |
| CLR1 | `dp.2` | `52` | 2 | 4 | `. . . . . . . .` | (dp).2 = 0 |
| CLR1 | `dp.3` | `72` | 2 | 4 | `. . . . . . . .` | (dp).3 = 0 |
| CLR1 | `dp.4` | `92` | 2 | 4 | `. . . . . . . .` | (dp).4 = 0 |
| CLR1 | `dp.5` | `B2` | 2 | 4 | `. . . . . . . .` | (dp).5 = 0 |
| CLR1 | `dp.6` | `D2` | 2 | 4 | `. . . . . . . .` | (dp).6 = 0 |
| CLR1 | `dp.7` | `F2` | 2 | 4 | `. . . . . . . .` | (dp).7 = 0 |
| TSET1 | `!abs` | `0E` | 3 | 6 | `N . . . . . Z .` | test A vs (abs) for flags, then (abs) = (abs) OR A |
| TCLR1 | `!abs` | `4E` | 3 | 6 | `N . . . . . Z .` | test A vs (abs) for flags, then (abs) = (abs) AND NOT A |
| AND1 | `C,mem.bit` | `4A` | 3 | 4 | `. . . . . . C` | C = C AND mem.bit |
| AND1 | `C,/mem.bit` | `6A` | 3 | 4 | `. . . . . . C` | C = C AND NOT mem.bit |
| OR1 | `C,mem.bit` | `0A` | 3 | 5 | `. . . . . . C` | C = C OR mem.bit |
| OR1 | `C,/mem.bit` | `2A` | 3 | 5 | `. . . . . . C` | C = C OR NOT mem.bit |
| EOR1 | `C,mem.bit` | `8A` | 3 | 5 | `. . . . . . C` | C = C EOR mem.bit |
| MOV1 | `C,mem.bit` | `AA` | 3 | 4 | `. . . . . . C` | C = mem.bit |
| MOV1 | `mem.bit,C` | `CA` | 3 | 6 | `. . . . . . . .` | mem.bit = C |
| NOT1 | `mem.bit` | `EA` | 3 | 5 | `. . . . . . . .` | mem.bit = NOT mem.bit |

#### 2.4.7 Conditional branches (Book I Table C-15 style) — Flags: `. . . . . . . .`

Cycles are `not-taken/taken`. `BBS`/`BBC` test a direct-page bit; `CBNE` compares A to
memory; `DBNZ` decrements then tests.

| Mnem | Operand | Op | Bytes | Cycles | Condition |
|---|---|---|---|---|---|
| BPL | `rel` | `10` | 2 | 2/4 | N=0 |
| BMI | `rel` | `30` | 2 | 2/4 | N=1 |
| BVC | `rel` | `50` | 2 | 2/4 | V=0 |
| BVS | `rel` | `70` | 2 | 2/4 | V=1 |
| BCC | `rel` | `90` | 2 | 2/4 | C=0 |
| BCS | `rel` | `B0` | 2 | 2/4 | C=1 |
| BNE | `rel` | `D0` | 2 | 2/4 | Z=0 |
| BEQ | `rel` | `F0` | 2 | 2/4 | Z=1 |
| BRA | `rel` | `2F` | 2 | 4 | always |
| BBS | `dp.0,rel` | `03` | 3 | 5/7 | (dp).0 = 1 |
| BBS | `dp.1,rel` | `23` | 3 | 5/7 | (dp).1 = 1 |
| BBS | `dp.2,rel` | `43` | 3 | 5/7 | (dp).2 = 1 |
| BBS | `dp.3,rel` | `63` | 3 | 5/7 | (dp).3 = 1 |
| BBS | `dp.4,rel` | `83` | 3 | 5/7 | (dp).4 = 1 |
| BBS | `dp.5,rel` | `A3` | 3 | 5/7 | (dp).5 = 1 |
| BBS | `dp.6,rel` | `C3` | 3 | 5/7 | (dp).6 = 1 |
| BBS | `dp.7,rel` | `E3` | 3 | 5/7 | (dp).7 = 1 |
| BBC | `dp.0,rel` | `13` | 3 | 5/7 | (dp).0 = 0 |
| BBC | `dp.1,rel` | `33` | 3 | 5/7 | (dp).1 = 0 |
| BBC | `dp.2,rel` | `53` | 3 | 5/7 | (dp).2 = 0 |
| BBC | `dp.3,rel` | `73` | 3 | 5/7 | (dp).3 = 0 |
| BBC | `dp.4,rel` | `93` | 3 | 5/7 | (dp).4 = 0 |
| BBC | `dp.5,rel` | `B3` | 3 | 5/7 | (dp).5 = 0 |
| BBC | `dp.6,rel` | `D3` | 3 | 5/7 | (dp).6 = 0 |
| BBC | `dp.7,rel` | `F3` | 3 | 5/7 | (dp).7 = 0 |
| CBNE | `dp,rel` | `2E` | 3 | 5/7 | A != (dp) |
| CBNE | `dp+X,rel` | `DE` | 3 | 6/8 | A != (dp+X) |
| DBNZ | `dp,rel` | `6E` | 3 | 5/7 | (dp)-- != 0 |
| DBNZ | `Y,rel` | `FE` | 2 | 4/6 | Y-- != 0 |

#### 2.4.8 Jumps, calls, stack, flags, other (Book I Tables C-16, C-17, C-19, C-20)

| Mnem | Operand | Op | Bytes | Cycles | Flags | Operation |
|---|---|---|---|---|---|---|
| JMP | `!abs` | `5F` | 3 | 3 | `. . . . . . . .` | PC = abs |
| JMP | `[!abs+X]` | `1F` | 3 | 6 | `. . . . . . . .` | PC = (abs+X) word |
| CALL | `!abs` | `3F` | 3 | 8 | `. . . . . . . .` | push PC, PC = abs |
| PCALL | `upage` | `4F` | 2 | 6 | `. . . . . . . .` | push PC, PC = $FF00+u |
| TCALL | `0` | `01` | 1 | 8 | `. . . . . . . .` | push PC, PC = ($FFDE) |
| TCALL | `1` | `11` | 1 | 8 | `. . . . . . . .` | vector $FFDC |
| TCALL | `2` | `21` | 1 | 8 | `. . . . . . . .` | vector $FFDA |
| TCALL | `3` | `31` | 1 | 8 | `. . . . . . . .` | vector $FFD8 |
| TCALL | `4` | `41` | 1 | 8 | `. . . . . . . .` | vector $FFD6 |
| TCALL | `5` | `51` | 1 | 8 | `. . . . . . . .` | vector $FFD4 |
| TCALL | `6` | `61` | 1 | 8 | `. . . . . . . .` | vector $FFD2 |
| TCALL | `7` | `71` | 1 | 8 | `. . . . . . . .` | vector $FFD0 |
| TCALL | `8` | `81` | 1 | 8 | `. . . . . . . .` | vector $FFCE |
| TCALL | `9` | `91` | 1 | 8 | `. . . . . . . .` | vector $FFCC |
| TCALL | `10` | `A1` | 1 | 8 | `. . . . . . . .` | vector $FFCA |
| TCALL | `11` | `B1` | 1 | 8 | `. . . . . . . .` | vector $FFC8 |
| TCALL | `12` | `C1` | 1 | 8 | `. . . . . . . .` | vector $FFC6 |
| TCALL | `13` | `D1` | 1 | 8 | `. . . . . . . .` | vector $FFC4 |
| TCALL | `14` | `E1` | 1 | 8 | `. . . . . . . .` | vector $FFC2 |
| TCALL | `15` | `F1` | 1 | 8 | `. . . . . . . .` | vector $FFC0 |
| BRK | — | `0F` | 1 | 8 | `. . . 1 . 0 . .` | push PC+1, PSW; PC = ($FFDE) |
| RET | — | `6F` | 1 | 5 | `. . . . . . . .` | return from subroutine |
| RETI | — | `7F` | 1 | 6 | `N V P B H I Z C` | return from interrupt (PSW restored) |
| PUSH | `A` | `2D` | 1 | 4 | `. . . . . . . .` | push A |
| PUSH | `X` | `4D` | 1 | 4 | `. . . . . . . .` | push X |
| PUSH | `Y` | `6D` | 1 | 4 | `. . . . . . . .` | push Y |
| PUSH | `PSW` | `0D` | 1 | 4 | `. . . . . . . .` | push PSW |
| POP | `A` | `AE` | 1 | 4 | `. . . . . . . .` | pull A |
| POP | `X` | `CE` | 1 | 4 | `. . . . . . . .` | pull X |
| POP | `Y` | `EE` | 1 | 4 | `. . . . . . . .` | pull Y |
| POP | `PSW` | `8E` | 1 | 4 | `N V P B H I Z C` | pull PSW (all flags restored) |
| CLRC | — | `60` | 1 | 2 | `. . . . . . . 0` | C=0 |
| SETC | — | `80` | 1 | 2 | `. . . . . . . 1` | C=1 |
| NOTC | — | `ED` | 1 | 3 | `. . . . . . . C` | C = NOT C |
| CLRV | — | `E0` | 1 | 2 | `. 0 . . 0 . . .` | V=0, H=0 |
| CLRP | — | `20` | 1 | 2 | `. . 0 . . . . .` | P=0 (direct page 0) |
| SETP | — | `40` | 1 | 2 | `. . 1 . . . . .` | P=1 (direct page 1) |
| EI | — | `A0` | 1 | 3 | `. . . . . 1 . .` | I=1 (interrupt enable) |
| DI | — | `C0` | 1 | 3 | `. . . . . 0 . .` | I=0 (interrupt disable) |
| NOP | — | `00` | 1 | 2 | `. . . . . . . .` | no operation |
| SLEEP | — | `EF` | 1 | 3 | `. . . . . . . .` | standby mode — unusable on SNES (2.9) |
| STOP | — | `FF` | 1 | 3 | `. . . . . . . .` | stop mode — unusable on SNES (2.9) |
| DAA | `A` | `DF` | 1 | 3 | `N . . . . . Z C` | BCD adjust A after ADC |
| DAS | `A` | `BE` | 1 | 3 | `N . . . . . Z C` | BCD adjust A after SBC |

Calls push the **exact** return address (unlike the 6502, which pushes return-1). `BRK`
pushes PC+1 and sets B=1, I=0 in the pushed PSW; its vector `$FFDE` is shared with
`TCALL 0`.

### 2.5 Opcode matrix (16 x 16, all 256 opcodes)

Compact form `MNEM operand`; `dp` = direct page, `!a` = absolute, `m.b` = `mem.bit`,
`d.b` = `dp.bit`, `r` = relative. Bit number is encoded in the opcode for `SET1/CLR1/
BBS/BBC` (bit = opcode >> 5).

| | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | A | B | C | D | E | F |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **0** | NOP | TCALL 0 | SET1 d.0 | BBS d.0,r | OR A,d | OR A,!a | OR A,(X) | OR A,[d+X] | OR A,#i | OR d,s | OR1 C,m.b | ASL d | ASL !a | PUSH PSW | TSET1 !a | BRK |
| **1** | BPL r | TCALL 1 | CLR1 d.0 | BBC d.0,r | OR A,d+X | OR A,!a+X | OR A,!a+Y | OR A,[d]+Y | OR d,#i | OR (X),(Y) | DECW d | ASL d+X | ASL A | DEC X | CMP X,!a | JMP [!a+X] |
| **2** | CLRP | TCALL 2 | SET1 d.1 | BBS d.1,r | AND A,d | AND A,!a | AND A,(X) | AND A,[d+X] | AND A,#i | AND d,s | OR1 C,/m.b | ROL d | ROL !a | PUSH A | CBNE d,r | BRA r |
| **3** | BMI r | TCALL 3 | CLR1 d.1 | BBC d.1,r | AND A,d+X | AND A,!a+X | AND A,!a+Y | AND A,[d]+Y | AND d,#i | AND (X),(Y) | INCW d | ROL d+X | ROL A | INC X | CMP X,d | CALL !a |
| **4** | SETP | TCALL 4 | SET1 d.2 | BBS d.2,r | EOR A,d | EOR A,!a | EOR A,(X) | EOR A,[d+X] | EOR A,#i | EOR d,s | AND1 C,m.b | LSR d | LSR !a | PUSH X | TCLR1 !a | PCALL u |
| **5** | BVC r | TCALL 5 | CLR1 d.2 | BBC d.2,r | EOR A,d+X | EOR A,!a+X | EOR A,!a+Y | EOR A,[d]+Y | EOR d,#i | EOR (X),(Y) | CMPW YA,d | LSR d+X | LSR A | MOV X,A | CMP Y,!a | JMP !a |
| **6** | CLRC | TCALL 6 | SET1 d.3 | BBS d.3,r | CMP A,d | CMP A,!a | CMP A,(X) | CMP A,[d+X] | CMP A,#i | CMP d,s | AND1 C,/m.b | ROR d | ROR !a | PUSH Y | DBNZ d,r | RET |
| **7** | BVS r | TCALL 7 | CLR1 d.3 | BBC d.3,r | CMP A,d+X | CMP A,!a+X | CMP A,!a+Y | CMP A,[d]+Y | CMP d,#i | CMP (X),(Y) | ADDW YA,d | ROR d+X | ROR A | MOV A,X | CMP Y,d | RETI |
| **8** | SETC | TCALL 8 | SET1 d.4 | BBS d.4,r | ADC A,d | ADC A,!a | ADC A,(X) | ADC A,[d+X] | ADC A,#i | ADC d,s | EOR1 C,m.b | DEC d | DEC !a | MOV Y,#i | POP PSW | MOV d,#i |
| **9** | BCC r | TCALL 9 | CLR1 d.4 | BBC d.4,r | ADC A,d+X | ADC A,!a+X | ADC A,!a+Y | ADC A,[d]+Y | ADC d,#i | ADC (X),(Y) | SUBW YA,d | DEC d+X | DEC A | MOV X,SP | DIV YA,X | XCN A |
| **A** | EI | TCALL 10 | SET1 d.5 | BBS d.5,r | SBC A,d | SBC A,!a | SBC A,(X) | SBC A,[d+X] | SBC A,#i | SBC d,s | MOV1 C,m.b | INC d | INC !a | CMP Y,#i | POP A | MOV (X)+,A |
| **B** | BCS r | TCALL 11 | CLR1 d.5 | BBC d.5,r | SBC A,d+X | SBC A,!a+X | SBC A,!a+Y | SBC A,[d]+Y | SBC d,#i | SBC (X),(Y) | MOVW YA,d | INC d+X | INC A | MOV SP,X | DAS A | MOV A,(X)+ |
| **C** | DI | TCALL 12 | SET1 d.6 | BBS d.6,r | MOV d,A | MOV !a,A | MOV (X),A | MOV [d+X],A | CMP X,#i | MOV !a,X | MOV1 m.b,C | MOV d,Y | MOV !a,Y | MOV X,#i | POP X | MUL YA |
| **D** | BNE r | TCALL 13 | CLR1 d.6 | BBC d.6,r | MOV d+X,A | MOV !a+X,A | MOV !a+Y,A | MOV [d]+Y,A | MOV d,X | MOV d+Y,X | MOVW d,YA | MOV d+X,Y | DEC Y | MOV A,Y | CBNE d+X,r | DAA A |
| **E** | CLRV | TCALL 14 | SET1 d.7 | BBS d.7,r | MOV A,d | MOV A,!a | MOV A,(X) | MOV A,[d+X] | MOV A,#i | MOV X,!a | NOT1 m.b | MOV Y,d | MOV Y,!a | NOTC | POP Y | SLEEP |
| **F** | BEQ r | TCALL 15 | CLR1 d.7 | BBC d.7,r | MOV A,d+X | MOV A,!a+X | MOV A,!a+Y | MOV A,[d]+Y | MOV X,d | MOV X,d+Y | MOV dd,ds | MOV Y,d+X | INC Y | MOV Y,A | DBNZ Y,r | STOP |

### 2.6 Bit operations in depth

- **Direct-page bit set/clear** (`SET1`/`CLR1`, opcodes `x2`/`x2+10h`): 2-byte, 4-cycle
  operations on bits 0-7 of a direct-page byte (page chosen by P).
- **Bit test and branch** (`BBS`/`BBC`, `x3`/`x3+10h`): test a direct-page bit and branch;
  the bit number is encoded in bits 5-7 of the opcode.
- **Test-and-modify** (`TSET1`/`TCLR1`): compare A against the whole 64 KiB address space
  (`!abs`), setting N/Z like `CMP`, then OR/AND-NOT A into the byte. Both work over the
  full 64 KiB (older notes claiming a `$0000-$7FFF` limit are wrong).
- **Boolean bit operations** (`AND1`/`OR1`/`EOR1`/`MOV1`/`NOT1`): operate on any bit of the
  8 KiB region `$0000-$1FFF` (opcode word: bits 13-15 of the address = bit number, address
  masked to 13 bits). C is the bit accumulator: `MOV1 C,mem.bit` loads it, `MOV1 mem.bit,C`
  stores it, `NOT1` inverts in place. Flag effects: C only.
- Effective bit address for `mem.bit`: `addr = (opcode_bit << 13) | (operand word & $1FFF)`.

### 2.7 16-bit YA operations

`YA` pairs Y (high) and A (low). `MOVW YA,dp`/`MOVW dp,YA` transfer a word from/to two
consecutive direct-page bytes. `ADDW`/`SUBW` do 16-bit arithmetic (H = carry from bit 11);
`CMPW` compares without storing; `INCW`/`DECW` increment/decrement a direct-page word in
place. All of these act on the direct page only (2 bytes, P-relative). Z is computed on the
full 16-bit result.

### 2.8 Multiply and divide

- `MUL YA` (`CF`): unsigned 8x8; multiplicand Y, multiplier A; result in YA (Y = high).
  Flags N/Z reflect **Y only**. 9 cycles (verified in the ares/bsnes cores; the common
  "4 cycles" figure is wrong for the S-SMP).
- `DIV YA,X` (`9E`): unsigned 16/8; dividend YA, divisor X; quotient to A, remainder to Y.
  Sets V when Y >= X (quotient would exceed 8 bits) and H from a low-nibble compare; the
  hardware still produces a wrapped result when V=1 (documented in fullsnes and reproduced
  in ares). 12 cycles.
- `DAA`/`DAS` correct A after `ADC`/`SBC` in BCD mode (use H/C).

### 2.9 SNES sound CPU restrictions (Book I 3-8, Appendix C.1)

- **No standby/sleep:** `SLEEP` (`EF`) and `STOP` (`FF`) are documented in Appendix C but
  must not be used — the S-SMP has no interrupt sources, so both halt the CPU forever.
- **`EI`/`DI` have no external effect:** the I flag exists in PSW but nothing can trigger an
  interrupt on the SNES S-SMP; they only change the flag.
- **Direct page is 256 bytes** and relocates with P; all dp-relative addressing wraps
  inside the selected page (indexing cannot cross into `$0100-$01FF` and back).
- **Stack is fixed to page 1** (`$0100-$01FF`); SP is 8-bit.
- **Boolean bit ops are limited to `$0000-$1FFF`**; `SET1`/`CLR1` to the direct page;
  `TSET1`/`TCLR1` cover the whole 64 KiB.
- **Dummy reads on stores** (see 2.4.1) can trigger read-sensitive hardware — important
  when writing to `$00F0-$00FF` I/O.
- **Calls push the exact return address** (no 6502-style -1 fixup).
- **BRK vector `$FFDE` is shared with `TCALL 0`**; reset vector is `$FFFE/$FFFF`; the
  IPL ROM occupies `$FFC0-$FFFF` and contains the boot loader (jumping to `$FFC0` is the
  usual way games "reset" the APU).
- **DIV overflow behavior** (V=1) is quirky — see 2.8; check V before trusting the result.

---

## 3. Assembler notation, flag notation, disassembly notes

### 3.1 Assembler notation

**65C816** (ca65/asar/WDC-style syntax vs the symbols used above):

| This doc | Typical assembler syntax | Meaning |
|---|---|---|
| `#` | `#$12` / `#$1234` | immediate (2 or 3 bytes depending on M/X) |
| `d` | `$12` | direct page offset, added to D |
| `d,x` / `d,y` | `$12,x` / `$12,y` | direct page indexed |
| `(d)` | `($12)` | direct indirect (word) |
| `(d,x)` | `($12,x)` | direct indexed indirect (word) |
| `(d),y` | `($12),y` | direct indirect indexed |
| `[d]` | `[$12]` | direct indirect long |
| `[d],y` | `[$12],y` | direct indirect long indexed |
| `d,s` | `$12,s` | stack relative |
| `(d,s),y` | `($12,s),y` | stack relative indirect indexed |
| `a` | `$1234` | absolute (DBR:addr16) |
| `a,x` / `a,y` | `$1234,x` / `$1234,y` | absolute indexed |
| `al` | `$123456` | absolute long |
| `al,x` | `$123456,x` | absolute long indexed |
| `(a)` | `($1234)` | absolute indirect (vector in bank $00) |
| `(a,x)` | `($1234,x)` | absolute indexed indirect (vector in PBR) |
| `r` / `rl` | `label` | relative / relative long |
| `xyc` | `mvn srcbk,destbk` | block move (machine code = dest then src!) |

Assemblers track M/X with directives (`.a8/.a16/.i8/.i16`, `longa/longi`) or by scanning
`REP`/`SEP` — immediate sizes are ambiguous without that context (see 3.3).

**SPC700** (Book I Appendix C notation, used by common SPC assemblers):

| This doc | Syntax | Meaning |
|---|---|---|
| `#imm` | `#$12` | immediate |
| `dp` | `$12` | direct page offset (P-relative) |
| `dp+X` / `dp+Y` | `$12+X` / `$12+Y` | direct page indexed (wraps in page) |
| `(X)`, `(Y)`, `(X)+` | `(X)`, `(Y)`, `(X)+` | indirect via index register |
| `[dp+X]` / `[dp]+Y` | `[$12+X]` / `[$12]+Y` | indirect via 16-bit pointer in the direct page |
| `!abs` | `!$1234` | absolute (the `!` marks 16-bit) |
| `!abs+X` / `!abs+Y` | `!$1234+X` / `!$1234+Y` | absolute indexed |
| `rel` | `label` | signed 8-bit relative |
| `dp.bit` | `$12.3` | direct page bit |
| `dp.bit.rel` | `$12.3,label` | bit test and branch |
| `mem.bit` | `$1234.5` (addr `$0000-$1FFF`) | absolute boolean bit |
| `upage` | `pcall $FF40` style (operand = page offset `$40`) | page call |
| `n` | `tcall 0` ... `tcall 15` | vector call |

### 3.2 Flag notation

Both CPUs are documented with the compact flag string used in Book I (Tables C-2/C-3) and
WDC Table 5-5:

| Symbol | Meaning |
|---|---|
| `.` | flag unchanged |
| `0` | flag cleared |
| `1` | flag set |
| letter (`N`,`V`,`Z`,`C`,...) | flag set/cleared according to the result |
| `m7`/`m6` (BIT `#`) | flag loaded from the immediate operand bits |

Flag order is the register bit order: **65C816 P** = `N V M X D I Z C`; **SPC700 PSW** =
`N V P B H I Z C`. For 65C816 tables, M/X/D/I appear as `.`/`0`/`1` only when an
instruction forces them (`REP`/`SEP`/`PLP`/`RTI`/`BRK`). For SPC700 branch entries a
two-value cycle column `a/b` means *not taken / taken* (Book I Table C-2 note).

### 3.3 Practical disassembly notes

**65C816:**

- **Instruction length depends on M and X.** Any immediate operand is 2 or 3 bytes, and
  many instructions change size with the flags; a disassembler must simulate `REP`, `SEP`,
  `PLP`, `RTI` and `XCE` (and interrupt handlers that change modes) to decode the stream
  correctly. When in doubt, use the map/label information of the assembler.
- **Bank tracking:** data operands live in DBR (16-bit modes) or a full 24-bit address
  (`al`); code fetches live in PBR. `JMP (a)`/`JML (a)` read their vector from **bank
  $00**; `JMP (a,x)`/`JSR (a,x)` read from **PBR** (WDC 7.9).
- **`JML [abs]` pointer bug:** the 3-byte pointer fetch wraps within the page (e.g.
  `JML [$03FF]` reads the high byte from `$0300`), so keep such vectors 2-aligned inside a
  page (fullsnes; reproduced in ares/bsnes).
- **`MVN`/`MVP` operand order is reversed in machine code** (`54/44 dest src`) relative to
  the usual source syntax `MVN src,dest`; DBR ends up = destination bank; the instruction
  repeats once per byte (7 cycles each, A = count-1). Disassemblers should show both banks.
- **`BRK`/`COP`/`WDM` are 2-byte instructions** (signature/operand byte) — skipping that
  byte desynchronizes linear disassembly.
- **`JSR`/`JSL` push return-1**; `RTS`/`RTL` add 1 back. Matching pushes/pulls helps
  identify subroutine boundaries.
- **Rockwell bit ops vs 65C816:** `$07/$17/...` patterns that look like `RMB/SMB/BBR/BBS`
  are 65C02 code; on a 65C816 those bytes are `ORA [d]`, `STA [d]`, etc.
- **RMW and store cycles** matter for hardware-sensitive code (the 5A22 asserts MLB and
  performs dummy reads; indexed stores take the extra cycle).

**SPC700:**

- **Direct page tracking:** the same bytes address `$00xx` or `$01xx` depending on P;
  decode `CLRP`/`SETP`/`POP PSW` to resolve `dp` operands. dp indexing wraps in the page.
- **`dp.bit` bit numbers are in the opcode**, not in an operand byte — the 2-byte encoding
  is `opcode, dp-offset`.
- **`mem.bit` packs the bit number into the high 3 bits of the 16-bit address**; valid
  range `$0000-$1FFF`.
- **Branch cycles are two-valued** (`a/b`); `CBNE`/`DBNZ`/`BBS`/`BBC` have their own
  base costs (see 2.4.7).
- **Calls push the exact return address** — no off-by-one when matching `RET`/`RETI`.
- **`TCALL n` vectors** are words at `$FFDE - 2*n` (`TCALL 15` = `$FFC0`, the IPL entry);
  `BRK` shares the `TCALL 0` vector `$FFDE`.
- **All 256 opcodes are defined** — no undefined/duplicate encodings to fall back on.
- **Writes to `$00F0-$00FF` are hardware I/O** (TEST, port control, DSP address/data,
  timers, counters, communication ports) and stores there have side effects (dummy reads!);
  flag them when disassembling drivers.
- **`SLEEP`/`STOP` never return** on the SNES (no interrupt sources); treat them as
  `halt`.

---

## Sources

- **Nintendo, "SNES Development Manual Book I"** (OCR text
  `DEV_TEMP/ocr/SNES_Development_Manual_Book_I.txt`):
  - **Section 4 "Super NES CPU Data"** (4-1 outline, 4-2 CPU terminal functions, 4-3
    functions, 4-4 addressing modes, 4-5 command set alphabetical, 4-6 command set matrix,
    4-7 cycles/bytes of addressing modes, 4-8 differences among 65C816/65C02/6502,
    4-9 restrictions upon use and application information, 4-10/4-11 command details,
    4-12 AC characteristics) — the structure of section 1 of this document follows this
    table of contents.
  - **Appendix C "SPC700 Commands"** (C.1 summary and operand symbols Table C-1;
    operational symbols C-2; flag column symbols C-3; command tables C-4 to C-20:
    8-bit data transmission, arithmetic, logic, increment/decrement, shift/rotate,
    16-bit data transmission, multiply/divide, bit operations, subroutine call/return,
    stack, program status flag operations, other commands).
  - **Section 3-8 "CPU Organization"** (SPC700 registers, PSW, memory space, direct pages,
    stack behavior, addressing-mode summary) — used for the SPC700 architecture text.
- **WDC W65C816S Datasheet** (Western Design Center, rev. March 13, 2024, www.WDC65xx.com):
  Table 3-1 (addressing mode summary with cycle/byte notes), Table 5-1 (92 instructions),
  Tables 5-2/5-3 (vectors), Table 5-4 (opcode matrix with cycles/bytes), Table 5-5
  (operation/opcode/status register flags), Table 5-6 (addressing mode symbols),
  Table 7-1 (6502/65C02/65C816 caveats), section 7 (restrictions upon use: stack/direct
  addressing, mode switching, interrupts, WAI/STP, MVN/MVP DBR, BRK signature, WDM).
  Used to reconstruct the Section 4 content, which is missing from the provided OCR
  extraction of Book I (the text jumps from 3-9 page 194 to Appendix A page 195).
- **fullsnes (nocash)**, problemkaputt.de/fullsnes.htm — SPC700 instruction set
  (opcodes, bytes, cycles, flags, addressing modes) and 65C816 opcode notes; used to
  complete Appendix C tables C-5/C-6/C-8/C-11..C-15 whose rows were lost in the OCR scan.
- **ares (bsnes-lineage) emulation sources**, ares/component/processor/spc700 and
  ares/component/processor/wdc65816 (GitHub) — cycle-level verification of the SPC700
  instruction timings (MUL=9, DIV=12, MOVW dp,YA=5, branch costs, dummy-read behavior) and
  of the 65C816 effective-address rules (bank usage of indirect jumps, MVN/MVP operand
  order and DBR effect, indexed page-cross/16-bit-index penalties, (d,x) wrap bug).
- The snesdev wiki (snes.nesdev.org) was unreachable at the time of writing (Cloudflare
  block); the WDC datasheet and fullsnes were used as the cross-check references instead.







