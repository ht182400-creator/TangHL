/**
 * 市场风格页 —— 大小盘 / 成长价值风格轮动。
 * ------------------------------------------------------------------
 * 数据来源：5 个风格指数的日线（`/api/kline`，服务端保证只返回「最近 N 根」），
 * 在**前端**用 `market/style.ts` 的 `computeMarketStyle` 计算相对强弱。
 *
 * 为什么不再走后端 `/api/research/style`：
 *   后端那份实现（`server/analysis.mjs` 的 `buildStyle`）用的是「全样本比值均值」
 *   归一化，而前端引擎用的是「起点锚定 + 去均值缩放」—— 两套公式不一致，
 *   同一份数据在两个页面给出两个数；
 *   而且后端那版实际拿到的是 16 年全历史（上游在 beg=0 模式下不认 lmt），
 *   历史长度一变整条曲线等比重算，**刷新一次曲线形状就变**。
 *   现在统一到前端引擎（与「相对轮动」页共用 `computeRsFromPrices`）：
 *   一份公式、一处实现，刷新结果稳定。
 */

import { el, store } from '../core/store';
import { api } from '../core/api';
import { displayCode } from '../core/secid';
import type { Bar } from '../core/types';
import { computeMarketStyle, styleColor, lastFinite, type StyleSeries } from '../market/style';
import { themeOf } from '../chart/theme';
import {
  QUAD_MEANING,
  RS_MOMENTUM_CN,
  RS_MOMENTUM_HINT,
  RS_RATIO_CN,
  RS_RATIO_HINT,
  termRows,
  type QuadKey,
} from '../core/rrgTerms';

/** 风格指数（secid = 市场.代码）；顺序 = 图例顺序 = 配色轮转顺序 */
const STYLE_INDEXES = [
  { code: '1.000300', name: '大盘蓝筹（沪深300）' },
  { code: '1.000016', name: '超大盘（上证50）' },
  { code: '1.000852', name: '小盘成长（中证1000）' },
  { code: '0.399006', name: '成长风格（创业板指）' },
  { code: '1.000905', name: '中盘（中证500）' },
];

/** 取多少根日线（250 根 ≈ 1 年交易日） */
const STYLE_BARS = 250;

/** 时间戳 → `YYYY-MM-DD`（东八区，K 线时间戳是「当日 00:00 +08:00」） */
function cnDayStr(t: number): string {
  const d = new Date(t + 8 * 3600_000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/** 时间戳 → `MM-DD` */
function cnMD(t: number): string {
  return cnDayStr(t).slice(5);
}

/** 图表数据模型：共同时间轴 + 每条风格在时间轴上的取值 */
interface ChartModel {
  series: StyleSeries[];
  /** 共同时间轴（毫秒，升序） */
  timeline: number[];
  /** 与 series 一一对应：时间戳 → RS-Ratio（缺失为 NaN） */
  values: Map<number, number>[];
}

/** 把各风格自己的时间轴合并成一条共同时间轴 */
function buildModel(series: StyleSeries[]): ChartModel {
  const timeline = Array.from(new Set(series.flatMap((s) => s.t)))
    .filter((t) => isFinite(t))
    .sort((a, b) => a - b);
  const values = series.map((s) => {
    const m = new Map<number, number>();
    s.t.forEach((t, i) => m.set(t, s.rs[i]));
    return m;
  });
  return { series, timeline, values };
}

export async function render(host: HTMLElement): Promise<() => void> {
  const body = el('div');
  let cleanup: (() => void) | null = null;
  /*
   * 主题：画布的所有颜色都从 `themeOf(theme)` 取。
   * 之前这里是**硬编码的深色配色**（白色网格线 + #6B7C99 刻度），
   * 浅色主题下画布是白底 —— 白色网格线直接看不见，刻度字也只有 3.4:1。
   */
  const theme = store.get().settings.theme;
  const T = themeOf(theme);

  async function load(): Promise<void> {
    body.replaceChildren(el('div', { class: 'empty' }, ['加载中…']));
    try {
      /*
       * 五个风格指数并行取日线。
       * 单个失败不影响其它（Promise.allSettled），但至少要有一个成功才画得出来。
       */
      const settled = await Promise.allSettled(
        STYLE_INDEXES.map(async (s) => {
          const k = await api.getKline(s.code, 101, 1, STYLE_BARS);
          return { ...s, bars: k.bars };
        }),
      );
      const ok = settled
        .filter((r): r is PromiseFulfilledResult<{ code: string; name: string; bars: Bar[] }> => r.status === 'fulfilled')
        .map((r) => r.value)
        .filter((o) => o.bars && o.bars.length > 0);
      if (!ok.length) {
        body.replaceChildren(el('div', { class: 'empty' }, ['暂无风格数据']));
        return;
      }

      /*
       * 基准：等权组合曲线的点位单位用沪深300 换算（取窗口首个收盘价作为起点）。
       * 取不到沪深300 时退化为「以 1 为起点」的纯相对曲线 —— RS 本身不受影响。
       */
      const benchBars = ok.find((o) => o.code === '1.000300')?.bars ?? [];
      const ms = computeMarketStyle(ok, benchBars);
      const styles = ms.styles;
      if (!styles.length) {
        body.replaceChildren(el('div', { class: 'empty' }, ['暂无风格数据']));
        return;
      }

      const model = buildModel(styles);
      const t0 = model.timeline[0];
      const t1 = model.timeline[model.timeline.length - 1];
      const rangeText = t0 && t1 ? `${cnDayStr(t0)} ~ ${cnDayStr(t1)}（${model.timeline.length} 个交易日）` : '—';

      const canvas = el('canvas', { style: { width: '100%', height: '300px', display: 'block' } }) as HTMLCanvasElement;
      const card = el('div', { class: 'card' }, [
        el('div', { class: 'card__title' }, [
          '风格相对强弱曲线（基准=100）',
          el('span', { class: 'sp' }, [rangeText]),
        ]),
        canvas,
        el('div', { class: 'legend' }, styles.map((s: StyleSeries, si: number) =>
          el('span', {}, [el('i', { style: { background: styleColor(s, si, theme) } }), s.name]),
        )),
      ]);
      // 术语说明：RS-Ratio / RS-Momentum / 四象限是什么意思，直接写在页面上
      const terms = el('div', { class: 'card' }, [
        el('div', { class: 'card__title' }, ['术语说明']),
        el('div', { class: 'stock__kvgrid', style: { gridTemplateColumns: 'minmax(0,1fr)' } },
          termRows().map((r) => el('div', { class: 'stock__desc' }, [
            el('b', {}, [r.k]),
            el('span', {}, [r.v]),
          ]))),
      ]);
      body.replaceChildren(card, terms, el('div', { class: 'grid grid--2', style: { marginTop: '12px' } },
        styles.map((s: StyleSeries) => {
          const lastRs = lastFinite(s.rs);
          const lastMom = lastFinite(s.mom);
          const key = (['leading', 'improving', 'lagging', 'weakening'].includes(s.quad) ? s.quad : 'lagging') as QuadKey;
          const quadText = QUAD_MEANING[key]?.name ?? s.quad;
          const cls = lastRs >= 100 ? 'up' : 'down';
          return el('div', { class: 'card' }, [
            // s.code 是内部 secid（如 1.000300），界面上展示市场前缀 + 6 位代码
            el('div', { class: 'card__title' }, [s.name, el('span', { class: 'sp' }, [displayCode(s.code)])]),
            el('div', { class: 'grid grid--2' }, [
              el('div', { class: 'stat' }, [
                el('div', { class: 'stat__k', title: RS_RATIO_HINT }, [`RS-Ratio ${RS_RATIO_CN}`]),
                el('div', { class: `stat__v num ${cls}` }, [lastRs.toFixed(2)]),
              ]),
              el('div', { class: 'stat' }, [
                el('div', { class: 'stat__k', title: RS_MOMENTUM_HINT }, [`RS-Momentum ${RS_MOMENTUM_CN}`]),
                el('div', { class: 'stat__v num' }, [lastMom.toFixed(2)]),
              ]),
            ]),
            el('div', { class: 'row', style: { marginTop: '8px' } }, [
              el('span', {
                class: 'tag',
                title: `${QUAD_MEANING[key].rule} —— ${QUAD_MEANING[key].brief}`,
              }, [`象限：${quadText}`]),
            ]),
          ]);
        }),
      ));

      // 画曲线
      requestAnimationFrame(() => {
        const off = mountChart(canvas, model);
        cleanup = () => off();
      });
    } catch (e) {
      body.replaceChildren(el('div', { class: 'empty' }, [`加载失败：${(e as Error).message}`]));
    }
  }

  /**
   * 挂载图表：画网格 / 曲线 / 日期横轴，并支持悬浮读数。
   * 返回解绑函数。
   */
  function mountChart(canvas: HTMLCanvasElement, model: ChartModel): () => void {
    let hover = -1;

    const PAD_L = 46;
    const PAD_R = 14;
    const PAD_T = 12;
    const PAD_B = 26;

    function draw(): void {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      const w = rect.width;
      const h = rect.height;
      if (!w || !h) return;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const plotW = w - PAD_L - PAD_R;
      const plotH = h - PAD_T - PAD_B;
      if (plotW <= 10 || plotH <= 10) return;

      const n = model.timeline.length;
      if (!n) return;

      // y 值域：所有有限值 + 基准 100
      let lo = 100;
      let hi = 100;
      for (const m of model.values) {
        for (const v of m.values()) {
          if (!isFinite(v)) continue;
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
      }
      if (hi - lo < 1) hi = lo + 1;
      const pad = (hi - lo) * 0.1;
      const y0 = lo - pad;
      const y1 = hi + pad;

      const x = (i: number): number => (n <= 1 ? PAD_L + plotW / 2 : PAD_L + (i / (n - 1)) * plotW);
      const y = (v: number): number => PAD_T + plotH - ((v - y0) / (y1 - y0)) * plotH;

      // 网格 + 左侧刻度
      ctx.strokeStyle = T.grid;
      ctx.fillStyle = T.textSub;
      ctx.font = `10px ${T.fontMono}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (let g = 0; g <= 4; g++) {
        const v = y0 + ((y1 - y0) * g) / 4;
        const yy = y(v);
        ctx.beginPath();
        ctx.moveTo(PAD_L, yy);
        ctx.lineTo(w - PAD_R, yy);
        ctx.stroke();
        ctx.fillText(v.toFixed(1), PAD_L - 6, yy);
      }

      // 基准 100
      ctx.strokeStyle = T.axis;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(PAD_L, y(100));
      ctx.lineTo(w - PAD_R, y(100));
      ctx.stroke();
      ctx.setLineDash([]);

      // 曲线（图例色块与曲线同源 —— styleColor 是唯一取色入口）
      model.series.forEach((s, si) => {
        const m = model.values[si];
        ctx.strokeStyle = styleColor(s, si, theme);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < n; i++) {
          const v = m.get(model.timeline[i]);
          if (v === undefined || !isFinite(v)) {
            started = false;
            continue;
          }
          const xx = x(i);
          const yy = y(v);
          if (!started) {
            ctx.moveTo(xx, yy);
            started = true;
          } else {
            ctx.lineTo(xx, yy);
          }
        }
        ctx.stroke();
      });

      // 横轴日期
      ctx.fillStyle = T.textSub;
      ctx.font = `10px ${T.fontMono}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const labelCount = Math.min(6, n);
      for (let k = 0; k < labelCount; k++) {
        const i = labelCount === 1 ? 0 : Math.round((k / (labelCount - 1)) * (n - 1));
        const label = cnMD(model.timeline[i]);
        const xx = Math.min(Math.max(x(i), PAD_L + 12), w - PAD_R - 12);
        ctx.fillText(label, xx, PAD_T + plotH + 7);
      }

      // 悬浮读数
      if (hover >= 0 && hover < n) {
        const xx = x(hover);
        ctx.strokeStyle = T.crosshair;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(xx, PAD_T);
        ctx.lineTo(xx, PAD_T + plotH);
        ctx.stroke();
        ctx.setLineDash([]);

        // 竖排读数盒
        const rows = model.series.map((s, si) => ({
          name: s.name,
          color: styleColor(s, si, theme),
          v: model.values[si].get(model.timeline[hover]),
        }));
        const boxW = 168;
        const boxH = rows.length * 14 + 22;
        const bx = Math.min(Math.max(xx + 10, PAD_L), w - PAD_R - boxW);
        const by = PAD_T + 4;
        ctx.fillStyle = T.tipBg;
        ctx.strokeStyle = T.tipBorder;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(bx, by, boxW, boxH, 6);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = T.tipText;
        ctx.font = `10px ${T.fontMono}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(cnDayStr(model.timeline[hover]), bx + 8, by + 11);
        rows.forEach((r, i) => {
          const ry = by + 26 + i * 14;
          ctx.fillStyle = r.color;
          ctx.fillRect(bx + 8, ry - 3.5, 7, 7);
          ctx.fillStyle = T.tipTextSub;
          ctx.font = `10px ${T.fontFamily}`;
          ctx.fillText(r.name, bx + 20, ry);
          ctx.fillStyle = T.tipText;
          ctx.font = `10px ${T.fontMono}`;
          ctx.textAlign = 'right';
          ctx.fillText(r.v === undefined || !isFinite(r.v) ? '—' : r.v.toFixed(2), bx + boxW - 8, ry);
          ctx.textAlign = 'left';
        });
      }
    }

    const onMove = (ev: MouseEvent): void => {
      const rect = canvas.getBoundingClientRect();
      const plotW = rect.width - PAD_L - PAD_R;
      if (plotW <= 0 || !model.timeline.length) return;
      const mx = ev.clientX - rect.left;
      const i = Math.round(((mx - PAD_L) / plotW) * (model.timeline.length - 1));
      const next = Math.min(Math.max(i, 0), model.timeline.length - 1);
      if (next === hover) return;
      hover = next;
      draw();
    };
    const onLeave = (): void => {
      if (hover < 0) return;
      hover = -1;
      draw();
    };

    canvas.addEventListener('mousemove', onMove);
    canvas.addEventListener('mouseleave', onLeave);
    const ro = new ResizeObserver(() => draw());
    ro.observe(canvas);
    draw();

    return () => {
      canvas.removeEventListener('mousemove', onMove);
      canvas.removeEventListener('mouseleave', onLeave);
      ro.disconnect();
    };
  }

  host.append(
    el('div', { class: 'page__head' }, [
      el('h2', { class: 'page__title' }, ['市场风格']),
      el('span', { class: 'page__sub' }, ['大盘 / 小盘、成长 / 价值的相对强弱轮动']),
      el('div', { class: 'page__tools' }, [
        el('button', { class: 'btn btn--sm', onclick: () => void load() }, ['刷新']),
      ]),
    ]),
    body,
  );

  await load();
  cleanup = () => undefined;
  return () => cleanup?.();
}
