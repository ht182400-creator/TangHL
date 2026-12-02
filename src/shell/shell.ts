/**
 * 糖葫芦 Web 版 · 应用外壳
 * ------------------------------------------------------------------
 * 左侧导航 + 顶部标签栏 + 页面容器 + Agent 抽屉 + 账户区。
 */

import { applyTheme, clear, el, store, toast } from '../core/store';
import { api } from '../core/api';
import { displayCode } from '../core/secid';
import { PAGES, type PageDef } from '../pages/registry';

export interface ShellHandle {
  go(pageId: string, params?: Record<string, unknown>): void;
  refresh(): void;
  openAgent(): void;
  /** Agent 抽屉开→关、关→开（顶栏 🤖 按钮用开关语义，避免开着时重复点击把面板重渲染） */
  toggleAgent(): void;
  toggleTheme(): void;
}

/** 旧 chunk 自动刷新标记：同一标签页只自动刷一次，避免死循环 */
const STALE_CHUNK_RELOAD_KEY = 'tanghulu.stale-chunk-reload';

/** 判断是否为「构建后旧 chunk 文件已不存在」类错误 */
function isStaleChunkError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e ?? '');
  return (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed') ||
    msg.includes('dynamically imported module')
  );
}

/** 标记并允许自动刷新一次；sessionStorage 不可用时放弃自动刷新 */
function markStaleChunkReload(): boolean {
  try {
    if (sessionStorage.getItem(STALE_CHUNK_RELOAD_KEY)) return false;
    sessionStorage.setItem(STALE_CHUNK_RELOAD_KEY, '1');
    return true;
  } catch (err) {
    console.warn('[shell] sessionStorage 不可用，跳过 chunk 过期自动刷新', err);
    return false;
  }
}

/** 页面成功加载后清除自动刷新标记，保证下次构建仍可自愈 */
function clearStaleChunkReload(): void {
  try {
    sessionStorage.removeItem(STALE_CHUNK_RELOAD_KEY);
  } catch (err) {
    console.warn('[shell] 清除 chunk 过期标记失败', err);
  }
}

const NAV_ICONS: Record<string, string> = {
  deepthink: '◈',
  home: '◎',
  layout: '▦',
  quotes: '≣',
  screener: '⛃',
  watchlist: '★',
  alerts: '🔔',
  heatmap: '▨',
  rrg: '◐',
  rrgAnalytics: '◈',
  capital: '⇅',
  capitalFlow: '◉',
  rhythm: '≋',
  dragon: '≡',
  notes: '✎',
  news: '✉',
  research: '⚗',
  style: '◑',
  backtest: '⟳',
  stats: '∑',
  me: '☺',
  drawing: '✎',
};

const drawer = {
  agent: null as HTMLElement | null,
};

export function mountShell(root: HTMLElement): ShellHandle {
  const shl = el('div', { class: 'shl' });

  /* ------------------------------ 顶栏 ------------------------------ */
  const brand = el('span', { class: 'shl__brand' }, [
    el('span', { class: 'shl__logo' }),
    el('span', { class: 'shl__bname' }, ['糖葫芦']),
  ]);

  const tabsEl = el('div', { class: 'shl__vtabs' });

  /*
   * 顶栏全局搜索。
   * ------------------------------------------------------------------
   * 之前这里只有一个输入框：输入内容写进 store，却**没有任何页面消费它**，
   * 也就是「敲了字什么都不发生」的死控件 —— 而权益表里明明列着「全局搜索」。
   *
   * 现在接上 suggest 搜索（代码 / 名称 / 拼音），结果浮层直接打开个股详情页。
   */
  const searchInput = el('input', {
    class: 'shl__search',
    placeholder: '搜索代码 / 名称 / 拼音',
    oninput: (e: Event) => {
      store.set({ search: (e.target as HTMLInputElement).value });
    },
  });
  const searchPop = el('div', { class: 'shl__searchpop' });
  const searchWrap = el('div', { class: 'shl__searchwrap' }, [searchInput, searchPop]);

  let searchTimer: number | null = null;
  const closeSearchPop = (): void => {
    searchPop.classList.remove('is-open');
  };
  searchInput.addEventListener('input', () => {
    if (searchTimer) window.clearTimeout(searchTimer);
    const q = searchInput.value.trim();
    if (!q) {
      searchPop.replaceChildren();
      closeSearchPop();
      return;
    }
    searchTimer = window.setTimeout(() => {
      void api
        .searchSymbols(q, 12)
        .then((hits) => {
          if (!hits.length) {
            searchPop.replaceChildren(el('div', { class: 'empty' }, ['没有匹配的标的']));
          } else {
            searchPop.replaceChildren(
              ...hits.map((s) =>
                el('button', {
                  class: 'shl__searchrow',
                  type: 'button',
                  onclick: () => {
                    searchInput.value = '';
                    store.set({ search: '' });
                    closeSearchPop();
                    go('stock', { secid: s.secid });
                  },
                }, [
                  el('span', {}, [s.name]),
                  el('span', { class: 'tbl__code' }, [displayCode(s.secid)]),
                ]),
              ),
            );
          }
          searchPop.classList.add('is-open');
        })
        .catch(() => {
          searchPop.replaceChildren(el('div', { class: 'empty' }, ['搜索失败']));
          searchPop.classList.add('is-open');
        });
    }, 260);
  });
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeSearchPop();
  });
  document.addEventListener('click', (e) => {
    if (!searchWrap.contains(e.target as Node)) closeSearchPop();
  });

  const acts = el('span', { class: 'shl__acts' });
  const wbtns = el('span', { class: 'shl__wbtns' });

  /**
   * 当前档位徽标（常驻顶栏）。
   * 之前只有「我的」页里有一行「当前档位」，用户在其他页面完全看不出自己是什么档，
   * 于是「买了 Ultra 却和免费档长得一样」变成一个说不清的问题。
   * 现在档位在任何页面都一眼可见，点击直达「我的」。
   */
  const tierBadge = el('span', {
    class: 'shl__tier',
    title: '当前会员档位，点击查看权益',
    onclick: () => go('me'),
  });

  function renderTierBadge(): void {
    const t = store.get().tier;
    const name = t?.name ?? '免费';
    const paid = t && t.id !== 'free';
    tierBadge.className = 'shl__tier' + (paid ? ' is-paid' : '');
    tierBadge.textContent = name;
    tierBadge.title = paid
      ? `当前档位：${name} · ${t?.tag ?? ''}（点击查看权益与额度）`
      : '当前为免费档（点击查看会员权益）';
  }

  const agentBtn = el('span', { class: 'shl__act', title: 'Agent 对话', onclick: () => handle.toggleAgent() }, ['🤖']);
  const themeBtn = el('span', {
    class: 'shl__act',
    title: '切换主题',
    onclick: () => handle.toggleTheme(),
  }, ['◐']);
  acts.append(agentBtn, themeBtn);

  const top = el('div', { class: 'shl__top' }, [
    brand,
    tabsEl,
    searchWrap,
    el('span', { class: 'shl__gap' }),
    tierBadge,
    acts,
    wbtns,
  ]);

  /* ------------------------------ 左轨 ------------------------------ */
  const navList = el('div', { class: 'shl__navlist' });
  const railResize = el('div', { class: 'shl__rail-resize', title: '拖动调整导航宽度' });
  const rail = el('div', { class: 'shl__rail' }, [navList, railResize]);

  const pageHost = el('div', { class: 'shl__page' });
  shl.append(top, rail, pageHost);

  /* 左轨宽度：本地持久化，刷新后保持；宽轨自动切换为横向标签布局 */
  const RAIL_W_KEY = 'tanghulu.railWidth.v1';
  const RAIL_MIN = 56;
  const RAIL_MAX = 240;
  const WIDE_AT = 92;
  /** 应用宽度到 CSS 变量与布局类 */
  function applyRailWidth(px: number): void {
    const w = Math.max(RAIL_MIN, Math.min(RAIL_MAX, Math.round(px)));
    document.documentElement.style.setProperty('--rail-w', `${w}px`);
    shl.classList.toggle('is-wide', w >= WIDE_AT);
    try {
      localStorage.setItem(RAIL_W_KEY, String(w));
    } catch {
      /* 隐私模式下 localStorage 不可写，忽略 */
    }
  }
  try {
    const saved = Number(localStorage.getItem(RAIL_W_KEY));
    if (Number.isFinite(saved) && saved >= RAIL_MIN) applyRailWidth(saved);
  } catch {
    /* 忽略读取失败 */
  }
  railResize.addEventListener('pointerdown', (e: PointerEvent) => {
    e.preventDefault();
    railResize.setPointerCapture(e.pointerId);
    railResize.classList.add('is-dragging');
    document.body.classList.add('is-resizing-rail');
  });
  railResize.addEventListener('pointermove', (e: PointerEvent) => {
    if (!railResize.hasPointerCapture(e.pointerId)) return;
    applyRailWidth(e.clientX);
  });
  const endResize = (e: PointerEvent): void => {
    if (!railResize.hasPointerCapture(e.pointerId)) return;
    railResize.releasePointerCapture(e.pointerId);
    railResize.classList.remove('is-dragging');
    document.body.classList.remove('is-resizing-rail');
  };
  railResize.addEventListener('pointerup', endResize);
  railResize.addEventListener('pointercancel', endResize);

  /* --------------------------- 标签页管理 --------------------------- */
  interface OpenTab {
    id: string;
    params?: Record<string, unknown>;
    el: HTMLElement;
  }
  const openTabs: OpenTab[] = [];
  let activeTabId = '';

  const pageCache = new Map<string, PageDef>();
  let currentCleanup: (() => void) | null = null;
  /**
   * 页面渲染序号。
   * 快速切换页签 / 档位或主题变化时会出现多次异步 renderPage，
   * 旧请求若在清除容器之后才完成，会把「刚清空的一页」重新挂回来，
   * 用户看到的就是「点热力图闪一下就没了」。这里用序号丢弃过期渲染。
   */
  let renderSeq = 0;

  function pageDef(id: string): PageDef | undefined {
    if (pageCache.has(id)) return pageCache.get(id);
    const def = PAGES.find((p) => p.id === id);
    if (def) pageCache.set(id, def);
    return def;
  }

  function renderTabs(): void {
    clear(tabsEl);
    for (const t of openTabs) {
      const def = pageDef(t.id);
      const node = el('div', {
        class: 'shl__vtab' + (t.id === activeTabId ? ' is-on' : ''),
        onclick: (e: MouseEvent) => {
          if ((e.target as HTMLElement).classList.contains('x')) {
            closeTab(t.id);
            return;
          }
          // 当前页签重复点击不应清空重渲染，避免热力图这类重绘页面闪一下
          if (t.id === activeTabId) return;
          activate(t.id);
        },
      }, [
        def?.name ?? t.id,
        el('span', { class: 'x', title: '关闭' }, ['×']),
      ]);
      t.el = node;
      tabsEl.append(node);
    }
  }

  function closeTab(id: string): void {
    const idx = openTabs.findIndex((t) => t.id === id);
    if (idx < 0) return;
    openTabs.splice(idx, 1);
    if (activeTabId === id) {
      const next = openTabs[Math.max(0, idx - 1)];
      if (next) activate(next.id);
      else {
        activeTabId = '';
        clear(pageHost);
      }
    }
    renderTabs();
  }

  function activate(id: string): void {
    activeTabId = id;
    const tab = openTabs.find((t) => t.id === id);
    // 参数一起持久化：刷新后恢复同一个页面时，要还能回到同一只标的
    if (tab) store.set({ activePage: id, activeParams: tab.params ?? {} });
    renderTabs();
    highlightNav(id);
    void renderPage(tab);
  }

  async function renderPage(tab: OpenTab | undefined): Promise<void> {
    if (!tab) return;
    const def = pageDef(tab.id);
    if (!def) {
      clear(pageHost);
      return;
    }
    const seq = ++renderSeq;
    currentCleanup?.();
    currentCleanup = null;
    clear(pageHost);

    // 会员门控
    if (def.feature && !store.hasFeature(def.feature)) {
      pageHost.append(buildLock(def));
      return;
    }

    const host = el('div', { class: 'page' + (def.flush ? ' page--flush' : '') });
    pageHost.append(host);
    try {
      const mod = await def.load();
      // 动态 import 期间用户可能已经切走，旧请求不得再往容器里挂内容
      if (seq !== renderSeq) return;
      const cleanup = await mod.render(host, tab.params ?? {});
      if (seq !== renderSeq) {
        // 过期页面已不可见，但仍要释放它注册的监听，避免 canvas/定时器泄漏
        if (typeof cleanup === 'function') cleanup();
        return;
      }
      if (typeof cleanup === 'function') currentCleanup = cleanup;
      clearStaleChunkReload();
    } catch (e) {
      if (seq !== renderSeq) return;
      // 构建后浏览器里还留着旧入口，动态 import 会指向已删除的 hash chunk。
      // 自动刷新一次即可自愈；若刷新后仍失败，则给出明确的手动刷新提示。
      if (isStaleChunkError(e) && markStaleChunkReload()) {
        host.append(el('div', { class: 'empty' }, ['页面版本已更新，正在重新加载…']));
        console.warn('[shell] 动态 chunk 已过期，自动刷新一次', def.id, e);
        window.location.reload();
        return;
      }
      host.append(el('div', { class: 'empty' }, [
        `页面加载失败：${(e as Error).message}。若刚更新过版本，请按 Ctrl+F5 强制刷新。`,
      ]));
      console.error('[shell] page render failed', def.id, e);
    }
  }

  function buildLock(def: PageDef): HTMLElement {
    const tier = store.get().tier;
    const currentName = tier?.name ?? '免费';
    const needName = tierNameFor(def.feature!);
    return el('div', { class: 'lock' }, [
      el('div', { class: 'lock__icon' }, ['🔒']),
      el('div', { class: 'lock__title' }, [`「${def.name}」需要 ${needName} 会员`]),
      el('div', { class: 'lock__desc' }, [
        // 之前这里写死「当前为免费档」，Lite 用户点开 Pro 功能时也会被告知自己是免费档 —— 文案在说谎
        `当前档位：${currentName}。升级到 ${needName} 后可解锁该功能，并同步自选与布局模板到全部设备。`,
      ]),
      el('button', {
        class: 'btn btn--primary',
        onclick: () => {
          store.set({ activePage: 'me' });
          go('me');
        },
      }, ['查看会员方案']),
    ]);
  }

  function tierNameFor(feature: string): string {
    const tiers = store.get().tiers;
    for (const t of tiers) {
      if (t.quota.features.includes(feature)) return t.name;
    }
    return '更高档位';
  }

  function highlightNav(id: string): void {
    navList.querySelectorAll('.shl__tile').forEach((n) => {
      n.classList.toggle('is-on', (n as HTMLElement).dataset.page === id);
    });
  }

  /* --------------------------- 导航构建 --------------------------- */
  /** 可拖到布局窗格的左轨组件 */
  const DRAGGABLE: Record<string, string> = {
    quotes: 'listChart',
    watchlist: 'listChart',
    heatmap: 'heatmap',
    rrg: 'rrg',
  };

  /**
   * 左轨的付费页要**标出锁定态**。
   * 之前所有磁贴长得一模一样，用户点进去才发现是锁，
   * 于是「我是什么档、我能用什么」全靠试 —— 档位差异在界面上等于不存在。
   */
  function refreshRailLocks(): void {
    for (const def of PAGES) {
      if (def.hiddenInRail) continue;
      const tile = navList.querySelector(`.shl__tile[data-page="${def.id}"]`) as HTMLElement | null;
      if (!tile) continue;
      const locked = !!def.feature && !store.hasFeature(def.feature);
      tile.classList.toggle('is-locked', locked);
      const base = `${def.name}${locked ? `（需 ${tierNameFor(def.feature!)} 会员）` : ''}`;
      tile.title = base;
      const lb = tile.querySelector('.shl__lb') as HTMLElement | null;
      if (lb) lb.textContent = def.name;
      if (!tile.querySelector('.shl__lockmark')) {
        tile.append(el('span', { class: 'shl__lockmark' }, ['🔒']));
      }
      const mark = tile.querySelector('.shl__lockmark') as HTMLElement | null;
      if (mark) mark.style.display = locked ? '' : 'none';
    }
  }

  for (const def of PAGES) {
    if (def.hiddenInRail) continue;
    const tile = el('div', {
      class: 'shl__tile' + (def.dockBottom ? ' shl__draw' : ''),
      dataset: { page: def.id },
      title: def.name,
      draggable: DRAGGABLE[def.id] ? 'true' : undefined,
      onclick: () => go(def.id),
    }, [
      el('span', { class: 'shl__ico' }, [NAV_ICONS[def.id] ?? '•']),
      el('span', { class: 'shl__lb' }, [def.name]),
    ]);
    if (DRAGGABLE[def.id]) {
      tile.addEventListener('dragstart', (e: DragEvent) => {
        e.dataTransfer?.setData('text/thl-component', DRAGGABLE[def.id]);
      });
    }
    navList.append(tile);
  }
  /*
   * 「绘图工具」原先在这里硬编码一个绕过会员门控的左轨入口；
   * 现已移入 registry（dockBottom + feature: 'drawing'），
   * 由上面的循环统一生成 —— 锁标、置底分隔线样式（shl__draw）与门控全部一致。
   */

  /* --------------------------- Agent 抽屉 --------------------------- */
  const agentDrawer = el('aside', { class: 'drawer' });
  drawer.agent = agentDrawer;
  document.body.append(agentDrawer);

  /** 关闭 Agent 抽屉（✕ 按钮 / Esc / 点外部共用同一出口，保证行为一致） */
  function closeAgent(): void {
    agentDrawer.classList.remove('is-open');
  }

  /* Esc 关闭：抽屉打开时按 Esc 随时关掉（输入框聚焦时同样生效） */
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && agentDrawer.classList.contains('is-open')) closeAgent();
  });
  /*
   * 点外部关闭：点击落在抽屉之外且不在触发按钮上时关闭。
   * 事件时序：agentBtn 的 onclick（toggleAgent）先于 document 冒泡监听执行，
   * 所以「点按钮打开」的那次 click 在这里会被 agentBtn.contains(t) 排除，不会刚开就关。
   */
  document.addEventListener('click', (e) => {
    const t = e.target as Node;
    if (!agentDrawer.classList.contains('is-open')) return;
    if (agentDrawer.contains(t) || agentBtn.contains(t)) return;
    closeAgent();
  });

  /* ----------------------------- 行为 ----------------------------- */
  /** 比较两个路由参数是否一致；参数都是普通对象，JSON 序列化足够稳定 */
  function sameParams(a: Record<string, unknown> | undefined, b: Record<string, unknown> | undefined): boolean {
    return JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});
  }

  function go(pageId: string, params?: Record<string, unknown>): void {
    let tab = openTabs.find((t) => t.id === pageId);
    // 左栏按钮重复点击当前页时不做任何事：页面没有变化，重渲染只会造成闪烁
    if (pageId === activeTabId && (!params || sameParams(params, tab?.params))) return;
    if (!tab) {
      tab = { id: pageId, params, el: el('div') };
      openTabs.push(tab);
    } else if (params) {
      tab.params = params;
    }
    activate(pageId);
  }

  function toggleTheme(): void {
    const next = store.get().settings.theme === 'dark' ? 'light' : 'dark';
    store.set({ settings: { ...store.get().settings, theme: next } });
    applyTheme(next);
  }

  async function openAgent(): Promise<void> {
    agentDrawer.classList.add('is-open');
    clear(agentDrawer);
    const { renderAgentPanel } = await import('../pages/agent');
    renderAgentPanel(agentDrawer, closeAgent);
  }

  /** 顶栏 🤖 按钮：开→关、关→开 */
  function toggleAgent(): void {
    if (agentDrawer.classList.contains('is-open')) closeAgent();
    else void openAgent();
  }

  const handle: ShellHandle = {
    go,
    refresh: () => void renderPage(openTabs.find((t) => t.id === activeTabId)),
    openAgent,
    toggleAgent,
    toggleTheme,
  };

  /* --------------------------- 初始渲染 --------------------------- */
  applyTheme(store.get().settings.theme);
  renderTierBadge();
  refreshRailLocks();
  let lastTierId = store.get().tier?.id ?? '';
  let lastTheme = store.get().settings.theme;
  store.subscribe(() => {
    // 主题与账户信息变化时刷新顶部区域
    renderTabs();
    renderTierBadge();
    refreshRailLocks();
    /*
     * 主题变了要重画当前页。
     *
     * 只换 CSS 变量是不够的：各页的 **canvas 是自己画的**，
     * 颜色是画的时候写进去的像素，不随 CSS 变量变化 ——
     * 不重画就会出现「页面变浅色、图表还是深色配色」的割裂感。
     * （「我的」页切主题与顶栏主题按钮都走 store.set，所以这里统一兜住。）
     */
    const theme = store.get().settings.theme;
    if (theme !== lastTheme) {
      lastTheme = theme;
      void renderPage(openTabs.find((t) => t.id === activeTabId));
      return;
    }
    // 档位变了要重画当前页：
    // 1) 首屏渲染可能早于 /api/tiers 返回，当时页面按免费档画（甚至整页锁住）；
    // 2) 登录 / 切换档位后，锁定页与指标可用集合必须立刻跟着变。
    const tierId = store.get().tier?.id ?? '';
    if (tierId !== lastTierId) {
      lastTierId = tierId;
      void renderPage(openTabs.find((t) => t.id === activeTabId));
    }
  });

  const initial = store.get().activePage || 'home';
  go(initial, store.get().activeParams);

  root.append(shl);
  return handle;
}
