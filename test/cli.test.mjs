/** CLI end-to-end tests for text-norm. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'cli.js');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'text-norm-cli-'));

let n = 0;
const test = (name, fn) => {
  try { fn(); console.log(`ok   ${name}`); n++; }
  catch (e) { console.error(`FAIL ${name}\n     ${e.stack}`); process.exitCode = 1; }
};

const put = (name, data) => {
  const p = path.join(dir, name);
  fs.writeFileSync(p, data);
  return p;
};
const run = (...args) => {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
};

const crlf = put('crlf.txt', 'a\r\nb\r\n');
const clean = put('clean.txt', 'a\nb\n');
const bomFile = put('bom.txt', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('hi\n')]));
const wsFile = put('ws.txt', 'a  \nb\t\n');

test('inspect reports CRLF', () => {
  const r = run('inspect', crlf);
  assert.equal(r.code, 0);
  assert.match(r.out, /换行: CRLF/);
});

test('inspect reports UTF-8 BOM', () => {
  const r = run('inspect', bomFile);
  assert.match(r.out, /BOM: utf-8/);
});

test('inspect reports trailing whitespace count', () => {
  const r = run('inspect', wsFile);
  assert.match(r.out, /行尾空白: 2 行/);
});

test('check passes on a clean file', () => {
  assert.equal(run('check', clean).code, 0);
});

test('check fails on CRLF', () => {
  const r = run('check', crlf);
  assert.equal(r.code, 1);
  assert.match(r.out, /需规范化/);
});

test('fix is dry-run by default', () => {
  const before = fs.readFileSync(crlf);
  const r = run('fix', crlf);
  assert.equal(r.code, 1);
  assert.ok(fs.readFileSync(crlf).equals(before), 'file must be unchanged');
  assert.match(r.out, /dry-run/);
});

test('fix --write converts CRLF to LF', () => {
  const target = put('fix-crlf.txt', 'a\r\nb');
  const r = run('fix', target, '--write');
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(fs.readFileSync(target, 'utf8'), 'a\nb\n');
  assert.match(r.out, /已写入/);
});

test('fix --write removes BOM', () => {
  const target = put('fix-bom.txt', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('hi\n')]));
  run('fix', target, '--write');
  assert.equal(fs.readFileSync(target)[0], 0x68); // 'h' — no BOM
});

test('fix --write strips trailing whitespace', () => {
  const target = put('fix-ws.txt', 'a  \nb\t\n');
  run('fix', target, '--write');
  assert.equal(fs.readFileSync(target, 'utf8'), 'a\nb\n');
});

test('option --newline crlf', () => {
  const target = put('to-crlf.txt', 'a\nb\n');
  assert.equal(run('fix', target, '--newline', 'crlf', '--write').code, 0);
  assert.equal(fs.readFileSync(target, 'utf8'), 'a\r\nb\r\n');
});

test('option --bom add', () => {
  const target = put('add-bom.txt', 'hi\n');
  run('fix', target, '--bom', 'add', '--write');
  assert.equal(fs.readFileSync(target)[0], 0xef);
});

test('option --tab-width', () => {
  const target = put('tabs.txt', '\tx\n');
  run('fix', target, '--tab-width', '4', '--write');
  assert.equal(fs.readFileSync(target, 'utf8'), '    x\n');
});

test('diff shows changes', () => {
  const target = put('diff.txt', 'a\r\nb');
  const r = run('diff', target);
  assert.equal(r.code, 1);
  assert.match(r.out, /^[-+]/m);
});

test('--json output is parseable', () => {
  const r = run('check', clean, '--json');
  const j = JSON.parse(r.out);
  assert.equal(j.ok, true);
  assert.equal(j.files.length, 1);
});

test('--quiet suppresses clean files', () => {
  const dirty = put('quiet-dirty.txt', 'a\r\nb');
  const r = run('check', clean, dirty, '--quiet');
  assert.doesNotMatch(r.out, /clean\.txt/);
  assert.match(r.out, /quiet-dirty\.txt/);
});

test('unknown command exits 2', () => {
  assert.equal(run('frobnicate', clean).code, 2);
});

test('invalid --newline exits 2', () => {
  assert.equal(run('check', clean, '--newline', 'weird').code, 2);
});

test('nonexistent path exits 2', () => {
  assert.equal(run('check', path.join(dir, 'nope.txt')).code, 2);
});

test('--version and --help', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(run('--version').out.trim(), pkg.version);
  const h = run('--help');
  assert.equal(h.code, 0);
  for (const c of ['inspect', 'check', 'fix', 'diff']) assert.match(h.out, new RegExp(c));
});

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${n} passed${process.exitCode ? ', some FAILED' : ', 0 failed'}`);
