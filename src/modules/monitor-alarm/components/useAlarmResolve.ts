import { computed, type Ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { showOpError } from '@/shared/api/opError'
import { openInteractiveDialog } from '@/shared/dialog/openInteractiveDialog'
import { useAlertToast } from '@/shared/toast/useAlertToast'

import ResolveAlarmDialog from '../dialogs/ResolveAlarmDialog.vue'

import type { LogMonitorAlarmDetailDto } from '@/api/telemetry-hub/types/logMonitorAlarmTypes'
import type { ServerHangMonitorDetailDto } from '@/api/telemetry-hub/types/srvHangMonitorAlarmTypes'

/**
 * 告警解决提交链路（模块2 · 05 §2.4 / 06 §2.4，2026-12-24；关键字 / Server Hang 两展示页共用）：
 * 两个入口同一套链路——行内 Resolved 开关（单条）与表下方 Resolve 钮（批量，只提交选中行里未解决的）。
 * - 开关走 FvTable switch 列定式「先写回行再抛事件」：这里开解决弹窗，**取消 / 失败回拨**该格；
 * - 成功后按返回 Dto 以 issueId 合并回显——**非空字段覆盖、空串保留原值**（后端先提交事务再补日志源字段，
 *   日志源失败时那几个字段回空串，不能把列表里已有的 lotId / ruleMessage 等冲成空）；
 *   不重查、不隐藏行（「只看未解决」开着时也保留）；
 * - 已解决的行移出多选（选中对象是旧引用，留着会在下次批量提交时带上已解决行）。
 */

/** 解决链路依赖的最小行形状（两域出参 Dto 同有） */
export interface ResolvableRow {
  issueId: string
  resolvedTime: string
}

export type AlarmResolveDomain = 'logMonitor' | 'srvHangMonitor'

/** 「非空字段覆盖、空串保留原值」合并 */
export function mergeResolvedRow<Row extends object>(base: Row, patch: Row): Row {
  const out = { ...base } as Record<string, unknown>
  for (const [key, value] of Object.entries(patch)) {
    if (value === '' || value === null || value === undefined) continue
    out[key] = value
  }
  return out as Row
}

export function useAlarmResolve<Row extends ResolvableRow>(opts: {
  domain: AlarmResolveDomain
  /** 当前页行（可写 ref）：成功后就地合并 */
  rows: Ref<Row[]>
  /** 表格多选（可写 ref）：成功后把已解决的行移出 */
  selected: Ref<Row[]>
}) {
  const { t } = useI18n()
  const toast = useAlertToast()

  /** 选中行里的未解决行——Resolve 钮可用性与批量提交的唯一依据 */
  const selectedUnresolved = computed(() => opts.selected.value.filter((r) => !r.resolvedTime))

  /** 开解决弹窗并提交；true = 已合并回显，false = 取消 */
  async function resolveRows(targets: Row[]): Promise<boolean> {
    const issueIds = [...new Set(targets.map((r) => r.issueId))]
    if (!issueIds.length) return false
    const updated = await openInteractiveDialog<
      { issueIds: string[]; domain: AlarmResolveDomain },
      LogMonitorAlarmDetailDto[] | ServerHangMonitorDetailDto[]
    >(ResolveAlarmDialog, { issueIds, domain: opts.domain })
    if (!updated) return false
    const byId = new Map(updated.map((r) => [r.issueId, r as unknown as Row]))
    opts.rows.value = opts.rows.value.map((r) => {
      const patch = byId.get(r.issueId)
      return patch ? mergeResolvedRow(r, patch) : r
    })
    opts.selected.value = opts.selected.value.filter((r) => !byId.has(r.issueId))
    toast.success(t('monitorAlarm.alarmView.resolvedToast', { n: byId.size }))
    return true
  }

  /** 行内 Resolved 开关（FvTable switch-change）：只处理「关 → 开」；已解决不可改回（开关本就禁用，此处防御） */
  async function onResolvedSwitch(payload: { item: Row; key: string; value: boolean }): Promise<void> {
    if (!payload.value) return
    let ok = false
    try {
      ok = await resolveRows([payload.item])
    } catch (e) {
      showOpError(e)
    }
    // 取消 / 失败回拨：派生字段 resolved 是 FvTable switch 列的取值来源
    if (!ok) (payload.item as unknown as Record<string, unknown>).resolved = false
  }

  /** 批量 Resolve：issueIds 只放选中行里未解决的 */
  async function resolveSelected(): Promise<void> {
    if (!selectedUnresolved.value.length) return
    try {
      await resolveRows(selectedUnresolved.value)
    } catch (e) {
      showOpError(e)
    }
  }

  return { selectedUnresolved, onResolvedSwitch, resolveSelected }
}
