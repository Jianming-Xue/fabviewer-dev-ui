import { registerMock } from '@/shared/api/mock'

import {
  decodeCursor,
  encodeCursor,
  hashSeed,
  msToWire,
  ok,
  pick,
  round,
  secToMs,
  seededRand,
  wireToMs,
} from './perfMockUtils'

import type { CursorPageDto } from '../types/types'
import type {
  MESServerCostDistDto,
  MESServerRuleCalRateDto,
  MESServerRulePerDto,
  MESServerRulePerTop500Dto,
  QueryMESServerRuleCalRateRo,
  QueryMESServerRuleCostDistRo,
  QueryMESServerRulePerRo,
  QueryMESServerRulePerTop500Ro,
} from '../types/serverRuleTypes'

/**
 * 模块 3 · 功能 1（MES Server Rule 性能报告）Mock（doc 01 §7.1~7.4，2026-12-15，后端未部署 mock 先行）：
 * - 上表聚合行 = Server Category × Rule Name 全组合（6×48=288 行 → 三批 100/100/88 演练游标）；
 * - cost_dist / cal_rate 从同一份聚合行派生，中/右图与上表数据自洽可交叉验证；
 * - top_500 按请求时间窗内生成 500 条降序明细（游标 50/批 ×10 批，doc §5.2），过滤后按剩余条数出批；
 * - 时间/环境不改变行集（Mock 简化），Server Category / Rule Result 过滤真实生效。
 */

/** System Misc InlineRuleNames 的 mock 投影（大小写敏感逐字匹配，doc 01 §7.0.1） */
/** 出站转毫秒的耗时字段（上表聚合行 / Top500 明细行）；比率与计数字段不转 */
const AGG_COST_KEYS = ['max', 'p98', 'p95', 'p90', 'min', 'total', 'average', 'stdev'] as const
const TOP_COST_KEYS = ['costTime', 'mesCostTime'] as const

const INLINE_RULES = new Set(['JOBPREPRULE', 'EAPReqJobInEx'])

const CATS = ['FAB', 'EAP', 'AMS', 'MCS', 'RTD', 'ALM']
// LOCK 组名与 sys_misc 候选种子（lockedobjects）逐字一致——动态列就地取数按 group 匹配
const LOCK_GROUPS = ['Lot', 'Wafer', 'Cassette']
const CALL_SYSTEMS = ['MCS', 'EAP', 'AMHS', 'RMS']

/** 规则名清单（业务命名真实；前两个是 Inline 规则） */
const RULE_NAMES = [
  'JOBPREPRULE',
  'EAPReqJobInEx',
  'LOTHOLDRULE',
  'EQPSTATUSRULE',
  'CARRIERBINDRULE',
  'CARRIERUNBINDRULE',
  'PORTACCESSRULE',
  'BANKINRULE',
  'BANKOUTRULE',
  'TRACKINRULE',
  'TRACKOUTRULE',
  'DISPATCHRULE',
  'MOVECARRIERRULE',
  'CANCELJOBRULE',
  'COMPLETEJOBRULE',
  'HOLDJOBRULE',
  'RELEASEJOBRULE',
  'CREATERETICLE_RULE',
  'ALLOCATEEQPRULE',
  'DEALLOCATEEQPRULE',
  'RECIPECHKRULE',
  'PROCHECKRULE',
  'LOTATTRRULE',
  'UNITATTRRULE',
  'OHSFINTERLOCK',
  'STOCKERINRULE',
  'STOCKEROUTRULE',
  'MASSTIMEOUTRULE',
  'RULECOSTSTAT',
  'LOGCLEANRULE',
  'SYNCEQPRULE',
  'SYNCLOTRULE',
  'AMHSALLOCATE',
  'AMHSCANCEL',
  'MCSREPORTJOB',
  'RMSDATALOAD',
  'RTDDISPATCH',
  'ALMTXRULE',
  'ALMCLRULE',
  'TERMINATEJOB',
  'ABORTLOTRULE',
  'SKIPSTEPRULE',
  'REWORKSTEPRULE',
  'RESCHEDULEJOB',
  'PRIORITYUPRULE',
  'QUEUESTATRULE',
  'HEARTBEATRULE',
  'DATALOGRULE',
]

/** 聚合行全集（加载即建，按 serverCategory + ruleName 升序 = doc §7.1 第 4 步排序键） */
const aggRows: MESServerRulePerDto[] = []
for (const serverCategory of CATS) {
  for (const ruleName of RULE_NAMES) {
    const rand = seededRand(`agg.${serverCategory}.${ruleName}`)
    const count = 5 + Math.floor(rand() * 495)
    const avg = 0.4 + rand() * 7.6
    const total = round(count * avg)
    const totalLocked = round(total * (0.05 + rand() * 0.25))
    const totalCalled = round((total - totalLocked) * (0.02 + rand() * 0.25))
    const failedCount = Math.floor(count * rand() * 0.12)
    const max = round(avg * (1.8 + rand() * 2.2))
    const p98 = round(max * (0.75 + rand() * 0.2))
    const p95 = round(p98 * (0.72 + rand() * 0.2))
    const p90 = round(p95 * (0.62 + rand() * 0.28))
    const min = round(max * (0.02 + rand() * 0.18), 2)
    const costBreakDown = [] as MESServerRulePerDto['costBreakDown']
    const lockCount = 1 + Math.floor(rand() * LOCK_GROUPS.length)
    let lockedLeft = totalLocked
    for (let i = 0; i < lockCount; i++) {
      const share = i === lockCount - 1 ? lockedLeft : round(lockedLeft * (0.3 + rand() * 0.4))
      lockedLeft = round(lockedLeft - share)
      if (share > 0) costBreakDown.push({ item: 'LOCK', group: LOCK_GROUPS[i % LOCK_GROUPS.length] ?? 'EQP', summary: share })
    }
    const callCount = 1 + Math.floor(rand() * 2)
    let calledLeft = totalCalled
    for (let i = 0; i < callCount; i++) {
      const share = i === callCount - 1 ? calledLeft : round(calledLeft * (0.4 + rand() * 0.4))
      calledLeft = round(calledLeft - share)
      if (share > 0) costBreakDown.push({ item: 'CALL', group: CALL_SYSTEMS[i % CALL_SYSTEMS.length] ?? 'MCS', summary: share })
    }
    aggRows.push({
      serverCategory,
      ruleName,
      inline: INLINE_RULES.has(ruleName),
      checkpoint: round(INLINE_RULES.has(ruleName) ? 0.72 + rand() * 0.28 : 0.4 + rand() * 0.58, 3),
      count,
      successCount: count - failedCount,
      failedCount,
      max,
      p98,
      p95,
      p90,
      min,
      total,
      average: round(total / count, 2),
      stdev: round(avg * (0.2 + rand() * 0.6), 2),
      totalLocked,
      totalCalled,
      costBreakDown,
    })
  }
}
aggRows.sort((a, b) => a.serverCategory.localeCompare(b.serverCategory) || a.ruleName.localeCompare(b.ruleName))

/** 搜索条件过滤（serverCategory 等值；ruleResult 选中时按「进聚合的块全为该类」改写成败列，doc §2.2） */
function filterAgg(ro: { serverCategory?: string; ruleResult?: string }): MESServerRulePerDto[] {
  const cat = String(ro.serverCategory ?? '')
  const rr = String(ro.ruleResult ?? '')
  return aggRows
    .filter((r) => !cat || r.serverCategory === cat)
    .map((r) => {
      if (!rr) return r
      if (rr === 'CANCELRULE') return { ...r, failedCount: r.count, successCount: 0 }
      return { ...r, failedCount: 0, successCount: r.count }
    })
}

/* ===== 接口 1 · server_rule/page（游标逐批 100） ===== */
registerMock('POST', '/telemetry-hub/api/v1/perf_report/server_rule/page', (ctx) => {
  const ro = (ctx.body ?? {}) as unknown as QueryMESServerRulePerRo
  const rows = filterAgg(ro)
  const offset = decodeCursor(ro.cursor)
  const batch = rows.slice(offset, offset + 100)
  const next = offset + batch.length
  const data: CursorPageDto<MESServerRulePerDto> = {
    // 出站说 wire：耗时字段毫秒（内部按秒生成）
    contents: batch.map((r) => secToMs(r, AGG_COST_KEYS)),
    cursor: next < rows.length ? encodeCursor(next) : '',
  }
  return ok(data)
})

/* ===== 接口 2 · server_rule/cost_dist（5 档占比，从聚合行 count 派生） ===== */
registerMock('POST', '/telemetry-hub/api/v1/perf_report/server_rule/cost_dist', (ctx) => {
  const ro = (ctx.body ?? {}) as unknown as QueryMESServerRuleCostDistRo
  const rows = filterAgg(ro)
  const totalCount = rows.reduce((s, r) => s + r.count, 0)
  const rand = seededRand(`dist.${ro.serverCategory ?? ''}.${ro.ruleResult ?? ''}`)
  // 固定权重 ≤1（和留余量给尾档吸收），逐档抖动
  const w = [0.38 + rand() * 0.05, 0.26 + rand() * 0.05, 0.15 + rand() * 0.04, 0.07 + rand() * 0.03]
  const keys = ['LE_1', 'GT_1_LE_3', 'GT_3_LE_10', 'GT_10_LE_60', 'GT_60'] as const
  let used = 0
  const buckets = keys.map((bucket, i) => {
    const share = i === keys.length - 1 ? Math.max(0, totalCount - used) : Math.floor(totalCount * (w[i] ?? 0))
    used += share
    return { bucket, count: share }
  })
  const data: MESServerCostDistDto = { buckets, totalCount }
  return ok(data)
})

/* ===== 接口 3 · server_rule/cal_rate（分母=同 CAT 过滤后全量聚合行合计，doc §3.4 口径） ===== */
registerMock('POST', '/telemetry-hub/api/v1/perf_report/server_rule/cal_rate', (ctx) => {
  const ro = (ctx.body ?? {}) as unknown as QueryMESServerRuleCalRateRo
  const rows = filterAgg(ro)
  const sameCat = rows.filter((r) => r.serverCategory === ro.selectedServerCategory)
  const sel = sameCat.find((r) => r.ruleName === ro.selectedRuleName)
  if (!sel) return ok({ countRate: 0, costRate: 0, mesCostRate: 0, checkPointMes: 0 } satisfies MESServerRuleCalRateDto)
  const nCount = sameCat.reduce((s, r) => s + r.count, 0)
  const nTotal = sameCat.reduce((s, r) => s + r.total, 0)
  const nMes = sameCat.reduce((s, r) => s + (r.total - r.totalCalled), 0)
  const selMes = sel.total - sel.totalCalled
  const data: MESServerRuleCalRateDto = {
    countRate: nCount ? round(sel.count / nCount, 4) : 0,
    costRate: nTotal ? round(sel.total / nTotal, 4) : 0,
    mesCostRate: nMes ? round(selMes / nMes, 4) : 0,
    // 柱 6 独立口径：选中行自身 MES 达成率——mock 以 checkpoint 为基微扰（同规则名不同 CAT 应不同）
    checkPointMes: round(Math.min(1, sel.checkpoint * (0.88 + (hashSeed(`${sel.serverCategory}.${sel.ruleName}`) % 20) / 100)), 3),
  }
  return ok(data)
})

/* ===== 接口 4 · server_rule/top_500（时间窗内 500 条 costTime 降序，游标 50/批） ===== */
const HOST_IPS: Record<string, string[]> = {
  FAB: ['10.18.100.1', '10.18.100.2'],
  EAP: ['10.18.101.1', '10.18.101.2'],
  AMS: ['10.18.102.1'],
  MCS: ['10.18.103.1', '10.18.103.2'],
  RTD: ['10.18.104.1'],
  ALM: ['10.18.105.1'],
}

/** 明细行按请求窗口现造（时间均匀倒铺 + 稳定伪随机），确定性且与 Search 时间联动 */
function buildTop500(ro: QueryMESServerRulePerTop500Ro): MESServerRulePerTop500Dto[] {
  const endMs = wireToMs(ro.endTime) || Date.now()
  const startMs = wireToMs(ro.startTime) || endMs - 3600_000
  const span = Math.max(60_000, endMs - startMs)
  const rows: MESServerRulePerTop500Dto[] = []
  let prevCost = Infinity
  for (let i = 0; i < 500; i++) {
    const rand = seededRand(`top500.${ro.environment}.${i}`)
    // 严格降序：基准衰减曲线 + 抖动，且不超过「上一行 - 微小步长」（两分支都收敛 3 位小数）
    const base = round(38 / (1 + i / 55) * (0.85 + rand() * 0.3), 3)
    const cost = round(Math.max(Math.min(base, prevCost - rand() * 0.05), 0.05), 3)
    prevCost = cost
    // 过滤条件生成期即代入（Top500 Dto 不带 serverCategory 列，生成后无法二次按 CAT 过滤）
    const cat = ro.serverCategory || pick(CATS, rand)
    const ruleName = ro.ruleName || pick(RULE_NAMES, rand)
    const ips = HOST_IPS[cat] ?? ['10.18.100.1']
    const hostIp = pick(ips, rand)
    const serverId = `${cat.toLowerCase()}srv.${1 + Math.floor(rand() * 3)}`
    const startRowMs = endMs - Math.round(((i + 1) / 501) * span) - Math.floor(rand() * 997)
    const totalLocked = round(cost * rand() * 0.24, 2)
    const totalCalled = round((cost - totalLocked) * rand() * 0.22, 2)
    const rr = rand()
    const ruleResult =
      ro.ruleResult || (rr < 0.85 ? 'PASS' : rr < 0.95 ? 'CANCELRULE' : pick(['WARN', 'TIMEOUT', 'QUEUE_HOLD'], rand))
    const startWire = msToWire(startRowMs)
    const costBreakDown: MESServerRulePerTop500Dto['costBreakDown'] = []
    if (totalLocked > 0) costBreakDown.push({ item: 'LOCK', group: pick(LOCK_GROUPS, rand), summary: totalLocked })
    if (totalCalled > 0) costBreakDown.push({ item: 'CALL', group: pick(CALL_SYSTEMS, rand), summary: totalCalled })
    rows.push({
      startTime: startWire,
      endTime: msToWire(startRowMs + Math.round(cost * 1000)),
      serverId,
      ruleName,
      costTime: cost,
      mesCostTime: Math.max(0, round(cost - totalLocked - totalCalled, 2)),
      totalLocked,
      totalCalled,
      hangCount: i < 22 ? 1 + Math.floor(rand() * 3) : rand() > 0.93 ? 1 : 0,
      ruleResult,
      hostIp,
      tid: `${ruleName.toLowerCase()}${(hashSeed(ruleName) % 900) + 100}`,
      blockId: `${ro.environment}_${hostIp}_${serverId}_${startWire}`,
      startLineId: `${startWire}${String(100 + (i % 800))}`,
      costBreakDown,
    })
  }
  return rows
}

registerMock('POST', '/telemetry-hub/api/v1/perf_report/server_rule/top_500', (ctx) => {
  const ro = (ctx.body ?? {}) as unknown as QueryMESServerRulePerTop500Ro
  // serverCategory / ruleResult / ruleName（精确，doc §5.3）均在生成期代入
  const rows = buildTop500(ro)
  const offset = decodeCursor(ro.cursor)
  const batch = rows.slice(offset, offset + 50)
  const next = offset + batch.length
  const data: CursorPageDto<MESServerRulePerTop500Dto> = {
    contents: batch.map((r) => secToMs(r, TOP_COST_KEYS)), // 出站说 wire：耗时字段毫秒
    cursor: next < rows.length ? encodeCursor(next) : '',
  }
  return ok(data)
})
