import type { TelemetryReplyDto } from '../types/types'

/**
 * 模块 3 · 性能报告 Mock 公共工具（2026-12-15）：
 * 确定性伪随机（FNV-1a 哈希播种 + mulberry32）——同参数同结果，刷新页面演示数据不漂移；
 * 14 位 wire（yyyyMMddHHmmss）⇄ 毫秒换算；壳 ok/fail 与 srvHangConfigMock 同口径。
 * 不注册任何 handler；消费方 = 三个 perfReport mock 文件 + 模块 2 告警展示 / Dashboard 三份 mock（2026-12-24）。
 */

/** 耗时出站（Mock 扮演后端说 wire）：后端出参耗时一律回**毫秒**、前端换算成秒（后端 2026-12-11
 *  用户定稿，2026-12-23 真实后端实测；产品文档写「秒」为滞后）。Mock 内部仍按秒生成（数值直观），
 *  出站把 keys 指明的耗时字段 ×1000，costBreakDown[].summary 同步；比率 / 计数字段不动 */
export function secToMs<T extends object>(row: T, keys: readonly string[]): T {
  const out = { ...row } as Record<string, unknown>
  for (const k of keys) {
    const v = out[k]
    if (typeof v === 'number') out[k] = v * 1000
  }
  if (Array.isArray(out.costBreakDown)) {
    out.costBreakDown = (out.costBreakDown as { summary: number }[]).map((b) => ({ ...b, summary: b.summary * 1000 }))
  }
  return out as T
}

export const ok = <T>(data: T): TelemetryReplyDto<T> => ({ code: 'OK', success: true, errMsg: '', data, txId: '' })
export const fail = (errMsg: string): TelemetryReplyDto<null> => ({ code: 'FAIL', success: false, errMsg, data: null, txId: '' })

/** 字符串 → 32 位无符号哈希（播种用） */
export function hashSeed(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** mulberry32：seed → [0,1) 序列，确定性 */
export function mulberry32(seed: number): () => number {
  let a = seed | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 按 key 取稳定随机源 */
export function seededRand(key: string): () => number {
  return mulberry32(hashSeed(key))
}

/** 保留 n 位小数 */
export function round(v: number, n = 1): number {
  const p = 10 ** n
  return Math.round(v * p) / p
}

/** 从非空数组按随机源取一项（noUncheckedIndexedAccess 下的兜底收口；越界回落末项） */
export function pick<T>(arr: readonly T[], rand: () => number): T {
  const i = Math.min(arr.length - 1, Math.max(0, Math.floor(rand() * arr.length)))
  return arr[i] ?? arr[arr.length - 1] ?? (undefined as T)
}

/** yyyyMMddHHmmss → epoch 毫秒（本地时区，与前端 FvTimer 分钟串同域） */
export function wireToMs(w: string): number {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(w ?? '')
  if (!m) return NaN
  // 正则五组必命中，?? 兜底仅喂 noUncheckedIndexedAccess
  return new Date(Number(m[1] ?? 0), Number(m[2] ?? 1) - 1, Number(m[3] ?? 1), Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0)).getTime()
}

const p2 = (n: number) => String(n).padStart(2, '0')

/** epoch 毫秒 → yyyyMMddHHmmss */
export function msToWire(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`
}

/** epoch 毫秒 → yyyyMMdd */
export function msToWireDate(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}`
}

/** 游标编解码：Mock 扮演后端把 offset 序列化成不透明串（前端原样回传、不解析） */
export function encodeCursor(offset: number): string {
  return offset > 0 ? btoa(`fv-cursor:${offset}`).replace(/=+$/, '') : ''
}
export function decodeCursor(c: unknown): number {
  const s = String(c ?? '')
  if (!s) return 0
  try {
    return Number(atob(s).split(':')[1]) || 0
  } catch {
    return 0
  }
}
