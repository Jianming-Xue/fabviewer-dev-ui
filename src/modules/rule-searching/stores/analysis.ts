import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'

import { fetchRuleInfoPage } from '@/api/telemetry-hub/requests/ruleInfoRequest'
import {
  fetchMiscCallSysList,
  fetchMiscEnvList,
  fetchMiscLockObjectList,
} from '@/api/telemetry-hub/requests/systemMiscRequest'

import type { MESRuleInfoDto, QueryMESRuleInfoRo } from '@/api/telemetry-hub/types/ruleInfoTypes'
import { minutesAgo, nowMinute, toApiTime14 } from '@/shared/utils/time'
import { useCursorTable } from '../components/useCursorTable'

/**
 * MES Rule 实效分析页态（模块 1 · 功能 2，doc 02 冻结 v1.0.0 口径，2026-12-16 新建）：
 * Source 区 5 条件（Environment/TID 必填）游标升序；Target 区门禁=Source 选中 1 条才可用，
 * 换选/取消 → Target 条件复位+列表清空+7 开关回全关（§3.5）；Rule Name 恒带 Source 行、
 * TID 不参与（§3.4）；Same X 7 开关勾上取 Source 行同名字段——**入参设计即单值**（2026-12-24 用户确认，
 * 真实后端同口径）：rule_info/page 的 eqpId/carrierId/lotId/ipaddress 只收 string（传数组整单拒收），
 * Source 行块侧多值时取首值下传；空串=不带条件、设计上没有「为空」过滤——Source 行取值为空时由前端
 * 剔除该字段非空的行（与剔除 Source 行同手法），快速检索沿游标续拉到出现首行为止；
 * Deep Search 默认开：关=快速检索（前端剔除 Source 行后取第一行并默认选中，接口无排除参数）；
 * 两列表共用一份列设置（页内一个抽屉实例）；列设置本地记忆独立键（不与功能 1 互染）。
 */

const COLUMNS_KEY = 'rule-searching.analysis.columns'

export interface ColumnSettings {
  showTotalCost: boolean
  showCostSummary: boolean
  showUnaccounted: boolean
  showExecStatus: boolean
  lockObjects: string[]
  callSys: string[]
}

const DEFAULT_COLUMNS: ColumnSettings = {
  showTotalCost: true,
  showCostSummary: true,
  showUnaccounted: true,
  showExecStatus: false,
  lockObjects: [],
  callSys: [],
}

function loadColumns(): ColumnSettings {
  try {
    const raw = localStorage.getItem(COLUMNS_KEY)
    if (raw) return { ...DEFAULT_COLUMNS, ...(JSON.parse(raw) as Partial<ColumnSettings>) }
  } catch {
    /* 忽略损坏的本地存储 */
  }
  return { ...DEFAULT_COLUMNS }
}

/** Same X 块侧多值出参 → 入参单值（设计即单值字符串）：取首值，空数组=undefined（不传） */
function firstOrUndefined(list: string[]): string | undefined {
  return list.length ? list[0] : undefined
}
/** Same X 七开关键（§3.2；键名即 Target 过滤入参语义） */
export interface SameXState {
  environment: boolean
  hostIp: boolean
  serverId: boolean
  eqp: boolean
  carrier: boolean
  lot: boolean
  ruleResult: boolean
}

const SAME_X_KEYS: (keyof SameXState)[] = [
  'environment',
  'hostIp',
  'serverId',
  'eqp',
  'carrier',
  'lot',
  'ruleResult',
]

function defaultSourceFilters() {
  return { env: '', startTime: minutesAgo(60), endTime: nowMinute(), ruleName: '', tid: '' }
}

function defaultTargetFilters() {
  return { env: '', startTime: minutesAgo(60), endTime: nowMinute() }
}

export const useAnalysisStore = defineStore('rule-searching-analysis', () => {
  const envOptions = ref<string[]>([])
  /** Lock / Call 耗时列候选（列设置抽屉逐项展开用）：进页面查一次，抽屉只读、不再发请求（用户定稿 2026-12-24） */
  const lockObjectOptions = ref<string[]>([])
  const callSysOptions = ref<string[]>([])

  async function loadOptions() {
    // 三项并行；单项失败降级空候选不阻断（Misc 口径）
    const [env, lockObject, callSys] = await Promise.allSettled([
      fetchMiscEnvList(),
      fetchMiscLockObjectList(),
      fetchMiscCallSysList(),
    ])
    if (env.status === 'fulfilled') envOptions.value = env.value
    if (lockObject.status === 'fulfilled') lockObjectOptions.value = lockObject.value
    if (callSys.status === 'fulfilled') callSysOptions.value = callSys.value
  }

  // ===== Source 区（不好的那条；升序 descTime=false §2.5） =====
  const sourceFilters = ref(defaultSourceFilters())
  const activeSourceRo = ref<QueryMESRuleInfoRo | null>(null)

  const sourceZone = useCursorTable<MESRuleInfoDto>((cursor) => {
    const ro = activeSourceRo.value
    if (!ro) return Promise.resolve({ contents: [], cursor: '' })
    return fetchRuleInfoPage({ ...ro, cursor })
  })

  /** Source 单选 1 条（选中的这条即 Source §2.5；行点击选中/再点取消=FvTable single 内置） */
  const sourceSelected = ref<MESRuleInfoDto | null>(null)

  function searchSource(): boolean {
    const f = sourceFilters.value
    if (!f.env || !f.tid) return false // Environment/TID 必填（§2.2）
    activeSourceRo.value = {
      cursor: '',
      environment: f.env,
      startTime: toApiTime14(f.startTime),
      endTime: toApiTime14(f.endTime),
      ruleName: f.ruleName || undefined,
      tid: f.tid,
      descTime: false, // Source 按 Start Time 正序（§2.5）
      minRuleCost: 0, // 本功能不按耗时过滤——全量窗覆盖（§2.4 只填五字段+descTime）
      maxRuleCost: 99999.99,
    }
    sourceSelected.value = null
    sourceZone.search()
    return true
  }

  // ===== Target 区（好的那条；门禁=Source 选中；换选/取消清空复位 §3.5） =====
  const targetFilters = ref(defaultTargetFilters())
  const sameX = ref<SameXState>({
    environment: false,
    hostIp: false,
    serverId: false,
    eqp: false,
    carrier: false,
    lot: false,
    ruleResult: false,
  })
  /** Deep Search 默认开（§3.6）：关=快速检索（只输出第一行并默认选中） */
  const deepSearch = ref(true)
  const activeTargetRo = ref<QueryMESRuleInfoRo | null>(null)

  /** Same X 空值剔除谓词（searchTarget 每次重算）：设计上入参没有「为空」过滤（空串=不带条件）——
   *  Source 行勾选字段取值为空时，这里记下「该字段非空的行要剔除」 */
  let emptyXExcludes: Array<(r: MESRuleInfoDto) => boolean> = []

  const targetZone = useCursorTable<MESRuleInfoDto>(
    async (cursor) => {
      const ro = activeTargetRo.value
      if (!ro) return { contents: [], cursor: '' }
      /** 存活行：非 Source 行（§3.6；接口无排除参数——按 blockId 客户端剔除，快速/深度都剔）且通过空值剔除 */
      const keep = (r: MESRuleInfoDto) =>
        r.blockId !== sourceSelected.value?.blockId && !emptyXExcludes.some((ex) => ex(r))
      const quick = !deepSearch.value
      let cur = cursor
      for (;;) {
        const resp = await fetchRuleInfoPage({ ...ro, cursor: cur })
        const contents = resp.contents.filter(keep)
        if (!quick) return { contents, cursor: resp.cursor }
        // 快速检索「只输出第一行」= 满足全部条件的首行：本批有存活 → 只留第一行、不再翻页；
        // 剔除后本批无存活且未拉尽 → 沿游标续拉
        if (contents.length) return { contents: contents.slice(0, 1), cursor: '' }
        if (!resp.cursor) return { contents, cursor: '' }
        cur = resp.cursor
      }
    },
    { singleShot: () => !deepSearch.value }, // 快速检索只取一批（结果只输出第一行）
  )

  const targetSelected = ref<MESRuleInfoDto | null>(null)

  /** Source 换选 / 取消选中 → Target 条件复位、列表清空、7 开关回全关（§3.5） */
  function resetTarget() {
    targetFilters.value = defaultTargetFilters()
    for (const k of SAME_X_KEYS) sameX.value[k] = false
    deepSearch.value = true
    targetSelected.value = null
    activeTargetRo.value = null
    targetZone.search()
  }

  watch(sourceSelected, () => resetTarget())

  /** 快速检索：首批回来后默认选中第一行（§3.6） */
  const quickPending = ref(false)
  watch(
    () => targetZone.loading.value,
    (now, before) => {
      if (before && !now && quickPending.value) {
      quickPending.value = false
      targetSelected.value = targetZone.batchRows.value[0] ?? null
    }
  },
  // post：须等 FvTable 对新一批数据走完「替换分支·单选清选中」再写默认选中——pre 先写会被
  // 同一轮刷新里表格随后的清选中（emit update:selected=null）冲掉（2026-12-23 真实后端联调实测）
  { flush: 'post' },
)

  function searchTarget(): boolean {
    const src = sourceSelected.value
    if (!src) return false // 门禁（§3.1）
    const f = targetFilters.value
    const env = sameX.value.environment ? src.environment : f.env
    if (!env) return false // Environment 必填（勾 Same Environment 则取 Source 行）
    // Source 行取值为空的勾选字段 → 剔除该字段非空的行（入参设计上没有「为空」过滤）
    emptyXExcludes = [
      ...(sameX.value.eqp && !src.eqpId.length ? [(r: MESRuleInfoDto) => r.eqpId.length > 0] : []),
      ...(sameX.value.carrier && !src.carrierId.length ? [(r: MESRuleInfoDto) => r.carrierId.length > 0] : []),
      ...(sameX.value.lot && !src.lotId.length ? [(r: MESRuleInfoDto) => r.lotId.length > 0] : []),
      ...(sameX.value.ruleResult && !src.ruleResult ? [(r: MESRuleInfoDto) => !!r.ruleResult] : []),
    ]
    activeTargetRo.value = {
      cursor: '',
      environment: env,
      startTime: toApiTime14(f.startTime), // Target 自己的时间（§3.3）
      endTime: toApiTime14(f.endTime),
      ruleName: src.ruleName, // 恒带 Source 行 RULENAME（无开关不可改 §3.4）
      // tid 不传（Target 不按 TID 过滤 §3.6）
      ipaddress: sameX.value.hostIp ? src.ipaddress : undefined,
      serverId: sameX.value.serverId ? [src.serverId] : undefined,
      // 多值字段取首值（入参设计即单值字符串：ABC 精确 / ABC* 前缀；空值不传、走 emptyXExcludes 前端剔除）
      eqpId: sameX.value.eqp ? firstOrUndefined(src.eqpId) : undefined,
      carrierId: sameX.value.carrier ? firstOrUndefined(src.carrierId) : undefined,
      lotId: sameX.value.lot ? firstOrUndefined(src.lotId) : undefined,
      ruleResult: sameX.value.ruleResult && src.ruleResult ? src.ruleResult : undefined,
      descTime: true, // Target 按 Start Time 倒排（§3.6）
      minRuleCost: 0,
      maxRuleCost: 99999.99,
    }
    targetSelected.value = null
    quickPending.value = !deepSearch.value
    targetZone.search()
    return true
  }

  // ===== 列设置（两列表共用一份 §2.6；独立本地记忆键） =====
  const columns = ref<ColumnSettings>(loadColumns())

  function applyColumns(next: ColumnSettings) {
    columns.value = { ...next }
    localStorage.setItem(COLUMNS_KEY, JSON.stringify(next))
  }

  const dynamicColumns = computed(() => [
    ...columns.value.lockObjects.map((o) => ({ kind: 'lock' as const, name: o })),
    ...columns.value.callSys.map((c) => ({ kind: 'call' as const, name: c })),
  ])

  return {
    envOptions,
    lockObjectOptions,
    callSysOptions,
    loadOptions,
    sourceFilters,
    sourceSelected,
    searchedSource: computed(() => activeSourceRo.value !== null),
    searchSource,
    targetFilters,
    sameX,
    deepSearch,
    targetSelected,
    searchedTarget: computed(() => activeTargetRo.value !== null),
    searchTarget,
    // 双游标区状态扁平暴露（前缀 s/t；顶层 ref → storeToRefs 直解，模板 v-model 无嵌套解包歧义）
    sBatchRows: sourceZone.batchRows,
    sAccumulated: sourceZone.accumulated,
    sPageIndex: sourceZone.pageIndex,
    sPageContent: sourceZone.pageContent,
    sLoading: sourceZone.loading,
    sLoadError: sourceZone.loadError,
    sRetry: sourceZone.retry,
    tBatchRows: targetZone.batchRows,
    tAccumulated: targetZone.accumulated,
    tPageIndex: targetZone.pageIndex,
    tPageContent: targetZone.pageContent,
    tLoading: targetZone.loading,
    tLoadError: targetZone.loadError,
    tRetry: targetZone.retry,
    columns,
    applyColumns,
    dynamicColumns,
  }
})
