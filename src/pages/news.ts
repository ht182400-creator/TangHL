/**
 * 资讯页 —— 公司公告与市场资讯。
 */

import { api } from '../core/api';
import { el } from '../core/store';

export async function render(host: HTMLElement): Promise<() => void> {
  const body = el('div', { class: 'col' });
  const input = el('input', {
    class: 'input',
    placeholder: '输入股票代码查看该公司公告（如 600519）',
    style: { width: '220px' },
  });

  async function load(secid?: string): Promise<void> {
    body.replaceChildren(el('div', { class: 'empty' }, ['加载中…']));
    try {
      const items = await api.getNews(secid, 40);
      body.replaceChildren();
      if (!items.length) {
        body.append(el('div', { class: 'empty' }, ['暂无资讯']));
        return;
      }
      for (const it of items) {
        body.append(
          el('div', { class: 'card', style: { padding: '12px' } }, [
            el('div', { class: 'card__title', style: { marginBottom: '6px' } }, [
              el('span', { style: { whiteSpace: 'normal' } }, [it.title]),
              el('span', { class: 'sp' }, [new Date(it.publishedAt).toLocaleDateString('zh-CN')]),
            ]),
            el('div', { class: 'page__sub', style: { whiteSpace: 'normal' } }, [it.summary || it.source]),
          ]),
        );
      }
    } catch (e) {
      body.replaceChildren(el('div', { class: 'empty' }, [`加载失败：${(e as Error).message}`]));
    }
  }

  host.append(
    el('div', { class: 'page__head' }, [
      el('h2', { class: 'page__title' }, ['资讯']),
      el('span', { class: 'page__sub' }, ['上市公司公告与公开市场资讯']),
      el('div', { class: 'page__tools' }, [
        input,
        el('button', {
          class: 'btn btn--sm',
          onclick: () => {
            const code = input.value.trim();
            if (!code) {
              void load();
              return;
            }
            const market = code.startsWith('6') || code.startsWith('9') ? '1' : '0';
            void load(`${market}.${code}`);
          },
        }, ['查询']),
      ]),
    ]),
    body,
  );

  await load();
  return () => undefined;
}
