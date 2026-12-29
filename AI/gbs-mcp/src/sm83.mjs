// Desensamblador SM83 (Game Boy) — barrido lineal con símbolos.
// Spec: AI/GB_ROM_FORMAT.md (refs Pan Docs / GBCTR). Solo lectura; nada se ejecuta.

import { symLookup } from "./gbrom.mjs";

const R8 = ["B", "C", "D", "E", "H", "L", "(HL)", "A"];
const R16 = ["BC", "DE", "HL", "SP"];
const R16AF = ["BC", "DE", "HL", "AF"];
const CC = ["NZ", "Z", "NC", "C"];
const ALU = ["ADD A,", "ADC A,", "SUB ", "SBC A,", "AND ", "XOR ", "OR ", "CP "];

function buildTable() {
  const t = new Array(256).fill(null);
  // 0x00-0x3F (mixto explícito)
  const lo = {
    0x00:["NOP",1], 0x01:["LD BC,d16",3], 0x02:["LD (BC),A",1], 0x03:["INC BC",1], 0x04:["INC B",1], 0x05:["DEC B",1], 0x06:["LD B,d8",2], 0x07:["RLCA",1],
    0x08:["LD (a16),SP",3], 0x09:["ADD HL,BC",1], 0x0A:["LD A,(BC)",1], 0x0B:["DEC BC",1], 0x0C:["INC C",1], 0x0D:["DEC C",1], 0x0E:["LD C,d8",2], 0x0F:["RRCA",1],
    0x10:["STOP",2], 0x11:["LD DE,d16",3], 0x12:["LD (DE),A",1], 0x13:["INC DE",1], 0x14:["INC D",1], 0x15:["DEC D",1], 0x16:["LD D,d8",2], 0x17:["RLA",1],
    0x18:["JR r8",2], 0x19:["ADD HL,DE",1], 0x1A:["LD A,(DE)",1], 0x1B:["DEC DE",1], 0x1C:["INC E",1], 0x1D:["DEC E",1], 0x1E:["LD E,d8",2], 0x1F:["RRA",1],
    0x20:["JR NZ,r8",2], 0x21:["LD HL,d16",3], 0x22:["LD (HL+),A",1], 0x23:["INC HL",1], 0x24:["INC H",1], 0x25:["DEC H",1], 0x26:["LD H,d8",2], 0x27:["DAA",1],
    0x28:["JR Z,r8",2], 0x29:["ADD HL,HL",1], 0x2A:["LD A,(HL+)",1], 0x2B:["DEC HL",1], 0x2C:["INC L",1], 0x2D:["DEC L",1], 0x2E:["LD L,d8",2], 0x2F:["CPL",1],
    0x30:["JR NC,r8",2], 0x31:["LD SP,d16",3], 0x32:["LD (HL-),A",1], 0x33:["INC SP",1], 0x34:["INC (HL)",1], 0x35:["DEC (HL)",1], 0x36:["LD (HL),d8",2], 0x37:["SCF",1],
    0x38:["JR C,r8",2], 0x39:["ADD HL,SP",1], 0x3A:["LD A,(HL-)",1], 0x3B:["DEC SP",1], 0x3C:["INC A",1], 0x3D:["DEC A",1], 0x3E:["LD A,d8",2], 0x3F:["CCF",1]
  };
  for (const k in lo) t[+k] = lo[k];
  // 0x40-0x7F: LD r,r' (0x76 = HALT)
  for (let i = 0x40; i <= 0x7f; i++) {
    t[i] = i === 0x76 ? ["HALT", 1] : [`LD ${R8[(i >> 3) & 7]},${R8[i & 7]}`, 1];
  }
  // 0x80-0xBF: ALU A,r
  for (let i = 0x80; i <= 0xbf; i++) {
    t[i] = [ALU[(i >> 3) & 7] + R8[i & 7], 1];
  }
  // 0xC0-0xFF
  for (let k = 0; k < 8; k++) {
    t[0xC7 | (k << 3)] = [`RST $${(k * 8).toString(16).padStart(2, "0").toUpperCase()}`, 1];
  }
  for (let k = 0; k < 4; k++) {
    t[0xC0 | (k << 3)] = [`RET ${CC[k]}`, 1];
    t[0xC2 | (k << 3)] = [`JP ${CC[k]},a16`, 3];
    t[0xC4 | (k << 3)] = [`CALL ${CC[k]},a16`, 3];
    t[0xC1 | (k << 3)] = [`POP ${R16AF[k]}`, 1];
    t[0xC5 | (k << 3)] = [`PUSH ${R16AF[k]}`, 1];
  }
  Object.assign(t, {
    0xC3: ["JP a16", 3], 0xC9: ["RET", 1], 0xCD: ["CALL a16", 3], 0xD9: ["RETI", 1],
    0xC6: ["ADD A,d8", 2], 0xCE: ["ADC A,d8", 2], 0xD6: ["SUB d8", 2], 0xDE: ["SBC A,d8", 2],
    0xE6: ["AND d8", 2], 0xEE: ["XOR d8", 2], 0xF6: ["OR d8", 2], 0xFE: ["CP d8", 2],
    0xE0: ["LDH (a8),A", 2], 0xE1: ["POP HL", 1], 0xE2: ["LD ($FF00+C),A", 1], 0xE5: ["PUSH HL", 1],
    0xE8: ["ADD SP,r8", 2], 0xE9: ["JP (HL)", 1],
    0xEA: ["LD (a16),A", 3], 0xF3: ["DI", 1],
    0xF0: ["LDH A,(a8)", 2], 0xF1: ["POP AF", 1], 0xF2: ["LD A,($FF00+C)", 1], 0xF5: ["PUSH AF", 1],
    0xF8: ["LD HL,SP+r8", 2], 0xF9: ["LD SP,HL", 1], 0xFA: ["LD A,(a16)", 3], 0xFB: ["EI", 1],
    0xCB: ["PREFIX CB", 1]
  });
  for (const inv of [0xD3, 0xDB, 0xDD, 0xE3, 0xE4, 0xEB, 0xEC, 0xED, 0xF4, 0xFC, 0xFD]) {
    t[inv] = [`NONI`, 1];
  }
  return t;
}

function cbText(op) {
  const x = op >> 6, y = (op >> 3) & 7, z = op & 7;
  const r = R8[z];
  const rot = ["RLC", "RRC", "RL", "RR", "SLA", "SRA", "SWAP", "SRL"][y];
  if (x === 0) return [`${rot} ${r}`, 1];
  if (x === 1) return [`BIT ${y},${r}`, 1];
  if (x === 2) return [`RES ${y},${r}`, 1];
  return [`SET ${y},${r}`, 1];
}

const TABLE = buildTable();

// MBC5: banco N (1..511) en fichero offset N*0x4000..+0x3FFF (banco 0 = 0x0000).
export function bankOffset(bank) {
  return bank <= 0 ? 0 : bank * 0x4000;
}

function hex(n, w) { const mask = w === 1 ? 0xff : 0xffff; return "$" + (n & mask).toString(16).toUpperCase().padStart(w * 2, "0"); }

export function disasm(buf, { bank = 0, start = 0x0100, count = 60, sym = null, maxRows = 200, end = null } = {}) {
  const base = bankOffset(bank);
  const out = [];
  let addr = start & 0xffff;
  const max = Math.min(Math.max(1, maxRows | 0), Math.max(1, count | 0));
  for (let n = 0; n < max && (end === null || addr <= (end & 0xffff)); n++) {
    const off = base + (bank > 0 ? addr - 0x4000 : addr);
    if (off < 0 || off + 1 >= buf.length) { out.push({ addr, error: "fuera de rango" }); break; }
    const op = buf[off];
    let [text, len] = TABLE[op] || [`DB ${hex(op, 1)}`, 1];
    const bytes = [op];
    let operand = null;
    if (text === "PREFIX CB") {
      if (off + 1 >= buf.length) { out.push({ addr, bytes: [op], text: "PREFIX CB (truncado)", len: 1 }); break; }
      const cb = buf[off + 1];
      bytes.push(cb);
      const [ct] = cbText(cb);
      text = ct; len = 2;
    } else if (len === 2) {
      const d = buf[off + 1]; bytes.push(d);
      if (/r8$/.test(text)) {
        if (text.startsWith("JR")) {
          const tgt = (addr + 2 + (d >= 0x80 ? d - 256 : d)) & 0xffff;
          operand = tgt;
          text = text.replace(/r8$/, hex(tgt, 2));
        } else text = text.replace(/r8$/, hex(d, 1));
      } else if (/\(a8\)/.test(text) || /a8/.test(text)) {
        text = text.replace(/a8/g, hex(d, 1));
      } else if (/d8$/.test(text)) {
        text = text.replace(/d8$/, hex(d, 1));
      }
    } else if (len === 3) {
      const lo = buf[off + 1], hi = buf[off + 2]; bytes.push(lo, hi);
      const v = lo | (hi << 8);
      operand = v;
      text = text.replace(/a16|d16/, hex(v, 2));
    }
    let symNote = "";
    if (operand != null && sym) {
      const s = symLookup(sym, bank, operand);
      if (s) symNote = `  ; ${s}`;
    }
    const bytesHex = bytes.map(b => b.toString(16).padStart(2, "0")).join(" ").padEnd(9);
    out.push({
      addrText: `${bank.toString(16).padStart(2, "0")}:${addr.toString(16).toUpperCase().padStart(4, "0")}`,
      bytes: bytesHex, text, symNote
    });
    addr = (addr + len) & 0xffff;
  }
  return out;
}

export function formatLines(rows) {
  return rows.map(r => r.error
    ? `${r.addr != null ? r.addr.toString(16) : "?"}: ERROR ${r.error}`
    : `${r.addrText}: ${r.bytes}  ${r.text}${r.symNote || ""}`).join("\n");
}
