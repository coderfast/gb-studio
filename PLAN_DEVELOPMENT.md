# PLAN_DEVELOPMENT.md — Tareas pendientes

> **Plan de desarrollo del proyecto** (qué queda por hacer). Fecha: **2026-12-29**.
> Relacionados: `AI/PLAN_DEVS.md` (estado detallado, evidencia e histórico de frentes),
> `AI/AGENTS_PROJECT.md` (alcance del MCP), `DEVELOPMENT_CHRONOLOGY_LOG.md` (qué se hizo
> y cuándo). Rutas relativas a `<GBS_ROOT>` (raíz del repo).

## Estado actual (punto de partida de este plan)

- **Fase 1 (enlace) completada:** menú nativo **AI-MCP** (`mcp-server on/off`),
  módulo `src/lib/mcp/mcpLink.ts` que lanza `AI/gbs-mcp` como proceso hijo por HTTP
  (puerto 9334), transporte HTTP en `server.mjs` (stdio intacto), registro en
  `.mimocode/mimocode.json` (`mimo mcp list` → `gbs ✓ connected`).
- **W1 (port multiplataforma) completado:** sin rutas absolutas, kill por PID con
  guards de plataforma, toolchain por `platform-arch`, defaults `<GBS_ROOT>/NotAHeroGB`.
- **Arreglos 2026-12-29 cerrados:** F1 (scene prefix), F2 (eslint), F3 (6 suites Jest),
  F4 (prettier), crash `0xC0000409` de protocoltest, bug de rutas posix al guardar,
  plugins instalados en Windows, watchProject.
- **Suite en verde (Windows):** `yarn tsc` / `yarn lint` / `yarn test` (324 suites,
  4157 tests) + `selftest TODO OK` + `protocoltest ×3 exit 0` + `validate_sm83 500/500`.
- Código subido a GitHub: `origin/master_mcp` (`9d81b0819` + `28eb5a458`).

---

## P1 — Corto plazo (siguientes tareas)

### 1. CLI headless: `--mcp-server-on` / `--mcp-server-off` *(alcance ya documentado)*
- **Qué:** argumentos de línea de comandos para lanzar la app **sin interfaz gráfica**:
  `--mcp-server-on` arranca headless con el servidor AI-MCP activo; `--mcp-server-off`
  (o ausencia) = comportamiento normal. Objetivo futuro: app como línea de comandos
  controlada por el MCP.
- **Dónde:** alcance en `AI/AGENTS_PROJECT.md` §1 (bloque «modo CLI sin GUI»);
  implementación en `src/apps/gb-studio/main.ts` (saltar ventanas + arrancar el enlace
  según `process.argv`) reutilizando `mcpLink.ts`.
- **Al terminar:** actualizar el párrafo del alcance + entradas en el cronológico.

### 2. `build_rom` apunta a un CLI inexistente
- **Qué:** `AI/gbs-mcp/src/build.mjs` (`DEFAULT_CLI`, mensajes de `cliStatus`/`buildRom`)
  apunta a `AI/tools/gb-studio/out/cli/gb-studio-cli.js` — **el fork ya no existe**.
  Apuntar al CLI de este repo (`yarn make:cli` → `out/cli/gb-studio-cli.js`, aún no
  generado) y actualizar hints/mensajes.
- **Pasos:** `corepack yarn make:cli` → cambiar `DEFAULT_CLI` a
  `path.join(__dirname, "..", "..", "..", "out", "cli", "gb-studio-cli.js")` (con env
  `GBS_CLI` por delante) → verificar `build_status` +1 build end-to-end.
- **Nota:** el toolchain de ROM ya está en `<GBS_ROOT>/buildTools/<platform>-<arch>`
  (el W1 usa ese mapeo).

### 3. Ejecutar `uitest` (falta de W1)
- **Qué:** validar `uicontrol.mjs` (resolveExe + kill por PID + spawn + CDP) con la GUI.
- **Bloqueo:** hace falta un `gb-studio.exe` legal (variable `GBS_EXE`); hoy no hay
  ninguno en una ubicación permitida. Opciones: `corepack yarn make:win` (genera
  instalador en `out/make/`) o que el usuario indique una ubicación.
- **Al terminar:** añadir `node src/uitest.mjs` a la verificación habitual.

---

## P2 — Fase 2: integración completa del MCP en la app

### 4. Port del servidor `AI/gbs-mcp` a `src/` (in-process)
- **Qué:** trasladar/portar la lógica del servidor (registro de tools + transporte) al
  código de la app para que el menú lo gestione **sin proceso hijo** (el enlace
  `mcpLink.ts` pasa a innecesario); retirar spawn/`ELECTRON_RUN_AS_NODE`.
- **Reglas:** no reescribir desde cero ni duplicar tools (directiva: heredar las 26);
  mantener verdes `selftest`/`protocoltest`/`validate_sm83` y los tests nuevos
  (`mcpLink.test.ts` se adaptará o sustituirá); convenciones `src/` = estilo del repo.
- **Detalle:** `AI/AGENTS_PROJECT.md` §1 (fase 2).

---

## P3 — Frentes «100 % funcionalidad» (`AI/PLAN_DEVS.md` §6.3)

> W1 **hecho**. Quedan, en orden:

### 5. W2 — Reparar y endurecer la capa UI *(M-ALTO)*
- [ ] `ui_screenshot` fiable: fallback automático a `Page.startScreencast` cuando
      `Page.captureScreenshot` exceda timeout; test en los 3 SO.
- [ ] Navegación de escenas: diagnosticar por qué ni click sintético ni
      `Input.dispatchMouseEvent` cambian de escena; solución (aceleradores, `ui_eval`
      sobre el store, o `Input.dispatchKeyEvent`) + test.
- [ ] Tests de humo de UI en `uitest.mjs`: abrir escena, seleccionar actor, leer estado,
      captura.
- [ ] Editores con canvas (sprite/imagen/paleta): flujo mínimo leer+verificar+cerrar.

### 6. W3 — Menús nativos y aceleradores *(M)*
- [ ] Catálogo acelerador→acción desde `menu.ts` (Ctrl+S, Ctrl+Shift+S, Ctrl+1..8,
      Ctrl+0, Ctrl+=/-, Ctrl+Alt+B…).
- [ ] Tool `ui_key`/extender `ui_press_key` para chords con modifiers vía CDP.
- [ ] Probar ≥8 aceleradores con efecto observable.

### 7. W4 — Exportaciones y juego *(M)*
- [ ] Inventariar subcomandos del CLI (`--help`): `make:web`, `make:pocket`, `--debug`
      → tools `export_web`, `export_pocket`, `build_rom(debug:true)`; si no, flujo UI.
- [ ] Tool `eject` (engine/build/data desde `app.asar`) por plataforma.

### 8. W5 — Cobertura de datos y assets *(M-ALTO, cola larga)*
- [ ] Flujo «proyecto nuevo»: `create_project` o flujo UI + `validate_project`.
- [ ] Import de assets: placement PNG + resource JSON para fuentes/emotes/music sfx.
- [ ] **Música:** fase A registro/placement `.uge`; fase B edición de notas (lector/
      escritor hUGE — estimar aparte antes de comprometerlo).
- [ ] Preferencias/tema/idioma: localizar persistencia y editar vía capa A o UI.
- [ ] Plugins: placement en `plugins/` + validación.

### 9. W6 — Preferencias, dialogue review y auditoría final *(S-M)*
- [ ] Tool de dialogue review (inventario de todos los `EVENT_TEXT` del proyecto).
- [ ] Re-auditoría de las ~70 entradas del menú → actualizar matriz de cobertura.
- [ ] Actualizar `AI/gbs-mcp/README.md` + `AI/AGENTS_PROJECT.md` §2 con el nº final
      de tools.

### 10. Backlog con decisión/verificación del usuario *(bloqueados)*
- [ ] **tiles>192** (514/335 en platform_path/parallax): requiere **decisión de diseño**
      (rediseñar arte / cambiar `colorMode` mixed→color / aceptar el warning).
- [ ] **Moteado de suelo y legibilidad de sprites:** polish visual → **QA del usuario**
      con capturas.

---

## P4 — Verificación multiplataforma

### 11. Gate de los 3 SO (AGENTS_PROJECT §4)
- [ ] Correr la suite completa en **Linux** y **macOS** (solo se ha verificado en
      Windows): `yarn tsc && yarn lint && yarn test` + `selftest` + `protocoltest` +
      `validate_sm83` +1 `build_rom` end-to-end y 1 `playtest_screenshot` por SO.
- [ ] Confirmar que el inventario Windows-only sigue vacío tras W1.

---

## Acciones que dependen del usuario

| Acción | Por qué |
|---|---|
| Abrir una **sesión nueva** con la app en `mcp-server on` | El registro MCP está hecho, pero las tools `gbs_*` se cargan al inicio de sesión (en la sesión actual no aparecen) |
| Decidir **ubicación/GBS_EXE** de un `gb-studio.exe` (o generar uno con `yarn make:win`) | Desbloquea `uitest` (tarea 3) |
| Decisión de **diseño** sobre tiles>192 y QA visual del moteado | Tarea 10 |
| Confirmar si el **headless CLI** (tarea 1) es prioridad o se espera a la fase 2 | Orden P1 vs P2 |

## Verificación rápida (antes de dar por cerrada cualquier tarea)

```bash
corepack yarn tsc && corepack yarn lint && corepack yarn test
cd AI/gbs-mcp
node src/selftest.mjs out\game.gb     # TODO OK
node src/protocoltest.mjs             # PROTOCOL OK, exit 0
node src/validate_sm83.mjs            # SM83 VALIDATION OK 500/500
```
