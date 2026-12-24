/** MES 关键字告警展示域对象（模块2 · 05，文档冻结 v1.0.0；后端 telemetry-hub 2026-12 实现，出入以其为准）：
 *  只消费 monitor-alarm 写入状态表 FvLogMonitorAlarmState 的 issue——查看、解决、Alarm Log 下载；不产生告警。
 *  时间字段 wire=yyyyMMddHHmmss、零值空串（可空的 resolvedTime / lastAlarmTime 出**空串不出 null**）——
 *  入站解码归请求层 decodeRow，UI 侧恒为 'YYYY-MM-DD HH:mm:ss' 或空串。 */

/** 结果索引的 issueType 四取值（shared-business-lib constants.IssueType*；Alarm Log 下载入参用） */
export type MonitorIssueType = 'Keyword' | 'Server Hang' | 'Endless Rule' | 'Rule Recovered'

/** 汇总一行（§2.2：一个 Environment + Item；五个计数都按 issue 数量统计、落在同一统计窗口 previousDays 内） */
export interface LogMonitorSummaryInfoDto {
  environment: string
  item: string
  /** 行内快照等级（规则改过等级后旧行仍是旧值，不 join 规则表） */
  priority: string
  /** 窗口内未解决数 */
  remainingCnt: number
  totalCnt: number
  totalResolvedCnt: number
  /** 今日（固定今日边界，与窗口无关）issue 数 */
  dailyCnt: number
  dailyResolvedCnt: number
  /** 最近一次**发通知**的时刻（不是告警生成时刻）；从未通知为空串 */
  lastAlarmTime: string
}

/** 明细一行（§2.3 / §4.2，15 字段；解决提交的返回元素同此） */
export interface LogMonitorAlarmDetailDto {
  environment: string
  item: string
  /** 以下五字段取自日志源（OpenSearch），取不到为空串 */
  lotId: string
  hostIpAddress: string
  /** 块首行原文，含请求参数（More Info 用 FvMESRequestMessageParser 解析展示） */
  ruleMessage: string
  /** 命中行原文 */
  issueMessage: string
  tId: string
  ruleName: string
  issueTime: string
  reportTime: string
  /** 空=未解决；行状态布尔 resolved 由 UI 据此派生，出参不带 */
  resolvedTime: string
  resolvedUser: string
  resolvedComment: string
  alarmed: boolean
  /** 每条 issue 唯一标识（结果索引 _id 原文，形如 LineId|Item）：行主键与解决提交标识 */
  issueId: string
}

/** 解决提交体（§4.3；单条 Resolved 开关与批量 Resolve 钮同走——issueIds 恒数组形态） */
export interface ResolveLogMonitorAlarmRo {
  /** 只放未解决行的 issueId */
  issueIds: string[]
  /** 必填；长度与字符集归前端约束（服务端只守必填，超长由库表列宽拦） */
  resolvedComment: string
}

/** Alarm Log 下载入参（§4.5；issueType 是后端增补的必填项——文档 Ro 只写 issueIds） */
export interface DownloadLogMonitorAlarmRo {
  /** 明细列表当前多选选中行的 issueId（去重后最多 500） */
  issueIds: string[]
  /** 结果索引的 issueType：决定到哪张状态表取行（Keyword → 关键字表；其余三个 → Server Hang 表） */
  issueType: MonitorIssueType
}
