import { telemetryRequest } from './request'

import { downloadBlobRequest } from './ruleInfoRequest'

import type { DownloadRawLogRo, QueryRawLogFileRo, RawLogFileDto } from '../types/rawLogTypes'

/**
 * 原始日志下载接口（模块 1 · 功能 3，doc 03 冻结 v1.0.0 契约，2026-12-16 新建）：
 * 12 raw_log/list 不分页一次全量（后端按 LOG_FINGERPRINT 聚合，前端零聚合逻辑）+
 * 13 raw_log/download 整文件打包下载（.zip 文件流不走壳，命名/两级目录全在后端）。
 */

/** 12 · raw_log/list 结果查询（不分页；serverCategory 必填，前端为空拦截不发请求） */
export function fetchRawLogFileList(ro: QueryRawLogFileRo): Promise<RawLogFileDto[]> {
  return telemetryRequest<RawLogFileDto[]>('fetchRawLogFileList', 'POST', '/api/v1/raw_log/list', { body: ro })
}

/** 13 · raw_log/download 选中文件整文件下载（files ≤10，前端软上限禁用兜一道） */
export function downloadRawLogFiles(ro: DownloadRawLogRo): Promise<{ blob: Blob; filename: string | null }> {
  return downloadBlobRequest('/api/v1/raw_log/download', ro, 'downloadRawLogFiles')
}
