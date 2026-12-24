import { baseOf, createServiceRequest, MOCK_ENABLED, resolveUrl } from '@/shared/api/http'
import { currentLocale } from '@/shared/i18n'
import { useAuthStore } from '@/app/stores/auth'

import config from '../config'
import { telemetryRequest, txHeaders } from './request'

import type {
  CursorPageDto,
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

/** 下载类接口专用裸绑定（仅 Mock 分支使用；Mock handler 直接回 Blob，无壳可拆） */
const rawRequest = createServiceRequest(config)

/** zip 下载收口：真实分支裸 fetch 补交易头/令牌/语言头；顺带解析响应头 filename（后端定名优先，缺省 null 调用方兜底） */
export async function downloadBlobRequest(path: string, body: unknown, txName: string): Promise<{ blob: Blob; filename: string | null }> {
  if (MOCK_ENABLED) {
    const blob = await rawRequest<Blob>('POST', path, { body })
    return { blob, filename: null }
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
  const disposition = res.headers.get('Content-Disposition') ?? ''
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition)
  return { blob: await res.blob(), filename: match?.[1] ? decodeURIComponent(match[1]) : null }
}

/** 7 · rule_info/page 结果查询（游标逐批，每批 500 后端定；功能 2 Source/Target 检索同走本函数） */
export function fetchRuleInfoPage(ro: QueryMESRuleInfoRo): Promise<CursorPageDto<MESRuleInfoDto>> {
  return telemetryRequest<CursorPageDto<MESRuleInfoDto>>('fetchRuleInfoPage', 'POST', '/api/v1/rule_info/page', { body: ro })
}

/** 9 · rule_info/detail 弹窗 / Compare 两侧日志逐批（游标；功能 2 接口 18 同路径复用） */
export function fetchRuleInfoDetail(blockId: string, startTime: string, cursor = ''): Promise<MESRuleLineLogDto> {
  return telemetryRequest<MESRuleLineLogDto>('fetchRuleInfoDetail', 'GET', '/api/v1/rule_info/detail', {
    params: { blockId, startTime, cursor: cursor || undefined },
  })
}

/** 10 · rule_info/hang_list Hang 明细（本期按钮不可用；落库后启用） */
export function fetchHangList(blockId: string, startTime: string): Promise<MESRuleHangInfoDto[]> {
  return telemetryRequest<MESRuleHangInfoDto[]>('fetchHangList', 'GET', '/api/v1/rule_info/hang_list', {
    params: { blockId, startTime },
  })
}

/** 8 · rule_info/raw_log/download Raw Log（勾选行集合 → 物理文件级 .zip 文件流） */
export function downloadRawLog(ro: DownloadMESRawLogRo): Promise<{ blob: Blob; filename: string | null }> {
  return downloadBlobRequest('/api/v1/rule_info/raw_log/download', ro, 'downloadRawLog')
}

/** 11 · rule_info/full_log/download 弹窗全量下载（块级一个 .log 打 .zip 文件流） */
export function downloadFullLog(ro: DownloadMESFullLogRo): Promise<{ blob: Blob; filename: string | null }> {
  return downloadBlobRequest('/api/v1/rule_info/full_log/download', ro, 'downloadFullLog')
}
