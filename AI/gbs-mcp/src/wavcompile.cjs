#!/usr/bin/env node
// Valida un .wav con el compilador REAL del fork (compileWav.ts) usando el
// ts-node + tsconfig-paths de AI/tools/gb-studio. Cero dependencias propias.
// Uso: node src/wavcompile.cjs <file.wav>
// Sale 0 con "WAV OK" si compileWav produce output no vacío sin excepción.
"use strict";

const path = require("node:path");
const fs = require("node:fs");

const forkRoot = path.join(__dirname, "..", "..", "tools", "gb-studio");
const tsNode = path.join(forkRoot, "node_modules", "ts-node");
const tsconfigPaths = path.join(forkRoot, "node_modules", "tsconfig-paths");
const compileWavPath = path.join(forkRoot, "src", "lib", "compiler", "sounds", "compileWav.ts");

for (const p of [tsNode, tsconfigPaths, compileWavPath]) {
  if (!fs.existsSync(p)) {
    console.error(`WAV FAIL: falta componente del fork: ${p}`);
    process.exit(1);
  }
}

require(tsNode).register({
  project: path.join(forkRoot, "tsconfig.json"),
  transpileOnly: true,
});
require(tsconfigPaths).register({ baseUrl: path.join(forkRoot, "src"), paths: {} });

const file = process.argv[2];
if (!file) {
  console.error("uso: node src/wavcompile.cjs <file.wav>");
  process.exit(1);
}

const { compileWav } = require(compileWavPath);
compileWav(path.resolve(file), "c")
  .then((output) => {
    if (!output || !output.trim()) {
      console.error("WAV FAIL: output vacío");
      process.exit(2);
    }
    console.log(`WAV OK: ${output.length} bytes de salida`);
  })
  .catch((e) => {
    console.error(`WAV FAIL: ${e && e.message ? e.message : e}`);
    process.exit(1);
  });
