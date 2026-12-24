import type { AlarmCfgDto, AlarmCfgWire } from '../types/alarmCfgTypes'

/**
 * 告警通知配置入站解码（telemetry-hub；AlarmCfg 嵌套于 log_monitor / srv_hang_monitor 两域行出参，
 * 无独立接口）：两域请求层 decodeRow 共用。出站不经本层——提交体直传 AlarmCfgRo（value 恒为 open_id 数组，
 * 后端 FeishuAtUsersRo 兼容 string 与 string[] 两种写法）。
 */

/** wire → UI：feishuGroups 的 value 归一为 open_id 列表（后端 FeishuAtUsersDto.MarshalJSON——恰 1 个元素出
 *  字符串、0 个或多个出数组；不归一则单 @ 人的组被当字符串按字符拆行）；alarmCfg 为 null（脏数据行）原样透传 */
export function decodeAlarmCfg(wire: AlarmCfgWire | null): AlarmCfgDto | null {
  if (!wire) return null
  return {
    ...wire,
    feishuGroups: Object.fromEntries(
      Object.entries(wire.feishuGroups ?? {}).map(([webhook, users]) => [
        webhook,
        Array.isArray(users) ? users : [users],
      ]),
    ),
  }
}
