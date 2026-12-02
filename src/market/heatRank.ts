/**
 * 热力榜（非面积视图）
 * ------------------------------------------------------------------
 * 用户反馈 Treemap 在两个场景不好用：
 *   - 布局页窗格太窄，两级 treemap 挤成一条竖带，文字全是叠的；
 *   - 全市场页在后台加载后偶发只剩 fx 框的黑屏。
 *
 * 这里提供第二种、更「读数友好」的呈现：按涨跌幅排序的强弱榜单。
 * 它不依赖面积、不依赖 rAF，表格行直接可读、可点、可滚动：
 *   - 条形从中心向两侧展开（红涨 / 绿跌），默认长度 = tanh(|涨跌幅| / 95%分位数) × 半宽；
 *     软饱和让极端票渐近满格，同时把 ±5%~±15% 的普通涨跌放大到可见区间；
 *   - 可切换「条长=成交额」口径，用对数刻度压缩 3亿 / 15亿 / 30亿 的量级差；
 *   - 同时显示分组与成交额，信息密度比纯色块高；
 *   - 取涨幅榜前 N + 跌幅榜前 N，避免只看到头部涨票。
 */

import { el } from '../core/store';
import { openStock } from '../core/nav';
import { heatPercentile, pctToRgb, type HeatItem } from './heatmap';

/** 默认榜单条数：涨幅榜 + 跌幅榜各占一半 */
const DEFAULT_RANK_LIMIT = 400;
/** 中心轴位置（百分比） */
const CENTER_PERCENT = 50;
/** 条形最小可见宽度（百分比） */
const MIN_BAR_PERCENT = 1.5;
/** 条形满格参考分位数：极端值封顶，绝大多数票按这个尺度展开 */
const SCALE_QUANTILE = 0.95;
/** 分位数过小时的最小参考涨跌幅（%） */
const MIN_SCALE_PCT = 1;
/** 成交额对数刻度的底：log10 让 3亿 / 15亿 / 30亿 都能看清 */
const LOG_SCALE_BASE = 10;

/** 条形宽度口径 */
export type HeatBarMetric = 'pct' | 'amount';

/** 榜单句柄 */
export interface HeatRankHandle {
  /** 更新榜单数据 */
  setData(items: HeatItem[]): void;
  /** 切换条形宽度口径（保留当前数据立即重绘） */
  setMetric(metric: HeatBarMetric): void;
  /** 清空容器 */
  destroy(): void;
}

/** 格式化涨跌幅 */
function fmtPct(pct: number): string {
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
}

/** 格式化成交额/成交量 */
function fmtValue(v: number): string {
  if (!Number.isFinite(v)) return '—';
  if (v >= 1e8) return `${(v / 1e8).toFixed(2)}亿`;
  if (v >= 1e4) return `${(v / 1e4).toFixed(2)}万`;
  return v.toFixed(0);
}

/** 涨跌颜色类名 */
function pctClass(pct: number): string {
  return pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat';
}

/**
 * 创建热力榜。
 * @param host 容器
 * @param opts 可选参数（limit：展示条数；onPick：点击行回调，默认打开个股详情）
 */
export function createHeatRank(
  host: HTMLElement,
  opts: { limit?: number; metric?: HeatBarMetric; onPick?: (item: HeatItem) => void } = {},
): HeatRankHandle {
  const limit = opts.limit && opts.limit > 0 ? opts.limit : DEFAULT_RANK_LIMIT;
  const root = el('div', { class: 'hrank' });
  /** 当前条形口径；默认仍按涨跌幅，避免改变既有观感 */
  let metric: HeatBarMetric = opts.metric ?? 'pct';
  /** 最近一次数据，切换口径时原地重绘，不必重新拉行情 */
  let lastItems: HeatItem[] = [];
  host.replaceChildren(root);

  /** 更新榜单数据 */
  function setData(items: HeatItem[]): void {
    try {
      lastItems = items;
      const sorted = items.slice().sort((a, b) => b.pct - a.pct);
      let shown = sorted;
      if (sorted.length > limit) {
        const head = Math.ceil(limit / 2);
        const tail = limit - head;
        shown = [...sorted.slice(0, head), ...sorted.slice(-tail)];
      }
      // 用 95% 分位数当「满格」，超过的极端票封顶；这样 ±5%~±15% 的票也能看出长度差异
      const scaleRef = Math.max(
        MIN_SCALE_PCT,
        heatPercentile(shown.map((it) => Math.abs(it.pct)), SCALE_QUANTILE),
      );
      // 成交额用对数刻度：30亿 / 15亿 / 3亿 是 10:5:1，线性会把 3亿 压成针尖。
      const amountMax = shown.reduce((mx, it) => Math.max(mx, Math.abs(it.value)), 1);
      const amountLogMax = Math.log(amountMax) / Math.log(LOG_SCALE_BASE);
      const scaleHint =
        metric === 'pct'
          ? `条形长度=涨跌幅（中线=0%）｜满格 ≈ ±${scaleRef.toFixed(2)}%｜软饱和：极端涨跌渐近满格`
          : `条形长度=成交额（对数刻度，与涨跌无关）｜满格≈${fmtValue(amountMax)}｜颜色仍表示涨跌`;

      root.replaceChildren(
        el('div', { class: 'hrank__scale num' }, [scaleHint]),
        el('div', { class: 'hrank__head' }, [
          el('span', {}, ['#']),
          el('span', {}, ['名称 / 分组']),
          el('span', {}, ['强弱']),
          el('span', {}, ['涨跌幅']),
          el('span', {}, ['成交额']),
        ]),
      );

      shown.forEach((it, i) => {
        const [r, g, b] = pctToRgb(it.pct);
        // tanh 软饱和：小涨小跌被放大到可见区间，极端票渐近满格但不会把其它票压成针尖；
        // amount 口径改用 log10 压缩量级差，颜色仍然表达涨跌方向。
        const width =
          metric === 'pct'
            ? Math.min(
                CENTER_PERCENT,
                Math.max(MIN_BAR_PERCENT, Math.tanh(Math.abs(it.pct) / scaleRef) * CENTER_PERCENT),
              )
            : Math.min(
                CENTER_PERCENT,
                Math.max(
                  MIN_BAR_PERCENT,
                  (Math.log(Math.max(1, Math.abs(it.value))) / Math.log(LOG_SCALE_BASE) / Math.max(1, amountLogMax)) *
                    CENTER_PERCENT,
                ),
              );
        const left = metric === 'amount' ? 0 : it.pct >= 0 ? CENTER_PERCENT : CENTER_PERCENT - width;
        const row = el('div', {
          class: 'hrank__row',
          title: `${it.name} ${fmtPct(it.pct)} · ${it.groupName} · ${fmtValue(it.value)}`,
          onclick: () => {
            try {
              if (opts.onPick) {
                opts.onPick(it);
              } else if (it.secid) {
                openStock(it.secid);
              }
            } catch (e) {
              console.warn('[heatRank] 点击榜单行异常', e);
            }
          },
        }, [
          el('span', { class: 'hrank__rank num' }, [String(i + 1).padStart(3, '0')]),
          el('span', { class: 'hrank__name' }, [
            it.name,
            el('small', { class: 'hrank__group' }, [it.groupName]),
          ]),
          el('span', { class: 'hrank__bar' }, [
            el('i', {
              style: {
                left: `${left}%`,
                width: `${width}%`,
                background: `rgb(${r},${g},${b})`,
              },
            }),
          ]),
          el('span', { class: `hrank__pct num ${pctClass(it.pct)}` }, [fmtPct(it.pct)]),
          el('span', { class: 'hrank__value num' }, [fmtValue(it.value)]),
        ]);
        root.append(row);
      });
    } catch (e) {
      root.replaceChildren(el('div', { class: 'pane__empty' }, ['热力榜渲染失败']));
      console.error('[heatRank] 渲染异常', e);
    }
  }

  return {
    setData,
    setMetric(next: HeatBarMetric): void {
      metric = next;
      setData(lastItems);
    },
    destroy(): void {
      root.remove();
    },
  };
}
