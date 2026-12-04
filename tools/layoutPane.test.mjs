/**
 * 布局窗格树操作单测
 * ------------------------------------------------------------------
 * 覆盖 removePane 的按 id 删除、兄弟子树提升、不可变性与边界场景。
 * 背景：原实现忽略 id，删除任意窗格都会塌缩到第一格（E2E 只断言数量减少，漏检）。
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';

/**
 * 载入 TS 模块为 CJS；外部依赖被 mock 为空对象，removePane 不依赖它们。
 * @param {string} relPath 相对本文件的模块路径
 * @returns {object} 模块导出
 */
function loadTs(relPath) {
  const src = readFileSync(new URL(relPath, import.meta.url), 'utf8');
  const { code } = transformSync(src, { loader: 'ts', format: 'cjs', target: 'node18' });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', code)(mod, mod.exports, () => ({}));
  return mod.exports;
}

const { removePane, collectPanes } = loadTs('../src/layout/panes.ts');

/** 构造叶子窗格 */
function pane(id) {
  return { k: 'pane', componentKey: 'chart', args: null, id };
}

/** 构造分裂节点 */
function split(id, first, second) {
  return { k: 'split', axis: 'horizontal', first, second, id, ratio: 0.5 };
}

test('removePane：两叶子删除第一个，保留第二个', () => {
  const tree = split('s1', pane('A'), pane('B'));
  assert.deepEqual(removePane(tree, 'A'), pane('B'));
});

test('removePane：两叶子删除第二个，保留第一个', () => {
  const tree = split('s1', pane('A'), pane('B'));
  assert.deepEqual(removePane(tree, 'B'), pane('A'));
});

test('removePane：三叶子删除中间，左右提升并保留分裂节点', () => {
  const tree = split('s2', split('s1', pane('A'), pane('B')), pane('C'));
  const next = removePane(tree, 'B');
  assert.deepEqual(next, split('s2', pane('A'), pane('C')));
  assert.deepEqual(collectPanes(next).map((p) => p.id), ['A', 'C']);
});

test('removePane：删除左侧子树的叶子不影响右侧', () => {
  const tree = split('s3', pane('A'), split('s2', pane('B'), pane('C')));
  const next = removePane(tree, 'B');
  assert.deepEqual(collectPanes(next).map((p) => p.id), ['A', 'C']);
});

test('removePane：目标 id 不存在时原样返回', () => {
  const tree = split('s1', pane('A'), pane('B'));
  assert.deepEqual(removePane(tree, 'Z'), tree);
});

test('removePane：唯一窗格不允许删空', () => {
  const only = pane('A');
  assert.deepEqual(removePane(only, 'A'), only);
});

test('removePane：不修改原树（不可变）', () => {
  const tree = split('s2', split('s1', pane('A'), pane('B')), pane('C'));
  const snapshot = JSON.stringify(tree);
  removePane(tree, 'B');
  assert.equal(JSON.stringify(tree), snapshot);
});
