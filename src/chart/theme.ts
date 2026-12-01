/**
 * 图表引擎配色（照抄原版糖葫芦前端）
 * ------------------------------------------------------------------
 * A 股习惯：红涨绿跌。
 * 颜色常量集中在此，供 candles / chart / drawing 共享，避免各处硬编码。
 *
 * ⚠️ 浅色主题不是「把深色主题调亮」这么简单：
 *    浅色底上原版的部分配色会直接消失（实测 #FBBF24 黄色曲线在白底上只有
 *    1.67:1，#F2F3F5 的 DIF 线在白底上是 1.01:1，等于没画），
 *    所以浅色主题必须给每一类颜色配**等价的深色变体**，
 *    而不是复用深色值。变体选取标准：
 *      · 折线/柱/点（图形对象，WCAG 1.4.11）≥ 3:1
 *      · 文字（WCAG 1.4.3）≥ 4.5:1
 */

/** 指标线配色（每个指标一个固定色，深浅两套） */
export interface IndicatorPalette {
  /** MACD DIF 线 */
  dif: string;
  /** MACD DEA 线 */
  dea: string;
  /** MACD 柱 */
  hist: string;
  /** BOLL 带 */
  band: string;
  /** 成交量柱 */
  vol: string;
  /** 通用均线 */
  ma: string;
  /** MA5 */
  ma5: string;
  /** MA10 */
  ma10: string;
  /** KDJ K 线 */
  k: string;
  /** KDJ D 线 */
  d: string;
  /** KDJ J 线 */
  j: string;
  /** 超级趋势（涨段 / 跌段） */
  up: string;
  down: string;
  /** 聪明钱（资金流面积 / 累计线） */
  flow: string;
  cum: string;
  /** 缠论：笔 / 线段 / 中枢 / 买卖点 */
  chanBi: string;
  chanDu: string;
  chanZhong: string;
  chanTrade: string;
}

/** 图表主题 */
export interface ChartTheme {
  /** 涨（阳线） */
  up: string;
  /** 跌（阴线） */
  down: string;
  /** 主色（指标线、绘图工具默认色） */
  primary: string;
  /** 网格线 */
  grid: string;
  /** 坐标轴线 */
  axis: string;
  /** 主文字 */
  text: string;
  /** 次级文字 */
  textSub: string;
  /** 弱化文字（分隔线等） */
  textWeak: string;
  /** 画布底色 */
  canvasBg: string;
  /** 副面板底色 */
  panelBg: string;
  /** 更低一档的底色 */
  bgLow: string;
  /** 更高一档的底色 */
  bgHigh: string;
  /** 最高一档的底色 */
  bgHighest: string;
  /** 最暗底色 */
  bgDarkest: string;
  /** 十字光标线 */
  crosshair: string;
  /** 十字光标标签底色 */
  crosshairLabel: string;
  /** 十字光标标签文字色 */
  crosshairText: string;
  /** 成交量柱（涨） */
  volumeUp: string;
  /** 成交量柱（跌） */
  volumeDown: string;
  /** 通用字体栈 */
  fontFamily: string;
  /** 等宽字体栈（价格/日期刻度） */
  fontMono: string;
  /** 多序列配色（风格曲线、RRG 轨迹等） */
  series: string[];
  /** 自定义指标/脚本的叠加线配色 */
  overlay: string[];
  /** 指标线配色 */
  indicator: IndicatorPalette;
  /** 象限配色（RRG：领先/改善/滞后/衰退） */
  quad: { leading: string; improving: string; lagging: string; weakening: string };
  /** 悬浮读数盒：底色 / 描边 / 主文字 / 次文字 */
  tipBg: string;
  tipBorder: string;
  tipText: string;
  tipTextSub: string;
}

/** 深色主题（原版默认） */
export const DARK_THEME: ChartTheme = {
  up: '#F23645',
  down: '#089981',
  primary: '#5F92FF',
  grid: 'rgba(255,255,255,.055)',
  axis: 'rgba(255,255,255,.10)',
  text: '#EEF1F5',
  textSub: '#B6BFC9',
  textWeak: '#2D343D',
  canvasBg: '#0E1218',
  panelBg: '#151A22',
  bgLow: '#151A22',
  bgHigh: '#1B2027',
  bgHighest: '#202730',
  bgDarkest: '#0B0E14',
  crosshair: 'rgba(238,241,245,.45)',
  crosshairLabel: '#2D343D',
  crosshairText: '#EEF1F5',
  volumeUp: 'rgba(242,54,69,.75)',
  volumeDown: 'rgba(8,153,129,.75)',
  fontFamily:
    '-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif',
  fontMono: 'ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace',
  series: ['#5F92FF', '#FBBF24', '#A78BFA', '#22C55E', '#F97316'],
  overlay: ['#FBBF24', '#60A5FA', '#A78BFA', '#22C55E', '#F97316', '#3DA5FF', '#EF4444'],
  indicator: {
    dif: '#F2F3F5',
    dea: '#F0A020',
    hist: '#F23645',
    band: '#5F92FF',
    vol: '#3D7EFF',
    ma: '#F0A020',
    ma5: '#F0A020',
    ma10: '#8A8F99',
    k: '#F2F3F5',
    d: '#F0A020',
    j: '#5F92FF',
    up: '#089981',
    down: '#F23645',
    flow: '#5F92FF',
    cum: '#F0A020',
    chanBi: '#F23645',
    chanDu: '#FBBF24',
    chanZhong: '#A78BFA',
    chanTrade: '#22C55E',
  },
  // 象限色沿用原版引擎的 RGB（深色底上是原样 1:1）
  quad: {
    leading: 'rgb(255,0,0)',
    improving: 'rgb(0,255,0)',
    lagging: 'rgb(204,51,255)',
    weakening: 'rgb(51,153,255)',
  },
  tipBg: 'rgba(12,18,30,.92)',
  tipBorder: 'rgba(255,255,255,.14)',
  tipText: '#E6EDF7',
  tipTextSub: '#9FB0C9',
};

/** 浅色主题 */
export const LIGHT_THEME: ChartTheme = {
  up: '#E23A45',
  down: '#0A9B80',
  primary: '#3A7BFF',
  grid: 'rgba(0,0,0,.06)',
  axis: 'rgba(0,0,0,.14)',
  text: '#1B2027',
  textSub: '#5C6673',
  textWeak: '#B9C0C9',
  canvasBg: '#FFFFFF',
  panelBg: '#F5F7FA',
  bgLow: '#F5F7FA',
  bgHigh: '#EDF0F4',
  bgHighest: '#E7EBF0',
  bgDarkest: '#DFE4EA',
  crosshair: 'rgba(27,32,39,.45)',
  crosshairLabel: '#5C6673',
  crosshairText: '#FFFFFF',
  volumeUp: 'rgba(226,58,69,.7)',
  volumeDown: 'rgba(10,155,128,.7)',
  fontFamily:
    '-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif',
  fontMono: 'ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace',
  /*
   * 浅色底上的深色变体（对照度实测 / WCAG 1.4.11 与 1.4.3）：
   *   #3A7BFF 3.85  #B45309 5.02  #7C3AED 5.70  #0E8A46 4.43  #D9540A 4.02
   *   （均为白底 #FFFFFF 上的实测值）
   */
  series: ['#3A7BFF', '#B45309', '#7C3AED', '#0E8A46', '#D9540A'],
  overlay: ['#B45309', '#3A7BFF', '#7C3AED', '#0E8A46', '#D9540A', '#0E7490', '#C9243A'],
  indicator: {
    dif: '#334155',
    dea: '#B45309',
    hist: '#C9243A',
    band: '#3A7BFF',
    vol: '#3A7BFF',
    ma: '#B45309',
    ma5: '#B45309',
    ma10: '#64748B',
    k: '#334155',
    d: '#B45309',
    j: '#2F6FE0',
    up: '#0E8A46',
    down: '#C9243A',
    flow: '#3A7BFF',
    cum: '#B45309',
    chanBi: '#C9243A',
    chanDu: '#B45309',
    chanZhong: '#7C3AED',
    chanTrade: '#0E8A46',
  },
  // 原版象限色在白底上会消失（绿 rgb(0,255,0) 只有 1.37:1），浅色主题改用等价深色变体
  quad: {
    leading: '#C81E24',
    improving: '#0B7A3D',
    lagging: '#A21BB8',
    weakening: '#1D63C7',
  },
  tipBg: 'rgba(255,255,255,.96)',
  tipBorder: 'rgba(15,23,42,.16)',
  tipText: '#16203A',
  tipTextSub: '#4A5872',
};

/** 按主题名取主题 */
export function themeOf(name: 'dark' | 'light'): ChartTheme {
  return name === 'light' ? LIGHT_THEME : DARK_THEME;
}

/**
 * 给颜色附加透明度。
 * 支持 #RGB / #RRGGBB / rgba(...) / rgb(...)。
 */
export function withAlpha(color: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  const c = color.trim();
  if (c.startsWith('#')) {
    let hex = c.slice(1);
    if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    if (hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return `rgba(${r},${g},${b},${a})`;
    }
    if (hex.length === 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return `rgba(${r},${g},${b},${a})`;
    }
  }
  const m = /^rgba?\(([^)]+)\)$/i.exec(c);
  if (m) {
    const parts = m[1].split(',').map((s) => s.trim());
    const r = parts[0] ?? '0';
    const g = parts[1] ?? '0';
    const b = parts[2] ?? '0';
    return `rgba(${r},${g},${b},${a})`;
  }
  return c;
}
