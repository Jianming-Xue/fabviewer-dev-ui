import type { CostBreakDownDto } from './types'

/**
 * MES Rule 信息检索域类型（模块 1 · 功能 1，doc 01 冻结 v1.0.0 口径，2026-12-16 按新契约重写）：
 * 入参 Ro / 出参 Dto；游标逐批（CursorPageDto 公共壳，前端原样回传不解析）；
 * 时间：wire 一律 14 位 yyyyMMddHHmmss。查询时间窗由 store 编码后放进 Ro（界面分钟精度、传参前补 00）；
 * 出参行时间由请求层入站解码成 'YYYY-MM-DD HH:mm:ss'（2026-12-24，时间列显示口径同关键字监控配置页），
 * 回传接口 9 / 10 / 11 时原样传、请求层再编码回 wire。耗时字段毫秒存、UI 秒显。
 */

/** 接口 7 · rule_info/page 入参（条件平铺顶层，无 parameters 嵌套；doc 01 §5.1） */
export interface QueryMESRuleInfoRo {
  /** 首次空串（点 Search）；其后把上一次返回的 cursor 原样回传，前端不解析 */
  cursor?: string
  environment?: string
  serverCategory?: string
  /** Server Category + Number 拼成的 ID 集合（FABsrv.2），terms 命中任一 */
  serverId?: string[]
  /** yyyyMMddHHmmss（界面分钟、传参前补 00） */
  startTime: string
  endTime: string
  /** 精确比对，不支持模糊（无星号规则） */
  ruleName?: string
  /** 单项值精确（块侧多值命中任一） */
  tid?: string
  /** 块侧多值、**入参设计即单值字符串**（2026-12-24 用户确认，真实后端同口径）：`ABC` 精确 / `ABC*` 前缀
   *  （仅尾单个 *），块侧多值任一命中；传数组整单 InvalidParameter「参数 body 非法」。
   *  carrierId / lotId 同规则；空串=不带条件（设计上没有「为空」过滤）。ipaddress 为单值精确 */
  eqpId?: string
  carrierId?: string
  lotId?: string
  ipaddress?: string
  userId?: string
  errorCode?: string
  ruleResult?: string
  /** 秒，原样传（后端 ×1000 与 TOTAL_COST_MS 比）；UI 默认 0 / 999，值域 0~99999.99 */
  minRuleCost: number
  maxRuleCost: number
  /** false=START_TIME 正序（默认）；true=倒排 */
  descTime?: boolean
}

/** 接口 7 出参行（MESRuleInfoDto；blockId / startLineId 不出列） */
export interface MESRuleInfoDto {
  /** 块文档 _id；接口 9 / 10 / 11 入参来源 */
  blockId: string
  /** 块首行身份串（START_LINE_ID）；接口 8（Raw Log）入参来源 */
  startLineId: string
  environment: string
  ipaddress: string
  serverId: string
  ruleName: string
  /** 只有 Rule / TXN 两个值，兼作区分列 */
  requestType: string
  /** 块首行时间（与入参时间窗 startTime 同名不同义）；入站已解码为 'YYYY-MM-DD HH:mm:ss'，
   *  回传接口 9 / 10 / 11 原样传（请求层编码回 wire） */
  startTime: string
  endTime: string
  ruleResult: string
  /** 单值（doc §5.1 出参表+样例；2026-12-24 用户确认单值，列显示同 Rule Name） */
  tid: string
  errorCode: string[]
  eqpId: string[]
  lotId: string[]
  carrierId: string[]
  userId: string[]
  /** 毫秒存、秒显（÷1000） */
  totalCostTime: number
  costSummary: number
  unaccountedCost: number
  /** 进行中 / 已完成 / 中断 / 超时封口（可选列，默认不显示） */
  execStatus: string
  /** HANG_LIST 长度；>0 行内钮可点开 Hang 明细弹窗、=0 不可点（2026-12-24 Hang 已落库，入口启用） */
  hangCount: number
  /** 动态耗时列数据源：item(LOCK/CALL) + group 命中那条取 summary */
  costBreakDown: CostBreakDownDto[]
}

/** 接口 9 · rule_info/detail 出参（弹窗日志逐批；doc 01 §5.3） */
export interface MESRuleLineLogDto {
  /** 重排、截断后的原始日志字符串，一行一条（LOG_RAW） */
  rawLogs: string[]
  /** 下次翻页游标；空串 = 翻页结束（行日志为空 / TXN 无 next / 本包含 END_LINE_ID） */
  cursor: string
}

/** 接口 10 · rule_info/hang_list 出参条目（doc 01 §5.4；Server Hang 列弹窗的数据源） */
export interface MESRuleHangInfoDto {
  /** 开始行 / 结束行的日志时间；入站已解码为 'YYYY-MM-DD HH:mm:ss' */
  startTime: string
  endTime: string
  /** 毫秒，展示秒 3 位小数 */
  hangCostMs: number
  startLineLog: string
  endLineLog: string
  /** Hang Reason（弹框加列推后，字段先带） */
  hangReason: string
  /** 行身份串（跳原文锚备用，不出列） */
  startLineId: string
  endLineId: string
}

/** 接口 8 · rule_info/raw_log/download 入参（Raw Log；doc 01 §5.2） */
export interface DownloadMESRawLogRo {
  /** 勾选行集合（1~N 行），字段成对传；指纹总数 ≤10（超过后端整单报错） */
  lines: DownloadMESRawLogLine[]
}
export interface DownloadMESRawLogLine {
  /** 块首行身份串（接口 7 出参） */
  startLineId: string
  /** 块首行时间：取接口 7 出参原值（UI 格式；请求层出站编码回 wire 14 位） */
  startTime: string
}

/** 接口 11 · rule_info/full_log/download 入参（弹窗全量下载；doc 01 §5.5） */
export interface DownloadMESFullLogRo {
  /** 块文档 _id（接口 7 出参） */
  blockId: string
  /** 块首行时间（定块索引名）：取接口 7 出参原值（UI 格式；请求层出站编码回 wire 14 位） */
  startTime: string
}
