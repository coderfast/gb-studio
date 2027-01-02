// Catálogo acelerador → acción (W3), derivado de src/apps/gb-studio/menu.ts
// (grep de los 28 `accelerator:` con su label/listener). CommandOrControl = Ctrl
// en win32/linux. `observable` = efecto comprobable en un test (uitest).
// Los aceleradores viven en el menú NATIVO (HMENU en Windows): probarlos con la
// tecla OS real vía ui_key (uicontrol.mjs), no con Input.dispatchKeyEvent del CDP.

export const CATALOG = [
  { chord: "Ctrl+N", menu: "File", listener: "new", action: "New project" },
  { chord: "Ctrl+O", menu: "File", listener: "open", action: "Open project" },
  { chord: "Ctrl+P", menu: "File", listener: "project", action: "Switch project" },
  { chord: "Ctrl+S", menu: "File", listener: "save", action: "Save", observable: "writes project files (mtime)" },
  { chord: "Ctrl+Alt+S", menu: "File", listener: "saveAs", action: "Save as" },
  { chord: "Ctrl+Shift+R", menu: "File", listener: "reloadAssets", action: "Reload assets" },
  { chord: "Ctrl+Z", menu: "Edit", listener: "undo", action: "Undo" },
  { chord: "Ctrl+Shift+Z", menu: "Edit", listener: "redo", action: "Redo" },
  { chord: "Ctrl+Shift+V", menu: "Edit", listener: "pasteInPlace", action: "Paste in place" },
  { chord: "Ctrl+A", menu: "Edit", listener: "selectAll", action: "Select all" },
  { chord: "Ctrl+B", menu: "Game", listener: "run", action: "Run (no debug)", observable: "build starts" },
  { chord: "Ctrl+Alt+B", menu: "Game", listener: "run:true", action: "Run with debugging", observable: "build starts" },
  { chord: "Ctrl+Shift+B", menu: "Game > Export as", listener: "build:rom", action: "Export ROM", observable: "build starts" },
  { chord: "Ctrl+Shift+N", menu: "Game > Export as", listener: "build:web", action: "Export Web", observable: "build starts" },
  { chord: "Ctrl+Shift+M", menu: "Game > Export as", listener: "build:pocket", action: "Export Pocket", observable: "build starts" },
  { chord: "Ctrl+1", menu: "View", listener: "section:world", action: "Game World view", observable: "switcher label = 'Montaje de escenas'" },
  { chord: "Ctrl+2", menu: "View", listener: "section:sprites", action: "Sprites view", observable: "switcher label = 'Sprites'" },
  { chord: "Ctrl+3", menu: "View", listener: "section:images", action: "Images view", observable: "switcher label changes" },
  { chord: "Ctrl+4", menu: "View", listener: "section:music", action: "Music view", observable: "switcher label = 'Musica'" },
  { chord: "Ctrl+5", menu: "View", listener: "section:sounds", action: "SFX view", observable: "switcher label = 'Efectos de sonido'" },
  { chord: "Ctrl+6", menu: "View", listener: "section:palettes", action: "Palettes view", observable: "switcher label = 'Paletas'" },
  { chord: "Ctrl+7", menu: "View", listener: "section:dialogue", action: "Dialogue review view", observable: "switcher label changes" },
  { chord: "Ctrl+8", menu: "View", listener: "section:settings", action: "Settings view", observable: "switcher label = 'Ajustes'" },
  { chord: "Ctrl+0", menu: "View > Zoom", listener: "zoom:reset", action: "Zoom reset", observable: "zoom label back to baseline %", tested: true },
  { chord: "Ctrl+=", menu: "View > Zoom", listener: "zoom:in", action: "Zoom in", observable: "zoom label % increases", tested: true },
  { chord: "Ctrl+-", menu: "View > Zoom", listener: "zoom:out", action: "Zoom out", observable: "zoom label % decreases", tested: true },
  { chord: "Ctrl+,", menu: "View", listener: "preferences", action: "Preferences (native dialog)", observable: "new CDP page target appears", tested: true },
];
