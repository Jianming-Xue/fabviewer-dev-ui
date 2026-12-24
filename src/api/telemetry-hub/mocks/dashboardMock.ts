import { registerMock } from '@/shared/api/mock'

import { hangRows, keywordRows } from './alarmIssueMockState'
import { fail, hashSeed, msToWire, ok, wireToMs } from './perfMockUtils'

import type {
  DashboardAlarmCountDto,
  DashboardServerLoadingDto,
  DashboardServerLoadingTimeDto,
  QueryDashboardServerLoadingRo,
} from '../types/dashboardTypes'

/**
 * 监控 Dashboard Mock（telemetry-hub 服务，模块2 · 07 冻结 v1.0.0；后端 2026-12 实现，出入以其为准）。
 * 出参统一壳 { code, success, errMsg, data, txId }；业务失败 success:false + errMsg。
 * - alarm_count（GET 无参）：未 Resolved 报警按 Environment + Function + 等级计数——关键字取 alarmIssueMockState
 *   的关键字状态表、Server Hang / Endless Rule 取 Server Hang 状态表（Rule Recovered 不计）；只回数量 > 0 的等级、
 *   丢弃全 0 的组；与 05 / 06 两份 mock 共用内存态，在展示页解决 issue 后这里同步下降；
 * - server_loading：FAB / LIST × 全部环境的秒级稀疏点。每个（环境, 类别, Host IP, 秒）的条数是**绝对时刻的确定性
 *   函数**——同一秒任何一次查询（首查 / 增量 / 重叠重取）结果一致，增量合并不会自相矛盾；按分钟槽留约一成空闲段
 *   （折线断档素材），各机流量档位不同。
 */

const HOUR_MS = 3_600_000
const ENVIRONMENTS = ['PROD', 'PIRUN']
const CATEGORIES = ['FAB', 'LIST']
const HOST_POOL = ['10.18.100.11', '10.18.100.12', '10.18.100.21', '10.18.101.5', '10.18.101.6', '10.18.102.9', '10.18.103.3']

/** Function 展示名（文档 §2.3 三取值） */
const FUNCTION_KEYWORD = 'MES Keyword Monitor'
const FUNCTION_SERVER_HANG = 'Server Hang Monitor'
const FUNCTION_ENDLESS_RULE = 'Endless Rule Monitor'

/* ===== 1 · 报警数量 ===== */
registerMock('GET', '/telemetry-hub/api/v1/dashboard/alarm_count', () => {
  const groups = new Map<string, DashboardAlarmCountDto & { byPriority: Map<string, number> }>()
  const add = (environment: string, fn: string, priority: string) => {
    const key = `${environment}\u0000${fn}`
    let g = groups.get(key)
    if (!g) {
      g = { environment, function: fn, counts: [], byPriority: new Map<string, number>() }
      groups.set(key, g)
    }
    g.byPriority.set(priority, (g.byPriority.get(priority) ?? 0) + 1)
  }
  for (const r of keywordRows) if (!r.resolvedTime) add(r.environment, FUNCTION_KEYWORD, r.priority)
  for (const r of hangRows) {
    // Rule Recovered 是系统自动恢复的行，不计入
    if (r.resolvedTime || r.issueType === 'Rule Recovered') continue
    add(r.environment, r.issueType === 'Endless Rule' ? FUNCTION_ENDLESS_RULE : FUNCTION_SERVER_HANG, r.priority)
  }
  const data: DashboardAlarmCountDto[] = [...groups.values()].map((g) => ({
    environment: g.environment,
    function: g.function,
    counts: [...g.byPriority.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([priority, count]) => ({ priority, count })),
  }))
  return ok(data)
})

/* ===== 2 · FAB / LIST 请求数时序 ===== */

/** 该分组下的 Host IP 子集（按 环境+类别 哈希取 3~5 台，流量档位逐台不同） */
function hostsOf(environment: string, serverCategory: string): string[] {
  const h = hashSeed(`${environment}.${serverCategory}`)
  const n = 3 + (h % 3)
  const start = h % (HOST_POOL.length - n)
  return HOST_POOL.slice(start, start + n)
}

/** 每分钟基准请求数：FAB 比 LIST 忙、PROD 比 PIRUN 忙，各机再错档 */
function ratePerMinute(environment: string, serverCategory: string, hostIdx: number): number {
  const busy = environment === 'PROD' ? 1 : 0.35
  const fab = serverCategory === 'FAB' ? 1 : 0.45
  return Math.round(90 * busy * fab * (0.6 + hostIdx * 0.35))
}

/** [0,1) 确定性随机 */
function unit(key: string): number {
  return hashSeed(key) / 4294967296
}

/** 某分组在 [startMs, endMs]（秒级闭区间）的稀疏点，按时刻升序 */
function genHosts(environment: string, serverCategory: string, startMs: number, endMs: number): DashboardServerLoadingTimeDto[] {
  const hosts = hostsOf(environment, serverCategory)
  const out: DashboardServerLoadingTimeDto[] = []
  for (let sec = Math.floor(startMs / 1000); sec <= Math.floor(endMs / 1000); sec++) {
    const counts: Record<string, number>[] = []
    hosts.forEach((ip, idx) => {
      const key = `${environment}|${serverCategory}|${ip}|${sec}`
      // 约一成的分钟槽整段空闲（折线断档素材）
      const idle = unit(`${key}|slot${Math.floor(sec / 60)}`) < 0.1
      if (idle) return
      // 日内缓变：20 分钟一个起伏
      const wave = 0.6 + 0.4 * Math.sin((sec / 1200) * Math.PI * 2 + idx)
      const p = Math.min(1, (ratePerMinute(environment, serverCategory, idx) / 60) * wave)
      if (unit(key) >= p) return
      const count = 1 + Math.floor(unit(`${key}#c`) * 3)
      counts.push({ [ip]: count })
    })
    if (counts.length) out.push({ time: msToWire(sec * 1000), counts })
  }
  return out
}

registerMock('POST', '/telemetry-hub/api/v1/dashboard/server_loading', ({ body }) => {
  const ro = (body ?? {}) as unknown as QueryDashboardServerLoadingRo
  if (!ro.startTime || !ro.endTime) return fail('参数 startTime、endTime 必填（ParameterRequired）')
  const startMs = wireToMs(ro.startTime)
  const endMs = wireToMs(ro.endTime)
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return fail('时间格式不对（InvalidTime）：须为 yyyyMMddHHmmss')
  if (startMs > endMs) return fail('时间范围先后关系不对（TimeRangeInverted）')
  if (endMs - startMs > HOUR_MS) return fail('时间窗跨度超过 1 小时（TimeWindowExceeded）')

  const data: DashboardServerLoadingDto[] = ENVIRONMENTS.flatMap((environment) =>
    CATEGORIES.map((serverCategory) => ({
      environment,
      serverCategory,
      hosts: genHosts(environment, serverCategory, startMs, endMs),
    })),
  )
  return ok(data)
})
