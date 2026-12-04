/**
 * 轮动轨迹分析页（新功能）
 * ------------------------------------------------------------------
 * 相对轮动页解决「当前帧谁强谁弱」，本页解决「250 帧里发生了什么」。
 * 四个联动视图共用同一个帧指针与选中的行业：
 *   1. 统计表：强度 / 路径 / 跨象限次数 / 各象限停留 / 近期变化；
 *   2. 时间矩阵：横轴帧、纵轴行业、颜色=象限，一眼看轮动节奏；
 *   3. 2D 轨迹：保留四象限可读性的平面视图 + 时间滑杆；
 *   4. 3D 轨迹：x=RS、y=Momentum、z=时间，可旋转缩放的探索视图。
 *
 * 不替换原「相对轮动」页，两者口径完全一致（共用 rrgData / rrg 引擎）。
 */

import { el, store, toast } from '../core/store';
import { loadRrgSeries, RRG_PERIODS, type RrgPeriod } from '../market/rrgData';
import {
  computeRrg,
  rrgFrameAt,
  rrgFrameStepMs,
  rrgQuadrant,
  RRG_MIN_FRAME_MS,
  RRG_MAX_FRAME_MS,
  RRG_QUAD_LABEL,
  RRG_SPEED_STEPS,
  type RrgModel,
  type RrgRankingMode,
  type RrgSeries,
} from '../market/rrg';
import {
  ANALYTICS_QUAD_ORDER,
  buildQuadMatrix,
  computeRrgStats,
  type RrgIndustryStat,
} from '../market/rrgAnalytics';
import { createRrgScene3d, type RrgScene3dHandle } from '../market/rrgScene3d';
import { themeOf, withAlpha, type ChartTheme } from '../chart/theme';

/** 视图模式 */
type ViewMode = 'stats' | 'matrix' | 'scene2d' | 'scene3d';

/** 统计表排序字段 */
type SortKey = 'intensity' | 'r' | 'crossCount' | 'recentDelta' | 'pathLength';

/** 视图清单 */
const VIEW_MODES: { id: ViewMode; name: string; desc: string }[] = [
  { id: 'stats', name: '统计表', desc: '每个行业的强度、路径、跨象限次数与近期变化，可排序' },
  { id: 'matrix', name: '时间矩阵', desc: '横轴时间、纵轴行业、颜色=象限；点击格子跳到该帧' },
  { id: 'scene2d', name: '2D 轨迹', desc: '传统四象限散点 + 时间滑杆，最易读的平面视图' },
  { id: 'scene3d', name: '3D 轨迹', desc: 'x=RS、y=动量、z=时间；拖动旋转、滚轮缩放' },
];

/** 排名模式（与原 RRG 页一致） */
const RANK_MODES: { id: RrgRankingMode; name: string }[] = [
  { id: 'composite', name: '综合' },
  { id: 'uniform', name: '均匀' },
  { id: 'pctChg', name: '涨幅' },
  { id: 'amplitude', name: '振幅' },
  { id: 'amount', name: '成交额' },
];

/** 排序选项 */
const SORT_KEYS: { id: SortKey; name: string }[] = [
  { id: 'intensity', name: '强度' },
  { id: 'r', name: 'RS' },
  { id: 'crossCount', name: '跨象限' },
  { id: 'recentDelta', name: '近期变化' },
  { id: 'pathLength', name: '路径' },
];

/** 参与轮动的行业数量 */
const BOARD_COUNT = 10;
/** 时间矩阵列数 */
const MATRIX_COLS = 60;
/** 矩阵行高（像素） */
const MATRIX_ROW_H = 22;
/** 矩阵左侧行业名列宽 */
const MATRIX_LABEL_W = 96;
/** 矩阵顶部刻度高度 */
const MATRIX_HEAD_H = 18;
/** 进度滑杆最大值 */
const RANGE_MAX = 1000;
/** 最近变化回看帧数 */
const RECENT_WINDOW = 5;
/** hover 命中半径 */
const HIT_RADIUS = 12;
/** 2D 视图近期高亮窗口（帧） */
const SCENE2D_RECENT_WINDOW = 20;
/** 鼠标拖拽旋转灵敏度 */
const DRAG_SENSITIVITY = 0.008;
/** 滚轮缩放灵敏度 */
const WHEEL_SENSITIVITY = 0.0012;

/**
 * 页面渲染入口。
 * @param host 页面容器
 */
export async function render(host: HTMLElement, _params: Record<string, unknown>): Promise<() => void> {
  let rankMode: RrgRankingMode = 'composite';
  let speed = 1;
  let period: RrgPeriod = '1d';
  let view: ViewMode = 'stats';
  let sortKey: SortKey = 'intensity';
  let progress = 1;
  let playing = false;
  let timer: number | null = null;
  let manualFrameMs: number | null = null;
  /** 选中的行业下标，-1 表示全部 */
  let selected = -1;
  /** hover 的行业下标，-1 表示无 */
  let hovered = -1;

  let series: RrgSeries[] = [];
  let model: RrgModel | null = null;
  let scene3d: RrgScene3dHandle | null = null;
  let dragging = false;
  let dragX = 0;
  let dragY = 0;

  /* ------------------------------ 顶部工具 ------------------------------ */

  const segView = el('div', { class: 'seg' });
  const segRank = el('div', { class: 'seg' });
  const segSpeed = el('div', { class: 'seg' });
  const segPeriod = el('div', { class: 'seg' });
  const segSort = el('div', { class: 'seg' });
  const frameLabel = el('span', { class: 'page__sub num' }, ['—']);
  const stepLabel = el('span', { class: 'page__sub num' }, ['—']);
  const playBtn = el('button', { class: 'btn btn--sm' }, ['▶ 回放']);
  const frameMsInput = el('input', {
    type: 'number',
    min: String(RRG_MIN_FRAME_MS),
    max: String(RRG_MAX_FRAME_MS),
    step: '50',
    placeholder: '自动',
    title: '单帧时间（毫秒，1x 基准）。留空=自动；数值越大越慢；实际按倍速缩放。',
    style: { width: '76px' },
    'aria-label': '单帧时间（毫秒）',
  }) as HTMLInputElement;

  const range = el('input', {
    type: 'range',
    min: '0',
    max: String(RANGE_MAX),
    value: String(RANGE_MAX),
    'aria-label': '回放进度',
    style: { flex: '1', minWidth: '160px' },
    oninput: (e: Event) => {
      progress = Number((e.target as HTMLInputElement).value) / RANGE_MAX;
      draw();
    },
  }) as HTMLInputElement;

  /** 通用分段按钮填充 */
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
          class: it.id === current ? 'is-on' : '',
          title: it.desc,
          onclick: () => {
            onPick(it.id);
            syncSegs();
            draw();
          },
        }, [it.name]),
      );
    }
  }

  /** 同步所有分段控件 */
  function syncSegs(): void {
    fillSeg(segView, VIEW_MODES, view, (id) => { view = id as ViewMode; });
    fillSeg(segRank, RANK_MODES, rankMode, (id) => { rankMode = id as RrgRankingMode; });
    fillSeg(segSpeed, RRG_SPEED_STEPS.map((s) => ({ id: String(s), name: `${s}x` })), String(speed), (id) => {
      speed = Number(id);
      updateStepLabel();
      if (playing) {
        stopPlay();
        startPlay(false);
      }
    });
    fillSeg(segPeriod, RRG_PERIODS.map((p) => ({ id: p.id, name: p.name })), period, (id) => {
      if (period === id) return;
      period = id as RrgPeriod;
      void load();
    });
    fillSeg(segSort, SORT_KEYS, sortKey, (id) => { sortKey = id as SortKey; });
    segSort.style.display = view === 'stats' ? '' : 'none';
  }

  /** 当前实际单帧间隔：自动按总时长反推，手动按 1x 基准除以倍速 */
  function currentStepMs(): number {
    if (manualFrameMs !== null) {
      const sp = speed > 0 ? speed : 1;
      return Math.min(RRG_MAX_FRAME_MS, Math.max(RRG_MIN_FRAME_MS, Math.round(manualFrameMs / sp)));
    }
    return model ? rrgFrameStepMs(model.frames, speed) : 0;
  }

  /** 更新界面上的单帧提示 */
  function updateStepLabel(): void {
    const ms = currentStepMs();
    stepLabel.textContent = ms > 0 ? `· ${ms}ms/帧${manualFrameMs === null ? '（自动）' : '（手动）'}` : '';
  }

  /** 应用用户输入的单帧时间；留空恢复自动 */
  function applyFrameMsInput(): void {
    const raw = frameMsInput.value.trim();
    if (!raw) {
      manualFrameMs = null;
      toast('已恢复自动帧间隔', 'ok');
    } else {
      const n = Number(raw);
      if (!Number.isFinite(n) || n < RRG_MIN_FRAME_MS || n > RRG_MAX_FRAME_MS) {
        frameMsInput.value = '';
        manualFrameMs = null;
        toast(`帧间隔需在 ${RRG_MIN_FRAME_MS}~${RRG_MAX_FRAME_MS}ms 之间，已恢复自动`, 'warn');
      } else {
        manualFrameMs = Math.round(n);
        frameMsInput.value = String(manualFrameMs);
        toast(`已设为 ${manualFrameMs}ms/帧（1x 基准）`, 'ok');
      }
    }
    updateStepLabel();
    if (playing) {
      stopPlay();
      startPlay(false);
    }
  }

  frameMsInput.addEventListener('change', applyFrameMsInput);

  /* ------------------------------ 视图容器 ------------------------------ */

  const statsHost = el('div', { class: 'ra-stats' });
  // IMP-005：三视图画布互斥显示，加稳定标识替代 .first()/.last() 的顺序依赖
  const matrixCanvas = el('canvas', { class: 'ra-canvas', 'data-testid': 'rrg-matrix-canvas' }) as HTMLCanvasElement;
  const scene2dCanvas = el('canvas', { class: 'ra-canvas', 'data-testid': 'rrg-scene2d-canvas' }) as HTMLCanvasElement;
  const scene3dCanvas = el('canvas', { class: 'ra-canvas', 'data-testid': 'rrg-scene3d-canvas' }) as HTMLCanvasElement;

  const tooltip = el('div', {
    class: 'card ra-tip',
    style: { position: 'absolute', pointerEvents: 'none', display: 'none', zIndex: '20' },
  });

  /** 3D 视角提示与重置按钮 */
  const viewHint = el('div', {
    class: 'page__sub',
    style: { position: 'absolute', left: '10px', bottom: '8px', pointerEvents: 'none' },
  }, ['拖动旋转 · 滚轮缩放']);
  const resetViewBtn = el('button', {
    class: 'btn btn--sm',
    style: { position: 'absolute', right: '10px', bottom: '8px' },
    onclick: () => {
      scene3d?.resetView();
      draw();
    },
  }, ['重置视角']);

  const matrixArea = el('div', { class: 'ra-view' }, [matrixCanvas, tooltip]);
  const scene2dArea = el('div', { class: 'ra-view' }, [scene2dCanvas, tooltip]);
  const scene3dArea = el('div', { class: 'ra-view' }, [scene3dCanvas, viewHint, resetViewBtn, tooltip]);
  const viewHost = el('div', { class: 'ra-host' }, [statsHost, matrixArea, scene2dArea, scene3dArea]);

  /** 同步视图显隐 */
  function syncViews(): void {
    statsHost.style.display = view === 'stats' ? '' : 'none';
    matrixArea.style.display = view === 'matrix' ? '' : 'none';
    scene2dArea.style.display = view === 'scene2d' ? '' : 'none';
    scene3dArea.style.display = view === 'scene3d' ? '' : 'none';
    tooltip.style.display = 'none';
  }

  /* ------------------------------ 数据 ------------------------------ */

  /** 拉取行业序列并重建模型 */
  async function load(): Promise<void> {
    const opt = RRG_PERIODS.find((p) => p.id === period) ?? RRG_PERIODS[0];
    statsHost.replaceChildren(el('div', { class: 'empty' }, [`加载行业数据（${opt.name}）…`]));
    try {
      const loaded = await loadRrgSeries(BOARD_COUNT, period);
      if (!loaded.length) {
        statsHost.replaceChildren(el('div', { class: 'empty' }, ['行业数据不可用，暂时无法分析']));
        return;
      }
      series = loaded;
      rebuildModel();
    } catch (e) {
      console.error('[rrgAnalytics] 数据加载异常', e);
      statsHost.replaceChildren(el('div', { class: 'empty' }, ['行业数据加载失败，请稍后重试']));
      toast('行业数据加载失败，请稍后重试', 'warn');
    }
  }

  /** 按当前容器尺寸重建 RRG 模型 */
  function rebuildModel(): void {
    if (!series.length) return;
    const rect = viewHost.getBoundingClientRect();
    const w = Math.max(320, rect.width || 720);
    const h = Math.max(260, rect.height || 520);
    model = computeRrg(series, rankMode, w, h);
    scene3d = createRrgScene3d(scene3dCanvas, model, series, themeOf(store.get().settings.theme));
    progress = 1;
    range.value = String(RANGE_MAX);
    draw();
  }

  /** 取当前主题配色 */
  function palette(): ChartTheme {
    return themeOf(store.get().settings.theme);
  }

  /**
   * 统一绘制入口：所有视图共享 frame 与 selected。
   */
  function draw(): void {
    syncViews();
    if (!model) return;
    const frame = rrgFrameAt(model, progress);
    frameLabel.textContent = `第 ${frame + 1} / ${model.frames} 帧`;
    updateStepLabel();

    if (view === 'stats') renderStats(frame);
    else if (view === 'matrix') renderMatrix(frame);
    else if (view === 'scene2d') renderScene2d(frame);
    else if (view === 'scene3d') renderScene3d(frame);
  }

  /* ------------------------------ 统计表 ------------------------------ */

  /** 统计表：按指定字段排序，点击行选中该行业 */
  function renderStats(frame: number): void {
    if (!model) return;
    const stats = computeRrgStats(model, series, frame, RECENT_WINDOW);
    stats.sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (typeof av === 'number' && typeof bv === 'number') return bv - av;
      return String(av).localeCompare(String(bv));
    });

    const head = el('div', { class: 'ra-tr ra-tr--head' }, [
      el('span', {}, ['行业']),
      el('span', {}, ['象限']),
      el('span', {}, ['RS']),
      el('span', {}, ['动量']),
      el('span', {}, ['强度']),
      el('span', {}, ['均强']),
      el('span', {}, ['路径']),
      el('span', {}, ['跨象限']),
      el('span', {}, ['领先/改善/滞后/衰退']),
      el('span', {}, ['近5帧ΔRS']),
      el('span', {}, ['权重']),
    ]);

    const rows = stats.map((st) => {
      const i = series.findIndex((s) => s.code === st.code);
      const color = palette().quad[st.quad];
      return el('div', {
        class: 'ra-tr' + (selected === i ? ' is-selected' : ''),
        onclick: () => {
          selected = selected === i ? -1 : i;
          renderStats(frame);
        },
      }, [
        el('span', { class: 'ra-name' }, [
          el('i', { class: 'ra-dot', style: { background: color } }),
          st.name,
        ]),
        el('span', { class: 'ra-tag', style: { color } }, [RRG_QUAD_LABEL[st.quad]]),
        el('span', { class: 'num' }, [st.r.toFixed(2)]),
        el('span', { class: 'num' }, [st.m.toFixed(2)]),
        el('span', { class: 'num ra-strong' }, [st.intensity.toFixed(2)]),
        el('span', { class: 'num' }, [st.avgIntensity.toFixed(2)]),
        el('span', { class: 'num' }, [st.pathLength.toFixed(1)]),
        el('span', { class: 'num' }, [String(st.crossCount)]),
        el('span', { class: 'num ra-dwell' }, [
          `${st.dwell.leading}/${st.dwell.improving}/${st.dwell.lagging}/${st.dwell.weakening}`,
        ]),
        el('span', { class: `num ${st.recentDelta >= 0 ? 'up' : 'down'}` }, [`${st.recentDelta >= 0 ? '+' : ''}${st.recentDelta.toFixed(2)}`]),
        el('span', { class: 'num' }, [st.weight.toFixed(1)]),
      ]);
    });
    statsHost.replaceChildren(head, ...rows);
  }

  /* ------------------------------ 时间矩阵 ------------------------------ */

  /** 矩阵 hover 命中：返回命中的行列，未命中返回 null */
  function hitMatrix(e: MouseEvent): { row: number; col: number } | null {
    const rect = matrixCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left - MATRIX_LABEL_W;
    const y = e.clientY - rect.top - MATRIX_HEAD_H;
    if (x < 0 || y < 0 || !series.length) return null;
    const colW = Math.max(1, (rect.width - MATRIX_LABEL_W) / MATRIX_COLS);
    const col = Math.floor(x / colW);
    const row = Math.floor(y / MATRIX_ROW_H);
    if (col < 0 || col >= MATRIX_COLS || row < 0 || row >= series.length) return null;
    return { row, col };
  }

  /** 时间 × 行业 × 象限矩阵 */
  function renderMatrix(frame: number): void {
    if (!model) return;
    const rect = matrixArea.getBoundingClientRect();
    const w = Math.max(320, rect.width || 720);
    const h = Math.max(120, series.length * MATRIX_ROW_H + MATRIX_HEAD_H + 8);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    matrixCanvas.width = Math.round(w * dpr);
    matrixCanvas.height = Math.round(h * dpr);
    matrixCanvas.style.width = `${w}px`;
    matrixCanvas.style.height = `${h}px`;
    const ctx = matrixCanvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const T = palette();
    const matrix = buildQuadMatrix(series, frame, MATRIX_COLS, model.perframe);
    const colW = Math.max(1, (w - MATRIX_LABEL_W) / MATRIX_COLS);
    const currentCol = Math.floor(((frame + 1) / model.frames) * MATRIX_COLS) - 1;

    // 顶部帧刻度
    ctx.fillStyle = T.textSub;
    ctx.font = '10px ui-monospace, monospace';
    for (let c = 0; c < MATRIX_COLS; c += 10) {
      ctx.fillText(`F${matrix.colFrames[c][1] + 1}`, MATRIX_LABEL_W + c * colW + 2, 12);
    }

    matrix.cells.forEach((cells, row) => {
      const y = MATRIX_HEAD_H + row * MATRIX_ROW_H;
      ctx.fillStyle = row === selected ? T.bgHigh : T.textSub;
      ctx.font = '11px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText(series[row].name, 6, y + MATRIX_ROW_H / 2 + 4);
      cells.forEach((cell, col) => {
        const alpha = Math.min(1, 0.35 + cell.weight / 18);
        ctx.fillStyle = withAlpha(T.quad[cell.quad], alpha);
        ctx.fillRect(MATRIX_LABEL_W + col * colW + 0.5, y + 2, Math.max(1, colW - 1), MATRIX_ROW_H - 4);
      });
    });

    // 当前帧竖线
    if (currentCol >= 0) {
      const x = MATRIX_LABEL_W + currentCol * colW;
      ctx.strokeStyle = T.text;
      ctx.lineWidth = 1;
      ctx.strokeRect(x, MATRIX_HEAD_H - 2, colW, series.length * MATRIX_ROW_H + 2);
    }
  }

  /** 矩阵交互：hover 读数、点击跳帧并选中行业 */
  matrixCanvas.addEventListener('mousemove', (e: MouseEvent) => {
    const hit = hitMatrix(e);
    if (!hit || !model) {
      tooltip.style.display = 'none';
      hovered = -1;
      return;
    }
    hovered = hit.row;
    const cell = buildQuadMatrix(series, rrgFrameAt(model, progress), MATRIX_COLS, model.perframe)
      .cells[hit.row]?.[hit.col];
    if (!cell) return;
    tooltip.replaceChildren(
      el('div', {}, [series[hit.row].name]),
      el('div', { class: 'page__sub' }, [`第 ${cell.frame + 1} 帧 · ${RRG_QUAD_LABEL[cell.quad]}`]),
      el('div', { class: 'page__sub num' }, [`RS ${cell.r.toFixed(2)} / M ${cell.m.toFixed(2)}`]),
    );
    tooltip.style.display = '';
    tooltip.style.left = `${e.offsetX + 12}px`;
    tooltip.style.top = `${e.offsetY + 12}px`;
  });

  matrixCanvas.addEventListener('mouseleave', () => {
    tooltip.style.display = 'none';
    hovered = -1;
  });

  matrixCanvas.addEventListener('click', (e: MouseEvent) => {
    const hit = hitMatrix(e);
    if (!hit || !model) return;
    selected = hit.row;
    const matrix = buildQuadMatrix(series, rrgFrameAt(model, progress), MATRIX_COLS, model.perframe);
    const frame = matrix.colFrames[hit.col]?.[1] ?? 0;
    progress = frame / Math.max(1, model.frames - 1);
    range.value = String(Math.round(progress * RANGE_MAX));
    draw();
  });

  /* ------------------------------ 2D 视图 ------------------------------ */

  /** 平面四象限视图：保留原 RRG 的可读性，叠加选中高亮 */
  function renderScene2d(frame: number): void {
    if (!model) return;
    const rect = scene2dArea.getBoundingClientRect();
    const w = Math.max(320, rect.width || 720);
    const h = Math.max(260, rect.height || 520);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    scene2dCanvas.width = Math.round(w * dpr);
    scene2dCanvas.height = Math.round(h * dpr);
    scene2dCanvas.style.width = `${w}px`;
    scene2dCanvas.style.height = `${h}px`;
    const ctx = scene2dCanvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const T = palette();
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = T.canvasBg;
    ctx.fillRect(0, 0, w, h);

    const cx = model.cx;
    const cy = model.cy;
    const quads: { q: keyof ChartTheme['quad']; x: number; y: number; w: number; h: number; label: string }[] = [
      { q: 'improving', x: 0, y: 0, w: cx, h: cy, label: '改善' },
      { q: 'leading', x: cx, y: 0, w: w - cx, h: cy, label: '领先' },
      { q: 'lagging', x: 0, y: cy, w: cx, h: h - cy, label: '滞后' },
      { q: 'weakening', x: cx, y: cy, w: w - cx, h: h - cy, label: '衰退' },
    ];
    for (const q of quads) {
      if (q.w <= 0 || q.h <= 0) continue;
      ctx.fillStyle = withAlpha(T.quad[q.q], 0.07);
      ctx.fillRect(q.x, q.y, q.w, q.h);
      ctx.fillStyle = withAlpha(T.quad[q.q], 0.6);
      ctx.font = '12px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText(RRG_QUAD_LABEL[q.q], q.x + 8, q.y + 16);
    }

    ctx.strokeStyle = T.axis;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, h);
    ctx.moveTo(0, cy);
    ctx.lineTo(w, cy);
    ctx.stroke();
    ctx.setLineDash([]);

    const md = model;
    md.trails.forEach((trail, i) => {
      const dim = selected !== -1 && selected !== i;
      const color = T.quad[trail.quad];
      // 完整轨迹用平滑点压暗打底，近期窗口用原始点高亮：既保留全貌又不糊成一团
      if (trail.smooth.length > 1) {
        ctx.strokeStyle = withAlpha(color, dim ? 0.04 : 0.14);
        ctx.lineWidth = 1;
        ctx.beginPath();
        trail.smooth.forEach((p, k) => (k === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
        ctx.stroke();
      }
      const last = Math.min(frame, trail.raw.length - 1);
      if (last < 0) return;
      const from = Math.max(0, last - SCENE2D_RECENT_WINDOW);
      if (last > from) {
        ctx.strokeStyle = withAlpha(color, dim ? 0.12 : 0.9);
        ctx.lineWidth = selected === i ? 2.4 : 1.6;
        ctx.beginPath();
        for (let j = from; j <= last; j++) {
          const p = trail.raw[j];
          if (j === from) ctx.moveTo(p[0], p[1]);
          else ctx.lineTo(p[0], p[1]);
        }
        ctx.stroke();
      }
      const [x, y] = trail.raw[last];
      const weight = md.perframe[frame]?.[i] ?? 1;
      const r = Math.max(3, Math.min(10, weight * 0.6));
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = withAlpha(color, dim ? 0.25 : 0.95);
      ctx.fill();
      if (selected === i) {
        ctx.strokeStyle = T.text;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      if (!dim && (selected === i || weight >= 6)) {
        ctx.fillStyle = T.text;
        ctx.font = '11px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
        ctx.fillText(trail.name, x + r + 3, y + 3 + ((i % 3) - 1) * 12);
      }
    });
  }

  /* ------------------------------ 3D 视图 ------------------------------ */

  /** 3D 轨迹：伪透视投影，和回放帧指针联动 */
  function renderScene3d(frame: number): void {
    if (!model || !scene3d) return;
    const rect = scene3dArea.getBoundingClientRect();
    const w = Math.max(320, rect.width || 720);
    const h = Math.max(260, rect.height || 520);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (scene3dCanvas.width !== Math.round(w * dpr) || scene3dCanvas.height !== Math.round(h * dpr)) {
      scene3dCanvas.width = Math.round(w * dpr);
      scene3dCanvas.height = Math.round(h * dpr);
      scene3dCanvas.style.width = `${w}px`;
      scene3dCanvas.style.height = `${h}px`;
    }
    const ctx = scene3dCanvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    scene3d.draw(frame, selected);
  }

  /** 3D 拖动旋转 */
  scene3dCanvas.addEventListener('mousedown', (e: MouseEvent) => {
    dragging = true;
    dragX = e.clientX;
    dragY = e.clientY;
  });
  window.addEventListener('mouseup', () => { dragging = false; });
  scene3dCanvas.addEventListener('mousemove', (e: MouseEvent) => {
    if (!dragging || !scene3d) return;
    const v = scene3d.view();
    scene3d.setView(
      v.yaw + (e.clientX - dragX) * DRAG_SENSITIVITY,
      v.pitch - (e.clientY - dragY) * DRAG_SENSITIVITY,
      v.zoom,
    );
    dragX = e.clientX;
    dragY = e.clientY;
    draw();
  });
  scene3dCanvas.addEventListener('wheel', (e: WheelEvent) => {
    if (!scene3d) return;
    e.preventDefault();
    const v = scene3d.view();
    scene3d.setView(v.yaw, v.pitch, v.zoom * (1 - e.deltaY * WHEEL_SENSITIVITY));
    draw();
  }, { passive: false });

  /** 3D 当前帧节点命中：hover 显示读数，点击选中 */
  scene3dCanvas.addEventListener('mousemove', (e: MouseEvent) => {
    if (view !== 'scene3d' || !scene3d || dragging) return;
    const rect = scene3dCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    let best: { i: number; name: string; quad: keyof ChartTheme['quad']; r: number; m: number } | null = null;
    let bestDist = HIT_RADIUS;
    for (const h of scene3d.heads()) {
      const d = Math.hypot(h.x - x, h.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = { i: h.i, name: h.name, quad: h.quad, r: h.r, m: h.m };
      }
    }
    if (!best) {
      tooltip.style.display = 'none';
      hovered = -1;
      return;
    }
    hovered = best.i;
    tooltip.replaceChildren(
      el('div', {}, [best.name]),
      el('div', { class: 'page__sub' }, [RRG_QUAD_LABEL[best.quad]]),
      el('div', { class: 'page__sub num' }, [`RS ${best.r.toFixed(2)} / M ${best.m.toFixed(2)}`]),
    );
    tooltip.style.display = '';
    tooltip.style.left = `${e.offsetX + 12}px`;
    tooltip.style.top = `${e.offsetY + 12}px`;
  });
  scene3dCanvas.addEventListener('mouseleave', () => { tooltip.style.display = 'none'; });
  scene3dCanvas.addEventListener('click', () => {
    if (hovered >= 0) {
      selected = selected === hovered ? -1 : hovered;
      draw();
    }
  });

  /* ------------------------------ 回放 ------------------------------ */

  function stopPlay(): void {
    if (timer) window.clearInterval(timer);
    timer = null;
    playing = false;
    playBtn.textContent = '▶ 回放';
  }

  /** 开始/继续回放；reset=true 时从首帧开始并立即绘制 */
  function startPlay(reset: boolean): void {
    if (!model) return;
    playing = true;
    playBtn.textContent = '❚❚ 暂停';
    if (reset && progress >= 1) {
      progress = 0;
      range.value = '0';
      draw();
    }
    const stepMs = currentStepMs();
    updateStepLabel();
    timer = window.setInterval(() => {
      if (!model) return;
      progress += 1 / Math.max(1, model.frames - 1);
      if (progress >= 1) {
        progress = 1;
        stopPlay();
      }
      range.value = String(Math.round(progress * RANGE_MAX));
      draw();
    }, stepMs);
  }

  playBtn.addEventListener('click', () => {
    if (playing) stopPlay();
    else startPlay(true);
  });

  /* ------------------------------ 装配 ------------------------------ */

  const root = el('div', {
    style: { position: 'absolute', inset: '0', display: 'flex', flexDirection: 'column' },
  }, [
    el('div', {
      style: { padding: '8px 14px', borderBottom: '1px solid var(--border)', background: 'var(--surface-solid)' },
    }, [
      el('div', { class: 'row' }, [
        el('b', {}, ['轮动轨迹分析']),
        el('span', { class: 'page__sub' }, ['统计表 · 时间矩阵 · 2D / 3D 轨迹，四视图联动']),
        el('span', { style: { flex: '1' } }),
        el('span', { class: 'page__sub' }, ['视图']), segView,
        el('span', { class: 'page__sub' }, ['排序']), segSort,
        el('span', { class: 'page__sub' }, ['排名']), segRank,
        el('span', { class: 'page__sub' }, ['周期']), segPeriod,
        el('span', { class: 'page__sub' }, ['速度']), segSpeed,
        el('button', { class: 'btn btn--sm', onclick: () => void load() }, ['刷新']),
      ]),
      el('div', { class: 'row', style: { marginTop: '6px' } }, [
        range,
        frameLabel,
        stepLabel,
        playBtn,
        el('span', { style: { flex: '1' } }),
        el('span', { class: 'page__sub', title: '单帧时间（毫秒，1x 基准）。留空=自动；数值越大越慢。' }, ['单帧时间(ms)']),
        frameMsInput,
        el('span', { class: 'page__sub', style: { fontSize: '11px' } }, ['留空=自动，越大越慢']),
      ]),
    ]),
    viewHost,
  ]);

  host.style.position = 'relative';
  host.style.height = '100%';
  host.append(root);

  syncSegs();
  await load();
  if (!series.length) toast('行业轮动数据为空，请稍后重试', 'warn');

  /** 窗口尺寸变化：重建模型并让所有视图重画 */
  const onResize = (): void => {
    if (model) rebuildModel();
  };
  window.addEventListener('resize', onResize);

  return () => {
    stopPlay();
    window.removeEventListener('resize', onResize);
    scene3d?.destroy();
  };
}
