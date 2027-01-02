// Creación de proyecto nuevo (W5): copia una plantilla OFICIAL de appData/templates/<t>
// y sustituye los placeholders de project.gbsproj — el mismo flujo que usa el diálogo
// «New Project» del programa — y revalida con la capa A.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { validateProject } from "./validate.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, "..", "..", "..");
const TEMPLATES_ROOT = path.join(REPO_ROOT, "appData", "templates");

export function listTemplates() {
  if (!fs.existsSync(TEMPLATES_ROOT)) return [];
  return fs.readdirSync(TEMPLATES_ROOT, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name);
}

export function createProject({ template = "blank", outputDir, name, author = "MiMoCode", overwrite = false, withScene = true } = {}) {
  if (!outputDir) throw new Error("create_project: outputDir requerido");
  const tpl = path.join(TEMPLATES_ROOT, template);
  if (!fs.existsSync(path.join(tpl, "project.gbsproj"))) {
    throw new Error(`create_project: plantilla desconocida "${template}" (disponibles: ${listTemplates().join(", ") || "ninguna"})`);
  }
  const dest = path.resolve(outputDir);
  if (fs.existsSync(dest)) {
    if (!overwrite) throw new Error(`create_project: ${dest} ya existe (overwrite:true para regenerarlo)`);
    fs.rmSync(dest, { recursive: true, force: true });
  }
  fs.cpSync(tpl, dest, { recursive: true });

  // Placeholders del template (project.gbsproj: ___PROJECT_NAME___ / ___AUTHOR___)
  const projectName = name || path.basename(dest);
  const gbsproj = path.join(dest, "project.gbsproj");
  const before = fs.readFileSync(gbsproj, "utf8");
  const after = before
    .split("___PROJECT_NAME___").join(projectName)
    .split("___AUTHOR___").join(author);
  if (after !== before) fs.writeFileSync(gbsproj, after, "utf8");

  // Escena mínima (con withScene): sin escenas el build falla con «No scenes are
  // included in your project» (igual que la app real antes de crear la primera).
  let sceneInfo = null;
  if (withScene) {
    const bgDir = path.join(dest, "assets", "backgrounds");
    const bgRecord = fs.existsSync(bgDir)
      ? fs.readdirSync(bgDir).find((f) => f.endsWith(".gbsres"))
      : null;
    if (!bgRecord) {
      throw new Error(`create_project: la plantilla "${template}" no tiene background para la escena (con withScene:false se omite)`);
    }
    const bg = JSON.parse(fs.readFileSync(path.join(bgDir, bgRecord), "utf8"));
    const sceneName = "scene1";
    const sceneId = crypto.randomUUID();
    const scene = {
      _resourceType: "scene",
      id: sceneId,
      _index: 0,
      type: "TOPDOWN",
      name: sceneName,
      symbol: `scene_${sceneName}`,
      x: 0,
      y: 0,
      width: bg.width,
      height: bg.height,
      backgroundId: bg.id,
      tilesetId: "",
      colorModeOverride: "none",
      paletteIds: [],
      spritePaletteIds: [],
      autoFadeSpeed: 1,
      script: [],
      playerHit1Script: [],
      playerHit2Script: [],
      playerHit3Script: [],
      collisions: "",
    };
    const sceneDir = path.join(dest, "project", "scenes", sceneName);
    fs.mkdirSync(sceneDir, { recursive: true });
    fs.writeFileSync(path.join(sceneDir, "scene.gbsres"), `${JSON.stringify(scene, null, 2)}\n`, "utf8");

    // startSceneId → la nueva escena (quita el warning «startSceneId vacio»)
    const settingsFile = path.join(dest, "project", "settings.gbsres");
    const settings = JSON.parse(fs.readFileSync(settingsFile, "utf8"));
    settings.startSceneId = sceneId;
    fs.writeFileSync(settingsFile, `${JSON.stringify(settings, null, 2)}\n`, "utf8");
    sceneInfo = { id: sceneId, name: sceneName, background: bg.name };
  }

  const validation = validateProject(dest);
  return {
    ok: validation.ok,
    projectDir: dest,
    template,
    name: projectName,
    author,
    scene: sceneInfo,
    validation: { ok: validation.ok, errors: validation.errors, warnings: validation.warnings, stats: validation.stats },
  };
}
