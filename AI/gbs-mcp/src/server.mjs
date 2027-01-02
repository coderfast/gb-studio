#!/usr/bin/env node
// gbs-mcp — servidor MCP (stdio, JSON-RPC por línea, cero dependencias).
// Transporte opcional HTTP (--http <port> | GBS_MCP_HTTP): para el enlace desde el
// menú AI-MCP de GB Studio; reutiliza el mismo handle() JSON-RPC del stdio.
// Tools: validación de proyecto GB Studio, inspección de assets y playtest headless.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { validateProject, backgroundInfo, spriteInfo, sceneInfo } from "./validate.mjs";
import { editResource, writeRleField, createResource } from "./edit.mjs";
import { buildRom, cliStatus, exportWeb, exportPocket, exportGbdk } from "./build.mjs";
import { eject } from "./eject.mjs";
import { createProject } from "./newproject.mjs";
import { importAsset } from "./importasset.mjs";
import { installPlugin } from "./plugins.mjs";
import { dialogueReview } from "./dialoguereview.mjs";
import { parseHeader, parseSym } from "./gbrom.mjs";
import { disasm, formatLines } from "./sm83.mjs";
import { uiConnect, uiStatus, uiScreenshot, uiEval, uiClick, uiClickAt, uiPressKey, uiKey, uiFindControls, uiClose } from "./uicontrol.mjs";
import { GbSession } from "./emulator.mjs";
import { encodePng } from "./png.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Ejecutado DIRECTAMENTE como script (node server.mjs / child protocoltest): adjunta
// stdio y procesa --http/GBS_MCP_HTTP. Importado IN-PROCESS (Fase 2, parte 2
// \AI\src_mcp_api_calls): NO toca stdin ni auto-arranca — el call site llama a
// startHttpServer() explícitamente.
const isDirectRun = Boolean(
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href,
);
const OUT_DIR = path.join(__dirname, "..", "out");
// Proyecto por defecto: <GBS_ROOT>/NotAHeroGB resuelto desde este fichero (portable);
// GBS_PROJECT sigue teniendo prioridad.
const DEFAULT_PROJECT = process.env.GBS_PROJECT ||
  path.join(__dirname, "..", "..", "..", "NotAHeroGB");

const session = new GbSession();

const TOOLS = [
  {
    name: "validate_project",
    description: "Valida un proyecto GB Studio: JSON, ids duplicados/referencias rotas (escenas, paletas, sprites, backgrounds), colisiones RLE (round-trip + longitud), triggers fuera de límites y PNGs ausentes. Devuelve {ok, errors[], warnings[], stats}.",
    inputSchema: { type: "object", properties: { projectDir: { type: "string", description: `Carpeta del proyecto (contiene project.gbsproj). Default: ${DEFAULT_PROJECT}` } }, additionalProperties: false }
  },
  {
    name: "scene_info",
    description: "Info de una escena: dimensiones, colisiones decodificadas (nº de sólidos), slots de paleta usados (tileColors), paletas resueltas con sus colores, actores y triggers. Identificador por id, nombre corto (ej 'mission1') o path.",
    inputSchema: { type: "object", properties: { projectDir: { type: "string" }, scene: { type: "string", description: "id | nombre corto | sufijo de nombre" } }, required: ["scene"], additionalProperties: false }
  },
  {
    name: "background_info",
    description: "Analiza un PNG de background de GB Studio: dimensiones, histograma de índices GBS (bandas de verde), nº de colores distintos y tiles únicos (riesgo de VRAM). Avisa si hay posterización o exceso de tiles únicos.",
    inputSchema: { type: "object", properties: { pngPath: { type: "string" } }, required: ["pngPath"], additionalProperties: false }
  },
  {
    name: "sprite_info",
    description: "Analiza un PNG de sprite: colores visibles Light/Mid/Dark según el indexador de GB Studio, transparencias, y opcionalmente escribe un preview escalado con la paleta in-game en AI/gbs-mcp/out/.",
    inputSchema: { type: "object", properties: {
      pngPath: { type: "string" },
      scale: { type: "number", description: "Si >1, escribe preview PNG escalado en out/ y devuelve su path" },
      spritePalette: { type: "array", items: { type: "string" }, description: "4 hex RGB de la paleta in-game (slot1=Light,2=Mid,3=Dark). Default: default-sprite del proyecto (F0E8D8,7080A0,181828)" }
    }, required: ["pngPath"], additionalProperties: false }
  },
  {
    name: "playtest_load",
    description: "Carga una ROM .gb/.gbc en el emulador headless (GameBoyCore embebido de GB Studio). La sesión persiste entre llamadas.",
    inputSchema: { type: "object", properties: { romPath: { type: "string" } }, required: ["romPath"], additionalProperties: false }
  },
  {
    name: "playtest_run",
    description: "Avanza N frames de emulación (detección de frame por cambio de framebuffer).",
    inputSchema: { type: "object", properties: { frames: { type: "number" } }, required: ["frames"], additionalProperties: false }
  },
  {
    name: "playtest_press",
    description: "Pulsa teclas (right,left,up,down,a,b,start,select) durante holdFrames, suelta y avanza frames.",
    inputSchema: { type: "object", properties: {
      keys: { type: "array", items: { type: "string" } },
      holdFrames: { type: "number", description: "frames con tecla pulsada (default 6)" },
      frames: { type: "number", description: "frames tras soltar (default 8)" }
    }, required: ["keys"], additionalProperties: false }
  },
  {
    name: "playtest_screenshot",
    description: "Captura el framebuffer 160x144 a PNG en out/ (escala nearest-neighbour opcional). Devuelve el path del fichero.",
    inputSchema: { type: "object", properties: {
      scale: { type: "number", description: "Escala (default 3)" },
      pixelFormat: { type: "string", enum: ["rgb", "bgr"], description: "Orden de canales (default rgb)" },
      name: { type: "string", description: "Nombre base del fichero sin extensión" }
    }, additionalProperties: false }
  },
  { name: "playtest_status", description: "Estado de la sesión de playtest.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  {
    name: "edit_resource",
    description: "Edita claves de nivel superior de un .gbsproj/.gbsres de forma validada (reescribe el JSON y revalida TODO el proyecto: ids, refs, RLE). set:{clave:valor}; valor null = borrar clave. Devuelve changed + validation.",
    inputSchema: { type: "object", properties: {
      file: { type: "string", description: "Ruta absoluta del .gbsres/.gbsproj" },
      set: { type: "object", description: "Claves nuevos valores a fusionar" }
    }, required: ["file", "set"], additionalProperties: false }
  },
  {
    name: "write_rle_field",
    description: "Escribe 'collisions' o 'tileColors' de una escena/background como array de enteros 0..255; comprueba longitud exacta width*height, codifica con el RLE de GB Studio y revalida el proyecto.",
    inputSchema: { type: "object", properties: {
      file: { type: "string" },
      field: { type: "string", enum: ["collisions", "tileColors"] },
      values: { type: "array", items: { type: "number" }, description: "length = width*height del recurso" }
    }, required: ["file", "field", "values"], additionalProperties: false }
  },
  {
    name: "create_resource",
    description: "Crea un recurso nuevo (scene/actor/trigger/palette...) con el JSON completo. Exige _resourceType; genera id si falta; no pisa ficheros existentes; revalida el proyecto.",
    inputSchema: { type: "object", properties: {
      file: { type: "string", description: "Ruta absoluta donde crear el .gbsres" },
      json: { type: "object", description: "Contenido completo del recurso" }
    }, required: ["file", "json"], additionalProperties: false }
  },
  {
    name: "build_rom",
    description: "Compila el proyecto a ROM (.gb/.gbc) con el CLI headless de GB Studio (CLI de este repo: out/cli/gb-studio-cli.js). Copia la ROM resultante a out/game.gb para playtest. Devuelve ok, duración, warnings y tail del log.",
    inputSchema: { type: "object", properties: {
      projectDir: { type: "string", description: `Default: ${DEFAULT_PROJECT}` },
      outputDir: { type: "string", description: "Carpeta de salida (default <project>/build)" },
      timeoutMs: { type: "number", description: "default 300000" }
    }, additionalProperties: false }
  },
  {
    name: "build_status",
    description: "Estado del CLI de build (existe, fuente clonada, npm instalado).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }
  },
  {
    name: "export_web",
    description: "Exporta el proyecto a WEB con el CLI del repo (make:web): carpeta de salida con index.html jugable. Devuelve ok, duración, nº ficheros/bytes y tail del log.",
    inputSchema: { type: "object", properties: {
      projectDir: { type: "string", description: `Default: ${DEFAULT_PROJECT}` },
      outputDir: { type: "string", description: "default out/web (auto-regenera); un destino externo exige overwrite:true" },
      overwrite: { type: "boolean" },
      timeoutMs: { type: "number", description: "default 300000" }
    }, additionalProperties: false }
  },
  {
    name: "export_pocket",
    description: "Exporta el proyecto a POCKET con el CLI del repo (make:pocket): destino = FICHERO .pocket. Devuelve ok, bytes y tail del log.",
    inputSchema: { type: "object", properties: {
      projectDir: { type: "string", description: `Default: ${DEFAULT_PROJECT}` },
      outputDir: { type: "string", description: "ruta del fichero destino (default out/export.pocket)" },
      overwrite: { type: "boolean" },
      timeoutMs: { type: "number", description: "default 300000" }
    }, additionalProperties: false }
  },
  {
    name: "eject",
    description: "Eject (menús Advanced): component='engine' copia <repo>/appData/engine/{gbvm/src,gbvm/include,engine.json} (= contenido del app.asar) a out/eject/engine; 'build' exporta el proyecto GBDK completo (CLI export) a out/eject/build; 'data' exporta sólo src/data+include/data (CLI export -d) a out/eject/data. Destinos externos requieren overwrite:true.",
    inputSchema: { type: "object", properties: {
      component: { type: "string", enum: ["engine", "build", "data"] },
      projectDir: { type: "string", description: "requerido para build/data (el CLI compila el proyecto); default si se omite: " + DEFAULT_PROJECT },
      outputDir: { type: "string", description: "base de salida (default out/eject)" },
      overwrite: { type: "boolean" }
    }, required: ["component"], additionalProperties: false }
  },
  {
    name: "create_project",
    description: "Crea un proyecto nuevo copiando una plantilla oficial (appData/templates: blank/gbhtml/gbs2), sustituye los placeholders de project.gbsproj y revalida con validate_project. Devuelve projectDir + validación.",
    inputSchema: { type: "object", properties: {
      outputDir: { type: "string", description: "carpeta destino del proyecto (se crea)" },
      template: { type: "string", description: "blank | gbhtml | gbs2 (default blank)" },
      name: { type: "string", description: "nombre del proyecto (default: basename de outputDir)" },
      author: { type: "string" },
      overwrite: { type: "boolean" }
    }, required: ["outputDir"], additionalProperties: false }
  },
  {
    name: "import_asset",
    description: "Importa un asset al proyecto: copia el fichero a assets/<category>/ y escribe su record .gbsres (id/symbol/width…) con el esquema de load*Data. Categorías: emotes, fonts, music (.uge/.mod — fase A de música), sounds (.wav/.vgm/.sav), sprites, backgrounds. Revalida el proyecto al terminar.",
    inputSchema: { type: "object", properties: {
      category: { type: "string", enum: ["emotes", "fonts", "music", "sounds", "sprites", "backgrounds"] },
      sourceFile: { type: "string", description: "ruta absoluta del fichero origen" },
      projectDir: { type: "string", description: `default: ${DEFAULT_PROJECT}` },
      name: { type: "string", description: "nombre del recurso (default: basename sin extensión)" },
      overwrite: { type: "boolean" }
    }, required: ["category", "sourceFile"], additionalProperties: false }
  },
  {
    name: "install_plugin",
    description: "Coloca un plugin en <project>/plugins/<nombre>/ (manifest plugin.json validado con la MISMA regla del loader real: JSON + 'version' string) y revalida el proyecto. Devuelve el manifest, la lista de plugins descubiertos y la validación.",
    inputSchema: { type: "object", properties: {
      sourceDir: { type: "string", description: "carpeta origen que contiene plugin.json" },
      projectDir: { type: "string", description: `default: ${DEFAULT_PROJECT}` },
      name: { type: "string", description: "nombre destino (default: basename de sourceDir)" },
      overwrite: { type: "boolean" }
    }, required: ["sourceDir"], additionalProperties: false }
  },
  {
    name: "dialogue_review",
    description: "Inventario de TODOS los EVENT_TEXT del proyecto (capa A): recorre scripts/escenas/actores/triggers/prefabs a cualquier profundidad y devuelve fichero, ruta del evento y texto. Ideal para revisión de diálogos y localización.",
    inputSchema: { type: "object", properties: {
      projectDir: { type: "string", description: `default: ${DEFAULT_PROJECT}` },
      limit: { type: "number", description: "máximo de entradas (default 500)" }
    }, additionalProperties: false }
  },
  {
    name: "ui_connect",
    description: "Adjunta el MCP a la UI de GB Studio por CDP. Si la app corre sin puerto de depuración la reinicia con --remote-debugging-port (la sesión sin guardar se pierde: misma política que en toda la sesión).",
    inputSchema: { type: "object", properties: {
      port: { type: "number", description: "default 9333 (9222 lo usa el Chrome del otro MCP)" },
      projectPath: { type: "string", description: ".gbsproj a abrir si hay que relanzar la app" },
      restartIfNoPort: { type: "boolean", description: "default true" },
      forceRestart: { type: "boolean", description: "mata y relanza la app aunque el puerto ya escuche (para cambiar de proyecto)" }
    }, additionalProperties: false }
  },
  { name: "ui_status", description: "Estado de la conexión CDP con GB Studio.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  {
    name: "ui_screenshot",
    description: "Captura la ventana de GB Studio a PNG en out/. Si Page.captureScreenshot excede el timeout (GBS_UI_SHOT_TIMEOUT_MS, 8000 ms) cae automáticamente a un frame de Page.startScreencast; el resultado indica method=capture|screencast.",
    inputSchema: { type: "object", properties: { name: { type: "string" }, format: { type: "string", enum: ["png", "jpeg"] } }, additionalProperties: false }
  },
  {
    name: "ui_eval",
    description: "Evalúa JavaScript en la página del editor (React): lee estado, dispara acciones, extrae textos. Devuelve value serializado.",
    inputSchema: { type: "object", properties: { expression: { type: "string" }, awaitPromise: { type: "boolean" } }, required: ["expression"], additionalProperties: false }
  },
  {
    name: "ui_click",
    description: "Hace click en un elemento por CSS selector dentro del editor.",
    inputSchema: { type: "object", properties: { selector: { type: "string" } }, required: ["selector"], additionalProperties: false }
  },
  {
    name: "ui_click_at",
    description: "Click 'trusted' por coordenadas de viewport (x,y) vía CDP Input.dispatchMouseEvent — necesario para elementos con handlers que ignoran el click sintético (isTrusted=false), p.ej. la lista de escenas.",
    inputSchema: { type: "object", properties: { x: { type: "number" }, y: { type: "number" } }, required: ["x", "y"], additionalProperties: false }
  },
  {
    name: "ui_press_key",
    description: "Envía una tecla a la ventana (p.ej. F5 play, Enter). key/code; vk=virtual key code opcional.",
    inputSchema: { type: "object", properties: { key: { type: "string" }, code: { type: "string" }, vk: { type: "number" }, modifiers: { type: "number" } }, required: ["key"], additionalProperties: false }
  },
  {
    name: "ui_key",
    description: "Dispara un acelerador del menú NATIVO como teclas OS reales (p. ej. 'Ctrl+1' cambia de vista, 'Ctrl+,' abre Preferencias). Los aceleradores del HMENU no son alcanzables vía CDP; en win32 se inyecta con keybd_event poniendo la app en primer plano. Catálogo completo de chords: src/accelerators.mjs (derivado de menu.ts). Otras plataformas: error explícito hasta el gate de 3 SO.",
    inputSchema: { type: "object", properties: { chord: { type: "string", description: "Chord estilo acelerador: Ctrl+1, Ctrl+Shift+S, Ctrl+, , Ctrl+=" } }, required: ["chord"], additionalProperties: false }
  },
  {
    name: "ui_find_controls",
    description: "Lista botones/inputs/títulos del editor (filtro por texto) para localizar controles sin conocer el DOM.",
    inputSchema: { type: "object", properties: { query: { type: "string" } }, additionalProperties: false }
  },
  { name: "ui_close", description: "Desconecta CDP (no cierra GB Studio).", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  {
    name: "gbs_rom_header",
    description: "Parsea la cabecera de cartucho de un .gb (0x100..0x150): logo Nintendo, título, flag CGB, mapper/MBC, tamaños declarados y checksums (spec: AI/GB_ROM_FORMAT.md).",
    inputSchema: { type: "object", properties: { romPath: { type: "string" } }, required: ["romPath"], additionalProperties: false }
  },
  {
    name: "gbs_rom_symbols",
    description: "Lee el fichero de símbolos no$gmb (.sym) hermano de la ROM: índice banco:dirección -> símbolo. filter por nombre; limit filas.",
    inputSchema: { type: "object", properties: { romPath: { type: "string" }, filter: { type: "string" }, limit: { type: "number" } }, required: ["romPath"], additionalProperties: false }
  },
  {
    name: "gbs_disasm",
    description: "Desensambla SM83 de la ROM (barrido lineal, banco MBC5, anota símbolos del .sym). bank 0 = 0x0000-0x3FFF; start por defecto 0x0100 (entry). count<=200.",
    inputSchema: { type: "object", properties: {
      romPath: { type: "string" }, bank: { type: "number" }, start: { type: "number" }, count: { type: "number" }
    }, required: ["romPath"], additionalProperties: false }
  },
  {
    name: "playtest_reset",
    description: "Recarga la ROM (misma o otra) y reinicia la sesión.",
    inputSchema: { type: "object", properties: { romPath: { type: "string" } }, additionalProperties: false }
  }
];

function ok(text) { return { content: [{ type: "text", text: typeof text === "string" ? text : JSON.stringify(text, null, 2) }] }; }
function fail(err) { return { content: [{ type: "text", text: `ERROR: ${err && err.message ? err.message : err}` }], isError: true }; }

async function callTool(name, args = {}) {
  switch (name) {
    case "validate_project": return ok(validateProject(args.projectDir || DEFAULT_PROJECT));
    case "scene_info": return ok(sceneInfo(args.projectDir || DEFAULT_PROJECT, args.scene));
    case "background_info": return ok(backgroundInfo(args.pngPath));
    case "sprite_info": {
      const info = spriteInfo(args.pngPath);
      const out = { ...info };
      delete out.image;
      if (args.scale && args.scale > 1) {
        const img = info.image;
        const pal = args.spritePalette || ["000000", "F0E8D8", "7080A0", "181828"];
        const rgb = pal.map(h => [parseInt(h.slice(0,2),16), parseInt(h.slice(2,4),16), parseInt(h.slice(4,6),16)]);
        const s = Math.max(1, Math.min(16, args.scale | 0));
        const W = img.width * s, H = img.height * s;
        const rgba = Buffer.alloc(W * H * 4);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const si = (((y/s)|0) * img.width + ((x/s)|0)) * 4;
          const di = (y * W + x) * 4;
          const r = img.data[si], g = img.data[si+1], b = img.data[si+2], a = img.data[si+3];
          const idx = spriteIndexOfSafe(r, g, b, a);
          let c;
          if (idx === 0) { const chk = (((x/s)|0) + ((y/s)|0)) % 2 ? [60,60,70] : [40,40,50]; c = chk; }
          else c = rgb[idx];
          rgba[di] = c[0]; rgba[di+1] = c[1]; rgba[di+2] = c[2]; rgba[di+3] = 255;
        }
        fs.mkdirSync(OUT_DIR, { recursive: true });
        const outPath = path.join(OUT_DIR, `preview_${path.basename(args.pngPath, ".png")}_${s}x.png`);
        fs.writeFileSync(outPath, encodePng(W, H, rgba));
        out.preview = outPath;
      }
      return ok(out);
    }
    case "playtest_load": return ok(session.load(args.romPath));
    case "playtest_run": return ok(session.run(args.frames ?? 60));
    case "playtest_press": return ok(session.press(args.keys, { holdFrames: args.holdFrames, frames: args.frames }));
    case "playtest_screenshot": {
      const name = args.name || `shot_${session.shots + 1}`;
      return ok(session.screenshot(path.join(OUT_DIR, `${name}.png`), args));
    }
    case "playtest_status": return ok(session.status());
    case "playtest_reset": return ok(session.reset(args.romPath));
    case "edit_resource": return ok(editResource(args.file, args.set));
    case "write_rle_field": return ok(writeRleField(args.file, args.field, args.values));
    case "create_resource": return ok(createResource(args.file, args.json));
    case "build_rom": return ok(await buildRom({ projectDir: args.projectDir, outputDir: args.outputDir, timeoutMs: args.timeoutMs }));
    case "build_status": return ok(cliStatus());
    case "export_web": return ok(await exportWeb({ projectDir: args.projectDir ?? DEFAULT_PROJECT, outputDir: args.outputDir, overwrite: args.overwrite, timeoutMs: args.timeoutMs }));
    case "export_pocket": return ok(await exportPocket({ projectDir: args.projectDir ?? DEFAULT_PROJECT, outputDir: args.outputDir, overwrite: args.overwrite, timeoutMs: args.timeoutMs }));
    case "eject": return ok(await eject({ component: args.component, projectDir: args.projectDir ?? (args.component !== "engine" ? DEFAULT_PROJECT : undefined), outputDir: args.outputDir, overwrite: args.overwrite }));
    case "create_project": return ok(createProject({ template: args.template, outputDir: args.outputDir, name: args.name, author: args.author, overwrite: args.overwrite }));
    case "import_asset": return ok(importAsset({ category: args.category, sourceFile: args.sourceFile, projectDir: args.projectDir ?? DEFAULT_PROJECT, name: args.name, overwrite: args.overwrite }));
    case "install_plugin": return ok(installPlugin({ sourceDir: args.sourceDir, projectDir: args.projectDir ?? DEFAULT_PROJECT, name: args.name, overwrite: args.overwrite }));
    case "dialogue_review": return ok(dialogueReview({ projectDir: args.projectDir ?? DEFAULT_PROJECT, limit: args.limit }));
    case "ui_connect": return ok(await uiConnect({ port: args.port, projectPath: args.projectPath, restartIfNoPort: args.restartIfNoPort }));
    case "ui_status": return ok(uiStatus());
    case "ui_screenshot": return ok(await uiScreenshot(args));
    case "ui_eval": return ok(await uiEval(args));
    case "ui_click": return ok(await uiClick(args));
    case "ui_click_at": return ok(await uiClickAt(args));
    case "ui_press_key": return ok(await uiPressKey(args));
    case "ui_key": return ok(await uiKey(args));
    case "ui_find_controls": return ok(await uiFindControls(args));
    case "ui_close": return ok(uiClose());
    case "gbs_rom_header": {
      const buf = fs.readFileSync(args.romPath);
      return ok(parseHeader(buf));
    }
    case "gbs_rom_symbols": {
      const fs2 = fs;
      const symPath = args.romPath.replace(/\\.[gG][bc][bc]?$/, ".sym");
      if (!fs2.existsSync(symPath)) return fail(`no existe el .sym hermano: ${symPath} (compila con gbs_build_rom)`);
      const sym = parseSym(fs2.readFileSync(symPath, "utf8"));
      let rows = sym.list;
      if (args.filter) rows = rows.filter(r => r.name.includes(args.filter));
      const lim = Math.min(500, Math.max(1, args.limit || 50));
      return ok({ symPath, total: sym.list.length, showing: Math.min(lim, rows.length), rows: rows.slice(0, lim) });
    }
    case "gbs_disasm": {
      const fs2 = fs;
      const buf = fs2.readFileSync(args.romPath);
      const symPath = args.romPath.replace(/\\.[gG][bc][bc]?$/, ".sym");
      const sym = fs2.existsSync(symPath) ? parseSym(fs2.readFileSync(symPath, "utf8")) : null;
      const rows = disasm(buf, { bank: args.bank ?? 0, start: args.start ?? 0x100, count: args.count ?? 60, sym });
      return ok({ rom: args.romPath, bank: args.bank ?? 0, start: "0x" + (args.start ?? 0x100).toString(16).toUpperCase().padStart(4, "0"), lines: formatLines(rows) });
    }
    default: return fail(`tool desconocida: ${name}`);
  }
}
function spriteIndexOfSafe(r, g, b, a) {
  if ((g > 249 && r < 180 && b < 20) || (b >= 200 && g < 20) || a < 200) return 0;
  return g >= 205 ? 1 : g >= 130 ? 2 : 3;
}

// ---- transporte stdio JSON-RPC (una petición por línea) — sólo ejecución directa ----
if (isDirectRun) {
  let buf = "";
  process.stdin.on("data", (chunk) => {
    buf += chunk.toString("utf8");
    let idx;
    while ((idx = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      handle(msg);
    }
  });
}
function send(obj) { process.stdout.write(JSON.stringify(obj) + "\n"); }
async function handle(msg, respond) {
  const write = respond || send;
  const { id, method, params } = msg;
  const isNotification = id === undefined || id === null;
  try {
    if (method === "initialize") {
      write({ jsonrpc: "2.0", id, result: {
        protocolVersion: (params && params.protocolVersion) || "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "gbs-mcp", version: "0.1.0" }
      }});
    } else if (method === "notifications/initialized" || method === "notifications/cancelled") {
      // nada
    } else if (method === "ping") {
      write({ jsonrpc: "2.0", id, result: {} });
    } else if (method === "tools/list") {
      write({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
    } else if (method === "tools/call") {
      try {
        const r = await callTool(params && params.name, (params && params.arguments) || {});
        write({ jsonrpc: "2.0", id, result: r });
      } catch (e) {
        write({ jsonrpc: "2.0", id, result: fail(e) });
      }
    } else if (!isNotification) {
      write({ jsonrpc: "2.0", id, error: { code: -32601, message: `method not found: ${method}` } });
    }
  } catch (e) {
    if (!isNotification) write({ jsonrpc: "2.0", id, error: { code: -32603, message: String(e && e.message || e) } });
  }
}

// ---- transporte HTTP opcional (enlace menú AI-MCP de GB Studio / Fase 2 in-process) ----
// POST /mcp → JSON-RPC (200 con respuesta | 202 en notificaciones); GET → 405.
// Exportado: resuelve al escuchar (el call site no necesita el banner) y NO hace
// process.exit en error (en proceso mataría la app; el caller decide — el CLI lo captura).
export function startHttpServer(port) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const url = (req.url || "").split("?")[0];
      if (req.method === "POST" && url === "/mcp") {
        let body = "";
        let aborted = false;
        req.on("data", (chunk) => {
          body += chunk;
          if (body.length > 8 * 1024 * 1024) {
            aborted = true;
            res.writeHead(413).end();
            req.destroy();
          }
        });
        req.on("end", async () => {
          if (aborted) return;
          let msg;
          try { msg = JSON.parse(body); } catch {
            res.writeHead(400, { "content-type": "application/json" });
            res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }));
            return;
          }
          if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
            res.writeHead(400, { "content-type": "application/json" });
            res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } }));
            return;
          }
          const responses = [];
          await handle(msg, (obj) => responses.push(obj));
          if (responses.length === 0) {
            res.writeHead(202).end();
          } else {
            res.writeHead(200, { "content-type": "application/json" });
            res.end(JSON.stringify(responses[0]));
          }
        });
        return;
      }
      if (url === "/mcp") {
        res.writeHead(405, { allow: "POST" }).end();
        return;
      }
      res.writeHead(404).end();
    });
    server.once("error", (err) => {
      process.stderr.write(`gbs-mcp http error: ${err.message}\n`);
      reject(err);
    });
    server.listen(port, "127.0.0.1", () => {
      const actual = server.address().port;
      process.stdout.write(`gbs-mcp http listening on 127.0.0.1:${actual}\n`);
      resolve({
        port: actual,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

if (isDirectRun) {
  const httpArgIdx = process.argv.indexOf("--http");
  const httpEnv = process.env.GBS_MCP_HTTP;
  if (httpArgIdx >= 0 || httpEnv) {
    const raw = httpArgIdx >= 0 ? process.argv[httpArgIdx + 1] : httpEnv;
    const port = Number(raw);
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      process.stderr.write(`gbs-mcp: puerto HTTP inválido "${raw}" (0-65535)\n`);
      process.exit(1);
    }
    startHttpServer(port).catch(() => process.exit(1));
  }
}
