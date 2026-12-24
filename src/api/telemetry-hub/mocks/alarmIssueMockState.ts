import { hashSeed, msToWire, seededRand } from './perfMockUtils'

import type { LogMonitorAlarmDetailDto } from '../types/logMonitorAlarmTypes'
import type { ServerHangMonitorDetailDto } from '../types/srvHangMonitorAlarmTypes'

/**
 * 模块 2 · 告警展示 Mock 公共状态（2026-12-24 新建，Mock 先行）：
 * monitor-alarm 写入的两张告警状态表（FvLogMonitorAlarmState / FvSrvHangMonitorAlarmState）的内存行，
 * 供 logMonitorAlarmMock / srvHangMonitorAlarmMock / dashboardMock 三份 handler 共用——在展示页解决 issue 后
 * Dashboard 的未解决计数同步下降，与真实后端「同读两张状态表」一致。
 * 不注册任何 handler。内存态即 wire 视角：时间字段说 yyyyMMddHHmmss、零值空串，解码归请求层。
 * 种子相对「今天」铺开（确定性伪随机：同一次加载内刷新不漂移）：含今日行（dailyCnt / dailyResolvedCnt 素材）、
 * 30 天窗口内的已解决 / 未解决行、以及一组只落在 31~55 天前的旧行（previousDays 调到 60 才进汇总窗口）。
 */

const DAY_MS = 86_400_000

/** 加载时刻与今日零点：种子时间的基准 */
const NOW_MS = Date.now()
const TODAY_START_MS = new Date(new Date(NOW_MS).setHours(0, 0, 0, 0)).getTime()

/** dayOffset 天前那天的 frac 时刻；当天（0）落在今日零点 ~ 当前时刻之间，保证不晚于「现在」 */
function at(dayOffset: number, frac: number): number {
  return dayOffset === 0
    ? TODAY_START_MS + Math.max(1000, (NOW_MS - TODAY_START_MS) * frac)
    : TODAY_START_MS - dayOffset * DAY_MS + Math.floor(frac * DAY_MS)
}

/** 审计 / 处置时刻：Mock 扮演后端说 wire */
export function nowWire(): string {
  return msToWire(Date.now())
}

/** 当前登录用户（处置人）：取登录会话持久化的用户名，未登录回落 MOCK_USER */
export function currentUser(): string {
  try {
    return JSON.parse(localStorage.getItem('vui.auth') ?? '').user?.userName ?? 'MOCK_USER'
  } catch {
    return 'MOCK_USER'
  }
}

function hash8(s: string): string {
  return (hashSeed(s) >>> 0).toString(16).padStart(8, '0')
}

/** 块 / 行标识末段的 17 位毫秒串 */
function ms17(ms: number): string {
  return `${msToWire(ms)}${String(ms % 1000).padStart(3, '0')}`
}

const IPS: Record<string, string[]> = {
  PROD: ['10.18.100.1', '10.18.100.2'],
  PIRUN: ['10.18.101.5'],
}

const RESOLVED_COMMENTS = [
  '数据库连接池已刷新，后续观察无新增告警',
  '误报：维护窗口内的预期重试，已通知开发确认',
  '对应的 Job 已手工重排，队列恢复正常',
  '网络侧更换了故障网线，通信重试不再出现',
]
const RESOLVED_USERS = ['MORRISLI', 'TANYU']

/* ===== 关键字告警状态表 ===== */

/** 内部行：Dto + 内部键（不出参） */
export interface KeywordRow extends LogMonitorAlarmDetailDto {
  /** 内部主键：排序第二键（ReportTime 倒序、ID 倒序） */
  id: number
  /** 等级行内快照（明细出参不带，汇总按组取 MAX） */
  priority: string
  /** 所属块：Alarm Log 下载按块去重计数 */
  blockId: string
  /** 最近一次发通知的时刻（同组各行同值，汇总取 MAX） */
  lastAlarmTime: string
}

/** 块首行样本（More Info「解析后的请求参数」演武场）：0 = 真实 ORA-Monitor 行、1 = 标准 API2、
 *  2 = 自动 Rule、3 = TXN（:>>T）、4 = XML（XMLDATA）——形态取自附录 A 四样例 */
const RULE_MESSAGES = [
  'FwEventManager:message to process: :>>L FwSrvExecuteRuleTxn ruleName="CHECKPPIDIDLETIMEINTERVALRULE" attributes={ { class=ASSOC { class=A1 "PARAMETER" } { class=A1 "VALUE" } } { "USERID" "SYSTEM" }  }',
  '08/18/26 10:15:32.120 FABsrv.63: FwEventManager:message to process: :>>L FwSrvExecuteRuleTxn msgTag=_INBOX.0A14232E.5C00D2590D367AF20D.1 ruleName=AMAJPJIJORULE attributes={ { class=ASSOC { class=A1 "PARAMETER" } { class=A1 "VALUE" } } { "USERID" "AMAS2" } { "EQPID" "ADUMA01" } { "TRACKINGUNIT" "Lot" } { "CARRIERID" "FPB08765" } { "BATCHSIZE" "1" } { "DISPATCHCOUNT" "1" } { "FPB08765" "LOTID=A672780 PORTID=ADUMA01_P1 NEWPORTID= NEWCARRIERID=" } { "APPLICATION" "IUI" } { "BATCHTYPE" "BatchRun" } { "SAVEHISTORY" "T" } { "PUBLISHCHANGE" "F" } { "COMMENT" "Skip Dummy for WipControl" } { "SIMULATION" "F" } { "TXNNAME" "JobPreparation" } { "TXNTIME" "20260811171949" } { "TID" "AMA_10.20.34.23_1312612287" } }',
  '08/18/26 10:16:02.004 FABsrv.63: FwEventManager:message to process: :>>L FwSrvExecuteRuleTxn subjectName= msgTag= securityContext= tid= sendAck=F isSecure=F systemLevelObjects={ } allReferences={ } dirtySubObjects={ } defaultPartitionId=-1 ruleName=POST lotId=A031178 eqpId=ATTAL01 attributes={ { "FWCLIENT" "FwSrv" } { "PLAN" "ATNC100005L1P1A01.2" } { "PRODUCT" "T0314A.2" } { "SEQUENCE" "029500.1.029500" } { "STEP" "S-T-TKAL-B-01.0" } { "TIMESTAMP" "3025" } { "USER" "EAP" } }',
  '08/18/26 10:16:41.990 FABsrv.63: FwEventManager:message to process: :>>T FwFetchWhereTxn @0 { subjectName A1 "XsiteWorkOrder" msgTag A1 "" sendAck B1 FALSE isSecure B1 FALSE systemLevelObjects C1 { } allReferences C1 { } dirtySubObjects C1 { } }',
  '08/18/26 10:17:15.250 FABsrv.63: FwEventManager:message to process: :>>L FwSrvExecuteRuleTxn msgTag=FWSRVdefault,XMLCOMMSRV_SEND_BOX ruleName="EAPReqJobInEx" attributes={ { class=ASSOC { class=A1 "XMLDATA" } { class=A1 "<msg><srvMethod>EAPReqJobInEx</srvMethod><userId>EAP</userId><eqpId>ASCRC10</eqpId><lotInfo><lotId>A66T046</lotId></lotInfo></msg>" } } }',
]

/** 命中行原文样本（Issue Message 列截断 + 悬停全文素材） */
const ISSUE_MESSAGES = [
  'FwDBAccess::executeSQL: ORA-01017: invalid username/password; logon denied for schema FAB; connection pool refresh failed, verify credentials',
  'JobQueue depth 128 exceeded threshold 100 (site PROD, eqp ADUMA01, lot A672780), dispatch paused until depth drops below 80',
  'COMM retry 5/5 failed: peer 10.18.100.2 did not ack within 30000ms, message requeued to dead-letter box',
  'LotHold check timeout: rule LOTHOLDTIMEOUTRULE ran 45210ms, expected under 5000ms',
  'FwDBAccess::executeSQL: ORA-12170: TNS:Connect timeout occurred while opening connection to (DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=ora-fab-01)(PORT=1521))(CONNECT_DATA=(SERVICE_NAME=FAB))); ORA-12170: TNS:Connect timeout occurred; ORA-12170: TNS:Connect timeout occurred while opening connection',
]

interface KeywordGroup {
  environment: string
  item: string
  priority: string
  ruleName: string
  count: number
  /** 只落在 31~55 天前（默认 30 天窗口外） */
  old?: boolean
}

const KEYWORD_GROUPS: KeywordGroup[] = [
  { environment: 'PROD', item: 'EAP-JobQueue', priority: 'P1', ruleName: 'JOBQUEUEDEPTHRULE', count: 9 },
  { environment: 'PROD', item: 'ORA-Monitor', priority: 'P1', ruleName: 'CHECKPPIDIDLETIMEINTERVALRULE', count: 6 },
  { environment: 'PROD', item: 'LotHold-Watcher', priority: 'P2', ruleName: 'LOTHOLDTIMEOUTRULE', count: 5 },
  { environment: 'PIRUN', item: 'EAP-JobQueue', priority: 'P3', ruleName: 'JOBQUEUEDEPTHRULE', count: 8 },
  { environment: 'PIRUN', item: 'COMM-Retry', priority: 'P4', ruleName: 'COMMRETRYRULE', count: 4 },
  { environment: 'PROD', item: 'Carrier-Tracking', priority: 'P3', ruleName: 'CARRIERLOSTTRACKRULE', count: 4, old: true },
]

let seq = 0

export const keywordRows: KeywordRow[] = KEYWORD_GROUPS.flatMap((g) => {
  const ips = IPS[g.environment] ?? ['10.18.100.1']
  let prevBlockId = ''
  return Array.from({ length: g.count }, (_, i) => {
    const rand = seededRand(`kw.${g.environment}.${g.item}.${i}`)
    seq += 1
    // 每 4 条保证一条今日行（今日计数素材）；旧行组整体落在 31~55 天前
    const dayOffset = g.old ? 31 + Math.floor(rand() * 25) : i % 4 === 0 ? 0 : Math.floor(rand() * 29)
    const reportMs = at(dayOffset, 0.05 + rand() * 0.9)
    const issueMs = reportMs - (5 + Math.floor(rand() * 600)) * 1000
    // 已解决比例约三分之一；今日首行恒未解决（Resolve 演练素材）
    const resolved = i !== 0 && rand() < 0.34
    const resolvedMs = Math.min(NOW_MS, reportMs + (60 + rand() * 3600) * 1000)
    const alarmed = rand() < 0.8
    const ip = ips[i % ips.length] ?? '10.18.100.1'
    const lineId = `${g.environment}_${ip}_${hash8(`${g.item}.${i}`)}_8012000_${ms17(issueMs)}`
    // 每 3 条与上一条同块（演示「多选 N 条 issue 只算 1 个块」）
    const blockId = i > 0 && i % 3 === 0 ? prevBlockId : `${g.environment}_FABsrv.${10 + (i % 5)}_${lineId}`
    prevBlockId = blockId
    return {
      id: seq,
      issueId: `${lineId}|${g.item}`,
      environment: g.environment,
      item: g.item,
      priority: g.priority,
      lotId: rand() < 0.15 ? '' : `A6727${80 + i}`,
      ruleName: g.ruleName,
      hostIpAddress: ip,
      ruleMessage: RULE_MESSAGES[i % RULE_MESSAGES.length] ?? '',
      issueMessage: ISSUE_MESSAGES[i % ISSUE_MESSAGES.length] ?? '',
      tId: rand() < 0.15 ? '' : `AMA_${ip}_${1312612287 + i}`,
      issueTime: msToWire(issueMs),
      reportTime: msToWire(reportMs),
      resolvedTime: resolved ? msToWire(resolvedMs) : '',
      resolvedUser: resolved ? (RESOLVED_USERS[i % RESOLVED_USERS.length] ?? 'MORRISLI') : '',
      resolvedComment: resolved ? (RESOLVED_COMMENTS[i % RESOLVED_COMMENTS.length] ?? '') : '',
      alarmed,
      blockId,
      lastAlarmTime: alarmed ? msToWire(reportMs + 30_000) : '',
    }
  })
})

/* ===== Server Hang 告警状态表 ===== */

/** 内部行：Dto + 内部键（不出参） */
export interface HangRow extends ServerHangMonitorDetailDto {
  id: number
  blockId: string
}

export const HANG_ISSUE_TYPES = ['Server Hang', 'Endless Rule', 'Rule Recovered'] as const

const HANG_RULES = ['EAPReqJobInEx', 'LotTrackSync', 'WipMoveTxn', 'CarrierBindTxn', 'FwFetchWhereTxn', 'RecipeVerifyTxn']

interface HangSpec {
  environment: string
  /** 'recovered' = B 类 Endless Rule 闭合后原位改成 Rule Recovered（系统自动写处置三列） */
  kind: 'Server Hang' | 'Endless Rule' | 'recovered'
  count: number
}

const HANG_SPECS: HangSpec[] = [
  { environment: 'PROD', kind: 'Server Hang', count: 5 },
  { environment: 'PROD', kind: 'Endless Rule', count: 4 },
  { environment: 'PIRUN', kind: 'Server Hang', count: 4 },
  { environment: 'PIRUN', kind: 'Endless Rule', count: 4 },
  { environment: 'PIRUN', kind: 'recovered', count: 2 },
]

export const hangRows: HangRow[] = HANG_SPECS.flatMap((s) => {
  const ips = IPS[s.environment] ?? ['10.18.100.1']
  return Array.from({ length: s.count }, (_, i) => {
    const rand = seededRand(`hang.${s.environment}.${s.kind}.${i}`)
    seq += 1
    const dayOffset = Math.floor(rand() * 21)
    const issueMs = at(dayOffset, 0.05 + rand() * 0.9)
    const reportMs = issueMs + (s.kind === 'Server Hang' ? 120 : 1800) * 1000
    const ip = ips[i % ips.length] ?? '10.18.100.1'
    const lineId = `${s.environment}_${ip}_${hash8(`${s.kind}.${i}`)}_8012000_${ms17(issueMs)}`
    const blockId = `${s.environment}_FABsrv.1${i % 5}_${lineId}`
    // A 类结果文档 _id = END_LINE_ID|Server Hang；B 类（含恢复行）= BlockId|Endless Rule
    const issueId = s.kind === 'Server Hang' ? `${lineId}|Server Hang` : `${blockId}|Endless Rule`
    // 恢复行：系统自动处置（处置人 System、备注 Rule Recovered）；其余 Endless Rule 每 4 条一条人工已解决
    const recovered = s.kind === 'recovered'
    const resolved = recovered || (s.kind === 'Endless Rule' && i % 4 === 3)
    const ruleName = HANG_RULES[i % HANG_RULES.length] ?? 'EAPReqJobInEx'
    return {
      id: seq,
      issueId,
      environment: s.environment,
      priority: s.environment === 'PROD' ? 'P1' : 'P3',
      hostIpAddress: ip,
      maxDelay: s.environment === 'PROD' ? 120 : 300,
      maxRuleCost: s.environment === 'PROD' ? 1800 : 3600,
      issueType: recovered ? 'Rule Recovered' : s.kind,
      serverId: `FABsrv.1${i % 5}`,
      ruleName,
      ruleMessage: `FwEventManager:message to process: :>>L FwSrvExecuteRuleTxn ruleName="${ruleName}" attributes={ { class=ASSOC { class=A1 "PARAMETER" } { class=A1 "VALUE" } } { "USERID" "SYSTEM" } }`,
      tId: `AMA_${ip}_${1312613300 + i}`,
      issueTime: msToWire(issueMs),
      reportTime: msToWire(Math.min(NOW_MS, reportMs)),
      alarmed: true,
      resolvedTime: resolved ? msToWire(Math.min(NOW_MS, reportMs + 600_000)) : '',
      resolvedUser: resolved ? (recovered ? 'System' : 'MORRISLI') : '',
      resolvedComment: resolved ? (recovered ? 'Rule Recovered' : '对应的 Rule 已跑完，日志恢复写入') : '',
      blockId,
    }
  })
})

/** 出参：剥内部键 + 深拷贝（防消费方引用改动污染内存态） */
export function toKeywordDto(r: KeywordRow, blankOsFields = false): LogMonitorAlarmDetailDto {
  if (!blankOsFields) {
    const { id: _id, blockId: _blockId, lastAlarmTime: _last, priority: _priority, ...dto } = r
    return { ...dto }
  }
  // 解决提交后「日志源补齐失败」的降级形态：OS 五字段回空串（前端须保留列表里已有的原值）
  return {
    environment: r.environment,
    item: r.item,
    lotId: '',
    ruleName: r.ruleName,
    hostIpAddress: '',
    ruleMessage: '',
    issueMessage: '',
    tId: '',
    issueTime: r.issueTime,
    reportTime: r.reportTime,
    resolvedTime: r.resolvedTime,
    resolvedUser: r.resolvedUser,
    resolvedComment: r.resolvedComment,
    alarmed: r.alarmed,
    issueId: r.issueId,
  }
}

export function toHangDto(r: HangRow, blankOsFields = false): ServerHangMonitorDetailDto {
  const { id: _id, blockId: _blockId, ...dto } = r
  if (!blankOsFields) return { ...dto }
  return { ...dto, hostIpAddress: '', serverId: '', ruleMessage: '', tId: '' }
}
