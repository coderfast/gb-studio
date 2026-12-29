#!/usr/bin/env node
// Sondea los botones de la cabecera del editor (para localizar Play/Build/export).
import { uiConnect, uiEval, uiClose } from "./uicontrol.mjs";
await uiConnect({ port: 9333 });
const expr = `(() => {
  const out = [];
  for (const b of document.querySelectorAll('button')) {
    const r = b.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      out.push({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width),
        title: b.getAttribute('title') || '', aria: b.getAttribute('aria-label') || '',
        txt: (b.textContent || '').trim().slice(0, 30),
        cls: (b.getAttribute('class') || '').slice(0, 70) });
    }
  }
  return out.filter(o => o.y < 70 || o.txt || o.title || o.aria);
})()`;
const r = await uiEval({ expression: expr, awaitPromise: false });
console.log(JSON.stringify(r.value ?? r, null, 1));
uiClose();
