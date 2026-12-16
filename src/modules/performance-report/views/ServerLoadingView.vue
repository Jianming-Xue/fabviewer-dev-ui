<script setup lang="ts">
// 模块 3 · doc 03 MES 服务负载报告（S1 实施，2026-12-15）：
// 搜索卡 4 项全必选（时间 ≤2 天）固定顶部（doc §2.1/§2.4）→ 接口 A 一次性全量 →
// 按 Host IP 自上而下 N 张柱状图（doc §3.1），每图独立缩放（框选/滚动/回退/重置，useSeriesChart）、
// 下载为图片；缩放/分桶/空桶补 0 全前端零请求（doc §四）。
import { computed, onMounted, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'

import { fetchServerLoadingChart } from '@/api/telemetry-hub/requests/loadingRequest'
import { fetchMiscEnvList, fetchMiscServerCategoryList } from '@/api/telemetry-hub/requests/systemMiscRequest'
import FvAlertStrip from '@/shared/components/FvAlertStrip.vue'
import FvCard from '@/shared/components/FvCard.vue'
import FvSearchButton from '@/shared/components/FvSearchButton.vue'
import FvTextSelect from '@/shared/components/FvTextSelect.vue'
import FvTimer from '@/shared/components/FvTimer.vue'
import { minutesAgo, nowMinute, toApiTime14, validateTimeRange } from '@/shared/utils/time'

import ChartPanel from '../components/ChartPanel.vue'
import { createSeriesChart, type SeriesChartController } from '../components/useSeriesChart'
import { wire14ToMs } from '../components/useTimeBucket'
import type { EChartsInstance } from '../utils/echarts'

/** 跨度上限（doc 03 §2.4：≤ 2 天） */
const MAX_SPAN_DAYS = 2

const { t } = useI18n()

const start = ref(minutesAgo(60))
const end = ref(nowMinute())
const env = ref('')
const cat = ref('')
const envItems = ref<string[]>([])
const catItems = ref<string[]>([])
const loading = ref(false)
const errText = ref('')
/** 已执行过至少一次 Search（区分「未查」与「查无数据」） */
const searched = ref(false)
const hosts = shallowRef<{ ipaddress: string }[]>([])
/** 每次查询自增——v-for key 含 epoch，换数据强制重挂面板（控制器随之重建） */
const epoch = ref(0)

interface PanelEntry {
  ctrl: SeriesChartController
  option: unknown
  canZoomOut: boolean
}
const panels = shallowRef<Record<string, PanelEntry>>({})

/* ===== 时间即时校验（shared time.ts 跨度参数化） ===== */
const timeIssues = computed(() => validateTimeRange(start.value, end.value, MAX_SPAN_DAYS))
function issueMsg(field: 'start' | 'end'): string[] {
  return timeIssues.value
    .filter((i) => i.field === field || i.field === 'both')
    .map((i) => t(i.key, i.params ?? {}))
}

/* ===== 候选下拉（sys_misc 已部署接口；异常静默空候选不阻断，doc §2.3） ===== */
onMounted(() => {
  fetchMiscEnvList().then((v) => (envItems.value = v)).catch(() => {})
  fetchMiscServerCategoryList().then((v) => (catItems.value = v)).catch(() => {})
})

const canSearch = computed(() => timeIssues.value.length === 0 && !!env.value && !!cat.value)

async function search(): Promise<void> {
  if (!canSearch.value || loading.value) return
  loading.value = true
  errText.value = ''
  try {
    const full = {
      start: wire14ToMs(toApiTime14(start.value)),
      end: wire14ToMs(toApiTime14(end.value)),
    }
    const data = await fetchServerLoadingChart({
      environment: env.value,
      serverCategory: cat.value,
      startTime: toApiTime14(start.value),
      endTime: toApiTime14(end.value),
    })
    searched.value = true
    epoch.value++
    const next: Record<string, PanelEntry> = {}
    for (const h of data.hosts) {
      const points = h.points
        .map((p) => ({ t: wire14ToMs(p.time), v: p.count }))
        .filter((p) => !Number.isNaN(p.t))
        .sort((a, b) => a.t - b.t)
      const entry: PanelEntry = {
        option: undefined,
        canZoomOut: false,
        ctrl: createSeriesChart([{ key: h.ipaddress, points }], full, {
          onOption: (o) => {
            entry.option = o
            panels.value = { ...panels.value }
          },
          onState: (s) => {
            entry.canZoomOut = s.canZoomOut
            panels.value = { ...panels.value }
          },
        }, { type: 'bar' }),
      }
      next[h.ipaddress] = entry
    }
    panels.value = next
    hosts.value = data.hosts.map((h) => ({ ipaddress: h.ipaddress }))
  } catch (e) {
    errText.value = (e as Error)?.message || t('perfReport.serverLoading.loadFailed')
  } finally {
    loading.value = false
  }
}

/* ===== 面板事件桥（ready/dispose 直接携带实例句柄——父 ref 晚于子 mounted 扑空坑） ===== */
const panelCtrls = new Map<string, SeriesChartController>()
function onPanelReady(
  ip: string,
  api: { getInstance: () => EChartsInstance | undefined; getHost: () => HTMLElement | undefined },
): void {
  const entry = panels.value[ip]
  const inst = api.getInstance()
  const host = api.getHost()
  if (!entry || !inst || !host) return
  entry.ctrl.bind(inst, host)
  panelCtrls.set(ip, entry.ctrl)
}
function onPanelDispose(ip: string): void {
  panelCtrls.get(ip)?.unbind()
  panelCtrls.delete(ip)
}
function chartTitle(): string {
  return cat.value ? `${env.value} : ${cat.value}` : env.value
}
</script>

<template>
  <div class="vui-fill psl-page">
    <!-- 搜索卡：固定顶部不随内容滚动（doc §2.1） -->
    <FvCard border class="psl-search">
      <v-form class="psl-search__form" @submit.prevent="search">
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
        <FvTextSelect
          v-model="env"
          :items="envItems"
          :label="t('perfReport.common.environment')"
          required
        />
        <FvTextSelect
          v-model="cat"
          :items="catItems"
          :label="t('perfReport.common.serverCategory')"
          required
        />
        <FvSearchButton :disabled="!canSearch || loading" :loading="loading" />
      </v-form>
    </FvCard>

    <FvAlertStrip v-if="errText" kind="error" :text="errText" class="psl-error">
      <FvSearchButton :label="t('common.retry')" :disabled="!canSearch" @click="search" />
    </FvAlertStrip>

    <!-- 图区：按 Host IP 自上而下 N 张柱状图（doc §3.1） -->
    <div class="psl-charts">
      <template v-if="hosts.length">
        <FvCard v-for="ip in hosts" :key="`${epoch}-${ip.ipaddress}`" border class="psl-chart-card">
          <ChartPanel
            :title="chartTitle()"
            :file-name="`${ip.ipaddress}-loading`"
            zoomable
            :can-zoom-out="panels[ip.ipaddress]?.canZoomOut ?? false"
            :option="panels[ip.ipaddress]?.option"
            @ready="(api) => onPanelReady(ip.ipaddress, api)"
            @dispose="onPanelDispose(ip.ipaddress)"
            @resize="panels[ip.ipaddress]?.ctrl.render()"
            @theme-change="panels[ip.ipaddress]?.ctrl.render()"
            @zoom-out="panels[ip.ipaddress]?.ctrl.zoomOut()"
            @reset-zoom="panels[ip.ipaddress]?.ctrl.resetZoom()"
          />
        </FvCard>
      </template>
      <FvCard v-else-if="searched && !loading" border class="psl-empty">
        <span>{{ t('perfReport.serverLoading.empty') }}</span>
      </FvCard>
    </div>
  </div>
</template>

<style scoped>
.psl-page {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-height: 0;
}
.psl-search {
  flex: 0 0 auto;
}
.psl-search__form {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 12px 16px;
  padding: 12px;
}
.psl-error {
  flex: 0 0 auto;
}
.psl-charts {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.psl-chart-card {
  flex: 0 0 auto;
}
.psl-empty {
  display: grid;
  place-items: center;
  color: var(--vui-text-secondary);
  font-size: 13px;
  padding: 48px 0;
}
</style>
