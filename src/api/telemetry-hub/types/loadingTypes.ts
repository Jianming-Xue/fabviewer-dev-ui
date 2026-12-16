/**
 * 模块 3 · 性能报告 · 功能 3/4/5 Loading 报告类型（doc 03 §5.1 / doc 04 §5.1 / doc 05 §5.1，2026-12-15）：
 * 三接口同为「不设游标、一次性返回」的秒级时序出参；后端只做秒级聚合，
 * 前端分桶/缩放/零填充（doc 03 §四）。
 */

/** 秒级时序点（三页共用形态） */
export interface LoadingTimePointDto {
  /** yyyyMMddHHmmss 秒级时刻 */
  time: string
  count: number
}

/** 按 Host IP 分组的时序（doc 03 hosts[] 元素，同 doc 05 IP 序列形态） */
export interface ServerLoadingHostDto {
  ipaddress: string
  points: LoadingTimePointDto[]
}

/** doc 03 接口 A 入参 · 服务 Loading 图（POST /api/v1/server_loading/chart，跨度 ≤ 2 天） */
export interface QueryServerLoadingRo {
  environment: string
  serverCategory: string
  startTime: string
  endTime: string
}

/** doc 03 接口 A 出参 */
export interface ServerLoadingDto {
  hosts: ServerLoadingHostDto[]
}

/** doc 04 接口 A 入参 · TXN Loading 图（POST /api/v1/txn_loading/chart，跨度 ≤ 30 天；rcvOnly 后端固定 true） */
export interface QueryMESTxnLoadingRo {
  environment: string
  startTime: string
  endTime: string
}

/** doc 04 秒点的来源分项（sourceReq 值或 'ALL'——ALL 为后端合计项，前端直接取用） */
export interface MESTxnLoadingSourceCountDto {
  sourceReq: string
  count: number
}

/** doc 04 出参秒点：按 SOURCE_REQ 分组计数、HOSTIP 已累加掉 */
export interface MESTxnLoadingPointDto {
  time: string
  countBySource: MESTxnLoadingSourceCountDto[]
}

/** doc 04 接口 A 出参 */
export interface MESTxnLoadingDto {
  environment: string
  points: MESTxnLoadingPointDto[]
}

/** doc 05 接口 A 入参 · TXN Loading Balance 图（POST /api/v1/txn_loading_balance/chart，跨度 ≤ 30 天；
 *  Chart Type / Scale 纯前端不进 Ro；rcvOnly 唯一改变后端数据范围） */
export interface QueryMESTxnLoadingBalanceRo {
  environment: string
  startTime: string
  endTime: string
  /** 开=true 只算 XML/API2 外部请求；关=false 含 REPLY（doc 05 §2.4） */
  rcvOnly: boolean
}

/** doc 05 接口 A 出参（每 IP 一条序列，SOURCE_REQ 已累加掉） */
export interface MESTxnLoadingBalanceDto {
  environment: string
  hosts: ServerLoadingHostDto[]
}
