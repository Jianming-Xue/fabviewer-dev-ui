/** 告警通知配置域对象（模块2 · 01 §2.2 FabViewerAlarmCfg；log_monitor 与 srv_hang_monitor 两域共用的嵌套对象，
 *  2026-11-10 新建）：随主配置同事务写入，无独立接口；前端消费方为模块件 AlarmCfgEditor。
 *  入站解码（feishuGroups 值归一）见 ../requests/alarmCfgRequest。 */

/** 通知配置提交体（嵌套于 LogMonitorCfgRo / ServerHangMonitorCfgRo）：
 *  四个列表字段均可空（空=该渠道不通知），notifyInterval 必填整数 2~99999、必须 > 1（分钟，聚合通知间隔；
 *  文档 v1.1.0：未传即拒、后端不补默认值） */
export interface AlarmCfgRo {
  /** 邮件收件人（逐条 email 格式校验） */
  mailToUsers: string[]
  /** 邮件抄送（不替代收件人；逐条 email 格式校验） */
  mailCCUsers: string[]
  /** 飞书群（feishuGroups，Json Map；2026-12-23 真实后端联调对齐文档 v1.1.0 / 后端 39d1e3c「飞书通知改按 webhook」——
   *  原 2026-11-12「Key=飞书组名」口径退役）：**Key=群机器人 webhook 地址**
   *  （^https://open\.feishu\.cn/open-apis/bot/v2/hook/\S+$，一个地址对应一个群、可填多个 key 逐群各发一条）、
   *  Value=该群内需 @ 的人 open_id 列表（ou_ 前缀；@ 的人须在对应群里否则不生效；空=该群不 @ 人仍发）；
   *  空 Map=不推飞书 */
  feishuGroups: Record<string, string[]>
  notifyInterval: number
}

/** 通知配置出参（文档01 §4.2：与 Ro 同形，列表空=[] 不回 null；**入站解码后形态**——wire 上 feishuGroups 的
 *  value 恰 1 个 open_id 时是字符串、0 个或多个才是数组，归一归请求层 decodeAlarmCfg） */
export type AlarmCfgDto = AlarmCfgRo

/** wire 形态（仅供入站解码入口的入参类型）：feishuGroups 值 string | string[]；脏数据行 alarmCfg 整体为 null */
export type AlarmCfgWire = Omit<AlarmCfgRo, 'feishuGroups'> & {
  feishuGroups: Record<string, string | string[]> | null
}
