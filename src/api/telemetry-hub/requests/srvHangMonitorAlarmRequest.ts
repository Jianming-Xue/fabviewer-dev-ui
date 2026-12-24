import { fromWire } from '@/shared/utils/datetimeCodec'

import { telemetryRequest } from './request'

import type {
  ResolveServerHangMonitorAlarmRo,
  ServerHangMonitorDetailDto,
} from '../types/srvHangMonitorAlarmTypes'
import type { PageDto } from '../types/types'

/**
 * MES Server Hang 告警展示接口（telemetry-hub 服务，前缀 /api/v1/srv_hang_monitor，文档：模块2 · 06 冻结 v1.0.0；
 * 后端 2026-12 实现，出入以其为准）：明细分页 / 解决提交两条，均走统一壳（telemetryRequest 拆解）。
 * 本域只消费 monitor-alarm 写入状态表的 issue，不产生告警、不发通知；Alarm Log 下载走 log_monitor 域的
 * downloadLogMonitorAlarm（后端下载接口两类告警共用）。
 * 时间字段 wire=YYYYMMDDHHmmss、零值空串（resolvedTime 出空串不出 null），入站解码收口本层 decodeRow。
 */

function decodeRow(r: ServerHangMonitorDetailDto): ServerHangMonitorDetailDto {
  return {
    ...r,
    issueTime: fromWire(r.issueTime),
    reportTime: fromWire(r.reportTime),
    resolvedTime: fromWire(r.resolvedTime),
  }
}

/** 1 · 明细分页（进页面一次 + Refresh 重查第一页；environment 空=不限环境；previousDays 1~60，空按 30——
 *  调用方恒传数值；统计窗口含今天共 N 个自然日、按 issueTime（问题发生时间）过滤，与 05 汇总按 reportTime 不同；
 *  已解决与未解决都返回；reportTime 倒序归后端；pageSize 恒显式传——后端缺省 10 / 上限 500 越界截断不报码） */
export function fetchSrvHangMonitorAlarmDetailPage(input: {
  environment: string
  previousDays: number
  pageIndex: number
  pageSize: number
}): Promise<PageDto<ServerHangMonitorDetailDto>> {
  return telemetryRequest<PageDto<ServerHangMonitorDetailDto>>(
    'fetchSrvHangMonitorAlarmDetailPage',
    'GET',
    '/api/v1/srv_hang_monitor/detail_info/page',
    {
      params: {
        environment: input.environment || undefined,
        previousDays: input.previousDays,
        pageIndex: input.pageIndex,
        pageSize: input.pageSize,
      },
    },
  ).then((page) => ({ ...page, data: page.data.map(decodeRow) }))
}

/** 2 · 解决提交（issueId 整串等值定位、不拆段；单条开关与批量钮同走；出参=实际被更新的行、数量 ≤ 入参——
 *  一条都没更新后端报 LogMonitorIssueNotFound；日志源字段补齐失败时回空串，调用方按「非空覆盖、空串保留原值」合并） */
export function resolveSrvHangMonitorAlarm(
  ro: ResolveServerHangMonitorAlarmRo,
): Promise<ServerHangMonitorDetailDto[]> {
  return telemetryRequest<ServerHangMonitorDetailDto[]>(
    'resolveSrvHangMonitorAlarm',
    'POST',
    '/api/v1/srv_hang_monitor/resolve',
    { body: ro, loading: true },
  ).then((rows) => rows.map(decodeRow))
}
