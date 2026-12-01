/**
 * 糖葫芦 Web 版 · Agent 对话面板
 * ------------------------------------------------------------------
 * 原版「原生 Agent 行情软件，agent 可直接调用软件功能」的 Web 实现。
 */

import { api } from '../core/api';
import { el, store, toast } from '../core/store';
import { parseTscript, tscriptOutputNames } from '../core/tscript';
import type { AgentMessage } from '../core/types';

const history: AgentMessage[] = [];

function renderMarkdown(text: string): HTMLElement {
  const wrap = el('div', { class: 'msg__body' });
  const lines = String(text).split('\n');
  let inCode = false;
  for (const line of lines) {
    if (line.trim().startsWith('```')) {
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      wrap.append(el('pre', { class: 'msg__code' }, [line]));
      continue;
    }
    if (!line.trim()) {
      wrap.append(el('br'));
      continue;
    }
    // **粗体** 与 `代码`
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean);
    const lineEl = el('div');
    for (const part of parts) {
      if (part.startsWith('**') && part.endsWith('**')) {
        lineEl.append(el('strong', {}, [part.slice(2, -2)]));
      } else if (part.startsWith('`') && part.endsWith('`')) {
        lineEl.append(el('code', {}, [part.slice(1, -1)]));
      } else {
        lineEl.append(document.createTextNode(part));
      }
    }
    wrap.append(lineEl);
  }
  return wrap;
}

/** 从回复里取出 ```tscript 代码块 */
function extractTscript(text: string): string {
  const m = /```tscript\s*\n([\s\S]*?)```/.exec(String(text ?? ''));
  return m ? m[1].trim() : '';
}

export function renderAgentPanel(root: HTMLElement, onClose: () => void): void {
  const log = el('div', { class: 'agent__log' });
  const input = el('textarea', {
    class: 'textarea',
    placeholder: '问点什么，例如「今天涨幅榜」「贵州茅台的主力资金」「帮我写个均线金叉指标」',
  });
  const sendBtn = el('button', { class: 'btn btn--primary' }, ['发送']);
  const quick = el('div', { class: 'row' }, [
    '涨幅榜前十',
    '今天的涨停股',
    '半导体板块表现',
    '主力资金流入排行',
    '帮我写一个 MACD 金叉指标',
  ].map((q) =>
    el('span', {
      class: 'chip',
      onclick: () => {
        input.value = q;
        void send();
      },
    }, [q]),
  ));

  const quotaLine = el('div', { class: 'page__sub' });

  async function send(): Promise<void> {
    const text = input.value.trim();
    if (!text) return;
    input.value = '';

    const left = store.agentQuotaLeft();
    if (left <= 0) {
      toast('本月 Agent 对话次数已用完，升级会员可提升额度', 'warn');
      return;
    }

    const userMsg: AgentMessage = { role: 'user', content: text, ts: Date.now() };
    history.push(userMsg);
    log.append(el('div', { class: 'msg msg--user' }, [text]));

    const pending = el('div', { class: 'msg msg--bot' }, ['正在查询…']);
    log.append(pending);
    log.scrollTop = log.scrollHeight;

    try {
      store.consumeAgent();
      const res = await api.agentChat([...history], {
        activePage: store.get().activePage,
        secid: store.get().watchGroups[0]?.secids[0],
      });
      const botMsg: AgentMessage = { role: 'assistant', content: res.reply, tools: res.tools, ts: Date.now() };
      history.push(botMsg);
      pending.replaceWith(renderBot(botMsg));
    } catch (e) {
      pending.replaceWith(el('div', { class: 'msg msg--bot' }, [`调用失败：${(e as Error).message}`]));
    }
    updateQuota();
    log.scrollTop = log.scrollHeight;
  }

  function renderBot(msg: AgentMessage): HTMLElement {
    const node = el('div', { class: 'msg msg--bot' }, [renderMarkdown(msg.content)]);
    if (msg.tools?.length) {
      node.append(
        el('div', { class: 'msg__tools' }, msg.tools.map((t) => el('span', { class: 'tag' }, [`⚙ ${t}`]))),
      );
    }
    /*
     * 「AI 写指标 → 上图绘制」的最后一公里。
     * 之前这里只展示代码文本，图表引擎根本不执行脚本（P0）。
     * 现在有解释器了，就在这里给出**一键落地**的入口：
     * 存进脚本库并启用 → 所有 K 线图立刻把它画出来。
     */
    const code = extractTscript(msg.content);
    if (code) {
      const parsed = parseTscript(code);
      const names = tscriptOutputNames(code);
      node.append(
        el('div', { class: 'row', style: { marginTop: '8px' } }, [
          el('button', {
            class: 'btn btn--sm btn--primary',
            onclick: () => {
              if (parsed.errors.length) {
                toast(`脚本有 ${parsed.errors.length} 处语法错误，请让我重新生成`, 'warn');
                return;
              }
              if (!names.length) {
                toast('脚本没有可输出的语句，请让我重新生成', 'warn');
                return;
              }
              const name = `AI 指标 · ${names.slice(0, 2).join('/')}`;
              store.saveScript({ name, code, enabled: true });
              toast(`「${name}」已保存并画到图上（布局页 / 个股详情页均可见）`, 'ok');
            },
          }, ['保存为脚本指标并上图']),
          el('span', { class: 'page__sub' }, [
            parsed.errors.length
              ? `⚠ ${parsed.errors.length} 处语法错误`
              : names.length ? `将输出 ${names.join(' / ')}` : '没有可输出的语句',
          ]),
        ]),
      );
    }
    return node;
  }

  function updateQuota(): void {
    const total = store.get().tier?.quota.agentChats ?? 0;
    quotaLine.textContent = total
      ? `本月剩余 ${store.agentQuotaLeft()} / ${total} 次`
      : '免费档不含 Agent 对话，升级会员后解锁';
  }

  sendBtn.addEventListener('click', () => void send());
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void send();
    }
  });

  const head = el('div', { class: 'drawer__head' }, [
    el('span', {}, ['🤖 Agent 行情助手']),
    el('span', { class: 'page__sub', style: { marginLeft: 'auto' } }, ['Ctrl+Enter 发送']),
    el('button', { class: 'btn btn--sm btn--ghost', onclick: onClose }, ['✕']),
  ]);

  const body = el('div', { class: 'drawer__body' }, [
    el('div', { class: 'agent' }, [quotaLine, quick, log, el('div', { class: 'agent__input' }, [input, sendBtn])]),
  ]);

  root.append(head, body);
  updateQuota();

  if (!history.length) {
    log.append(
      el('div', { class: 'msg msg--bot' }, [
        '我可以调用糖葫芦的行情、K 线、指标、资金、龙虎榜、板块、财报、研报检索与回测能力。直接用自然语言提问即可。',
      ]),
    );
  } else {
    for (const m of history) {
      log.append(m.role === 'user' ? el('div', { class: 'msg msg--user' }, [m.content]) : renderBot(m));
    }
  }
  input.focus();
}
