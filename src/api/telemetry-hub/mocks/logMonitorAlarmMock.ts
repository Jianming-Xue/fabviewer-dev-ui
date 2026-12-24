import { strToU8, zipSync } from 'fflate'

import { registerMock } from '@/shared/api/mock'

import { currentUser, hangRows, keywordRows, nowWire, toKeywordDto } from './alarmIssueMockState'
import { fail, msToWire, ok } from './perfMockUtils'

import type {
  DownloadLogMonitorAlarmRo,
  LogMonitorAlarmDetailDto,
  LogMonitorSummaryInfoDto,
  MonitorIssueType,
  ResolveLogMonitorAlarmRo,
} from '../types/logMonitorAlarmTypes'
import type { PageDto } from '../types/types'

/**
 * MES 关键字告警展示 Mock（telemetry-hub 服务，模块2 · 05 冻结 v1.0.0；后端 2026-12 实现，出入以其为准）。
 * 出参统一壳 { code, success, errMsg, data, txId }（txId 回显——Mock 无请求头上下文恒空串）；业务失败
 * success:false + errMsg，前端只消费 errMsg。内存态在 ./alarmIssueMockState（与 06 / 07 两份 mock 共用）。
 * - summary_info/list：含今天共 previousDays 个自然日（空按 30、1~60）按 reportTime 过滤，Environment + Item 分组；
 * - detail_info/page：该组全量 issue（不受窗口约束）、reportTime 倒序 + ID 倒序、resolved=true 只取未解决；
 *   pageSize 后端口径=缺省 10、上限 500、越界截断不报码；
 * - resolve：只更新未解决的行、写处置三列（整批同刻），出参=实际被更新的行；一条都没更新报
 *   LogMonitorIssueNotFound；每 3 条一条演「日志源补齐失败 → OS 五字段回空串」；
 * - log/download：fflate 现场打 zip，handler 直回 Blob（不走统一壳，与真实分支文件流同口径）；
 *   issueType 必填且只认四取值，按块去重后超过 10 块报 LogMonitorDownloadBlockLimitExceeded（回失败外壳）。
 */

const DAY_MS = 86_400_000
const ISSUE_TYPES: readonly MonitorIssueType[] = ['Keyword', 'Server Hang', 'Endless Rule', 'Rule Recovered']
/** 单次下载按块去重后的上限（与后端 alarmLogDownloadBlockLimit 同值） */
const DOWNLOAD_BLOCK_LIMIT = 10
/** issueIds 去重后的上限（后端 = 分页上限 500） */
const ISSUE_IDS_LIMIT = 500

/* ===== 1 · 汇总 ===== */
registerMock('GET', '/telemetry-hub/api/v1/log_monitor/summary_info/list', ({ params }) => {
  const environment = params?.environment === undefined ? '' : String(params.environment)
  let days = Number(params?.previousDays)
  if (params?.previousDays === undefined || params?.previousDays === '' || Number.isNaN(days)) days = 30
  if (!Number.isInteger(days) || days < 1 || days > 60) {
    return fail(`参数 previousDays 取值超出允许范围（ParameterOutOfRange）：${String(params?.previousDays)}，允许 1~60 的整数`)
  }
  const todayStart = new Date(new Date().setHours(0, 0, 0, 0)).getTime()
  // 窗口：起点（今天 −(N−1) 天）00:00:00 ~ 终点明天 00:00:00（半开）；wire 串同长，字典序即时序
  const startWire = msToWire(todayStart - (days - 1) * DAY_MS)
  const endWire = msToWire(todayStart + DAY_MS)
  const todayWire = msToWire(todayStart)

  const groups = new Map<string, LogMonitorSummaryInfoDto>()
  for (const r of keywordRows) {
    if (environment && r.environment !== environment) continue
    if (r.reportTime < startWire || r.reportTime >= endWire) continue
    const key = `${r.environment}\u0000${r.item}`
    let g = groups.get(key)
    if (!g) {
      g = {
        environment: r.environment,
        item: r.item,
        priority: r.priority,
        remainingCnt: 0,
        totalCnt: 0,
        totalResolvedCnt: 0,
        dailyCnt: 0,
        dailyResolvedCnt: 0,
        lastAlarmTime: '',
      }
      groups.set(key, g)
    }
    g.totalCnt += 1
    if (r.resolvedTime) g.totalResolvedCnt += 1
    else g.remainingCnt += 1
    if (r.reportTime >= todayWire) {
      g.dailyCnt += 1
      if (r.resolvedTime) g.dailyResolvedCnt += 1
    }
    if (r.lastAlarmTime > g.lastAlarmTime) g.lastAlarmTime = r.lastAlarmTime
  }
  const data = [...groups.values()].sort(
    (a, b) => a.environment.localeCompare(b.environment) || a.item.localeCompare(b.item),
  )
  return ok(data)
})

/* ===== 2 · 明细分页 ===== */
registerMock('GET', '/telemetry-hub/api/v1/log_monitor/detail_info/page', ({ params }) => {
  const environment = String(params?.environment ?? '').trim()
  const item = String(params?.item ?? '').trim()
  if (!environment) return fail('参数 environment 必填（ParameterRequired）')
  if (!item) return fail('参数 item 必填（ParameterRequired）')
  const onlyUnresolved = params?.resolved === true || params?.resolved === 'true'
  let pageIndex = Number(params?.pageIndex)
  if (!Number.isInteger(pageIndex) || pageIndex < 1) pageIndex = 1
  let pageSize = Number(params?.pageSize)
  if (!Number.isInteger(pageSize) || pageSize < 1) pageSize = 10
  pageSize = Math.min(pageSize, 500)

  const rows = keywordRows
    .filter((r) => r.environment === environment && r.item === item && (!onlyUnresolved || !r.resolvedTime))
    .sort((a, b) => b.reportTime.localeCompare(a.reportTime) || b.id - a.id)
  const totalSize = rows.length
  const totalPage = Math.max(1, Math.ceil(totalSize / pageSize))
  const page = Math.min(pageIndex, totalPage)
  const data: LogMonitorAlarmDetailDto[] = rows.slice((page - 1) * pageSize, page * pageSize).map((r) => toKeywordDto(r))
  const result: PageDto<LogMonitorAlarmDetailDto> = { pageIndex: page, pageSize, totalSize, totalPage, data }
  return ok(result)
})

/* ===== 3 · 解决提交 ===== */
registerMock('POST', '/telemetry-hub/api/v1/log_monitor/resolve', ({ body }) => {
  const ro = (body ?? {}) as unknown as ResolveLogMonitorAlarmRo
  const ids = Array.isArray(ro.issueIds) ? ro.issueIds.map(String) : []
  if (!ids.length || ids.some((x) => !x.trim())) return fail('参数 issueIds 必填（ParameterRequired）')
  if (new Set(ids).size > ISSUE_IDS_LIMIT) return fail(`参数 issueIds 数量超限（InvalidParameterValue）：${new Set(ids).size}，最多 ${ISSUE_IDS_LIMIT}`)
  // 关键字 issueId 须能按首个竖线拆成 LineId + Item 两段
  if (ids.some((x) => !x.includes('|'))) return fail('参数 issueIds 含不合法的标识（IssueIdInvalid）')
  const comment = String(ro.resolvedComment ?? '').trim()
  if (!comment) return fail('参数 resolvedComment 必填（ParameterRequired）')

  const wanted = new Set(ids)
  const hits = keywordRows.filter((r) => wanted.has(r.issueId) && !r.resolvedTime)
  // 全员已被解决 ⇒ 报错，不返回空数组（否则用户以为没生效）
  if (!hits.length) return fail('勾选的 issue 不存在或已被解决（LogMonitorIssueNotFound）')
  const resolvedAt = nowWire()
  const user = currentUser()
  for (const r of hits) {
    r.resolvedTime = resolvedAt
    r.resolvedUser = user
    r.resolvedComment = comment
  }
  // 每 3 条一条演「事务已提交、日志源补齐失败」：OS 五字段回空串
  return ok(hits.map((r, i) => toKeywordDto(r, i % 3 === 2)))
})

/* ===== 4 · Alarm Log 下载（关键字 / Server Hang 两类告警共用一个接口） ===== */

/** 一个块的整块行日志（Mock 现场生成 30 行，首行即块首行格式） */
function blockLog(blockId: string): string {
  const lines: string[] = []
  for (let i = 0; i < 30; i++) {
    lines.push(
      i === 0
        ? `08/18/26 10:15:32.120 FABsrv.63: FwEventManager:message to process: :>>L FwSrvExecuteRuleTxn ruleName="EAPReqJobInEx" attributes={ { class=ASSOC { class=A1 "PARAMETER" } { class=A1 "VALUE" } } { "USERID" "SYSTEM" } }`
        : `08/18/26 10:15:${String(32 + Math.floor(i / 4)).padStart(2, '0')}.${String((i * 37) % 1000).padStart(3, '0')} FABsrv.63: [block ${blockId}] line #${i}`,
    )
  }
  return `${lines.join('\n')}\n`
}

registerMock('POST', '/telemetry-hub/api/v1/log_monitor/log/download', ({ body }) => {
  const ro = (body ?? {}) as unknown as DownloadLogMonitorAlarmRo
  const ids = Array.isArray(ro.issueIds) ? ro.issueIds.map(String) : []
  if (!ids.length || ids.some((x) => !x.trim())) return fail('参数 issueIds 必填（ParameterRequired）')
  const issueType = String(ro.issueType ?? '').trim() as MonitorIssueType
  if (!ISSUE_TYPES.includes(issueType)) {
    return fail(`参数 issueType 取值不合法（InvalidParameterValue）：${issueType || '(空)'}`)
  }
  // 状态表里查不到的 issue 不下载（只记 WARN）；按块去重后计数
  const pool = issueType === 'Keyword'
    ? keywordRows.map((r) => ({ issueId: r.issueId, blockId: r.blockId }))
    : hangRows.map((r) => ({ issueId: r.issueId, blockId: r.blockId }))
  const wanted = new Set(ids)
  const blocks = new Set(pool.filter((r) => wanted.has(r.issueId)).map((r) => r.blockId))
  if (!blocks.size) return fail('没有可下载的块（LogMonitorIssueBlockNotFound）')
  if (blocks.size > DOWNLOAD_BLOCK_LIMIT) {
    return fail(`单次最多下载 ${DOWNLOAD_BLOCK_LIMIT} 个块，本次 ${blocks.size} 个（LogMonitorDownloadBlockLimitExceeded）`)
  }
  // 包内顶层目录 + 每块一份 {blockId}.log（zip 名真实后端走 Content-Disposition，Mock 无响应头、由调用方兜底）
  const stamp = nowWire()
  const files: Record<string, Uint8Array> = {}
  for (const blockId of blocks) files[`MESIssueLog_${stamp}/${blockId}.log`] = strToU8(blockLog(blockId))
  const zipped = zipSync(files)
  return new Blob([zipped as BlobPart], { type: 'application/zip' })
})
