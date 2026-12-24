import { computed, ref } from 'vue'
import { defineStore } from 'pinia'

import { fetchRuleInfoPage } from '@/api/telemetry-hub/requests/ruleInfoRequest'
import {
  fetchMiscCallSysList,
  fetchMiscEnvList,
  fetchMiscIpAddressList,
  fetchMiscLockObjectList,
  fetchMiscRuleResultList,
  fetchMiscServerCategoryList,
} from '@/api/telemetry-hub/requests/systemMiscRequest'

import type { MESRuleInfoDto, QueryMESRuleInfoRo } from '@/api/telemetry-hub/types/ruleInfoTypes'
import { minutesAgo, nowMinute, normalizeServerNumbers, toApiTime14 } from '@/shared/utils/time'
import { useCursorTable } from '../components/useCursorTable'

/**
 * MES Rule 信息检索页态（模块 1 · 功能 1，doc 01 冻结 v1.0.0 口径，2026-12-16 游标化重写）：
 * - 结果表 cursor 逐批（useCursorTable 适配 FvTable infinite；选中=多选，加载更多保留、Search/重置清空）；
 * - 候选六项走 systemMiscRequest（sys_misc/*，裸 string[]，silent 失败降级空候选）；
 * - 时间传参 14 位补 00（toApiTime14）；Min/Max Cost number 秒原样传（后端 ×1000）；
 * - Server Number 只在点 Search 那一刻校验（§2.8）；折叠区收起即清空（§2.6，本地记忆）；
 * - 列设置确认后不重查就地重渲（§3.3，本地记忆）。
 */

/** 折叠开关状态记忆（§2.6：存浏览器本地） */
const MORE_KEY = 'rule-searching.moreShown'
/** 列设置记忆（§3.3：Lock Object / Call Sys 与可隐列勾选，存浏览器本地） */
const COLUMNS_KEY = 'rule-searching.columns'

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
  showExecStatus: false, // EXEC_STATUS 默认不显示，勾选才出（§3.2）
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

function defaultFilters() {
  return {
    env: '',
    serverCategory: '',
    serverNumber: '',
    startTime: minutesAgo(60),
    endTime: nowMinute(),
    ruleName: '',
    tid: '',
    eqpId: '',
    carrierId: '',
    lotId: '',
    minCost: '0',
    maxCost: '999',
    descTime: false,
    // 折叠区 4 项（收起即清空）
    ipaddress: '',
    userId: '',
    errorCode: '',
    ruleResult: '',
  }
}

export const useSearchStore = defineStore('rule-searching', () => {
  // ===== 条件区（默认值见 §2.5「重置」） =====
  const filters = ref(defaultFilters())

  const moreShown = ref(localStorage.getItem(MORE_KEY) === 'true')
  function toggleMore() {
    moreShown.value = !moreShown.value
    localStorage.setItem(MORE_KEY, String(moreShown.value))
    if (!moreShown.value) {
      // 收起那一刻立即清空这 4 项（§2.6）
      filters.value.ipaddress = ''
      filters.value.userId = ''
      filters.value.errorCode = ''
      filters.value.ruleResult = ''
    }
  }

  // ===== 候选（sys_misc 六端点；Host IP 随 Environment 变化重取并清空已选 §2.7） =====
  const options = ref({
    env: [] as string[],
    serverCategory: [] as string[],
    ruleResult: [] as string[],
    lockObject: [] as string[],
    callSys: [] as string[],
    ipaddress: [] as string[],
  })

  async function loadOptions() {
    // Host IP 虽默认收起，进页面照旧调候选接口（§2.3）；单项失败降级空候选不阻断（Misc 口径）
    const [env, category, ruleResult, lockObject, callSys, ip] = await Promise.allSettled([
      fetchMiscEnvList(),
      fetchMiscServerCategoryList(),
      fetchMiscRuleResultList(),
      fetchMiscLockObjectList(),
      fetchMiscCallSysList(),
      fetchMiscIpAddressList(),
    ])
    if (env.status === 'fulfilled') options.value.env = env.value
    if (category.status === 'fulfilled') options.value.serverCategory = category.value
    if (ruleResult.status === 'fulfilled') options.value.ruleResult = ruleResult.value
    if (lockObject.status === 'fulfilled') options.value.lockObject = lockObject.value
    if (callSys.status === 'fulfilled') options.value.callSys = callSys.value
    if (ip.status === 'fulfilled') options.value.ipaddress = ip.value
  }

  /** Environment 变化：重取 Host IP 候选并清空已选（§2.7） */
  async function reloadIpOptions(environment: string) {
    try {
      options.value.ipaddress = await fetchMiscIpAddressList(environment || undefined)
    } catch {
      options.value.ipaddress = []
    }
    filters.value.ipaddress = ''
  }

  // ===== 结果表（游标逐批 500；条件在 Search 那一刻冻结，触底续批条件不变 §3.1） =====

  /** Search 那一刻组装并冻结的查询体（null=Server Number 校验未过，调用方拦截不发请求 §2.8） */
  function buildRo(): QueryMESRuleInfoRo | null {
    const f = filters.value
    let serverId: string[] | undefined
    if (f.serverCategory) {
      const numbers = normalizeServerNumbers(f.serverNumber)
      if (numbers === null) return null
      if (numbers.length > 0) serverId = numbers.map((n) => `${f.serverCategory}srv.${n}`)
    }
    return {
      cursor: '',
      environment: f.env || undefined,
      serverCategory: f.serverCategory || undefined,
      serverId,
      startTime: toApiTime14(f.startTime),
      endTime: toApiTime14(f.endTime),
      ruleName: f.ruleName || undefined,
      tid: f.tid || undefined,
      eqpId: f.eqpId || undefined,
      carrierId: f.carrierId || undefined,
      lotId: f.lotId || undefined,
      ipaddress: f.ipaddress || undefined,
      userId: f.userId || undefined,
      errorCode: f.errorCode || undefined,
      ruleResult: f.ruleResult || undefined,
      minRuleCost: Number(f.minCost) || 0,
      maxRuleCost: Number(f.maxCost) || 999,
      descTime: f.descTime,
    }
  }

  const activeRo = ref<QueryMESRuleInfoRo | null>(null)

  // 游标状态逐个展开（setup store 顶层 ref → storeToRefs 可解出，模板 v-model 直绑）
  const {
    batchRows,
    accumulated,
    pageIndex,
    pageContent,
    loading: tableLoading,
    loadError,
    searchDone,
    search: runCursorSearch,
    retry: retryCursor,
  } = useCursorTable<MESRuleInfoDto>((cursor) => {
    const ro = activeRo.value
    if (!ro) return Promise.resolve({ contents: [], cursor: '' })
    return fetchRuleInfoPage({ ...ro, cursor })
  })

  /** 是否已查询过（区分「未查询引导」与「空结果」状态） */
  const searched = computed(() => activeRo.value !== null)

  /** 多选选中行（加载更多保留=组件 append 语义；Search/重置一律清空 §3.6） */
  const selected = ref<MESRuleInfoDto[]>([])

  function search(): boolean {
    const ro = buildRo()
    if (!ro) return false
    activeRo.value = ro
    selected.value = [] // 重新 Search 一律清空选中（§3.6）
    runCursorSearch()
    return true
  }

  /** 重置：条件区恢复进页面默认值；结果清空回未查询态；不自动查询（§2.5） */
  function reset() {
    filters.value = defaultFilters()
    activeRo.value = null
    selected.value = []
    runCursorSearch() // 清空列表回未查询态（activeRo null → 直落空批）
  }

  // ===== 列设置（确认后不重查，就地重渲；本地记忆 §3.3） =====
  const columns = ref<ColumnSettings>(loadColumns())

  function applyColumns(next: ColumnSettings) {
    columns.value = { ...next }
    localStorage.setItem(COLUMNS_KEY, JSON.stringify(next))
  }

  /** 动态耗时列：Lock + 空格 + 对象名 / Call + 空格 + 系统名（§3.3） */
  const dynamicColumns = computed(() => [
    ...columns.value.lockObjects.map((o) => ({ kind: 'lock' as const, name: o })),
    ...columns.value.callSys.map((c) => ({ kind: 'call' as const, name: c })),
  ])

  return {
    filters,
    moreShown,
    toggleMore,
    options,
    loadOptions,
    reloadIpOptions,
    searched,
    selected,
    search,
    reset,
    columns,
    applyColumns,
    dynamicColumns,
    // 游标表状态（useCursorTable 展开件；Export 用 accumulated，重试用 retryCursor）
    batchRows,
    accumulated,
    pageIndex,
    pageContent,
    tableLoading,
    loadError,
    searchDone,
    retryCursor,
  }
})
