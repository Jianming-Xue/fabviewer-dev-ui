import { registerMock } from '@/shared/api/mock'

import { hashSeed, msToWire, ok, seededRand, wireToMs } from './perfMockUtils'

import type { LoadingTimePointDto, ServerLoadingHostDto } from '../types/loadingTypes'
import type {
  MESTxnLoadingDto,
  MESTxnLoadingPointDto,
  MESTxnLoadingSourceCountDto,
  QueryMESTxnLoadingBalanceRo,
  QueryMESTxnLoadingRo,
  QueryServerLoadingRo,
} from '../types/loadingTypes'

/**
 * 模块 3 · 功能 3/4/5 Loading 报告三接口 Mock（doc 03 §5.1 / doc 04 §5.1 / doc 05 §5.1，2026-12-15）：
 * 秒级稀疏点（真实请求本就不是每秒都有），确定性伪随机——刻意留出**空白时段**（idle 分钟段），
 * 用于实演前端「空桶补 0 + 分桶连续性」（doc 03 §3.2）。
 * 环境/Server Category 决定 Host IP 子集与流量档位，同参数刷新不漂移；
 * doc 05 的 rcvOnly=false 提高流量（含 REPLY），肉眼可辨开关生效。
 */

/** 秒点上限（长窗口防响应体膨胀——真实后端出多少看数据分布，Mock 封顶保渲染流畅） */
const MAX_POINTS_PER_SERIES = 1800

/** Host 候选池（按 环境+CAT 哈希取 3~5 台，doc 03「几个 HOSTIP 几张图」） */
const HOST_POOL = ['10.18.100.11', '10.18.100.12', '10.18.100.21', '10.18.101.5', '10.18.101.6', '10.18.102.9', '10.18.103.3']
function hostsFor(key: string): string[] {
  const h = hashSeed(key)
  const n = 3 + (h % 3) // 3~5 台
  const start = h % (HOST_POOL.length - n)
  return HOST_POOL.slice(start, start + n)
}

/**
 * 秒级稀疏点生成：按分钟槽走查——idleProb 概率整段无流量（空白间隙），
 * 有流量时段按 ratePerMin 落点（同秒合并计数），time 升序。
 */
function genSecondPoints(
  seedKey: string,
  startMs: number,
  endMs: number,
  ratePerMin: number,
  idleProb: number,
): LoadingTimePointDto[] {
  const rand = seededRand(seedKey)
  const slotCount = Math.max(1, Math.ceil((endMs - startMs) / 60_000))
  // 长窗口：等比稀释，保每序列 ≤ MAX_POINTS_PER_SERIES
  const keep = Math.min(1, MAX_POINTS_PER_SERIES / (slotCount * Math.max(ratePerMin, 0.5)))
  const secCounts = new Map<number, number>()
  for (let slot = 0; slot < slotCount; slot++) {
    if (rand() < idleProb) continue // 空闲分钟段（空桶素材）
    const k = Math.floor(rand() * ratePerMin * keep * 2)
    for (let j = 0; j < k; j++) {
      const sec = Math.floor((startMs + slot * 60_000 + rand() * 60_000) / 1000)
      secCounts.set(sec, (secCounts.get(sec) ?? 0) + 1)
    }
  }
  return [...secCounts.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([sec, count]) => ({ time: msToWire(sec * 1000), count }))
}

/** 时间窗还原 + 下限保护（窗口异常时兜 1 小时） */
function windowOf(startTime: string, endTime: string): [number, number] {
  const endMs = wireToMs(endTime) || Date.now()
  const startMs = wireToMs(startTime) || endMs - 3600_000
  return [Math.min(startMs, endMs), Math.max(startMs, endMs) || endMs - 3600_000]
}

/* ===== doc 03 接口 A · server_loading/chart（按 IP 秒级请求数，≤2 天） ===== */
registerMock('POST', '/telemetry-hub/api/v1/server_loading/chart', (ctx) => {
  const ro = (ctx.body ?? {}) as unknown as QueryServerLoadingRo
  const [startMs, endMs] = windowOf(ro.startTime, ro.endTime)
  const hosts: ServerLoadingHostDto[] = hostsFor(`${ro.environment}.${ro.serverCategory}`).map((ipaddress, idx) => ({
    ipaddress,
    // 各机流量档位不同（负载均衡观感）
    points: genSecondPoints(`sload.${ro.environment}.${ro.serverCategory}.${ipaddress}`, startMs, endMs, 3 + (idx * 5) % 9, 0.28),
  }))
  return ok({ hosts })
})

/* ===== doc 04 接口 A · txn_loading/chart（秒 + SOURCE_REQ 分线 + ALL 后端合计，≤30 天） ===== */
const TXN_SOURCES = ['EAP', 'MCS', 'OHT', 'AMHS', 'CRANE']

registerMock('POST', '/telemetry-hub/api/v1/txn_loading/chart', (ctx) => {
  const ro = (ctx.body ?? {}) as unknown as QueryMESTxnLoadingRo
  const [startMs, endMs] = windowOf(ro.startTime, ro.endTime)
  // 秒 → {sourceReq → count}
  const merged = new Map<number, Map<string, number>>()
  TXN_SOURCES.forEach((sourceReq, idx) => {
    const points = genSecondPoints(`txn.${ro.environment}.${sourceReq}`, startMs, endMs, 1 + (idx * 3) % 5, 0.4)
    for (const p of points) {
      const sec = wireToMs(p.time)
      const bySource = merged.get(sec) ?? new Map<string, number>()
      bySource.set(sourceReq, (bySource.get(sourceReq) ?? 0) + p.count)
      merged.set(sec, bySource)
    }
  })
  const points: MESTxnLoadingPointDto[] = [...merged.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([sec, bySource]) => {
      const countBySource: MESTxnLoadingSourceCountDto[] = [...bySource.entries()].map(([sourceReq, count]) => ({
        sourceReq,
        count,
      }))
      // ALL = 后端合计项（doc 04 §5.1 注：前端直接取用、不自行求和）
      countBySource.push({ sourceReq: 'ALL', count: countBySource.reduce((s, c) => s + c.count, 0) })
      return { time: msToWire(sec), countBySource }
    })
  const data: MESTxnLoadingDto = { environment: ro.environment, points }
  return ok(data)
})

/* ===== doc 05 接口 A · txn_loading_balance/chart（按 IP 秒级合计，rcvOnly 决定范围，≤30 天） ===== */
registerMock('POST', '/telemetry-hub/api/v1/txn_loading_balance/chart', (ctx) => {
  const ro = (ctx.body ?? {}) as unknown as QueryMESTxnLoadingBalanceRo
  const [startMs, endMs] = windowOf(ro.startTime, ro.endTime)
  // rcvOnly=false 含 REPLY：流量上探 + 突发更密（开关效果肉眼可辨）
  const boost = ro.rcvOnly === false ? 1.6 : 1
  const hosts: ServerLoadingHostDto[] = hostsFor(`${ro.environment}.balance`).map((ipaddress, idx) => ({
    ipaddress,
    points: genSecondPoints(
      `bal.${ro.environment}.${ipaddress}.${ro.rcvOnly === false ? 'all' : 'rcv'}`,
      startMs,
      endMs,
      (3 + (idx * 5) % 9) * boost,
      0.28,
    ),
  }))
  return ok({ environment: ro.environment, hosts })
})
