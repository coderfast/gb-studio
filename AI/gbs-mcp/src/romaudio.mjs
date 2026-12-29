#!/usr/bin/env node
// Extrae el SONIDO de una ROM ejecutándola en el emulador headless con audio REAL:
// stub de XAudioServer captura las muestras del APU (float32 estéreo) y escribe un WAV;
// un hook sobre los writers APU registra cada escritura de registro con su instante en
// ciclos y genera además un .vgm apto para assets/sounds/ de GB Studio.
// Uso: node src/romaudio.mjs <rom> [segundos=5] [tecla:start|a|...]
//   tecla admite varias separadas por coma (ej. start,b) → pulsaciones encadenadas
//   a ~1 s, 2,5 s, 4 s… (una sola tecla conserva el comportamiento anterior).
// Salida: <base>_audio.wav + <base>_gs.wav + <base>_audio.vgm + <base>_audio.txt
// (stats + detección de bucle). Cero dependencias.
import fs from "node:fs";
import path from "node:path";
import { GbSession } from "./emulator.mjs";

function writeRetry(p, data, tries = 8) {
  for (let i = 0; i < tries; i++) {
    try { fs.writeFileSync(p, data); return; }
    catch (e) { if (i === tries - 1) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400); }
  }
}

// WAV 16-bit PCM estéreo (RIFF estándar, reproducible en cualquier reproductor)
function encodeWav(float32Interleaved, sampleRate) {
  const n = float32Interleaved.length;
  const dataBytes = n * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + dataBytes, 4); buf.write("WAVE", 8);
  buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(2, 22);                       // canales
  buf.writeUInt32LE(sampleRate, 24);              // rate
  buf.writeUInt32LE(sampleRate * 4, 28);          // byteRate
  buf.writeUInt16LE(4, 32);                       // blockAlign
  buf.writeUInt16LE(16, 34);                      // bits
  buf.write("data", 36); buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < n; i++) {
    let v = float32Interleaved[i];
    if (v > 1) v = 1; else if (v < -1) v = -1;
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  return buf;
}

// WAV 8000 Hz mono 8-bit sin signo — camino feliz de compileWav del fork:
// rate en [8000,8192] y 8 bits => no resamplea ni convierte de su lado.
function encodeGsWav(float32Interleaved, sampleRate) {
  const frames = float32Interleaved.length >> 1;
  const outN = Math.max(1, Math.round((frames * 8000) / sampleRate));
  const dataBytes = outN;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + dataBytes, 4); buf.write("WAVE", 8);
  buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22);                       // mono
  buf.writeUInt32LE(8000, 24);                    // rate
  buf.writeUInt32LE(8000, 28);                    // byteRate
  buf.writeUInt16LE(1, 32);                       // blockAlign
  buf.writeUInt16LE(8, 34);                       // bits
  buf.write("data", 36); buf.writeUInt32LE(dataBytes, 40);
  const step = sampleRate / 8000;
  for (let i = 0; i < outN; i++) {
    const pos = i * step;
    const i0 = Math.floor(pos);
    const frac = pos - i0;
    const s0 = float32Interleaved[Math.min(i0, frames - 1) * 2] + float32Interleaved[Math.min(i0, frames - 1) * 2 + 1];
    const i1 = Math.min(i0 + 1, frames - 1);
    const s1 = float32Interleaved[i1 * 2] + float32Interleaved[i1 * 2 + 1];
    let v = Math.round(((s0 + (s1 - s0) * frac) / 2) * 127 + 128); // /2 = promedio L/R
    if (v < 0) v = 0; else if (v > 255) v = 255;
    buf[44 + i] = v;
  }
  return buf;
}

// ── Detección de bucle de música ─────────────────────────────────────────────
// Envoltura de amplitud a ~100 Hz; para cada lag (0,5 s .. dur/2, paso 30 ms)
// correlación de Pearson entre env[t0..t0+lag) y env[t0+lag..t0+2·lag) con
// mejores t0 mediante sumas de prefijo (O(N) por lag). Entre los lags que
// superan el umbral se queda con el MÁS LARGO: el beat (0,5 s) también
// correlaciona, pero el bucle de música es la frase larga. Guarda de
// sobreajuste: exige ≥20 posiciones de t0 (evita lags extremos con pocos datos).
function detectLoop(pcm, sampleRate, { threshold = 0.78, bucketHz = 100, stepMs = 30, minT0 = 20 } = {}) {
  const frames = pcm.length >> 1;
  const samplesPerBucket = Math.max(1, Math.round(sampleRate / bucketHz));
  const nB = Math.floor(frames / samplesPerBucket);
  if (nB < 150) return null; // < 1,5 s: sin ventana suficiente
  const env = new Float64Array(nB);
  for (let b = 0; b < nB; b++) {
    let m = 0;
    const base = b * samplesPerBucket;
    for (let i = 0; i < samplesPerBucket; i++) {
      const o = (base + i) * 2;
      const a0 = pcm[o] < 0 ? -pcm[o] : pcm[o];
      const a1 = pcm[o + 1] < 0 ? -pcm[o + 1] : pcm[o + 1];
      if (a0 > m) m = a0;
      if (a1 > m) m = a1;
    }
    env[b] = m;
  }
  // Sumas de prefijo de env, env² para medias/varianzas en O(1)
  const pre = new Float64Array(nB + 1);
  const pre2 = new Float64Array(nB + 1);
  for (let i = 0; i < nB; i++) { pre[i + 1] = pre[i] + env[i]; pre2[i + 1] = pre2[i] + env[i] * env[i]; }
  const lagMin = Math.ceil(0.5 * bucketHz);
  const lagMax = Math.floor(nB / 2);
  const step = Math.max(1, Math.round((stepMs / 1000) * bucketHz));
  let best = { score: 0, lag: 0, t0: 0 };
  let above = null; // candidato más largo con score ≥ umbral
  for (let L = lagMin; L <= lagMax; L += step) {
    // p[i] = env[i]*env[i+L] → Σab(t0) = Σ p[t0..t0+L) por prefijos
    const p = new Float64Array(nB - L);
    for (let i = 0; i < p.length; i++) p[i] = env[i] * env[i + L];
    const preP = new Float64Array(p.length + 1);
    for (let i = 0; i < p.length; i++) preP[i + 1] = preP[i] + p[i];
    const limit = nB - 2 * L;
    if (limit < minT0) continue; // demasiados pocos t0: sobreajuste
    let lagBest = { score: -1, t0: 0 };
    for (let t0 = 0; t0 <= limit; t0++) {
      const sA = pre[t0 + L] - pre[t0];
      const sA2 = pre2[t0 + L] - pre2[t0];
      const sB = pre[t0 + 2 * L] - pre[t0 + L];
      const sB2 = pre2[t0 + 2 * L] - pre2[t0 + L];
      const sAB = preP[t0 + L] - preP[t0];
      const denom = Math.sqrt((L * sA2 - sA * sA) * (L * sB2 - sB * sB));
      if (denom <= 1e-12) continue;
      const r = (L * sAB - sA * sB) / denom;
      if (r > lagBest.score) lagBest = { score: r, t0 };
    }
    if (lagBest.score > best.score) best = { score: lagBest.score, lag: L, t0: lagBest.t0 };
    if (lagBest.score >= threshold) above = { score: lagBest.score, lag: L, t0: lagBest.t0 };
  }
  const chosen = above;
  if (!chosen || chosen.lag === 0) return { score: best.score, loop: false };
  return {
    score: chosen.score,
    loop: true,
    start: chosen.t0 / bucketHz,          // segundos
    end: (chosen.t0 + chosen.lag) / bucketHz,
    period: chosen.lag / bucketHz,
  };
}

function fmtTime(sec) {
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${String(m).padStart(2, "0")}:${s.toFixed(1).padStart(4, "0")}`;
}

const [, , romArg, secArg, keyArg] = process.argv;
if (!romArg) {
  console.error("uso: node src/romaudio.mjs <rom> [segundos=5] [tecla:start|a|...|start,b]");
  process.exit(1);
}
const seconds = Math.max(1, Math.min(120, Number(secArg) || 5));
const KEYCODES = { right:0, left:1, up:2, down:3, a:4, b:5, select:6, start:7 };
const keys = keyArg ? keyArg.split(",").map((k) => k.trim().toLowerCase()).filter(Boolean) : [];
for (const k of keys) {
  if (KEYCODES[k] === undefined) { console.error(`tecla desconocida: ${k} (valores: ${Object.keys(KEYCODES).join(",")})`); process.exit(1); }
}

// ── Trazas APU → VGM ─────────────────────────────────────────────────────────
// Se envuelven memoryWriter[0xFF10-0xFF26|0xFF30-0xFF3F] y sus gemelas
// memoryHighWriter[0x10-0x26|0x30-0x3F] (LDH usa las segundas). Cada wrapper
// timestampa con abs + audioTicks: abs acumula los tramos ya flusheados por
// audioJIT (también el del bucle principal) y audioTicks son los ciclos
// pendientes desde el último JIT — el delta entre escrituras es exacto.
// Re-wrap cada ~400 runs por si el core reasigna entradas de la tabla.
const APU_RANGES = [[0x10, 0x26], [0x30, 0x3f]]; // 0x27-0x2F: el parser VGM los rechaza
const VGM_SPLIT = 11650; // máx. muestras 0x61 por comando (nibble de delay ≤ 16)

function installApuTrace(gb) {
  if (!gb.__apuTrace) {
    const st = { events: [], abs: 0 };
    gb.__apuTrace = st;
    const origJIT = gb.audioJIT;
    gb.audioJIT = function () {
      st.abs += this.audioTicks;
      return origJIT.apply(this, arguments);
    };
  }
  const st = gb.__apuTrace;
  const wrapTable = (table, base, isHigh) => {
    for (const [lo, hi] of APU_RANGES) {
      for (let i = lo; i <= hi; i++) {
        const idx = isHigh ? i : base + i;
        const cur = table[idx];
        if (typeof cur !== "function" || cur.__apuTraced) continue;
        const orig = cur;
        const reg = 0xff00 | i;
        const w = function (parentObj, address, data) {
          st.events.push({ t: st.abs + parentObj.audioTicks, reg, data: data & 0xff });
          return orig.apply(this, arguments);
        };
        w.__apuTraced = true;
        table[idx] = w;
      }
    }
  };
  wrapTable(gb.memoryWriter, 0xff00, false);
  wrapTable(gb.memoryHighWriter, 0, true);
  return st;
}

function encodeVgm(events, endCycles, { rate = 44100, clock = 4194304 } = {}) {
  const toSamples = (cycles) => Math.round((cycles * rate) / clock);
  const parts = [];
  let cur = 0;
  let pending = false;
  const wait = (n) => {
    while (n > VGM_SPLIT) { parts.push(Buffer.from([0x61, VGM_SPLIT & 0xff, VGM_SPLIT >> 8])); n -= VGM_SPLIT; }
    parts.push(Buffer.from([0x61, n & 0xff, n >> 8]));
    pending = false;
  };
  for (const e of events) {
    const s = toSamples(e.t);
    const delta = s - cur;
    if (delta > 0) { wait(delta); cur = s; }
    parts.push(Buffer.from([0xb3, (e.reg & 0xff) - 0x10, e.data]));
    pending = true;
  }
  const endS = toSamples(endCycles);
  if (endS > cur) wait(endS - cur);
  else if (pending) wait(0); // flushea la fila de escrituras antes del fin
  parts.push(Buffer.from([0x66]));
  const data = Buffer.concat(parts);
  const header = Buffer.alloc(0x100);
  header.write("Vgm ", 0);
  header.writeUInt32LE(0x100 + data.length - 4, 0x04); // EOF
  header.writeUInt32LE(0x00000171, 0x08);             // versión ≥ 0x161
  header.writeUInt32LE(0xcc, 0x34);                   // datos en 0x34+0xCC = 0x100
  return Buffer.concat([header, data]);
}

const s = new GbSession();
const loaded = s.load(romArg, { audio: true });
const trace = installApuTrace(s.gb);
console.log(`cargado ${loaded.rom} (${loaded.size} B) · audio ON · objetivo ${seconds}s`);

// Reloj = muestras de audio: corresponden a tiempo real del emulador (el contador
// de frames ahora es exacto, §3.6, pero las muestras siguen siendo el reloj directo
// para duración y para el bucle).
const rate = s._audioCapture.sampleRate;
const target = Math.round(seconds * rate * 2); // intercalado L,R
const cap = Math.ceil(seconds * 400) + 4000;   // ~125 runs/s reales → margen 3x
let keyIdx = 0, guard = 0; // keyIdx: teclas ya pulsadas (ver keys)
while (guard++ < cap) {
  s.gb.run();
  if (guard % 400 === 0) installApuTrace(s.gb); // re-wrap por si el core reasignó la tabla
  if (keyIdx < keys.length && s._audioCapture.samples >= rate * 2 * (1 + 1.5 * keyIdx)) {
    const k = keys[keyIdx];
    s.gb.JoyPadEvent(KEYCODES[k], true);
    for (let i = 0; i < 6; i++) s.gb.run();
    s.gb.JoyPadEvent(KEYCODES[k], false);
    console.log(`pulsada: ${k} @~${(1 + 1.5 * keyIdx).toFixed(1)}s`);
    keyIdx++;
  }
  if (s._audioCapture.samples >= target) break;
}
console.log(`runs=${guard} · frames=${s.frames} (contador real por VBlank)`);

const out = s.drainAudio();
if (!out || !out.pcm.length) { console.error("SIN AUDIO: no llegaron muestras (¿settings[0] apagado?)"); process.exit(2); }

// Stats (float32 intercalado L,R)
let peak = 0, sumSq = 0, active = 0;
const n = out.pcm.length;
for (let i = 0; i < n; i++) {
  const v = out.pcm[i], a = v < 0 ? -v : v;
  if (a > peak) peak = a;
  sumSq += v * v;
  if (a > 0.001) active++;
}
const frames = n / 2;
const duration = frames / out.sampleRate;
const rms = Math.sqrt(sumSq / n);
const wavPath = path.join(path.dirname(romArg), path.basename(romArg).replace(/\.(gb|gbc)$/i, "") + "_audio.wav");
writeRetry(wavPath, encodeWav(out.pcm, out.sampleRate));

console.log(`wav      : ${wavPath}`);
console.log(`rate     : ${out.sampleRate} Hz · ${out.channels} canales · ${frames} frames de audio`);
console.log(`duracion : ${duration.toFixed(2)} s (pedido ~${seconds}s)`);
console.log(`peak=${peak.toFixed(4)} rms=${rms.toFixed(4)} activo=${((active / n) * 100).toFixed(1)}%`);

// WAV óptimo para GB Studio (8000 Hz mono 8-bit — compileWav no toca nada)
const gsPath = wavPath.replace(/_audio\.wav$/, "_gs.wav");
writeRetry(gsPath, encodeGsWav(out.pcm, out.sampleRate));
console.log(`gs wav   : ${gsPath} (8000 Hz mono 8-bit)`);

// VGM: escrituras APU registradas durante la misma ejecución
const endCycles = trace.abs + s.gb.audioTicks;
const vgmPath = wavPath.replace(/_audio\.wav$/, "_audio.vgm");
const vgm = encodeVgm(trace.events, endCycles);
writeRetry(vgmPath, vgm);
console.log(`vgm      : ${vgmPath} (${vgm.length} B, ${trace.events.length} escrituras APU, ${endCycles} ciclos)`);

// Bucle de música + sidecar de stats (_audio.txt)
const loop = detectLoop(out.pcm, out.sampleRate);
const loopLine = loop && loop.loop
  ? `LOOP detectado: de ${fmtTime(loop.start)} a ${fmtTime(loop.end)} (periodo ${loop.period.toFixed(1)} s, confianza ${loop.score.toFixed(2)})`
  : `sin bucle detectado en la ventana (mejor confianza ${loop ? loop.score.toFixed(2) : "n/a"})`;
console.log(loopLine);
const txtPath = wavPath.replace(/_audio\.wav$/, "_audio.txt");
writeRetry(txtPath, [
  `rom       : ${loaded.rom}`,
  `rate      : ${out.sampleRate} Hz`,
  `duracion  : ${duration.toFixed(2)} s`,
  `peak      : ${peak.toFixed(4)}`,
  `rms       : ${rms.toFixed(4)}`,
  `activo    : ${((active / n) * 100).toFixed(1)}%`,
  `escrituras APU : ${trace.events.length}`,
  loopLine,
  "",
].join("\r\n"));
console.log(`txt      : ${txtPath}`);

console.log(peak < 0.001 ? "SILENCIO (el APU no llegó a sonar en esta ventana)" : "OK — hay señal de audio");
