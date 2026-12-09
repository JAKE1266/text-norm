/**
 * Text encoding / newline detection — zero dependencies.
 *
 * Detects from raw bytes, WITHOUT decoding:
 *   - BOM: UTF-8, UTF-16 LE/BE, UTF-32 LE/BE
 *   - newline style: CRLF / LF / CR / mixed / none
 *   - trailing whitespace & final-newline status
 *   - UTF-8 validity (and whether strict decode succeeds)
 *
 * Only Node built-ins. Every function is a pure function of the Buffer.
 */

/** @typedef {'utf-8'|'utf-16le'|'utf-16be'|'utf-32le'|'utf-32be'|'unknown'} Encoding */

/** BOM signatures, longest first (UTF-32 before UTF-16 to avoid overlap). */
const BOMS = [
  { enc: 'utf-32be', bytes: [0x00, 0x00, 0xfe, 0xff] },
  { enc: 'utf-32le', bytes: [0xff, 0xfe, 0x00, 0x00] },
  { enc: 'utf-8', bytes: [0xef, 0xbb, 0xbf] },
  { enc: 'utf-16le', bytes: [0xff, 0xfe] },
  { enc: 'utf-16be', bytes: [0xfe, 0xff] },
];

/** Detect a byte-order mark. @returns {{ encoding: Encoding, length: number } | null} */
export function detectBom(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  for (const bom of BOMS) {
    if (b.length >= bom.bytes.length && bom.bytes.every((v, i) => b[i] === v)) {
      return { encoding: bom.enc, length: bom.bytes.length, bytes: Buffer.from(bom.bytes) };
    }
  }
  return null;
}

/**
 * Count newline styles in a Buffer. Counts are done on raw bytes so this is
 * valid regardless of the text encoding (CR=0x0D, LF=0x0A are stable in
 * UTF-8/16/32 LE and BE for ASCII-range code points).
 *
 * For UTF-16 the newline bytes are 2-wide; we detect the common case by
 * looking at zero-interleaved pairs as well.
 *
 * @returns {{ crlf: number, lf: number, cr: number, total: number, style: string }}
 */
export function detectNewlines(buf, { encoding = null } = {}) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  let crlf = 0;
  let lf = 0;
  let cr = 0;

  // Scan byte-wise for UTF-8 / single-byte encodings.
  for (let i = 0; i < b.length; i++) {
    if (b[i] === 0x0d) {
      if (b[i + 1] === 0x0a) { crlf++; i++; }
      else cr++;
    } else if (b[i] === 0x0a) {
      lf++;
    }
  }

  // For UTF-16, a byte-wise scan sees only the zero bytes; re-scan on the
  // decoded code units to get accurate counts.
  if (encoding === 'utf-16le' || encoding === 'utf-16be' || encoding === 'utf-32le' || encoding === 'utf-32be') {
    const text = decodeText(b, encoding);
    crlf = 0; lf = 0; cr = 0;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '\r') {
        if (text[i + 1] === '\n') { crlf++; i++; }
        else cr++;
      } else if (text[i] === '\n') lf++;
    }
  }

  const total = crlf + lf + cr;
  let style = 'none';
  if (total > 0) {
    const present = [crlf > 0 && 'CRLF', lf > 0 && 'LF', cr > 0 && 'CR'].filter(Boolean);
    style = present.length === 1 ? present[0] : 'mixed';
  }
  return { crlf, lf, cr, total, style };
}

/** Strict UTF-8 validity check. @returns {boolean} */
export function isUtf8Valid(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  // Node's decoder with fatal:true throws on invalid sequences.
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(b);
    return true;
  } catch {
    return false;
  }
}

/**
 * Detect the likely encoding of a BOM-less buffer.
 * Heuristic (documented, not magic):
 *   - valid UTF-8  -> utf-8
 *   - NUL-heavy with ASCII pattern -> utf-16/32 (endianness from byte order)
 *   - otherwise    -> unknown (caller may assume utf-8 / latin1)
 */
export function detectEncoding(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  const bom = detectBom(b);
  if (bom) return bom.encoding;

  // IMPORTANT: check the NUL pattern BEFORE UTF-8 validity. NUL bytes are
  // valid UTF-8 codepoints, so UTF-16 ASCII text passes isUtf8Valid() and
  // would be misreported as UTF-8 if we checked validity first.
  if (b.length >= 4) {
    let le32 = 0;
    let be32 = 0;
    let le16 = 0;
    let be16 = 0;
    const limit = Math.min(b.length - (b.length % 4), 4096);
    for (let i = 0; i < limit; i += 4) {
      if (b[i + 1] === 0 && b[i + 2] === 0 && b[i + 3] === 0) le32++;
      if (b[i] === 0 && b[i + 1] === 0 && b[i + 2] === 0) be32++;
    }
    const limit16 = Math.min(b.length - (b.length % 2), 4096);
    for (let i = 0; i < limit16; i += 2) {
      if (b[i + 1] === 0) le16++;
      if (b[i] === 0) be16++;
    }
    const samples = Math.max(1, Math.floor(limit / 4));
    const samples16 = Math.max(1, Math.floor(limit16 / 2));
    if (le32 / samples > 0.3) return 'utf-32le';
    if (be32 / samples > 0.3) return 'utf-32be';
    if (le16 / samples16 > 0.3) return 'utf-16le';
    if (be16 / samples16 > 0.3) return 'utf-16be';
  }

  if (isUtf8Valid(b)) return 'utf-8';
  return 'unknown';
}

/** Decode a Buffer according to an encoding name. */
export function decodeText(buf, encoding) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  switch (encoding) {
    case 'utf-8': return b.toString('utf8');
    case 'utf-16le': return b.toString('utf16le');
    case 'utf-16be': {
      // Swap byte pairs then decode as LE.
      const swapped = Buffer.from(b);
      for (let i = 0; i + 1 < swapped.length; i += 2) {
        const t = swapped[i]; swapped[i] = swapped[i + 1]; swapped[i + 1] = t;
      }
      return swapped.toString('utf16le');
    }
    case 'utf-32le': {
      const out = [];
      for (let i = 0; i + 3 < b.length; i += 4) {
        out.push(String.fromCodePoint(b.readUInt32LE(i)));
      }
      return out.join('');
    }
    case 'utf-32be': {
      const out = [];
      for (let i = 0; i + 3 < b.length; i += 4) {
        out.push(String.fromCodePoint(b.readUInt32BE(i)));
      }
      return out.join('');
    }
    default: return b.toString('utf8');
  }
}

/**
 * Analyze a file in full.
 * @returns {{
 *   bom: object|null, encoding: Encoding, utf8Valid: boolean,
 *   newlines: object, trailingWhitespaceLines: number,
 *   finalNewline: boolean, mixedIndentation: boolean
 * }}
 */
export function analyze(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  const bom = detectBom(b);
  const encoding = detectEncoding(b);
  const text = decodeText(b, bom ? bom.encoding : encoding);
  const newlines = detectNewlines(b, { encoding: bom ? bom.encoding : encoding });

  const lines = text.split(/\r\n|\r|\n/);
  // Last element is '' when the file ends with a newline.
  const finalNewline = lines.length > 1 && lines[lines.length - 1] === '';
  const contentLines = finalNewline ? lines.slice(0, -1) : lines;
  const trailingWhitespaceLines = contentLines.filter((l) => /[ \t]+$/.test(l)).length;

  // Mixed indentation: tabs and spaces both used at line starts.
  let tabIndent = 0;
  let spaceIndent = 0;
  for (const line of contentLines) {
    if (/^\t/.test(line)) tabIndent++;
    else if (/^ {1,}/.test(line)) spaceIndent++;
  }
  const mixedIndentation = tabIndent > 0 && spaceIndent > 0;

  return {
    bom,
    encoding,
    utf8Valid: isUtf8Valid(b),
    newlines,
    trailingWhitespaceLines,
    finalNewline,
    mixedIndentation,
    lineCount: contentLines.length,
  };
}
