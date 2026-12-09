/**
 * Text normalization — zero dependencies.
 *
 * Operations are explicit and composable. Every function returns a Buffer so
 * binary-safe round-tripping is possible, and `--dry-run` never touches files.
 *
 * Operations:
 *   newline         CRLF/CR -> LF (default), or any -> CRLF
 *   bom             add / remove UTF-8 BOM
 *   final-newline   ensure exactly one trailing newline / remove it
 *   trailing-ws     strip trailing spaces/tabs from each line
 *   tab-indent      convert leading tabs to N spaces (configurable width)
 */

import { detectBom, detectEncoding, decodeText, analyze } from './detect.js';

/** Normalize newline style in decoded text. */
export function normalizeNewlines(text, target = 'lf') {
  const t = String(text).replace(/\r\n|\r|\n/g, '\n');
  if (target === 'crlf') return t.replace(/\n/g, '\r\n');
  if (target === 'cr') return t.replace(/\n/g, '\r');
  if (target === 'lf') return t;
  throw new Error(`未知的新行格式: ${target}`);
}

/** Strip trailing spaces/tabs from every line. */
export function stripTrailingWhitespace(text) {
  return String(text).replace(/[ \t]+$/gm, '');
}

/** Convert leading tabs to spaces. Only the indent prefix is touched. */
export function tabsToSpaces(text, width = 2) {
  const w = Number.isInteger(width) && width > 0 ? width : 2;
  return String(text).split('\n').map((line) => {
    const m = /^(\t*)(.*)$/.exec(line);
    return m[1].replace(/\t/g, ' '.repeat(w)) + m[2];
  }).join('\n');
}

/** Ensure exactly one final newline (or none). */
export function fixFinalNewline(text, { present = true } = {}) {
  const trimmed = String(text).replace(/\n+$/, '');
  return present ? trimmed + '\n' : trimmed;
}

/**
 * Apply a set of operations to raw bytes.
 *
 * @param {Buffer} input
 * @param {object} opts
 *   newline: 'lf'|'crlf'|'cr'|'preserve'  (default 'lf')
 *   bom: 'remove'|'add'|'preserve'        (default 'remove')
 *   finalNewline: boolean|null            (default true; null = preserve)
 *   trailingWhitespace: boolean           (default true)
 *   tabWidth: number|null                 (null = don't touch indentation)
 * @returns {{ buffer: Buffer, changed: boolean, ops: string[] }}
 */
export function normalize(input, opts = {}) {
  const b = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const bom = detectBom(b);
  const encoding = bom ? bom.encoding : detectEncoding(b);
  let text = decodeText(b, encoding);

  // Strip BOM from decoded text if present (otherwise it becomes a stray char).
  if (bom && text.charCodeAt(0) === 0xfeff) text = text.slice(1);

  const ops = [];
  const newline = opts.newline ?? 'lf';
  const bomMode = opts.bom ?? 'remove';
  const finalNl = opts.finalNewline === undefined ? true : opts.finalNewline;
  const stripWs = opts.trailingWhitespace !== false;
  const tabWidth = opts.tabWidth ?? null;

  if (newline !== 'preserve') {
    text = normalizeNewlines(text, newline);
    ops.push(`newline:${newline}`);
  }
  if (stripWs) {
    text = stripTrailingWhitespace(text);
    ops.push('trailing-ws');
  }
  if (tabWidth !== null) {
    text = tabsToSpaces(text, tabWidth);
    ops.push(`tab-indent:${tabWidth}`);
  }
  if (finalNl !== null) {
    text = fixFinalNewline(text, { present: finalNl });
    ops.push(`final-newline:${finalNl}`);
  }

  let out = Buffer.from(text, 'utf8');
  if (bomMode === 'add' && out.length > 0) {
    out = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), out]);
    ops.push('bom:add');
  } else if (bomMode === 'preserve' && bom) {
    out = Buffer.concat([Buffer.from(bom.bytes), out]);
    ops.push(`bom:${bom.encoding}`);
  } else if (bom && bomMode === 'remove') {
    ops.push('bom:remove');
  }

  const changed = !out.equals(b);
  return { buffer: out, changed, ops };
}

/**
 * Produce a unified-style diff summary (no external dependency).
 * Returns an array of line-level changes with context.
 */
export function lineDiff(before, after, { context = 2 } = {}) {
  const a = String(before).replace(/\r\n|\r|\n/g, '\n').split('\n');
  const b = String(after).replace(/\r\n|\r|\n/g, '\n').split('\n');
  const n = a.length;
  const m = b.length;
  // LCS DP. Config files are small; cap to avoid pathological memory.
  if (n * m > 4_000_000) {
    return [{ type: 'info', text: '文件过大,跳过逐行 diff' }];
  }
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const rows = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { rows.push({ type: ' ', text: a[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { rows.push({ type: '-', text: a[i] }); i++; }
    else { rows.push({ type: '+', text: b[j] }); j++; }
  }
  while (i < n) rows.push({ type: '-', text: a[i++] });
  while (j < m) rows.push({ type: '+', text: b[j++] });

  // Keep only changed rows plus `context` lines around them.
  const keep = new Set();
  rows.forEach((r, idx) => {
    if (r.type !== ' ') {
      for (let k = Math.max(0, idx - context); k <= Math.min(rows.length - 1, idx + context); k++) keep.add(k);
    }
  });
  return rows.filter((_, idx) => keep.has(idx));
}
