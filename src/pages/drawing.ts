/**
 * 绘图工具页
 * ------------------------------------------------------------------
 * 在 K 线图上演示绘图层：铅笔 / 直线 / 箭头 / 矩形 / 椭圆 / 文字 / 擦除 / 抓取。
 */

import { api } from '../core/api';
import { el, store, toast } from '../core/store';
import { displayCode } from '../core/secid';
import { createChart, type ChartHandle } from '../chart/chart';
import { createDrawingLayer, type DrawingLayer, type DrawingTool } from '../chart/drawing';
import type { Security } from '../core/types';

/**
 * 绘图页的默认标的。
 * 之前这里是写死的「贵州茅台」，用户无法换成自己要画的票 ——
 * 绘图工具如果只能画一只票，等于半个功能。
 * 现在默认打开贵州茅台，但可随时搜索切换。
 */
const DEFAULT_SECID = '1.600519';
const DEFAULT_NAME = '贵州茅台';

/** 工具清单（含说明） */
const TOOLS: { id: DrawingTool; name: string; desc: string }[] = [
  { id: 'none', name: '浏览', desc: '关闭绘图层，图表恢复十字光标与缩放平移' },
  { id: 'pencil', name: '铅笔', desc: '按住拖动自由绘制折线' },
  { id: 'line', name: '直线', desc: '按下起点、拖到终点画水平或垂直线' },
  { id: 'arrow', name: '箭头', desc: '按下起点、拖到终点画带箭头线段' },
  { id: 'rect', name: '矩形', desc: '拖动框选矩形区域（标记整理区）' },
  { id: 'ellipse', name: '椭圆', desc: '拖动画椭圆（圈出关键形态）' },
  { id: 'text', name: '文字', desc: '点击位置后输入文字标注' },
  { id: 'erase', name: '擦除', desc: '点击图形将其删除' },
  { id: 'grab', name: '抓取', desc: '选中图形后拖动移动，拖角点缩放，拖顶部手柄旋转' },
];

export async function render(host: HTMLElement, _params: Record<string, unknown>): Promise<() => void> {
  const settings = store.get().settings;
  let tool: DrawingTool = 'none';
  let chart: ChartHandle | null = null;
  let layer: DrawingLayer | null = null;
  /** 当前绘图标的 */
  let secid = DEFAULT_SECID;
  let secName = DEFAULT_NAME;

  /* ------------------------------ 工具栏 ------------------------------ */

  const toolRow = el('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px' } });

  function syncTools(): void {
    toolRow.replaceChildren(
      ...TOOLS.map((t) =>
        el('span', {
          class: 'chip' + (tool === t.id ? ' is-on' : ''),
          title: t.desc,
          onclick: () => {
            tool = t.id;
            layer?.setTool(tool);
            syncTools();
          },
        }, [t.name]),
      ),
    );
  }

  const countLabel = el('span', { class: 'page__sub' }, ['共 0 个图形']);
  const symbolLabel = el('span', { class: 'tag' }, [`${DEFAULT_NAME} ${displayCode(DEFAULT_SECID)}`]);
  const symbolResult = el('div', { class: 'picker__result' });
  const symbolInput = el('input', {
    class: 'input',
    placeholder: '搜索代码 / 名称 / 拼音，切换绘图标的',
    style: { width: '260px' },
    oninput: (e: Event) => {
      const q = (e.target as HTMLInputElement).value.trim();
      if (!q) {
        symbolResult.replaceChildren();
        return;
      }
      void api.searchSymbols(q, 12).then((list: Security[]) => {
        symbolResult.replaceChildren(...list.map((s) =>
          el('div', {
            class: 'picker__row',
            onclick: () => {
              secid = s.secid;
              secName = s.name;
              symbolLabel.textContent = `${s.name} ${displayCode(s.secid)}`;
              symbolResult.replaceChildren();
              (e.target as HTMLInputElement).value = '';
              void loadChart();
            },
          }, [
            el('span', {}, [s.name]),
            el('span', { class: 'page__sub num' }, [displayCode(s.secid)]),
          ])));
      }).catch(() => symbolResult.replaceChildren(el('div', { class: 'page__sub' }, ['搜索失败'])));
    },
  });

  function refreshCount(): void {
    const n = layer?.list().length ?? 0;
    countLabel.textContent = `共 ${n} 个图形`;
  }

  /* ------------------------------ 画布 ------------------------------ */

  const chartHost = el('div', { class: 'chart-host' });
  const canvasWrap = el('div', {
    style: { position: 'relative', height: '520px', border: '1px solid var(--border)', borderRadius: 'var(--r-md)', overflow: 'hidden' },
  }, [chartHost]);

  /* ------------------------------ 说明区 ------------------------------ */

  const descCard = el('div', { class: 'card' }, [
    el('div', { class: 'card__title' }, ['工具说明']),
    el('div', { class: 'col' }, TOOLS.map((t) =>
      el('div', { class: 'row', style: { justifyContent: 'space-between', padding: '3px 0' } }, [
        el('span', {}, [t.name]),
        el('span', { class: 'page__sub' }, [t.desc]),
      ]),
    )),
    el('div', { class: 'page__sub', style: { marginTop: '8px' } }, [
      '提示：图形绘制在图表画布之上，切换到「浏览」即可恢复图表的十字光标；',
      '缩放与平移图表后图形会跟随价格坐标一起变化。',
    ]),
  ]);

  /* ------------------------------ 装配 ------------------------------ */

  host.append(
    el('div', { class: 'page__head' }, [
      el('h2', { class: 'page__title' }, ['绘图工具']),
      el('span', { class: 'page__sub' }, ['在 K 线图上标注趋势、买卖点与关键区域']),
      el('div', { class: 'page__tools' }, [
        el('button', {
          class: 'btn btn--sm',
          onclick: () => {
            layer?.undo();
            refreshCount();
            toast('已撤销上一步', 'info');
          },
        }, ['撤销']),
        el('button', {
          class: 'btn btn--sm btn--danger',
          onclick: () => {
            layer?.clear();
            refreshCount();
            toast('已清空画布', 'info');
          },
        }, ['清空']),
      ]),
    ]),
    el('div', { class: 'grid grid--2' }, [
      descCard,
      el('div', { class: 'card' }, [
        el('div', { class: 'card__title' }, ['绘图工具']),
        toolRow,
        el('div', { class: 'row', style: { marginTop: '10px' } }, [countLabel]),
        el('div', { class: 'row', style: { marginTop: '10px', alignItems: 'center' } }, [
          symbolInput,
          symbolLabel,
        ]),
        symbolResult,
        el('div', { class: 'page__sub', style: { marginTop: '8px' } }, [
          `当前标的：${secName}（${displayCode(secid)}）日线。选中任一工具后在上方图表中直接绘制。`,
        ]),
      ]),
    ]),
    el('div', { style: { height: '12px' } }),
    el('div', { class: 'card' }, [
      el('div', { class: 'card__title' }, ['画布']),
      canvasWrap,
    ]),
  );

  syncTools();

  /* ------------------------------ K 线与绘图层 ------------------------------ */

  async function loadChart(): Promise<void> {
    try {
      const series = await api.getKline(secid, 101, 1, 300);
      if (!series.bars.length) {
        canvasWrap.replaceChildren(el('div', { class: 'empty' }, ['暂无 K 线数据']));
        return;
      }
      layer?.destroy();
      chart?.destroy();
      chartHost.replaceChildren();
      chart = createChart(chartHost, {
        style: settings.candleStyle,
        showVolume: true,
        theme: settings.theme,
      });
      chart.setData(series.bars);
      chart.setSpec({
        bars: series.bars,
        overlays: [],
        subPanes: [],
        style: settings.candleStyle,
        showVolume: true,
        showGrid: true,
        theme: settings.theme,
      });

      const canvas = chartHost.querySelector('canvas') as HTMLCanvasElement | null;
      if (canvas) {
        // IMP-005：K线主图与绘制 overlay 两层 canvas 加稳定标识，测试无需 .last() 顺序依赖
        canvas.dataset.testid = 'drawing-kline-canvas';
        layer = createDrawingLayer(canvas, () => chart?.getGeom() ?? null);
        // createDrawingLayer 会追加 overlay canvas，打标识
        const overlay = chartHost.querySelector('canvas:last-of-type') as HTMLCanvasElement | null;
        if (overlay && overlay !== canvas) overlay.dataset.testid = 'drawing-overlay-canvas';
        layer.setTool(tool);
        layer.setTheme(settings.theme);
        // 图形集合变化（绘制/擦除/撤销/清空）时实时刷新计数
        layer.setOnChange(refreshCount);
        refreshCount();
      }
    } catch (e) {
      canvasWrap.replaceChildren(el('div', { class: 'empty' }, [`K 线加载失败：${(e as Error).message}`]));
    }
  }

  await loadChart();

  return () => {
    layer?.destroy();
    chart?.destroy();
  };
}
