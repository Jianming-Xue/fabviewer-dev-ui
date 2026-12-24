<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import dayjs from 'dayjs'

import FvSwitch from '@/shared/components/FvSwitch.vue'
import DashboardAlarmPanel from './DashboardAlarmPanel.vue'
import DashboardLoadingPanel from './DashboardLoadingPanel.vue'
import { wire14ToMs, type LoadingSeries, type TimeWindow } from './useLoadingChart'
import { fetchDashboardAlarmCount, fetchDashboardServerLoading } from '@/api/telemetry-hub/requests/dashboardRequest'
import { fetchMiscEnvList, fetchPriorityList, fetchSystemMiscList } from '@/api/telemetry-hub/requests/systemMiscRequest'

import type { DashboardAlarmCountDto, DashboardServerLoadingDto } from '@/api/telemetry-hub/types/dashboardTypes'

/**
 * 监控 Dashboard（模块2 · 07，2026-12-24；经模块 manifest 的 Home 钩子挂到首页，非菜单页、无权限管控）。
 * 同一界面两块**互不关联**的信息，各自按自己的节奏由前端定时轮询：
 * - A 区（上）：未 Resolved 的报警按等级计数——进页抓一次，之后每 30s；
 * - B 区（下）：FAB / LIST 服务在各 Host IP 上的请求数时序——首查 30 分钟全量，之后每 20s 增量追加、
 *   窗口恒 30 分钟滑动；
 * - `Auto Refresh` 全局开关同时管两区：关 → 两区同时停、B 区定格（可缩放）；开 → A 立即抓一次、
 *   B 重新首查 30 分钟全量（停顿期间的空洞不靠增量补），再恢复各自节奏。
 * 轮询请求一律 silent（每 20s / 30s 一次，弹全局错误窗会刷屏）：失败保留上一次数据、状态行标「刷新失败」。
 * 页面隐藏（document.hidden）暂停轮询，回前台立即补抓；离开首页清定时器。
 */
const { t } = useI18n()

/** A / B 两区轮询间隔 */
const ALARM_INTERVAL_MS = 30_000
const LOADING_INTERVAL_MS = 20_000
/** B 区横轴窗口 */
const WINDOW_MS = 30 * 60_000
/** 增量查询向前重叠的长度（2026-12-24 定稿）：块文档晚于 START_TIME 入索引，纯追加会把最近几秒的低估值
 *  永久固化——每次增量从「上次末点 − 60s」重取、覆盖式替换这段尾部的点 */
const OVERLAP_MS = 60_000
/** Misc 配置项：监控 Dashboard 关注的环境 */
const FOCUSED_ENV_ITEM = 'mes.dashboard.focused.environment'

/* ===== Auto Refresh 全局开关（默认开；不持久化——每次进页都是开） ===== */
const autoRefresh = ref(true)

/* ===== A 区 ===== */
const priorities = ref<string[]>([])
const alarmRows = ref<DashboardAlarmCountDto[]>([])
const alarmLoading = ref(false)
const alarmLoaded = ref(false)
const alarmFailed = ref(false)
const alarmUpdatedAt = ref('')

async function fetchPriorities(): Promise<void> {
  try {
    // 接口已去重 + 字符排序；再排一次不依赖它
    priorities.value = [...(await fetchPriorityList())].sort()
  } catch {
    // 候选拉取失败：A 区退用计数返回里出现过的等级（DashboardAlarmPanel 内处理），不阻断
  }
}

async function fetchAlarmCount(): Promise<void> {
  alarmLoading.value = !alarmLoaded.value
  try {
    alarmRows.value = await fetchDashboardAlarmCount()
    alarmLoaded.value = true
    alarmFailed.value = false
    alarmUpdatedAt.value = dayjs().format('HH:mm:ss')
  } catch {
    alarmFailed.value = true
  } finally {
    alarmLoading.value = false
  }
}

/* ===== B 区 ===== */
/** 环境列表（展示基准：有几个环境就出几张图） */
const envs = ref<string[]>([])
/** 关注环境配置：非空 = 只展示这一个环境 */
const focusedEnv = ref('')
/** 分组序列 key = `${environment}|${serverCategory}` */
const loadingGroups = ref<Record<string, LoadingSeries[]>>({})
const windowRange = reactive<TimeWindow>({ start: 0, end: 0 })
const loadingLoading = ref(false)
const loadingLoaded = ref(false)
const loadingFailed = ref(false)
const loadingUpdatedAt = ref('')
let loadingInFlight = false

async function fetchEnvBasis(): Promise<void> {
  try {
    envs.value = await fetchMiscEnvList()
  } catch {
    envs.value = []
  }
  try {
    // 通用查询接口按分类取回，再按 item 挑出该项；value 空（或不在环境候选内）= 关注全部环境
    const rows = await fetchSystemMiscList('dashboard')
    const item = rows.find((r) => r.item === FOCUSED_ENV_ITEM)
    const value = [item?.value, item?.defaultValue]
      .map((v) => (typeof v === 'string' ? v.trim() : ''))
      .find((v) => v !== '')
    focusedEnv.value = value && envs.value.includes(value) ? value : ''
  } catch {
    // 接口异常 / 读不到配置：按「关注全部环境」处理，不阻断 B 区
    focusedEnv.value = ''
  }
}

/** 实际出图的环境：配置了关注环境且在候选内 → 只它一个；否则全部 */
const displayedEnvs = computed<string[]>(() =>
  focusedEnv.value ? [focusedEnv.value] : envs.value,
)

/** 当前时刻对齐到秒 */
const nowMs = (): number => Math.floor(Date.now() / 1000) * 1000
const toWire = (ms: number): string => dayjs(ms).format('YYYYMMDDHHmmss')

/**
 * 合并时序：丢弃 fromMs 及以后的旧点，并入这次取回的点（全量与增量同一条路——
 * 增量的 fromMs 带着重叠回退，等于覆盖式替换尾部）；再按窗口滑出最老的点。
 */
function mergeLoading(groups: DashboardServerLoadingDto[], fromMs: number): void {
  const next: Record<string, LoadingSeries[]> = { ...loadingGroups.value }
  for (const g of groups) {
    const key = `${g.environment}|${g.serverCategory}`
    // Host IP → 秒 → 条数（同一秒同一 IP 只留一个点）
    const acc = new Map<string, Map<number, number>>()
    for (const s of next[key] ?? []) {
      if (s.points.length === 0) continue
      const m = new Map<number, number>()
      for (const p of s.points) if (p.t < fromMs) m.set(p.t, p.v)
      acc.set(s.key, m)
    }
    for (const point of g.hosts) {
      const t = wire14ToMs(point.time)
      if (!Number.isFinite(t)) continue
      for (const counts of point.counts) {
        for (const [ip, count] of Object.entries(counts)) {
          let m = acc.get(ip)
          if (!m) {
            m = new Map<number, number>()
            acc.set(ip, m)
          }
          m.set(t, (m.get(t) ?? 0) + count)
        }
      }
    }
    next[key] = [...acc.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([ip, m]) => ({
        key: ip,
        points: [...m.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([t, v]) => ({ t, v })),
      }))
      .filter((s) => s.points.length > 0)
  }
  // 窗口外的老点滑出（横轴恒 30 分钟）
  const startMs = windowRange.start
  for (const key of Object.keys(next)) {
    const list = next[key] ?? []
    next[key] = list.map((s) => ({ key: s.key, points: s.points.filter((p) => p.t >= startMs) }))
  }
  loadingGroups.value = next
}

/**
 * 取时序：full = 首查 / 重开轮询 / 回前台的 30 分钟全量；increment = 每 20s 的增量
 * （距上次末点太久已超出一个窗口时同样退化为全量）。
 */
async function fetchLoading(mode: 'full' | 'increment'): Promise<void> {
  if (loadingInFlight) return
  loadingInFlight = true
  const endMs = nowMs()
  const stale = !windowRange.end || endMs - windowRange.end > WINDOW_MS - OVERLAP_MS
  const startMs = mode === 'full' || stale ? endMs - WINDOW_MS : windowRange.end - OVERLAP_MS
  // 窗口先推进（滑出最老的点），合并按新窗口裁剪
  windowRange.start = endMs - WINDOW_MS
  windowRange.end = endMs
  loadingLoading.value = !loadingLoaded.value
  try {
    const groups = await fetchDashboardServerLoading({ startTime: toWire(startMs), endTime: toWire(endMs) })
    mergeLoading(groups, startMs)
    loadingLoaded.value = true
    loadingFailed.value = false
    loadingUpdatedAt.value = dayjs().format('HH:mm:ss')
  } catch {
    loadingFailed.value = true
  } finally {
    loadingInFlight = false
    loadingLoading.value = false
  }
}

/* ===== 轮询调度 ===== */
let timerAlarm: number | undefined
let timerLoading: number | undefined

function stopTimers(): void {
  window.clearInterval(timerAlarm)
  window.clearInterval(timerLoading)
  timerAlarm = undefined
  timerLoading = undefined
}

function startTimers(): void {
  stopTimers()
  timerAlarm = window.setInterval(() => void fetchAlarmCount(), ALARM_INTERVAL_MS)
  timerLoading = window.setInterval(() => void fetchLoading('increment'), LOADING_INTERVAL_MS)
}

/** Auto Refresh 开关：一个开关同时管两区 */
watch(autoRefresh, (on) => {
  if (!on) {
    stopTimers()
    return
  }
  void fetchAlarmCount()
  void fetchLoading('full')
  startTimers()
})

/** 页面隐藏暂停轮询（后台标签页不必刷），回前台立即补抓再恢复 */
function onVisibilityChange(): void {
  if (document.hidden) {
    stopTimers()
    return
  }
  if (!autoRefresh.value) return
  void fetchAlarmCount()
  void fetchLoading('full')
  startTimers()
}

onMounted(() => {
  document.addEventListener('visibilitychange', onVisibilityChange)
  if (document.hidden) return // 在后台标签页里打开：不取数，回前台再首抓
  void fetchPriorities()
  void fetchAlarmCount()
  void fetchEnvBasis()
  void fetchLoading('full')
  startTimers()
})

onBeforeUnmount(() => {
  stopTimers()
  document.removeEventListener('visibilitychange', onVisibilityChange)
})
</script>

<template>
  <section class="dash" :aria-label="t('monitorAlarm.dashboard.title')">
    <div class="dash__head">
      <span class="dash__title">{{ t('monitorAlarm.dashboard.title') }}</span>
      <FvSwitch v-model="autoRefresh" :label="t('monitorAlarm.dashboard.autoRefresh')" />
    </div>

    <!-- A 区：未解决报警按等级计数 + Alarm Detail 明细表 -->
    <DashboardAlarmPanel
      :priorities="priorities"
      :rows="alarmRows"
      :loading="alarmLoading"
      :failed="alarmFailed"
      :updated-at="alarmUpdatedAt"
    />

    <!-- B 区：FAB / LIST 各 Host IP 的 30 分钟请求数折线图；停轮询后可缩放 -->
    <DashboardLoadingPanel
      :groups="loadingGroups"
      :envs="displayedEnvs"
      :window="windowRange"
      :zoomable="!autoRefresh"
      :loading="loadingLoading"
      :failed="loadingFailed"
      :updated-at="loadingUpdatedAt"
      :focused-env="focusedEnv"
    />
  </section>
</template>

<style scoped>
/* 首页内容区自然高度（不足撑满 / 超出滚动由布局层提供）；卡片间 3px 隙（页面卡片同口径） */
.dash {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.dash__head {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 36px;
  padding: 0 4px;
}

.dash__title {
  font-size: 14px;
  font-weight: 600;
  color: var(--vui-text);
}

.dash__head > :last-child {
  margin-left: auto;
}
</style>
