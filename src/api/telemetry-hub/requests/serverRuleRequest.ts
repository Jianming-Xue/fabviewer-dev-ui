import { telemetryRequest } from './request'

import type { CostBreakDownDto, CursorPageDto } from '../types/types'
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
 * 耗时入站解码（2026-12-23 真实后端联调对齐）：后端出参耗时一律回**毫秒**（后端 2026-12-11 用户定稿
 * 「与模块 1 一致、前端换算成秒」，产品文档写「秒」为滞后）——本层 ÷1000 成秒，UI 与模块其余部分
 * 仍按秒消费（与文档设计一致）；比率（checkpoint / 三个 Rate）与计数字段原样。
 */

/** 毫秒 → 秒（入站解码；wire 整数毫秒） */
const toSec = (ms: number): number => ms / 1000
const decodeBreakDown = (list: CostBreakDownDto[]): CostBreakDownDto[] =>
  list.map((b) => ({ ...b, summary: toSec(b.summary) }))

/** 上表聚合行入站解码：max/p98/p95/p90/min/total/average/stdev + costBreakDown[].summary 毫秒→秒 */
function decodeRulePerRow(r: MESServerRulePerDto): MESServerRulePerDto {
  return {
    ...r,
    max: toSec(r.max),
    p98: toSec(r.p98),
    p95: toSec(r.p95),
    p90: toSec(r.p90),
    min: toSec(r.min),
    total: toSec(r.total),
    average: toSec(r.average),
    stdev: toSec(r.stdev),
    costBreakDown: decodeBreakDown(r.costBreakDown ?? []),
  }
}

/** Top500 明细行入站解码：costTime / mesCostTime + costBreakDown[].summary 毫秒→秒 */
function decodeTop500Row(r: MESServerRulePerTop500Dto): MESServerRulePerTop500Dto {
  return {
    ...r,
    costTime: toSec(r.costTime),
    mesCostTime: toSec(r.mesCostTime),
    costBreakDown: decodeBreakDown(r.costBreakDown ?? []),
  }
}

/** 1 · 上表查询（Server Category + Rule Name 聚合行，游标逐批 100；出参兼供中图就地计算） */
export function fetchServerRulePage(
  ro: QueryMESServerRulePerRo,
): Promise<CursorPageDto<MESServerRulePerDto>> {
  return telemetryRequest<CursorPageDto<MESServerRulePerDto>>(
    'fetchServerRulePage',
    'POST',
    '/api/v1/perf_report/server_rule/page',
    { body: ro },
  ).then((page) => ({ ...page, contents: page.contents.map(decodeRulePerRow) }))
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
  ).then((page) => ({ ...page, contents: page.contents.map(decodeTop500Row) }))
}
