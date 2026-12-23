# text-norm

> **已并入 [devkit](https://github.com/JAKE1266/devkit)，请使用 `devkit norm`** — 本仓库保留为历史参考。
> **Merged into [devkit](https://github.com/JAKE1266/devkit)** — use `devkit norm` (zero-dependency Node.js CLI).

> 零依赖的文本编码 / 换行符探测与规范化工具 —— 找出 CRLF/LF 混用、BOM、行尾空白、Tab 缩进，检查或原地修正。

## 为什么需要它

跨平台协作里最不起眼也最烦人的问题：

- Windows 提交的 CRLF 到了 Linux 变成整文件 diff
- 某个编辑器偷偷加了 UTF-8 BOM，脚本第一行解析失败
- 行尾空格和 Tab 混用，code review 全是噪音
- 文件末尾少了换行，git 提示 `\ No newline at end of file`

现有工具要么只做其中一件（`dos2unix`），要么依赖第三方库。`text-norm` 用一个零依赖 CLI 覆盖全部，并且**默认 dry-run**——先看会改什么，再决定要不要写。

## 快速开始

```bash
git clone https://github.com/JAKE1266/text-norm.git
cd text-norm
node cli.js inspect .

# 或全局安装
npm install -g .
text-norm check . --newline lf
```

## 命令

### `inspect` —— 查看状态（只读，永远退出 0）

```bash
$ text-norm inspect README.md src/*.js
README.md
  编码: utf-8  BOM: none  换行: CRLF
  行尾空白: 3 行  末换行: 有  (需规范化)
src/a.js
  编码: utf-8  BOM: utf-8  换行: LF
  行尾空白: 0 行  末换行: 有  (需规范化)
```

### `check` —— 检查是否符合规范（不改文件）

```bash
$ text-norm check . --newline lf
! src/a.js  newline:lf, bom:remove
= README.md  已符合规范

2 个文件,1 个需规范化
```

### `fix` —— 原地规范化（默认 dry-run）

```bash
$ text-norm fix .               # 只预览，不写盘
$ text-norm fix . --write       # 真正写入
$ text-norm fix . --write --tab-width 2
```

### `diff` —— 查看规范化前后的逐行差异

```bash
$ text-norm diff README.md
- a
+ a
- b
+ b
```

## 选项

| 选项 | 说明 |
|---|---|
| `--newline lf\|crlf\|cr\|preserve` | 目标换行风格（默认 `lf`） |
| `--bom remove\|add\|preserve` | BOM 处理（默认 `remove`） |
| `--no-final-newline` | 去掉末尾换行（默认保证有一个） |
| `--preserve-final` | 保留原有末换行状态 |
| `--keep-trailing-ws` | 不去掉行尾空白 |
| `--tab-width n` | 把行首 Tab 转为 n 个空格 |
| `--write` | `fix` 真正写入（默认 dry-run） |
| `--json` / `--quiet` | 机器可读输出 / 只显示有问题的文件 |

处理目录时默认忽略 `node_modules`、`.git`、`dist`、`build` 等。

## 探测能力

- **BOM**：UTF-8 / UTF-16 LE/BE / UTF-32 LE/BE（按长度优先匹配，避免 UTF-16 误判 UTF-32）
- **编码**：BOM → NUL 模式 → UTF-8 有效性 → unknown
  - 关键点：**NUL 模式检查必须先于 UTF-8 有效性**，因为 NUL 是合法 UTF-8 码点，UTF-16 的 ASCII 文本也能通过 `isUtf8Valid`
  - UTF-16BE 通过交换字节对后解码
  - UTF-32 按 4 字节码点解码
- **换行**：CRLF / LF / CR / mixed / none，UTF-16 下按码元重新统计
- **卫生状况**：行尾空白行数、末换行、行首 Tab/空格混用

## 作为库使用

```js
import { analyze, detectBom, detectEncoding } from 'text-norm/detect';
import { normalize, normalizeNewlines, lineDiff } from 'text-norm/normalize';

const info = analyze(fs.readFileSync('a.js'));
console.log(info.newlines.style); // 'CRLF'

const { buffer, changed, ops } = normalize(raw, {
  newline: 'lf', bom: 'remove', finalNewline: true, tabWidth: 2,
});
```

## 设计取舍

**默认 dry-run。** 编码规范化可能触发大范围 diff，`fix` 不写盘，除非明确给 `--write`。

**inspect 永远退出 0。** 它是查询命令，报告「需规范化」不是错误；只有 `check`/`fix` 用退出码表示不符合规范。

**已检查 ≠ 已跳过。** 这是从姊妹项目 `md-linkcheck` 迁移来的统计纪律——每个文件明确归类。

## 文件结构

```
text-norm/
├── cli.js               命令行入口
├── lib/
│   ├── detect.js        BOM / 编码 / 换行 / 卫生探测
│   └── normalize.js     规范化操作 + 逐行 LCS diff
└── test/
    ├── detect.test.mjs    18 项
    ├── normalize.test.mjs 21 项
    └── cli.test.mjs       19 项(真实进程 E2E)
```

## 测试

```bash
npm test
```

58 项测试，含 19 项真实进程 E2E。

## License

MIT
