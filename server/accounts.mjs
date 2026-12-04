/**
 * 糖葫芦 Web 版 · 账户持久化
 * ------------------------------------------------------------------
 * 会员档位与云端数据（自选 / 笔记 / 提醒）落盘到 server/.cache/accounts.json。
 *
 * 为什么要落盘：原实现把会话全放在内存里，服务端一重启，
 * 登录态与会员档位全部清空，测试会员门控时每轮都要重新登录 + 重新订阅。
 * 落盘之后，重启仍能用同一个手机号直接拿回原档位，便于反复测试。
 *
 * 注意：本项目不接入真实支付，档位只是本地模拟状态，落盘文件请勿当真。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(ROOT, 'server', '.cache', 'accounts.json');

/** phone -> { user, data } */
let store = null;

function load() {
  if (store) return store;
  try {
    const raw = fs.readFileSync(FILE, 'utf8');
    const parsed = JSON.parse(raw);
    store = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    store = {};
  }
  return store;
}

/** 原子落盘：先写临时文件再改名，避免半截文件把账号写坏 */
function flush() {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const tmp = `${FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
    fs.renameSync(tmp, FILE);
  } catch {
    /* 落盘失败不阻断主流程：内存态仍然可用，只是重启后不保留 */
  }
}

/** 读取账号（不存在返回 null） */
export function readAccount(phone) {
  const hit = load()[String(phone)];
  if (!hit) return null;
  const data = new Map();
  for (const [k, v] of Object.entries(hit.data ?? {})) data.set(k, v);
  return { user: { ...hit.user }, data };
}

/** 覆盖保存账号（会员字段与云端数据一起存） */
export function writeAccount(phone, user, data, token) {
  const db = load();
  const entries = data instanceof Map ? [...data.entries()] : Object.entries(data ?? {});
  const prev = db[String(phone)] ?? {};
  const next = { user: { ...user }, data: Object.fromEntries(entries) };
  // token 一起落盘：服务重启后浏览器手里的 token 仍然有效，
  // 否则「会员档位已落盘」这句话对用户是假的 —— 档位在，登录态没了，等于被登出。
  if (token) next.token = token;
  else if (prev.token) next.token = prev.token;
  db[String(phone)] = next;
  flush();
  return readAccount(phone);
}

/**
 * 按 token 找回账号（服务重启后重建会话用）。
 * 返回 { phone, user, data } 或 null。
 */
/**
 * 退出登录：清除落盘 token，避免服务重启后用旧 token 重建会话。
 * @param {string} token 待失效的会话令牌
 */
export function clearToken(token) {
  if (!token) return;
  const db = load();
  let changed = false;
  for (const hit of Object.values(db)) {
    if (hit?.token === token) { delete hit.token; changed = true; }
  }
  if (changed) flush();
}

/** 按 token 找回账号（服务重启后重建会话用）。 */
export function readAccountByToken(token) {
  if (!token) return null;
  const db = load();
  for (const [phone, hit] of Object.entries(db)) {
    if (hit?.token && hit.token === token) {
      const data = new Map();
      for (const [k, v] of Object.entries(hit.data ?? {})) data.set(k, v);
      return { phone, user: { ...hit.user }, data };
    }
  }
  return null;
}

/** 只更新会员字段，避免整份数据互相覆写 */
export function patchUser(phone, patch) {
  const db = load();
  const hit = db[String(phone)];
  if (!hit) return null;
  hit.user = { ...(hit.user ?? {}), ...patch };
  flush();
  return { ...hit.user };
}

/** 已持久化的账号数量（自检与调试用） */
export function count() {
  return Object.keys(load()).length;
}
