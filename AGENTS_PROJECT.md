# AGENTS_PROJECT.md — Instrucciones específicas del proyecto: compilar GB Studio

> **Alcance de ESTE archivo: compilar GB Studio** (fuente de la app en la raíz del repo).
>
> **Existen DOS `AGENTS_PROJECT.md` y deben leerse LOS DOS siempre que se trabaje en este
> proyecto:**
>
> | Archivo | Alcance |
> |---|---|
> | `AGENTS_PROJECT.md` (raíz, este) | **Compilar GB Studio**: toolchain, comandos de build/empaquetado, tests y calidad de la app |
> | `AI/AGENTS_PROJECT.md` | **Desarrollar el MCP «AI-MCP»** con el 100 % de funcionalidad de GB Studio controlable desde una IA (p. ej. MiMo-V2.6-Flash), integrado **dentro** de GB Studio en una opción de menú **AI-MCP** con `mcp-server on` / `mcp-server off` |
>
> Cada archivo gobierna su alcance; si una tarea toca ambos, se aplican ambos. Se leen
> después de `AGENTS.md` y de los `AGENTS_<TECHNOLOGY>.md` aplicables; en conflicto gana
> lo más específico para el alcance en cuestión.
>
> **Rutas siempre relativas** a la raíz del repo; prohibido escribir rutas absolutas de
> máquina (ej. `G:\...`) en documentación, código ni tests.
>
> Usa la carpeta `.\DEV_TEMP` para desarrollos temporales de scripts de pruebas o cualquier cosa temporal, es tu carpeta temporal, usa solo esta.
> Usa `.\PLANS` para escribir los planes que escribas usa archivos markdown y pon su nombre en mayusculas y la extensión en minúsculas.

## 1. Identidad y objetivo

Este repositorio es el **código fuente de GB Studio** («Visual retro game maker»,
`package.json` → `gb-studio` v**4.3.3**, app Electron). El alcance de este archivo es
**compilar, ejecutar en desarrollo, empaquetar y testear** la app en Windows, Linux y
macOS. El desarrollo del MCP integrado (menú **AI-MCP**) toca este mismo código pero se
documenta en `AI/AGENTS_PROJECT.md` — leerlo antes de tocar esa funcionalidad.

## 2. Toolchain (verificada en `package.json`)

| Componente | Detalle |
|---|---|
| Node.js | `>=24.16.0 <25` (`engines`) |
| Gestor de paquetes | **Yarn** (`.yarnrc.yml`, `yarn.lock`) — no npm/pnpm |
| App | Electron + Electron Forge (`forge.config.js`, makers por plataforma) |
| UI | React + TypeScript + Redux, webpack (`webpack.main.config.js`, `webpack.renderer.config.js`) |
| Tests | Jest (`jest.config.js`) |
| Calidad | ESLint (`eslint.config.mjs`) + Prettier (`.prettierrc.json`) |

## 3. Comandos de compilación

```bash
yarn install          # dependencias (yarn fetch-deps: submódulos + dependencias externas)
yarn start            # desarrollo: electron-forge start
yarn tsc              # typecheck
yarn lint             # eslint sobre src y test
yarn prettier         # formato
yarn test             # jest --maxWorkers=2
yarn package          # empaquetar (NODE_ENV=production)
yarn make:win         # instalador win32-x64
yarn make:win32       # instalador win32-ia32
yarn make:mac         # darwin arm64 (make:mac-intel = x64)
yarn make:linux       # linux x64 (make:linux-arm64 = arm64)
yarn make             # make para la plataforma actual
yarn make:cli         # CLI headless (webpack gb-studio-cli)
yarn start:cli        # compila y ejecuta el CLI
```

## 4. Estructura relevante

```
<repo>/
├── AGENTS.md / AGENTS_PROJECT.md      # genérico + este archivo (compilar GB Studio)
├── package.json                        # scripts de build (§3)
├── forge.config.js                     # Electron Forge (makers por plataforma)
├── buildTools/                         # toolchain por plataforma (win32-x64, win32-ia32,
│                                       # linux-x64/arm64, darwin-x64/arm64) que la app usa
│                                       # para compilar ROMs
├── src/
│   ├── apps/gb-studio/                 # proceso principal Electron: main.ts, menu.ts
│   │                                   # (menú nativo — aquí vive la entrada «AI-MCP»,
│   │                                   #  ver AI/AGENTS_PROJECT.md)
│   ├── apps/gb-studio-cli/             # CLI headless (make:cli)
│   ├── apps/gbs-music-web/             # app web de música
│   ├── renderer/ components/ store/    # UI React/Redux del editor
│   └── lib/ shared/ scripts/ ...       # compilador, librerías, scripts de repo
├── test/                               # tests Jest
└── AI/                                 # material de IA (MCP, tools, docs) — ver
                                        # AI/AGENTS_PROJECT.md
```

## 5. Tests y calidad (obligatorios antes de declarar una tarea completada)

```bash
yarn tsc      # sin errores
yarn lint     # sin errores
yarn test     # en verde (Jest)
```

- Cada cambio de comportamiento exige actualizar/añadir aserciones en los tests
  existentes (setup Jest; no introducir frameworks nuevos).
- No afirmar que los tests pasan sin haberlos ejecutado; si el entorno no lo permite,
  decirlo explícitamente.

## 6. Invariantes (no violar)

- **Rutas relativas**; prohibidas rutas absolutas de máquina en docs, código y tests.
- No mezclar el código de la app con material de IA en `AI/`, salvo la integración
  **AI-MCP** expresamente autorizada (menú con `mcp-server on/off` — ver
  `AI/AGENTS_PROJECT.md`; es la única excepción).
- Respetar `engines` de Node (`>=24.16 <25`) y el gestor Yarn; no migrar a npm/pnpm.
- Formato y lint con las configs existentes (Prettier/ESLint); seguir el estilo del
  código circundante.
