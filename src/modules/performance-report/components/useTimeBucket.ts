import dayjs from 'dayjs'

/**
 * 时间分桶引擎（doc 03 §3.2/§3.3 前端职责定稿，03/04/05 三页共用）：
 * 后端只给秒级稀疏点 {time, count}，前端负责——
 * ① interval 按「当前屏幕容纳的可见时间跨度」自动选档（1/2/5×10ⁿ 秒阶梯，不写死档位序列）；
 * ② 分桶求和 + 空桶补 0（横轴时间连续）；
 * ③ 缩放历史栈：框选放大记一级、逐级回退、一键重置（每图独立实例）。
 * 纯函数 + 无框架状态对象，图表库无关——P4/P5 直接复用。
 * 性能约束：点按稀疏数组单遍扫归桶（30 天窗口可达数万点），不做全区间秒序列物化。
 */

export interface BucketPoint {
  /** epoch 毫秒（秒对齐） */
  t: number
  v: number
}

/** 粒度阶梯（毫秒）：1s → 1d（30 天窗口顶档 = 1 天，桶数上限内） */
const LADDER_MS = [
  1_000, 2_000, 5_000, 10_000, 15_000, 30_000, 60_000, 2 * 60_000, 5 * 60_000, 10 * 60_000,
  15 * 60_000, 30 * 60_000, 60 * 60_000, 2 * 3_600_000, 3 * 3_600_000, 6 * 3_600_000,
  12 * 3_600_000, 24 * 3_600_000,
]

export interface BucketResult {
  /** 首桶左缘（ms，interval 对齐） */
  start: number
  intervalMs: number
  /** 各桶计数（升序，长度 = n） */
  values: number[]
}

/** 可见跨度 + 目标桶数 → 阶梯选档（取使桶数 ≤ 目标的最细档；下限 1s、上限末档） */
export function autoInterval(spanMs: number, targetBuckets: number): number {
  const target = Math.max(4, Math.min(240, targetBuckets))
  for (const it of LADDER_MS) {
    if (spanMs / it <= target) return it
  }
  return LADDER_MS[LADDER_MS.length - 1]!
}

/**
 * 对升序稀疏点在 [rs, re) 上按 interval 归桶（空桶补 0）。
 * 首桶左缘向下对齐 interval，保证缩放前后同档对齐、柱不游走。
 */
export function bucketize(points: BucketPoint[], rs: number, re: number, intervalMs: number): BucketResult {
  const start = Math.floor(rs / intervalMs) * intervalMs
  const n = Math.max(1, Math.ceil((re - start) / intervalMs))
  const values = Array.from<number>({ length: n }).fill(0)
  for (const p of points) {
    if (p.t < start) continue
    if (p.t >= start + n * intervalMs) break // 升序：越过右缘即停
    const idx = Math.floor((p.t - start) / intervalMs)
    if (idx >= 0 && idx < n) values[idx] = (values[idx] ?? 0) + p.v
  }
  return { start, intervalMs, values }
}

/** 轴刻度/tooltip 时刻文案：随粒度自适应精度（秒级图显时分秒，日内显时分，跨天带月日） */
export function tickFormat(intervalMs: number, spanMs: number): string {
  if (intervalMs < 60_000) return spanMs > 86_400_000 ? 'MM-DD HH:mm:ss' : 'HH:mm:ss'
  if (spanMs > 3 * 86_400_000) return 'MM-DD HH:mm'
  return 'HH:mm'
}

/** 缩放状态机（每图一实例）：可见窗 view + 放大层级栈 history + 外扩余量 renderRange */
export interface ZoomView {
  start: number
  end: number
}

export class ZoomState {
  /** 全量范围（查询窗口） */
  readonly full: ZoomView
  /** 当前可见窗（= dataZoom 窗口，粒度按它算） */
  view: ZoomView
  /** 放大层级栈：每次框选/拖动记一级 */
  private history: ZoomView[] = []

  constructor(full: ZoomView) {
    this.full = { ...full }
    this.view = { ...full }
  }

  get canZoomOut(): boolean {
    return this.history.length > 0
  }

  /** 用户交互（框选/拖动）产生的新窗：记栈并生效（与当前窗几乎一致时忽略——防程序化回环） */
  applyUserView(next: ZoomView): void {
    const tol = Math.max(1, (this.view.end - this.view.start) * 0.005)
    if (Math.abs(next.start - this.view.start) < tol && Math.abs(next.end - this.view.end) < tol) return
    this.history.push({ ...this.view })
    this.view = { start: Math.max(this.full.start, next.start), end: Math.min(this.full.end, next.end) }
  }

  /** 逐级回退：返回上一可见窗 */
  zoomOut(): void {
    const prev = this.history.pop()
    if (prev) this.view = prev
  }

  /** 一键重置回全览 */
  reset(): void {
    this.history = []
    this.view = { ...this.full }
  }

  /**
   * 本次渲染的数据范围 = view + 两侧外扩余量（供 dataZoom inside 横向拖动有处可拖）；
   * 已是全览时不外扩（没有更多可看）。
   */
  renderRange(padRatio = 0.3): ZoomView {
    const span = this.view.end - this.view.start
    if (span >= this.full.end - this.full.start) return { ...this.full }
    const pad = span * padRatio
    return {
      start: Math.max(this.full.start, this.view.start - pad),
      end: Math.min(this.full.end, this.view.end + pad),
    }
  }
}

/** 14 位 wire → epoch 毫秒（本地时区，与 toApiTime14 出站互逆） */
export function wire14ToMs(w: string): number {
  const d = dayjs(w, 'YYYYMMDDHHmmss', true)
  return d.isValid() ? d.valueOf() : NaN
}
