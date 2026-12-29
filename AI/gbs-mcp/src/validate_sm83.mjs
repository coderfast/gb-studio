#!/usr/bin/env node
// Valida el desensamblador sm83.mjs contra el manual rgbds man/gbz80.7 (forma sintáctica + Bytes).
// Uso: node src/validate_sm83.mjs   (exit 0 si todo OK)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { disasm } from "./sm83.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MANUAL = path.join(__dirname, "..", "..", "tools", "rgbds", "man", "gbz80.7");

// ---------- 1) parsear manual: forma -> bytes ----------
function parseManual(text) {
  const forms = new Map();
  const marks = [];
  const re = /^\.Ss (.+)$/gm;
  let m;
  while ((m = re.exec(text))) marks.push({ idx: m.index, form: m[1].trim(), start: m.index + m[0].length });
  for (let i = 0; i < marks.length; i++) {
    const end = i + 1 < marks.length ? marks[i + 1].idx : text.length;
    const block = text.slice(marks[i].start, end);
    const bm = /Bytes:\s*(\d+)/.exec(block);
    if (bm) forms.set(marks[i].form, parseInt(bm[1], 10));
  }
  return forms;
}

// ---------- 2) texto de mi disasm -> forma canónica estilo gbz80 ----------
function canonical(raw, isCB) {
  // REGlas de clases: el manual documenta CLASES de operandos (r8/r16/cc), no registros concretos.
  let t = raw.trim();
  if (t === "NONI" || t.startsWith("DB $")) return null; // opcodes inválidos: fuera del manual
  // literales previos a la regla genérica de hex
  t = t.replace(/^RST \$[0-9A-F]{2}$/, "RST vec");
  t = t.replace(/\(\$FF00\+C\)/g, "[C]");
  t = t.replace(/\(HL\+\)/g, "[HLI]").replace(/\(HL-\)/g, "[HLD]");
  t = t.replace(/\(BC\)/g, "[r16]").replace(/\(DE\)/g, "[r16]").replace(/\(HL\)/g, "[HL]");
  // hex -> inmediatos
  t = t.replace(/\$[0-9A-F]{4}/g, "n16").replace(/\$[0-9A-F]{2}/g, "n8");
  // dialectos / alias -> manual
  t = t.replace(/^JP \(HL\)$/, "JP HL");
  t = t.replace(/^JP \[HL\]$/, "JP HL");
  t = t.replace(/^JR (cc,)?n16$/m, (s) => s); // JR n16 / JR cc,n16 ya ok
  t = t.replace(/^ADD SP,n8$/, "ADD SP,e8");
  t = t.replace(/^LD HL,SP\+n8$/, "LD HL,SP+e8");
  t = t.replace(/^LDH \(n8\),A$/, "LDH [n16],A").replace(/^LDH A,\(n8\)$/, "LDH A,[n16]");
  t = t.replace(/^LD \[C\],A$/, "LDH [C],A").replace(/^LD A,\[C\]$/, "LDH A,[C]");
  t = t.replace(/^LD \((BC|DE|HL|n16)\)/, (s, o) => `LD [${o === "n16" ? "n16" : "r16"}]`); // solo si aún con paréntesis
  t = t.replace(/\((BC|DE|HL|n16)\)/g, (s, o) => `[${o}]`);
  // ALU sin "A," en el texto -> añadirlo y abstraer operando (manual: SUB A,r8 / A,n8 / A,[HL])
  t = t.replace(/^(SUB|CP|AND|XOR|OR) (B|C|D|E|H|L|A|n8|\[HL\])$/, (s, op2, operand) => {
    const o = (operand === "n8" || operand === "[HL]") ? operand : "r8";
    return `${op2} A,${o}`;
  });
  // PUSH/POP AF explícito ya coincide; BC/DE/HL -> r16
  t = t.replace(/^(PUSH|POP) (BC|DE|HL)$/, "$1 r16");
  // saltos: mine 'JP NZ,n16' ya coincide; 'CALL NZ,n16' ok; 'RET cc' ok
  if (isCB) {
    t = t.replace(/^(RLC|RRC|RL|RR|SLA|SRA|SWAP|SRL) (B|C|D|E|H|L|A)$/, "$1 r8");
    t = t.replace(/^(BIT|RES|SET) (\d+),(B|C|D|E|H|L|A|\[HL\])$/, (s, op2, n, rr) => `${op2} u3,${rr === "[HL]" ? "[HL]" : "r8"}`);
    return t;
  }
  // --- clases de operandos (tabla del manual) ---
  // LD
  t = t.replace(/^LD (BC|DE|HL|SP),(n16)$/, (s, rr, imm) => (rr === "SP" ? `LD SP,${imm}` : "LD r16,n16"));
  t = t.replace(/^LD (\[HL\]|B|C|D|E|H|L|A),n8$/, (s, d) => (d === "[HL]" ? "LD [HL],n8" : "LD r8,n8"));
  t = t.replace(/^LD (BC|DE|HL),A$/, "LD [r16],A");
  t = t.replace(/^LD (\[HL\]),(B|C|D|E|H|L|A)$/, "LD [HL],r8");
  t = t.replace(/^LD (B|C|D|E|H|L|A),\[HL\]$/, "LD r8,[HL]");
  t = t.replace(/^LD (B|C|D|E|H|L|A),(B|C|D|E|H|L|A)$/, "LD r8,r8");
  t = t.replace(/^LD A,\[(BC|DE|HL)\]$/, "LD A,[r16]");
  // INC/DEC
  t = t.replace(/^(INC|DEC) (BC|DE|HL)$/, "$1 r16");
  t = t.replace(/^(INC|DEC) (B|C|D|E|H|L|A)$/, "$1 r8");
  // ADD HL
  t = t.replace(/^ADD HL,(BC|DE|HL)$/, "ADD HL,r16");
  // saltos con condición -> clase
  t = t.replace(/^JR (NZ|Z|NC|C),n16$/, "JR cc,n16");
  t = t.replace(/^JP (NZ|Z|NC|C),n16$/, "JP cc,n16");
  t = t.replace(/^CALL (NZ|Z|NC|C),n16$/, "CALL cc,n16");
  t = t.replace(/^RET (NZ|Z|NC|C)$/, "RET cc");
  // ALU: operando -> clase (con [HL] específico que existe)
  t = t.replace(/^(ADD|ADC|SUB|SBC|AND|XOR|OR|CP) A,(B|C|D|E|H|L|A)$/, "$1 A,r8");
  return t;
}

// ---------- 3) recorrer opcodes con mi disasm real ----------
function myForm(op, isCB) {
  const buf = isCB ? Buffer.from([0xCB, op, 0, 0]) : Buffer.from([op, 0x34, 0x34, 0x00]);
  const rows = disasm(buf, { bank: 0, start: 0x0000, count: 1, maxRows: 1, sym: null });
  const r = rows[0];
  if (!r || r.error) return { err: "disasm-error" };
  const len = r.bytes.trim().split(/\s+/).length;
  let text = r.text;
  // disasm con simbolos=null no sustituye... sí sustituye hex; canonicalizar
  return { text, len, canonical: canonical(text, isCB) };
}

const manual = parseManual(fs.readFileSync(MANUAL, "utf8"));
console.log(`manual: ${manual.size ?? manual.size} formas...`.replace(`${manual.size}`, String(manual.size)));
console.log(`formas en manual: ${manual.size}`);

const missingForm = [];   // mi forma no está en el manual (o canonizador incompleto)
const byteMismatch = [];  // mi longitud != Bytes del manual (BUG real si mi forma sí existe)
let checked = 0, invalid = 0;

const invalidList = [];
for (let op = 0; op < 256; op++) {
  if (op === 0xCB) { invalidList.push("CB(prefijo)"); invalid++; continue; }
  const r = myForm(op, false);
  if (r.canonical === null) { invalid++; invalidList.push(`0x${op.toString(16)}: ${r.text}`); continue; }
  checked++;
  if (!r.canonical) { missingForm.push(`0x${op.toString(16).toUpperCase()}: ${r.text} (${r.err})`); continue; }
  if (!manual.has(r.canonical)) missingForm.push(`0x${op.toString(16).toUpperCase()}: "${r.text}" -> forma "${r.canonical}" no está en el manual`);
  else {
    const exp = manual.get(r.canonical);
    if (exp !== r.len) byteMismatch.push(`0x${op.toString(16).toUpperCase()}: "${r.canonical}" mi=${r.len} manual=${exp} [${r.text}]`);
  }
}
for (let op = 0; op < 256; op++) {
  const r = myForm(op, true);
  if (r.canonical === null) { invalid++; invalidList.push(`CB ${op.toString(16)}: ${r.text}`); continue; }
  checked++;
  if (!r.canonical) { missingForm.push(`CB ${op.toString(16).toUpperCase()}: ${r.text} (${r.err})`); continue; }
  if (!manual.has(r.canonical)) missingForm.push(`CB ${op.toString(16).toUpperCase()}: "${r.text}" -> forma "${r.canonical}" no está en el manual`);
  else {
    const exp = manual.get(r.canonical);
    if (exp !== r.len) byteMismatch.push(`CB ${op.toString(16).toUpperCase()}: "${r.canonical}" mi=${r.len} manual=${exp} [${r.text}]`);
  }
}

// formas del manual no ejercitadas (info; aliases/variantes permitidas)
const used = new Set();
for (let op = 0; op < 256; op++) {
  const a = myForm(op, false), b = myForm(op, true);
  if (a.canonical) used.add(a.canonical);
  if (b.canonical) used.add(b.canonical);
}
const unused = [...manual.keys()].filter(f => !used.has(f));

console.log(`\nopcodes validados: ${checked} | inválidos/prefijo: ${invalid}`);
if (invalidList.length) console.log("inválidos: " + invalidList.join(", "));
console.log(`COINCIDENCIAS DE FORMA: ${checked - missingForm.length}/${checked}`);
console.log(`TAMAÑOS OK: ${checked - missingForm.length - byteMismatch.length}/${checked - missingForm.length}`);
if (byteMismatch.length) { console.log(`\n== MISMATCH DE BYTES (${byteMismatch.length}) ==`); byteMismatch.slice(0, 40).forEach(l => console.log("  " + l)); }
if (missingForm.length) { console.log(`\n== FORMA NO ENCONTRADA (${missingForm.length}) ==`); missingForm.slice(0, 60).forEach(l => console.log("  " + l)); }
if (unused.length) { console.log(`\n== FORMAS DEL MANUAL SIN USAR (${unused.length}) ==`); unused.forEach(l => console.log("  " + l)); }

const ok = byteMismatch.length === 0 && missingForm.length === 0;
console.log(ok ? "\nSM83 VALIDATION OK" : `\n${byteMismatch.length + missingForm.length} problema(s)`);
process.exit(ok ? 0 : 1);
