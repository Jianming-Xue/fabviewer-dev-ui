import { telemetryRequest } from './request'

import type {
  MESTxnLoadingBalanceDto,
  MESTxnLoadingDto,
  QueryMESTxnLoadingBalanceRo,
  QueryMESTxnLoadingRo,
  QueryServerLoadingRo,
  ServerLoadingDto,
} from '../types/loadingTypes'

/**
 * 模块 3 · 性能报告 · 功能 3/4/5 Loading 报告三接口（doc 03 §5.1 / doc 04 §5.1 / doc 05 §5.1，2026-12-15）：
 * 均为「点 Search 一次性取全量、不设游标」的秒级时序图接口；时间 14 位 wire（前端传参秒位补 00）。
 * 前端分桶/缩放零请求（doc 03 §四分工）。
 */

/** doc 03 接口 A · Server Loading 图（POST /api/v1/server_loading/chart，跨度 ≤ 2 天） */
export function fetchServerLoadingChart(ro: QueryServerLoadingRo): Promise<ServerLoadingDto> {
  return telemetryRequest<ServerLoadingDto>('fetchServerLoadingChart', 'POST', '/api/v1/server_loading/chart', {
    body: ro,
  })
}

/** doc 04 接口 A · TXN Loading 图（POST /api/v1/txn_loading/chart，跨度 ≤ 30 天，后端 rcvOnly 固定 true） */
export function fetchTxnLoadingChart(ro: QueryMESTxnLoadingRo): Promise<MESTxnLoadingDto> {
  return telemetryRequest<MESTxnLoadingDto>('fetchTxnLoadingChart', 'POST', '/api/v1/txn_loading/chart', {
    body: ro,
  })
}

/** doc 05 接口 A · TXN Loading Balance 图（POST /api/v1/txn_loading_balance/chart，跨度 ≤ 30 天；
 *  仅 rcvOnly 进 Ro——Chart Type / Scale 纯前端即时切换不重查） */
export function fetchTxnLoadingBalanceChart(ro: QueryMESTxnLoadingBalanceRo): Promise<MESTxnLoadingBalanceDto> {
  return telemetryRequest<MESTxnLoadingBalanceDto>(
    'fetchTxnLoadingBalanceChart',
    'POST',
    '/api/v1/txn_loading_balance/chart',
    { body: ro },
  )
}
