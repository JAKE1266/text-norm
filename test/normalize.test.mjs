/** Normalization tests. */
import assert from 'node:assert/strict';
import { normalize, normalizeNewlines, stripTrailingWhitespace, tabsToSpaces, fixFinalNewline, lineDiff } from '../lib/normalize.js';

let n = 0;
const test = (name, fn) => {
  try { fn(); console.log(`ok   ${name}`); n++; }
  catch (e) { console.error(`FAIL ${name}\n     ${e.stack}`); process.exitCode = 1; }
};

test('CRLF -> LF', () => {
  assert.equal(normalizeNewlines('a\r\nb\r\n', 'lf'), 'a\nb\n');
});

test('LF -> CRLF', () => {
  assert.equal(normalizeNewlines('a\nb\n', 'crlf'), 'a\r\nb\r\n');
});

test('mixed -> LF', () => {
  assert.equal(normalizeNewlines('a\r\nb\rc\n', 'lf'), 'a\nb\nc\n');
});

test('CR -> LF', () => {
  assert.equal(normalizeNewlines('a\rb\r', 'lf'), 'a\nb\n');
});

test('strip trailing whitespace', () => {
  assert.equal(stripTrailingWhitespace('a  \nb\t\nc'), 'a\nb\nc');
});

test('tabs to spaces only in indentation', () => {
  assert.equal(tabsToSpaces('\t\ta\tb', 2), '    a\tb');
});

test('tabs with width 4', () => {
  assert.equal(tabsToSpaces('\tx', 4), '    x');
});

test('fix final newline: add when missing', () => {
  assert.equal(fixFinalNewline('abc', { present: true }), 'abc\n');
});

test('fix final newline: collapse multiple blanks', () => {
  assert.equal(fixFinalNewline('abc\n\n\n', { present: true }), 'abc\n');
});

test('fix final newline: remove', () => {
  assert.equal(fixFinalNewline('abc\n', { present: false }), 'abc');
});

test('normalize is a no-op when already clean', () => {
  const src = Buffer.from('a\nb\n');
  const r = normalize(src);
  assert.equal(r.changed, false);
  assert.ok(r.buffer.equals(src));
});

test('normalize converts CRLF + adds final newline', () => {
  const r = normalize(Buffer.from('a\r\nb'));
  assert.equal(r.buffer.toString(), 'a\nb\n');
  assert.equal(r.changed, true);
  assert.ok(r.ops.includes('newline:lf'));
});

test('normalize removes UTF-8 BOM', () => {
  const src = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('hi\n')]);
  const r = normalize(src, { bom: 'remove' });
  assert.equal(r.buffer.toString(), 'hi\n');
  assert.ok(r.ops.includes('bom:remove'));
});

test('normalize adds UTF-8 BOM', () => {
  const r = normalize(Buffer.from('hi\n'), { bom: 'add' });
  assert.equal(r.buffer[0], 0xef);
  assert.equal(r.buffer.toString('utf8').slice(0, 1), '\ufeff');
});

test('normalize preserves BOM when asked', () => {
  const src = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('hi\n')]);
  const r = normalize(src, { bom: 'preserve' });
  assert.equal(r.buffer[0], 0xef);
  assert.equal(r.buffer.toString('utf8'), '\ufeffhi\n');
});

test('normalize strips trailing whitespace and fixes indentation', () => {
  const r = normalize(Buffer.from('\tx  \n  y\t\n'), { tabWidth: 2 });
  assert.equal(r.buffer.toString(), '  x\n  y\n');
});

test('finalNewline:null preserves the ending', () => {
  const noEnd = normalize(Buffer.from('abc'), { finalNewline: null });
  assert.equal(noEnd.buffer.toString(), 'abc');
  const withEnd = normalize(Buffer.from('abc\n'), { finalNewline: null });
  assert.equal(withEnd.buffer.toString(), 'abc\n');
});

test('newline:preserve leaves newlines alone', () => {
  const r = normalize(Buffer.from('a\r\nb'), { newline: 'preserve', finalNewline: null });
  assert.equal(r.buffer.toString(), 'a\r\nb');
});

test('lineDiff reports changes with context', () => {
  const d = lineDiff('a\nb\nc\nd\ne', 'a\nb\nC\nd\ne');
  assert.ok(d.some((x) => x.type === '-' && x.text === 'c'));
  assert.ok(d.some((x) => x.type === '+' && x.text === 'C'));
  assert.ok(d.some((x) => x.type === ' ' && x.text === 'b'));
});

test('lineDiff of identical text is empty', () => {
  assert.deepEqual(lineDiff('a\nb', 'a\nb'), []);
});

test('lineDiff handles large file guard', () => {
  const d = lineDiff('a\n'.repeat(3000), 'b\n'.repeat(3000));
  assert.ok(d.some((x) => x.type === 'info'));
});

console.log(`\n${n} passed${process.exitCode ? ', some FAILED' : ', 0 failed'}`);
