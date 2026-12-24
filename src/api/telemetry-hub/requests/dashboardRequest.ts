import { telemetryRequest } from './request'

import type {
  DashboardAlarmCountDto,
  DashboardServerLoadingDto,
  QueryDashboardServerLoadingRo,
} from '../types/dashboardTypes'

/**
 * 监控 Dashboard 接口（telemetry-hub 服务，前缀 /api/v1/dashboard，文档：模块2 · 07 冻结 v1.0.0；
 * 后端 2026-12 实现，出入以其为准）：Home 页看板两组件的轮询查询，均走统一壳。
 * - 报警数量：**GET 无参**（文档 4.1 写 POST + 空入参对象，2026-12-11 定改 GET——POST 实测 404）；
 * - 请求数时序：只传时间窗，跨度上限 1 小时由后端拦（TimeWindowExceeded），页面 30 分钟窗口归前端。
 * 两条都是 silent：轮询失败不弹全局错误 Dialog（每 20s / 30s 一次会刷屏），由看板自行呈现刷新失败态。
 */

/** 1 · 报警数量（未 Resolved 报警按 Environment + Function + 等级计数；进页首抓 + 每 30s；
 *  等级列 / 补 0 / 顶部汇总归前端） */
export function fetchDashboardAlarmCount(): Promise<DashboardAlarmCountDto[]> {
  return telemetryRequest<DashboardAlarmCountDto[]>('fetchDashboardAlarmCount', 'GET', '/api/v1/dashboard/alarm_count', {
    silent: true,
  })
}

/** 2 · FAB / LIST 请求数时序（按 environment + serverCategory 分组，每组秒级稀疏点 {time, counts}；
 *  首查 30 分钟全量 + 每 20s 增量——增量靠 startTime 收窄，与首查同一接口） */
export function fetchDashboardServerLoading(
  ro: QueryDashboardServerLoadingRo,
): Promise<DashboardServerLoadingDto[]> {
  return telemetryRequest<DashboardServerLoadingDto[]>(
    'fetchDashboardServerLoading',
    'POST',
    '/api/v1/dashboard/server_loading',
    { body: ro, silent: true },
  )
}
