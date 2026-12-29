# AI/ — herramientas de inteligencia artificial del workspace

Esta carpeta contiene **todo lo relacionado con IA/MCPs**. No mezclar con el programa
GB Studio (`gb-studio.exe`, `resources/`, proyectos `*GB/`), que vive en la raíz.

```
AI/
└── gbs-mcp/                # Servidor MCP para trabajar con proyectos GB Studio
    ├── package.json        # cero dependencias externas (sin npm install)
    ├── README.md
    ├── src/
    │   ├── server.mjs      # entrada MCP (stdio JSON-RPC) + registro de tools
    │   ├── validate.mjs    # validación de proyecto + análisis de PNGs/escenas
    │   ├── rle.mjs         # codec RLE de GB Studio (tileColors / collisions)
    │   ├── png.mjs         # codec PNG propio (zlib nativo)
    │   ├── emulator.mjs    # playtest headless con GameBoyCore.js embebido
    │   ├── selftest.mjs    # tests contra el proyecto real
    │   └── protocoltest.mjs# tests del transporte MCP
    ├── vendor/
    │   └── gbemulator/     # GameBoyCore.js + GameBoyIO.js copiados de GB Studio
    └── out/                # screenshots y previews generados
```

## Tools expuestas

| Tool | Para qué |
|---|---|
| `validate_project` | JSON, ids/refs rotas, colisiones RLE, triggers, PNGs ausentes |
| `scene_info` | escena: colisiones decodificadas, slots de paleta, actores, triggers |
| `background_info` | índices GBS, colores, tiles únicos (riesgo VRAM), posterización |
| `sprite_info` | colores Light/Mid/Dark + preview escalado con paleta in-game |
| `playtest_load/run/press/screenshot/status/reset` | emulador headless: cargar ROM, frames, teclas, capturas |

## Uso manual

```bash
node src/selftest.mjs               # tests de lógica
node src/selftest.mjs ruta/rom.gb   # + playtest completo
node src/romstudy.mjs <rom> [more]   # desensamblado por bancos -> <base>.txt + <base>_tiles.png
node src/romsheets.mjs <rom> [more]  # hojas filtradas <base>_tiles_filtered.png + por banco <base>_bankNN_tiles.png (etiqueta BANK nn dibujada)
node src/romfilter2.mjs <rom> [more] [tau]  # FASE 2 CERRADA (defecto tau=0.5): fase1 + coherencia entre vecinos (borde D↔I y inferior↔superior en rejilla de 128) + dedup de tiles únicos -> <base>_tiles_p2.png + <base>_tiles_p2_map.json (mapa sheetTile→origTiles/origByteOffsets para localizar un tile de la hoja en el ROM crudo) | RESULTADOS: S1 655/4096 (16%) en 1024x64 · S1C 15051/65536 (23%) en 1024x960 | stats por tau 0.3-0.7 imprimibles en cada ejecución
node src/rompalette.mjs <rom> [frames]  # paleta REAL: GBC lee gbcBGRawPalette/gbcOBJRawPalette del core (8x4 colores 15-bit) -> <base>_palette.{txt,json} + _palette.png (swatch); DMG lee BGP/OBP0/OBP1 (FF47-49) + rampa hardware
node src/romaudio.mjs <rom> [segundos=5] [tecla]  # audio REAL + VGM + loop: ejecuta la ROM con audio capturado -> <base>_audio.wav (44150 Hz stereo 16-bit) + <base>_gs.wav (8000 Hz mono 8-bit, camino feliz de compileWav) + <base>_audio.vgm (escrituras APU, validar con node src/vgmcompile.cjs <fichero.vgm>) + <base>_audio.txt (stats + LOOP detectado); tecla admite varias `start,b` pulsadas a 1 s, 2,5 s, 4 s… (música: 10-30 s; efectos: 1-3 s con la tecla que los dispara; S1 necesita `start` para activar el sonido)
node src/validate_sm83.mjs            # valida la tabla de sm83.mjs contra el manual rgbds man/gbz80.7 (defecto ../tools/rgbds/man/gbz80.7) -> SM83 VALIDATION OK: 500/500 formas + 500/500 tamaños (12 inválidos esperados = CB + NONI)
node src/vgmcompile.cjs <file.vgm>     # valida un VGM con el compilador REAL del fork (compileVGM.ts vía ts-node) -> VGM OK / VGM FAIL
node src/wavcompile.cjs <file.wav>     # valida un WAV con el compilador REAL del fork (compileWav.ts vía ts-node) -> WAV OK / WAV FAIL
node src/protocoltest.mjs           # tests del transporte MCP
node src/server.mjs                 # servidor MCP por stdio (lo arranca MiMoCode)
```

Variables: `GBS_PROJECT` = carpeta del proyecto por defecto
(`G:\descargas\GB Studio-win32-x64\NotAHeroGB` si no se define).

## Notas

- La ROM de playtest se obtiene con GB Studio → **Export ROM** (el modo Play no escribe
  fichero). Pendiente: CLI headless desde el fork `coderfast/gb-studio`.
- El emulador es el mismo JS que usa GB Studio en su ventana de Play (GameBoyCore.js),
  copiado aquí para no depender de temporales.
