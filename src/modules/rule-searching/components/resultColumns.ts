import type { MESRuleInfoDto } from '@/api/telemetry-hub/types/ruleInfoTypes'
import type { ColumnSettings } from '../stores/search'
import { msToSeconds } from '@/shared/utils/time'

/** 结果列种类：决定单元格渲染方式与导出取值 */
export type ColumnKind =
  | 'plain'
  | 'mono'
  /** TID 单值（用户定稿 2026-12-24）：超 TID_MAX_CHARS 字缩写、每格带复制钮（shared FvEllipsisCopy）；导出仍取完整值 */
  | 'tid'
  | 'multi'
  | 'result'
  | 'seconds'
  | 'breakdown-lock'
  | 'breakdown-call'

/** TID 列缩写阈值（字符数，用户定稿 2026-12-24）：超过即显示前 20 字 + 省略号，复制钮复制的仍是完整值 */
export const TID_MAX_CHARS = 20

export interface ResultColumn {
  key: string
  title: string
  kind: ColumnKind
  /** 动态耗时列的 item / group 名（§3.3：从 costBreakDown 按 item+group 筛 summary） */
  breakdownName?: string
  width?: number
}

type Translate = (key: string) => string

/** 列顺序固定五段：恒显示 14 → 可隐藏 3 → 可选 1 → 动态耗时 N → Server Hang 末列（§3.2） */
export function buildResultColumns(
  settings: ColumnSettings,
  dynamic: { kind: 'lock' | 'call'; name: string }[],
  t: Translate,
): ResultColumn[] {
  const cols: ResultColumn[] = [
    { key: 'environment', kind: 'mono', title: t('ruleSearch.columns.env') },
    { key: 'ipaddress', kind: 'mono', title: t('ruleSearch.columns.ipaddress') },
    { key: 'serverId', kind: 'mono', title: t('ruleSearch.columns.serverId') },
    { key: 'ruleName', kind: 'mono', title: t('ruleSearch.columns.ruleName'), width: 210 },
    { key: 'requestType', kind: 'plain', title: t('ruleSearch.columns.requestType') },
    { key: 'startTime', kind: 'mono', title: t('ruleSearch.columns.startTime'), width: 190 },
    { key: 'endTime', kind: 'mono', title: t('ruleSearch.columns.endTime'), width: 190 },
    { key: 'ruleResult', kind: 'result', title: t('ruleSearch.columns.ruleResult') },
    { key: 'errorCode', kind: 'multi', title: t('ruleSearch.columns.errorCode') },
    { key: 'eqpId', kind: 'multi', title: t('ruleSearch.columns.eqpId') },
    { key: 'lotId', kind: 'multi', title: t('ruleSearch.columns.lotId') },
    { key: 'carrierId', kind: 'multi', title: t('ruleSearch.columns.carrierId') },
    { key: 'userId', kind: 'multi', title: t('ruleSearch.columns.userId') },
    { key: 'tid', kind: 'tid', title: t('ruleSearch.columns.tid') },
  ]

  if (settings.showTotalCost) {
    cols.push({ key: 'totalCostTime', kind: 'seconds', title: t('ruleSearch.columns.totalCostTime') })
  }
  if (settings.showCostSummary) {
    cols.push({ key: 'costSummary', kind: 'seconds', title: t('ruleSearch.columns.costSummary') })
  }
  if (settings.showUnaccounted) {
    cols.push({
      key: 'unaccountedCost',
      kind: 'seconds',
      title: t('ruleSearch.columns.unaccountedCost'),
    })
  }
  if (settings.showExecStatus) {
    cols.push({ key: 'execStatus', kind: 'plain', title: t('ruleSearch.columns.execStatus') })
  }

  // 动态耗时列：前缀 + 空格 + 名称（§3.3）；前缀走 i18n——2026-12-24 用户定稿中文=锁 / 调用、英文仍 Lock / Call
  for (const d of dynamic) {
    cols.push({
      key: `breakdown:${d.kind}:${d.name}`,
      title: `${d.kind === 'lock' ? t('ruleSearch.columns.lockPrefix') : t('ruleSearch.columns.callPrefix')} ${d.name}`,
      kind: d.kind === 'lock' ? 'breakdown-lock' : 'breakdown-call',
      breakdownName: d.name,
    })
  }
  return cols
}

/** 单元格文本（Export 取值用：多值逗号拼接、耗时转秒、动态列筛 breakdown） */
export function cellText(row: MESRuleInfoDto, col: ResultColumn): string {
  switch (col.kind) {
    case 'multi': {
      const v = row[col.key as keyof MESRuleInfoDto]
      return Array.isArray(v) ? v.join(', ') : String(v ?? '')
    }
    case 'seconds': {
      const v = Number(row[col.key as keyof MESRuleInfoDto])
      return msToSeconds(v)
    }
    case 'breakdown-lock':
    case 'breakdown-call': {
      const group = col.kind === 'breakdown-lock' ? 'LOCK' : 'CALL'
      const hit = row.costBreakDown.find((b) => b.group === group && b.item === col.breakdownName)
      return hit ? msToSeconds(hit.summary) : '' // 缺该项耗时显示空（§3.3）
    }
    default:
      return String(row[col.key as keyof MESRuleInfoDto] ?? '')
  }
}
