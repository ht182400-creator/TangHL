/**
 * TScript 解释器（通达信风格指标脚本）
 * ------------------------------------------------------------------
 * 之前「AI 写指标」只到「生成一段文本」为止：
 * `POST /api/agent/tscript` 返回代码，图表引擎**根本不执行**，
 * 界面上也只有一句「暂不支持粘贴脚本绘制」——
 * 官网有的能力我们整条链是断的（P0）。
 *
 * 这里补上缺失的最后一环：**把 TScript 真算出来**。
 *
 * 支持的语法（与 Agent 生成器产出的代码完全对齐）：
 *   - 赋值：`NAME: 表达式;`（NAME 可用中文）
 *   - 变量：CLOSE / OPEN / HIGH / LOW / VOL / AMOUNT / LC（昨收）及 C/O/H/L/V 别名
 *   - 函数：MA EMA SMA REF HHV LLV STD SUM ABS SQRT LOG POW MAX MIN ROUND
 *           CROSS IF COUNT EVERY EXIST BARSLAST CONST
 *   - 运算符：+ - * / %、比较（> < >= <= = <> !=）、逻辑（AND OR NOT / && || !）
 *   - 窗格指令：`// @pane: sub` 把后续语句画到副图，默认画在主图
 *
 * 取值约定（与项目其它部分一致）：
 *   - 任何缺失值都用 `null` 表示，**不用 0 冒充**；
 *   - 窗口类函数在窗口未满或窗口内有缺失时返回 null；
 *   - 除零返回 null，不返回 Infinity。
 */

import type { Bar } from './types';

/** 一条序列（与 K 线等长，null = 该点无值） */
export type Series = (number | null)[];

/** 画到主图还是副图 */
export type TscriptPane = 'main' | 'sub';

/** 一条错误（带源码行号） */
export interface TscriptError {
  /** 源码行号（1 起） */
  line: number;
  message: string;
}

/** 脚本算出来的一条输出线 */
export interface TscriptOutput {
  name: string;
  pane: TscriptPane;
  /**
   * 所属的 `@pane` 指令块序号（0 起）。
   * 每写一条 `// @pane: sub` 就是新开一个副图 ——
   * 这样 0/1 的信号线（金叉/死叉）能拿到自己的坐标轴，
   * 不会和 MACD 的 ±50 挤在同一根轴上变成一条看不见的贴底线。
   */
  group: number;
  values: Series;
}

/** 解释结果 */
export interface TscriptResult {
  outputs: TscriptOutput[];
  errors: TscriptError[];
}

/* ================================================================== */
/* 词法                                                                */
/* ================================================================== */

type Tok =
  | { t: 'num'; v: number }
  | { t: 'id'; v: string }
  | { t: 'op'; v: string }
  | { t: 'eof' };

const TWO_CHAR_OPS = ['>=', '<=', '==', '<>', '!=', '&&', '||'];
const ONE_CHAR_OPS = ['>', '<', '=', '+', '-', '*', '/', '%', '(', ')', ',', ';', ':'];

const isDigit = (c: string): boolean => c >= '0' && c <= '9';
/** 标识符：字母 / 下划线 / 中文（通达信允许中文输出名，如「均线: MA(C,5);」） */
const isIdentStart = (c: string): boolean =>
  /[A-Za-z_]/.test(c) || /[\u4e00-\u9fa5]/.test(c);
const isIdentPart = (c: string): boolean => isIdentStart(c) || isDigit(c);

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\r' || c === '\n') {
      i += 1;
      continue;
    }
    if (isDigit(c) || (c === '.' && isDigit(src[i + 1] ?? ''))) {
      let j = i;
      while (j < src.length && (isDigit(src[j]) || src[j] === '.')) j += 1;
      const v = Number(src.slice(i, j));
      if (!Number.isFinite(v)) throw new Error(`无法解析的数字「${src.slice(i, j)}」`);
      out.push({ t: 'num', v });
      i = j;
      continue;
    }
    if (isIdentStart(c)) {
      let j = i;
      while (j < src.length && isIdentPart(src[j])) j += 1;
      out.push({ t: 'id', v: src.slice(i, j).toUpperCase() });
      i = j;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (TWO_CHAR_OPS.includes(two)) {
      out.push({ t: 'op', v: two });
      i += 2;
      continue;
    }
    if (ONE_CHAR_OPS.includes(c)) {
      out.push({ t: 'op', v: c });
      i += 1;
      continue;
    }
    throw new Error(`无法识别的字符「${c}」`);
  }
  out.push({ t: 'eof' });
  return out;
}

/* ================================================================== */
/* 语法                                                                */
/* ================================================================== */

type Node =
  | { k: 'num'; v: number }
  | { k: 'var'; name: string }
  | { k: 'call'; name: string; args: Node[] }
  | { k: 'bin'; op: string; l: Node; r: Node }
  | { k: 'un'; op: string; e: Node };

interface Stmt {
  name: string;
  expr: Node;
  pane: TscriptPane;
  /** 所属的 `@pane` 指令块序号 */
  group: number;
  line: number;
}

class Parser {
  private pos = 0;
  constructor(private toks: Tok[]) {}

  private peek(): Tok {
    return this.toks[this.pos];
  }

  private peekAt(offset: number): Tok {
    return this.toks[Math.min(this.pos + offset, this.toks.length - 1)];
  }

  /**
   * 该标识符是否是**运算符关键字**而不是函数名。
   *
   * `AND` / `OR` / `NOT` 既能当二元运算符（`A>1 AND B>2`），
   * 也能当函数（`AND(A>1, B>2)`）——
   * 后面紧跟 `(` 时必须按函数解析，否则会把 `AND(` 的左括号吃掉。
   */
  private isKeywordOp(name: string, offset = 0): boolean {
    const t = this.peekAt(offset);
    if (t.t !== 'id' || t.v !== name) return false;
    const next = this.peekAt(offset + 1);
    return !(next.t === 'op' && next.v === '(');
  }

  private next(): Tok {
    const t = this.toks[this.pos];
    if (t.t !== 'eof') this.pos += 1;
    return t;
  }

  private expectOp(op: string): void {
    const t = this.next();
    if (t.t !== 'op' || t.v !== op) {
      throw new Error(`缺少「${op}」`);
    }
  }

  private isOp(op: string): boolean {
    const t = this.peek();
    return t.t === 'op' && t.v === op;
  }

  /** 解析一条语句：NAME : EXPR ; */
  parseStatement(): Stmt | null {
    // 允许空语句
    while (this.isOp(';')) this.next();
    const head = this.next();
    if (head.t === 'eof') return null;
    if (head.t !== 'id') throw new Error('语句必须以「输出名:」开头');
    const name = head.v;
    this.expectOp(':');
    const expr = this.parseExpr();
    if (this.isOp(';')) this.next();
    return { name, expr, pane: 'main', group: 0, line: 0 };
  }

  parseExpr(): Node {
    return this.parseOr();
  }

  private parseOr(): Node {
    let l = this.parseAnd();
    for (;;) {
      const t = this.peek();
      if (this.isKeywordOp('OR')) {
        this.next();
        l = { k: 'bin', op: 'OR', l, r: this.parseAnd() };
        continue;
      }
      if (t.t === 'op' && t.v === '||') {
        this.next();
        l = { k: 'bin', op: 'OR', l, r: this.parseAnd() };
        continue;
      }
      return l;
    }
  }

  private parseAnd(): Node {
    let l = this.parseCmp();
    for (;;) {
      const t = this.peek();
      if (this.isKeywordOp('AND')) {
        this.next();
        l = { k: 'bin', op: 'AND', l, r: this.parseCmp() };
        continue;
      }
      if (t.t === 'op' && t.v === '&&') {
        this.next();
        l = { k: 'bin', op: 'AND', l, r: this.parseCmp() };
        continue;
      }
      return l;
    }
  }

  private parseCmp(): Node {
    const l = this.parseAdd();
    const t = this.peek();
    if (t.t === 'op' && ['>', '<', '>=', '<=', '=', '==', '<>', '!='].includes(t.v)) {
      this.next();
      const op = t.v === '==' ? '=' : t.v === '!=' ? '<>' : t.v;
      return { k: 'bin', op, l, r: this.parseAdd() };
    }
    return l;
  }

  private parseAdd(): Node {
    let l = this.parseMul();
    for (;;) {
      const t = this.peek();
      if (t.t === 'op' && (t.v === '+' || t.v === '-')) {
        this.next();
        l = { k: 'bin', op: t.v, l, r: this.parseMul() };
        continue;
      }
      return l;
    }
  }

  private parseMul(): Node {
    let l = this.parseUnary();
    for (;;) {
      const t = this.peek();
      if (t.t === 'op' && (t.v === '*' || t.v === '/' || t.v === '%')) {
        this.next();
        l = { k: 'bin', op: t.v, l, r: this.parseUnary() };
        continue;
      }
      return l;
    }
  }

  private parseUnary(): Node {
    const t = this.peek();
    if (t.t === 'op' && (t.v === '-' || t.v === '+')) {
      this.next();
      return { k: 'un', op: t.v, e: this.parseUnary() };
    }
    if (t.t === 'op' && t.v === '!') {
      this.next();
      return { k: 'un', op: 'NOT', e: this.parseUnary() };
    }
    if (this.isKeywordOp('NOT')) {
      this.next();
      return { k: 'un', op: 'NOT', e: this.parseUnary() };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): Node {
    const t = this.next();
    if (t.t === 'num') return { k: 'num', v: t.v };
    if (t.t === 'op' && t.v === '(') {
      const e = this.parseExpr();
      this.expectOp(')');
      return e;
    }
    if (t.t === 'id') {
      const name = t.v;
      if (this.isOp('(')) {
        this.next();
        const args: Node[] = [];
        if (!this.isOp(')')) {
          for (;;) {
            args.push(this.parseExpr());
            if (this.isOp(',')) {
              this.next();
              continue;
            }
            break;
          }
        }
        this.expectOp(')');
        return { k: 'call', name, args };
      }
      return { k: 'var', name };
    }
    throw new Error('表达式意外结束');
  }
}

/* ================================================================== */
/* 求值                                                                */
/* ================================================================== */

type Val =
  | { kind: 'num'; v: number }
  | { kind: 'series'; s: Series };

const NUM: Val = { kind: 'num', v: 0 };

function toSeries(v: Val, n: number): Series {
  return v.kind === 'num' ? new Array<number | null>(n).fill(v.v) : v.s;
}

/** 把参数当常数取（窗口长度这类参数必须是常数） */
function asConst(v: Val): number | null {
  if (v.kind === 'num') return v.v;
  const s = v.s;
  if (!s.length) return null;
  let first: number | null = null;
  for (const x of s) {
    if (x === null || !Number.isFinite(x)) return null;
    if (first === null) first = x;
    else if (first !== x) return null;
  }
  return first;
}

/** 逐元素二元运算：任一侧缺失 → 结果缺失 */
function zip(a: Series, b: Series, fn: (x: number, y: number) => number | null): Series {
  const n = Math.max(a.length, b.length);
  const out: Series = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    const x = a[i];
    const y = b[i];
    if (x === null || x === undefined || y === null || y === undefined) continue;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    out[i] = fn(x, y);
  }
  return out;
}

/** 一元运算 */
function map1(a: Series, fn: (x: number) => number | null): Series {
  const out: Series = new Array(a.length).fill(null);
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    if (x === null || x === undefined || !Number.isFinite(x)) continue;
    out[i] = fn(x);
  }
  return out;
}

interface FnCtx {
  n: number;
}

type FnImpl = (args: Val[], ctx: FnCtx) => Val;

const num = (v: number): Val => ({ kind: 'num', v });
const ser = (s: Series): Val => ({ kind: 'series', s });

/** 窗口类函数的公共取窗：窗口未满或含缺失 → 整窗无效 */
function windowValues(src: Series, i: number, len: number): number[] | null {
  if (len <= 0) return null;
  if (i < len - 1) return null;
  const out: number[] = [];
  for (let k = i - len + 1; k <= i; k++) {
    const v = src[k];
    if (v === null || v === undefined || !Number.isFinite(v)) return null;
    out.push(v);
  }
  return out;
}

const FUNCS: Record<string, FnImpl> = {
  /* ---- 均线类 ---- */
  MA: (args, ctx) => {
    const x = toSeries(args[0] ?? NUM, ctx.n);
    const len = asConst(args[1] ?? NUM) ?? 0;
    const out: Series = new Array(ctx.n).fill(null);
    if (len <= 0) return ser(out);
    for (let i = 0; i < ctx.n; i++) {
      const w = windowValues(x, i, len);
      if (!w) continue;
      out[i] = w.reduce((a, b) => a + b, 0) / w.length;
    }
    return ser(out);
  },
  EMA: (args, ctx) => {
    const x = toSeries(args[0] ?? NUM, ctx.n);
    const len = asConst(args[1] ?? NUM) ?? 0;
    const out: Series = new Array(ctx.n).fill(null);
    if (len <= 0) return ser(out);
    const alpha = 2 / (len + 1);
    let prev: number | null = null;
    for (let i = 0; i < ctx.n; i++) {
      const v = x[i];
      if (v === null || v === undefined || !Number.isFinite(v)) {
        prev = null;
        continue;
      }
      prev = prev === null ? v : alpha * v + (1 - alpha) * prev;
      out[i] = prev;
    }
    return ser(out);
  },
  SMA: (args, ctx) => {
    const x = toSeries(args[0] ?? NUM, ctx.n);
    const len = asConst(args[1] ?? NUM) ?? 0;
    const m = asConst(args[2] ?? NUM) ?? 1;
    const out: Series = new Array(ctx.n).fill(null);
    if (len <= 0 || m <= 0) return ser(out);
    let prev: number | null = null;
    for (let i = 0; i < ctx.n; i++) {
      const v = x[i];
      if (v === null || v === undefined || !Number.isFinite(v)) {
        prev = null;
        continue;
      }
      prev = prev === null ? v : (m * v + (len - m) * prev) / len;
      out[i] = prev;
    }
    return ser(out);
  },

  /* ---- 引用与窗口统计 ---- */
  REF: (args, ctx) => {
    const x = toSeries(args[0] ?? NUM, ctx.n);
    const n = asConst(args[1] ?? NUM) ?? 0;
    const out: Series = new Array(ctx.n).fill(null);
    if (n < 0) return ser(out);
    for (let i = n; i < ctx.n; i++) out[i] = x[i - n];
    return ser(out);
  },
  HHV: (args, ctx) => {
    const x = toSeries(args[0] ?? NUM, ctx.n);
    const len = asConst(args[1] ?? NUM) ?? 0;
    const out: Series = new Array(ctx.n).fill(null);
    for (let i = 0; i < ctx.n; i++) {
      const w = windowValues(x, i, len);
      if (!w) continue;
      out[i] = Math.max(...w);
    }
    return ser(out);
  },
  LLV: (args, ctx) => {
    const x = toSeries(args[0] ?? NUM, ctx.n);
    const len = asConst(args[1] ?? NUM) ?? 0;
    const out: Series = new Array(ctx.n).fill(null);
    for (let i = 0; i < ctx.n; i++) {
      const w = windowValues(x, i, len);
      if (!w) continue;
      out[i] = Math.min(...w);
    }
    return ser(out);
  },
  STD: (args, ctx) => {
    const x = toSeries(args[0] ?? NUM, ctx.n);
    const len = asConst(args[1] ?? NUM) ?? 0;
    const out: Series = new Array(ctx.n).fill(null);
    for (let i = 0; i < ctx.n; i++) {
      const w = windowValues(x, i, len);
      if (!w) continue;
      const mean = w.reduce((a, b) => a + b, 0) / w.length;
      const acc = w.reduce((a, b) => a + (b - mean) * (b - mean), 0);
      out[i] = Math.sqrt(acc / w.length);
    }
    return ser(out);
  },
  SUM: (args, ctx) => {
    const x = toSeries(args[0] ?? NUM, ctx.n);
    const len = asConst(args[1] ?? NUM) ?? 0;
    const out: Series = new Array(ctx.n).fill(null);
    for (let i = 0; i < ctx.n; i++) {
      const w = windowValues(x, i, len);
      if (!w) continue;
      out[i] = w.reduce((a, b) => a + b, 0);
    }
    return ser(out);
  },

  /* ---- 数学 ---- */
  ABS: (args, ctx) => ser(map1(toSeries(args[0] ?? NUM, ctx.n), (x) => Math.abs(x))),
  SQRT: (args, ctx) =>
    ser(map1(toSeries(args[0] ?? NUM, ctx.n), (x) => (x < 0 ? null : Math.sqrt(x)))),
  LOG: (args, ctx) =>
    ser(map1(toSeries(args[0] ?? NUM, ctx.n), (x) => (x <= 0 ? null : Math.log(x)))),
  EXP: (args, ctx) => ser(map1(toSeries(args[0] ?? NUM, ctx.n), (x) => Math.exp(x))),
  POW: (args, ctx) => {
    const a = toSeries(args[0] ?? NUM, ctx.n);
    const b = toSeries(args[1] ?? NUM, ctx.n);
    return ser(zip(a, b, (x, y) => {
      const v = Math.pow(x, y);
      return Number.isFinite(v) ? v : null;
    }));
  },
  MAX: (args, ctx) => {
    const a = toSeries(args[0] ?? NUM, ctx.n);
    const b = toSeries(args[1] ?? NUM, ctx.n);
    return ser(zip(a, b, (x, y) => Math.max(x, y)));
  },
  MIN: (args, ctx) => {
    const a = toSeries(args[0] ?? NUM, ctx.n);
    const b = toSeries(args[1] ?? NUM, ctx.n);
    return ser(zip(a, b, (x, y) => Math.min(x, y)));
  },
  ROUND: (args, ctx) => {
    const a = toSeries(args[0] ?? NUM, ctx.n);
    const d = asConst(args[1] ?? NUM) ?? 0;
    const p = 10 ** d;
    return ser(map1(a, (x) => Math.round(x * p) / p));
  },
  CONST: (args, ctx) => {
    const v = asConst(args[0] ?? NUM) ?? 0;
    return ser(new Array<number | null>(ctx.n).fill(v));
  },

  /* ---- 信号 ---- */
  CROSS: (args, ctx) => {
    const a = toSeries(args[0] ?? NUM, ctx.n);
    const b = toSeries(args[1] ?? NUM, ctx.n);
    const out: Series = new Array(ctx.n).fill(0);
    for (let i = 1; i < ctx.n; i++) {
      const a0 = a[i - 1];
      const a1 = a[i];
      const b0 = b[i - 1];
      const b1 = b[i];
      if (a0 === null || a1 === null || b0 === null || b1 === null) continue;
      if (a0 <= b0 && a1 > b1) out[i] = 1;
    }
    return ser(out);
  },
  IF: (args, ctx) => {
    const c = toSeries(args[0] ?? NUM, ctx.n);
    const a = toSeries(args[1] ?? NUM, ctx.n);
    const b = toSeries(args[2] ?? NUM, ctx.n);
    const out: Series = new Array(ctx.n).fill(null);
    for (let i = 0; i < ctx.n; i++) {
      const cv = c[i];
      if (cv === null || cv === undefined || !Number.isFinite(cv)) continue;
      out[i] = cv !== 0 ? a[i] : b[i];
    }
    return ser(out);
  },
  COUNT: (args, ctx) => {
    const c = toSeries(args[0] ?? NUM, ctx.n);
    const len = asConst(args[1] ?? NUM) ?? 0;
    const out: Series = new Array(ctx.n).fill(null);
    for (let i = 0; i < ctx.n; i++) {
      if (i < len - 1) continue;
      let k = 0;
      let ok = true;
      for (let p = i - len + 1; p <= i; p++) {
        const v = c[p];
        if (v === null || v === undefined || !Number.isFinite(v)) {
          ok = false;
          break;
        }
        if (v !== 0) k += 1;
      }
      if (ok) out[i] = k;
    }
    return ser(out);
  },
  EVERY: (args, ctx) => {
    const c = toSeries(args[0] ?? NUM, ctx.n);
    const len = asConst(args[1] ?? NUM) ?? 0;
    const out: Series = new Array(ctx.n).fill(null);
    for (let i = 0; i < ctx.n; i++) {
      if (i < len - 1) continue;
      let all = true;
      let ok = true;
      for (let p = i - len + 1; p <= i; p++) {
        const v = c[p];
        if (v === null || v === undefined || !Number.isFinite(v)) {
          ok = false;
          break;
        }
        if (v === 0) all = false;
      }
      if (ok) out[i] = all ? 1 : 0;
    }
    return ser(out);
  },
  EXIST: (args, ctx) => {
    const c = toSeries(args[0] ?? NUM, ctx.n);
    const len = asConst(args[1] ?? NUM) ?? 0;
    const out: Series = new Array(ctx.n).fill(null);
    for (let i = 0; i < ctx.n; i++) {
      if (i < len - 1) continue;
      let any = false;
      let ok = true;
      for (let p = i - len + 1; p <= i; p++) {
        const v = c[p];
        if (v === null || v === undefined || !Number.isFinite(v)) {
          ok = false;
          break;
        }
        if (v !== 0) any = true;
      }
      if (ok) out[i] = any ? 1 : 0;
    }
    return ser(out);
  },
  BARSLAST: (args, ctx) => {
    const c = toSeries(args[0] ?? NUM, ctx.n);
    const out: Series = new Array(ctx.n).fill(null);
    let last = -1;
    for (let i = 0; i < ctx.n; i++) {
      const v = c[i];
      if (v !== null && v !== undefined && Number.isFinite(v) && v !== 0) last = i;
      out[i] = last >= 0 ? i - last : null;
    }
    return ser(out);
  },

  /* ---- 逻辑（既能写 AND(A,B)，也能写 A AND B）---- */
  AND: (args, ctx) => {
    const a = toSeries(args[0] ?? NUM, ctx.n);
    const b = toSeries(args[1] ?? NUM, ctx.n);
    return ser(zip(a, b, (x, y) => (x !== 0 && y !== 0 ? 1 : 0)));
  },
  OR: (args, ctx) => {
    const a = toSeries(args[0] ?? NUM, ctx.n);
    const b = toSeries(args[1] ?? NUM, ctx.n);
    return ser(zip(a, b, (x, y) => (x !== 0 || y !== 0 ? 1 : 0)));
  },
  NOT: (args, ctx) => ser(map1(toSeries(args[0] ?? NUM, ctx.n), (x) => (x === 0 ? 1 : 0))),
};

/* ================================================================== */
/* 基础变量                                                            */
/* ================================================================== */

function baseEnv(bars: Bar[]): Map<string, Series> {
  const n = bars.length;
  const close = bars.map((b) => (Number.isFinite(b.close) ? b.close : null));
  const open = bars.map((b) => (Number.isFinite(b.open) ? b.open : null));
  const high = bars.map((b) => (Number.isFinite(b.high) ? b.high : null));
  const low = bars.map((b) => (Number.isFinite(b.low) ? b.low : null));
  const vol = bars.map((b) => (Number.isFinite(b.volume) ? b.volume : null));
  const amount = bars.map((b) => (Number.isFinite(b.amount) ? b.amount : null));
  const lc: Series = close.map((_, i) => (i === 0 ? null : close[i - 1]));
  const env = new Map<string, Series>();
  env.set('CLOSE', close);
  env.set('OPEN', open);
  env.set('HIGH', high);
  env.set('LOW', low);
  env.set('VOL', vol);
  env.set('VOLUME', vol);
  env.set('AMOUNT', amount);
  env.set('AMO', amount);
  env.set('LC', lc);
  // 通达信短名别名
  env.set('C', close);
  env.set('O', open);
  env.set('H', high);
  env.set('L', low);
  env.set('V', vol);
  void n;
  return env;
}

/* ================================================================== */
/* 求值器                                                              */
/* ================================================================== */

class Evaluator {
  private env: Map<string, Series>;

  constructor(private bars: Bar[]) {
    this.env = baseEnv(bars);
  }

  evalNode(node: Node): Val {
    switch (node.k) {
      case 'num':
        return num(node.v);
      case 'var': {
        const s = this.env.get(node.name);
        if (!s) throw new Error(`未知变量「${node.name}」`);
        return ser(s);
      }
      case 'call': {
        const fn = FUNCS[node.name];
        if (!fn) throw new Error(`未知函数「${node.name}」`);
        const args = node.args.map((a) => this.evalNode(a));
        return fn(args, { n: this.bars.length });
      }
      case 'un': {
        const v = this.evalNode(node.e);
        const s = toSeries(v, this.bars.length);
        if (node.op === 'NOT') {
          return ser(map1(s, (x) => (x === 0 ? 1 : 0)));
        }
        if (node.op === '-') return ser(map1(s, (x) => -x));
        return ser(s);
      }
      case 'bin': {
        const l = toSeries(this.evalNode(node.l), this.bars.length);
        const r = toSeries(this.evalNode(node.r), this.bars.length);
        switch (node.op) {
          case '+':
            return ser(zip(l, r, (a, b) => a + b));
          case '-':
            return ser(zip(l, r, (a, b) => a - b));
          case '*':
            return ser(zip(l, r, (a, b) => a * b));
          case '/':
            return ser(zip(l, r, (a, b) => (b === 0 ? null : a / b)));
          case '%':
            return ser(zip(l, r, (a, b) => (b === 0 ? null : a % b)));
          case '>':
            return ser(zip(l, r, (a, b) => (a > b ? 1 : 0)));
          case '<':
            return ser(zip(l, r, (a, b) => (a < b ? 1 : 0)));
          case '>=':
            return ser(zip(l, r, (a, b) => (a >= b ? 1 : 0)));
          case '<=':
            return ser(zip(l, r, (a, b) => (a <= b ? 1 : 0)));
          case '=':
            return ser(zip(l, r, (a, b) => (a === b ? 1 : 0)));
          case '<>':
            return ser(zip(l, r, (a, b) => (a !== b ? 1 : 0)));
          case 'AND':
            return ser(zip(l, r, (a, b) => (a !== 0 && b !== 0 ? 1 : 0)));
          case 'OR':
            return ser(zip(l, r, (a, b) => (a !== 0 || b !== 0 ? 1 : 0)));
          default:
            throw new Error(`未知运算符「${node.op}」`);
        }
      }
    }
  }

  define(name: string, s: Series): void {
    this.env.set(name, s);
  }
}

/* ================================================================== */
/* 解析入口                                                            */
/* ================================================================== */

/** 去掉块注释，但保留换行（保证行号不变） */
function stripBlockComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
}

/** 去掉行尾注释 */
function stripLineComment(line: string): string {
  const idx = line.indexOf('//');
  return idx >= 0 ? line.slice(0, idx) : line;
}

export interface TscriptParseResult {
  stmts: Stmt[];
  errors: TscriptError[];
}

/**
 * 解析脚本（不求值）。
 * 每行一条语句（通达信写法）；`// @pane: sub` 指令把后续语句放到副图。
 */
export function parseTscript(code: string): TscriptParseResult {
  const stmts: Stmt[] = [];
  const errors: TscriptError[] = [];
  const lines = stripBlockComments(String(code ?? '')).split(/\r?\n/);
  let pane: TscriptPane = 'main';
  // `@pane` 指令块序号：每条指令开一个新块（哪怕目标画布相同）。
  let group = 0;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNo = i + 1;
    const directive = /^\s*\/\/\s*@pane\s*[:=]\s*(main|sub)\b/i.exec(raw);
    if (directive) {
      pane = directive[1].toLowerCase() as TscriptPane;
      group += 1;
      continue;
    }
    const body = stripLineComment(raw).trim();
    if (!body) continue;
    try {
      const parser = new Parser(tokenize(body));
      const stmt = parser.parseStatement();
      if (!stmt) continue;
      stmt.pane = pane;
      stmt.group = group;
      stmt.line = lineNo;
      stmts.push(stmt);
    } catch (e) {
      errors.push({ line: lineNo, message: (e as Error).message });
    }
  }
  return { stmts, errors };
}

/**
 * 执行脚本。
 * 单条语句出错不会中断整段脚本 —— 出错的那条输出为空序列，其余照常算。
 */
export function evalTscript(code: string, bars: Bar[]): TscriptResult {
  const { stmts, errors } = parseTscript(code);
  const ev = new Evaluator(bars);
  const outputs: TscriptOutput[] = [];
  for (const stmt of stmts) {
    try {
      const v = ev.evalNode(stmt.expr);
      const values = toSeries(v, bars.length);
      ev.define(stmt.name, values);
      outputs.push({ name: stmt.name, pane: stmt.pane, group: stmt.group, values });
    } catch (e) {
      errors.push({ line: stmt.line, message: (e as Error).message });
      const empty: Series = new Array(bars.length).fill(null);
      ev.define(stmt.name, empty);
      outputs.push({ name: stmt.name, pane: stmt.pane, group: stmt.group, values: empty });
    }
  }
  return { outputs, errors };
}

/**
 * 校验脚本（只解析不求值），返回可直接展示给用户的错误列表。
 */
export function validateTscript(code: string): TscriptError[] {
  return parseTscript(code).errors;
}

/** 脚本里的输出名列表（用于「这条脚本会画出哪几条线」） */
export function tscriptOutputNames(code: string): string[] {
  return parseTscript(code).stmts.map((s) => s.name);
}
