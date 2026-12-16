import { telemetryRequest } from './request'

import type { CursorPageDto } from '../types/types'
import type { MESRuleDailySummaryDto, QueryMESRuleDailySummaryRo } from '../types/ruleDailyTypes'

/**
 * 模块 3 · 性能报告 · 功能 2（MES Rule 性能报告）接口（doc 02 §7.1，2026-12-15）：
 * 天 + Rule 聚合表查询，游标逐批（批数后端定、前端不传）；Single/Multi、Chart Base On 不进入参。
 * 后端内部聚合 20 批前端不感知（doc §7.1 第 3 步）。
 */

/** 1 · 表格查询（POST /api/v1/perf_report/rule_daily/page，点 Search / 触底加载） */
export function fetchRuleDailyPage(
  ro: QueryMESRuleDailySummaryRo,
): Promise<CursorPageDto<MESRuleDailySummaryDto>> {
  return telemetryRequest<CursorPageDto<MESRuleDailySummaryDto>>(
    'fetchRuleDailyPage',
    'POST',
    '/api/v1/perf_report/rule_daily/page',
    { body: ro },
  )
}
