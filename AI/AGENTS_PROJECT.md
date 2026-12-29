# AGENTS_PROJECT.md — Instrucciones específicas del proyecto: MCP «AI-MCP» integrado en GB Studio

> **Alcance de ESTE archivo: desarrollar el servidor MCP con el 100 % de la funcionalidad
> de GB Studio para controlarlo desde una IA (p. ej. MiMo-V2.6-Flash), integrado DENTRO de
> GB Studio** como opción de menú **AI-MCP** con `mcp-server on` y `mcp-server off`.
>
> **Existen DOS `AGENTS_PROJECT.md` y deben leerse LOS DOS siempre que se trabaje en este
> proyecto:**
>
> | Archivo | Alcance |
> |---|---|
> | `AGENTS_PROJECT.md` (raíz) | **Compilar GB Studio**: toolchain, comandos de build/empaquetado, tests y calidad de la app |
> | `AI/AGENTS_PROJECT.md` (este) | **MCP «AI-MCP»**: 100 % de funcionalidad de GB Studio controlable desde una IA, integrado en la app (menú **AI-MCP** → `mcp-server on` / `mcp-server off`) |
>
> Cada archivo gobierna su alcance; si una tarea toca ambos, se aplican ambos. Se leen
> después de `AGENTS.md` y de los `AGENTS_<TECHNOLOGY>.md` aplicables; en conflicto gana
> lo más específico para el alcance en cuestión.
>
> **Rutas siempre relativas:** todas las rutas de este documento son relativas a
> `<GBS_ROOT>` (raíz del repo, la carpeta que contiene `package.json` y `gb-studio.exe`
> empaquetado). Prohibido escribir rutas absolutas de máquina (ej. `G:\...`) en
> documentación, código, tools ni tests — usar `<GBS_ROOT>`, rutas relativas o variables
> de entorno (`GBS_PROJECT`, `GBS_CLI`).

## 1. Identidad y objetivo

Proyecto: **servidor MCP «AI-MCP» integrado en GB Studio** que permite controlar el
**100 % de la funcionalidad de GB Studio** desde una IA (directiva del usuario:
agente **MiMo-V2.6-Flash**), por dos vías complementarias:

- **Protocolo MCP** — tools que el agente llama directamente (editar proyecto, validar,
  compilar, emular, inspeccionar ROM, etc.).
- **Visión del modelo de IA** — capturas PNG (`ui_screenshot`, `playtest_screenshot`) que
  el modelo mira para decidir el siguiente paso; se guardan bajo `AI/gbs-mcp/out/` y se
  leen con la herramienta de imagen del agente.

**Diferencia clave con el enfoque anterior (directiva del usuario):** en vez de
desarrollar un MCP **fuera** de GB Studio (el servidor externo stdio `AI/gbs-mcp/`, hoy
código de **referencia/legado**), el servidor se **integra dentro de GB Studio** en una
opción de menú **AI-MCP** con dos conmutadores:

- **`mcp-server on`** — arranca el servidor MCP dentro de la app.
- **`mcp-server off`** — detiene el servidor.

La entrada de menú se añade en `src/apps/gb-studio/menu.ts` (menú nativo Electron; ver
raíz `AGENTS_PROJECT.md` §4) y el ciclo de vida del servidor en el proceso principal de
la app. El protocolo MCP y el catálogo de tools se heredan del legado `AI/gbs-mcp/`; el
transporte con que la IA se conecta al servidor encendido y su registro se definen en la
implementación y se registran en `AI/PLAN_DEVS.md`.

**Estrategia de integración en dos fases (directiva del usuario):** en `AI/` vive todo lo
relacionado con Inteligencia Artificial relativo al código, y el MCP `AI/gbs-mcp/` ya está
empezado (26 tools, suite en verde). Por eso se avanza así:

1. **Fase 1 — enlazar (actual):** el menú **AI-MCP** (`mcp-server on`/`off`) **enlaza el
   servidor existente** `AI/gbs-mcp/src/server.mjs`: la app lo lanza como proceso hijo
   (`node` vía `ELECTRON_RUN_AS_NODE`) con el nuevo transporte **HTTP** (`--http <puerto>`,
   por defecto 9334, override `GBS_MCP_PORT`) y lo arranca/para. El código del servidor
   **permanece en `AI/`**; la app solo lo controla (enlace en `src/lib/mcp/mcpLink.ts`).
2. **Fase 2 — integrar (posterior):** modificar el servidor para **integrarlo plenamente
   en el código de la app** (trasladar/portar su lógica a `src/` y que el menú lo
   gestione in-process). Hasta esa fase **no se reescribe el servidor desde cero** ni se
   duplican sus tools: se enlaza el que ya existe.

**Alcance añadido: modo CLI sin GUI (directiva del usuario):** poder lanzar la app
**sin interfaz gráfica** mediante argumentos de línea de comandos equivalentes a los
conmutadores del menú:

- **`--mcp-server-on`** (alias `mcp-server-on`) — arranca GB Studio en modo **headless**
  (sin ventanas) con el servidor MCP **AI-MCP** activo, listo para que una IA lo controle.
- **`--mcp-server-off`** (alias `mcp-server-off`) — arranca sin servidor MCP (estado
  apagado explícito; por omisión el comportamiento normal de la app).

Objetivo futuro: que la app funcione como **línea de comandos controlada por el MCP**
(ciclo completo de trabajo sin GUI, operado por la IA a través del servidor). **Pendiente
de implementación** — al implementarlo, registrar start/completion en
`DEVELOPMENT_CHRONOLOGY_LOG.md` y actualizar este párrafo.

Requisitos duros: **funciona en Windows, Linux y macOS** (directiva del usuario
2026-12-24). La app ya es **Electron/Node** (repo raíz: Node `>=24.16 <25`), así que el
servidor corre en el mismo runtime Node de la app; el legado `AI/gbs-mcp` es
**Node.js ≥ 20, ESM, cero dependencias** (`package.json` → código `.mjs`, sin
`npm install`).

## 2. Alcance: cómo se cubre el 100 % de funcionalidad

Cuatro capas de control; se usan en este orden de preferencia (el cambio de transporte a
in-app **no altera** la estrategia de cobertura):

| Capa | Vía | Cubre |
|---|---|---|
| **A — Archivo** | tools CLI sobre `.gbsproj`/`.gbsres`/PNG (`edit_resource`, `create_resource`, `write_rle_field`, `validate_project`) | Todo el modelo de datos: escenas, actores, triggers, scripts, sprites, backgrounds, colisiones, paletas, ajustes |
| **B — UI + visión** | CDP contra la app Electron (`ui_connect`, `ui_eval`, `ui_click`, `ui_press_key`, `ui_find_controls`, `ui_screenshot`) | Lo que A no alcanza: menús nativos, diálogos, editores gráficos, botones Play/Export, flujo visual del editor |
| **C — Build + playtest** | `build_rom` (CLI headless) → ROM → emulador headless (`playtest_*`) | Verificación del ciclo completo: compilar y jugar/probar con capturas |
| **D — Análisis de ROM** | `gbs_rom_header`, `gbs_rom_symbols`, `gbs_disasm` | Depuración de lo compilado (cabecera, símbolos, desensamblado SM83) |

Reglas de uso: preferir siempre la capa A (determinista y testeable); usar B para lo que A
no cubre; cerrar todo cambio relevante con C (build + captura de verificación).

## 3. Stack: Node (decisión estudiada — no Rust)

**Node.js, ESM, cero dependencias externas** para el MCP (sin `npm install`). La decisión
Node vs Rust se estudió con mediciones sobre el código legado; conclusiones que siguen
vigentes:

- El cuello de botella de build es el CLI de compilación (Node) — Rust no lo acelera.
- El emulador de playtest es **JS vendido de GB Studio** (`vendor/gbemulator/GameBoyCore.js`);
  un puerto a Rust reescribiría comportamientos ya verificados.
- Todo lo demás es E/S de ficheros, JSON o CDP: I/O-bound, no CPU-bound
  (`validate_project` ~1,1 s; playtest ~11 ms/frame; build ~80 s dominado por el CLI).
- Con el MCP **dentro de la app Electron**, Node es además el runtime natural: no hay
  proceso externo que mantener.

## 4. Multiplataforma (Windows + Linux + macOS)

Inventario Windows-only del código legado `AI/gbs-mcp/` que debe portarse al reutilizarlo
(verificado):

| Ubicación | Problema |
|---|---|
| `AI/gbs-mcp/src/server.mjs`, `selftest.mjs`, `uitest.mjs` | default `GBS_PROJECT` con ruta absoluta `G:\...` |
| `AI/gbs-mcp/src/uicontrol.mjs` | ruta absoluta a `gb-studio.exe`; `taskkill` (solo Windows) |
| `AI/gbs-mcp/src/build.mjs` | `buildTools/win32-x64` + `lcc.exe`; `%TEMP%` |

Reglas al escribir código (legado y nuevo por igual):

- Rutas con `path.join`/`path.resolve`, relativas a la raíz del módulo o resueltas por
  variable de entorno; **cero rutas absolutas hardcodeadas**.
- Temporales con `os.tmpdir()` (no `TEMP` a pelo).
- Matar procesos: `taskkill` en `win32`; `pkill`/`kill` por PID en Linux y macOS (detectar
  con `process.platform`).
- Toolchain de build: mapear plataforma → `win32-x64` / `linux-x64` (y `.exe` solo en
  Windows); si `darwin` no tiene toolchain publicado, decirlo explícitamente en vez de
  fallar en silencio (los bundles de `buildTools/` en la raíz cubren win32/linux/darwin).
- Puerto CDP fijo **9333** (el 9222 lo usa el Chrome del otro MCP).
- Antes de dar una tarea por terminada, comprobar que el cambio no rompe el otro SO (o
  decir explícitamente qué plataforma quedó sin verificar).

## 5. Estructura

```
<GBS_ROOT>/
├── AGENTS.md                            # instrucciones genéricas (raíz)
├── AGENTS_PROJECT.md                    # alcance: compilar GB Studio (LEER LOS DOS)
├── package.json / forge.config.js       # build de la app (raíz AGENTS_PROJECT.md)
├── DEVELOPMENT_CHRONOLOGY_LOG.md        # registro de tareas (movido a la raíz)
├── src/apps/gb-studio/
│   ├── menu.ts                          # menú nativo → entrada «AI-MCP» (on/off)
│   └── main.ts                          # proceso principal (ciclo de vida del enlace)
├── src/lib/mcp/mcpLink.ts               # enlace: lanza/para AI/gbs-mcp como proceso hijo
├── buildTools/                          # toolchain de ROMs por plataforma
├── AI/                                  # TODO lo generado por IA vive aquí
│   ├── AGENTS_PROJECT.md                # ESTE archivo (alcance: MCP AI-MCP)
│   ├── AGENTS_NODE.md / AGENTS_RUST.md / AGENTS_PYTHON.md  # instrucciones por tecnología
│   ├── AGENTS_PROJECT_AI_TOOLS_INSTALL.md  # guía canónica de instalación (ver §8)
│   ├── PLAN_DEVS.md                     # estado y plan (§6 = 100 % funcionalidad)
│   ├── KNOWLEDGEBASE_VIDEOCONSOLES/     # knowledge base — solo bajo demanda (ver AGENTS.md)
│   ├── gbs-mcp/                         # MCP EXTERNO legado → REFERENCIA (tools, tests,
│   │   ├── package.json / README.md     # emulator, cdp, build, sm83…; no es el destino)
│   │   ├── src/                         # server.mjs (registro de tools), validate, edit,
│   │   │                                # build, emulator, cdp/uicontrol, png, rle, gbrom,
│   │   │                                # sm83, selftest, protocoltest, ...
│   │   ├── vendor/gbemulator/           # GameBoyCore.js + GameBoyIO.js
│   │   └── out/                         # ROMs, screenshots y previews generados
│   └── tools/                           # fuentes de terceros (rea, rgbds, gbdk-2020, mgba, pandocs)
```

## 6. Convenciones de código

- **Código integrado en `src/`** (menú AI-MCP, servidor in-app): seguir el estilo del
  repo GB Studio — TypeScript, Prettier/ESLint, convenciones existentes (ver raíz
  `AGENTS_PROJECT.md` §5).
- **Código en `AI/gbs-mcp/`** (legado/referencia): ESM (`.mjs`), **cero dependencias
  externas** (solo `node:*`); comentarios, descripciones de tools y mensajes en
  **español**; identificadores en inglés.
- Errores explícitos: devolver `{ok:false, error}` o lanzar con mensaje accionable; nunca
  silenciar fallos ni ocultarlos con fallbacks.
- Sin código huérfano: al cambiar una tool, eliminar lógica/importos muertos.
- Implementar exactamente lo pedido; sin features ni abstracciones extra.

## 7. Tests (obligatorios antes de declarar una tarea completada)

```bash
# suite legado AI/gbs-mcp (en verde mientras se reutilice como referencia)
cd AI/gbs-mcp
node src/selftest.mjs [out/game.gb]   # esperado: TODO OK
node src/protocoltest.mjs             # esperado: PASS + nº actual de tools
node src/validate_sm83.mjs            # esperado: SM83 VALIDATION OK 500/500

# código integrado en la app (raíz del repo)
yarn tsc && yarn lint && yarn test
```

- Cada cambio de comportamiento exige actualizar/añadir aserciones en `selftest.mjs` /
  `protocoltest.mjs` (legado) o en los tests Jest de la app (integración); no
  introducir frameworks nuevos.
- No afirmar que los tests pasan sin haberlos ejecutado; si el entorno no lo permite,
  decirlo.

## 8. Instalación y configuración

**`AI/AGENTS_PROJECT_AI_TOOLS_INSTALL.md` es la guía canónica de instalación** de las
herramientas de terceros (fuente del CLI, REA, Node side-by-side, registro en
`.mimocode/mimocode.json`, verificación end-to-end, troubleshooting e histórico T1–T9).

- Leerla **antes** de instalar, reinstalar o actualizar cualquier componente; no
  re-derivar versiones ni pasos por cuenta propia.
- El **registro del MCP con la IA** para el servidor **in-app** (`mcp-server on`) depende
  del transporte elegido en la implementación; mientras exista el externo `AI/gbs-mcp`,
  su registro en `.mimocode/mimocode.json` sigue documentado allí.
- Si un paso de instalación cambia, la canónica se actualiza allí primero (y este archivo
  solo si cambia una regla de este documento).

Otras referencias: `AI/PLAN_DEVS.md` (estado/plan pendiente), `AI/gbs-mcp/README.md`
(uso de tools y scripts), specs de hardware/programación en
`AI/KNOWLEDGEBASE_VIDEOCONSOLES/` (knowledge base: leer solo si la tarea lo requiere,
nunca al arranque — ver «Knowledge Base Folders» en `AGENTS.md`).

## 9. Invariantes del proyecto (no violar)

- **Dirección arquitectónica (directiva del usuario):** el MCP va **dentro** de GB
  Studio — menú **AI-MCP** con `mcp-server on` / `mcp-server off`. **No desarrollar un
  MCP externo nuevo**; `AI/gbs-mcp/` es el código de referencia/legado del que se heredan
  tools, tests y comportamiento verificado.
- **Aíslo IA:** salvo la integración AI-MCP autorizada en `src/apps/gb-studio/`, todo
  código/MCP generado por IA vive en `AI/`; nunca junto a la app empaquetada ni dentro
  de los proyectos de juego.
- **Rutas relativas siempre** (raíz `<GBS_ROOT>`); prohibidas rutas absolutas de máquina.
- **GBC = color vivo**, no verde (el usuario rechazó la versión monocroma verde).
- Mientras la capa A edite en disco con la app abierta, mantener la política
  **force-kill** acordada: backup zip → matar la app → relanzar (la sesión sin guardar
  se pierde; es la política acordada).
- Puerto CDP **9333**; no tocar el 9222 (Chrome de otro MCP).
