import dayjs from 'dayjs'
import type { EChartsCoreOption } from 'echarts/core'

import { currentLocale } from '@/shared/i18n'

import { cssVar, type EChartsInstance } from '../utils/echarts'
import { autoInterval, bucketize, tickFormat, type BucketPoint, ZoomState, type ZoomView } from './useTimeBucket'

/**
 * 时序图控制器（模块 3 · 性能报告基建，doc 03/04/05 三页共用）：
 * 把 useTimeBucket 引擎接到 ECharts 实例上——
 * - 粒度按「可见窗」自适应（doc §3.3-2），分桶补 0（§3.2）；
 * - 框选放大 = zrender 层自绘选框（按住拖拽，doc §3.3-1；不用 toolbox——常驻交互、无图标入口）；
 * - 横向滚动 = dataZoom slider（zoomLock 只平移不缩窗，doc §3.3-3「放大后出现横向滚动条」），
 *   auto 档仅放大后出现；拖动时可见窗随窗口移动、粒度实时重算；
 *   slider:'always' 档（2026-12-24 TXN 负载页用户定稿）常驻且解锁 zoomLock——
 *   拖两端手柄即调可见窗宽，取代回退/重置钮的缩窗职能；
 * - 逐级回退/一键重置 = ZoomState 栈（doc §3.3-4/5），每图独立实例；
 * - 缩放纯前端零请求（doc §3.3-7）。
 * option 整帧重建经回调交消费方（ChartPanel props.option notMerge 全量替换），
 * dataZoom 窗口由 option 内 startValue/endValue 显式携带——无 dispatchAction 依赖、无事件回环。
 */

/** 序列定义（P3 每 IP 一图一序列；P4 每来源一序列；P5 每 IP 一序列） */
export interface SeriesDef {
  key: string
  /** 升序稀疏点 */
  points: BucketPoint[]
}

export interface SeriesChartCallbacks {
  /** 整帧 option 产出（消费方塞给 ChartPanel 的 option prop，建议 markRaw） */
  onOption(option: EChartsCoreOption): void
  /** 交互态变化（回退钮可用性） */
  onState(state: { canZoomOut: boolean }): void
}

export interface SeriesChartConfig {
  type: 'bar' | 'line'
  /** 粒度下限（doc 05 Scale=分钟时传 60_000——秒级点先聚到分钟档再入桶） */
  minIntervalMs?: number
  /** 序列显示名（图例/tooltip；缺省 = key） */
  seriesName?: (key: string) => string
  /** 序列固定配色（缺省：首序列主色，其余取内置扩展盘——多系列折线区分 IP/来源用） */
  palette?: string[]
  /** 图例水平居中（缺省左对齐铺 grid 宽；2026-12-24 TXN 负载页用户定稿居中） */
  legendCenter?: boolean
  /** 滑轨档（2026-12-24 TXN 负载页用户定稿）：'auto'=仅放大后出现且 zoomLock 只平移（doc 03 原口径）；
   *  'always'=常驻滑轨且解锁 zoomLock——拖两端手柄即调可见窗宽（取代回退/重置钮的缩窗职能） */
  slider?: 'auto' | 'always'
}

export interface SeriesChartController {
  bind(inst: EChartsInstance, el: HTMLElement): void
  unbind(): void
  render(): void
  zoomOut(): void
  resetZoom(): void
  /** 运行时改配置（doc 05：Chart Type 折线↔柱状、Scale 秒↔分钟均纯前端即时切换不重查） */
  setCfg(patch: Partial<Pick<SeriesChartConfig, 'type' | 'minIntervalMs'>>): void
}

/** 扩展配色盘（首色为主色令牌；其余跨主题中性色，多系列可辨即可） */
const FALLBACK_PALETTE = ['#3b82c4', '#c47b3b', '#8a5ac2', '#c43b6e', '#2f9dc4', '#c4b13b', '#5a6ac4', '#3bc4a0', '#b45a3b', '#7a7a8c']

export function createSeriesChart(
  series: SeriesDef[],
  full: ZoomView,
  cb: SeriesChartCallbacks,
  cfg: SeriesChartConfig,
): SeriesChartController {
  const zoom = new ZoomState(full)
  let inst: EChartsInstance | undefined
  let hostEl: HTMLElement | undefined
  let lastRange: ZoomView = { ...zoom.view }
  // 框选拖拽态
  let brushing = false
  let brushX0 = 0
  let overlay: HTMLDivElement | undefined

  function colorOf(i: number): string {
    if (i === 0) return cssVar('--vui-primary', FALLBACK_PALETTE[0] ?? '#2f7d5a')
    return cfg.palette?.[i] ?? FALLBACK_PALETTE[(i - 1) % FALLBACK_PALETTE.length] ?? '#3b82c4'
  }

  function nameOf(key: string): string {
    return cfg.seriesName?.(key) ?? key
  }

  function targetBuckets(): number {
    const w = hostEl?.clientWidth ?? 900
    return Math.max(24, Math.min(140, Math.floor(w / 46)))
  }

  function buildOption(viewSpan: number, range: ZoomView, hasSlider: boolean): EChartsCoreOption {
    // 粒度按可见窗（doc §3.3-2）；renderRange 只决定画多宽的备用数据；
    // minInterval 读 cfg 本体（setCfg 运行时改档，doc 05 Scale 即时切换）
    const interval = Math.max(cfg.minIntervalMs ?? 0, autoInterval(viewSpan, targetBuckets()))
    const axisStart = Math.floor(range.start / interval) * interval
    const axisEnd = axisStart + Math.max(1, Math.ceil((range.end - axisStart) / interval)) * interval
    const fmt = tickFormat(interval, viewSpan)
    const textSec = cssVar('--vui-text-secondary', '#6a6a6a')
    const line = cssVar('--vui-border', '#e0e0e0')
    const split = cssVar('--vui-split', '#eee')
    const primary = cssVar('--vui-primary', '#2f7d5a')

    const hasLegend = series.length > 1
    const gridLeft = 56
    const gridRight = 18
    const gridPx = Math.max(60, (hostEl?.clientWidth ?? 900) - gridLeft - gridRight)
    // 柱宽按可见窗内每档像素（框选放大柱变宽、缩小变窄）；多系列并列按系列数均分
    const barPx = Math.max(
      2,
      Math.min(28, ((gridPx * interval) / Math.max(1, viewSpan)) * 0.72 / Math.max(1, series.length)),
    )

    const seriesList = series.map((s, i) => {
      const b = bucketize(s.points, axisStart, axisEnd, interval)
      const data = b.values.map((v, idx) => [axisStart + idx * interval, v] as [number, number])
      if (cfg.type === 'line') {
        return {
          name: nameOf(s.key),
          type: 'line',
          showSymbol: false,
          lineStyle: { width: 1.5 },
          emphasis: { focus: 'series' },
          itemStyle: { color: colorOf(i) },
          data,
        }
      }
      return {
        name: nameOf(s.key),
        type: 'bar',
        barWidth: barPx,
        itemStyle: { color: colorOf(i) },
        data,
      }
    })

    const option: EChartsCoreOption = {
      animation: false,
      // 滑轨加高至 20（2026-12-24 用户定稿再调高）：grid 底距同步 42→48，轴标签与滑轨不挤
      grid: { left: gridLeft, right: gridRight, top: hasLegend ? 32 : 14, bottom: hasSlider ? 48 : 28 },
      legend: hasLegend
        ? {
            top: 4,
            // 居中档只给 left:'center'（再铺 left/right 区间会被拉成整行左起）
            ...(cfg.legendCenter ? { left: 'center' } : { left: gridLeft, right: gridRight }),
            icon: 'roundRect',
            itemWidth: 12,
            itemHeight: 8,
            textStyle: { color: textSec, fontSize: 12 },
          }
        : undefined,
      tooltip: {
        trigger: 'axis',
        confine: true,
        backgroundColor: cssVar('--vui-tooltip-bg', '#5a5a5a'),
        borderWidth: 0,
        textStyle: { color: '#ffffff', fontSize: 12 },
        axisPointer: { type: cfg.type === 'bar' ? 'shadow' : 'line' },
        formatter: (params: unknown) => {
          const ps = (Array.isArray(params) ? params : [params]) as { value?: [number, number]; marker?: string; seriesName?: string }[]
          const t0 = ps[0]?.value?.[0]
          if (t0 == null) return ''
          const head = dayjs(t0).format(fmt)
          // 名值分隔符随语言（2026-12-24 中英翻译批）：zh 全角冒号 / en 半角冒号+空格
          const sep = currentLocale() === 'en-US' ? ': ' : '：'
          const rows = ps.map((p) => `${p.marker ?? ''}${p.seriesName ?? ''}${sep}${p.value?.[1] ?? 0}`)
          return [head, ...rows].join('<br/>')
        },
      },
      xAxis: {
        type: 'time',
        min: axisStart,
        max: axisEnd,
        axisLine: { lineStyle: { color: line } },
        axisTick: { show: false },
        axisLabel: { color: textSec, fontSize: 11, formatter: (v: number) => dayjs(v).format(fmt) },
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
      dataZoom: hasSlider
        ? [
            {
              type: 'slider',
              xAxisIndex: 0,
              filterMode: 'none',
              // auto 档只平移不缩窗（缩窗=框选，doc §3.3）；always 档解锁——手柄拖拽即调窗宽
              zoomLock: cfg.slider !== 'always',
              brushSelect: false,
              showDetail: false,
              startValue: zoom.view.start,
              endValue: zoom.view.end,
              height: 20, // 轨体高（2026-12-24 用户定稿由 14 调高；含 moveHandle 总高约 27）
              bottom: 4,
              borderColor: line,
              fillerColor: `color-mix(in srgb, ${primary} 12%, transparent)` as unknown as string,
              handleStyle: { color: primary, opacity: 0.85 },
              moveHandleStyle: { color: primary, opacity: 0.45 },
              dataBackground: { lineStyle: { color: split }, areaStyle: { color: split } },
              selectedDataBackground: { lineStyle: { color: primary }, areaStyle: { color: primary } },
            },
          ]
        : undefined,
    }
    return option
  }

  function render(): void {
    if (!inst) return
    const viewSpan = zoom.view.end - zoom.view.start
    const range = zoom.renderRange(0.3)
    const hasSlider = cfg.slider === 'always' || range.end - range.start > viewSpan + 1
    lastRange = { ...range }
    cb.onOption(buildOption(viewSpan, range, hasSlider))
    cb.onState({ canZoomOut: zoom.canZoomOut })
  }

  /* ===== dataZoom（slider 拖动）→ 可见窗跟随 + 粒度重算 ===== */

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

  /* ===== 框选放大（host DOM 原生鼠标事件自绘选框，doc §3.3-1） =====
     不走 zrender 事件层——合成/CDP/真实鼠标三路都走 DOM 监听，测试与用户行为一致。 */

  function clearOverlay(): void {
    overlay?.remove()
    overlay = undefined
  }

  function localXY(e: MouseEvent): { x: number; y: number } {
    const rect = (hostEl as HTMLElement).getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }

  function onDown(e: MouseEvent): void {
    if (!inst || !hostEl) return
    if (e.button !== 0) return // 左键才框选（右键/中键留给浏览器）
    const { x, y } = localXY(e)
    if (!inst.containPixel({ gridIndex: 0 }, [x, y])) return
    brushing = true
    brushX0 = x
    const primary = cssVar('--vui-primary', '#2f7d5a')
    overlay = document.createElement('div')
    overlay.style.cssText =
      'position:absolute;top:0;bottom:0;pointer-events:none;border:1px solid ' +
      primary +
      ';background:color-mix(in srgb, ' +
      primary +
      ' 14%, transparent);'
    if (getComputedStyle(hostEl).position !== 'relative' && getComputedStyle(hostEl).position !== 'absolute') {
      hostEl.style.position = 'relative'
    }
    hostEl.append(overlay)
  }

  function onMove(e: MouseEvent): void {
    if (!brushing || !overlay || !hostEl) return
    const { x } = localXY(e)
    const left = Math.min(brushX0, x)
    const width = Math.abs(x - brushX0)
    overlay.style.left = `${left}px`
    overlay.style.width = `${width}px`
  }

  function onUp(e: MouseEvent): void {
    if (!brushing) return
    brushing = false
    const x1 = localXY(e).x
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
    setCfg(patch) {
      if (patch.type !== undefined) cfg.type = patch.type
      if (patch.minIntervalMs !== undefined) cfg.minIntervalMs = patch.minIntervalMs
      render()
    },
  }
}
