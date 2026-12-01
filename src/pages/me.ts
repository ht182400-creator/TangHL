/**
 * 我的 —— 账户与会员中心
 * ------------------------------------------------------------------
 * 未登录：手机号 + 验证码登录（演示环境验证码固定 8888）。
 * 已登录：账号信息、四档会员方案（按月 / 按季 9 折 / 按年 8 折）、权益清单、
 *         订阅与恢复购买、主题与默认指标设置、云同步状态。
 */

import { api } from '../core/api';
import { applyTheme, el, store, toast } from '../core/store';
import { INDICATORS } from '../indicators/registry';
import { quotaRows } from '../core/quota';
import { featureLabel } from '../core/features';
import type { BillingCycle, TestAccount, Tier, TierId, User } from '../core/types';

/** 计费周期 */
const CYCLES: { id: BillingCycle; name: string; discount: string }[] = [
  { id: 'monthly', name: '按月', discount: '' },
  { id: 'quarterly', name: '按季', discount: '9 折' },
  { id: 'yearly', name: '按年', discount: '8 折' },
];

const CANDLE_STYLES: { v: string; n: string }[] = [
  { v: 'hollow', n: '空心蜡烛' },
  { v: 'ohlc', n: '美国线' },
  { v: 'area', n: '面积图' },
  { v: 'hidden', n: '隐藏 K 线' },
];

export async function render(host: HTMLElement, _params: Record<string, unknown>): Promise<() => void> {
  let cycle: BillingCycle = 'monthly';
  let tiers: Tier[] = store.get().tiers;
  let codeSent = false;
  /** 内置测试会员账号（登录即带档位） */
  let testAccounts: TestAccount[] = [];

  /* ------------------------------ 顶部 ------------------------------ */

  const head = el('div', { class: 'page__head' }, [
    el('h2', { class: 'page__title' }, ['我的']),
    el('span', { class: 'page__sub' }, ['账户、会员方案与偏好设置']),
  ]);

  const body = el('div', { class: 'col' });

  /* ------------------------------ 登录区 ------------------------------ */

  const phoneInput = el('input', {
    class: 'input',
    placeholder: '请输入手机号',
    maxlength: '11',
    style: { width: '160px' },
  }) as HTMLInputElement;

  const codeInput = el('input', {
    class: 'input',
    placeholder: '验证码',
    maxlength: '6',
    style: { width: '110px' },
  }) as HTMLInputElement;

  const codeBtn = el('button', {
    class: 'btn btn--sm',
    onclick: () => {
      const phone = phoneInput.value.trim();
      if (!/^1\d{10}$/.test(phone)) {
        toast('请输入正确的手机号', 'warn');
        return;
      }
      codeBtn.textContent = '发送中…';
      void api
        .requestLoginCode(phone)
        .then((res) => {
          codeSent = res.ok;
          toast(res.message || '验证码已发送', 'ok');
          codeBtn.textContent = '重新发送';
        })
        .catch((e) => {
          toast(`验证码发送失败：${(e as Error).message}`, 'warn');
          codeBtn.textContent = '获取验证码';
        });
    },
  }, ['获取验证码']);

  const loginBtn = el('button', {
    class: 'btn btn--primary',
    onclick: () => {
      const phone = phoneInput.value.trim();
      const code = codeInput.value.trim();
      if (!/^1\d{10}$/.test(phone)) {
        toast('请输入正确的手机号', 'warn');
        return;
      }
      if (!code) {
        toast('请输入验证码', 'warn');
        return;
      }
      loginBtn.textContent = '登录中…';
      void api
        .login(phone, code)
        .then((account) => {
          store.set({ account });
          const t = store.get().tiers.find((x) => x.id === account.user?.tier) ?? store.get().tier;
          store.set({ tier: t });
          toast('登录成功', 'ok');
          render();
        })
        .catch((e) => {
          toast(`登录失败：${(e as Error).message}`, 'warn');
        })
        .finally(() => {
          loginBtn.textContent = '登录';
        });
    },
  }, ['登录']);

  function loginCard(): HTMLElement {
    return el('div', { class: 'card' }, [
      el('div', { class: 'card__title' }, ['登录账号']),
      el('div', { class: 'row' }, [phoneInput, codeBtn, codeInput, loginBtn]),
      el('div', { class: 'page__sub', style: { marginTop: '8px' } }, [
        '演示环境：短信验证码固定为 ',
        el('b', {}, ['8888']),
        codeSent ? '（已发送）' : '',
      ]),
      el('div', { class: 'tag tag--lock', style: { marginTop: '6px' } }, ['演示环境固定验证码 8888，请勿填写真实手机号']),
    ]);
  }

  /* ------------------------------ 账号信息 ------------------------------ */

  function accountCard(user: User): HTMLElement {
    const tier = store.get().tier;
    const expires = user.expiresAt
      ? new Date(user.expiresAt).toLocaleDateString('zh-CN')
      : '—';
    const syncedAt = store.get().account.syncedAt;
    return el('div', { class: 'card' }, [
      el('div', { class: 'card__title' }, ['账号信息']),
      el('div', { class: 'grid grid--4' }, [
        stat('昵称', user.nickname || '—'),
        stat('手机号', user.phone),
        stat('当前档位', tier?.name ?? '免费'),
        stat('到期时间', expires),
      ]),
      el('div', { class: 'row', style: { marginTop: '10px' } }, [
        el('span', { class: 'page__sub' }, ['云同步状态']),
        el('span', { class: 'tag' }, [
          syncedAt ? `已同步 · ${new Date(syncedAt).toLocaleString('zh-CN')}` : '尚未同步',
        ]),
        el('span', { style: { flex: '1' } }),
        el('button', {
          class: 'btn btn--sm',
          onclick: () => {
            void store.pushCloud().then(() => {
              toast('已推送自选、笔记与提醒到云端', 'ok');
              render();
            });
          },
        }, ['立即同步']),
        el('button', {
          class: 'btn btn--sm btn--danger',
          onclick: () => {
            void store.logout().then(() => {
              toast('已退出登录', 'info');
              render();
            });
          },
        }, ['退出登录']),
      ]),
    ]);
  }

  function stat(k: string, v: string): HTMLElement {
    return el('div', { class: 'stat' }, [
      el('div', { class: 'stat__k' }, [k]),
      el('div', { class: 'stat__v num' }, [v]),
    ]);
  }

  /**
   * 当前档位权益面板 —— 显示**你这一档实际拿到什么**，而不只是档位名字。
   *
   * 为什么必须有这个面板：
   * 官网权益表里 Pro+ 与 Ultra 的**功能开关完全相同**，差别只在额度。
   * 如果界面只显示「当前档位 Pro+」，用户完全无法感知自己买到了什么，
   * 也不知道升级 Ultra 能多得到什么 —— 这正是「看不出区别」的根源。
   * 这里把 8 项额度逐条列出（能计量的显示「已用 / 上限」），差别一目了然。
   */
  function entitlementCard(): HTMLElement {
    const tier = store.get().tier;
    const rows = quotaRows();
    const paid = tier && tier.id !== 'free';
    return el('div', { class: 'card' }, [
      el('div', { class: 'card__title' }, [
        '当前档位权益',
        el('span', { class: 'sp' }, [tier?.name ?? '免费']),
        paid ? el('span', { class: 'tag' }, [tier!.tag]) : null,
      ]),
      el('div', { class: 'page__sub', style: { marginBottom: '8px' } }, [
        paid
          ? '下列额度已按你的档位生效，超出部分会被拦住并提示升级。'
          : '免费档可浏览行情与基础图表；下列额度是免费档的上限。',
      ]),
      el('div', { class: 'col', style: { gap: '4px' } },
        rows.map((r) =>
          el('div', { class: 'row', style: { justifyContent: 'space-between' } }, [
            el('span', { class: 'page__sub' }, [
              r.label,
              r.note ? el('span', { class: 'page__sub' }, [`（${r.note}）`]) : null,
            ]),
            el('span', { class: 'num' }, [
              // 额度为 0 表示「这一档不含这个功能」，写成「0 / 0 已用满」是误导
              r.limit === 0
                ? '不含此功能'
                : r.used === null
                  ? `上限 ${r.limit}`
                  : r.used >= r.limit
                    ? `${r.used} / ${r.limit} 已用满`
                    : `${r.used} / ${r.limit}`,
            ]),
          ]),
        ),
      ),
      el('div', { class: 'row', style: { flexWrap: 'wrap', gap: '4px', marginTop: '10px' } },
        (tier?.quota.features ?? []).map((f) => el('span', { class: 'tag' }, [featureLabel(f)])),
      ),
      // 指标清单也要中文名：Lite 是 14 项、Pro 及以上 20 项，差的正是缠论与多空隧道。
      el('div', { class: 'page__sub', style: { marginTop: '10px' } }, [
        `可用指标（${tier?.quota.indicators.length ?? 0} 项）`,
      ]),
      el('div', { class: 'row', style: { flexWrap: 'wrap', gap: '4px' } },
        (tier?.quota.indicators ?? []).map((id) => el('span', { class: 'tag' }, [indicatorName(id)]))),
    ]);
  }

  /* ------------------------------ 测试会员 ------------------------------ */

  /** 一键登录内置测试会员账号（验证码固定 8888，直接跳过输入） */
  async function quickLogin(phone: string): Promise<void> {
    try {
      const account = await api.login(phone, '8888');
      store.set({ account });
      const t = store.get().tiers.find((x) => x.id === account.user?.tier) ?? store.get().tier;
      store.set({ tier: t });
      toast(`已登录测试会员：${account.user?.nickname ?? phone}`, 'ok');
      render();
    } catch (e) {
      toast(`测试登录失败：${(e as Error).message}`, 'warn');
    }
  }

  /** 切换当前账号的档位（测试会员门控的锁定态 / 解锁态） */
  async function switchTier(tierId: TierId): Promise<void> {
    if (!store.get().account.token) {
      toast('请先登录（或点上面的测试账号一键登录）再切换档位', 'warn');
      return;
    }
    try {
      await store.purchaseTier(tierId, 'yearly');
      toast(`已切换到 ${tiers.find((t) => t.id === tierId)?.name ?? tierId}`, 'ok');
      render();
    } catch (e) {
      toast(`切换失败：${(e as Error).message}`, 'warn');
    }
  }

  function testCard(): HTMLElement {
    const user = store.get().account.user;
    const current = user?.tier ?? 'free';

    const accountChips = testAccounts.map((t) =>
      el('span', {
        class: 'chip' + (user?.phone === t.phone ? ' is-on' : ''),
        title: `${t.label}（点击一键登录）`,
        onclick: () => void quickLogin(t.phone),
      }, [`${t.phone} · ${t.tierName}`]),
    );

    const tierChips = tiers.map((t) =>
      el('span', {
        class: 'chip' + (t.id === current ? ' is-on' : ''),
        title: `切换到 ${t.name}`,
        onclick: () => void switchTier(t.id),
      }, [t.name]),
    );

    return el('div', { class: 'card' }, [
      el('div', { class: 'card__title' }, [
        '测试会员',
        el('span', { class: 'sp' }, ['本地演示 · 无需支付']),
      ]),
      el('div', { class: 'page__sub' }, [
        '点下面任意号码即可一键登录并直接获得对应会员档位（验证码自动填 8888），用于脱机测试会员门控与配额：',
      ]),
      el('div', { class: 'row', style: { flexWrap: 'wrap', gap: '4px', marginTop: '6px' } }, accountChips),
      el('div', { class: 'row', style: { marginTop: '10px', flexWrap: 'wrap', gap: '6px' } }, [
        el('span', { class: 'page__sub' }, ['当前账号切换档位']), ...tierChips,
      ]),
      el('div', { class: 'tag tag--lock', style: { marginTop: '8px' } }, [
        '仅本地模拟状态，不接入真实支付；会员档位与云端数据已落盘，服务重启后仍可复用',
      ]),
    ]);
  }

  /* ------------------------------ 会员方案 ------------------------------ */

  const segCycle = el('div', { class: 'seg' });

  function syncCycleSeg(): void {
    segCycle.replaceChildren();
    for (const c of CYCLES) {
      segCycle.append(
        el('button', {
          class: cycle === c.id ? 'is-on' : '',
          onclick: () => {
            cycle = c.id;
            syncCycleSeg();
            renderPlans();
          },
        }, [c.name + (c.discount ? ` ${c.discount}` : '')]),
      );
    }
  }

  const planHost = el('div', { class: 'grid grid--4' });

  function planQuotaRows(t: Tier): HTMLElement[] {
    const q = t.quota;
    return [
      el('div', { class: 'row', style: { justifyContent: 'space-between' } }, [
        el('span', { class: 'page__sub' }, ['K 线根数']),
        el('span', { class: 'num' }, [String(q.klineBars)]),
      ]),
      el('div', { class: 'row', style: { justifyContent: 'space-between' } }, [
        el('span', { class: 'page__sub' }, ['布局数']),
        el('span', { class: 'num' }, [String(q.layouts)]),
      ]),
      el('div', { class: 'row', style: { justifyContent: 'space-between' } }, [
        el('span', { class: 'page__sub' }, ['图表窗口数']),
        el('span', { class: 'num' }, [String(q.chartWindows)]),
      ]),
      el('div', { class: 'row', style: { justifyContent: 'space-between' } }, [
        el('span', { class: 'page__sub' }, ['每图指标数']),
        el('span', { class: 'num' }, [String(q.indicatorsPerChart)]),
      ]),
      el('div', { class: 'row', style: { justifyContent: 'space-between' } }, [
        el('span', { class: 'page__sub' }, ['Agent 次数 / 月']),
        el('span', { class: 'num' }, [String(q.agentChats)]),
      ]),
      el('div', { class: 'row', style: { justifyContent: 'space-between' } }, [
        el('span', { class: 'page__sub' }, ['警报条件 / 品种']),
        el('span', { class: 'num' }, [String(q.alertsPerSymbol)]),
      ]),
      el('div', { class: 'row', style: { justifyContent: 'space-between' } }, [
        el('span', { class: 'page__sub' }, ['警报品种数']),
        el('span', { class: 'num' }, [String(q.alertSymbols)]),
      ]),
      el('div', { class: 'row', style: { justifyContent: 'space-between' } }, [
        el('span', { class: 'page__sub' }, ['筛选条件数']),
        el('span', { class: 'num' }, [String(q.screenerConditions)]),
      ]),
    ];
  }

  /** 指标 id → 中文名（注册表里找不到就原样返回，不臆测） */
  function indicatorName(id: string): string {
    return INDICATORS.find((i) => i.id === id)?.name ?? id;
  }

  function renderPlans(): void {
    const paid = tiers.filter((t) => t.id !== 'free');
    if (!paid.length) {
      planHost.replaceChildren(el('div', { class: 'empty' }, ['会员方案加载中…']));
      return;
    }
    const currentTier = store.get().account.user?.tier ?? 'free';
    planHost.replaceChildren(
      ...paid.map((t) => {
        const price = t.price[cycle];
        const isCurrent = t.id === currentTier;
        const discount = CYCLES.find((c) => c.id === cycle)?.discount;
        return el('div', { class: 'card' }, [
          el('div', { class: 'card__title' }, [
            t.name,
            el('span', { class: 'sp' }, [t.tag]),
          ]),
          el('div', { class: 'row', style: { alignItems: 'baseline', gap: '6px' } }, [
            el('span', { class: 'stat__v num' }, [`¥${price.toFixed(2)}`]),
            discount ? el('span', { class: 'tag tag--lock' }, [discount]) : el('span', { class: 'tag' }, ['标准价']),
            isCurrent ? el('span', { class: 'tag' }, ['当前档位']) : null,
          ]),
          cycle === 'monthly' && t.price.intro > 0
            ? el('div', { class: 'row', style: { alignItems: 'baseline', gap: '6px', marginTop: '2px' } }, [
              el('span', { class: 'tag tag--lock' }, ['限时活动 · 2 折']),
              el('span', { class: 'num', style: { color: 'var(--up)' } }, [`首月 ¥${t.price.intro.toFixed(2)}`]),
            ])
            : null,
          el('div', { class: 'col', style: { marginTop: '8px', gap: '2px' } }, planQuotaRows(t)),
          // 可用指标 / 可用功能：必须列全并且用中文名。
          // 之前这里只截前 10 个原始 id（home / quotes / kline …），
          // 数量还和上面的「功能清单 23 项」对不上 —— 用户没法比档位。
          el('div', { class: 'page__sub', style: { marginTop: '8px' } }, [
            `可用指标（${t.quota.indicators.length} 项）`,
          ]),
          el('div', { class: 'row', style: { flexWrap: 'wrap', gap: '4px' } },
            t.quota.indicators.map((id) => el('span', { class: 'tag' }, [indicatorName(id)]))),
          el('div', { class: 'page__sub', style: { marginTop: '8px' } }, [
            `可用功能（${t.quota.features.length} 项）`,
          ]),
          el('div', { class: 'row', style: { flexWrap: 'wrap', gap: '4px' } },
            t.quota.features.map((f) => el('span', { class: 'tag' }, [featureLabel(f)]))),
          el('div', { style: { marginTop: '10px' } }, [
            el('button', {
              class: 'btn btn--primary btn--sm',
              disabled: isCurrent,
              onclick: () => void subscribe(t.id),
            }, [isCurrent ? '已订阅' : '订阅']),
          ]),
        ]);
      }),
    );
  }

  async function subscribe(tierId: TierId): Promise<void> {
    if (!store.get().account.token) {
      toast('请先登录后再订阅会员', 'warn');
      return;
    }
    try {
      await store.purchaseTier(tierId, cycle);
      toast('订阅成功', 'ok');
      render();
    } catch (e) {
      toast(`订阅失败：${(e as Error).message}`, 'warn');
    }
  }

  async function restore(): Promise<void> {
    if (!store.get().account.token) {
      toast('请先登录后再恢复购买', 'warn');
      return;
    }
    try {
      const res = await api.restorePurchase();
      const user = res.user as User | null;
      if (user) {
        store.set({ account: { ...store.get().account, user } });
        const t = store.get().tiers.find((x) => x.id === user.tier) ?? store.get().tier;
        store.set({ tier: t });
      }
      toast('已恢复购买记录', 'ok');
      render();
    } catch (e) {
      toast(`恢复购买失败：${(e as Error).message}`, 'warn');
    }
  }

  /* ------------------------------ 设置 ------------------------------ */

  function settingsCard(): HTMLElement {
    const settings = store.get().settings;
    const themeSeg = el('div', { class: 'seg' });
    for (const t of [{ id: 'dark', n: '深色' }, { id: 'light', n: '浅色' }] as { id: 'dark' | 'light'; n: string }[]) {
      themeSeg.append(
        el('button', {
          class: settings.theme === t.id ? 'is-on' : '',
          onclick: () => {
            store.set({ settings: { ...store.get().settings, theme: t.id } });
            applyTheme(t.id);
            render();
          },
        }, [t.n]),
      );
    }

    const styleSel = el('select', { class: 'select', 'aria-label': 'K 线样式' }, CANDLE_STYLES.map((s) =>
      el('option', { value: s.v, selected: s.v === settings.candleStyle }, [s.n]),
    ));
    styleSel.addEventListener('change', () => {
      store.set({
        settings: {
          ...store.get().settings,
          candleStyle: styleSel.value as 'hollow' | 'ohlc' | 'area' | 'hidden',
        },
      });
      toast('默认 K 线样式已更新', 'ok');
    });

    const indicatorRow = el('div', { class: 'row', style: { flexWrap: 'wrap', gap: '4px' } },
      INDICATORS.map((ind) => {
        const on = settings.defaultIndicators.includes(ind.id);
        const unlocked = store.hasIndicator(ind.id);
        return el('span', {
          class: 'chip' + (on ? ' is-on' : '') + (unlocked ? '' : ' tag--lock'),
          title: unlocked ? ind.name : `${ind.name}（当前档位不可用）`,
          onclick: () => {
            if (!unlocked) {
              toast(`「${ind.name}」需要更高档位会员`, 'warn');
              return;
            }
            const cur = store.get().settings.defaultIndicators;
            const next = on ? cur.filter((x) => x !== ind.id) : [...cur, ind.id];
            store.set({ settings: { ...store.get().settings, defaultIndicators: next } });
            render();
          },
        }, [ind.name]);
      }));

    return el('div', { class: 'card' }, [
      el('div', { class: 'card__title' }, ['设置']),
      el('div', { class: 'grid grid--2' }, [
        el('div', { class: 'col' }, [
          el('div', { class: 'row' }, [el('span', { class: 'page__sub' }, ['主题']), themeSeg]),
          el('div', { class: 'row' }, [el('span', { class: 'page__sub' }, ['默认 K 线样式']), styleSel]),
        ]),
        el('div', { class: 'col' }, [
          el('div', { class: 'page__sub' }, ['默认指标（点击切换）']),
          indicatorRow,
        ]),
      ]),
    ]);
  }

  /* ------------------------------ 渲染 ------------------------------ */

  function render(): void {
    const user = store.get().account.user;
    const children: HTMLElement[] = [];

    if (!user) {
      children.push(loginCard());
    } else {
      children.push(accountCard(user));
    }

    // 当前档位权益（未登录时也显示，按免费档算）
    children.push(entitlementCard());

    children.push(testCard());

    children.push(
      el('div', { class: 'card' }, [
        el('div', { class: 'card__title' }, [
          '会员方案',
          el('span', { class: 'sp' }, ['Lite / Pro / Pro+ / Ultra']),
        ]),
        el('div', { class: 'row', style: { marginBottom: '10px' } }, [
          el('span', { class: 'page__sub' }, ['计费周期']), segCycle,
          el('span', { style: { flex: '1' } }),
          el('button', {
            class: 'btn btn--sm',
            onclick: () => void restore(),
          }, ['恢复购买']),
        ]),
        planHost,
      ]),
      settingsCard(),
    );

    body.replaceChildren(...children);
  }

  host.append(head, body);

  syncCycleSeg();
  renderPlans();

  try {
    tiers = await api.getTiers();
  } catch {
    tiers = store.get().tiers;
  }
  store.set({ tiers });

  try {
    testAccounts = await api.getTestAccounts();
  } catch {
    testAccounts = [];
  }

  render();

  return () => undefined;
}
