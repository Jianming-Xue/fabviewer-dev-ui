import dayjs from 'dayjs'
import type { EChartsCoreOption } from 'echarts/core'

import { cssVar, type EChartsInstance } from '../utils/echarts'

/**
 * 请求数折线图控制器（模块私有，2026-12-24；模块2 · 07 监控 Dashboard B 区「FAB / LIST Loading」）：
 * 把后端的秒级稀疏点画成「每个 Host IP 一条折线」的 30 分钟时序图，并实现文档 §3.4 的横轴缩放——
 * 框选放大 + 粒度自适应 + 横向滚动 + 逐级回退 / 一键重置。
 * 与 performance-report 的时序图是同一类东西，但按用户定稿各自实现（那份的窗口在构造期写死；
 * 这份的窗口随轮询滑动，序列与窗口都改成本次渲染时才读取）。
 * - 数据 / 窗口经 source 回调**每次 render 现取**：轮询每 20s 推进窗口，调用方只管换数据再 render；
 * - 粒度按「可见窗」自适应（1s → 5min 阶梯），分桶求和 + 空桶补 0（横轴时间连续）；
 * - `setInteractive(false)`（轮询中）：框选失效、视图恒等于全量窗口、不出滚动条；
 *   `setInteractive(true)`（停轮询）：窗口冻结，可框选 / 平移 / 回退 / 重置，只缩放已加载的数据、不接历史；
 * - option 整帧重建经回调交消费方（notMerge 全量替换），dataZoom 窗口由 option 内 startValue/endValue
 *   显式携带——无 dispatchAction 依赖、无事件回环。
 * ECharts 实例的生命周期（init / resize / dispose / 主题跟随）归 DashboardChartPanel，本控制器只管 option 与交互。
 */

/** 一个秒级时序点：t = epoch 毫秒（秒对齐），v = 该秒请求数 */
export interface LoadPoint {
  t: number
  v: number
}

/** 一条折线（key = Host IP）；points 升序稀疏 */
export interface LoadingSeries {
  key: string
  points: LoadPoint[]
}

export interface TimeWindow {
  start: number
  end: number
}

/** 粒度阶梯（毫秒）：30 分钟窗口下实际落在 10s ~ 5min 几档 */
const LADDER_MS = [1_000, 2_000, 5_000, 10_000, 15_000, 30_000, 60_000, 2 * 60_000, 3 * 60_000, 5 * 60_000]

/** 可见跨度 + 目标桶数 → 阶梯选档（取使桶数 ≤ 目标的最细档；到顶用末档） */
export function autoInterval(spanMs: number, targetBuckets: number): number {
  const target = Math.max(4, Math.min(240, targetBuckets))
  for (const it of LADDER_MS) {
    if (spanMs / it <= target) return it
  }
  return LADDER_MS[LADDER_MS.length - 1]!
}

/** 对升序稀疏点在 [startMs, endMs) 上按 interval 归桶求和；窗口外与没请求的桶都是 0（缺秒补 0） */
export function bucketize(points: LoadPoint[], startMs: number, endMs: number, intervalMs: number): number[] {
  const n = Math.max(1, Math.ceil((endMs - startMs) / intervalMs))
  const values = Array.from<number>({ length: n }).fill(0)
  for (const p of points) {
    if (p.t < startMs) continue
    if (p.t >= startMs + n * intervalMs) break // 升序：越过右缘即停
    const idx = Math.floor((p.t - startMs) / intervalMs)
    if (idx >= 0 && idx < n) values[idx] = (values[idx] ?? 0) + p.v
  }
  return values
}

/** 轴刻度文案：随粒度自适应精度（性能报告时序图同款口径）——分钟及以上粒度显时分（14:45），
 *  秒级粒度显时分秒（14:48:30）；tooltip 表头恒显时分秒（桶粒度是秒级，分钟文案分不清是哪个桶） */
export function tickFormat(intervalMs: number): string {
  return intervalMs < 60_000 ? 'HH:mm:ss' : 'HH:mm'
}

const TOOLTIP_TIME_FORMAT = 'HH:mm:ss'

/** 横轴刻度步长候选（毫秒）：都是「整」的时间步长（对齐到 epoch 整倍，即整分 / 整秒） */
const TICK_LADDER_MS = [1_000, 2_000, 5_000, 10_000, 15_000, 30_000, 60_000, 2 * 60_000, 3 * 60_000, 5 * 60_000, 10 * 60_000, 15 * 60_000, 30 * 60_000]

/** 单个刻度标签的横向占位预算（px）：时分秒 ≈ 52px 文字 + 间隙；时分 ≈ 33px + 间隙 */
const TICK_LABEL_PX = (stepMs: number): number => (stepMs < 60_000 ? 64 : 48)

/** 刻度步长：阶梯里「标签在轴宽内放得下」的最细一档 */
export function tickStep(visibleSpanMs: number, axisPx: number): number {
  const span = Math.max(1, visibleSpanMs)
  let step = TICK_LADDER_MS[TICK_LADDER_MS.length - 1]!
  for (const s of TICK_LADDER_MS) {
    step = s
    if (Math.ceil(span / s) * TICK_LABEL_PX(s) <= axisPx) break
  }
  return step
}

/** 轴刻度时刻（毫秒）：按步长从整步长对齐起算，可见刻度恒等距。
 *  ECharts 时间轴的自动刻度不看标签宽度——框选放大到十来分钟时每分钟一个刻度，时分秒文案叠字
 *  （2026-12-24 实机截图抓出）；hideOverlap 是逐个隐、间距忽密忽疏，故改为显式给刻度（axisLabel.customValues）。
 *  步长按**可见窗**跨度选、刻度铺满整个渲染范围：放大后带滚动条时 ECharts 把轴范围收成可见窗
 *  （customValues 只保留落在轴范围内的），按「可见窗 + 两侧余量」选步长会偏粗 */
export function tickValues(startMs: number, endMs: number, visibleSpanMs: number, axisPx: number): number[] {
  const step = tickStep(visibleSpanMs, axisPx)
  const out: number[] = []
  for (let t = Math.ceil(startMs / step) * step; t <= endMs; t += step) out.push(t)
  return out
}

/** 绘图区左右留白（y 轴标签 / 右缘） */
const GRID_LEFT = 48
const GRID_RIGHT = 16

/** 14 位 wire（yyyyMMddHHmmss）→ epoch 毫秒（本地时区，与出站 wire 互逆）；非法串回 NaN */
export function wire14ToMs(w: string): number {
  const d = dayjs(w, 'YYYYMMDDHHmmss', true)
  return d.isValid() ? d.valueOf() : NaN
}

/** 缩放状态机（每图一实例）：全量窗口 full（轮询中随窗口滑动）+ 可见窗 view + 放大层级栈 */
export class ZoomState {
  full: TimeWindow
  view: TimeWindow
  private history: TimeWindow[] = []

  constructor(full: TimeWindow) {
    this.full = { ...full }
    this.view = { ...full }
  }

  get canZoomOut(): boolean {
    return this.history.length > 0
  }

  /** 全量窗口更新（轮询滑动 / 停轮询时冻结）：没放大过时可见窗跟随全量 */
  setFull(next: TimeWindow): void {
    this.full = { ...next }
    if (!this.history.length) this.view = { ...next }
  }

  /** 用户交互（框选 / 拖动）产生的新窗：记栈并生效（与当前窗几乎一致时忽略——防程序化回环） */
  applyUserView(next: TimeWindow): void {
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

  /** 一键重置回全览（清空层级栈） */
  reset(): void {
    this.history = []
    this.view = { ...this.full }
  }

  /** 本次渲染的数据范围 = 可见窗 + 两侧外扩余量（放大后横向滚动有处可拖）；全览时不外扩 */
  renderRange(padRatio = 0.3): TimeWindow {
    const span = this.view.end - this.view.start
    if (span >= this.full.end - this.full.start) return { ...this.full }
    const pad = span * padRatio
    return {
      start: Math.max(this.full.start, this.view.start - pad),
      end: Math.min(this.full.end, this.view.end + pad),
    }
  }
}

/** 图表的数据来源：序列与窗口每次渲染现取（轮询推进窗口时无须重建控制器） */
export interface LoadingChartSource {
  series: () => LoadingSeries[]
  window: () => TimeWindow
}

export interface LoadingChartCallbacks {
  /** 整帧 option 产出（消费方塞给 DashboardChartPanel 的 option prop） */
  onOption(option: EChartsCoreOption): void
  /** 交互态变化（回退钮可用性） */
  onState(state: { canZoomOut: boolean }): void
}

export interface LoadingChartController {
  bind(inst: EChartsInstance, hostEl: HTMLElement): void
  unbind(): void
  render(): void
  zoomOut(): void
  resetZoom(): void
  /** 轮询中 false = 禁缩放、视图恒等于全量窗口；停轮询 true = 可缩放（切回 false 时清空缩放层级） */
  setInteractive(on: boolean): void
}

/** 序列配色：前三条取设计令牌（主题色 / 信息蓝 / 警告橙），第 4 条起走兜底盘
 *  （Host IP 通常只有 3~5 台，很少用到）；令牌缺失时的兜底值与浅色主题同值 */
const TOKEN_KEYS = ['--vui-primary', '--vui-info', '--vui-warning']
const TOKEN_FALLBACK = ['#2f7d5a', '#1677ff', '#ed9a30']
const EXTRA_PALETTE = ['#8a5ac2', '#c43b6e', '#2f9dc4', '#c4b13b', '#5a6ac4', '#3bc4a0', '#b45a3b', '#7a7a8c']

export function createLoadingChart(source: LoadingChartSource, cb: LoadingChartCallbacks): LoadingChartController {
  const zoom = new ZoomState(source.window())
  let inst: EChartsInstance | undefined
  let hostEl: HTMLElement | undefined
  let lastRange: TimeWindow = { ...zoom.view }
  let interactive = false
  // 框选拖拽态
  let brushing = false
  let brushX0 = 0
  let overlay: HTMLDivElement | undefined

  /** 序列配色：前三条取设计令牌（主题色 / 信息蓝 / 警告橙），其余走兜底盘 */
  function colorOf(i: number): string {
    if (i < 3) return cssVar(TOKEN_KEYS[i]!, TOKEN_FALLBACK[i]!)
    return EXTRA_PALETTE[(i - 3) % EXTRA_PALETTE.length]!
  }

  function targetBuckets(): number {
    const w = hostEl?.clientWidth ?? 600
    return Math.max(24, Math.min(120, Math.floor(w / 8)))
  }

  function buildOption(viewSpan: number, range: TimeWindow, hasSlider: boolean): EChartsCoreOption {
    const series = source.series()
    const interval = autoInterval(viewSpan, targetBuckets())
    // 首桶左缘向下对齐 interval：窗口滑动 / 缩放前后同档对齐、线不游走
    const axisStart = Math.floor(range.start / interval) * interval
    const axisEnd = axisStart + Math.max(1, Math.ceil((range.end - axisStart) / interval)) * interval
    const fmt = tickFormat(interval)
    // 轴宽（px）：刻度步长按它选，保证标签放得下
    const axisPx = Math.max(120, (hostEl?.clientWidth ?? 600) - GRID_LEFT - GRID_RIGHT)
    const textSec = cssVar('--vui-text-secondary', '#6a6a6a')
    const line = cssVar('--vui-border', '#e0e0e0')
    const split = cssVar('--vui-split', '#eee')
    const primary = cssVar('--vui-primary', '#2f7d5a')
    const hasLegend = series.length > 1

    const seriesList = series.map((s, i) => {
      const values = bucketize(s.points, axisStart, axisEnd, interval)
      return {
        name: s.key,
        type: 'line',
        showSymbol: false,
        lineStyle: { width: 1.5 },
        emphasis: { focus: 'series' },
        itemStyle: { color: colorOf(i) },
        data: values.map((v, idx) => [axisStart + idx * interval, v]),
      }
    })

    return {
      animation: false,
      grid: { left: GRID_LEFT, right: GRID_RIGHT, top: hasLegend ? 30 : 12, bottom: hasSlider ? 40 : 28 },
      legend: hasLegend
        ? {
            type: 'scroll',
            top: 2,
            left: 48,
            right: 16,
            icon: 'roundRect',
            itemWidth: 12,
            itemHeight: 8,
            textStyle: { color: textSec, fontSize: 12 },
            pageIconColor: textSec,
            pageTextStyle: { color: textSec },
          }
        : undefined,
      tooltip: {
        trigger: 'axis',
        confine: true,
        backgroundColor: cssVar('--vui-tooltip-bg', '#5a5a5a'),
        borderWidth: 0,
        textStyle: { color: '#ffffff', fontSize: 12 },
        axisPointer: { type: 'line' },
        formatter: (params: unknown) => {
          const ps = (Array.isArray(params) ? params : [params]) as {
            value?: [number, number]
            marker?: string
            seriesName?: string
          }[]
          const t0 = ps[0]?.value?.[0]
          if (t0 == null) return ''
          const head = dayjs(t0).format(TOOLTIP_TIME_FORMAT)
          const rows = ps.map((p) => `${p.marker ?? ''}${p.seriesName ?? ''}：${p.value?.[1] ?? 0}`)
          return [head, ...rows].join('<br/>')
        },
      },
      xAxis: {
        type: 'time',
        min: axisStart,
        max: axisEnd,
        axisLine: { lineStyle: { color: line } },
        axisTick: { show: false },
        // 刻度显式给（等距、按轴宽选步长，见 tickValues）；hideOverlap 兜底（字体度量与预算有出入时不叠字）
        axisLabel: {
          color: textSec,
          fontSize: 11,
          hideOverlap: true,
          customValues: tickValues(axisStart, axisEnd, viewSpan, axisPx),
          formatter: (v: number) => dayjs(v).format(fmt),
        },
        splitLine: { show: false },
      },
      yAxis: {
        type: 'value',
        minInterval: 1,
        axisLabel: { color: textSec, fontSize: 11 },
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { lineStyle: { color: split } },
      },
      series: seriesList,
      // 横向滚动条：只平移不缩窗（缩窗 = 框选），仅停轮询且放大后出现
      dataZoom: hasSlider
        ? [
            {
              type: 'slider',
              xAxisIndex: 0,
              filterMode: 'none',
              zoomLock: true,
              brushSelect: false,
              showDetail: false,
              startValue: zoom.view.start,
              endValue: zoom.view.end,
              height: 14,
              bottom: 4,
              borderColor: line,
              fillerColor: `color-mix(in srgb, ${primary} 12%, transparent)`,
              handleStyle: { color: primary, opacity: 0.85 },
              moveHandleStyle: { color: primary, opacity: 0.45 },
              dataBackground: { lineStyle: { color: split }, areaStyle: { color: split } },
              selectedDataBackground: { lineStyle: { color: primary }, areaStyle: { color: primary } },
            },
          ]
        : undefined,
    }
  }

  function render(): void {
    if (!inst) return
    zoom.setFull(source.window())
    const viewSpan = zoom.view.end - zoom.view.start
    const range = zoom.renderRange(0.3)
    const hasSlider = interactive && range.end - range.start > viewSpan + 1
    lastRange = { ...range }
    cb.onOption(buildOption(viewSpan, range, hasSlider))
    cb.onState({ canZoomOut: interactive && zoom.canZoomOut })
  }

  /* ===== dataZoom（滚动条拖动）→ 可见窗跟随 + 粒度重算 ===== */
  function onDataZoom(params: unknown): void {
    const p = (params ?? {}) as { start?: number; end?: number }
    if (p.start == null || p.end == null) return
    const span = lastRange.end - lastRange.start
    if (!(span > 0)) return
    const s = lastRange.start + (p.start / 100) * span
    const e = lastRange.start + (p.end / 100) * span
    zoom.applyUserView({ start: Math.round(s), end: Math.round(e) })
    render()
  }

  /* ===== 框选放大（host DOM 原生鼠标事件自绘选框） =====
     不走 zrender 事件层——真实鼠标 / CDP 合成事件同走 DOM 监听，测试与用户行为一致。 */
  function clearOverlay(): void {
    overlay?.remove()
    overlay = undefined
  }

  function localX(e: MouseEvent): number {
    const rect = (hostEl as HTMLElement).getBoundingClientRect()
    return e.clientX - rect.left
  }

  function onDown(e: MouseEvent): void {
    if (!inst || !hostEl || !interactive) return
    if (e.button !== 0) return // 左键才框选
    const x = localX(e)
    if (!inst.containPixel({ gridIndex: 0 }, [x, e.clientY - hostEl.getBoundingClientRect().top])) return
    brushing = true
    brushX0 = x
    const primary = cssVar('--vui-primary', '#2f7d5a')
    overlay = document.createElement('div')
    overlay.style.cssText =
      `position:absolute;top:0;bottom:0;pointer-events:none;border:1px solid ${primary};` +
      `background:color-mix(in srgb, ${primary} 14%, transparent);`
    if (getComputedStyle(hostEl).position !== 'relative' && getComputedStyle(hostEl).position !== 'absolute') {
      hostEl.style.position = 'relative'
    }
    hostEl.append(overlay)
  }

  function onMove(e: MouseEvent): void {
    if (!brushing || !overlay) return
    const x = localX(e)
    overlay.style.left = `${Math.min(brushX0, x)}px`
    overlay.style.width = `${Math.abs(x - brushX0)}px`
  }

  function onUp(e: MouseEvent): void {
    if (!brushing) return
    brushing = false
    const x1 = localX(e)
    clearOverlay()
    if (!inst || Math.abs(x1 - brushX0) < 10) return // 太窄视误触
    // grid finder → [xValue, yValue]（xAxisIndex finder 返回单值，两种形态都兜）
    const toValue = (px: number): number | undefined => {
      const v = inst?.convertFromPixel({ gridIndex: 0 }, [px, 0])
      const n = Array.isArray(v) ? v[0] : v
      return typeof n === 'number' ? n : undefined
    }
    const v0 = toValue(Math.min(brushX0, x1))
    const v1 = toValue(Math.max(brushX0, x1))
    if (v0 == null || v1 == null || v1 <= v0) return
    zoom.applyUserView({ start: Math.round(v0), end: Math.round(v1) })
    render()
  }

  function onLeave(): void {
    if (!brushing) return
    brushing = false
    clearOverlay()
  }

  return {
    bind(i, el) {
      inst = i
      hostEl = el
      i.on('dataZoom', onDataZoom)
      el.addEventListener('mousedown', onDown)
      el.addEventListener('mousemove', onMove)
      el.addEventListener('mouseup', onUp)
      el.addEventListener('mouseleave', onLeave)
      render()
    },
    unbind() {
      if (!inst) return
      inst.off('dataZoom', onDataZoom)
      const el = hostEl
      if (el) {
        el.removeEventListener('mousedown', onDown)
        el.removeEventListener('mousemove', onMove)
        el.removeEventListener('mouseup', onUp)
        el.removeEventListener('mouseleave', onLeave)
      }
      clearOverlay()
      brushing = false
      inst = undefined
      hostEl = undefined
    },
    render,
    zoomOut() {
      zoom.zoomOut()
      render()
    },
    resetZoom() {
      zoom.reset()
      render()
    },
    setInteractive(on) {
      interactive = on
      if (!on) zoom.reset()
    },
  }
}
