<script setup lang="ts">
// 模块 3 · doc 05 MES TXN 负载均衡报告（S2 实施，2026-12-15）：
// 与 doc 04 共用数据形态，按 IP 分线（SOURCE_REQ 已被后端累加掉）；标题「环境 + AP Loading Balance」。
// 三控件口径（doc §2.2/§2.6）：Chart Type（折线/柱状，默认折线）与 Scale（秒/分钟，默认秒）
// **纯前端即时切换不重查**（控制器 setCfg）；RCV Only 开关改变后端数据范围——切换后须重新 Search。
import { computed, onMounted, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'

import { fetchMiscEnvList } from '@/api/telemetry-hub/requests/systemMiscRequest'
import { fetchTxnLoadingBalanceChart } from '@/api/telemetry-hub/requests/loadingRequest'
import type { MESTxnLoadingBalanceDto } from '@/api/telemetry-hub/types/loadingTypes'
import FvAlertStrip from '@/shared/components/FvAlertStrip.vue'
import FvCard from '@/shared/components/FvCard.vue'
import FvSearchButton from '@/shared/components/FvSearchButton.vue'
import FvSwitch from '@/shared/components/FvSwitch.vue'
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
/** Chart Type / Scale：纯前端（不进接口入参，doc §2.2 注）；model 用字符串枚举（FvTextSelect 归一 string） */
const chartType = ref<'line' | 'bar'>('line')
const scale = ref<'sec' | 'min'>('sec')
/** RCV Only：进接口（唯一改变后端数据范围），默认开（doc §2.4） */
const rcvOnly = ref(true)
const loading = ref(false)
const errText = ref('')
const searched = ref(false)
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
    const data: MESTxnLoadingBalanceDto = await fetchTxnLoadingBalanceChart({
      environment: env.value,
      startTime: toApiTime14(start.value),
      endTime: toApiTime14(end.value),
      rcvOnly: rcvOnly.value,
    })
    searched.value = true
    const series = data.hosts.map((h) => ({
      key: h.ipaddress,
      points: h.points
        .map((p) => ({ t: wire14ToMs(p.time), v: p.count }))
        .filter((p) => !Number.isNaN(p.t))
        .sort((a, b) => a.t - b.t),
    }))
    chart.value = { series, full }
    option.value = undefined
    ctrl?.unbind()
    ctrl = undefined
    canZoomOut.value = false
    searchEpoch.value++
  } catch (e) {
    errText.value = (e as Error)?.message || t('perfReport.txnLoadingBalance.loadFailed')
  } finally {
    loading.value = false
  }
}

/** 查询代次：同窗口重复查询也强制重挂面板（否则控制器指向旧 series，图停旧帧） */
const searchEpoch = ref(0)
const chartKey = computed(() => (chart.value ? `${searchEpoch.value}-${chart.value.full.start}-${chart.value.full.end}-${chart.value.series.length}` : ''))
const chartTitle = computed(() => `${env.value} ${t('perfReport.txnLoadingBalance.titleSuffix')}`)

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
  }, { type: chartType.value, minIntervalMs: scale.value === 'min' ? 60_000 : 0 })
  ctrl.bind(inst, host)
}

/** Chart Type / Scale 纯前端即时切换（doc §2.3.1/§2.3.2）：控制器 setCfg、零请求 */
function applyFrontendCfg(): void {
  ctrl?.setCfg({ type: chartType.value, minIntervalMs: scale.value === 'min' ? 60_000 : 0 })
}
</script>

<template>
  <div class="vui-fill pbl-page">
    <!-- 搜索卡：固定顶部；时间2项+Environment 必选，Chart Type/Scale/RCV Only 有默认值不参与校验（doc §2.2） -->
    <FvCard border class="pbl-search">
      <v-form class="pbl-search__form" @submit.prevent="search">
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
        <FvTextSelect
          v-model="chartType"
          :items="[
            { title: t('perfReport.txnLoadingBalance.typeLine'), value: 'line' },
            { title: t('perfReport.txnLoadingBalance.typeBar'), value: 'bar' },
          ]"
          :label="t('perfReport.txnLoadingBalance.chartType')"
          @update:model-value="applyFrontendCfg"
        />
        <FvTextSelect
          v-model="scale"
          :items="[
            { title: t('perfReport.txnLoadingBalance.scaleSec'), value: 'sec' },
            { title: t('perfReport.txnLoadingBalance.scaleMin'), value: 'min' },
          ]"
          :label="t('perfReport.txnLoadingBalance.scale')"
          @update:model-value="applyFrontendCfg"
        />
        <FvSwitch v-model="rcvOnly" :label="t('perfReport.txnLoadingBalance.rcvOnly')" />
        <FvSearchButton :disabled="!canSearch || loading" :loading="loading" />
      </v-form>
    </FvCard>

    <FvAlertStrip v-if="errText" kind="error" :text="errText" class="pbl-error">
      <FvSearchButton :label="t('common.retry')" :disabled="!canSearch" @click="search" />
    </FvAlertStrip>

    <!-- 图区：单环境一张图，每 IP 一条序列（doc §3.1） -->
    <div class="pbl-charts">
      <FvCard v-if="chart" :key="chartKey" border class="pbl-chart-card">
        <ChartPanel
          :title="chartTitle"
          file-name="txn-loading-balance"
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
      <FvCard v-else-if="searched && !loading" border class="pbl-empty">
        <span>{{ t('perfReport.txnLoadingBalance.empty') }}</span>
      </FvCard>
    </div>
  </div>
</template>

<style scoped>
.pbl-page {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-height: 0;
}
.pbl-search {
  flex: 0 0 auto;
}
.pbl-search__form {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 12px 16px;
  padding: 12px;
}
.pbl-error {
  flex: 0 0 auto;
}
.pbl-charts {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.pbl-chart-card {
  flex: 0 0 auto;
}
.pbl-empty {
  display: grid;
  place-items: center;
  color: var(--vui-text-secondary);
  font-size: 13px;
  padding: 48px 0;
}
</style>
