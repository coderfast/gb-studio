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

// Chord de acelerador del menú NATIVO (W3). Los aceleradores viven en el HMENU de
// Windows y Input.dispatchKeyEvent del CDP NO llega a ellos (probado: Ctrl+1 no
// cambió la vista). Se envían como teclas OS REALES (keybd_event) con la ventana de
// GB Studio en primer plano; otras plataformas → error explícito hasta el gate 3 SO.
const VK_MAP = { ",": 0xbc, "-": 0xbd, "=": 0xbb, "+": 0xbb };

function parseChordToVks(chord) {
  const parts = String(chord).split("+").map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) throw new Error(`ui_key: chord inválido "${chord}" (ej. "Ctrl+1")`);
  const base = parts.pop();
  const mods = [];
  for (const m of parts) {
    const low = m.toLowerCase();
    if (low === "ctrl" || low === "control" || low === "cmd" || low === "command" || low === "commandorcontrol" || low === "cmdorctrl") mods.push(0x11);
    else if (low === "shift") mods.push(0x10);
    else if (low === "alt") mods.push(0x12);
    else throw new Error(`ui_key: modificador desconocido "${m}"`);
  }
  let vk = null;
  if (/^[0-9]$/.test(base)) vk = 0x30 + Number(base);
  else if (/^[a-zA-Z]$/.test(base)) vk = base.toUpperCase().charCodeAt(0);
  else if (VK_MAP[base]) vk = VK_MAP[base];
  else if (/^F([1-9]|1[0-2])$/.test(base)) vk = 0x70 + Number(base.slice(1)) - 1;
  else throw new Error(`ui_key: tecla base desconocida "${base}"`);
  const uniqueMods = [...new Set(mods)];
  const down = [...uniqueMods, vk];
  return { down, up: [...down].reverse() };
}

export async function uiKey({ chord } = {}) {
  if (!chord || typeof chord !== "string") throw new Error('ui_key: chord requerido (p. ej. "Ctrl+1")');
  if (process.platform !== "win32") {
    throw new Error(`ui_key: sólo implementado en win32 (recibido ${process.platform}); la inyección por SO (xdotool/osascript) queda para el gate de 3 SO (W3/§6.5)`);
  }
  const { down, up } = parseChordToVks(chord);
  const arr = (vks) => "@(" + vks.join(",") + ")";
  // El foco es obligatorio: keybd_event entra por la cola de entrada de la ventana
  // PRIMER PLANO. Alt-tap primero (regala el derecho de SetForegroundWindow en Windows).
  const script = `
$hwnd = $null
if (${spawnedPid ?? 0} -gt 0) { $proc = Get-Process -Id ${spawnedPid ?? 0} -ErrorAction SilentlyContinue; if ($proc -and $proc.MainWindowHandle -ne 0) { $hwnd = $proc.MainWindowHandle } }
if (-not $hwnd) { $proc = Get-Process gb-studio -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1; if ($proc) { $hwnd = $proc.MainWindowHandle } }
if (-not $hwnd) { Write-Output "NO_WINDOW"; exit 1 }
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class GbsW3 {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
}
"@
[GbsW3]::SetForegroundWindow($hwnd) | Out-Null; Start-Sleep -Milliseconds 150
if ([GbsW3]::GetForegroundWindow() -ne $hwnd) {
  # Alt-tap sólo si el primer intento fue denegado (regala el derecho de foco en Windows)
  [GbsW3]::keybd_event(0x12,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 40; [GbsW3]::keybd_event(0x12,0,2,[UIntPtr]::Zero)
  [GbsW3]::SetForegroundWindow($hwnd) | Out-Null; Start-Sleep -Milliseconds 200
}
if ([GbsW3]::GetForegroundWindow() -ne $hwnd) { Write-Output "FOCUS_FAIL"; exit 2 }
foreach ($vk in ${arr(down)}) { [GbsW3]::keybd_event([byte]$vk,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 25 }
Start-Sleep -Milliseconds 40
foreach ($vk in ${arr(up)}) { [GbsW3]::keybd_event([byte]$vk,0,2,[UIntPtr]::Zero); Start-Sleep -Milliseconds 25 }
Start-Sleep -Milliseconds 60
# Barrido anti-modificador-pegajoso: keyup de Ctrl/Shift/Alt siempre (inofensivo si no estaba abajo)
foreach ($vk in @(0x11,0x10,0x12)) { [GbsW3]::keybd_event([byte]$vk,0,2,[UIntPtr]::Zero); Start-Sleep -Milliseconds 20 }
Write-Output "KEY_OK"
`;
  const result = await new Promise((resolve) => {
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "", err = "";
    const timer = setTimeout(() => { child.kill(); resolve({ code: -1, out: out + "\nTIMEOUT" }); }, 8000);
    child.stdout.on("data", (d) => { out += d.toString(); });
    child.stderr.on("data", (d) => { err += d.toString(); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, out: out.trim(), err: err.trim() }); });
    child.on("error", (e) => { clearTimeout(timer); resolve({ code: -1, out: "", err: e.message }); });
  });
  if (result.out.includes("NO_WINDOW")) throw new Error("ui_key: no hay ventana de GB Studio con handle (¿app abierta?)");
  if (result.out.includes("FOCUS_FAIL")) throw new Error("ui_key: no se pudo poner GB Studio en primer plano (SetForegroundWindow denegado)");
  if (result.code !== 0 || !result.out.includes("KEY_OK")) throw new Error(`ui_key: fallo inyectando "${chord}" (code ${result.code}): ${result.out} ${result.err}`);
  return { ok: true, chord };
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
