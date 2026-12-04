/**
 * 全市场热力图页
 * ------------------------------------------------------------------
 * 全屏 Treemap：分组维度（行业 / 概念 / 全部）、面积指标（成交额 / 成交量）、
 * 分组权重模式（raw / avg / sqrt / logn / equal）；hover 显示个股摘要，
 * 点击方块在下方展开详情。
 */

import { api } from '../core/api';
import { el, toast } from '../core/store';
import { openStock } from '../core/nav';
import { fmtAmount, fmtPct, pctClass } from './table';
import {
  buildHeatGroups,
  heatLegendStops,
  heatStats,
  pctToRgb,
  type HeatItem,
  type HeatLayout,
  type HeatWeightMode,
} from '../market/heatmap';
import { createHeatRenderer, type HeatRenderer } from '../market/heatRender';
import { createHeatRank, type HeatBarMetric, type HeatRankHandle } from '../market/heatRank';
import type { Quote } from '../core/types';

/** 分组维度 */
type GroupMode = 'industry' | 'concept' | 'all';

/** 面积指标 */
type MetricMode = 'amount' | 'volume';

/** 展示方式：排行榜（默认，稳定可读） / 面积图（Treemap） */
type ViewMode = 'rank' | 'treemap';

const VIEW_MODES: { id: ViewMode; name: string; desc: string }[] = [
  { id: 'rank', name: '榜单', desc: '按涨跌幅排序，条形从中心向两侧展开；不用面积，读数最清楚' },
  { id: 'treemap', name: '面积', desc: '传统 Treemap：面积=成交额/成交量，颜色=涨跌幅' },
];

const GROUP_MODES: { id: GroupMode; name: string }[] = [
  { id: 'industry', name: '行业' },
  { id: 'concept', name: '概念' },
  { id: 'all', name: '全部' },
];

const METRIC_MODES: { id: MetricMode; name: string }[] = [
  { id: 'amount', name: '成交额' },
  { id: 'volume', name: '成交量' },
];

/** 权重模式说明：悬浮在按钮上即可看到，不必猜它们改的是什么 */
const WEIGHT_MODES: { id: HeatWeightMode; name: string; desc: string }[] = [
  { id: 'raw', name: '合计', desc: '组面积 = 组内成交额之和；真实资金体量，头部组最突出' },
  { id: 'avg', name: '均值', desc: '组面积 = 组总额 ÷ 组内只数；看单票平均活跃度（默认）' },
  { id: 'sqrt', name: '平方根', desc: '组面积 = √(组总额)；压缩头部组差异，小组更可见' },
  { id: 'logn', name: '对数', desc: '组面积 = ln(1 + 组总额)；强压缩，适合组间差几个数量级' },
  { id: 'equal', name: '等权', desc: '每组面积相同；只比较组内涨跌颜色，不比体量' },
];

/** 单页拉取上限（后端 /api/list 单页最多 500 条，这里分页取全市场） */
const MARKET_LIMIT = 2500;
const PAGE_SIZE = 500;
/** 行业分组回填：最多拉取成交额前 N 个行业板块的成分股 */
const INDUSTRY_BOARD_LIMIT = 80;
/** 概念分组回填：最多拉取成交额前 N 个概念板块的成分股 */
const CONCEPT_BOARD_LIMIT = 24;
/** 单个板块成分股拉取上限（服务端硬顶 500） */
const BOARD_MEMBER_LIMIT = 500;
/** 板块成分股并发数，避免一次性打爆上游 */
const BOARD_FETCH_CONCURRENCY = 8;
/** 榜单视图展示条数（涨幅榜 + 跌幅榜） */
const RANK_LIMIT = 600;

/** 榜单条长口径：默认看涨跌幅，也能切到成交额（对数刻度） */
const BAR_METRICS: { id: HeatBarMetric; name: string; desc: string }[] = [
  { id: 'pct', name: '涨跌', desc: '条形长度=涨跌幅，中线=0%，红涨绿跌；长度与成交额无关' },
  { id: 'amount', name: '成交额', desc: '条形长度=成交额（log10 刻度），颜色仍表示涨跌幅；3亿/15亿/30亿 都能看清' },
];

export async function render(host: HTMLElement, _params: Record<string, unknown>): Promise<() => void> {
  /** 默认用榜单：解决 Treemap 在窄窗格/后台加载时的可读性黑屏问题 */
  let viewMode: ViewMode = 'rank';
  let groupMode: GroupMode = 'industry';
  let metricMode: MetricMode = 'amount';
  let weightMode: HeatWeightMode = 'avg';
  /** 榜单条长口径：默认涨跌幅（与成交额无关），可切成交额对数刻度 */
  let barMetric: HeatBarMetric = 'pct';

  let quotes: Quote[] = [];
  let codeMap = new Map<string, Quote>();
  /** 个股 secid → 行业名；主通道行情缺 industry 时用板块成分股回填 */
  let industryMap = new Map<string, string>();
  /** 个股 secid → 概念名 */
  let conceptMap = new Map<string, string>();
  let boardMap = new Map<string, { pct: number; upCount: number; downCount: number }>();
  let layout: HeatLayout = { groups: [], rects: [] };
  let items: HeatItem[] = [];

  /* ------------------------------ 顶部工具 ------------------------------ */

  const segView = el('div', { class: 'seg' });
  const segGroup = el('div', { class: 'seg' });
  const segMetric = el('div', { class: 'seg' });
  const segWeight = el('div', { class: 'seg' });
  const segBar = el('div', { class: 'seg' });
  /** 视图口径说明（随榜单/面积图切换） */
  const viewSubtitle = el('span', { class: 'page__sub' }, ['按涨跌幅排序，条形长度=相对强弱']);
  /** 权重模式说明 + 当前最大两组的实际面积比，避免用户觉得按钮点了没反应 */
  const weightHint = el('div', {
    class: 'page__sub num',
    style: { padding: '0 14px 6px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  });

  function fillSeg(
    seg: HTMLElement,
    list: { id: string; name: string; desc?: string }[],
    current: string,
    onPick: (id: string) => void,
  ): void {
    seg.replaceChildren();
    for (const it of list) {
      seg.append(
        el('button', {
          class: 'btn btn--sm' + (it.id === current ? ' is-on' : ''),
          title: it.desc,
          style: { border: 'none', borderRadius: '0', height: '26px' },
          onclick: () => {
            onPick(it.id);
            syncSegs();
            void redraw();
          },
        }, [it.name]),
      );
    }
  }

  function syncSegs(): void {
    fillSeg(segView, VIEW_MODES, viewMode, (id) => { viewMode = id as ViewMode; });
    fillSeg(segGroup, GROUP_MODES, groupMode, (id) => { groupMode = id as GroupMode; });
    fillSeg(segMetric, METRIC_MODES, metricMode, (id) => { metricMode = id as MetricMode; });
    fillSeg(segWeight, WEIGHT_MODES, weightMode, (id) => { weightMode = id as HeatWeightMode; });
    fillSeg(segBar, BAR_METRICS, barMetric, (id) => {
      barMetric = id as HeatBarMetric;
      rankHandle.setMetric(barMetric);
    });
  }

  /* ------------------------------ 画布区 ------------------------------ */

  /**
   * 热力图画布宿主。
   * 渲染由 `market/heatRender.ts` 负责（两层 canvas：静态 treemap + 动画层），
   * 这样「全市场热力图页」与「布局页热力图窗格」共用同一套渲染逻辑，
   * 不会出现「页面上有分组和名字、窗格里只有一堆色块」的割裂。
   */
  const canvasHost = el('div', {
    style: { position: 'relative', flex: '1', minHeight: '0', overflow: 'hidden' },
  });

  const tooltip = el('div', {
    class: 'card',
    style: {
      position: 'absolute',
      pointerEvents: 'none',
      display: 'none',
      padding: '6px 8px',
      zIndex: '20',
      fontSize: '12px',
      lineHeight: '1.6',
      whiteSpace: 'nowrap',
    },
  });

  const canvasArea = canvasHost;

  /** 榜单视图容器：非面积、无 rAF，稳定可读 */
  const rankHost = el('div', {
    style: { position: 'relative', flex: '1', minHeight: '0', overflow: 'hidden', display: 'none' },
  });
  const rankHandle: HeatRankHandle = createHeatRank(rankHost, { limit: RANK_LIMIT });

  /* ------------------------------ 图例与统计 ------------------------------ */

  const legendCanvas = el('canvas', {
    // IMP-005：图例色带画布加稳定标识，与 treemap 底图区分
    'data-testid': 'heatmap-legend-canvas',
    style: { width: '100%', height: '8px', display: 'block' },
  }) as HTMLCanvasElement;

  const statLine = el('div', { class: 'row' });

  const legendBar = el('div', {
    style: { padding: '6px 14px', borderTop: '1px solid var(--border)', background: 'var(--surface-solid)' },
  }, [
    el('div', { class: 'heat-legend', style: { background: 'none', padding: '0' } }, [legendCanvas]),
    el('div', { class: 'row', style: { justifyContent: 'space-between', marginTop: '4px' } }, [
      el('div', { class: 'legend' }, [
        el('span', {}, [el('i', { style: { background: 'rgb(8,153,129)' } }), '跌']),
        el('span', {}, [el('i', { style: { background: 'rgb(156,163,175)' } }), '平']),
        el('span', {}, [el('i', { style: { background: 'rgb(242,54,69)' } }), '涨']),
      ]),
      statLine,
    ]),
  ]);

  /* ------------------------------ 详情区 ------------------------------ */

  const detail = el('div', {
    style: {
      padding: '8px 14px',
      borderTop: '1px solid var(--border)',
      background: 'var(--surface-solid)',
      minHeight: '56px',
    },
  }, [el('div', { class: 'page__sub' }, ['点击任意色块查看个股详情'])]);

  /* ------------------------------ 数据加载 ------------------------------ */

  async function fetchMarket(): Promise<Quote[]> {
    const out: Quote[] = [];
    let page = 1;
    while (out.length < MARKET_LIMIT && page <= 10) {
      const data = await api.getList('all', { sort: 'amount', page, size: PAGE_SIZE });
      if (!data.items.length) break;
      out.push(...data.items);
      if (out.length >= data.total) break;
      page++;
    }
    return out;
  }

  /**
   * 构建「个股 secid → 板块名」映射。
   * ------------------------------------------------------------------
   * 主通道（东财清单）被限流时，`/api/list` 会降级到新浪清单，
   * 而新浪清单**不带 industry 字段** —— 此时「行业」分组会全部掉进「其他」，
   * 用户看到的就是「分组 / 面积 / 权重按钮点了没反应」。
   * 这里用板块成分股接口把行业回填回来；概念分组也复用同一套逻辑。
   */
  async function buildBoardMemberMap(
    type: 'industry' | 'concept',
    boardLimit: number,
  ): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    try {
      const boards = await api.getBoards(type);
      const top = boards
        .slice()
        .sort((a, b) => b.amount - a.amount)
        .slice(0, boardLimit);
      let cursor = 0;
      let failed = 0;
      const worker = async (): Promise<void> => {
        while (cursor < top.length) {
          const b = top[cursor++];
          try {
            const members = await api.getBoardMembers(b.secid, BOARD_MEMBER_LIMIT);
            for (const m of members) {
              if (!map.has(m.secid)) map.set(m.secid, b.name);
            }
          } catch (e) {
            failed++;
            console.warn(`[heatmap] ${type} 板块 ${b.name} 成分股拉取失败`, e);
          }
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(BOARD_FETCH_CONCURRENCY, top.length) }, worker),
      );
      if (failed) console.warn(`[heatmap] ${type} 板块成分股失败 ${failed}/${top.length}`);
    } catch (e) {
      // 板块整体不可用时保留空映射，buildItems() 会退化为「其他」分组
      console.warn(`[heatmap] ${type} 板块列表不可用`, e);
    }
    return map;
  }

  async function load(): Promise<void> {
    canvasArea.style.opacity = '0.5';
    try {
      const [list, boards] = await Promise.all([
        fetchMarket(),
        api.getBoards('industry').catch(() => []),
      ]);
      quotes = list;
      codeMap = new Map(list.map((q) => [q.code, q]));
      boardMap = new Map<string, { pct: number; upCount: number; downCount: number }>(
        boards.map((b): [string, { pct: number; upCount: number; downCount: number }] => [
          b.name,
          { pct: b.pct, upCount: b.upCount, downCount: b.downCount },
        ]),
      );
      // 主清单缺行业字段时才回填；概念分组始终需要成分股映射
      const needIndustryFallback = quotes.some((q) => !q.industry);
      const [industry, concept] = await Promise.all([
        needIndustryFallback
          ? buildBoardMemberMap('industry', INDUSTRY_BOARD_LIMIT)
          : Promise.resolve(new Map<string, string>()),
        buildBoardMemberMap('concept', CONCEPT_BOARD_LIMIT),
      ]);
      industryMap = industry;
      conceptMap = concept;
    } catch (e) {
      toast(`全市场行情加载失败：${(e as Error).message}`, 'warn');
    }
    canvasArea.style.opacity = '1';
    redraw();
  }

  /**
   * 按当前维度构造分组。
   *
   * 面积指标的兜底链：**成交额 → 成交量 → 总市值**。
   * 盘前（未开盘）当日成交额与成交量都是 0，若只用成交额做过滤，
   * 全市场会被清空 —— 热力图就是一片空白，用户看到的是「页面坏了」。
   * 而总市值在任何时候都有值，且同样是「体量」的度量，
   * 所以用它兜底能让热力图在盘前依然按体量正确铺开。
   */
  function buildItems(): HeatItem[] {
    const out: HeatItem[] = [];
    for (const q of quotes) {
      const primary = metricMode === 'amount' ? q.amount : q.volume;
      const value = primary > 0 ? primary : (q.marketCap ?? 0);
      if (!(value > 0)) continue;
      let group = '全部';
      if (groupMode === 'industry') group = q.industry || industryMap.get(q.secid) || '其他';
      else if (groupMode === 'concept') group = conceptMap.get(q.secid) || '其他';
      out.push({
        code: q.code,
        secid: q.secid,
        name: q.name,
        value,
        pct: q.pct,
        group,
        groupName: group,
      });
    }
    return out;
  }

  /* ------------------------------ 绘制 ------------------------------ */

  function drawLegend(): void {
    const stops = heatLegendStops();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = legendCanvas.clientWidth || 600;
    const h = 8;
    legendCanvas.width = Math.round(w * dpr);
    legendCanvas.height = Math.round(h * dpr);
    const ctx = legendCanvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const segW = w / stops.length;
    for (let i = 0; i < stops.length; i++) {
      const [r, g, b] = pctToRgb(stops[i]);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(i * segW, 0, Math.ceil(segW), h);
    }
  }

  /**
   * 重绘。
   *
   * 组头涨跌幅用 `boardMap`（板块实时涨跌），拿不到时退回组内均值；
   * 这一点原来是在页面里画组头时处理的，现在交给共享渲染器，
   * 通过 `groupPct` 回调把外部数据喂进去 —— 渲染器不关心数据来源。
   */
  function redraw(): void {
    items = buildItems();
    const groups = buildHeatGroups(items, weightMode);
    const st = heatStats(items);
    statLine.replaceChildren(
      el('span', { class: 'page__sub num' }, [`共 ${st.total}`]),
      el('span', { class: 'num up' }, [`涨 ${st.up}`]),
      el('span', { class: 'num down' }, [`跌 ${st.down}`]),
      el('span', { class: 'num flat' }, [`平 ${st.flat}`]),
      el('span', { class: 'page__sub num' }, [`分组 ${groups.length}`]),
    );

    if (viewMode === 'rank') {
      viewSubtitle.textContent = '按涨跌幅排序，条形长度=相对强弱，红涨绿跌';
      weightHint.textContent = '榜单视图 ｜ 分组决定“分组”列，面积指标决定成交额列；权重设置只对面积图生效';
      canvasArea.style.display = 'none';
      rankHost.style.display = 'block';
      rankHandle.setData(items);
      detail.replaceChildren(el('div', { class: 'page__sub' }, ['点击任意行查看个股详情']));
    } else {
      viewSubtitle.textContent = '面积=成交额/成交量，色深=涨跌幅，极值块呼吸提示';
      // 当前权重模式说明 + 实际前两组面积比；只有一组时明确提示模式不影响布局
      const desc = WEIGHT_MODES.find((m) => m.id === weightMode)?.desc ?? '';
      if (groups.length < 2) {
        weightHint.textContent = `权重：${desc} ｜ 当前只有 1 个组，切换权重不改变布局`;
      } else {
        const [a, b] = groups;
        const ratio = b.weight > 0 ? (a.weight / b.weight).toFixed(2) : '—';
        weightHint.textContent = `权重：${desc} ｜ 组面积比 ${a.name} ${ratio} : 1 ${b.name}`;
      }
      rankHost.style.display = 'none';
      canvasArea.style.display = 'block';
      layout = { groups: [], rects: [] };
      renderer.resize();
      renderer.setData(groups, items);
      detail.replaceChildren(el('div', { class: 'page__sub' }, ['点击任意色块查看个股详情']));
    }

    drawLegend();
  }

  /* ------------------------------ 交互 ------------------------------ */
  /*
   * 命中测试、悬浮高亮、点击描边全部交给共享渲染器，
   * 这里只负责把结果翻译成「提示框」和「详情面板」。
   */

  function onHover(item: HeatItem | null, x: number, y: number): void {
    if (!item) {
      tooltip.style.display = 'none';
      return;
    }
    const q = codeMap.get(item.code);
    tooltip.replaceChildren(
      el('div', { style: { fontWeight: '600' } }, [item.name]),
      el('div', { class: `num ${pctClass(item.pct)}` }, [fmtPct(item.pct)]),
      el('div', { class: 'page__sub num' }, [
        metricMode === 'amount' ? `成交额 ${fmtAmount(q?.amount ?? 0)}` : `成交量 ${fmtAmount(q?.volume ?? 0)}`,
      ]),
    );
    tooltip.style.display = 'block';
    const rect = canvasArea.getBoundingClientRect();
    const tx = Math.min(x + 12, rect.width - 170);
    tooltip.style.left = `${Math.max(0, tx)}px`;
    tooltip.style.top = `${Math.max(0, y + 12)}px`;
  }

  function onSelect(item: HeatItem | null): void {
    if (!item) return;
    const q = codeMap.get(item.code);
    if (!q) return;
    const stat = (k: string, v: string, cls = ''): HTMLElement =>
      el('div', { class: 'stat' }, [
        el('div', { class: 'stat__k' }, [k]),
        el('div', { class: `stat__v num ${cls}` }, [v]),
      ]);
    detail.replaceChildren(
      el('div', { class: 'row', style: { justifyContent: 'space-between', alignItems: 'center' } }, [
        el('div', { class: 'row' }, [
          el('b', {}, [q.name]),
          el('span', { class: 'tbl__code' }, [q.code]),
          el('span', { class: 'tag' }, [q.industry ?? '—']),
        ]),
        el('div', { class: 'row' }, [
          el('span', { class: `num ${pctClass(q.pct)}` }, [fmtPct(q.pct)]),
          el('span', { class: 'num' }, [q.price.toFixed(2)]),
          // 打开该股的 K 线详情（官网行为：热力图点方块 → 看个股）
          el('button', {
            class: 'btn btn--sm',
            onclick: () => openStock(q.secid),
          }, ['打开详情']),
        ]),
      ]),
      el('div', { class: 'grid grid--4', style: { marginTop: '6px' } }, [
        stat('成交额', fmtAmount(q.amount)),
        stat('成交量', fmtAmount(q.volume)),
        stat('换手率', q.turnover === null || q.turnover === undefined ? '—' : `${q.turnover.toFixed(2)}%`),
        stat('量比', q.volumeRatio === null || q.volumeRatio === undefined ? '—' : q.volumeRatio.toFixed(2)),
        stat('总市值', fmtAmount(q.marketCap)),
        stat('市盈率', q.pe ? q.pe.toFixed(2) : '—'),
        stat('市净率', q.pb ? q.pb.toFixed(2) : '—'),
        stat('今开 / 最高 / 最低', `${q.open.toFixed(2)} / ${q.high.toFixed(2)} / ${q.low.toFixed(2)}`),
      ]),
    );
  }

  /* ------------------------------ 装配 ------------------------------ */

  /**
   * 共享热力图渲染器。
   * 组头涨跌幅取板块实时数据（boardMap），取不到时由渲染器退回组内均值。
   */
  const renderer: HeatRenderer = createHeatRenderer(canvasHost, {
    groupPct: (name) => {
      const b = boardMap.get(name);
      return b ? b.pct : null;
    },
    onHover,
    onSelect,
  });
  canvasHost.append(tooltip);

  const root = el('div', {
    style: { position: 'absolute', inset: '0', display: 'flex', flexDirection: 'column' },
  }, [
    el('div', {
      style: { padding: '8px 14px', borderBottom: '1px solid var(--border)', background: 'var(--surface-solid)' },
    }, [
      el('div', { class: 'row' }, [
        el('b', {}, ['全市场热力图']),
        viewSubtitle,
        el('span', { style: { flex: '1' } }),
        el('span', { class: 'page__sub' }, ['视图']), segView,
        el('span', { class: 'page__sub' }, ['分组']), segGroup,
        el('span', { class: 'page__sub' }, ['面积']), segMetric,
        el('span', { class: 'page__sub' }, ['权重']), segWeight,
        el('span', { class: 'page__sub' }, ['榜单条长']), segBar,
        el('button', { class: 'btn btn--sm', onclick: () => void load() }, ['刷新']),
      ]),
      weightHint,
    ]),
    canvasArea,
    rankHost,
    legendBar,
    detail,
  ]);

  host.style.position = 'relative';
  host.style.height = '100%';
  host.append(root);

  syncSegs();
  await load();

  const onResize = () => {
    if (viewMode === 'treemap') renderer.resize();
    redraw();
  };
  window.addEventListener('resize', onResize);

  return () => {
    window.removeEventListener('resize', onResize);
    renderer.destroy();
    rankHandle.destroy();
  };
}
