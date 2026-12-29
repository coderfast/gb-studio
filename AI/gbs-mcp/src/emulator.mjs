// Playtest headless: driver del GameBoyCore.js embebido de GB Studio.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { encodePng } from "./png.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CORE_PATH = path.join(__dirname, "..", "vendor", "gbemulator", "GameBoyCore.js");
const IO_PATH = path.join(__dirname, "..", "vendor", "gbemulator", "GameBoyIO.js");
const coreSrc = fs.readFileSync(CORE_PATH, "utf8");
const ioSrc = fs.readFileSync(IO_PATH, "utf8");

// Copia del array settings de GameBoyIO.js (audio desactivado)
const makeSettings = () => [
  false, // 0 audio
  true,  // 1 boot ROM
  false, // 2 priority GB
  1,     // 3 volume
  true,  // 4 colorize GB
  false, // 5 allow typed arrays
  8,     // 6 interval ms
  10, 20,// 7/8 audio spans
  false, false, // 9/10 mbc overrides
  false, // 11 use GB bootrom instead of GBC
  false, // 12 scale in JS
  true,  // 13 image smoothing
  [true, true, true, true] // 14 channels
];

function makeCanvas() {
  const ctx = {
    createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: () => {}, getImageData: (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    drawImage: () => {}, fillRect: () => {}, clearRect: () => {},
    set fillStyle(v) {}, get fillStyle() { return "#000"; },
    set imageSmoothingEnabled(v) {}, get imageSmoothingEnabled() { return false; }
  };
  return { width: 160, height: 144, style: {}, getContext: () => ctx };
}

const KEYCODES = { right: 0, left: 1, up: 2, down: 3, a: 4, b: 5, select: 6, start: 7 };

export class GbSession {
  constructor() { this.gb = null; this.romPath = null; this.frames = 0; this.shots = 0; }

  load(romPath, { audio = false } = {}) {
    const bytes = fs.readFileSync(romPath);
    // El core espera la ROM como string binario (charCodeAt por byte)
    const romBinary = bytes.toString("latin1");
    const canvas = makeCanvas();
    const sandbox = {
      // "audio=true" en href hace que GameBoyIO.js encienda settings[0] (su var settings
      // pisa el del sandbox; el href es la única palanca). XAudioServer stub captura muestras.
      window: { location: { href: audio ? "node:///?audio=true" : "" }, addEventListener: () => {}, removeEventListener: () => {} },
      navigator: { userAgent: "NodeGBS-MCP", language: "en-US" },
      document: { createElement: () => makeCanvas(), getElementById: () => makeCanvas(), hidden: false, msHidden: false, mozHidden: false, webkitHidden: false },
      settings: makeSettings(),
      cout: () => {},
      console,
      Uint8Array, Int32Array, Uint8ClampedArray, ArrayBuffer,
      // GBI/O wrapper globals por si acaso
      findValue: () => null, setValue: () => {}, delValue: () => {}, deleteValue: () => {},
      arrayToBase64: (a) => Buffer.from(a).toString("base64"),
      atob: (s) => Buffer.from(s, "base64").toString("latin1"),
      btoa: (s) => Buffer.from(s, "latin1").toString("base64"),
      __rom: romBinary
    };
    this._audioCapture = null;
    if (audio) {
      const capture = { sampleRate: 44100, chunks: [], samples: 0 };
      sandbox.XAudioServer = class {
        constructor(channels, rate) { capture.channels = channels; capture.sampleRate = rate; }
        writeAudioNoCallback(buf) { capture.chunks.push(Float32Array.from(buf)); capture.samples += buf.length; }
        changeVolume() {}
        remainingBuffer() { return 1 << 30; } // "buffer lleno": sin recálculo de velocidad
      };
      this._audioCapture = capture;
    }
    vm.createContext(sandbox);
    // GameBoyIO.js define initNewCanvas/initNewCanvasSize/settings que el core invoca
    vm.runInContext(ioSrc, sandbox, { filename: "GameBoyIO.js" });
    vm.runInContext(coreSrc, sandbox, { filename: "GameBoyCore.js" });
    const Ctor = sandbox.GameBoyCore;
    if (typeof Ctor !== "function") throw new Error("GameBoyCore no definido en el core");
    this.gb = new Ctor(canvas, sandbox.__rom);
    // Contador de frames fiable (PLAN_DEVS §3.6): prepareFrame se ejecuta una
    // vez por VBlank real con LCD encendido, haya o no cambios de píxeles.
    // Sustituye al detector por hash de framebuffer, que subestimaba ~10-20x
    // en pantallas estáticas y podía colgar run() indefinidamente.
    const origPrepareFrame = this.gb.prepareFrame;
    this.gb.prepareFrame = () => {
      origPrepareFrame.call(this.gb);
      this.frames++;
    };
    this.gb.start();
    // Los pone el wrapper run() de GameBoyIO antes de su intervalo
    this.gb.firstIteration = Date.now();
    this.gb.iterations = 0;
    this.gb.stopEmulator &= ~2;
    this.romPath = romPath;
    this.frames = 0;
    // avanza hasta el primer frame pintado
    this._advanceFrames(1, 40000);
    return { ok: true, rom: path.basename(romPath), size: bytes.length };
  }

  // Ejecuta gb.run() hasta que el contador real de frames avance en `n`,
  // con tope de llamadas para no colgar si el LCD está apagado (prepareFrame
  // no se ejecuta con LCD off). Devuelve los frames realmente avanzados.
  _advanceFrames(n, maxCalls) {
    const before = this.frames;
    const target = before + n;
    for (let calls = 0; this.frames < target && calls < maxCalls; calls++) {
      try { this.gb.run(); }
      catch (e) { throw new Error(`core.run() fallo: ${e.message}`); }
    }
    return this.frames - before;
  }

  run(nFrames = 60) {
    if (!this.gb) throw new Error("no hay ROM cargada (playtest_load primero)");
    // ~2,1 run()/frame medido; tope 20x + margen fijo para no colgar (LCD off)
    const framesObserved = this._advanceFrames(nFrames, nFrames * 40 + 4000);
    return { requested: nFrames, framesObserved, totalFrames: this.frames };
  }

  press(keys, { frames = 8, holdFrames = 6 } = {}) {
    if (!this.gb) throw new Error("no hay ROM cargada");
    const list = Array.isArray(keys) ? keys : [keys];
    for (const k of list) {
      const code = KEYCODES[String(k).toLowerCase()];
      if (code === undefined) throw new Error(`tecla desconocida: ${k} (valores: ${Object.keys(KEYCODES).join(",")})`);
      this.gb.JoyPadEvent(code, true);
    }
    this.run(holdFrames);
    for (const k of list) this.gb.JoyPadEvent(KEYCODES[String(k).toLowerCase()], false);
    this.run(frames);
    return { pressed: list, totalFrames: this.frames };
  }

  screenshot(outPath, { scale = 3, pixelFormat = "rgb" } = {}) {
    if (!this.gb) throw new Error("no hay ROM cargada");
    const fb = this.gb.frameBuffer;
    const W = 160, H = 144;
    if (!fb || fb.length < W * H) throw new Error(`frameBuffer invalido (len=${fb ? fb.length : 0})`);
    const rgba = Buffer.alloc(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      const v = fb[i] | 0;
      let r, g, b;
      if (pixelFormat === "bgr") { r = v & 255; g = (v >> 8) & 255; b = (v >> 16) & 255; }
      else { r = (v >> 16) & 255; g = (v >> 8) & 255; b = v & 255; }
      rgba[i*4] = r; rgba[i*4+1] = g; rgba[i*4+2] = b; rgba[i*4+3] = 255;
    }
    // escala nearest-neighbour opcional
    let outW = W, outH = H, outData = rgba;
    if (scale > 1) {
      outW = W * scale; outH = H * scale;
      outData = Buffer.alloc(outW * outH * 4);
      for (let y = 0; y < outH; y++) for (let x = 0; x < outW; x++) {
        const si = (((y / scale) | 0) * W + ((x / scale) | 0)) * 4;
        const di = (y * outW + x) * 4;
        rgba.copy(outData, di, si, si + 4);
      }
    }
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, encodePng(outW, outH, outData));
    this.shots++;
    return { path: outPath, width: outW, height: outH, frame: this.frames };
  }

  reset(romPath, opts) { return this.load(romPath || this.romPath, opts); }
  status() {
    return { loaded: !!this.gb, rom: this.romPath, frames: this.frames, screenshots: this.shots,
      audio: this._audioCapture ? { sampleRate: this._audioCapture.sampleRate, pending: this._audioCapture.chunks.length } : null };
  }

  // Drena las muestras capturadas (float32 estéreo intercalado L,R) y vacía el buffer.
  drainAudio() {
    if (!this._audioCapture) return null;
    const { sampleRate, chunks } = this._audioCapture;
    let n = 0;
    for (const c of chunks) n += c.length;
    const pcm = new Float32Array(n);
    let o = 0;
    for (const c of chunks) { pcm.set(c, o); o += c.length; }
    chunks.length = 0;
    return { sampleRate, channels: 2, pcm };
  }
}
