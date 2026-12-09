/** Detection tests. */
import assert from 'node:assert/strict';
import { detectBom, detectNewlines, isUtf8Valid, detectEncoding, decodeText, analyze } from '../lib/detect.js';

let n = 0;
const test = (name, fn) => {
  try { fn(); console.log(`ok   ${name}`); n++; }
  catch (e) { console.error(`FAIL ${name}\n     ${e.stack}`); process.exitCode = 1; }
};

const b = (...bytes) => Buffer.from(bytes);

test('detect UTF-8 BOM', () => {
  const r = detectBom(b(0xef, 0xbb, 0xbf, 0x61));
  assert.equal(r.encoding, 'utf-8');
  assert.equal(r.length, 3);
  assert.ok(r.bytes.equals(b(0xef, 0xbb, 0xbf)));
});

test('detect UTF-16 LE/BE BOM', () => {
  assert.equal(detectBom(b(0xff, 0xfe, 0x61)).encoding, 'utf-16le');
  assert.equal(detectBom(b(0xfe, 0xff, 0x61)).encoding, 'utf-16be');
});

test('detect UTF-32 BOM before UTF-16 (longest first)', () => {
  assert.equal(detectBom(b(0xff, 0xfe, 0x00, 0x00, 0x61)).encoding, 'utf-32le');
  assert.equal(detectBom(b(0x00, 0x00, 0xfe, 0xff, 0x61)).encoding, 'utf-32be');
});

test('no BOM returns null', () => {
  assert.equal(detectBom(Buffer.from('hello')), null);
});

test('newline detection: LF', () => {
  const r = detectNewlines(Buffer.from('a\nb\n'));
  assert.equal(r.style, 'LF');
  assert.equal(r.lf, 2);
});

test('newline detection: CRLF', () => {
  const r = detectNewlines(Buffer.from('a\r\nb\r\n'));
  assert.equal(r.style, 'CRLF');
  assert.equal(r.crlf, 2);
  assert.equal(r.cr, 0);
});

test('newline detection: CR only', () => {
  const r = detectNewlines(Buffer.from('a\rb\r'));
  assert.equal(r.style, 'CR');
  assert.equal(r.cr, 2);
});

test('newline detection: mixed', () => {
  const r = detectNewlines(Buffer.from('a\r\nb\nc\rd'));
  assert.equal(r.style, 'mixed');
  assert.equal(r.crlf, 1);
  assert.equal(r.lf, 1);
  assert.equal(r.cr, 1);
});

test('newline detection: none', () => {
  assert.equal(detectNewlines(Buffer.from('abc')).style, 'none');
});

test('UTF-8 validity', () => {
  assert.equal(isUtf8Valid(Buffer.from('你好')), true);
  assert.equal(isUtf8Valid(b(0xff, 0xfe, 0xfd)), false);
});

test('encoding detection: BOM wins', () => {
  assert.equal(detectEncoding(b(0xef, 0xbb, 0xbf, 0x61)), 'utf-8');
});

test('encoding detection: valid UTF-8', () => {
  assert.equal(detectEncoding(Buffer.from('plain ASCII')), 'utf-8');
});

test('encoding detection: UTF-16 LE without BOM', () => {
  const text = 'hello world';
  const buf = Buffer.alloc(text.length * 2);
  text.split('').forEach((c, i) => buf.writeUInt16LE(c.charCodeAt(0), i * 2));
  assert.equal(detectEncoding(buf), 'utf-16le');
});

test('decode UTF-16 BE', () => {
  const buf = Buffer.alloc(10);
  'hello'.split('').forEach((c, i) => buf.writeUInt16BE(c.charCodeAt(0), i * 2));
  assert.equal(decodeText(buf, 'utf-16be'), 'hello');
});

test('analyze reports trailing whitespace and final newline', () => {
  const a = analyze(Buffer.from('a  \nb\n'));
  assert.equal(a.trailingWhitespaceLines, 1);
  assert.equal(a.finalNewline, true);
  assert.equal(a.lineCount, 2);
});

test('analyze reports missing final newline', () => {
  const a = analyze(Buffer.from('a\nb'));
  assert.equal(a.finalNewline, false);
  assert.equal(a.lineCount, 2);
});

test('analyze detects mixed indentation', () => {
  assert.equal(analyze(Buffer.from('\ta\n  b\n')).mixedIndentation, true);
  assert.equal(analyze(Buffer.from('  a\n  b\n')).mixedIndentation, false);
});

test('analyze handles UTF-16 newline counts', () => {
  const buf = Buffer.alloc(8);
  'a\r\nb'.split('').forEach((c, i) => buf.writeUInt16LE(c.charCodeAt(0), i * 2));
  const r = detectNewlines(buf, { encoding: 'utf-16le' });
  assert.equal(r.crlf, 1);
});

console.log(`\n${n} passed${process.exitCode ? ', some FAILED' : ', 0 failed'}`);
