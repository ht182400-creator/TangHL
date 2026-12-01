/**
 * 糖葫芦 Web 版 · 布局引擎 —— 布局模板持久化
 * ------------------------------------------------------------------
 * 对应原版「保存布局模板」功能：
 *   - 本地：localStorage（key = tanghulu.layouts.v1），离线可用；
 *   - 云端：走 core/api.ts 的 putUserData / getUserData 做账号级同步；
 *     云端不可用（未登录 / 网络失败）时静默降级为本地存储，不打断交互。
 * 本模块不直接依赖 DOM API：没有 localStorage 时（例如 Node 自测）退化为内存存储。
 */

import { getUserData, putUserData } from '../core/api';
import type { LayoutNode } from './tree';

/** 一个布局模板 */
export interface LayoutTemplate {
  id: string;
  name: string;
  /** 布局二叉分割树 */
  tree: LayoutNode;
  createdAt: number;
  updatedAt: number;
}

/** 本地存储 key（同时也是云端同步的 key） */
export const LAYOUT_STORAGE_KEY = 'tanghulu.layouts.v1';

/* ------------------------------------------------------------------ */
/* 存储适配：localStorage → 内存兜底                                     */
/* ------------------------------------------------------------------ */

const memory = new Map<string, string>();

function getStorage(): Storage | null {
  try {
    if (typeof localStorage !== 'undefined' && localStorage) return localStorage;
  } catch {
    /* 某些环境访问 localStorage 会抛异常，忽略 */
  }
  return null;
}

function readRaw(): string | null {
  const st = getStorage();
  if (st) {
    try {
      return st.getItem(LAYOUT_STORAGE_KEY);
    } catch {
      return null;
    }
  }
  return memory.get(LAYOUT_STORAGE_KEY) ?? null;
}

function writeRaw(text: string): void {
  const st = getStorage();
  if (st) {
    try {
      st.setItem(LAYOUT_STORAGE_KEY, text);
      return;
    } catch {
      /* 配额/隐私模式异常时退化为内存存储 */
    }
  }
  memory.set(LAYOUT_STORAGE_KEY, text);
}

/* ------------------------------------------------------------------ */
/* 读写                                                                 */
/* ------------------------------------------------------------------ */

let templateSeq = 0;

function nextTemplateId(): string {
  templateSeq += 1;
  return `tpl-${Date.now().toString(36)}-${templateSeq.toString(36)}`;
}

function isTemplate(x: unknown): x is LayoutTemplate {
  if (!x || typeof x !== 'object') return false;
  const t = x as Partial<LayoutTemplate>;
  return typeof t.id === 'string' && typeof t.name === 'string' && !!t.tree;
}

/** 读取本地全部模板（损坏的数据会被忽略） */
function readAll(): LayoutTemplate[] {
  const raw = readRaw();
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isTemplate);
  } catch {
    return [];
  }
}

/** 写回本地全部模板 */
function writeAll(list: LayoutTemplate[]): void {
  try {
    writeRaw(JSON.stringify(list));
  } catch {
    /* 序列化失败不抛错，模板功能降级为不持久化 */
  }
}

/* ------------------------------------------------------------------ */
/* 存储工厂                                                             */
/* ------------------------------------------------------------------ */

/**
 * 布局模板存储。
 * 返回的对象共享同一份 localStorage 状态，多个实例之间数据一致。
 */
export function templateStore(): {
  list(): LayoutTemplate[];
  get(id: string): LayoutTemplate | undefined;
  save(name: string, tree: LayoutNode): LayoutTemplate;
  remove(id: string): void;
  rename(id: string, name: string): void;
  syncToCloud(): Promise<void>;
  pullFromCloud(): Promise<void>;
} {
  return {
    list(): LayoutTemplate[] {
      return readAll().sort((a, b) => b.updatedAt - a.updatedAt);
    },

    get(id: string): LayoutTemplate | undefined {
      return readAll().find((t) => t.id === id);
    },

    save(name: string, tree: LayoutNode): LayoutTemplate {
      const now = Date.now();
      const tpl: LayoutTemplate = {
        id: nextTemplateId(),
        name: name || '未命名布局',
        tree,
        createdAt: now,
        updatedAt: now,
      };
      const list = readAll();
      list.push(tpl);
      writeAll(list);
      return tpl;
    },

    remove(id: string): void {
      const list = readAll().filter((t) => t.id !== id);
      writeAll(list);
    },

    rename(id: string, name: string): void {
      const list = readAll();
      let touched = false;
      for (const t of list) {
        if (t.id === id) {
          t.name = name || t.name;
          t.updatedAt = Date.now();
          touched = true;
          break;
        }
      }
      if (touched) writeAll(list);
    },

    /** 上传本地模板到云端；失败静默忽略（继续用本地存储） */
    async syncToCloud(): Promise<void> {
      try {
        await putUserData<LayoutTemplate[]>(LAYOUT_STORAGE_KEY, readAll());
      } catch {
        /* 未登录 / 网络失败：静默降级为本地存储 */
      }
    },

    /** 拉取云端模板并与本地合并（同 id 以云端为准）；失败静默忽略 */
    async pullFromCloud(): Promise<void> {
      try {
        const remote = await getUserData<LayoutTemplate[]>(LAYOUT_STORAGE_KEY);
        if (!Array.isArray(remote)) return;
        const clean = remote.filter(isTemplate);
        if (!clean.length) return;
        const local = readAll();
        const merged = new Map<string, LayoutTemplate>();
        for (const t of local) merged.set(t.id, t);
        for (const t of clean) merged.set(t.id, t);
        writeAll(Array.from(merged.values()));
      } catch {
        /* 未登录 / 网络失败：静默降级为本地存储 */
      }
    },
  };
}
