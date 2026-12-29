# PLAN_DEVS.md — Estado del proyecto: trabajo hecho, descubrimientos y plan pendiente

> Documento de control para continuidad entre sesiones/agentes. Rutas relativas a `<GBS_ROOT>`
> (carpeta que contiene `gb-studio.exe`). Última actualización: 2026-12-26 (plan §6 de
> 100 % funcionalidad; trabajo previo de audio 2026-12-24).

---

## 1. HECHO en esta sesión (con evidencia)

### 1.1 Validación de opcodes SM83 vs manual rgbds — CERRADO ✅
- **`AI\gbs-mcp\src\validate_sm83.mjs`**: parsea `AI\tools\rgbds\man\gbz80.7` (107 formas
  sintácticas `.Ss forma` + `Bytes: N`), expande a opcodes concretos y cruza con la tabla de
  `sm83.mjs`. Resultado: **`SM83 VALIDATION OK — 500/500 formas + 500/500 tamaños`**
  (12 inválidos esperados = prefijo CB + 11 `NONI`).
- **3 bugs reales encontrados y corregidos** en `sm83.mjs`:
  1. **RST $20/$28/$30/$38** (`E7/EF/F7/FF`) — bucle `k<4` → `k<8` (antes caían a `DB $XX`).
  2. **`LD (a16),A`** (`0xEA`) ausente de la tabla.
  3. **`DI`** (`0xF3`) ausente.
- Fix adicional: regla CB del canonizador del validador (espacio fantasma `, ` vs `,`).
- **`selftest` → TODO OK** (incluye ya `00:0102: ff RST $38` como aserción visible) y
  **`protocoltest` → PASS, 26 tools**.
- Documentado en: `README.md` (línea scripts), `AGENTS_AI_TOOLS_INSTALL.md` §3.5,
  y (tras la fusión de docs) `GB_PROGRAMMING.md` §11-§12 (checklist + bloque ✅ IMPLEMENTADO).

### 1.2 Docs de hardware GB y GBC — CERRADO ✅
- **`AI\GB_HARDWARE.md`** — DMG completo: CPU SM83 (4,19 MHz), mapa de memoria con bancos,
  tabla de MBCs (MBC1..MBC5/HuC con sizes), PPU (timing 70224 T/frame, 3 capas de
  composición, LCDC), sprites/OAM (40/10, prioridad X), paletas BGP/OBP, sonido (4 canales +
  fórmulas), timer/serial/joypad, boot ROM 256 B, tabla de límites máximos.
- **`AI\GBC_HARDWARE.md`** — CGB completo: doble velocidad `SPD/KEY1` (qué se duplica y qué
  no — sonido NO cambia de tono), VRAM 2 bancos `VBK`, WRAM 8 bancos `WBK`, CRAM 2×64 B,
  **los 56 colores simultáneos** (32 BG + 24 OBJ, `OBJ color#0` siempre transparente —
  confirmado en Pan Docs Specifications/Palettes), atributos de tile, HDMA/VDMA, puerto IR,
  `OPRI` (prioridad OAM vs X), modo compatibilidad DMG + paletas automáticas del boot ROM,
  boot ROM 2048 B, límites y comparación DMG vs GBC.
- Fuentes: Pan Docs commit `728441a` (capítulos Specifications, Palettes, CGB_Registers,
  OAM, Power_Up_Sequence — verificados por webfetch, no de memoria).

### 1.3 Extracción de audio — `romaudio.mjs` (FUNCIONAL, ampliable)
- **`AI\gbs-mcp\src\romaudio.mjs`**: `node src/romaudio.mjs <rom> [segundos=5] [tecla]`
  - Arranca el core con **audio REAL**: truco `window.location.href="…?audio=true"` (porque
    `GameBoyIO.js` redefine `var settings` al cargar) + **stub `XAudioServer`** en el sandbox
    que captura `writeAudioNoCallback` (float32 estéreo interleaved).
  - **Reloj de duración = muestras de audio** (NO el contador de frames por hash — ese
    subestima ~5× en pantallas estáticas; verificado: 630 runs ≈ 5 s reales con 31 hashes).
  - Salida: `<base>_audio.wav` (44150 Hz estéreo 16-bit) + stats (peak/rms/%activo).
  - `emulator.mjs` extendido: `load(rom,{audio:true})` + `drainAudio()` + `status().audio`.
- **Verificado con audio real:**
  - `S1C.gbc` (MARIO DELUX): 10 s → **peak 0,67 rms 0,10 activo 26 %** (música de título)
    sin pulsar nada (su motor no gates el sonido).
  - `S1.gb` (SUPER MARIOLAND): **12 s con `start` → peak 0,62 rms 0,16 activo 75 %** ✅
    (antes: mudo — causa raíz abajo §2.1).

### 1.4 Investigación de formatos de audio de GB Studio — CERRADO (spec en §2.3)
Leído del fork (`AI\tools\gb-studio`, rama `v4.1.3-pinned`):
- `src/lib/project/loadSoundData.ts` → `assets/sounds/**` acepta **`.wav .vgm .vgz .sav`**
  (`.sav` = FXHammer); `assets/music/**` acepta **`.mod .uge`**.
- `src/lib/compiler/sounds/compileWav.ts` → acepta **cualquier WAV PCM estándar**: resample
  auto a **8000 Hz**, conversión a **8-bit**, merge estéreo→mono; trunca a múltiplo de 32
  muestras; empaqueta nibbles para el motor.
- `src/lib/compiler/sounds/compileVGM.ts` → requisitos exactos documentados en §2.3.
- `ts-node` disponible en `node_modules\.bin` del fork → se puede validar un `.vgm` real
  ejecutando el compilador original.

### 1.5 Docs de proceso — HECHO parcial
- `GB_ROM_EXTRACT_STEPS.md`: pasos 0-6 + checklist (Paso 7 actual = verificaciones).
  *(Nota 2026-12-24: este doc y `GB_ROM_FORMAT.md` fueron fusionados en
  `KNOWLEDGEBASE_VIDEOCONSOLES\GB_PROGRAMMING.md` §11-§12; ya no existen como ficheros sueltos.)*
- `AGENTS_AI_TOOLS_INSTALL.md`: +clones `gbdk-2020`, `pandocs`, `rgbds` (HEADs verificados
  con `ls-remote`, no con sonda falaz), +`validate_sm83` en §3.5.
- `README.md` gbs-mcp: líneas de `romstudy/romsheets/romfilter2/rompalette/validate_sm83`.

### 1.6 Audio → GB Studio: VGM + gs.wav + loop + multi-key — CERRADO ✅ (2026-12-24)

Plan §3.1-§3.5 completado; registro detallado en `DEVELOPMENT_CHRONOLOGY_LOG.md` (entradas
T1-T5). Resumen con evidencia:

- **§3.1 VGM**: `romaudio.mjs` emite `<base>_audio.vgm` — hook `installApuTrace(gb)` sobre
  `memoryWriter[0xFF10-26|30-3F]` + `memoryHighWriter[0x10-26|30-3F]` (0x27-2F excluidos: el
  parser los rechaza), timestamp `st.abs + audioTicks` con `audioJIT` envuelto acumulando
  (`st.abs += audioTicks` antes de delegar), re-wrap cada 400 runs. Encoder: muestras =
  `round(clocks × 44100 / 4194304)` (estándar VGM 44100, NO el 44150.568 del core —
  documentado), waits `0x61` partido ≤11650, writes `0xB3 (reg&0xFF)-0x10 data`, flush final
  antes de `0x66`, header `Vgm `/EOF@0x04/`0x00000171`@0x08/`0xCC`@0x34 (datos@0x100).
  **Validación con el compilador REAL**: `src/vgmcompile.cjs` (CJS) → ts-node del fork
  programático + `tsconfig-paths.register({baseUrl, paths:{}})` (**`paths:{}` obligatorio**;
  un harness `.ts` con alias `lib/...` falla por `type:module` de gbs-mcp). Resultado:
  game.gb 5s → 1238 writes → `VGM OK 13339 B`; S1C 10s → `VGM OK 8617 B`; S1 12s+start →
  `VGM OK 7070 B`; todos `channelMuteMask=11`.
- **§3.2 WAV óptimo**: `<base>_gs.wav` = 8000 Hz mono 8-bit (`encodeGsWav`: promedio L/R +
  resample lineal + `v*127+128`) — camino feliz de `compileWav` (rate ∈ [8000,8192] + 8 bits
  ⇒ no toca nada). Validado con `src/wavcompile.cjs` (compileWav real): `WAV OK 121362 B`
  (idéntico al pasarle el `_audio.wav` de 44150 stereo, que compileWav resamplea solo).
- **§3.3 Detección de bucle** (pedido del usuario): `detectLoop(pcm, rate)` — envoltura 100 Hz,
  correlación de Pearson por lag (0,5 s..dur/2, paso 30 ms) con sumas de prefijo O(N)/lag,
  guarda ≥20 t0 (anti-sobreajuste), umbral 0,78 y **gana el lag más largo** (el global es
  siempre el beat de 0,5 s: medido S1 25s → best global 0,50 s score 0,998 vs bucle real
  8,0 s score 0,872). Salida consola + sidecar `<base>_audio.txt`. Resultados: **S1 25s+start →
  `LOOP detectado: de 00:03.2 a 00:11.2 (periodo 8.0 s, confianza 0.86)`**; S1C 25s → periodo
  4,8 s conf 0,86; S1 12s → solo el beat (un bucle de 8 s necesita ≥16 s de ventana —
  documentado: capturar ≥ 2× el periodo esperado).
- **§3.4 Teclas múltiples + efectos**: `tecla` admite coma (`start,b`) → pulsaciones a 1 s,
  2,5 s, 4 s… (compat tecla simple intacta). Verificación: game.gb `start,b` vs `start,a` vs
  `start` → WAV idéntico, pero pixel-diff a t=3s = **1170 px** → la tecla SÍ dispara;
  **NotAHeroGB no tiene SFX de disparo** (grep: `EVENT_SOUND_PLAY_EFFECT` solo en scripts de
  enemigos, no en `EVENT_LAUNCH_PROJECTILE`) — comportamiento real del juego, no bug.
  S1 `start` vs `start,a` → SHA256 de WAV distinto (2C5AD3… vs 056DDDC…) → jump SFX
  verificado. Captura corta 3s con ambas teclas OK.
- **§3.5 Documentación**:
  - `GB_ROM_EXTRACT_STEPS.md`/`GB_ROM_FORMAT.md` **ya no existen**: se fusionaron en
    `KNOWLEDGEBASE_VIDEOCONSOLES\GB_PROGRAMMING.md` §11-§12. El «Paso Sonido» se añadió ahí
    como **Step 8 «Dynamic capture — romaudio.mjs»** (salidas, duraciones/teclas, gate
    `start` de S1 §2.1, formato LOOP, uso en GB Studio, limitaciones VGM/NR30-34) + cifras
    greps estáticas verificadas tras regenerar los TXT.
  - `README.md` gbs-mcp: +líneas `romaudio.mjs`, `vgmcompile.cjs`, `wavcompile.cjs`.
  - **TXT regenerados** con `romstudy`: S1.txt 49905 líneas / 1,39 MB, S1C.txt 875745 líneas /
    23,0 MB; **0 residuales `DB $EA`**; greps APU verificados: S1 21 APU + 3 wave (igual que
    antes), S1C **553 + 281** (las cifras viejas 546+230 eran pre-fix, desalineadas).
  - `AGENTS_PROJECT.md` §1/§4 actualizados: requisito ahora **Windows + Linux + macOS**
    (directiva del usuario 2026-12-24).

---

## 2. DESCUBRIMIENTOS CLAVE (raíces de bugs / hechos no obvios)

### 2.1 S1 (Super Mario Land) salía mudo — CAUSA RAÍZ RESUELTA
Cadena completa (verificada experimentalmente):
1. El **tick del driver de sonido** de SML vive en el **ISR de TIMER**:
   vector `0x50: PUSH AF; LD A,$03; LD ($2000),A (banco3); CALL $7FF0 → JP $6B26`
   (la región `03:6814-03:6D61` contiene todas las escrituras LDH APU del driver).
2. El juego arranca con **`IE=3`** (solo VBlank+STAT — escrito en el arranque `018A:
   LDH ($FF),A` con A=3) → **timer enmascarado**; `IF=4` queda pedindo sin servirse.
   Sin ISR de timer → el driver nunca se ejecuta → APU intacto → silencio.
3. La rutina **sound-on real está en `0x053D`** (`IE=7` + estado `$B3=$11`) y solo se
   alcanza desde la pantalla de título: `04C6: BIT 3,B / JR NZ,$0450` → `04A2 → JP $053D`.
   El bit3 de `$81` (bordes de pulsación) **no se activa con Down ni A** bajo el mapeo de
   filas del núcleo, **sí con START (tecla 7)**.
4. **Solución operativa:** `node src/romaudio.mjs out\S1.gb 12 start` → música OK (75 % activo).
   Forzar `IE|=4` en runtime también arranca el sonido (experimento: 1101 escrituras APU en
   1500 runs) — confirma la cadena.
- Nota: el modo atracción/demo avanza solo hasta World 1-1 sin input (por eso se veía
  «gameplay sin pulsar»); el demo **no** pasa por el sound-on.

### 2.2 Desensamblados `S1.txt`/`S1C.txt` — REGENERADOS ✅ (2026-12-24)
Regenerados con `romstudy` tras los fixes de opcodes: **0 residuales `DB $EA`** (antes el
barrido lineal se desalineaba tras el primer `EA`, p.ej. `1B7E: DB $EA`), `LD ($2000),A`
decodifica bien. Cifras nuevas: S1.txt 49905 líneas / 1,39 MB, S1C.txt 875745 líneas /
23,0 MB. Greps APU verificados: S1 21 APU + 3 wave, S1C **553 + 281** (las cifras 546+230
de sesiones previas eran pre-fix, desalineadas).

### 2.3 Matriz de formatos de audio de GB Studio (leída del código, no de memoria)
| Destino | Formato | Requisitos verificados |
|---|---|---|
| `assets/sounds/` (efectos) | **`.wav`** | Cualquier PCM estándar; compileWav resamplea a 8 kHz/8-bit/mono solo |
| `assets/sounds/` | **`.vgm`/`.vgz`** | Magic `Vgm `, versión ≥ **0x161** en 0x08; offset de datos en **0x34** (absoluto = 0x34 + valor); comandos **solo** `0xB3 aa dd` (escrituras APU GB), waits `0x61`/`0x62`/`0x70-0x7F`, fin `0x66`. **aa = byte bajo del registro − 0x10** (FF10→00). **Quirks del parser (bugs suyos):** la rama ch3 `[0x1A,0x1F)` está muerta (subconjunto de ch2 `[0x16,0x20)`) → **NR30-34 (FF1A-1E) se pierden**; `0x62` suma delay 0 (evitar); `0x61` con n>11650 desborda el nibble de delay (partir en waits ≤11650≈16 frames). Funciona bien para SFX cuadrado/ruido; el control de canal wave se pierde. |
| `assets/music/` | **`.mod`, `.uge`** | Solo así; **NO hay conversión automática** desde audio extraído (la música como .uge requiere transcripción de notas — fuera de alcance) |
| `assets/sounds/` | `.sav` | FXHammer (formato de cartucho de efectos, no procedente de ROM) |

### 2.4 Otros hechos duraderos
- **El contador de frames por hash de `emulator.mjs` subestimaba ~5-20×** en pantallas
  estáticas (muestrea 1/37 de bytes) — **RESUELTO 2026-12-24 (§3.6)**: ahora cuenta
  `prepareFrame()` (un VBlank real). La duración en `romaudio` sigue midiéndose por
  **muestras de audio** (reloj directo, independiente del LCD).
- El núcleo `GameBoyCore` compone P1/JOYP con las filas según `JoyPad` (bits 0-3=dpads,
  4-7=botones) y la rutina `47F2` (banco3) mergea con SWAP → **el orden de filas que ve el
  juego difiere del hardware** para el check BIT3 de S1 (START cae en el bit que el juego
  lee como «su» botón). Empírico: START=7 activa el sound-on de S1; A=4 y Down=3 no.
- **`JoyPad` power-on = 0xFF** (sin phantom inputs) — el avance sin input de S1 es el demo.
- El core **no actualiza `memory[0xFF1x]`** con el estado real de los regs de sonido (los
  handlers mantienen estado interno) — para sondear APU usar campos internos
  (`channelXcanPlay`, `mixerOutputCache`) o enganchar las tablas `memoryWriter[0xFF1x]` +
  `memoryHighWriter[0x1x]` (**AMBAS**: LDH usa la segunda; EA usa la primera — enganchar
  solo una pierde la mitad de las escrituras).
- Hooks en `memoryWriter` **sobreviven** entre runs pero re-wraps periódicos si el core
  remapea (MBC) son baratos — hacer cada N runs.

---

## 3. PENDIENTE (plan de desarrollo, en orden)

### 3.1-3.5 Audio → GB Studio — CERRADO ✅ (2026-12-24)
VGM (`_audio.vgm` + `vgmcompile.cjs`), WAV óptimo (`_gs.wav` + `wavcompile.cjs`), detección de
bucle (`detectLoop` + `_audio.txt`), teclas múltiples + verificación de efectos, y documentación
(Step 8 dinámico en `GB_PROGRAMMING.md`, README, TXT regenerados). Detalle y evidencia en §1.6.

### 3.6 Arreglo del contador de frames — CERRADO ✅ (2026-12-24)
- **`emulator.mjs`**: el detector por hash de framebuffer (`_bufHash`/`_waitForFrameChange`,
  muestreo 1/37) se sustituyó por un contador real — `load()` envuelve `gb.prepareFrame()`
  (se ejecuta una vez por VBlank con LCD encendido, haya o no cambios de píxeles) e
  `_advanceFrames(n, maxCalls)` avanza hasta `n` frames con tope de llamadas (LCD off no
  cuelga: devuelve los frames avanzados). Código huérfano eliminado (`_bufHash`,
  `_waitForFrameChange`, `_runSlice` — este no se usaba).
- **Semántica corregida**: `framesObserved` ahora es exacto (`run(30)` → 30/30, antes 18/30);
  `holdFrames` de `press()` ahora = frames reales (antes ~10-20× menos por el subconteo).
- **Re-validación**: selftest → TODO OK (aserción subida a `framesObserved === requested`);
  protocoltest → PROTOCOL OK; playdemo pixel-diffs → title→mission **207360** (idéntico al
  baseline), mission→walk **132525** (baseline 132561, Δ36 px), walk→shoot **288**
  (baseline 846 — el proyectil se ve en posición ligeramente distinta por el timing nuevo;
  los tres diffs confirman el flujo title→mission→walk→shoot).

### 3.7 Backlog menor — HECHO parcial (2026-12-24; detalle inline)
- [x] `protocoltest`: threshold tools 9→26 (PASS 26 tools).
- [x] `ui_click 'button[title="Ejecutar"]'` **probado end-to-end**: click → build en el editor
      («Cancelar Construcción» → «¡Éxito! Iniciando emulador… 1m 41s») → ventana de play
      abierta en CDP (`_gbsbuild/build/web/index.html`) con el título renderizando
      (`out/ui_play_window.png`). Nota: `Page.captureScreenshot` de la ventana principal
      cuelga en este entorno → usar `Page.startScreencast` (frames por evento).
- [x] NotAHeroGB **refs huérfanas**: `init_menu.gbsres` borrado (script con escena borrada
      `fd223a5f…`, sin referencias) + `variables.gbsres` de 30→6 entradas (16 globals sin
      uso + 8 locales con owner borrado; se conservan Quest2/Turnip Counter/Defeated×4 de
      turnips vivos). validate → **0 warnings** (antes 1).
- [x] NotAHeroGB **mission2 sin actores**: +2 turnips (`scenes/mission2/actors/turnip_m2_{1,2}.gbsres`
      copiados del patrón turnip_1: prefabId/sprite/scripts idénticos, `actorId:"0"`=self,
      x=25/55 y=13 sobre suelo fila 14) + sus locales `__L0` en variables.gbsres.
      validate → actors 4→6; build → ROM nueva OK; **verificado in-game** con startScene
      temporal en mission2 (capturas `out/playtest_mission2*.png`: escena púrpura correcta,
      jugador en x=3, al andar 51% de píxeles cambian y se ve el turnip ahead; escena
      inicial revertida y ROM canónica reconstruida).
- [x] (opcional) Mapa kept-tile→offset en `romfilter2.mjs`: `<base>_tiles_p2_map.json`
      (`sheetTile → origTiles/origByteOffsets`); verificado en S1 (655 entries = hoja,
      12 multi-originales con patrones idénticos comprobados byte a byte).
- [ ] **tiles>192 (514/335) + moteado de suelo + legibilidad de sprites** — ANALIZADO,
      requiere decisión de diseño (no se retoque arte revisado sin dirección):
  - Causa del warning: `colorMode=mixed` (no `"color"`) → `cgbOnly=false` → límite **DMG 192**
    (`MAX_BACKGROUND_TILES`); en modo `color` sería 384 (`MAX_BACKGROUND_TILES_CGB`) y
    `parallax.png` (335) pasaría; `platform_path.png` (514) no pasaría ni así.
  - Análisis (script temporal): near-dupes = **0** (ningún par de tiles a distancia ≤96/192),
    así que no hay dedup automático gratis. Contribución por fila: platform_path — muros con
    graffiti filas 2-3 (70+75) y **suelo filas 11-13 (63+72+71)** dominan; parallax — cielo
    filas 2-3 (33+37) y suelo 11-13 (34+33+35).
  - Rendering verificado correcto en playtests (mission1 walk + mission2) pese al warning —
    el warning es conservador («posible»).
  - Opciones: (1) rediseño de arte para <192 (afecta a arte revisado por el usuario —
    necesita dirección: ¿qué reducir?); (2) estudiar cambiar `colorMode` mixed→color
    (semántica global del proyecto); (3) aceptar el warning con la evidencia de render OK.
  - moteado/legibilidad = polish visual subjetivo pendiente de QA del usuario (histórico:
    el usuario ya rechazó artes previas y pide capturas para revisar).

---

## 4. Inventario de ficheros tocados/creados (rondas 2026-12-20 + 2026-12-24)

| Filtro | Qué |
|---|---|
| `AI\GB_HARDWARE.md` / `AI\GBC_HARDWARE.md` | specs DMG/CGB (ahora en `KNOWLEDGEBASE_VIDEOCONSOLES\`) |
| `AI\PLAN_DEVS.md` | este documento |
| `AI\gbs-mcp\src\romaudio.mjs` | audio → WAV + **VGM** + **gs.wav** + **detectLoop** + **multi-key** + `_audio.txt` (2026-12-24) |
| `AI\gbs-mcp\src\vgmcompile.cjs` | **NUEVO 2026-12-24** — valida VGM con compileVGM real (ts-node del fork) |
| `AI\gbs-mcp\src\wavcompile.cjs` | **NUEVO 2026-12-24** — valida WAV con compileWav real |
| `AI\gbs-mcp\src\emulator.mjs` | +opción `{audio:true}` (stub XAudioServer + href audio=true), `drainAudio()`, status con audio |
| `AI\gbs-mcp\src\validate_sm83.mjs` | validador vs gbz80.7 |
| `AI\gbs-mcp\src\sm83.mjs` | FIX: RST k<8, `LD (a16),A`, `DI`, máscara hex |
| `AI\gbs-mcp\README.md` | +líneas romaudio/vgmcompile/wavcompile (2026-12-24) |
| `AI\AGENTS_PROJECT.md` | §1/§4 → Windows + Linux + **macOS** (2026-12-24) |
| `AI\AGENTS_AI_TOOLS_INSTALL.md` | +§3.5 validate_sm83, +clones gbdk-2020/pandocs/rgbds |
| `AI\KNOWLEDGEBASE_VIDEOCONSOLES\GB_PROGRAMMING.md` | §12 Step 8 +**Dynamic capture (romaudio)** + cifras greps tras regenerar TXT (2026-12-24); absorbió los antiguos `GB_ROM_EXTRACT_STEPS.md`/`GB_ROM_FORMAT.md` (ya no existen) |
| `AI\gbs-mcp\out\S1.txt`, `S1C.txt` | **REGENERADOS 2026-12-24** con romstudy (0 `DB $EA`) |
| `AI\tools\{pandocs,rgbds,gbdk-2020}` | clonados depth1 (HEADs: pandocs `728441a`, rgbds, gbdk `1525ace`) |
| `AI\gbs-mcp\out\` | `S1_audio.{wav,vgm,txt}` + `S1_gs.wav`, `S1C_audio.*`, `game_audio.*`, `game_gs.wav` (2026-12-24) |

## 5. Cómo verificar que todo sigue verde
```cmd
cd <GBS_ROOT>\AI\gbs-mcp
node src\selftest.mjs out\game.gb     :: TODO OK
node src\protocoltest.mjs             :: PASS 26 tools
node src\validate_sm83.mjs            :: SM83 VALIDATION OK 500/500
node src\romaudio.mjs out\S1C.gbc 10  :: peak>0.1 (música) + VGM + gs.wav + txt
node src\romaudio.mjs out\S1.gb 25 start :: peak>0.1 + LOOP detectado periodo ~8 s
node src\vgmcompile.cjs out\S1C_audio.vgm :: VGM OK
node src\wavcompile.cjs out\S1C_gs.wav    :: WAV OK
```

---

## 6. PLAN — 100 % FUNCIONALIDAD GB STUDIO (Windows + Linux + macOS)

> Directiva del usuario 2026-12-26: «un plan completo para cubrir el 100 % de la funcionalidad
> del programa GB Studio». Inventario base: **menú del fork** (`AI/tools/gb-studio/src/menu.ts`,
> 70 entradas) + los **26 tools** actuales de gbs-mcp. Rutas relativas a `<GBS_ROOT>`.

### 6.1 Definición de «hecho» (acceptance criteria)

«100 %» significa, de forma **verificable**:

1. **Matriz funcional completa**: cada área funcional de la §6.2 tiene evidencia de ejecución —
   una tool MCP o un flujo UI probado (log/captura) — y está documentada en `README.md`.
2. **Tres SO**: la suite completa (§6.5) en verde en **Windows, Linux y macOS**; inventario
   Windows-only de `AGENTS_PROJECT.md` §4 **vacío**.
3. **Capa UI fiable**: `ui_screenshot`, navegación de escenas y clicks en editores funcionan
   en los tres SO sin workarounds manuales.
4. **Sin huecos conocidos**: todo ítem `[ ]` de la §6.3 cerrado con evidencia en el cronológico.

**Fuera de alcance justificado** (no cuentan contra el 100 %, con motivo): Diálogo «Acerca de»,
«Buscar actualizaciones», «Minimizar ventana», «Documentación/Aprender más» (abren el navegador
del SO), y el spell-checking del editor de texto (función del editor, no del juego — se cubre
solo si se automatiza el propio editor vía UI).

### 6.2 Matriz de cobertura (estado 2026-12-26)

Leyenda: ✅ cubierto y verificado · ⚠️ parcial/sin verificar · ❌ sin cubrir.

| Área (menú del fork) | Estado | Tool(s) actual(es) / hueco |
|---|---|---|
| **JUEGO** Ejecutar (Ctrl+B) | ✅ | UI `ui_click` (e2e verificado 2026-12-24) |
| **JUEGO** Exportar ROM | ✅ | `build_rom` (CLI headless) |
| **JUEGO** Ejecutar con depuración | ❌ | sin tool; requiere flag `--debug` del CLI/UI |
| **JUEGO** Exportar Web / Pocket | ❌ | probar subcomandos CLI (`make:web`/`make:pocket` si existen) → tools; fallback UI |
| **JUEGO** Expulsar motor/build/data (Eject ×3) | ❌ | extracción de `app.asar` vía tool (ya hay recipe en install guide) |
| **ARCHIVO** Nuevo/Abrir/Cambiar proyecto | ⚠️ | `ui_connect(projectPath)` abre; «Nuevo» y «Guardar como» sin tool |
| **ARCHIVO** Guardar / Recargar assets | ⚠️ | edición directa en disco (capa A) no pasa por undo del editor; `Reload` = UI |
| **EDICIÓN** Undo/Redo/Portar/Copiar/Pegar/Seleccionar todo | ❌ | solo vía UI con aceleradores (Ctrl+Z…) — sin probar |
| **VISTAS** Mundo del juego/Sprites/Imágenes/Música/SFX/Paletas/Ajustes (Ctrl+1..8) | ⚠️ | aceleradores vía CDP `Input.dispatchKeyEvent`; **la navegación por click falló** (2026-12-26) — W2 |
| **VISTAS** Revisión de diálogo, Conexiones, Navigator, Colisiones, Zoom | ⚠️ | alcanzables con `ui_eval`/teclas; sin test |
| **AJUSTES** Tema, Idioma, Preferencias (Ctrl+,) | ❌ | tema/idioma quizá en `settings.gbsres`; Preferencias = diálogo nativo → UI |
| **PLUGINS** | ❌ | carpeta `plugins/` = placement + resource JSON (capa A alcanza); sin flujo probado |
| **Ayuda** Doc/Aprender más/About/Updates | ➖ | fuera de alcance justificado (§6.1) |
| **Assets** sprites/backgrounds/paletas | ✅ | `sprite_info`/`background_info`/`create_resource`/`edit_resource` |
| **Assets** música (.uge) / sfx (.wav/.vgm) / fuentes / emotes | ⚠️ | placement+registro vía capa A; **edición de notas .uge sin soporte** (formato hUGE documentado arriba); `romaudio` ya genera sounds |
| **Datos** escenas/actores/triggers/scripts/variables/flags | ✅ | `validate`/`scene_info`/`edit`/`create` + validación 0 warnings |
| **Ajustes de proyecto** | ⚠️ | `settings.gbsres` editable con `edit_resource` (probado con startScene); UI de Ajustes sin test |
| **Playtest** cargar/correr/teclas/capturas/reset | ✅ | 6 tools; contador de frames exacto (§3.6) |
| **Análisis ROM** cabecera/símbolos/desensamblado | ✅ | `gbs_rom_*` + scripts `romstudy/rompalette/...` |
| **Visión del modelo** (capturas) | ⚠️ | **`ui_screenshot` cuelga** (`Page.captureScreenshot`) — workaround `Page.startScreencast`; W2 |
| **Audio** extracción/validación | ✅ | `romaudio`+`vgmcompile`+`wavcompile` (§3.1-§3.4) |
| **Multiplataforma** | ❌ | código Windows-only en `uicontrol/build/server/selftest/uitest` (§4); sin verificar en Linux/macOS; W1 |

### 6.3 Frentes de trabajo (en orden de ejecución)

#### W1 — Port multiplataforma (PREREQUISITO de todo lo demás) — esfuerzo M
- [ ] `uicontrol.mjs`: binario `gb-studio` por `process.platform` (`.exe` solo win32) +
      kill por PID (`taskkill` win32 / `kill` POSIX) + resolver exe por `GBS_EXE` o PATH.
- [ ] `build.mjs`: mapeo plataforma → `win32-x64`/`linux-x64` (+ `darwin` si el bundle lo
      publica; si no, error explícito «toolchain no publicada para darwin»); `os.tmpdir()`
      en mensajes; sin `%TEMP%`.
- [ ] Defaults `GBS_PROJECT` en `server/selftest/uitest`: relativas a `<GBS_ROOT>` resueltas
      desde `__dirname` (o solo env con error claro si falta).
- [ ] CDP puerto 9333 y resto: sin cambios (ya portable).
- **Aceptación**: grep sin matches de `G:\`, `taskkill`, `lcc.exe`/`win32-x64` hardcodeados,
  `%TEMP%`; suite en verde en los 3 SO (§6.5).

#### W2 — Reparar y endurecer la capa UI — esfuerzo M-ALTO
- [ ] **`ui_screenshot` fiable**: fallback automático a `Page.startScreencast` (frame más
      reciente) cuando `captureScreenshot` exceda timeout; test de captura en los 3 SO.
- [ ] **Navegar escenas**: diagnosticar por qué ni click sintético ni
      `Input.dispatchMouseEvent` cambian de escena (react-dnd/`isTrusted`/handlers); solución:
      aceleradores, `ui_eval` sobre el store de React, o `Input.dispatchKeyEvent` — elegir la
      vía que funcione y cubrirla con test.
- [ ] Tests de humo de UI en `uitest.mjs`: abrir escena, seleccionar actor, leer estado,
      captura — ejecutables en los 3 SO.
- [ ] Editores con canvas (sprite/imagen/paleta): flujo mínimo leído+verificado (abrir,
      leer píxeles/estado, cerrar) — sin edición profunda aún (W5).
- **Aceptación**: `uitest` verde en 3 SO; captura de escena mission2 visible en CI/manual.

#### W3 — Menús nativos y aceleradores — esfuerzo M
- [ ] Catálogo acelerador→acción desde `menu.ts` (Ctrl+S, Ctrl+Shift+S, Ctrl+1..8,
      Ctrl+0, Ctrl+=/-, Ctrl+Alt+B export…).
- [ ] Tool `ui_key`/extender `ui_press_key` para chord con modifiers vía
      `Input.dispatchKeyEvent` (eventos CDP = trusted, distintos de los JS sintéticos).
- [ ] Probar: Guardar (Ctrl+S), cambiar vistas (Ctrl+2 Sprites…), Preferencias (Ctrl+,),
      Exportar (Ctrl+Alt+B). Los diálogos nativos (Guardar como, Preferencias) → leer con
      `rea_observe_native_ui`/UIA o aceptar su límite documentado.
- **Aceptación**: ≥8 aceleradores probados con efecto observable (vista cambia / archivo
  escrito / diálogo detectado).

#### W4 — Exportaciones y juego — esfuerzo M
- [ ] Inventariar subcomandos del CLI fork (`gb-studio-cli.js --help`): `make:web`,
      `make:pocket`, `--debug` → exponer como `export_web`, `export_pocket`,
      `build_rom(debug:true)` si existen; si no, flujo UI (menú Exportar → diálogo).
- [ ] Eject ×3: tool `eject` que extraiga engine/build/data de `app.asar` a salida
      (recipe ya en install guide) — win32/linux/darwin según bundle.
- **Aceptación**: export Web genera `index.html` jugable; eject genera carpetas verificables.

#### W5 — Cobertura de datos y assets — esfuerzo M-ALTO (cola larga)
- [ ] Flujo «proyecto nuevo»: tool `create_project` (plantilla mínima) o documentar apertura
      UI + verificación por `validate_project`.
- [ ] Import de assets: placement PNG + resource JSON (sprites/backgrounds/paletas ya;
      fuentes/emotes/music sfx idéntico patrón) → tests con fixture.
- [ ] **Música**: (fase A) registro/placement `.uge` en `assets/music`; (fase B) edición de
      notas requiere implementar lector/escritor del formato hUGE (documentado upstream) —
      estimar por separado antes de comprometerlo.
- [ ] Preferencias/tema/idioma: localizar dónde se persisten (settings vs localStorage del
      editor) y editar vía capa A o UI.
- [ ] Plugins: placement en `plugins/` + validación.
- **Aceptación**: cada flujo con test de round-trip (crear→validate→build).

#### W6 — Preferencias, dialogue review y auditoría final — esfuerzo S-M
- [ ] Dialogue review (revisión de textos): tool que extraiga todos los `EVENT_TEXT` del
      proyecto (inventario de textos) — alta utilidad, factible en capa A.
- [ ] Re-auditoría: volver a recorrer las 70 entradas del menú y actualizar la §6.2.
- [ ] Actualizar `README.md` + `AGENTS_PROJECT.md` §2 con el nº final de tools.
- **Aceptación**: §6.2 sin ❌ (salvo fuera de alcance §6.1); firmado en el cronológico.

### 6.4 Orden y dependencias

```
W1 (multiplataforma)  ── bloquea la verificación en 3 SO de todo lo demás
W2 (capa UI)          ── bloquea W3 (aceleradores sobre UI sana) y la evidencia visual
W3 (menús) ─┐
W4 (exports)├── paralelizables tras W1; W4 usa CLI (capa C) sin depender de W2
W5 (datos)  ─┘
W6 (auditoría) ── cierre, al final
```

Estimaciones (1 agente, con tests): **W1 M (≈2-4 sesiones) · W2 M-ALTO (≈4-6) ·
W3 M (≈2-3) · W4 M (≈2-3) · W5 M-ALTO (≈4-8, cola larga) · W6 S (≈1-2)**.

### 6.5 Matriz de tests por SO (gate de cada W)

```cmd
:: en cada SO, tras cada frente
cd <GBS_ROOT>/AI/gbs-mcp
node src/selftest.mjs out/game.gb        :: TODO OK
node src/protocoltest.mjs                :: PASS (nº de tools actual)
node src/validate_sm83.mjs               :: SM83 VALIDATION OK 500/500
node src/uitest.mjs                      :: humo UI (W2+) en verde
node src/romaudio.mjs out/S1C.gbc 10     :: peak>0.1 + VGM/gs/txt
node src/vgmcompile.cjs out/S1C_audio.vgm :: VGM OK
node src/wavcompile.cjs out/S1C_gs.wav    :: WAV OK
:: + 1 build_rom end-to-end y 1 playtest_screenshot por SO
```