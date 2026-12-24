import * as echarts from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { DataZoomComponent, GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'

/**
 * ECharts 按需注册（模块私有，2026-12-24 用户定稿：图表件各模块各自实现、暂不升 shared——
 * performance-report 有它自己的一份，两处互不引用）。本模块只从此文件 import echarts；
 * 新增图表类型 / 组件在此加一行。只注册监控 Dashboard 请求数折线图用到的那几件。
 * echarts/core 是同一份包内单例——`use` 幂等，与别的模块各自注册互不影响。
 */
echarts.use([LineChart, GridComponent, TooltipComponent, LegendComponent, DataZoomComponent, CanvasRenderer])

export { echarts }
export type EChartsInstance = ReturnType<typeof echarts.init>

/** 读设计令牌（视觉改动一律走 tokens.css——图表颜色只吃 CSS 变量，双主题实时随取随用） */
export function cssVar(name: string, fallback = ''): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return v || fallback
}
