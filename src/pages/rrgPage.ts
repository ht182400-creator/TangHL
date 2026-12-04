/**
 * 相对轮动页（RRG）
 * ------------------------------------------------------------------
 * 以等权行业组合为基准，计算各行业的 RS-Ratio / RS-Momentum，
 * 绘制四象限散点轨迹并支持回放。
 */

import { el, store, toast } from '../core/store';
import { loadRrgSeries, RRG_PERIODS, type RrgPeriod } from '../market/rrgData';
import { QUAD_MEANING, termRows, type QuadKey } from '../core/rrgTerms';
import { themeOf } from '../chart/theme';
import {
  computeRrg,
  rrgBubbleAlpha,
  rrgBubbleRadius,
  rrgFrameAt,
  rrgFrameStepMs,
  rrgHeadRadius,
  rrgHeadStrokeWidth,
  rrgQuadrant,
  RRG_MIN_FRAME_MS,
  RRG_MAX_FRAME_MS,
  rrgTailWindow,
  rrgTrailSegments,
  RRG_QUAD_LABEL,
  RRG_SPEED_STEPS,
  RRG_TRAIL_DAYS,
  type RrgModel,
  type RrgQuadrant,
  type RrgRankingMode,
  type RrgSeries,
} from '../market/rrg';

const RANK_MODES: { id: RrgRankingMode; name: string }[] = [
  { id: 'composite', name: '综合' },
  // 官网引擎 RANK_MODES 里这一档叫「均匀」（uniform），
  // 不是「等权」——「等权」在官网指的是另一件事（等权行业组合基准），混用会误导。
  { id: 'uniform', name: '均匀' },
  { id: 'pctChg', name: '涨幅' },
  { id: 'amplitude', name: '振幅' },
  { id: 'amount', name: '成交额' },
];

/** 象限排序权重（右侧面板） */
const QUAD_ORDER: Record<RrgQuadrant, number> = {
  leading: 0,
  improving: 1,
  weakening: 2,
  lagging: 3,
};

/** 参与轮动的行业数量 */
const BOARD_COUNT = 10;

/**
 * 尾迹天数选项（官网 live 层 `v.days`，默认 5）。
 * 0 = 全部（把整条轨迹画出来）。
 */
const TRAIL_DAYS_OPTIONS: { v: number; n: string }[] = [
  { v: RRG_TRAIL_DAYS, n: '5 天' },
  { v: 10, n: '10 天' },
  { v: 20, n: '20 天' },
  { v: 60, n: '60 天' },
  { v: 0, n: '全部' },
];

export async function render(host: HTMLElement, _params: Record<string, unknown>): Promise<() => void> {
  let rankMode: RrgRankingMode = 'composite';
  let speed = 1;
  let playing = false;
  let progress = 1;
  let timer: number | null = null;
  /** 尾迹天数；0 = 全部 */
  let trailDays = RRG_TRAIL_DAYS;
  /** 周期（官网 official-rrg.js 的 PERIODS：日 / 周 / 30分 / 5分） */
  let period: RrgPeriod = '1d';

  let series: RrgSeries[] = [];
  let model: RrgModel | null = null;

  /* ------------------------------ 顶部工具 ------------------------------ */

  const segRank = el('div', { class: 'seg' });
  const segSpeed = el('div', { class: 'seg' });
  const segPeriod = el('div', { class: 'seg' });
  const frameLabel = el('span', { class: 'page__sub num' }, ['—']);
  /** 当前实际单帧间隔，随自动/手动与倍速变化 */
  const stepLabel = el('span', { class: 'page__sub num' }, ['—']);
  const playBtn = el('button', { class: 'btn btn--sm' }, ['▶ 回放']);
  /** 用户自定义的单帧时间（1x 基准毫秒）；null = 自动 */
  let manualFrameMs: number | null = null;
  const frameMsInput = el('input', {
    type: 'number',
    min: String(RRG_MIN_FRAME_MS),
    max: String(RRG_MAX_FRAME_MS),
    step: '50',
    placeholder: '自动',
    title: '单帧时间（毫秒，1x 基准）。留空=自动（约16秒一轮）；填 400 表示每帧 400ms，数值越大越慢；实际时间会按倍速缩放。',
    style: { width: '76px' },
    'aria-label': '单帧时间（毫秒）',
  }) as HTMLInputElement;

  const trailSel = el('select', { class: 'select select--mini', 'aria-label': '尾迹天数' }, TRAIL_DAYS_OPTIONS.map((t) =>
    el('option', { value: String(t.v), selected: t.v === trailDays }, [t.n]),
  ));
  trailSel.addEventListener('change', () => {
    trailDays = Number(trailSel.value);
    draw();
  });

  const range = el('input', {
    type: 'range',
    min: '0',
    max: '1000',
    value: '1000',
    'aria-label': '回放进度',
    style: { flex: '1', minWidth: '160px' },
    oninput: (e: Event) => {
      progress = Number((e.target as HTMLInputElement).value) / 1000;
      draw();
    },
  }) as HTMLInputElement;

  /** 把毫秒限制在引擎允许的范围内 */
  function clampFrameMs(ms: number): number {
    return Math.min(RRG_MAX_FRAME_MS, Math.max(RRG_MIN_FRAME_MS, Math.round(ms)));
  }

  /** 当前实际单帧间隔：自动按总时长反推，手动按 1x 基准再除以倍速 */
  function currentStepMs(): number {
    if (manualFrameMs !== null) {
      const sp = speed > 0 ? speed : 1;
      return clampFrameMs(manualFrameMs / sp);
    }
    return model ? rrgFrameStepMs(model.frames, speed) : 0;
  }

  /** 更新界面上「当前每帧多少毫秒」的可见提示 */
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
        manualFrameMs = clampFrameMs(n);
        frameMsInput.value = String(manualFrameMs);
        toast(`已设为 ${manualFrameMs}ms/帧（1x 基准），倍速会再缩放`, 'ok');
      }
    }
    updateStepLabel();
    if (playing) {
      stopPlay();
      startPlay(false);
    }
  }

  frameMsInput.addEventListener('change', applyFrameMsInput);

  function fillSeg(seg: HTMLElement, list: { id: string; name: string }[], current: string, onPick: (id: string) => void): void {
    seg.replaceChildren();
    for (const it of list) {
      seg.append(
        el('button', {
          class: it.id === current ? 'is-on' : '',
          onclick: () => {
            onPick(it.id);
            syncSegs();
            rebuildModel();
          },
        }, [it.name]),
      );
    }
  }

  function syncSegs(): void {
    fillSeg(segRank, RANK_MODES, rankMode, (id) => { rankMode = id as RrgRankingMode; });
    fillSeg(segSpeed, RRG_SPEED_STEPS.map((s) => ({ id: String(s), name: `${s}x` })), String(speed), (id) => {
      speed = Number(id);
      updateStepLabel();
      // 播放中切速度：按新速度重建定时器，保持当前帧不回退
      if (playing) {
        stopPlay();
        startPlay(false);
      }
    });
    syncPeriodSeg();
  }

  /**
   * 周期分段控件（官网 official-rrg.js 的 PERIODS：日 / 周 / 30分 / 5分）。
   * 切周期要**重新取数**（周期不同，板块的 K 线与 RS 序列全不同），
   * 所以这里不走 fillSeg 的「只重算模型」路径，而是重新 load()。
   */
  function syncPeriodSeg(): void {
    segPeriod.replaceChildren();
    for (const p of RRG_PERIODS) {
      segPeriod.append(
        el('button', {
          class: p.id === period ? 'is-on' : '',
          title: `周期：${p.name}（取 ${p.limit} 根 ${p.name} K 线）`,
          onclick: () => {
            if (period === p.id) return;
            period = p.id;
            syncPeriodSeg();
            void load();
          },
        }, [p.name]),
      );
    }
  }

  /* ------------------------------ 画布与侧栏 ------------------------------ */

  const canvas = el('canvas', {
    style: { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block' },
  }) as HTMLCanvasElement;

  const chartArea = el('div', {
    style: { position: 'relative', flex: '1', minWidth: '0' },
  }, [canvas]);

  const sideHost = el('div', {
    class: 'scroll-x',
    style: {
      width: '300px',
      flex: 'none',
      borderLeft: '1px solid var(--border)',
      overflowY: 'auto',
      padding: '8px 10px',
      background: 'var(--surface-solid)',
    },
  });

  /* ------------------------------ 数据 ------------------------------ */

  async function load(): Promise<void> {
    const opt = RRG_PERIODS.find((p) => p.id === period) ?? RRG_PERIODS[0];
    sideHost.replaceChildren(el('div', { class: 'empty' }, [`加载行业数据（${opt.name}）…`]));
    // 数据装载与布局页的「相对轮动」窗格共用（market/rrgData.ts），
    // 口径一致且带缓存，避免两个地方各打一遍上游。
    const loaded = await loadRrgSeries(BOARD_COUNT, period);
    if (!loaded.length) {
      sideHost.replaceChildren(el('div', { class: 'empty' }, ['行业板块或 K 线数据不可用，暂时无法计算相对轮动']));
      return;
    }
    series = loaded;
    rebuildModel();
  }

  /* ------------------------------ 模型与绘制 ------------------------------ */

  function rebuildModel(): void {
    if (!series.length) return;
    const rect = chartArea.getBoundingClientRect();
    const w = Math.max(320, rect.width || 720);
    const h = Math.max(260, rect.height || 520);
    model = computeRrg(series, rankMode, w, h);
    progress = 1;
    range.value = '1000';
    draw();
  }

  /*
   * 象限配色：深色主题沿用原版引擎的 RGB，浅色主题改用等价深色变体
   * （原版的 rgb(0,255,0) 在白底上只有 1.37:1，等于消失）。
   */
  function quadColor(quad: RrgQuadrant): string {
    return themeOf(store.get().settings.theme).quad[quad];
  }

  /** 把主题色转成带透明度的 rgba()（仅 rgb() 形式需要） */
  function withAlpha(color: string, alpha: number): string {
    if (color.startsWith('rgb(')) {
      return color.replace('rgb(', 'rgba(').replace(')', `,${alpha})`);
    }
    return color;
  }

  function draw(): void {
    if (!model) return;
    const T = themeOf(store.get().settings.theme);
    const rect = chartArea.getBoundingClientRect();
    const w = Math.max(320, rect.width || 720);
    const h = Math.max(260, rect.height || 520);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const frame = rrgFrameAt(model, progress);
    const cx = model.cx;
    const cy = model.cy;

    // 四象限背景
    const quads: { q: RrgQuadrant; x: number; y: number; w: number; h: number; label: string }[] = [
      { q: 'improving', x: 0, y: 0, w: cx, h: cy, label: '改善' },
      { q: 'leading', x: cx, y: 0, w: w - cx, h: cy, label: '领先' },
      { q: 'lagging', x: 0, y: cy, w: cx, h: h - cy, label: '滞后' },
      { q: 'weakening', x: cx, y: cy, w: w - cx, h: h - cy, label: '衰退' },
    ];
    for (const q of quads) {
      if (q.w <= 0 || q.h <= 0) continue;
      ctx.fillStyle = withAlpha(quadColor(q.q), 0.07);
      ctx.fillRect(q.x, q.y, q.w, q.h);
      ctx.fillStyle = withAlpha(quadColor(q.q), 0.55);
      ctx.font = '12px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText(q.label, q.x + 8, q.y + 16);
    }

    // 100 基准十字线
    ctx.strokeStyle = T.axis;
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, h);
    ctx.moveTo(0, cy);
    ctx.lineTo(w, cy);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = T.textSub;
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillText('100', cx + 4, cy - 4);

    // 轨迹（catmullRom 平滑 + 8 段递减透明度尾迹，按「尾迹天数」裁剪）
    const days = trailDays > 0 ? trailDays : undefined;
    for (let i = 0; i < model.trails.length; i++) {
      const trail = model.trails[i];
      const segs = rrgTrailSegments(model, i, frame, days);
      const color = quadColor(trail.quad);
      for (const seg of segs) {
        if (seg.points.length < 2) continue;
        ctx.strokeStyle = withAlpha(color, seg.alpha);
        ctx.lineWidth = seg.width;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        seg.points.forEach((p, k) => {
          if (k === 0) ctx.moveTo(p[0], p[1]);
          else ctx.lineTo(p[0], p[1]);
        });
        ctx.stroke();
      }
    }

    // 气泡与头部标记（气泡只画在尾迹窗口内）
    for (let i = 0; i < model.trails.length; i++) {
      const trail = model.trails[i];
      const raw = trail.raw;
      const win = rrgTailWindow(model, i, frame, days);
      if (win.rawEnd < 0) continue;
      const weight = model.perframe[frame]?.[i] ?? 1;
      const color = quadColor(trail.quad);
      const denom = win.rawEnd - 1 - win.rawStart;
      for (let j = win.rawStart; j < win.rawEnd; j++) {
        const headRatio = denom > 0 ? (j - win.rawStart) / denom : 0;
        const wj = model.perframe[Math.min(j, model.frames - 1)]?.[i] ?? weight;
        const r = rrgBubbleRadius(wj, headRatio);
        ctx.fillStyle = withAlpha(color, rrgBubbleAlpha(headRatio));
        ctx.beginPath();
        ctx.arc(raw[j][0], raw[j][1], r, 0, Math.PI * 2);
        ctx.fill();
      }
      // 头部标记
      const head = raw[win.rawEnd];
      if (!head) continue;
      const hr = rrgHeadRadius(weight);
      ctx.beginPath();
      ctx.arc(head[0], head[1], hr, 0, Math.PI * 2);
      ctx.strokeStyle = T.crosshair;
      ctx.lineWidth = rrgHeadStrokeWidth(hr);
      ctx.stroke();
      ctx.fillStyle = withAlpha(color, 0.9);
      ctx.fill();
      ctx.fillStyle = T.text;
      ctx.font = '11px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText(trail.name, head[0] + hr + 3, head[1] + 3);
    }

    frameLabel.textContent = `第 ${frame + 1} / ${model.frames} 帧`;
    updateStepLabel();
    renderSide(frame);
  }

  /* ------------------------------ 侧栏排名 ------------------------------ */

  function renderSide(frame: number): void {
    if (!model) return;
    const md = model;
    const rows = md.trails.map((trail, i) => {
      const s = series[i];
      const idx = Math.min(frame, s.r.length - 1);
      const r = s.r[idx];
      const m = s.m[idx];
      const quad = Number.isFinite(r) && Number.isFinite(m) ? rrgQuadrant(r, m) : trail.quad;
      const weight = md.perframe[frame]?.[i] ?? 1;
      return { trail, i, r, m, quad, weight };
    });
    rows.sort((a, b) => QUAD_ORDER[a.quad] - QUAD_ORDER[b.quad] || b.weight - a.weight);

    sideHost.replaceChildren(
      // 术语说明：RS-Ratio / RS-Momentum / 四象限的含义写在侧栏顶部，
      // 用户不用离开页面就能查（官网只给缩写与四个字，没有任何解释）
      el('div', { class: 'card__title' }, ['术语说明']),
      el('div', { class: 'stock__kvgrid', style: { gridTemplateColumns: 'minmax(0,1fr)' } },
        termRows().map((r) => el('div', { class: 'stock__desc' }, [
          el('b', {}, [r.k]),
          el('span', {}, [r.v]),
        ]))),
      el('div', { class: 'card__title', style: { marginTop: '10px' } }, [`当前帧排名（${rows.length} 个行业）`]),
      el('div', { class: 'legend', style: { marginBottom: '6px' } }, [
        el('span', {}, [el('i', { style: { background: quadColor('leading') } }), '领先']),
        el('span', {}, [el('i', { style: { background: quadColor('improving') } }), '改善']),
        el('span', {}, [el('i', { style: { background: quadColor('weakening') } }), '衰退']),
        el('span', {}, [el('i', { style: { background: quadColor('lagging') } }), '滞后']),
      ]),
      el('div', { class: 'col' }, rows.map((row) =>
        el('div', {
          class: 'row',
          style: { justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px solid var(--surface-1)' },
        }, [
          el('div', { class: 'row' }, [
            el('span', { style: { width: '8px', height: '8px', borderRadius: '50%', background: quadColor(row.quad), display: 'inline-block' } }),
            el('span', {}, [row.trail.name]),
          ]),
          el('div', { class: 'row' }, [
            el('span', { class: 'page__sub num' }, [`RS ${Number.isFinite(row.r) ? row.r.toFixed(2) : '—'}`]),
            el('span', { class: 'page__sub num' }, [`M ${Number.isFinite(row.m) ? row.m.toFixed(2) : '—'}`]),
            el('span', {
              class: 'tag',
              title: `${QUAD_MEANING[row.quad as QuadKey]?.rule ?? ''} —— ${QUAD_MEANING[row.quad as QuadKey]?.brief ?? ''}`,
            }, [RRG_QUAD_LABEL[row.quad]]),
          ]),
        ]),
      )),
    );
  }

  /* ------------------------------ 回放控制 ------------------------------ */

  function stopPlay(): void {
    if (timer) window.clearInterval(timer);
    timer = null;
    playing = false;
    playBtn.textContent = '▶ 回放';
  }

  /** 开始/继续回放；reset=true 时从首帧开始并立即绘制 */
  function startPlay(reset: boolean): void {
    if (!model) {
      // 数据还没到时点击「回放」不能静默无反应，否则用户以为按钮坏了
      toast('数据加载中，请稍后再试回放', 'warn');
      return;
    }
    playing = true;
    playBtn.textContent = '❚❚ 暂停';
    if (reset && progress >= 1) {
      progress = 0;
      range.value = '0';
      // 立刻画首帧，不要等第一个定时器周期，否则点击后看起来「没反应」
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
      range.value = String(Math.round(progress * 1000));
      draw();
    }, stepMs);
  }

  playBtn.addEventListener('click', () => {
    if (playing) {
      stopPlay();
      return;
    }
    startPlay(true);
  });

  /* ------------------------------ 装配 ------------------------------ */

  const root = el('div', {
    style: { position: 'absolute', inset: '0', display: 'flex', flexDirection: 'column' },
  }, [
    el('div', {
      style: { padding: '8px 14px', borderBottom: '1px solid var(--border)', background: 'var(--surface-solid)' },
    }, [
      el('div', { class: 'row' }, [
        el('b', {}, ['相对轮动 RRG']),
        el('span', { class: 'page__sub' }, [`等权行业组合为基准，RS 基准 = 100`]),
        el('span', { style: { flex: '1' } }),
        el('span', { class: 'page__sub' }, ['排名']), segRank,
        el('span', { class: 'page__sub' }, ['速度']), segSpeed,
        el('span', { class: 'page__sub' }, ['周期']), segPeriod,
        el('span', { class: 'page__sub' }, ['尾迹']), trailSel,
        playBtn,
        el('button', { class: 'btn btn--sm', onclick: () => void load() }, ['刷新']),
      ]),
      el('div', { class: 'row', style: { marginTop: '6px' } }, [
        range,
        frameLabel,
        stepLabel,
        el('span', { style: { flex: '1' } }),
        el('span', {
          class: 'page__sub',
          title: '单帧时间（毫秒，1x 基准）。留空=自动（约16秒一轮）；填 400 表示每帧 400ms，数值越大越慢；实际时间会按倍速缩放。',
        }, ['单帧时间(ms)']),
        frameMsInput,
        el('span', { class: 'page__sub', style: { fontSize: '11px' } }, ['留空=自动，越大越慢']),
      ]),
    ]),
    el('div', { style: { flex: '1', display: 'flex', minHeight: '0' } }, [chartArea, sideHost]),
  ]);

  host.style.position = 'relative';
  host.style.height = '100%';
  host.append(root);

  syncSegs();
  await load();
  if (!series.length) toast('行业轮动数据为空，请稍后重试', 'warn');

  const onResize = () => {
    if (model) rebuildModel();
  };
  window.addEventListener('resize', onResize);

  return () => {
    stopPlay();
    window.removeEventListener('resize', onResize);
  };
}
