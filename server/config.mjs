/**
 * 糖葫芦 Web 版 · 数据源配置
 * ------------------------------------------------------------------
 * 所有可调参数集中于此，业务代码禁止使用裸字符串 / 裸数字。
 * 数据源优先级参考 deepthinkcomp_stock/config.py：
 * 本地通达信是历史 K 线的权威源；腾讯负责实时报价；新浪作为在线兜底。
 */

import path from 'node:path';

/** 默认通达信 vipdoc 目录（与 deepthinkcomp_stock/config.py 的 TDX_ROOT 一致） */
export const DEFAULT_TDX_ROOT = path.join('D:', 'new_tdx64', 'vipdoc');

/**
 * 获取通达信 vipdoc 根目录。
 * 每次调用都读环境变量，便于测试注入临时目录、也便于换机器部署。
 * @returns {string} vipdoc 绝对路径
 */
export function getTdxRoot() {
  return process.env.TDX_ROOT || DEFAULT_TDX_ROOT;
}

/**
 * 数据源优先级链。
 * - kline / intraday：本地通达信 → 腾讯 → 新浪 → 东财（东财仅作最后兜底，覆盖板块与极新标的）
 * - quote：通达信 .day 只有日线收盘，没有实时 tick，因此报价链以腾讯打头；
 *   本地通达信在最后一级提供「昨收」离线兜底（与 deepthinkcomp_stock 的
 *   TdxSource.get_quote → NotImplementedError 语义一致，只是这里更保守地给出 stale 报价）。
 */
export const SOURCE_CHAINS = Object.freeze({
  kline: Object.freeze(['tdx', 'tencent', 'sina', 'eastmoney']),
  intraday: Object.freeze(['tdx', 'tencent', 'sina', 'eastmoney']),
  quote: Object.freeze(['tencent', 'sina', 'tdx', 'eastmoney']),
});

/** 通达信 .day 单条记录字节数：<iiiiifii = 4*5 + 4 + 4 + 4 = 32 */
export const TDX_DAY_RECORD_BYTES = 32;

/** 通达信 .lc1 单条记录字节数：<HHfffffII = 2+2+4*5+4+4 = 32 */
export const TDX_MIN_RECORD_BYTES = 32;

/** .day 价格字段放大倍数（存整数分） */
export const TDX_PRICE_SCALE = 100;

/** 日线聚合为周线的根数（与 deepthinkcomp_stock/sources/tdx.py 的 aggregate 一致） */
export const TDX_WEEK_BARS = 5;

/** 日线聚合为月线的根数 */
export const TDX_MONTH_BARS = 22;

/** klt → 通达信 .lc1 聚合周期（每根含多少条 1 分钟记录） */
export const TDX_MINUTE_PERIODS = Object.freeze({
  1: 1,
  5: 5,
  15: 15,
  30: 30,
  60: 60,
});

/** 东财 klt → 通达信周期标识 */
export const TDX_KLT_PERIOD = Object.freeze({
  101: 'day',
  102: 'week',
  103: 'month',
  1: 'minute',
  5: 'minute',
  15: 'minute',
  30: 'minute',
  60: 'minute',
});

/** 通达信目录名 */
export const TDX_LDAY_DIR = 'lday';
export const TDX_MINLINE_DIR = 'minline';

/** 通达信文件扩展名 */
export const TDX_DAY_EXT = '.day';
export const TDX_MIN_EXT = '.lc1';

/** 本地成交量单位：股 → 手（前端 Bar.volume 统一为手） */
export const TDX_VOL_SHARE_PER_LOT = 100;

/**
 * 日线成交量量纲自动判定的容差。
 * 实测本机 .day 的 vol 是「股」（amount / close ≈ vol），而部分资料/版本写的是「手」，
 * 因此用最后一根的 amount/close 与 vol 比对：接近则按股处理并 /100，否则按手处理。
 */
export const TDX_VOL_UNIT_TOLERANCE = 0.2;

/** 小数保留位数 */
export const PRICE_DIGITS = 2;

/** 一天毫秒数（日期区间过滤的上界用） */
export const DAY_MS = 86_400_000;

/** 北京时间偏移（毫秒），把本地时间字符串按东八区解析为时间戳 */
export const CN_TZ_OFFSET_MS = 8 * 3_600_000;
