# REA — Capacidades y estado de las tools en esta máquina

> **Scope**: servidor MCP `rea` (paquete npm `rea-agents@7`, handshake `serverInfo 7.2.0`)
> registrado en `G:\descargas\GB Studio-win32-x64\.mimocode\mimocode.json` →
> `cmd.exe /c "set PATH=G:\node-v24.24.0-win-x64;%PATH% && npx -y rea-agents@7 mcp"`.
> Fuente de referencia: `AI\tools\rea` (clon shallow de `coderfast/rea`, sin `dist/`, **no se
> ejecuta desde ahí**). Total del catálogo de esta sesión: **288 tools `rea_*`**.
> Fecha de verificación: **2026-12-28**.

## Leyenda

| Estado | Significado |
|---|---|
| ✅ | **Funciona** — verificado en esta máquina, o parser puro sin dependencias externas |
| ⚠ | **Condicionado** — requiere una condición no verificada (endpoint CDP, imágenes Docker, evidencia previa en sesión…) |
| ❌ | **No funciona aquí** — falta la herramienta externa, el provider o la plataforma |

## Resumen por categoría

| # | Categoría | Tools | ✅ | ⚠ | ❌ |
|---|---|---|---|---|---|
| 1 | Sesión, evidencia, settings y guías | 18 | 18 | 0 | 0 |
| 2 | Navegación/edición GUI en desensamblador (Hopper) | 20 | 0 | 0 | 20 |
| 3 | Análisis nativo profundo (decompilación, xrefs, procedimientos) | 38 | 0 | 0 | 38 |
| 4 | UI nativa y procesos en Windows | 4 | 3 | 0 | 1 |
| 5 | Objective-C / Swift / trazado de handlers | 5 | 0 | 5 | 0 |
| 6 | Inspección estática de binarios y paquetes (parsers propios) | 75 | 73 | 2 | 0 |
| 7 | Tools que exigen herramientas externas ausentes | 14 | 0 | 0 | 14 |
| 8 | Android estático | 9 | 9 | 0 | 0 |
| 9 | Android dinámico (ADB) + apktool/JADX + JEB | 30 | 0 | 0 | 30 |
| 10 | Frida (instrumentación dinámica) | 9 | 0 | 0 | 9 |
| 11 | Depuradores GDB / Rizin / Cutter | 11 | 0 | 0 | 11 |
| 12 | Web / CDP / Electron dinámico | 15 | 0 | 15 | 0 |
| 13 | JavaScript/web estático, comparación y proyecciones | 30 | 12 | 18 | 0 |
| 14 | agentenv / build computer (Docker) | 10 | 0 | 10 | 0 |
| | **Total** | **288** | **115** | **50** | **123** |

## Estado de Ghidra y demás providers de descompilación

**Ghidra NO está instalado** — y además **no hay Java/JDK** en el sistema (verificado:
sin `C:\ghidra`, sin nada en `Program Files`, sin `analyzeHeadless` en PATH, sin
`C:\Program Files\Java`, sin Eclipse Adoptium, sin JDKs en `G:\`). Instalar Ghidra exigiría
primero instalar una JVM. Por eso **las 58 tools de los bloques 2 y 3 están en ❌**.

| Provider | Estado | Motivo |
|---|---|---|
| **ghidra** | ❌ | No instalado + sin Java; en win32 además sin bridge probado |
| **hopper** | ❌ | No instalado; y REA lo marca `unsupported_host` en win32 (solo macOS/Linux) |
| **ida** | ❌ | No instalado (y requiere licencia) |
| **kuna** | ❌ | Solo Linux/macOS/WSL2 — incompatible con win32 |
| **jadx / apktool** | ❌ | No instalados |
| **jeb** | ❌ | Cliente JEB no presente |
| **adb** (Android dinámico) | ❌ | Sin Android SDK / `adb` en PATH ni dispositivo |
| **frida** | ❌ | `frida` no instalado (ni pip ni npm) |
| **gdb** | ❌ | No instalado (y las tools gdb declaran Linux) |
| **rizin / cutter** | ❌ | No instalados |
| **tshark / capinfos** | ❌ | No instalado |
| **yara** | ❌ | No instalado |
| **sigrok** (`sigrok-cli`) | ❌ | No instalado |
| **WABT** (`wasm2wat`…) | ❌ | No instalado (REA exige WABT 1.0.42–<1.1.0 suministrado por el caller) |
| **binwalk / unblob** | ❌ | No instalados |
| **objdump** | ❌ | No está en PATH |
| **pwntools** (Python) | ❌ | No instalado en el Python 3.12 del sistema |
| **LLDB** (`observe_native_calls`) | ❌ | macOS/Linux; no disponible en win32 |
| **native-ui** (UI Automation/WIC) | ✅ | Operativo en Windows (verificado en sesiones previas) |
| **rea-artifact-graph** | ✅ | Operativo (inventario/expansión ASAR, keyed archives…) |
| **rea-javascript-application / rea-cdp-browser** | ⚠ | Parsers JS propios OK; la vertiente CDP necesita endpoint loopback activo |
| **docker / agentenv** | ⚠ | Docker Desktop instalado; imágenes `REA_AGENT_ENV_*` sin probar |

## Precios y registro de los desensambladores (providers)

Fuentes: `hopperapp.com/webstore` (tienda España), `hex-rays.com/pricing` y la documentación
de REA (`docs/getting-started/installation.md` §Ghidra), consultadas el 2026-12-28.
Ghidra (Apache 2.0) y Kuna (Apache 2.0) son gratuitos; solo Hopper e IDA son de pago.

### Ghidra — gratuito (open source)

| Concepto | Detalle |
|---|---|
| **Precio** | **0 $ / 0 €** — proyecto open source de la NSA con licencia **Apache 2.0**; descarga libre de `github.com/NationalSecurityAgency/ghidra` (o ghidra-sre.org) **sin registro ni cuenta** |
| **Versión exigida por REA** | **Ghidra 12.x (>= 12.2)** — la 12.1 **no** la acepta el bridge (le falta el método de 4 argumentos de 12.2) |
| **JDK exigido** | **JDK full de 64 bits** declarado por la propia instalación (`application.java.min/max`); **Ghidra 12.2 declara JDK 25 o superior** (sin máximo). Verificado con JDK 25. Seleccionar vía `JAVA_HOME` |
| **Decompilador nativo** | Debe existir el binario nativo del host en `Ghidra/Features/Decompiler/os/<platform>/` — las releases oficiales lo traen para **Windows y Linux x64**; en Linux ARM64 hay que compilarlo |
| **Plataformas con REA** | Linux x64/arm64, macOS x64/arm64 y **Windows x64 (experimental, solo lectura P0**, discos NTFS/ReFS locales) |
| **Configuración** | Variable `GHIDRA_INSTALL_DIR` apuntando a la raíz descomprimida (o autodetección); `rea doctor --provider ghidra` valida la instalación |
| **En esta máquina** | ❌ **No instalado** — falta Ghidra **y** el JDK (sin Java en el sistema). REA **no lo instala** (*bring-your-own*: hay que descargarlo y descomprimirlo a mano) |
| **Nota** | En win32 el soporte de REA es **experimental y de solo lectura** (sin mutar la base de datos); aun instalado, **no desensambla ROMs `.gb`** (ver §Limitaciones) |

### radare2 / Rizin / Cutter — gratuitos (open source)

| Concepto | Detalle |
|---|---|
| **Precio** | **0** — [radare2](https://github.com/radareorg/radare2) (**LGPL-3.0**), **Rizin** (fork moderno de radare2, `rizinorg/rizin`, LGPL-3.0) y **Cutter** (GUI oficial de Rizin, `rizinorg/cutter`, GPL-2.0). Descarga desde GitHub **sin registro ni cuenta** |
| **Relación con REA** | REA **no soporta radare2 como provider**: su integración es con **Rizin** (`execute_rizin_command`, `start_rizin_debug_session`, `cutter_command`). Si en el PATH hay radare2 en vez de rizin, el comando **se ejecuta igual**, pero la Evidence lo nombra `radare2` y añade una limitación (sonda de banner `-v` → `<tool> <version> @ <os>-<arch>-<bits>`) |
| **Requisitos — comando único** (`execute_rizin_command`) | Binario en el `PATH` (Windows: `PATH` + `PATHEXT`) o seleccionado con `REA_RIZIN_COMMAND`. Funciona en Windows. REA **no lo instala ni lo actualiza** (bring-your-own) |
| **Requisitos — depuración** (`start_rizin_debug_session`) | **Solo Linux** + `inferior_tty` explícito (stdin/stdout/stderr del objetivo dirigidos a un TTY elegido por el caller, `dbg.exitkills=false`). **No disponible en win32** |
| **Requisitos — Cutter** (puente GUI) | Plugin puente `bridge/cutter/rea_bridge.py` (incluido en el paquete npm de REA) copiado al subdirectorio `python` del directorio de plugins de Cutter, y **reiniciar Cutter**; mismo `REA_CUTTER_BRIDGE_DIR` en REA y Cutter (por defecto `%LOCALAPPDATA%\REA\CutterBridge` en Windows). Descubrimiento vía `list_cutter_sessions` |
| **Versión de Cutter** | **2.4.1 carga el puente correctamente**; **2.5.0** tiene un bug upstream que rechaza los plugins Python al arrancar ([rizinorg/cutter#3659](https://github.com/rizinorg/cutter/issues/3659)) — usar 2.4.1 u otro build sin ese bug |
| **En esta máquina** | ❌ **radare2/Rizin y Cutter no instalados** (ver §11) — instalarlos es gratis y sin registro, pero la **depuración no funcionaría igualmente** porque esa parte exige Linux |

### Hopper — pago único (no suscripción)

| Licencia | Precio | Notas |
|---|---|---|
| Personal | **99 €** | Atada a la persona; instalable en todos tus equipos |
| Computer | **129 €** (116,10 € desde 2 uds., 109,65 € desde 10, 103,20 € desde 15) | Atada al equipo; cualquiera con acceso puede usarla |
| Trial | **Gratis** | Prueba libre sin comprar; **sin reembolsos** tras la compra |

- Incluye 1 año de actualizaciones. Solo macOS/Linux (**no funciona en Windows**).
- **Registro**: no hay cuenta/portal. Probar no requiere nada; la compra entrega una
  **clave de licencia** (persona o equipo) introducida en el programa; solo se piden
  datos de facturación en el pago.

### IDA — suscripción anual única (sin licencias perpetuas desde 2024-09-30)

| Edición | Precio | Contenido |
|---|---|---|
| IDA Free | **0 $** | Solo x86-32/64; 2 descompiladores **en la nube** (requieren red + consentimiento); licencia Named |
| IDA Home | **365 €/año** | 70+ ISAs, 11 descompiladores en la nube; solo **no comercial** (hobby/estudio) |
| IDA Pro Essential | **desde 1.099 $/año** | 2 descompiladores en la nube (misma familia) |
| IDA Pro Expert | **desde 4.999 $/año** | 2/4/6 descompiladores locales |
| IDA Pro Ultimate | **desde 8.599 $/año** | Todos los descompiladores locales + Teams/Lumina |
| IDA Pro Headless | Contactar ventas | OEM/CI sin GUI (idalib) |

- Solo suscripciones **anuales** (no mensuales).
- **Registro**: **obligatorio** — cuenta en `my.hex-rays.com`; la licencia *Named* se activa
  con el **email del dueño**, la *Computer* contra el dispositivo; la clave se pide desde el
  portal tras la compra. **IDA Free también exige cuenta + email.**

### Resumen

| | Pago | Registro para probar | Registro para usar de pago |
|---|---|---|---|
| **Ghidra** | **0 (gratis)** | No — descarga directa sin cuenta | No aplica (open source) |
| Kuna | 0 (gratis, Apache 2.0) | No — binario en GitHub | No aplica (open source) |
| radare2 / Rizin / Cutter | 0 (gratis, LGPL/GPL) | No — descarga en GitHub | No aplica (open source) |
| Hopper | 99–129 € único | No (trial libre) | No: clave de licencia al comprar |
| IDA Free | 0 $ | **Sí** (cuenta Hex-Rays) | — |
| IDA Home | 365 €/año | No | **Sí** (cuenta + activación por email) |
| IDA Pro | 1.099–8.599 $/año | No | **Sí** (cuenta + activación) |

Para este entorno (Windows, sin presupuesto): **Ghidra + JDK 25** es la opción gratuita
completa (aún no instalada) e **IDA Free** la alternativa gratis de IDA (descompilador en la
nube, solo x86). Hopper no aplica en Windows.

## 1. Sesión, evidencia, settings y guías — ✅ (18)

| Tool | Estado | Nota |
|---|---|---|
| `rea_inspect_analysis_settings` | ✅ | Verificado en esta sesión (41 settings de runtime) |
| `rea_update_analysis_settings` | ✅ | Edita budgets/limits en runtime |
| `rea_inspect_analysis_view` | ✅ | Lee evidencia retenida sin reanalizar |
| `rea_binary_session` | ✅ | Estado de la sesión/objetivo actual |
| `rea_open_binary` | ✅ | Verificado: abre `game.gb` (`format: game-boy-rom`) |
| `rea_close_binary` | ✅ | Libera engine conservando evidencia |
| `rea_reset_investigation` | ✅ | Descarta evidencia e unknowns |
| `rea_open_bundle_resources` | ✅ | Abre bundles .app/ASAR en solo lectura |
| `rea_export_evidence_bundle` | ✅ | Exporta bundle JSON de evidencia |
| `rea_import_evidence_bundle` | ✅ | Importa y valida bundle |
| `rea_get_evidence_bundle` | ✅ | Lee evidencia retenida por ID |
| `rea_list_unknowns` | ✅ | Lista preguntas residuales trackeadas |
| `rea_record_unknown` | ✅ | Crea un unknown con evidencia de mutación |
| `rea_update_unknown` | ✅ | Revisión de estado con expected_revision |
| `rea_verify_unknown_resolution` | ✅ | Verifica resolución de un unknown |
| `rea_search_guidance` | ✅ | Busca en la guía instalada de REA |
| `rea_guided_workflows` | ✅ | Lista/renderiza workflows guiados |
| `rea_read_guidance_section` | ✅ | Lee una sección de la guía |

## 2. Navegación/edición GUI en desensamblador (Hopper) — ❌ (20)

Todas requieren un provider de análisis activo (Hopper: no instalado y `unsupported_host`
en win32; Ghidra/IDA: no instalados).

`rea_address_name`, `rea_comment`, `rea_current_address`, `rea_current_document`,
`rea_current_procedure`, `rea_goto_address`, `rea_inline_comment`, `rea_list_bookmarks`,
`rea_list_documents`, `rea_list_names`, `rea_list_segments`, `rea_next_address`,
`rea_prev_address`, `rea_set_address_name`, `rea_set_addresses_names`, `rea_set_bookmark`,
`rea_set_comment`, `rea_set_inline_comment`, `rea_unset_bookmark`, `rea_xrefs`

## 3. Análisis nativo profundo: procedimientos, decompilación, xrefs — ❌ (38)

Requieren Ghidra / Hopper / IDA / Kuna. **Ninguno de esos providers está disponible en esta
máquina** (ver tabla de providers). Aun instalando Ghidra, el bloque no serviría para ROMs
`.gb` (ver §Limitaciones).

`rea_binary_overview`, `rea_list_procedures`, `rea_list_strings`, `rea_search_procedures`,
`rea_search_strings`, `rea_procedure_address`, `rea_procedure_assembly`, `rea_procedure_callees`,
`rea_procedure_callers`, `rea_procedure_info`, `rea_read_function_instructions`, `rea_read_bytes`,
`rea_address_to_file_offset`, `rea_procedure_references`, `rea_procedure_pseudo_code`,
`rea_resolve_containing_procedure`, `rea_analyze_function`, `rea_batch_decompile`,
`rea_decompile_all`, `rea_get_call_graph`, `rea_trace_call_path`, `rea_trace_feature`,
`rea_trace_native_values`, `rea_inspect_native_api`, `rea_inspect_native_load_image`,
`rea_inspect_native_data_type`, `rea_inspect_native_instruction`,
`rea_inspect_native_dispatch_metadata`, `rea_resolve_native_call_targets`,
`rea_search_instructions`, `rea_search_bytes`, `rea_annotate_native_function`,
`rea_define_native_data_types`, `rea_find_xrefs_to_name`,
`rea_inspect_procedure_hardware_instructions`, `rea_match_native_functions`,
`rea_compare_functions`, `rea_build_call_path`

## 4. UI nativa y procesos en Windows (4)

| Tool | Estado | Nota |
|---|---|---|
| `rea_observe_native_ui` | ✅ | Provider `native-ui` operativo (UI Automation/WIC) |
| `rea_capture_native_ui_scenario` | ✅ | Click/scroll/teclado sobre ventana nativa Windows |
| `rea_sample_windows_process` | ✅ | Muestreo read-only de proceso por PID (PE activo) |
| `rea_observe_native_calls` | ❌ | Requiere LLDB (macOS/Linux) |

## 5. Objective-C / Swift / trazado de handlers — ⚠ (5)

Parseo estático de Mach-O sin provider; **no verificado en win32** (los binarios objetivo
habituales aquí son PE, no Mach-O):

`rea_get_objc_classes`, `rea_get_objc_protocols`, `rea_analyze_swift_types`,
`rea_demangle_swift`, `rea_trace_native_ui_action`

## 6. Inspección estática de binarios y paquetes — parsers propios (75: 73✅ / 2⚠)

Sin dependencias externas (Todo en Node/WASM embebido), salvo los dos marcados ⚠.

| Tool | Estado | Nota |
|---|---|---|
| `rea_inspect_macho` | ✅ | Parseo estático Mach-O (cualquier host) |
| `rea_inspect_plist` | ✅ | Info.plist / bundle resources |
| `rea_list_architectures` | ✅ | Slices thin/universal |
| `rea_inspect_macho_function_starts` | ✅ | LC_FUNCTION_STARTS + data-in-code |
| `rea_trace_dylib_resolution` | ✅ | Resolución estática de dylibs (dyld) |
| `rea_inspect_pe_load_config` | ✅ | TLS callbacks + load config PE32/PE32+ |
| `rea_inspect_pe_overlay` | ✅ | Overlay tras la imagen PE |
| `rea_inspect_pe_unwind_ranges` | ✅ | Directorio de excepciones x64 (.pdata) |
| `rea_inspect_pe_certificates` | ✅ | Directorio de firmas WIN_CERTIFICATE |
| `rea_inspect_pe_imports` | ✅ | Imports estándar y delay-load |
| `rea_inspect_pe_resources` | ✅ | Árbol de recursos PE |
| `rea_inspect_windows_shortcut` | ✅ | Shell Link .lnk sin resolver el destino |
| `rea_inspect_elf_notes` | ✅ | PT_NOTE / SHT_NOTE ELF32/64 |
| `rea_inspect_elf_debug_link` | ✅ | Enlace a fichero de debug separado |
| `rea_inspect_elf_unwind_ranges` | ✅ | .eh_frame / .eh_frame_hdr |
| `rea_inspect_elf_dependencies` | ✅ | Dependencias dinámicas sin ejecutar |
| `rea_inspect_binary_hardening` | ✅ | PIE/ASLR, NX, RELRO, stack-protector |
| `rea_inspect_native_initializers` | ✅ | Slots init/fini ELF o Mach-O |
| `rea_inspect_native_exports` | ✅ | Exports PE/ELF sin engine |
| `rea_inspect_dwarf_units` | ✅ | Unidades DWARF 2–5 |
| `rea_identify_native_toolchain` | ✅ | Detecta Nim/Zig/GHC/OCaml/D/Fortran |
| `rea_inspect_binary_layout` | ⚠ | Declara requisitos Linux x64 en la descripción |
| `rea_inspect_byte_entropy` | ✅ | Entropía de Shannon del fichero |
| `rea_inspect_file_strings` | ✅ | **Verificado**: 1305 strings en `game.gb` |
| `rea_inspect_apple_ips` | ✅ | Crash reports .ips de Apple |
| `rea_inspect_devicetree` | ✅ | Blob FDT v16/v17+ |
| `rea_inspect_esp_nvs` | ✅ | Partición NVS de ESP-IDF |
| `rea_inspect_kernel_module` | ✅ | Módulo ELF ET_REL de kernel Linux |
| `rea_inspect_kernel_build_config` | ✅ | Banner/config embebida del kernel |
| `rea_inspect_labview_artifact` | ✅ | Contenedor RSRC de LabVIEW |
| `rea_inspect_keyed_archive` | ✅ | NSKeyedArchiver plist |
| `rea_decode_interface_builder` | ✅ | Storyboard/nib compilados |
| `rea_inspect_desktop_application` | ✅ | Candidatos de runtime en directorio de app |
| `rea_inspect_go_binary` | ✅ | Módulos/build settings de Go |
| `rea_inspect_rust_binary` | ✅ | Dependencias cargo-auditable |
| `rea_inspect_uniffi_library` | ✅ | Interfaz UniFFI desde exports PE/ELF |
| `rea_inspect_python_pyc` | ✅ | Cabeceras/code objects CPython 3.7–3.15 |
| `rea_inspect_model_artifact` | ✅ | GGUF/safetensors/torch.save sin cargar pesos |
| `rea_inspect_gpu_code_objects` | ✅ | CUDA/HIP fatbins, CUBIN, PTX |
| `rea_inspect_evm_interface` | ✅ | Bytecode EVM vía WASM embebido (evmole) |
| `rea_inspect_il2cpp_metadata` | ✅ | Metadatos Unity IL2CPP 24/27/29/31/39 |
| `rea_inspect_deb_package` | ✅ | Paquete Debian sin instalar |
| `rea_inspect_nuget_nupkg` | ✅ | Paquete NuGet sin restore |
| `rea_inspect_python_wheel` | ✅ | Wheel .whl sin instalar |
| `rea_inspect_vsix_package` | ✅ | Extensión VS Code sin instalar |
| `rea_inspect_baml` | ✅ | BAML compilado de WPF |
| `rea_inspect_oci_image_layout` | ✅ | Layout OCI de imágenes |
| `rea_inspect_erlang_beam` | ✅ | Archivo BEAM IFF |
| `rea_inspect_v8_code_cache` | ✅ | bytenode .jsc / V8 code cache |
| `rea_inspect_maven_gradle_metadata` | ✅ | pom.xml / .module estáticos |
| `rea_inspect_managed_artifact` | ✅ | Identidad PE/CLI + inventarios .NET |
| `rea_inspect_managed_members` | ✅ | Tipos/miembros/CIL de assemblies .NET |
| `rea_inspect_managed_native_boundaries` | ✅ | P/Invoke / ModuleRef de .NET |
| `rea_inventory_managed_features` | ✅ | Enums/features de un assembly .NET |
| `rea_compare_managed_members` | ✅ | Compara dos inventarios .NET autenticados |
| `rea_verify_managed_native_boundaries` | ✅ | Verifica P/Invoke contra exports nativos |
| `rea_import_managed_reconstruction` | ✅ | Importa reconstrucción de decompilador |
| `rea_project_managed_application_graph` | ✅ | Grafo de aplicación .NET |
| `rea_recover_protobuf_descriptors` | ✅ | FileDescriptorProtos embebidos |
| `rea_inspect_sqlite_database` | ✅ | Esquema de SQLite + WAL sin modificar |
| `rea_inspect_evtx_archive` | ✅ | Windows Event Log .evtx offline |
| `rea_inspect_ntfs_journal` | ✅ | Registros USN + MMT pareado |
| `rea_inspect_playwright_trace` | ✅ | Trace ZIP de Playwright v10 |
| `rea_inspect_api_contract` | ✅ | OpenAPI 3.x / GraphQL SDL |
| `rea_inspect_artifact` | ✅ | Inventario de archivos/paquetes (artifact-graph) |
| `rea_extract_artifact` | ✅ | Extrae ficheros de un contenedor |
| `rea_audit_release_exposure` | ✅ | **Verificado** en `game.gb` (header + `game.map` expuesto) |
| `rea_inspect_firmware_architecture_candidates` | ✅ | Candidatos CPU/endianness de firmware crudo |
| `rea_inspect_firmware_vector_table` | ✅ | Vector tables ARM/RISC-V/AVR |
| `rea_inspect_firmware_mmio` | ✅ | Direcciones MMIO accedidas |
| `rea_inspect_uefi_firmware` | ✅ | Volúmenes PI/FFS de flash |
| `rea_extract_uefi_firmware` | ✅ | Extrae cuerpos FFS |
| `rea_inspect_uefi_nvram` | ✅ | Cadenas NVAR / VARIABLE_STORE |
| `rea_inspect_electron_fuses` | ✅ | Fuse bytes de Electron empaquetado |
| `rea_inspect_asset_catalog` | ⚠ | Usa `assetutil` (macOS); parseo local no verificado |

## 7. Tools que exigen herramientas externas ausentes — ❌ (14)

| Tool | Estado | Requisito ausente |
|---|---|---|
| `rea_inspect_wasm_artifact` | ❌ | WABT ≥1.0.42 <1.1.0 |
| `rea_compare_wasm_interfaces` | ❌ | WABT (vía `inspect_wasm_artifact`) |
| `rea_inspect_yara_matches` | ❌ | Binario `yara`/`yr` |
| `rea_inspect_packet_capture` | ❌ | tshark 4.x/5.x |
| `rea_inspect_packet_fields` | ❌ | tshark |
| `rea_inspect_pcap_capture` | ❌ | tshark + capinfos |
| `rea_inspect_pcap_client` | ❌ | tshark + capinfos |
| `rea_inspect_signal_decoders` | ❌ | `sigrok-cli` |
| `rea_decode_signal_recording` | ❌ | `sigrok-cli` |
| `rea_inspect_firmware_regions` | ❌ | Binwalk 3.1.x |
| `rea_extract_firmware` | ❌ | Unblob 26.x |
| `rea_inspect_with_objdump` | ❌ | `objdump` no está en PATH |
| `rea_inspect_recorded_crash` | ❌ | pwntools (Python) no instalado |
| `rea_inspect_signature` | ❌ | `codesign` (solo macOS) |

## 8. Android estático (DEX/APK sin dispositivo) — ✅ (9)

Todos parsean el APK/DEX localmente sin adb ni ejecución:

`rea_inspect_android_package`, `rea_search_android_classes`, `rea_inspect_android_class`,
`rea_inspect_android_method`, `rea_trace_android_references`, `rea_inspect_android_jni_bindings`,
`rea_inspect_apk_signature`, `rea_identify_flutter_build`, `rea_inspect_dart_aot`

## 9. Android dinámico (ADB) + apktool/JADX + JEB — ❌ (30)

Sin `adb`/Android SDK, sin apktool/Java y sin cliente JEB:

**ADB (24)**: `rea_inspect_adb_client`, `rea_list_adb_devices`, `rea_inspect_adb_device`,
`rea_list_adb_packages`, `rea_pull_adb_package`, `rea_read_adb_logcat`, `rea_inspect_adb_package`,
`rea_pull_adb_file`, `rea_push_adb_file`, `rea_capture_adb_screen`, `rea_list_adb_processes`,
`rea_list_adb_directory`, `rea_list_adb_features`, `rea_list_adb_services`,
`rea_inspect_adb_display`, `rea_inspect_adb_window`, `rea_read_adb_setting`,
`rea_collect_adb_bugreport`, `rea_resolve_adb_packages`, `rea_install_adb_package`,
`rea_uninstall_adb_package`, `rea_start_adb_app`, `rea_start_adb_activity`, `rea_stop_adb_app`

**apktool (2)**: `rea_inspect_apktool_client`, `rea_decode_android_resources`

**JEB (4)**: `rea_inspect_jeb_client`, `rea_open_jeb_project`, `rea_list_jeb_units`,
`rea_decompile_jeb_item`

## 10. Frida (instrumentación dinámica) — ❌ (9)

`rea_list_frida_devices`, `rea_list_frida_processes`, `rea_start_frida_session`,
`rea_load_frida_script`, `rea_resume_frida_session`, `rea_unload_frida_script`,
`rea_frida_session_status`, `rea_close_frida_session`, `rea_instrument_with_frida`

## 11. Depuradores GDB / Rizin / Cutter — ❌ (11)

`rea_start_gdb_session`, `rea_gdb_console`, `rea_gdb_session_status`, `rea_close_gdb_session`,
`rea_start_rizin_debug_session`, `rea_rizin_debug_command`, `rea_rizin_debug_session_status`,
`rea_close_rizin_debug_session`, `rea_execute_rizin_command`, `rea_list_cutter_sessions`,
`rea_cutter_command`

## 12. Web / CDP / Electron dinámico — ⚠ (15)

Funcionan **si** hay un endpoint CDP/Inspector loopback activo (el MCP `chrome-devtools` de
esta sesión usa `--autoConnect`, lo que sugiere Chrome con puerto de depuración, pero **no
verificado para REA**):

`rea_list_browser_targets`, `rea_inspect_web_page`, `rea_analyze_web_bundle`,
`rea_observe_web_session`, `rea_discover_webmcp_tools`, `rea_capture_web_screenshot`,
`rea_capture_browser_scenario`, `rea_observe_web_execution`, `rea_inspect_web_event_listeners`,
`rea_list_electron_targets`, `rea_inspect_electron_page`, `rea_capture_electron_scenario`,
`rea_list_javascript_runtime_targets`, `rea_observe_javascript_runtime`,
`rea_reconcile_javascript_runtime`

## 13. JavaScript/web estático, comparación y proyecciones (30: 12✅ / 18⚠)

**✅ (12)** — funcionan sobre ficheros locales o evidencia ya generada:

| Tool | Estado |
|---|---|
| `rea_analyze_javascript_application` | ✅ Grafo estático de ASAR/JS local |
| `rea_inspect_web_network_capture` | ✅ HAR/mitmproxy/qlog locales |
| `rea_compare_web_screenshots` | ✅ PNG locales con métricas de píxeles |
| `rea_project_android_application_graph` | ✅ |
| `rea_project_apple_application_graph` | ✅ |
| `rea_project_harmony_application_graph` | ✅ |
| `rea_build_reconstruction_obligation_ledger` | ✅ |
| `rea_evaluate_reconstruction_coverage` | ✅ |
| `rea_verify_reconstruction` | ✅ |
| `rea_compare_artifacts` | ✅ |
| `rea_cluster_artifacts` | ✅ |
| `rea_compare_bundles` | ✅ |

**⚠ (18)** — requieren evidencia/capturas previas en la sesión o un grafo ya autenticado:

`rea_find_changed_behavior`, `rea_compare_web_captures`, `rea_compare_application_versions`,
`rea_compare_static_and_observed_endpoints`, `rea_compare_source_to_bundle`,
`rea_compare_javascript_export_shapes`, `rea_trace_application_feature`,
`rea_trace_javascript_semantics`, `rea_trace_web_source_location`,
`rea_trace_web_module_imports`, `rea_export_web_scripts`, `rea_export_environment_bundle`,
`rea_recover_javascript_sources`, `rea_correlate_static_and_runtime`,
`rea_capture_process_scenario`, `rea_compare_process_captures`,
`rea_get_navigation_context`, `rea_inspect_address_context`

## 14. agentenv / build computer (Docker) — ⚠ (10)

Docker Desktop está instalado; faltan las imágenes/variables `REA_AGENT_ENV_*` (sin probar):

`rea_start_build_computer`, `rea_act_on_build_computer`, `rea_start_build_capture`,
`rea_mark_build_checkpoint`, `rea_stop_build_capture`, `rea_export_build_environment`,
`rea_check_build_task`, `rea_record_build_consent`, `rea_close_build_computer`,
`rea_measure_build_task`

---

## Limitación para ROMs de Game Boy (`.gb`)

Verificado en práctica (2026-12-20, doc `AGENTS_PROJECT_AI_TOOLS_INSTALL.md` §6):

- `rea_open_binary` **abre** la ROM (`kind: archive`, `format: game-boy-rom`), pero los
  **4 providers rechazan** el destino (`target_kind: archive`) y el enum `architecture`
  (`6502, 8051, x86, x86_64, arm, arm64, m68k`) **no incluye SM83/Game Boy**.
- **Conclusión: REA 7.x no desensambla ROMs `.gb`** — ni instalando Ghidra (el rechazo es
  del tipo de destino, no solo de disponibilidad).
- **Sí sirve** de REA para `.gb`: `rea_audit_release_exposure` (cabecera de cartucho
  0x100–0x150, checksums, detección de `game.map` hermano) y `rea_inspect_file_strings`.
- Para desensamblado SM83 usar las tools del MCP propio **`gbs_*`**
  (`gbs_gbs_rom_header`, `gbs_gbs_rom_symbols`, `gbs_gbs_disasm`) — no de REA.

## Método de verificación

1. **Catálogo**: tools `rea_*` expuestas por el servidor MCP conectado en esta sesión (288).
2. **Ghidra/Java/providers**: búsqueda de binarios y directorios en `C:\`, `G:\` y PATH
   (`ghidra`, `analyzeHeadless`, `java`, `tshark`, `yara`, `adb`, `frida`, `gdb`, `rizin`,
   `objdump`, `binwalk`, `sigrok-cli`, `wasm2wat`… → todos ausentes; `python` 3.12, `docker`
   y `node` presentes).
3. **Settings live**: llamada real `rea_inspect_analysis_settings` (41 settings; providers
   ghidra/hopper/jadx/yara/gdb/kuna/jeb/tshark/wabt/pwntools… referenciados pero no
   configurados).
4. **Historial de la instalación**: `AI\AGENTS_PROJECT_AI_TOOLS_INSTALL.md` §3.3 (clon de
   referencia), §3.4 (registro MCP), §6 (288 tools, handshake 7.2.0, verificación de
   `native-ui`/`rea-artifact-graph`, intento de descompilación de `game.gb`).

