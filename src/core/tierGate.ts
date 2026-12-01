/**
 * 糖葫芦 Web 版 · 功能门控口径（唯一实现）
 * ------------------------------------------------------------------
 * 「某功能需要哪个档位」这件事**只能有一个算法**。
 *
 * 之前散落在两处：
 *   - `shell.ts` 的 `tierNameFor()` —— 取「第一个包含该 feature 的档位」；
 *   - `layoutPage.ts` 的 RRG 窗格 —— **硬编码字符串「需要 Pro 会员」**。
 *
 * 后者是本轮用户反馈的直接来源：用户已经是 Pro+ 会员，
 * 布局页里的相对轮动窗格却仍然显示「需要 Pro 会员」。
 * 原因是那段文案是写死的常量，既不查档位，也不查 features，
 * 属于「门控文案与真实权限脱钩」——比没有门控更糟，因为它在说假话。
 *
 * 这里把算法收敛成一处：
 *   - 档位列表按服务端返回顺序（免费 → Lite → Pro → Pro+ → Ultra）；
 *   - `tierNameForFeature()` 返回**第一个**包含该 feature 的档位名，
 *     即「最低可用档位」；
 *   - 调用方统一用它拼文案，杜绝再出现写死的档位名。
 */

import { store } from './store';

/** 档位的最小结构（只取门控需要的字段） */
export interface TierLike {
  id: string;
  name: string;
  quota: { features: readonly string[] };
}

/**
 * 该功能最低需要哪个档位。
 * 没有任何档位包含它时返回 null（属于配置错误，不是用户问题）。
 */
export function tierNameForFeature(
  feature: string,
  tiers?: readonly TierLike[],
): string | null {
  const list = tiers ?? store.get().tiers;
  for (const t of list) {
    if (t.quota.features.includes(feature)) return t.name;
  }
  return null;
}

/**
 * 该功能的锁定提示文案。
 * 只在**确实没有权限**时调用，调用方应先 `store.hasFeature(feature)`。
 */
export function featureLockText(feature: string, featureName: string): string {
  const need = tierNameForFeature(feature);
  return need
    ? `${featureName}需要 ${need} 会员`
    : `${featureName}暂未开放`;
}
