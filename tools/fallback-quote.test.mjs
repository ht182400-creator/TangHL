/**
 * 腾讯快照 → Quote 字段映射的单元测试。
 * ------------------------------------------------------------------
 * 背景：2026-12-01 全功能测评发现「降级通道静态指标全为 —」——
 * 根因是 txSnapshotToQuote 把换手率 / 量比 / PE / PB / 市值硬编码为 null
 * （注释只考虑了指数场景，但该函数同时服务于个股降级）。
 * 修复后个股从腾讯协议字段解析这些指标，指数按 kind='index' 保持全 null。
 *
 * 测试设计技术：等价类划分（个股有值 / 个股空串 / 指数）+ 边界值
 * （空串、'-'、非法字符串、盘前 stale、市值换算单位）。
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { txSnapshotToQuote } from '../server/fallback.mjs';

/** 构造一份最小可用的腾讯个股快照（索引与协议一致） */
function stockSnapshot(overrides = {}) {
  const f = new Array(60).fill('');
  f[1] = '贵州茅台';
  f[2] = '600519';
  f[3] = '1481.06'; // 现价
  f[4] = '1465.50'; // 昨收
  f[5] = '1464.33'; // 今开
  f[33] = '1486.43'; // 最高
  f[34] = '1450.10'; // 最低
  f[36] = '30860'; // 成交量(手)
  f[37] = '454342'; // 成交额(万)
  f[30] = '20261201150003'; // 时间戳
  f[38] = '0.31'; // 换手率(%)
  f[44] = '18514.46'; // 流通市值(亿)
  f[45] = '18514.46'; // 总市值(亿)
  f[46] = '6.83'; // 市净率
  f[49] = '0.92'; // 量比
  f[52] = '21.54'; // 市盈率(动)
  return Object.assign(f, overrides);
}

test('个股快照：静态指标全部解析成功', () => {
  const q = txSnapshotToQuote(stockSnapshot(), '1.600519', '');
  assert.equal(q.source, 'tencent');
  assert.equal(q.name, '贵州茅台');
  assert.equal(q.price, 1481.06);
  assert.equal(q.turnover, 0.31);
  assert.equal(q.volumeRatio, 0.92);
  assert.equal(q.pe, 21.54);
  assert.equal(q.peCaliber, 'dynamic');
  assert.equal(q.pb, 6.83);
  // 市值腾讯口径「亿」→ 服务端口径「元」：18514.46 亿 = 1.851446e12 元
  assert.equal(q.marketCap, 1851446000000);
  assert.equal(q.floatCap, 1851446000000);
  // 股本 = 市值 ÷ 价格
  assert.equal(q.totalShares, Math.round(1851446000000 / 1481.06));
  assert.equal(q.floatShares, q.totalShares);
});

test('个股快照：字段为空串 / 短横线 / 非法值 → null（不冒充 0）', () => {
  const f = stockSnapshot();
  f[38] = ''; f[49] = '-'; f[52] = 'abc'; f[46] = ''; f[44] = ''; f[45] = '';
  const q = txSnapshotToQuote(f, '1.600519', '');
  assert.equal(q.turnover, null);
  assert.equal(q.volumeRatio, null);
  assert.equal(q.pe, null);
  assert.equal(q.peCaliber, undefined);
  assert.equal(q.pb, null);
  assert.equal(q.marketCap, null);
  assert.equal(q.floatCap, null);
  assert.equal(q.totalShares, null);
  assert.equal(q.floatShares, null);
});

test('指数快照（kind=index）：个股属性字段一律不解析，全部 null', () => {
  // 指数快照在 f[38]/f[44]/f[45]/f[46] 等位置语义与个股不同（实测会带出错误结论），
  // 即使上游给了数值也必须忽略
  const f = stockSnapshot();
  const q = txSnapshotToQuote(f, '1.000001', '上证指数', 'index');
  assert.equal(q.turnover, null);
  assert.equal(q.volumeRatio, null);
  assert.equal(q.pe, null);
  assert.equal(q.pb, null);
  assert.equal(q.marketCap, null);
  assert.equal(q.floatCap, null);
  assert.equal(q.totalShares, null);
  assert.equal(q.floatShares, null);
  // 指数的价格类字段仍正常解析
  assert.equal(q.name, '上证指数');
  assert.equal(q.price, 1481.06);
});

test('盘前 stale（现价 0、昨收有值）：价格回退昨收，涨跌幅为 0，股本按昨收反推', () => {
  const f = stockSnapshot();
  f[3] = '0';
  const q = txSnapshotToQuote(f, '1.600519', '');
  assert.equal(q.stale, true);
  assert.equal(q.price, 1465.5);
  assert.equal(q.change, 0);
  assert.equal(q.pct, 0);
  assert.equal(q.totalShares, Math.round(1851446000000 / 1465.5));
});

test('指数清单入口：fetchIndexFallback / fetchIndexListFallback 不打网络无法直测，此处以 kind 默认值兜底校验', () => {
  // kind 缺省为 stock：直接调用（与 fetchStockSnapshotFallback 的路径一致）
  const q = txSnapshotToQuote(stockSnapshot(), '1.600519', '');
  assert.equal(q.marketCap, 1851446000000);
});
