#!/usr/bin/env node
// Valida un .wav con el compilador REAL del repo (compileWav.ts) usando el
// ts-node + tsconfig-paths de la raíz del repo. Cero dependencias propias.
// Uso: node src/wavcompile.cjs <file.wav>
// Sale 0 con "WAV OK" si compileWav produce output no vacío sin excepción.
"use strict";

const path = require("node:path");
const fs = require("node:fs");

const repoRoot = path.join(__dirname, "..", "..", "..");
const tsNode = path.join(repoRoot, "node_modules", "ts-node");
const tsconfigPaths = path.join(repoRoot, "node_modules", "tsconfig-paths");
const compileWavPath = path.join(repoRoot, "src", "lib", "compiler", "sounds", "compileWav.ts");

for (const p of [tsNode, tsconfigPaths, compileWavPath]) {
  if (!fs.existsSync(p)) {
    console.error(`WAV FAIL: falta componente del repo: ${p}`);
    process.exit(1);
  }
}

require(tsNode).register({
  project: path.join(repoRoot, "tsconfig.json"),
  transpileOnly: true,
  // El tsconfig raíz declara module ESNext (bundler); para require() hace falta CJS.
  compilerOptions: {
    module: "commonjs",
    moduleResolution: "node",
    ignoreDeprecations: "6.0",
  },
});
require(tsconfigPaths).register({ baseUrl: path.join(repoRoot, "src"), paths: {} });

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
