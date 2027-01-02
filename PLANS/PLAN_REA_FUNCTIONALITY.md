# REA — Capabilities and status of the tools on this machine

> **Scope**: the `rea` MCP server (npm package `rea-agents@7`, handshake
> `serverInfo 7.2.0`) registered in
> `G:\descargas\GB Studio-win32-x64\.mimocode\mimocode.json` →
> `cmd.exe /c "set PATH=G:\node-v24.24.0-win-x64;%PATH% && npx -y rea-agents@7 mcp"`.
> Reference source: `AI\tools\rea` (shallow clone of `coderfast/rea`, no `dist/`,
> **not run from there**). Total catalog of this session: **288 `rea_*` tools**.
> Verification date: **2026-12-28**.

## Legend

| Status | Meaning |
|---|---|
| ✅ | **Works** — verified on this machine, or pure parser with no external dependencies |
| ⚠ | **Conditioned** — requires an unverified condition (CDP endpoint, Docker images, prior evidence in the session…) |
| ❌ | **Does not work here** — the external tool, provider or platform is missing |

## Summary by category

| # | Category | Tools | ✅ | ⚠ | ❌ |
|---|---|---|---|---|---|
| 1 | Session, evidence, settings and guidance | 18 | 18 | 0 | 0 |
| 2 | GUI navigation/editing in disassembler (Hopper) | 20 | 0 | 0 | 20 |
| 3 | Deep native analysis (decompilation, xrefs, procedures) | 38 | 0 | 0 | 38 |
| 4 | Native UI and processes on Windows | 4 | 3 | 0 | 1 |
| 5 | Objective-C / Swift / handler tracing | 5 | 0 | 5 | 0 |
| 6 | Static inspection of binaries and packages (own parsers) | 75 | 73 | 2 | 0 |
| 7 | Tools requiring absent external tools | 14 | 0 | 0 | 14 |
| 8 | Static Android | 9 | 9 | 0 | 0 |
| 9 | Dynamic Android (ADB) + apktool/JADX + JEB | 30 | 0 | 0 | 30 |
| 10 | Frida (dynamic instrumentation) | 9 | 0 | 0 | 9 |
| 11 | GDB / Rizin / Cutter debuggers | 11 | 0 | 0 | 11 |
| 12 | Dynamic Web / CDP / Electron | 15 | 0 | 15 | 0 |
| 13 | Static JavaScript/web, comparison and projections | 30 | 12 | 18 | 0 |
| 14 | agentenv / build computer (Docker) | 10 | 0 | 10 | 0 |
| | **Total** | **288** | **115** | **50** | **123** |

## Status of Ghidra and the other decompiler providers

**Ghidra is NOT installed** — and moreover **there is no Java/JDK** on the system
(verified: no `C:\ghidra`, nothing in `Program Files`, no `analyzeHeadless` on PATH, no
`C:\Program Files\Java`, no Eclipse Adoptium, no JDKs on `G:\`). Installing Ghidra would
require installing a JVM first. That is why **the 58 tools of blocks 2 and 3 are ❌**.

| Provider | Status | Reason |
|---|---|---|
| **ghidra** | ❌ | Not installed + no Java; on win32 also no tested bridge |
| **hopper** | ❌ | Not installed; and REA marks it `unsupported_host` on win32 (macOS/Linux only) |
| **ida** | ❌ | Not installed (and requires a license) |
| **kuna** | ❌ | Linux/macOS/WSL2 only — incompatible with win32 |
| **jadx / apktool** | ❌ | Not installed |
| **jeb** | ❌ | JEB client not present |
| **adb** (dynamic Android) | ❌ | No Android SDK / `adb` on PATH nor device |
| **frida** | ❌ | `frida` not installed (neither pip nor npm) |
| **gdb** | ❌ | Not installed (and the gdb tools declare Linux) |
| **rizin / cutter** | ❌ | Not installed |
| **tshark / capinfos** | ❌ | Not installed |
| **yara** | ❌ | Not installed |
| **sigrok** (`sigrok-cli`) | ❌ | Not installed |
| **WABT** (`wasm2wat`…) | ❌ | Not installed (REA requires WABT 1.0.42–<1.1.0 supplied by the caller) |
| **binwalk / unblob** | ❌ | Not installed |
| **objdump** | ❌ | Not on PATH |
| **pwntools** (Python) | ❌ | Not installed in the system's Python 3.12 |
| **LLDB** (`observe_native_calls`) | ❌ | macOS/Linux; not available on win32 |
| **native-ui** (UI Automation/WIC) | ✅ | Working on Windows (verified in previous sessions) |
| **rea-artifact-graph** | ✅ | Working (ASAR inventory/expansion, keyed archives…) |
| **rea-javascript-application / rea-cdp-browser** | ⚠ | Own JS parsers OK; the CDP side needs an active loopback endpoint |
| **docker / agentenv** | ⚠ | Docker Desktop installed; `REA_AGENT_ENV_*` images untested |

## Prices and registration for the disassemblers (providers)

Sources: `hopperapp.com/webstore` (Spain store), `hex-rays.com/pricing` and REA's
documentation (`docs/getting-started/installation.md` §Ghidra), consulted on
2026-12-28. Ghidra (Apache 2.0) and Kuna (Apache 2.0) are free; only Hopper and IDA are
paid.

### Ghidra — free (open source)

| Item | Detail |
|---|---|
| **Price** | **$0 / €0** — NSA open source project licensed **Apache 2.0**; free download from `github.com/NationalSecurityAgency/ghidra` (or ghidra-sre.org) **with no registration or account** |
| **Version required by REA** | **Ghidra 12.x (>= 12.2)** — 12.1 is **not** accepted by the bridge (it lacks the 4-argument method of 12.2) |
| **Required JDK** | **Full 64-bit JDK** as declared by the installer itself (`application.java.min/max`); **Ghidra 12.2 declares JDK 25 or higher** (no maximum). Verified with JDK 25. Select via `JAVA_HOME` |
| **Native decompiler** | The host's native binary must exist in `Ghidra/Features/Decompiler/os/<platform>/` — official releases ship it for **Windows and Linux x64**; on Linux ARM64 it must be compiled |
| **Platforms with REA** | Linux x64/arm64, macOS x64/arm64 and **Windows x64 (experimental, read-only P0**, local NTFS/ReFS disks) |
| **Configuration** | `GHIDRA_INSTALL_DIR` variable pointing at the unpacked root (or autodetection); `rea doctor --provider ghidra` validates the installation |
| **On this machine** | ❌ **Not installed** — both Ghidra **and** the JDK are missing (no Java on the system). REA does **not** install it (*bring-your-own*: you must download and unpack it manually) |
| **Note** | On win32 REA's support is **experimental and read-only** (no database mutation); even installed, it **does not disassemble `.gb` ROMs** (see §Limitations) |

### radare2 / Rizin / Cutter — free (open source)

| Item | Detail |
|---|---|
| **Price** | **0** — [radare2](https://github.com/radareorg/radare2) (**LGPL-3.0**), **Rizin** (modern fork of radare2, `rizinorg/rizin`, LGPL-3.0) and **Cutter** (Rizin's official GUI, `rizinorg/cutter`, GPL-2.0). Download from GitHub **with no registration or account** |
| **Relation to REA** | REA does **not support radare2 as a provider**: its integration is with **Rizin** (`execute_rizin_command`, `start_rizin_debug_session`, `cutter_command`). If radare2 is on the PATH instead of rizin, the command **still runs**, but the Evidence names it `radare2` and adds a limitation (banner probe `-v` → `<tool> <version> @ <os>-<arch>-<bits>`) |
| **Requirements — one-shot command** (`execute_rizin_command`) | Binary on the `PATH` (Windows: `PATH` + `PATHEXT`) or selected with `REA_RIZIN_COMMAND`. Works on Windows. REA does **not** install or update it (bring-your-own) |
| **Requirements — debugging** (`start_rizin_debug_session`) | **Linux only** + explicit `inferior_tty` (target stdin/stdout/stderr directed to a TTY chosen by the caller, `dbg.exitkills=false`). **Not available on win32** |
| **Requirements — Cutter** (GUI bridge) | Bridge plugin `bridge/cutter/rea_bridge.py` (included in REA's npm package) copied to the `python` subdirectory of Cutter's plugins directory, and **restart Cutter**; the same `REA_CUTTER_BRIDGE_DIR` in REA and Cutter (default `%LOCALAPPDATA%\REA\CutterBridge` on Windows). Discovery via `list_cutter_sessions` |
| **Cutter version** | **2.4.1 loads the bridge correctly**; **2.5.0** has an upstream bug that rejects Python plugins at startup ([rizinorg/cutter#3659](https://github.com/rizinorg/cutter/issues/3659)) — use 2.4.1 or another build without that bug |
| **On this machine** | ❌ **radare2/Rizin and Cutter not installed** (see §11) — installing them is free and without registration, but **debugging would not work anyway** because that part requires Linux |

### Hopper — one-time payment (not a subscription)

| License | Price | Notes |
|---|---|---|
| Personal | **€99** | Tied to the person; installable on all your machines |
| Computer | **€129** (€116.10 from 2 units, €109.65 from 10, €103.20 from 15) | Tied to the machine; anyone with access can use it |
| Trial | **Free** | Free trial without buying; **no refunds** after purchase |

- Includes 1 year of updates. macOS/Linux only (**does not work on Windows**).
- **Registration**: there is no account/portal. Trying it requires nothing; purchase
  delivers a **license key** (person or machine) entered into the program; only billing
  data is requested at payment.

### IDA — annual subscription only (no perpetual licenses since 2024-09-30)

| Edition | Price | Contents |
|---|---|---|
| IDA Free | **$0** | x86-32/64 only; 2 **cloud** decompilers (require network + consent); Named license |
| IDA Home | **€365/year** | 70+ ISAs, 11 cloud decompilers; **non-commercial** only (hobby/study) |
| IDA Pro Essential | **from $1,099/year** | 2 cloud decompilers (same family) |
| IDA Pro Expert | **from $4,999/year** | 2/4/6 local decompilers |
| IDA Pro Ultimate | **from $8,599/year** | All local decompilers + Teams/Lumina |
| IDA Pro Headless | Contact sales | OEM/CI without GUI (idalib) |

- **Annual** subscriptions only (no monthly).
- **Registration**: **mandatory** — account at `my.hex-rays.com`; the *Named* license is
  activated with the **owner's email**, the *Computer* one against the device; the key is
  requested from the portal after purchase. **IDA Free also requires an account + email.**

### Summary

| | Paid | Registration to try | Registration to use the paid version |
|---|---|---|---|
| **Ghidra** | **0 (free)** | No — direct download without account | Not applicable (open source) |
| Kuna | 0 (free, Apache 2.0) | No — binary on GitHub | Not applicable (open source) |
| radare2 / Rizin / Cutter | 0 (free, LGPL/GPL) | No — download on GitHub | Not applicable (open source) |
| Hopper | €99–129 one-time | No (free trial) | No: license key on purchase |
| IDA Free | $0 | **Yes** (Hex-Rays account) | — |
| IDA Home | €365/year | No | **Yes** (account + email activation) |
| IDA Pro | $1,099–8,599/year | No | **Yes** (account + activation) |

For this environment (Windows, no budget): **Ghidra + JDK 25** is the complete free
option (not installed yet) and **IDA Free** the free IDA alternative (cloud decompiler,
x86 only). Hopper does not apply on Windows.

## 1. Session, evidence, settings and guidance — ✅ (18)

| Tool | Status | Note |
|---|---|---|
| `rea_inspect_analysis_settings` | ✅ | Verified in this session (41 runtime settings) |
| `rea_update_analysis_settings` | ✅ | Edits budgets/limits at runtime |
| `rea_inspect_analysis_view` | ✅ | Reads retained evidence without re-analyzing |
| `rea_binary_session` | ✅ | State of the current session/target |
| `rea_open_binary` | ✅ | Verified: opens `game.gb` (`format: game-boy-rom`) |
| `rea_close_binary` | ✅ | Frees the engine keeping evidence |
| `rea_reset_investigation` | ✅ | Discards evidence and unknowns |
| `rea_open_bundle_resources` | ✅ | Opens .app/ASAR bundles read-only |
| `rea_export_evidence_bundle` | ✅ | Exports evidence JSON bundle |
| `rea_import_evidence_bundle` | ✅ | Imports and validates bundle |
| `rea_get_evidence_bundle` | ✅ | Reads retained evidence by ID |
| `rea_list_unknowns` | ✅ | Lists tracked residual questions |
| `rea_record_unknown` | ✅ | Creates an unknown with mutation evidence |
| `rea_update_unknown` | ✅ | Status review with expected_revision |
| `rea_verify_unknown_resolution` | ✅ | Verifies resolution of an unknown |
| `rea_search_guidance` | ✅ | Searches REA's installed guidance |
| `rea_guided_workflows` | ✅ | Lists/renders guided workflows |
| `rea_read_guidance_section` | ✅ | Reads a guidance section |

## 2. GUI navigation/editing in disassembler (Hopper) — ❌ (20)

All of them require an active analysis provider (Hopper: not installed and
`unsupported_host` on win32; Ghidra/IDA: not installed).

`rea_address_name`, `rea_comment`, `rea_current_address`, `rea_current_document`,
`rea_current_procedure`, `rea_goto_address`, `rea_inline_comment`, `rea_list_bookmarks`,
`rea_list_documents`, `rea_list_names`, `rea_list_segments`, `rea_next_address`,
`rea_prev_address`, `rea_set_address_name`, `rea_set_addresses_names`, `rea_set_bookmark`,
`rea_set_comment`, `rea_set_inline_comment`, `rea_unset_bookmark`, `rea_xrefs`

## 3. Deep native analysis: procedures, decompilation, xrefs — ❌ (38)

They require Ghidra / Hopper / IDA / Kuna. **None of those providers is available on
this machine** (see the provider table). Even installing Ghidra, the block would not
serve for `.gb` ROMs (see §Limitations).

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

## 4. Native UI and processes on Windows (4)

| Tool | Status | Note |
|---|---|---|
| `rea_observe_native_ui` | ✅ | `native-ui` provider working (UI Automation/WIC) |
| `rea_capture_native_ui_scenario` | ✅ | Click/scroll/keyboard on a native Windows window |
| `rea_sample_windows_process` | ✅ | Read-only process sampling by PID (active PE) |
| `rea_observe_native_calls` | ❌ | Requires LLDB (macOS/Linux) |

## 5. Objective-C / Swift / handler tracing — ⚠ (5)

Static Mach-O parsing without provider; **not verified on win32** (the usual target
binaries here are PE, not Mach-O):

`rea_get_objc_classes`, `rea_get_objc_protocols`, `rea_analyze_swift_types`,
`rea_demangle_swift`, `rea_trace_native_ui_action`

## 6. Static inspection of binaries and packages — own parsers (75: 73✅ / 2⚠)

No external dependencies (everything in Node/embedded WASM), except the two marked ⚠.

| Tool | Status | Note |
|---|---|---|
| `rea_inspect_macho` | ✅ | Static Mach-O parsing (any host) |
| `rea_inspect_plist` | ✅ | Info.plist / bundle resources |
| `rea_list_architectures` | ✅ | thin/universal slices |
| `rea_inspect_macho_function_starts` | ✅ | LC_FUNCTION_STARTS + data-in-code |
| `rea_trace_dylib_resolution` | ✅ | Static dylib resolution (dyld) |
| `rea_inspect_pe_load_config` | ✅ | TLS callbacks + load config PE32/PE32+ |
| `rea_inspect_pe_overlay` | ✅ | Overlay after the PE image |
| `rea_inspect_pe_unwind_ranges` | ✅ | x64 exception directory (.pdata) |
| `rea_inspect_pe_certificates` | ✅ | WIN_CERTIFICATE signature directory |
| `rea_inspect_pe_imports` | ✅ | Standard and delay-load imports |
| `rea_inspect_pe_resources` | ✅ | PE resource tree |
| `rea_inspect_windows_shortcut` | ✅ | Shell Link .lnk without resolving the target |
| `rea_inspect_elf_notes` | ✅ | PT_NOTE / SHT_NOTE ELF32/64 |
| `rea_inspect_elf_debug_link` | ✅ | Link to a separate debug file |
| `rea_inspect_elf_unwind_ranges` | ✅ | .eh_frame / .eh_frame_hdr |
| `rea_inspect_elf_dependencies` | ✅ | Dynamic dependencies without running |
| `rea_inspect_binary_hardening` | ✅ | PIE/ASLR, NX, RELRO, stack-protector |
| `rea_inspect_native_initializers` | ✅ | init/fini slots ELF or Mach-O |
| `rea_inspect_native_exports` | ✅ | PE/ELF exports without engine |
| `rea_inspect_dwarf_units` | ✅ | DWARF 2–5 units |
| `rea_identify_native_toolchain` | ✅ | Detects Nim/Zig/GHC/OCaml/D/Fortran |
| `rea_inspect_binary_layout` | ⚠ | Declares Linux x64 requirements in its description |
| `rea_inspect_byte_entropy` | ✅ | Shannon entropy of the file |
| `rea_inspect_file_strings` | ✅ | **Verified**: 1305 strings in `game.gb` |
| `rea_inspect_apple_ips` | ✅ | Apple .ips crash reports |
| `rea_inspect_devicetree` | ✅ | FDT v16/v17+ blob |
| `rea_inspect_esp_nvs` | ✅ | ESP-IDF NVS partition |
| `rea_inspect_kernel_module` | ✅ | Linux kernel ELF ET_REL module |
| `rea_inspect_kernel_build_config` | ✅ | Embedded kernel banner/config |
| `rea_inspect_labview_artifact` | ✅ | LabVIEW RSRC container |
| `rea_inspect_keyed_archive` | ✅ | NSKeyedArchiver plist |
| `rea_decode_interface_builder` | ✅ | Compiled storyboard/nib |
| `rea_inspect_desktop_application` | ✅ | Runtime candidates in app directory |
| `rea_inspect_go_binary` | ✅ | Go modules/build settings |
| `rea_inspect_rust_binary` | ✅ | cargo-auditable dependencies |
| `rea_inspect_uniffi_library` | ✅ | UniFFI interface from PE/ELF exports |
| `rea_inspect_python_pyc` | ✅ | CPython 3.7–3.15 headers/code objects |
| `rea_inspect_model_artifact` | ✅ | GGUF/safetensors/torch.save without loading weights |
| `rea_inspect_gpu_code_objects` | ✅ | CUDA/HIP fatbins, CUBIN, PTX |
| `rea_inspect_evm_interface` | ✅ | EVM bytecode via embedded WASM (evmole) |
| `rea_inspect_il2cpp_metadata` | ✅ | Unity IL2CPP 24/27/29/31/39 metadata |
| `rea_inspect_deb_package` | ✅ | Debian package without installing |
| `rea_inspect_nuget_nupkg` | ✅ | NuGet package without restore |
| `rea_inspect_python_wheel` | ✅ | .whl wheel without installing |
| `rea_inspect_vsix_package` | ✅ | VS Code extension without installing |
| `rea_inspect_baml` | ✅ | Compiled WPF BAML |
| `rea_inspect_oci_image_layout` | ✅ | OCI image layout |
| `rea_inspect_erlang_beam` | ✅ | BEAM IFF archive |
| `rea_inspect_v8_code_cache` | ✅ | bytenode .jsc / V8 code cache |
| `rea_inspect_maven_gradle_metadata` | ✅ | Static pom.xml / .module |
| `rea_inspect_managed_artifact` | ✅ | PE/CLI identity + .NET inventories |
| `rea_inspect_managed_members` | ✅ | .NET assembly types/members/CIL |
| `rea_inspect_managed_native_boundaries` | ✅ | .NET P/Invoke / ModuleRef |
| `rea_inventory_managed_features` | ✅ | Enums/features of a .NET assembly |
| `rea_compare_managed_members` | ✅ | Compares two authenticated .NET inventories |
| `rea_verify_managed_native_boundaries` | ✅ | Verifies P/Invoke against native exports |
| `rea_import_managed_reconstruction` | ✅ | Imports decompiler reconstruction |
| `rea_project_managed_application_graph` | ✅ | .NET application graph |
| `rea_recover_protobuf_descriptors` | ✅ | Embedded FileDescriptorProtos |
| `rea_inspect_sqlite_database` | ✅ | SQLite schema + WAL without modifying |
| `rea_inspect_evtx_archive` | ✅ | Offline Windows Event Log .evtx |
| `rea_inspect_ntfs_journal` | ✅ | USN + paired MMT records |
| `rea_inspect_playwright_trace` | ✅ | Playwright v10 trace ZIP |
| `rea_inspect_api_contract` | ✅ | OpenAPI 3.x / GraphQL SDL |
| `rea_inspect_artifact` | ✅ | File/package inventory (artifact-graph) |
| `rea_extract_artifact` | ✅ | Extracts files from a container |
| `rea_audit_release_exposure` | ✅ | **Verified** on `game.gb` (header + exposed `game.map`) |
| `rea_inspect_firmware_architecture_candidates` | ✅ | Raw firmware CPU/endianness candidates |
| `rea_inspect_firmware_vector_table` | ✅ | ARM/RISC-V/AVR vector tables |
| `rea_inspect_firmware_mmio` | ✅ | Accessed MMIO addresses |
| `rea_inspect_uefi_firmware` | ✅ | PI/FFS flash volumes |
| `rea_extract_uefi_firmware` | ✅ | Extracts FFS bodies |
| `rea_inspect_uefi_nvram` | ✅ | NVAR / VARIABLE_STORE strings |
| `rea_inspect_electron_fuses` | ✅ | Fuse bytes of a packaged Electron app |
| `rea_inspect_asset_catalog` | ⚠ | Uses `assetutil` (macOS); local parsing unverified |

## 7. Tools requiring absent external tools — ❌ (14)

| Tool | Status | Missing requirement |
|---|---|---|
| `rea_inspect_wasm_artifact` | ❌ | WABT ≥1.0.42 <1.1.0 |
| `rea_compare_wasm_interfaces` | ❌ | WABT (via `inspect_wasm_artifact`) |
| `rea_inspect_yara_matches` | ❌ | `yara`/`yr` binary |
| `rea_inspect_packet_capture` | ❌ | tshark 4.x/5.x |
| `rea_inspect_packet_fields` | ❌ | tshark |
| `rea_inspect_pcap_capture` | ❌ | tshark + capinfos |
| `rea_inspect_pcap_client` | ❌ | tshark + capinfos |
| `rea_inspect_signal_decoders` | ❌ | `sigrok-cli` |
| `rea_decode_signal_recording` | ❌ | `sigrok-cli` |
| `rea_inspect_firmware_regions` | ❌ | Binwalk 3.1.x |
| `rea_extract_firmware` | ❌ | Unblob 26.x |
| `rea_inspect_with_objdump` | ❌ | `objdump` not on PATH |
| `rea_inspect_recorded_crash` | ❌ | pwntools (Python) not installed |
| `rea_inspect_signature` | ❌ | `codesign` (macOS only) |

## 8. Static Android (DEX/APK without device) — ✅ (9)

All parse the APK/DEX locally without adb nor execution:

`rea_inspect_android_package`, `rea_search_android_classes`, `rea_inspect_android_class`,
`rea_inspect_android_method`, `rea_trace_android_references`, `rea_inspect_android_jni_bindings`,
`rea_inspect_apk_signature`, `rea_identify_flutter_build`, `rea_inspect_dart_aot`

## 9. Dynamic Android (ADB) + apktool/JADX + JEB — ❌ (30)

No `adb`/Android SDK, no apktool/Java and no JEB client:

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

## 10. Frida (dynamic instrumentation) — ❌ (9)

`rea_list_frida_devices`, `rea_list_frida_processes`, `rea_start_frida_session`,
`rea_load_frida_script`, `rea_resume_frida_session`, `rea_unload_frida_script`,
`rea_frida_session_status`, `rea_close_frida_session`, `rea_instrument_with_frida`

## 11. GDB / Rizin / Cutter debuggers — ❌ (11)

`rea_start_gdb_session`, `rea_gdb_console`, `rea_gdb_session_status`, `rea_close_gdb_session`,
`rea_start_rizin_debug_session`, `rea_rizin_debug_command`, `rea_rizin_debug_session_status`,
`rea_close_rizin_debug_session`, `rea_execute_rizin_command`, `rea_list_cutter_sessions`,
`rea_cutter_command`

## 12. Dynamic Web / CDP / Electron — ⚠ (15)

They work **if** there is an active loopback CDP/Inspector endpoint (this session's
`chrome-devtools` MCP uses `--autoConnect`, which suggests Chrome with a debug port, but
**not verified for REA**):

`rea_list_browser_targets`, `rea_inspect_web_page`, `rea_analyze_web_bundle`,
`rea_observe_web_session`, `rea_discover_webmcp_tools`, `rea_capture_web_screenshot`,
`rea_capture_browser_scenario`, `rea_observe_web_execution`, `rea_inspect_web_event_listeners`,
`rea_list_electron_targets`, `rea_inspect_electron_page`, `rea_capture_electron_scenario`,
`rea_list_javascript_runtime_targets`, `rea_observe_javascript_runtime`,
`rea_reconcile_javascript_runtime`

## 13. Static JavaScript/web, comparison and projections (30: 12✅ / 18⚠)

**✅ (12)** — they work on local files or already-generated evidence:

| Tool | Status |
|---|---|
| `rea_analyze_javascript_application` | ✅ Static graph of local ASAR/JS |
| `rea_inspect_web_network_capture` | ✅ Local HAR/mitmproxy/qlog |
| `rea_compare_web_screenshots` | ✅ Local PNGs with pixel metrics |
| `rea_project_android_application_graph` | ✅ |
| `rea_project_apple_application_graph` | ✅ |
| `rea_project_harmony_application_graph` | ✅ |
| `rea_build_reconstruction_obligation_ledger` | ✅ |
| `rea_evaluate_reconstruction_coverage` | ✅ |
| `rea_verify_reconstruction` | ✅ |
| `rea_compare_artifacts` | ✅ |
| `rea_cluster_artifacts` | ✅ |
| `rea_compare_bundles` | ✅ |

**⚠ (18)** — they require prior evidence/screenshots in the session or an already
authenticated graph:

`rea_find_changed_behavior`, `rea_compare_web_captures`, `rea_compare_application_versions`,
`rea_compare_static_and_observed_endpoints`, `rea_compare_source_to_bundle`,
`rea_compare_javascript_export_shapes`, `rea_trace_application_feature`,
`rea_trace_javascript_semantics`, `rea_trace_web_source_location`,
`rea_trace_web_module_imports`, `rea_export_web_scripts`, `rea_export_environment_bundle`,
`rea_recover_javascript_sources`, `rea_correlate_static_and_runtime`,
`rea_capture_process_scenario`, `rea_compare_process_captures`,
`rea_get_navigation_context`, `rea_inspect_address_context`

## 14. agentenv / build computer (Docker) — ⚠ (10)

Docker Desktop is installed; the `REA_AGENT_ENV_*` images/variables are missing
(untested):

`rea_start_build_computer`, `rea_act_on_build_computer`, `rea_start_build_capture`,
`rea_mark_build_checkpoint`, `rea_stop_build_capture`, `rea_export_build_environment`,
`rea_check_build_task`, `rea_record_build_consent`, `rea_close_build_computer`,
`rea_measure_build_task`

---

## Limitation for Game Boy ROMs (`.gb`)

Verified in practice (2026-12-20, doc `AGENTS_PROJECT_AI_TOOLS_INSTALL.md` §6):

- `rea_open_binary` **opens** the ROM (`kind: archive`, `format: game-boy-rom`), but the
  **4 providers reject** the target (`target_kind: archive`) and the `architecture` enum
  (`6502, 8051, x86, x86_64, arm, arm64, m68k`) **does not include SM83/Game Boy**.
- **Conclusion: REA 7.x does not disassemble `.gb` ROMs** — not even installing Ghidra
  (the rejection is of the target type, not only of availability).
- What REA **is** good for on `.gb`: `rea_audit_release_exposure` (cartridge header
  0x100–0x150, checksums, sibling `game.map` detection) and `rea_inspect_file_strings`.
- For SM83 disassembly use the tools of the own **`gbs_*`** MCP
  (`gbs_gbs_rom_header`, `gbs_gbs_rom_symbols`, `gbs_gbs_disasm`) — not REA's.

## Verification method

1. **Catalog**: `rea_*` tools exposed by the MCP server connected in this session (288).
2. **Ghidra/Java/providers**: search for binaries and directories on `C:\`, `G:\` and PATH
   (`ghidra`, `analyzeHeadless`, `java`, `tshark`, `yara`, `adb`, `frida`, `gdb`, `rizin`,
   `objdump`, `binwalk`, `sigrok-cli`, `wasm2wat`… → all absent; `python` 3.12, `docker`
   and `node` present).
3. **Live settings**: real call to `rea_inspect_analysis_settings` (41 settings;
   providers ghidra/hopper/jadx/yara/gdb/kuna/jeb/tshark/wabt/pwntools… referenced but not
   configured).
4. **Installation history**: `AGENTS_PROJECT_AI_TOOLS_INSTALL.md` (repo root) §3.3 (reference
   clone), §3.4 (MCP registration), §6 (288 tools, handshake 7.2.0, verification of
   `native-ui`/`rea-artifact-graph`, `game.gb` decompilation attempt).
