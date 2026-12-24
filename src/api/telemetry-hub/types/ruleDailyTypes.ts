/**
 * 模块 3 · 性能报告 · 功能 2（MES Rule 性能报告，doc 02 §7.1）类型（2026-12-15）：
 * 按天 + Rule 聚合表，一行 = 某 Rule 某天；耗时列出参单位=秒。
 * Single/Multi、Chart Base On 不进接口入参（图表前端就地取表格列值，doc §4.3/§7.1）。
 */

/** 接口 1 入参 · 表格查询（POST /api/v1/perf_report/rule_daily/page，游标逐批；批数后端定） */
export interface QueryMESRuleDailySummaryRo {
  /** 首次空串；其后上次返回原样回传（前端不解析） */
  cursor: string
  /** 14 位 wire，跨度 ≤ 30 天 */
  startTime: string
  endTime: string
  environment: string
  /** Single=1 个 / Multi=逗号拆分多个，前端拆好再传 */
  ruleNames: string[]
}

/** 接口 1 出参行 · 11 列（doc §5.2） */
/** 日报聚合行（耗时字段 UI=秒；wire=毫秒，请求层入站 ÷1000——后端 2026-12-11 用户定稿） */
export interface MESRuleDailySummaryDto {
  /** yyyyMMdd（块 START_TIME 截到天） */
  date: string
  ruleName: string
  count: number
  /** 当天该 Rule 总耗时（秒） */
  sum: number
  average: number
  min: number
  max: number
  p98: number
  p95: number
  p90: number
  p50: number
}
