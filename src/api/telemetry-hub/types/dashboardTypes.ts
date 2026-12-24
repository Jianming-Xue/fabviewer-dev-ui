/** 监控 Dashboard 域对象（模块2 · 07，文档冻结 v1.0.0；后端 telemetry-hub 2026-12 实现，出入以其为准）：
 *  Home 页看板两组件查询——A 区报警数量、B 区 FAB / LIST 请求数时序；无权限管控（接口只验令牌）。 */

/** B 区时序查询体（§4.2）：只传时间窗（14 位 yyyyMMddHHmmss，按块首行时间闭区间过滤）；
 *  Server Category 后端固定 FAB / LIST、环境不进入参（返回全部环境，前端按关注环境配置过滤）；
 *  跨度上限 1 小时由后端拦 */
export interface QueryDashboardServerLoadingRo {
  startTime: string
  endTime: string
}

/** A 区报警数量一行（§4.1：一个 Environment + Function） */
export interface DashboardAlarmCountDto {
  /** 报警里实际出现的环境 */
  environment: string
  /** 三选一：MES Keyword Monitor / Server Hang Monitor / Endless Rule Monitor（展示名原样） */
  function: string
  /** 该行各等级的未解决条数，只含条数大于 0 的等级——等级列、补 0 与顶部汇总都归前端 */
  counts: DashboardAlarmPriorityCountDto[]
}

export interface DashboardAlarmPriorityCountDto {
  /** 状态表里的等级原值（列头按 priority/list 候选字符排序） */
  priority: string
  count: number
}

/** B 区时序一个分组（§4.2：一个 Environment + Server Category 一项） */
export interface DashboardServerLoadingDto {
  environment: string
  /** FAB / LIST */
  serverCategory: string
  /** 按时刻排列的秒级稀疏点（只含有请求的秒，缺的秒前端补 0） */
  hosts: DashboardServerLoadingTimeDto[]
}

/** 某一秒的请求数：counts 每个元素是「Host IP → 条数」的单键对象，同一秒下各 Host IP 各占一个元素 */
export interface DashboardServerLoadingTimeDto {
  /** 该秒时刻，wire=yyyyMMddHHmmss（取块首行时间的秒级部分）——图表层直接换算毫秒，不经请求层解码 */
  time: string
  counts: Record<string, number>[]
}
