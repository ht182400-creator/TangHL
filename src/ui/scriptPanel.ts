/**
 * 自定义指标脚本面板（TScript）
 * ------------------------------------------------------------------
 * 「AI 写指标」要能真的落到图上，就需要一个**脚本库**：
 * Agent 生成的脚本存进来、勾选启用，图表引擎按脚本求值后画到 K 线上。
 *
 * 面板提供：
 *   · 脚本列表（启用/停用、编辑、删除）
 *   · 代码编辑器（每行一条 `输出名: 表达式;`）
 *   · **实时校验**：语法错误带行号；并列出这条脚本会画出哪几条线
 *   · 语法速查（变量 / 函数 / 副图指令）
 */

import { el, store, toast } from '../core/store';
import { parseTscript, tscriptOutputNames } from '../core/tscript';

/** 脚本面板打开 */
export function openScriptPanel(onChange?: () => void): void {
  const modal = el('div', { class: 'modal' });
  const listHost = el('div', { class: 'script-list' });
  const nameInput = el('input', {
    class: 'input script-name',
    placeholder: '脚本名称，例如「双均线」',
  });
  const codeInput = el('textarea', {
    class: 'textarea script-code',
    rows: '12',
    spellcheck: 'false',
    placeholder: 'MA5: MA(CLOSE,5);\nMA20: MA(CLOSE,20);\nDIFF: MA5-MA20;',
  }) as HTMLTextAreaElement;
  const checkBox = el('div', { class: 'page__sub' });

  let editingId = '';

  function validate(): void {
    const code = codeInput.value;
    if (!code.trim()) {
      checkBox.textContent = '代码为空';
      checkBox.className = 'page__sub';
      return;
    }
    const parsed = parseTscript(code);
    if (parsed.errors.length) {
      checkBox.textContent = `语法错误：${parsed.errors.map((e) => `第 ${e.line} 行 ${e.message}`).join('；')}`;
      checkBox.className = 'page__sub';
      checkBox.style.color = 'var(--down)';
      return;
    }
    const names = tscriptOutputNames(code);
    const subs = parsed.stmts.filter((s) => s.pane === 'sub').length;
    checkBox.textContent = names.length
      ? `校验通过：${names.length} 条输出（${names.join(' / ')}）${subs ? `，其中 ${subs} 条画在副图` : ''}`
      : '没有解析出任何输出语句（每行需要「输出名: 表达式;」）';
    checkBox.className = 'page__sub';
    checkBox.style.color = 'var(--up)';
  }

  function renderList(): void {
    listHost.replaceChildren();
    const scripts = store.get().scripts;
    if (!scripts.length) {
      listHost.append(el('div', { class: 'empty' }, ['还没有脚本。让 Agent 写一个指标，或在下面新建。']));
      return;
    }
    for (const s of scripts) {
      const parsed = parseTscript(s.code);
      const bad = parsed.errors.length;
      listHost.append(
        el('div', { class: 'script-item' + (s.enabled ? ' is-on' : '') }, [
          el('div', { style: { flex: '1', minWidth: '0' } }, [
            el('div', {}, [s.name || '未命名脚本']),
            el('div', { class: 'page__sub' }, [
              bad ? `⚠ ${bad} 处语法错误` : `${tscriptOutputNames(s.code).length} 条输出`,
            ]),
          ]),
          el('button', {
            class: 'btn btn--sm' + (s.enabled ? ' is-on' : ''),
            title: s.enabled ? '停用（不再画到图上）' : '启用（画到图上）',
            onclick: () => {
              store.toggleScript(s.id);
              renderList();
              onChange?.();
            },
          }, [s.enabled ? '已启用' : '已停用']),
          el('button', {
            class: 'btn btn--sm',
            onclick: () => {
              editingId = s.id;
              nameInput.value = s.name;
              codeInput.value = s.code;
              validate();
            },
          }, ['编辑']),
          el('button', {
            class: 'btn btn--sm',
            onclick: () => {
              store.removeScript(s.id);
              if (editingId === s.id) {
                editingId = '';
                nameInput.value = '';
                codeInput.value = '';
              }
              renderList();
              validate();
              onChange?.();
              toast('脚本已删除', 'ok');
            },
          }, ['删除']),
        ]),
      );
    }
  }

  codeInput.addEventListener('input', validate);

  const saveBtn = el('button', {
    class: 'btn btn--primary btn--sm',
    onclick: () => {
      const name = nameInput.value.trim() || '自定义指标';
      const code = codeInput.value;
      const parsed = parseTscript(code);
      if (parsed.errors.length) {
        toast(`脚本有 ${parsed.errors.length} 处语法错误，请先修正`, 'warn');
        validate();
        return;
      }
      if (!tscriptOutputNames(code).length) {
        toast('脚本没有任何输出语句，画不出线', 'warn');
        return;
      }
      store.saveScript({ id: editingId || undefined, name, code, enabled: true });
      editingId = '';
      nameInput.value = '';
      codeInput.value = '';
      renderList();
      validate();
      onChange?.();
      toast(`「${name}」已保存并画到图上`, 'ok');
    },
  }, ['保存并上图']);

  const newBtn = el('button', {
    class: 'btn btn--sm',
    onclick: () => {
      editingId = '';
      nameInput.value = '';
      codeInput.value = 'MA5: MA(CLOSE,5);\nMA20: MA(CLOSE,20);\n';
      validate();
    },
  }, ['新建脚本']);

  const panel = el('div', { class: 'modal__panel', style: { width: 'min(880px, 94vw)' } }, [
    el('h3', { class: 'modal__title' }, ['脚本指标（TScript）']),
    el('div', { class: 'page__sub', style: { marginBottom: '8px' } }, [
      '启用后的脚本会画到所有 K 线图上：默认画在主图，脚本里用「// @pane: sub」开头的语句画在副图。',
    ]),
    listHost,
    el('div', { class: 'row', style: { marginTop: '10px' } }, [
      el('b', {}, ['脚本代码']),
      newBtn,
      el('span', { style: { flex: '1' } }),
      saveBtn,
    ]),
    el('div', { style: { marginTop: '6px' } }, [nameInput]),
    el('div', { style: { marginTop: '6px' } }, [codeInput]),
    checkBox,
    el('details', { style: { marginTop: '8px' } }, [
      el('summary', { class: 'page__sub' }, ['语法速查']),
      el('div', { class: 'page__sub', style: { marginTop: '4px', lineHeight: '1.7' } }, [
        '变量：CLOSE / OPEN / HIGH / LOW / VOL / AMOUNT / LC（昨收）',
        el('br'),
        '函数：MA EMA SMA REF HHV LLV STD SUM ABS SQRT LOG POW MAX MIN ROUND CROSS IF COUNT EVERY EXIST BARSLAST CONST',
        el('br'),
        '逻辑：AND / OR / NOT（也可写成 A>1 AND B>1）',
        el('br'),
        '副图：单独一行写「// @pane: sub」，其后的语句画到副图',
      ]),
    ]),
    el('div', { style: { marginTop: '12px', textAlign: 'right' } }, [
      el('button', { class: 'btn btn--sm', onclick: () => modal.remove() }, ['关闭']),
    ]),
  ]);

  modal.append(panel);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.remove();
  });
  document.body.append(modal);
  renderList();
  validate();
}
