/**
 * 内部 secid ↔ 用户可见代码的换算
 * ------------------------------------------------------------------
 * secid 是**内部标识**（市场前缀 + 代码），例如：
 *   `1.000001` 上证指数   `0.000001` 平安银行   `0.399001` 深证成指
 *   `90.BK0475` 某行业板块
 *
 * 注意 `1.000001` 与 `0.000001` 的 6 位代码**完全相同**，
 * 只有市场前缀能把「上证指数」和「平安银行」区分开。
 *
 * 因此界面上**不能直接把 secid 显示给用户**：
 *   1. 暴露内部实现（`1.000001` 这种「市场.代码」不是任何交易所的代码格式）；
 *   2. 更糟的是，纯 6 位代码在指数与个股之间会撞号
 *      （上证指数 000001 与 平安银行 000001 撞号），
 *      所以只显示纯代码也不够，必须带上市场。
 *
 * 统一规则：
 *   - 列表 / 表格 / 标题等**常规位置**：显示 `SH000001` 形式（市场前缀 + 代码），
 *     一眼可辨、不会撞号；
 *   - 搜索框输入、K 线请求等**机器场景**：仍然用 secid，不受影响。
 */

import type { MarketPrefix, SecId } from './types';

/** secid 的市场前缀（`1.600519` → `1`；无前缀时返回空串） */
export function marketOf(secid: SecId): MarketPrefix | '' {
  const i = String(secid).indexOf('.');
  return i > 0 ? (String(secid).slice(0, i) as MarketPrefix) : '';
}

/** secid 的代码部分（`1.600519` → `600519`） */
export function codeOf(secid: SecId): string {
  const s = String(secid);
  const i = s.indexOf('.');
  return i > 0 ? s.slice(i + 1) : s;
}

/** 市场前缀 → 交易所英文缩写 */
const MARKET_ABBR: Record<string, string> = {
  '1': 'SH',
  '0': 'SZ',
  '90': 'BK',
  '100': 'SH',
  '47': 'BJ',
  '115': 'BJ',
};

/** 市场前缀 → 交易所中文名 */
const MARKET_CN: Record<string, string> = {
  '1': '上交所',
  '0': '深交所',
  '90': '板块',
  '100': '上交所',
  '47': '北交所',
  '115': '北交所',
};

/**
 * 用户可见的证券代码：带市场前缀，`1.600519` → `SH600519`。
 * 这是**界面上唯一应该展示的代码形式**。
 */
export function displayCode(secid: SecId): string {
  const m = marketOf(secid);
  const c = codeOf(secid);
  const abbr = MARKET_ABBR[m] ?? m;
  if (!abbr) return c;
  // 板块代码本身已经带 BK 前缀（`90.BK0475`），别拼成 `BKBK0475`
  if (c.startsWith(abbr)) return c;
  return `${abbr}${c}`;
}

/** 交易所中文名（`1.600519` → `上交所`） */
export function marketName(secid: SecId): string {
  return MARKET_CN[marketOf(secid)] ?? '未知市场';
}

/**
 * 界面上展示代码 + 交易所的组合文案。
 * 例：`SH600519 · 上交所`
 */
export function codeLabel(secid: SecId): string {
  return `${displayCode(secid)} · ${marketName(secid)}`;
}
