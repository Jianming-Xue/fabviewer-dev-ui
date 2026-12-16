<script setup lang="ts">
// 模块 3 · doc 02 MES Rule 性能报告（S3 实施，2026-12-15）：
// Single/Multi 双模式（doc §2.3，驱动 Rule Name 输入形态与 Chart Base On 显隐）+
// 图表表格同源零请求（doc §4.3：图表恒为「表格当前已加载全部行」快照，触底追加批次后整体重绘）+
// 11 列游标逐批表（doc §5.1，FvTable infinite 承接触底续页——游标契约经「合成 pageContent.totalPage」
// 消费侧适配，组件零改动，D4 定稿）。图 = 类目轴双 Y 轴（doc §四：左=请求数量/右=耗时秒）：
// Single 柱(Count)+7 折线（§4.1）、Multi 一 Rule 一线取 Chart Base On 对应列（§4.2，不显示柱）。
// Export 导出表格已加载行（doc §六，纯前端）。
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { fetchRuleDailyPage } from '@/api/telemetry-hub/requests/ruleDailyRequest'
import { fetchMiscEnvList } from '@/api/telemetry-hub/requests/systemMiscRequest'
import type { MESRuleDailySummaryDto } from '@/api/telemetry-hub/types/ruleDailyTypes'
import FvAlertStrip from '@/shared/components/FvAlertStrip.vue'
import FvCard from '@/shared/components/FvCard.vue'
import FvNormalButton from '@/shared/components/FvNormalButton.vue'
import FvRadio from '@/shared/components/FvRadio.vue'
import FvRadioGroup from '@/shared/components/FvRadioGroup.vue'
import FvSearchButton from '@/shared/components/FvSearchButton.vue'
import FvTable from '@/shared/components/FvTable.vue'
import FvTableHeader from '@/shared/components/FvTableHeader.vue'
import FvTextSelect from '@/shared/components/FvTextSelect.vue'
import FvTextInput from '@/shared/components/FvTextInput.vue'
import FvTimer from '@/shared/components/FvTimer.vue'
import { minutesAgo, nowMinute, toApiTime14, validateTimeRange } from '@/shared/utils/time'
import type { EChartsCoreOption } from 'echarts/core'

import ChartPanel from '../components/ChartPanel.vue'
import { exportRowsToExcel } from '../utils/excel'

/** 跨度上限（doc 02 §2.4：≤ 30 天，同 doc 01/04/05） */
const MAX_SPAN_DAYS = 30

const { t } = useI18n()

/* ===== 搜索条件 ===== */
const start = ref(minutesAgo(60))
const end = ref(nowMinute())
const env = ref('')
const envItems = ref<string[]>([])
const mode = ref<'single' | 'multi'>('single')
const ruleNameInput = ref('')
/** Chart Base On：前端写死 8 值（doc §2.2），对应表格 8 个耗时列（§5.2） */
const CHART_BASE_KEYS = ['SUM', 'AVERAGE', 'MAX', 'P98', 'P95', 'P90', 'P50', 'MIN'] as const
type ChartBaseKey = (typeof CHART_BASE_KEYS)[number]
const chartBaseOn = ref<ChartBaseKey>('SUM')
const CHART_BASE_FIELD: Record<ChartBaseKey, keyof MESRuleDailySummaryDto> = {
  SUM: 'sum',
  AVERAGE: 'average',
  MAX: 'max',
  P98: 'p98',
  P95: 'p95',
  P90: 'p90',
  P50: 'p50',
  MIN: 'min',
}

const timeIssues = computed(() => validateTimeRange(start.value, end.value, MAX_SPAN_DAYS))
function issueMsg(field: 'start' | 'end'): string[] {
  return timeIssues.value
    .filter((i) => i.field === field || i.field === 'both')
    .map((i) => t(i.key, i.params ?? {}))
}
/** Rule Names：Single=单值（禁逗号）/ Multi=逗号拆分（doc §2.3，前端拆好传 ruleNames[]） */
const ruleNames = computed(() =>
  mode.value === 'single' ? [ruleNameInput.value.trim()].filter((s) => s.length > 0) : ruleNameInput.value.split(',').map((s) => s.trim()).filter((s) => s.length > 0),
)
const ruleNameIssue = computed(() => {
  if (ruleNames.value.length > 0) return []
  return [t('perfReport.ruleDaily.ruleNameRequired')]
})
const singleCommaIssue = computed(() =>
  mode.value === 'single' && ruleNameInput.value.includes(',')
    ? [t('perfReport.ruleDaily.singleOnly')]
    : [],
)
const canSearch = computed(
  () => timeIssues.value.length === 0 && !!env.value && ruleNames.value.length > 0 && singleCommaIssue.value.length === 0,
)

/* ===== 表格（游标逐批 → FvTable infinite 适配） ===== */
interface DailyRow extends MESRuleDailySummaryDto {
  /** 行唯一键（FvTable infinite 累积对齐用） */
  _key: string
}
const tableRows = shallowRef<DailyRow[]>([])
const accumulated = shallowRef<DailyRow[]>([])
const cursorNext = ref('')
const tablePageIndex = ref(1)
const tablePageContent = ref<{ total: number; totalPage: number; pageIndex: number; pageSize: number } | null>(null)
const loading = ref(false)
const errText = ref('')
const searched = ref(false)
const searchEpoch = ref(0)

async function loadBatch(pageIndex: number): Promise<void> {
  if (loading.value) return
  const cursor = pageIndex === 1 ? '' : cursorNext.value
  if (pageIndex > 1 && !cursor) return // 已取完（cursor 空串）
  loading.value = true
  try {
    const resp = await fetchRuleDailyPage({
      cursor,
      startTime: toApiTime14(start.value),
      endTime: toApiTime14(end.value),
      environment: env.value,
      ruleNames: ruleNames.value,
    })
    const batch: DailyRow[] = resp.contents.map((r) => ({ ...r, _key: `${r.date}|${r.ruleName}` }))
    tableRows.value = batch
    cursorNext.value = resp.cursor
    accumulated.value = pageIndex === 1 ? batch : [...accumulated.value, ...batch]
    // 合成 pageContent：totalPage = 游标非空 ? 下一页 : 本页（=还有下一页的唯一判定源）
    tablePageContent.value = {
      total: accumulated.value.length,
      totalPage: resp.cursor ? pageIndex + 1 : pageIndex,
      pageIndex,
      pageSize: batch.length,
    }
    errText.value = ''
  } catch (e) {
    errText.value = (e as Error)?.message || t('perfReport.ruleDaily.loadFailed')
  } finally {
    loading.value = false
  }
}

function search(): void {
  if (!canSearch.value || loading.value) return
  searched.value = true
  searchEpoch.value++
  tablePageIndex.value = 1
  cursorNext.value = ''
  // 先清行再清 pageContent——FvTable infinite 守卫按「有数据而缺 pageContent」报警
  tableRows.value = []
  accumulated.value = []
  tablePageContent.value = null
  void loadBatch(1)
}

/** FvTable 触底 → update:page-index（+1）→ 回写页码 + 用上次游标续拉（v-model 契约要求回写） */
function onPageIndexChange(idx: number): void {
  tablePageIndex.value = idx
  void loadBatch(idx)
}

onMounted(() => {
  fetchMiscEnvList().then((v) => (envItems.value = v)).catch(() => {})
})

/* ===== 图表（表格同源：accumulated 全量重绘，§4.3） ===== */
const chartOption = shallowRef<EChartsCoreOption>()
const chartTitle = computed(() => (ruleNames.value.length ? `${env.value} : ${ruleNames.value.join(', ')}` : env.value))

const LINE_SERIES = [
  { key: 'average', color: '#3b82c4' },
  { key: 'min', color: '#2f9dc4' },
  { key: 'max', color: '#c43b6e' },
  { key: 'p98', color: '#c47b3b' },
  { key: 'p95', color: '#8a5ac2' },
  { key: 'p90', color: '#c4b13b' },
  { key: 'p50', color: '#3bc4a0' },
] as const

function buildChartOption(): void {
  const rows = accumulated.value
  if (rows.length === 0) {
    chartOption.value = undefined
    return
  }
  const primary = getComputedStyle(document.documentElement).getPropertyValue('--vui-primary').trim() || '#2f7d5a'
  const textSec = getComputedStyle(document.documentElement).getPropertyValue('--vui-text-secondary').trim() || '#6a6a6a'
  const split = getComputedStyle(document.documentElement).getPropertyValue('--vui-split').trim() || '#eee'
  const tooltipBg = getComputedStyle(document.documentElement).getPropertyValue('--vui-tooltip-bg').trim() || '#5a5a5a'
  if (mode.value === 'single') {
    // Single：x=日期升序（单 Rule 每天一行），柱=Count（左轴）+7 耗时线（右轴秒）
    const dates = [...rows].sort((a, b) => a.date.localeCompare(b.date)).map((r) => r.date)
    const fmtDate = (d: string) => `${d.slice(4, 6)}-${d.slice(6, 8)}`
    const chart: EChartsCoreOption = {
      animation: false,
      grid: { left: 48, right: 48, top: 36, bottom: 28 },
      legend: { top: 2, textStyle: { color: textSec, fontSize: 12 }, itemWidth: 12, itemHeight: 8 },
      tooltip: {
        trigger: 'axis',
        confine: true,
        backgroundColor: tooltipBg,
        borderWidth: 0,
        textStyle: { color: '#ffffff', fontSize: 12 },
      },
      xAxis: { type: 'category', data: dates.map(fmtDate), axisLabel: { color: textSec, fontSize: 11 } },
      yAxis: [
        { type: 'value', name: 'Count', minInterval: 1, nameTextStyle: { color: textSec }, axisLabel: { color: textSec, fontSize: 11 }, splitLine: { lineStyle: { color: split } } },
        { type: 'value', name: 's', nameTextStyle: { color: textSec }, axisLabel: { color: textSec, fontSize: 11 }, splitLine: { show: false } },
      ],
      series: [
        { name: 'Count', type: 'bar', yAxisIndex: 0, itemStyle: { color: primary }, data: rows.map((r) => r.count), barMaxWidth: 26 },
        ...LINE_SERIES.map((s) => ({
          name: s.key.toUpperCase(),
          type: 'line',
          yAxisIndex: 1,
          showSymbol: false,
          lineStyle: { width: 1.5 },
          itemStyle: { color: s.color },
          data: rows.map((r) => r[s.key]),
        })),
      ],
    }
    chartOption.value = chart
    return
  }
  // Multi：无柱；每 Rule 一条线，取 Chart Base On 对应表格列值（doc §4.2）
  const field = CHART_BASE_FIELD[chartBaseOn.value]
  const dates = [...new Set(rows.map((r) => r.date))].sort()
  const ruleList = [...new Set(rows.map((r) => r.ruleName))]
  const palette = ['#3b82c4', '#c47b3b', '#8a5ac2', '#c43b6e', '#2f9dc4', '#c4b13b', '#5a6ac4', '#3bc4a0', '#b45a3b', '#7a7a8c']
  const byCell = new Map(rows.map((r) => [`${r.date}|${r.ruleName}`, r]))
  const chart: EChartsCoreOption = {
    animation: false,
    grid: { left: 48, right: 48, top: 36, bottom: 28 },
    legend: { top: 2, textStyle: { color: textSec, fontSize: 12 }, itemWidth: 12, itemHeight: 8 },
    tooltip: {
      trigger: 'axis',
      confine: true,
      backgroundColor: tooltipBg,
      borderWidth: 0,
      textStyle: { color: '#ffffff', fontSize: 12 },
    },
    xAxis: { type: 'category', data: dates.map((d) => `${d.slice(4, 6)}-${d.slice(6, 8)}`), axisLabel: { color: textSec, fontSize: 11 } },
    yAxis: [
      { type: 'value', name: 's', nameTextStyle: { color: textSec }, axisLabel: { color: textSec, fontSize: 11 }, splitLine: { lineStyle: { color: split } } },
    ],
    series: ruleList.map((name, i) => ({
      name,
      type: 'line',
      showSymbol: false,
      lineStyle: { width: 1.5 },
      itemStyle: { color: palette[i % palette.length] },
      data: dates.map((d) => byCell.get(`${d}|${name}`)?.[field] ?? null),
    })),
  }
  chartOption.value = chart
}

// 同源重绘：已加载行变化（新批追加）或模式/基值切换（纯前端即时，doc §2.3.1 同理）→ 整帧重建
watch([accumulated, mode, chartBaseOn], () => buildChartOption(), { flush: 'post' })

/* ===== Export（表格当前已加载行，doc §六） ===== */
async function exportExcel(): Promise<void> {
  await exportRowsToExcel({
    sheetName: 'rule_daily',
    columns: [
      { header: 'Date', value: (r) => r.date },
      { header: 'Rule Name', value: (r) => r.ruleName },
      { header: 'Count', value: (r) => r.count },
      { header: 'Sum', value: (r) => r.sum },
      { header: 'Average', value: (r) => r.average },
      { header: 'Min', value: (r) => r.min },
      { header: 'Max', value: (r) => r.max },
      { header: 'P98', value: (r) => r.p98 },
      { header: 'P95', value: (r) => r.p95 },
      { header: 'P90', value: (r) => r.p90 },
      { header: 'P50', value: (r) => r.p50 },
    ],
    rows: accumulated.value,
    fileName: t('perfReport.ruleDaily.exportName'),
  })
}
const searchDone = computed(() => searched.value && !loading.value && cursorNext.value === '' && accumulated.value.length > 0)
</script>

<template>
  <div class="vui-fill prd-page">
    <!-- 搜索卡：必填只对可见控件生效（doc §2.4——Single 下 Chart Base On 隐藏不校验） -->
    <FvCard border class="prd-search">
      <v-form class="prd-search__form" @submit.prevent="search">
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
        <FvRadioGroup v-model="mode" inline>
          <FvRadio value="single" :label="t('perfReport.common.singleMode')" />
          <FvRadio value="multi" :label="t('perfReport.common.multiMode')" />
        </FvRadioGroup>

        <FvTextInput
          v-model="ruleNameInput"
          :label="t('perfReport.common.ruleName')"
          required
          :error-messages="[...ruleNameIssue, ...singleCommaIssue]"
          :placeholder="mode === 'multi' ? t('perfReport.ruleDaily.multiPlaceholder') : ''"
        />
        <FvTextSelect
          v-if="mode === 'multi'"
          v-model="chartBaseOn"
          :items="CHART_BASE_KEYS.map((k) => ({ title: k, value: k }))"
          :label="t('perfReport.common.chartBaseOn')"
          required
        />
        <FvSearchButton :disabled="!canSearch || loading" :loading="loading" />
      </v-form>
    </FvCard>

    <FvAlertStrip v-if="errText" kind="error" :text="errText" class="prd-error" />

    <!-- 结果卡：上半图表区 + 下半表格区（doc §三） -->
    <FvCard border class="prd-result">
      <div class="prd-result__chart">
        <ChartPanel
          :key="`chart-${searchEpoch}`"
          :title="chartTitle"
          file-name="rule-daily"
          :height="300"
          :option="chartOption"
        />
      </div>
      <div class="prd-result__table">
        <FvTable
          :data="tableRows"
          :loading="loading"
          :page-content="tablePageContent"
          infinite
          row-key="_key"
          :page-index="tablePageIndex"
          @update:page-index="onPageIndexChange"
        >
          <FvTableHeader :title="t('perfReport.ruleDaily.col.date')" data-key="date" />
          <FvTableHeader :title="t('perfReport.ruleDaily.col.ruleName')" data-key="ruleName" />
          <FvTableHeader :title="t('perfReport.ruleDaily.col.count')" data-key="count" align="end" />
          <FvTableHeader :title="t('perfReport.ruleDaily.col.sum')" data-key="sum" align="end" />
          <FvTableHeader :title="t('perfReport.ruleDaily.col.average')" data-key="average" align="end" />
          <FvTableHeader :title="t('perfReport.ruleDaily.col.min')" data-key="min" align="end" />
          <FvTableHeader :title="t('perfReport.ruleDaily.col.max')" data-key="max" align="end" />
          <FvTableHeader :title="t('perfReport.ruleDaily.col.p98')" data-key="p98" align="end" />
          <FvTableHeader :title="t('perfReport.ruleDaily.col.p95')" data-key="p95" align="end" />
          <FvTableHeader :title="t('perfReport.ruleDaily.col.p90')" data-key="p90" align="end" />
          <FvTableHeader :title="t('perfReport.ruleDaily.col.p50')" data-key="p50" align="end" />
        </FvTable>
        <div class="prd-result__foot">
          <span v-if="searchDone" class="prd-done">{{ t('perfReport.ruleDaily.searchDone') }}</span>
          <FvNormalButton :disabled="accumulated.length === 0" @click="exportExcel">
            {{ t('perfReport.ruleDaily.export') }}
          </FvNormalButton>
        </div>
      </div>
    </FvCard>
  </div>
</template>

<style scoped>
.prd-page {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-height: 0;
}
.prd-search {
  flex: 0 0 auto;
}
.prd-search__form {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 12px 16px;
  padding: 12px;
}
.prd-mode-radio {
  accent-color: var(--vui-primary);
}
.prd-error {
  flex: 0 0 auto;
}
.prd-result {
  flex: 1 1 auto;
  min-height: 280px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.prd-result__chart {
  flex: 0 0 auto;
}
.prd-result__table {
  flex: 1 1 auto;
  min-height: 200px;
  display: flex;
  flex-direction: column;
}
.prd-result__table > :first-child {
  flex: 1 1 auto;
  min-height: 0;
}
.prd-result__foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 6px 12px 10px;
}
.prd-done {
  font-size: 12px;
  color: var(--vui-text-secondary);
}
</style>
