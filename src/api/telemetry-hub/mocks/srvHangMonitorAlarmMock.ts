import { registerMock } from '@/shared/api/mock'

import { currentUser, hangRows, nowWire, toHangDto } from './alarmIssueMockState'
import { fail, msToWire, ok } from './perfMockUtils'

import type {
  ResolveServerHangMonitorAlarmRo,
  ServerHangMonitorDetailDto,
} from '../types/srvHangMonitorAlarmTypes'
import type { PageDto } from '../types/types'

/**
 * MES Server Hang 告警展示 Mock（telemetry-hub 服务，模块2 · 06 冻结 v1.0.0；后端 2026-12 实现，出入以其为准）。
 * 出参统一壳 { code, success, errMsg, data, txId }；业务失败 success:false + errMsg。
 * 内存态在 ./alarmIssueMockState（与 05 / 07 两份 mock 共用）。Alarm Log 下载走 logMonitorAlarmMock 的
 * log/download（后端两类告警共用一个下载接口）。
 * - detail_info/page：IssueTime 落在含今天共 previousDays 个自然日的窗口内（空按 30、1~60）、environment 空不限；
 *   已解决与未解决都返回；reportTime 倒序 + ID 倒序；pageSize 后端口径=缺省 10、上限 500、越界截断不报码；
 * - resolve：issueId 整串等值定位、只更新未解决的行、写处置三列，出参=实际被更新的行；
 *   一条都没更新报 LogMonitorIssueNotFound；每 3 条一条演「日志源补齐失败 → OS 四字段回空串」。
 */

const DAY_MS = 86_400_000
const ISSUE_IDS_LIMIT = 500

/* ===== 1 · 明细分页 ===== */
registerMock('GET', '/telemetry-hub/api/v1/srv_hang_monitor/detail_info/page', ({ params }) => {
  const environment = params?.environment === undefined ? '' : String(params.environment)
  let days = Number(params?.previousDays)
  if (params?.previousDays === undefined || params?.previousDays === '' || Number.isNaN(days)) days = 30
  if (!Number.isInteger(days) || days < 1 || days > 60) {
    return fail(`参数 previousDays 取值超出允许范围（ParameterOutOfRange）：${String(params?.previousDays)}，允许 1~60 的整数`)
  }
  let pageIndex = Number(params?.pageIndex)
  if (!Number.isInteger(pageIndex) || pageIndex < 1) pageIndex = 1
  let pageSize = Number(params?.pageSize)
  if (!Number.isInteger(pageSize) || pageSize < 1) pageSize = 10
  pageSize = Math.min(pageSize, 500)

  // 窗口按 IssueTime（问题发生时间）过滤：起点（今天 −(N−1) 天）00:00:00 ~ 明天 00:00:00（半开）；
  // wire 串同长，字典序即时序
  const todayStart = new Date(new Date().setHours(0, 0, 0, 0)).getTime()
  const start = msToWire(todayStart - (days - 1) * DAY_MS)
  const end = msToWire(todayStart + DAY_MS)

  const rows = hangRows
    .filter((r) => (!environment || r.environment === environment) && r.issueTime >= start && r.issueTime < end)
    .sort((a, b) => b.reportTime.localeCompare(a.reportTime) || b.id - a.id)
  const totalSize = rows.length
  const totalPage = Math.max(1, Math.ceil(totalSize / pageSize))
  const page = Math.min(pageIndex, totalPage)
  const data: ServerHangMonitorDetailDto[] = rows.slice((page - 1) * pageSize, page * pageSize).map((r) => toHangDto(r))
  const result: PageDto<ServerHangMonitorDetailDto> = { pageIndex: page, pageSize, totalSize, totalPage, data }
  return ok(result)
})

/* ===== 2 · 解决提交 ===== */
registerMock('POST', '/telemetry-hub/api/v1/srv_hang_monitor/resolve', ({ body }) => {
  const ro = (body ?? {}) as unknown as ResolveServerHangMonitorAlarmRo
  const ids = Array.isArray(ro.issueIds) ? ro.issueIds.map(String) : []
  if (!ids.length || ids.some((x) => !x.trim())) return fail('参数 issueIds 必填（ParameterRequired）')
  if (new Set(ids).size > ISSUE_IDS_LIMIT) return fail(`参数 issueIds 数量超限（InvalidParameterValue）：${new Set(ids).size}，最多 ${ISSUE_IDS_LIMIT}`)
  const comment = String(ro.resolvedComment ?? '').trim()
  if (!comment) return fail('参数 resolvedComment 必填（ParameterRequired）')

  // issueId 整串等值定位、不拆段
  const wanted = new Set(ids)
  const hits = hangRows.filter((r) => wanted.has(r.issueId) && !r.resolvedTime)
  if (!hits.length) return fail('勾选的 issue 不存在或已被解决（LogMonitorIssueNotFound）')
  const resolvedAt = nowWire()
  const user = currentUser()
  for (const r of hits) {
    r.resolvedTime = resolvedAt
    r.resolvedUser = user
    r.resolvedComment = comment
  }
  return ok(hits.map((r, i) => toHangDto(r, i % 3 === 2)))
})
