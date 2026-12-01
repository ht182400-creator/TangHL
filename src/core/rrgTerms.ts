/**
 * 相对轮动术语表（RS-Ratio / RS-Momentum / 四象限）
 * ------------------------------------------------------------------
 * 用户反馈：「市场风格里的 Rs 开头的显示是什么意思，能在后面加上中文说明吗？
 *            象限 领先，滞后是何含义？」
 *
 * 官网只写 RS-Ratio / RS-Momentum 与「领先 / 改善 / 衰退 / 滞后」四个字，
 * 没解释含义 —— 这是术语门槛，不是缺失功能。
 * 这里把中文名、判定口径与一句话解释集中成**唯一一份**，
 * 市场风格页与相对轮动页共用，避免两处解释漂移。
 */

/** RS-Ratio 中文名 */
export const RS_RATIO_CN = '相对强弱比';

/** RS-Momentum 中文名 */
export const RS_MOMENTUM_CN = '相对动量';

/** RS-Ratio 完整说明（悬浮提示） */
export const RS_RATIO_HINT =
  `RS-Ratio（${RS_RATIO_CN}）：标的相对基准的强弱，基准 = 100。` +
  '大于 100 表示相对基准走强，小于 100 表示相对走弱。';

/** RS-Momentum 完整说明（悬浮提示） */
export const RS_MOMENTUM_HINT =
  `RS-Momentum（${RS_MOMENTUM_CN}）：近期相对强弱的变化速度，基准 = 100。` +
  '大于 100 表示近期在加速跑赢基准，小于 100 表示动量转弱。' +
  '（量纲与「相对轮动」页一致：100 ± 3σ。）';

/** 象限中文名 */
export type QuadKey = 'leading' | 'improving' | 'weakening' | 'lagging';

export interface QuadMeaning {
  /** 中文名 */
  name: string;
  /** 判定口径（RS-Ratio / RS-Momentum 的组合） */
  rule: string;
  /** 一句话解释 */
  brief: string;
}

/** 四象限含义（判定口径与引擎 rrgQuadrant 完全一致） */
export const QUAD_MEANING: Record<QuadKey, QuadMeaning> = {
  leading: {
    name: '领先',
    rule: 'RS-Ratio ≥ 100 且 RS-Momentum ≥ 100',
    brief: '相对强度与相对动量都在基准之上 —— 走势最强的一象限。',
  },
  improving: {
    name: '改善',
    rule: 'RS-Ratio < 100 且 RS-Momentum ≥ 100',
    brief: '强度还没回到基准之上，但动量已经转正 —— 正在改善。',
  },
  weakening: {
    name: '衰退',
    rule: 'RS-Ratio ≥ 100 且 RS-Momentum < 100',
    brief: '强度仍在基准之上，但动量已经转弱 —— 涨势在衰竭。',
  },
  lagging: {
    name: '滞后',
    rule: 'RS-Ratio < 100 且 RS-Momentum < 100',
    brief: '强度与动量都在基准之下 —— 最弱的一象限。',
  },
};

/** 象限的完整说明（悬浮提示） */
export function quadHint(key: string): string {
  const q = QUAD_MEANING[key as QuadKey];
  if (!q) return '';
  return `${q.name}：${q.rule}。${q.brief}`;
}

/** 术语说明表（页面顶部的说明块用） */
export function termRows(): { k: string; v: string }[] {
  return [
    { k: 'RS-Ratio（相对强弱比）', v: RS_RATIO_HINT },
    { k: 'RS-Momentum（相对动量）', v: RS_MOMENTUM_HINT },
    { k: '象限 · 领先', v: `${QUAD_MEANING.leading.rule} —— ${QUAD_MEANING.leading.brief}` },
    { k: '象限 · 改善', v: `${QUAD_MEANING.improving.rule} —— ${QUAD_MEANING.improving.brief}` },
    { k: '象限 · 衰退', v: `${QUAD_MEANING.weakening.rule} —— ${QUAD_MEANING.weakening.brief}` },
    { k: '象限 · 滞后', v: `${QUAD_MEANING.lagging.rule} —— ${QUAD_MEANING.lagging.brief}` },
  ];
}
