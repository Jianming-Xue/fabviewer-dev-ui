import type { AlarmCfgDto, AlarmCfgRo } from '../types/alarmCfgTypes'

/**
 * 告警通知配置 Mock 公共件（telemetry-hub；logMonitorCfgMock / srvHangMonitorCfgMock 共用）：
 * feishuGroups 契约（2026-12-23 真实后端联调对齐文档 v1.1.0 / 后端 39d1e3c「飞书通知改按 webhook」）=
 * Key 群机器人 webhook 地址 → Value open_id 列表——入参 value 兼容 string / string[]、出参恰 1 个出字符串
 * （FeishuAtUsersDto.MarshalJSON；入站解码归请求层 decodeAlarmCfg）、逐键逐项格式校验。Mock 扮演后端说 wire。
 */

/** 后端 validFeishuWebhookFormat 同式 */
const WEBHOOK_RE = /^https:\/\/open\.feishu\.cn\/open-apis\/bot\/v2\/hook\/\S+$/
/** 后端 validFeishuOpenIDFormat 同式 */
const OPEN_ID_RE = /^ou_\S+$/

/** 入参归一（后端 FeishuAtUsersRo：string / string[] 两写法都收）+ 深拷贝（防消费方引用改动污染内存态） */
export function normAlarm(a: AlarmCfgRo): AlarmCfgRo {
  return {
    mailToUsers: [...(a.mailToUsers ?? [])],
    mailCCUsers: [...(a.mailCCUsers ?? [])],
    feishuGroups: Object.fromEntries(
      Object.entries(a.feishuGroups ?? {}).map(([k, v]) => [k, Array.isArray(v) ? [...v] : [String(v)]]),
    ),
    notifyInterval: a.notifyInterval,
  }
}

/** 出参 wire 形态：value 恰 1 个 open_id 出字符串、0 个或多个出数组
 *  （Dto 类型记的是入站解码后形态，wire 形态只在此处与请求层解码入口出现，故断言） */
export function alarmCfgToWire(a: AlarmCfgRo): AlarmCfgDto {
  const n = normAlarm(a)
  return {
    ...n,
    feishuGroups: Object.fromEntries(
      Object.entries(n.feishuGroups).map(([k, rows]) => [k, rows.length === 1 ? rows[0] : rows]),
    ),
  } as unknown as AlarmCfgDto
}

/** feishuGroups 逐键逐项格式校验（后端 validateFeishuGroups 同口径）+ 序列化 ≤4000；通过返回 null */
export function validateFeishuGroups(groups: Record<string, string[]> | undefined): string | null {
  for (const [webhook, users] of Object.entries(groups ?? {})) {
    if (!WEBHOOK_RE.test(webhook.trim()))
      return `feishuGroups 的群机器人 webhook 地址不合法（ParameterInvalid）：${webhook}`
    const badIds = users.filter((id) => !OPEN_ID_RE.test(id.trim()))
    if (badIds.length) return `feishuGroups 的 open_id 不合法（ParameterInvalid）：${badIds.join('、')}`
  }
  if (JSON.stringify(groups ?? {}).length > 4000) return 'FeishuGroups 序列化超长（ParameterInvalid）：≤4000 字符'
  return null
}
