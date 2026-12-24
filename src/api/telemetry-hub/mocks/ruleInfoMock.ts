import { zipSync, strToU8 } from 'fflate'

import { registerMock } from '@/shared/api/mock'

import { decodeCursor, encodeCursor, msToWire, pick, seededRand, wireToMs } from './perfMockUtils'

import type { TelemetryReplyDto, CostBreakDownDto } from '../types/types'
import type {
  DownloadMESRawLogRo,
  MESRuleHangInfoDto,
  MESRuleInfoDto,
  MESRuleLineLogDto,
  QueryMESRuleInfoRo,
} from '../types/ruleInfoTypes'

/**
 * telemetry-hub 服务 Mock · MES Rule 信息检索域（模块 1 · 功能 1，doc 01 冻结 v1.0.0 契约，
 * 2026-12-16 按新契约重写；旧 pageIndex 分页/旧候选六端点退役——候选归 systemMiscMock sys_misc/*）：
 * - 7 rule_info/page：游标逐批（每批 500，条件平铺顶层过滤；确定性种子，刷新不漂移）；
 * - 9 rule_info/detail：游标逐批（每批 500，块首行带 :>>L / :>>T 标志串——模块 1 功能 2 对比区解析演武场）；
 * - 10 rule_info/hang_list：块内 Hang 明细（耗时 >60s 的慢块约两成带 1~3 段，段落在块自身时间窗内；
 *   Server Hang 列入口 2026-12-24 Hang 落库后启用）；
 * - 8 / 11 下载：fflate 现场打 zip，handler 直回 Blob（不走统一壳，与真实分支 raw fetch 口径一致）。
 * 出参统一壳 { code:'OK', success:true, errMsg:'', data, txId:'' }（txId 回显——Mock 无请求头上下文恒空串）。
 * 种子值与 systemMiscMock 候选对齐（PROD/PIRUN、FAB/TEST/ASSY、Lot/Wafer/Cassette、EAP/MCS/SPC）。
 */

const ok = <T>(data: T): TelemetryReplyDto<T> => ({ code: 'OK', success: true, errMsg: '', data, txId: '' })

/* ===== 种子（候选口径 = systemMiscMock Misc Json 值） ===== */

const ENVS = ['PROD', 'PIRUN'] as const
type Env = (typeof ENVS)[number]
const IPS: Record<Env, string[]> = {
  PROD: ['10.18.100.1', '10.18.100.2'],
  PIRUN: ['10.18.101.5'],
}
const CATEGORIES = ['FAB', 'TEST', 'ASSY']
const RULES = ['LOTHOLDRULE', 'EQPSTATUSRULE', 'CARRIERBINDRULE', 'BATCHSTARTRULE', 'PRODUCTCHANGERULE', 'MESHEARTBEATRULE']
const TXNS = ['TXN_LOTMOVE', 'TXN_LOTSTART', 'TXN_EQPSTATUS', 'TXN_CARRIERBIND']
const RESULTS = ['Pass', 'Fail', 'Abort']
const LOCK_OBJECTS = ['Lot', 'Wafer', 'Cassette']
const CALL_SYS = ['EAP', 'MCS', 'SPC']
const ERR_CODES = ['E1001', 'E2103', 'E3050', 'W0004']
const USERS = ['MORRISLI', 'TANYU', 'CHENWEI', 'SYSBATCH']
const HANG_REASONS = ['AMACALL_TIMEOUT', 'DB_LOCK_WAIT', 'EQP_NO_RESPONSE']

const pad = (n: number, w: number): string => String(n).padStart(w, '0')
const hex = (seed: string): string => seededRand(seed)().toString(16).slice(2, 14).padEnd(12, '0')

/* ===== 数据集：~1120 块；62% 落最近 1h（默认窗口即两批游标），其余散布最近 24h ===== */

interface BlockRow extends MESRuleInfoDto {
  /** 过滤用（Dto 无此字段，按 SERVER_CATEGORY term 过滤）；不出参 */
  category: string
  /** 物理文件名（zip 产物命名演示用） */
  fileName: string
}

function buildRow(i: number): BlockRow {
  const env = ENVS[i % ENVS.length] as Env
  const rand = seededRand(`blk.${i}`)
  const category = pick(CATEGORIES, rand)
  const ip = pick(IPS[env], rand)
  const isTxn = rand() < 0.3
  const serverId = `${category}srv.${1 + Math.floor(rand() * 5)}`
  const dense = rand() < 0.62
  const spanMs = dense ? 3600_000 : 24 * 3600_000
  const startMs = Date.now() - Math.floor(rand() * spanMs)
  const cost = Math.round(50 + rand() * 480_000)
  const multi = <T,>(gen: () => T): T[] => (rand() < 0.25 ? [gen(), gen()] : [gen()])
  const result = rand() < 0.8 ? 'Pass' : rand() < 0.5 ? 'CANCELRULE' : pick(RESULTS, rand)
  const blockId = `${env}_${ip}_${serverId}_${hex(`id.${i}`)}_${8000 + i}_${msToWire(startMs)}`
  const fileName = `${serverId}.log.${1 + Math.floor(rand() * 2)}`
  const summary = Math.round(cost * 0.82)
  const breakdown: CostBreakDownDto[] = [
    ...LOCK_OBJECTS.filter(() => rand() < 0.45).map((o) => ({ item: o, group: 'LOCK', summary: Math.round(summary * (0.3 + rand())) })),
    ...CALL_SYS.filter(() => rand() < 0.45).map((c) => ({ item: c, group: 'CALL', summary: Math.round(summary * (0.3 + rand())) })),
  ]
  return {
    blockId,
    startLineId: `${env}_${ip}_${serverId}_${8000 + i}_${msToWire(startMs)}`,
    environment: env,
    ipaddress: ip,
    serverId,
    category,
    fileName,
    ruleName: isTxn ? pick(TXNS, rand) : pick(RULES, rand),
    requestType: isTxn ? 'TXN' : 'Rule',
    startTime: msToWire(startMs),
    endTime: msToWire(startMs + cost),
    ruleResult: result,
    // TID 真实形态 AMA_<HostIP>_<10 位序列>（后端解析样例 AMA_10.20.34.23_1312612287，26 字；2026-12-24 对齐——
    // 原 11 字短值是编的，结果表 TID 列「超 20 字缩写 + 复制钮」在 Mock 上根本触发不了）
    tid: `AMA_${ip}_${100_000_000 + Math.floor(rand() * 899_999_999)}`,
    errorCode: rand() < 0.3 ? multi(() => pick(ERR_CODES, rand)) : [],
    eqpId: multi(() => `CT${pick(['BC', 'GR', 'PR'], rand)}${pad(1 + Math.floor(rand() * 40), 2)}`),
    lotId: multi(() => `P${pad(100_000_000 + Math.floor(rand() * 899_999_999), 9)}`),
    carrierId: multi(() => `FOSB${pad(100_000 + Math.floor(rand() * 899_999), 6)}`),
    userId: multi(() => pick(USERS, rand)),
    totalCostTime: cost,
    costSummary: summary,
    unaccountedCost: Math.max(0, cost - summary),
    execStatus: rand() < 0.06 ? '进行中' : rand() < 0.05 ? '中断' : rand() < 0.04 ? '超时封口' : '已完成',
    // Server Hang（2026-12-24 Hang 落库、列入口启用）：慢块更易挂起——耗时 >60s 的块约两成带 1~3 段，其余不带
    hangCount: cost > 60_000 && rand() < 0.2 ? 1 + Math.floor(rand() * 3) : 0,
    costBreakDown: breakdown,
  }
}

const ALL_ROWS: BlockRow[] = Array.from({ length: 1120 }, (_, i) => buildRow(i)).sort(
  (a, b) => a.startTime.localeCompare(b.startTime) || a.blockId.localeCompare(b.blockId),
)
const ROW_BY_BLOCK = new Map(ALL_ROWS.map((r) => [r.blockId, r]))
const ROW_BY_START_LINE = new Map(ALL_ROWS.map((r) => [r.startLineId, r]))

/* ===== 星号规则（ABC 精确 / ABC* 前缀；非法形态已被前端即时校验拦截，Mock 宽松处理） ===== */

function starMatch(value: string, pattern: string): boolean {
  if (!pattern) return true
  if (pattern.endsWith('*')) return value.startsWith(pattern.slice(0, -1))
  return value === pattern
}

/** 单值条件命中：块侧多值任一命中即算。入参**设计即单值字符串**（2026-12-24 用户确认，真实后端同口径——
 *  传数组整单拒收，见 page handler；空串=不带条件，设计上没有「为空」过滤） */
function anyMatch(values: string[], cond: string | undefined): boolean {
  return !!cond && values.some((v) => starMatch(v, cond))
}

/** 只收单值字符串的四个入参（块侧多值、入参单值；尾星前缀可用） */
const SINGLE_VALUE_KEYS = ['eqpId', 'carrierId', 'lotId', 'ipaddress'] as const

/** 接口 7 过滤（doc §5.1 全字段；serverCategory 为块侧 SERVER_CATEGORY term） */
function applyFilters(rows: BlockRow[], p: QueryMESRuleInfoRo): BlockRow[] {
  return rows.filter((r) => {
    if (p.environment && r.environment !== p.environment) return false
    if (p.serverCategory && r.category !== p.serverCategory) return false
    if (p.serverId?.length && !p.serverId.includes(r.serverId)) return false
    if (p.ipaddress && r.ipaddress !== p.ipaddress) return false
    if (p.ruleName && r.ruleName !== p.ruleName) return false
    if (p.tid && r.tid !== p.tid) return false
    if (p.eqpId && !anyMatch(r.eqpId, p.eqpId)) return false
    if (p.carrierId && !anyMatch(r.carrierId, p.carrierId)) return false
    if (p.lotId && !anyMatch(r.lotId, p.lotId)) return false
    if (p.userId && !r.userId.includes(p.userId)) return false
    if (p.errorCode && !r.errorCode.includes(p.errorCode)) return false
    if (p.ruleResult && r.ruleResult !== p.ruleResult) return false
    if (r.totalCostTime < p.minRuleCost * 1000 || r.totalCostTime > p.maxRuleCost * 1000) return false
    if (r.startTime < p.startTime || r.startTime > p.endTime) return false
    return true
  })
}

/* ===== 7 · rule_info/page（游标逐批 500；排序 START_TIME + _id，descTime 控方向） ===== */

const PAGE_BATCH = 500

registerMock('POST', '/telemetry-hub/api/v1/rule_info/page', ({ body }) => {
  const p = (body ?? {}) as unknown as QueryMESRuleInfoRo
  // 单值入参传了数组等非字符串 → 整单拒收（真实后端口径：InvalidParameter「参数 body 非法」）
  const raw = (body ?? {}) as Record<string, unknown>
  if (SINGLE_VALUE_KEYS.some((k) => raw[k] !== undefined && typeof raw[k] !== 'string')) {
    return { code: 'InvalidParameter', success: false, errMsg: '参数 body 非法', data: null, txId: '' }
  }
  const offset = decodeCursor(p.cursor)
  let hit = applyFilters(ALL_ROWS, p)
  if (p.descTime) hit = [...hit].reverse()
  const batch = hit.slice(offset, offset + PAGE_BATCH)
  const next = offset + PAGE_BATCH
  return ok<{ contents: MESRuleInfoDto[]; cursor: string }>({
    contents: batch.map(({ category: _c, fileName: _f, ...dto }) => dto),
    cursor: next < hit.length ? encodeCursor(next) : '',
  })
})

/* ===== 9 · rule_info/detail（游标逐批 500；块首行带 :>>L / :>>T 标志串供功能 2 对比解析） ===== */

const DETAIL_BATCH = 500

function detailTotal(blockId: string): number {
  return 800 + Math.floor(seededRand(`detail.${blockId}`)() * 700)
}

function detailLine(row: BlockRow, i: number): string {
  const rand = seededRand(`line.${row.blockId}.${i}`)
  const t = msToWire(Date.now() - 3600_000 + i * 137)
  const head = `${t.slice(0, 2)}/${t.slice(4, 6)}/${t.slice(2, 4)} ${t.slice(8, 10)}:${t.slice(10, 12)}:${t.slice(12, 14)}.${pad(Math.floor(rand() * 1000), 3)} ${row.serverId}:`
  if (i === 0) {
    // 块首行（消息行）：功能 2 对比区按 :>>L / :>>T 标志串认定并解析（附录A）
    return row.requestType === 'TXN'
      ? `${head} FwEventManager:message to process: :>>T FwFetchWhereTxn @0 { subjectName A1 "XsiteWorkOrder" msgTag A1 "" }`
      : `${head} FwEventManager:message to process: :>>L FwSrvExecuteRuleTxn msgTag=_INBOX.${hex(`m.${row.blockId}`)} ruleName=${row.ruleName} ` +
          `attributes={ class=ASSOC { PARAMETER VALUE } { "USERID" "${pick(USERS, rand)}" } { "EQPID" ${JSON.stringify(row.eqpId[0] ?? '')} } ` +
          `{ "LOTID" ${JSON.stringify(row.lotId[0] ?? '')} } { "CARRIERID" ${JSON.stringify(row.carrierId[0] ?? '')} } ` +
          `{ "COMMENT" "Skip Dummy for WipControl" } { "TID" "${row.tid}" } }`
  }
  const bodies = [
    'LOT MOVE START, FROM STK TO EQP',
    'CALL AMA INTERFACE SEND, WAIT REPLY',
    'CARRIER BIND CHECK OK',
    'EQP STATUS POLLING, STATE = IDLE',
    'RULE CONDITION EVALUATE, RESULT = TRUE',
    'MCS SYNC CARRIER INFO, RET = 0',
  ]
  return `${head} [${row.tid}] INFO  ${bodies[Math.floor(rand() * bodies.length)] ?? 'LOG'}`
}

registerMock('GET', '/telemetry-hub/api/v1/rule_info/detail', ({ params }) => {
  // 新契约 blockId+startTime+cursor（模块 1 与性能报告复刻弹窗同一口径——旧契约 id 形态 2026-12-23 联调迁移后摘除）
  const blockId = String(params?.blockId ?? '')
  const row = ROW_BY_BLOCK.get(blockId)
  if (!row) return { code: 'FAIL', success: false, errMsg: '块不存在', data: null, txId: '' }
  const offset = decodeCursor(params?.cursor)
  const total = detailTotal(blockId)
  const end = Math.min(offset + DETAIL_BATCH, total)
  const rawLogs: string[] = []
  for (let i = offset; i < end; i++) rawLogs.push(detailLine(row, i))
  return ok<MESRuleLineLogDto>({ rawLogs, cursor: end < total ? encodeCursor(end) : '' })
})

/* ===== 10 · rule_info/hang_list（Server Hang 列弹窗数据源；2026-12-24 Hang 落库、入口启用） ===== */

/** Hang 起止行日志：行首时间即 Hang 起止时刻（与弹窗「开始行 / 结束行」时间列自洽） */
function hangLine(row: BlockRow, ms: number, text: string): string {
  const t = msToWire(ms)
  const ms3 = pad(Math.floor(seededRand(`hangline.${row.blockId}.${ms}`)() * 1000), 3)
  return `${t.slice(0, 2)}/${t.slice(4, 6)}/${t.slice(2, 4)} ${t.slice(8, 10)}:${t.slice(10, 12)}:${t.slice(12, 14)}.${ms3} ${row.serverId}: [${row.tid}] INFO  ${text}`
}

registerMock('GET', '/telemetry-hub/api/v1/rule_info/hang_list', ({ params }): TelemetryReplyDto<MESRuleHangInfoDto[]> => {
  const blockId = String(params?.blockId ?? '')
  const row = ROW_BY_BLOCK.get(blockId)
  const n = row?.hangCount ?? 0
  const rand = seededRand(`hang.${blockId}`)
  // 段落在块自身时间窗内、互不重叠：自块起点 10% 处起，各段间隙合计 ≤ 块耗时 30%、时长合计 ≤ 60%
  const blockStart = row ? wireToMs(row.startTime) : Date.now() - 3600_000
  const blockCost = row?.totalCostTime ?? 60_000
  const budget = n > 0 ? (blockCost * 0.6) / n : 0
  let cursorMs = blockStart + blockCost * 0.1
  return ok(
    Array.from({ length: n }, (_, k) => {
      const cost = Math.max(50, Math.round(budget * (0.4 + rand() * 0.6)))
      const startMs = Math.round(cursorMs + ((blockCost * 0.3 * rand()) / n))
      const reason = pick(HANG_REASONS, rand)
      cursorMs = startMs + cost
      return {
        startTime: msToWire(startMs),
        endTime: msToWire(startMs + cost),
        hangCostMs: cost,
        startLineLog: row ? hangLine(row, startMs, 'CALL AMA INTERFACE SEND, WAIT REPLY') : '',
        endLineLog: row ? hangLine(row, startMs + cost, 'AMA REPLY TIMEOUT, ABORT CALL') : '',
        hangReason: reason,
        startLineId: `${blockId}-s-${k}`,
        endLineId: `${blockId}-e-${k}`,
      }
    }),
  )
})

/* ===== 8 · rule_info/raw_log/download（勾选行 → 物理文件级 zip：ENV/HostIP 两级目录） ===== */

registerMock('POST', '/telemetry-hub/api/v1/rule_info/raw_log/download', ({ body }) => {
  const ro = (body ?? {}) as unknown as DownloadMESRawLogRo
  const files: Record<string, Uint8Array> = {}
  for (const [idx, line] of (ro.lines ?? []).entries()) {
    const row = ROW_BY_START_LINE.get(line.startLineId)
    const folder = row ? `${row.environment}/${row.ipaddress}` : 'UNKNOWN/UNKNOWN'
    const name = row ? `${row.fileName}_${line.startTime}.log` : `unknown_${line.startTime}.log`
    const lines: string[] = []
    for (let i = 0; i < 40; i++) lines.push(row ? detailLine(row, i + idx) : `raw ${line.startLineId} #${i}`)
    files[`${folder}/${name}`] = strToU8(lines.join('\n'))
  }
  return new Blob([zipSync(files) as BlobPart], { type: 'application/zip' })
})

/* ===== 11 · rule_info/full_log/download（弹窗全量下载：块级一个 .log 打 zip） ===== */

registerMock('POST', '/telemetry-hub/api/v1/rule_info/full_log/download', ({ body }) => {
  const ro = (body ?? {}) as { blockId?: string; startTime?: string }
  const row = ROW_BY_BLOCK.get(String(ro.blockId ?? ''))
  const lines: string[] = []
  for (let i = 0; i < 120; i++) lines.push(row ? detailLine(row, i) : `full log ${ro.blockId} #${i}`)
  const name = row ? `${row.ruleName}_${ro.startTime ?? row.startTime}.log` : `unknown_${ro.startTime ?? ''}.log`
  const zipped = zipSync({ [name]: strToU8(lines.join('\n')) })
  return new Blob([zipped as BlobPart], { type: 'application/zip' })
})
