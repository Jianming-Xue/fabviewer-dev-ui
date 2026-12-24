import { fromWire } from '@/shared/utils/datetimeCodec'

import { telemetryRequest } from './request'
import { downloadBlobRequest } from './ruleInfoRequest'

import type {
  DownloadLogMonitorAlarmRo,
  LogMonitorAlarmDetailDto,
  LogMonitorSummaryInfoDto,
  ResolveLogMonitorAlarmRo,
} from '../types/logMonitorAlarmTypes'
import type { PageDto } from '../types/types'

/**
 * MES 关键字告警展示接口（telemetry-hub 服务，前缀 /api/v1/log_monitor，文档：模块2 · 05 冻结 v1.0.0；
 * 后端 2026-12 实现，出入以其为准）：汇总 / 明细分页 / 解决提交三条走统一壳，Alarm Log 下载成功为
 * zip 文件流不走壳（经 ruleInfoRequest.downloadBlobRequest——错误外壳在那里拆成 ApiError）。
 * 本域只消费 monitor-alarm 写入状态表的 issue，不产生告警、不发通知。
 * 时间字段 wire=YYYYMMDDHHmmss、零值空串（resolvedTime / lastAlarmTime 出空串不出 null），
 * 入站解码收口本层 decodeRow（fromWire 不可识别串原样透传）。
 */

function decodeSummary(r: LogMonitorSummaryInfoDto): LogMonitorSummaryInfoDto {
  return { ...r, lastAlarmTime: fromWire(r.lastAlarmTime) }
}

function decodeDetail(r: LogMonitorAlarmDetailDto): LogMonitorAlarmDetailDto {
  return {
    ...r,
    issueTime: fromWire(r.issueTime),
    reportTime: fromWire(r.reportTime),
    resolvedTime: fromWire(r.resolvedTime),
  }
}

/** 1 · 汇总（进界面一次 + Refresh 重查；environment 空=不限环境；previousDays 1~60，空按 30——调用方恒传数值；
 *  统计窗口含今天共 N 个自然日、按 reportTime 过滤；行序 environment+item 升序归后端） */
export function fetchLogMonitorAlarmSummaryList(
  environment: string,
  previousDays: number,
): Promise<LogMonitorSummaryInfoDto[]> {
  return telemetryRequest<LogMonitorSummaryInfoDto[]>(
    'fetchLogMonitorAlarmSummaryList',
    'GET',
    '/api/v1/log_monitor/summary_info/list',
    { params: { environment: environment || undefined, previousDays } },
  ).then((rows) => rows.map(decodeSummary))
}

/** 2 · 明细分页（environment / item 必填定位键——取自汇总行「查看」；该组全量 issue、不受统计窗口约束；
 *  onlyUnresolved 对应 query resolved=true 只取未解决；reportTime 倒序归后端；pageSize 恒显式传——
 *  后端缺省 10 / 上限 500 越界截断不报码，与文档「缺省 20 / 上限 200 报码」不同） */
export function fetchLogMonitorAlarmDetailPage(input: {
  environment: string
  item: string
  onlyUnresolved: boolean
  pageIndex: number
  pageSize: number
}): Promise<PageDto<LogMonitorAlarmDetailDto>> {
  return telemetryRequest<PageDto<LogMonitorAlarmDetailDto>>(
    'fetchLogMonitorAlarmDetailPage',
    'GET',
    '/api/v1/log_monitor/detail_info/page',
    {
      params: {
        environment: input.environment,
        item: input.item,
        resolved: input.onlyUnresolved ? true : undefined,
        pageIndex: input.pageIndex,
        pageSize: input.pageSize,
      },
    },
  ).then((page) => ({ ...page, data: page.data.map(decodeDetail) }))
}

/** 3 · 解决提交（单条 Resolved 开关与批量 Resolve 钮同走一个接口；出参=实际被更新的行、数量 ≤ 入参——
 *  已被解决的 issueId 不返回；一条都没更新后端报 LogMonitorIssueNotFound。
 *  后端先提交事务再补日志源字段，日志源补齐失败时那几个字段回空串——调用方按「非空覆盖、空串保留原值」合并） */
export function resolveLogMonitorAlarm(ro: ResolveLogMonitorAlarmRo): Promise<LogMonitorAlarmDetailDto[]> {
  return telemetryRequest<LogMonitorAlarmDetailDto[]>('resolveLogMonitorAlarm', 'POST', '/api/v1/log_monitor/resolve', {
    body: ro,
    loading: true,
  }).then((rows) => rows.map(decodeDetail))
}

/** 4 · Alarm Log 下载（选中行归属的原始日志：按 blockId 去重后单次最多 10 块，超限由接口报错、不自动减选；
 *  成功=zip 文件流 MESIssueLog_{yyyyMMddHHmmss}.zip，包内每块一份 {blockId}.log；issueType 是后端必填增补项） */
export function downloadLogMonitorAlarm(
  ro: DownloadLogMonitorAlarmRo,
): Promise<{ blob: Blob; filename: string | null }> {
  return downloadBlobRequest('/api/v1/log_monitor/log/download', ro, 'downloadLogMonitorAlarm')
}
