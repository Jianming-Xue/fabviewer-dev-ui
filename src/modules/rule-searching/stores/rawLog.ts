import { computed, ref } from 'vue'
import { defineStore } from 'pinia'

import { fetchRawLogFileList } from '@/api/telemetry-hub/requests/rawLogRequest'
import {
  fetchMiscEnvList,
  fetchMiscIpAddressList,
  fetchMiscServerCategoryList,
} from '@/api/telemetry-hub/requests/systemMiscRequest'

import type { RawLogFileDto } from '@/api/telemetry-hub/types/rawLogTypes'
import { minutesAgo, nowMinute, toApiTime14 } from '@/shared/utils/time'

/**
 * 原始日志下载页态（模块 1 · 功能 3，doc 03 冻结 v1.0.0 口径，2026-12-16 新建）：
 * 5 条件（Server Category 必填空拦 Search；时间窗 ≤3 天即时校验；env 变重取 Host IP 候选并清空已选）；
 * 结果不分页一次全量（fileId 不出列）；多选（Search/重置清空）；Download 前端软上限 10 文件禁用兜一道
 * （doc §6.2 后端 >10 指纹整单报错）。
 */

function defaultFilters() {
  return {
    env: '',
    ipaddress: '',
    serverCategory: '',
    startTime: minutesAgo(60),
    endTime: nowMinute(),
  }
}

/** 单次下载上限（doc 03 §6.2：files[] 1~10 个元素，超过后端整单报错——前端禁用兜一道） */
export const RAW_LOG_DOWNLOAD_LIMIT = 10

export const useRawLogStore = defineStore('rule-searching-raw-log', () => {
  const filters = ref(defaultFilters())

  // ===== 候选（sys_misc；env 变重取 Host IP 并清空已选 §2.5） =====
  const options = ref({
    env: [] as string[],
    serverCategory: [] as string[],
    ipaddress: [] as string[],
  })

  async function loadOptions() {
    const [env, category, ip] = await Promise.allSettled([
      fetchMiscEnvList(),
      fetchMiscServerCategoryList(),
      fetchMiscIpAddressList(),
    ])
    if (env.status === 'fulfilled') options.value.env = env.value
    if (category.status === 'fulfilled') options.value.serverCategory = category.value
    if (ip.status === 'fulfilled') options.value.ipaddress = ip.value
  }

  async function reloadIpOptions(environment: string) {
    try {
      options.value.ipaddress = await fetchMiscIpAddressList(environment || undefined)
    } catch {
      options.value.ipaddress = []
    }
    filters.value.ipaddress = ''
  }

  // ===== 结果列表（不分页一次全量；Search/重置清空已选 §3.3） =====
  const rows = ref<RawLogFileDto[]>([])
  const selected = ref<RawLogFileDto[]>([])
  const loading = ref(false)
  const loadError = ref(false)
  /** 是否已查询过（区分「未查询引导」与「空结果」） */
  const searched = ref(false)

  async function search(): Promise<void> {
    const f = filters.value
    if (!f.serverCategory) return // Server Category 必填（§2.6：空拦住不发请求）
    loading.value = true
    loadError.value = false
    selected.value = []
    try {
      rows.value = await fetchRawLogFileList({
        environment: f.env || undefined,
        ipaddress: f.ipaddress || undefined,
        serverCategory: f.serverCategory,
        startTime: toApiTime14(f.startTime),
        endTime: toApiTime14(f.endTime),
      })
      searched.value = true
    } catch {
      loadError.value = true
      rows.value = []
    } finally {
      loading.value = false
    }
  }

  /** 重置：条件恢复默认、列表清空回未查询态（已选一并清空）、不自动查询（§2.4） */
  function reset() {
    filters.value = defaultFilters()
    rows.value = []
    selected.value = []
    searched.value = false
    loadError.value = false
  }

  const hasRows = computed(() => rows.value.length > 0)
  /** Download 可用：选中 ≥1 行且未超 10 文件（§4.1） */
  const canDownload = computed(() => selected.value.length >= 1 && selected.value.length <= RAW_LOG_DOWNLOAD_LIMIT)
  const overLimit = computed(() => selected.value.length > RAW_LOG_DOWNLOAD_LIMIT)

  return {
    filters,
    options,
    loadOptions,
    reloadIpOptions,
    rows,
    selected,
    loading,
    loadError,
    searched,
    search,
    reset,
    hasRows,
    canDownload,
    overLimit,
  }
})
