import { telemetryRequest } from './request'

import type { CursorPageDto } from '../types/types'
import type { MESRuleDailySummaryDto, QueryMESRuleDailySummaryRo } from '../types/ruleDailyTypes'

/**
 * 模块 3 · 性能报告 · 功能 2（MES Rule 性能报告）接口（doc 02 §7.1，2026-12-15）：
 * 天 + Rule 聚合表查询，游标逐批（批数后端定、前端不传）；Single/Multi、Chart Base On 不进入参。
 * 后端内部聚合 20 批前端不感知（doc §7.1 第 3 步）。
 * 耗时入站解码（2026-12-23 真实后端联调对齐）：后端出参耗时回**毫秒**（后端 2026-12-11 用户定稿，
 * 产品文档写「秒」为滞后）——本层 ÷1000 成秒，count 原样。后端 ruleNames 必填（空数组即拒）。
 */

/** 日报聚合行入站解码：sum/average/min/max/p98/p95/p90/p50 毫秒→秒 */
function decodeDailyRow(r: MESRuleDailySummaryDto): MESRuleDailySummaryDto {
  return {
    ...r,
    sum: r.sum / 1000,
    average: r.average / 1000,
    min: r.min / 1000,
    max: r.max / 1000,
    p98: r.p98 / 1000,
    p95: r.p95 / 1000,
    p90: r.p90 / 1000,
    p50: r.p50 / 1000,
  }
}

/** 1 · 表格查询（POST /api/v1/perf_report/rule_daily/page，点 Search / 触底加载） */
export function fetchRuleDailyPage(
  ro: QueryMESRuleDailySummaryRo,
): Promise<CursorPageDto<MESRuleDailySummaryDto>> {
  return telemetryRequest<CursorPageDto<MESRuleDailySummaryDto>>(
    'fetchRuleDailyPage',
    'POST',
    '/api/v1/perf_report/rule_daily/page',
    { body: ro },
  ).then((page) => ({ ...page, contents: page.contents.map(decodeDailyRow) }))
}
