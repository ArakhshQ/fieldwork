// resume-read.js: read a résumé's lines in the browser, only to show them in the reading room while the
// real check runs on the server. Nothing here is sent anywhere or stored. Best effort: plain text and
// Word files read well; PDFs are tried (text drawn with standard or mapped fonts) and anything that doesn't
// come out as readable words is dropped, so the reading room falls back to blank lines.

const MAX_LINES = 40;
const MAX_BYTES = 4 * 1024 * 1024;

/** Readable lines from pasted text. */
export function linesFromText(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 1)
    .slice(0, MAX_LINES);
}

/** Whether a set of lines looks like words a person wrote (not font garbage). */
export function readable(lines) {
  const text = lines.join(' ');
  if (text.length < 80) return false;
  const letters = (text.match(/[A-Za-zÀ-ÖØ-öø-ÿ]/g) || []).length;
  const words = text.split(/\s+/).filter((w) => /^[A-Za-zÀ-ÖØ-öø-ÿ'’.,:;()&/@+-]{2,}$/.test(w)).length;
  return letters / text.length > 0.6 && words >= 12;
}

async function inflate(bytes, format) {
  if (typeof DecompressionStream !== 'function') return null;
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

const latin1 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return s;
};

/* ----------------------------------------------------------------------------- Word (.docx) */
async function docxLines(buf) {
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  // Find the end of central directory, then the entry for word/document.xml.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66000); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  let p = view.getUint32(eocd + 16, true);
  const count = view.getUint16(eocd + 10, true);
  const dec = new TextDecoder();
  for (let n = 0; n < count && p + 46 < bytes.length; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) return null;
    const method = view.getUint16(p + 10, true);
    const size = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    if (name === 'word/document.xml') {
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const raw = bytes.subarray(start, start + size);
      const xml = method === 0 ? raw : method === 8 ? await inflate(raw, 'deflate-raw') : null;
      if (!xml) return null;
      const text = dec
        .decode(xml)
        .replace(/<w:tab\/>/g, ' ')
        .replace(/<\/w:p>/g, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'");
      return linesFromText(text);
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

/* ----------------------------------------------------------------------------- PDF (best effort) */
function pdfString(s) {
  // A literal string's escapes.
  return s.replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (_, e) => {
    if (/^[0-7]/.test(e)) return String.fromCharCode(parseInt(e, 8));
    return { n: '\n', r: '', t: ' ', b: '', f: '', '(': '(', ')': ')', '\\': '\\' }[e] ?? e;
  });
}

function cmapFrom(text, map) {
  const hex = (h) => parseInt(h, 16);
  const uni = (h) => {
    let out = '';
    for (let i = 0; i + 4 <= h.length; i += 4) out += String.fromCharCode(hex(h.slice(i, i + 4)));
    return out;
  };
  for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
    for (const m of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) map.set(hex(m[1]), uni(m[2]));
  for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g))
    for (const m of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
      const [a, b, start] = [hex(m[1]), hex(m[2]), hex(m[3])];
      for (let c = a; c <= b && c - a < 512; c++) map.set(c, String.fromCharCode(start + (c - a)));
    }
}

async function pdfLines(buf) {
  const bytes = new Uint8Array(buf);
  const raw = latin1(bytes);
  const contents = [];
  const map = new Map();
  const re = /\d+\s+\d+\s+obj\s*<<((?:(?!\bobj\b)[\s\S]){0,600}?)>>\s*stream\r?\n/g;
  let m;
  let streams = 0;
  while ((m = re.exec(raw)) && streams < 400) {
    streams++;
    const start = m.index + m[0].length;
    const end = raw.indexOf('endstream', start);
    if (end < 0) break;
    const dict = m[1];
    if (/\/Subtype\s*\/(Image|Type1C|CIDFontType0C|OpenType)|\/Length1|\/FontFile/.test(dict)) continue;
    const length = Number((dict.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/) || [])[1]);
    let stop = length > 0 && start + length <= end ? start + length : end;
    while (stop > start && (bytes[stop - 1] === 10 || bytes[stop - 1] === 13 || bytes[stop - 1] === 32)) stop--;
    let data = bytes.subarray(start, stop);
    if (/\/FlateDecode/.test(dict)) data = (await inflate(data, 'deflate')) || new Uint8Array();
    else if (/\/Filter/.test(dict)) continue;
    const text = latin1(data);
    if (/begincmap/.test(text)) cmapFrom(text, map);
    else if (/BT[\s\S]*?ET/.test(text)) contents.push(text);
  }
  const lines = [];
  let line = '';
  const push = () => {
    if (line.trim()) lines.push(line.replace(/\s+/g, ' ').trim());
    line = '';
  };
  const hexText = (h) => {
    let out = '';
    if (map.size) {
      const width = h.length % 4 === 0 && [...map.keys()].some((k) => k > 255) ? 4 : 2;
      for (let i = 0; i + width <= h.length; i += width) out += map.get(parseInt(h.slice(i, i + width), 16)) ?? '';
    } else for (let i = 0; i + 2 <= h.length; i += 2) out += String.fromCharCode(parseInt(h.slice(i, i + 2), 16));
    return out;
  };
  const tok = /\((?:\\.|[^\\)])*\)|<[0-9a-fA-F\s]*>|\[|\]|-?\d*\.?\d+|\/[^\s/[\]()<>]+|[A-Za-z'"*]+/g;
  for (const c of contents) {
    const stack = [];
    for (const t of c.match(tok) || []) {
      if (t[0] === '(') stack.push(pdfString(t.slice(1, -1)));
      else if (t[0] === '<') stack.push(hexText(t.slice(1, -1).replace(/\s+/g, '')));
      else if (/^-?\d*\.?\d+$/.test(t)) stack.push(Number(t));
      else if (t === 'Tj' || t === "'" || t === '"') {
        if (t !== 'Tj') push();
        line += stack.filter((s) => typeof s === 'string').join('');
        stack.length = 0;
      } else if (t === 'TJ') {
        for (const s of stack) {
          if (typeof s === 'string') line += s;
          else if (typeof s === 'number' && s < -200) line += ' ';
        }
        stack.length = 0;
      } else if (t === 'Td' || t === 'TD') {
        const y = stack[stack.length - 1];
        if (typeof y === 'number' && Math.abs(y) > 0.5) push();
        else line += ' ';
        stack.length = 0;
      } else if (t === 'T*' || t === 'ET') {
        push();
        stack.length = 0;
      } else if (t === 'Tm') {
        push();
        stack.length = 0;
      } else if (t !== '[' && t !== ']' && t[0] !== '/') stack.length = 0;
      if (lines.length > MAX_LINES * 2) break;
    }
    push();
  }
  // Drop control characters, keep lines with letters.
  return lines
    .map((l) => l.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim())
    .filter((l) => /[A-Za-z]{2}/.test(l))
    .slice(0, MAX_LINES);
}

/** The first lines of a résumé file, or null when they can't be read in this browser. Never throws. */
export async function linesFromFile(file) {
  try {
    if (!file || file.size > MAX_BYTES) return null;
    const name = file.name || '';
    let lines = null;
    if (/\.txt$/i.test(name) || file.type === 'text/plain') lines = linesFromText(await file.text());
    else if (/\.docx$/i.test(name)) lines = await docxLines(await file.arrayBuffer());
    else if (/\.pdf$/i.test(name) || file.type === 'application/pdf') lines = await pdfLines(await file.arrayBuffer());
    return lines && readable(lines) ? lines : null;
  } catch {
    return null;
  }
}
