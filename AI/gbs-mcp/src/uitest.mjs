#!/usr/bin/env node
// Prueba del control UI: conectar, capturar, listar controles, leer título.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { uiConnect, uiScreenshot, uiEval, uiFindControls, uiClose } from "./uicontrol.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = process.env.GBS_PROJECT ||
  path.join(__dirname, "..", "..", "..", "NotAHeroGB", "project.gbsproj");
let fail = 0;
const check = (n, c, d = "") => { console.log(`${c ? "PASS" : "FAIL"}  ${n}${d ? " — " + d : ""}`); if (!c) fail++; };

try {
  const conn = await uiConnect({ projectPath: PROJECT, forceRestart: true });
  check("ui_connect", conn.ok, `restarted=${conn.restarted} title=${conn.target?.title}`);
  await new Promise(r => setTimeout(r, 3000)); // dejar cargar el proyecto

  const t = await uiEval({ expression: "document.title" });
  check("ui_eval document.title", t.ok, String(t.value));

  const shot = await uiScreenshot({ name: "ui_test" });
  check("ui_screenshot", shot.bytes > 5000, `${shot.path} ${shot.bytes}b`);

  const f = await uiFindControls({ query: "" });
  check("ui_find_controls", f.ok === true && f.count > 0, `${f.count} controles`);

  const play = await uiFindControls({ query: "play" });
  console.log("      controles 'play':", JSON.stringify((play.controls || []).slice(0, 6)));
  const build = await uiFindControls({ query: "build" });
  console.log("      controles 'build':", JSON.stringify((build.controls || []).slice(0, 6)));
} catch (e) {
  check("ui", false, e.message);
} finally {
  uiClose();
}
console.log(fail ? `${fail} fallo(s)` : "UI OK");
process.exit(fail ? 1 : 0);
