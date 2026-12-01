/**
 * 糖葫芦 Web 版 · 入口
 */

import './styles/app.css';
import { mountShell } from './shell/shell';
import { store } from './core/store';

const root = document.getElementById('app');
if (!root) throw new Error('#app 未找到');

const shell = mountShell(root);

// 初始化账户与会员信息
void store.bootstrap().then(() => {
  // 会员能力变化后需要重新渲染当前页的权限态
  store.set({ account: { ...store.get().account } });
});

// 全局快捷键
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
  if (e.key === '/') {
    e.preventDefault();
    (document.querySelector('.shl__search') as HTMLInputElement | null)?.focus();
  }
  if (e.key === 'a' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    void shell.openAgent();
  }
});

(window as unknown as { __thl: unknown }).__thl = { shell, store };
