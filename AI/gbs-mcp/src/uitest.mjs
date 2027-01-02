#!/usr/bin/env node
// Prueba del control UI: conectar, capturar, listar controles, leer título.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { uiConnect, uiScreenshot, uiEval, uiFindControls, uiClickAt, uiKey, uiClose } from "./uicontrol.mjs";
import { CdpClient } from "./cdp.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = process.env.GBS_PROJECT ||
  path.join(__dirname, "..", "..", "..", "NotAHeroGB", "project.gbsproj");
let fail = 0;
const check = (n, c, d = "") => { console.log(`${c ? "PASS" : "FAIL"}  ${n}${d ? " — " + d : ""}`); if (!c) fail++; };

try {
  const conn = await uiConnect({ projectPath: PROJECT, forceRestart: true });
  check("ui_connect", conn.ok, `restarted=${conn.restarted} title=${conn.target?.title}`);
  // Dejar cargar el proyecto: poll hasta que el editor tenga controles (máx 20 s).
  // El arranque en frío del empaquetado tarda >3 s; un sleep fijo daba 0 controles.
  const deadline = Date.now() + 20000;
  for (;;) {
    const c = await uiFindControls({ query: "" }).catch(() => null);
    if (c && c.ok && c.count > 0) break;
    if (Date.now() > deadline) break;
    await new Promise(r => setTimeout(r, 250));
  }

  const t = await uiEval({ expression: "document.title" });
  check("ui_eval document.title", t.ok, String(t.value));

  const shot = await uiScreenshot({ name: "ui_test" });
  check("ui_screenshot", shot.bytes > 5000, `${shot.path} ${shot.bytes}b method=${shot.method ?? "capture"}`);

  const f = await uiFindControls({ query: "" });
  check("ui_find_controls", f.ok === true && f.count > 0, `${f.count} controles`);

  const play = await uiFindControls({ query: "play" });
  console.log("      controles 'play':", JSON.stringify((play.controls || []).slice(0, 6)));
  const build = await uiFindControls({ query: "build" });
  console.log("      controles 'build':", JSON.stringify((build.controls || []).slice(0, 6)));

  // W2.2: navegación de escena por click CDP "trusted" (el click sintético fallaba).
  // Entrada del navigator = div de texto exacto 'title' en la zona izquierda (x<250);
  // éxito = aparece una pestaña de escena 'title' en la topbar (y<100).
  const entry = await uiEval({
    expression: `(() => {
      const e = [...document.querySelectorAll('div')].find(x => {
        const r = x.getBoundingClientRect();
        return (x.textContent || '').trim() === 'title' && r.width > 0 && r.x < 250;
      });
      if (!e) return null;
      const r = e.getBoundingClientRect();
      return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
    })()`,
    awaitPromise: false,
  });
  check("scene entry found", entry.ok && !!entry.value, JSON.stringify(entry.value));
  if (entry.ok && entry.value) {
    await uiClickAt(entry.value);
    await new Promise((r) => setTimeout(r, 900));
    const tabs = await uiEval({
      expression: `[...document.querySelectorAll('span')].filter(s => {
        const r = s.getBoundingClientRect();
        return r.y < 100 && (s.textContent || '').trim() === 'title';
      }).length`,
      awaitPromise: false,
    });
    check("scene navigation (ui_click_at)", tabs.ok && Number(tabs.value) > 0, `topbar 'title' tabs = ${tabs.value}`);
  }

  // W2.3: seleccionar actor — expandir mission1 → caret de 'Back Alleys' → entrada
  // 'Sign Post' → el inspector derecho muestra un input con su nombre.
  const rowCoords = (text) => `(() => {
    const els = [...document.querySelectorAll('div,span,li')].filter(e =>
      (e.textContent || '').trim() === ${JSON.stringify(text)} && e.getBoundingClientRect().width > 0 &&
      e.getBoundingClientRect().x < 250
    ).filter(e => ![...e.children].some(c => (c.textContent || '').trim() === ${JSON.stringify(text)}));
    if (!els.length) return null;
    const r = els[0].getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
  })()`;
  const m1 = await uiEval({ expression: rowCoords("mission1"), awaitPromise: false });
  if (m1.ok && m1.value) {
    await uiClickAt(m1.value);
    await new Promise((r) => setTimeout(r, 700));
  }
  const caret = await uiEval({
    expression: `(() => {
      const rows = [...document.querySelectorAll('div,span,li')].filter(e =>
        (e.textContent || '').trim() === 'Back Alleys' && e.getBoundingClientRect().x < 250
      );
      // Elegir la fila cuyo padre lleve el caret (SPAN estrecho); hay wrappers con el mismo texto
      for (const row of rows) {
        const spans = [...(row.parentElement?.children || [])].filter(
          c => c.tagName === 'SPAN' && c.getBoundingClientRect().width < 25
        );
        if (spans.length) {
          const r = spans[0].getBoundingClientRect();
          return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
        }
      }
      return null;
    })()`,
    awaitPromise: false,
  });
  check("scene tree caret found", caret.ok && !!caret.value, JSON.stringify(caret.value));
  if (caret.ok && caret.value) {
    await uiClickAt(caret.value);
    await new Promise((r) => setTimeout(r, 700));
    const actor = await uiEval({ expression: rowCoords("Sign Post"), awaitPromise: false });
    check("actor entry found", actor.ok && !!actor.value, JSON.stringify(actor.value));
    if (actor.ok && actor.value) {
      await uiClickAt(actor.value);
      await new Promise((r) => setTimeout(r, 900));
      const sel = await uiEval({
        expression: `[...document.querySelectorAll('input')].some(i =>
          i.getBoundingClientRect().x > 1000 && i.value === 'Sign Post')`,
        awaitPromise: false,
      });
      check("actor selection (inspector)", sel.ok && sel.value === true, `inspector input 'Sign Post' = ${sel.value}`);
    }
  }

  // W2.4: flujo mínimo de editor de vistas — Montaje → Sprites → verificar → volver.
  const swBtn = () => `(() => {
    const b = [...document.querySelectorAll('button')].find(x =>
      x.getBoundingClientRect().y < 40 &&
      /Montaje de escenas|Sprites|Paletas|Ajustes|Musica|Música|Imágenes|Efectos de sonido|Revisión del diálogo/.test((x.textContent || '').trim()));
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { text: (b.textContent || '').trim(), x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
  })()`;
  const menuItemAt = (prefix) => `(() => {
    const re = new RegExp('^' + ${JSON.stringify(prefix)});
    // Sólo la hoja real: el CONTENEDOR del menú su texto empieza por 'Montaje de
    // escenasCtrl+1…' y su centro caería en otro item (¡causaba el fallo del "volver"!).
    const cands = [...document.querySelectorAll('div,span,li')].filter(x =>
      re.test((x.textContent || '').trim()) && x.getBoundingClientRect().width > 0
    ).filter(x => ![...x.children].some(ch => re.test((ch.textContent || '').trim())));
    for (const c of cands) {
      const r = c.getBoundingClientRect();
      const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
      const hit = document.elementFromPoint(cx, cy);
      if (hit && (hit === c || c.contains(hit))) {
        return { x: Math.round(cx), y: Math.round(cy) };
      }
    }
    return null;
  })()`;

  const sw1 = await uiEval({ expression: swBtn(), awaitPromise: false });
  if (sw1.ok && sw1.value) {
    await uiClickAt(sw1.value);
    await new Promise((r) => setTimeout(r, 500));
    const sprites = await uiEval({ expression: menuItemAt("SpritesCtrl"), awaitPromise: false });
    if (sprites.ok && sprites.value) {
      await uiClickAt(sprites.value);
      await new Promise((r) => setTimeout(r, 1200));
      const state = await uiEval({
        expression: `(() => {
          const b = [...document.querySelectorAll('button')].find(x =>
            x.getBoundingClientRect().y < 40 && /Montaje de escenas|Sprites/.test((x.textContent || '').trim()));
          return JSON.stringify({
            switcher: b ? (b.textContent || '').trim() : null,
            sceneTools: [...document.querySelectorAll('button[title]')].some(t => /Colisiones|Pincel/.test(t.getAttribute('title') || '')),
          });
        })()`,
        awaitPromise: false,
      });
      let parsed = {};
      try { parsed = JSON.parse(state.ok ? state.value : "{}"); } catch { /* estado no JSON */ }
      check("editor open (Sprites view)", parsed.switcher === "Sprites" && parsed.sceneTools === false, state.value);
      // volver a Montaje
      const sw2 = await uiEval({ expression: swBtn(), awaitPromise: false });
      if (sw2.ok && sw2.value) {
        await uiClickAt(sw2.value);
        await new Promise((r) => setTimeout(r, 500));
        const back = await uiEval({ expression: menuItemAt("Montaje de escenasCtrl"), awaitPromise: false });
        if (back.ok && back.value) {
          await uiClickAt(back.value);
          await new Promise((r) => setTimeout(r, 1200));
          const fin = await uiEval({ expression: swBtn(), awaitPromise: false });
          check(
            "editor close (back to Montaje)",
            fin.ok && !!fin.value && /Montaje de escenas/.test(fin.value.text),
            JSON.stringify(fin.value),
          );
        } else {
          check("editor close (back to Montaje)", false, "menu item Montaje not found");
        }
      }
    } else {
      check("editor open (Sprites view)", false, "menu item Sprites not found");
    }
  }

  // W3: aceleradores del MENÚ NATIVO vía ui_key (teclas OS reales — el HMENU no
  // responde a Input.dispatchKeyEvent del CDP). ≥8 chords distintos con efecto observable.
  const swLabelNow = async () => {
    const s = await uiEval({ expression: swBtn(), awaitPromise: false });
    return s.ok && s.value ? s.value.text : null;
  };
  const accelView = async (chord, want) => {
    let err = null;
    try { await uiKey({ chord }); } catch (e) { err = e.message; }
    await new Promise((r) => setTimeout(r, 900));
    const got = await swLabelNow();
    check(`accel ${chord} → view «${want}»`, !err && got === want, err || `label=${got}`);
  };
  await accelView("Ctrl+6", "Paletas");
  await accelView("Ctrl+1", "Montaje de escenas");
  await accelView("Ctrl+8", "Ajustes");
  await accelView("Ctrl+2", "Sprites");
  // Ctrl+4: label exacto según locale («Musica»/«Música») — comprobar cambio respecto al previo
  try { await uiKey({ chord: "Ctrl+4" }); } catch (e) { check("accel Ctrl+4 → view changes", false, e.message); }
  await new Promise((r) => setTimeout(r, 900));
  {
    const got = await swLabelNow();
    check("accel Ctrl+4 → view changes", !!got && got !== "Sprites", `label=${got}`);
  }
  await accelView("Ctrl+1", "Montaje de escenas"); // restaurar

  // Zoom: Ctrl+= / Ctrl+0 / Ctrl+- con la etiqueta de zoom % (zona superior, y<40)
  const readZoom = async () => {
    const z = await uiEval({
      expression: `(([...document.querySelectorAll('button')].find(b => b.getBoundingClientRect().y < 40 && /^\\d+%$/.test((b.textContent || '').trim())) || {}).textContent || null)`,
      awaitPromise: false,
    });
    return z.ok && z.value ? String(z.value).trim() : null;
  };
  const z0 = await readZoom();
  let zoomErr = null;
  try { await uiKey({ chord: "Ctrl+=" }); } catch (e) { zoomErr = e.message; }
  await new Promise((r) => setTimeout(r, 900));
  const z1 = await readZoom();
  check("accel Ctrl+= → zoom in", !zoomErr && !!z0 && z1 !== z0, zoomErr || `zoom ${z0}→${z1}`);
  try { await uiKey({ chord: "Ctrl+0" }); } catch (e) { zoomErr = e.message; }
  await new Promise((r) => setTimeout(r, 900));
  const z2 = await readZoom();
  check("accel Ctrl+0 → zoom reset", !zoomErr && !!z0 && z2 === z0, zoomErr || `zoom ${z0}→${z2}`);
  try { await uiKey({ chord: "Ctrl+-" }); } catch (e) { zoomErr = e.message; }
  await new Promise((r) => setTimeout(r, 900));
  const z3 = await readZoom();
  check("accel Ctrl+- → zoom out", !zoomErr && !!z0 && z3 !== z0, zoomErr || `zoom ${z0}→${z3}`);
  try { await uiKey({ chord: "Ctrl+0" }); } catch (e) { /* restaurar: mejor esfuerzo */ }
  await new Promise((r) => setTimeout(r, 700));

  // Ctrl+, → diálogo NATIVO de Preferencias (nueva página CDP) → detectar y cerrar
  const pageUrls = async () => (await CdpClient.listTargets(9333))
    .filter((t) => t.type === "page")
    .map((t) => ({ url: t.webSocketDebuggerUrl || "", title: t.title || "" }));
  const beforeDlg = await pageUrls();
  let prefErr = null;
  try { await uiKey({ chord: "Ctrl+," }); } catch (e) { prefErr = e.message; }
  await new Promise((r) => setTimeout(r, 1500));
  const duringDlg = await pageUrls();
  const dlg = duringDlg.find((p) => /preference|preferencia/i.test(p.title))
    || duringDlg.find((p) => !beforeDlg.some((b) => b.url === p.url));
  check("accel Ctrl+, → Preferences dialog", !prefErr && !!dlg, prefErr || `pages ${beforeDlg.length}→${duringDlg.length} dlg='${dlg ? dlg.title : ""}'`);
  if (dlg && dlg.url) {
    try {
      const c = new CdpClient();
      await c.connect(dlg.url);
      await c.send("Runtime.enable");
      await c.send("Runtime.evaluate", { expression: "window.close()", returnByValue: true });
      c.close();
      await new Promise((r) => setTimeout(r, 900));
      const afterDlg = await pageUrls();
      check("preferences dialog closed", afterDlg.length <= beforeDlg.length, `pages ${duringDlg.length}→${afterDlg.length}`);
    } catch (e) {
      check("preferences dialog closed", false, e.message);
    }
  }

  // W5: preferencias — round-trip de themeId por la API REAL del editor
  // (window.API.settings → ipc settings-set/set → electron-settings «Settings.json»
  // en %APPDATA%\GB Studio). Se restaura el valor original siempre.
  const prefRes = await uiEval({
    expression: `(async () => {
      const api = window.API && window.API.settings;
      if (!api || !api.get || !api.set) return JSON.stringify({ error: 'API.settings no disponible' });
      const cycle = async (key, target) => {
        const before = await api.get(key);
        await api.set(key, target);
        const after = await api.get(key);
        if (before === undefined || before === null) { if (api.delete) await api.delete(key); }
        else { await api.set(key, before); }
        const restored = await api.get(key);
        const sameRestored = (before === undefined || before === null)
          ? (restored === undefined || restored === null || restored === '')
          : restored === before;
        return { before, after, restored, ok: after === target && sameRestored };
      };
      const theme = await cycle('themeId', 'dark');
      const curLocale = await api.get('locale');
      const locale = await cycle('locale', curLocale === 'en' ? 'es' : 'en');
      return JSON.stringify({ theme, locale, ok: theme.ok && locale.ok });
    })()`,
    awaitPromise: true,
  });
  let pref = { error: "no eval" };
  try { pref = JSON.parse(prefRes.ok ? prefRes.value : '{"error":"eval failed"}'); } catch { pref = { error: "json" }; }
  check(
    "prefs round-trip (API.settings themeId+locale)",
    !pref.error && pref.ok === true,
    prefRes.ok ? JSON.stringify(pref) : String(prefRes.error),
  );
} catch (e) {
  check("ui", false, e.message);
} finally {
  uiClose();
}
console.log(fail ? `${fail} fallo(s)` : "UI OK");
process.exit(fail ? 1 : 0);
