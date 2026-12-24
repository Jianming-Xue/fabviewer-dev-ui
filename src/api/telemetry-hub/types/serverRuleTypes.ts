/**
 * 模块 3 · 性能报告 · 功能 1（MES Server Rule 性能报告，doc 01 §7.1~7.4）类型（2026-12-15）：
 * Ro/Dto 命名与字段照 doc §7「前端建议设计」，后端实现如有偏差以联调为准。
 * 时间入参一律 14 位 wire（yyyyMMddHHmmss，前端传参秒位补 00，doc §2.3）；
 * 耗时数值出参单位=秒（块文档毫秒存、接口 ÷1000 转出，doc §7.1「毫秒存/秒显」）。
 */
import type { CostBreakDownDto } from './types'

/** 接口 1 入参 · 上表查询（POST /api/v1/perf_report/server_rule/page，游标逐批 100） */
export interface QueryMESServerRulePerRo {
  /** 首次空串；其后上次返回原样回传（前端不解析） */
  cursor: string
  startTime: string
  endTime: string
  environment: string
  serverCategory?: string
  ruleResult?: string
}

/** 接口 1 出参行 · 一个 `Server Category + Rule Name` 聚合 */
/** 上表聚合行（耗时字段 UI=秒；wire=毫秒，请求层入站 ÷1000——后端 2026-12-11 用户定稿） */
export interface MESServerRulePerDto {
  serverCategory: string
  ruleName: string
  /** ruleName ∈ System Misc InlineRuleNames（后端算） */
  inline: boolean
  /** 达成率 0~1，显示 ×100 带 %（后端算） */
  checkpoint: number
  count: number
  successCount: number
  /** RULE_RESULT = CANCELRULE 条数 */
  failedCount: number
  max: number
  p98: number
  p95: number
  p90: number
  min: number
  /** Σ 块耗时；左饼分档与中图换算基准 */
  total: number
  average: number
  /** 总体标准差 */
  stdev: number
  totalLocked: number
  totalCalled: number
  /** 动态耗时列数据源（侧边抽屉就地展开 + 中图 LOCK 明细，doc §3.3/§4.3） */
  costBreakDown: CostBreakDownDto[]
}

/** 接口 2 入参 · 左饼图耗时分布（POST /api/v1/perf_report/server_rule/cost_dist，只吃搜索条件） */
export interface QueryMESServerRuleCostDistRo {
  startTime: string
  endTime: string
  environment: string
  serverCategory?: string
  ruleResult?: string
}

/** 左饼 5 档键（按块 Total 秒数分档，doc §3.2） */
export type MESServerRuleCostBucket = 'LE_1' | 'GT_1_LE_3' | 'GT_3_LE_10' | 'GT_10_LE_60' | 'GT_60'

/** 接口 2 出参（{bucket, count} + 合计） */
export interface MESServerCostDistDto {
  buckets: { bucket: MESServerRuleCostBucket; count: number }[]
  totalCount: number
}

/** 接口 3 入参 · 右柱状前 3 条比例 + Check Point(MES)（POST /api/v1/perf_report/server_rule/cal_rate，搜索条件+选中行聚合键） */
export interface QueryMESServerRuleCalRateRo {
  startTime: string
  endTime: string
  environment: string
  serverCategory?: string
  ruleResult?: string
  /** 选中行聚合键之一（分子+分母限定同 CAT） */
  selectedServerCategory: string
  /** 选中行聚合键之二 */
  selectedRuleName: string
}

/** 接口 3 出参：后端算好的 4 条比例（0~1，前端 ×100 显示） */
export interface MESServerRuleCalRateDto {
  /** 柱 1 {CAT} Count Rate */
  countRate: number
  /** 柱 2 {CAT} Cost Rate */
  costRate: number
  /** 柱 3 {CAT} Cost Rate(MES) */
  mesCostRate: number
  /** 柱 6 Check Point(MES)（柱 4/5 前端就地算，不在本接口，doc §3.4） */
  checkPointMes: number
}

/** 接口 4 入参 · Top 500 明细查询（POST /api/v1/perf_report/server_rule/top_500，游标逐批 50） */
export interface QueryMESServerRulePerTop500Ro {
  cursor: string
  startTime: string
  endTime: string
  environment: string
  serverCategory?: string
  ruleResult?: string
  /** 表格自带输入框，精确匹配（term） */
  ruleName?: string
}

/** 接口 4 出参行 · 一个耗时 Top 块文档（单 Rule 明细） */
/** Top500 明细行（costTime/mesCostTime/costBreakDown[].summary UI=秒；wire=毫秒，请求层入站 ÷1000） */
export interface MESServerRulePerTop500Dto {
  /** 块 START_TIME（14 位 wire） */
  startTime: string
  /** 块 END_TIME（14 位 wire） */
  endTime: string
  serverId: string
  ruleName: string
  /** 块 TOTAL_COST_MS（秒显） */
  costTime: number
  /** Total − Locked − Called（秒） */
  mesCostTime: number
  totalLocked: number
  totalCalled: number
  /** HANG_LIST 长度，>0 可点弹 Hang 窗 */
  hangCount: number
  ruleResult: string
  hostIp: string
  tid: string
  /** 不出列；Rule Log / Hang / Full Log 入参来源 */
  blockId: string
  /** 块首行时间，接口 7/9 入参 */
  startLineId: string
  costBreakDown: CostBreakDownDto[]
}
