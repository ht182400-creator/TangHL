/**
 * 回测页 —— 策略脚本历史回放
 * ------------------------------------------------------------------
 * 支持均线金叉 / MACD / KDJ / RSI / 突破 / 布林六类内置策略，
 * 可用 Agent 自动生成 TScript 策略脚本。
 */

import { api } from '../core/api';
import { el, store, toast } from '../core/store';
import { sortRows, type SortState } from '../core/tableSort';
import { sortableThead, type SortColumn } from '../ui/sortableTable';
import { fmtAmount, fmtNum } from './table';
import { displayCode } from '../core/secid';
import { themeOf } from '../chart/theme';
import type { BacktestResult, Klt, Security } from '../core/types';

/** 逐笔交易表列定义；日期升序、数值列降序 */
const TRADE_COLUMNS: SortColumn<string>[] = [
  { key: 'date', label: '日期', dir: 'asc' },
  { key: 'side', label: '方向', dir: 'asc' },
  { key: 'price', label: '价格', dir: 'desc' },
  { key: 'shares', label: '数量', dir: 'desc' },
  { key: 'amount', label: '金额', dir: 'desc' },
  { key: 'fee', label: '手续费', dir: 'desc' },
  { key: 'reason', label: '原因', dir: 'asc' },
];

const KLT_OPTIONS: { v: Klt; n: string }[] = [
  { v: 101, n: '日线' },
  { v: 102, n: '周线' },
  { v: 60, n: '60 分钟' },
  { v: 30, n: '30 分钟' },
  { v: 15, n: '15 分钟' },
];

/** 内置策略脚本模板 */
const PRESETS: { name: string; script: string }[] = [
  { name: '均线金叉', script: '// 均线金叉：MA5 上穿 MA20 买入，下穿卖出\nma(5) > ma(20)' },
  { name: 'MACD', script: '// MACD 金叉买入 / 死叉卖出\nmacd(12,26)' },
  { name: 'KDJ', script: '// KDJ 超卖买入 / 超买卖出\nkdj' },
  { name: 'RSI', script: '// RSI 超卖买入（<30）/ 超买卖出（>70）\nrsi < 30, rsi > 70' },
  { name: '突破', script: '// 20 日新高突破买入，跌破 10 日低点卖出\n20日新高突破，跌破10日低点卖出' },
  { name: '布林', script: '// 布林带突破\nboll(20,2)' },
];

export async function render(host: HTMLElement, _params: Record<string, unknown>): Promise<() => void> {
  /* ------------------------------ 表单状态 ------------------------------ */

  let secid = '1.600519';
  let secName = '贵州茅台';
  let klt: Klt = 101;
  // 默认 50 万：A 股买入最小单位为 1 手（100 股），茅台 1 手约 21.5 万，
  // 10 万默认资金在高价股上永远开不了仓，会让用户误以为回测失效。
  let initialCapital = 500000;
  let commission = 0.00025;
  let slippage = 0;
  let tPlusOne = true;
  let running = false;

  /* ------------------------------ 标的搜索 ------------------------------ */

  const searchInput = el('input', {
    class: 'input',
    placeholder: '输入代码 / 名称 / 拼音搜索',
    style: { minWidth: '220px' },
  }) as HTMLInputElement;

  const searchResult = el('div', { class: 'col' });

  /** 当前选中标的（展示用 SH/SZ + 6 位代码，不暴露内部 secid） */
  const secTag = el('span', { class: 'tag' }, [`${secName}（${displayCode(secid)}）`]);

  let searchTimer: number | null = null;
  searchInput.addEventListener('input', () => {
    if (searchTimer) window.clearTimeout(searchTimer);
    const q = searchInput.value.trim();
    if (!q) {
      searchResult.replaceChildren();
      return;
    }
    searchTimer = window.setTimeout(() => {
      void api
        .searchSymbols(q, 20)
        .then((items: Security[]) => {
          if (!items.length) {
            searchResult.replaceChildren(el('div', { class: 'page__sub' }, ['没有匹配的标的']));
            return;
          }
          searchResult.replaceChildren(
            ...items.map((it) =>
              el('div', {
                class: 'chip',
                onclick: () => {
                  secid = it.secid;
                  secName = it.name;
                  secTag.textContent = `${it.name}（${displayCode(it.secid)}）`;
                  searchInput.value = `${it.code} ${it.name}`;
                  searchResult.replaceChildren();
                  toast(`已选择 ${it.name}`, 'ok');
                },
              }, [it.name, el('span', { class: 'tbl__code' }, [it.code])]),
            ),
          );
        })
        .catch(() => searchResult.replaceChildren(el('div', { class: 'page__sub' }, ['搜索失败'])));
    }, 260);
  });

  /* ------------------------------ 参数控件 ------------------------------ */

  const kltSel = el('select', { class: 'select', 'aria-label': 'K 线周期' }, KLT_OPTIONS.map((k) =>
    el('option', { value: String(k.v), selected: k.v === klt }, [k.n]),
  ));
  kltSel.addEventListener('change', () => {
    klt = Number(kltSel.value) as Klt;
  });

  const capitalInput = el('input', {
    class: 'input',
    type: 'number',
    value: String(initialCapital),
    min: '1000',
    step: '10000',
    'aria-label': '初始资金',
    style: { width: '120px' },
    oninput: (e: Event) => {
      const v = Number((e.target as HTMLInputElement).value);
      if (Number.isFinite(v) && v > 0) initialCapital = v;
    },
  }) as HTMLInputElement;

  const commissionInput = el('input', {
    class: 'input',
    type: 'number',
    value: String(commission),
    min: '0',
    step: '0.0001',
    'aria-label': '手续费率',
    style: { width: '110px' },
    oninput: (e: Event) => {
      const v = Number((e.target as HTMLInputElement).value);
      if (Number.isFinite(v) && v >= 0) commission = v;
    },
  }) as HTMLInputElement;

  const slippageInput = el('input', {
    class: 'input',
    type: 'number',
    value: String(slippage),
    min: '0',
    step: '0.0005',
    'aria-label': '滑点',
    style: { width: '110px' },
    oninput: (e: Event) => {
      const v = Number((e.target as HTMLInputElement).value);
      if (Number.isFinite(v) && v >= 0) slippage = v;
    },
  }) as HTMLInputElement;

  const tplusBtn = el('span', {
    class: 'chip is-on',
    title: '开启后当日买入不可卖出',
    onclick: () => {
      tPlusOne = !tPlusOne;
      tplusBtn.classList.toggle('is-on', tPlusOne);
      tplusBtn.textContent = tPlusOne ? 'T+1 开' : 'T+1 关';
    },
  }, ['T+1 开']);

  /* ------------------------------ 策略脚本 ------------------------------ */

  const scriptArea = el('textarea', {
    class: 'textarea',
    rows: '7',
    style: { width: '100%', minHeight: '150px', fontFamily: 'ui-monospace, Consolas, monospace' },
    placeholder: '描述你的策略，例如：5 日均线上穿 20 日均线买入，下穿卖出',
  }) as HTMLTextAreaElement;
  scriptArea.value = PRESETS[0].script;

  const presetRow = el('div', { class: 'row', style: { marginTop: '6px' } }, PRESETS.map((p) =>
    el('span', {
      class: 'chip',
      onclick: () => {
        scriptArea.value = p.script;
        toast(`已载入「${p.name}」模板`, 'ok');
      },
    }, [p.name]),
  ));

  const promptInput = el('input', {
    class: 'input',
    placeholder: '用自然语言描述策略，如「20 日线上穿 60 日线买入」',
    style: { flex: '1', minWidth: '220px' },
  }) as HTMLInputElement;

  const aiExplain = el('div', { class: 'page__sub' });

  const aiBtn = el('button', {
    class: 'btn btn--sm',
    onclick: () => {
      if (!store.hasFeature('ai')) {
        toast('AI 生成策略需要 Pro+ 及以上会员', 'warn');
        return;
      }
      const prompt = promptInput.value.trim();
      if (!prompt) {
        toast('请先描述你的策略', 'warn');
        return;
      }
      aiBtn.textContent = '生成中…';
      void api
        .generateTscript(prompt, 'strategy')
        .then((res) => {
          scriptArea.value = res.code;
          aiExplain.textContent = res.explanation || '已生成策略脚本';
          toast('策略脚本已生成', 'ok');
        })
        .catch((e) => {
          aiExplain.textContent = `生成失败：${(e as Error).message}`;
        })
        .finally(() => {
          aiBtn.textContent = 'AI 生成';
        });
    },
  }, ['AI 生成']);

  /* ------------------------------ 结果区 ------------------------------ */

  const statHost = el('div', { class: 'grid grid--4' });
  /** 策略参数说明：必须告诉用户「引擎实际跑的是哪套参数」，避免静默走偏 */
  const paramsHost = el('div', { class: 'page__sub' });
  const equityCanvas = el('canvas', {
    style: { width: '100%', height: '260px', display: 'block' },
  }) as HTMLCanvasElement;
  /**
   * 画布空状态。
   * 没有这层提示时，未回测前页面上是一个 300x150 的空白 canvas（浏览器默认尺寸），
   * 看起来就像「功能没做完」。这里明确告诉用户要先点「开始回测」。
   */
  const equityEmpty = el('div', { class: 'canvasbox__empty' }, [
    '尚未运行回测。点击「开始回测」后，这里显示净值曲线与回撤。',
  ]);
  const equityBox = el('div', { class: 'canvasbox' }, [equityCanvas, equityEmpty]);
  const tradeHost = el('div');
  /** 逐笔交易表排序状态；默认按日期升序（时间顺序），重跑回测后保留 */
  let tradeSort: SortState = { key: 'date', dir: 'asc' };

  const resultArea = el('div', { class: 'col' }, [
    el('div', { class: 'card' }, [
      el('div', { class: 'card__title' }, ['回测结果']),
      paramsHost,
      statHost,
    ]),
    el('div', { class: 'card' }, [
      el('div', { class: 'card__title' }, ['净值曲线与回撤']),
      equityBox,
    ]),
    el('div', { class: 'card' }, [
      el('div', { class: 'card__title' }, ['逐笔交易']),
      tradeHost,
    ]),
  ]);

  /* ------------------------------ 执行回测 ------------------------------ */

  async function run(): Promise<void> {
    if (running) return;
    running = true;
    runBtn.disabled = true;
    runBtn.textContent = '回测中…';
    statHost.replaceChildren(el('div', { class: 'empty' }, ['正在回测…']));
    paramsHost.replaceChildren();
    try {
      const result = await api.runBacktest({
        secid,
        klt,
        fqt: 1,
        initialCapital,
        commission,
        slippage,
        tPlusOne,
        script: scriptArea.value,
      });
      renderResult(result);
    } catch (e) {
      statHost.replaceChildren(el('div', { class: 'empty' }, [`回测失败：${(e as Error).message}`]));
      equityEmpty.classList.remove('is-hidden');
    } finally {
      running = false;
      runBtn.disabled = false;
      runBtn.textContent = '开始回测';
    }
  }

  const runBtn = el('button', { class: 'btn btn--primary', onclick: () => void run() }, ['开始回测']);

  /**
   * 「0 笔成交」有两种完全不同的原因，必须说清楚，否则用户无从下手：
   *   1) 策略根本没产生信号 → 换标的 / 换周期 / 换参数
   *   2) 有信号但资金买不起 1 手 → 提高初始资金
   */
  function emptyReason(result: BacktestResult): HTMLElement[] {
    const d = result.diagnostics;
    if (!d) {
      return [el('div', { class: 'page__sub' }, ['该策略在此标的上没有产生交易'])];
    }
    if (d.buySignals > 0) {
      const suggested = d.suggestedCapital;
      const out: HTMLElement[] = [
        el('div', { class: 'page__sub' }, [
          `策略「${d.strategy}」产生了 ${d.buySignals} 个买入信号，但初始资金 ${fmtAmount(initialCapital)} 不足以买入 1 手（100 股）；该标的 1 手约需 ${fmtAmount(d.minLotCost ?? 0)}。`,
        ]),
      ];
      if (suggested) {
        out.push(
          el('div', { class: 'row', style: { marginTop: '8px', justifyContent: 'center' } }, [
            el('span', {
              class: 'chip',
              onclick: () => {
                initialCapital = suggested;
                capitalInput.value = String(suggested);
                toast(`初始资金已调整为 ${fmtAmount(suggested)}`, 'ok');
                void run();
              },
            }, [`按建议资金 ${fmtAmount(suggested)} 重跑`]),
          ]),
        );
      }
      return out;
    }
    const out: HTMLElement[] = [
      el('div', { class: 'page__sub' }, [
        `策略「${d.strategy}」在此标的的 ${result.equity.length} 根 K 线上没有产生买入信号，可尝试更换标的、周期或策略参数。`,
      ]),
    ];
    // 「没有信号」最常见的原因就是参数没被识别出来（用了默认值）——必须点破
    if (d.strategyType === 'ma' && d.paramsSource === 'default') {
      out.push(
        el('div', { class: 'page__sub' }, [
          '注意：脚本里没有可识别的均线周期，当前跑的是默认参数 MA5 / MA20。',
        ]),
      );
    }
    return out;
  }

  /**
   * 策略参数说明。
   * 引擎只能识别内置的六类策略（均线 / MACD / KDJ / RSI / 突破 / 布林），
   * 脚本里的具体参数必须**如实回显**，否则用户以为跑的是 20/60，实际跑的是 5/20。
   */
  function paramsNote(result: BacktestResult): HTMLElement | null {
    const d = result.diagnostics;
    if (!d) return null;
    if (d.strategyType !== 'ma') {
      return el('div', { class: 'page__sub' }, [`识别策略：${d.strategy}`]);
    }
    const fast = d.strategyFast ?? 5;
    const slow = d.strategySlow ?? 20;
    if (d.paramsSource === 'script') {
      return el('div', { class: 'page__sub' }, [`识别策略：${d.strategy}（周期来自脚本）`]);
    }
    return el('div', { class: 'page__sub' }, [
      `识别策略：${d.strategy} —— 脚本未给出明确的均线周期，已使用默认参数 MA${fast} / MA${slow}。`,
    ]);
  }

  function renderResult(result: BacktestResult): void {
    const s = result.stats;
    const stat = (k: string, v: string, cls = ''): HTMLElement =>
      el('div', { class: 'stat' }, [
        el('div', { class: 'stat__k' }, [k]),
        el('div', { class: `stat__v num ${cls}` }, [v]),
      ]);
    const note = paramsNote(result);
    if (note) paramsHost.replaceChildren(note);
    else paramsHost.replaceChildren();
    statHost.replaceChildren(
      stat('总收益', `${s.totalReturn.toFixed(2)}%`, s.totalReturn >= 0 ? 'up' : 'down'),
      stat('年化收益', `${s.annualReturn.toFixed(2)}%`, s.annualReturn >= 0 ? 'up' : 'down'),
      stat('最大回撤', `${s.maxDrawdown.toFixed(2)}%`, 'down'),
      stat('胜率', `${s.winRate.toFixed(2)}%`),
      stat('盈亏比', s.profitFactor.toFixed(2)),
      stat('交易次数', String(s.tradeCount)),
      stat('夏普比率', s.sharpe.toFixed(2)),
      stat('期末净值', fmtAmount(initialCapital * (1 + s.totalReturn / 100))),
    );

    drawEquity(result);
    equityEmpty.classList.add('is-hidden');

    if (!result.trades.length) {
      tradeHost.replaceChildren(el('div', { class: 'empty' }, emptyReason(result)));
      return;
    }
    const paintTrades = () => {
      const rows = sortRows(result.trades, tradeSort).map((t) => {
        const d = new Date(t.date);
        const dateText = Number.isFinite(d.getTime())
          ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
          : String(t.date);
        return el('tr', {}, [
          el('td', { class: 'num' }, [dateText]),
          el('td', { class: `num ${t.side === 'buy' ? 'up' : 'down'}` }, [t.side === 'buy' ? '买入' : '卖出']),
          el('td', { class: 'num' }, [fmtNum(t.price)]),
          el('td', { class: 'num' }, [String(t.shares)]),
          el('td', { class: 'num' }, [fmtAmount(t.amount)]),
          el('td', { class: 'num' }, [fmtAmount(t.fee)]),
          el('td', {}, [t.reason]),
        ]);
      });
      tradeHost.replaceChildren(
        el('div', { class: 'tbl-wrap' }, [
          el('table', { class: 'tbl' }, [
            sortableThead(TRADE_COLUMNS, tradeSort, (next) => {
              tradeSort = next;
              paintTrades();
            }),
            el('tbody', {}, rows),
          ]),
        ]),
      );
    };
    paintTrades();
  }

  /** 净值曲线 + 回撤填充 */
  function drawEquity(result: BacktestResult): void {
    const rect = equityCanvas.getBoundingClientRect();
    const w = Math.max(320, rect.width || 640);
    const h = Math.max(160, rect.height || 260);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    equityCanvas.width = Math.round(w * dpr);
    equityCanvas.height = Math.round(h * dpr);
    const ctx = equityCanvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const eq = result.equity;
    if (!eq.length) return;

    let peak = -Infinity;
    const dd: number[] = eq.map((p) => {
      peak = Math.max(peak, p.value);
      return peak > 0 ? (peak - p.value) / peak : 0;
    });
    const values = eq.map((p) => p.value);
    const vMin = Math.min(...values);
    const vMax = Math.max(...values);
    const pad = (vMax - vMin) * 0.12 || Math.max(1, vMax * 0.02);
    const y0 = vMin - pad;
    const y1 = vMax + pad;
    const left = 56;
    const right = 16;
    const top = 12;
    const bottom = 24;
    const plotW = w - left - right;
    const plotH = h - top - bottom;

    const x = (i: number): number => left + (i / Math.max(1, eq.length - 1)) * plotW;
    const y = (v: number): number => top + plotH - ((v - y0) / (vMax - y0 || 1)) * plotH;

    // 网格与刻度（跟主题走：浅色主题下白色网格线等于没画）
    const T = themeOf(store.get().settings.theme);
    ctx.strokeStyle = T.grid;
    ctx.fillStyle = T.textSub;
    ctx.font = `10px ${T.fontMono}`;
    for (let g = 0; g <= 4; g++) {
      const v = y0 + ((y1 - y0) * g) / 4;
      const yy = y(v);
      ctx.beginPath();
      ctx.moveTo(left, yy);
      ctx.lineTo(w - right, yy);
      ctx.stroke();
      ctx.fillText(fmtAmount(v), 6, yy + 3);
    }

    // 回撤填充
    const maxDd = Math.max(...dd, 0.0001);
    ctx.beginPath();
    ctx.moveTo(x(0), y(values[0]));
    for (let i = 1; i < eq.length; i++) ctx.lineTo(x(i), y(values[i]));
    for (let i = eq.length - 1; i >= 0; i--) {
      const yy = y(values[i]) + (dd[i] / maxDd) * plotH * 0.35;
      ctx.lineTo(x(i), yy);
    }
    ctx.closePath();
    ctx.fillStyle = T.up === '#F23645' ? 'rgba(242,54,69,.16)' : 'rgba(226,58,69,.16)';
    ctx.fill();

    // 净值折线（红涨绿跌）
    ctx.beginPath();
    for (let i = 0; i < eq.length; i++) {
      if (i === 0) ctx.moveTo(x(i), y(values[i]));
      else ctx.lineTo(x(i), y(values[i]));
    }
    ctx.strokeStyle = result.stats.totalReturn >= 0 ? T.up : T.down;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 初始资金线
    ctx.strokeStyle = T.axis;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(left, y(initialCapital));
    ctx.lineTo(w - right, y(initialCapital));
    ctx.stroke();
    ctx.setLineDash([]);
  }

  /* ------------------------------ 装配 ------------------------------ */

  host.append(
    el('div', { class: 'page__head' }, [
      el('h2', { class: 'page__title' }, ['回测']),
      el('span', { class: 'page__sub' }, ['用历史行情验证你的交易策略']),
      el('div', { class: 'page__tools' }, [
        el('button', { class: 'btn btn--sm', onclick: () => void run() }, ['刷新结果']),
      ]),
    ]),
    el('div', { class: 'grid grid--2' }, [
      el('div', { class: 'card' }, [
        el('div', { class: 'card__title' }, ['回测参数']),
        el('div', { class: 'col' }, [
          el('div', { class: 'row' }, [el('span', { class: 'page__sub' }, ['标的']), searchInput]),
          searchResult,
          el('div', { class: 'row' }, [
            el('span', { class: 'page__sub' }, ['当前标的']),
            secTag,
          ]),
          el('div', { class: 'row' }, [
            el('span', { class: 'page__sub' }, ['周期']), kltSel,
            el('span', { class: 'page__sub' }, ['初始资金']), capitalInput,
          ]),
          el('div', { class: 'row' }, [
            el('span', { class: 'page__sub' }, ['手续费率']), commissionInput,
            el('span', { class: 'page__sub' }, ['滑点']), slippageInput,
            tplusBtn,
          ]),
        ]),
        el('div', { class: 'card__title', style: { marginTop: '12px' } }, ['策略脚本']),
        scriptArea,
        presetRow,
        el('div', { class: 'row', style: { marginTop: '8px' } }, [
          promptInput,
          aiBtn,
        ]),
        aiExplain,
        el('div', { class: 'row', style: { marginTop: '10px' } }, [runBtn]),
      ]),
      el('div', { class: 'col' }, [
        el('div', { class: 'card' }, [
          el('div', { class: 'card__title' }, ['说明']),
          el('div', { class: 'page__sub' }, [
            '回测引擎内置均线金叉、MACD、KDJ、RSI、突破与布林六类策略，脚本中包含对应关键词即可命中；',
            '手续费按成交额比例收取（最低 5 元），滑点按价格比例影响成交价，T+1 开启时当日买入次日才可卖出。',
            '买入最小单位为 1 手（100 股），初始资金不足 1 手时无法建仓——结果区会提示所需最低资金并可一键调整。',
          ]),
        ]),
      ]),
    ]),
    el('div', { style: { height: '12px' } }),
    resultArea,
  );

  return () => {
    if (searchTimer) window.clearTimeout(searchTimer);
  };
}
