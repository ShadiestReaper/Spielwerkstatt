// CK3 Spielstand: lesen und bearbeiten, komplett im Browser (Streams, kein Komplett-Entpacken in den Speicher)
const CK3 = (() => {
const enc = new TextEncoder(), dec = new TextDecoder();
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } return t })();
function crcUpd(c, u) { for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return c }
function find(h, n, from = 0) {
  const f = n[0], L = n.length, end = h.length - L;
  let i = from;
  while (i <= end) {
    i = h.indexOf(f, i); if (i < 0 || i > end) return -1;
    let ok = true; for (let j = 1; j < L; j++) if (h[i + j] !== n[j]) { ok = false; break }
    if (ok) return i; i++;
  }
  return -1;
}
function cat(a, b) { if (!a.length) return b; const r = new Uint8Array(a.length + b.length); r.set(a); r.set(b, a.length); return r }

async function open(file) {
  const head = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  const nl = head.indexOf(10);
  const hdr = dec.decode(head.slice(0, nl));
  if (!hdr.startsWith('SAV')) throw new Error('Das ist keine CK3-Spielstanddatei (.ck3).');
  const metaLen = parseInt(hdr.slice(-8), 16);
  const metaStart = nl + 1, zipStart = metaStart + metaLen;
  const metaBytes = new Uint8Array(await file.slice(metaStart, zipStart).arrayBuffer());
  const meta = dec.decode(metaBytes);
  if (!meta.startsWith('meta_data')) throw new Error('Ironman- bzw. Binär-Spielstände kann der Editor nicht bearbeiten. Speichere ohne Ironman-Modus.');
  const sig = new Uint8Array(await file.slice(zipStart, zipStart + 4).arrayBuffer());
  if (sig[0] !== 0x50 || sig[1] !== 0x4b) throw new Error('Unkomprimierte Spielstände werden noch nicht unterstützt.');
  // Zentralverzeichnis lesen
  const tailLen = Math.min(65557, file.size - zipStart);
  const tail = new Uint8Array(await file.slice(file.size - tailLen).arrayBuffer());
  let e = -1; for (let i = tail.length - 22; i >= 0; i--) if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 5 && tail[i + 3] === 6) { e = i; break }
  if (e < 0) throw new Error('ZIP-Verzeichnis nicht gefunden.');
  const ev = new DataView(tail.buffer, tail.byteOffset + e);
  const cdSize = ev.getUint32(12, true), cdOff = ev.getUint32(16, true), count = ev.getUint16(10, true);
  const cd = new Uint8Array(await file.slice(zipStart + cdOff, zipStart + cdOff + cdSize).arrayBuffer());
  const entries = []; let p = 0;
  for (let k = 0; k < count; k++) {
    const v = new DataView(cd.buffer, cd.byteOffset + p);
    const method = v.getUint16(10, true), time = v.getUint16(12, true), date = v.getUint16(14, true);
    const crc = v.getUint32(16, true), csize = v.getUint32(20, true), usize = v.getUint32(24, true);
    const nlen = v.getUint16(28, true), xlen = v.getUint16(30, true), clen = v.getUint16(32, true), lho = v.getUint32(42, true);
    const nameB = cd.slice(p + 46, p + 46 + nlen);
    const lh = new DataView(await file.slice(zipStart + lho, zipStart + lho + 30).arrayBuffer());
    const dataStart = zipStart + lho + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    entries.push({ name: dec.decode(nameB), nameB, method, time, date, crc, csize, usize, dataStart });
    p += 46 + nlen + xlen + clen;
  }
  const gs = entries.find(x => x.name === 'gamestate');
  if (!gs || gs.method !== 8) throw new Error('Kein lesbarer Spielstand im Archiv gefunden.');
  const m = meta.match(/meta_main_portrait=\{[\s\S]*?\bid=(\d+)/);
  if (!m) throw new Error('Spielercharakter nicht gefunden.');
  const g = (re) => { const x = meta.match(re); return x ? x[1] : '' };
  return { file, hdrBytes: head.slice(0, nl + 1), metaBytes, entries, gs, pid: m[1],
    info: { name: g(/meta_player_name="([^"]*)"/), title: g(/meta_title_name="([^"]*)"/), date: g(/meta_date=([\d.]+)/), version: g(/\bversion="([^"]*)"/) } };
}

// Durchläuft den entpackten Spielstand. mode 'read': Block holen und abbrechen. mode 'write': Block ersetzen, Rest durchreichen.
async function walk(s, mode, replaceBlock, onProgress) {
  const P = { look: enc.encode('\ntraits_lookup={'), living: enc.encode('\nliving={'), start: enc.encode('\n' + s.pid + '={'), end: enc.encode('\n}\n'), nl: enc.encode('\n') };
  const src = s.file.slice(s.gs.dataStart, s.gs.dataStart + s.gs.csize).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = src.getReader();
  let state = mode === 'read' ? 0 : 1, pend = new Uint8Array(0), blk = null, lookup = null, outSize = 0, crc = 0xFFFFFFFF, done = 0;
  const outChunks = [];
  let ctrl; const out = new ReadableStream({ start(c) { ctrl = c } });
  const emit = u => { if (mode !== 'write' || !u.length) return; crc = crcUpd(crc, u); outSize += u.length; ctrl.enqueue(u) };
  let compDone;
  if (mode === 'write') {
    compDone = (async () => { const r = out.pipeThrough(new CompressionStream('deflate-raw')).getReader(); for (;;) { const { value, done } = await r.read(); if (done) break; outChunks.push(value) } })();
  }
  for (;;) {
    const { value, done: fin } = await reader.read();
    if (fin) break;
    done += value.length; if (onProgress) onProgress(done);
    if (state === 4) { emit(value); continue }
    pend = cat(pend, value);
    for (;;) {
      if (state === 0) { // traits_lookup Zeile
        if (!lookup) { const i = find(pend, P.look); if (i < 0) break; lookup = { i } }
        const j = find(pend, P.nl, lookup.i + 1); if (j < 0) break;
        s.lookup = dec.decode(pend.slice(lookup.i + P.look.length, j)).replace(/\}\s*$/, '').trim().split(/\s+/);
        state = 1; continue;
      }
      if (state === 1) { const i = find(pend, P.living); if (i < 0) break; emit(pend.slice(0, i + 1)); pend = pend.slice(i + 1); state = 2; continue }
      if (state === 2) { const i = find(pend, P.start); if (i < 0) break; emit(pend.slice(0, i + 1)); pend = pend.slice(i + 1); state = 3; continue }
      if (state === 3) {
        const j = find(pend, P.end); if (j < 0) break;
        const block = pend.slice(0, j + 2); pend = pend.slice(j + 2);
        if (mode === 'read') { await reader.cancel(); return dec.decode(block) }
        emit(enc.encode(replaceBlock(dec.decode(block)))); emit(pend); pend = new Uint8Array(0); state = 4; break;
      }
    }
    const keep = state === 0 && lookup ? pend.length - lookup.i : (state === 3 ? pend.length : 32);
    if (state !== 3 && state !== 4 && pend.length > keep) {
      if (state === 0 && lookup) { pend = pend.slice(lookup.i); lookup.i = 0 }
      else { emit(pend.slice(0, pend.length - keep)); pend = pend.slice(pend.length - keep) }
    }
  }
  if (mode === 'read') throw new Error('Spielercharakter im Spielstand nicht gefunden.');
  if (state !== 4) throw new Error('Spielercharakter nicht gefunden, nichts geändert.');
  emit(pend); ctrl.close(); await compDone;
  return { chunks: outChunks, crc: (crc ^ 0xFFFFFFFF) >>> 0, usize: outSize };
}

// Charakterblock lesen
function parseChar(b) {
  const num = re => { const m = b.match(re); return m ? +m[1] : null };
  const sk = b.match(/\n\tskill=\{ ([-\d ]+) \}/);
  const tr = b.match(/\n\ttraits=\{ ([\d ]*) ?\}/);
  return {
    first: (b.match(/\n\tfirst_name="([^"]*)"/) || [])[1] || '',
    birth: (b.match(/\n\tbirth=([\d.]+)/) || [])[1] || '',
    skill: sk ? sk[1].trim().split(/\s+/).map(Number) : null,
    traits: tr ? tr[1].trim().split(/\s+/).filter(Boolean).map(Number) : [],
    gold: num(/\n\t\tgold=\{\s*value=(-?[\d.]+)/) ?? num(/\n\t\tgold=(-?[\d.]+)/),
    prestige: num(/\n\t\tprestige=\{[^}]*?currency=(-?[\d.]+)/),
    piety: num(/\n\t\tpiety=\{[^}]*?currency=(-?[\d.]+)/),
    influence: num(/\n\t\tinfluence=\{[^}]*?currency=(-?[\d.]+)/),
    health: num(/\n\t\thealth=(-?[\d.]+)/),
  };
}
function editChar(b, v) {
  const rep = (re, f) => { if (re.test(b)) b = b.replace(re, f) };
  if (v.skill) rep(/(\n\tskill=\{ )[-\d ]+( \})/, (m, a, z) => a + v.skill.join(' ') + z);
  if (v.traits) rep(/(\n\ttraits=\{ )[\d ]*( ?\})/, (m, a) => a + v.traits.join(' ') + ' }');
  if (v.birth) rep(/(\n\tbirth=)[\d.]+/, (m, a) => a + v.birth);
  if (v.gold != null) { rep(/(\n\t\tgold=\{\s*value=)-?[\d.]+/, (m, a) => a + v.gold); rep(/(\n\t\tgold=)-?[\d.]+/, (m, a) => a + v.gold) }
  for (const k of ['prestige', 'piety', 'influence']) if (v[k] != null) rep(new RegExp('(\\n\\t\\t' + k + '=\\{[^}]*?currency=)-?[\\d.]+'), (m, a) => a + v[k]);
  if (v.health != null) rep(/(\n\t\thealth=)-?[\d.]+/, (m, a) => a + v.health);
  return b;
}
function u16(n) { return [n & 255, (n >> 8) & 255] } function u32(n) { return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255] }
async function build(s, values, onProgress) {
  const r = await walk(s, 'write', b => editChar(b, values), onProgress);
  const csize = r.chunks.reduce((a, c) => a + c.length, 0);
  const parts = [s.hdrBytes, s.metaBytes]; const cdParts = []; let off = 0;
  const add = async (e, data, crc, cs, us) => {
    const lh = new Uint8Array([0x50, 0x4b, 3, 4, ...u16(20), ...u16(0), ...u16(8), ...u16(e.time), ...u16(e.date), ...u32(crc), ...u32(cs), ...u32(us), ...u16(e.nameB.length), ...u16(0)]);
    const ch = new Uint8Array([0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0), ...u16(8), ...u16(e.time), ...u16(e.date), ...u32(crc), ...u32(cs), ...u32(us), ...u16(e.nameB.length), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...u32(off)]);
    parts.push(lh, e.nameB, ...data); cdParts.push(ch, e.nameB); off += 30 + e.nameB.length + cs;
  };
  for (const e of s.entries) {
    if (e === s.gs) await add(e, r.chunks, r.crc, csize, r.usize);
    else await add(e, [s.file.slice(e.dataStart, e.dataStart + e.csize)], e.crc, e.csize, e.usize);
  }
  const cdLen = cdParts.reduce((a, c) => a + c.length, 0);
  const eocd = new Uint8Array([0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...u16(s.entries.length), ...u16(s.entries.length), ...u32(cdLen), ...u32(off), 0, 0]);
  return new Blob([...parts, ...cdParts, eocd]);
}
return { open, read: s => walk(s, 'read'), parseChar, editChar, build };
})();
if (typeof module !== 'undefined') module.exports = CK3;
