// Cabecera .gb (spec: AI/GB_ROM_FORMAT.md, fuente primaria la guía REA game-boy-roms.md)
// y símbolos no$gmb (game.sym de los builds GBDK).

const NINTENDO_LOGO = [
  0xce,0xed,0x66,0x66,0xcc,0x0d,0x00,0x0b,0x03,0x73,0x00,0x83,0x00,0x0c,0x00,0x0d,
  0x00,0x08,0x11,0x1f,0x88,0x89,0x00,0x0e,0xdc,0xcc,0x6e,0xe6,0xdd,0xdd,0xd9,0x99,
  0xbb,0xbb,0x67,0x63,0x6e,0x0e,0xec,0xcc,0xdd,0xdc,0x99,0x9f,0xbb,0xb9,0x33,0x3e
];

const CART = {
  0x00:["none",[]], 0x01:["mbc1",[]], 0x02:["mbc1",["ram"]], 0x03:["mbc1",["ram","battery"]],
  0x05:["mbc2",["battery"]], 0x06:["mbc2",["battery"]], 0x08:["none",["ram"]], 0x09:["none",["ram","battery"]],
  0x0B:["mmm01",[]], 0x0C:["mmm01",["ram"]], 0x0D:["mmm01",["ram","battery"]],
  0x0F:["mbc3",["timer","battery"]], 0x10:["mbc3",["timer","ram","battery"]],
  0x11:["mbc3",[]], 0x12:["mbc3",["ram"]], 0x13:["mbc3",["ram","battery"]],
  0x19:["mbc5",[]], 0x1A:["mbc5",["ram"]], 0x1B:["mbc5",["ram","battery"]],
  0x1C:["mbc5",["rumble"]], 0x1D:["mbc5",["rumble","ram"]], 0x1E:["mbc5",["rumble","ram","battery"]],
  0x20:["mbc6",["ram","battery"]], 0x22:["mbc7",["sensor","rumble","ram","battery"]],
  0xFC:["pocket-camera",["ram","battery"]], 0xFD:["tama5",["ram","battery"]],
  0xFE:["huC3",["ram","battery"]], 0xFF:["huC1",["ram","battery"]]
};

const le16 = (b, i) => b[i] | (b[i + 1] << 8);

function titleBytes(raw16) {
  // REA: con flag CGB y 4 mayúsculas/dígitos en 0x13F..0x142 → manufacturer_code
  const str = (arr) => arr.map(c => (c >= 32 && c < 127) ? String.fromCharCode(c) : "?").join("");
  return str(raw16);
}

export function parseHeader(buf) {
  if (buf.length < 0x150) return { ok: false, error: `truncated: ${buf.length} bytes (< 0x150)` };
  const logo = buf.subarray(0x104, 0x134);
  let match48 = true, match24 = true;
  for (let i = 0; i < 48; i++) if (logo[i] !== NINTENDO_LOGO[i]) { match48 = false; if (i >= 24) match24 = false; }
  const logoStatus = match48 ? "match" : match24 ? "top-half" : "mismatch";

  // entry 0x100..0x103 (adicional a la spec REA: GBDK usa JR en 0x100)
  let entryJump = null;
  if (buf[0x100] === 0x00 && buf[0x101] === 0xC3) entryJump = le16(buf, 0x102);
  else if (buf[0x100] === 0xC3) entryJump = le16(buf, 0x101);
  else if (buf[0x100] === 0x18) { const d = buf[0x101]; entryJump = (0x102 + (d >= 0x80 ? d - 256 : d)) & 0xffff; }

  const cgbByte = buf[0x143];
  const cgb = cgbByte === 0x80 ? "compatible" : cgbByte === 0xC0 ? "required" : ((cgbByte & 0x80) === 0 ? "none" : "other");
  const cgbSet = cgbByte === 0x80 || cgbByte === 0xC0;

  const rawTitle = buf.subarray(0x134, 0x144);
  const manuCandidate = String.fromCharCode(...buf.subarray(0x13F, 0x143));
  let manufacturerCode = null, titleEnd = cgbSet ? 0x143 : 0x144;
  if (cgbSet && /^[A-Z0-9]{4}$/.test(manuCandidate)) { manufacturerCode = manuCandidate; titleEnd = 0x13F; }
  const titleBytesArr = buf.subarray(0x134, titleEnd);
  let title = "";
  for (const c of titleBytesArr) { if (c === 0) break; title += (c >= 32 && c < 127) ? String.fromCharCode(c) : "?"; }

  const cartByte = buf[0x147];
  const [mapper, features] = CART[cartByte] || [null, []];
  const romCode = buf[0x148];
  let declaredRomBytes = null;
  if (romCode <= 8) declaredRomBytes = 0x8000 << romCode;
  else if (romCode === 0x52) declaredRomBytes = 72 * 0x4000;
  else if (romCode === 0x53) declaredRomBytes = 80 * 0x4000;
  else if (romCode === 0x54) declaredRomBytes = 96 * 0x4000;
  const ramCode = buf[0x149];
  const ramTable = { 0: 0, 1: 2048, 2: 8192, 3: 32768, 4: 131072, 5: 65536 };
  const declaredRamBytes = ramCode in ramTable ? ramTable[ramCode] : null;

  // header: x = x - byte - 1 sobre 0x134..0x14C (Pan Docs / GBCTR)
  let x = 0;
  for (let i = 0x134; i <= 0x14C; i++) x = (x - buf[i] - 1) & 0xff;
  const headerCalc = x;
  // global: suma de todos los bytes salvo 0x14E/0x14F; declarado = big-endian en 0x14E
  let gSum = 0;
  for (let i = 0; i < buf.length; i++) if (i !== 0x14e && i !== 0x14f) gSum = (gSum + buf[i]) & 0xffff;
  const globalDeclared = (buf[0x14E] << 8) | buf[0x14F];

  return {
    ok: true,
    romBytes: buf.length,
    entryHex: [...buf.subarray(0x100, 0x104)].map(x => x.toString(16).padStart(2, "0")).join(" "),
    entryJumpTarget: entryJump === null ? null : "0x" + entryJump.toString(16).toUpperCase().padStart(4, "0"),
    nintendoLogo: logoStatus,
    title, titleRawHex: [...buf.subarray(0x134, 0x144)].map(x => x.toString(16).padStart(2, "0")).join(" "),
    manufacturerCode,
    cgbFlag: "0x" + cgbByte.toString(16).padStart(2, "0"), cgb,
    sgbFlag: buf[0x146], sgbSupported: buf[0x146] === 0x03 && buf[0x14B] === 0x33,
    cartridgeType: "0x" + cartByte.toString(16).padStart(2, "0"), mapper, features,
    romSizeCode: "0x" + romCode.toString(16).padStart(2, "0"), declaredRomBytes,
    sizeMatchesFile: declaredRomBytes === buf.length,
    ramSizeCode: "0x" + ramCode.toString(16).padStart(2, "0"), declaredRamBytes,
    destinationCode: buf[0x14A],
    oldLicensee: "0x" + buf[0x14B].toString(16).padStart(2, "0"),
    newLicensee: String.fromCharCode(buf[0x144], buf[0x145]),
    version: buf[0x14C],
    headerChecksum: { declared: "0x" + buf[0x14D].toString(16), computed: "0x" + headerCalc.toString(16), status: buf[0x14D] === headerCalc ? "match" : "mismatch" },
    globalChecksum: { declared: "0x" + globalDeclared.toString(16).padStart(4, "0"), computed: "0x" + gSum.toString(16).padStart(4, "0"), status: globalDeclared === gSum ? "match" : "mismatch" }
  };
}

// ---- símbolos no$gmb: "BB:AAAA name" ----
export function parseSym(text) {
  const byKey = new Map();
  const list = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line || line[0] === ";") continue;
    const m = /^([0-9A-Fa-f]{1,2}):([0-9A-Fa-f]{4})\s+(\S+)/.exec(line);
    if (!m) continue;
    const bank = parseInt(m[1], 16);
    const addr = parseInt(m[2], 16);
    const name = m[3];
    const key = bank.toString(16).padStart(2, "0") + ":" + m[2].toUpperCase().padStart(4, "0");
    if (!byKey.has(key)) byKey.set(key, name);
    list.push({ bank, addr, name });
  }
  return { byKey, list };
}

export function symLookup(sym, bank, addr) {
  if (!sym) return null;
  const key = (bank & 0xff).toString(16).padStart(2, "0") + ":" + (addr & 0xffff).toString(16).toUpperCase().padStart(4, "0");
  return sym.byKey.get(key) || sym.byKey.get("00:" + (addr & 0xffff).toString(16).toUpperCase().padStart(4, "0")) || null;
}
