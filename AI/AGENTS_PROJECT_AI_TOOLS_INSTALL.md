# AGENTS_AI_TOOLS_INSTALL.md

Guía de instalación y operación de las herramientas de IA del workspace de **GB Studio**,
escrita para que **otra IA (o un humano) pueda reproducirla desde cero con éxito**.
Documento relacionado en esta misma carpeta: **`KNOWLEDGEBASE_VIDEOCONSOLES\GB_PROGRAMMING.md`**
§10-§12 (formato `.gb`, desensamblado y plan de descompilar la ROM completa: estado de REA,
vías y diseño de la tool `disasm_gb`; antes eran los ficheros sueltos `GB_ROM_FORMAT.md` y
`GB_ROM_EXTRACT_STEPS.md`, ya fusionados aquí).

**Convención de rutas:** `<GBS_ROOT>` = la carpeta raíz de la instalación de GB Studio
(la que contiene `gb-studio.exe`). NO se usan rutas absolutas de máquina: sustituye
`<GBS_ROOT>` por tu ruta real (ej. `D:\GBStudio` o `C:\Users\...\GB Studio-win32-x64`).
Todo lo demás se expresa relativo a `<GBS_ROOT>`.

Actualizado: 2026-12-20 · Estado: **T1–T9 cerradas; instalación verificada.**

---

## 1. Requisitos y versiones

| Componente | Versión requerida / probada | Notas |
|---|---|---|
| Sistema | Windows x64 (probado) | La guía asume `cmd`/`git` en PATH |
| **Node.js (gbs-mcp)** | **>= 20** (probado: **24.14.1**) | El MCP usa `WebSocket`/`fetch` nativos → mínimo real 22; declarado >=20 en `package.json` |
| **Node.js (REA vía npx)** | `rea-agents@5`: **^22.19.0 \|\| ^24.11.0 \|\| >=26.0.0** (OK con 24.14.1). `rea-agents@7`: **^22.23.4 \|\| ^24.22.1 \|\| >=26.12.1** → requiere **Node ≥24.22.1** | **SOLUCIONADO con side-by-side:** zip portable de nodejs.org (probado **24.24.0**) en una carpeta propia (ej. `<NODE24_ROOT>` = `node-v24.24.0-win-x64`), **sin tocar el PATH global**, anteponiéndolo al PATH SOLO del comando MCP (§3.4). Fallback sin nodo nuevo: `rea-agents@5` |
| git | >= 2.41 (probado 2.41.0.windows.2) | clon, submódulos, tags |
| Yarn | vía **corepack**; la versión la decide el repo: **v4.1.3 → yarn 1.22.22**; main del fork (4.3.3) → **yarn 4.17.1** | no instalar yarn global a mano |
| npm | el que trae Node (probado 11.17.0) | solo para `npx` (asar, rea) |
| GB Studio | instalación con `resources\app.asar` intacto | fuente del toolchain (gbdk) y de plantillas |
| Red | acceso a `github.com`, `registry.npmjs.org`, `nodejs.org` | AVG u otros MITM pueden interceptar TLS (ver §8) |

Entradas npm usadas (todas vía `npx -y`, sin instalar globalmente):
`rea-agents@7` (pin actual; fallback `@5`), `@electron/asar` (extracción puntual; versión libre).

**Descarga del Node side-by-side para REA@7:** `https://nodejs.org/dist/v24.24.0/node-v24.24.0-win-x64.zip`
→ descomprimir a una carpeta propia (`<NODE24_ROOT>`, la que contiene `node.exe`). Incluye su
propio npm/npx (`<NODE24_ROOT>\node_modules\npm\bin\npx-cli.js`). NO modificar el PATH global
de la máquina: solo se usa dentro del comando MCP (§3.4).

---

## 2. Árbol de componentes (relativo a `<GBS_ROOT>`)

```
<GBS_ROOT>\
├── gb-studio.exe, resources\app.asar      ← EL PROGRAMA (no modificar)
├── .mimocode\mimocode.json                ← registro de MCPs del workspace
└── AI\                                     ← TODO lo de IA vive aquí (regla del proyecto)
    ├── AGENTS_AI_TOOLS_INSTALL.md          ← este fichero
    ├── gbs-mcp\                            ← MCP propio (cero dependencias; NO requiere npm install)
    │   ├── package.json                    # engines: node >=20; scripts: start/test
    │   ├── README.md
    │   ├── src\  (server, validate, edit, rle, png, emulator, build, cdp,
    │   │         uicontrol, selftest, protocoltest, uitest, probe_header, playdemo)
    │   ├── vendor\gbemulator\              # GameBoyCore.js + GameBoyIO.js COPIADOS de la app
    │   └── out\                            # game.gb, screenshots de playtest/UI, previews
    └── tools\
        ├── gb-studio\                      ← CLON de coderfast/gb-studio, RAMA `v4.1.3-pinned`
        │                                   #   (commit 6009ffa = tag upstream v4.1.3)
        │   ├── appData\engine\gbvm\        #   SUBMÓDULO inicializado
        │   ├── buildTools\win32-x64\       #   binarios gbdk/mod2gbt COPIADOS (ver §4.4)
        │   └── out\cli\gb-studio-cli.js    #   generado con make:cli + parche Windows (auto)
        ├── rea\                            ← CLON de coderfast/rea (fork de morluto/rea)
        │                                   #   SOLO fuente de referencia; el MCP usa el paquete npm
        ├── gbdk-2020\                      ← CLON de gbdk-2020/gbdk-2020 (depth 1, 18 MB,
        │                                   #   fuente+docs+ejemplos; gbdk-lib y png2asset).
        │                                   #   REFERENCIA docs SDCC/lcc; NUNCA sustituye al
        │                                   #   toolchain activo buildTools\win32-x64\gbdk (§9).
        ├── pandocs\                        ← CLON de gbdev/pandocs (depth 1, 11 MB).
        │                                   #   Spec GB canónica OFFLINE en markdown.
        │                                   #   HEAD 728441a = mismo commit citado online en
        │                                   #   GB_PROGRAMMING.md (§10, antes GB_ROM_FORMAT.md).
        └── rgbds\                          ← CLON de gbdev/rgbds (depth 1, 13 MB).
                                              REFERENCIA SM83: man/gbz80.7 (manual de opcodes →
                                              validar sm83.mjs), man/rgbasm.5, man/rgbgfx.1
                                              (PNG→tiles), fuentes en src/{asm,gfx,link,fix}.
                                              Uso actual = SOLO DOCS (binarios requieren compilar).
```

---

## 3. Instalación paso a paso (para otra IA)

Ejecutar en orden. Todos los comandos asumen `<GBS_ROOT>` sustituido.

### 3.1 gbs-mcp (5 min, sin descargas)
1. Si no existe, crear la estructura de `AI\gbs-mcp\` (src/, vendor/, out/) con los ficheros
   del repositorio original de esta sesión (son autocontenidos; `package.json` no tiene dependencies).
2. **Vendor del emulador**: copiar desde la app:
   - Extraer el asar una vez (si no existe `%TEMP%\gbstudio-app`):
     `npx --yes @electron/asar extract "<GBS_ROOT>\resources\app.asar" "%TEMP%\gbstudio-app"`
   - Copiar `%TEMP%\gbstudio-app\appData\js-emulator\js\GameBoyCore.js` y `GameBoyIO.js`
     → `AI\gbs-mcp\vendor\gbemulator\`
3. No hace falta `npm install`.

### 3.2 Fuente del CLI (build headless) — `AI\tools\gb-studio`
```cmd
git clone --depth 1 https://github.com/coderfast/gb-studio "<GBS_ROOT>\AI\tools\gb-studio"
cd "<GBS_ROOT>\AI\tools\gb-studio"
git remote add upstream https://github.com/chrismaltby/gb-studio.git
git fetch --depth 1 upstream tag v4.1.3
git checkout v4.1.3          :: si ya hay cambios locales: git checkout -f v4.1.3
git switch -c v4.1.3-pinned  :: rama con nombre (evita detached HEAD)
git submodule update --init --depth 1     :: motor gbvm (SIN esto: ENOENT ...\Makefile)
set YARN_ENABLE_SCRIPTS=false
set ELECTRON_SKIP_BINARY_DOWNLOAD=1
corepack yarn install --immutable         :: v4.1.3 usa yarn 1.22.22 (lo aporta corepack)
corepack yarn run make:cli                :: genera out\cli\gb-studio-cli.js (+ buildWorker.js)
```
- **Por qué v4.1.3:** la app empaquetada es 4.1.3 (motor `appData\src\gb` + emulador js).
  El fork `main` es 4.3.3 (motor `appData\engine\gbvm`) y sus ROMs rompen el emulador
  de la app (`memoryReader[source] is not a function`). Ver §7.
- Los **binarios gbdk/mod2gbt NO están en el repo**: `AI\gbs-mcp\src\build.mjs` los copia
  automáticamente (`ensureBuildTools`) desde `%TEMP%\gbstudio-app\buildTools`. Si se borra
  el temporal, volver a extraer el asar (§3.1). Comprobación manual:
  `AI\tools\gb-studio\buildTools\win32-x64\gbdk\bin\lcc.exe` debe existir antes del build.

### 3.3 REA (ingeniería inversa) — `AI\tools\rea`
```cmd
git clone --depth 1 https://github.com/coderfast/rea "<GBS_ROOT>\AI\tools\rea"
```
- El clon es **fuente de referencia** (docs, skills, arquitectura); NO se ejecuta desde ahí
  (no lleva `dist/`; construirlo exige el monorepo turbo completo).
- El MCP lanza el paquete publicado: `npx -y rea-agents@7 mcp` con el PATH precedido por
  `<NODE24_ROOT>` (comando exacto en §3.4; ver §6).

### 3.4 Registro en MiMoCode — `<GBS_ROOT>\.mimocode\mimocode.json`
```jsonc
{
  "$schema": "https://mimo.xiaomi.com/mimocode/config.json",
  "mcp": {
    "gbs": {
      "type": "remote",
      "url": "http://127.0.0.1:9334/mcp",
      "oauth": false,
      "timeout": 300000
    },
    "rea": {
      "type": "local",
      "command": ["cmd.exe", "/c", "set PATH=<NODE24_ROOT>;%PATH% && npx -y rea-agents@7 mcp"],
      "timeout": 30000
    }
  }
}
```
- **`gbs` = servidor MCP integrado en GB Studio** (fase 1 del enlace, ver
  `AI/AGENTS_PROJECT.md` §1): el menú **AI-MCP → `mcp-server on`** de la app lanza
  `AI/gbs-mcp/src/server.mjs` como proceso hijo con transporte HTTP en
  `127.0.0.1:9334` (`GBS_MCP_PORT` para cambiar el puerto; endpoint `POST /mcp`).
  Solo responde con la app abierta y el server en **on**. Verificado:
  `mimo mcp list` → `gbs ✓ connected`.
- `timeout` alto (300000 ms) porque `build_rom` tarda ~80 s.
- Legado: el registro stdio externo (`type: local` + `node <GBS_ROOT>\AI\gbs-mcp\src\server.mjs`)
  solo aplica si se ejecuta el servidor fuera de la app; con el enlace in-app ya no hace falta.
- `rea` se registra igual que siempre (`type: local` con el comando de arriba).
- `chrome-devtools` puede existir en la config GLOBAL; **usa el puerto 9222** — ver §6.
- Los MCP conectan **al inicio de sesión**: tras editar config, abrir sesión nueva y verificar:
  `mimo mcp list` → debe mostrar `gbs ✓ connected` y `rea ✓ connected`.

### 3.5 Verificación end-to-end (obligatoria)
```cmd
cd "<GBS_ROOT>\AI\gbs-mcp"
node src\selftest.mjs                :: PASS: rle/png/validate/scene/create/edit/write_rle
node src\protocoltest.mjs            :: PASS: initialize + tools/list + tools/call
node src\uitest.mjs                  :: PASS: CDP (relanza la app con --remote-debugging-port=9333)
node src\selftest.mjs out\game.gb    :: PASS: playtest_load/run/screenshot (tras build)
node src\validate_sm83.mjs           :: PASS: SM83 VALIDATION OK — 500/500 formas + tamaños
                                       vs man\gbz80.7 de AI\tools\rgbds (requiere el clon rgbds)
```
Build + playtest completos:
1. `gbs_build_rom` (o `node -e` sobre `src/build.mjs`, ver README) → esperado:
   `ok:true`, ~**50–80 s**, `out\game.gb` ≈ **131072 bytes**, sin errores `EVENT_*`
   ni ENOENT; solo warnings de tiles (§8).
2. `node src\selftest.mjs out\game.gb` → **TODO OK** y `out\selftest.png` muestra el
   título **"NOT A HERO / PRESS START"**.

---

## 4. Notas críticas del build (`build_rom`)

CLI real (NO existe comando `build`):
```cmd
node out\cli\gb-studio-cli.js make:rom <ruta\project.gbsproj> <destino.gb> -v
```
`build.mjs` aplica automáticamente, antes de cada build:

1. **`ensureCliWindowsPatch`** — el bundle detecta su raíz con `lastIndexOf("out/cli")`;
   en Windows (`out\cli`) falla → rootDir vacío → `G:\appData\...` y
   `"No compiler for EVENT_MUSIC_PLAY..."`. Parchea `gb-studio-cli.js` y `buildWorker.js`
   (variantes cruda y escapada `\"`, porque webpack empaqueta código en strings eval).
2. **`ELECTRON_OVERRIDE_DIST_PATH`** en el env — el CLI hace `import { app } from "electron"`;
   sin binario de Electron, `require('electron')` intentaría **descargarlo** (cuelgue
   «Downloading Electron binary...»). Con la variable, devuelve una ruta ficticia;
   el código tolera `app === undefined`.
3. **`ensureBuildTools`** — copia `buildTools\win32-x64` (gbdk, mod2gbt, tools_version)
   desde `%TEMP%\gbstudio-app\buildTools` al clon (§3.2 / §3.1).
4. **Submódulo gbvm** — obligatorio (§3.2).

El modo **Play** de GB Studio **no escribe `.gb`**; las ROMs salen de
`gbs_build_rom` o de GUI *File → Export ROM* (`<GBS_ROOT>\NotAHeroGB\build\rom\game.gb`).

---

## 5. MCP `gbs` — superficie de tools (23)

| Grupo | Tools |
|---|---|
| Validación | `gbs_validate_project` (JSON/ids/refs/RLE/triggers/PNGs), `gbs_scene_info` (colisiones decodificadas, slots de paleta, actores/triggers), `gbs_background_info` (índices de banda-verde, colores, **tiles únicos**), `gbs_sprite_info` (Light/Mid/Dark + preview con paleta in-game) |
| Edición validada | `gbs_edit_resource` (fusiona claves y revalida TODO), `gbs_write_rle_field` (`collisions`/`tileColors` con longitud exacta w·h), `gbs_create_resource` (recurso nuevo con `_resourceType`) |
| Build | `gbs_build_rom`, `gbs_build_status` |
| Playtest (emulador headless) | `gbs_playtest_load`, `_run`, `_press` (teclas `right,left,up,down,a,b,start,select`), `_screenshot`, `_status`, `_reset` → PNGs en `AI\gbs-mcp\out\` |
| UI de GB Studio (CDP) | `gbs_ui_connect` (puerto **9333**), `_status`, `_screenshot`, `_eval`, `_click` (selector CSS), `_press_key`, `_find_controls` (filtra por `title`/texto), `_close` |

Detalles operativos:
- **Puerto CDP = 9333.** El **9222 está ocupado por el Chrome del MCP `chrome-devtools`**;
  nunca usarlo para GB Studio.
- `ui_connect` **mata y relanza** la app si no hay puerto (política de la sesión: hacer zip-
  backup del proyecto antes si hay cambios sin guardar); `forceRestart:true` cambia de proyecto.
- Los menús de GB Studio son **nativos** (no DOM). Botones del editor por atributo `title`
  en español: `Ejecutar` (Play), `Exportar cómo...`, `Registro de compilación`.
- Detalles del emulador: la ROM se pasa como **string latin1** (`charCodeAt`); hay que
  inicializar `settings` y `firstIteration/iterations`; el framebuffer es `int32[23040]`
  (160×144) con orden de canales **rgb** (parámetro `bgr` disponible).

---

## 6. REA — ingeniería inversa (aplicabilidad a ROMs)

**Registro:** entrada `rea` (§3.4) → `set PATH=<NODE24_ROOT>;%PATH% && npx -y rea-agents@7 mcp`
→ **288 tools** (verificado con handshake: `initialize` → serverInfo `{name:"rea", version:"7.2.0"}`).

**Versiones (obligatorio respetarlas):**
| Paquete | engines Node | Estado aquí |
|---|---|---|
| `rea-agents@7` (latest, p.ej. 7.2.0) | `^22.23.4 \|\| ^24.22.1 \|\| >=26.12.1` | ✅ **pin actual** — requiere Node ≥24.22.1 side-by-side (**probado 24.24.0**) **y** que el proceso use ese node (ver §7: truco PATH de npx en Windows) |
| `rea-agents@6` | mayoritariamente `^22.19.0 \|\| ^24.11.0`; hay 6.x con `^24.22.1` | comprobar engines antes de pinchar |
| `rea-agents@5` | `^22.19.0 \|\| ^24.11.0 \|\| >=26.0.0` | ✅ **fallback** para máquinas sin Node nuevo (133 tools, handshake OK con 24.14.1) |

- **Por qué hacía falta el truco de PATH:** en Windows, `npx` ejecuta el bin del paquete a
  través del `node` resuelto por **PATH**, no por el `node.exe` con el que arrancaste — por
  eso REA seguía diciendo «this process runs Node.js 24.14.1» aunque se lanzara con el 24.24.0.
  Solución: `set PATH=<NODE24_ROOT>;%PATH% && npx ...` dentro del comando MCP (heredado por
  los hijos) o, equivalente, `<NODE24_ROOT>\node.exe <NODE24_ROOT>\node_modules\npm\bin\npx-cli.js ...`
  **acompañado también del PATH** (REA puede escalar a procesos hijo).
- Caché: la primera ejecución de `@7` tarda (descarga); dejar que termine antes del handshake
  (`npx -y rea-agents@7 --help` sirve como pre-warm: debe imprimir `rea@7.2.0 — Reverse engineer...`).
- **Aviso `deprecated prebuild-install@7.1.3`** (aparece al instalar REA): mensaje oficial
  de npm = *«No longer maintained. Please contact the author of the relevant native addon;
  alternatives are available.»* — solo **warning**, no bloquea. Alternativas reales según el
  README del propio paquete y el ecosistema:
  1. **`prebuildify` + `node-gyp-build`** (recomendación oficial de su README),
  2. **`@mapbox/node-pre-gyp`** (publicado, v2.0.3 — binarios precompilados mantenido),
  3. fallback **`node-gyp rebuild`** (compilar desde fuente; el propio patrón
     `"install": "prebuild-install || node-gyp rebuild"`).
  OJO: `node-gyp-downloads` **NO existe** en npm (404 verificado) — no citarlo.
  La corrección le corresponde al paquete upstream de REA; aquí no se parchea.

**¿Sirve para estudiar ROMs (.gb)?**
- **Directamente, con nuestras tools `gbs_*` (recomendado para ROMs):** cabecera/diff de ROMs,
  validación del proyecto fuente, build reproducible y **playtest con capturas** — ya usados
  en esta sesión (p. ej. diff de cabeceras GUI vs CLI, 0x143 C0/80, logo Nintendo idéntico).
- **Con REA — verificado en la práctica (2026-12-20):**
  - ✅ `rea capabilities` → providers operativos en Windows: **`native-ui`** (captura de UI nativa
    con UI Automation/WIC) y **`rea-artifact-graph`** (inventario de artefactos, **expansión de
    ASAR**, keyed archives, trace_dylib_resolution, extract/inspect).
  - ✅ `rea_audit_release_exposure AI\gbs-mcp\out\game.gb` → reconoce la ROM
    (**`format: game-boy-rom`**, sha256, evidence_id del sistema de evidencias) y ejecuta sus
    checks. **Inventario dedicado de ROMs de Game Boy** (limitación documentada del propio
    tool): lee la **cabecera de cartucho 0x100..0x150** — entry code, boot logo match, title,
    flags CGB/SGB, tipo de cartucho, ROM/RAM declaradas, licensee, versión y checksums
    (declarado vs calculado); expone rangos `header.bin`/`program.bin`. No ejecuta ni parchea.
    **Resultado real en nuestra ROM:** `native.debug_companions: exposed` (severity medium) —
    detectó el `game.map` hermano: no empaquetar `.map`/`.sym`/`.ihx` junto a la ROM al
    compartir; source maps `not_observed` ✓.
  - ✅ **Smoke en sesión (tras reiniciar):** `mimo mcp list` = 3 servers ✓ y las tools
    `rea_*` (~288) expuestas; llamada real `rea_inspect_analysis_settings` (sin target)
    devolvió las 41 settings de runtime (providers ghidra/hopper/jadx/yara/gdb/kuna/jeb…,
    presupuestos ASAR, heap Node ~4,5 GB) y `rea_audit_release_exposure` completó vía MCP.
  - ❌ **Intento de descompilar `game.gb` (2026-12-20, MCP real):**
    1. `rea_open_binary` → **abre OK** (`kind: archive`, `format: game-boy-rom`, `architecture: null`).
    2. `rea_binary_overview` / análisis → **capability_unavailable**: los **4 providers rechazan
       el destino** (`target_kind: archive`): ghidra (`not_configured` + *"imports executable
       targets, not archive targets"*), hopper (`unsupported_host` en win32 + *"cannot
       directly analyze archive targets"*), ida (`not_configured` + solo executables/DB),
       kuna (Linux/macOS/WSL2 + *"executable images, not archives"*).
    3. El enum `architecture` de `rea_open_binary` = **`6502, 8051, x86, x86_64, arm, arm64, m68k`**
       — **no incluye SM83/Game Boy** (y `raw-binary` exige una arquitectura del enum).
    **Conclusión: REA 7.2.0 NO desensambla ROMs GB — ni instalando Ghidra lo desbloquea**
    (el rechazo es del tipo de destino, no solo de disponibilidad).
  - ✅ **Lo que SÍ extrae de la ROM sin provider** (vía MCP): `rea_inspect_file_strings`
    → **1305 strings** (1100 utf-8 + 205 utf-16le) con cobertura completa del fichero,
    incluido el **título de cartucho `NOTAHEROGB`** en offset 306; más el inventario de
    cabecera del audit. Presupuesto de evidencia respetado (112 KB > 32 KB → summary +
    evidencia retenida paginable con `inspect_analysis_view`).
  - Ojo: cada `audit`/`analyze` crea **evidence records** en la sesión de REA (en memoria;
    `maximum_representation_bytes` ~1 GB) — sesiones largas de análisis, limpiar/reiniciar
    el server si crece demasiado.

---

## 7. Troubleshooting conocido

| Síntoma | Causa | Solución |
|---|---|---|
| `Downloading Electron binary...` y build colgado | `require('electron')` sin binario | ya lo evita `ELECTRON_OVERRIDE_DIST_PATH` (§4.2); no quitarlo |
| `G:\appData\...` / `G:\buildTools\...` ENOENT | rootDir Windows sin parchear | ya lo aplica `ensureCliWindowsPatch` (§4.1); si reaparece: revisar que parchea **cli y buildWorker** |
| `No compiler for command EVENT_*` | idem rootDir (registro de eventos no carga) | idem §4.1 |
| ENOENT `_gbsbuild\Makefile` | submódulo gbvm ausente | `git submodule update --init --depth 1` |
| `lcc.exe` / «ruta no encontrada» al compilar | gbdk no copiado | `ensureBuildTools` o copia manual §3.2 |
| ROM falla en playtest: `memoryReader[source] is not a function` | motor != app (fork 4.3.3 vs app 4.1.3) | repo en **v4.1.3-pinned** (§3.2); rebuild |
| Puerto 9222 responde pero no es GB Studio | Chrome del MCP chrome-devtools | usar **9333** |
| Editor «(Sin Guardar)» tras editar por disco | estado en memoria desactualizado | cerrar **sin guardar** y reabrir (o `ui_connect` con backup) |
| `Background contains too many unique 8x8px tiles (N > 192)` | arte procedural con ruido | warning NO fatal; reducir tiles únicos (actuales: platform_path 514, parallax 335) |
| `EBADENGINE` al instalar REA@7 con Node 24.14.1 | engines de @7 | usar Node ≥24.22.1 side-by-side + PATH prepend (§3.4/§6); o fallback `rea-agents@5` |
| REA dice «this process runs Node.js 24.14.1» aunque se lance con otro `node.exe` | en Windows, npx resuelve `node` por **PATH**, no por el ejecutable padre | `set PATH=<NODE24_ROOT>;%PATH% && npx -y rea-agents@7 mcp` (hereda el PATH a los hijos) |
| TLS `ERR_CERT_*` en descargas | interceptor TLS local (AVG) | comprobar cabecera de red antes de culpar al sitio |

---

## 8. Tareas cerradas (T1–T9) — histórico

| # | Tarea | Resultado |
|---|---|---|
| T1 | Estructura `AI/gbs-mcp` + vendor | ✅ cero-deps, README, out/ |
| T2 | Tools de validación | ✅ selftest PASS (RLE/PNG/validate real: 151 ficheros, 3 escenas) |
| T3 | Playtest headless | ✅ A=207k px, derecha=132k px, B=846 px de diff |
| T4 | Tests end-to-end | ✅ selftest + protocoltest (23 tools) + uitest |
| T5 | Registro en MiMoCode | ✅ `.mimocode\mimocode.json`; `mimo mcp list` = 3 servers ✓ |
| T6 | Edición validada | ✅ create/edit/write_rle (+ rechazo de longitudes) |
| T7 | Build headless | ✅ make:rom 50–80 s → out/game.gb; 4 parches (§4) |
| T8 | Control UI CDP | ✅ puerto 9333; screenshot/eval/click/keys; botones por `title` |
| T9 | Alineación CLI↔app 4.1.3 | ✅ v4.1.3-pinned + rebuild + playtest PASS (título renderizado) |

Extras: MCP **REA** (`rea-agents@5`, 133 tools) registrado; clon de su fuente en `AI\tools\rea`.

## 9. Mantenimiento / limpieza permitida
- Borrable sin efectos: `AI\gbs-mcp\out\edit_test\` (residuo de tests), PNGs de demo en `out\`.
- Conservar: `vendor\gbemulator`, `tools\gb-studio` (rama pinned), `tools\gbdk-2020`
  (referencia), logs `AI\tools\*.log`
  (evidencia de instalación), backups `%TEMP%\NotAHeroGB_*.zip`.
- **`tools\gbdk-2020` es SOLO documentación/fuente** (docs SDCC·lcc, formatos `sym/map/ihx`,
  crt0/entry, ejemplos, `png2asset`, `gbdk-lib`): **nunca** copiarlo encima de
  `buildTools\win32-x64\gbdk` (el toolchain ACTIVO que usa el motor de GB Studio, con su
  `tools_version`; las versiones de SDCC/GBDK no son intercambiables — el propio README de
  GBDK documenta rupturas de convención entre versiones).
- `%TEMP%\gbstudio-app` es **volátil**: si desaparece, reextraer (§3.1); `ensureBuildTools`
  avisa con instrucción si falta el toolchain.
