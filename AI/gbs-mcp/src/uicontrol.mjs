// Control de la UI de GB Studio (Electron) vía CDP.
// Arranca la app con --remote-debugging-port si hace falta y expone acciones de UI.
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CdpClient } from "./cdp.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(__dirname, "..", "out");

// Ejecutable de GB Studio: GBS_EXE si existe; si no, busca en PATH el nombre
// propio de la plataforma (.exe solo en win32) y, en último caso, el nombre
// crudo para que spawn lo resuelva por PATH (y falle con error explícito si no está).
function resolveExe() {
  const fromEnv = process.env.GBS_EXE;
  if (fromEnv) return fromEnv;
  const bin = process.platform === "win32" ? "gb-studio.exe" : "gb-studio";
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    if (!dir) continue;
    try {
      const candidate = path.join(dir, bin);
      if (fs.existsSync(candidate)) return candidate;
    } catch { /* entrada de PATH inválida: ignorar */ }
  }
  return bin;
}
const GB_STUDIO_EXE = resolveExe();

let client = null;
let meta = null; // { port, target }
let spawnedPid = null; // PID de la app lanzada por nosotros (si la lanzamos)

export function uiStatus() {
  return {
    connected: !!(client && !client.closed),
    port: meta?.port ?? null,
    target: meta ? { title: meta.target?.title, url: meta.target?.url } : null,
    exe: GB_STUDIO_EXE, exeExists: fs.existsSync(GB_STUDIO_EXE)
  };
}

async function tryAttach(port) {
  try {
    const targets = await CdpClient.listTargets(port);
    const page = targets.find(t => t.type === "page" && /GB Studio|Not a Hero|MimoGBTest/i.test(t.title || ""))
      || targets.find(t => t.type === "page");
    if (!page) return null;
    const c = new CdpClient();
    await c.connect(page.webSocketDebuggerUrl);
    await c.send("Page.enable");
    await c.send("Runtime.enable");
    return { c, port, target: page };
  } catch { return null; }
}

function killApp() {
  try {
    if (spawnedPid) {
      // Matamos por PID lo que nosotros lanzamos
      if (process.platform === "win32") {
        execFileSync("taskkill", ["/PID", String(spawnedPid), "/F"], { stdio: "ignore" });
      } else {
        process.kill(spawnedPid, "SIGTERM");
      }
      spawnedPid = null;
      return;
    }
    // Sin PID conocido (app lanzada por el usuario): matar por nombre de imagen,
    // solo en la plataforma correspondiente.
    if (process.platform === "win32") {
      execFileSync("taskkill", ["/IM", "gb-studio.exe", "/F"], { stdio: "ignore" });
    } else {
      execFileSync("pkill", ["-x", "gb-studio"], { stdio: "ignore" });
    }
  } catch { /* ya no corre */ }
}

function spawnApp(port, projectPath) {
  const args = [`--remote-debugging-port=${port}`];
  if (projectPath) args.push(projectPath);
  const child = spawn(GB_STUDIO_EXE, args, { detached: true, stdio: "ignore", windowsHide: false });
  spawnedPid = child.pid ?? null;
  child.unref();
}

// Conecta. Si la app corre SIN puerto de depuración, la reinicia (con backup implícito: sin guardar se pierde — misma política que toda la sesión).
export async function uiConnect({ port = 9333, projectPath = null, restartIfNoPort = true, forceRestart = false } = {}) {
  if (forceRestart) killApp();
  const already = forceRestart ? null : await tryAttach(port);
  if (already) { client = already.c; meta = already; return { ok: true, restarted: false, ...uiStatus() }; }

  if (restartIfNoPort) killApp();
  await new Promise(r => setTimeout(r, 800));
  spawnApp(port, projectPath);
  const found = await tryAttach(port);
  if (!found) {
    // un último barrido por si tardó en registrar el target
    await CdpClient.waitForPort(port, { attempts: 15, delayMs: 500 }).catch(() => {});
    const again = await tryAttach(port);
    if (!again) throw new Error(`no se pudo adjuntar a GB Studio en el puerto ${port}`);
    client = again.c; meta = again; return { ok: true, restarted: true, ...uiStatus() };
  }
  client = found.c; meta = found;
  return { ok: true, restarted: true, ...uiStatus() };
}

function need() {
  if (!client || client.closed) throw new Error("no conectado: llama a ui_connect primero");
}

// Timeout de captura antes del fallback (W2): captureScreenshot puede colgarse en
// este entorno; GBS_UI_SHOT_TIMEOUT_MS lo permite forzar en tests (p. ej. 1 ms).
// El fallback tiene SU propio timeout independiente (si no, forzar el de captura a
// 1 ms mataría también la espera del screencast y el test no podría ejercitarlo).
const SHOT_TIMEOUT_MS = Number(process.env.GBS_UI_SHOT_TIMEOUT_MS ?? 8000);
const SCREENCAST_TIMEOUT_MS = Number(process.env.GBS_UI_SHOTCAST_TIMEOUT_MS ?? 8000);

// Fallback W2: primer frame de Page.startScreencast (siempre hay que hacer ack,
// si no Chromium deja de enviar frames).
async function screencastFrame({ format }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err, data) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      off();
      client?.send("Page.stopScreencast").catch(() => {});
      if (err) reject(err);
      else resolve(data);
    };
    const onFrame = (params) => {
      if (params?.sessionId != null) {
        client.send("Page.screencastFrameAck", { sessionId: params.sessionId }).catch(() => {});
      }
      if (params?.data) finish(null, params.data);
    };
    const timer = setTimeout(
      () => finish(new Error(`screencast sin frames en ${SCREENCAST_TIMEOUT_MS} ms`)),
      SCREENCAST_TIMEOUT_MS,
    );
    const off = client.on("Page.screencastFrame", onFrame);
    client
      .send("Page.startScreencast", {
        format,
        everyNthFrame: 1,
        quality: format === "jpeg" ? 90 : undefined,
      })
      .catch((e) => finish(e));
  });
}

export async function uiScreenshot({ name, format = "png" } = {}) {
  need();
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const file = path.join(OUT_DIR, `${name || `ui_${Date.now()}`}.${format}`);
  try {
    const res = await client.send(
      "Page.captureScreenshot",
      { format, quality: format === "jpeg" ? 90 : undefined },
      SHOT_TIMEOUT_MS,
    );
    fs.writeFileSync(file, Buffer.from(res.data, "base64"));
    return { path: file, bytes: fs.statSync(file).size, method: "capture" };
  } catch (error) {
    // Fallback: capturar vía screencast (históricamente fiable cuando captureScreenshot cuelga)
    const data = await screencastFrame({ format });
    fs.writeFileSync(file, Buffer.from(data, "base64"));
    return {
      path: file,
      bytes: fs.statSync(file).size,
      method: "screencast",
      fallback: String(error?.message ?? error),
    };
  }
}

export async function uiEval({ expression, awaitPromise = true } = {}) {
  need();
  const r = await client.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise, allowUnsafeEvalBlockedByCSP: false }, 30000);
  if (r.exceptionDetails) {
    const msg = r.exceptionDetails.exception?.description || r.exceptionDetails.text;
    return { ok: false, error: msg };
  }
  let value = r.result?.value;
  if (typeof value === "string" && value.length > 150000) value = value.slice(0, 150000) + "…[truncado]";
  return { ok: true, value, type: r.result?.type };
}

// Click "trusted" por coordenadas de viewport (W2): el el.click() sintético lleva
// isTrusted=false y handlers tipo react-dnd lo ignoran; Input.dispatchMouseEvent
// del CDP sí es trusted (mismo camino que el ratón real del usuario).
export async function uiClickAt({ x, y } = {}) {
  need();
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new Error("ui_click_at: x e y deben ser números (coordenadas de viewport)");
  }
  await client.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, buttons: 0 });
  await client.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
  await client.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
  return { ok: true, x, y };
}

export async function uiClick({ selector } = {}) {
  need();
  const expression = `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return { ok:false, error:"no existe: " + ${JSON.stringify(selector)} };
    el.scrollIntoView({block:"center"});
    el.click();
    return { ok:true, tag: el.tagName, text: (el.textContent||"").trim().slice(0,80) };
  })()`;
  const r = await uiEval({ expression, awaitPromise: false });
  if (!r.ok) return { ok: false, error: r.error };
  return r.value;
}

export async function uiPressKey({ key, code, vk, modifiers = 0, holdMs = 60 } = {}) {
  need();
  const c = code || key;
  const windowsVirtualKeyCode = vk || 0;
  const downParams = { type: "keyDown", key, code: c, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode, modifiers };
  const upParams = { type: "keyUp", key, code: c, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode, modifiers };
  await client.send("Input.dispatchKeyEvent", downParams);
  await new Promise(r => setTimeout(r, holdMs));
  await client.send("Input.dispatchKeyEvent", upParams);
  return { ok: true, key };
}

// Atajo para localizar controles del editor sin conocer el DOM de memoria.
export async function uiFindControls({ query = "" } = {}) {
  need();
  const expression = `(() => {
    const els = [...document.querySelectorAll('button,[role=button],a[href],input,select,[title]')];
    const q = ${JSON.stringify(query)}.toLowerCase();
    return els.map(el => ({
      tag: el.tagName, title: el.getAttribute('title')||'', role: el.getAttribute('role')||'',
      text: (el.textContent||'').trim().replace(/\\s+/g,' ').slice(0,60),
      aria: el.getAttribute('aria-label')||''
    })).filter(x => !q || (x.text+' '+x.title+' '+x.aria).toLowerCase().includes(q)).slice(0, 60);
  })()`;
  const r = await uiEval({ expression, awaitPromise: false });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, count: r.value.length, controls: r.value };
}

export function uiClose() { if (client) client.close(); client = null; meta = null; return { ok: true }; }
