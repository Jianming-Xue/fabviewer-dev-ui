import * as echarts from 'echarts/core'
import { BarChart, LineChart, PieChart } from 'echarts/charts'
import { DataZoomComponent, GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'

/**
 * ECharts 按需注册收口（2026-12-15 选型定稿 D1：图表库 ECharts 6）：
 * 全模块只从此文件 import echarts——新增图表类型/组件在此加一行，业务侧零感知；
 * CanvasRenderer（非 SVG）——getDataURL 出 PNG 下载是硬需求（doc 01~05 每图下载为图片）。
 */
echarts.use([
  BarChart,
  LineChart,
  PieChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  DataZoomComponent,
  CanvasRenderer,
])

export { echarts }
export type EChartsInstance = ReturnType<typeof echarts.init>

/** 读设计令牌（视觉改动一律走 tokens.css 的既定约束——图表颜色同样只吃 CSS 变量，双主题实时随取随用） */
export function cssVar(name: string, fallback = ''): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return v || fallback
}
