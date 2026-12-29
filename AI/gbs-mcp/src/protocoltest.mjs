// Prueba de transporte: arranca server.mjs y habla JSON-RPC por stdio.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const serverPath = fileURLToPath(new URL("./server.mjs", import.meta.url));
const srv = spawn(process.execPath, [serverPath], { stdio: ["pipe", "pipe", "inherit"] });
const lines = [];
let buf = "";
srv.stdout.on("data", (d) => {
  buf += d.toString();
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const l = buf.slice(0, i); buf = buf.slice(i + 1);
    if (l.trim()) lines.push(JSON.parse(l));
  }
});
const send = (o) => srv.stdin.write(JSON.stringify(o) + "\n");
const wait = (ms) => new Promise(r => setTimeout(r, ms));

send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "0" } } });
send({ jsonrpc: "2.0", method: "notifications/initialized" });
send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "validate_project", arguments: {} } });
await wait(1500);
srv.kill();

const init = lines.find(l => l.id === 1);
const list = lines.find(l => l.id === 2);
const call = lines.find(l => l.id === 3);
let fail = 0;
const check = (n, c, d = "") => { console.log(`${c ? "PASS" : "FAIL"}  ${n}${d ? " — " + d : ""}`); if (!c) fail++; };

check("initialize", init && init.result && init.result.serverInfo?.name === "gbs-mcp", init?.result?.serverInfo?.name);
check("tools/list", list && Array.isArray(list.result?.tools) && list.result.tools.length >= 26, `${list?.result?.tools?.length} tools: ${list?.result?.tools?.map(t=>t.name).join(",")}`);
const txt = call?.result?.content?.[0]?.text || "";
check("tools/call validate_project", call && !call.result?.isError && txt.includes('"ok"'), txt.slice(0, 120).replace(/\n/g, " "));

// ---- transporte HTTP (--http 0 → puerto efímero; enlace menú AI-MCP) ----
const srv2 = spawn(process.execPath, [serverPath, "--http", "0"], { stdio: ["ignore", "pipe", "inherit"] });
const httpPort = await new Promise((resolve, reject) => {
  let buf2 = "";
  const t = setTimeout(() => reject(new Error(`sin banner HTTP: ${buf2}`)), 5000);
  srv2.stdout.on("data", (d) => {
    buf2 += d.toString();
    const m = buf2.match(/gbs-mcp http listening on 127\.0\.0\.1:(\d+)/);
    if (m) { clearTimeout(t); resolve(Number(m[1])); }
  });
});
const post = async (body, path = "/mcp") => {
  const res = await fetch(`http://127.0.0.1:${httpPort}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", connection: "close" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: res.status, json: res.status === 202 || res.status === 404 || res.status === 413 ? null : await res.json() };
};
const hInit = await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "0" } } });
check("http initialize", hInit.status === 200 && hInit.json?.result?.serverInfo?.name === "gbs-mcp", `status ${hInit.status}`);
const hNotif = await post({ jsonrpc: "2.0", method: "notifications/initialized" });
check("http notification → 202", hNotif.status === 202, `status ${hNotif.status}`);
const hList = await post({ jsonrpc: "2.0", id: 2, method: "tools/list" });
check("http tools/list", hList.status === 200 && Array.isArray(hList.json?.result?.tools) && hList.json.result.tools.length >= 26, `${hList.json?.result?.tools?.length} tools`);
const hCall = await post({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "validate_project", arguments: {} } });
const hTxt = hCall.json?.result?.content?.[0]?.text || "";
check("http tools/call validate_project", hCall.status === 200 && !hCall.json?.result?.isError && hTxt.includes('"ok"'), hTxt.slice(0, 100).replace(/\n/g, " "));
const hUnknown = await post({ jsonrpc: "2.0", id: 4, method: "no/such-method" });
check("http method not found", hUnknown.status === 200 && hUnknown.json?.error?.code === -32601, JSON.stringify(hUnknown.json?.error));
const hParse = await post("{no json");
check("http parse error → 400", hParse.status === 400 && hParse.json?.error?.code === -32700, `status ${hParse.status}`);
const hGet = await fetch(`http://127.0.0.1:${httpPort}/mcp`, { headers: { connection: "close" } });
check("http GET → 405", hGet.status === 405, `status ${hGet.status}`);
const h404 = await post({ jsonrpc: "2.0", id: 5, method: "ping" }, "/other");
check("http path not found → 404", h404.status === 404, `status ${h404.status}`);

// Salida ordenada: esperar a mueran los hijos y drenar el bucle de eventos
// antes de salir. process.exit() inmediato con handles a medio cerrar dispara
// la aserción libuv de Windows (0xC0000409 UV_HANDLE_CLOSING) y ensucia el
// exit code aunque todos los checks pasen.
const waitExit = (p) => new Promise((resolve) => {
  if (p.exitCode !== null || p.signalCode !== null) return resolve();
  p.once("exit", () => resolve());
});
srv2.kill();
await waitExit(srv2);
await waitExit(srv);

console.log(fail ? `${fail} fallo(s)` : "PROTOCOL OK");
process.exitCode = fail ? 1 : 0;
// Red de seguridad: si algo no drena, salir en 2 s con el código ya fijado.
setTimeout(() => process.exit(process.exitCode ?? 0), 2000).unref();
