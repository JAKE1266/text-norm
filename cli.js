#!/usr/bin/env node
/**
 * text-norm — 零依赖的文本编码 / 换行符探测与规范化工具。
 *
 *   inspect  查看文件的 BOM / 编码 / 换行风格 / 尾随空白
 *   check    检查是否符合目标规范(不修改文件)
 *   fix      原地规范化(默认 dry-run,--write 才真写)
 *   diff     展示规范化前后的逐行差异
 */
import fs from 'node:fs';
import path from 'node:path';
import { analyze } from './lib/detect.js';
import { normalize, lineDiff } from './lib/normalize.js';

const VERSION = '0.1.0';

const HELP = `text-norm ${VERSION} — 零依赖的文本编码 / 换行符规范化工具

用法:
  text-norm <命令> [选项] <文件...>

命令:
  inspect <文件...>        查看 BOM / 编码 / 换行风格 / 尾随空白 / 末换行
  check   <文件...>        检查是否符合规范(不改文件,有不符则退出 1)
  fix     <文件...>        原地规范化(默认 dry-run,--write 才写入)
  diff    <文件>           展示规范化前后的逐行差异

选项:
      --newline <style>    lf | crlf | cr | preserve    (默认 lf)
      --bom <mode>         remove | add | preserve      (默认 remove)
      --no-final-newline   去掉末尾换行(默认保证有一个)
      --preserve-final     保留原有末换行状态
      --keep-trailing-ws   不去掉行尾空白
      --tab-width <n>      把行首 Tab 转为 n 个空格(默认不转换)
      --write              fix 命令真正写盘(默认只预览)
      --json               JSON 输出
      --quiet              只输出有问题的文件
  -h, --help / -v, --version

退出码: 0 符合规范 / 1 有文件需规范化或检查失败 / 2 用法错误

示例:
  text-norm inspect *.md
  text-norm check . --newline lf
  text-norm fix . --write --tab-width 2
  text-norm diff README.md
`;

class UsageError extends Error {}

function parseArgs(argv) {
  const opts = {
    newline: 'lf', bom: 'remove', finalNewline: true,
    trailingWhitespace: true, tabWidth: null,
    write: false, json: false, quiet: false,
    help: false, version: false,
  };
  const files = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '-v' || a === '--version') opts.version = true;
    else if (a === '--write') opts.write = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--quiet') opts.quiet = true;
    else if (a === '--no-final-newline') opts.finalNewline = false;
    else if (a === '--preserve-final') opts.finalNewline = null;
    else if (a === '--keep-trailing-ws') opts.trailingWhitespace = false;
    else if (a === '--newline') { opts.newline = argv[++i]; if (!opts.newline) throw new UsageError('--newline 需要一个值'); }
    else if (a === '--bom') { opts.bom = argv[++i]; if (!opts.bom) throw new UsageError('--bom 需要一个值'); }
    else if (a === '--tab-width') {
      opts.tabWidth = Number(argv[++i]);
      if (!Number.isInteger(opts.tabWidth) || opts.tabWidth <= 0) throw new UsageError('--tab-width 需要正整数');
    } else if (a.startsWith('-')) throw new UsageError(`未知选项: ${a}`);
    else files.push(a);
  }
  if (!['lf', 'crlf', 'cr', 'preserve'].includes(opts.newline)) throw new UsageError(`无效的 --newline: ${opts.newline}`);
  if (!['remove', 'add', 'preserve'].includes(opts.bom)) throw new UsageError(`无效的 --bom: ${opts.bom}`);
  return { opts, files };
}

const IGNORE = new Set(['node_modules', '.git', 'vendor', 'dist', 'build', '.next', '.cache', '.dsh-tmp']);
const TEXT_EXT = /\.(md|txt|js|mjs|cjs|ts|tsx|jsx|json|jsonc|yml|yaml|toml|ini|cfg|conf|py|sh|ps1|css|html|xml|csv|env)$/i;

function collect(inputs, { noIgnore = false } = {}) {
  const out = [];
  const seen = new Set();
  const add = (p) => {
    const abs = path.resolve(p);
    if (!seen.has(abs)) { seen.add(abs); out.push(abs); }
  };
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!noIgnore && e.isDirectory() && IGNORE.has(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && TEXT_EXT.test(e.name)) add(p);
    }
  };
  for (const f of inputs) {
    let st;
    try { st = fs.statSync(f); }
    catch { throw new UsageError(`路径不存在: ${f}`); }
    if (st.isDirectory()) walk(f);
    else add(f);
  }
  return out;
}

function rel(p) {
  const r = path.relative(process.cwd(), p);
  return r && !r.startsWith('..') ? r.replace(/\\/g, '/') : p;
}

function normOpts(opts) {
  return {
    newline: opts.newline,
    bom: opts.bom,
    finalNewline: opts.finalNewline,
    trailingWhitespace: opts.trailingWhitespace,
    tabWidth: opts.tabWidth,
  };
}

async function main() {
  let parsed;
  try { parsed = parseArgs(process.argv.slice(2)); }
  catch (e) {
    if (e instanceof UsageError) { console.error(`错误: ${e.message}\n\n${HELP}`); process.exitCode = 2; return; }
    throw e;
  }
  const { opts, files } = parsed;
  if (opts.version) { console.log(VERSION); return; }
  if (opts.help) { console.log(HELP); return; }
  if (!files.length) { console.error(`错误: 至少指定一个文件或目录\n\n${HELP}`); process.exitCode = 2; return; }

  const [cmd, ...rest] = files;
  if (!['inspect', 'check', 'fix', 'diff'].includes(cmd)) {
    console.error(`错误: 未知命令 "${cmd}"\n\n${HELP}`);
    process.exitCode = 2;
    return;
  }
  let targets;
  try { targets = collect(rest, { noIgnore: false }); }
  catch (e) {
    if (e instanceof UsageError) { console.error(`错误: ${e.message}`); process.exitCode = 2; return; }
    throw e;
  }

  if (targets.length === 0) { console.error('没有找到可处理的文件。'); process.exitCode = 2; return; }

  const rows = [];
  let needFix = 0;

  for (const file of targets) {
    let raw;
    try { raw = fs.readFileSync(file); }
    catch (e) { rows.push({ file: rel(file), error: e.message }); needFix++; continue; }
    const info = analyze(raw);
    const result = normalize(raw, normOpts(opts));
    const row = {
      file: rel(file),
      encoding: info.encoding,
      bom: info.bom ? info.bom.encoding : 'none',
      newline: info.newlines.style,
      trailingWs: info.trailingWhitespaceLines,
      finalNewline: info.finalNewline,
      changed: result.changed,
      ops: result.ops,
    };

    if (cmd === 'fix' && result.changed && opts.write) {
      try {
        fs.writeFileSync(file, result.buffer);
        row.written = true;
      } catch (e) {
        row.writeError = e.message;
        needFix++; // write failed — still a problem
      }
    } else if (result.changed && !(cmd === 'fix' && opts.write)) {
      needFix++;
    }
    rows.push(row);
  }

  if (cmd === 'diff') {
    const file = targets[0];
    const raw = fs.readFileSync(file);
    const out = normalize(raw, normOpts(opts));
    const changes = lineDiff(raw.toString('utf8'), out.buffer.toString('utf8'));
    for (const c of changes) console.log(`${c.type} ${c.text}`);
    process.exitCode = out.changed ? 1 : 0;
    return;
  }

  if (opts.json) {
    console.log(JSON.stringify({ command: cmd, ok: needFix === 0, files: rows }, null, 2));
  } else if (cmd === 'inspect') {
    for (const r of rows) {
      if (r.error) { console.error(`✗ ${r.file}: ${r.error}`); continue; }
      console.log(`${r.file}`);
      console.log(`  编码: ${r.encoding}  BOM: ${r.bom}  换行: ${r.newline}`);
      console.log(`  行尾空白: ${r.trailingWs} 行  末换行: ${r.finalNewline ? '有' : '无'}  ${r.changed ? '(需规范化)' : '(已规范)'}`);
    }
  } else {
    const shown = opts.quiet ? rows.filter((r) => r.changed || r.error) : rows;
    for (const r of shown) {
      if (r.error) { console.error(`✗ ${r.file}: ${r.error}`); continue; }
      const mark = r.changed ? (r.written ? '✓' : '!') : '=';
      console.log(`${mark} ${r.file}  ${r.changed ? r.ops.join(', ') : '已符合规范'}${r.written ? '  [已写入]' : ''}`);
    }
    if (!opts.quiet) {
      const action = cmd === 'fix' ? (opts.write ? '已修正' : '待修正') : '需规范化';
      console.log(`\n${rows.length} 个文件,${needFix} 个${action}${cmd === 'fix' && !opts.write ? '(dry-run,加 --write 才写入)' : ''}`);
    }
  }

  // `inspect` is a query: reporting a file that needs normalization is not a
  // failure. Only check/fix signal nonconformance through the exit code.
  process.exitCode = (cmd !== 'inspect' && needFix > 0) ? 1 : 0;
}

await main();
