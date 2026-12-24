/** MES Server Hang 告警展示域对象（模块2 · 06，文档冻结 v1.0.0；后端 telemetry-hub 2026-12 实现，出入以其为准）：
 *  只消费 monitor-alarm 写入状态表 FvSrvHangMonitorAlarmState 的 issue——查看、解决；不产生告警。
 *  时间字段 wire=yyyyMMddHHmmss、零值空串（可空的 resolvedTime 出**空串不出 null**）——
 *  入站解码归请求层 decodeRow，UI 侧恒为 'YYYY-MM-DD HH:mm:ss' 或空串。 */

/** 明细一行（§2.3 / §4.3，17 字段；解决提交的返回元素同此） */
export interface ServerHangMonitorDetailDto {
  /** 每条 issue 唯一标识（结果索引 _id 原文，自带竖线：A `END_LINE_ID|Server Hang` / B `BlockId|Endless Rule`）：
   *  行主键与解决提交标识 */
  issueId: string
  environment: string
  /** 以下三项是告警生成时的配置快照（改配置不影响历史行） */
  priority: string
  /** 秒 */
  maxDelay: number
  /** 秒 */
  maxRuleCost: number
  /** 三态照 Oracle 快照显示：Server Hang / Endless Rule / Rule Recovered（系统自动恢复行） */
  issueType: string
  /** 以下四字段取自日志源（OpenSearch），取不到为空串 */
  hostIpAddress: string
  serverId: string
  /** 块首行原文 */
  ruleMessage: string
  tId: string
  ruleName: string
  /** 挂起开始时间（统计窗口按它过滤） */
  issueTime: string
  reportTime: string
  alarmed: boolean
  /** 空=未解决；行状态布尔 resolved 由 UI 据此派生，出参不带 */
  resolvedTime: string
  /** 处置人；系统自动恢复行是 System */
  resolvedUser: string
  resolvedComment: string
}

/** 解决提交体（§4.2；单条 Resolved 开关与批量 Resolve 钮同走，issueId 整串等值定位） */
export interface ResolveServerHangMonitorAlarmRo {
  /** 只放未解决行的 issueId */
  issueIds: string[]
  /** 必填；长度与字符集归前端约束 */
  resolvedComment: string
}
