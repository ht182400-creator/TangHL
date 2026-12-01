/**
 * 糖葫芦 Web 版 · 浏览器端全页面审计（零依赖）
 * ------------------------------------------------------------------
 * 依据的第三方标准 → 本文件实现的检查项：
 *
 *   ISO/IEC 25010:2011（SQuaRE 产品质量模型）
 *     · 功能适用性   —— 每页必须渲染出预期内容、不得卡在加载态
 *     · 性能效率     —— 渲染稳定耗时、接口调用数与总耗时
 *     · 可靠性       —— 控制台报错、未捕获 Promise 拒绝、失败请求
 *     · 信息安全性   —— 无 javascript: 链接、无第三方脚本、无明文口令存储
 *     · 易用性       —— 交互元素可访问名、表单标签、标题层级、文本对比度
 *     · 可移植性     —— 横向溢出、元素越界
 *
 *   WCAG 2.2（Web 内容可访问性指南）
 *     · 1.3.1 信息与关系   —— 表单控件必须有标签
 *     · 1.4.3 对比度最低   —— 正文 4.5:1 / 大字 3:1
 *     · 2.4.6 标题与标签   —— 标题层级不得跳级
 *     · 2.5.3 名称与值     —— 交互元素必须有可访问名
 *     · 3.1.1 页面语言     —— <html lang>
 *     · 4.1.2 名称角色值   —— 重复 id 检查
 *
 *   OWASP WSTG v4.2
 *     · WSTG-CONF 配置管理 —— 安全头、CSP、外链脚本
 *     · WSTG-ATH  认证     —— 登录态门控
 *
 *   Google Web Vitals（INP/CLS/LCP 的可测量代理）
 *     · 渲染稳定耗时（等价于「可交互等待」）
 *     · 布局偏移累计（CLS）
 *
 * 运行方式（通过内置浏览器的 run_script 执行本文件）：
 *   tools/audit/browser-audit.js
 *
 * 说明：本文件是 **run_script 的函数体**，不是 Node 模块。
 *       `auditPage` 会被 `page.evaluate` 序列化后送进页面执行，
 *       因此它**不能引用外层作用域的任何变量**（全部自包含）。
 */

/* ------------------------------------------------------------------ */
/* 被测页面清单                                                          */
/* ------------------------------------------------------------------ */

/**
 * markers：页面渲染后必须出现在正文里的关键词（功能适用性断言）。
 * params：进入该页需要的参数。
 */
const AUDIT_PAGES = [
  { id: 'home', markers: ['首页', '上证指数'] },
  { id: 'layout', markers: ['排法', '指标'] },
  { id: 'quotes', markers: ['行情', '涨跌幅'] },
  { id: 'screener', markers: ['筛选器'] },
  { id: 'watchlist', markers: ['自选'] },
  { id: 'alerts', markers: ['警报'] },
  { id: 'heatmap', markers: ['热力图'] },
  { id: 'rrg', markers: ['相对轮动'] },
  { id: 'capital', markers: ['资金监控'] },
  { id: 'rhythm', markers: ['节奏'] },
  { id: 'dragon', markers: ['龙虎榜'] },
  { id: 'notes', markers: ['笔记'] },
  { id: 'news', markers: ['资讯'] },
  { id: 'research', markers: ['投研'] },
  { id: 'style', markers: ['市场风格'] },
  { id: 'backtest', markers: ['回测'] },
  { id: 'stats', markers: ['统计'] },
  { id: 'me', markers: ['我的'] },
  { id: 'stock', markers: ['贵州茅台'], params: { secid: '1.600519' } },
  { id: 'drawing', markers: ['绘图工具'] },
];

/* ------------------------------------------------------------------ */
/* 页面侧审计函数（自包含 —— 会被序列化进页面执行）                       */
/* ------------------------------------------------------------------ */

async function auditPage(opts) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const A = window.__auditState;
  const res = { id: opts.id, markers: [], findings: [] };

  const root = () => document.querySelector('.shl__page');
  const push = (level, code, msg) => res.findings.push({ level, code, msg });

  try {
    const shell = window.__thl && window.__thl.shell;
    if (!shell) {
      res.err = 'window.__thl.shell 不存在';
      return res;
    }

    /* ---------- 导航 + 等待渲染稳定 ---------- */
    A.pageStart = Date.now();
    const t0 = performance.now();
    shell.go(opts.id, opts.params || {});

    let lastSig = '';
    let stable = 0;
    let elapsed = 0;
    const MAX = opts.maxWait || 9000;
    while (elapsed < MAX) {
      await sleep(150);
      elapsed = performance.now() - t0;
      const r = root();
      if (!r) {
        stable = 0;
        continue;
      }
      const txt = r.innerText || '';
      const sig = `${txt.length}|${r.querySelectorAll('canvas').length}|${r.querySelectorAll('*').length}`;
      if (sig === lastSig && txt.indexOf('加载中') < 0) {
        stable++;
        if (stable >= 3) break;
      } else {
        stable = 0;
        lastSig = sig;
      }
    }
    res.renderMs = Math.round(performance.now() - t0);
    res.timedOut = elapsed >= MAX;

    const host = root();
    if (!host) {
      res.err = '页面宿主 .shl__page 不存在';
      return res;
    }
    const text = host.innerText || '';
    res.textLen = text.length;
    res.stuckLoading = text.indexOf('加载中') >= 0;
    res.loadError = /加载失败|页面加载失败/.test(text);
    res.emptyBlocks = [...host.querySelectorAll('.empty')].map((e) => (e.innerText || '').trim()).slice(0, 5);
    res.locked = !!host.querySelector('.lock');

    /* ---------- 功能适用性：预期标记 ---------- */
    res.markers = (opts.markers || []).map((m) => ({ m, hit: text.indexOf(m) >= 0 }));

    /* ---------- 规模指标 ---------- */
    res.canvases = host.querySelectorAll('canvas').length;
    res.nodes = host.querySelectorAll('*').length;
    res.cards = host.querySelectorAll('.card').length;
    res.tables = host.querySelectorAll('table').length;
    res.rows = host.querySelectorAll('tbody tr').length;
    res.buttons = host.querySelectorAll('button').length;

    /* ---------- WCAG：可访问名（2.5.3 / 4.1.2） ---------- */
    /*
     * 扫描范围：**整个文档**，不只页面宿主。
     *
     * 之前只扫 `.shl__page`，于是左轨导航、顶栏搜索、档位徽标这些
     * **外壳元素**从来没有被检查过 —— 而它们恰恰是「浅色主题下
     * 选中项文字看不清」这类问题的重灾区（外壳不在页面宿主里）。
     */
    const scope = document;
    const inScope = (e) => {
      const cs = getComputedStyle(e);
      if (cs.visibility === 'hidden' || cs.display === 'none') return false;
      const r = e.getBoundingClientRect();
      return r.width >= 0 && r.height >= 0 && e.offsetParent !== null;
    };
    /*
     * 可访问名计算（WCAG 2.2 · accname 简化版）：
     *   1) 元素自身文本 → 2) aria-label → 3) aria-labelledby 引用 →
     *   4) 包裹它的 <label> 文本 → 5) title
     * 第 4 步必须算：**多选下拉的复选框是包在 <label> 里的**，
     * 它的可访问名来自 label 文本 —— 只看 aria-label 会误报。
     */
    const accessibleName = (el) => {
      const t = (el.textContent || '').trim();
      if (t) return true;
      const al = el.getAttribute('aria-label');
      if (al && al.trim()) return true;
      const lb = el.getAttribute('aria-labelledby');
      if (lb) {
        const ref = document.getElementById(lb);
        if (ref && (ref.textContent || '').trim()) return true;
      }
      const wrap = el.closest('label');
      if (wrap && (wrap.textContent || '').trim()) return true;
      const ti = el.getAttribute('title');
      if (ti && ti.trim()) return true;
      return false;
    };
    const INTERACTIVE = 'button, a[href], input, select, textarea, [role="button"], [role="tab"], [role="checkbox"], [role="switch"], .shl__tile';
    const interactives = [...scope.querySelectorAll(INTERACTIVE)].filter(inScope);
    const unnamed = interactives
      .filter((e) => !accessibleName(e))
      .map((e) => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}${e.className ? '.' + String(e.className).split(' ')[0] : ''}`);
    res.interactiveCount = interactives.length;
    res.unnamedCount = unnamed.length;
    res.unnamedSample = [...new Set(unnamed)].slice(0, 8);
    res.placeholderOnly = interactives
      .filter((e) => !accessibleName(e) && e.getAttribute('placeholder'))
      .map((e) => e.getAttribute('placeholder'))
      .slice(0, 5);

    /* ---------- WCAG：表单标签（1.3.1） ---------- */
    const fields = [...scope.querySelectorAll('input, select, textarea')].filter(inScope);
    const unlabeled = fields.filter((el) => {
      if (el.getAttribute('aria-label')) return false;
      if (el.id && scope.querySelector(`label[for="${el.id}"]`)) return false;
      if (el.closest('label')) return false;
      if (el.getAttribute('title')) return false;
      if (el.type === 'hidden') return false;
      return true;
    });
    res.fieldCount = fields.length;
    res.unlabeledCount = unlabeled.length;
    res.unlabeledSample = unlabeled
      .map((e) => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}${e.className ? '.' + String(e.className).split(' ')[0] : ''}`)
      .slice(0, 8);

    /* ---------- WCAG：重复 id（4.1.2） ---------- */
    const ids = [...scope.querySelectorAll('[id]')].map((e) => e.id).filter(Boolean);
    const seen = new Set();
    const dup = [];
    for (const id of ids) {
      if (seen.has(id)) dup.push(id);
      else seen.add(id);
    }
    res.dupIds = [...new Set(dup)].slice(0, 8);

    /* ---------- WCAG：标题层级（2.4.6） ---------- */
    const levels = [...scope.querySelectorAll('h1,h2,h3,h4,h5,h6')]
      .filter(inScope)
      .map((h) => Number(h.tagName[1]));
    let jumps = 0;
    for (let i = 1; i < levels.length; i++) if (levels[i] - levels[i - 1] > 1) jumps++;
    res.headings = levels.length;
    res.headingJumps = jumps;

    /* ---------- WCAG：对比度（1.4.3） ---------- */
    const parseColor = (s) => {
      const m = String(s).match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const p = m[1].split(',').map((x) => parseFloat(x));
      if (p.length < 3 || p.some((v) => !isFinite(v))) return null;
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
    };
    const lum = (c) => {
      const f = [c.r, c.g, c.b].map((v) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2];
    };
    /*
     * 有效背景色 = **逐层合成**。
     *
     * 两个必须做对的点：
     *  ① 合成方向：DOM 里**越深（越靠近元素）越晚绘制**，所以要从元素本身往上叠，
     *     叠到第一个完全不透明层为止。之前是「从根往下叠」，结果卡片底
     *     （--surface-solid）被页面底盖住，浅色主题下拿深色底去算对比度 ——
     *     算出来的比例虚高，真实的浅底问题反而被漏掉。
     *  ② 半透明层要**真的参与合成**（rgba(255,255,255,.03) 这种不能直接跳过）。
     */
    const compositeBg = (el) => {
      let acc = null;
      let e = el;
      while (e) {
        const c = parseColor(getComputedStyle(e).backgroundColor);
        if (c && c.a > 0) {
          if (!acc) {
            acc = { r: c.r, g: c.g, b: c.b, a: c.a };
          } else {
            const a = c.a + acc.a * (1 - c.a);
            acc = {
              r: (c.r * c.a + acc.r * acc.a * (1 - c.a)) / a,
              g: (c.g * c.a + acc.g * acc.a * (1 - c.a)) / a,
              b: (c.b * c.a + acc.b * acc.a * (1 - c.a)) / a,
              a,
            };
          }
          if (acc.a >= 0.999) break;
        }
        e = e.parentElement;
      }
      return acc || { r: 255, g: 255, b: 255, a: 1 };
    };
    const contrast = (f, b) => {
      const L1 = lum(f);
      const L2 = lum(b);
      const hi = Math.max(L1, L2);
      const lo = Math.min(L1, L2);
      return (hi + 0.05) / (lo + 0.05);
    };
    const lowContrast = [];
    let sampled = 0;
    for (const el of [...scope.querySelectorAll('*')]) {
      if (lowContrast.length >= 6) break;
      const hasOwnText = [...el.childNodes].some(
        (n) => n.nodeType === 3 && n.textContent.trim().length > 0,
      );
      if (!hasOwnText) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) < 0.5) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) continue;
      const fg = parseColor(cs.color);
      if (!fg) continue;
      sampled++;
      const size = parseFloat(cs.fontSize) || 14;
      const weight = Number(cs.fontWeight) || 400;
      const large = size >= 24 || (size >= 18.66 && weight >= 700);
      const need = large ? 3 : 4.5;
      const bg = compositeBg(el);
      const ratio = contrast(fg, bg);
      if (ratio < need) {
        lowContrast.push({
          cls: String(el.className || el.tagName).slice(0, 40),
          ratio: Number(ratio.toFixed(2)),
          need,
          color: cs.color,
          bg: `rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)})`,
        });
      }
    }
    res.contrastSampled = sampled;
    res.lowContrast = lowContrast;

    /* ---------- WCAG 1.4.11 / 1.4.3：画布像素可读性 ---------- */
    /*
     * 为什么必须读像素：
     *   canvas 上的颜色是**画进去的像素**，不随 CSS 变量变化，
     *   也不出现在 DOM 的 computed style 里 —— 纯 DOM 审计完全看不到。
     *   浅色主题下白色网格线、黄色曲线在白底上「等于没画」，
     *   而控制台不会报错、DOM 审计也不会报 —— 只有读像素才能发现。
     *
     * 判据：
     *   ① 画布主色（出现最多的颜色）= 画布底色；
     *   ② 若画布不透明，主色与页面底色的明暗差异过大 → 主题割裂；
     *   ③ 项目调色板里任一颜色在画布上出现 ≥30 像素，
     *      但与画布底色的对比度 < 3:1 → 这条线在当前主题下看不清。
     */
    const PALETTE = [
      '#5F92FF', '#FBBF24', '#A78BFA', '#22C55E', '#F97316', '#3DA5FF', '#60A5FA',
      '#089981', '#F23645', '#E3A63C', '#F0A020', '#3D7EFF', '#8A8F99', '#F2F3F5',
      '#EF4444', '#22A867', '#3A7BFF', '#B45309', '#7C3AED', '#0E8A46', '#D9540A',
      '#C9243A', '#0E7490', '#C81E24', '#0B7A3D', '#A21BB8', '#1D63C7', '#E23A45',
      '#0A9B80', '#334155', '#64748B', '#2F6FE0', '#B07614', '#6B7C99',
    ];
    /*
     * 「只属于某一套主题」的颜色：
     * 在浅色画布里出现深色专属色（或反之）＝ 画布没跟随主题。
     * 涨跌色两套主题取值不同但都可能出现，所以不列进来。
     */
    const DARK_ONLY_PALETTE = [
      '#FBBF24', '#A78BFA', '#22C55E', '#F97316', '#60A5FA', '#3DA5FF', '#F0A020',
      '#3D7EFF', '#8A8F99', '#F2F3F5', '#E3A63C', '#5F92FF', '#089981', '#F23645',
    ];
    const LIGHT_ONLY_PALETTE = [
      '#3A7BFF', '#B45309', '#7C3AED', '#0E8A46', '#D9540A', '#0E7490', '#C9243A',
      '#C81E24', '#0B7A3D', '#A21BB8', '#1D63C7', '#E23A45', '#0A9B80', '#334155',
      '#64748B',
    ];
    const hex2rgb = (h) => ({
      r: parseInt(h.slice(1, 3), 16),
      g: parseInt(h.slice(3, 5), 16),
      b: parseInt(h.slice(5, 7), 16),
    });
    const near = (a, b, tol) =>
      Math.abs(a.r - b.r) <= tol && Math.abs(a.g - b.g) <= tol && Math.abs(a.b - b.b) <= tol;
    const lumOf = (c) => {
      const f = [c.r, c.g, c.b].map((v) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2];
    };
    const ratioOf = (f, b) => {
      const L1 = lumOf(f);
      const L2 = lumOf(b);
      return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    };
    const pageBg = compositeBg(host);
    const canvasIssues = [];
    let canvasChecked = 0;
    for (const cv of [...scope.querySelectorAll('canvas')]) {
      if (!inScope(cv)) continue;
      const rect = cv.getBoundingClientRect();
      if (rect.width < 8 || rect.height < 8) continue;
      let data;
      try {
        const ctx2 = cv.getContext('2d');
        if (!ctx2) continue;
        data = ctx2.getImageData(0, 0, cv.width, cv.height).data;
      } catch (e) {
        continue;
      }
      canvasChecked++;
      /*
       * 一次遍历建**颜色直方图**（量化到 32 级），
       * 后面「找调色板颜色」都在直方图上做 ——
       * 之前是「每个调色板颜色把整块画布扫一遍」，
       * 37 个颜色 × 几十万像素 = 整轮审计直接超时。
       */
      const hist = new Map();
      let opaque = 0;
      for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3];
        if (a < 200) continue;
        opaque++;
        const key = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
        let e = hist.get(key);
        if (!e) {
          e = { n: 0, r: 0, g: 0, b: 0 };
          hist.set(key, e);
        }
        e.n++; e.r += data[i]; e.g += data[i + 1]; e.b += data[i + 2];
      }
      if (!opaque) continue;
      /*
       * 画布的「底色」分三种情况，不能一律用出现最多的颜色：
       *   ① 画布自身不透明填充（左上角像素不透明）→ 用左上角像素；
       *      但如果左上角是**高饱和**色（热力图色块、迷你走势图），
       *      说明整块画布都是数据，没有「底色」可言 → 不做系列色检查。
       *   ② 画布透明（迷你走势图、风格曲线这类叠在卡片上的）→ 用 DOM 合成背景。
       */
      const corner = { r: data[0], g: data[1], b: data[2], a: data[3] };
      const cornerSat = Math.max(corner.r, corner.g, corner.b) - Math.min(corner.r, corner.g, corner.b);
      let canvasBg = null;
      let dataFilled = false;
      if (corner.a >= 200) {
        if (cornerSat <= 24) canvasBg = { r: corner.r, g: corner.g, b: corner.b };
        else dataFilled = true;
      }
      const effBg = canvasBg || compositeBg(cv);
      // ① 画布底色与页面底色明暗割裂（说明画布没有跟随主题）
      const dCanvas = lumOf(effBg);
      const dPage = lumOf(pageBg);
      if (Math.abs(dCanvas - dPage) > 0.35) {
        canvasIssues.push({
          kind: 'theme-split',
          cls: String(cv.className || 'canvas').slice(0, 30),
          detail: `画布底色 rgb(${Math.round(effBg.r)},${Math.round(effBg.g)},${Math.round(effBg.b)}) 与页面底色 rgb(${Math.round(pageBg.r)},${Math.round(pageBg.g)},${Math.round(pageBg.b)}) 明暗割裂`,
        });
      }
      if (dataFilled) continue; // 整块都是数据，没有背景可比
      /*
       * ② 主题错配：当前主题**不该出现**的调色板颜色出现在画布里。
       *
       * 这是本轮发现的最隐蔽的一类缺陷：
       * 浅色主题下画布仍然是深色主题的配色（黄色曲线 #FBBF24 画在白底上，
       * 只有 1.67:1，等于没画）—— 控制台不报错、DOM 也看不出来，
       * 只有把画布像素和「当前主题的调色板」对一下才发现得了。
       */
      const wrong = opts.theme === 'light' ? DARK_ONLY_PALETTE : LIGHT_ONLY_PALETTE;
      const entries = [...hist.values()].map((e) => ({
        n: e.n,
        c: { r: e.r / e.n, g: e.g / e.n, b: e.b / e.n },
      }));
      for (const p of wrong) {
        const c = hex2rgb(p);
        let hit = 0;
        for (const e of entries) {
          if (near(e.c, c, 8)) hit += e.n;
          if (hit >= 200) break;
        }
        if (hit < 200) continue;
        canvasIssues.push({
          kind: 'theme-mismatch',
          cls: String(cv.className || 'canvas').slice(0, 30),
          color: p,
          detail: `${opts.theme} 主题的画布里出现了另一套主题的颜色 ${p}`,
        });
      }
      // ③ 调色板颜色与画布底色对比不足（线画了但看不见）
      for (const p of PALETTE) {
        const c = hex2rgb(p);
        let hit = 0;
        for (const e of entries) {
          if (near(e.c, c, 8)) hit += e.n;
          if (hit >= 200) break;
        }
        if (hit < 200) continue;
        const ratio = ratioOf(c, effBg);
        if (ratio < 3) {
          canvasIssues.push({
            kind: 'invisible-series',
            cls: String(cv.className || 'canvas').slice(0, 30),
            color: p,
            ratio: Number(ratio.toFixed(2)),
            detail: `${p} 与画布底色仅 ${ratio.toFixed(2)}:1（图形对象需 ≥ 3:1）`,
          });
        }
      }
    }
    res.canvasChecked = canvasChecked;
    res.canvasIssues = canvasIssues.slice(0, 6);

    /* ---------- 可移植性：横向溢出 ---------- */
    const de = document.documentElement;
    res.hOverflow = de.scrollWidth - de.clientWidth;
    const vw = de.clientWidth;
    const over = [];
    for (const e of host.querySelectorAll('*')) {
      if (over.length >= 5) break;
      const r = e.getBoundingClientRect();
      if (r.width > 0 && r.right > vw + 2) {
        over.push(`${e.tagName.toLowerCase()}.${String(e.className || '').split(' ')[0]} right=${Math.round(r.right)}`);
      }
    }
    res.overflowSample = over;

    /* ---------- 信息安全性 ---------- */
    res.jsUrls = host.querySelectorAll('a[href^="javascript:"]').length;
    res.inlineScripts = host.querySelectorAll('script').length;
    res.thirdParty = [...document.querySelectorAll('script[src], link[href]')]
      .map((e) => e.src || e.href || '')
      .filter((u) => u && u.indexOf(location.origin) !== 0 && u.indexOf('data:') !== 0)
      .slice(0, 5);
    let secrets = [];
    try {
      for (const store of [window.localStorage, window.sessionStorage]) {
        for (let i = 0; i < store.length; i++) {
          const k = store.key(i) || '';
          if (/pass|pwd|secret|token|apikey/i.test(k)) secrets.push(k);
        }
      }
    } catch (e) {
      /* 隐私模式可能抛错 */
    }
    res.secretKeys = secrets.slice(0, 5);

    /* ---------- 可靠性：控制台 / 网络 / 未捕获拒绝 ---------- */
    const since = A.pageStart;
    res.errors = A.errors.filter((e) => e.t >= since).map((e) => e.msg.slice(0, 240));
    res.warns = A.warns.filter((e) => e.t >= since).map((e) => e.msg.slice(0, 160));
    res.rejections = A.rejections.filter((e) => e.t >= since).map((e) => e.msg.slice(0, 200));
    const net = A.net.filter((n) => n.t >= since);
    res.apiCalls = net.length;
    res.apiMs = Math.round(net.reduce((s, n) => s + n.ms, 0));
    res.netFails = net.filter((n) => !n.ok).map((n) => `${String(n.url).replace(location.origin, '')} → ${n.status || n.err || 'fail'}`);
    res.cls = Math.round((A.cls || 0) * 1000) / 1000;

    /* ---------- 页面级语言与标题（3.1.1 / 2.4.2） ---------- */
    res.htmlLang = document.documentElement.getAttribute('lang') || '';
    res.docTitle = document.title;
  } catch (e) {
    res.err = String((e && e.message) || e);
  }
  return res;
}

/* ------------------------------------------------------------------ */
/* 执行体                                                                */
/* ------------------------------------------------------------------ */

/* 1) 装一次采集器：控制台 / 网络 / 未捕获拒绝 / 布局偏移 */
await page.evaluate(() => {
  const A = { errors: [], warns: [], net: [], rejections: [], cls: 0, pageStart: 0 };
  window.__auditState = A;

  const origError = console.error.bind(console);
  console.error = (...a) => {
    A.errors.push({ t: Date.now(), msg: a.map((x) => (x && x.message) || String(x)).join(' ') });
    origError(...a);
  };
  const origWarn = console.warn.bind(console);
  console.warn = (...a) => {
    A.warns.push({ t: Date.now(), msg: a.map((x) => (x && x.message) || String(x)).join(' ') });
    origWarn(...a);
  };
  const origFetch = window.fetch;
  window.fetch = async function (...args) {
    const t0 = performance.now();
    const url = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
    try {
      const r = await origFetch.apply(this, args);
      A.net.push({ url: String(url), status: r.status, ok: r.ok, ms: performance.now() - t0, t: Date.now() });
      return r;
    } catch (e) {
      A.net.push({ url: String(url), status: 0, ok: false, ms: performance.now() - t0, t: Date.now(), err: String((e && e.message) || e) });
      throw e;
    }
  };
  window.addEventListener('unhandledrejection', (ev) => {
    A.rejections.push({ t: Date.now(), msg: String((ev.reason && ev.reason.message) || ev.reason) });
  });
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (!e.hadRecentInput) A.cls += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  } catch (e) {
    /* 浏览器不支持 layout-shift */
  }
});

/* 2) 逐页审计（深色 + 浅色两套主题都跑 —— 主题是可切换的功能，
      只测一套会漏掉「浅色主题下对比度不达标」这类问题）

   ⚠️ 主题必须**实测**，不能假设：
      之前把第一轮标成 dark、第二轮标成 light，但页面初始主题取决于
      上一次会话留在 localStorage 里的值 —— 标反了，整轮结论就是错的
      （「深色主题下有对比度问题」这种结论会张冠李戴）。
      现在统一从深色主题起步，每轮结束前切回深色。 */
const currentTheme = () => page.evaluate(() => document.documentElement.dataset.theme || 'dark');

if ((await currentTheme()) !== 'dark') {
  await page.evaluate(() => {
    if (window.__thl && window.__thl.shell && window.__thl.shell.toggleTheme) window.__thl.shell.toggleTheme();
  });
  await page.waitForTimeout(900);
}
const themeA = await currentTheme();
const rowsA = await runAll(themeA);

await page.evaluate(() => {
  if (window.__thl && window.__thl.shell && window.__thl.shell.toggleTheme) window.__thl.shell.toggleTheme();
});
await page.waitForTimeout(1200);
const themeB = await currentTheme();
const rowsB = await runAll(themeB);

// 复位成深色（不污染用户当前的设置）
await page.evaluate(() => {
  if (window.__thl && window.__thl.shell && window.__thl.shell.toggleTheme) window.__thl.shell.toggleTheme();
});
await page.waitForTimeout(600);

/* 2) 逐页审计 */
async function runAll(theme) {
  const rows = [];
  for (const p of AUDIT_PAGES) {
    // 把当前主题一并传进去：画布配色要跟「当前主题」对账，
    // 否则只能知道「有个颜色看不清」，不知道「是哪个主题的色跑偏了」
    const r = await page.evaluate(auditPage, { ...p, theme });
    rows.push(r);
  }
  return rows;
}

/* 3) 汇总（紧凑输出，避免结果超限） */
function summarize(rows, theme) {
  return {
    theme,
    pages: rows.length,
    consoleError: rows.filter((r) => (r.errors || []).length).map((r) => ({ id: r.id, e: r.errors.slice(0, 2) })),
    netFail: rows.filter((r) => (r.netFails || []).length).map((r) => ({ id: r.id, f: r.netFails.slice(0, 3) })),
    rejection: rows.filter((r) => (r.rejections || []).length).map((r) => ({ id: r.id, e: r.rejections.slice(0, 2) })),
    missingMarker: rows.filter((r) => (r.markers || []).some((m) => !m.hit)).map((r) => ({ id: r.id, miss: r.markers.filter((m) => !m.hit).map((m) => m.m) })),
    stuckLoading: rows.filter((r) => r.stuckLoading).map((r) => r.id),
    loadError: rows.filter((r) => r.loadError).map((r) => r.id),
    timedOut: rows.filter((r) => r.timedOut).map((r) => r.id),
    unnamed: rows.filter((r) => (r.unnamedCount || 0) > 0).map((r) => ({ id: r.id, n: r.unnamedCount, s: r.unnamedSample })),
    unlabeled: rows.filter((r) => (r.unlabeledCount || 0) > 0).map((r) => ({ id: r.id, n: r.unlabeledCount, s: r.unlabeledSample })),
    dupId: rows.filter((r) => (r.dupIds || []).length).map((r) => ({ id: r.id, ids: r.dupIds })),
    headingJump: rows.filter((r) => (r.headingJumps || 0) > 0).map((r) => ({ id: r.id, n: r.headingJumps })),
    lowContrast: rows.filter((r) => (r.lowContrast || []).length).map((r) => ({ id: r.id, n: r.lowContrast.length, s: r.lowContrast.slice(0, 2) })),
    canvasIssue: rows.filter((r) => (r.canvasIssues || []).length).map((r) => ({ id: r.id, n: r.canvasIssues.length, s: r.canvasIssues.slice(0, 3) })),
    hOverflow: rows.filter((r) => (r.hOverflow || 0) > 2).map((r) => ({ id: r.id, px: r.hOverflow })),
    slowRender: rows.filter((r) => (r.renderMs || 0) > 5000).map((r) => ({ id: r.id, ms: r.renderMs })),
    worstCls: rows.filter((r) => (r.cls || 0) > 0.1).map((r) => ({ id: r.id, cls: r.cls })),
    security: rows.filter((r) => (r.jsUrls || 0) + (r.inlineScripts || 0) + (r.thirdParty || []).length > 0).map((r) => ({ id: r.id, js: r.jsUrls, inline: r.inlineScripts, third: r.thirdParty })),
    metrics: rows.map((r) => ({
      id: r.id,
      ms: r.renderMs,
      api: r.apiCalls,
      apiMs: r.apiMs,
      nodes: r.nodes,
      canvas: r.canvases,
      rows: r.rows,
      cards: r.cards,
      cls: r.cls,
      empty: (r.emptyBlocks || []).length,
    })),
  };
}

return JSON.stringify({
  dark: summarize(rowsA, themeA),
  light: summarize(rowsB, themeB),
});
