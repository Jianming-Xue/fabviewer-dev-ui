import { fromWire } from '@/shared/utils/datetimeCodec'

import { decodeAlarmCfg } from './alarmCfgRequest'
import { telemetryRequest } from './request'

import type { AlarmCfgWire } from '../types/alarmCfgTypes'
import type { PageDto } from '../types/types'
import type { LogMonitorCfgDto, LogMonitorCfgRo } from '../types/logMonitorCfgTypes'

/**
 * MES 日志监控配置接口（telemetry-hub 服务，前缀 /api/v1/log_monitor/cfg，文档：模块2 · 01 §四——
 * page/detail/POST/PUT/DELETE/state 六接口；priority/list 归 sys_misc 域见 systemMiscRequest）：统一走 telemetryRequest（交易头 +
 * 回复壳拆解，业务失败抛 ApiError(200, errMsg)，srvHangConfigRequest 同口径）；写操作 loading:true 锁页。
 * 行键 item+environment（Dto 不含 id）；DELETE 走 URL query（srv_hang_cfg 2026-11-04 真实后端实测口径）。
 * 审计出参 lastUpdatedTime wire=YYYYMMDDHHmmss（2026-11-11 / 2026-12-23 两轮真实后端实测）——入站解码收口本层
 * （fromWire 对不可识别串原样透传）。
 */

/** 入站行解码：lastUpdatedTime wire → UI 可读格式；嵌套 alarmCfg.feishuGroups 值归一（decodeAlarmCfg） */
function decodeRow(r: LogMonitorCfgDto): LogMonitorCfgDto {
  return {
    ...r,
    lastUpdatedTime: fromWire(r.lastUpdatedTime),
    alarmCfg: decodeAlarmCfg(r.alarmCfg as unknown as AlarmCfgWire | null),
  }
}

/** 1 · 分页查询（GET；keyword 可选——大小写不敏感子串匹配 item/description/environment/keyword 四列，
 *  任一命中即返回；出参 env→item 升序归后端） */
export function fetchLogMonitorCfgPage(
  pageIndex: number,
  pageSize = 20,
  keyword?: string,
): Promise<PageDto<LogMonitorCfgDto>> {
  return telemetryRequest<PageDto<LogMonitorCfgDto>>('fetchLogMonitorCfgPage', 'GET', '/api/v1/log_monitor/cfg/page', {
    params: keyword ? { pageIndex, pageSize, keyword } : { pageIndex, pageSize },
  }).then((page) => ({ ...page, data: page.data.map(decodeRow) }))
}

/** 2 · 单条详情（编辑弹窗回填用；含嵌套 alarmCfg；未找到抛 LogMonitorCfgNotFound 口径 errMsg） */
export function fetchLogMonitorCfgDetail(item: string, environment: string): Promise<LogMonitorCfgDto> {
  return telemetryRequest<LogMonitorCfgDto>('fetchLogMonitorCfgDetail', 'GET', '/api/v1/log_monitor/cfg/detail', {
    params: { item, environment },
  }).then(decodeRow)
}

/** 3 · 新增（AlarmCfg 与规则行同事务插入；出参=落库后重查的整条 Dto） */
export function createLogMonitorCfg(input: LogMonitorCfgRo): Promise<LogMonitorCfgDto> {
  return telemetryRequest<LogMonitorCfgDto>('createLogMonitorCfg', 'POST', '/api/v1/log_monitor/cfg', {
    body: input,
    loading: true,
  }).then(decodeRow)
}

/** 4 · 编辑（定位键 item/environment 在 body 内、不可改；通知配置同事务就地更新） */
export function updateLogMonitorCfg(input: LogMonitorCfgRo): Promise<LogMonitorCfgDto> {
  return telemetryRequest<LogMonitorCfgDto>('updateLogMonitorCfg', 'PUT', '/api/v1/log_monitor/cfg', {
    body: input,
    loading: true,
  }).then(decodeRow)
}

/** 5 · 删除（行键写 URL query；连带删除关联 AlarmCfg 行，历史告警保留；弹框确认后调用） */
export function deleteLogMonitorCfg(item: string, environment: string): Promise<null> {
  return telemetryRequest<null>('deleteLogMonitorCfg', 'DELETE', '/api/v1/log_monitor/cfg', {
    params: { item, environment },
    loading: true,
  })
}

/** 6 · 启停（文档 §4.1-7；2026-12-23 真实后端联调对齐 v1.1.0）：行键 + 目标状态走 URL query，
 *  后端只改 ENABLED 一列、不动通知配置；出参=该行最新单条 Dto（含 enabled 与两个审计字段），
 *  供列表按 item+environment 原地刷新（不重跑 page）。enabled 不进 Ro——启停唯一入口是本接口 */
export function toggleLogMonitorCfgState(item: string, environment: string, enabled: boolean): Promise<LogMonitorCfgDto> {
  return telemetryRequest<LogMonitorCfgDto>('toggleLogMonitorCfgState', 'POST', '/api/v1/log_monitor/cfg/state', {
    params: { item, environment, enabled },
    loading: true,
  }).then(decodeRow)
}
