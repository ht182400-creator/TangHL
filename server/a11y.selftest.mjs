/**
 * 糖葫芦 Web 版 · 可访问性与配色静态自检
 * ------------------------------------------------------------------
 * 依据：WCAG 2.2
 *   · 1.4.3 对比度最低（Level AA）—— 正文 4.5:1 / 大字 3:1
 *   · 1.4.11 非文本对比度（Level AA）—— 图形对象 3:1
 *   · 1.4.1 用途颜色 —— 涨跌色必须能靠颜色以外的信息区分（本模块只查对比度）
 *
 * 为什么需要这个模块（浏览器审计覆盖不到的部分）：
 *   浏览器审计只能在**当前渲染状态**下测样式，
 *   而 `:hover` / `:focus` / `.is-on` 这些**状态样式**在自动化里无法触发 ——
 *   于是「悬停时才变色的文字」永远是审计盲区。
 *   本模块直接解析 `src/styles/app.css` 的规则表，
 *   把「同一条规则里同时声明了 color 与 background」的组合拿出来算对比度，
 *   状态样式也一样被覆盖。
 *
 * 为什么放在服务端而不是 `src/`：
 *   `src/` 下不能用 `node:fs`（项目没有 @types/node，且明确禁止新增依赖）。
 *
 * 运行方式：node server/a11y.selftest.mjs
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');

/* ============================ 颜色工具 ============================ */

function parseColor(input) {
  const s = String(input || '').trim();
  if (!s || s === 'transparent' || s === 'none' || s === 'currentColor' || s === 'inherit') return null;
  if (s.startsWith('#')) {
    let h = s.slice(1);
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (h.length === 6) {
      return {
        r: parseInt(h.slice(0, 2), 16),
        g: parseInt(h.slice(2, 4), 16),
        b: parseInt(h.slice(4, 6), 16),
        a: 1,
      };
    }
    if (h.length === 8) {
      return {
        r: parseInt(h.slice(0, 2), 16),
        g: parseInt(h.slice(2, 4), 16),
        b: parseInt(h.slice(4, 6), 16),
        a: parseInt(h.slice(6, 8), 16) / 255,
      };
    }
    return null;
  }
  const m = /^rgba?\(([^)]+)\)$/i.exec(s);
  if (m) {
    const p = m[1].split(/[,\s/]+/).filter(Boolean).map(Number);
    if (p.length < 3 || p.some((v) => !Number.isFinite(v))) return null;
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  }
  return null;
}

/** 把半透明色叠在底色上（alpha 合成） */
function over(fg, bg) {
  if (!fg) return null;
  const a = fg.a === undefined ? 1 : fg.a;
  if (a >= 0.999) return { r: fg.r, g: fg.g, b: fg.b, a: 1 };
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1,
  };
}

function lum(c) {
  const f = [c.r, c.g, c.b].map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2];
}

function ratio(fg, bg) {
  const L1 = lum(fg);
  const L2 = lum(bg);
  return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
}

const hex = (c) =>
  `#${[c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

/* ============================ CSS 解析 ============================ */

/** 去掉注释 */
function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/** 解析 CSS 变量块：`selector { --name: value; ... }` */
function parseTokenBlocks(css) {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    const selector = m[1].trim();
    const body = m[2];
    const vars = {};
    const vre = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;
    let v;
    while ((v = vre.exec(body))) vars[v[1]] = v[2].trim();
    if (Object.keys(vars).length) out.push({ selector, vars });
  }
  return out;
}

/** 解析规则块：`selector { prop: value; ... }` */
function parseRules(css) {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    let selector = m[1].trim();
    // 去掉 @media 之类的前缀，只留最后一个选择器片段
    selector = selector.replace(/^@[^{]*?(?=\.)/, '').trim();
    if (!selector || selector.startsWith('@')) continue;
    const decls = {};
    const dre = /([a-z-]+)\s*:\s*([^;]+)/gi;
    let d;
    while ((d = dre.exec(m[2]))) decls[d[1].toLowerCase()] = d[2].trim();
    out.push({ selector, decls });
  }
  return out;
}

/* ============================ 主题装配 ============================ */

const tokensCss = stripComments(readFileSync(join(ROOT, 'src/styles/tokens.css'), 'utf8'));
const appCss = stripComments(readFileSync(join(ROOT, 'src/styles/app.css'), 'utf8'));

const blocks = parseTokenBlocks(tokensCss);
const rootBlock = blocks.find((b) => b.selector === ':root');
const lightBlock = blocks.find((b) => b.selector.includes("data-theme='light'") || b.selector.includes('data-theme="light"'));

if (!rootBlock) throw new Error('tokens.css 里找不到 :root 变量块');

/** 深色 / 浅色两套变量（浅色块覆盖深色块） */
function themeTokens(theme) {
  const t = { ...rootBlock.vars };
  if (theme === 'light' && lightBlock) Object.assign(t, lightBlock.vars);
  return t;
}

const rules = parseRules(appCss);

/** 解析一个 CSS 值（可能是 var(--x) 或字面色） */
function resolve(value, tokens, base) {
  if (!value) return null;
  const v = value.trim();
  const vm = /^var\(\s*(--[a-z0-9-]+)\s*\)$/i.exec(v);
  if (vm) {
    let raw = tokens[vm[1]];
    if (raw === undefined) return null;
    // 变量里可能再引用变量（最多解 4 层）
    let depth = 0;
    while (depth < 4) {
      const inner = /^var\(\s*(--[a-z0-9-]+)\s*\)$/i.exec(raw.trim());
      if (!inner) break;
      const next = tokens[inner[1]];
      if (next === undefined) return null;
      raw = next;
      depth++;
    }
    const c = parseColor(raw);
    return c ? over(c, base) : null;
  }
  const c = parseColor(v);
  return c ? over(c, base) : null;
}

/** 规则里的 font-size（px / rem），用于判断是否属于 WCAG「大字」 */
function fontPx(decls) {
  const fs = decls['font-size'];
  if (!fs) return null;
  const m = /^([\d.]+)(px|rem|em)?$/i.exec(fs.trim());
  if (!m) return null;
  const n = parseFloat(m[1]);
  if (!Number.isFinite(n)) return null;
  if ((m[2] || 'px').toLowerCase() === 'rem') return n * 16;
  return n;
}

/* ============================ 断言框架 ============================ */

let ok = true;
const details = [];

function check(name, cond, extra = '') {
  details.push(`${cond ? '✓' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) ok = false;
}

/* ============================ 1. 令牌级对比度 ============================ */

/**
 * 需要作为「正文」使用的令牌，在两套主题的页面底 / 卡片底上都要 ≥ 4.5:1。
 * 这些令牌在样式表里被大量用作小字号文字（表头、统计标签、徽标）。
 */
const TEXT_TOKENS = ['--text-1', '--text-2', '--text-3', '--ink', '--ink-2', '--accent-ink', '--rise', '--fall', '--mark', '--flat'];

for (const theme of ['dark', 'light']) {
  const tokens = themeTokens(theme);
  const page = resolve('var(--bg-0)', tokens, { r: 255, g: 255, b: 255, a: 1 });
  const card = resolve('var(--surface-solid)', tokens, page);
  /*
   * 第三块底色：**外壳底色**（--surface-dim，顶栏与左轨用）。
   * 左轨的图标与标签压在这上面，只按页面底/卡片底测会漏掉
   * 「浅色主题下左轨读不清」这一类问题（实测 #dfe4ec 上只有 4.10:1）。
   */
  const chrome = resolve('var(--surface-dim)', tokens, page);
  for (const tk of TEXT_TOKENS) {
    const fg = resolve(`var(${tk})`, tokens, card);
    if (!fg) {
      check(`${theme} 主题：令牌 ${tk} 可解析`, false);
      continue;
    }
    const rp = ratio(fg, page);
    const rc = ratio(fg, card);
    const rx = ratio(fg, chrome);
    const need = 4.5;
    check(
      `${theme} 主题：文字令牌 ${tk} 在页面底/卡片底/外壳底均 ≥ 4.5:1`,
      rp >= need && rc >= need && rx >= need,
      `页面底 ${rp.toFixed(2)} / 卡片底 ${rc.toFixed(2)} / 外壳底 ${rx.toFixed(2)}（${hex(fg)}）`,
    );
  }
}

/* ============================ 2. 规则级对比度 ============================ */

/**
 * 规则级检查：同一条规则里声明了 `color` 与 `background(-color)` 的，
 * 文字颜色必须与该背景有足够对比度。
 *
 * 背景没写在同一条规则里时（继承父级），按**最坏情况**检查：
 * 页面底与卡片底都算一遍，取更差的那个 —— 宁可报多也不漏报。
 */
const IGNORE_SELECTOR = /::|tooltip|placeholder/i;

for (const theme of ['dark', 'light']) {
  const tokens = themeTokens(theme);
  const page = resolve('var(--bg-0)', tokens, { r: 255, g: 255, b: 255, a: 1 });
  const card = resolve('var(--surface-solid)', tokens, page);
  const violations = [];

  for (const rule of rules) {
    if (IGNORE_SELECTOR.test(rule.selector)) continue;
    const colorDecl = rule.decls.color;
    if (!colorDecl) continue;
    const bgDecl = rule.decls.background || rule.decls['background-color'];
    const fg = resolve(colorDecl, tokens, card);
    if (!fg) continue;

    const size = fontPx(rule.decls);
    const weight = Number(rule.decls['font-weight'] || 0);
    const large = size !== null && (size >= 24 || (size >= 18.66 && weight >= 700));
    const need = large ? 3 : 4.5;

    let bg;
    if (bgDecl && !/gradient|url\(/i.test(bgDecl)) {
      bg = resolve(bgDecl, tokens, card);
      if (!bg) continue;
    } else {
      // 没有自己的背景 → 对页面底与卡片底取更差的一个
      bg = ratio(fg, page) <= ratio(fg, card) ? page : card;
    }
    const r = ratio(fg, bg);
    if (r < need) {
      violations.push({
        selector: rule.selector,
        ratio: Number(r.toFixed(2)),
        need,
        fg: hex(fg),
        bg: hex(bg),
      });
    }
  }

  check(
    `${theme} 主题：CSS 规则里的「文字色 vs 背景色」全部达标（含 hover / .is-on 状态）`,
    violations.length === 0,
    violations.length
      ? `${violations.length} 条不合格：` +
          violations
            .slice(0, 6)
            .map((v) => `${v.selector} ${v.fg} on ${v.bg} = ${v.ratio}:1（需 ${v.need}）`)
            .join(' | ')
      : `共检查 ${rules.length} 条规则`,
  );
}

/* ============================ 3. 图表调色板 vs 画布底 ============================ */

/**
 * 图表是 canvas 画的，颜色**不经过 CSS 变量**，
 * 所以这里直接检查 `src/chart/theme.ts` 里的两套主题：
 * 折线/柱/点这类图形对象与画布底的对比度必须 ≥ 3:1（WCAG 1.4.11）。
 *
 * 只取**前景色**（序列/指标线/象限点/涨跌/主色/文字）——
 * 画布底色本身与自己的对比度必然是 1:1，不能混进来。
 */
{
  const themeTs = readFileSync(join(ROOT, 'src/chart/theme.ts'), 'utf8');

  /** 取 `key: { ... }` 里的内容（大括号配对） */
  const block = (body, key) => {
    const m = new RegExp(`${key}\\s*:\\s*\\{`).exec(body);
    if (!m) return '';
    let i = m.index + m[0].length;
    let depth = 1;
    while (i < body.length && depth > 0) {
      if (body[i] === '{') depth++;
      else if (body[i] === '}') depth--;
      i++;
    }
    return body.slice(m.index + m[0].length, i - 1);
  };
  /** 取 `key: [ ... ]` 里的内容 */
  const arr = (body, key) => {
    const m = new RegExp(`${key}\\s*:\\s*\\[`).exec(body);
    if (!m) return '';
    const end = body.indexOf(']', m.index);
    return end < 0 ? '' : body.slice(m.index, end + 1);
  };
  /** 取 `key: '...'` 的值 */
  const one = (body, key) => {
    const m = new RegExp(`${key}\\s*:\\s*'([^']*)'`).exec(body);
    return m ? m[1] : '';
  };

  const FOREGROUND_SCALARS = ['up', 'down', 'primary', 'text', 'textSub', 'crosshairLabel', 'crosshairText'];

  for (const name of ['DARK_THEME', 'LIGHT_THEME']) {
    const start = themeTs.indexOf(`export const ${name}: ChartTheme = {`);
    if (start < 0) {
      check(`${name}：可在 theme.ts 中定位`, false);
      continue;
    }
    const end = themeTs.indexOf('\n};', start);
    const body = themeTs.slice(start, end);
    const canvasBg = one(body, 'canvasBg');
    const bg = parseColor(canvasBg);
    if (!bg) {
      check(`${name}：可解析画布底色`, false, canvasBg);
      continue;
    }
    const parts = [
      ...arr(body, 'series'),
      ...arr(body, 'overlay'),
      block(body, 'indicator'),
      block(body, 'quad'),
    ];
    for (const k of FOREGROUND_SCALARS) parts.push(one(body, k));
    const colors = [...new Set(parts.flatMap((p) => [...p.matchAll(/'(#[0-9a-fA-F]{3,6}|rgba?\([^)]*\))'/g)].map((m) => m[1])))];
    const bad = [];
    for (const c of colors) {
      const fg = parseColor(c);
      if (!fg) continue;
      const r = ratio(fg, bg);
      if (r < 3) bad.push(`${c} ${r.toFixed(2)}:1`);
    }
    check(
      `${name}：图表前景色与画布底色对比度均 ≥ 3:1（WCAG 1.4.11）`,
      bad.length === 0,
      bad.length ? bad.join(' | ') : `${colors.length} 个前景色，画布底 ${canvasBg}`,
    );
  }
}

/* ============================ 4. 输出 ============================ */

export function runA11ySelfTest() {
  return { ok, details };
}

if (process.argv[1] && process.argv[1].endsWith('a11y.selftest.mjs')) {
  const r = runA11ySelfTest();
  for (const d of r.details) console.log(d);
  console.log(r.ok ? '\n可访问性静态自检通过' : '\n可访问性静态自检未通过');
  process.exit(r.ok ? 0 : 1);
}
