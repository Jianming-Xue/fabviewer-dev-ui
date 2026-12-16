import { telemetryRequest } from './request'

import type { CursorPageDto } from '../types/types'
import type {
  MESServerCostDistDto,
  MESServerRuleCalRateDto,
  MESServerRulePerDto,
  MESServerRulePerTop500Dto,
  QueryMESServerRuleCalRateRo,
  QueryMESServerRuleCostDistRo,
  QueryMESServerRulePerRo,
  QueryMESServerRulePerTop500Ro,
} from '../types/serverRuleTypes'

/**
 * 模块 3 · 性能报告 · 功能 1（MES Server Rule 性能报告）四接口（doc 01 §7.1~7.4，2026-12-15）：
 * telemetry-hub 服务，POST 体传 Ro（时间 14 位 wire 由视图层补齐，请求层不加工）；
 * 均为读查询，不挂全局 Loading 锁页（变更类口径不适用）。
 * 后端未部署，联调时 Ro/Dto/路径以后端实现为准回改（HANDOVER §六 登记）。
 */

/** 1 · 上表查询（Server Category + Rule Name 聚合行，游标逐批 100；出参兼供中图就地计算） */
export function fetchServerRulePage(
  ro: QueryMESServerRulePerRo,
): Promise<CursorPageDto<MESServerRulePerDto>> {
  return telemetryRequest<CursorPageDto<MESServerRulePerDto>>(
    'fetchServerRulePage',
    'POST',
    '/api/v1/perf_report/server_rule/page',
    { body: ro },
  )
}

/** 2 · 左饼图耗时分布（全量按 Total 分 5 档，只吃搜索条件、不带选中行；点 Search 与接口 1 并行） */
export function fetchServerRuleCostDist(ro: QueryMESServerRuleCostDistRo): Promise<MESServerCostDistDto> {
  return telemetryRequest<MESServerCostDistDto>(
    'fetchServerRuleCostDist',
    'POST',
    '/api/v1/perf_report/server_rule/cost_dist',
    { body: ro },
  )
}

/** 3 · 右柱状比例（柱 1~3 + 柱 6 Check Point(MES) 后端算；吃搜索条件 + 选中行，切行刷新） */
export function fetchServerRuleCalRate(ro: QueryMESServerRuleCalRateRo): Promise<MESServerRuleCalRateDto> {
  return telemetryRequest<MESServerRuleCalRateDto>(
    'fetchServerRuleCalRate',
    'POST',
    '/api/v1/perf_report/server_rule/cal_rate',
    { body: ro },
  )
}

/** 4 · Top 500 明细查询（单 Rule 明细，游标逐批 50、共 500 条；doc §5.2 情况 2/4 与触底加载调用） */
export function fetchServerRuleTop500(
  ro: QueryMESServerRulePerTop500Ro,
): Promise<CursorPageDto<MESServerRulePerTop500Dto>> {
  return telemetryRequest<CursorPageDto<MESServerRulePerTop500Dto>>(
    'fetchServerRuleTop500',
    'POST',
    '/api/v1/perf_report/server_rule/top_500',
    { body: ro },
  )
}
