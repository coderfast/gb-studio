// Codec RLE de GB Studio (module 78382 del bundle): tileColors y collisions.
// Formato: por run -> valor en 2 hex + ('!' si run==1 | count-hex+'+' si run>1)

export function decompress8bitNumberString(e) {
  const out = [];
  if (typeof e !== "string" || e.length === 0) return out;
  let r = 0;
  while (r < e.length) {
    if (r + 2 > e.length) return out;
    const v = parseInt(e.slice(r, r + 2), 16);
    if (Number.isNaN(v)) return out;
    r += 2;
    if (r >= e.length) return out;
    let n;
    if (e[r] === "!") { n = 1; r++; }
    else {
      const i = e.indexOf("+", r);
      if (i === -1 || i === r) return out;
      n = parseInt(e.slice(r, i), 16);
      if (Number.isNaN(n)) return out;
      r = i + 1;
    }
    for (let k = 0; k < n; k++) out.push(v);
  }
  return out;
}

export function compress8bitNumberArray(arr) {
  if (!arr || arr.length === 0) return "";
  let prev = -1, run = 0, s = "";
  for (const v of arr) {
    if (v !== prev) {
      if (run === 1) s += "!";
      else if (run > 1) s += run.toString(16) + "+";
      prev = v;
      s += (v % 256).toString(16).padStart(2, "0");
      run = 1;
    } else run++;
  }
  if (run === 1) s += "!";
  else if (run > 1) s += run.toString(16) + "+";
  return s;
}

// Verifica round-trip y tamano esperado. Devuelve {ok, count, expected, errors[]}
export function checkRle(str, expectedCount) {
  const errors = [];
  const arr = decompress8bitNumberString(str);
  if (expectedCount != null && arr.length !== expectedCount) {
    errors.push(`decoded ${arr.length} values, expected ${expectedCount}`);
  }
  if (arr.length > 0) {
    const re = compress8bitNumberArray(arr);
    const re2 = decompress8bitNumberString(re);
    if (re2.length !== arr.length || re2.some((v, i) => v !== arr[i])) {
      errors.push("round-trip encode/decode mismatch");
    }
  }
  return { ok: errors.length === 0, count: arr.length, values: arr, errors };
}
