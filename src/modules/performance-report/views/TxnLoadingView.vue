<script setup lang="ts">
// 模块 3 · doc 04 MES TXN 负载报告（S2 实施，2026-12-15）：
// 搜索卡 3 项全必选（时间 ≤30 天，doc §2.2/§2.4）→ 接口 A 一次性全量 → 单环境一张折线图：
// 每个非空 SOURCE_REQ 一条线 + ALL 一条（ALL 直接取后端合计项、前端不自行求和，doc §3.1/§5.1 注）；
// 系列按数据实际出现值动态生成；缩放/分桶/空桶补 0 复用 useSeriesChart，纯前端零请求（doc §3.3）。
import { computed, onMounted, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'

import { fetchMiscEnvList } from '@/api/telemetry-hub/requests/systemMiscRequest'
import { fetchTxnLoadingChart } from '@/api/telemetry-hub/requests/loadingRequest'
import type { MESTxnLoadingDto } from '@/api/telemetry-hub/types/loadingTypes'
import FvAlertStrip from '@/shared/components/FvAlertStrip.vue'
import FvCard from '@/shared/components/FvCard.vue'
import FvSearchButton from '@/shared/components/FvSearchButton.vue'
import FvTextSelect from '@/shared/components/FvTextSelect.vue'
import FvTimer from '@/shared/components/FvTimer.vue'
import { minutesAgo, nowMinute, toApiTime14, validateTimeRangeHours } from '@/shared/utils/time'

import ChartPanel from '../components/ChartPanel.vue'
import { createSeriesChart, type SeriesChartController } from '../components/useSeriesChart'
import { wire14ToMs, type BucketPoint } from '../components/useTimeBucket'
import type { EChartsInstance } from '../utils/echarts'

/** 跨度上限：1 小时（后端 txnLoadingWindow 同口径、取等号合规；文档写「≤ 30 天」为滞后——
 *  2026-12-23 真实后端联调对齐，超限由后端报 InvalidParameterValue） */
const MAX_SPAN_HOURS = 1

const { t } = useI18n()

const start = ref(minutesAgo(60))
const end = ref(nowMinute())
const env = ref('')
const envItems = ref<string[]>([])
const loading = ref(false)
const errText = ref('')
const searched = ref(false)
/** 查询结果缓存（series 转置后的稀疏序列） */
const chart = shallowRef<{ series: { key: string; points: BucketPoint[] }[]; full: { start: number; end: number } }>()
const canZoomOut = ref(false)
const option = shallowRef<unknown>()
let ctrl: SeriesChartController | undefined

const timeIssues = computed(() => validateTimeRangeHours(start.value, end.value, MAX_SPAN_HOURS))
function issueMsg(field: 'start' | 'end'): string[] {
  return timeIssues.value
    .filter((i) => i.field === field || i.field === 'both')
    .map((i) => t(i.key, i.params ?? {}))
}

onMounted(() => {
  fetchMiscEnvList().then((v) => (envItems.value = v)).catch(() => {})
})

const canSearch = computed(() => timeIssues.value.length === 0 && !!env.value)

async function search(): Promise<void> {
  if (!canSearch.value || loading.value) return
  loading.value = true
  errText.value = ''
  try {
    const full = {
      start: wire14ToMs(toApiTime14(start.value)),
      end: wire14ToMs(toApiTime14(end.value)),
    }
    const data: MESTxnLoadingDto = await fetchTxnLoadingChart({
      environment: env.value,
      startTime: toApiTime14(start.value),
      endTime: toApiTime14(end.value),
    })
    searched.value = true
    // points[{time, countBySource[]}] → 按 SOURCE_REQ 转置为每来源一条稀疏序列（ALL 恒在）
    const bySource = new Map<string, BucketPoint[]>()
    for (const p of data.points) {
      const t0 = wire14ToMs(p.time)
      if (Number.isNaN(t0)) continue
      for (const c of p.countBySource) {
        const arr = bySource.get(c.sourceReq) ?? []
        arr.push({ t: t0, v: c.count })
        bySource.set(c.sourceReq, arr)
      }
    }
    // 系列名排序：ALL 恒在且排首（图例稳定），来源按名升序
    const keys = [...bySource.keys()].sort((a, b) => (a === 'ALL' ? -1 : b === 'ALL' ? 1 : a.localeCompare(b)))
    const series = keys.map((k) => ({ key: k, points: (bySource.get(k) ?? []).sort((a, b) => a.t - b.t) }))
    chart.value = { series, full }
    option.value = undefined
    ctrl?.unbind()
    ctrl = undefined
    canZoomOut.value = false
    searchEpoch.value++
  } catch (e) {
    errText.value = (e as Error)?.message || t('perfReport.txnLoading.loadFailed')
  } finally {
    loading.value = false
  }
}

/** 查询代次：同窗口重复查询也强制重挂面板（否则控制器指向旧 series，图停旧帧） */
const searchEpoch = ref(0)
/** 图表 key：查询代次 + 窗口 + 系列数 */
const chartKey = computed(() => (chart.value ? `${searchEpoch.value}-${chart.value.full.start}-${chart.value.full.end}-${chart.value.series.length}` : ''))
const chartTitle = computed(() => `${env.value} ${t('perfReport.txnLoading.titleSuffix')}`)

function onPanelReady(api: { getInstance: () => EChartsInstance | undefined; getHost: () => HTMLElement | undefined }): void {
  const c = chart.value
  const inst = api.getInstance()
  const host = api.getHost()
  if (!c || !inst || !host) return
  ctrl?.unbind()
  ctrl = createSeriesChart(c.series, c.full, {
    onOption: (o) => {
      option.value = o
    },
    onState: (s) => {
      canZoomOut.value = s.canZoomOut
    },
  }, { type: 'line' })
  ctrl.bind(inst, host)
}
</script>

<template>
  <div class="vui-fill ptl-page">
    <!-- 搜索卡：固定顶部（doc §2.1），3 项全必选 -->
    <FvCard border class="ptl-search">
      <v-form class="ptl-search__form" @submit.prevent="search">
        <FvTimer
          v-model="start"
          mode="datetime"
          precision="minute"
          required
          :label="t('perfReport.common.startTime')"
          :error-messages="issueMsg('start')"
        />
        <FvTimer
          v-model="end"
          mode="datetime"
          precision="minute"
          required
          :label="t('perfReport.common.endTime')"
          :error-messages="issueMsg('end')"
        />
        <FvTextSelect v-model="env" :items="envItems" :label="t('perfReport.common.environment')" required />
        <FvSearchButton :disabled="!canSearch || loading" :loading="loading" />
      </v-form>
    </FvCard>

    <FvAlertStrip v-if="errText" kind="error" :text="errText" class="ptl-error">
      <FvSearchButton :label="t('common.retry')" :disabled="!canSearch" @click="search" />
    </FvAlertStrip>

    <!-- 图区：单环境一张折线图（doc §3.1） -->
    <div class="ptl-charts">
      <FvCard v-if="chart" :key="chartKey" border class="ptl-chart-card">
        <ChartPanel
          :title="chartTitle"
          file-name="txn-loading"
          zoomable
          :can-zoom-out="canZoomOut"
          :option="option"
          :loading="loading"
          @ready="onPanelReady"
          @resize="ctrl?.render()"
          @theme-change="ctrl?.render()"
          @zoom-out="ctrl?.zoomOut()"
          @reset-zoom="ctrl?.resetZoom()"
        />
      </FvCard>
      <FvCard v-else-if="searched && !loading" border class="ptl-empty">
        <span>{{ t('perfReport.txnLoading.empty') }}</span>
      </FvCard>
    </div>
  </div>
</template>

<style scoped>
.ptl-page {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-height: 0;
}
.ptl-search {
  flex: 0 0 auto;
}
.ptl-search__form {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 12px 16px;
  padding: 12px;
}
.ptl-error {
  flex: 0 0 auto;
}
.ptl-charts {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.ptl-chart-card {
  flex: 0 0 auto;
}
.ptl-empty {
  display: grid;
  place-items: center;
  color: var(--vui-text-secondary);
  font-size: 13px;
  padding: 48px 0;
}
</style>
