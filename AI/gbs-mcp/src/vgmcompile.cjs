#!/usr/bin/env node
// Valida un .vgm con el compilador REAL del repo (compileVGM.ts) usando el
// ts-node + tsconfig-paths de la raíz del repo. Cero dependencias propias.
// Uso: node src/vgmcompile.cjs <file.vgm>
// Sale 0 con "VGM OK" si el compilador produce output no vacío sin excepción.
"use strict";

const path = require("node:path");
const fs = require("node:fs");

const repoRoot = path.join(__dirname, "..", "..", "..");
const tsNode = path.join(repoRoot, "node_modules", "ts-node");
const tsconfigPaths = path.join(repoRoot, "node_modules", "tsconfig-paths");
const compileVgmPath = path.join(repoRoot, "src", "lib", "compiler", "sounds", "compileVGM.ts");

for (const p of [tsNode, tsconfigPaths, compileVgmPath]) {
  if (!fs.existsSync(p)) {
    console.error(`VGM FAIL: falta componente del repo: ${p}`);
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
  console.error("uso: node src/vgmcompile.cjs <file.vgm>");
  process.exit(1);
}

const { compileVGM } = require(compileVgmPath);
compileVGM(path.resolve(file), "c")
  .then(({ output, channelMuteMask }) => {
    if (!output || !output.trim()) {
      console.error("VGM FAIL: output vacío");
      process.exit(2);
    }
    console.log(`VGM OK: ${output.length} bytes de salida · channelMuteMask=${channelMuteMask}`);
  })
  .catch((e) => {
    console.error(`VGM FAIL: ${e && e.message ? e.message : e}`);
    process.exit(1);
  });
