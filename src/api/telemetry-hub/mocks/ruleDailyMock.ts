import { registerMock } from '@/shared/api/mock'

import { decodeCursor, encodeCursor, msToWireDate, ok, round, secToMs, seededRand, wireToMs } from './perfMockUtils'

import type { CursorPageDto } from '../types/types'
import type { MESRuleDailySummaryDto, QueryMESRuleDailySummaryRo } from '../types/ruleDailyTypes'

/**
 * 模块 3 · 功能 2（MES Rule 性能报告）接口 Mock（doc 02 §7.1，2026-12-15）：
 * 行集 = [start,end] 每一天 × 请求 ruleNames（date 升序 + ruleName 升序，doc §7.1 第 4 步），
 * 覆盖窗口内全部天（无数据天也给 0 请求行？否——doc 口径「一行=某 Rule 某天」按聚合出，
 * Mock 对全窗口逐日出数）；游标逐批 40（后端定批数、前端不传——Mock 自选可验证多批）。
 */

/** 出站转毫秒的耗时字段（日报聚合行）；count 不转 */
const DAILY_COST_KEYS = ['sum', 'average', 'min', 'max', 'p98', 'p95', 'p90', 'p50'] as const

/** 每批条数（后端定；doc 接口未给具体值，Mock 取 40 演练游标） */
const BATCH = 40

function dayRange(startWire: string, endWire: string): string[] {
  const s = new Date(wireToMs(startWire))
  const e = new Date(wireToMs(endWire))
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || s > e) return []
  const days: string[] = []
  const cur = new Date(s.getFullYear(), s.getMonth(), s.getDate())
  const stop = new Date(e.getFullYear(), e.getMonth(), e.getDate())
  while (cur <= stop) {
    days.push(msToWireDate(cur.getTime()))
    cur.setDate(cur.getDate() + 1)
  }
  return days
}

registerMock('POST', '/telemetry-hub/api/v1/perf_report/rule_daily/page', (ctx) => {
  const ro = (ctx.body ?? {}) as unknown as QueryMESRuleDailySummaryRo
  const ruleNames = [...(ro.ruleNames ?? [])].map((r) => r.trim()).filter(Boolean).sort()
  const days = dayRange(ro.startTime, ro.endTime)
  const rows: MESRuleDailySummaryDto[] = []
  for (const date of days) {
    for (const ruleName of ruleNames) {
      const rand = seededRand(`daily.${ro.environment}.${ruleName}.${date}`)
      const count = 8 + Math.floor(rand() * 900)
      const avg = 0.5 + rand() * 6.5
      const sum = round(count * avg)
      const max = round(avg * (1.8 + rand() * 2.4), 2)
      const p98 = round(max * (0.74 + rand() * 0.2), 2)
      const p95 = round(p98 * (0.7 + rand() * 0.22), 2)
      const p90 = round(p95 * (0.6 + rand() * 0.28), 2)
      const p50 = round(Math.max(p90 * (0.25 + rand() * 0.35), 0.1), 2)
      const min = round(Math.max(p50 * (0.05 + rand() * 0.5), 0.05), 2)
      rows.push({
        date,
        ruleName,
        count,
        sum,
        average: round(sum / count, 2),
        min,
        max,
        p98,
        p95,
        p90,
        p50,
      })
    }
  }
  const offset = decodeCursor(ro.cursor)
  const batch = rows.slice(offset, offset + BATCH)
  const next = offset + batch.length
  const data: CursorPageDto<MESRuleDailySummaryDto> = {
    contents: batch.map((r) => secToMs(r, DAILY_COST_KEYS)), // 出站说 wire：耗时字段毫秒（内部按秒生成）
    cursor: next < rows.length ? encodeCursor(next) : '',
  }
  return ok(data)
})
