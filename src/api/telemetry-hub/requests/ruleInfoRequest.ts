import { baseOf, createServiceRequest, MOCK_ENABLED, resolveUrl } from '@/shared/api/http'
import { ApiError } from '@/shared/api/errors'
import { currentLocale } from '@/shared/i18n'
import { fromWire, toWireDateTime } from '@/shared/utils/datetimeCodec'
import { useAuthStore } from '@/app/stores/auth'

import config from '../config'
import { telemetryRequest, txHeaders } from './request'

import type {
  CursorPageDto,
  TelemetryReplyDto,
} from '../types/types'
import type {
  DownloadMESFullLogRo,
  DownloadMESRawLogRo,
  MESRuleHangInfoDto,
  MESRuleInfoDto,
  MESRuleLineLogDto,
  QueryMESRuleInfoRo,
} from '../types/ruleInfoTypes'

/**
 * MES Rule 信息检索接口（模块 1 · 功能 1，doc 01 冻结 v1.0.0 契约，2026-12-16 重写）：
 * 7 page 游标逐批（条件平铺顶层）+ 9 detail 游标 + 10 hang_list + 8 Raw Log / 11 全量下载（zip 文件流不走壳）。
 * 接口 17 / 18（功能 2）与 7 / 9 同路径复用，请求层单函数两消费方。
 * 下载成功为文件流、错误走统一壳——真实分支 raw fetch 手工补齐交易头四件套 + Bearer + Accept-Language
 * （downloadBlobRequest 收口，Mock 分支 handler 直回 Blob）。
 */

/** 下载类接口专用裸绑定（仅 Mock 分支使用；Mock handler 成功直回 Blob、失败回统一壳） */
const rawRequest = createServiceRequest(config)

/** zip 下载收口：真实分支裸 fetch 补交易头/令牌/语言头；顺带解析响应头 filename（后端定名优先，缺省 null 调用方兜底）。
 *  **失败响应是统一外壳、HTTP 仍 200**（下载接口「成功为文件流不套壳、错误走外壳」的口径）：按 Content-Type
 *  认出 JSON 体即拆壳抛 ApiError(200, errMsg)——不能把错误 JSON 当文件存盘（2026-12-24 修：此前失败会被静默
 *  存成一个打不开的 .zip，模块 2 Alarm Log 下载的「超 10 块」报错路径首先踩到） */
export async function downloadBlobRequest(path: string, body: unknown, txName: string): Promise<{ blob: Blob; filename: string | null }> {
  if (MOCK_ENABLED) {
    const res = await rawRequest<unknown>('POST', path, { body })
    if (res instanceof Blob) return { blob: res, filename: null }
    const env = res as TelemetryReplyDto<unknown> | null
    throw new ApiError(200, env?.errMsg || undefined)
  }
  const auth = useAuthStore()
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Accept-Language': currentLocale(),
    ...txHeaders(txName),
  }
  if (auth.token) headers['Authorization'] = `Bearer ${auth.token}`
  const res = await fetch(resolveUrl(baseOf(config), path), {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`${txName} failed: ${res.status}`)
  if ((res.headers.get('Content-Type') ?? '').includes('application/json')) {
    const env = (await res.json().catch(() => null)) as TelemetryReplyDto<unknown> | null
    throw new ApiError(200, env?.errMsg || undefined)
  }
  const disposition = res.headers.get('Content-Disposition') ?? ''
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition)
  return { blob: await res.blob(), filename: match?.[1] ? decodeURIComponent(match[1]) : null }
}

/* ===== 时间 wire 编解码（用户定稿 2026-12-24：时间列显示口径同关键字监控配置页）=====
 * wire 一律 14 位 yyyyMMddHHmmss；入站解码成 'YYYY-MM-DD HH:mm:ss'、出站再编码回 wire，UI 层与类型恒为可读格式
 * （shared/utils/datetimeCodec，srvHangConfig / logMonitorCfg 同口径）。消费方拿行时间原样回传
 * （接口 9 / 10 / 11 的入参；原始日志下载接口 13 见 rawLogRequest，同口径）即可，换算收口在本层；
 * 性能报告模块复用 9 / 10 / 11——其传入的 wire 串 toWireDateTime 不可识别原样透传，出站不受影响 */
function decodeRow<T extends { startTime: string; endTime: string }>(row: T): T {
  return { ...row, startTime: fromWire(row.startTime), endTime: fromWire(row.endTime) }
}

/** 7 · rule_info/page 结果查询（游标逐批，每批 500 后端定；功能 2 Source/Target 检索同走本函数） */
export function fetchRuleInfoPage(ro: QueryMESRuleInfoRo): Promise<CursorPageDto<MESRuleInfoDto>> {
  return telemetryRequest<CursorPageDto<MESRuleInfoDto>>('fetchRuleInfoPage', 'POST', '/api/v1/rule_info/page', { body: ro })
    .then((page) => ({ ...page, contents: page.contents.map(decodeRow) }))
}

/** 9 · rule_info/detail 弹窗 / Compare 两侧日志逐批（游标；功能 2 接口 18 同路径复用） */
export function fetchRuleInfoDetail(blockId: string, startTime: string, cursor = ''): Promise<MESRuleLineLogDto> {
  return telemetryRequest<MESRuleLineLogDto>('fetchRuleInfoDetail', 'GET', '/api/v1/rule_info/detail', {
    params: { blockId, startTime: toWireDateTime(startTime), cursor: cursor || undefined },
  })
}

/** 10 · rule_info/hang_list Hang 明细（Server Hang 列弹窗；性能报告的 Hang 弹窗复用） */
export function fetchHangList(blockId: string, startTime: string): Promise<MESRuleHangInfoDto[]> {
  return telemetryRequest<MESRuleHangInfoDto[]>('fetchHangList', 'GET', '/api/v1/rule_info/hang_list', {
    params: { blockId, startTime: toWireDateTime(startTime) },
  }).then((rows) => rows.map(decodeRow))
}

/** 8 · rule_info/raw_log/download Raw Log（勾选行集合 → 物理文件级 .zip 文件流） */
export function downloadRawLog(ro: DownloadMESRawLogRo): Promise<{ blob: Blob; filename: string | null }> {
  return downloadBlobRequest(
    '/api/v1/rule_info/raw_log/download',
    { ...ro, lines: ro.lines.map((line) => ({ ...line, startTime: toWireDateTime(line.startTime) })) },
    'downloadRawLog',
  )
}

/** 11 · rule_info/full_log/download 弹窗全量下载（块级一个 .log 打 .zip 文件流） */
export function downloadFullLog(ro: DownloadMESFullLogRo): Promise<{ blob: Blob; filename: string | null }> {
  return downloadBlobRequest(
    '/api/v1/rule_info/full_log/download',
    { ...ro, startTime: toWireDateTime(ro.startTime) },
    'downloadFullLog',
  )
}
