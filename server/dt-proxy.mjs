/**
 * 糖葫芦 Web 版 · DeepThinkCompStock 整站集成代理（单端口）
 * ------------------------------------------------------------------
 * 目标：用户只访问糖葫芦的 8787 端口，deepthink 的全部页面与 API 通过
 * `/dt/*` 前缀接入；Python FastAPI 在本机内部端口（默认 8899）运行，
 * 不对外暴露，也不需要浏览器直连（它本身没有 CORS）。
 *
 * 关键难点：deepthink 前端所有资源/API 都是根绝对路径（/static、/api、
 * /report），所以在代理层对 HTML / JS / CSS 文本做前缀重写：
 *   /static/... → /dt/static/...
 *   /api/...    → /dt/api/...
 *   /report/... → /dt/report/...
 * 二进制（图片/字体/echarts）不改内容，只改请求路径。
 *
 * SSE（/api/analyze/events）与长耗时接口（holdings 重建 dashboard 可达 120s）
 * 必须流式透传且不能套用普通超时。
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

/** 内部 Python 端口（仅 127.0.0.1，不对外） */
const DT_PORT = Number(process.env.DT_PORT || 8899);
/** 内部服务基址 */
const DT_ORIGIN = `http://127.0.0.1:${DT_PORT}`;
/** 对外前缀 */
export const DT_PREFIX = '/dt';
/** Python 项目根目录（默认与 tanghulu 同级目录） */
const DT_ROOT = process.env.DTROOT || path.resolve(PROJECT_ROOT, '..', 'deepthinkcomp_stock');
/** Python 解释器（可用 DTPYTHON 覆盖；默认从 PATH 找 python） */
const DT_PYTHON = process.env.DTPYTHON || 'python';
/** 普通接口超时（毫秒） */
const DT_TIMEOUT_MS = 30_000;
/** 长耗时接口超时（毫秒）：holdings 重建 / stock/full */
const DT_LONG_TIMEOUT_MS = 150_000;
/** 启动探活超时（毫秒）：Python 导入 pandas 可能较慢 */
const DT_BOOT_TIMEOUT_MS = 60_000;
/** 探活轮询间隔（毫秒） */
const DT_POLL_MS = 400;

/** 需要更长超时的路径前缀 */
const LONG_PATHS = ['/api/holdings', '/api/stock/full', '/api/analyze'];
/** SSE 路径 */
const SSE_PATH = '/api/analyze/events';
/** 文本类型（需要路径重写） */
const TEXT_TYPES = ['text/html', 'text/css', 'text/javascript', 'application/javascript', 'text/plain'];

let child = null;
let ready = false;

/**
 * 文本响应里的根绝对路径加上 /dt 前缀。
 * 只匹配以引号 / 括号 / 等号等边界开头的绝对路径，避免误伤业务数据里的普通字符串。
 * @param {string} text 原始文本
 * @returns {string} 重写后的文本
 */
export function rewritePaths(text) {
  /* 边界：引号 / 反引号 / 括号 / 等号 / 冒号 / 模板插值结尾 `}` / 字符串开头 */
  const boundary = '(?:["\'`(=:]|\\})';
  return String(text)
    .replace(new RegExp(`(${boundary}\\s*)(\\/static\\/)`, 'g'), `$1${DT_PREFIX}/static/`)
    .replace(new RegExp(`(${boundary}\\s*)(\\/api\\/)`, 'g'), `$1${DT_PREFIX}/api/`)
    .replace(new RegExp(`(${boundary}\\s*)(\\/report\\/)`, 'g'), `$1${DT_PREFIX}/report/`)
    // HTML 标签属性里的 href/src 没有引号前缀边界时单独处理
    .replace(/(href=|src=)(\/static\/|\/api\/|\/report\/)/g, `$1${DT_PREFIX}$2`);
}

/**
 * 主题跟随外壳的注入片段（P2-1：深度分析 iframe 亮色页面与暗色外壳割裂）。
 * ------------------------------------------------------------------
 * iframe 与宿主同源（/dt/ 走同一端口），因此注入的脚本可以直接读
 * `parent.document.documentElement.dataset.theme`（外壳 applyTheme 写入的
 * dark|light），同步给本文档的 `data-dt-theme`；配套 CSS 在 deepthink 的
 * CSS 变量与硬编码亮色上做暗色覆盖（echarts 画布暂不适配，卡片底色已随暗色）。
 * 同步用 1s 轮询：跨文档 MutationObserver 监听 parent 属性更「正确」，
 * 但 1s 轮询的代价可以忽略且不依赖 parent 文档的生命周期钩子。
 */
const THEME_SNIPPET = `<style id="dt-host-theme">
html[data-dt-theme="dark"] {
  --bg: #0b0e14; --card-bg: #131926; --border: #232a36; --border-strong: #2e3644;
  --text-1: #e6e8ee; --text-2: #cfd4dd; --text-3: #8b93a3; --text-4: #5c6577;
  --up-bg: rgba(225,29,72,0.16); --down-bg: rgba(5,150,105,0.14);
  --shadow: 0 1px 2px rgba(0,0,0,0.4);
}
html[data-dt-theme="dark"] body { background: var(--bg); }
html[data-dt-theme="dark"] .topbar,
html[data-dt-theme="dark"] .toolbar,
html[data-dt-theme="dark"] .progress-wrap,
html[data-dt-theme="dark"] .main,
html[data-dt-theme="dark"] .card,
html[data-dt-theme="dark"] .btn { background: var(--card-bg); color: var(--text-2); }
html[data-dt-theme="dark"] .card-title,
html[data-dt-theme="dark"] .brand { color: var(--text-1); }
html[data-dt-theme="dark"] .field input[type=text],
html[data-dt-theme="dark"] .field input[type=number],
html[data-dt-theme="dark"] .field select { background: #0d1119; color: var(--text-1); }
html[data-dt-theme="dark"] .btn:hover { background: #1a212e; }
html[data-dt-theme="dark"] .version { background: rgba(16,185,129,0.12); border-color: rgba(16,185,129,0.4); color: #34d399; }
html[data-dt-theme="dark"] .ck { color: var(--text-2); }
html[data-dt-theme="dark"] .warn { background: rgba(92,43,43,0.35); }
</style>
<script id="dt-host-sync">
(function () {
  var current = 'light';
  var apply = function () {
    try {
      var t = (parent.document.documentElement.dataset && parent.document.documentElement.dataset.theme) || 'light';
      if (t !== current) {
        current = t === 'dark' ? 'dark' : 'light';
        document.documentElement.dataset.dtTheme = current;
        if (window.__dtRepaintCharts) window.__dtRepaintCharts();
      } else {
        document.documentElement.dataset.dtTheme = current;
      }
    } catch (e) { /* 非同源打开（独立窗口直连 8899 场景已不存在，兜底忽略） */ }
  };
  apply();
  setInterval(apply, 1000);

  /* ---------- echarts 暗色适配（P2-1 收尾） ----------
   * 与上游 modules/stock.js 的 patchEchartsTooltip 同一套猴子补丁模式
   * （架构铁律：不改 single-app.js，上游升级会覆盖）。本脚本在 </body> 前、
   * 上游补丁之后运行，init 链自然叠加。
   *  - registerTheme('dt-dark')：轴/文字/tooltip 暗色（option 显式值仍优先）；
   *  - patch init：暗色时套用主题，并记录实例供主题切换后重绘；
   *  - patch setOption：每次调用按当前主题补 backgroundColor（transparent，
   *    露出容器底色），重绘语义让主题切换在下次数据刷新时自然生效；
   *  - __dtRepaintCharts：主题变化瞬间用 getOption→setOption 强制重着色。
   */
  var repaint = function () {};
  try {
    var ec = window.echarts;
    if (ec && typeof ec.registerTheme === 'function') {
      ec.registerTheme('dt-dark', {
        backgroundColor: 'transparent',
        textStyle: { color: '#cfd4dd' },
        title: { textStyle: { color: '#e6e8ee' } },
        legend: { textStyle: { color: '#cfd4dd' } },
        xAxis: {
          axisLine: { lineStyle: { color: '#3a4356' } },
          axisTick: { lineStyle: { color: '#3a4356' } },
          axisLabel: { color: '#8b93a3' },
          splitLine: { lineStyle: { color: '#1c2330' } },
        },
        yAxis: {
          axisLine: { lineStyle: { color: '#3a4356' } },
          axisLabel: { color: '#8b93a3' },
          splitLine: { lineStyle: { color: '#1c2330' } },
        },
        tooltip: { backgroundColor: '#1a212e', borderColor: '#2e3644', textStyle: { color: '#e6e8ee' } },
      });
      var tracked = [];
      var isDark = function () { return current === 'dark'; };
      var origInit = ec.init;
      ec.init = function (dom, theme, opts) {
        /* 暗色时套用注册好的 dt-dark 主题（option 显式值仍优先于主题） */
        if (isDark() && !theme) theme = 'dt-dark';
        var inst = origInit.call(this, dom, theme, opts);
        if (!inst) return inst;
        tracked.push(inst);
        if (tracked.length > 200) tracked.shift();
        var origSet = inst.setOption.bind(inst);
        inst.setOption = function (opt) {
          var rest = Array.prototype.slice.call(arguments, 1);
          if (isDark()) {
            opt = Object.assign({}, opt, { backgroundColor: 'transparent' });
          }
          return origSet(opt, rest[0], rest[1]);
        };
        return inst;
      };
      repaint = function () {
        for (var i = 0; i < tracked.length; i++) {
          try {
            var inst = tracked[i];
            if (!inst || inst.isDisposed || inst.isDisposed()) continue;
            inst.setOption(inst.getOption());
          } catch (e) { /* 容器已移除等场景忽略 */ }
        }
      };
    }
  } catch (e) { /* echarts 未加载时跳过（仅影响图表配色） */ }
  window.__dtRepaintCharts = repaint;
})();
</script>`;

/**
 * 对 HTML 文本注入主题同步片段（只处理含 </body> 的完整文档）。
 * @param {string} html 重写路径后的 HTML
 * @returns {string} 注入后的 HTML
 */
export function injectThemeSync(html) {
  const text = String(html);
  if (!text.includes('</body>')) return text;
  return text.replace('</body>', `${THEME_SNIPPET}</body>`);
}

/**
 * 判断路径是否属于长耗时接口。
 * @param {string} p Python 侧路径（已去掉 /dt 前缀）
 */
function isLongPath(p) {
  return LONG_PATHS.some((x) => p.startsWith(x));
}

/**
 * 探测 Python 内部服务是否就绪。
 * @returns {Promise<boolean>}
 */
async function probe() {
  try {
    const c = new AbortController();
    const t = setTimeout(() => c.abort(), 1500);
    try {
      const r = await fetch(`${DT_ORIGIN}/api/sysinfo`, { signal: c.signal });
      return r.ok;
    } finally {
      clearTimeout(t);
    }
  } catch {
    return false;
  }
}

/**
 * 启动 Python 子进程（若外部已经在 8899 提供服务则不重复启动）。
 * 进程随 Node 退出而终止。
 * @returns {Promise<boolean>} 是否已就绪
 */
export async function startEngine() {
  if (ready || await probe()) {
    ready = true;
    return true;
  }
  if (!fs.existsSync(path.join(DT_ROOT, 'server.py'))) {
    console.warn(`[dt-proxy] 未找到 ${path.join(DT_ROOT, 'server.py')}，深度分析模块不可用`);
    return false;
  }
  try {
    child = spawn(DT_PYTHON, ['server.py', '--port', String(DT_PORT), '--host', '127.0.0.1'], {
      cwd: DT_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    child.stdout?.on('data', (b) => {
      const s = String(b).trim();
      if (s) console.log(`[dt-engine] ${s}`);
    });
    child.stderr?.on('data', (b) => {
      const s = String(b).trim();
      if (s) console.error(`[dt-engine] ${s}`);
    });
    child.on('exit', (code) => {
      ready = false;
      console.warn(`[dt-proxy] Python 引擎退出（code=${code}）`);
    });
    const deadline = Date.now() + DT_BOOT_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (await probe()) {
        ready = true;
        console.log(`[dt-proxy] Python 引擎已就绪 → ${DT_ORIGIN}（内部端口，不对外）`);
        return true;
      }
      await new Promise((r) => setTimeout(r, DT_POLL_MS));
    }
    console.error('[dt-proxy] Python 引擎启动超时');
    return false;
  } catch (e) {
    console.error('[dt-proxy] 启动 Python 引擎异常: %s\n%s', e.message, e.stack);
    return false;
  }
}

/** 停止 Python 子进程 */
export function stopEngine() {
  if (child && !child.killed) {
    try {
      child.kill();
    } catch {
      /* 退出时忽略 */
    }
  }
  child = null;
  ready = false;
}

/**
 * 引擎状态。
 * 不返回本机绝对路径（README / 接口响应都属于对外可见信息），
 * 只给相对目录名用于排障识别。
 */
export function engineStatus() {
  return {
    prefix: DT_PREFIX,
    port: DT_PORT,
    rootName: path.basename(DT_ROOT),
    ready,
    managed: !!child,
  };
}

/* 访问计数：仅用于排障「请求风暴」，不记录业务数据 */
const accessStats = new Map();

/** 读取并清零代理访问计数（排障用） */
export function drainStats() {
  const out = Object.fromEntries([...accessStats.entries()].sort((a, b) => b[1] - a[1]));
  accessStats.clear();
  return out;
}

/**
 * 处理 `/dt/*` 请求。返回 true 表示已处理。
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {string} pathname 完整路径（含 /dt 前缀）
 * @param {URL} url 请求 URL
 */
export async function handleProxy(req, res, pathname, url) {
  if (pathname !== DT_PREFIX && !pathname.startsWith(`${DT_PREFIX}/`)) return false;

  const sub = pathname.slice(DT_PREFIX.length) || '/';
  accessStats.set(sub, (accessStats.get(sub) || 0) + 1);
  const target = `${DT_ORIGIN}${sub}${url.search}`;
  const isSse = sub === SSE_PATH;

  if (!ready && !(await probe())) {
    res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ message: '深度分析引擎尚未就绪，请稍后刷新' }));
    return true;
  }

  /* 读取请求体（原始字节，不解析，避免改变 body 语义） */
  const chunks = [];
  try {
    for await (const c of req) chunks.push(c);
  } catch (e) {
    if (!res.headersSent) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ message: `读取请求体失败：${e.message}` }));
    }
    return true;
  }
  const body = Buffer.concat(chunks);

  const ctrl = new AbortController();
  /*
   * SSE 绝不能设超时：setTimeout(..., 0) 会在 fetch 刚发出就 abort，
   * 前端 EventSource 收到 502 → onerror → 回退轮询 → 每次又重连，
   * 表现为「200 次不停请求 + 进度条卡住」。
   * SSE 由 Python 侧最多 5 分钟后自行结束，这里只挂一个不会被触发的定时器占位。
   */
  const timer = isSse
    ? { unref() {} }
    : setTimeout(() => ctrl.abort(), isLongPath(sub) ? DT_LONG_TIMEOUT_MS : DT_TIMEOUT_MS);

  try {
    const headers = { ...req.headers };
    delete headers.host;
    delete headers['content-length'];
    if (body.length) headers['content-length'] = String(body.length);

    const upstream = await fetch(target, {
      method: req.method,
      headers,
      body: ['GET', 'HEAD'].includes(req.method) ? undefined : body,
      signal: ctrl.signal,
      redirect: 'manual',
    });

    const ct = String(upstream.headers.get('content-type') || '');
    const outHeaders = {};
    for (const [k, v] of upstream.headers.entries()) {
      if (['content-length', 'content-encoding', 'transfer-encoding', 'connection'].includes(k)) continue;
      outHeaders[k] = v;
    }
    outHeaders['Cache-Control'] = 'no-store';
    // iframe 同源嵌入：允许被自身站点嵌套，不继承宿主的严格 CSP
    outHeaders['X-Frame-Options'] = 'SAMEORIGIN';
    outHeaders['Content-Security-Policy'] =
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; " +
      "img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self'";

    const isText = TEXT_TYPES.some((t) => ct.includes(t));
    if (isSse) {
      // 上游已经给了 text/event-stream，不要再追加一次，否则会出现重复 Content-Type
      res.writeHead(upstream.status, { ...outHeaders });
      if (upstream.body) {
        const reader = upstream.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          res.write(Buffer.from(value));
        }
      }
      res.end();
      return true;
    }

    if (isText && upstream.body) {
      const raw = await upstream.text();
      let payload = rewritePaths(raw);
      // 完整 HTML 文档注入主题同步片段（跟随外壳暗色主题，P2-1）
      if ((ct || '').includes('text/html')) payload = injectThemeSync(payload);
      outHeaders['Content-Type'] = ct || 'text/plain; charset=utf-8';
      outHeaders['Content-Length'] = String(Buffer.byteLength(payload));
      res.writeHead(upstream.status, outHeaders);
      res.end(req.method === 'HEAD' ? undefined : payload);
      return true;
    }

    const buf = upstream.body ? Buffer.from(await upstream.arrayBuffer()) : Buffer.alloc(0);
    outHeaders['Content-Length'] = String(buf.length);
    res.writeHead(upstream.status, outHeaders);
    res.end(req.method === 'HEAD' ? undefined : buf);
    return true;
  } catch (e) {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ message: `深度分析服务请求失败：${e.message}` }));
    } else if (!res.writableEnded) {
      res.end();
    }
    console.error('[dt-proxy] 代理异常: %s\n%s', e.message, e.stack);
    return true;
  } finally {
    clearTimeout(timer);
  }
}
